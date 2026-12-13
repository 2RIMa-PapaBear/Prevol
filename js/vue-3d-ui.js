import { camera, projeter, projeterPolygone, projeterSegment, teinte, profondeurBrute, LUMIERE } from './manche-a-air.js';
import { volumeSousPointeur, RAYON_TERRAIN_NM } from './scene-terrain-3d.js';
import { ELEVATION_VUE_COUPE, LIGNE_TEXTE_PX } from './scene-3d-commun.js';
import { RDP_COLOR } from './espaces-decodage.js';
import { themeTokens, isLightTheme } from './night-mode.js';
import { I18N, state } from './core.js';

const AZIMUT_DEPART = 200;
const ELEVATION_DEPART = 30;
const ELEVATION_MIN = 10;
const ELEVATION_MAX = 80;
const ZOOM_MIN = 0.3;
const ZOOM_MAX = 3;
const DEG_PAR_PIXEL = 0.8;
const ELEVATION_PAR_PIXEL = 0.3;
const FACTEUR_DISTANCE = 2.6;
const KM_PAR_NM = 1.852;
const ALPHA_FACE = 0.25;
const ALPHA_ARETE = 0.8;
const ALPHA_MIS = 0.45;
const ALPHA_ATTENUE = 0.1;
const RAYON_SURVOL_PX = 36;
const BIAIS_PISTE = 0.7;
const BAS = [96, 140, 86];
const HAUT = [172, 150, 122];
const HAUTEUR_COUPE_MIN = 200;
const HAUTEUR_COUPE_MAX = 560;
const MARGE_TEXTES_VERTICALE_PX = 44;
const MARGE_TEXTES_LATERALE_PX = 64;
const MARGE_CADRE_PX = 6;
const ITERATIONS_CADRAGE = 6;
const PASSES_CADRAGE_TEXTES = 2;
const HAUTEUR_REPERE_PX = 16;
const LARGEUR_CAR_REPERE_PX = 7.5;
const ALPHA_CONTOUR = 0.07;
const ALPHA_CONTOUR_MIS = 0.16;
const ALPHA_CONTOUR_ATTENUE = 0.03;
const LARGEUR_TRAJECTOIRE = 4;
const BIAIS_TRAJECTOIRE = 1.5;
const BIAIS_ARETE = 0.3;
const ALPHA_NUAGE = 0.3;
const POINTILLE = [4, 3];
const ALPHA_ARRIERE = 0.5;
const SEUIL_FACE_TEXTE = 0.2;
const HAUTEUR_MIN_TEXTE_PX = 7;
const TAILLE_TEXTE_DEFAUT = 12;
const STYLES_HORS_COUPE = new Set(['graduation', 'nom', 'nm']);
const GRAS = { nom: 700, altitude: 700, nuage: 700, zone: 600 };
const PALIERS_DEFAUT = [[0, [120, 160, 104]], [1500, [176, 182, 120]], [3500, [184, 150, 108]], [7000, [150, 128, 116]]];

const borne = (v, min, max) => Math.max(min, Math.min(max, v));

export function etatVue(rayonScene) {
    const r = Number.isFinite(rayonScene) && rayonScene > 0 ? rayonScene : 1;
    const distance = r * FACTEUR_DISTANCE;
    return { azimut: AZIMUT_DEPART, elevation: ELEVATION_DEPART, distance, distanceBase: distance };
}

const MARGE_CADRAGE = 0.05;

export function vueDepart(scene, type) {
    if (type === 'coupe' && Number.isFinite(scene?.azimutVue)) return { azimut: scene.azimutVue, elevation: ELEVATION_VUE_COUPE };
    return { azimut: AZIMUT_DEPART, elevation: ELEVATION_DEPART };
}

export function hauteurCanvas(largeur, type, scene = null) {
    if (type !== 'coupe') return Math.round(borne(largeur * 0.75, 260, 440));
    const rapport = rapportCoupe(scene);
    if (rapport == null) return Math.round(borne(largeur * 0.5, 240, 400));
    return Math.round(borne((largeur - MARGE_TEXTES_LATERALE_PX) * rapport + MARGE_TEXTES_VERTICALE_PX, HAUTEUR_COUPE_MIN, HAUTEUR_COUPE_MAX));
}

