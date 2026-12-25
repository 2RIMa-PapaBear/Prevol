
const PAGE = { w: 595.28, h: 419.53 };

const M = 16;
const HDR_H = 30;
const LEG_H = 15;
const TILE = 256;
const MINUTES_PT = { ecart: 2, petit: 3, grand: 7, texte: 14, demiTexte: 3.8, marge: 1, pasPetit: 2.5, pasGrand: 4, pasTexte: 6 };

import { graduationsTemps, placesChevron, graduationsMinutes, branchesRepassees, distanceSegment, rayonCercles, segmentHorsCercles } from './geo.js';
import { radionavFreqText, radionavTraces, RADIONAV_VB } from './oaci-radionav.js';
import { ROSE_KINDS, roseVorGeometrie, declinaisonGeomag } from './rose-vor.js';
import { oaciSymbolDrawPdf, _oaciEtiquettesAGauche } from './oaci-symbols.js';
import { _crossSegments2D } from './zone-crosses.js';
import { ACTIVITES_SYMBOLES, placerActivites, couleurActivite, referenceDedans, symboleActivite, activiteCable } from './activites-symboles.js';
import { dessinerSvgPdf, lisereTraces } from './pdf-svg.js';
import { placerEtiquettesRdp, placerEtiquetteEspace, choisirPlaceEchelle, RTBA_STYLE } from './rdp-etiquettes.js';
import { traitsLimite } from './fir-limites.js';
import { symboleObstacle, etiquettesObstacle, obstacleTraces, vbObstacle, feuTraces, FEU_VB } from './obstacles-symboles.js';
import { SURVOL_COULEUR, sensInterieur, hauteurSurvolTexte, centreAnneau, anneauxPrn, anneauPrincipal } from './survol-reglemente.js';

const INK = [17, 24, 39];
const MUTED = [100, 116, 139];
const SUB_INK = [51, 65, 85];
const LINE = [148, 163, 184];
const ROUTE = [213, 43, 30]; // rouge carte OACI, comme la route de la carte régionale
const AMBER = [180, 83, 9];
const PAPER = [253, 252, 248];
const MIL_RED = [224, 48, 32];
const OACI_BLEU = [23, 66, 148];
export function mapArea() {
    return {
        x: M + 10,
        y: M + HDR_H + 6,
        w: PAGE.w - 2 * (M + 10),
        h: PAGE.h - 2 * M - HDR_H - LEG_H - 18,
    };
}

export function lonToPx(lon, z) {
    return ((lon + 180) / 360) * TILE * 2 ** z;
}

export function latToPx(lat, z) {
    const s = Math.min(0.9999, Math.max(-0.9999, Math.sin((lat * Math.PI) / 180)));
    return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z;
}
export function groundMPerPx(lat, z) {
    return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
}
export function computeMapBounds(points, extraPoints = [], opts = {}) {
    const marginFrac = opts.marginFrac ?? 0.15;
    const minSpanNm = opts.minSpanNm ?? 30;
    const aspect = opts.aspect ?? 0;
    const all = [...(points || []), ...(extraPoints || [])]
        .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon));
    if (!all.length) return null;
    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    for (const p of all) {
        if (p.lat < minLat) minLat = p.lat;
        if (p.lat > maxLat) maxLat = p.lat;
        if (p.lon < minLon) minLon = p.lon;
        if (p.lon > maxLon) maxLon = p.lon;
    }
    const midRad = ((minLat + maxLat) / 2) * (Math.PI / 180);
    const cosMid = Math.max(0.2, Math.cos(midRad));
    const dLatN = (maxLat - minLat) * 60;
    const dLonN = (maxLon - minLon) * 60 * cosMid;
    const marginNm = Math.max(dLatN, dLonN) * marginFrac;
    let hN = Math.max(dLatN + 2 * marginNm, minSpanNm);
    let wN = Math.max(dLonN + 2 * marginNm, minSpanNm);
    if (aspect > 0) {
        if (wN / hN < aspect) wN = hN * aspect;
        else hN = wN / aspect;
    }
    const cLat = (minLat + maxLat) / 2, cLon = (minLon + maxLon) / 2;
    return {
        minLat: cLat - hN / 120, maxLat: cLat + hN / 120,
        minLon: cLon - wN / (120 * cosMid), maxLon: cLon + wN / (120 * cosMid),
    };
}
export function pickTileZoom(b, opts = {}) {
    const minPx = opts.minPx ?? 1250;
    const maxPx = opts.maxPx ?? 1900;
    let z = 5;
    for (let k = 5; k <= 14; k++) {
        if (lonToPx(b.maxLon, k) - lonToPx(b.minLon, k) <= maxPx) z = k;
        else break;
    }
    if (z < 14 && lonToPx(b.maxLon, z) - lonToPx(b.minLon, z) < minPx) z += 1;
    return z;
}
export function tileRangeFor(b, z) {
    const x0 = Math.floor(lonToPx(b.minLon, z) / TILE);
    const x1 = Math.floor(lonToPx(b.maxLon, z) / TILE);
    const y0 = Math.floor(latToPx(b.maxLat, z) / TILE);
    const y1 = Math.floor(latToPx(b.minLat, z) / TILE);
    return { z, x0, y0, nx: x1 - x0 + 1, ny: y1 - y0 + 1 };
}
export function safeTileRange(b, z) {
    let r = tileRangeFor(b, z);
    while (r.nx * r.ny > 48 && r.z > 5) r = tileRangeFor(b, r.z - 1);
    return r;
}

function _hex(c) { return Array.isArray(c) ? c : [16, 24, 40]; }
function _label(doc, txt, x, y, opt = {}) {
    if (!txt) return;
    const size = opt.size ?? 7;
    const font = opt.bold && opt.italic ? 'bolditalic' : opt.bold ? 'bold' : (opt.italic ? 'italic' : 'normal');
    doc.setFont('helvetica', font);
    doc.setFontSize(size);
    let t = String(txt);
    if (opt.maxW) {
        if (doc.getTextWidth(t) > opt.maxW) {
            while (t.length > 1 && doc.getTextWidth(t + '…') > opt.maxW) t = t.slice(0, -1);
            t += '…';
        }
    }
    doc.setTextColor(..._hex(opt.color || INK));
    doc.text(t, x, y, { align: opt.align || 'left' });
}
function _ringPath(doc, ring, xy, style) {
    const p0 = xy(ring[0][0], ring[0][1]);
    const seg = [];
    let prev = p0;
    for (let i = 1; i < ring.length; i++) {
        const p = xy(ring[i][0], ring[i][1]);
        seg.push([p[0] - prev[0], p[1] - prev[1]]);
        prev = p;
    }
    doc.lines(seg, p0[0], p0[1], [1, 1], style, true);
}

