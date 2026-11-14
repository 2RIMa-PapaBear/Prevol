// Dossier de vol conservé sur l'appareil (IndexedDB) pour être rempli en vol, même hors ligne :
// le PDF généré, les valeurs saisies dans ses champs, les tracés au stylet et les heures
// proposées par le suivi GPS. Un seul dossier est gardé : le dernier généré.
import { creerSuiviPassages, distNm, heureLocale } from './pdf-saisie.js';

const IDB_NAME = 'prevol-dossier';
const IDB_STORE = 'dossier';
const CLE = 'courant';
// Au-delà, le dossier ne reçoit plus de propositions GPS : c'est celui d'un vol passé.
const SUIVI_MAX_MS = 18 * 3600e3;
// Rayon autour d'un terrain du plan pour rattacher un atterrissage à sa ligne du log.
const RAYON_TERRAIN_NM = 3;
export const EVT_MAJ = 'prevol:dossier-maj';

function _ouvrir() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
async function _lire() {
    if (typeof indexedDB === 'undefined') return null;
    try {
        const db = await _ouvrir();
        const v = await new Promise((resolve, reject) => {
            const r = db.transaction(IDB_STORE).objectStore(IDB_STORE).get(CLE);
            r.onsuccess = () => resolve(r.result || null);
            r.onerror = () => reject(r.error);
        });
        db.close();
        return v;
    } catch { return null; }
}
async function _ecrire(v) {
    if (typeof indexedDB === 'undefined') return;
    try {
        const db = await _ouvrir();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).put(v, CLE);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
        db.close();
    } catch (e) { console.warn('dossier de vol non enregistré :', e?.message); }
}

let _cache = null;
let _suivi = null;
// Les écritures s'enchaînent : une mise à jour GPS ne doit pas écraser une saisie concurrente.
let _file = Promise.resolve();
function _enFile(fn) { _file = _file.then(fn, fn); return _file; }
function _annoncer(d, origine) {
    if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent(EVT_MAJ, { detail: { origine, dossier: d } }));
}

export async function lireDossier() {
    if (!_cache) _cache = await _lire();
    return _cache;
}
export async function aUnDossier() { return !!(await lireDossier())?.blob; }

// meta.points : [{ champ, code, lat, lon }] dans l'ordre du vol (ligne HRA de chaque branche).
// meta.lignes : [{ champHea, champHra, tavMin }] pour les heures estimées.
export function enregistrerDossier({ blob, title, filename, meta }) {
    return _enFile(async () => {
        const d = {
            blob, title, filename, meta: meta || {},
            valeurs: {}, encre: {}, propositions: {}, suiviIndex: 0,
            cree: Date.now(), modifie: Date.now(),
        };
        _cache = d; _suivi = null;
        await _ecrire(d);
        _annoncer(d, 'nouveau');
        return d;
    });
}

// patch : { valeurs: {champ: texte}, encre: {pageIndex: traits} } — fusion champ par champ.
export function majSaisie(patch) {
    return _enFile(async () => {
        const d = await lireDossier();
        if (!d) return null;
        if (patch.valeurs) {
            d.valeurs = { ...d.valeurs, ...patch.valeurs };
            for (const [k, v] of Object.entries(patch.valeurs)) if (v === '' || v == null) delete d.valeurs[k];
        }
        if (patch.encre) d.encre = { ...d.encre, ...patch.encre };
        d.modifie = Date.now();
        await _ecrire(d);
        _annoncer(d, 'saisie');
        return d;
    });
}

function _suiviActif(d) {
    // Après une remise à zéro des heures, le dossier resservant pour un nouveau vol, le délai repart de la RAZ.
    return !!d && Date.now() - Math.max(d.cree || 0, d.raz || 0) < SUIVI_MAX_MS;
}

// Champs d'heure du log : départ, arrivée, HEA et HRA de chaque branche. Pilote, indicatif et horomètres
// n'en sont pas.
export const estChampHeure = (k) => k === 'hrDep' || k === 'hrArr' || /^log\.r\d+\.(hea|hra)$/.test(String(k));

// Remise à zéro des heures : heures saisies et heures proposées par le GPS effacées, suivi des passages
// repris au premier point. Les autres champs et les tracés au stylet restent.
export function razHeures() {
    return _enFile(async () => {
        const d = await lireDossier();
        if (!d) return null;
        d.valeurs = Object.fromEntries(Object.entries(d.valeurs || {}).filter(([k]) => !estChampHeure(k)));
        d.propositions = {};
        d.suiviIndex = 0;
        d.raz = Date.now();
        d.modifie = d.raz;
        _suivi = null;
        await _ecrire(d);
        _annoncer(d, 'raz');
        return d;
    });
}
function _proposer(d, champ, t) {
    if (!champ || !Number.isFinite(t)) return false;
    const h = heureLocale(t);
    if (d.propositions[champ] === h) return false;
    d.propositions[champ] = h;
    return true;
}

// Position GPS reçue (gps.js) : date le passage aux points du plan.
export function surPositionGps(fix) {
    return _enFile(async () => {
        const d = await lireDossier();
        if (!d || !_suiviActif(d) || !d.meta?.points?.length) return;
        if (!_suivi) { _suivi = creerSuiviPassages(d.meta.points); _suivi.reprendre(d.suiviIndex || 0); }
        const passages = _suivi.ajouter(fix);
        let change = _suivi.index !== d.suiviIndex;
        d.suiviIndex = _suivi.index;
        for (const p of passages) change = _proposer(d, p.champ, p.t) || change;
        if (!change) return;
        await _ecrire(d);
        _annoncer(d, 'gps');
    });
}

// Décollage détecté par le chrono de vol : heure de départ proposée (le premier seulement).
export function surDecollage(t) {
    return _enFile(async () => {
        const d = await lireDossier();
        if (!d || !_suiviActif(d) || d.propositions.hrDep || d.valeurs.hrDep) return;
        if (!_proposer(d, 'hrDep', t)) return;
        await _ecrire(d);
        _annoncer(d, 'gps');
    });
}

// Atterrissage (arrêt du chrono) : heure d'arrivée, et heure réelle du terrain du plan où l'avion
// s'est posé, plus juste que le passage à la verticale.
export function surAtterrissage(t, fix) {
    return _enFile(async () => {
        const d = await lireDossier();
        if (!d || !_suiviActif(d)) return;
        let change = _proposer(d, 'hrArr', t);
        const pts = d.meta?.points || [];
        if (fix && pts.length) {
            const debut = Math.max(0, (d.suiviIndex || 0) - 1);
            const i = pts.findIndex((p, k) => k >= debut && distNm(fix, p) <= RAYON_TERRAIN_NM);
            if (i >= 0) {
                change = _proposer(d, pts[i].champ, t) || change;
                if (i + 1 > (d.suiviIndex || 0)) { d.suiviIndex = i + 1; _suivi?.reprendre(i + 1); change = true; }
            }
        }
        if (!change) return;
        await _ecrire(d);
        _annoncer(d, 'gps');
    });
}

// Pour les tests : oublie l'état en mémoire.
export function _reinitialiser() { _cache = null; _suivi = null; _file = Promise.resolve(); }
