import { repereLocal, hauteurScene } from './scene-3d-commun.js';
import { isRdpZone } from './airspace-profile.js';
import { cloudBaseFt } from './cloud-section.js';
import { altitudeOnProfile, clearanceColor, chartTopFt, chartStepFt } from './route-elevation.js';
import { AIRSPACE_STYLE, RDP_COLOR, _decodeType, styleEspaceControle } from './espaces-decodage.js';

export const EXAGERATION_MIN = 5;
export const EXAGERATION_MAX = 60;
export const RAPPORT_RIDEAU = 0.2;
export const DECALAGE_TROIS_QUARTS = 30;
export const EPAISSEUR_NUAGE_FT = 400;

const MARGE_SOL = 0.08;
const LONGUEUR_GRADUATION = 0.03;
const GRADUATION_MIN_KM = 0.5;

export function azimutLateral(debut, fin) {
    const dx = (fin?.[0] ?? 0) - (debut?.[0] ?? 0), dy = (fin?.[1] ?? 0) - (debut?.[1] ?? 0);
    const cap = Math.hypot(dx, dy) < 1e-9 ? 90 : Math.atan2(dx, dy) * 180 / Math.PI;
    return (((cap - 90) % 360) + 360) % 360;
}

export function plafondCoupe({ plafondFt = null, profilPoints = [], cruiseFt = 0, legPts = null } = {}) {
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

export function exagerationCoupe({ etendueKm, hauteurFt } = {}) {
    if (!(etendueKm > 0) || !(hauteurFt > 0)) return EXAGERATION_MIN;
    const brut = RAPPORT_RIDEAU * etendueKm / hauteurScene(hauteurFt, 1);
    return Math.round(Math.max(EXAGERATION_MIN, Math.min(EXAGERATION_MAX, brut)));
}

function pointsValides(points) {
    return (points || []).filter(p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon));
}

function construireChemin(profilPoints, repere) {
    const n = profilPoints.length;
    return {
        xy: profilPoints.map(p => repere.versXY(p.lat, p.lon)),
        fr: profilPoints.map((p, i) => (Number.isFinite(p.frac) ? p.frac : (n > 1 ? i / (n - 1) : 0))),
        sol: profilPoints.map(p => (Number.isFinite(p.elevFt) ? p.elevFt : 0)),
    };
}

export function positionSurChemin(chemin, frac) {
    const { xy, fr, sol } = chemin;
    if (!xy.length) return { p: [0, 0], sol: 0 };
    if (frac <= fr[0]) return { p: xy[0], sol: sol[0] };
    for (let i = 1; i < xy.length; i++) {
        if (frac <= fr[i]) {
            const t = fr[i] > fr[i - 1] ? (frac - fr[i - 1]) / (fr[i] - fr[i - 1]) : 1;
            return {
                p: [xy[i - 1][0] + (xy[i][0] - xy[i - 1][0]) * t, xy[i - 1][1] + (xy[i][1] - xy[i - 1][1]) * t],
                sol: sol[i - 1] + (sol[i] - sol[i - 1]) * t,
            };
        }
    }
    return { p: xy[xy.length - 1], sol: sol[sol.length - 1] };
}

function sousChemin(chemin, fa, fb) {
    const pts = [positionSurChemin(chemin, fa)];
    chemin.fr.forEach((f, i) => {
        if (f > fa && f < fb) pts.push({ p: chemin.xy[i], sol: chemin.sol[i] });
    });
    pts.push(positionSurChemin(chemin, fb));
    return pts;
}

export function bandeSurRideau(chemin, fa, fb, basFt, hautFt, exag) {
    const faces = [], bas = [], haut = [], cotes = [];
    if (!(fb > fa) || !(hautFt > basFt)) return { faces, bas, haut, cotes };
    const z = ft => hauteurScene(ft, exag);
    const pts = sousChemin(chemin, fa, fb);
    const zh = z(hautFt);
    let precedente = null;
    for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const ba = Math.max(basFt, a.sol), bb = Math.max(basFt, b.sol);
        if (hautFt <= ba && hautFt <= bb) {
            if (precedente) cotes.push([precedente.bas, precedente.haut]);
            precedente = null;
            continue;
        }
        const pa = [a.p[0], a.p[1], z(Math.min(ba, hautFt))], pb = [b.p[0], b.p[1], z(Math.min(bb, hautFt))];
        const ha = [a.p[0], a.p[1], zh], hb = [b.p[0], b.p[1], zh];
        if (!precedente) cotes.push([pa, ha]);
        faces.push([pa, pb, hb, ha]);
        bas.push([pa, pb]);
        haut.push([ha, hb]);
        precedente = { bas: pb, haut: hb };
    }
    if (precedente) cotes.push([precedente.bas, precedente.haut]);
    return { faces, bas, haut, cotes };
}