// Zones R, P, D : bande intérieure rayée de traits à 45° sur la page, quelle que soit l'orientation de la limite
// (comme sur la carte). Bande = union de rectangles centrés sur chaque côté et de carrés aux sommets, coupée par
// l'intérieur de la zone ; même sens de parcours pour tous, sinon leurs recouvrements feraient des trous.
// Mesures : celles de la carte (bande 8,5 px, pas 5/1,3 px, trait 1,2 px) à l'échelle du PDF (0,383 pt par px).
const HACHURE_PDF = { bande: 3.25, pas: 1.47, trait: 0.46 };
function _hachuresPdf(doc, rings, xy, color, area, quadrillage = false) {
    const w = HACHURE_PDF.bande;
    const anneaux = rings.map((r) => r.map((p) => xy(p[0], p[1])));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const a of anneaux) for (const [x, y] of a) {
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    x0 = Math.max(x0, area.x); y0 = Math.max(y0, area.y);
    x1 = Math.min(x1, area.x + area.w); y1 = Math.min(y1, area.y + area.h);
    if (x1 <= x0 || y1 <= y0) return;
    doc.saveGraphicsState();
    for (const a of anneaux) _ringPathPts(doc, a);
    doc.clip(); doc.discardPath();
    for (const a of anneaux) {
        for (let i = 0; i < a.length; i++) {
            const [ax, ay] = a[i], [bx, by] = a[(i + 1) % a.length];
            const l = Math.hypot(bx - ax, by - ay);
            if (l < 1e-6) continue;
            const nx = -(by - ay) / l * w, ny = (bx - ax) / l * w;
            _ringPathPts(doc, [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]]);
            _ringPathPts(doc, [[ax - w, ay - w], [ax - w, ay + w], [ax + w, ay + w], [ax + w, ay - w]]);
        }
    }
    doc.clip(); doc.discardPath();
    doc.setDrawColor(..._hex(color));
    doc.setLineWidth(HACHURE_PDF.trait);
    doc.setLineDashPattern([], 0);
    // Traits « / » : x + y = c, espacés de pas perpendiculairement.
    const dc = HACHURE_PDF.pas * Math.SQRT2;
    for (let c = Math.floor((x0 + y0) / dc) * dc; c <= x1 + y1; c += dc) doc.line(c - y1, y1, c - y0, y0);
    // Zone P (légende SCAN OACI 2026) : quadrillage, traits « \\ » en plus.
    if (quadrillage) for (let c = Math.floor((x0 - y1) / dc) * dc; c <= x1 - y0; c += dc) doc.line(c + y0, y0, c + y1, y1);
    doc.restoreGraphicsState();
}
// RTBA (légende SCAN OACI 2026) : hachures larges sur toute la zone, mesures de la carte à l'échelle du PDF.
const RTBA_PDF = { pas: RTBA_STYLE.pas * 0.383, trait: RTBA_STYLE.trait * 0.383, bord: 1.2, tirets: [4.6, 2.7] };
function _rtbaPdf(doc, rings, xy, color, area) {
    const anneaux = rings.map((r) => r.map((p) => xy(p[0], p[1])));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const a of anneaux) for (const [x, y] of a) {
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    x0 = Math.max(x0, area.x); y0 = Math.max(y0, area.y);
    x1 = Math.min(x1, area.x + area.w); y1 = Math.min(y1, area.y + area.h);
    if (x1 <= x0 || y1 <= y0) return;
    doc.saveGraphicsState();
    for (const a of anneaux) _ringPathPts(doc, a);
    doc.clip(); doc.discardPath();
    doc.setGState(new doc.GState({ opacity: RTBA_STYLE.opacite, 'stroke-opacity': RTBA_STYLE.opacite }));
    doc.setDrawColor(..._hex(color));
    doc.setLineWidth(RTBA_PDF.trait);
    doc.setLineDashPattern([], 0);
    const dc = RTBA_PDF.pas * Math.SQRT2;
    for (let c = Math.floor((x0 + y0) / dc) * dc; c <= x1 + y1; c += dc) doc.line(c - y1, y1, c - y0, y0);
    doc.restoreGraphicsState();
}
function _ringPathPts(doc, pts) {
    const seg = [];
    for (let i = 1; i < pts.length; i++) seg.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
    doc.lines(seg, pts[0][0], pts[0][1], [1, 1], null, true);
}
// Symboles d'activités (parachutage, voltige, ballon, aéromodélisme, planeurs), dessinés comme sur la carte
// au zoom 10 et à l'échelle du PDF, placés sans se recouvrir ni recouvrir les terrains et radiophares.
const ACTIVITE_PDF_K = 0.36;
const ACTIVITE_PDF_LISERE = 0.6;
const OBST_PDF = { hauteur: 7.6, feu: 6, taille: 5, couleur: '#174294' };
function _obstaclesPdf(doc, d, xy, map) {
    if (!d) return null;
    const rgb = [1, 3, 5].map((i) => parseInt(OBST_PDF.couleur.slice(i, i + 2), 16));
    const s = OBST_PDF.hauteur / 32;
    const dedans = (x, y) => x >= map.x && x <= map.x + map.w && y >= map.y && y <= map.y + map.h;
    for (const f of d.feux || []) {
        const [x, y] = xy(f.p[0], f.p[1]);
        if (!dedans(x, y)) continue;
        const k = OBST_PDF.feu / FEU_VB.w;
        dessinerSvgPdf(doc, feuTraces(OBST_PDF.couleur), x - (FEU_VB.cx - FEU_VB.x) * k, y - (FEU_VB.cy - FEU_VB.y) * k, k, FEU_VB);
    }
    const occupes = [];
    const libre = (b) => !occupes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    const tries = (d.obstacles || []).slice().sort((a, b) => (b.elevFt ?? 0) - (a.elevFt ?? 0));
    for (const o of tries) {
        const [x, y] = xy(o.lat, o.lon);
        if (!dedans(x, y)) continue;
        const sym = symboleObstacle(o);
        const vb = vbObstacle(sym);
        const ox = x - (vb.cx - vb.x) * s, oy = y - (vb.cy - vb.y) * s;
        dessinerSvgPdf(doc, obstacleTraces(sym, OBST_PDF.couleur), ox, oy, s, vb);
        occupes.push([ox, oy, ox + vb.w * s, oy + vb.h * s]);
    }
    const chiffres = [];
    const boites = [];
    const symboles = occupes.map(([x0, y0, x1, y1]) => ({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }));
    for (const o of tries) {
        const [x, y] = xy(o.lat, o.lon);
        if (!dedans(x, y)) continue;
        const e = etiquettesObstacle(o);
        const vb = vbObstacle(symboleObstacle(o));
        const lx = x + (vb.w - vb.cx + vb.x) * s + 0.6, haut = y - (vb.cy - vb.y) * s;
        doc.setFont('helvetica', 'bolditalic');
        doc.setFontSize(OBST_PDF.taille + 0.6);
        const w1 = e.sommet ? doc.getTextWidth(e.sommet) : 0;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(OBST_PDF.taille);
        const w2 = e.hauteur ? doc.getTextWidth(e.hauteur) : 0;
        const l1 = haut + OBST_PDF.taille * 0.75, l2 = l1 + OBST_PDF.taille * 0.95;
        const boite = [lx, haut - 0.3, lx + Math.max(w1, w2), l2 + 1];
        if (!libre(boite)) continue;
        occupes.push(boite);
        boites.push({ x: boite[0], y: boite[1], w: boite[2] - boite[0], h: boite[3] - boite[1] });
        if (e.sommet) chiffres.push({ t: e.sommet, x: lx, y: l1, w: w1, size: OBST_PDF.taille + 0.6, italic: true });
        if (e.hauteur) chiffres.push({ t: e.hauteur, x: lx, y: l2, w: w2, size: OBST_PDF.taille, italic: false });
    }
    return {
        boites,
        symboles,
        fonds: () => {
            doc.setGState(new doc.GState({ opacity: 0.7 }));
            doc.setFillColor(255, 255, 255);
            for (const c of chiffres) doc.rect(c.x - 0.3, c.y - c.size * 0.78, c.w + 0.6, c.size * 0.95, 'F');
            doc.setGState(new doc.GState({ opacity: 1 }));
        },
        textes: () => {
            for (const c of chiffres) _label(doc, c.t, c.x, c.y, { size: c.size, bold: true, italic: c.italic, color: rgb });
        },
    };
}

const SURVOL_PDF = { trait: 0.6, pas: 5.5, long: 1.4, rayon: 0.55, symbole: 5.6, taille: 5.6 };
function _survolsPdf(doc, s, xy) {
    if (!s) return;
    const rouge = [parseInt(SURVOL_COULEUR.slice(1, 3), 16), parseInt(SURVOL_COULEUR.slice(3, 5), 16), parseInt(SURVOL_COULEUR.slice(5, 7), 16)];
    const hauteur = (x, y, txt) => { if (txt) _label(doc, txt, x + SURVOL_PDF.symbole / 2 + 1, y + 1.8, { size: SURVOL_PDF.taille, bold: true, color: rouge }); };
    const contour = (anneau) => {
        const pts = [...anneau, anneau[0]].map(([la, lo]) => xy(la, lo));
        doc.setDrawColor(...rouge);
        doc.setFillColor(...rouge);
        doc.setLineWidth(SURVOL_PDF.trait);
        doc.setLineDashPattern([], 0);
        doc.lines(pts.slice(1).map((q, i) => [q[0] - pts[i][0], q[1] - pts[i][1]]), pts[0][0], pts[0][1], [1, 1], 'S', false);
        for (const [, , x, y] of traitsLimite(pts, sensInterieur(anneau), SURVOL_PDF)) doc.circle(x, y, SURVOL_PDF.rayon, 'F');
    };
    for (const parc of s.parcs || []) {
        let plus = null;
        for (const poly of parc.polygones) { contour(poly[0]); if (!plus || poly[0].length > plus.length) plus = poly[0]; }
        if (plus) { const [x, y] = xy(...centreAnneau(plus)); hauteur(x, y, hauteurSurvolTexte(parc)); }
    }
    const r = SURVOL_PDF.symbole / 2;
    for (const item of s.prn || []) {
        const anneaux = anneauxPrn(item);
        if (anneaux) {
            for (const a of anneaux) contour(a);
            const [x, y] = xy(...centreAnneau(anneauPrincipal(anneaux)));
            hauteur(x, y, hauteurSurvolTexte(item));
            continue;
        }
        const [x, y] = xy(item.p[0], item.p[1]);
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(...rouge);
        doc.circle(x, y, r * 0.8, 'F');
        doc.setLineWidth(0.6);
        doc.setLineDashPattern([r * 0.23, r * 0.16], 0);
        doc.circle(x, y, r * 0.8, 'S');
        doc.setLineDashPattern([], 0);
        doc.setFillColor(...rouge);
        doc.circle(x, y, r * 0.27, 'F');
        hauteur(x, y, hauteurSurvolTexte(item));
    }
    for (const item of s.sur || []) {
        const [x, y] = xy(item.p[0], item.p[1]);
        doc.setFillColor(...rouge);
        doc.roundedRect(x - r, y - r, 2 * r, 2 * r, r * 0.35, r * 0.35, 'F');
        doc.setFillColor(255, 255, 255);
        doc.circle(x, y, r * 0.6, 'F');
        doc.setFillColor(...rouge);
        doc.circle(x, y, r * 0.27, 'F');
        hauteur(x, y, hauteurSurvolTexte(item));
    }
}

const FIR_PDF = { trait: 0.6, pas: 16, long: 2.4 };
function _limitesFirPdf(doc, lignes, xy) {
    if (!lignes?.length) return;
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(FIR_PDF.trait);
    doc.setLineDashPattern([], 0);
    doc.setLineCap('butt');
    for (const l of lignes) {
        const pts = l.c.map(([la, lo]) => xy(la, lo));
        doc.lines(pts.slice(1).map((q, i) => [q[0] - pts[i][0], q[1] - pts[i][1]]), pts[0][0], pts[0][1], [1, 1], 'S', false);
        for (const [x1, y1, x2, y2] of traitsLimite(pts, -l.g, FIR_PDF)) doc.line(x1, y1, x2, y2);
    }
}

