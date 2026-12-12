import { getSiaAirfield, getSiaRunways } from './sia-data.js';
import { initialBearingDeg, distanceNm } from './geo.js';
import { dessinerSvgPdf } from './pdf-svg.js';

export const OACI_SYMBOL_DIR = 'assets/oaci-symboles/couleurs';
export const OACI_SYMBOL_SIZE = 30;

const SOFT = /gazon|non rev|terre|sable/i;
export const OACI_BAR_HEADING = 40;
export const MANUAL_OVERRIDES = new Map([
    ['LFVM', { icon: 'civil-piste-dur' }],
    ['LFVP', { icon: 'civil-piste-dur' }],
    ['LFPI', { icon: 'civil-helistation' }],
    ['LFPY', { icon: 'desaffecte' }],
]);
// Lorient Lann-Bihoué : base de l'aéronavale ouverte au trafic civil (statut SIA « RST ») → symbole civil et militaire.
export const MIXTE_OVERRIDES = new Set([
    'LFRH',
]);
export const MILITARY_OVERRIDES = new Set([
    'LFBC',
    'LFBM',
    'LFKS',
    'LFMO',
    'LFOE',
    'LFPV',
    'LFSI',
    'LFSO',
    'LFSX',
    'LFXQ',
    'LFPI',
    'LFPY',
]);

function _mainRunway(rws) {
    const list = Array.isArray(rws) ? rws : [];
    return list.filter(r => r.main)[0] || list[0] || null;
}
export function bearingDeg(a, b) { return initialBearingDeg(a.lat, a.lon, b.lat, b.lon); }
// Piste la plus longue d'une fiche data/airports.json (terrains hors SIA, source OurAirports) :
// cap du premier QFU (« 08 (086°)/26 (266°) ») et code de revêtement (ASP, GRE, WAT, U).
export function foreignMainRunway(apt) {
    const list = Array.isArray(apt?.runways) ? apt.runways : [];
    let best = null;
    for (const pair of list) {
        const m = String(pair).match(/^\s*(\d{2}[LRC]?)\s*\((\d{3})°\)/);
        if (!m) continue;
        const len = Number(apt.runwayLengths?.[m[1]]) || 0;
        if (!best || len > best.len) {
            best = { desig: m[1], hdg: parseInt(m[2], 10), len, surf: apt.runwaySurfaces?.[m[1]] || apt.surface || null };
        }
    }
    return best;
}
// Classes de longueur de la légende OACI pour une piste en dur : plus de 2300 m, de 1000 à 2300 m, moins de 1000 m.
export const OACI_PISTE_LONGUE_M = 2300;
export const OACI_PISTE_MOYENNE_M = 1000;
export function oaciClasseLongueur(longueurM) {
    if (!Number.isFinite(longueurM) || longueurM <= 0) return null;
    if (longueurM > OACI_PISTE_LONGUE_M) return 'longue';
    if (longueurM >= OACI_PISTE_MOYENNE_M) return 'moyenne';
    return 'courte';
}
// Longueur (m) de la plus longue piste en dur : fiches SIA pour la France, data/airports.json (pieds) ailleurs.
export function oaciLongueurPisteDur(icao, siaRws = null, apt = null) {
    const code = String(icao || '').toUpperCase();
    const rws = siaRws ?? getSiaRunways(code);
    if (Array.isArray(rws) && rws.length) {
        const durs = rws.filter(r => Number.isFinite(r.len) && !(r.surf && SOFT.test(r.surf)));
        return durs.length ? Math.max(...durs.map(r => r.len)) : null;
    }
    const etr = apt ? foreignMainRunway(apt) : null;
    return etr?.len ? Math.round(etr.len * 0.3048) : null;
}
// Légende SCAN OACI 2026, codage d'un aérodrome : nom de l'AD (nom cartographique SIA, en capitales) et
// longueur de la piste la plus longue en hectomètres, tronquée (POITIERS, piste de 2350 m : 23).
export function oaciNomCarte(icao, nom = '') {
    const carto = getSiaAirfield(String(icao || '').toUpperCase())?.carto;
    return String(carto || nom || '').toUpperCase();
}
export function oaciLongueurHm(icao, apt = null) {
    const rws = getSiaRunways(String(icao || '').toUpperCase());
    let m = null;
    if (Array.isArray(rws) && rws.length) {
        const l = rws.map(r => r.len).filter(Number.isFinite);
        m = l.length ? Math.max(...l) : null;
    } else {
        const l = Object.values(apt?.runwayLengths || {}).map(Number).filter(v => Number.isFinite(v) && v > 0);
        m = l.length ? Math.max(...l) * 0.3048 : null;
    }
    return Number.isFinite(m) && m >= 100 ? String(Math.floor(m / 100)) : '';
}
export function oaciRunwayBearing(icao, siaRws = null, apt = null) {
    const main = _mainRunway(siaRws ?? getSiaRunways(String(icao || '').toUpperCase()));
    if (!main) {
        const etr = apt ? foreignMainRunway(apt) : null;
        return etr ? etr.hdg % 180 : null;
    }
    if (Number.isFinite(main.t1?.lat) && Number.isFinite(main.t2?.lat)) {
        return bearingDeg(main.t1, main.t2) % 180;
    }
    if (Number.isFinite(main.brg)) return main.brg % 180;
    return null;
}
export function oaciIconRotation(icon, bearing) {
    if (!icon || !icon.endsWith('piste-dur') || !Number.isFinite(bearing)) return 0;
    return ((bearing - OACI_BAR_HEADING + 90) % 180 + 180) % 180 - 90;
}
const OACI_STYLES = {
    civil: { color: '#174294', k: 1.0, doubleRing: false, ticks: true },
    mixte: { color: '#174294', k: 1.0, doubleRing: true, ticks: true },
    militaire: { color: '#E03020', k: 1.0, doubleRing: true, ticks: false },
};

