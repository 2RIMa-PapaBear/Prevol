import { config } from './config.js';
import { state, escapeHtml } from './core.js';
import { getServiceFreq } from './freq-sia.js';
import { horLabel, MAX_BASE_FT, isRdpZone } from './airspace-profile.js';
import { bigDataUrl } from './data-base.js';
import { getCurrentNotams } from './notam.js';
import { zoneActivation, zoneActiveToday } from './azba.js';
import { airacInForce } from './sia-data.js';   // fraîcheur du cache zones par cycle AIRAC

const BASE_URL = 'https://api.core.openaip.net/api/airspaces';

const IDB_NAME = 'openaip-cache';
const IDB_STORE = 'airspaces';
const IDB_VERSION = 1;
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Seuil à 4 (retour 28/08) : les cadres de routes longues et écrans
// étroits descendent bas ; la base SIA officielle (212 Ko locaux) rend un
// affichage bas-zoom trivial, la grille de cellules suit la vue entière
// (cap MAX_VIEW_CELLS en garde-fou).
const MIN_ZOOM = 4;

// Cap de cellules 1° chargées par vue (garde-fou perf des vues
// continentales) — une vue France z6 en fait ~70, ce cap ne la touche pas.
const MAX_VIEW_CELLS = 300;

export { MAX_BASE_FT };   // FL195 — défini dans airspace-profile.js (audit 27/09, fiche 2)

// Numérotation openAIP BRUTE (cellules data/airspaces/cells/) — vérifiée
// sur le corpus servi : RMZ CHERBOURG=6, TMZ SEINE=5, ZARAGOZA ATZ=13,
// MATZ britanniques (WITTERING…)=14, MOA US=25, CTA australiennes=26…
const TYPE_MAP = {
    0:  'OTHER',
    1:  'RESTRICTED',
    2:  'DANGER',
    3:  'PROHIBITED',
    4:  'CTR',
    5:  'TMZ',
    6:  'RMZ',
    7:  'TMA',
    8:  'TMA',        // TRA
    9:  'TMA',        // TSA
    10: 'OTHER',      // FIR — zone administrative, filtrée au rendu
    11: 'OTHER',      // UIR — idem
    12: 'OTHER',      // ADIZ
    13: 'ATZ',
    14: 'ATZ',        // MATZ (Military ATZ, RU : WITTERING, SHAWBURY…)
    15: 'GLIDER',
    16: 'DANGER',
    17: 'PROHIBITED',
    18: 'RESTRICTED', // Warning areas US (W-506…)
    19: 'RESTRICTED',
    20: 'RESTRICTED',
    21: 'RESTRICTED',
    22: 'RESTRICTED',
    23: 'ATZ',        // TIZ
    24: 'ATZ',        // TIA
    25: 'RESTRICTED', // MOA US
    26: 'CTA',
    27: 'OTHER',      // secteurs ACC — filtrés au rendu
    28: 'DROP',       // zones de largage (DZ, PAL…)
    29: 'RESTRICTED', // parcs / réserves naturelles
    30: 'OTHER',
    31: 'OTHER',
    32: 'OTHER',
    33: 'SIV',        // SIV France + FIZ (même code openAIP et SIA)
    34: 'CTA',
    35: 'OTHER',
    36: 'CTR',        // MCTR
};

// Étiquettes TMA (retour pilote 07/10 soir) : mises de CÔTÉ sur demande —
// tout le moteur reste en place (format _tmaLabelText « [D] TMA … / basse -
// haute », écriture en arc SVG, CSS .tma-lab/.tma-arc) ; la remise en
// route = repasser ce drapeau à true.
const TMA_LABELS_ON = false;

// Numérotation PRIVÉE de la base SIA (scripts/fetch-sia-airac.mjs TYPE_NUM)
// — elle COLLISIONNE avec openAIP (5=TMA ici vs TMZ là, 6=ATZ vs RMZ,
// 14=planeurs vs MATZ…) d'où un décodage source-aware : les items SIA sont
// marqués _sia au chargement, les items openAIP non.
const SIA_TYPE_MAP = {
    4:  'CTR',
    5:  'TMA',
    34: 'CTA',       // LTA
    33: 'SIV',       // France : « SIV SEINE », « SIV CHEVREUSE »…
    6:  'ATZ',
    3:  'PROHIBITED',
    15: 'RESTRICTED',
    2:  'DANGER',
    1:  'DROP',       // Pje (parachutage)
    14: 'GLIDER',    // Vol / TrPla / TrPVL / TrVL
    11: 'TMZ',
    12: 'RMZ',
};

const ICAO_CLASS_MAP = {
    0: 'A',
    1: 'B',
    2: 'C',
    3: 'D',
    4: 'E',
    5: 'F',
    6: 'G',
    7: 'SPECIAL',
    8: 'NA',
};

export const AIRSPACE_STYLE = {
    // Style « carte OACI » (retour pilote 27/09) : TRAIT FIN sombre sur la
    // limite + BANDE CLAIRE ÉPAISSE côté INTÉRIEUR (bande = inset px du
    // contour, recalculé au zoom). SIV : pointillés courts vert sapin.
    // `color` reste la couleur de FAMILLE (légende, groupes, infobulles).
    CTR:    { color: '#3B82F6', fill: 'rgba(59,130,246,0.10)', weight: 2, label: 'CTR',
              line: '#1A1A1A', lineW: 1.2, bandW: 12,
              dashArray: '14 5' },   // trait CTR = POINTILLÉ LONG (carte OACI)
    // STRICT SIA (décision pilote 09/09) : espaces contrôlés en BLEU
    // (les TMA/CTA étaient orange, confondues avec les zones D ambre).
    TMA:    { color: '#3B82F6', fill: 'rgba(59,130,246,0.10)', weight: 2, label: 'TMA',
              line: '#1A1A1A', lineW: 1.2, bandW: 12 },
    CTA:    { color: '#3B82F6', fill: 'rgba(59,130,246,0.10)', weight: 1.5, label: 'CTA',
              line: '#1A1A1A', lineW: 1.2, bandW: 10 },
    ATZ:    { color: '#FBBF24', fill: 'rgba(251,191,36,0.08)', weight: 1.2, label: 'ATZ' },
    ACRO:   { color: '#A855F7', fill: 'rgba(168,85,247,0.08)', weight: 1, label: 'Voltige' },
    'A':    { color: '#DC2626', fill: 'rgba(220,38,38,0.10)',  weight: 1.5, label: 'A',
              line: '#DC2626', lineW: 1.2, slashes: true },
    'B':    { color: '#DC2626', fill: 'rgba(220,38,38,0.10)',  weight: 1.5, label: 'B',
              line: '#DC2626', lineW: 1.2, slashes: true },
    'C':    { color: '#F97316', fill: 'rgba(249,115,22,0.10)', weight: 1.5, label: 'C',
              line: '#F97316', lineW: 1.2, slashes: true },
    'D':    { color: '#FBBF24', fill: 'rgba(251,191,36,0.10)', weight: 1.5, label: 'D' },
    'E':    { color: '#38BDF8', fill: 'rgba(56,189,248,0.06)', weight: 1, label: 'E' },
    'G':    { color: '#94A3B8', fill: 'rgba(148,163,184,0.04)', weight: 0.8, label: 'G' },
    // RMZ & TMZ : trait NOIR en tirets alternés « court long court »
    // (long 14, espace 5, court 5 — retour pilote 27/09), ÉPAISSEUR
    // DOUBLÉE (1.2 → 2.4 — pilote 30/09 « trait TMZ et RMZ ×2 ») ;
    // couleur de famille alignée au noir dans le menu.
    RMZ:    { color: '#1A1A1A', fill: 'rgba(26,26,26,0.06)', weight: 1.5, label: 'RMZ',
              line: '#1A1A1A', lineW: 2.4, dashArray: '5 5 14 5' },
    // TMZ : MÊME trait que les RMZ (noir, court-long-court ×2 — retour
    // pilote 27/09 « RMZ et TMZ partagent le même trait »).
    TMZ:    { color: '#1A1A1A', fill: 'rgba(26,26,26,0.06)', weight: 1.5, label: 'TMZ',
              line: '#1A1A1A', lineW: 2.4, dashArray: '5 5 14 5' },
    'GLIDER': { color: '#4ADE80', fill: 'rgba(74,222,128,0.08)', weight: 1, label: 'Planel' },
    'DROP': { color: '#94A3B8', fill: 'rgba(148,163,184,0.08)', weight: 1, label: 'Parachut.' },
    // Zones R/D/CBA frontalières (pilote 30/09) : MÊME ligne fine PLEINE
    // que les zones P (couleur de famille) + HACHURES « ////// » rouges
    // en contact avec la limite, côte à côte vers l'intérieur — plus de
    // bande intérieure (bandW retiré), le symbole porteur est la rangée
    // d'hachures (_crossSegments2D en mode slash).
    'RESTRICTED': { color: '#EF4444', fill: 'rgba(239,68,68,0.18)', weight: 2, label: 'Réglementée',
              line: '#EF4444', lineW: 1.2, slashes: true },
    'DANGER': { color: '#EF4444', fill: 'rgba(239,68,68,0.12)', weight: 2, label: 'Dangereuse',
              line: '#EF4444', lineW: 1.2, slashes: true },
    // Zones P (pilote 30/09) : LIGNE FINE ROUGE PLEINE + croix « XXX »
    // rouges côte à côte vers l'INTÉRIEUR (comme la carte papier) — plus
    // de bande intérieure (bandW retiré), le symbole porteur est la rangée
    // de croix (_crossSegments2D ci-dessous).
    'PROHIBITED': { color: '#DC2626', fill: 'rgba(220,38,38,0.25)', weight: 2.5, label: 'Interdite',
              line: '#DC2626', lineW: 1.2, crosses: true },
    // STRICT SIA (décision pilote 09/09) : TOUS les espaces contrôlés en
    // BLEU (CTR, TMA/CTA, SIV) — la distinction passe par les étiquettes,
    // comme sur la carte papier. SIV : remplissage plus léger + contour
    // POINTILLÉ bien marqué (2.5 px, retour pilote « trop discret »).
    'SIV':   { color: '#2B5D34', fill: 'rgba(43,93,52,0.07)', weight: 2.5, label: 'SIV',
              // vert sapin, pointillé court — écart réduit à 75 %
              // (10 → 7,5, cote pilote 27/09)
              line: '#2B5D34', lineW: 4, dashArray: '3 7.5' },
    'OTHER': { color: '#94A3B8', fill: 'rgba(148,163,184,0.06)', weight: 1, label: '?' },
};

// Familles (dé)cochables du menu « Espaces » — chaque case filtre le rendu
// sans re-téléchargement (les items du dernier cadrage sont rejoués).
export const AIRSPACE_GROUPS = {
    ctr:    { kinds: ['CTR'], label: 'CTR', en: 'CTR', color: '#3B82F6' },
    tma:    { kinds: ['TMA'], label: 'TMA', en: 'TMA', color: '#3B82F6' },
    // CTA : groupe SUPPRIMÉ (pilote 28/09) — zones jamais tracées (cf.
    // filtre kind CTA dans _render).
    siv:    { kinds: ['SIV'], label: 'SIV', en: 'SIV', color: '#2B5D34' },
    atz:    { kinds: ['ATZ'], label: 'ATZ', en: 'ATZ', color: '#FBBF24' },
    rpd:    { kinds: ['RESTRICTED', 'PROHIBITED', 'DANGER', 'DROP'], label: 'Zones R · P · D', en: 'R · P · D areas', color: '#DC2626' },
    tmz:    { kinds: ['TMZ', 'RMZ'], label: 'TMZ / RMZ', en: 'TMZ / RMZ', color: '#1A1A1A' },   // noir : trait partagé RMZ/TMZ (pilote 27/09)
    autres: { kinds: ['GLIDER', 'ACRO', 'OTHER'], label: 'Planeurs & autres', en: 'Glider & others', color: '#4ADE80' },
};
const _KIND_TO_GROUP = (() => {
    const m = {};
    for (const [g, def] of Object.entries(AIRSPACE_GROUPS)) for (const k of def.kinds) m[k] = g;
    return m;
})();

function _openDB() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') return reject(new Error('IDB indisponible'));
        const req = indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);

        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function _idbGet(key) {
    try {
        const db = await _openDB();
        return await new Promise((resolve) => {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const req = tx.objectStore(IDB_STORE).get(key);
            req.onsuccess = () => { db.close(); resolve(req.result || null); };
            req.onerror = () => { db.close(); resolve(null); };
        });
    } catch { return null; }
}

async function _idbPut(key, data) {
    try {
        const db = await _openDB();
        await new Promise((resolve) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).put({ data, ts: Date.now() }, key);
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onerror = () => { db.close(); resolve(); };
        });
    } catch {   }
}

function _bboxKey(minLat, minLon, maxLat, maxLon) {
    const r = (x) => Math.round(x * 2) / 2;
    return `bbox_${r(minLat)}_${r(minLon)}_${r(maxLat)}_${r(maxLon)}`;
}

// File d'attente openAIP PARTAGÉE par toute l'app (carte, corridor du
// profil, aérodromes des alternates) : l'API refuse les rafales — ~4
// requêtes rapprochées → 429 SERVI PAR CLOUDFLARE SANS EN-TÊTES CORS, que
// le navigateur affiche comme un blocage CORS (retour utilisateur 27/08).
// Toutes les requêtes passent donc ici : sérialisées, espacées, avec une
// unique reprise après temporisation sur 429.
let _oaQueue = Promise.resolve();
let _oaLastReq = 0;
const OA_MIN_SPACING_MS = 1500;
const OA_BACKOFF_MS = 20000;

