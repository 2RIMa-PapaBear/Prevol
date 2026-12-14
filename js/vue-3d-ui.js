import { camera, projeter, projeterPolygone, projeterSegment, teinte, LUMIERE } from './manche-a-air.js';
import { ELEVATION_VUE_COUPE, LIGNE_TEXTE_PX } from './scene-3d-commun.js';
import { RDP_COLOR } from './espaces-decodage.js';
import { themeTokens } from './night-mode.js';
import { I18N, state } from './core.js';
import { COULEURS_NUAGE, LARGEUR_CONTOUR_NUAGE } from './nuages-formes.js';

const ELEVATION_MIN = 10;
const ELEVATION_MAX = 80;
const ZOOM_MIN = 0.3;
const ZOOM_MAX = 3;
const DEG_PAR_PIXEL = 0.8;
const SEUIL_GLISSEMENT_PX = 3;
const DELAI_DOUBLE_APPUI_MS = 350;
const ECART_DOUBLE_APPUI_PX = 30;
const MARGE_DEPLACEMENT = 0.1;
const HORIZON_MIN = 0.02;
const ELEVATION_PAR_PIXEL = 0.3;
const RAYON_SURVOL_PX = 36;
const HAUTEUR_COUPE_MIN = 200;
const HAUTEUR_COUPE_MAX = 560;
const MARGE_TEXTES_VERTICALE_PX = 44;
const MARGE_TEXTES_LATERALE_PX = 64;
const MARGE_CADRE_PX = 6;
const ITERATIONS_CADRAGE = 6;
const PASSES_CADRAGE_TEXTES = 2;
const LARGEUR_TEXTE_PLEIN_PX = 560;
const ECHELLE_TEXTE_MIN = 0.75;
const HAUTEUR_REPERE_PX = 16;
const LARGEUR_CAR_REPERE_PX = 7.5;
const ALPHA_CONTOUR = 0.07;
const LARGEUR_TRAJECTOIRE = 4;
const BIAIS_TRAJECTOIRE = 1.5;
const BIAIS_ARETE = 0.3;
const ELARGISSEMENT_NUAGE_PX = 1;
const MITRE_MAX = 4;
const PIXELS_PAR_LIGNE = 16;
const ZOOM_PAR_PIXEL_MOLETTE = 0.0015;
const POINTILLE = [4, 3];
const ALPHA_ARRIERE = 0.5;
const SEUIL_FACE_TEXTE = 0.2;
const HAUTEUR_MIN_TEXTE_PX = 7;
const TAILLE_TEXTE_DEFAUT = 12;
const STYLES_HORS_COUPE = new Set(['graduation', 'nom', 'nm', 'cb']);
const GRAS = { nom: 700, altitude: 700, nuage: 700, cb: 700, zone: 600 };
const PALIERS_DEFAUT = [[0, [120, 160, 104]], [1500, [176, 182, 120]], [3500, [184, 150, 108]], [7000, [150, 128, 116]]];

const borne = (v, min, max) => Math.max(min, Math.min(max, v));

export function vueDepart(scene) {
    return { azimut: Number.isFinite(scene?.azimutVue) ? scene.azimutVue : 0, elevation: ELEVATION_VUE_COUPE };
}

export function hauteurCanvas(largeur, scene = null) {
    const rapport = rapportCoupe(scene);
    if (rapport == null) return Math.round(borne(largeur * 0.5, 240, 400));
    return Math.round(borne((largeur - MARGE_TEXTES_LATERALE_PX) * rapport + MARGE_TEXTES_VERTICALE_PX, HAUTEUR_COUPE_MIN, HAUTEUR_COUPE_MAX));
}

const rapports = new WeakMap();

export function rapportCoupe(scene) {
    if (!scene?.cadre?.length) return null;
    if (rapports.has(scene)) return rapports.get(scene);
    const { etendue: e } = ajusterCadre(scene.cadre, vueDepart(scene), 1000, 1e5, 0);
    const rapport = e.x1 - e.x0 > 1e-9 ? (e.y1 - e.y0) / (e.x1 - e.x0) : null;
    rapports.set(scene, rapport);
    return rapport;
}

