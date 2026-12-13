import { repereLocal, hauteurScene, decouperConvexe, anneauxEspace, limitesEspaceFt, prisme, grilleRelief, ELEVATION_VUE_COULOIR } from './scene-3d-commun.js';
import { espaceRetenuCoupe, espaceAuNiveauDeCroisiere, preparerNiveauCroisiere, isRdpZone, MAX_BASE_FT, pointInAirspace } from './airspace-profile.js';
import { cloudBaseFt } from './cloud-section.js';
import { altitudeOnProfile, clearanceColor, waypointFracs, chartTopFt, chartStepFt } from './route-elevation.js';
import { AIRSPACE_STYLE, RDP_COLOR, _decodeType, _decodeIcaoClass, styleEspaceControle, _limitTxt } from './espaces-decodage.js';

export const DEMI_LARGEUR_NM = 5;
export const MAX_FACETTES = 3000;
export const EXAGERATION_MIN = 5;
export const EXAGERATION_MAX = 60;
export const RAPPORT_BANDE = 0.3;

const KM_PAR_NM = 1.852;
const DEMI_LARGEUR_KM = DEMI_LARGEUR_NM * KM_PAR_NM;
const POINTS_EN_TRAVERS = 9;
const SECTEURS_COUDE = 12;
const PAS_LONG_MIN_NM = 0.25;
const EPAISSEUR_DALLE_FT = 400;
const APLOMBS_VISES = 12;
const PAS_APLOMBS_NM = [1, 2, 5, 10, 20, 50];

export function azimutLateral(debut, fin) {
    const dx = (fin?.[0] ?? 0) - (debut?.[0] ?? 0), dy = (fin?.[1] ?? 0) - (debut?.[1] ?? 0);
    const cap = Math.hypot(dx, dy) < 1e-9 ? 90 : Math.atan2(dx, dy) * 180 / Math.PI;
    return (((cap - 90) % 360) + 360) % 360;
}

export function plafondCouloir({ plafondFt = null, profilPoints = [], cruiseFt = 0, legPts = null } = {}) {
    if (Number.isFinite(plafondFt) && plafondFt > 0) return plafondFt;
    const solMax = Math.max(0, ...profilPoints.map(p => (Number.isFinite(p.elevFt) ? p.elevFt : 0)));
    const volMax = Math.max(0, ...(legPts || []).map(p => (Number.isFinite(p?.[1]) ? p[1] : 0)));
    return chartTopFt(Math.max(solMax, Number.isFinite(cruiseFt) ? cruiseFt : 0, volMax));
}

export function graduationsFt(plafondFt, plancherFt = 0) {
    if (!Number.isFinite(plafondFt) || plafondFt <= 0) return [];
    const pas = chartStepFt(plafondFt - Math.min(0, Number.isFinite(plancherFt) ? plancherFt : 0));
    const valeurs = [];
    for (let ft = 0; ft <= plafondFt + 0.1; ft += pas) valeurs.push(ft);
    return valeurs;
}

export function exagerationCouloir({ longueurKm, profondeurKm = 2 * DEMI_LARGEUR_KM, hauteurFt, elevationDeg = ELEVATION_VUE_COULOIR } = {}) {
    if (!(longueurKm > 0) || !(hauteurFt > 0)) return EXAGERATION_MIN;
    const el = elevationDeg * Math.PI / 180;
    const visee = RAPPORT_BANDE * longueurKm - Math.max(0, profondeurKm) * Math.sin(el);
    const brut = visee / (hauteurScene(hauteurFt, 1) * Math.cos(el));
    return Math.round(Math.max(EXAGERATION_MIN, Math.min(EXAGERATION_MAX, brut)));
}

function etenduesVue(geos, azimut) {
    const a = azimut * Math.PI / 180;
    const droite = [Math.cos(a), -Math.sin(a)], avant = [Math.sin(a), Math.cos(a)];
    let r0 = Infinity, r1 = -Infinity, f0 = Infinity, f1 = -Infinity;
    geos.forEach(g => g.rectangle.forEach(([x, y]) => {
        const r = x * droite[0] + y * droite[1], f = x * avant[0] + y * avant[1];
        r0 = Math.min(r0, r); r1 = Math.max(r1, r);
        f0 = Math.min(f0, f); f1 = Math.max(f1, f);
    }));
    return Number.isFinite(r0) ? { longueurKm: r1 - r0, profondeurKm: f1 - f0 } : { longueurKm: 0, profondeurKm: 0 };
}