// ---------------------------------------------------------------------------
// SOURCE FICHIER — espaces aériens MONDIAUX par cellule 1°, servis par
// NOTRE serveur (data/airspaces/cells/{lat}_{lon}.json, régénérés par le
// crawl quotidien du cron GitHub scripts/fetch-airspaces.mjs). Une vue est
// couverte par sa grille de cellules : chargement à la demande (comme des
// tuiles de carte), aucune requête API → aucun 429. Un fichier vide = zone
// crawlée sans espaces ; une absence de fichier (404) = zone pas encore
// crawlée → repli API pour ces cellules seulement.
// ---------------------------------------------------------------------------
const CELL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const _cellCache = new Map();        // "lat_lon" → items[] | null (404)
const _cellPending = new Map();

/** Convertit un item compact du fichier en forme openAIP (tout le reste du
 *  module — rendu, filtres, corridor du profil — travaille ainsi).
 *  Exporté pour les tests. */
export function _expandFileItem(c) {
    const g = c.g;
    let geometry = null;
    if (g) {
        if (g.t === 0) geometry = { type: 'Point', coordinates: g.c };
        else if (g.t === 1) geometry = { type: 'Polygon', coordinates: g.c };
        else if (g.t === 2) geometry = { type: 'MultiPolygon', coordinates: g.c };
        else if (g.t === 3) geometry = { type: 'LineString', coordinates: g.c };
    }
    // 3ᵉ élément du tuple = 1 → limite SIA « FT ASFC » (M13, audit 27/09) :
    // la valeur voyage avec son marqueur, le profil la convertit avec le
    // relief de la route et les libellés disent « ft sol », pas « AMSL ».
    const lim = (l) => (Array.isArray(l)
        ? { value: l[0], unit: l[1], ...(l[2] === 1 ? { ref: 'ASFC' } : {}) }
        : null);
    return {
        _id: c.i, name: c.n, type: c.ty, icaoClass: c.ic,
        cl: c.cl,   // classe OACI SIA (« D », « E »…) — lue par _decodeIcaoClass (A5) et les étiquettes TMA (« [D] TMA … », 07/10)
        lowerLimit: lim(c.lo), upperLimit: lim(c.up),
        frequencies: c.f || [], radius: Array.isArray(c.r) ? { value: c.r[0] } : null,
        activity: c.act || null,   // activité officielle des zones R/D/P (« Parachutage »)
        hor: c.hor || null,        // code d'horaire d'activation SIA (« H24 », « NOTAM »…) — absent côté openAIP
        geometry,
    };
}

/** Items d'une cellule 1° : depuis le cache IndexedDB (7 j) ou notre serveur.
 *  Retourne items[] (vide si crawlée sans zones) ou null si le fichier
 *  n'existe pas encore (404 : zone non crawlée → repli API). */
function _loadCellItems(lat, lon) {
    const k = `${lat}_${lon}`;
    if (_cellCache.has(k)) return Promise.resolve(_cellCache.get(k));
    if (!_cellPending.has(k)) {
        _cellPending.set(k, (async () => {
            const idbKey = `cellfile:${k}`;
            const cached = await _idbGet(idbKey);
            if (cached?.data && Date.now() - cached.ts < CELL_TTL_MS) {
                _cellCache.set(k, cached.data);
                return cached.data;
            }
            try {
                const res = await fetch(`${bigDataUrl(`data/airspaces/cells/${k}.json`)}?t=${cached?.ts || 0}`, {
                    signal: AbortSignal.timeout(12000),
                });
                if (res.status === 404) {
                    _cellCache.set(k, null);   // pas encore crawlée (mémoire seulement : re-essaiera)
                    return null;
                }
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const items = (await res.json()).items.map(_expandFileItem);
                _idbPut(idbKey, items);
                _cellCache.set(k, items);
                return items;
            } catch {
                _cellCache.set(k, cached?.data || null);
                return cached?.data || null;
            } finally {
                _cellPending.delete(k);
            }
        })());
    }
    return _cellPending.get(k);
}

/** Charge les cellules 1° couvrant une bbox quantifiée. Retourne
 *  { items, missing } : union des items fichier + cellules sans fichier.
 *  La base OFFICIELLE SIA (data/sia-airspaces.json, export XML AIRAC)
 *  PRIME sur openAIP pour toute vue dans la couverture SIA : les zones
 *  openAIP de la même zone sont alors écartées (doublons évités). */
// A15-v5 (audit 27/09) : bbox de la base XML SIA = MÉTROPOLE élargie
// (Lat 41–52 : Corse incluse ; Lon −63–12 : marge océanique). Les DOM
// (Guadeloupe ~16°N, Réunion ~21°S…) sont HORS bbox ET hors base : un
// point là-bas est « non couvert SIA » → repli conservateur contrôlé de
// vfr-minima (drapeau unknown), jamais une absence silencieuse de zones.
const SIA_COVERAGE = [41, -63, 52, 12];
let _siaItems = null;
let _siaPending = null;
let _siaOk = false;   // base chargée (réseau OU cache IDB) — voir siaAirspacesOk()