export function ajusterCadre(points, { azimut, elevation }, largeur, hauteur, marge = MARGE_CADRE_PX) {
    const focale = Math.max(1, largeur);
    const zone = { x0: marge, y0: marge, x1: largeur - marge, y1: hauteur - marge };
    const liste = (points || []).filter(p => p.every(Number.isFinite));
    if (!liste.length) return { distance: 1, cible: [0, 0, 0], focale, etendue: { x0: 0, y0: 0, x1: 0, y1: 0 } };
    const min = [0, 1, 2].map(i => Math.min(...liste.map(p => p[i])));
    const max = [0, 1, 2].map(i => Math.max(...liste.map(p => p[i])));
    let cible = min.map((v, i) => (v + max[i]) / 2);
    const rayon = Math.max(1e-6, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
    const cam = (distance, c) => camera({ azimut, elevation, distance, cible: c, focale, cx: largeur / 2, cy: hauteur / 2 });
    const etendue = c => {
        const e = { devant: true, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        liste.forEach(p => {
            const q = projeter(p, c);
            if (!q.devant) e.devant = false;
            if (q.x < e.x0) e.x0 = q.x;
            if (q.x > e.x1) e.x1 = q.x;
            if (q.y < e.y0) e.y0 = q.y;
            if (q.y > e.y1) e.y1 = q.y;
        });
        return e;
    };
    const tient = e => e.devant && e.x0 >= zone.x0 && e.x1 <= zone.x1 && e.y0 >= zone.y0 && e.y1 <= zone.y1;
    let distance = rayon * 64;
    for (let it = 0; it < ITERATIONS_CADRAGE; it++) {
        let bas = rayon * 1.01, haut = rayon * 64;
        if (!tient(etendue(cam(haut, cible)))) break;
        for (let i = 0; i < 50; i++) {
            const mil = (bas + haut) / 2;
            if (tient(etendue(cam(mil, cible)))) haut = mil; else bas = mil;
        }
        distance = haut;
        if (it === ITERATIONS_CADRAGE - 1) break;
        const c = cam(distance, cible), e = etendue(c);
        const dx = ((e.x0 + e.x1) / 2 - (zone.x0 + zone.x1) / 2) * distance / focale;
        const dy = ((zone.y0 + zone.y1) / 2 - (e.y0 + e.y1) / 2) * distance / focale;
        cible = cible.map((v, i) => v + dx * c.droite[i] + dy * c.haut[i]);
    }
    return { distance, cible, focale, etendue: etendue(cam(distance, cible)) };
}

export function mesureParDefaut(t) {
    return String(t?.texte || '').length * LARGEUR_CAR_REPERE_PX;
}

export function pointsTextesCadre(scene, k, mesurer = mesureParDefaut) {
    const pts = [];
    (scene?.textes || []).forEach(t => {
        if (!STYLES_HORS_COUPE.has(t.style)) return;
        const b = boiteGlyphe(t, mesurer(t));
        [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].forEach(([gx, gy]) => pts.push(glyphe3d(t, k, gx, gy)));
    });
    return pts;
}

export function echelleTexte(largeur) {
    return borne(largeur / LARGEUR_TEXTE_PLEIN_PX, ECHELLE_TEXTE_MIN, 1);
}

export function cadrageInitial(scene, largeur, hauteur, { mesurer = mesureParDefaut } = {}) {
    const vue = vueDepart(scene);
    const cadre = scene?.cadre || [];
    let r = ajusterCadre(cadre, vue, largeur, hauteur);
    const verticale = Math.max(0.1, Math.cos(vue.elevation * Math.PI / 180));
    const echelle = echelleTexte(largeur);
    let k = r.distance / r.focale / verticale * echelle, kTexte = k;
    for (let i = 0; i < PASSES_CADRAGE_TEXTES; i++) {
        kTexte = k;
        r = ajusterCadre([...cadre, ...pointsTextesCadre(scene, kTexte, mesurer)], vue, largeur, hauteur);
        k = r.distance / r.focale / verticale * echelle;
    }
    return { etat: { ...vue, distance: r.distance, distanceBase: r.distance, cible: r.cible }, cible: r.cible, focale: r.focale, kmParPx: kTexte };
}

const PRIORITE_AUTRE = 4;

export function prioriteVolume(v) {
    const nom = String(v?.nom || '').toUpperCase();
    if (/\bCTR\b/.test(nom)) return 0;
    if (/\bTMA\b/.test(nom)) return 1;
    if (v?.rdp) return 2;
    if (/\bSIV\b/.test(nom)) return 3;
    return PRIORITE_AUTRE;
}

const seRecouvrent = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const TOLERANCE_RECOUVREMENT_PX = 0.5;

export function polygonesSeRecouvrent(a, b) {
    for (const poly of [a, b]) {
        for (let i = 0; i < poly.length; i++) {
            const p = poly[i], q = poly[(i + 1) % poly.length];
            const n = [q[1] - p[1], p[0] - q[0]];
            const l = Math.hypot(n[0], n[1]);
            if (l < 1e-9) continue;
            const proj = pts => pts.map(r => (r[0] * n[0] + r[1] * n[1]) / l);
            const pa = proj(a), pb = proj(b);
            if (Math.max(...pa) <= Math.min(...pb) + TOLERANCE_RECOUVREMENT_PX || Math.max(...pb) <= Math.min(...pa) + TOLERANCE_RECOUVREMENT_PX) return false;
        }
    }
    return true;
}

const etiquettesSeRecouvrent = (a, b) => (a.coins && b.coins ? polygonesSeRecouvrent(a.coins, b.coins) : seRecouvrent(a.boite, b.boite));

export function retenirEtiquettes(candidats) {
    const ordre = [...candidats].sort((a, b) =>
        (a.priorite ?? PRIORITE_AUTRE) - (b.priorite ?? PRIORITE_AUTRE) || (b.surface || 0) - (a.surface || 0));
    const gardees = [];
    ordre.forEach(e => {
        if (!gardees.some(g => etiquettesSeRecouvrent(g, e))) gardees.push(e);
    });
    return gardees;
}

export function etatApresRedimension(etat, cadre, ancienDepart = null) {
    if (!etat) return cadre.etat;
    const base = etat.distanceBase ?? etat.distance;
    const ratio = base > 0 ? etat.distance / base : 1;
    const decalage = etat.cible && ancienDepart?.cible ? etat.cible.map((v, i) => v - ancienDepart.cible[i]) : [0, 0, 0];
    return { ...etat, distance: cadre.etat.distanceBase * ratio, distanceBase: cadre.etat.distanceBase, cible: cadre.etat.cible.map((v, i) => v + decalage[i]) };
}

export function etatPremierCadrage(cadre, reprise = null) {
    if (!reprise?.etat) return cadre.etat;
    return etatApresRedimension(reprise.etat, cadre, reprise.depart);
}

export function glisseApresLacher(glisse, restants) {
    if (!restants?.length) return null;
    if (restants.length === 1 && glisse?.multi) {
        const [x, y] = restants[0];
        return { x, y, bouge: true, multi: false, intention: 'deplacer' };
    }
    return glisse;
}

export function facteurMolette(deltaY, deltaMode = 0, hauteurPage = 0) {
    const d = Number.isFinite(deltaY) ? deltaY : 0;
    const px = deltaMode === 1 ? d * PIXELS_PAR_LIGNE : deltaMode === 2 ? d * hauteurPage : d;
    return Math.exp(px * ZOOM_PAR_PIXEL_MOLETTE);
}

export function survolApresAppui(pointerType, bouge) {
    return pointerType !== 'mouse' && !bouge;
}

export function aBouge(x0, y0, x, y) {
    return Math.abs(x - x0) + Math.abs(y - y0) > SEUIL_GLISSEMENT_PX;
}

export function estDoubleAppui(precedent, courant, delaiMs = DELAI_DOUBLE_APPUI_MS, ecartPx = ECART_DOUBLE_APPUI_PX) {
    if (!precedent || !courant) return false;
    return courant.t - precedent.t <= delaiMs && Math.hypot(courant.x - precedent.x, courant.y - precedent.y) <= ecartPx;
}

export function intentionGeste({ pointeurs = 1, type = 'mouse', bouton = 0, majuscule = false } = {}) {
    if (pointeurs >= 2) return 'multi';
    if (type === 'mouse' && (bouton === 2 || (bouton === 0 && majuscule))) return 'pivoter';
    return 'deplacer';
}

export function appliquerRotation(etat, dx, dy) {
    return {
        ...etat,
        azimut: etat.azimut + dx * DEG_PAR_PIXEL,
        elevation: borne(etat.elevation + dy * ELEVATION_PAR_PIXEL, ELEVATION_MIN, ELEVATION_MAX),
    };
}

export function appliquerInclinaison(etat, dy) {
    return { ...etat, elevation: borne(etat.elevation + dy * ELEVATION_PAR_PIXEL, ELEVATION_MIN, ELEVATION_MAX) };
}

export function appliquerTorsion(etat, degres) {
    return { ...etat, azimut: etat.azimut - (Number.isFinite(degres) ? degres : 0) };
}

export function limitesDeplacement(points, marge = MARGE_DEPLACEMENT) {
    const liste = (points || []).filter(p => p.every(Number.isFinite));
    if (!liste.length) return null;
    const x = liste.map(p => p[0]), y = liste.map(p => p[1]);
    const x0 = Math.min(...x), x1 = Math.max(...x), y0 = Math.min(...y), y1 = Math.max(...y);
    const m = Math.max(x1 - x0, y1 - y0) * marge;
    return { x0: x0 - m, x1: x1 + m, y0: y0 - m, y1: y1 + m };
}

export function borneCible(cible, limites) {
    if (!limites) return cible;
    return [borne(cible[0], limites.x0, limites.x1), borne(cible[1], limites.y0, limites.y1), cible[2]];
}

function solSousPixel(etat, vue, px, py) {
    const cam = camera({ azimut: etat.azimut, elevation: etat.elevation, distance: etat.distance, cible: etat.cible, focale: vue.focale, cx: vue.cx, cy: vue.cy });
    const dir = [0, 1, 2].map(i => vue.focale * cam.avant[i] + (px - vue.cx) * cam.droite[i] + (vue.cy - py) * cam.haut[i]);
    if (!(dir[2] < -HORIZON_MIN * vue.focale)) return null;
    const s = (etat.cible[2] - cam.position[2]) / dir[2];
    return [cam.position[0] + s * dir[0], cam.position[1] + s * dir[1], etat.cible[2]];
}

function recaler(etat, ancien, vue, px, py) {
    const avant = solSousPixel(ancien, vue, px, py), apres = solSousPixel(etat, vue, px, py);
    if (!avant || !apres) return etat;
    return { ...etat, cible: [etat.cible[0] + avant[0] - apres[0], etat.cible[1] + avant[1] - apres[1], etat.cible[2]] };
}

export function appliquerDeplacement(etat, dx, dy, vue, limites = null, px = vue.cx, py = vue.cy) {
    const avant = solSousPixel(etat, vue, px, py), apres = solSousPixel(etat, vue, px + dx, py + dy);
    const [ax, ay] = avant && apres ? [avant[0] - apres[0], avant[1] - apres[1]] : (() => {
        const s = etat.distance / vue.focale, a = etat.azimut * Math.PI / 180, e = etat.elevation * Math.PI / 180;
        const ex = -dx * s, ey = dy * s / Math.sin(e);
        return [ex * Math.cos(a) + ey * Math.sin(a), -ex * Math.sin(a) + ey * Math.cos(a)];
    })();
    return { ...etat, cible: borneCible([etat.cible[0] + ax, etat.cible[1] + ay, etat.cible[2]], limites) };
}

export function appliquerZoom(etat, facteur, vue = null, limites = null, px = vue?.cx, py = vue?.cy) {
    const base = etat.distanceBase ?? etat.distance;
    const f = Number.isFinite(facteur) && facteur > 0 ? facteur : 1;
    const zoome = { ...etat, distance: borne(etat.distance * f, base * ZOOM_MIN, base * ZOOM_MAX) };
    if (!vue || !Number.isFinite(px) || !Number.isFinite(py)) return zoome;
    const recale = recaler(zoome, etat, vue, px, py);
    return { ...recale, cible: borneCible(recale.cible, limites) };
}

export function geste2Doigts(avant, apres) {
    const [a0, b0] = avant, [a1, b1] = apres;
    const d0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]), d1 = Math.hypot(b1[0] - a1[0], b1[1] - a1[1]);
    let angle = (Math.atan2(b1[1] - a1[1], b1[0] - a1[0]) - Math.atan2(b0[1] - a0[1], b0[0] - a0[0])) * 180 / Math.PI;
    angle = ((angle + 540) % 360) - 180;
    return {
        zoom: d0 > 0 && d1 > 0 ? d0 / d1 : 1,
        angle: d0 > 0 && d1 > 0 ? angle : 0,
        dy: (a1[1] + b1[1] - a0[1] - b0[1]) / 2,
    };
}