export function pasAplombsNm(distanceNm) {
    if (!Number.isFinite(distanceNm) || distanceNm <= 0) return PAS_APLOMBS_NM[0];
    const brut = distanceNm / APLOMBS_VISES;
    return PAS_APLOMBS_NM.find(p => p >= brut) ?? PAS_APLOMBS_NM[PAS_APLOMBS_NM.length - 1];
}

function milieu(points) {
    const a = points[0], b = points[points.length - 1];
    return { lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 };
}

function pointsValides(points) {
    return (points || []).filter(p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon));
}

function repereDe(points) {
    const m = milieu(points);
    return repereLocal(m.lat, m.lon);
}

function rectangleBranche(a, b, repere) {
    const pa = repere.versXY(a.lat, a.lon), pb = repere.versXY(b.lat, b.lon);
    let dx = pb[0] - pa[0], dy = pb[1] - pa[1];
    let longueur = Math.hypot(dx, dy);
    if (longueur < 1e-6) { dx = 0; dy = 1; longueur = 0.01; }
    const ux = dx / longueur, uy = dy / longueur;
    const nx = -uy * DEMI_LARGEUR_KM, ny = ux * DEMI_LARGEUR_KM;
    const fin = [pa[0] + ux * longueur, pa[1] + uy * longueur];
    return {
        pa, fin, ux, uy, longueur,
        rectangle: [
            [pa[0] - nx, pa[1] - ny],
            [fin[0] - nx, fin[1] - ny],
            [fin[0] + nx, fin[1] + ny],
            [pa[0] + nx, pa[1] + ny],
        ],
    };
}

export function branchesCouloir(points, waypoints, repere = null) {
    const pts = pointsValides(points);
    if (pts.length < 2) return [];
    const rep = repere || repereDe(pts);
    const premier = pts[0], dernier = pts[pts.length - 1];
    let noeuds = [{ lat: premier.lat, lon: premier.lon, frac: premier.frac ?? 0 }, { lat: dernier.lat, lon: dernier.lon, frac: dernier.frac ?? 1 }];
    const fracs = Array.isArray(waypoints) && waypoints.length >= 3 ? waypointFracs({ points: pts }, waypoints) : null;
    if (fracs) {
        const bruts = waypoints.map((w, i) => ({ lat: w.lat, lon: w.lon, frac: fracs[i] }));
        noeuds = bruts.filter((n, i) => i === 0 || n.frac > bruts[i - 1].frac - 1e-12);
        if (noeuds.length < 2) noeuds = [{ lat: premier.lat, lon: premier.lon, frac: premier.frac ?? 0 }, { lat: dernier.lat, lon: dernier.lon, frac: dernier.frac ?? 1 }];
    }
    const branches = [];
    for (let i = 0; i < noeuds.length - 1; i++) {
        branches.push({ a: noeuds[i], b: noeuds[i + 1], rectangle: rectangleBranche(noeuds[i], noeuds[i + 1], rep).rectangle });
    }
    return branches;
}

function planEchantillons(branches, repere) {
    const geos = branches.map(br => rectangleBranche(br.a, br.b, repere));
    const coudes = Math.max(0, branches.length - 1);
    const budgetFacettes = Math.max(POINTS_EN_TRAVERS - 1, MAX_FACETTES - coudes * SECTEURS_COUDE);
    const lignesTotales = Math.max(branches.length, Math.floor(budgetFacettes / (POINTS_EN_TRAVERS - 1)));
    const longueurTotale = geos.reduce((s, g) => s + g.longueur, 0) || 1;
    const blocs = [];
    const points = [];
    geos.forEach(g => {
        const lignesMax = Math.max(1, Math.ceil(g.longueur / KM_PAR_NM / PAS_LONG_MIN_NM));
        const lignes = Math.max(1, Math.min(lignesMax, Math.floor(lignesTotales * g.longueur / longueurTotale)));
        const coin = [g.rectangle[0][0], g.rectangle[0][1]];
        const pasX = [(g.rectangle[3][0] - g.rectangle[0][0]) / (POINTS_EN_TRAVERS - 1), (g.rectangle[3][1] - g.rectangle[0][1]) / (POINTS_EN_TRAVERS - 1)];
        const pasY = [g.ux * g.longueur / lignes, g.uy * g.longueur / lignes];
        const debut = points.length;
        for (let j = 0; j <= lignes; j++) {
            for (let i = 0; i < POINTS_EN_TRAVERS; i++) {
                points.push([coin[0] + i * pasX[0] + j * pasY[0], coin[1] + i * pasX[1] + j * pasY[1]]);
            }
        }
        blocs.push({ type: 'grille', debut, nx: POINTS_EN_TRAVERS, ny: lignes + 1, coin, pasX, pasY });
    });
    for (let k = 0; k < coudes; k++) {
        const c = geos[k].fin;
        const debut = points.length;
        points.push([c[0], c[1]]);
        for (let s = 0; s < SECTEURS_COUDE; s++) {
            const ang = (s / SECTEURS_COUDE) * 2 * Math.PI;
            points.push([c[0] + Math.cos(ang) * DEMI_LARGEUR_KM, c[1] + Math.sin(ang) * DEMI_LARGEUR_KM]);
        }
        blocs.push({ type: 'coude', debut });
    }
    return { points, blocs, geos };
}