const rapports = new WeakMap();

export function rapportCoupe(scene) {
    if (!scene?.cadre?.length) return null;
    if (rapports.has(scene)) return rapports.get(scene);
    const { etendue: e } = ajusterCadre(scene.cadre, vueDepart(scene, 'coupe'), 1000, 1e5, 0);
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

function cadrageCoupe(scene, largeur, hauteur, mesurer) {
    const vue = vueDepart(scene, 'coupe');
    let r = ajusterCadre(scene.cadre, vue, largeur, hauteur);
    const verticale = Math.max(0.1, Math.cos(vue.elevation * Math.PI / 180));
    let k = r.distance / r.focale / verticale, kTexte = k;
    for (let i = 0; i < PASSES_CADRAGE_TEXTES; i++) {
        kTexte = k;
        r = ajusterCadre([...scene.cadre, ...pointsTextesCadre(scene, kTexte, mesurer)], vue, largeur, hauteur);
        k = r.distance / r.focale / verticale;
    }
    return { etat: { ...vue, distance: r.distance, distanceBase: r.distance }, cible: r.cible, focale: r.focale, kmParPx: kTexte };
}

function axesBoite(scene, type) {
    if (type !== 'coupe' || !Number.isFinite(scene?.azimutVue)) return { droite: [1, 0], avant: [0, 1] };
    const a = scene.azimutVue * Math.PI / 180;
    return { droite: [Math.cos(a), -Math.sin(a)], avant: [Math.sin(a), Math.cos(a)] };
}

function boiteScene(scene, type, axes) {
    const { droite, avant } = axes;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const ajouter = p => {
        const u = p[0] * droite[0] + p[1] * droite[1], w = p[0] * avant[0] + p[1] * avant[1];
        if (u < x0) x0 = u;
        if (u > x1) x1 = u;
        if (w < y0) y0 = w;
        if (w > y1) y1 = w;
        if (p[2] < z0) z0 = p[2];
        if (p[2] > z1) z1 = p[2];
    };
    (scene?.relief?.sommets || []).forEach(ajouter);
    (scene?.volumes || []).forEach(v => (v.faces || []).forEach(f => f.forEach(ajouter)));
    (scene?.cadre || []).forEach(ajouter);
    if (type === 'terrain') {
        const r = RAYON_TERRAIN_NM * KM_PAR_NM;
        ajouter([-r, -r, 0]);
        ajouter([r, r, 0]);
    }
    if (!Number.isFinite(x0)) return { x0: -1, y0: -1, z0: 0, x1: 1, y1: 1, z1: 1 };
    return { x0, y0, z0, x1, y1, z1 };
}

export function coinsBoite(b) {
    const coins = [];
    [b.x0, b.x1].forEach(x => [b.y0, b.y1].forEach(y => [b.z0, b.z1].forEach(z => coins.push([x, y, z]))));
    return coins;
}

export function cadrageInitial(scene, type, largeur, hauteur, { mesurer = mesureParDefaut } = {}) {
    if (type === 'coupe' && scene?.cadre?.length) return cadrageCoupe(scene, largeur, hauteur, mesurer);
    const axes = axesBoite(scene, type);
    const vers = ([u, w, z]) => [axes.droite[0] * u + axes.avant[0] * w, axes.droite[1] * u + axes.avant[1] * w, z];
    const { azimut, elevation } = vueDepart(scene, type);
    const boite = boiteScene(scene, type, axes);
    const cible = vers([(boite.x0 + boite.x1) / 2, (boite.y0 + boite.y1) / 2, (boite.z0 + boite.z1) / 2]);
    const coins = coinsBoite(boite).map(vers);
    const rayon = Math.max(1e-6, Math.hypot(boite.x1 - boite.x0, boite.y1 - boite.y0, boite.z1 - boite.z0) / 2);
    const focale = Math.max(1, largeur);
    const mx = largeur * MARGE_CADRAGE, my = hauteur * MARGE_CADRAGE;
    const tient = distance => {
        const cam = camera({ azimut, elevation, distance, cible, focale, cx: largeur / 2, cy: hauteur / 2 });
        return coins.every(c => {
            const q = projeter(c, cam);
            return q.devant && q.x >= mx && q.x <= largeur - mx && q.y >= my && q.y <= hauteur - my;
        });
    };
    let bas = rayon * 1.01, haut = rayon * 64;
    for (let i = 0; i < 60; i++) {
        const mil = (bas + haut) / 2;
        if (tient(mil)) haut = mil; else bas = mil;
    }
    return { etat: { azimut, elevation, distance: haut, distanceBase: haut }, cible, focale };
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
        Number(!!b.mis) - Number(!!a.mis) || (a.priorite ?? PRIORITE_AUTRE) - (b.priorite ?? PRIORITE_AUTRE) || (b.surface || 0) - (a.surface || 0));
    const gardees = [];
    ordre.forEach(e => {
        if (e.mis || !gardees.some(g => etiquettesSeRecouvrent(g, e))) gardees.push(e);
    });
    return gardees;
}