export function appliquerGeste2Doigts(etat, avant, apres, vue = null, limites = null) {
    const g = geste2Doigts(avant, apres);
    const milieu = [(apres[0][0] + apres[1][0]) / 2, (apres[0][1] + apres[1][1]) / 2];
    const tourne = appliquerInclinaison(appliquerTorsion(etat, g.angle), g.dy);
    const recale = vue ? recaler(tourne, etat, vue, milieu[0], milieu[1]) : tourne;
    return appliquerZoom(recale, g.zoom, vue, limites, milieu[0], milieu[1]);
}

export function rgbDeHex(hex, defaut = [148, 163, 184]) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return defaut;
    const h = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1];
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}

function normale(points) {
    const [a, b, c] = points;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    return [n[0] / l, n[1] / l, n[2] / l];
}

function eclairage(points) {
    const n = normale(points);
    const d = Math.abs(n[0] * LUMIERE[0] + n[1] * LUMIERE[1] + n[2] * LUMIERE[2]);
    return 0.5 + 0.5 * d;
}

export function teinteHypsometrique(ft, paliers = PALIERS_DEFAUT) {
    const p = paliers?.length ? paliers : PALIERS_DEFAUT;
    const v = Number.isFinite(ft) ? ft : 0;
    if (v <= p[0][0]) return p[0][1].slice();
    for (let i = 1; i < p.length; i++) {
        if (v <= p[i][0]) {
            const t = (v - p[i - 1][0]) / ((p[i][0] - p[i - 1][0]) || 1);
            return p[i - 1][1].map((c, k) => Math.round(c + (p[i][1][k] - c) * t));
        }
    }
    return p[p.length - 1][1].slice();
}