export function pointsEchantillonCouloir(branches, repere) {
    if (!branches?.length) return [];
    return planEchantillons(branches, repere).points.map(([x, y]) => repere.versLatLon(x, y));
}

function interpolerSol(profilPoints, repere) {
    const xy = profilPoints.map(p => repere.versXY(p.lat, p.lon));
    const elev = profilPoints.map(p => Number.isFinite(p.elevFt) ? p.elevFt : 0);
    return (x, y) => {
        let meilleur = Infinity, valeur = elev[0];
        for (let i = 0; i < xy.length - 1; i++) {
            const dx = xy[i + 1][0] - xy[i][0], dy = xy[i + 1][1] - xy[i][1];
            const l2 = dx * dx + dy * dy;
            const t = l2 ? Math.max(0, Math.min(1, ((x - xy[i][0]) * dx + (y - xy[i][1]) * dy) / l2)) : 0;
            const d = Math.hypot(x - xy[i][0] - t * dx, y - xy[i][1] - t * dy);
            if (d < meilleur) { meilleur = d; valeur = elev[i] + (elev[i + 1] - elev[i]) * t; }
        }
        return valeur;
    };
}

function fonctionSol(echantillons, altitudesFt) {
    return (x, y) => {
        let meilleur = Infinity, valeur = 0;
        for (let i = 0; i < echantillons.length; i++) {
            const d = (echantillons[i][0] - x) ** 2 + (echantillons[i][1] - y) ** 2;
            if (d < meilleur) { meilleur = d; valeur = altitudesFt[i]; }
        }
        return valeur;
    };
}

function positionSurRoute(profilPoints, repere) {
    const xy = profilPoints.map(p => repere.versXY(p.lat, p.lon));
    const fr = profilPoints.map((p, i) => Number.isFinite(p.frac) ? p.frac : i / (profilPoints.length - 1));
    return frac => {
        if (frac <= fr[0]) return { p: xy[0], i: 0 };
        for (let i = 1; i < xy.length; i++) {
            if (frac <= fr[i]) {
                const t = fr[i] > fr[i - 1] ? (frac - fr[i - 1]) / (fr[i] - fr[i - 1]) : 0;
                return { p: [xy[i - 1][0] + (xy[i][0] - xy[i - 1][0]) * t, xy[i - 1][1] + (xy[i][1] - xy[i - 1][1]) * t], i: i - 1 };
            }
        }
        return { p: xy[xy.length - 1], i: xy.length - 2 };
    };
}

function normaleSegment(profilPoints, repere, i) {
    const a = repere.versXY(profilPoints[i].lat, profilPoints[i].lon);
    const b = repere.versXY(profilPoints[i + 1].lat, profilPoints[i + 1].lon);
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
}

function couleurEspace(as, rdp) {
    const kind = _decodeType(as);
    const classe = _decodeIcaoClass(as);
    if (rdp) return { couleur: RDP_COLOR, classe };
    const style = styleEspaceControle(kind, classe) || AIRSPACE_STYLE.OTHER;
    return { couleur: style.color, classe };
}

function limiteAsfc(lim) {
    return !!(lim && lim.ref === 'ASFC');
}