function couleurZone(nom, seg, rdp) {
    if (rdp) return RDP_COLOR;
    const style = styleEspaceControle(_decodeType({ name: seg?.zone || nom }), seg?.cls || '') || AIRSPACE_STYLE.OTHER;
    return style.color;
}

function altTxt(ft) {
    return ft <= 0 ? 'SFC' : `${Math.round(ft)} ft`;
}

function segValide(s) {
    return s && [s.fa, s.fb, s.lo, s.up].every(Number.isFinite) && s.fb > s.fa;
}

function panneauxEspaces(groupes, chemin, exag, plafondFt) {
    const volumes = [];
    (Array.isArray(groupes) ? groupes : []).forEach(g => {
        const nom = String(g?.name || '').trim();
        const segs = (Array.isArray(g?.segs) ? g.segs : []).filter(segValide);
        const rdp = isRdpZone(nom) || segs.some(s => isRdpZone(s.zone));
        const faces = [], aretes = [];
        let large = null, basMin = Infinity, hautMax = -Infinity;
        segs.forEach(s => {
            const haut = Math.min(s.up, plafondFt);
            const b = bandeSurRideau(chemin, s.fa, s.fb, s.lo, haut, exag);
            if (!b.faces.length) return;
            faces.push(...b.faces);
            b.bas.forEach(points => aretes.push({ points, pointille: false }));
            b.haut.forEach(points => aretes.push({ points, pointille: s.up > plafondFt }));
            b.cotes.forEach(points => aretes.push({ points, pointille: false }));
            basMin = Math.min(basMin, s.lo);
            hautMax = Math.max(hautMax, haut);
            if (!large || s.fb - s.fa > large.s.fb - large.s.fa) large = { s, haut };
        });
        if (!faces.length) return;
        const mil = positionSurChemin(chemin, (large.s.fa + large.s.fb) / 2);
        const bas = Math.max(large.s.lo, mil.sol);
        const loTxt = Number.isFinite(g.lo) ? g.lo : basMin, upTxt = Number.isFinite(g.up) ? g.up : hautMax;
        volumes.push({
            id: volumes.length,
            nom,
            texte: [nom, `${altTxt(loTxt)}–${altTxt(upTxt)}`].filter(Boolean).join(' · '),
            couleur: couleurZone(nom, large.s, rdp),
            rdp,
            bas: basMin,
            haut: hautMax,
            faces,
            aretes,
            centre: [mil.p[0], mil.p[1], hauteurScene((Math.min(bas, large.haut) + large.haut) / 2, exag)],
        });
    });
    return volumes;
}

function bandesNuages(nuages, chemin, exag, plafondFt) {
    const samples = (nuages?.samples || []).filter(s => Number.isFinite(s?.frac)).sort((a, b) => a.frac - b.frac);
    const bandes = [];
    samples.forEach((s, k) => {
        const baseFt = cloudBaseFt(s.levels);
        if (!Number.isFinite(baseFt) || baseFt >= plafondFt) return;
        const f0 = k === 0 ? 0 : (samples[k - 1].frac + s.frac) / 2;
        const f1 = k === samples.length - 1 ? 1 : (s.frac + samples[k + 1].frac) / 2;
        const b = bandeSurRideau(chemin, f0, f1, baseFt, Math.min(baseFt + EPAISSEUR_NUAGE_FT, plafondFt), exag);
        if (b.faces.length) bandes.push({ baseFt, f0, f1, faces: b.faces });
    });
    return bandes;
}

function trajectoire(chemin, legPts, exag, regFt, legalFt, noTerrain) {
    const axe = [], couleurs = [];
    const alt = chemin.fr.map(f => altitudeOnProfile(legPts, f));
    for (let i = 0; i < chemin.xy.length - 1; i++) {
        const a = chemin.xy[i], b = chemin.xy[i + 1];
        axe.push([[a[0], a[1], hauteurScene(alt[i], exag)], [b[0], b[1], hauteurScene(alt[i + 1], exag)]]);
        couleurs.push(clearanceColor(noTerrain ? NaN : Math.min(alt[i] - chemin.sol[i], alt[i + 1] - chemin.sol[i + 1]), regFt, legalFt));
    }
    return { axe, couleurs };
}