function couleurRelief(f, inconnu, paliers) {
    if (inconnu) return teinte([110, 124, 104], eclairage(f.coins));
    return teinte(teinteHypsometrique(f.altMoyFt || 0, paliers), eclairage(f.coins));
}

export function styleVolume(v) {
    const c = rgbTexte(rgbDeHex(v.rdp ? RDP_COLOR : v.couleur));
    return {
        couleur: c,
        alpha: ALPHA_CONTOUR,
        trait: { couleur: c, alpha: v.rdp ? 1 : 0.85, largeur: v.rdp ? 2.2 : 1.2 },
    };
}

function rgbTexte(rgb) {
    return `rgb(${rgb.join(',')})`;
}

export function faceCachee(f, cam) {
    if (!f?.normale || !cam?.position) return false;
    const n = f.coins.length;
    const c = [0, 1, 2].map(i => f.coins.reduce((s, p) => s + p[i], 0) / n);
    const v = [0, 1, 2].map(i => cam.position[i] - c[i]);
    return f.normale[0] * v[0] + f.normale[1] * v[1] + f.normale[2] * v[2] < 0;
}

export function profondeurSol(p, cam) {
    return (p[0] - cam.position[0]) * cam.avant[0] + (p[1] - cam.position[1]) * cam.avant[1];
}

export function elargirPolygone(points, d) {
    const n = points?.length || 0;
    if (n < 3 || !(d > 0)) return points;
    let aire = 0;
    for (let i = 0; i < n; i++) {
        const p = points[i], q = points[(i + 1) % n];
        aire += p[0] * q[1] - q[0] * p[1];
    }
    const s = aire < 0 ? -1 : 1;
    const normales = points.map((p, i) => {
        const q = points[(i + 1) % n];
        const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy);
        return l > 1e-9 ? [s * dy / l, -s * dx / l] : [0, 0];
    });
    return points.map((p, i) => {
        const a = normales[(i + n - 1) % n], b = normales[i];
        let m = [a[0] + b[0], a[1] + b[1]];
        const c = 1 + a[0] * b[0] + a[1] * b[1];
        m = c > 1e-9 ? [m[0] / c, m[1] / c] : b;
        const l = Math.hypot(m[0], m[1]);
        if (l > MITRE_MAX) m = [m[0] * MITRE_MAX / l, m[1] * MITRE_MAX / l];
        return [p[0] + m[0] * d, p[1] + m[1] * d];
    });
}