async function _loadSiaItems() {
    if (_siaItems) return _siaItems;
    _siaPending ??= (async () => {
        // Marqueur de source : indispensable au décodage (numérotations SIA
        // et openAIP incompatibles). Appliqué aussi au cache IndexedDB
        // existant, posé avant la correction de TYPE_MAP.
        const stamp = (arr) => { for (const it of arr) it._sia = true; return arr; };
        // v2 : la base du 29/08 corrige la géométrie (contours densifiés
        // SIA — cercles cwa rendus en triangles avant).
        // v3 : + champ hor (code d'horaire d'activation — H24, NOTAM…).
        // v5 : + A5/A6 (classe OACI, horaire texte).
        // v6 : le cache emporte l'AIRAC — un cache du cycle précédent se
        // re-télécharge LE JOUR de la bascule (retour pilote 01/10 : le
        // TTL de 7 j seul laissait des zones périmées après la bascule).
        const cached = await _idbGet('sia:airspaces:v7');
        const frais = cached?.data?.items?.length
            && Date.now() - cached.ts < CELL_TTL_MS
            && !(cached.data.airac && cached.data.airac < airacInForce());
        if (frais) { _siaItems = stamp(cached.data.items); _siaOk = true; return _siaItems; }
        try {
            const res = await fetch(`data/sia-airspaces.json?t=${cached?.ts || 0}`, { signal: AbortSignal.timeout(15000) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const d = await res.json();
            _siaItems = stamp(d.items.map(_expandFileItem));
            _siaOk = true;
            _idbPut('sia:airspaces:v7', { items: _siaItems, airac: d.airac });
        } catch {
            // Échec réseau : repli sur le cache IDB s'il existe (base alors
            // encore disponible, périmée mais consultable) — sinon la base
            // est INDISPONIBLE (siaAirspacesOk() reste false).
            _siaOk = !!(cached?.data?.items?.length);
            _siaItems = stamp(cached?.data?.items || []);
        }
        return _siaItems;
    })();
    return _siaPending;
}

/**
 * N5 (audit 27/09) : la base SIA des zones est-elle disponible ? Distingue
 * « aucune zone au sol » (réponse) d'un « service indisponible » (on ne
 * sait pas) pour les consommateurs type minima VFR.
 */
export function siaAirspacesOk() { return _siaOk === true; }

/** Le point est-il dans la couverture de la base SIA ? */
export function siaCoversPoint(lat, lon) {
    return lat >= SIA_COVERAGE[0] && lat <= SIA_COVERAGE[2]
        && lon >= SIA_COVERAGE[1] && lon <= SIA_COVERAGE[3];
}

function _bboxInSia(minLat, minLon, maxLat, maxLon) {
    return minLat >= SIA_COVERAGE[0] && maxLat <= SIA_COVERAGE[2]
        && minLon >= SIA_COVERAGE[1] && maxLon <= SIA_COVERAGE[3];
}
function _bboxOverlapsSia(minLat, minLon, maxLat, maxLon) {
    return minLat <= SIA_COVERAGE[2] && maxLat >= SIA_COVERAGE[0]
        && minLon <= SIA_COVERAGE[3] && maxLon >= SIA_COVERAGE[1];
}
/** Les items SIA intersectant grossièrement la bbox (test bbox par zone). */
function _siaItemsForArea(minLat, minLon, maxLat, maxLon) {
    if (!_siaItems) return [];
    const out = [];
    for (const it of _siaItems) {
        const ring = it.geometry?.coordinates?.[0];
        if (!Array.isArray(ring) || !ring.length) continue;
        let a = 90, b = -90, c = 180, d2 = -180;
        for (const [lon, lat] of ring) {
            if (lat < a) a = lat; if (lat > b) b = lat;
            if (lon < c) c = lon; if (lon > d2) d2 = lon;
        }
        if (b >= minLat && a <= maxLat && d2 >= minLon && c <= maxLon) out.push(it);
    }
    return out;
}

// Clé de désignateur pour les zones réglementées françaises : le SIA nomme
// « R 278 » ce qu'openAIP nomme « LF-R278 VANNES » — le dé-duplounage par
// nom exact laissait donc les DEUX copies se dessiner (et la copie openAIP
// apporter ses fréquences communautaires, parfois fausses — LF-R278/279
// Vannes « 122.600 » alors que le SIA ne publie AUCUNE fréquence pour ces
// zones). On rapproche sur le désignateur : R278A, D59B, P23…
export function _rdpKey(name) {
    const n = String(name || '').toUpperCase();
    // Zéros initiaux écartés : « LF-R042 » ≡ « R 42 » (openAIP zéro-initialise,
    // même règle que les noms — retour pilote 09/09 « CTR DINARD 01/1 »).
    const noZeros = (k) => k.replace(/^(.)0+(\d)/, '$1$2');
    // openAIP « LF-… » : suffixe de secteur COLLÉ (« LF-R278A ») OU ESPACÉ —
    // « LF-D18 A3 MODIFIED » (retour pilote 20/09 : sans l'espace optionnel,
    // la clé s'arrêtait à « D18 » et ne rattrapait pas le « D 18 A3 » du SIA,
    // la copie openAIP doublait la zone sur la carte et le profil).
    let m = n.match(/^LF-([RDP]\d+)(?: ?([A-Z]\d?))?(?: ?(\(\d+\)))?\b/);
    if (m) return noZeros(m[1] + (m[2] || '') + (m[3] || ''));
    // SIA : « R 278 », « D 59B »… mais AUSSI « R 149 E » (suffixe ESPACÉ) —
    // sans l'espace optionnel la clé s'arrêtait à « R149 » et ne rattrapait
    // pas « LF-R149E » : les deux copies se dessinaient (retour pilote 09/09).
    m = n.match(/^([RDP]) ?(\d+)(?: ?([A-Z]\d?))?(?: ?(\(\d+\)))?( |$)/);
    return m ? noZeros(m[1] + m[2] + (m[3] || '') + (m[4] || '')) : null;
}

/** ZRT — zones réglementées TEMPORAIRES : JAMAIS affichées, ni carte ni
 *  profil (décision pilote 02/09/2026). Elles n'existent pas dans l'AIP
 *  permanente (le XML SIA n'en publie aucune) et ne vivent que dans
 *  l'openAIP communautaire sous des noms « ZRT … » ; leur activation passe
 *  par NOTAM → les tracer en permanence serait trompeur (même logique que
 *  ZIT/RTBA, écartées pour cette raison). Exporté pour les tests. */
export function _isZrt(name) {
    return /^ZRT\b/i.test(String(name || '').trim());
}
const dropZrt = (items) => items.filter(it => !_isZrt(it.name));

// (20/09, consigne pilote) DOUBLONS GÉOMÉTRIQUES : deux sources peuvent
// publier la MÊME zone sous des noms incomparables (SIA « D 18 A3 » vs
// openAIP « Zone militaire de Rochefort »). Empreinte = bbox + centroïde +
// surface (shoelace / cercle) + tranches verticales : deux zones de la
// même empreinte et des mêmes limites verticales sont LA même zone.
// Exporté pour les tests.
export function _geomStats(z) {
    const lim = (l) => {
        if (!l || !Number.isFinite(+l.value)) return null;
        const u = String(l.unit ?? '').toUpperCase();
        if (u === '6' || u === 'FL') return Math.round(+l.value * 100);
        if (u === '1' || u === 'FT' || u === '') return Math.round(+l.value);
        if (u === 'M') return Math.round(+l.value * 3.28);
        return Math.round(+l.value);
    };
    const g = z.geometry;
    let bbox = null, area = 0, cx = 0, cy = 0, n = 0;
    if (g?.type === 'Point' && z.radius?.value > 0) {
        const [x, y] = g.coordinates;
        const d = z.radius.value / 60 / Math.cos(y * Math.PI / 180) || z.radius.value / 60;
        bbox = [x - d, y - z.radius.value / 60, x + d, y + z.radius.value / 60];
        area = Math.PI * (z.radius.value / 60) ** 2;
        cx = x; cy = y;
    } else {
        const ring = g?.coordinates?.[0];
        if (Array.isArray(ring) && ring.length >= 3) {
            let a = 90, b = -90, c = 180, d2 = -180, s = 0;
            for (let i = 0; i < ring.length; i++) {
                const [x, y] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
                s += x * y2 - x2 * y;
                if (y < a) a = y; if (y > b) b = y;
                if (x < c) c = x; if (x > d2) d2 = x;
                cx += x; cy += y; n++;
            }
            bbox = [c, a, d2, b];
            area = Math.abs(s) / 2;
            cx /= n; cy /= n;
        }
    }
    if (!bbox) return null;
    return { bbox, area, cx, cy, lo: lim(z.lowerLimit), up: lim(z.upperLimit) };
}

/** Deux zones de la même EMPREinte géométrique ? (limites verticales
 *  égales à ±200 ft — arrondis FL —, bbox IoU ≥ 0,55, centroïdes à
 *  ≤ 0,04° (~2,5 NM), surfaces dans le rapport 0,7–1,45 : les contours
 *  simplifiés openAIP et densifiés SIA diffèrent un peu.) Exporté. */
export function _geomDuplicate(a, b) {
    if (!a || !b) return false;
    // Verticales : les deux connues et proches. SINON (une source sans
    // limites — cas des SIV doublés 27/09) : la GÉOMÉTRIE SEULE tranche,
    // à tolérances SÉVÈRES — règle pilote « données France : SIA en
    // priorité », la copie openAIP d'une zone SIA est écartée.
    const vertConnus = a.lo != null && b.lo != null && a.up != null && b.up != null;
    if (vertConnus && (Math.abs(a.lo - b.lo) > 200 || Math.abs(a.up - b.up) > 200)) return false;
    const strict = !vertConnus;
    const [ax0, ay0, ax1, ay1] = a.bbox, [bx0, by0, bx1, by1] = b.bbox;
    const iw = Math.min(ax1, bx1) - Math.max(ax0, bx0);
    const ih = Math.min(ay1, by1) - Math.max(ay0, by0);
    if (iw <= 0 || ih <= 0) return false;
    const iArea = iw * ih;
    const uArea = (ax1 - ax0) * (ay1 - ay0) + (bx1 - bx0) * (by1 - by0) - iArea;
    if (iArea / uArea < (strict ? 0.9 : 0.55)) return false;
    if (Math.hypot(a.cx - b.cx, a.cy - b.cy) > (strict ? 0.015 : 0.04)) return false;
    const r = a.area > 0 && b.area > 0 ? Math.max(a.area / b.area, b.area / a.area) : Infinity;
    return r <= (strict ? 1.06 : 1.45);
}

/** Écarte les zones openAIP déjà couvertes par la base SIA : par nom exact
 *  (ou normalisé — « SIV RENNES SUD partie A » ≡ « SIV RENNES SUD A », le
 *  mot « partie » vient du NomPartie XML ; les noms à trait d'union comme
 *  « SARREBRUCK-PARTIE FRANCE » ne sont pas touchés), par désignateur
 *  R/D/P (LF-R278 ≡ R 278), OU PAR EMPREINTE GÉOMÉTRIQUE (20/09 : même
 *  forme + mêmes tranches verticales = même zone, noms incomparables
 *  compris). Les items SIA passent tel quel. Exporté pour les tests.
 *  La copie openAIP écartée LÈGUE ses fréquences au jumeau SIA conservé
 *  (champ _oaFreqs, 22/09) : l'export XML SIA n'en porte pas pour les
 *  CTR/TMA — la carte imprimable (airspace-freq.js) les résout en
 *  dernier recours ; le rendu écran, qui lit « frequencies », n'en
 *  dépend pas. */
export function _dropOpenAipDuplicates(items, sia) {
    const norm = (n) => String(n || '').toUpperCase()
        .replace(/\s+PARTIE\s+(?=[A-Z0-9.]+$)/, ' ')
        .replace(/\b0+(\d)/g, '$1')   // « DINARD 01 » ≡ « DINARD 1 » (retour pilote 09/09)
        .replace(/\s+/g, ' ').trim();
    // (20/09, retour pilote « priorité SIA ») Séparateurs de secteur : le SIA
    // écrit « TMA AQUITAINE 2-1 » quand openAIP écrit « TMA AQUITAINE 2.1 » —
    // clé COLLÉE (alphanumérique seul) pour rapprocher les deux graphies,
    // sinon la copie openAIP survit et la zone se dessine deux fois.
    const glued = (n) => norm(n).replace(/[^A-Z0-9]/g, '');
    const siaNames = new Set();
    for (const z of sia) {
        const n = String(z.name || '').toUpperCase();
        siaNames.add(n);
        siaNames.add(norm(z.name));
        siaNames.add(glued(z.name));
    }
    const siaRdp = new Set(sia.map(z => _rdpKey(z.name)).filter(Boolean));
    // Empreintes SIA pour la passe géométrique (20/09) — seules les zones
    // à verticales et géométrie exploitables y participent.
    const siaStats = sia.map(s => ({ stat: _geomStats(s), item: s })).filter(x => x.stat);
    // Jumeau SIA d'une copie openAIP écartée (mêmes prédicats que le
    // filtre) : le seul usage est le legs de fréquences ci-dessous.
    const twinFor = (z) => {
        const raw = String(z.name || '').toUpperCase(), n = norm(z.name), g = glued(z.name);
        const rk = _rdpKey(z.name);
        for (const s of sia) {
            const sn = String(s.name || '').toUpperCase();
            if (sn === raw || norm(s.name) === n || glued(s.name) === g) return s;
            if (rk && _rdpKey(s.name) === rk) return s;
        }
        const st = siaStats.length ? _geomStats(z) : null;
        if (st) for (const { stat, item } of siaStats) if (_geomDuplicate(st, stat)) return item;
        return null;
    };
    return items.filter(z => {
        if (sia.includes(z)) return true;
        const dropped = siaNames.has(String(z.name || '').toUpperCase())
            || siaNames.has(norm(z.name)) || siaNames.has(glued(z.name)) || siaRdp.has(_rdpKey(z.name))
            || (() => {
                const st = siaStats.length ? _geomStats(z) : null;
                return !!(st && siaStats.some(({ stat }) => _geomDuplicate(st, stat)));
            })();
        if (!dropped) return true;
        const freqs = (Array.isArray(z.frequencies) ? z.frequencies : []).filter(f => f && f.value);
        if (freqs.length) {
            const twin = twinFor(z);
            if (twin) {
                twin._oaFreqs ||= [];
                for (const f of freqs) {
                    if (!twin._oaFreqs.some(x => x.value === f.value)) twin._oaFreqs.push(f);
                }
            }
        }
        return false;
    });
}

// RÈGLE N°1 (pilote 30/09, répétée) — FRANCE : UNIQUEMENT LES RÉFÉRENCES
// SIA. Toute zone openAIP d'une famille réglementée (R/D/P/parachutage)
// dont la géométrie est dans la couverture SIA est écartée, jumeau SIA
// ou pas — openAIP y a livré des contours faux (cercles à bosses
// sub-pixel : LF-P81/P6.1/P6.2 Flamanville-Cherbourg), des doublons et
// des fréquences communautaires erronées. Si le SIA ne publie pas la
// zone, elle ne s'affiche pas (voulu). Les familles que le SIA ne
// publie pas (ATZ, RMZ/TMZ…) et l'étranger restent openAIP. Exporté
// pour les tests.
const _REGULATED_KINDS = new Set(['RESTRICTED', 'DANGER', 'PROHIBITED', 'DROP']);
export function _siaOnlyFrance(items) {
    return items.filter(z => {
        if (z._sia || !_REGULATED_KINDS.has(_decodeType(z))) return true;
        const st = _geomStats(z);
        return !(st && siaCoversPoint(st.cy, st.cx));
    });
}

async function _loadCellsGrid(minLat, minLon, maxLat, maxLon) {
    // Base officielle SIA : prioritaire dans la couverture (France) — les
    // zones openAIP homologues sont écartées pour éviter les doublons
    // (par nom exact, ET par désignateur R/D/P pour les zones
    // réglementées) — et RÈGLE 1 : les familles réglementées openAIP de
    // la couverture SIA ne s'affichent JAMAIS, jumeau ou pas ; les
    // familles que le SIA ne publie pas (ATZ…) et l'étranger viennent
    // TOUJOURS des cellules openAIP.
    await _loadSiaItems();
    const sia = _siaItemsForArea(minLat, minLon, maxLat, maxLon);

    const cells = [];
    for (let lat = Math.floor(minLat); lat < Math.ceil(maxLat); lat++)
        for (let lon = Math.floor(minLon); lon < Math.ceil(maxLon); lon++)
            cells.push([lat, lon]);
    const results = await Promise.all(cells.map(([la, lo]) => _loadCellItems(la, lo)));
    const items = [...sia];
    const missing = [];
    results.forEach((r, i) => {
        if (r) items.push(...r);
        else missing.push(cells[i]);
    });
    if (sia.length) return { items: dropZrt(_siaOnlyFrance(_dropOpenAipDuplicates(items, sia))), missing };
    return { items: dropZrt(items), missing };
}

export function fetchOpenAipItems(url) {
    // Sans clé openAIP (miroir public) : jamais d'appel API — les fichiers
    // statiques (cellules 1° servies par l'hébergeur) couvrent le besoin.
    if (!config.OPENAIP_API_KEY) return Promise.resolve(null);
    const run = async () => {
        const wait = _oaLastReq + OA_MIN_SPACING_MS - Date.now();
        if (wait > 0) await new Promise(r => setTimeout(r, wait));
        _oaLastReq = Date.now();
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const res = await fetch(url, {
                    headers: { 'x-openaip-api-key': config.OPENAIP_API_KEY },
                    signal: AbortSignal.timeout(15000),
                });
                if (res.ok) {
                    const d = await res.json();
                    return Array.isArray(d?.items) ? d.items : null;
                }
                if (res.status === 429 && attempt === 0) {
                    await new Promise(r => setTimeout(r, OA_BACKOFF_MS));
                    _oaLastReq = Date.now();
                    continue;
                }
                return null;   // erreur définitive (403/404…)
            } catch {
                if (attempt === 0) {   // réseau : une reprise rapprochée
                    await new Promise(r => setTimeout(r, 1500));
                    _oaLastReq = Date.now();
                    continue;
                }
                return null;
            }
        }
        return null;
    };
    _oaQueue = _oaQueue.then(run, run);
    return _oaQueue;
}

// Cache mémoire de session des tuiles openAIP : si l'API limite le débit
// (429 en rafale : carte + zones + aérodromes au même changement de plan),
// le profil garde les dernières zones connues au lieu de disparaître.
const _memTiles = new Map();

/**
 * Charge les zones aériennes d'une bbox SANS carte (profil d'élévation,
 * log de nav) : quantification 1° et cache IndexedDB PARTAGÉS avec la
 * carte — la bbox d'une route déjà consultée ne re-télécharge rien.
 * Une bbox plus large que la limite API openAIP (5°) est DÉCOUPÉE EN
 * TUILES agrégées : sans ça, l'écrêtage rognait un côté de la route et
 * les zones traversées disparaissaient au changement de plan.
 * Une tuile refusée (429/5xx) est réessayée une fois, puis servie depuis
 * le cache mémoire/IDB si elle a déjà été vue dans la session.
 * Retourne les items openAIP bruts ([] si indisponible).
 */
export async function fetchAirspacesForBbox(minLat, minLon, maxLat, maxLon) {
    // SOURCE FICHIER MONDIALE : les cellules 1° du corridor sont chargées
    // depuis notre serveur (cache IndexedDB) — aucune requête API pour les
    // zones crawlées. Repli API (tuiles ≤ 5°, file sérialisée) seulement
    // pour les cellules sans fichier.
    {
        const lat0 = Math.floor(minLat), lon0 = Math.floor(minLon);
        let lat1 = Math.ceil(maxLat), lon1 = Math.ceil(maxLon);
        if (lat1 - lat0 > 12) lat1 = lat0 + 12;   // garde-fou corridor très long
        if (lon1 - lon0 > 12) lon1 = lon0 + 12;
        const { items, missing } = await _loadCellsGrid(lat0, lon0, lat1, lon1);
        // La base SIA couvre toute la France : si le corridor y est contenu,
        // les items (SIA + cellules openAIP existantes) suffisent — PAS de
        // repli API (les cellules non crawlées n'y ajouteraient que des
        // doublons, et la console se remplissait de 404 inutiles).
        const inSia = _bboxInSia(lat0, lon0, lat1, lon1);
        if (items.length && (!missing.length || inSia)) return dropZrt(items);
        if (items.length && missing.length) {
            // Mélange : complète par l'API sur la zone manquante.
            const api = await fetchAirspacesForBbox(missing[0][0], Math.min(...missing.map(c => c[1])), Math.max(...missing.map(c => c[0])) + 1, Math.max(...missing.map(c => c[1])) + 1);
            const byId = new Map(items.map(it => [it._id, it]));
            for (const it of (api || [])) byId.set(it._id, it);
            return dropZrt([...byId.values()]);
        }
    }
    const q = (x) => Math.floor(x);
    const cl = (x) => Math.ceil(x);
    const b = [q(minLat), q(minLon), cl(maxLat), cl(maxLon)];

    const tiles = [];
    for (let lat = b[0]; lat < b[2]; lat += 5) {
        for (let lon = b[1]; lon < b[3]; lon += 5) {
            tiles.push([lat, lon, Math.min(lat + 5, b[2]), Math.min(lon + 5, b[3])]);
        }
    }

    const byId = new Map();
    const absorb = (items) => {
        for (const it of (items || [])) byId.set(it._id ?? JSON.stringify(it.name) + byId.size, it);
    };

    for (const [t0, t1, t2, t3] of tiles) {
        const key = _bboxKey(t0, t1, t2, t3);
        const cached = await _idbGet(key);
        if (cached?.data && cached.ts > Date.now() - TTL_MS) {
            absorb(cached.data);
            _memTiles.set(key, cached.data);
            continue;
        }
        if (cached?.data) absorb(cached.data);   // périmé : gardé en repli
        // File partagée : sérialisée, espacée, reprise sur 429 (l'API refuse
        // les rafales et les sert en erreurs sans en-têtes CORS).
        const items = await fetchOpenAipItems(`${BASE_URL}?bbox=${t1},${t0},${t3},${t2}&limit=200`);
        if (items) {
            _idbPut(key, items);
            _memTiles.set(key, items);
            absorb(items);
        } else if (_memTiles.has(key)) {
            absorb(_memTiles.get(key));          // dernière valeur connue
        }
    }
    return [...byId.values()];
}

