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
    civil: { color: '#174294', k: 1.0, doubleRing: false },
    mixte: { color: '#174294', k: 1.0, doubleRing: true },
    militaire: { color: '#E03020', k: 1.0, doubleRing: true },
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
// De 1000 à 2300 m : cercle à quatre taquets, barre de piste pleine orientée qui déborde du cercle,
// trait blanc au centre.
const PISTE_MOY = { r: 23.75, sw: 7.5, barW: 11, barH: 66, axeH: 34, axeW: 3 };
function _svgPisteLongue(c, hdg) {
    const pts = PISTE_LONGUE.map(([x, y]) => `${x},${y}`).join(' ');
    const a = PISTE_LONGUE_AXE;
    return SVG_OPEN
        + `<g transform="rotate(${hdg} 50 50)">`
        + `<polygon points="${pts}" fill="${c}"/>`
        + `<rect x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}" fill="#fff"/>`
        + `</g>` + SVG_CLOSE;
}
function _svgPisteMoyenne(c, hdg, st) {
    const p = PISTE_MOY;
    const attach = p.r + p.sw / 2;
    return SVG_OPEN
        + SVG_TICKS(c, attach, 48, 10.8)
        + (st.doubleRing ? `<circle cx="50" cy="50" r="${attach + 5}" fill="none" stroke="${c}" stroke-width="4"/>` : '')
        + `<circle cx="50" cy="50" r="${p.r}" fill="#fff" stroke="${c}" stroke-width="${p.sw}"/>`
        + `<g transform="rotate(${hdg} 50 50)">`
        + `<rect x="${50 - p.barW / 2}" y="${50 - p.barH / 2}" width="${p.barW}" height="${p.barH}" fill="${c}"/>`
        + `<rect x="${50 - p.axeW / 2}" y="${50 - p.axeH / 2}" width="${p.axeW}" height="${p.axeH}" fill="#fff"/>`
        + `</g>` + SVG_CLOSE;
}
export function oaciSymbolSvg(icon, bearing, longueurM = null) {
    const name = String(icon || '');
    const classe = name.endsWith('piste-dur') ? oaciClasseLongueur(longueurM) : null;
    const stL = OACI_STYLES[name.split('-')[0]];
    if (stL && (classe === 'longue' || classe === 'moyenne')) {
        const hdg = Number.isFinite(bearing) ? ((bearing % 180) + 180) % 180 : OACI_BAR_HEADING;
        return classe === 'longue' ? _svgPisteLongue(stL.color, hdg) : _svgPisteMoyenne(stL.color, hdg, stL);
    }
    if (name === 'desaffecte') {
        const c = '#141414';
        return SVG_OPEN
            + `<circle cx="50" cy="50" r="28" fill="none" stroke="${c}" stroke-width="16"/>`
            + `<g stroke="${c}" stroke-width="7"><line x1="32" y1="32" x2="68" y2="68"/><line x1="68" y1="32" x2="32" y2="68"/></g>`
            + SVG_CLOSE;
    }
    if (name === 'prive') {
        const c = OACI_STYLES.civil.color;
        return SVG_OPEN
            + SVG_TICKS(c, 36, 48, 10.8)
            + `<circle cx="50" cy="50" r="36" fill="${c}"/>`
            + `<g fill="#fff"><rect x="40" y="27" width="9" height="50"/>`
            + `<circle cx="55" cy="37" r="14"/></g>`
            + `<circle cx="55" cy="37" r="7" fill="${c}"/>`
            + SVG_CLOSE;
    }
    const st = OACI_STYLES[name.split('-')[0]];
    const type = name.split('-').slice(1).join('-');
    if (!st || !['piste-dur', 'bande', 'helistation', 'hydro'].includes(type)) return null;
    const k = st.k, c = st.color;
    const discR = 36 * k;
    const outerR = 25.6 * k, outerW = 4.4 * k;
    const tickW = 10.8 * k, tickOut = 48 * k;
    const attach = st.doubleRing ? outerR + outerW / 2 : (type === 'bande' ? 34 * k + 3.5 * k : discR);
    let core = '';
    if (type === 'piste-dur') {
        const hdg = Number.isFinite(bearing) ? ((bearing % 180) + 180) % 180 : OACI_BAR_HEADING;
        const chW = 14 * k, chHalf = 37.5 * k;
        core = `<circle cx="50" cy="50" r="${discR}" fill="${c}"/>`
            + `<g transform="rotate(${hdg} 50 50)"><rect x="${50 - chW / 2}" y="${50 - chHalf}" width="${chW}" height="${2 * chHalf}" fill="#fff"/></g>`;
    } else if (type === 'bande') {
        const ringR = 34 * k, ringW = 7 * k;
        core = `<circle cx="50" cy="50" r="${ringR}" fill="none" stroke="${c}" stroke-width="${ringW}"/>`;
    } else if (type === 'helistation') {
        core = `<circle cx="50" cy="50" r="${discR}" fill="${c}"/>`
            + `<g fill="#fff">`
            + `<rect x="${50 - 14 * k}" y="${50 - 19 * k}" width="${9 * k}" height="${38 * k}"/>`
            + `<rect x="${50 + 5 * k}" y="${50 - 19 * k}" width="${9 * k}" height="${38 * k}"/>`
            + `<rect x="${50 - 14 * k}" y="${50 - 4 * k}" width="${28 * k}" height="${8 * k}"/>`
            + `</g>`;
    } else if (type === 'hydro') {
        core = `<circle cx="50" cy="50" r="${discR}" fill="${c}"/>`
            + `<g stroke="#fff" fill="none" stroke-width="${7 * k}">`
            + `<line x1="50" y1="${50 - 21 * k}" x2="50" y2="${50 + 10 * k}"/>`
            + `<line x1="${50 - 15 * k}" y1="${50 - 14 * k}" x2="${50 + 15 * k}" y2="${50 - 14 * k}"/>`
            + `<path d="M ${50 - 15 * k} ${50 + 4 * k} A ${15 * k} ${13 * k} 0 0 0 ${50 + 15 * k} ${50 + 4 * k}"/>`
            + `</g>`
            + `<g stroke="#fff" stroke-width="${6 * k}">`
            + `<line x1="${50 - 19 * k}" y1="${50 - 1 * k}" x2="${50 - 12 * k}" y2="${50 + 6 * k}"/>`
            + `<line x1="${50 + 19 * k}" y1="${50 - 1 * k}" x2="${50 + 12 * k}" y2="${50 + 6 * k}"/>`
            + `</g>`;
    }
    return SVG_OPEN
        + SVG_TICKS(c, attach, tickOut, tickW)
        + (st.doubleRing ? `<circle cx="50" cy="50" r="${outerR}" fill="none" stroke="${c}" stroke-width="${outerW}"/>` : '')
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
    if (OACI_STYLES[name.split('-')[0]] && (classe === 'longue' || classe === 'moyenne')) {
        const st = OACI_STYLES[name.split('-')[0]];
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
        if (classe === 'longue') {
            _pdfPoly(doc, PISTE_LONGUE.map(([x, y]) => R(x, y)), 'F');
            const ax = PISTE_LONGUE_AXE;
            doc.setFillColor(255, 255, 255);
            _pdfQuad(doc, rect(ax.x, ax.y, ax.w, ax.h), 'F');
            return;
        }
        const p = PISTE_MOY, attach = p.r + p.sw / 2, tickW = 10.8, tickOut = 48, h = tickOut - attach;
        [[50 - tickW / 2, 50 - tickOut, tickW, h], [50 + attach, 50 - tickW / 2, h, tickW],
         [50 - tickW / 2, 50 + attach, tickW, h], [50 - tickOut, 50 - tickW / 2, h, tickW]]
            .forEach(([x, y, w, hh]) => {
                const p1 = P(x, y), p2 = P(x + w, y + hh);
                doc.rect(p1[0], p1[1], p2[0] - p1[0], p2[1] - p1[1], 'F');
            });
        if (st.doubleRing) {
            doc.setLineWidth(4 * s);
            doc.circle(cx, cy, (attach + 5) * s, 'S');
        }
        doc.setFillColor(255, 255, 255);
        doc.setLineWidth(p.sw * s);
        doc.circle(cx, cy, p.r * s, 'FD');
        doc.setFillColor(...c);
        _pdfQuad(doc, rect(50 - p.barW / 2, 50 - p.barH / 2, p.barW, p.barH), 'F');
        doc.setFillColor(255, 255, 255);
        _pdfQuad(doc, rect(50 - p.axeW / 2, 50 - p.axeH / 2, p.axeW, p.axeH), 'F');
        return;
    }
    if (name === 'desaffecte') {
        const c = [20, 20, 20];
        doc.setDrawColor(...c);
        doc.setLineWidth(16 * s);
        doc.circle(cx, cy, 28 * s, 'S');
        doc.setLineWidth(7 * s);
        doc.line(...P(32, 32), ...P(68, 68));
        doc.line(...P(68, 32), ...P(32, 68));
        return;
    }
    if (name === 'prive') {
        const c = PDF_COLORS.civil;
        doc.setFillColor(...c);
        const tickW = 10.8, tickOut = 48, attach = 36, h = tickOut - attach;
        [[50 - tickW / 2, 50 - tickOut, tickW, h], [50 + attach, 50 - tickW / 2, h, tickW],
         [50 - tickW / 2, 50 + attach, tickW, h], [50 - tickOut, 50 - tickW / 2, h, tickW]]
            .forEach(([x, y, w, hh]) => {
                const p1 = P(x, y), p2 = P(x + w, y + hh);
                doc.rect(p1[0], p1[1], p2[0] - p1[0], p2[1] - p1[1], 'F');
            });
        doc.circle(cx, cy, 36 * s, 'F');
        doc.setFillColor(255, 255, 255);
        const j1 = P(40, 27), j2 = P(49, 77);
        doc.rect(j1[0], j1[1], j2[0] - j1[0], j2[1] - j1[1], 'F');
        doc.circle(...P(55, 37), 14 * s, 'F');
        doc.setFillColor(...c);
        doc.circle(...P(55, 37), 7 * s, 'F');
        return;
    }
    const st = OACI_STYLES[name.split('-')[0]];
    const type = name.split('-').slice(1).join('-');
    if (!st || !['piste-dur', 'bande', 'helistation', 'hydro'].includes(type)) return;
    const c = PDF_COLORS[name.split('-')[0]] || PDF_COLORS.civil;
    doc.setDrawColor(...c);
    doc.setFillColor(...c);
    const discR = 36, outerR = 25.6, outerW = 4.4, tickW = 10.8, tickOut = 48;
    const attach = st.doubleRing ? outerR + outerW / 2 : (type === 'bande' ? 34 + 3.5 : discR);
    const h = tickOut - attach;
    [[50 - tickW / 2, 50 - tickOut, tickW, h], [50 + attach, 50 - tickW / 2, h, tickW],
     [50 - tickW / 2, 50 + attach, tickW, h], [50 - tickOut, 50 - tickW / 2, h, tickW]]
        .forEach(([x, y, w, hh]) => {
            const p1 = P(x, y), p2 = P(x + w, y + hh);
            doc.rect(p1[0], p1[1], p2[0] - p1[0], p2[1] - p1[1], 'F');
        });
    if (st.doubleRing) {
        doc.setLineWidth(outerW * s);
        doc.circle(cx, cy, outerR * s, 'S');
    }
    if (type === 'piste-dur') {
        doc.circle(cx, cy, discR * s, 'F');
        const hdg = Number.isFinite(bearing) ? ((bearing % 180) + 180) % 180 : OACI_BAR_HEADING;
        const a = hdg * Math.PI / 180, chW = 14 / 2, chH = 37.5;
        const rot = (dx, dy) => [cx + (dx * Math.cos(a) - dy * Math.sin(a)) * s,
            cy + (dx * Math.sin(a) + dy * Math.cos(a)) * s];
        const pts = [rot(-chW, -chH), rot(chW, -chH), rot(chW, chH), rot(-chW, chH)];
        doc.setFillColor(255, 255, 255);
        _pdfQuad(doc, pts, 'F');
    } else if (type === 'bande') {
        doc.setLineWidth(7 * s);
        doc.circle(cx, cy, 34 * s, 'S');
    } else if (type === 'helistation') {
        doc.circle(cx, cy, discR * s, 'F');
        doc.setFillColor(255, 255, 255);
        [[-14, -19, 9, 38], [5, -19, 9, 38], [-14, -4, 28, 8]].forEach(([x, y, w, hh]) => {
            const p1 = P(50 + x, 50 + y), p2 = P(50 + x + w, 50 + y + hh);
            doc.rect(p1[0], p1[1], p2[0] - p1[0], p2[1] - p1[1], 'F');
        });
    } else if (type === 'hydro') {
        doc.circle(cx, cy, discR * s, 'F');
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(7 * s);
        // Même ancre que le symbole de la carte (SVG) : tige, jas, arc inférieur et deux pattes (audit du 06/12/2026).
        doc.line(...P(50, 29), ...P(50, 60));
        doc.line(...P(35, 36), ...P(65, 36));
        const N = 12;
        for (let i = 0; i < N; i++) {
            const a1 = Math.PI * (1 - i / N), a2 = Math.PI * (1 - (i + 1) / N);
            doc.line(...P(50 + 15 * Math.cos(a1), 54 + 13 * Math.sin(a1)), ...P(50 + 15 * Math.cos(a2), 54 + 13 * Math.sin(a2)));
        }
        doc.setLineWidth(6 * s);
        doc.line(...P(31, 49), ...P(38, 56));
        doc.line(...P(69, 49), ...P(62, 56));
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
