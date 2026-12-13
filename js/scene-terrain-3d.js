import { repereLocal, hauteurScene, decouperConvexe, anneauxEspace, limitesEspaceFt, prisme, grilleRelief } from './scene-3d-commun.js';
import { espaceRetenuCoupe, isRdpZone } from './airspace-profile.js';
import { AIRSPACE_STYLE, RDP_COLOR, _decodeType, _decodeIcaoClass, styleEspaceControle, _limitTxt } from './espaces-decodage.js';
import { dansPolygone } from './scene-vent-3d.js';

export const RAYON_TERRAIN_NM = 20;
export const PLAFOND_AFFICHAGE_FT = 11500;
export const EXAGERATION_TERRAIN = 3;
export const GRILLE_TERRAIN = 40;

const KM_PAR_NM = 1.852;
const RAYON_KM = RAYON_TERRAIN_NM * KM_PAR_NM;
const LARGEUR_PISTE_KM = 0.06;
const DECOLLAGE_PISTE_KM = 0.004;

function geometrieGrille() {
    const pas = (2 * RAYON_KM) / (GRILLE_TERRAIN - 1);
    return { pas, coin: [-RAYON_KM, -RAYON_KM] };
}

export function pointsGrilleTerrain(lat, lon) {
    const repere = repereLocal(lat, lon);
    const { pas, coin } = geometrieGrille();
    const points = [];
    for (let j = 0; j < GRILLE_TERRAIN; j++) {
        for (let i = 0; i < GRILLE_TERRAIN; i++) {
            points.push(repere.versLatLon(coin[0] + i * pas, coin[1] + j * pas));
        }
    }
    return points;
}

function solBilineaire(altitudesFt) {
    const { pas, coin } = geometrieGrille();
    const n = GRILLE_TERRAIN;
    const borne = v => Math.max(0, Math.min(n - 1, v));
    return (x, y) => {
        const gi = borne((x - coin[0]) / pas), gj = borne((y - coin[1]) / pas);
        const i0 = Math.min(n - 2, Math.floor(gi)), j0 = Math.min(n - 2, Math.floor(gj));
        const fi = gi - i0, fj = gj - j0;
        const v = (i, j) => altitudesFt[j * n + i];
        return (v(i0, j0) * (1 - fi) + v(i0 + 1, j0) * fi) * (1 - fj) + (v(i0, j0 + 1) * (1 - fi) + v(i0 + 1, j0 + 1) * fi) * fj;
    };
}

function couleurEspace(as, rdp) {
    const classe = _decodeIcaoClass(as);
    if (rdp) return { couleur: RDP_COLOR, classe };
    const style = styleEspaceControle(_decodeType(as), classe) || AIRSPACE_STYLE.OTHER;
    return { couleur: style.color, classe };
}

function estAsfc(lim) {
    return !!(lim && lim.ref === 'ASFC');
}

function centreFaces(faces) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const f of faces) for (const p of f) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); }
    return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
}