function _decodeAirspace(as) {
    const typeName = _decodeType(as);
    const classLetter = _decodeIcaoClass(as);
    return { kind: typeName, classLetter };
}

export function _decodeType(as) {

    // Base SIA et cellules openAIP ne numérotent PAS les types pareil :
    // on décode selon la source (marqueur _sia posé au chargement).
    const map = as._sia ? SIA_TYPE_MAP : TYPE_MAP;
    if (typeof as.type === 'number' && map[as.type]) {
        return map[as.type];
    }

    const t = String(as.type || '').toUpperCase();
    if (t === 'CTR' || t === 'D') return 'CTR';
    if (t === 'TMA') return 'TMA';
    if (t === 'CTA') return 'CTA';
    if (t === 'ATZ') return 'ATZ';
    if (t === 'RMZ') return 'RMZ';
    if (t === 'TMZ') return 'TMZ';
    if (t.includes('RESTRICTED') || t === 'R') return 'RESTRICTED';
    if (t.includes('DANGER') || t === 'Q') return 'DANGER';
    if (t.includes('PROHIBITED') || t === 'P') return 'PROHIBITED';
    if (t.includes('GLIDER') || t.includes('GLIDING')) return 'GLIDER';

    const name = String(as.name || as.designator || '').toUpperCase();
    if (/\bCTR\b/.test(name)) return 'CTR';
    if (/\bTMA\b/.test(name)) return 'TMA';
    if (/\bATZ\b/.test(name)) return 'ATZ';
    if (/\bRMZ\b/.test(name)) return 'RMZ';
    if (/\bTMZ\b/.test(name)) return 'TMZ';
    if (/RESTRICT|REGUL|RTBA|R\d{2,}/.test(name)) return 'RESTRICTED';
    if (/DANGER/.test(name)) return 'DANGER';
    if (/PROHIB/.test(name)) return 'PROHIBITED';
    if (/PARACHUTE|\bPA\b|\(PA\)/.test(name)) return 'DROP';
    if (/ACRO|VOLTIGE|AEROBAT/.test(name)) return 'ACRO';
    if (/GLIDER|PLANEUR|VOL.A.VOILE/.test(name)) return 'GLIDER';

    return 'OTHER';
}

export function _decodeIcaoClass(as) {
    if (typeof as.icaoClass === 'number') return ICAO_CLASS_MAP[as.icaoClass] || '';
    // A5 (audit 27/09) : la base SIA exporte désormais la classe OACI
    // du XML (`cl`) — 868 volumes (538 D, 152 E, 102 C, 26 A, 50 G).
    const c = String(as.icaoClass || (as._sia ? as.cl : '') || '').toUpperCase();
    return /^[A-G]$/.test(c) ? c : '';
}

// Limites verticales openAIP : lowerLimit/upperLimit { value, unit,
// referenceDatum } — unit 6 = FL, unit 1 = ft, unit 0 = m ; referenceDatum
// 1 = AGL. (L'ancien format `lower`/`upper` en mètres est encore accepté.)
// A15-v5 (audit 27/09) : la conversion FL→ft applique le calage ALTIMÉTRIQUE
// STANDARD 1013,25 hPa implicite — un FL est par définition une surface de
// pression, l'app travaille en ft AMSL « standard » (suffisant en VFR :
// l'écart réel ~27 ft/hPa de QNH ne déplace pas une zone dans les filtres
// d'affichage ; les ALTITUDES de vol du plan, elles, sont QNH-corrigées
// ailleurs). Le FL n'est JAMAIS recalculé avec le QNH du jour ici.
export function _limitFt(lim) {
    if (!lim || !isFinite(lim.value)) return null;
    if (lim.unit === 6) return lim.value * 100;                      // FL → ft
    if (lim.unit === 0) return Math.round(lim.value * 3.28084);      // m → ft
    return Math.round(lim.value);                                    // ft
}

/** Texte d'une borne : « SFC », « FL065 », « 2500 ft AMSL », « 1500 ft sol »…
 *  (les limites verticales des zones sont publiées AMSL ; le referenceDatum
 *  openAIP « AGL » est erroné sur les CTR/TMA — retour utilisateur
 *  2026-08-26. ref:'ASFC' = données SIA « FT ASFC » — M13, audit 27/09.) */
export function _limitTxt(lim) {
    const ft = _limitFt(lim);
    if (ft == null) return null;
    if (ft <= 0) return 'SFC';
    if (lim.ref === 'ASFC') return `${ft} ft sol`;
    // A9 (audit 27/09) : « FLxxx » SEULEMENT si la source publie un FL
    // (unité 6) — l'ancienne heuristique « ft ≥ 4000 multiples de 500 »
    // étiquetait FL des limites calées QNH (supposait TA 3000 partout).
    if (lim.unit === 6) {
        return `FL${String(Math.round(ft / 100)).padStart(3, '0')}`;
    }
    return `${ft} ft AMSL`;
}

/* ---- Étiquette SIV sur la limite (retour pilote 05/10) --------------------
 * Une étiquette PAR zone SIV : posée au MILIEU du tronçon le plus long de
 * l'anneau, CÔTÉ INTÉRIEUR (vers le centre de gravité), tournée de l'angle
 * ÉCRAN du tronçon (Mercator — stable au zoom, jamais à l'envers).
 * Règle pilote 07/10 : le tronçon est le plus long PARMI CEUX DONT LE
 * MILIEU EST DANS LA VUE COURANTE (recalcul à chaque déplacement — un
 * secteur géant ancre son étiquette près de là où regarde le pilote).
 * Lisibilité (option 05/10 actée 07/10) : dans chaque réserve, un
 * tronçon >45° cède au plus long des ≤45° ≥65 % de sa longueur.
 * Pures et exportées pour les tests (test/siv-label.test.mjs).
 * Les anneaux de la carte sont des paires [lat, lon] ; lesLatLng {lat,lng}
 * (tests) sont acceptés également. */
