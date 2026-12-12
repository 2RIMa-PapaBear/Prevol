import { getSiaAirfield, getSiaRunways } from './sia-data.js';
import { initialBearingDeg, distanceNm } from './geo.js';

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
const SVG_TICKS = (c, attach, out, w) => {
    const h = out - attach, x = 50 - w / 2;
    return `<g fill="${c}">`
        + `<rect x="${x}" y="${50 - out}" width="${w}" height="${h}"/>`
        + `<rect x="${50 + attach}" y="${x}" width="${h}" height="${w}"/>`
        + `<rect x="${x}" y="${50 + attach}" width="${w}" height="${h}"/>`
        + `<rect x="${50 - out}" y="${x}" width="${h}" height="${w}"/>`
        + `</g>`;
};
// Piste de plus de 2300 m : la piste elle-même, bouts chanfreinés, axe blanc, orientée selon son QFU.
// Contour dans une boîte de 100 (axe vertical avant rotation).
// Forme élancée (environ 1 sur 4) pour que l'axe de la piste se lise sans ambiguïté.
const PISTE_LONGUE = [[42, 2], [58, 2], [63, 12], [63, 88], [58, 98], [42, 98], [37, 88], [37, 12]];
const PISTE_LONGUE_AXE = { x: 47.5, y: 14, w: 5, h: 72 };
function _svgPisteLongue(c, hdg) {
    const pts = PISTE_LONGUE.map(([x, y]) => `${x},${y}`).join(' ');
    const a = PISTE_LONGUE_AXE;
    return SVG_OPEN
        + `<g transform="rotate(${hdg} 50 50)">`
        + `<polygon points="${pts}" fill="${c}"/>`
        + `<rect x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}" fill="#fff"/>`
        + `</g>` + SVG_CLOSE;
}
export function oaciSymbolSvg(icon, bearing, longueurM = null) {
    const name = String(icon || '');
    const classe = name.endsWith('piste-dur') ? oaciClasseLongueur(longueurM) : null;
    const stL = OACI_STYLES[name.split('-')[0]];
    if (stL && classe === 'longue') {
        const hdg = Number.isFinite(bearing) ? ((bearing % 180) + 180) % 180 : OACI_BAR_HEADING;
        return _svgPisteLongue(stL.color, hdg);
    }
    if (name === 'desaffecte') {
        const c = '#141414';
        return SVG_OPEN
            + `<circle cx="50" cy="50" r="36" fill="#fff" stroke="${c}" stroke-width="6"/>`
            + `<g stroke="${c}" stroke-width="6"><line x1="32" y1="32" x2="68" y2="68"/><line x1="68" y1="32" x2="32" y2="68"/></g>`
            + SVG_CLOSE;
    }
    if (name === 'prive') {
        const c = OACI_STYLES.civil.color;
        return SVG_OPEN
            + SVG_TICKS(c, 37.5, 48, 10.8)
            + `<circle cx="50" cy="50" r="34" fill="#fff" stroke="${c}" stroke-width="7"/>`
            + `<g fill="${c}"><rect x="36" y="27" width="9" height="46"/>`
            + `<circle cx="51" cy="38" r="13"/></g>`
            + `<circle cx="51" cy="38" r="6" fill="#fff"/>`
            + SVG_CLOSE;
    }
    const st = OACI_STYLES[name.split('-')[0]];
    const type = name.split('-').slice(1).join('-');
    if (!st || !['piste-dur', 'bande', 'helistation', 'hydro'].includes(type)) return null;
    const k = st.k, c = st.color;
    const discR = 36 * k;
    const outerR = 25.6 * k, outerW = 4.4 * k;
    const tickW = 10.8 * k, tickOut = 48 * k;
    const enCercle = type !== 'piste-dur';
    const attach = enCercle ? 34 * k + 3.5 * k : (st.doubleRing ? 34 * k + outerW / 2 : discR);
    const ringR = 34 * k, ringW = 7 * k;
    const anneau = `<circle cx="50" cy="50" r="${ringR}" fill="#fff" stroke="${c}" stroke-width="${ringW}"/>`;
    const interieur = st.doubleRing ? `<circle cx="50" cy="50" r="${outerR}" fill="none" stroke="${c}" stroke-width="${outerW}"/>` : '';
    const g = st.doubleRing ? 0.8 : 1;
    let core = '';
    if (type === 'piste-dur') {
        const hdg = Number.isFinite(bearing) ? ((bearing % 180) + 180) % 180 : OACI_BAR_HEADING;
        const r = st.doubleRing ? 27 * k : discR;
        const chW = 14 * k * r / discR, chHalf = 37.5 * k * r / discR;
        core = (st.doubleRing ? `<circle cx="50" cy="50" r="${34 * k}" fill="#fff" stroke="${c}" stroke-width="${outerW}"/>` : '')
            + `<circle cx="50" cy="50" r="${r}" fill="${c}"/>`
            + `<g transform="rotate(${hdg} 50 50)"><rect x="${50 - chW / 2}" y="${50 - chHalf}" width="${chW}" height="${2 * chHalf}" fill="#fff"/></g>`;
    } else if (type === 'bande') {
        core = anneau.replace('fill="#fff"', 'fill="none"') + interieur;
    } else if (type === 'helistation') {
        const q = k * g;
        core = anneau + interieur
            + `<g fill="${c}">`
            + `<rect x="${50 - 14 * q}" y="${50 - 19 * q}" width="${9 * q}" height="${38 * q}"/>`
            + `<rect x="${50 + 5 * q}" y="${50 - 19 * q}" width="${9 * q}" height="${38 * q}"/>`
            + `<rect x="${50 - 14 * q}" y="${50 - 4 * q}" width="${28 * q}" height="${8 * q}"/>`
            + `</g>`;
    } else if (type === 'hydro') {
        const q = k * g;
        core = anneau + interieur
            + `<g stroke="${c}" fill="none" stroke-width="${6 * q}">`
            + `<line x1="50" y1="${50 - 21 * q}" x2="50" y2="${50 + 10 * q}"/>`
            + `<line x1="${50 - 15 * q}" y1="${50 - 14 * q}" x2="${50 + 15 * q}" y2="${50 - 14 * q}"/>`
            + `<path d="M ${50 - 15 * q} ${50 + 4 * q} A ${15 * q} ${13 * q} 0 0 0 ${50 + 15 * q} ${50 + 4 * q}"/>`
            + `</g>`
            + `<g stroke="${c}" stroke-width="${5 * q}">`
            + `<line x1="${50 - 19 * q}" y1="${50 - 1 * q}" x2="${50 - 12 * q}" y2="${50 + 6 * q}"/>`
            + `<line x1="${50 + 19 * q}" y1="${50 - 1 * q}" x2="${50 + 12 * q}" y2="${50 + 6 * q}"/>`
            + `</g>`;
    }
    return SVG_OPEN
        + (st.ticks ? SVG_TICKS(c, attach, tickOut, tickW) : '')
        + core
        + SVG_CLOSE;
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
const PDF_COLORS = {
    civil: [23, 66, 148], mixte: [23, 66, 148], militaire: [224, 48, 32],
};
function _pdfQuad(doc, pts, style) {
    const seg = [];
    for (let i = 1; i < 4; i++) seg.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
    seg.push([pts[0][0] - pts[3][0], pts[0][1] - pts[3][1]]);
    doc.lines(seg, pts[0][0], pts[0][1], [1, 1], style, true);
}
function _pdfPoly(doc, pts, style) {
    const seg = [];
    for (let i = 1; i < pts.length; i++) seg.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
    doc.lines(seg, pts[0][0], pts[0][1], [1, 1], style, true);
}
export function oaciSymbolDrawPdf(doc, icon, bearing, cx, cy, sizePt = 9, longueurM = null) {
    const name = String(icon || '');
    const s = sizePt / 100;
    const P = (ux, uy) => [cx + (ux - 50) * s, cy + (uy - 50) * s];
    const classe = name.endsWith('piste-dur') ? oaciClasseLongueur(longueurM) : null;
    if (OACI_STYLES[name.split('-')[0]] && classe === 'longue') {
        const c = PDF_COLORS[name.split('-')[0]] || PDF_COLORS.civil;
        const hdg = Number.isFinite(bearing) ? ((bearing % 180) + 180) % 180 : OACI_BAR_HEADING;
        const a = hdg * Math.PI / 180;
        // Point (ux, uy) de la boîte de 100, tourné autour du centre de hdg degrés (sens horaire, comme le SVG).
        const R = (ux, uy) => {
            const dx = ux - 50, dy = uy - 50;
            return [cx + (dx * Math.cos(a) - dy * Math.sin(a)) * s, cy + (dx * Math.sin(a) + dy * Math.cos(a)) * s];
        };
        const rect = (x, y, w, h) => [R(x, y), R(x + w, y), R(x + w, y + h), R(x, y + h)];
        doc.setFillColor(...c);
        doc.setDrawColor(...c);
        _pdfPoly(doc, PISTE_LONGUE.map(([x, y]) => R(x, y)), 'F');
        const ax = PISTE_LONGUE_AXE;
        doc.setFillColor(255, 255, 255);
        _pdfQuad(doc, rect(ax.x, ax.y, ax.w, ax.h), 'F');
        return;
    }
    if (name === 'desaffecte') {
        const c = [20, 20, 20];
        doc.setDrawColor(...c);
        doc.setFillColor(255, 255, 255);
        doc.setLineWidth(6 * s);
        doc.circle(cx, cy, 36 * s, 'FD');
        doc.line(...P(32, 32), ...P(68, 68));
        doc.line(...P(68, 32), ...P(32, 68));
        return;
    }
    if (name === 'prive') {
        const c = PDF_COLORS.civil;
        doc.setFillColor(...c);
        const tickW = 10.8, tickOut = 48, attach = 37.5, h = tickOut - attach;
        [[50 - tickW / 2, 50 - tickOut, tickW, h], [50 + attach, 50 - tickW / 2, h, tickW],
         [50 - tickW / 2, 50 + attach, tickW, h], [50 - tickOut, 50 - tickW / 2, h, tickW]]
            .forEach(([x, y, w, hh]) => {
                const p1 = P(x, y), p2 = P(x + w, y + hh);
                doc.rect(p1[0], p1[1], p2[0] - p1[0], p2[1] - p1[1], 'F');
            });
        doc.setDrawColor(...c);
        doc.setFillColor(255, 255, 255);
        doc.setLineWidth(7 * s);
        doc.circle(cx, cy, 34 * s, 'FD');
        doc.setFillColor(...c);
        const j1 = P(36, 27), j2 = P(45, 73);
        doc.rect(j1[0], j1[1], j2[0] - j1[0], j2[1] - j1[1], 'F');
        doc.circle(...P(51, 38), 13 * s, 'F');
        doc.setFillColor(255, 255, 255);
        doc.circle(...P(51, 38), 6 * s, 'F');
        return;
    }
    const st = OACI_STYLES[name.split('-')[0]];
    const type = name.split('-').slice(1).join('-');
    if (!st || !['piste-dur', 'bande', 'helistation', 'hydro'].includes(type)) return;
    const c = PDF_COLORS[name.split('-')[0]] || PDF_COLORS.civil;
    doc.setDrawColor(...c);
    doc.setFillColor(...c);
    const discR = 36, outerR = 25.6, outerW = 4.4, tickW = 10.8, tickOut = 48;
    const enCercle = type !== 'piste-dur';
    const attach = enCercle ? 37.5 : (st.doubleRing ? 34 + outerW / 2 : discR);
    const h = tickOut - attach;
    if (st.ticks) [[50 - tickW / 2, 50 - tickOut, tickW, h], [50 + attach, 50 - tickW / 2, h, tickW],
     [50 - tickW / 2, 50 + attach, tickW, h], [50 - tickOut, 50 - tickW / 2, h, tickW]]
        .forEach(([x, y, w, hh]) => {
            const p1 = P(x, y), p2 = P(x + w, y + hh);
            doc.rect(p1[0], p1[1], p2[0] - p1[0], p2[1] - p1[1], 'F');
        });
    if (type === 'piste-dur') {
        const r = st.doubleRing ? 27 : discR;
        if (st.doubleRing) {
            doc.setFillColor(255, 255, 255);
            doc.setLineWidth(outerW * s);
            doc.circle(cx, cy, 34 * s, 'FD');
            doc.setFillColor(...c);
        }
        doc.circle(cx, cy, r * s, 'F');
        const hdg = Number.isFinite(bearing) ? ((bearing % 180) + 180) % 180 : OACI_BAR_HEADING;
        const a = hdg * Math.PI / 180, chW = 7 * r / discR, chH = 37.5 * r / discR;
        const rot = (dx, dy) => [cx + (dx * Math.cos(a) - dy * Math.sin(a)) * s,
            cy + (dx * Math.sin(a) + dy * Math.cos(a)) * s];
        const pts = [rot(-chW, -chH), rot(chW, -chH), rot(chW, chH), rot(-chW, chH)];
        doc.setFillColor(255, 255, 255);
        _pdfQuad(doc, pts, 'F');
        return;
    }
    doc.setFillColor(255, 255, 255);
    doc.setLineWidth(7 * s);
    doc.circle(cx, cy, 34 * s, type === 'bande' ? 'S' : 'FD');
    if (st.doubleRing) {
        doc.setLineWidth(outerW * s);
        doc.circle(cx, cy, outerR * s, 'S');
    }
    const q = st.doubleRing ? 0.8 : 1;
    const Q = (ux, uy) => P(50 + ux * q, 50 + uy * q);
    if (type === 'helistation') {
        doc.setFillColor(...c);
        [[-14, -19, 9, 38], [5, -19, 9, 38], [-14, -4, 28, 8]].forEach(([x, y, w, hh]) => {
            const p1 = Q(x, y), p2 = Q(x + w, y + hh);
            doc.rect(p1[0], p1[1], p2[0] - p1[0], p2[1] - p1[1], 'F');
        });
    } else if (type === 'hydro') {
        doc.setLineWidth(6 * q * s);
        doc.line(...Q(0, -21), ...Q(0, 10));
        doc.line(...Q(-15, -14), ...Q(15, -14));
        const N = 12;
        for (let i = 0; i < N; i++) {
            const a1 = Math.PI * (1 - i / N), a2 = Math.PI * (1 - (i + 1) / N);
            doc.line(...Q(15 * Math.cos(a1), 4 + 13 * Math.sin(a1)), ...Q(15 * Math.cos(a2), 4 + 13 * Math.sin(a2)));
        }
        doc.setLineWidth(5 * q * s);
        doc.line(...Q(-19, -1), ...Q(-12, 6));
        doc.line(...Q(19, -1), ...Q(12, 6));
    }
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