function _triangleIfrPdf(doc, pts, xy) {
    const [a, g, d] = pts.map(([la, lo]) => xy(la, lo));
    const pas = 1.6;
    const dedans = (x, y) => {
        const s1 = (g[0] - a[0]) * (y - a[1]) - (g[1] - a[1]) * (x - a[0]);
        const s2 = (d[0] - g[0]) * (y - g[1]) - (d[1] - g[1]) * (x - g[0]);
        const s3 = (a[0] - d[0]) * (y - d[1]) - (a[1] - d[1]) * (x - d[0]);
        return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
    };
    const xs = [a[0], g[0], d[0]], ys = [a[1], g[1], d[1]];
    doc.setFillColor(...MIL_RED);
    for (let x = Math.ceil(Math.min(...xs) / pas) * pas; x <= Math.max(...xs); x += pas) {
        for (let y = Math.ceil(Math.min(...ys) / pas) * pas; y <= Math.max(...ys); y += pas) {
            if (dedans(x, y)) doc.circle(x, y, 0.3, 'F');
        }
    }
    doc.setDrawColor(...MIL_RED);
    doc.setLineWidth(0.6);
    doc.line(g[0], g[1], a[0], a[1]);
    doc.line(a[0], a[1], d[0], d[1]);
}
function _roseVorPdf(doc, n, xy) {
    const g = roseVorGeometrie(n.lat, n.lon, declinaisonGeomag(n.lat, n.lon));
    if (!g) return;
    const [cx, cy] = xy(n.lat, n.lon);
    const [, yn] = xy(n.lat + g.rayonNm / 60, n.lon);
    doc.setDrawColor(...OACI_BLEU);
    doc.setFillColor(...OACI_BLEU);
    doc.setLineWidth(0.5);
    doc.circle(cx, cy, Math.abs(cy - yn), 'S');
    doc.setLineWidth(0.6);
    for (const [p1, p2] of g.graduations) {
        const [x1, y1] = xy(...p1), [x2, y2] = xy(...p2);
        doc.line(x1, y1, x2, y2);
    }
    const plein = (t) => {
        const [a, b, c] = t.map((p) => xy(...p));
        doc.triangle(a[0], a[1], b[0], b[1], c[0], c[1], 'F');
    };
    g.cardinaux.forEach(plein);
    const [l1, l2] = g.nord.ligne.map((p) => xy(...p));
    doc.setLineWidth(0.5);
    doc.line(l1[0], l1[1], l2[0], l2[1]);
    plein(g.nord.pointe);
}
function _activitesPdf(doc, activites, xy, area, occupes) {
    const K = ACTIVITE_PDF_K;
    const ent = [];
    for (const a of activites || []) {
        if (!ACTIVITES_SYMBOLES[a.kind] || !Number.isFinite(a.site?.lat) || !Number.isFinite(a.site?.lon)) continue;
        const [x, y] = xy(a.site.lat, a.site.lon);
        if (x < area.x + 4 || x > area.x + area.w - 4 || y < area.y + 4 || y > area.y + area.h - 4) continue;
        const kind = symboleActivite(a.kind, a.site);
        const t = ACTIVITES_SYMBOLES[kind].taille(10);
        ent.push({ kind, site: a.site, x, y, h: t.h * K, ref: t.ref * K });
    }
    const places = placerActivites(ent, { k: K, occupes });
    const boites = [];
    const dessins = [];
    ent.forEach((e, i) => {
        const p = places[i];
        const ox = e.x + p.left, oy = e.y + p.top;
        const ref = String(e.site.ref ?? '');
        const dedans = ref ? referenceDedans(e.kind, ref, { left: ox, top: oy, w: p.w, h: p.h }, e.ref) : null;
        let numero = null;
        if (ref && !dedans) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(e.ref);
            const tw = doc.getTextWidth(ref);
            numero = { x: p.refG ? ox - K - tw : ox + p.w + K, y: oy - 0.45 * e.ref, w: tw, h: e.ref };
            boites.push(numero);
        }
        const cable = activiteCable(e.kind, e.site) ? e.ref * 0.8 : 0;
        if (cable) {
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(cable);
            const w = doc.getTextWidth('CABLE');
            boites.push({ x: ox + p.w / 2 - w / 2, y: oy + p.h, w, h: cable });
        }
        boites.push({ x: ox, y: oy, w: p.w, h: p.h });
        dessins.push({ e, p, ox, oy, ref, dedans, numero, cable });
    });
    const dessiner = () => dessins.forEach(({ e, p, ox, oy, ref, dedans, numero, cable }) => {
        const { vb, traces, lisere } = ACTIVITES_SYMBOLES[e.kind];
        const couleur = couleurActivite(e.kind, e.site);
        const s = p.h / vb.h;
        doc.setLineJoin('round');
        if (lisere) dessinerSvgPdf(doc, lisereTraces(traces(couleur), ACTIVITE_PDF_LISERE / s), ox, oy, s, vb);
        dessinerSvgPdf(doc, traces(couleur), ox, oy, s, vb);
        if (dedans) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(dedans.taille);
            doc.setTextColor(..._hexRgb(couleur));
            doc.text(ref, dedans.x, dedans.y + dedans.taille * 0.35, { align: 'center' });
        } else if (numero) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(e.ref);
            doc.setGState(new doc.GState({ opacity: 0.7 }));
            doc.setFillColor(255, 255, 255);
            doc.rect(numero.x - 0.3, numero.y, numero.w + 0.6, e.ref, 'F');
            doc.setGState(new doc.GState({ opacity: 1 }));
            doc.setTextColor(..._hexRgb(couleur));
            doc.text(ref, numero.x, numero.y + e.ref * 0.78);
        }
        if (cable) {
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(cable);
            const w = doc.getTextWidth('CABLE');
            doc.setGState(new doc.GState({ opacity: 0.7 }));
            doc.setFillColor(255, 255, 255);
            doc.rect(ox + p.w / 2 - w / 2 - 0.3, oy + p.h, w + 0.6, cable, 'F');
            doc.setGState(new doc.GState({ opacity: 1 }));
            doc.setTextColor(..._hexRgb(couleur));
            doc.text('CABLE', ox + p.w / 2, oy + p.h + cable * 0.85, { align: 'center' });
        }
        doc.setTextColor(...INK);
    });
    return { boites, dessiner };
}
const _hexRgb = (h) => [1, 3, 5].map((i) => parseInt(String(h).slice(i, i + 2), 16));
function _rectsOverlap(a, b) {
    return a.x < b.x + b.w + 1 && b.x < a.x + a.w + 1 && a.y < b.y + b.h + 1 && b.y < a.y + a.h + 1;
}
// Références des zones R, P, D (comme sur la carte) : au centre de la zone, une ligne par zone superposée ;
// sans place dedans, juste à côté, soulignées et reliées à la zone par un trait fin de la même couleur.
const RDP_PDF = { taille: 6, ligne: 6.6, pad: 1.2, barre: 19, ecartBarre: 1.4, cadre: 3, ecartSousBlocs: 3.5 };
function _rdpEtiquettesPdf(doc, zones, area, occupes, evites = []) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(RDP_PDF.taille);
    const sousBlocsDe = (blocs) => {
        const sous = [];
        for (const l of blocs) {
            if (l.nom || !sous.length) sous.push([]);
            sous[sous.length - 1].push(l);
        }
        return sous;
    };
    const partsRtba = (b) => ({
        alt: b.filter((l) => l.altMax),
        frac: b.filter((l) => !l.nom && !l.altMax && !l.freq && !l.indicatif),
        reste: b.filter((l) => l.freq || l.indicatif),
    });
    const tw = (t) => doc.getTextWidth(t);
    const lignesRtba = (b) => { const { alt, frac, reste } = partsRtba(b); return alt.length + Math.max(1, frac.length) + reste.length; };
    const largeurFrac = (frac) => Math.max(RDP_PDF.barre, ...frac.map((l) => tw(l.t)));
    const mesure = (lignes, blocs = []) => {
        const sous = sousBlocsDe(blocs.length ? blocs : lignes.map((t) => ({ t })));
        let w = 0, n = 0;
        for (const b of sous) {
            if (b[0].rtba) {
                const { alt, frac, reste } = partsRtba(b);
                w = Math.max(w, ...alt.map((l) => tw(l.t)), tw(b[0].t) + 1.5 + largeurFrac(frac), ...reste.map((l) => tw(l.t)));
                n += lignesRtba(b);
            } else {
                w = Math.max(w, b.some((l) => l.barre || l.souligne) ? RDP_PDF.barre : 0, ...b.map((l) => tw(l.t)));
                n += b.length;
            }
        }
        return {
            w: w + 2 * RDP_PDF.pad + (blocs.some((b) => b.freq) ? 2 * RDP_PDF.cadre : 0),
            h: n * RDP_PDF.ligne + 0.8 + Math.max(0, sous.length - 1) * RDP_PDF.ecartSousBlocs,
        };
    };
    const vue = { x0: area.x + 3, y0: area.y + 3, x1: area.x + area.w - 3, y1: area.y + area.h - 3 };
    const cadre = { x0: area.x, y0: area.y, x1: area.x + area.w, y1: area.y + area.h };
    const poses = placerEtiquettesRdp(zones, { vue, cadre, occupes, evites, mesure, marge: 1, ecarts: [4, 6, 9, 14, 20], bande: HACHURE_PDF.bande });
    const col = _hex(zones[0].color);
    for (const p of poses) {
        if (typeof doc.GState === 'function') {
            doc.saveGraphicsState();
            doc.setGState(new doc.GState({ opacity: 0.7 }));
            doc.setFillColor(255, 255, 255);
            doc.rect(p.x, p.y, p.w, p.h, 'F');
            doc.restoreGraphicsState();
        }
        const blocs0 = p.blocs?.length ? p.blocs : p.lignes.map((t) => ({ t }));
        const cx = p.x + p.w / 2;
        let y = p.y, debut = null;
        const sousBlocs = [];
        const blocs = [];
        for (const b of sousBlocsDe(blocs0)) {
            if (!b[0].rtba) { blocs.push(...b); continue; }
            blocs.push({ rtbaBloc: b });
        }
        blocs.forEach((b, i) => {
            if (b.rtbaBloc) {
                if (i > 0) y += RDP_PDF.ecartSousBlocs;
                const { alt, frac, reste } = partsRtba(b.rtbaBloc);
                const nom = b.rtbaBloc[0];
                const opt = { size: RDP_PDF.taille, bold: true, color: col, align: 'center' };
                for (const l of alt) { y += RDP_PDF.ligne; _label(doc, l.t, cx, y - 1.2, opt); }
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(RDP_PDF.taille);
                const wn = tw(nom.t), wf = largeurFrac(frac), x0 = cx - (wn + 1.5 + wf) / 2, fx = x0 + wn + 1.5 + wf / 2;
                const nf = Math.max(1, frac.length);
                _label(doc, nom.t, x0, y + nf * RDP_PDF.ligne / 2 + RDP_PDF.ligne / 2 - 1.2, { ...opt, align: 'left' });
                for (const l of frac) {
                    y += RDP_PDF.ligne;
                    _label(doc, l.t, fx, y - 1.2, opt);
                    if (l.barre || l.souligne) {
                        doc.setDrawColor(...col);
                        doc.setLineWidth(0.6);
                        doc.line(fx - wf / 2, y - 1.2 + RDP_PDF.ecartBarre, fx + wf / 2, y - 1.2 + RDP_PDF.ecartBarre);
                    }
                }
                if (!frac.length) y += RDP_PDF.ligne;
                for (const l of reste) { y += RDP_PDF.ligne; _label(doc, l.t, cx, y - 1.2, { ...opt, size: l.freq ? RDP_PDF.taille + 0.8 : RDP_PDF.taille }); }
                debut = null;
                return;
            }
            if (b.nom && i > 0) y += RDP_PDF.ecartSousBlocs;
            if (b.nom || debut == null) { debut = { haut: y, freq: false }; sousBlocs.push(debut); }
            y += RDP_PDF.ligne;
            debut.bas = y;
            if (b.freq) { debut.freq = true; debut.basCadre = y; }
            _label(doc, b.t, cx, y - 1.2, { size: b.freq ? RDP_PDF.taille + 0.8 : RDP_PDF.taille, bold: true, italic: !!b.italique, color: b.couleur || col, align: 'center' });
            doc.setDrawColor(...(b.couleur || col));
            doc.setLineDashPattern([], 0);
            if (b.barre || b.souligne) {
                doc.setLineWidth(0.6);
                doc.line(cx - RDP_PDF.barre / 2, y - 1.2 + RDP_PDF.ecartBarre, cx + RDP_PDF.barre / 2, y - 1.2 + RDP_PDF.ecartBarre);
            }
        });
        for (const sb of sousBlocs.filter((b) => b.freq)) {
            const x0 = p.x + 0.4, x1 = p.x + p.w - 0.4, h0 = sb.haut + RDP_PDF.ligne / 2, h1 = sb.basCadre - RDP_PDF.ligne / 2;
            doc.setLineWidth(0.6);
            doc.line(x0, h0, x0, h1);
            doc.line(x1, h0, x1, h1);
            for (const yy of [h0, h1]) { doc.line(x0, yy, x0 + 2.2, yy); doc.line(x1 - 2.2, yy, x1, yy); }
        }
        if (p.dedans || !p.trait) continue;
        const ct = blocs[0]?.couleur || col;
        doc.setDrawColor(...ct);
        doc.setLineWidth(0.6);
        doc.setLineDashPattern([], 0);
        doc.line(p.trait.x1, p.trait.y1, p.trait.x2, p.trait.y2);
        doc.setFillColor(...ct);
        doc.circle(p.trait.x2, p.trait.y2, 1.1, 'F');
    }
}
function _makePlacer() {
    const placed = [];
    const place = (r) => {
        for (const p of placed) if (_rectsOverlap(p, r)) return false;
        placed.push(r);
        return true;
    };
    place.placed = placed;
    // Texte dessiné quoi qu'il arrive (étiquette de terrain) : sa place compte, même s'il en chevauche un autre.
    place.marquer = (r) => { if (!place(r)) placed.push(r); };
    return place;
}
function _niceScale(mppPagePt) {
    for (const nm of [5, 10, 20, 25, 50, 100]) {
        const pt = (nm * 1852) / mppPagePt;
        if (pt >= 55 && pt <= 130) return { nm, pt };
    }
    return { nm: 20, pt: (20 * 1852) / mppPagePt };
}
const RN_BLUE = [23, 66, 148];
const RN_LARGEUR_PDF = { vor: 6.2, 'vor-dme': 6.6, dme: 6.2, ndb: 7.7, tacan: 9.5, 'vor-tacan': 9.5 };
function _rnSymbol(doc, kind, x, y) {
    const vb = RADIONAV_VB[kind];
    if (!vb) return;
    const s = RN_LARGEUR_PDF[kind] / vb[0];
    dessinerSvgPdf(doc, radionavTraces(kind), x - vb[0] / 2 * s, y - vb[1] / 2 * s, s);
}
function _rnAnnotation(doc, n, x, y, freqTxt, place) {
    const dPrefix = (n.kind === 'vor-dme' || n.kind === 'dme' || n.kind === 'vor-tacan' || n.kind === 'tacan') ? '(D) ' : '';
    const boxTxt = `${dPrefix}${n.ident}${freqTxt ? ' ' + freqTxt : ''}`;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.6);
    const bw = doc.getTextWidth(boxTxt) + 2.6;
    const bh = 4.6;
    const gap = 2.6;
    const bx = x + 3.6 + gap;
    const by = y - 4.4;
    if (place && !place({ x: bx, y: by - 3, w: bw, h: bh + 7 })) return;
    doc.setDrawColor(...RN_BLUE);
    doc.setLineWidth(0.35);
    doc.setGState(new doc.GState({ opacity: 0.85 }));
    doc.setFillColor(255, 255, 255);
    doc.rect(bx, by, bw, bh, 'FD');
    doc.setGState(new doc.GState({ opacity: 1 }));
    doc.setTextColor(...RN_BLUE);
    doc.text(boxTxt, bx + 1.3, by + bh - 1.3);
    if (n.name) {
        doc.setFontSize(3.8);
        const nw = doc.getTextWidth(n.name) + 1.2;
        const nx = bx + bw / 2 - nw / 2;
        doc.setGState(new doc.GState({ opacity: 0.85 }));
        doc.setFillColor(255, 255, 255);
        doc.rect(nx, by - 3.0, nw, 2.8, 'F');
        doc.setGState(new doc.GState({ opacity: 1 }));
        doc.text(n.name, nx + 0.6, by - 0.6);
    }
    doc.setDrawColor(...RN_BLUE);
    doc.setLineWidth(0.3);
    const px = bx, py = by + bh / 2;
    const dx = px - x, dy = py - y;
    const rx = 3.2, ry = 2.7;
    const t = 1 / Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2);
    doc.line(x + dx * t, y + dy * t, px, py);
    doc.setTextColor(...INK);
}
function _oaciLabel3(doc, p, x, y, gauche = false, mesure = false) {
    const lines = [];
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.4);
    lines.push({ t: p.tag ? `${p.code} · ${p.tag}` : p.code, size: 5.4, font: 'bold' });
    const nom = p.nomCarte || String(p.name || '').toUpperCase();
    if (nom) lines.push({ t: nom, size: 4.4, font: 'bold' });
    const alt = p.elevFt != null && p.elevFt !== '' ? String(p.elevFt) : '';
    const freq = String(p.freq || '').match(/\d{3}\.\d{3}/)?.[0] || '';
    const suite = [freq, p.longueurHm].filter(Boolean).join(' ');
    if (alt || suite) {
        lines.push({ size: 4.4, segs: [alt ? { t: alt, font: 'bolditalic' } : null, suite ? { t: (alt ? ' ' : '') + suite, font: 'bold' } : null].filter(Boolean) });
    }
    const largeur = (l) => {
        doc.setFontSize(l.size);
        if (!l.segs) { doc.setFont('helvetica', l.font); return doc.getTextWidth(l.t); }
        return l.segs.reduce((acc, sg) => { doc.setFont('helvetica', sg.font); return acc + doc.getTextWidth(sg.t); }, 0);
    };
    let w = 0;
    for (const l of lines) w = Math.max(w, largeur(l));
    const lh = [6.0, 4.9, 4.9], pad = 0.8;
    const H = lh.slice(0, lines.length).reduce((a, b2) => a + b2, 0) + pad;
    const W = w + 2 * pad;
    const ecart = p.ecart ?? 4.2;
    const bx = gauche ? x - ecart - W : x + ecart, byBot = y - ecart;
    if (mesure) return { w: W, h: H, x: bx, y: byBot - H };
    doc.setGState(new doc.GState({ opacity: 0.8 }));
    doc.setFillColor(255, 255, 255);
    doc.rect(bx, byBot - H, W, H, 'F');
    doc.setGState(new doc.GState({ opacity: 1 }));
    let ty = byBot - 1.2;
    doc.setTextColor(...(String(p.oaci?.icon || '').startsWith('militaire') ? MIL_RED : OACI_BLEU));
    for (let i = lines.length - 1; i >= 0; i--) {
        const l = lines[i];
        let tx = bx + W / 2 - largeur(l) / 2;
        doc.setFontSize(l.size);
        for (const sg of l.segs || [{ t: l.t, font: l.font }]) {
            doc.setFont('helvetica', sg.font);
            doc.text(sg.t, tx, ty);
            tx += doc.getTextWidth(sg.t);
        }
        ty -= lh[Math.min(i, 2)];
    }
    return { w: W, h: H };
}