export function etatApresRedimension(etat, cadre) {
    if (!etat) return cadre.etat;
    const base = etat.distanceBase ?? etat.distance;
    const ratio = base > 0 ? etat.distance / base : 1;
    return { ...etat, distance: cadre.etat.distanceBase * ratio, distanceBase: cadre.etat.distanceBase };
}

export function survolApresAppui(type, pointerType, bouge) {
    return type !== 'terrain' && pointerType !== 'mouse' && !bouge;
}

export function appliquerGeste(etat, { dx = 0, dy = 0, zoom = 1 } = {}) {
    const base = etat.distanceBase ?? etat.distance;
    const facteur = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    return {
        ...etat,
        azimut: etat.azimut - dx * DEG_PAR_PIXEL,
        elevation: borne(etat.elevation + dy * ELEVATION_PAR_PIXEL, ELEVATION_MIN, ELEVATION_MAX),
        distance: borne(etat.distance * facteur, base * ZOOM_MIN, base * ZOOM_MAX),
    };
}

export function rayonDeScene(scene, type) {
    if (type === 'terrain') return RAYON_TERRAIN_NM * KM_PAR_NM;
    return Number.isFinite(scene?.rayonScene) && scene.rayonScene > 0 ? scene.rayonScene : 1;
}

export function cibleScene(scene) {
    const s = scene?.relief?.sommets || [];
    if (!s.length) return [0, 0, 0];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, z = 0;
    for (const p of s) {
        if (p[0] < x0) x0 = p[0];
        if (p[0] > x1) x1 = p[0];
        if (p[1] < y0) y0 = p[1];
        if (p[1] > y1) y1 = p[1];
        z += p[2];
    }
    return [(x0 + x1) / 2, (y0 + y1) / 2, z / s.length + 1];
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

function couleurRelief(f, plat, paliers) {
    if (plat) return teinte([110, 124, 104], eclairage(f.coins));
    if (paliers) return teinte(teinteHypsometrique(f.altMoyFt || 0, paliers), eclairage(f.coins));
    const t = borne((f.altMoyFt || 0) / 8000, 0, 1);
    const base = BAS.map((c, i) => c + (HAUT[i] - c) * t);
    return teinte(base, eclairage(f.coins));
}

export function styleVolume(v, id, mis, contours) {
    const misEnAvant = id === mis;
    const attenue = mis != null && !misEnAvant;
    if (!contours) {
        const c = rgbTexte(rgbDeHex(v.couleur));
        return {
            couleur: c,
            alpha: mis == null ? ALPHA_FACE : (misEnAvant ? ALPHA_MIS : ALPHA_ATTENUE),
            trait: { couleur: c, alpha: mis == null || misEnAvant ? ALPHA_ARETE : ALPHA_ATTENUE, largeur: misEnAvant ? 1.6 : 1 },
        };
    }
    const c = rgbTexte(rgbDeHex(v.rdp ? RDP_COLOR : v.couleur));
    const largeur = (v.rdp ? 2.2 : 1.2) + (misEnAvant ? 0.8 : 0);
    return {
        couleur: c,
        alpha: misEnAvant ? ALPHA_CONTOUR_MIS : (attenue ? ALPHA_CONTOUR_ATTENUE : ALPHA_CONTOUR),
        trait: { couleur: c, alpha: attenue ? 0.35 : (v.rdp || misEnAvant ? 1 : 0.85), largeur },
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

export function elementsDessin(scene, cam, palette = {}) {
    const mis = palette.mis ?? null;
    const contours = palette.type === 'coupe';
    const paliers = contours ? (palette.paliers || PALIERS_DEFAUT) : null;
    const faces = [];
    const fond = [];
    const plat = !!(scene.reliefPlat || scene.noTerrain);
    const ligne = (points3D, type, couleur, extra = {}) => faces.push({ points3D, ligne: true, type, couleur: null, alpha: 0, trait: { couleur, alpha: 1, largeur: 1, pointille: !!extra.pointille }, ...extra });
    if (contours && scene.sol?.coins?.length) {
        fond.push({ points3D: scene.sol.coins, type: 'sol', couleur: palette.solFond || 'rgba(148,163,184,0.08)', alpha: 1, trait: null });
    }
    if (contours && scene.reperes) {
        scene.reperes.grille.forEach(g => g.segments.forEach(seg => ligne(seg, 'grille', palette.grille || 'rgba(148,163,184,0.25)', { ft: g.ft })));
        ligne(scene.reperes.mat, 'mat', palette.echelle || 'rgba(148,163,184,0.5)');
        scene.reperes.verticales.forEach(v => ligne(v, 'verticale', palette.repere || 'rgba(148,163,184,0.5)', { pointille: true }));
    }
    (scene.relief?.facettes || []).forEach(f => {
        if (faceCachee(f, cam)) return;
        faces.push({ points3D: f.coins, type: 'relief', couleur: couleurRelief(f, plat, paliers), alpha: 1, trait: null });
    });
    (scene.dalles || []).forEach(d => {
        if (contours) {
            d.faces.forEach(pts => faces.push({ points3D: pts, type: 'dalle', couleur: palette.nuage || 'rgb(148,163,184)', alpha: ALPHA_NUAGE, trait: null }));
            return;
        }
        const rgb = rgbTexte([226, 232, 240]);
        d.faces.forEach(pts => faces.push({ points3D: pts, type: 'dalle', couleur: rgb, alpha: 0.18, trait: { couleur: rgb, alpha: 0.4, largeur: 0.6 } }));
    });
    (scene.pistes || []).forEach(pts => {
        const c = palette.claire ? 'rgb(51,65,85)' : 'rgb(226,232,240)';
        faces.push({ points3D: pts, type: 'piste', couleur: c, alpha: 1, trait: null, piste: true });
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
        const st = styleVolume(v, id, mis, contours);
        const aretes = Array.isArray(v.aretes);
        v.faces.forEach(pts => faces.push({ points3D: pts, type: 'espace', id, couleur: st.couleur, alpha: st.alpha, trait: aretes ? null : st.trait }));
        (v.aretes || []).forEach(a => faces.push({ points3D: a.points, ligne: true, biais: BIAIS_ARETE, type: 'arete', id, couleur: null, alpha: 0, trait: { ...st.trait, pointille: !!a.pointille, alpha: a.arriere ? st.trait.alpha * ALPHA_ARRIERE : st.trait.alpha } }));
    });
    const profondeurDe = f => {
        const d = f.points3D.map(p => profondeurBrute(p, cam));
        if (f.piste) return Math.min(...d) - BIAIS_PISTE;
        return d.reduce((a, b) => a + b, 0) / d.length - (f.biais || 0);
    };
    const projeterElement = f => {
        const points = f.ligne ? projeterSegment(f.points3D[0], f.points3D[1], cam) : projeterPolygone(f.points3D, cam);
        if (!points || points.length < (f.ligne ? 2 : 3)) return null;
        const { points3D, piste, biais, ...reste } = f;
        return { ...reste, points };
    };
    const triees = faces.map(f => ({ ...f, profondeur: profondeurDe(f) })).sort((a, b) => b.profondeur - a.profondeur);
    return [...fond.map(f => ({ ...f, profondeur: profondeurDe(f) })), ...triees].map(projeterElement).filter(Boolean);
}

export function volumesEcran(elements) {
    const parId = new Map();
    elements.forEach(e => {
        if (e.type !== 'espace') return;
        if (!parId.has(e.id)) parId.set(e.id, { id: e.id, faces: [] });
        parId.get(e.id).faces.push({ polygone: e.points, profondeur: e.profondeur });
    });
    return [...parId.values()];
}

function centreFacesVolume(v) {
    if (v.centre) return v.centre;
    let n = 0;
    const s = [0, 0, 0];
    v.faces.forEach(f => f.forEach(p => { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; n++; }));
    return n ? s.map(c => c / n) : null;
}

export function etiquettesVolumes(scene, cam, type, mis = null) {
    const liste = [];
    if (type === 'coupe') return liste;
    (scene.volumes || []).forEach((v, k) => {
        const c = centreFacesVolume(v);
        if (!c) return;
        const id = v.id ?? k;
        const p = projeterPolygone([c, [c[0] + 1e-6, c[1], c[2]], [c[0], c[1] + 1e-6, c[2]]], cam)[0];
        if (!p) return;
        const texte = id === mis ? (v.texte || v.nom) : v.nom;
        if (!texte) return;
        liste.push({ id, texte, x: p[0], y: p[1], mis: id === mis, priorite: prioriteVolume(v) });
    });
    return liste;
}

export function selectionApresAppui(courant, identifie, bouge) {
    if (bouge) return courant;
    if (identifie == null || identifie === courant) return null;
    return identifie;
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
    if (scene?.noTerrain) return 'relief3dInconnu';
    return scene?.reliefPlat ? 'relief3dIndispo' : null;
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

function dessinerElements(ctx, elements) {
    elements.forEach(e => {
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
        } else if (e.trait) {
            ctx.globalAlpha = e.trait.alpha;
            ctx.strokeStyle = e.trait.couleur;
            ctx.lineWidth = e.trait.largeur;
            ctx.stroke();
        }
    });
    ctx.globalAlpha = 1;
}

function surfacesEcran(elements) {
    const boites = new Map();
    elements.forEach(e => {
        if (e.type !== 'espace') return;
        let b = boites.get(e.id);
        if (!b) { b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }; boites.set(e.id, b); }
        e.points.forEach(([x, y]) => {
            if (x < b.x0) b.x0 = x;
            if (x > b.x1) b.x1 = x;
            if (y < b.y0) b.y0 = y;
            if (y > b.y1) b.y1 = y;
        });
    });
    const surfaces = new Map();
    boites.forEach((b, id) => surfaces.set(id, Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0)));
    return surfaces;
}

function dessinerEtiquettes(ctx, etiquettes, elements, T, largeur, hauteur) {
    ctx.font = '600 12px "DM Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const surfaces = surfacesEcran(elements);
    const candidats = etiquettes.map(e => {
        const w = ctx.measureText(e.texte).width + 8, h = 16;
        const x = borne(e.x, w / 2, Math.max(w / 2, largeur - w / 2));
        const y = borne(e.y, h / 2, Math.max(h / 2, hauteur - h / 2));
        return { ...e, x, y, surface: surfaces.get(e.id) || 0, boite: { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 } };
    });
    retenirEtiquettes(candidats).forEach(e => {
        ctx.lineWidth = 3;
        ctx.strokeStyle = T.bg;
        ctx.strokeText(e.texte, e.x, e.y);
        ctx.fillStyle = e.mis ? T.text : T.muted;
        ctx.fillText(e.texte, e.x, e.y);
    });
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
    if (t.style === 'nom') return t.role === 'tournant' ? 2 : 0;
    if (t.style === 'graduation') return 1;
    if (t.style === 'zone' || t.style === 'limites') return 3 + prioriteVolume((scene?.volumes || []).find(v => v.id === t.id)) / 10;
    if (t.style === 'altitude') return 4;
    if (t.style === 'nm') return 5;
    return 6;
}

export function textesEcran(scene, cam, k, mesurer = mesureParDefaut, mis = null) {
    if (!(k > 0)) return [];
    const candidats = [];
    (scene?.textes || []).forEach(t => {
        const largeur = mesurer(t);
        if (!tientDans(t, boiteGlyphe(t, largeur), k)) return;
        const place = placerTexte(t, cam, k, largeur);
        if (!place) return;
        candidats.push({ ...place, t, priorite: prioriteTexte(t, scene), surface: t.espacement ?? 0, mis: mis != null && t.id === mis });
    });
    const graduations = eclaircirReperes(candidats.filter(c => c.t.style === 'graduation'));
    return retenirEtiquettes([...graduations, ...candidats.filter(c => c.t.style !== 'graduation')]);
}

export function policeTexte(style, taille = TAILLE_TEXTE_DEFAUT) {
    return `${GRAS[style] || 500} ${taille}px "DM Mono", monospace`;
}

export function couleurTexte(t, T, scene, mis = null) {
    const misEnAvant = mis != null && t.id === mis;
    if (t.style === 'zone' && !misEnAvant) {
        const v = (scene?.volumes || []).find(x => x.id === t.id);
        return rgbTexte(rgbDeHex(v?.rdp ? RDP_COLOR : v?.couleur));
    }
    if (t.style === 'nuage') return t.couleur || T.muted;
    if (t.style === 'nom' || t.style === 'altitude' || misEnAvant) return T.text;
    return T.muted;
}

function tailleTexte() {
    const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fs-legende'));
    return Number.isFinite(v) && v > 0 ? v : TAILLE_TEXTE_DEFAUT;
}

function dessinerTextes(ctx, liste, T, scene, mis, taille, dpr) {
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
        ctx.fillStyle = couleurTexte(c.t, T, scene, mis);
        ctx.fillText(c.t.texte, c.centre[0], c.centre[1]);
    });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