const SVG_OPEN = '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">';
const SVG_CLOSE = '</svg>';
const BLANC = '#ffffff';
const _f = (v) => +v.toFixed(2);
const _cap = (hdg) => (Number.isFinite(hdg) ? ((hdg % 180) + 180) % 180 : OACI_BAR_HEADING);
function _pivot(hdg) {
    const a = hdg * Math.PI / 180;
    return (x, y) => {
        const dx = x - 50, dy = y - 50;
        return `${_f(50 + dx * Math.cos(a) - dy * Math.sin(a))} ${_f(50 + dx * Math.sin(a) + dy * Math.cos(a))}`;
    };
}
function _stade(demiLarg, demiLong, hdg, c) {
    const P = _pivot(hdg), r = demiLarg;
    return `<path d="M${P(50 - r, 50 - demiLong + r)} A${r} ${r} 0 0 1 ${P(50 + r, 50 - demiLong + r)} L${P(50 + r, 50 + demiLong - r)} A${r} ${r} 0 0 1 ${P(50 - r, 50 + demiLong - r)} Z" fill="${c}"/>`;
}
const _taquets = (c, depart, bout = 44, ep = 9) => [[0, -1], [1, 0], [0, 1], [-1, 0]]
    .map(([dx, dy]) => `<path d="M${50 + dx * depart} ${50 + dy * depart} L${50 + dx * bout} ${50 + dy * bout}" fill="none" stroke="${c}" stroke-width="${ep}" stroke-linecap="round"/>`).join('');
const _disque = (c, r) => `<circle cx="50" cy="50" r="${r}" fill="${c}"/>`;
const _cercle = (c, r, ep) => `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${c}" stroke-width="${ep}"/>`;
const _anneau = (c, r = 34, ep = 6) => _disque(BLANC, r) + _cercle(c, r, ep);
const _trait = (d, c, ep) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${ep}" stroke-linecap="round"/>`;