export function elementsDessin(scene, cam, palette = {}) {
    const paliers = palette.paliers || PALIERS_DEFAUT;
    const faces = [];
    const fond = [];
    const inconnu = !!scene.noTerrain;
    const ligne = (points3D, type, couleur, extra = {}) => faces.push({ points3D, ligne: true, type, couleur: null, alpha: 0, trait: { couleur, alpha: 1, largeur: 1, pointille: !!extra.pointille }, ...extra });
    if (scene.sol?.coins?.length) {
        fond.push({ points3D: scene.sol.coins, type: 'sol', couleur: palette.solFond || 'rgba(148,163,184,0.08)', alpha: 1, trait: null });
    }
    if (scene.reperes) {
        scene.reperes.grille.forEach(g => g.segments.forEach((seg, i) => ligne(seg, 'grille', palette.grille || 'rgba(148,163,184,0.25)', { ft: g.ft, repere: g.reperes?.[i] })));
        ligne(scene.reperes.mat, 'mat', palette.echelle || 'rgba(148,163,184,0.5)');
        scene.reperes.verticales.forEach(v => ligne(v, 'verticale', palette.repere || 'rgba(148,163,184,0.5)', { pointille: true }));
    }
    (scene.relief?.facettes || []).forEach(f => {
        if (faceCachee(f, cam)) return;
        faces.push({ points3D: f.coins, type: 'relief', face: f.face, frac: f.frac, couleur: couleurRelief(f, inconnu, paliers), alpha: 1, trait: null });
    });
    (scene.nuages || []).forEach(n => {
        if (!n.sous?.length || !faceTexteVisible(n, cam)) return;
        faces.push({ nuage: true, points3D: n.cadre, repere: n.repere, type: 'nuage', segment: n.segment, frac: n.frac, couleur: null, alpha: 1, trait: null, formes: { sous: n.sous, ombre: n.ombre || [], ombreFoncee: n.ombreFoncee || [] } });
    });
    const traj = scene.trajectoire;
    if (traj) {
        (traj.axe || []).forEach((pts, i) => {
            const c = rgbTexte(rgbDeHex(traj.couleurs[i]));
            faces.push({ points3D: pts, ligne: true, biais: BIAIS_TRAJECTOIRE, type: 'ruban', couleur: c, alpha: 0, trait: { couleur: c, alpha: 1, largeur: LARGEUR_TRAJECTOIRE }, index: i });
        });
    }
    (scene.volumes || []).forEach((v, k) => {
        const id = v.id ?? k;
        const st = styleVolume(v);
        v.faces.forEach(pts => faces.push({ points3D: pts, type: 'espace', id, couleur: st.couleur, alpha: st.alpha, trait: null }));
        (v.aretes || []).forEach(a => faces.push({ points3D: a.points, ligne: true, biais: BIAIS_ARETE, type: 'arete', id, arriere: !!a.arriere, couleur: null, alpha: 0, trait: { ...st.trait, pointille: !!a.pointille, alpha: a.arriere ? st.trait.alpha * ALPHA_ARRIERE : st.trait.alpha } }));
    });
    const profondeurDe = f => {
        if (f.repere) return profondeurSol(f.repere, cam) - (f.biais || 0);
        const d = f.points3D.map(p => profondeurSol(p, cam));
        return d.reduce((a, b) => a + b, 0) / d.length - (f.biais || 0);
    };
    const projeterForme = f => {
        const q = f.map(p => projeter(p, cam));
        return q.every(x => x.devant) ? q.map(x => [x.x, x.y]) : null;
    };
    const projeterElement = f => {
        if (f.nuage) {
            const { points3D, biais, repere, formes, ...reste } = f;
            const cadre = projeterPolygone(points3D, cam);
            if (!cadre || cadre.length < 3) return null;
            const ecran = liste => liste.map(projeterForme).filter(Boolean);
            const sous = ecran(formes.sous);
            if (!sous.length) return null;
            return { ...reste, cadre: elargirPolygone(cadre, ELARGISSEMENT_NUAGE_PX), formes: { sous, ombre: ecran(formes.ombre), ombreFoncee: ecran(formes.ombreFoncee) } };
        }
        const points = f.ligne ? projeterSegment(f.points3D[0], f.points3D[1], cam) : projeterPolygone(f.points3D, cam);
        if (!points || points.length < (f.ligne ? 2 : 3)) return null;
        const { points3D, biais, repere, ...reste } = f;
        return { ...reste, points };
    };
    const triees = faces.map(f => ({ ...f, profondeur: profondeurDe(f) })).sort((a, b) => b.profondeur - a.profondeur);
    return [...fond.map(f => ({ ...f, profondeur: profondeurDe(f) })), ...triees].map(projeterElement).filter(Boolean);
}

export function fracSurvol(scene, index) {
    const pts = scene?.survol?.profilPoints || [];
    if (pts.length < 2) return null;
    const f = i => (Number.isFinite(pts[i]?.frac) ? pts[i].frac : i / (pts.length - 1));
    const i = borne(index, 0, pts.length - 2);
    return (f(i) + f(i + 1)) / 2;
}

function plusProche(elements, x, y) {
    let meilleur = null, dmin = RAYON_SURVOL_PX;
    elements.forEach(e => {
        if (e.type !== 'ruban') return;
        const cx = e.points.reduce((s, p) => s + p[0], 0) / e.points.length;
        const cy = e.points.reduce((s, p) => s + p[1], 0) / e.points.length;
        const d = Math.hypot(cx - x, cy - y);
        if (d < dmin) { dmin = d; meilleur = e; }
    });
    return meilleur;
}

export function legendeRelief(scene) {
    return scene?.noTerrain ? 'relief3dInconnu' : null;
}

function texteI18n(cle, n) {
    const tr = I18N[state.lang] || I18N.fr;
    return String(tr[cle] ?? I18N.fr[cle] ?? '').replace('{n}', n);
}

function trace(ctx, points) {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
}