const _ptLat = (p) => (Array.isArray(p) ? p[0] : p?.lat);
const _ptLng = (p) => (Array.isArray(p) ? p[1] : p?.lng);
// Métrique Web Mercator en radians (choix du tronçon le plus long).
const _prjX = (lng) => lng * Math.PI / 180;
const _prjY = (lat) => Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * Math.PI / 360));
// Lisibilité (option pilote 05/10, actée 07/10) : sur une limite très
// verticale le texte se lit presque penché — un tronçon incliné à moins
// de 45° (lecture confortable) est préféré AU PLUS LONG s'il fait au
// moins 65 % de sa longueur (« alternative assez longue »).
const SIV_FLAT_MAX_DEG = 45;
const SIV_FLAT_MIN_RATIO = 0.65;
// Inclinaison de lecture d'un tronçon (angle écran équivalent, Mercator
// conforme = angle écran) : 0° = horizontal, 90° = vertical.
const _segInclDeg = (dx, dy) => {
    let a = Math.atan2(dy, dx) * 180 / Math.PI;
    if (a > 90) a -= 180; else if (a < -90) a += 180;
    return Math.abs(a);
};
// Intersection segment ∩ rectangle (Liang-Barsky, repère Mercator) :
// fractions {t0, t1} du tronçon visibles dans le rectangle, ou null.
export function _clipSegRect(ax, ay, bx, by, x0, x1, y0, y1) {
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dy = by - ay;
    const p = [-dx, dx, -dy, dy], q = [ax - x0, x1 - ax, ay - y0, y1 - ay];
    for (let i = 0; i < 4; i++) {
        if (p[i] === 0) { if (q[i] < 0) return null; }
        else {
            const r = q[i] / p[i];
            if (p[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
            else { if (r < t0) return null; if (r < t1) t1 = r; }
        }
    }
    return t1 > t0 ? { t0, t1 } : null;
}

/* ---- Étiquettes TMA (retour pilote 07/10 soir, « même principe que les
 * SIV ») : « [D] TMA NANTES 4 » puis, CENTRÉ dessous, « FL055 - FL065 »
 * (ALTITUDE LA PLUS BASSE EN PREMIER — retour pilote 07/10 19:20,
 * unités compactes). Le texte SUIVRA les limites arrondies — écriture en
 * arc de cercle quand la limite courbe (arcs DME densifiés par le SIA). */
/** Textes d'une étiquette TMA à partir des bornes formatées (_limitTxt).
 *  Pures et exportées pour les tests. */
export function _tmaLabelText(cls, name, lowerTxt, upperTxt) {
    const l1 = /^[A-G]$/.test(cls || '') ? `[${cls}] ${name}` : String(name || '');
    const k = (s) => String(s || '').replace(/\s*ft\s*(AMSM|AMSL|sol)?\s*$/i, '');
    return { l1, l2: `${k(lowerTxt)} - ${k(upperTxt)}` };
}
/** Rotation nette d'une chaîne de points écran (degrés) : au-delà de
 *  ~18° sur la longueur de l'étiquette, la limite est un ARC — le texte
 *  la suivra (textPath) plutôt qu'un bloc droit posé sur une corde. */
export function _netTurnDeg(pts) {
    if (!Array.isArray(pts) || pts.length < 3) return 0;
    const n = pts.length;
    const a = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180 / Math.PI;
    const b = Math.atan2(pts[n - 1].y - pts[n - 2].y, pts[n - 1].x - pts[n - 2].x) * 180 / Math.PI;
    let t = b - a;
    while (t > 180) t -= 360;
    while (t < -180) t += 360;
    return t;
}
// Arc net ≥ 18° ?
export const _isArcPts = (pts) => Math.abs(_netTurnDeg(pts)) >= 18;

/**
 * Choix géométrique POUR l'étiquette SIV : tronçon le plus long de
 * l'anneau (en métrique Mercator) + son milieu + le centroïde de
 * l'anneau. L'angle écran et le côté intérieur sont calculés à part
 * (sivLabelScreen) sur des points PROJETÉS — fiable, sans conversion
 * d'unités.
 * Règle pilote 07/10 (« SIV NANTES 2.1 jamais visible ») : quand le
 * centre de la vue est fourni avec ses demi-étendues, le plus long est
 * pris PARMI LES PARTIES DE TRONÇONS VISIBLES DANS LA VUE (tronçon
 * clippé au rectangle de la vue, {rx, ry} Mercator radians, marge
 * incluse — le MILIEU DE LA PARTIE VISIBLE sert d'ancre : une limite
 * qui TRAVERSE le cadre sans y avoir son milieu — longue limite droite
 * dont le milieu est plus loin — ancre quand même son étiquette sur la
 * partie visible, retour pilote 07/10 : RENNES SUD A/NORD invisibles).
 * Une zone entièrement cadrée garde donc son tronçon le plus long
 * (choix inchangé) ; à défaut un nombre est accepté (rayon circulaire,
 * tests). Sans candidat dans la vue : repli circulaire (diagonale de la
 * vue — zone à cheval sur le bord), puis sur le plus long global.
 * LISIBILITÉ (option 05/10 actée 07/10) : DANS CHAQUE RÉSERVE (vue,
 * cercle, global), un tronçon incliné de plus de 45° cède sa place au
 * plus long des tronçons ≤45° s'il en existe un d'au moins 65 % de sa
 * longueur — l'alternative lisible reste TOUJOURS dans la même réserve
 * (un horizontal hors-vue ne détrône pas un vertical dans le cadre).
 * @param {Array} ring Anneau ([lat, lon] ou LatLng).
 * @param {{lat,lng}|[number,number]|null} [center] Centre de la vue courante.
 * @param {{rx:number,ry:number}|number|null} [view] Demi-étendues de la
 *   vue (radians Mercator) ou rayon circulaire ; absent = règle 05/10 pure.
 * @returns {{alat,alng,blat,blng,mlat,mlng,mt,clat,clng}|null} mt =
 *   fraction du tronçon où ancrer (milieu de la partie visible, 0,5 sinon).
 */
export function sivLabelEdge(ring, center = null, view = null) {
    return sivLabelEdgeAll(ring, center, view, 1)[0] || null;
}

/**
 * Classement des tronçons candidats pour la pose (la pose peut essayer
 * les SUIVANTS quand le gagnant ne peut pas héberger le cadre entièrement
 * dans la zone — pointe trop fine, retour pilote 07/10 RENNES SUD A).
 * Ordre : réserve VUE (parties visibles, les plus longues d'abord, la
 * règle de lisibilité ±45°/65 % appliquée à la tête), puis cercle, puis
 * global ; @max limite la liste.
 * @returns {Array<{alat,alng,blat,blng,mlat,mlng,mt,clat,clng,r2}>}
 */
export function sivLabelEdgeAll(ring, center = null, view = null, max = 4) {
    if (!Array.isArray(ring) || ring.length < 3) return [];
    const clat = center == null ? null : _ptLat(center);
    const clng = center == null ? null : _ptLng(center);
    const rect = view && typeof view === 'object' && view.rx > 0 && view.ry > 0 ? view : null;
    const circR = typeof view === 'number' && view > 0 ? view
        : rect ? Math.hypot(rect.rx, rect.ry) : 0;
    const near = clat != null && clng != null && circR > 0
        ? { x: _prjX(clng), y: _prjY(clat) } : null;
    // Chaque réserve porte r2 = métrique de classement (partie visible²
    // pour la vue, longueur totale² ailleurs) + mt = fraction d'ancrage.
    const tiers = { global: [], circ: [], rect: [] };
    for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const alat = _ptLat(a), alng = _ptLng(a), blat = _ptLat(b), blng = _ptLng(b);
        if (alat == null || blat == null || alng == null || blng == null) continue;
        const ax = _prjX(alng), ay = _prjY(alat);
        const bx2 = _prjX(blng), by2 = _prjY(blat);
        const d2 = (bx2 - ax) ** 2 + (by2 - ay) ** 2;
        if (d2 <= 0) continue;   // segment dégénéré (points confondus)
        const flat = _segInclDeg(bx2 - ax, by2 - ay) <= SIV_FLAT_MAX_DEG;
        const seg = { alat, alng, blat, blng, flat };
        tiers.global.push({ ...seg, r2: d2, mt: 0.5 });
        if (near) {
            if (Math.hypot((ax + bx2) / 2 - near.x, (ay + by2) / 2 - near.y) <= circR) {
                tiers.circ.push({ ...seg, r2: d2, mt: 0.5 });
            }
            if (rect) {
                // Partie VISIBLE du tronçon : une limite qui traverse le
                // cadre sans y avoir son milieu reste candidate, ancre au
                // milieu de son intersection avec le cadre.
                const cl = _clipSegRect(ax, ay, bx2, by2,
                    near.x - rect.rx, near.x + rect.rx, near.y - rect.ry, near.y + rect.ry);
                if (cl && cl.t1 > cl.t0 + 1e-9) {
                    tiers.rect.push({ ...seg, r2: d2 * (cl.t1 - cl.t0) ** 2, mt: (cl.t0 + cl.t1) / 2 });
                }
            }
        }
    }
    for (const k of Object.keys(tiers)) tiers[k].sort((x, y) => y.r2 - x.r2);
    // Lisibilité (±45° / 65 %) : dans chaque réserve, un tronçon >45°
    // cède au plus long des ≤45° s'il atteint au moins 65 % de sa longueur.
    const R2 = SIV_FLAT_MIN_RATIO * SIV_FLAT_MIN_RATIO;
    const withHead = (tier) => {
        if (!tier.length) return [];
        const flat = tier.filter(c => c.flat);
        const head = (flat[0] && flat[0].r2 >= R2 * tier[0].r2) ? flat[0] : tier[0];
        return [head, ...tier.filter(c => c !== head)];
    };
    const out = [];
    for (const tier of [withHead(tiers.rect), withHead(tiers.circ), withHead(tiers.global)]) {
        for (const c of tier) {
            if (out.length >= max) break;
            if (!out.some(o => o.alat === c.alat && o.alng === c.alng && o.blat === c.blat && o.blng === c.blng)) out.push(c);
        }
    }
    if (!out.length || !tiers.global.length) return [];
    let cx = 0, cy = 0;
    for (const p of ring) {
        if (_ptLat(p) == null || _ptLng(p) == null) continue;
        cx += _ptLng(p); cy += _ptLat(p);
    }
    const n = ring.length || 1;
    return out.map(seg => ({
        ...seg,
        mlat: seg.alat + seg.mt * (seg.blat - seg.alat),
        mlng: seg.alng + seg.mt * (seg.blng - seg.alng),
        clat: cy / n, clng: cx / n,
    }));
}

/**
 * Angle et côté INTÉRIEUR en ESPACE ÉCRAN — reçoit les points PROJETÉS
 * (Leaflet latLngToLayerPoint ou tout repère pixel x-est/y-sud).
 * Fiable par construction (retour pilote 05/10 : les maths manuelles en
 * Mercator se trompaient de côté selon le sens de parcours du tronçon).
 * @param {{x:number,y:number}} pa début du tronçon · pb fin · pc centroïde
 * @returns {{angle:number, side:number}} angle CSS ±90 (jamais à l'envers) ;
 *   side = ±1 : +1 = l'intérieur est SOUS le texte dans le repère tourné.
 */
export function sivLabelScreen(pa, pb, pc) {
    if (!pa || !pb || !pc) return { angle: 0, side: 1 };
    let ex = pb.x - pa.x, ey = pb.y - pa.y;
    let angle = Math.atan2(ey, ex) * 180 / Math.PI;
    // Texte jamais à l'envers : retournement de 180° si l'angle sort de
    // ±90 — le vecteur de lecture est inversé AVEC l'angle.
    if (angle > 90 || angle < -90) { ex = -ex; ey = -ey; angle += angle > 0 ? -180 : 180; }
    // Côté du centroïde par rapport au sens de LECTURE du texte (repère
    // écran, y vers le bas) : cross > 0 → intérieur à droite → local +Y.
    const cross = ex * (pc.y - pa.y) - ey * (pc.x - pa.x);
    return { angle, side: cross > 0 ? 1 : -1 };
}

function _baseFt(as) {
    return _limitFt(as.lowerLimit ?? as.lower) ?? 0;
}

/** Lever/coucher (minutes locales) au centroïde approximatif de la zone —
 *  alimente les plages SR/SS de l'item D (azba). null si indisponible. */
function _zoneSunTimes(as) {
    try {
        const ring = as.geometry?.coordinates?.[0];
        if (Array.isArray(ring) && ring.length && window.SunCalc) {
            let lat = 0, lon = 0;
            for (const [lo, la] of ring.slice(0, 50)) { lat += la; lon += lo; }
            const t = window.SunCalc.getTimes(Date.now(), lat / Math.min(50, ring.length), lon / Math.min(50, ring.length));
            if (t?.sunrise instanceof Date && t?.sunset instanceof Date) {
                return {
                    sr: t.sunrise.getHours() * 60 + t.sunrise.getMinutes(),
                    ss: t.sunset.getHours() * 60 + t.sunset.getMinutes(),
                };
            }
        }
    } catch {   }
    return null;
}

/** Activation NOTAM de la zone (B2/AZBA) : croise le désignateur de la
 *  zone avec les NOTAM du dossier courant (plages de l'item D en UTC,
 *  converties en heure locale par azba.js ; SR/SS calculés à la
 *  position de la zone). null sans info. */
function _activationLine(as, isFr) {
    try {
        const key = _rdpKey(as.name);
        if (!key) return '';
        const notams = getCurrentNotams();
        if (!notams.length) return '';

        const act = zoneActivation(key, notams, Date.now(), _zoneSunTimes(as));
        if (!act) return '';
        const hhmm = (s) => String(s).replace(/(\d{2})(\d{2})/g, '$1h$2');
        const ref = `${act.notam.series} ${act.notam.number}/${String(act.notam.year).slice(-2)}`;
        if (act.status === 'ACTIVE') {
            return `<span style="color:#EF4444;font-weight:700;">${isFr ? 'ACTIVE maintenant' : 'ACTIVE now'}${act.detail && act.detail !== 'H24' ? ` · ${isFr ? 'jusqu\u2019à' : 'until'} ${hhmm(act.detail.split('-')[1])}` : ''} (${escapeHtml(ref)})</span><br>`;
        }
        return `<span style="color:#F59E0B;font-weight:600;">${isFr ? 'Active aujourd\u2019hui' : 'Active today'} ${hhmm(act.detail)} (${escapeHtml(ref)})</span><br>`;
    } catch { return ''; }
}

export function _geometryToLatLngs(geometry, radiusKm = 5) {
    if (!geometry || !geometry.coordinates) return [];
    const type = geometry.type;
    const rings = [];

    if (type === 'Polygon') {

        geometry.coordinates.forEach(ring => {
            rings.push(ring.map(([lon, lat]) => [lat, lon]));
        });
    } else if (type === 'MultiPolygon') {
        geometry.coordinates.forEach(poly => {
            poly.forEach(ring => {
                rings.push(ring.map(([lon, lat]) => [lat, lon]));
            });
        });
    } else if (type === 'LineString') {

        rings.push(geometry.coordinates.map(([lon, lat]) => [lat, lon]));
    } else if (type === 'Point') {

        const [lon, lat] = geometry.coordinates;
        const ring = [];
        const R = 6378.137;
        const steps = 36;
        for (let i = 0; i <= steps; i++) {
            const brg = (i / steps) * 2 * Math.PI;
            const dLat = (radiusKm / R) * (180 / Math.PI);
            const dLon = (radiusKm / R) * (180 / Math.PI) / Math.cos(lat * Math.PI / 180);
            ring.push([lat + dLat * Math.sin(brg), lon + dLon * Math.cos(brg)]);
        }
        rings.push(ring);
    }
    return rings;
}

// ---------------------------------------------------------------------------
// Zones P — croix « XXX » intérieures : noyau géométrique PUR dans
// zone-crosses.js (SANS dépendance DOM — importé aussi par la carte
// PDF imprimable, qui ne doit pas tirer la chaîne applicative).
export { _crossSegments2D, _pZoneCrossSegments } from './zone-crosses.js';
import { _pZoneCrossSegments } from './zone-crosses.js';

function _pointInRing(lat, lng, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const lati = ring[i][0], loni = ring[i][1];
        const latj = ring[j][0], lonj = ring[j][1];
        if (((lati > lat) !== (latj > lat)) &&
            (lng < (lonj - loni) * (lat - lati) / (latj - lati) + loni)) {
            inside = !inside;
        }
    }
    return inside;
}