export function oaciSymbolTraces(icon, bearing, longueurM = null) {
    const name = String(icon || '');
    const st = OACI_STYLES[name.split('-')[0]];
    const type = name.split('-').slice(1).join('-');
    if (name === 'desaffecte') {
        const c = '#141414';
        return _anneau(c, 36, 5) + _trait('M34 34 L66 66 M66 34 L34 66', c, 6);
    }
    if (name === 'prive') {
        const c = OACI_STYLES.civil.color;
        return _taquets(c, 37) + _anneau(c) + _trait('M42 70 L42 30 L53 30 A10 10 0 0 1 53 50 L42 50', c, 8);
    }
    if (!st || !['piste-dur', 'bande', 'helistation', 'hydro'].includes(type)) return null;
    const c = st.color, hdg = _cap(bearing);
    if (type === 'piste-dur' && oaciClasseLongueur(longueurM) === 'longue') return _stade(11, 48, hdg, c) + _stade(2.2, 34, hdg, BLANC);
    const taquets = st.ticks ? _taquets(c, type === 'piste-dur' && !st.doubleRing ? 36 : 37) : '';
    const double = st.doubleRing ? _cercle(c, 25.6, 4.4) : '';
    const q = st.doubleRing ? 0.8 : 1;
    const Q = (x, y) => `${_f(50 + x * q)} ${_f(50 + y * q)}`;
    if (type === 'piste-dur') {
        if (st.doubleRing) return taquets + _anneau(c, 35, 4.4) + _disque(c, 27) + _stade(4.6, 27, hdg, BLANC);
        return taquets + _disque(c, 36) + _stade(6, 36, hdg, BLANC);
    }
    if (type === 'bande') return taquets + _cercle(c, 34, 6) + double;
    if (type === 'helistation') {
        return taquets + _anneau(c) + double + _trait(`M${Q(-11, -17)} L${Q(-11, 17)} M${Q(11, -17)} L${Q(11, 17)} M${Q(-11, 0)} L${Q(11, 0)}`, c, 8 * q);
    }
    return taquets + _anneau(c) + double
        + `<circle cx="50" cy="${_f(50 - 21 * q)}" r="${_f(4.5 * q)}" fill="none" stroke="${c}" stroke-width="${_f(4 * q)}"/>`
        + _trait(`M${Q(0, -16)} L${Q(0, 18)} M${Q(-10, -8)} L${Q(10, -8)} M${Q(-17, 4)} Q${Q(-14, 19)} ${Q(0, 19)} Q${Q(14, 19)} ${Q(17, 4)}`, c, 5 * q);
}
export function oaciSymbolSvg(icon, bearing, longueurM = null) {
    const t = oaciSymbolTraces(icon, bearing, longueurM);
    return t == null ? null : SVG_OPEN + t + SVG_CLOSE;
}
export function oaciDurSymbolSvg(icon, bearing) { return oaciSymbolSvg(icon, bearing); }
export function classifyForeignSymbolOa(oa) {
    if (!oa) return null;
    const surf = String(oa.surface || '').toUpperCase();
    const surface = /^(GRS|GRASS|DIRT|DIR|GRVL|SAND|U)$/.test(surf) ? 'bande' : 'piste-dur';
    const type = String(oa.type || '').toUpperCase();
    if (oa.military) return { icon: 'militaire-' + surface, statut: 'MIL (openAIP)', surf: surf || null };
    if (type.includes('CLSD') || type.includes('CLOSED')) return { icon: 'desaffecte', statut: 'FERMÉ (openAIP)', surf: surf || null };
    if (type.includes('HELI')) return { icon: 'civil-helistation', statut: 'ÉTR (openAIP)', surf: null };
    return { icon: 'civil-' + surface, statut: 'ÉTR (openAIP)', surf: surf || null };
}
// Terrain étranger d'après data/airports.json seul (hors ligne) : civil par défaut, le statut
// militaire, fermé ou hélistation ne vient que d'openAIP (classifyForeignSymbolOa).
export function classifyForeignSymbolApt(apt) {
    const main = foreignMainRunway(apt);
    if (!main) return null;
    const surf = String(main.surf || '').toUpperCase();
    if (surf === 'WAT') return { icon: 'civil-hydro', statut: 'ÉTR', surf };
    const surface = /^(GRE|GRS|GRASS|DIRT|GRVL|SAND)$/.test(surf) ? 'bande' : 'piste-dur';
    return { icon: 'civil-' + surface, statut: 'ÉTR', surf: surf || null };
}
export function classifyOaciSymbol(icao, siaAf = null, siaRws = null, apt = null) {
    const code = String(icao || '').toUpperCase();
    const manual = MANUAL_OVERRIDES.get(code);
    if (manual) return { icon: manual.icon, statut: 'MAN', surf: null };
    if (!code.startsWith('LF')) return classifyForeignSymbolApt(apt);
    if (MILITARY_OVERRIDES.has(code)) {
        const main = _mainRunway(siaRws ?? getSiaRunways(code));
        const surface = (main?.surf && SOFT.test(main.surf)) ? 'bande' : 'piste-dur';
        return { icon: 'militaire-' + surface, statut: 'MIL (saisie pilote)', surf: main?.surf || null };
    }
    const af = siaAf ?? getSiaAirfield(code);
    if (!af) return null;
    const main = _mainRunway(siaRws ?? getSiaRunways(code));
    const surface = (main?.surf && SOFT.test(main.surf)) ? 'bande' : 'piste-dur';
    if (af.statut === 'PRV') {
        return { icon: 'prive', statut: af.statut, surf: main?.surf || null };
    }
    if (af.statut === 'MIL' || MIXTE_OVERRIDES.has(code)) {
        return { icon: MIXTE_OVERRIDES.has(code) ? 'mixte-' + surface : 'militaire-' + surface, statut: MIXTE_OVERRIDES.has(code) ? 'MIX' : af.statut, surf: main?.surf || null };
    }
    return { icon: 'civil-' + surface, statut: af.statut, surf: main?.surf || null };
}
export function oaciSymbolDrawPdf(doc, icon, bearing, cx, cy, sizePt = 9, longueurM = null) {
    const t = oaciSymbolTraces(icon, bearing, longueurM);
    if (t == null) return;
    const s = sizePt / 100;
    dessinerSvgPdf(doc, t, cx - 50 * s, cy - 50 * s, s);
}
// Deux terrains à moins de 10 NM : l'annotation du plus à l'ouest passe en haut à gauche de son terrain,
// pour ne pas se poser sur le voisin (annotation en haut à droite par défaut).
export const OACI_VOISIN_NM = 10;
export function _oaciEtiquettesAGauche(terrains) {
    const gauche = new Set();
    for (let i = 0; i < terrains.length; i++) {
        for (let j = i + 1; j < terrains.length; j++) {
            const a = terrains[i], b = terrains[j];
            if (distanceNm(a.lat, a.lon, b.lat, b.lon) >= OACI_VOISIN_NM) continue;
            gauche.add(a.lon <= b.lon ? a.id : b.id);
        }
    }
    return gauche;
}