function volumesEspaces(espaces, geos, repere, solAt, exag, profilPoints, altitudeFiltreFt, plafondFt, filtreNiveau) {
    const volumes = [];
    const retenus = [];
    let prepare;
    for (const as of espaces || []) {
        if (!espaceRetenuCoupe(as)) continue;
        const nom = String(as.name || as.designator || '').trim();
        const rdp = isRdpZone(nom);
        const brut = limitesEspaceFt(as, 0);
        if (!brut) continue;
        if (brut.bas > MAX_BASE_FT && !rdp) continue;
        const basAsfc = limiteAsfc(as.lowerLimit ?? as.lower);
        const hautAsfc = limiteAsfc(as.upperLimit ?? as.upper);
        const faces = [];
        let basMin = Infinity, hautMax = -Infinity;
        for (const anneau of anneauxEspace(as, repere)) {
            for (const g of geos) {
                const morceau = decouperConvexe(anneau, g.rectangle);
                if (morceau.length < 3) continue;
                const solMaxPiece = Math.max(...morceau.map(([x, y]) => solAt(x, y)));
                const haut = Math.min(brut.haut + (hautAsfc ? solMaxPiece : 0), plafondFt);
                const basFt = (x, y) => Math.max(brut.bas + (basAsfc ? solAt(x, y) : 0), solAt(x, y));
                const basMinPiece = Math.min(...morceau.map(([x, y]) => basFt(x, y)));
                if (haut <= basMinPiece) continue;
                const p = prisme(morceau, (x, y) => hauteurScene(Math.min(basFt(x, y), haut), exag), hauteurScene(haut, exag));
                faces.push(...p.faces);
                basMin = Math.min(basMin, basMinPiece);
                hautMax = Math.max(hautMax, haut);
            }
        }
        if (!faces.length) continue;
        if (prepare === undefined) prepare = preparerNiveauCroisiere(profilPoints, altitudeFiltreFt);
        if (!filtreNiveau(as, profilPoints, altitudeFiltreFt, prepare)) continue;
        const { couleur, classe } = couleurEspace(as, rdp);
        const limBas = as.lowerLimit ?? as.lower, limHaut = as.upperLimit ?? as.upper;
        const texte = [nom, classe, `${_limitTxt(limBas)}–${_limitTxt(limHaut)}`].filter(Boolean).join(' · ');
        volumes.push({ id: volumes.length, nom, classe, texte, bas: basMin, haut: hautMax, couleur, rdp, faces });
        retenus.push(as);
    }
    return { volumes, retenus };
}

function dallesNuages(nuages, profilPoints, repere, exag) {
    const samples = (nuages?.samples || []).filter(s => Number.isFinite(s?.frac)).sort((a, b) => a.frac - b.frac);
    if (!samples.length || profilPoints.length < 2) return [];
    const pos = positionSurRoute(profilPoints, repere);
    const dalles = [];
    samples.forEach((s, k) => {
        const baseFt = cloudBaseFt(s.levels);
        if (!Number.isFinite(baseFt)) return;
        const f0 = k === 0 ? Math.max(0, s.frac - (samples[1] ? (samples[1].frac - s.frac) / 2 : 0)) : (samples[k - 1].frac + s.frac) / 2;
        const f1 = k === samples.length - 1 ? Math.min(1, s.frac + (k > 0 ? (s.frac - samples[k - 1].frac) / 2 : 0)) : (s.frac + samples[k + 1].frac) / 2;
        if (!(f1 > f0)) return;
        const a = pos(f0), b = pos(f1);
        const na = normaleSegment(profilPoints, repere, a.i), nb = normaleSegment(profilPoints, repere, b.i);
        const quad = [
            [a.p[0] - na[0] * DEMI_LARGEUR_KM, a.p[1] - na[1] * DEMI_LARGEUR_KM],
            [b.p[0] - nb[0] * DEMI_LARGEUR_KM, b.p[1] - nb[1] * DEMI_LARGEUR_KM],
            [b.p[0] + nb[0] * DEMI_LARGEUR_KM, b.p[1] + nb[1] * DEMI_LARGEUR_KM],
            [a.p[0] + na[0] * DEMI_LARGEUR_KM, a.p[1] + na[1] * DEMI_LARGEUR_KM],
        ];
        const p = prisme(quad, hauteurScene(baseFt, exag), hauteurScene(baseFt + EPAISSEUR_DALLE_FT, exag));
        dalles.push({ baseFt, faces: p.faces });
    });
    return dalles;
}