function volumesTerrain(espaces, repere, solAt, exag) {
    const fenetre = [[-RAYON_KM, -RAYON_KM], [RAYON_KM, -RAYON_KM], [RAYON_KM, RAYON_KM], [-RAYON_KM, RAYON_KM]];
    const volumes = [];
    (espaces || []).forEach((as, index) => {
        if (!espaceRetenuCoupe(as)) return;
        const brut = limitesEspaceFt(as, 0);
        if (!brut) return;
        const limBas = as.lowerLimit ?? as.lower, limHaut = as.upperLimit ?? as.upper;
        const basAsfc = estAsfc(limBas), hautAsfc = estAsfc(limHaut);
        const nom = String(as.name || as.designator || '').trim();
        const rdp = isRdpZone(nom);
        const faces = [];
        let basMin = Infinity, hautMax = -Infinity, hautReelMax = -Infinity;
        for (const anneau of anneauxEspace(as, repere)) {
            const morceau = decouperConvexe(anneau, fenetre);
            if (morceau.length < 3) continue;
            const solMax = Math.max(...morceau.map(([x, y]) => solAt(x, y)));
            const hautReel = brut.haut + (hautAsfc ? solMax : 0);
            const haut = Math.min(hautReel, PLAFOND_AFFICHAGE_FT);
            const basFt = (x, y) => Math.max(brut.bas + (basAsfc ? solAt(x, y) : 0), solAt(x, y));
            const basMinPiece = Math.min(...morceau.map(([x, y]) => basFt(x, y)));
            if (basMinPiece >= PLAFOND_AFFICHAGE_FT || haut <= basMinPiece) continue;
            const p = prisme(morceau, (x, y) => hauteurScene(Math.min(basFt(x, y), haut), exag), hauteurScene(haut, exag));
            faces.push(...p.faces);
            basMin = Math.min(basMin, basMinPiece);
            hautMax = Math.max(hautMax, haut);
            hautReelMax = Math.max(hautReelMax, hautReel);
        }
        if (!faces.length) return;
        const { couleur, classe } = couleurEspace(as, rdp);
        const texte = [nom, classe, `${_limitTxt(limBas)}–${_limitTxt(limHaut)}`].filter(Boolean).join(' · ');
        volumes.push({ id: `${as.id ?? as.designator ?? nom}#${index}`, nom, classe, bas: basMin, haut: hautMax, hautReel: hautReelMax, texte, couleur, rdp, faces, centre: centreFaces(faces) });
    });
    return volumes;
}

function pistesTerrain(seuils, repere, solAt, exag) {
    const pistes = [];
    for (const s of seuils || []) {
        if (![s?.lat, s?.lon, s?.lat2, s?.lon2].every(Number.isFinite)) continue;
        const a = repere.versXY(s.lat, s.lon), b = repere.versXY(s.lat2, s.lon2);
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const l = Math.hypot(dx, dy);
        if (l < 1e-6) continue;
        const nx = -dy / l * LARGEUR_PISTE_KM / 2, ny = dx / l * LARGEUR_PISTE_KM / 2;
        const za = hauteurScene(solAt(a[0], a[1]), exag) + DECOLLAGE_PISTE_KM;
        const zb = hauteurScene(solAt(b[0], b[1]), exag) + DECOLLAGE_PISTE_KM;
        pistes.push([[a[0] - nx, a[1] - ny, za], [b[0] - nx, b[1] - ny, zb], [b[0] + nx, b[1] + ny, zb], [a[0] + nx, a[1] + ny, za]]);
    }
    return pistes;
}

export function construireTerrain({ lat, lon, elevFt = 0, espaces = [], altitudes = null, seuils = [] }) {
    const exag = EXAGERATION_TERRAIN;
    const repere = repereLocal(lat, lon);
    const total = GRILLE_TERRAIN * GRILLE_TERRAIN;
    const reliefPlat = !Array.isArray(altitudes) || altitudes.length !== total;
    const sol0 = Number.isFinite(elevFt) ? elevFt : 0;
    const altitudesFt = Array.from({ length: total }, (_, k) => {
        const v = reliefPlat ? null : altitudes[k];
        return Number.isFinite(v) ? v : sol0;
    });
    const solAt = solBilineaire(altitudesFt);
    const { pas, coin } = geometrieGrille();
    const km = altitudesFt.map(ft => hauteurScene(ft, exag));
    const g = grilleRelief(GRILLE_TERRAIN, GRILLE_TERRAIN, coin, [pas, 0], [0, pas], km);
    const facettes = g.facettes.map(f => ({ coins: f.coins, altMoyFt: f.altMoyFt / exag }));
    return {
        repere,
        relief: { sommets: g.sommets, facettes },
        pistes: pistesTerrain(seuils, repere, solAt, exag),
        volumes: volumesTerrain(espaces, repere, solAt, exag),
        reliefPlat,
        exag,
    };
}

export function volumeSousPointeur(x, y, volumesEcran) {
    let meilleur = null, profondeurMin = Infinity;
    for (const v of volumesEcran || []) {
        for (const f of v.faces || []) {
            if (!f.polygone?.length || !dansPolygone(x, y, f.polygone)) continue;
            const prof = Number.isFinite(f.profondeur) ? f.profondeur : 0;
            if (prof < profondeurMin) { profondeurMin = prof; meilleur = v.id; }
        }
    }
    return meilleur;
}
