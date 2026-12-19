import { config } from './config.js';
import { getAirportByICAO, getAirportsInBbox } from './terrains.js';
import { state, memoGet, escapeHtml, defilement, I18N } from './core.js';
import { cachePrevolGet, cachePrevolPut } from './idb.js';
import { makeCollapsible } from './collapsible.js';
import { bandeauAgeNotam } from './data-age.js';
import { distanceNm } from './geo.js';
import { analyserNotams, bandeauHtml, fenetreVolCible, libelleNiveau, libelleSujet, libelleNotes } from './notam-hazards.js';

const isFr = () => state.lang === 'fr';
const CATS = () => (isFr() ? {
    aerodromes_services: 'Aérodrome & services',
    aire_mouvement: 'Aires de mouvement',
    aire_trafic: 'Circulation aérienne',
    balisage: 'Balisage',
    aides_atter_instal_radionav_GNSS: 'Aides à l\'atterrissage / radionav / GNSS',
    procedures: 'Procédures',
    organisation_espace_services_circulation: 'Organisation de l\'espace & services',
    meteorologie_equipements: 'Météo & équipements',
    reglementation_espace_aerien: 'Réglementation de l\'espace aérien',
    avertissements_navigation: 'Avertissements navigation',
    obstacles: 'Obstacles',
    autres_info: 'Autres informations',
} : {
    aerodromes_services: 'Aerodrome & services',
    aire_mouvement: 'Movement areas',
    aire_trafic: 'Air traffic',
    balisage: 'Lighting',
    aides_atter_instal_radionav_GNSS: 'Landing aids / radionav / GNSS',
    procedures: 'Procedures',
    organisation_espace_services_circulation: 'Airspace organisation & services',
    meteorologie_equipements: 'Weather & equipment',
    reglementation_espace_aerien: 'Airspace regulations',
    avertissements_navigation: 'Navigation warnings',
    obstacles: 'Obstacles',
    autres_info: 'Other information',
});
const CATS_FIR = () => (isFr() ? {
    organisation_espace_procedures: 'Organisation de l’espace & procédures',
    services_circulation_aerienne_VOLMET: 'Services circulation aérienne / VOLMET',
    installations_com_surveillance: 'Installations communication & surveillance',
    GNSS_installations_radionav: 'GNSS & installations radionav',
    reglementation_espace_aerien: 'Réglementation de l’espace aérien',
    avertissements_navigation: 'Avertissements navigation',
    obstacles: 'Obstacles',
    autres_info: 'Autres informations',
} : {
    organisation_espace_procedures: 'Airspace organisation & procedures',
    services_circulation_aerienne_VOLMET: 'ATC services / VOLMET',
    installations_com_surveillance: 'Communication & surveillance facilities',
    GNSS_installations_radionav: 'GNSS & radionavigation facilities',
    reglementation_espace_aerien: 'Airspace regulations',
    avertissements_navigation: 'Navigation warnings',
    obstacles: 'Obstacles',
    autres_info: 'Other information',
});
const GROUPS = () => (isFr() ? {
    ADDep: 'Départ', ADDes: 'Arrivée', ADDeg: 'Dégagements', ADSur: 'Survolés',
    FIR: 'En route (FIR)', Other: 'Autres zones',
} : {
    ADDep: 'Departure', ADDes: 'Destination', ADDeg: 'Alternates', ADSur: 'En route',
    FIR: 'En route (FIR)', Other: 'Other areas',
});
export function isVfrNotam(n) {
    const t = String(n?.qLine?.traffic || '').toUpperCase();
    return !t || t.includes('V');
}
export function notamTitle(n) {
    const q = n.qLine?.code23 || '';
    return `${n.series || ''} ${n.number || ''}/${String(n.year || '').slice(-2)}${q ? ' · ' + q : ''}`.trim();
}
export function notamPeriod(n) {
    const fmt = (iso) => {
        if (!iso) return '';
        const d = new Date(iso);
        const p = (x) => String(x).padStart(2, '0');
        return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}Z`;
    };
    // Validités SOFIA en UTC : « Z » après chaque heure qui ne l'a pas.
    const z = (v) => String(v || '').replace(/(\b\d{2}:\d{2})(?!\d|Z|\s*UTC)/g, '$1Z');
    let s = z(n.startValidityFormat) || fmt(n.startValidity);
    const fin = z(n.endValidityFormat) || fmt(n.endValidity);
    s = `${s || '?'} → ${fin || '?'}`;
    if (n.itemD && n.itemD.trim()) s += ` (${n.itemD.trim()})`;
    return s;
}
export function notamBody(n) {
    return (n.multiLanguage && n.multiLanguage.itemE) || n.itemE || '';
}
export function flattenFirList(list) {
    const out = [];
    for (const entry of list || []) {
        for (const ad of entry.sortedNotamsByImpactedAerodromes || []) {
            for (const p of ad.sortedNotamsByPurpose || []) {
                for (const n of p.notam || []) out.push(n);
            }
        }
    }
    return out;
}
export function _isFreeWp(code) {
    return memoGet(String(code || '').toUpperCase())?.freeWp === true;
}
export function _freeWpNature(code) {
    const f = memoGet(code)?.frequencies?.[0]?.type;
    if (f === 'VOR') return { fr: 'VOR', en: 'VOR' };
    if (f === 'NDB') return { fr: 'NDB', en: 'NDB' };
    if (f === 'VRP') return { fr: 'point VFR', en: 'VFR point' };
    return null;
}
export function _excludedBreakdown(codes, t) {
    const n = { VOR: 0, NDB: 0, VRP: 0, libre: 0 };
    for (const c of codes) {
        const nat = _freeWpNature(c);
        if (nat) n[nat.fr === 'point VFR' ? 'VRP' : nat.fr]++;
        else n.libre++;
    }
    const parts = [];
    if (n.VOR) parts.push(`${n.VOR} VOR`);
    if (n.NDB) parts.push(`${n.NDB} NDB`);
    if (n.VRP) parts.push(t ? `${n.VRP} point${n.VRP > 1 ? 's' : ''} VFR` : `${n.VRP} VFR point${n.VRP > 1 ? 's' : ''}`);
    if (n.libre) parts.push(t ? `${n.libre} repère${n.libre > 1 ? 's' : ''} libre${n.libre > 1 ? 's' : ''}` : `${n.libre} free w${n.libre > 1 ? 'ps' : 'p'}`);
    return parts.length ? parts.join(', ') : null;
}
export function _excludedItems(codes, t) {
    return codes.map(code => {
        const nat = _freeWpNature(code);
        const name = (memoGet(code)?.name || code).replace(/\s*\((VOR|NDB)\)$/, '');
        if (!nat) return t ? `repère libre ${name}` : `free waypoint ${name}`;
        return `${nat.fr === 'point VFR' ? (t ? 'point VFR' : 'VFR point') : nat.fr} ${name}`;
    });
}
// Fenêtre de 36 h à partir de maintenant : un dossier préparé la veille couvre le vol du lendemain.
export const NOTAM_WINDOW_MIN = 36 * 60;
export function buildPibRequest(route, opts = {}) {
    const clean = (route || []).map(c => String(c || '').toUpperCase().trim())
        .filter(c => /^[A-Z][A-Z0-9]{3}$/.test(c) && !_isFreeWp(c));
    return {
        route: clean,
        validFrom: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        durationMin: opts.durationMin || NOTAM_WINDOW_MIN,
        traffic: 'V',
        flLower: opts.flLower ?? 0,
        flUpper: opts.flUpper ?? 999,
        widthNm: opts.widthNm || 15,
        radiusAdNm: opts.radiusAdNm || 30,
    };
}
export function decToSofiaDms(lat, lon) {
    const fmt = (v, pos, neg, pad) => {
        const hemi = v >= 0 ? pos : neg;
        const a = Math.abs(v);
        let d = Math.floor(a);
        let m = Math.round((a - d) * 60);
        if (m === 60) { d += 1; m = 0; }
        return String(d).padStart(pad, '0') + String(m).padStart(2, '0') + hemi;
    };
    return { lat: fmt(lat, 'N', 'S', 2), long: fmt(lon, 'E', 'W', 3) };
}
export const NOTAM_RADIUS_DEFAULT = 20;
const NOTAM_TIMEOUT_MS = 60000;
export function clampRadiusNm(v) {
    const n = parseInt(v, 10);
    if (!Number.isFinite(n)) return NOTAM_RADIUS_DEFAULT;
    return Math.min(40, Math.max(10, n));
}
function getRadiusNm() {
    try { return clampRadiusNm(localStorage.getItem('mt-notam-radius')); }
    catch { return NOTAM_RADIUS_DEFAULT; }
}
function setRadiusNm(v) {
    try { localStorage.setItem('mt-notam-radius', String(clampRadiusNm(v))); } catch {  }
}
export function airfieldsWithinNm(centerLat, centerLon, radiusNm, allAirports, max = 10) {
    const dist = (a, b) => distanceNm(a.lat, a.lon, b.lat, b.lon);
    const centre = { lat: centerLat, lon: centerLon };
    const proches = (allAirports || [])
        .filter(a => Number.isFinite(a.lat) && Number.isFinite(a.lon) && a.icao)
        .map(a => ({ a, d: dist(centre, a) }))
        .filter(x => x.d <= radiusNm)
        .sort((x, y) => x.d - y.d)
        .slice(0, max);
    return proches.map(x => x.a.icao);
}
// N5 : SOFIA ne prend que des codes OACI pour un PIB de route. Chaque tronçon qui touche un point
// libre est couvert par des cercles de zone : avec un espacement d et un rayon r, la bande couverte
// garde au moins le demi-couloir, √(r² − (d/2)²) ≥ demiCouloirNm. Au-delà de `max` cercles,
// l'espacement grandit et le rayon avec lui : on couvre plus large, jamais moins.
export function zonesPointsLibres(route, coordOf, { demiCouloirNm = 15, max = 12 } = {}) {
    const pts = (route || []).map(c => ({ c, ...(coordOf(c) || {}) }));
    const ok = p => Number.isFinite(p.lat) && Number.isFinite(p.lon);
    const troncons = [];
    for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        if ((a.free || b.free) && ok(a) && ok(b)) troncons.push([a, b]);
    }
    if (!troncons.length) return [];
    const distNm = (a, b) => distanceNm(a.lat, a.lon, b.lat, b.lon);
    const echantillonner = (d) => {
        const out = [];
        for (const [a, b] of troncons) {
            const n = Math.max(1, Math.ceil(distNm(a, b) / d));
            for (let k = 0; k <= n; k++) {
                const p = { lat: a.lat + (b.lat - a.lat) * k / n, lon: a.lon + (b.lon - a.lon) * k / n };
                if (!out.some(q => distNm(p, q) < 1)) out.push(p);
            }
        }
        return out;
    };
    let espacement = 26;
    let cercles = echantillonner(espacement);
    while (cercles.length > max && espacement < 400) {
        espacement *= 1.15;
        cercles = echantillonner(espacement);
    }
    const rayon = Math.min(100, Math.ceil(Math.hypot(demiCouloirNm, espacement / 2)));
    return cercles.slice(0, max).map(p => ({ lat: p.lat, lon: p.lon, radiusNm: rayon }));
}
export function waypointLegs(route) {
    const clean = (route || []).filter(Boolean);
    return clean.length > 2
        ? clean.slice(1, -1).map((_, i) => [clean[i + 1], clean[i + 2]])
        : [];
}
export function messageErreurNotam(erreur, status, lang = state.lang) {
    if (erreur === 'SOFIA quota journalier atteint') return (I18N[lang] || I18N.fr).notamSofiaQuota;
    const panneSia = /^SOFIA HTTP 5\d\d$/.test(String(erreur || '')) || (!erreur && status >= 500 && status <= 504);
    if (!panneSia) return erreur || `relais HTTP ${status}`;
    return (I18N[lang] || I18N.fr).notamSofiaIndispo;
}
export async function fetchRoutePib(req) {
    try {
        const res = await fetch(config.NOTAM_RELAY_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...req, legs: waypointLegs(req.route) }),
            signal: AbortSignal.timeout(NOTAM_TIMEOUT_MS),
        });
        const data = await res.json();
        if (!res.ok || data.error) return { error: messageErreurNotam(data.error, res.status) };
        return data;
    } catch (e) {
        return { error: isFr() ? 'Relais NOTAM injoignable' : 'NOTAM relay unreachable' };
    }
}
// Départ et arrivée sur le même terrain (aller-retour, vol local) : SOFIA range leurs NOTAM sous « ADDepAdes »
// au lieu de « ADDep » et « ADDes ». On les remet sous le départ, sinon le terrain sortait vide.
export function normaliserPib(pib) {
    const L = pib?.listnotams;
    if (L?.ADDepAdes && !Object.values(L.ADDep || {}).some(v => Array.isArray(v) && v.length)) {
        L.ADDep = L.ADDepAdes;
        delete L.ADDepAdes;
    }
    // SOFIA livre les terrains survolés, les dégagements et « Autres » en liste de blocs par terrain
    // ({ code, name, catégorie: [NOTAM] }) : on les fusionne par catégorie, sans doublon, comme le relais
    // le fait quand il assemble des tronçons. Sinon ces NOTAM n'étaient ni affichés ni analysés.
    for (const key of ['ADDeg', 'ADSur', 'Other']) {
        if (!Array.isArray(L?.[key])) continue;
        const cat = {}, vus = new Set();
        for (const blk of L[key]) {
            for (const [k, list] of Object.entries(blk || {})) {
                if (!Array.isArray(list)) continue;
                for (const n of list) {
                    const id = n?.id != null ? String(n.id) : null;
                    if (!n || (id && vus.has(id))) continue;
                    if (id) vus.add(id);
                    (cat[k] = cat[k] || []).push(n);
                }
            }
        }
        L[key] = cat;
    }
    return pib;
}
export function collectFlat(pib, planRoute = []) {
    const isFrL = isFr();
    const groups = GROUPS();
    const dep = planRoute[0], arr = planRoute[planRoute.length - 1];
    const out = [];
    const push = (gLabel, list) => { for (const n of list || []) { n._grp = gLabel; out.push(n); } };
    push(dep ? `${groups.ADDep} ${dep}` : groups.ADDep, flatVfr(pib.listnotams?.ADDep));
    push(groups.FIR, flatVfrFir(pib.listnotams?.FIR));
    for (const [icao, dos] of Object.entries(pib.waypointDossiers || {}))
        push(icao, flatVfr(dos));
    push(arr && arr !== dep ? `${groups.ADDes} ${arr}` : groups.ADDes, flatVfr(pib.listnotams?.ADDes));
    // Groupes affichés à l'écran : ils doivent aussi partir dans la sélection et le PDF.
    push(groups.ADDeg, flatVfr(pib.listnotams?.ADDeg));
    push(groups.ADSur, flatVfr(pib.listnotams?.ADSur));
    push(groups.Other, flatVfr(pib.listnotams?.Other));
    return out;
}
const flatVfr = (grp) => Object.values(grp || {}).filter(Array.isArray).flat().filter(isVfrNotam);
const flatVfrFir = (grp) => flattenFirList(Object.values(grp || {}).filter(Array.isArray).flat()).filter(isVfrNotam);
export function collectFlatLocal(pib, planRoute = [], radiusNm = null) {
    const groups = GROUPS_LOCAL(radiusNm);
    const icao = planRoute[0];
    const out = [];
    const push = (gLabel, list) => { for (const n of list || []) { n._grp = gLabel; out.push(n); } };
    // Terrains de la zone (le terrain lui-même en tête) : affichés à l'écran, ils doivent aussi
    // être analysés pour le bandeau et partir dans la sélection et le PDF.
    for (const [ad, dos] of Object.entries(pib.waypointDossiers || {}))
        push(ad, flatVfr(dos));
    push(icao ? `${groups.ADSur} ${icao}` : groups.ADSur, flatVfr(pib.listnotams?.ADSur));
    push(groups.FIR, flatVfrFir(pib.listnotams?.FIR));
    push(groups.Other, flatVfr(pib.listnotams?.Other));
    return out;
}

let _flat = [];
let _lastFetchTs = 0;
// Clé de la route du dossier affiché : un plan inchangé (même événement « route-changed » relancé au
// démarrage) ne l'efface pas, un plan modifié si.
let _cleAffichee = null;

// Dossier de la route gardé sur l'appareil (base prevol-cache) : le téléphone ferme souvent l'appli en
// arrière-plan, et le dossier, seulement en mémoire, disparaissait, sans réseau pour le recharger en vol.
// Restauré pour la même route (terrains, repères, rayon d'un vol local, plafond) pendant la fenêtre du
// dossier (36 h, R44) ; le bandeau d'ancienneté dit alors son âge.
const CLE_DOSSIER = 'notam:dossier-route';
export function cleDossier(planRoute, radiusNm, flUpper) {
    if (planRoute?._local) return `L:${planRoute.icaos?.[0] || ''}:${radiusNm}:${flUpper}`;
    if (!Array.isArray(planRoute) || !planRoute.length) return null;
    return `R:${planRoute.map(c => String(c).trim().toUpperCase()).join('>')}:${flUpper}`;
}
export function dossierRestaurable(enr, cle, now = Date.now()) {
    if (!cle || !enr || enr.v !== 1 || enr.cle !== cle || !enr.pib || typeof enr.pib !== 'object') return false;
    const age = now - enr.ts;
    return Number.isFinite(age) && age >= 0 && age < NOTAM_WINDOW_MIN * 60000;
}
const _cleCourante = (planRoute) => cleDossier(planRoute, getRadiusNm(), planFlUpper());
export function getSelectedNotams() {
    const boxes = document.querySelectorAll('#notam-results .notam-ckb');
    if (!boxes.length) return [];
    const ids = new Set();
    boxes.forEach(b => { if (b.checked) ids.add(b.dataset.nid); });
    return _flat.filter(n => ids.has(String(n.id)));
}
export function getCurrentNotams() {
    return _flat;
}
export function getLastNotamFetchTs() {
    return _lastFetchTs;
}
const GROUPS_LOCAL = (radiusNm) => (isFr() ? {
    ADSur: `Zone ${radiusNm || 20} NM`, FIR: 'En route (FIR)', Other: 'Autres zones',
    ADDep: 'Départ', ADDes: 'Arrivée', ADDeg: 'Dégagements',
} : {
    ADSur: `${radiusNm || 20} NM zone`, FIR: 'En route (FIR)', Other: 'Other areas',
    ADDep: 'Departure', ADDes: 'Destination', ADDeg: 'Alternates',
});
export async function fetchZonePib(icao, lat, lon, opts = {}) {
    const dms = decToSofiaDms(lat, lon);
    const ring = opts.ring || [icao];
    const legs = ring.length > 1
        ? ring.slice(0, -1).map((a, i) => [a, ring[i + 1]])
        : [];
    try {
        const res = await fetch(config.NOTAM_RELAY_URL, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(NOTAM_TIMEOUT_MS),
            body: JSON.stringify({ ...buildPibRequest([icao], opts), route: ring,
                legs, area: { lat: dms.lat, long: dms.long, radiusNm: opts.radiusNm || NOTAM_RADIUS_DEFAULT } }),
        });
        const data = await res.json();
        if (!res.ok || data.error) return { error: messageErreurNotam(data.error, res.status) };
        return data;
    } catch (e) {
        return { error: isFr() ? 'Relais NOTAM injoignable' : 'NOTAM relay unreachable' };
    }
}
// NOTAM du terrain choisi, chargés dès son choix sans attendre le dossier : une piste fermée apparaît aussitôt
// dans le choix de piste (rose des vents, performances, go/no-go). Requête aller-retour sur le terrain seul ;
// rangés à part (state._notamsTerrain), ils ne remplacent pas le dossier affiché dans le panneau.
const TERRAIN_TTL_MS = 15 * 60000;
let _terrainSeq = 0, _terrainEnCours = null;
export function chargerNotamsTerrain(icao, { fetchPib = fetchRoutePib, force = false } = {}) {
    const code = String(icao || '').toUpperCase().trim();
    if (!/^[A-Z][A-Z0-9]{3}$/.test(code)) return Promise.resolve(null);
    const cur = state._notamsTerrain;
    if (!force && cur?.icao === code && Date.now() - cur.ts < TERRAIN_TTL_MS) return Promise.resolve(cur);
    // Le choix d'un terrain émet plusieurs « airport-changed » : une seule requête par terrain.
    if (!force && _terrainEnCours?.icao === code) return _terrainEnCours.promesse;
    const promesse = _chargerTerrain(code, fetchPib, ++_terrainSeq)
        .finally(() => { if (_terrainEnCours?.promesse === promesse) _terrainEnCours = null; });
    _terrainEnCours = { icao: code, promesse };
    return promesse;
}
async function _chargerTerrain(code, fetchPib, seq) {
    const pib = await fetchPib(buildPibRequest([code, code], { widthNm: 5, radiusAdNm: 5 }));
    // Un autre terrain a été choisi pendant la requête : sa réponse seule compte.
    if (seq !== _terrainSeq || !pib || pib.error) return null;
    normaliserPib(pib);
    const list = Object.values(pib.listnotams || {}).flatMap(g => (g && typeof g === 'object' && !Array.isArray(g)) ? flatVfr(g) : [])
        .filter(n => String(n?.itemA || n?.location || '').toUpperCase().split(/\s+/).includes(code));
    state._notamsTerrain = { icao: code, list, ts: Date.now() };
    try { document.dispatchEvent(new CustomEvent('notams-updated')); } catch { }
    return state._notamsTerrain;
}
let _panel = null, _body = null;

const _RANG_NZ = { critique: 0, attention: 1, info: 2 };
function _trier(list, hz) {
    if (!hz) return list;
    return [...list].sort((a, b) => (_RANG_NZ[hz.get(String(a.id))?.level] ?? 2) - (_RANG_NZ[hz.get(String(b.id))?.level] ?? 2));
}
function _badgeHtml(a) {
    if (!a || a.level === 'info') return '';
    const notes = libelleNotes(a, state.lang);
    return `<span class="nz-badge nz-${a.level}"${notes ? ` title="${escapeHtml(notes)}"` : ''}>${escapeHtml(libelleNiveau(a.level, state.lang))} · ${escapeHtml(libelleSujet(a, state.lang))}</span>`;
}
// Pastilles dans le titre d'une catégorie repliée : un NOTAM critique ne reste pas caché dans un pli fermé.
function _marqueCat(list, hz) {
    if (!hz) return '';
    let crit = 0, att = 0;
    for (const n of list) { const l = hz.get(String(n.id))?.level; if (l === 'critique') crit++; else if (l === 'attention') att++; }
    return (crit ? `<span class="nz-cat nz-critique">${crit} ${escapeHtml(libelleNiveau('critique', state.lang))}</span>` : '')
        + (att ? `<span class="nz-cat nz-attention">${att} ${escapeHtml(libelleNiveau('attention', state.lang))}</span>` : '');
}
function _notamHtml(n, hz = null) {
    const a = hz?.get(String(n.id));
    const body = escapeHtml(notamBody(n));
    const fr = n.multiLanguage && n.multiLanguage.itemE;
    const orig = (fr && n.itemE && n.itemE.trim() && n.itemE.trim() !== fr.trim())
        ? `<details class="notam-orig"><summary class="notam-orig-toggle">${isFr() ? 'Original (EN)' : 'Original (EN)'}</summary><div class="notam-orig-body">${escapeHtml(n.itemE)}</div></details>`
        : '';
    const loc = n.itemA && n.itemA !== n.sectionCode ? `<span class="notam-loc">${escapeHtml(n.itemA)}</span>` : '';
    return `<li class="notam-item${a && a.level !== 'info' ? ` nz-item-${a.level}` : ''}" data-nz-id="${escapeHtml(n.id)}">
        <div class="notam-head">${_badgeHtml(a)}
            <input type="checkbox" checked class="notam-ckb notam-check" data-nid="${escapeHtml(n.id)}" title="${isFr() ? 'Inclure dans le dossier de vol PDF' : 'Include in the flight file PDF'}">
            <b class="notam-title">${escapeHtml(notamTitle(n))}</b>${loc}
            <span class="notam-period">${escapeHtml(notamPeriod(n))}</span>
        </div>
        <div class="notam-body">${body}</div>${orig}
    </li>`;
}

export function _renderPib(pib, planRoute = [], opts = {}) {
    const local = !!opts.local;
    const t = isFr();
    const aucun = t ? 'aucun NOTAM VFR' : 'no VFR NOTAM';
    const fmtPibDate = (iso, sep) => {
        if (!iso) return '';
        const d = new Date(iso);
        if (isNaN(d)) return String(iso);
        const p = (x) => String(x).padStart(2, '0');
        return `${p(d.getUTCDate())}-${p(d.getUTCMonth() + 1)}-${d.getUTCFullYear()} ${sep} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
    };
    let html = `<p class="notam-intro">
        ${t ? 'Dossier généré par SOFIA-Briefing (SIA)' : 'Bulletin from SOFIA-Briefing (SIA)'} ·
        ${pib.nbNotams ?? '?'} NOTAM · ${t ? 'valide du' : 'valid from'} ${fmtPibDate(pib.validFrom, t ? 'à' : 'at')} ${t ? 'au' : 'to'} ${fmtPibDate(pib.validTo, t ? 'à' : 'at')} (UTC)
    </p>`;
    if (!local && opts.excludedDetails?.length) {
        const zc = pib.zonesCouvertes;
        const liste = escapeHtml(opts.excludedDetails.join(' · '));
        html += `<p class="notam-intro-tight">${!zc
            ? (t ? `Points libres non couverts (inconnus de SOFIA) : ${liste}` : `Free waypoints not covered (unknown to SOFIA): ${liste}`)
            : zc.obtenues < zc.demandees
                ? (t ? `Points libres couverts en partie par zone (${zc.obtenues}/${zc.demandees} zones obtenues) : ${liste}`
                    : `Free waypoints partly covered by area (${zc.obtenues}/${zc.demandees} areas received): ${liste}`)
                : (t ? `Points libres couverts par zone (${zc.obtenues} zones) : ${liste}`
                    : `Free waypoints covered by area (${zc.obtenues} areas): ${liste}`)}</p>`;
    }
    if (opts.bannerHtml) html += opts.bannerHtml;
    const cats = { ...CATS(), ...CATS_FIR() }, groups = local ? GROUPS_LOCAL() : GROUPS();
    const dep = planRoute[0], arr = planRoute[planRoute.length - 1];
    const wps = pib.waypointDossiers || {};
    const wpKeys = Object.keys(wps);
    let wpHtml = '';
    if (wpKeys.length) {
        wpHtml += `<h4 class="notam-sub">${local ? (t ? `Terrains dans la zone (${opts.radiusNm || 20} NM)` : `Airfields in the zone (${opts.radiusNm || 20} NM)`) : (t ? 'Points de passage' : 'Waypoints')}</h4>`;
        for (const icao of wpKeys) {
            const dos = wps[icao] || {};
            const vfr2 = {};
            let tot2 = 0;
            for (const [cat, list] of Object.entries(dos)) {
                const kept = (Array.isArray(list) ? list : []).filter(isVfrNotam);
                if (kept.length) { vfr2[cat] = kept; tot2 += kept.length; }
            }
            wpHtml += `<details class="notam-li">
                <summary class="notam-toggle">
                    <input type="checkbox" checked class="notam-cat-ckb notam-check" ${tot2 ? '' : 'disabled'}>
                    <span>${escapeHtml(icao)} — ${tot2 || aucun}</span>${tot2 ? _marqueCat(Object.values(vfr2).flat(), opts.hazards) : ''}
                </summary>
                ${tot2 ? `<ul class="notam-list">${_trier(Object.values(vfr2).flat(), opts.hazards).map(n => _notamHtml(n, opts.hazards)).join('')}</ul>` : ''}
            </details>`;
        }
    }
    const ordre = [];
    if (local) {
        ordre.push(['__WP__', null]);
        ordre.push(['ADSur', groups.ADSur], ['FIR', groups.FIR], ['Other', groups.Other]);
    } else {
        if (dep) ordre.push(['ADDep', `${groups.ADDep} ${dep}`]);
        ordre.push(['FIR', groups.FIR]);
        ordre.push(['__WP__', null]);
        if (arr && arr !== dep) ordre.push(['ADDes', `${groups.ADDes} ${arr}`]);
        ordre.push(['ADDeg', groups.ADDeg], ['ADSur', groups.ADSur], ['Other', groups.Other]);
    }
    for (const [gKey, gLabel] of ordre) {
        if (gKey === '__WP__') { html += wpHtml; continue; }
        const group = pib.listnotams?.[gKey];
        const vfr = {};
        let total = 0;
        for (const [cat, list] of Object.entries(group || {})) {
            if (!Array.isArray(list)) continue;
            const kept = (gKey === 'FIR' ? flattenFirList(list) : list).filter(isVfrNotam);
            if (kept.length) { vfr[cat] = kept; total += kept.length; }
        }
        for (const kept of Object.values(vfr))
            for (const n of kept) { n._grp = gLabel; n._icao = n.sectionCode || ''; }
        const toujours = !local && (gKey === 'ADDep' || gKey === 'ADDes');
        if (!total && !toujours) continue;
        html += `<h4 class="notam-sub">${escapeHtml(gLabel)} — ${total || aucun}</h4>`;
        for (const [cat, list] of Object.entries(vfr)) {
            html += `<details class="notam-li">
                <summary class="notam-toggle">
                    <input type="checkbox" checked class="notam-cat-ckb notam-check">
                    <span>${escapeHtml(cats[cat] || cat)} (${list.length})</span>${_marqueCat(list, opts.hazards)}
                </summary>
                <ul class="notam-list">${_trier(list, opts.hazards).map(n => _notamHtml(n, opts.hazards)).join('')}</ul>
            </details>`;
        }
    }
    return html;
}
export function planFlUpper() {
    const v = parseInt(document.getElementById('fp-cruise-alt')?.value || '', 10);
    if (!Number.isFinite(v) || v <= 0) return 999;
    // La branche la plus haute du plan fixe le plafond, pas l'altitude de base (audit du 06/12/2026, P2-17).
    const legs = state._lastNavPlan?.plan?.legs;
    const alts = Array.isArray(legs) ? legs.map(l => Number(l?.cruiseAltFt)).filter(a => Number.isFinite(a) && a > 0) : [];
    return Math.ceil(Math.max(v, ...alts) / 100) + 10;
}