function solProfil(profilPoints, frac) {
    return altitudeOnProfile(profilPoints.map((p, i) => [Number.isFinite(p.frac) ? p.frac : i / (profilPoints.length - 1), Number.isFinite(p.elevFt) ? p.elevFt : 0]), frac);
}

function longueurRouteKm(profilPoints, repere) {
    let km = 0;
    for (let i = 1; i < profilPoints.length; i++) {
        const a = repere.versXY(profilPoints[i - 1].lat, profilPoints[i - 1].lon), b = repere.versXY(profilPoints[i].lat, profilPoints[i].lon);
        km += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    return km;
}

function trajectoire(profilPoints, repere, legPts, exag, regFt, legalFt, solAt, noTerrain) {
    const axe = [], couleurs = [], aplombs = [];
    const xy = profilPoints.map(p => repere.versXY(p.lat, p.lon));
    const fr = profilPoints.map((p, i) => Number.isFinite(p.frac) ? p.frac : i / (profilPoints.length - 1));
    const sol = profilPoints.map(p => Number.isFinite(p.elevFt) ? p.elevFt : 0);
    const alt = fr.map(f => altitudeOnProfile(legPts, f));
    for (let i = 0; i < xy.length - 1; i++) {
        axe.push([[xy[i][0], xy[i][1], hauteurScene(alt[i], exag)], [xy[i + 1][0], xy[i + 1][1], hauteurScene(alt[i + 1], exag)]]);
        couleurs.push(clearanceColor(noTerrain ? NaN : Math.min(alt[i] - sol[i], alt[i + 1] - sol[i + 1]), regFt, legalFt));
    }
    const km = longueurRouteKm(profilPoints, repere);
    if (!noTerrain && km > 0 && profilPoints.length > 1) {
        const pasKm = pasAplombsNm(km / KM_PAR_NM) * KM_PAR_NM;
        const pos = positionSurRoute(profilPoints, repere);
        for (let d = pasKm; d < km - pasKm / 4; d += pasKm) {
            const f = d / km;
            const altFt = altitudeOnProfile(legPts, f);
            const { p } = pos(f);
            const solFt = solAt(p[0], p[1]);
            if (!Number.isFinite(altFt) || altFt <= solFt) continue;
            aplombs.push({
                frac: f,
                haut: [p[0], p[1], hauteurScene(altFt, exag)],
                bas: [p[0], p[1], hauteurScene(solFt, exag)],
                couleur: clearanceColor(altFt - solProfil(profilPoints, f), regFt, legalFt),
            });
        }
    }
    return { axe, couleurs, aplombs };
}

function murDuFond(sommets, azimut, plafondFt, plancherFt, exag) {
    if (!sommets.length) return null;
    const a = azimut * Math.PI / 180;
    const droite = [Math.cos(a), -Math.sin(a)], avant = [Math.sin(a), Math.cos(a)];
    let rMin = Infinity, rMax = -Infinity, fond = -Infinity;
    sommets.forEach(([x, y]) => {
        const r = x * droite[0] + y * droite[1], f = x * avant[0] + y * avant[1];
        if (r < rMin) rMin = r;
        if (r > rMax) rMax = r;
        if (f > fond) fond = f;
    });
    const point = (r, ft) => [droite[0] * r + avant[0] * fond, droite[1] * r + avant[1] * fond, hauteurScene(ft, exag)];
    const bas = Math.min(0, plancherFt);
    return {
        coins: [point(rMin, bas), point(rMax, bas), point(rMax, plafondFt), point(rMin, plafondFt)],
        graduations: graduationsFt(plafondFt, plancherFt).map(ft => ({ ft, a: point(rMin, ft), b: point(rMax, ft) })),
    };
}

export function construireCouloir({ profile, waypoints = null, legProfilePts = null, cruiseFt = 0, altitudeEspacesFt = null, espaces = [], nuages = null, altitudes = null, clearanceRegFt = 1000, clearanceLegalFt = 0, legSegs = null, plafondFt = null, depart = '', arrivee = '', noTerrain = false, filtreNiveau = espaceAuNiveauDeCroisiere }) {
    const profilPoints = pointsValides(profile?.points);
    const sansRelief = !!(noTerrain || profile?.noTerrain);
    const repere = repereDe(profilPoints.length ? profilPoints : [{ lat: 0, lon: 0 }, { lat: 0, lon: 0 }]);
    const branches = branchesCouloir(profilPoints, waypoints, repere);
    const plan = planEchantillons(branches, repere);
    const legPts = Array.isArray(legProfilePts) && legProfilePts.length ? legProfilePts : [[0, cruiseFt], [1, cruiseFt]];
    const solPlat = profilPoints.length > 1 ? interpolerSol(profilPoints, repere) : () => 0;
    const reliefPlat = !Array.isArray(altitudes) || altitudes.length !== plan.points.length;
    const altitudesFt = plan.points.map(([x, y], i) => {
        const v = reliefPlat ? null : altitudes[i];
        return Number.isFinite(v) ? v : solPlat(x, y);
    });
    const solAt = fonctionSol(plan.points, altitudesFt);
    const plafond = plafondCouloir({ plafondFt, profilPoints, cruiseFt, legPts: legProfilePts });
    const plancher = Math.min(0, ...altitudesFt);
    const xyDepart = profilPoints.length ? repere.versXY(profilPoints[0].lat, profilPoints[0].lon) : [0, 0];
    const xyArrivee = profilPoints.length ? repere.versXY(profilPoints[profilPoints.length - 1].lat, profilPoints[profilPoints.length - 1].lon) : [0, 0];
    const azimutVue = azimutLateral(xyDepart, xyArrivee);
    const exag = exagerationCouloir({ ...etenduesVue(plan.geos, azimutVue), hauteurFt: plafond - plancher });
    const altitudeFiltreFt = Number.isFinite(altitudeEspacesFt) && altitudeEspacesFt > 0 ? Math.max(altitudeEspacesFt, Number.isFinite(cruiseFt) ? cruiseFt : 0) : cruiseFt;

    const facettes = [];
    const sommets = [];
    plan.blocs.forEach(b => {
        if (b.type === 'grille') {
            const km = [];
            for (let k = 0; k < b.nx * b.ny; k++) km.push(hauteurScene(altitudesFt[b.debut + k], exag));
            const g = grilleRelief(b.nx, b.ny, b.coin, b.pasX, b.pasY, km);
            sommets.push(...g.sommets);
            g.facettes.forEach(f => facettes.push({ coins: f.coins, altMoyFt: f.altMoyFt / exag }));
        } else {
            const z = k => hauteurScene(altitudesFt[b.debut + k], exag);
            const centre = [plan.points[b.debut][0], plan.points[b.debut][1], z(0)];
            const anneau = [];
            for (let s = 0; s < SECTEURS_COUDE; s++) anneau.push([plan.points[b.debut + 1 + s][0], plan.points[b.debut + 1 + s][1], z(1 + s)]);
            sommets.push(centre, ...anneau);
            for (let s = 0; s < SECTEURS_COUDE; s++) {
                const a = anneau[s], c = anneau[(s + 1) % SECTEURS_COUDE];
                facettes.push({ coins: [centre, a, c], altMoyFt: (altitudesFt[b.debut] + altitudesFt[b.debut + 1 + s] + altitudesFt[b.debut + 1 + (s + 1) % SECTEURS_COUDE]) / 3 });
            }
        }
    });

    const { volumes, retenus } = volumesEspaces(espaces, plan.geos, repere, solAt, exag, profilPoints, altitudeFiltreFt, plafond, filtreNiveau);
    const dalles = dallesNuages(nuages, profilPoints, repere, exag).filter(d => d.baseFt < plafond);
    const traj = trajectoire(profilPoints, repere, legPts, exag, clearanceRegFt, clearanceLegalFt, solAt, sansRelief);
    const mur = murDuFond(sommets, azimutVue, plafond, plancher, exag);
    const extremites = [[depart, xyDepart], [arrivee, xyArrivee]]
        .map(([icao, p]) => ({ icao: String(icao || '').trim().toUpperCase(), p: [p[0], p[1], hauteurScene(solAt(p[0], p[1]), exag)] }))
        .filter(e => e.icao && profilPoints.length);

    let rayonScene = 0;
    plan.geos.forEach(g => g.rectangle.forEach(([x, y]) => { rayonScene = Math.max(rayonScene, Math.hypot(x, y)); }));

    return {
        repere,
        relief: { sommets, facettes },
        volumes,
        dalles,
        trajectoire: traj,
        reliefPlat,
        noTerrain: sansRelief,
        exag,
        rayonScene,
        plafondFt: plafond,
        azimutVue,
        mur,
        extremites,
        survol: { profilPoints, legPts: Array.isArray(legProfilePts) && legProfilePts.length ? legProfilePts : null, legSegs: Array.isArray(legSegs) && legSegs.length ? legSegs : null, cruiseFt: Number.isFinite(cruiseFt) ? cruiseFt : 0, regFt: clearanceRegFt, legalFt: clearanceLegalFt, espaces: retenus, noTerrain: sansRelief },
    };
}

function solSurProfil(points, frac) {
    let meilleur = points[0], ecart = Infinity;
    for (const p of points) {
        const d = Math.abs(p.frac - frac);
        if (d < ecart) { ecart = d; meilleur = p; }
    }
    return meilleur && Number.isFinite(meilleur.elevFt) ? meilleur.elevFt : 0;
}

function altitudeVolSurvol(survol, frac) {
    const { legPts, legSegs, cruiseFt } = survol;
    const v = legPts ? altitudeOnProfile(legPts, frac) : null;
    if (Number.isFinite(v)) return v;
    if (legSegs) {
        const s = legSegs.find(g => frac >= g.f0 && frac <= g.f1);
        return (s || legSegs[legSegs.length - 1]).altFt;
    }
    return cruiseFt;
}

export function pointProche(scene, frac) {
    const { profilPoints, espaces } = scene.survol;
    const altFt = altitudeVolSurvol(scene.survol, frac);
    const solFt = solSurProfil(profilPoints, frac);
    const lat = altitudeOnProfile(profilPoints.map((p, i) => [Number.isFinite(p.frac) ? p.frac : i / (profilPoints.length - 1), p.lat]), frac);
    const lon = altitudeOnProfile(profilPoints.map((p, i) => [Number.isFinite(p.frac) ? p.frac : i / (profilPoints.length - 1), p.lon]), frac);
    const zones = [];
    for (const as of espaces) {
        const lim = limitesEspaceFt(as, solFt);
        if (!lim || altFt < lim.bas || altFt > lim.haut) continue;
        const rayonKm = typeof as.radius?.value === 'number' ? as.radius.value : 5;
        if (!pointInAirspace(lat, lon, as.geometry, rayonKm)) continue;
        const nom = String(as.name || as.designator || '').trim();
        if (nom && !zones.includes(nom)) zones.push(nom);
    }
    return { frac, solFt, altFt, margeFt: scene.survol.noTerrain ? NaN : altFt - solFt, noTerrain: !!scene.survol.noTerrain, zones };
}

export function assemblerDonneesCoupe(etat) {
    const profile = etat?.profile;
    if (!profile?.points?.length) return null;
    return {
        profile,
        waypoints: etat.waypoints || null,
        legProfilePts: Array.isArray(etat.legProfilePts) && etat.legProfilePts.length ? etat.legProfilePts : null,
        legSegs: Array.isArray(etat.legSegs) && etat.legSegs.length ? etat.legSegs : null,
        cruiseFt: Number.isFinite(etat.cruiseFt) ? etat.cruiseFt : 0,
        altitudeEspacesFt: Number.isFinite(etat.altitudeEspacesFt) && etat.altitudeEspacesFt > 0 ? etat.altitudeEspacesFt : null,
        noTerrain: !!(etat.noTerrain || profile.noTerrain),
        nuages: etat.nuages || null,
        clearanceRegFt: etat.clearanceRegFt,
        clearanceLegalFt: etat.clearanceLegalFt,
        plafondFt: Number.isFinite(etat.plafondFt) && etat.plafondFt > 0 ? etat.plafondFt : null,
        depart: typeof etat.depart === 'string' ? etat.depart : '',
        arrivee: typeof etat.arrivee === 'string' ? etat.arrivee : '',
    };
}

export function pointsEchantillonCoupe(profile, waypoints = null) {
    const pts = pointsValides(profile?.points);
    if (!pts.length) return [];
    const repere = repereDe(pts);
    return pointsEchantillonCouloir(branchesCouloir(pts, waypoints, repere), repere);
}