export function drawFlightMapPage(doc, d) {
    const isFr = d.isFr !== false;
    const b = d.bounds;
    if (!b) return false;
    const map = mapArea();
    doc.addPage([PAGE.w, PAGE.h], 'landscape');
    const z = (d.tiles && d.tiles.z) ?? d.z ?? 8;
    const bx0 = lonToPx(b.minLon, z), bx1 = lonToPx(b.maxLon, z);
    const by0 = latToPx(b.maxLat, z), by1 = latToPx(b.minLat, z);
    const s = Math.min(map.w / (bx1 - bx0), map.h / (by1 - by0));
    const ox = map.x + (map.w - (bx1 - bx0) * s) / 2 - bx0 * s;
    const oy = map.y + (map.h - (by1 - by0) * s) / 2 - by0 * s;
    const xy = (lat, lon) => [ox + lonToPx(lon, z) * s, oy + latToPx(lat, z) * s];
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.8);
    doc.rect(M, M, PAGE.w - 2 * M, PAGE.h - 2 * M);
    doc.saveGraphicsState();
    doc.rect(map.x, map.y, map.w, map.h, null);
    doc.clip();

    doc.setFillColor(...PAPER);
    doc.rect(map.x, map.y, map.w, map.h, 'F');
    if (d.tiles && d.tiles.single) {
        const g = safeTileRange(b, z);
        const mx0 = g.x0 * TILE, my0 = g.y0 * TILE;
        const mw = g.nx * TILE, mh = g.ny * TILE;
        doc.addImage(d.tiles.single.data, d.tiles.single.fmt || 'JPEG',
            ox + mx0 * s, oy + my0 * s, mw * s, mh * s);
    } else if (d.tiles && d.tiles.grid) {
        const g = d.tiles.grid;
        for (const im of g.images || []) {
            doc.addImage(im.data, im.fmt || 'PNG',
                ox + (g.x0 + im.ix) * TILE * s, oy + (g.y0 + im.iy) * TILE * s,
                TILE * s, TILE * s);
        }
    }
    const hasTiles = !!(d.tiles && (d.tiles.single || (d.tiles.grid && d.tiles.grid.images.length)));
    _limitesFirPdf(doc, d.limitesFir, xy);
    _survolsPdf(doc, d.survols, xy);
    const labelCands = [];
    const rdpZones = [];
    const decimer = (zone) => {
        const dec = [];
        for (const ring of (zone.rings || []).filter((r) => r.length >= 3)) {
            const out = [ring[0]];
            for (let i = 1; i < ring.length; i++) {
                const p = xy(ring[i][0], ring[i][1]);
                const q = xy(out[out.length - 1][0], out[out.length - 1][1]);
                if ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 > 0.3) out.push(ring[i]);
            }
            if (out.length >= 3) dec.push(out);
        }
        return dec;
    };
    const bandesFaites = new Set();
    for (const zone of d.zones || []) {
        const bandW = zone.bandW || 0;
        if (!bandW || typeof doc.GState !== 'function') continue;
        const dec = decimer(zone);
        const cle = dec.map((r) => r.map(([la, lo]) => la.toFixed(4) + ',' + lo.toFixed(4)).join(';')).join('|');
        if (!dec.length || bandesFaites.has(cle)) continue;
        bandesFaites.add(cle);
        doc.saveGraphicsState();
        for (const ring of dec) _ringPath(doc, ring, xy, null);
        doc.clip();
        doc.discardPath();
        doc.setGState(new doc.GState({ opacity: zone.bandeOpacite ?? 0.3, 'stroke-opacity': zone.bandeOpacite ?? 0.3 }));
        doc.setDrawColor(..._hex(zone.bande || zone.color));
        doc.setLineWidth(bandW);
        doc.setLineDashPattern([], 0);
        for (const ring of dec) _ringPath(doc, ring, xy, 'S');
        doc.restoreGraphicsState();
    }
    for (const zone of d.zones || []) {
        const dec = decimer(zone);
        if (!dec.length) continue;
        const ls = zone.lineStyle || null;
        const bandW = zone.bandW || 0;
        if (!bandW && !ls && typeof doc.GState === 'function') {
            doc.saveGraphicsState();
            doc.setGState(new doc.GState({ opacity: zone.fillOpacity ?? 0.10 }));
            doc.setFillColor(..._hex(zone.fill || zone.color));
            for (const ring of dec) _ringPath(doc, ring, xy, 'F');
            doc.restoreGraphicsState();
        }
        if (zone.croix) {
            let sx = 0, sy = 0, n = 0;
            for (const ring of dec) for (const p of ring) { const q = xy(p[0], p[1]); sx += q[0]; sy += q[1]; n++; }
            const cx = sx / n, cy = sy / n, k = 3.2;
            doc.setDrawColor(..._hex(zone.color));
            doc.setLineWidth(0.95);
            doc.setLineDashPattern([], 0);
            doc.line(cx - k, cy, cx + k, cy);
            doc.line(cx, cy - k, cx, cy + k);
            if (zone.ref) rdpZones.push({ nom: zone.ref, pts: [{ x: cx - 1.5, y: cy - 1.5 }, { x: cx + 1.5, y: cy - 1.5 }, { x: cx + 1.5, y: cy + 1.5 }, { x: cx - 1.5, y: cy + 1.5 }], color: zone.color });
            continue;
        }
        if (zone.rtba && typeof doc.GState === 'function') {
            _rtbaPdf(doc, dec, xy, zone.color, map);
            if (zone.nuitSeule) {
                doc.setDrawColor(...[1, 3, 5].map((i) => parseInt(RTBA_STYLE.rose.slice(i, i + 2), 16)));
                doc.setLineWidth(RTBA_PDF.bord);
                doc.setLineDashPattern([], 0);
                for (const ring of dec) _ringPath(doc, ring, xy, 'S');
            }
            doc.setDrawColor(..._hex(zone.color));
            doc.setLineWidth(RTBA_PDF.bord);
            doc.setLineDashPattern(zone.nuitSeule ? RTBA_PDF.tirets : [], 0);
            for (const ring of dec) _ringPath(doc, ring, xy, 'S');
            doc.setLineDashPattern([], 0);
            if (zone.ref) for (const ring of dec) rdpZones.push({
                nom: zone.ref, pts: ring.map((p) => { const q = xy(p[0], p[1]); return { x: q[0], y: q[1] }; }), color: zone.color,
                lignes: [{ t: zone.ref, nom: true, rtba: true }, ...(zone.lignesRtba || [])],
            });
            continue;
        }
        const stroke = ls || { color: _hex(zone.color), w: zone.weight ?? 0.7, dash: null };
        const dash = stroke.dash || (zone.dashed && !ls ? [2.6, 1.8] : (zone.dashed ? stroke.dash : null));
        doc.setDrawColor(...(stroke.color || _hex(zone.color)));
        doc.setLineWidth(stroke.w);
        doc.setLineDashPattern(dash || [], 0);
        if (stroke.cap) doc.setLineCap(stroke.cap);
        for (const ring of dec) _ringPath(doc, ring, xy, 'S');
        if (stroke.cap) doc.setLineCap('butt');
        doc.setLineDashPattern([], 0);
        if (zone.hachures && typeof doc.GState === 'function') {
            _hachuresPdf(doc, dec, xy, stroke.color || _hex(zone.color), map, !!zone.quadrillage);
        } else if (zone.crosses || zone.slashes) {
            const PC = { size: 4.6, spacing: 4.6 * Math.SQRT1_2, inset: 4.6 * Math.SQRT1_2 / 2 + 0.15 };
            doc.setDrawColor(...(stroke.color || _hex(zone.color)));
            doc.setLineWidth(stroke.w);
            doc.setLineDashPattern([], 0);
            for (const ring of dec) {
                const pts = ring.map((p) => xy(p[0], p[1]));
                for (const seg of _crossSegments2D(pts, PC, !!zone.slashes)) {
                    doc.lines([[seg[1][0] - seg[0][0], seg[1][1] - seg[0][1]]],
                        seg[0][0], seg[0][1], [1, 1], 'S', false);
                }
            }
        }
        if (zone.ref) {
            for (const ring of dec) rdpZones.push({
                nom: zone.ref, pts: ring.map((p) => { const q = xy(p[0], p[1]); return { x: q[0], y: q[1] }; }), color: zone.color,
                ...(zone.refCouleur ? { lignes: [{ t: zone.ref, nom: true, couleur: zone.refCouleur, italique: true }, ...(zone.refAltitudes || []).map((l) => ({ ...l, couleur: zone.refCouleur }))] } : {}),
            });
            continue;
        }
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const p of dec[0]) {
            const q = xy(p[0], p[1]);
            if (q[0] < minX) minX = q[0]; if (q[0] > maxX) maxX = q[0];
            if (q[1] < minY) minY = q[1]; if (q[1] > maxY) maxY = q[1];
        }
        if (maxX - minX < 20 || maxY - minY < 12) continue;
        const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
        if (cx < map.x + 8 || cx > map.x + map.w - 8 || cy < map.y + 8 || cy > map.y + map.h - 8) continue;
        const contour = dec[0].map((p) => { const [x, y] = xy(p[0], p[1]); return { x, y }; });
        labelCands.push({ cx, cy, zone, contour, area: (maxX - minX) * (maxY - minY) });
    }
    const chiffresObstacles = _obstaclesPdf(doc, d.obstacles, xy, map);
    for (const t of d.trianglesIfr || []) _triangleIfrPdf(doc, t, xy);
    for (const n of d.navaids || []) if (ROSE_KINDS.includes(n.kind)) _roseVorPdf(doc, n, xy);
    const rp = (d.route || []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)).map((p) => ({ ...p }));
    const rPts = rp.map((p) => xy(p.lat, p.lon));
    const rayonPt = rayonCercles(rPts, 11, 5);
    const ecartPt = Math.max(4.2, rayonPt * 0.75);
    for (const p of rp) p.ecart = ecartPt;
    const place = _makePlacer();
    // Deux terrains à moins de 10 NM : l'étiquette du plus à l'ouest passe en haut à gauche (comme sur la carte).
    const terrainsOaci = [...rp, ...(d.alternates || [])].filter((p) => p.oaci && p.code
        && Number.isFinite(p.lat) && Number.isFinite(p.lon));
    const aGauche = _oaciEtiquettesAGauche(terrainsOaci.map((p) => ({ id: p, lat: p.lat, lon: p.lon })));
    let dessinerActivites = null;
    if (d.activites?.length) {
        // Les terrains, leurs étiquettes et les radiophares restent dégagés : les symboles se posent autour.
        const occupes = [...rp, ...(d.alternates || []), ...(d.navaids || [])]
            .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
            .map((p) => { const [x, y] = xy(p.lat, p.lon); const r = p.ecart ? rayonPt : 5; return { left: x - r, top: y - r, w: 2 * r, h: 2 * r }; });
        for (const p of terrainsOaci) {
            const [x, y] = xy(p.lat, p.lon);
            const tag = p.diversion ? (isFr ? 'dégagement' : 'alternate') : (p.pose ? (p.touch ? 'T&G' : (isFr ? 'posé' : 'stop')) : null);
            const lb = _oaciLabel3(doc, tag ? { ...p, tag } : p, x, y, aGauche.has(p), true);
            occupes.push({ left: lb.x, top: lb.y, w: lb.w, h: lb.h + (p.diversion && p.divInfo ? 16 : 0) });
        }
        const { boites, dessiner } = _activitesPdf(doc, d.activites, xy, map, occupes);
        place.placed.push(...boites);
        dessinerActivites = dessiner;
    }
    const _distNm = (a, b) => {
        const toRad = Math.PI / 180;
        return Math.hypot((b.lat - a.lat) * 60, (b.lon - a.lon) * 60 * Math.cos((a.lat + b.lat) / 2 * toRad));
    };
    if (rPts.length >= 2) {
        doc.setLineJoin('round');
        doc.setLineCap('round');
        for (const [w, col] of [[2.6, [255, 255, 255]], [1.4, ROUTE]]) {
            doc.setDrawColor(...col);
            doc.setLineWidth(w);
            for (let i = 1; i < rPts.length; i++) {
                for (const [u, v] of segmentHorsCercles(rPts[i - 1], rPts[i], rPts, rayonPt)) {
                    doc.lines([[v[0] - u[0], v[1] - u[1]]], u[0], u[1], [1, 1], 'S', false);
                }
            }
            for (const [x, y] of rPts) doc.circle(x, y, rayonPt, 'S');
        }
        const chiffres = [];
        for (let i = 0; i + 1 < rp.length; i++) {
            const a = rp[i], b = rp[i + 1];
            const lenNm = _distNm(a, b);
            const graduations = graduationsTemps(lenNm, b.gsKt);
            const { traits, textes } = graduationsMinutes(rPts, i, graduations.map((dNm) => dNm / lenNm), rayonPt, MINUTES_PT);
            doc.setDrawColor(...ROUTE);
            doc.setLineWidth(0.9);
            for (const [u, v] of traits) {
                doc.lines([[v[0] - u[0], v[1] - u[1]]], u[0], u[1], [1, 1], 'S', false);
                place.marquer({ x: Math.min(u[0], v[0]) - 0.5, y: Math.min(u[1], v[1]) - 0.5, w: Math.abs(v[0] - u[0]) + 1, h: Math.abs(v[1] - u[1]) + 1 });
            }
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.5);
            for (const t of textes) {
                if (chiffres.some((q) => Math.hypot(q.x - t.x, q.y - t.y) < 8)) continue;
                chiffres.push(t);
                const rad = t.angle * Math.PI / 180;
                const demi = doc.getTextWidth(String(t.minute)) / 2;
                const tx = t.x - Math.cos(rad) * demi - Math.sin(rad) * 2.3, ty = t.y - Math.sin(rad) * demi + Math.cos(rad) * 2.3;
                doc.setTextColor(...ROUTE);
                doc.text(String(t.minute), tx, ty, { angle: -t.angle });
                place.marquer({ x: t.x - 3.2, y: t.y - 3.2, w: 6.4, h: 6.4 });
            }
        }
        for (let i = 0; i + 1 < rp.length; i++) {
            const candidats = (branchesRepassees(rPts, i) ? [7, 23] : [7]).flatMap((e) => placesChevron(rPts, i, rayonPt, e, 3));
            const chevron = candidats.find(([x, y]) => !place.placed.some((o) => _rectsOverlap(o, { x: x - 3, y: y - 3, w: 6, h: 6 })));
            if (!chevron) continue;
            const ang = Math.atan2(rPts[i + 1][1] - rPts[i][1], rPts[i + 1][0] - rPts[i][0]);
            const ux = Math.cos(ang), uy = Math.sin(ang);
            const nx = -uy, ny = ux;
            const [cx, cy] = chevron;
            place.marquer({ x: cx - 3, y: cy - 3, w: 6, h: 6 });
            const tipX = cx + 1.4 * ux, tipY = cy + 1.4 * uy;
            const backX = cx - 1.6 * ux, backY = cy - 1.6 * uy;
            doc.setDrawColor(...ROUTE);
            doc.setLineWidth(1.1);
            doc.line(tipX, tipY, backX + 2.2 * nx, backY + 2.2 * ny);
            doc.line(tipX, tipY, backX - 2.2 * nx, backY - 2.2 * ny);
        }
    }
    const etiquettesBranches = [];
    for (let i = 1; i < rp.length; i++) {
        const txt = rp[i].legInfo;
        if (!txt) continue;
        etiquettesBranches.push({ txt, a: rPts[i - 1], b: rPts[i] });
    }
    const divAlt = (d.alternates || []).find((a) => a.diversion && Number.isFinite(a.lat) && Number.isFinite(a.lon));
    const destPt = rp.length >= 2 ? rp[rp.length - 1] : null;
    if (divAlt && destPt) {
        const versDegagement = segmentHorsCercles(xy(destPt.lat, destPt.lon), xy(divAlt.lat, divAlt.lon), rPts, rayonPt)
            .flatMap(([u, v]) => segmentHorsCercles(u, v, [xy(divAlt.lat, divAlt.lon)], 7));
        doc.setLineCap('round');
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(2.4);
        for (const [u, v] of versDegagement) doc.line(u[0], u[1], v[0], v[1]);
        doc.setDrawColor(245, 158, 11);
        doc.setLineWidth(1.4);
        doc.setLineDashPattern([4, 3.5], 0);
        for (const [u, v] of versDegagement) doc.line(u[0], u[1], v[0], v[1]);
        doc.setLineDashPattern([], 0);
        const [x0, y0] = xy(destPt.lat, destPt.lon);
        const [x1, y1] = xy(divAlt.lat, divAlt.lon);
        const ang = Math.atan2(y1 - y0, x1 - x0);
        const ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy, ny = ux;
        const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
        doc.setDrawColor(...AMBER);
        doc.setLineWidth(1.1);
        doc.line(cx + 1.4 * ux, cy + 1.4 * uy, cx - 1.6 * ux + 2.2 * nx, cy - 1.6 * uy + 2.2 * ny);
        doc.line(cx + 1.4 * ux, cy + 1.4 * uy, cx - 1.6 * ux - 2.2 * nx, cy - 1.6 * uy - 2.2 * ny);
    }
    chiffresObstacles?.fonds();
    dessinerActivites?.();
    chiffresObstacles?.textes();
    const poserEtiquettesBranches = () => {
        for (const e of etiquettesBranches) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(5.6);
            const w = doc.getTextWidth(e.txt) + 3, h = 7.4;
            const dx = e.b[0] - e.a[0], dy = e.b[1] - e.a[1];
            const len = Math.hypot(dx, dy) || 1;
            const nx = -dy / len, ny = dx / len;
            let pose = false;
            for (const [f, base] of [6, 21].flatMap((v) => [0.5, 0.38, 0.62, 0.28, 0.72].map((q) => [q, v]))) {
                for (const sens of [1, -1]) {
                    const mx = e.a[0] + dx * f, my = e.a[1] + dy * f;
                    const ecart = base + Math.abs(nx) * w / 2 + Math.abs(ny) * h / 2;
                    const cx = mx + nx * ecart * sens, cy = my + ny * ecart * sens;
                    const r = { x: cx - w / 2, y: cy - h / 2, w, h };
                    if (r.x < map.x + 2 || r.x + w > map.x + map.w - 2 || r.y < map.y + 2 || r.y + h > map.y + map.h - 2) continue;
                    if (!place(r)) continue;
                    doc.setGState(new doc.GState({ opacity: 0.88 }));
                    doc.setFillColor(255, 255, 255);
                    doc.roundedRect(r.x, r.y, w, h, 1.5, 1.5, 'F');
                    doc.setGState(new doc.GState({ opacity: 1 }));
                    doc.setDrawColor(...ROUTE);
                    doc.setLineWidth(0.5);
                    doc.roundedRect(r.x, r.y, w, h, 1.5, 1.5, 'S');
                    _label(doc, e.txt, cx, cy + 2, { size: 5.6, bold: true, color: INK, align: 'center' });
                    pose = true;
                    break;
                }
                if (pose) break;
            }
        }
    };
    const clampToMap = (x, y) => [
        Math.min(Math.max(x, map.x + 8), map.x + map.w - 8),
        Math.min(Math.max(y, map.y + 8), map.y + map.h - 8),
    ];
    for (let i = 0; i < rp.length; i++) {
        const p = rp[i];
        const [x, y] = rPts[i];
        const isEnd = p.role === 'dep' || p.role === 'dest';
        if (p.pose) {
            doc.setDrawColor(...ROUTE);
            doc.setLineWidth(1.2);
            doc.circle(x, y, 7, 'S');
        }
        if (p.oaci) {
            oaciSymbolDrawPdf(doc, p.oaci.icon, p.oaci.bearing, x, y, isEnd ? 10 : 8.5, p.oaci.longueur);
            const texteTerrain = p.pose ? { ...p, tag: p.touch ? 'T&G' : (isFr ? 'posé' : 'stop') } : p;
            const degage = (cote) => {
                const m = _oaciLabel3(doc, texteTerrain, x, y, cote, true);
                return !place.placed.some((o) => _rectsOverlap(o, m));
            };
            const cotePrevu = aGauche.has(p);
            const g = p.code && !degage(cotePrevu) && degage(!cotePrevu) ? !cotePrevu : cotePrevu;
            const lb = p.code ? _oaciLabel3(doc, texteTerrain, x, y, g) : { w: 0, h: 0 };
            if (p.code) place.marquer({ x: g ? x - ecartPt - lb.w : x - rayonPt, y: y - ecartPt - lb.h, w: ecartPt + rayonPt + lb.w, h: ecartPt + rayonPt + lb.h });
            continue;
        }
        doc.setFillColor(...(isEnd ? ROUTE : AMBER));
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(0.7);
        doc.circle(x, y, isEnd ? 3.4 : 2.5, 'FD');
        if (!p.code) continue;
        const code = p.pose ? `${p.code} · ${p.touch ? 'T&G' : (isFr ? 'posé' : 'stop')}` : p.code;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(isEnd ? 8 : 7);
        const w = doc.getTextWidth(code) + 2;
        let fw = 0;
        if (p.freq) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(4.8);
            fw = doc.getTextWidth(p.freq) + 2;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(isEnd ? 8 : 7);
        }
        const hasName = !!(p.name && isEnd);
        const h = hasName ? (p.freq ? 21 : 14) : (p.freq ? 15 : 9);
        let nameW = 0;
        if (hasName) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(5.5);
            nameW = Math.min(92, doc.getTextWidth(p.name) + 2);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(isEnd ? 8 : 7);
        }
        const lNom = Math.max(w, fw, nameW);
        const nomLibre = ([bx, by]) => {
            const r = { x: bx, y: by - 6, w: lNom, h };
            return !place.placed.some((o) => _rectsOverlap(o, r))
                && !rPts.slice(1).some((q, k) => [0, 0.25, 0.5, 0.75, 1].some((f) => distanceSegment([r.x + lNom * f, r.y + h / 2], rPts[k], q) < h / 2 + 1));
        };
        const placesNom = [
            [x + rayonPt + 2, y - 1], [x - rayonPt - 2 - lNom, y - 1],
            [x - lNom / 2, y + rayonPt + 8], [x - lNom / 2, y - rayonPt + 4 - h],
        ];
        const [xNom, yNom] = placesNom.find(nomLibre) || placesNom[0];
        _label(doc, code, xNom, yNom, { size: isEnd ? 8 : 7, bold: true, color: INK });
        place.marquer({ x: x - rayonPt, y: y - rayonPt, w: 2 * rayonPt, h: 2 * rayonPt });
        place.marquer({ x: xNom - 1, y: yNom - 6, w: lNom + 1, h });
        if (hasName) {
            _label(doc, p.name, xNom, yNom + 5.5, { size: 5.5, color: SUB_INK, maxW: 90 });
        }
        if (p.freq) {
            _label(doc, p.freq, xNom, yNom + (hasName ? 11.8 : 6), { size: 4.8, bold: true, color: INK });
        }
    }
    poserEtiquettesBranches();

    for (const a of d.alternates || []) {
        if (!Number.isFinite(a.lat) || !Number.isFinite(a.lon)) continue;
        let [x, y] = xy(a.lat, a.lon);
        const clamped = x < map.x + 8 || x > map.x + map.w - 8 || y < map.y + 8 || y > map.y + map.h - 8;
        if (clamped) [x, y] = clampToMap(x, y);
        if (a.oaci) {
            oaciSymbolDrawPdf(doc, a.oaci.icon, a.oaci.bearing, x, y, 8.5, a.oaci.longueur);
        }
        if (a.diversion && !a.oaci) {
            doc.setFillColor(...AMBER);
            doc.setDrawColor(255, 255, 255);
            doc.setLineWidth(0.6);
            doc.triangle(x, y - 4, x + 4, y, x, y + 4, 'FD');
            doc.triangle(x, y + 4, x + 4, y, x - 4, y, 'FD');
        } else if (!a.oaci) {
            doc.setDrawColor(...MUTED);
            doc.setLineWidth(0.8);
            doc.setLineDashPattern([1.6, 1.2], 0);
            doc.circle(x, y, 3, 'S');
            doc.setLineDashPattern([], 0);
        }
        if (a.diversion) {
            doc.setDrawColor(245, 158, 11);
            doc.setLineWidth(1.2);
            doc.circle(x, y, 7, 'S');
        }
        if (a.oaci && a.code) {
            const g = aGauche.has(a);
            const lb = _oaciLabel3(doc, a.diversion ? { ...a, tag: isFr ? 'dégagement' : 'alternate' } : a, x, y, g);
            if (a.diversion && a.divInfo) {
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(4.8);
                const iw = doc.getTextWidth(a.divInfo) + 1.6;
                doc.setGState(new doc.GState({ opacity: 0.8 }));
                doc.setFillColor(255, 255, 255);
                doc.rect(x + 4.2, y + 5.2, iw, 5.4, 'F');
                doc.setGState(new doc.GState({ opacity: 1 }));
                _label(doc, a.divInfo, x + 5, y + 9, { size: 4.8, bold: true, color: AMBER });
                place.marquer({ x: x + 3, y: y + 4, w: iw + 2, h: 7 });
            }
            place.marquer({ x: g ? x - 5 - lb.w : x - 5, y: y - 4.2 - lb.h, w: 10 + lb.w, h: Math.max(lb.h + 5, 12) });
            continue;
        }
        const label = a.diversion ? `${a.code} ${isFr ? '(dégagement)' : '(alt.)'}` : a.code;
        _label(doc, label, x + 5, y + 2, {
            size: 6, bold: !!a.diversion, italic: !a.diversion,
            color: a.diversion ? AMBER : SUB_INK,
        });
        doc.setFont('helvetica', a.diversion ? 'bold' : 'italic');
        doc.setFontSize(6);
        const lw = doc.getTextWidth(label) + 2;
        let fw = 0;
        if (a.freq) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(4.8);
            fw = doc.getTextWidth(a.freq) + 2;
        }
        if (!place({ x: x - 4.5, y: y - 5, w: 9.5 + Math.max(lw, fw), h: a.freq ? 15 : 10 })) {
            if (!place({ x: x - 4.5, y: y - 5, w: 9.5 + lw, h: 10 })) {
                place({ x: x - 4.5, y: y - 4.5, w: 9, h: 9 });
            }
        }
        if (a.freq) {
            _label(doc, a.freq, x + 5, y + 8, { size: 4.8, bold: true, color: INK });
        }
    }
    const routeStrips = [];
    for (let i = 0; i + 1 < rPts.length; i++) {
        const [x1, y1] = rPts[i], [x2, y2] = rPts[i + 1];
        routeStrips.push({
            x: Math.min(x1, x2) - 5, y: Math.min(y1, y2) - 5,
            w: Math.abs(x2 - x1) + 10, h: Math.abs(y2 - y1) + 10,
        });
    }
    const crossesRoute = (r) => routeStrips.some((s) => _rectsOverlap(s, r));
    for (const n of d.navaids || []) {
        if (!Number.isFinite(n.lat) || !Number.isFinite(n.lon)) continue;
        const [x, y] = xy(n.lat, n.lon);
        _rnSymbol(doc, n.kind, x, y);
        place({ x: x - 5, y: y - 5, w: 10, h: 10 });
        const freqTxt = radionavFreqText(n.freq, n.kind);
        _rnAnnotation(doc, n, x, y, freqTxt, (r) => !crossesRoute(r) && place(r));
    }
    if (!hasTiles) place({ x: map.x + map.w / 2 - 125, y: map.y + 4, w: 250, h: 12 });
    const routeBoites = [];
    const traitsRoute = rPts.slice(1).map((q, i) => [rPts[i], q]);
    if (divAlt && destPt) traitsRoute.push([xy(destPt.lat, destPt.lon), xy(divAlt.lat, divAlt.lon)]);
    for (const [[x1, y1], [x2, y2]] of traitsRoute) {
        const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 3));
        for (let k = 0; k <= n; k++) routeBoites.push({ x: x1 + (x2 - x1) * k / n - 2, y: y1 + (y2 - y1) * k / n - 2, w: 4, h: 4 });
    }
    const flecheNord = { x: map.x + map.w - 24, y: map.y + 3, w: 16, h: 34 };
    const mppPt = groundMPerPx((b.minLat + b.maxLat) / 2, z) / s;
    const sc = _niceScale(mppPt);
    const boiteEchelle = (() => {
        const w = sc.pt + 4, h = 12;
        const gauche = map.x + 6, droite = map.x + map.w - 6 - w, milieu = map.x + (map.w - w) / 2;
        const bas = map.y + map.h - 19, haut = map.y + 6;
        const places = [[gauche, bas], [droite, bas], [gauche, haut], [milieu, bas], [milieu, haut]].map(([x, y]) => ({ x, y, w, h }));
        return choisirPlaceEchelle(places, {
            chiffres: chiffresObstacles?.boites,
            autres: [...(chiffresObstacles?.symboles || []), ...place.placed, ...routeBoites, flecheNord],
        });
    })();
    place.placed.push(boiteEchelle);
    const _prio = (z) => (z.kind === 'CTR' ? 8 : z.kind === 'TMA' ? 5 : 1) * (z.freq ? 3 : 1);
    labelCands.sort((a, b2) => _prio(b2.zone) * b2.area - _prio(a.zone) * a.area);
    let labeled = 0;
    for (const c of labelCands) {
        if (labeled >= 42) break;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6);
        const clsW = c.zone.cls ? 6.4 : 0;
        const wl = doc.getTextWidth(c.zone.label || '?') + 2 + clsW;
        const freq = c.zone.freq || null;
        let wf = 0, ws = 0;
        if (freq) {
            doc.setFontSize(5);
            wf = doc.getTextWidth(freq) + 2;
        }
        if (c.zone.sub) {
            doc.setFontSize(4.8);
            ws = doc.getTextWidth(c.zone.sub) + 2;
        }
        const w = Math.max(wl, wf, ws);
        const attempt = (compact) => {
            const hs = compact ? 14
                : freq ? (c.zone.sub ? 18.5 : 14) : (c.zone.sub ? 11 : 8);
            const tries = (freq || c.zone.kind === 'CTR' || c.zone.kind === 'TMA')
                ? [[0, 0],
                    [0, -21], [0, 21], [-48, 0], [48, 0],
                    [-48, -21], [-48, 21], [48, -21], [48, 21],
                    [0, -42], [0, 42], [-95, 0], [95, 0],
                    [-95, -21], [-95, 21], [95, -21], [95, 21]]
                : [[0, 0]];
            const pose = placerEtiquetteEspace({
                cx: c.cx, cy: c.cy, contour: c.contour, essais: tries, evites: chiffresObstacles?.boites,
                borner: (x, y) => [
                    Math.min(Math.max(x, map.x + Math.max(w / 2 + 3, 8)), map.x + map.w - Math.max(w / 2 + 3, 8)),
                    Math.min(Math.max(y, map.y + hs / 2 + 6), map.y + map.h - hs / 2 - 6),
                ],
                boite: (x, y) => (freq
                    ? { x: x - w / 2 - 1, y: y - (compact ? 6.5 : 7), w: w + 2, h: compact ? 14 : hs + 1 }
                    : { x: x - w / 2, y: y - 6, w, h: hs }),
                libre: (r) => !place.placed.some((o) => _rectsOverlap(o, r)),
            });
            if (!pose) return false;
            place.placed.push(pose.rect);
            const { x: cx, y: cy } = pose;
            if (c.zone.cls) {
                // Carré de classe comme sur la carte OACI : lettre blanche sur la couleur de la zone.
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(6);
                const tw = doc.getTextWidth(c.zone.label || '');
                const x0 = cx - (clsW + tw) / 2;
                doc.setFillColor(..._hex(c.zone.color));
                doc.rect(x0, cy - 5.2, 5.4, 6.2, 'F');
                _label(doc, c.zone.cls, x0 + 2.7, cy - 0.3, { size: 5.6, color: [255, 255, 255], align: 'center' });
                _label(doc, c.zone.label, x0 + clsW, cy, { size: 6, bold: true, color: _hex(c.zone.color) });
            } else {
                _label(doc, c.zone.label, cx, cy, { size: 6, bold: true, color: INK, align: 'center' });
            }
            if (!compact && c.zone.sub) {
                _label(doc, c.zone.sub, cx, cy + 5, { size: 4.8, bold: true, color: INK, align: 'center' });
            }
            if (freq) {
                _label(doc, freq, cx, cy + (compact ? 5.5 : 11), { size: 5, bold: true, color: INK, align: 'center', maxW: 130 });
            }
            return true;
        };
        let done = attempt(false);
        if (!done && freq && c.zone.sub) done = attempt(true);
        if (done) labeled++;
    }
    if (rdpZones.length) {
        _rdpEtiquettesPdf(doc, rdpZones, map, [...place.placed, ...routeBoites, flecheNord], chiffresObstacles?.boites);
    }
    const nx = map.x + map.w - 16;
    const nyTop = map.y + 7, nyBot = map.y + 30;
    doc.setDrawColor(...INK);
    doc.setFillColor(...INK);
    doc.setLineWidth(1);
    doc.line(nx, nyBot, nx, nyTop + 5);
    doc.triangle(nx, nyTop, nx - 3.2, nyTop + 6.5, nx + 3.2, nyTop + 6.5, 'F');
    _label(doc, 'N', nx, nyBot + 4, { size: 7, bold: true, align: 'center' });

    const sx = boiteEchelle.x + 2, sy = boiteEchelle.y + 9;
    doc.setDrawColor(...INK);
    doc.setLineWidth(0.5);
    doc.rect(sx, sy, sc.pt, 2.4, 'S');
    doc.setFillColor(...INK);
    doc.rect(sx, sy, sc.pt / 2, 2.4, 'F');
    _label(doc, `${sc.nm} NM`, sx + sc.pt / 2, sy - 2.6, { size: 6, bold: true, align: 'center' });
    if (!hasTiles) {
        _label(doc, isFr ? 'Fond de carte indisponible (hors ligne) - carte vectorielle de secours'
            : 'Base map unavailable (offline) - vector backup map',
            map.x + map.w / 2, map.y + 14, { size: 7, italic: true, color: MUTED, align: 'center' });
    }

    doc.restoreGraphicsState();
    doc.setDrawColor(...INK);
    doc.setLineWidth(0.8);
    doc.rect(map.x, map.y, map.w, map.h);
    const rx = PAGE.w - M - 10;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...INK);
    doc.text(isFr ? 'CARTE DE VOL' : 'FLIGHT MAP', M + 10, M + 15);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);

    const denom = Math.round((mppPt * 72000) / 25.4 / 10000) * 10000;
    doc.setFontSize(7);
    const echelle = (
        `${isFr ? 'Échelle' : 'Scale'} 1:${denom.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')}`
            + (hasTiles ? ` · ${isFr ? 'fond' : 'base'} ${d.tiles.label || 'OpenTopoMap'}` : '')
    );
    const genere = String(d.generatedLabel || '');
    doc.text(echelle, rx, M + 14, { align: 'right' });
    doc.text(genere, rx, M + 26, { align: 'right' });
    // Titre de route : il s'arrête avant l'échelle et la date (route à nombreux points).
    const gaucheDroite = rx - Math.max(doc.getTextWidth(echelle), doc.getTextWidth(genere));
    doc.setFontSize(8);
    const maxTitre = gaucheDroite - 8 - (M + 10);
    let titre = String(d.routeLabel || '');
    if (doc.getTextWidth(titre) > maxTitre) {
        while (titre.length > 1 && doc.getTextWidth(titre + '…') > maxTitre) titre = titre.slice(0, -1);
        titre = titre.trimEnd() + '…';
    }
    doc.text(titre, M + 10, M + 27);
    let lx = M + 10;
    const ly = M + PAGE.h - 2 * M - 8.5;
    doc.setFontSize(6.2);
    for (const item of d.legend || []) {
        doc.setDrawColor(..._hex(item.color));
        doc.setLineWidth(item.dashed ? 0.9 : 1.5);
        if (item.dashed) doc.setLineDashPattern([1.8, 1.2], 0);
        doc.line(lx, ly - 2, lx + 12, ly - 2);
        doc.setLineDashPattern([], 0);
        doc.setTextColor(...INK);
        doc.text(item.label, lx + 15, ly);
        doc.setFontSize(6.2);
        lx += 15 + doc.getTextWidth(item.label) + 9;
    }
    if (d.legendNote) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(5.5);
        doc.setTextColor(...MUTED);
        // Une note par ligne, la dernière sur la ligne de la légende, les autres au-dessus.
        String(d.legendNote).split('\n').reverse().forEach((note, i) => doc.text(note, rx, ly - i * 6.5, { align: 'right' }));
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(...MUTED);
    doc.text(
        isFr
            ? 'Document généré automatiquement — aide à la préparation. Vérifiez chaque valeur avant le vol (météo, POH, VAC, NOTAM).'
            : 'Automatically generated preparation aid — verify every value before flight (weather, POH, charts, NOTAM).',
        PAGE.w / 2, PAGE.h - 5.5, { align: 'center' });

    return true;
}