export function monterVue3d(conteneur, scene, { type = 'coupe', onSurvol = null } = {}) {
    if (!conteneur || !scene || typeof document === 'undefined') return { detruire() {} };
    const racine = document.createElement('div');
    racine.className = type === 'coupe' ? 'vue-3d vue-3d-coupe' : 'vue-3d';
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
    const rayon = rayonDeScene(scene, type);
    let depart = etatVue(rayon);
    let cible = cibleScene(scene);
    let focale = 1;
    let cleCadre = '';
    let etat = depart;
    let mis = null;
    let ecran = [];
    let largeur = 0, hauteur = 0, idImage = 0, detruit = false, dpr = 1;
    let kTexte = 0;
    const taille = type === 'coupe' ? tailleTexte() : TAILLE_TEXTE_DEFAUT;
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
    let glisse = null, ecartPince = 0;

    const dimensionner = () => {
        largeur = canvas.clientWidth || racine.clientWidth || 320;
        hauteur = hauteurCanvas(largeur, type, scene);
        dpr = Math.max(1, window.devicePixelRatio || 1);
        const w = Math.round(largeur * dpr), h = Math.round(hauteur * dpr);
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
            canvas.style.height = `${hauteur}px`;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const image = () => {
        idImage = 0;
        if (detruit || !ctx) return;
        dimensionner();
        const T = themeTokens();
        const cle = `${largeur}x${hauteur}`;
        if (cle !== cleCadre) {
            cleCadre = cle;
            const cadre = cadrageInitial(scene, type, largeur, hauteur, { mesurer });
            kTexte = cadre.kmParPx || 0;
            etat = etat === depart ? cadre.etat : etatApresRedimension(etat, cadre);
            depart = cadre.etat;
            cible = cadre.cible;
            focale = cadre.focale;
        }
        const cam = camera({
            azimut: etat.azimut, elevation: etat.elevation, distance: etat.distance, cible,
            focale, cx: largeur / 2, cy: hauteur * 0.5,
        });
        ctx.clearRect(0, 0, largeur, hauteur);
        ctx.lineJoin = 'round';
        ecran = elementsDessin(scene, cam, {
            mis, claire: isLightTheme(), type,
            paliers: Array.isArray(T.relief) ? T.relief.map(([ft, hex]) => [ft, rgbDeHex(hex)]) : null,
            solFond: T.grid, grille: T.gridStrong, repere: T.gridStrong, echelle: T.dim, nuage: T.muted,
        });
        dessinerElements(ctx, ecran);
        if (type === 'coupe') dessinerTextes(ctx, textesEcran(scene, cam, kTexte, mesurer, mis), T, scene, mis, taille, dpr);
        dessinerEtiquettes(ctx, etiquettesVolumes(scene, cam, type, mis), ecran, T, largeur, hauteur);
    };
    const redessiner = () => {
        if (!idImage && !detruit) idImage = requestAnimationFrame(image);
    };

    const local = e => {
        const r = canvas.getBoundingClientRect();
        return [e.clientX - r.left, e.clientY - r.top];
    };

    const choisir = id => {
        if (id === mis) return;
        mis = id;
        redessiner();
        if (type === 'terrain') onSurvol?.(id == null ? null : (scene.volumes.find(v => v.id === id) || null));
    };
    const survolTrajectoire = (x, y) => {
        const el = plusProche(ecran, x, y);
        onSurvol?.(el ? { frac: fracSurvol(scene, el.index) } : null);
    };
    const survol = e => {
        const [x, y] = local(e);
        choisir(volumeSousPointeur(x, y, volumesEcran(ecran)));
        if (type !== 'terrain') survolTrajectoire(x, y);
    };

    canvas.addEventListener('pointerdown', e => {
        pointeurs.set(e.pointerId, [e.clientX, e.clientY]);
        glisse = { x: e.clientX, y: e.clientY, bouge: false };
        if (pointeurs.size === 2) {
            const [a, b] = [...pointeurs.values()];
            ecartPince = Math.hypot(a[0] - b[0], a[1] - b[1]);
        }
        canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
        if (!pointeurs.has(e.pointerId)) {
            survol(e);
            return;
        }
        const avant = pointeurs.get(e.pointerId);
        pointeurs.set(e.pointerId, [e.clientX, e.clientY]);
        if (pointeurs.size >= 2) {
            const [a, b] = [...pointeurs.values()];
            const ecart = Math.hypot(a[0] - b[0], a[1] - b[1]);
            if (ecartPince > 0 && ecart > 0) etat = appliquerGeste(etat, { zoom: ecartPince / ecart });
            ecartPince = ecart;
            redessiner();
            return;
        }
        if (glisse && Math.abs(e.clientX - glisse.x) + Math.abs(e.clientY - glisse.y) > 3) glisse.bouge = true;
        etat = appliquerGeste(etat, { dx: e.clientX - avant[0], dy: e.clientY - avant[1] });
        redessiner();
    });
    const lacher = e => {
        if (e.type === 'pointerup' && glisse && pointeurs.size === 1 && e.pointerType !== 'mouse') {
            const [x, y] = local(e);
            choisir(selectionApresAppui(mis, volumeSousPointeur(x, y, volumesEcran(ecran)), glisse.bouge));
            if (survolApresAppui(type, e.pointerType, glisse.bouge)) survolTrajectoire(x, y);
        }
        pointeurs.delete(e.pointerId);
        if (pointeurs.size < 2) ecartPince = 0;
        if (!pointeurs.size) glisse = null;
    };
    canvas.addEventListener('pointerup', lacher);
    canvas.addEventListener('pointercancel', lacher);
    canvas.addEventListener('pointerleave', e => {
        if (e.pointerType !== 'mouse') return;
        if (mis != null) { mis = null; redessiner(); }
        onSurvol?.(null);
    });
    canvas.addEventListener('wheel', e => {
        e.preventDefault();
        etat = appliquerGeste(etat, { zoom: Math.exp(e.deltaY * 0.0015) });
        redessiner();
    }, { passive: false });
    canvas.addEventListener('dblclick', () => {
        etat = depart;
        redessiner();
    });

    const surTheme = () => redessiner();
    document.addEventListener('theme-changed', surTheme);
    const observateur = typeof ResizeObserver === 'function' ? new ResizeObserver(redessiner) : null;
    observateur?.observe(racine);
    redessiner();

    return {
        detruire() {
            detruit = true;
            cancelAnimationFrame(idImage);
            document.removeEventListener('theme-changed', surTheme);
            observateur?.disconnect();
            racine.remove();
        },
    };
}