export function createAirspaceController(map) {
    let layerGroup = L.layerGroup().addTo(map);
    let visible = false;
    // FICHE au clic sur une zone — EN RÉSERVE (désactivée par le pilote
    // 27/09, réactivable à true). La SURBRILLANCE de clic reste active.
    const ZONE_POPUPS = false;

    // Retour pilote 27/09 : groupes d'espaces NON COCHÉS par défaut —
    // même comportement que VOR/NDB/Points VFR/Obstacles (on n'affiche
    // que ce que l'on coche dans le menu « Espaces »).
    let activeGroups = new Set();
    let lastItems = null;                                          // rejouer sans refetch
    let loaded = false;
    let controlsEl = null;
    let lastBboxKey = null;

    let highlighted = null;
    let openZonePopup = null;   // fiche de zone ouverte (bascule au 2e clic)
    let openZonePoly = null;
    let polyMeta = new Map();
    // Bandes intérieures « carte OACI » : [{ poly, ring }] — l'inset (px →
    // mètres selon le zoom) est recalculé à chaque zoomend.
    let bandLayers = [];
    // Croix « XXX » des zones P : [{ poly, ring }] — mêmes règles de
    // recalcul au zoom que les bandes (updateCrosses).
    let crossLayers = [];
    // Étiquettes SIV (règle 07/10) : descripteurs par zone (posés au
    // rendu) + marqueurs posés pour la vue COURANTE, ré-posés à chaque
    // moveend/zoomend (_placeSivLabels).
    let sivLabelZones = [];
    let sivLabelMarkers = [];

    let _loadEpoch = 0;   // annule les rendus d'un chargement dépassé (pan rapide)

    async function loadForBounds(bounds) {
        const epoch = ++_loadEpoch;
        let minLat = Math.floor(bounds.getSouth()), minLon = Math.floor(bounds.getWest());
        let maxLat = Math.ceil(bounds.getNorth()), maxLon = Math.ceil(bounds.getEast());
        // Les sources (cellules 1° servies par l'hébergeur + base SIA locale)
        // n'ont AUCUNE limite de bbox : la grille suit la vue entière — plus
        // d'ancrage à une fenêtre 5° héritée de l'API openAIP (à bas zoom,
        // la moitié de la carte restait vierge). Seul garde-fou : un cap de
        // cellules, réduit SYMÉTRIQUEMENT autour du centre (comme des
        // tuiles : on couvre d'abord là où l'on regarde) pour que les vues
        // continentales (z≤5) ne déploient pas des centaines de fetchs et
        // des milliers de polygones d'un coup.
        const spanLat = maxLat - minLat, spanLon = maxLon - minLon;
        if (spanLat * spanLon > MAX_VIEW_CELLS) {
            const s = Math.sqrt(MAX_VIEW_CELLS / (spanLat * spanLon));
            const cutLat = Math.floor(spanLat * (1 - s) / 2);
            const cutLon = Math.floor(spanLon * (1 - s) / 2);
            minLat += cutLat; maxLat -= cutLat;
            minLon += cutLon; maxLon -= cutLon;
        }
        const viewKey = `${minLat}_${minLon}_${maxLat}_${maxLon}`;
        if (viewKey === lastBboxKey && loaded) return;

        // SOURCE FICHIER MONDIALE : la grille de cellules 1° de la vue est
        // chargée depuis NOTRE serveur (cache IndexedDB 7 j — un déplacement
        // en terrain connu n'importe plus rien). Les cellules SANS fichier
        // (404 : pas encore crawlées) passent par l'API en repli, par tuiles
        // ≤ 5° à travers la file sérialisée.
        const { items: fileItems, missing } = await _loadCellsGrid(minLat, minLon, maxLat, maxLon);
        if (epoch !== _loadEpoch) return;
        lastBboxKey = viewKey; loaded = true;

        const byId = new Map();
        const absorb = (items) => {
            for (const it of (items || [])) byId.set(it._id ?? JSON.stringify(it.name) + byId.size, it);
        };
        absorb(fileItems);
        if (byId.size) {
            lastItems = dropZrt([...byId.values()]);
            _render(lastItems);
        }

        if (missing.length) {
            const mLat0 = Math.min(...missing.map(c => c[0]));
            const mLat1 = Math.max(...missing.map(c => c[0])) + 1;
            const mLon0 = Math.min(...missing.map(c => c[1]));
            const mLon1 = Math.max(...missing.map(c => c[1])) + 1;
            // Repli API en TUILES ≤ 5° (limite openAIP), à travers la file
            // sérialisée : la zone manquante peut maintenant être plus large
            // que 5° puisque la vue n'est plus clampée.
            for (let lat = mLat0; lat < mLat1; lat += 5) {
                for (let lon = mLon0; lon < mLon1; lon += 5) {
                    const items = await fetchOpenAipItems(`${BASE_URL}?bbox=${lon},${lat},${Math.min(lon + 5, mLon1)},${Math.min(lat + 5, mLat1)}&limit=200`);
                    if (epoch !== _loadEpoch) return;   // la vue a changé : abandonne
                    if (items) absorb(items);
                    if (byId.size) {
                        lastItems = dropZrt([...byId.values()]);
                        _render(lastItems);
                    }
                }
            }
        }
    }

    // Largeur de bande AU ZOOM courant — COTES PILOTE 27/09 (badge debug) :
    //   z11+ = 100 % (référence) ; z10 = 90 % ; z9 = 85 % ; z8 = 70 % ;
    //   z7 = 50 % ; z6 et moins = PAS de bande (trait seul).
    const ZOOM_BAND_SCALE = { 7: 0.5, 8: 0.7, 9: 0.85, 10: 0.9 };
    function _bandWidth(bandW) {
        const z = map.getZoom();
        const f = z <= 6 ? 0 : (ZOOM_BAND_SCALE[z] ?? 1);
        return f ? bandW * f : 0;
    }

    // Clip SVG « moitié intérieure » : clipPath = le contour de la zone,
    // appliqué au trait épais posé sur ce même contour. Le 'd' du clip est
    // re-synchronisé après chaque reprojection Leaflet (zoomend/moveend).
    let _clipSeq = 0;
    function _clipBandInside(band, ring) {
        const el = band._path;
        if (!el || !el.ownerSVGElement) return;   // renderer canvas : pas de clip
        const svg = el.ownerSVGElement;
        const NS = 'http://www.w3.org/2000/svg';
        let defs = svg.querySelector('defs');
        if (!defs) { defs = document.createElementNS(NS, 'defs'); svg.insertBefore(defs, svg.firstChild); }
        const cp = document.createElementNS(NS, 'clipPath');
        cp.id = 'oaci-band-clip-' + (++_clipSeq);
        const p = document.createElementNS(NS, 'path');
        cp.appendChild(p);
        defs.appendChild(cp);
        el.setAttribute('clip-path', 'url(#' + cp.id + ')');
        band._oaciClipEl = cp;        // l'ÉLÉMENT clipPath (purgé au re-rendu)
        band._oaciClipPath = p;
        _syncClipD(band);
    }

    function _syncClipD(band) {
        if (!band?._oaciClipPath || !band._path) return;
        const d = band._path.getAttribute('d');
        if (d) band._oaciClipPath.setAttribute('d', d);
    }

    function updateBands() {
        bandLayers.forEach(b => {
            const w = _bandWidth(b.bandW);
            if (w) b.poly.setStyle({ weight: w, opacity: 0.5 });
            else b.poly.setStyle({ opacity: 0 });   // z6- : pas de bande
            // Leaflet a reprojeté les 'd' : le clip suit le même tracé.
            _syncClipD(b.poly);
        });
    }

    // Cotes ÉCRAN des croix de zones P (px) : diagonale de la croix, pas de
    // la rangée, décalage vers l'intérieur, épaisseur du trait. Pilote
    // 30/09 : les croix SE TOUCHENT entre elles (pas = size·√½), SONT EN
    // CONTACT avec la limite (inset = demi-emprise + un cheveu couvert par
    // l'épaisseur du trait — contact peint, jamais de franchissement) et
    // leur trait a la MÊME ÉPAISSEUR que la limite (lineW 1.2).
    const P_CROSS_PX = { size: 12, spacing: 12 * Math.SQRT1_2, inset: 12 * Math.SQRT1_2 / 2 + 0.3, weight: 1.2 };
    // Spécification en MÈTRES au zoom courant (mêmes facteurs d'échelle
    // que les bandes : rien à z6-, 50 % à z7…) — null = pas de croix.
    function _crossSpec() {
        const z = map.getZoom();
        const f = z <= 6 ? 0 : (ZOOM_BAND_SCALE[z] ?? 1);
        if (!f) return null;
        const mpp = 156543.03392 * Math.cos(map.getCenter().lat * Math.PI / 180) / 2 ** z;
        return {
            size: P_CROSS_PX.size * f * mpp,
            spacing: P_CROSS_PX.spacing * f * mpp,
            inset: P_CROSS_PX.inset * f * mpp,
        };
    }
    function updateCrosses() {
        const spec = _crossSpec();
        for (const c of crossLayers) {
            if (spec) {
                c.poly.setLatLngs(_pZoneCrossSegments(c.ring, spec, c.slash));
                c.poly.setStyle({ opacity: 0.95 });
            } else {
                c.poly.setStyle({ opacity: 0 });   // z6- : trait seul
            }
        }
    }

    function _render(items) {
        // Retire les clipPath SVG des bandes du rendu précédent (sinon ils
        // s'accumulent dans <defs> à chaque re-rendu — l'élément clipPath
        // ENTIER, pas seulement son path enfant).
        bandLayers.forEach(b => { b.poly?._oaciClipEl?.remove(); });
        layerGroup.clearLayers();
        polyMeta.clear();
        bandLayers = [];
        crossLayers = [];
        sivLabelZones = [];
        sivLabelMarkers = [];   // clearLayers les a déjà retirés de la carte
        highlighted = null;
        if (!Array.isArray(items)) return;

        const isFr = state.lang === 'fr';
        let count = 0;
        // Anti-superposition SIV (retour pilote 27/09) : la même limite
        // dessinée deux fois (doublon SIA/openAIP du même SIV) double les
        // tirets. Signature géométrique par anneau : un SIV dont le tracé
        // est déjà dessiné (par lui-même ou une autre zone) est sauté.
        const ringSigs = new Set();
        const ringSig = ring => ring.map(pt => pt[0].toFixed(4) + ',' + pt[1].toFixed(4)).join(';');

        items.forEach(as => {

            // A8 (audit 27/09) : les R/D/P « toujours visibles » (consigne
            // 20/09) échappent aussi au filtre de plancher — l'ancien ordre
            // faisait disparaître une R/D/P 6000-9500 de la carte.
            if (!isRdpZone(as.name || as.designator)) {
                const baseFt = _baseFt(as);
                if (baseFt > MAX_BASE_FT) return;
            }

            // Zones ADMINISTRATIVES nationales (FIR, UIR, LTA « FRANCE »…)
            // tracées comme de grands cadres orange : inutiles en VFR —
            // on ne les dessine pas du tout.
            if (/\bFIR\b|\bUIR\b|\bLTA\b/.test(String(as.name || as.designator || '').toUpperCase())) return;
            // Pareil, par numéro openAIP : FIR (10), UIR (11) et secteurs
            // ACC (27) dont le nom ne contient pas toujours « FIR »
            // (ex. « LRBB », « POLARIS ACC »).
            if (!as._sia && (as.type === 10 || as.type === 11 || as.type === 27)) return;

            const kind = _decodeAirspace(as);
            // CTA SUPPRIMÉES (retour pilote 28/09) : pas d'intérêt pour le
            // vol VFR — jamais tracées, quelque soit l'état des cases.
            if (kind.kind === 'CTA') return;
            if (!activeGroups.has(_KIND_TO_GROUP[kind.kind] || 'autres')) return;
            const style = AIRSPACE_STYLE[kind.kind] || AIRSPACE_STYLE.OTHER;
            // B2 v2 (arbitrage pilote 13/09) : zone à activation « par
            // NOTAM » (champ hor SIA) sans AUCUNE activation aujourd'hui
            // dans le dossier → POINTILLÉ (représentation SIV), couleur
            // inchangée. H24, hor indéterminé (HX…) et dossier non chargé
            // restent en trait plein — pas d'info ≠ inactive.
            const notams = getCurrentNotams();
            const activeToday = notams.length === 0
                || zoneActiveToday({ hor: as.hor, key: _rdpKey(as.name) }, notams, Date.now(), _zoneSunTimes(as));
            const st = activeToday ? style : { ...style, dashArray: '8 5' };
            const radiusKm = (as.radius && typeof as.radius.value === 'number') ? as.radius.value : 5;
            const rings = _geometryToLatLngs(as.geometry, radiusKm);

            const name = as.name || as.designator || style.label;
            const lower = _limitTxt(as.lowerLimit ?? as.lower) ?? 'SFC';
            const upper = _limitTxt(as.upperLimit ?? as.upper) ?? '∞';
            const cls = kind.classLetter;

            const clsDisplay = /^[A-G]$/.test(cls) ? ` · classe ${cls}` : '';
            // Fréquences openAIP (SIV « XX INFORMATION », CTR…) : affichées
            // dans l'infobulle et le popup quand elles sont renseignées —
            // une correction manuelle (freq-overrides.json, par INDICATIF)
            // prime sur la valeur openAIP.
            const freqTxt = (Array.isArray(as.frequencies) ? as.frequencies : [])
                .filter(f => f && f.value)
                .map(f => {
                    const fixed = f.name ? getServiceFreq(f.name) : null;
                    return `${fixed || f.value}${f.name ? ` ${escapeHtml(f.name)}` : ''}`;
                })
                .join('<br>');
            const tooltip = `<strong>${escapeHtml(name)}</strong><br>
                <span style="color:${st.color};font-weight:700;">${st.label}</span>${clsDisplay}<br>
                ${as.activity ? `<span style="font-style:italic;">${escapeHtml(as.activity)}</span><br>` : ''}${as.hor ? `<span style="font-style:italic;">${escapeHtml(horLabel(as.hor, isFr, as.horTxt))}</span><br>` : ''}${_activationLine(as, isFr)}${isFr ? 'Alt.' : 'Alt.'}: ${lower} → ${upper}
                ${freqTxt ? `<br><span style="font-family:'DM Mono',monospace;">${freqTxt}</span>` : ''}`;

            // Étiquette SIV : posée avec le PREMIER anneau réellement
            // tracé de la zone (une seule — cf. boucle).
            let sivLabelDone = false;
            rings.forEach((ring, ringIdx) => {
                if (ring.length < 2) return;
                const sig = ringSig(ring);
                if (kind.kind === 'SIV' && ringSigs.has(sig)) return;   // doublon : déjà tracé
                ringSigs.add(sig);                // Pointillé du jour (zones actives) : SIV court, CTR LONG ;
                // zone NON active ce jour → pointillé court « 8 5 » (B2 v2).
                const finalDash = activeToday ? st.dashArray : (st.dashArray || '8 5');
                // HALO SOUS POINTILLÉ SUPPRIMÉ (retour pilote 27/09 : « on
                // dirait qu'il y a une ligne translucide en dessous ») —
                // l'ancien halo (09/09, contre les trous bouchés par une
                // limite voisine) ne se justifie plus avec des traits fins.
                // Bande intérieure « carte OACI » (retours pilote 27/09) :
                // inset du contour, épaisseur px constante recalculée au
                // zoom (updateBands) ; couleur de famille à OPACITÉ FIXE
                // 50 %, largeur ×2 (retour pilote 27/09 nuit). Zones
                // actives seulement (CTR pointillé long : bande quand
                // même ; SIV : pas de bande).
                if (st.bandW && activeToday) {
                    // Bande ÉPOUSANT la limite (retour pilote 27/09 : « ne
                    // suivent pas correctement les lignes pleines » —
                    // l'inset par sommets pincé les angles) : le trait est
                    // posé SUR le contour, épaisseur bandW, puis ROGNÉ au
                    // polygone (clipPath SVG) → seule la moitié INTÉRIEURE
                    // est peinte, collée à la limite en tout point.
                    const w = _bandWidth(st.bandW || 12);
                    if (w) {
                        const band = L.polygon(ring, {
                            stroke: true, color: st.color, weight: w,
                            opacity: 0.5,   // 50 % (retour pilote 27/09)
                            fill: false, interactive: false,
                            lineCap: 'butt', lineJoin: 'round',
                        });
                        layerGroup.addLayer(band);
                        _clipBandInside(band, ring);
                        bandLayers.push({ poly: band, bandW: st.bandW || 12 });
                    }
                }
                // Zones P : croix « XXX » · zones R/D/CBA : HACHURES
                // « ////// » (pilote 30/09, même moteur) — une SEULE
                // multi-polyligne par anneau (2 segments par croix, 1 par
                // hachure), cotes recalculées au zoom comme les bandes.
                // Jamais interactive : le contour porte la souris et les
                // infobulles.
                if (st.crosses || st.slashes) {
                    const slash = !!st.slashes;
                    const spec = _crossSpec();
                    const xl = L.polyline(spec ? _pZoneCrossSegments(ring, spec, slash) : [], {
                        color: st.color, weight: P_CROSS_PX.weight,
                        opacity: spec ? 0.95 : 0,
                        interactive: false, lineCap: 'butt',
                    });
                    layerGroup.addLayer(xl);
                    crossLayers.push({ poly: xl, ring, slash });
                }
                const poly = L.polygon(ring, {
                    color: st.line || st.color,   // trait FIN de limite (carte OACI)
                    weight: st.lineW || st.weight,
                    fillColor: st.color,
                    fillOpacity: 0,   // remplissage supprimé (retour pilote) — 0 garde la zone interactive
                    dashArray: finalDash,   // SIV court / CTR long ; zone non active ce jour
                    interactive: true,

                });

                poly.bindTooltip(tooltip, { sticky: true, direction: 'top' });

                poly.on('click', (e) => {
                    L.DomEvent.stopPropagation(e);
                    // SURBRILLANCE conservée (retour pilote 27/09) ; la
                    // FICHE est désactivée (« cadres à supprimer pour le
                    // moment ») — RÉSERVE : ZONE_POPUPS=true rétablit la
                    // fiche + zones empilées telles quelles.
                    _highlightPoly(poly);
                    if (!ZONE_POPUPS) return;
                    const latlng = e.latlng;
                    // 2e clic sur la même zone alors que sa fiche est
                    // ouverte → on la FERME (bascule), on ne la rouvre pas.
                    if (openZonePoly === poly && openZonePopup) {
                        map.closePopup(openZonePopup);
                        return;
                    }
                    let stacked = _findStackedAt(latlng.lat, latlng.lng);
                    if (!stacked.length) stacked = [{ poly, ...(polyMeta.get(poly) || {}) }];
                    if (stacked.length) {
                        _showStackPopup(latlng, stacked, isFr, poly);
                    }
                });

                polyMeta.set(poly, {
                    ring, style: st, tooltip,

                    summary: `${st.label} — ${escapeHtml(name)} (${lower} → ${upper})`,
                });
                layerGroup.addLayer(poly);
                count++;

                // Étiquettes SIV (retour pilote 05/10) et TMA (retour pilote
                // 07/10 soir, « même principe ») : UNE par zone, posée sur
                // la limite la plus longue VISIBLE, CÔTÉ INTÉRIEUR, suivant
                // l'angle du tronçon. SIV : nom (+ fréquence) puis limites
                // (« SIV IROISE 1 (135.830) » / « SFC → FL115 »). TMA :
                // « [D] TMA RENNES » puis « FL065 - 3500 » centré (plafond
                // - plancher, unités compactes — _tmaLabelText), le texte
                // ÉCRIT EN ARC quand la limite courbe (arcs DME densifiés).
                // Affichées à partir de z9 SEULEMENT (retour pilote 05/10
                // soir). Tout dérive de la base chargée : l'étiquette suit
                // chaque changement de lot AIRAC.
                // Règle 07/10 (« SIV NANTES 2.1 jamais dans le cadre ») :
                // le tronçon est choisi PAR RAPPORT À LA VUE COURANTE
                // (plus long DANS la vue — cf. _placeSivLabels), et
                // re-choisi à chaque déplacement : ici on n'enregistre
                // qu'un DESCRIPTEUR par zone ; la pose effective (et son
                // rafraîchissement moveend/zoomend) vit dans
                // _placeSivLabels.
                if ((kind.kind === 'SIV' || (TMA_LABELS_ON && kind.kind === 'TMA')) && !sivLabelDone && ring.length >= 3) {
                    sivLabelDone = true;
                    if (kind.kind === 'SIV') {
                        const own = (Array.isArray(as.frequencies) ? as.frequencies : [])
                            .find((f) => f && f.value);
                        const fq = own ? String(own.name ? (getServiceFreq(own.name) || own.value) : own.value) : null;
                        const nom = /^SIV\b/i.test(name) ? name : `SIV ${name}`;
                        sivLabelZones.push({ ring, nom, fq, lower, upper, type: 'SIV' });
                    } else {
                        const { l1, l2 } = _tmaLabelText(cls, name, lower, upper);
                        sivLabelZones.push({ ring, l1, l2, type: 'TMA' });
                    }
                }
            });
        });

        _placeSivLabels();

        if (controlsEl) {
            const badge = controlsEl.querySelector('.airspace-count');
            if (badge) {
                badge.textContent = count > 0 ? `${count}` : '';
                badge.style.display = count > 0 ? 'inline-block' : 'none';
            }
        }
    }

    // Étiquettes SIV posées/ré-posées pour la vue COURANTE (règle pilote
    // 07/10) : une zone entièrement cadrée garde son tronçon le plus long
    // (choix 05/10 inchangé) ; un secteur géant qui déborde de la vue
    // (SIV NANTES 2.1 : 3° de longitude, ancre à 90 km de Nantes) ancre
    // son étiquette près du centre de la vue. Rejouée à chaque moveend /
    // zoomend via onMapMove — loadForBounds sort tôt quand la bbox
    // quantifiée au degré n'a pas changé, un re-rendu complet ne suivrait
    // donc PAS les pans fins : c'est ce re-placement dédié qui fait
    // « suivre » l'étiquette (même mécanisme que updateBands/updateCrosses).
    function _placeSivLabels() {
        for (const m of sivLabelMarkers) layerGroup.removeLayer(m);
        sivLabelMarkers = [];
        if (!sivLabelZones.length || map.getZoom() < 9) return;
        const ctr = map.getCenter();
        const b = map.getBounds();
        // Rayon de qualification = demi-étendues de la vue + 20 % de
        // marge PAR AXE (une carte large et basse doit préférer un
        // tronçon DANS le cadre — même plus court — à un tronçon plus
        // long mais hors champ au nord/sud).
        const halfLon = (_prjX(b.getEast()) - _prjX(b.getWest())) / 2;
        const halfLat = (_prjY(b.getNorth()) - _prjY(b.getSouth())) / 2;
        const VIEW = { rx: 1.2 * halfLon, ry: 1.2 * halfLat };
        // Effet de bord de la règle 07/10 : une vue posée ENTRE deux
        // secteurs voisins attire leurs étiquettes sur les limites proches
        // — qui se superposent (constaté QA : IROISE 1 + NANTES 1 empilées
        // autour de Vannes ; NANTES 2.1 + RENNES SUD A à 17 px sur leur
        // frontière commune au nord de Nantes). Anti-collision : posées de
        // la plus PROCHE du centre vers la plus lointaine, les étiquettes
        // en collision GLISSENT LE LONG de leur propre tronçon (voir la
        // boucle ci-dessous) plutôt que de disparaître — un secteur sans
        // nom est pire qu'une étiquette légèrement décalée.
        const centerPt = map.latLngToContainerPoint(ctr);
        const cands = [];
        for (const z of sivLabelZones) {
            // Classement des tronçons (vue → cercle → global, lisibilité
            // appliquée en tête) : la pose essaie les SUIVANTS quand le
            // gagnant ne peut pas héberger le cadre dans la zone.
            const edges = sivLabelEdgeAll(z.ring, ctr, VIEW, 4);
            if (!edges.length) continue;
            let sc = null, pt = null;
            for (const e of edges) {
                // Angle + côté en ESPACE ÉCRAN par projection réelle
                // (retour pilote 05/10 : NANTES 1/RENNES SUD A se
                // retrouvaient dehors — les maths manuelles en
                // Mercator se trompaient de côté).
                sc = sivLabelScreen(
                    map.latLngToLayerPoint([e.alat, e.alng]),
                    map.latLngToLayerPoint([e.blat, e.blng]),
                    map.latLngToLayerPoint([e.clat, e.clng]),
                );
                pt = map.latLngToContainerPoint([e.mlat, e.mlng]);
                break;
            }
            if (!sc || !pt) continue;
            cands.push({
                z, edges, sc0: sc, pt0: pt,
                dCenter: Math.hypot(pt.x - centerPt.x, pt.y - centerPt.y),
            });
        }
        cands.sort((a, c) => a.dCenter - c.dCenter);
        // HTML du bloc droit (SIV : nom+fréquence / limites fléchées ;
        // TMA : « [D] TMA RENNES » / « FL065 - 3500 » centré).
        const labelHtml = (z, deg, ty) => {
            if (z.type === 'TMA') {
                return `<div class="siv-lab tma-lab" style="transform: rotate(${deg.toFixed(1)}deg) translate(-50%, ${ty}px);">`
                    + `<span>${escapeHtml(z.l1)}</span>`
                    + `<span class="siv-lab-lim tma-lab-lim">${escapeHtml(z.l2)}</span>`
                    + `</div>`;
            }
            return `<div class="siv-lab" style="transform: rotate(${deg.toFixed(1)}deg) translate(-50%, ${ty}px);">`
                + `<span>${escapeHtml(z.nom)}${z.fq ? ` <span class="siv-lab-f">(${escapeHtml(z.fq)})</span>` : ''}</span>`
                + `<span class="siv-lab-lim">${escapeHtml(z.lower)} → ${escapeHtml(z.upper)}</span>`
                + `</div>`;
        };
        // Étiquette TMA EN ARC : chemine l'anneau autour de l'ancre sur la
        // longueur du texte et écrit le long (SVG textPath), SANS FOND ni
        // capsule (retour pilote 07/10 ~20:00 : l'arrière-plan masque la
        // carte) — le halo du texte assure la lisibilité. Null si la
        // limite est droite (bloc droit) ou si l'arc sort de la zone.
        let _arcUid = 0;
        const tmaArcIcon = (z, e, t, side, W) => {
            const n = z.ring.length;
            let idx = -1;
            for (let i = 0; i < n; i++) {
                const a = z.ring[i], b = z.ring[(i + 1) % n];
                if (_ptLat(a) === e.alat && _ptLng(a) === e.alng
                    && _ptLat(b) === e.blat && _ptLng(b) === e.blng) { idx = i; break; }
            }
            if (idx < 0) return null;
            const P = z.ring.map(p => map.latLngToContainerPoint([_ptLat(p), _ptLng(p)]));
            const anchorPx = map.latLngToContainerPoint([
                e.alat + t * (e.blat - e.alat), e.alng + t * (e.blng - e.alng),
            ]);
            // chaîne de sommets symétrique autour de l'ancre, COUPÉE À LA
            // DISTANCE EXACTE (W+16)/2 de chaque côté — les sommets entiers
            // d'une limite aux segments longs étalaient la capsule sur des
            // centaines de px de plus que le texte (retour pilote 19:21 :
            // « longs traits épais bleus »).
            const half = (W + 16) / 2;
            const walk = (startIdx, dir) => {
                const pts = [];
                let need = half, i = startIdx, cur = anchorPx, guard = 0;
                while (need > 0 && guard++ <= n) {
                    const p = P[i];
                    const d = Math.hypot(p.x - cur.x, p.y - cur.y);
                    if (d <= need) {
                        pts.push(p);
                        need -= d; cur = p; i = (i + dir + n) % n;
                    } else {
                        const r = need / d;
                        pts.push({ x: cur.x + (p.x - cur.x) * r, y: cur.y + (p.y - cur.y) * r });
                        need = 0;
                    }
                }
                return pts;
            };
            const back = walk(idx, -1).reverse();
            const fwd = walk((idx + 1) % n, 1);
            const chain = [...back, anchorPx, ...fwd];
            if (chain.length < 3 || !_isArcPts(chain)) return null;   // limite droite → bloc droit
            // sens de lecture (jamais à l'envers)
            const c0 = chain[0], c1 = chain[chain.length - 1];
            const head = Math.atan2(c1.y - c0.y, c1.x - c0.x) * 180 / Math.PI;
            if (head > 90 || head < -90) chain.reverse();
            // normales intérieures (côté du centroïde au droit de la lecture)
            const normals = chain.map((p, j) => {
                const a = chain[Math.max(0, j - 1)], b = chain[Math.min(chain.length - 1, j + 1)];
                const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
                return { x: -dy / l * side, y: dx / l * side };
            });
            const offset = (d) => chain.map((p, j) => ({
                x: p.x + normals[j].x * d, y: p.y + normals[j].y * d,
            }));
            // métriques du bloc droit (lignes 13+12) — l'ARRIERE-PLAN EST
            // SUPPRIMÉ (retour pilote 07/10 ~20:00) : plus de capsule, le
            // texte nu suit la courbe avec son halo (paint-order).
            const d1 = 5 + 11.5, d2 = 5 + 27;
            const line1 = offset(d1), line2 = offset(d2);
            // sécurité containment : milieux + extrémités de la ligne 1 dans la zone
            for (const q of [line1[0], line1[Math.floor(line1.length / 2)], line1[line1.length - 1]]) {
                const ll = map.containerPointToLatLng(q);
                if (!_pointInRing(ll.lat, ll.lng, z.ring)) return null;
            }
            const m = 10;   // texte + halo
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (const p of [...line1, ...line2]) { x0 = Math.min(x0, p.x - m); y0 = Math.min(y0, p.y - m); x1 = Math.max(x1, p.x + m); y1 = Math.max(y1, p.y + m); }
            const w = Math.ceil(x1 - x0), h = Math.ceil(y1 - y0);
            const to = (pts) => pts.map((p, j) => `${j ? 'L' : 'M'}${(p.x - x0).toFixed(1)},${(p.y - y0).toFixed(1)}`).join('');
            const uid = 'tmaArc' + (++_arcUid);
            const tl = map.containerPointToLatLng({ x: x0, y: y0 });
            return {
                tl: [tl.lat, tl.lng],
                icon: L.divIcon({
                    className: 'siv-lab-pin',
                    iconSize: [w, h], iconAnchor: [0, 0],
                    html: `<svg class="tma-arc" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
                        + `<path id="${uid}1" d="${to(line1)}" fill="none"/>`
                        + `<path id="${uid}2" d="${to(line2)}" fill="none"/>`
                        + `<text class="t1"><textPath href="#${uid}1" startOffset="50%" text-anchor="middle">${escapeHtml(z.l1)}</textPath></text>`
                        + `<text class="t2"><textPath href="#${uid}2" startOffset="50%" text-anchor="middle">${escapeHtml(z.l2)}</textPath></text>`
                        + `</svg>`,
                }),
            };
        };
        const placed = [];
        for (const c of cands) {
            const z = c.z;
            // Pose provisoire sur le tronçon gagnant pour MESURER le bloc
            // réel (largeur/hauteur selon le texte), puis recherche — sur
            // les tronçons du classement × COULISSEMENT LE LONG du tronçon
            // — de la position qui garde les 4 COINS DU CADRE DANS LA
            // ZONE **ET DANS LE CADRE DE LA CARTE** (retour pilote 07/10
            // 17:54 : l'étiquette de RENNES SUD A restait collée à sa
            // limite ouest en se laissant couper par le bord au lieu de
            // sauter sur une limite encore visible), l'écart aux voisines
            // ensuite. Priorités : contenu dans sa zone > contenu dans le
            // cadre > tronçon mieux classé > loin des voisines (≥150 px).
            // RÈGLE PILOTE 07/10 (17:37) : le cadre reste COLLÉ À SA
            // LIGNE DE RÉFÉRENCE (5 px) et COULISSE LE LONG — JAMAIS de
            // retrait perpendiculaire qui l'en décolle. En dernier
            // recours, la position la moins sortie l'emporte quand même :
            // un secteur sans nom est pire qu'un cadre légèrement en
            // surplomb.
            const first = c.edges[0];
            let sc = c.sc0;
            let lab = L.marker([first.mlat, first.mlng], {
                icon: L.divIcon({
                    className: 'siv-lab-pin', iconSize: [0, 0],
                    html: labelHtml(z, sc.angle, sc.side > 0 ? 5 : -(5 + 35)),
                }),
                interactive: false,
                keyboard: false,
                // DEVANT tout (retour pilote 07/10 soir) : au-dessus des
                // pastilles terrain/GPS (zIndexOffset 1000) et des points
                // radio — l'ancien -300 les passait dessous.
                zIndexOffset: 1200,
            });
            layerGroup.addLayer(lab);
            sivLabelMarkers.push(lab);
            // Garde-fou : une zone aux données surprenantes ne doit JAMAIS
            // interrompre la pose des autres (l'étiquette provisoire déjà
            // posée reste affichée).
            try {
            const el = lab.getElement()?.querySelector('.siv-lab');
            const W = el ? el.offsetWidth : ((z.type === 'TMA' ? z.l1.length : z.nom.length) * 8 + 46);
            const H = el ? el.offsetHeight : 34;
            let pick = null;
            const sz = map.getSize();
            // LIGNE DE ROUTE du plan de vol (retour pilote 09/10 : AUCUNE
            // étiquette ne doit se superposer à la ligne du PDV) : tronçons
            // projetés en écran, distance point→segment ≤ 12 px = contact.
            const routeSegs = (Array.isArray(window.__routePts) ? window.__routePts : [])
                .map(p => map.latLngToContainerPoint(p));
            const segs = [];
            for (let i = 0; i + 1 < routeSegs.length; i++) segs.push([routeSegs[i], routeSegs[i + 1]]);
            const distSeg = (px, py, a, b) => {
                const dx = b.x - a.x, dy = b.y - a.y;
                const l2 = dx * dx + dy * dy || 1;
                const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2));
                return Math.hypot(px - a.x - t * dx, py - a.y - t * dy);
            };
            const touchesRoute = (px, py) => segs.some(([a, b]) => distSeg(px, py, a, b) <= 12);
            // Comparaison : SOMME des défauts (coins hors zone + coins hors
            // cadre + coins sur la route) — lisibilité et appartenance
            // pèsent égal : une étiquette 100 % dans sa zone mais coupée à
            // 90 % par le bord (illusible, « absente » pour le pilote,
            // 07/10 18:07) perd contre une étiquette entièrement lisible
            // qui dépasse un peu de la pointe de sa zone. Ensuite : le
            // moins coupé par le bord, puis le tronçon le mieux classé,
            // puis l'écart aux voisines.
            const badness = (c) => c.out + c.frame + c.route;
            const better = (a, b) => !b || badness(a) < badness(b)
                || (badness(a) === badness(b) && a.route < b.route)
                || (badness(a) === badness(b) && a.route === b.route && a.frame < b.frame)
                || (badness(a) === badness(b) && a.route === b.route && a.frame === b.frame && a.k < b.k)
                || (badness(a) === badness(b) && a.route === b.route && a.frame === b.frame && a.k === b.k && a.gap > b.gap);
            search: for (let k = 0; k < c.edges.length; k++) {
                const e = c.edges[k];
                const sc2 = sivLabelScreen(
                    map.latLngToLayerPoint([e.alat, e.alng]),
                    map.latLngToLayerPoint([e.blat, e.blng]),
                    map.latLngToLayerPoint([e.clat, e.clng]),
                );
                if (!sc2) continue;
                // Écart à la limite FIXE : 5 px (retour pilote 05/10 soir,
                // repris 07/10 17:37 — le cadre ne s'en décolle jamais).
                const ty = sc2.side > 0 ? 5 : -(5 + 35);
                const th = sc2.angle * Math.PI / 180, cos = Math.cos(th), sin = Math.sin(th);
                const pinAt = (t) => {
                    const lat = e.alat + t * (e.blat - e.alat);
                    const lng = e.alng + t * (e.blng - e.alng);
                    const p = map.latLngToContainerPoint([lat, lng]);
                    return { lat, lng, x: p.x, y: p.y };
                };
                // Coins écran du cadre (transform-origin 0 0 à l'ancre,
                // css .siv-lab) : hors zone (via lat/lng) ET hors cadre
                // de la carte (px vs taille de la carte).
                const cornersOut = (pin) => {
                    let out = 0, frame = 0, route = 0;
                    for (const [x, y] of [[0, 0], [W, 0], [W, H], [0, H], [W / 2, H / 2]]) {
                        const lx = x - W / 2, ly = y + ty;
                        const px = pin.x + lx * cos - ly * sin;
                        const py = pin.y + lx * sin + ly * cos;
                        if (px < 0 || px > sz.x || py < 0 || py > sz.y) frame++;
                        const ll = map.containerPointToLatLng({ x: px, y: py });
                        if (!_pointInRing(ll.lat, ll.lng, z.ring)) out++;
                        if (segs.length && touchesRoute(px, py)) route++;
                    }
                    return { out, frame, route };
                };
                // Coulissement fin autour de l'ancre visible (mt = milieu
                // de la partie visible du tronçon — pas forcément 0,5).
                const tGrid = [...new Set([0, 0.05, -0.05, 0.1, -0.1, 0.15, -0.15, 0.2, -0.2, 0.25, -0.25,
                    0.3, -0.3, 0.35, -0.35, 0.4, -0.4, 0.45, -0.45]
                    .map(o => Math.min(0.96, Math.max(0.04, e.mt + o))))];
                for (const t of tGrid) {
                    const pin = pinAt(t);
                    const { out, frame, route } = cornersOut(pin);
                    const gap = placed.length
                        ? Math.min(...placed.map(p => Math.hypot(p.x - pin.x, p.y - pin.y)))
                        : Infinity;
                    const base = { k, t, out, frame, route, gap, pin, deg: sc2.angle, ty, edge: e, side: sc2.side };
                    if (out === 0 && frame === 0 && route === 0 && gap >= 150) { pick = base; break search; }
                    if (better(base, pick)) pick = base;
                }
            }
            // Cadre coupé à ≥3 coins par le bord de la carte = lambeau
            // illisible (retour pilote 07/10 : « lisible ou rien ») : on ne
            // pose PAS l'étiquette à ce cadrage — elle revient dès que la
            // limite de la zone redevient visible.
            if (pick.frame >= 3) {
                layerGroup.removeLayer(lab);
                sivLabelMarkers.pop();
                continue;
            }
            if (pick.k !== 0 || pick.t !== first.mt) {
                lab.setLatLng([pick.pin.lat, pick.pin.lng]);
                lab.setIcon(L.divIcon({ className: 'siv-lab-pin', iconSize: [0, 0], html: labelHtml(z, pick.deg, pick.ty) }));
            }
            // TMA : limite courbe → l'étiquette ÉPAUSE la courbe (textPath
            // + capsule en arc) au lieu du bloc droit posé sur la corde.
            if (z.type === 'TMA') {
                const arc = tmaArcIcon(z, pick.edge, pick.t, pick.side, W);
                if (arc) {
                    lab.setLatLng(arc.tl);
                    lab.setIcon(arc.icon);
                }
            }
            placed.push(pick.pin);
            } catch (err) {
                console.error('étiquette SIV', z.nom, ':', err?.message || err);
            }
        }
    }

    function _highlightPoly(poly) {
        if (highlighted === poly) return;
        if (highlighted && polyMeta.has(highlighted)) {
            const m = polyMeta.get(highlighted);
            highlighted.setStyle({ color: m.style.line || m.style.color, weight: m.style.lineW || m.style.weight });
        }
        poly.bringToFront();
        // Surlignage SANS blanc (retour pilote 09/09) : on épaissit le trait
        // dans la COULEUR PROPRE de la zone — le code couleur SIA reste lisible.
        const st = (polyMeta.get(poly) || {}).style || {};
        poly.setStyle({ weight: (st.lineW || st.weight || 2) + 2.5 });
        highlighted = poly;
    }

    function _findStackedAt(lat, lng) {
        const found = [];
        polyMeta.forEach((m, poly) => {
            if (_pointInRing(lat, lng, m.ring)) {
                found.push({ poly, ...m });
            }
        });
        return found;
    }

    function _showStackPopup(latlng, stacked, isFr, fromPoly = null) {
        // Zone unique sous le clic : son détail directement (le contour
        // seul sans popup prêtait à confusion — le « rectangle » de la
        // liste n'apparaissait qu'au 2e clic, sur un chevauchement).
        if (stacked.length === 1) {
            const p = L.popup({ className: 'airspace-popup', maxWidth: 280, closeButton: true })
                .setLatLng(latlng)
                .setContent(stacked[0].tooltip)
                .openOn(map);
            openZonePopup = p; openZonePoly = fromPoly;
            return;
        }
        const html = `
            <div class="airspace-stack">
                <div class="airspace-stack-title">${isFr ? `${stacked.length} zones superposées — cliquez pour sélectionner` : `${stacked.length} overlapping zones — click to select`}</div>
                ${stacked.map((s, i) => `
                    <div class="airspace-stack-item" data-idx="${i}">
                        <span class="airspace-dot" style="background:${s.style.color};"></span>
                        <span class="airspace-stack-name">${s.summary}</span>
                    </div>
                `).join('')}
            </div>`;
        const popup = L.popup({ className: 'airspace-popup', maxWidth: 280, closeButton: true })
            .setLatLng(latlng)
            .setContent(html)
            .openOn(map);
        openZonePopup = popup; openZonePoly = fromPoly;

        const root = popup.getElement();
        root?.querySelectorAll('.airspace-stack-item').forEach(el => {
            el.addEventListener('click', () => {
                const idx = parseInt(el.dataset.idx, 10);
                const target = stacked[idx];
                if (target) {
                    _highlightPoly(target.poly);
                    target.poly.openTooltip(latlng);
                }
                map.closePopup(popup);
            });
        });
    }

    function toggle(on) {
        visible = on;
        if (on) {
            layerGroup.addTo(map);

            if (!loaded) loadForBounds(map.getBounds());
        } else {
            map.removeLayer(layerGroup);
        }
        if (controlsEl) {
            const btn = controlsEl.querySelector('.precip-toggle-airspaces');
            if (btn) {
                btn.classList.toggle('active', visible);
                btn.setAttribute('aria-pressed', String(visible));
            }
        }
    }

    function mountControls(el) {
        controlsEl = el;
        const isFr = state.lang === 'fr';

        let btn = el.querySelector('.precip-toggle-airspaces');
        if (!btn) {
            const group = document.createElement('div');
            group.className = 'precip-control-group';
            group.innerHTML = `
                <button class="precip-toggle precip-toggle-airspaces" aria-pressed="false" title="${isFr ? 'Espaces aériens (CTR, TMA, classes...)' : 'Airspaces (CTR, TMA, classes...)'}">
                    <i data-lucide="hexagon" style="width:14px;height:14px;"></i>
                    <span>${isFr ? 'Espaces' : 'Airspaces'}</span>
                    <span class="airspace-count" style="display:none; font-size:9px; background:rgba(56,189,248,0.2); color:#38BDF8; padding:0 5px; border-radius:8px; margin-left:2px; font-weight:700;"></span>
                </button>
            `;
            el.appendChild(group);
            btn = group.querySelector('.precip-toggle-airspaces');
            btn.addEventListener('click', () => toggle(!visible));
            if (window.lucide) window.lucide.createIcons({ root: el });
        }
    }

    function onMapMove() {
        updateBands();
        updateCrosses();
        if (visible && map.getZoom() >= MIN_ZOOM) {
            loadForBounds(map.getBounds());
        }
        // Règle 07/10 : l'étiquette SIV suit la vue — même quand la bbox
        // quantifiée n'a pas changé (loadForBounds sort tôt, aucun
        // re-rendu). Re-posage idempotent : sans effet si _render vient de
        // le faire, correct sinon.
        _placeSivLabels();
    }

    function onMapClick() {
        if (highlighted && polyMeta.has(highlighted)) {
            const m = polyMeta.get(highlighted);
            highlighted.setStyle({ color: m.style.line || m.style.color, weight: m.style.lineW || m.style.weight });
            highlighted = null;
        }
        map.closePopup();
    }

    map.on('moveend', onMapMove);
    map.on('zoomend', onMapMove);
    map.on('click', onMapClick);
    // Fiche fermée par ailleurs (clic carte, croix, Échap) : réinitialise
    // l'état de bascule, sinon le prochain clic sur la même zone serait avalé.
    map.on('popupclose', () => { openZonePopup = null; openZonePoly = null; });

    // B2 (AZBA) : le dossier NOTAM arrive APRÈS le rendu des zones — on
    // rejoue le rendu pour que les tooltips portent les activations.
    const onNotamReady = () => { if (loaded && lastItems) _render(lastItems); };
    document.addEventListener('notam-dossier-ready', onNotamReady);

    function setGroup(g, on) {
        if (!AIRSPACE_GROUPS[g]) return;
        if (on) activeGroups.add(g); else activeGroups.delete(g);
        if (lastItems) _render(lastItems);   // re-filtre sans re-télécharger
    }
    function getGroups() {
        const out = {};
        for (const g of Object.keys(AIRSPACE_GROUPS)) out[g] = activeGroups.has(g);
        return out;
    }

    return {
        mountControls,
        setGroup,
        getGroups,
        loadForBounds,
        toggle,
        get visible() { return visible; },
        destroy() {
            map.off('moveend', onMapMove);
            map.off('zoomend', onMapMove);
            map.off('click', onMapClick);
            document.removeEventListener('notam-dossier-ready', onNotamReady);
            map.removeLayer(layerGroup);
            layerGroup = null;
            controlsEl = null;
            highlighted = null;
            polyMeta.clear();
            bandLayers = [];
            crossLayers = [];
        },
    };
}

// escapeHtml vient de core.js (dédupliqué 26/09).