function axesVue(azimut) {
    const a = azimut * Math.PI / 180;
    return { droite: [Math.cos(a), -Math.sin(a)], avant: [Math.sin(a), Math.cos(a)] };
}

function planSol(chemin, azimut, zBase) {
    const { droite, avant } = axesVue(azimut);
    let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
    chemin.xy.forEach(([x, y]) => {
        const u = x * droite[0] + y * droite[1], w = x * avant[0] + y * avant[1];
        u0 = Math.min(u0, u); u1 = Math.max(u1, u);
        w0 = Math.min(w0, w); w1 = Math.max(w1, w);
    });
    if (!Number.isFinite(u0)) return { coins: [], etendueKm: 0 };
    const etendueKm = Math.hypot(u1 - u0, w1 - w0);
    const m = Math.max(GRADUATION_MIN_KM, etendueKm * MARGE_SOL);
    const point = (u, w) => [droite[0] * u + avant[0] * w, droite[1] * u + avant[1] * w, zBase];
    return { coins: [point(u0 - m, w0 - m), point(u1 + m, w0 - m), point(u1 + m, w1 + m), point(u0 - m, w1 + m)], etendueKm };
}

function echelleDepart(chemin, plafondFt, plancherFt, exag, etendueKm) {
    if (!chemin.xy.length) return null;
    const p0 = chemin.xy[0];
    let u = [-1, 0];
    for (let i = 1; i < chemin.xy.length; i++) {
        const dx = chemin.xy[i][0] - p0[0], dy = chemin.xy[i][1] - p0[1];
        const l = Math.hypot(dx, dy);
        if (l > 1e-6) { u = [dx / l, dy / l]; break; }
    }
    const longueur = Math.max(GRADUATION_MIN_KM, etendueKm * LONGUEUR_GRADUATION);
    const bout = [p0[0] - u[0] * longueur, p0[1] - u[1] * longueur];
    const z = ft => hauteurScene(ft, exag);
    return {
        mat: [[p0[0], p0[1], z(Math.min(0, plancherFt))], [p0[0], p0[1], z(plafondFt)]],
        graduations: graduationsFt(plafondFt, plancherFt).map(ft => ({ ft, a: [bout[0], bout[1], z(ft)], b: [p0[0], p0[1], z(ft)] })),
    };
}

function pointsDeRoute(chemin, repere, waypoints, depart, arrivee, zBase) {
    if (!chemin.xy.length) return [];
    const code = v => String(v || '').trim().toUpperCase();
    const liste = [];
    const ajouter = (texte, xy) => { if (texte) liste.push({ texte, p: [xy[0], xy[1], zBase] }); };
    ajouter(code(depart), chemin.xy[0]);
    if (Array.isArray(waypoints) && waypoints.length > 2) {
        waypoints.slice(1, -1).forEach(w => {
            if (Number.isFinite(w?.lat) && Number.isFinite(w?.lon)) ajouter(String(w.name || w.icao || '').trim(), repere.versXY(w.lat, w.lon));
        });
    }
    ajouter(code(arrivee), chemin.xy[chemin.xy.length - 1]);
    return liste;
}