// Numéro de la dernière recherche : la réponse d'une recherche dépassée (route changée entre-temps) est ignorée.
let _searchSeq = 0;
const _corpsBranches = new WeakSet();
export async function _search(body, planRoute) {
    const jeton = ++_searchSeq;
    const tr = isFr();
    body.innerHTML = `<p class="notam-msg">${tr ? 'Recherche du dossier NOTAM…' : 'Fetching NOTAM…'}</p>`;
    const local = !!planRoute._local;
    const excluded = local ? [] : planRoute.filter(c => _isFreeWp(c));
    const route = local ? planRoute.icaos
        : planRoute.filter(c => !_isFreeWp(c));
    let pib;
    if (local) {
        const { _lat: lat, _lon: lon } = planRoute;
        const radiusNm = getRadiusNm();
        const dLat = (radiusNm / 60) * 1.1, dLon = dLat / Math.cos(lat * Math.PI / 180);
        let ring = airfieldsWithinNm(lat, lon, radiusNm,
            getAirportsInBbox(lat - dLat, lon - dLon, lat + dLat, lon + dLon));
        if (!ring.includes(route[0])) ring.unshift(route[0]);
        if (ring.length === 1) {
            const proches = airfieldsWithinNm(lat, lon, 150,
                getAirportsInBbox(lat - 2.5, lon - 3, lat + 2.5, lon + 3), 4)
                .filter(i => i !== route[0]);
            if (proches.length) ring.push(proches[0]);
        }
        pib = await fetchZonePib(route[0], lat, lon, { flUpper: planFlUpper(), ring, radiusNm });
    } else {
        const req = buildPibRequest(route, { flUpper: planFlUpper() });
        if (excluded.length) {
            const coordOf = (c) => {
                const m = memoGet(String(c).toUpperCase()) || getAirportByICAO(c);
                return m ? { lat: m.lat, lon: m.lon, free: _isFreeWp(c) } : null;
            };
            req.zones = zonesPointsLibres(planRoute, coordOf, { demiCouloirNm: req.widthNm })
                .map(z => ({ ...decToSofiaDms(z.lat, z.lon), radiusNm: z.radiusNm }));
        }
        pib = await fetchRoutePib(req);
    }
    if (jeton !== _searchSeq) return;
    if (pib.error) {
        body.innerHTML = `<p class="notam-error">${tr ? 'Erreur : ' : 'Error: '}${escapeHtml(pib.error)}</p>`;
        return;
    }
    normaliserPib(pib);
    const ts = Date.now();
    const cle = _cleCourante(planRoute);
    if (cle) cachePrevolPut(CLE_DOSSIER, { v: 1, cle, ts, pib }).catch?.(() => { });
    await _afficherDossier(body, planRoute, pib, ts);
}
async function _afficherDossier(body, planRoute, pib, ts) {
    const tr = isFr();
    const local = !!planRoute._local;
    const excluded = local ? [] : planRoute.filter(c => _isFreeWp(c));
    const route = local ? planRoute.icaos : planRoute.filter(c => !_isFreeWp(c));
    const excludedDetails = excluded.length ? _excludedItems(excluded, tr) : null;
    _flat = local ? collectFlatLocal(pib, route) : collectFlat(pib, route);
    _cleAffichee = _cleCourante(planRoute);
    // Publiés avant l'analyse : la piste retenue au vent est recalculée sans les pistes fermées par NOTAM
    // (app.js), et l'analyse ci-dessous part de cette piste.
    _lastFetchTs = ts;
    state._notamsFlat = _flat;
    try { document.dispatchEvent(new CustomEvent('notams-updated')); } catch { }
    const ctxVol = await _contexteVol(route, local);
    const analyses = analyserNotams(_flat, ctxVol);
    const hazards = new Map(analyses.map(a => [a.id, a]));
    state._notamHazards = analyses;
    const rendered = _renderPib(pib, route, { local, radiusNm: local ? getRadiusNm() : undefined, excludedDetails,
        hazards, bannerHtml: bandeauHtml(analyses, ctxVol, state.lang) });
    const again = document.createElement('button');
    again.className = 'btn-primary';
    again.style.cssText = 'margin:8px 0;padding:6px 12px;font-size:var(--fs-legende);';
    again.textContent = tr ? 'Actualiser' : 'Refresh';
    body.innerHTML = rendered;
    _refreshSummary();
    document.dispatchEvent(new CustomEvent('notam-dossier-ready'));
    const counter = document.createElement('p');
    counter.id = 'notam-pdf-counter';
    counter.style.cssText = 'font-size:var(--fs-legende);color:var(--text-muted);margin:6px 0 0;';
    body.appendChild(counter);
    const majCounter = () => {
        const sel = getSelectedNotams().length;
        const c = body.querySelector?.('#notam-pdf-counter') || counter;
        c.textContent = isFr()
            ? `${sel}/${_flat.length} NOTAM cochés → inclus dans le dossier de vol PDF`
            : `${sel}/${_flat.length} NOTAM checked → included in the nav log PDF`;
    };
    // La zone des résultats est réutilisée à chaque actualisation : ses écouteurs ne sont posés qu'une fois.
    if (!_corpsBranches.has(body)) _brancherResultats(body, majCounter);
    majCounter();
    body.appendChild(again);
    again.addEventListener('click', () => _search(body, planRoute));
}
function _brancherResultats(body, majCounter) {
    _corpsBranches.add(body);
    const syncCat = (catBox) => {
        const boxes = [...catBox.closest('details').querySelectorAll('.notam-ckb')];
        const checked = boxes.filter(b => b.checked).length;
        catBox.checked = checked > 0 && checked === boxes.length;
        catBox.indeterminate = checked > 0 && checked < boxes.length;
    };
    body.addEventListener('change', (e) => {
        const t = e.target;
        if (t.classList?.contains('notam-cat-ckb')) {
            t.closest('details').querySelectorAll('.notam-ckb').forEach(b => { b.checked = t.checked; });
            t.indeterminate = false;
        } else if (t.classList?.contains('notam-ckb')) {
            const cat = t.closest('details')?.querySelector('.notam-cat-ckb');
            if (cat) syncCat(cat);
        } else return;
        majCounter();
        document.dispatchEvent(new CustomEvent('notam-selection-changed'));
    });
    body.addEventListener('click', (e) => {
        if (e.target.classList?.contains('notam-cat-ckb')) e.stopPropagation();
    }, true);
    body.addEventListener('click', (e) => {
        const btn = e.target.closest?.('.nz-goto');
        if (!btn) return;
        const li = [...body.querySelectorAll('.notam-item')].find(x => x.dataset.nzId === btn.dataset.nid);
        if (!li) return;
        for (let d = li.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
        li.scrollIntoView({ behavior: defilement(), block: 'center' });
        li.classList.remove('nz-flash');
        void li.offsetWidth;
        li.classList.add('nz-flash');
    });
}

// Contexte de l'analyse (notam-hazards.js) : terrains du plan, fenêtre horaire, altitude, nuit, piste retenue.
async function _contexteVol(route, local) {
    const codes = (route || []).map(c => String(c || '').toUpperCase()).filter(Boolean);
    const dep = codes[0] || null, dest = local ? dep : (codes[codes.length - 1] || null);
    const alternates = [...codes.slice(1, -1), state.diversionIcao].filter(Boolean).map(c => String(c).toUpperCase());
    const nav = state._lastNavPlan;
    const plan = nav?.plan;
    const dur = plan ? (plan.isMultiLeg ? plan.totalTimeMin : plan.legTimeMin) : null;
    const { fromMs, toMs } = fenetreVolCible(Date.now(), state.planDepartHour, state.lastParsed, state.manualTargetHour, dur);
    let cruiseAltFt = Number(plan?.cruiseAltFt);
    if (!Number.isFinite(cruiseAltFt)) cruiseAltFt = parseInt(document.getElementById('fp-cruise-alt')?.value || '', 10);
    const runways = {};
    try {
        const [{ getActiveRunwayNameForIcao, _parseWindForAxial }, { runwayBelongsToAirport }, { getDeclinationForIcao }] = await Promise.all([
            import('./takeoff-performance.js'), import('./runway-surface.js'), import('./magvar.js')]);
        for (const icao of [dep, dest].filter(Boolean)) {
            const apt = getAirportByICAO(icao);
            if (!apt) continue;
            if (state.activeRunwayName && runwayBelongsToAirport(apt, state.activeRunwayName)) { runways[icao] = state.activeRunwayName; continue; }
            // Piste choisie au vent du METAR/TAF affiché seulement : sans vent connu, aucune piste n'est supposée.
            if (String(state.lastParsed?.code || '').toUpperCase() !== icao) continue;
            const w = _parseWindForAxial(String(state.lastParsed?.base?.vent?.[0]?.val || ''));
            if (!w || !Number.isFinite(w.dir)) continue;
            const r = getActiveRunwayNameForIcao(icao, w, getDeclinationForIcao(icao) || 0);
            if (r) runways[icao] = r;
        }
    } catch { }
    return { dep, dest, alternates, diversion: state.diversionIcao || null, fromMs, toMs, cruiseAltFt: Number.isFinite(cruiseAltFt) && cruiseAltFt > 0 ? cruiseAltFt : null,
        night: typeof nav?.isNight === 'boolean' ? nav.isNight : undefined, runways, jours: _joursSoleil(dep, fromMs, toMs) };
}

// Lever et coucher du soleil au terrain de départ, du jour avant au jour après la fenêtre de vol, pour les
// horaires D) « SR-SS ». Sans SunCalc ni position du terrain : null, et le NOTAM reste « à vérifier ».
function _joursSoleil(icao, fromMs, toMs) {
    const sunCalc = globalThis.SunCalc;
    const apt = icao ? (memoGet(icao) || getAirportByICAO(icao)) : null;
    const lat = Number(apt?.lat), lon = Number(apt?.lon);
    if (!sunCalc || !Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(fromMs) || !Number.isFinite(toMs)) return null;
    const out = [];
    for (let j = Math.floor(fromMs / 86400000) - 1; j <= Math.floor(toMs / 86400000) + 1; j++) {
        const t = sunCalc.getTimes(new Date(j * 86400000 + 12 * 3600000), lat, lon);
        const sr = t?.sunrise?.getTime?.(), ss = t?.sunset?.getTime?.();
        if (Number.isFinite(sr) && Number.isFinite(ss)) out.push([sr, ss]);
    }
    return out.length ? out : null;
}

// Au démarrage, zone des résultats, terrain, base des aérodromes et plan arrivent après le panneau, et la
// route passe par des états intermédiaires : nouvel essai chaque seconde pendant 20 s tant qu'elle ne correspond pas.
async function _restaurerDossier(essais = 20, enr) {
    if (_flat.length) return;
    if (enr === undefined) enr = await cachePrevolGet(CLE_DOSSIER).catch(() => null);
    if (!enr) return;
    const results = _body?.querySelector('#notam-results');
    const planRoute = _routeFromApp();
    const cle = _cleCourante(planRoute);
    if (results && !_flat.length && dossierRestaurable(enr, cle)) { await _afficherDossier(results, planRoute, enr.pib, enr.ts); return; }
    if (essais > 0) setTimeout(() => _restaurerDossier(essais - 1, enr), 1000)?.unref?.();
}
function _routeFromApp() {
    const fp = document.getElementById('flight-planner-panel');
    const hasPlanner = !!fp && fp.offsetParent !== null;
    let arr = hasPlanner
        ? (Array.isArray(state.route) && state.route.length
            ? state.route
            : [document.getElementById('route-from-input')?.value, document.getElementById('route-to-input')?.value])
        : [];
    arr = arr.map(c => String(c || '').trim()).filter(c => c && c !== '—' && c !== '-');
    if (arr.length === 1 && state.requestedIcao) arr = [state.requestedIcao, arr[0]];
    if (!arr.length) {
        const icao = state.requestedIcao;
        if (!icao) return [];
        const apt = getAirportByICAO(icao);
        if (!apt || !Number.isFinite(apt.lat) || !Number.isFinite(apt.lon)) return [];
        return { _local: true, icaos: [icao], _lat: apt.lat, _lon: apt.lon };
    }
    return arr;
}

function _mount() {
    if (_panel) return;
    const tr = isFr();
    const planner = document.getElementById('flight-planner-panel');
    let host, title;
    if (planner && planner.parentElement) {
        const sup = document.getElementById('sup-panel');
        host = (sup && sup.parentElement === planner.parentElement && sup.previousElementSibling === planner)
            ? sup.nextSibling
            : planner.nextSibling;
        title = 'NOTAM (SOFIA)';
    } else {
        const dash = document.getElementById('metar-dashboard');
        if (!dash || !dash.parentElement || !state.requestedIcao) return;
        host = dash.nextSibling;
        title = 'NOTAM (SOFIA)';
    }
    _panel = document.createElement('section');
    _panel.id = 'notam-panel';
    _panel.className = 'card';
    host.parentElement.insertBefore(_panel, host);
    _body = makeCollapsible(_panel, title, 'triangle-alert');
    _body.innerHTML = `
        <p id="notam-summary" class="notam-summary-line"></p>
        <div id="notam-radius-row" style="display:none;align-items:center;gap:6px;margin:0 0 6px;font-size:var(--fs-legende);">
            <label for="notam-radius">${tr ? 'Rayon' : 'Radius'}</label>
            <input id="notam-radius" type="number" min="10" max="40" step="1" value="${getRadiusNm()}"
                class="notam-radius-input">
            <span>NM</span>
            <span class="notam-radius-hint">10–40</span>
        </div>
        <button id="notam-search" class="btn-primary notam-search-btn">
            ${tr ? 'Obtenir le dossier NOTAM' : 'Get NOTAM briefing'}
        </button>
        <div id="notam-results"></div>`;
    const radiusInput = _body.querySelector('#notam-radius');
    radiusInput?.addEventListener('change', () => {
        const v = clampRadiusNm(radiusInput.value);
        radiusInput.value = v;
        setRadiusNm(v);
        const results = _body.querySelector('#notam-results');
        if (results) results.innerHTML = '';
        _flat = [];
        _refreshSummary();
    });
    _body.querySelector('#notam-search')?.addEventListener('click', () => _search(_body.querySelector('#notam-results'), _routeFromApp()));
    _refreshSummary();
    _restaurerDossier();
}

function _refreshSummary() {
    if (!_body) return;
    const el = _body.querySelector('#notam-summary');
    if (!el) return;
    const route = _routeFromApp();
    const fl = planFlUpper();
    const flTxt = fl >= 999 ? 'FL 0-999' : `FL 0-${fl}`;
    const radiusRow = document.getElementById('notam-radius-row');
    if (radiusRow) radiusRow.style.display = route._local ? 'flex' : 'none';
    if (route._local) {
        const r = getRadiusNm();
        el.textContent = isFr()
            ? `Zone ${r} NM autour de ${route.icaos[0]} · ${flTxt} · VFR`
            : `${r} NM zone around ${route.icaos[0]} · ${flTxt} · VFR`;
        _staleDayBanner(el);
        return;
    }
    const excluded = Array.isArray(route) ? route.filter(c => _isFreeWp(c)) : [];
    const clean = Array.isArray(route) ? route.filter(c => !_isFreeWp(c)) : route;
    const breakdown = excluded.length ? _excludedBreakdown(excluded, isFr()) : null;
    const unit = isFr() ? `repère libre${excluded.length > 1 ? 's' : ''}` : `free w${excluded.length > 1 ? 'ps' : 'p'}`;
    const anyUntyped = excluded.some(c => !_freeWpNature(c));
    const exclTxt = !excluded.length ? ''
        : ` (+${excluded.length}${breakdown ? (anyUntyped ? ` ${isFr() ? 'dont' : 'incl.'} ${breakdown}` : ` ${unit} ${isFr() ? 'dont' : 'incl.'} ${breakdown}`) : ` ${unit}`})`;
    el.textContent = (Array.isArray(clean) ? clean.length : false)
        ? (isFr() ? `Trajet : ${clean.join(' → ')}${exclTxt} · demi-couloir 15 NM · rayon AD 30 NM · ${flTxt} · VFR` : `Route: ${clean.join(' → ')}${exclTxt} · corridor 15 NM · AD radius 30 NM · ${flTxt} · VFR`)
        : (state.requestedIcao
            ? (isFr()
                ? `Vol local — dossier du terrain ${state.requestedIcao} et de sa zone (${getRadiusNm()} NM) via « Actualiser ».`
                : `Local flight — dossier for ${state.requestedIcao} and its area (${getRadiusNm()} NM) via “Refresh”.`)
            : (isFr() ? 'Aucun plan actif.' : 'No active plan.'));
    _staleDayBanner(el);
}
function _staleDayBanner(el) {
    const b = bandeauAgeNotam(_lastFetchTs);
    if (!b) return;
    el.innerHTML = `${escapeHtml(el.textContent)} <b class="${b.level === 'old' ? 'notam-stale' : 'notam-aging'}"> — ${escapeHtml(b.text)}</b>`;
}
if (typeof window === 'undefined') {
} else {
const _poll = setInterval(() => {
    if (document.getElementById('flight-planner-panel')
        || (document.getElementById('metar-dashboard') && state.requestedIcao)) {
        clearInterval(_poll);
        _mount();
    }
}, 500);
const _finPoll = setTimeout(() => clearInterval(_poll), 120000);
// Sous Node (tests avec une fenêtre simulée), ces deux minuteries ne doivent pas retenir le processus
// pendant 120 s. Dans le navigateur, une minuterie est un nombre : aucun effet.
_poll?.unref?.();
_finPoll?.unref?.();
// L'ancienneté du dossier se recalcule avec le temps : appli restée ouverte, téléphone rallumé avant le vol.
setInterval(_refreshSummary, 60000)?.unref?.();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') _refreshSummary(); });
function _resetOnModeChange() {
    const cle = _cleCourante(_routeFromApp());
    if (_flat.length && cle === _cleAffichee) { _refreshSummary(); return; }
    // Un autre trajet : son dossier ne doit pas revenir (jamais de NOTAM d'un autre trajet à l'écran).
    if (_cleAffichee) cachePrevolPut(CLE_DOSSIER, null).catch?.(() => { });
    _flat = [];
    _cleAffichee = null;
    const results = _body?.querySelector('#notam-results');
    if (results) results.innerHTML = '';
    _refreshSummary();
    _restaurerDossier();
}
document.addEventListener('clear-route', _resetOnModeChange);
// Un plan modifié vide le dossier affiché : jamais de NOTAM d'un autre trajet à l'écran.
window.addEventListener('route-changed', _resetOnModeChange);
window.addEventListener('navplan-changed', _resetOnModeChange);
document.addEventListener('airport-changed', (e) => { chargerNotamsTerrain(e.detail?.icao).catch(() => { }); });
if (state.requestedIcao) chargerNotamsTerrain(state.requestedIcao).catch(() => { });
window.__notamApi = { getSelectedNotams };
}