function traceFormes(ctx, formes) {
    ctx.beginPath();
    formes.forEach(pts => {
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
    });
}

function dessinerNuage(ctx, e) {
    ctx.save();
    trace(ctx, e.cadre);
    ctx.clip();
    ctx.globalAlpha = 1;
    traceFormes(ctx, e.formes.sous);
    ctx.strokeStyle = ctx.fillStyle = COULEURS_NUAGE.contour;
    ctx.lineWidth = LARGEUR_CONTOUR_NUAGE;
    ctx.stroke();
    ctx.fill();
    ctx.fillStyle = COULEURS_NUAGE.fond;
    ctx.fill();
    ctx.save();
    ctx.clip();
    [[e.formes.ombre, COULEURS_NUAGE.ombre], [e.formes.ombreFoncee, COULEURS_NUAGE.ombreFoncee]].forEach(([liste, couleur]) => {
        if (!liste.length) return;
        traceFormes(ctx, liste);
        ctx.fillStyle = couleur;
        ctx.fill();
    });
    ctx.restore();
    ctx.restore();
}

function dessinerElements(ctx, elements) {
    elements.forEach(e => {
        if (e.nuage) {
            dessinerNuage(ctx, e);
            return;
        }
        if (e.ligne) {
            ctx.beginPath();
            ctx.moveTo(e.points[0][0], e.points[0][1]);
            ctx.lineTo(e.points[1][0], e.points[1][1]);
            ctx.globalAlpha = e.trait.alpha;
            ctx.strokeStyle = e.trait.couleur;
            ctx.lineWidth = e.trait.largeur;
            ctx.lineCap = e.trait.pointille ? 'butt' : 'round';
            if (e.trait.pointille) ctx.setLineDash(POINTILLE);
            ctx.stroke();
            if (e.trait.pointille) ctx.setLineDash([]);
            ctx.lineCap = 'butt';
            return;
        }
        trace(ctx, e.points);
        ctx.globalAlpha = e.alpha;
        ctx.fillStyle = e.couleur;
        ctx.fill();
        if (e.type === 'relief') {
            ctx.strokeStyle = e.couleur;
            ctx.lineWidth = 0.5;
            ctx.stroke();
        }
    });
    ctx.globalAlpha = 1;
}

export function eclaircirReperes(reperes, { hauteur = HAUTEUR_REPERE_PX, largeurCar = LARGEUR_CAR_REPERE_PX } = {}) {
    const boite = r => r.boite || ({ x0: r.x, x1: r.x + String(r.texte).length * largeurCar, y0: r.y - hauteur, y1: r.y });
    const liste = (reperes || []).map(r => ({ r, boite: boite(r), coins: r.coins }));
    for (let pas = 1; pas <= liste.length; pas++) {
        const gardes = liste.filter((_, i) => i % pas === 0);
        if (gardes.every((a, i) => gardes.slice(i + 1).every(c => !etiquettesSeRecouvrent(a, c)))) return gardes.map(g => g.r);
    }
    return liste.slice(0, 1).map(g => g.r);
}

export function boiteGlyphe(t, largeurPx, hauteurPx = LIGNE_TEXTE_PX) {
    const [dx, dy] = t?.decalage || [0, 0];
    const x0 = (t?.aligne === 'right' ? -largeurPx : t?.aligne === 'center' ? -largeurPx / 2 : 0) + dx;
    const y0 = (t?.vertical === 'bas' ? -hauteurPx : t?.vertical === 'milieu' ? -hauteurPx / 2 : 0) + dy;
    return { x0, y0, x1: x0 + largeurPx, y1: y0 + hauteurPx };
}

export function glyphe3d(t, k, gx, gy) {
    return [t.ancre[0] + gx * k * t.axe[0], t.ancre[1] + gx * k * t.axe[1], t.ancre[2] - gy * k];
}

export function tientDans(t, boite, k) {
    const c = t?.cadreKm;
    if (!c) return true;
    const eps = 1e-9;
    return boite.x0 * k >= -(c.gauche ?? Infinity) - eps && boite.x1 * k <= (c.droite ?? Infinity) + eps
        && boite.y0 * k >= -(c.haut ?? Infinity) - eps && boite.y1 * k <= (c.bas ?? Infinity) + eps;
}

export function faceTexteVisible(t, cam) {
    const v = [0, 1, 2].map(i => cam.position[i] - t.ancre[i]);
    const l = Math.hypot(v[0], v[1], v[2]);
    return l > 0 && (t.normale[0] * v[0] + t.normale[1] * v[1]) / l > SEUIL_FACE_TEXTE;
}

export function placerTexte(t, cam, k, largeurPx, hauteurPx = LIGNE_TEXTE_PX) {
    if (!(k > 0) || !faceTexteVisible(t, cam)) return null;
    const b = boiteGlyphe(t, largeurPx, hauteurPx);
    const coins = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(([gx, gy]) => projeter(glyphe3d(t, k, gx, gy), cam));
    if (coins.some(q => !q.devant)) return null;
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    const ecran = (gx, gy) => {
        const q = projeter(glyphe3d(t, k, gx, gy), cam);
        return [q.x, q.y];
    };
    const lx = Math.max(1, largeurPx / 2), ly = Math.max(1, hauteurPx / 2);
    const xp = ecran(cx + lx, cy), xm = ecran(cx - lx, cy), yp = ecran(cx, cy + ly), ym = ecran(cx, cy - ly), c = ecran(cx, cy);
    const a = (xp[0] - xm[0]) / (2 * lx), bb = (xp[1] - xm[1]) / (2 * lx);
    const cc = (yp[0] - ym[0]) / (2 * ly), d = (yp[1] - ym[1]) / (2 * ly);
    if (a * d - bb * cc <= 0 || Math.hypot(cc, d) * hauteurPx < HAUTEUR_MIN_TEXTE_PX) return null;
    const xs = coins.map(q => q.x), ys = coins.map(q => q.y);
    return {
        matrice: [a, bb, cc, d, c[0] - a * cx - cc * cy, c[1] - bb * cx - d * cy],
        centre: [cx, cy],
        coins: coins.map(q => [q.x, q.y]),
        boite: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) },
    };
}