export function construireCoupe({ profile, waypoints = null, legProfilePts = null, legSegs = null, cruiseFt = 0, zones = null, nuages = null, clearanceRegFt = 1000, clearanceLegalFt = 0, plafondFt = null, depart = '', arrivee = '', noTerrain = false } = {}) {
    const profilPoints = pointsValides(profile?.points);
    const sansRelief = !!(noTerrain || profile?.noTerrain);
    const a = profilPoints[0], b = profilPoints[profilPoints.length - 1];
    const repere = a ? repereLocal((a.lat + b.lat) / 2, (a.lon + b.lon) / 2) : repereLocal(0, 0);
    const chemin = construireChemin(profilPoints, repere);
    const legPts = Array.isArray(legProfilePts) && legProfilePts.length ? legProfilePts : [[0, cruiseFt], [1, cruiseFt]];
    const plafond = plafondCoupe({ plafondFt, profilPoints, cruiseFt, legPts: legProfilePts });
    const plancher = Math.min(0, ...chemin.sol);
    const azimutRoute = azimutLateral(chemin.xy[0], chemin.xy[chemin.xy.length - 1]);
    const sol0 = planSol(chemin, azimutRoute, 0);
    const exag = exagerationCoupe({ etendueKm: sol0.etendueKm, hauteurFt: plafond - plancher });
    const z = ft => hauteurScene(ft, exag);
    const zBase = z(plancher);
    const sol = { coins: sol0.coins.map(([x, y]) => [x, y, zBase]), ombre: [] };

    const facettes = [], sommets = [];
    for (let i = 0; i < chemin.xy.length - 1; i++) {
        const p = chemin.xy[i], q = chemin.xy[i + 1];
        const coins = [[p[0], p[1], zBase], [q[0], q[1], zBase], [q[0], q[1], z(chemin.sol[i + 1])], [p[0], p[1], z(chemin.sol[i])]];
        facettes.push({ coins, altMoyFt: (chemin.sol[i] + chemin.sol[i + 1]) / 2, frac: (chemin.fr[i] + chemin.fr[i + 1]) / 2 });
        sommets.push(...coins);
        sol.ombre.push([coins[0], coins[1]]);
    }

    const cadre = [...sol.coins, ...chemin.xy.map(([x, y]) => [x, y, z(plafond)])];
    let rayonScene = 0;
    sol.coins.forEach(([x, y]) => { rayonScene = Math.max(rayonScene, Math.hypot(x, y)); });

    return {
        repere,
        relief: { sommets, facettes },
        reliefPlat: false,
        noTerrain: sansRelief,
        volumes: panneauxEspaces(zones, chemin, exag, plafond),
        dalles: bandesNuages(nuages, chemin, exag, plafond),
        trajectoire: trajectoire(chemin, legPts, exag, clearanceRegFt, clearanceLegalFt, sansRelief),
        sol,
        echelle: echelleDepart(chemin, plafond, plancher, exag, sol0.etendueKm),
        pointsRoute: pointsDeRoute(chemin, repere, waypoints, depart, arrivee, zBase),
        cadre,
        exag,
        rayonScene,
        plafondFt: plafond,
        azimutVue: (azimutRoute + DECALAGE_TROIS_QUARTS) % 360,
        survol: {
            profilPoints,
            legPts: Array.isArray(legProfilePts) && legProfilePts.length ? legProfilePts : null,
            legSegs: Array.isArray(legSegs) && legSegs.length ? legSegs : null,
            cruiseFt: Number.isFinite(cruiseFt) ? cruiseFt : 0,
            regFt: clearanceRegFt,
            legalFt: clearanceLegalFt,
            groupes: Array.isArray(zones) ? zones : [],
            noTerrain: sansRelief,
        },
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

export function zonesAuPoint(groupes, frac, altFt) {
    const noms = [];
    (groupes || []).forEach(g => {
        const nom = String(g?.name || '').trim();
        if (!nom || noms.includes(nom)) return;
        if ((g.segs || []).some(s => segValide(s) && frac >= s.fa && frac <= s.fb && altFt >= s.lo && altFt <= s.up)) noms.push(nom);
    });
    return noms;
}

export function pointProche(scene, frac) {
    const { profilPoints, groupes } = scene.survol;
    const altFt = altitudeVolSurvol(scene.survol, frac);
    const solFt = solSurProfil(profilPoints, frac);
    return {
        frac,
        solFt,
        altFt,
        margeFt: scene.survol.noTerrain ? NaN : altFt - solFt,
        noTerrain: !!scene.survol.noTerrain,
        zones: zonesAuPoint(groupes, frac, altFt),
    };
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
        zones: Array.isArray(etat.zones) ? etat.zones : [],
        noTerrain: !!(etat.noTerrain || profile.noTerrain),
        nuages: etat.nuages || null,
        clearanceRegFt: etat.clearanceRegFt,
        clearanceLegalFt: etat.clearanceLegalFt,
        plafondFt: Number.isFinite(etat.plafondFt) && etat.plafondFt > 0 ? etat.plafondFt : null,
        depart: typeof etat.depart === 'string' ? etat.depart : '',
        arrivee: typeof etat.arrivee === 'string' ? etat.arrivee : '',
    };
}