export function prioriteTexte(t, scene) {
    if (t.style === 'cb') return -1;
    if (t.style === 'nom') return t.role === 'tournant' ? 2 : 0;
    if (t.style === 'graduation') return 1;
    if (t.style === 'zone' || t.style === 'limites') return 3 + prioriteVolume((scene?.volumes || []).find(v => v.id === t.id)) / 10;
    if (t.style === 'altitude') return 4;
    if (t.style === 'nm') return 5;
    return 6;
}

export function textesEcran(scene, cam, k, mesurer = mesureParDefaut) {
    if (!(k > 0)) return [];
    const candidats = [];
    (scene?.textes || []).forEach(t => {
        const largeur = mesurer(t);
        if (!tientDans(t, boiteGlyphe(t, largeur), k)) return;
        const place = placerTexte(t, cam, k, largeur);
        if (!place) return;
        candidats.push({ ...place, t, priorite: prioriteTexte(t, scene), surface: t.espacement ?? 0 });
    });
    const graduations = eclaircirReperes(candidats.filter(c => c.t.style === 'graduation'));
    return retenirEtiquettes([...graduations, ...candidats.filter(c => c.t.style !== 'graduation')]);
}

export function policeTexte(style, taille = TAILLE_TEXTE_DEFAUT) {
    return `${GRAS[style] || 500} ${taille}px "DM Mono", monospace`;
}

export function couleurTexte(t, T, scene) {
    if (t.style === 'zone') {
        const v = (scene?.volumes || []).find(x => x.id === t.id);
        return rgbTexte(rgbDeHex(v?.rdp ? RDP_COLOR : v?.couleur));
    }
    if (t.style === 'nuage' || t.style === 'cb') return t.couleur || T.muted;
    if (t.style === 'nom' || t.style === 'altitude') return T.text;
    return T.muted;
}

function tailleTexte() {
    const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fs-legende'));
    return Number.isFinite(v) && v > 0 ? v : TAILLE_TEXTE_DEFAUT;
}

function dessinerTextes(ctx, liste, T, scene, taille, dpr) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    liste.forEach(c => {
        const [a, b, cc, d, e, f] = c.matrice;
        ctx.setTransform(dpr * a, dpr * b, dpr * cc, dpr * d, dpr * e, dpr * f);
        ctx.font = policeTexte(c.t.style, taille);
        ctx.lineWidth = 3;
        ctx.strokeStyle = T.bg;
        ctx.strokeText(c.t.texte, c.centre[0], c.centre[1]);
        ctx.fillStyle = couleurTexte(c.t, T, scene);
        ctx.fillText(c.t.texte, c.centre[0], c.centre[1]);
    });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

export function monterVue3d(conteneur, scene, { onSurvol = null, reprise = null } = {}) {
    if (!conteneur || !scene || typeof document === 'undefined') return { detruire() {} };
    const racine = document.createElement('div');
    racine.className = 'vue-3d';
    const canvas = document.createElement('canvas');
    canvas.setAttribute('role', 'img');
    const legende = document.createElement('div');
    legende.className = 'vue-3d-legende';
    const ligneExag = document.createElement('span');
    ligneExag.textContent = texteI18n('relief3dExag', scene.exag);
    legende.appendChild(ligneExag);
    const cleIndispo = legendeRelief(scene);
    if (cleIndispo) {
        const indispo = document.createElement('span');
        indispo.className = 'vue-3d-indispo';
        indispo.textContent = texteI18n(cleIndispo);
        legende.appendChild(indispo);
    }
    racine.append(canvas, legende);
    conteneur.appendChild(racine);

    const ctx = canvas.getContext('2d');
    const limites = limitesDeplacement(scene.cadre);
    let depart = null;
    let focale = 1;
    let cleCadre = '';
    let etat = null;
    let ecran = [];
    let largeur = 0, hauteur = 0, idImage = 0, detruit = false, dpr = 1;
    let kTexte = 0;
    const taille = tailleTexte();
    const largeurs = new Map();
    const mesurer = t => {
        const cle = `${t.style}|${t.texte}`;
        if (!largeurs.has(cle)) {
            ctx.font = policeTexte(t.style, taille);
            largeurs.set(cle, ctx.measureText(t.texte).width);
        }
        return largeurs.get(cle);
    };
    const pointeurs = new Map();
    let glisse = null, dernierAppui = null;

    const dimensionner = () => {
        largeur = canvas.clientWidth || racine.clientWidth || 320;
        hauteur = hauteurCanvas(largeur, scene);
        dpr = Math.max(1, window.devicePixelRatio || 1);
        const w = Math.round(largeur * dpr), h = Math.round(hauteur * dpr);
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
            canvas.style.height = `${hauteur}px`;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const vueEcran = () => ({ focale, cx: largeur / 2, cy: hauteur * 0.5 });

    const image = () => {
        idImage = 0;
        if (detruit || !ctx) return;
        dimensionner();
        const T = themeTokens();
        const cle = `${largeur}x${hauteur}`;
        if (cle !== cleCadre) {
            cleCadre = cle;
            const cadre = cadrageInitial(scene, largeur, hauteur, { mesurer });
            kTexte = cadre.kmParPx || 0;
            etat = etat ? etatApresRedimension(etat, cadre, depart) : etatPremierCadrage(cadre, reprise);
            depart = cadre.etat;
            focale = cadre.focale;
        }
        const cam = camera({
            azimut: etat.azimut, elevation: etat.elevation, distance: etat.distance, cible: etat.cible,
            focale, cx: largeur / 2, cy: hauteur * 0.5,
        });
        ctx.clearRect(0, 0, largeur, hauteur);
        ctx.lineJoin = 'round';
        ecran = elementsDessin(scene, cam, {
            paliers: Array.isArray(T.relief) ? T.relief.map(([ft, hex]) => [ft, rgbDeHex(hex)]) : null,
            solFond: T.grid, grille: T.gridStrong, repere: T.gridStrong, echelle: T.dim,
        });
        dessinerElements(ctx, ecran);
        dessinerTextes(ctx, textesEcran(scene, cam, kTexte, mesurer), T, scene, taille, dpr);
    };
    const redessiner = () => {
        if (!idImage && !detruit) idImage = requestAnimationFrame(image);
    };

    const local = e => {
        const r = canvas.getBoundingClientRect();
        return [e.clientX - r.left, e.clientY - r.top];
    };
    const localXY = ([x, y]) => {
        const r = canvas.getBoundingClientRect();
        return [x - r.left, y - r.top];
    };

    const survolTrajectoire = (x, y) => {
        const el = plusProche(ecran, x, y);
        onSurvol?.(el ? { frac: fracSurvol(scene, el.index) } : null);
    };

    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => {
        if (!etat) return;
        pointeurs.set(e.pointerId, [e.clientX, e.clientY]);
        if (pointeurs.size === 1) {
            glisse = { x: e.clientX, y: e.clientY, bouge: false, multi: false, intention: intentionGeste({ pointeurs: 1, type: e.pointerType, bouton: e.button, majuscule: e.shiftKey }) };
        } else if (glisse) {
            glisse.multi = true;
            glisse.bouge = true;
        }
        canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
        if (!etat) return;
        if (!pointeurs.has(e.pointerId)) {
            const [x, y] = local(e);
            survolTrajectoire(x, y);
            return;
        }
        const avant = pointeurs.get(e.pointerId);
        const paireAvant = [...pointeurs.values()].slice(0, 2).map(localXY);
        pointeurs.set(e.pointerId, [e.clientX, e.clientY]);
        if (pointeurs.size >= 2) {
            const paireApres = [...pointeurs.values()].slice(0, 2).map(localXY);
            etat = appliquerGeste2Doigts(etat, paireAvant, paireApres, vueEcran(), limites);
            redessiner();
            return;
        }
        if (!glisse || glisse.multi) return;
        if (aBouge(glisse.x, glisse.y, e.clientX, e.clientY)) glisse.bouge = true;
        const dx = e.clientX - avant[0], dy = e.clientY - avant[1];
        if (glisse.intention === 'pivoter') {
            etat = appliquerRotation(etat, dx, dy);
        } else {
            const [px, py] = localXY(avant);
            etat = appliquerDeplacement(etat, dx, dy, vueEcran(), limites, px, py);
        }
        redessiner();
    });
    const lacher = e => {
        if (e.type === 'pointerup' && glisse && pointeurs.size === 1 && !glisse.multi && e.pointerType !== 'mouse') {
            const [x, y] = local(e);
            if (survolApresAppui(e.pointerType, glisse.bouge)) {
                const appui = { t: e.timeStamp, x, y };
                if (estDoubleAppui(dernierAppui, appui)) {
                    etat = depart;
                    dernierAppui = null;
                    redessiner();
                } else {
                    dernierAppui = appui;
                    survolTrajectoire(x, y);
                }
            }
        }
        pointeurs.delete(e.pointerId);
        glisse = glisseApresLacher(glisse, [...pointeurs.values()]);
    };
    canvas.addEventListener('pointerup', lacher);
    canvas.addEventListener('pointercancel', lacher);
    canvas.addEventListener('pointerleave', e => {
        if (e.pointerType !== 'mouse') return;
        onSurvol?.(null);
    });
    canvas.addEventListener('wheel', e => {
        e.preventDefault();
        if (!etat) return;
        const [px, py] = local(e);
        etat = appliquerZoom(etat, facteurMolette(e.deltaY, e.deltaMode, hauteur), vueEcran(), limites, px, py);
        redessiner();
    }, { passive: false });
    canvas.addEventListener('dblclick', () => {
        if (!depart) return;
        etat = depart;
        redessiner();
    });

    const surTheme = () => redessiner();
    document.addEventListener('theme-changed', surTheme);
    const observateur = typeof ResizeObserver === 'function' ? new ResizeObserver(redessiner) : null;
    observateur?.observe(racine);
    redessiner();

    return {
        reprise() {
            return etat && depart ? { etat: { ...etat, cible: [...etat.cible] }, depart } : null;
        },
        detruire() {
            detruit = true;
            cancelAnimationFrame(idImage);
            document.removeEventListener('theme-changed', surTheme);
            observateur?.disconnect();
            racine.remove();
        },
    };
}
