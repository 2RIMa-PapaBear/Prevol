import { repereLocal, hauteurScene, LIGNE_TEXTE_PX } from './scene-3d-commun.js';
import { isRdpZone, texteLimite } from './airspace-profile.js';
import { cloudBaseFt, cloudBaseColor, texteBaseNuage, indexerNuages, groupesCb } from './cloud-section.js';
import { dispositionNuages, CheminEnregistre, rognerPolygone, COULEUR_CB, SOMMET_CB_MIN_FT } from './nuages-formes.js';
import { altitudeOnProfile, clearanceColor, chartTopFt, chartStepFt, profileLengthKm, fracSurProfil } from './route-elevation.js';
import { AIRSPACE_STYLE, RDP_COLOR, _decodeType, styleEspaceControle } from './espaces-decodage.js';
import { couleurMarge, margeSurvol, margesTroncons } from './marge-nuit.js';
import { I18N, state } from './core.js';

export const EXAGERATION_MIN = 5;
export const EXAGERATION_MAX = 60;
export const RAPPORT_RIDEAU = 0.2;
export const DECALAGE_TROIS_QUARTS = 30;
export const GRAPHIQUE_NUAGES = { largeur: 900, hauteur: 300 };
export const RAPPORT_PROFONDEUR = 0.06;
export const PROFONDEUR_MIN_KM = 1;
export const PROFONDEUR_MAX_KM = 15;
export const ONGLET_MAX = 2;
export const ECART_TEXTE_PX = 4;
export const RECUL_NUAGE = 0.4;
export const RECUL_GRILLE = 0.45;
export const MARGE_DECOUPE_NUAGE = 12;

const MARGE_SOL = 0.08;
const GRADUATION_MIN_KM = 0.5;
const KM_PAR_NM = 1.852;
const ECART_GRADUATION_PX = 6;
const ECART_ZONE_PX = 3;
const ECART_ALTITUDE_PX = 5;
const ECART_NUAGE_PX = 2;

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

export function profondeurCoupe(longueurKm) {
    if (!(longueurKm > 0)) return PROFONDEUR_MIN_KM;
    return Math.max(PROFONDEUR_MIN_KM, Math.min(PROFONDEUR_MAX_KM, longueurKm * RAPPORT_PROFONDEUR));
}

export function directionsChemin(xy) {
    const dirs = [];
    for (let i = 0; i < xy.length - 1; i++) {
        const dx = xy[i + 1][0] - xy[i][0], dy = xy[i + 1][1] - xy[i][1];
        const l = Math.hypot(dx, dy);
        dirs.push(l > 1e-9 ? [dx / l, dy / l] : null);
    }
    for (let i = 1; i < dirs.length; i++) if (!dirs[i]) dirs[i] = dirs[i - 1];
    for (let i = dirs.length - 2; i >= 0; i--) if (!dirs[i]) dirs[i] = dirs[i + 1];
    return dirs.map(d => d || [1, 0]);
}

const gauche = u => [-u[1], u[0]];
const droite = u => [u[1], -u[0]];

export function decalerChemin(xy, distance) {
    if (xy.length < 2) return xy.map(p => [p[0], p[1]]);
    const dirs = directionsChemin(xy);
    return xy.map((p, i) => {
        const na = gauche(dirs[Math.max(0, i - 1)]), nb = gauche(dirs[Math.min(dirs.length - 1, i)]);
        let m = [na[0] + nb[0], na[1] + nb[1]];
        const lm = Math.hypot(m[0], m[1]);
        m = lm < 1e-9 ? na : [m[0] / lm, m[1] / lm];
        const cos = m[0] * na[0] + m[1] * na[1];
        const l = Math.min(distance * ONGLET_MAX, distance / Math.max(cos, 1e-9));
        return [p[0] + m[0] * l, p[1] + m[1] * l];
    });
}

function pointsValides(points) {
    return (points || []).filter(p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon));
}

function construireChemin(profilPoints, repere) {
    const n = profilPoints.length;
    const xy = profilPoints.map(p => repere.versXY(p.lat, p.lon));
    const cum = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
    const longueurKm = cum[n - 1] || 0;
    const profondeurKm = profondeurCoupe(longueurKm);
    return {
        xy,
        fr: profilPoints.map((p, i) => (Number.isFinite(p.frac) ? p.frac : (n > 1 ? i / (n - 1) : 0))),
        sol: profilPoints.map(p => (Number.isFinite(p.elevFt) ? p.elevFt : 0)),
        cum,
        dirs: directionsChemin(xy),
        arriere: decalerChemin(xy, profondeurKm),
        longueurKm,
        profondeurKm,
    };
}

function segmentA(chemin, frac) {
    const { fr } = chemin;
    for (let i = 0; i < fr.length - 1; i++) if (frac <= fr[i + 1]) return i;
    return Math.max(0, fr.length - 2);
}

export function positionSurChemin(chemin, frac) {
    const { xy, fr, sol } = chemin;
    const arr = chemin.arriere || xy;
    if (!xy.length) return { p: [0, 0], q: [0, 0], sol: 0, km: 0 };
    const cum = chemin.cum || xy.map(() => 0);
    if (frac <= fr[0]) return { p: xy[0], q: arr[0], sol: sol[0], km: cum[0] };
    for (let i = 1; i < xy.length; i++) {
        if (frac <= fr[i]) {
            const t = fr[i] > fr[i - 1] ? (frac - fr[i - 1]) / (fr[i] - fr[i - 1]) : 1;
            const lerp = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            return { p: lerp(xy[i - 1], xy[i]), q: lerp(arr[i - 1], arr[i]), sol: sol[i - 1] + (sol[i] - sol[i - 1]) * t, km: cum[i - 1] + (cum[i] - cum[i - 1]) * t };
        }
    }
    const n = xy.length - 1;
    return { p: xy[n], q: arr[n], sol: sol[n], km: cum[n] };
}

function sousChemin(chemin, fa, fb) {
    const pts = [positionSurChemin(chemin, fa)];
    chemin.fr.forEach((f, i) => {
        if (f > fa && f < fb) pts.push({ p: chemin.xy[i], q: (chemin.arriere || chemin.xy)[i], sol: chemin.sol[i] });
    });
    pts.push(positionSurChemin(chemin, fb));
    return pts;
}

export function bandeSurRideau(chemin, fa, fb, basFt, hautFt, exag, cote = 'p') {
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
        const xa = a[cote], xb = b[cote];
        const pa = [xa[0], xa[1], z(Math.min(ba, hautFt))], pb = [xb[0], xb[1], z(Math.min(bb, hautFt))];
        const ha = [xa[0], xa[1], zh], hb = [xb[0], xb[1], zh];
        if (!precedente) cotes.push([pa, ha]);
        faces.push([pa, pb, hb, ha]);
        bas.push([pa, pb]);
        haut.push([ha, hb]);
        precedente = { bas: pb, haut: hb };
    }
    if (precedente) cotes.push([precedente.bas, precedente.haut]);
    return { faces, bas, haut, cotes };
}

export function dalleSurCoupe(chemin, fa, fb, basFt, hautFt, exag) {
    const avant = bandeSurRideau(chemin, fa, fb, basFt, hautFt, exag, 'p');
    const arriere = bandeSurRideau(chemin, fa, fb, basFt, hautFt, exag, 'q');
    const faces = [...avant.faces, ...arriere.faces];
    const liaisons = [];
    avant.faces.forEach((f, i) => {
        const g = arriere.faces[i];
        faces.push([f[3], f[2], g[2], g[3]], [f[0], f[1], g[1], g[0]]);
    });
    avant.cotes.forEach((c, i) => {
        const d = arriere.cotes[i];
        faces.push([c[0], c[1], d[1], d[0]]);
        liaisons.push([c[0], d[0]], [c[1], d[1]]);
    });
    return { faces, avant, arriere, liaisons };
}

function couleurZone(nom, seg, rdp) {
    if (rdp) return RDP_COLOR;
    const style = styleEspaceControle(_decodeType({ name: seg?.zone || nom }), seg?.cls || '') || AIRSPACE_STYLE.OTHER;
    return style.color;
}

function segValide(s) {
    return s && [s.fa, s.fb, s.lo, s.up].every(Number.isFinite) && s.fb > s.fa;
}

function plageValide(r) {
    return Array.isArray(r) && Number.isFinite(r[0]) && Number.isFinite(r[1]) && r[1] > r[0];
}

export function repereTexte(chemin, frac, coude = false) {
    const pos = positionSurChemin(chemin, frac);
    const dirs = chemin.dirs || directionsChemin(chemin.xy);
    let axe = dirs[segmentA(chemin, frac)] || [1, 0];
    if (coude) {
        const a = dirs[segmentA(chemin, frac - 1e-6)] || axe, b = dirs[segmentA(chemin, frac + 1e-6)] || axe;
        const s = [a[0] + b[0], a[1] + b[1]], l = Math.hypot(s[0], s[1]);
        if (l > 1e-9) axe = [s[0] / l, s[1] / l];
    }
    return { p: pos.p, sol: pos.sol, km: pos.km, axe, normale: droite(axe) };
}

function texteSurCoupe(chemin, exag, frac, ft, champs, coude = false) {
    const r = repereTexte(chemin, frac, coude);
    return { ancre: [r.p[0], r.p[1], hauteurScene(ft, exag)], axe: r.axe, normale: r.normale, aligne: 'center', vertical: 'milieu', decalage: [0, 0], ...champs };
}

function solMaxSur(chemin, fa, fb) {
    return Math.max(...sousChemin(chemin, fa, fb).map(p => p.sol));
}

function panneauxEspaces(groupes, chemin, exag, plafondFt) {
    const volumes = [], textes = [];
    (Array.isArray(groupes) ? groupes : []).forEach(g => {
        const nom = String(g?.name || '').trim();
        const segs = (Array.isArray(g?.segs) ? g.segs : []).filter(segValide).sort((a, b) => a.fa - b.fa);
        const lo = Number.isFinite(g?.lo) ? g.lo : Math.min(...segs.map(s => s.lo));
        const up = Number.isFinite(g?.up) ? g.up : Math.max(...segs.map(s => s.up));
        const ranges = (Array.isArray(g?.ranges) ? g.ranges : []).filter(plageValide);
        if (!Number.isFinite(lo) || !Number.isFinite(up) || lo >= plafondFt || up <= lo) return;
        const rdp = isRdpZone(nom) || segs.some(s => isRdpZone(s.zone));
        const haut = Math.min(up, plafondFt);
        const ecrete = up > plafondFt;
        const id = volumes.length;
        const faces = [], aretes = [], textesZone = [];
        ranges.forEach(([fa, fb]) => {
            const d = dalleSurCoupe(chemin, fa, fb, lo, haut, exag);
            if (!d.faces.length) return;
            faces.push(...d.faces);
            [[d.avant, false], [d.arriere, true]].forEach(([b, arriere]) => {
                b.bas.forEach(points => aretes.push({ points, pointille: false, arriere }));
                b.haut.forEach(points => aretes.push({ points, pointille: ecrete, arriere }));
                b.cotes.forEach(points => aretes.push({ points, pointille: false, arriere }));
            });
            d.liaisons.forEach(points => aretes.push({ points, pointille: false, arriere: true }));
            for (let i = 1; i < segs.length; i++) {
                const sx = (segs[i - 1].fb + segs[i].fa) / 2;
                if (sx <= fa || sx >= fb) continue;
                const pos = positionSurChemin(chemin, sx);
                const bas = Math.max(lo, pos.sol);
                if (bas >= haut) continue;
                aretes.push({ points: [[pos.p[0], pos.p[1], hauteurScene(bas, exag)], [pos.p[0], pos.p[1], hauteurScene(haut, exag)]], pointille: true, arriere: false, secteur: true });
            }
            const mil = (fa + fb) / 2;
            const largeurKm = positionSurChemin(chemin, fb).km - positionSurChemin(chemin, fa).km;
            const dispoKm = hauteurScene(haut, exag) - hauteurScene(Math.max(lo, solMaxSur(chemin, fa, fb)), exag);
            if (dispoKm <= 0) return;
            const cadreKm = { gauche: largeurKm / 2, droite: largeurKm / 2, haut: 0, bas: dispoKm };
            textesZone.push(texteSurCoupe(chemin, exag, mil, haut, { texte: nom, style: 'zone', id, vertical: 'haut', decalage: [0, ECART_ZONE_PX], cadreKm }));
            textesZone.push(texteSurCoupe(chemin, exag, mil, haut, { texte: `${texteLimite(lo)} – ${texteLimite(up)}`, style: 'limites', id, vertical: 'haut', decalage: [0, ECART_ZONE_PX + LIGNE_TEXTE_PX], cadreKm }));
        });
        if (!faces.length) return;
        volumes.push({
            id,
            nom,
            couleur: couleurZone(nom, segs[0], rdp),
            rdp,
            bas: lo,
            haut,
            faces,
            aretes,
        });
        if (nom) textes.push(...textesZone);
    });
    return { volumes, textes };
}

function textesNuages(nuages, chemin, exag, plafondFt) {
    const samples = (nuages?.samples || []).filter(s => Number.isFinite(s?.frac)).sort((a, b) => a.frac - b.frac);
    const textes = [];
    samples.forEach((s, k) => {
        const baseFt = cloudBaseFt(s.levels);
        if (!Number.isFinite(baseFt) || baseFt >= plafondFt) return;
        const f0 = k === 0 ? 0 : (samples[k - 1].frac + s.frac) / 2;
        const f1 = k === samples.length - 1 ? 1 : (s.frac + samples[k + 1].frac) / 2;
        const pos = positionSurChemin(chemin, s.frac);
        if (baseFt <= pos.sol) return;
        const cadreKm = { gauche: pos.km - positionSurChemin(chemin, f0).km, droite: positionSurChemin(chemin, f1).km - pos.km };
        textes.push(texteSurCoupe(chemin, exag, s.frac, baseFt, { texte: `${texteBaseNuage(baseFt)} ft`, style: 'nuage', couleur: cloudBaseColor(baseFt), vertical: 'haut', decalage: [0, ECART_NUAGE_PX], cadreKm }));
    });
    return textes;
}

export function pointGraphiqueSurCoupe([u, v], chemin, exag, plafondFt, plancherFt = 0, i = segmentA(chemin, u / GRAPHIQUE_NUAGES.largeur)) {
    const { largeur: W, hauteur: H } = GRAPHIQUE_NUAGES;
    const z = hauteurScene(plafondFt - (plafondFt - plancherFt) * v / H, exag);
    const a = chemin.xy[i], b = chemin.xy[i + 1];
    if (!a) return [0, 0, z];
    const f0 = chemin.fr[i], f1 = chemin.fr[i + 1];
    if (!b || !(f1 > f0)) return [a[0], a[1], z];
    const t = (u / W - f0) / (f1 - f0);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z];
}

export function pointRecul(chemin, i, part) {
    const arr = chemin.arriere || chemin.xy;
    const a = chemin.xy[i], b = chemin.xy[i + 1] || a, c = arr[i], d = arr[i + 1] || c;
    const fx = (a[0] + b[0]) / 2, fy = (a[1] + b[1]) / 2;
    return [fx + ((c[0] + d[0]) / 2 - fx) * part, fy + ((c[1] + d[1]) / 2 - fy) * part, 0];
}

function boitesU(chemins) {
    return chemins.flatMap(c => (c?.sous || []).map(poly => ({
        poly,
        u0: Math.min(...poly.map(q => q[0])),
        u1: Math.max(...poly.map(q => q[0])),
    })));
}

export function etirementNuages(chemin, exag, plafondFt, plancherFt = 0) {
    const { largeur: W, hauteur: H } = GRAPHIQUE_NUAGES;
    const xy = chemin?.xy || [];
    let longueurKm = 0;
    for (let i = 1; i < xy.length; i++) longueurKm += Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]);
    const hauteurKm = hauteurScene(plafondFt - plancherFt, exag);
    if (!(longueurKm > 0) || !(hauteurKm > 0)) return 1;
    return Math.min(5, Math.max(0.2, (longueurKm / W) / (hauteurKm / H)));
}

export function nuagesSurCoupe(nuages, chemin, exag, plafondFt, plancherFt = 0) {
    const samples = (nuages?.samples || []).filter(s => Number.isFinite(s?.frac));
    const { largeur: W, hauteur: H } = GRAPHIQUE_NUAGES;
    if (!samples.length || !(plafondFt > plancherFt) || chemin.xy.length < 2) return [];
    const yOf = ft => H * (plafondFt - ft) / (plafondFt - plancherFt);
    const items = dispositionNuages({
        index: indexerNuages(samples), groupesCb: groupesCb(samples), plotW: W, x0: 0, xOf: f => f * W, yOf, padT: 0, plotH: H, creer: () => new CheminEnregistre(),
        etirementVertical: etirementNuages(chemin, exag, plafondFt, plancherFt),
    }).map(it => ({ type: it.type, sous: boitesU([it.p]), ombre: boitesU([it.ombre]), ombreFoncee: boitesU([it.ombreFoncee]) }));
    const dirs = chemin.dirs || directionsChemin(chemin.xy);
    const m = MARGE_DECOUPE_NUAGE;
    const morceaux = [];
    for (let i = 0; i < chemin.xy.length - 1; i++) {
        const f0 = chemin.fr[i], f1 = chemin.fr[i + 1];
        if (!(f1 > f0)) continue;
        const ua = f0 * W, ub = f1 * W;
        const sur = q => pointGraphiqueSurCoupe(q, chemin, exag, plafondFt, plancherFt, i);
        const decouper = boites => boites
            .filter(x => x.u1 >= ua - m && x.u0 <= ub + m)
            .map(x => rognerPolygone(x.poly, ua - m, 0, ub + m, H))
            .filter(poly => poly.length >= 3)
            .map(poly => poly.map(sur));
        const cadre = [[ua, 0], [ub, 0], [ub, H], [ua, H]].map(sur);
        items.forEach(it => {
            const sous = decouper(it.sous);
            if (!sous.length) return;
            const pts = sous.flat();
            morceaux.push({
                type: it.type,
                segment: i,
                frac: (f0 + f1) / 2,
                ancre: [0, 1, 2].map(k => pts.reduce((t, q) => t + q[k], 0) / pts.length),
                normale: droite(dirs[i]),
                repere: pointRecul(chemin, i, RECUL_NUAGE),
                cadre,
                sous,
                ombre: decouper(it.ombre),
                ombreFoncee: decouper(it.ombreFoncee),
            });
        });
    }
    return morceaux;
}

function textesCb(nuages, chemin, exag, plafondFt) {
    const samples = (nuages?.samples || []).filter(s => Number.isFinite(s?.frac)).sort((a, b) => a.frac - b.frac);
    const libelle = (I18N[state.lang] || I18N.fr).elevCbPossible;
    return groupesCb(samples).filter(g => Number.isFinite(g.frac)).map(g => texteSurCoupe(chemin, exag, g.frac, Math.min(Math.max(g.sommetFt, SOMMET_CB_MIN_FT), plafondFt), {
        texte: libelle, style: 'cb', couleur: COULEUR_CB, vertical: 'bas', decalage: [0, -ECART_TEXTE_PX],
    }));
}

function trajectoire(chemin, legPts, exag, regFt, legalFt, noTerrain, nuit) {
    const axe = [], couleurs = [];
    const alt = chemin.fr.map(f => altitudeOnProfile(legPts, f));
    const marges = nuit && !noTerrain ? margesTroncons(nuit, chemin.fr, alt) : null;
    for (let i = 0; i < chemin.xy.length - 1; i++) {
        const a = chemin.xy[i], b = chemin.xy[i + 1];
        axe.push([[a[0], a[1], hauteurScene(alt[i], exag)], [b[0], b[1], hauteurScene(alt[i + 1], exag)]]);
        couleurs.push(marges
            ? couleurMarge(marges[i])
            : clearanceColor(noTerrain ? NaN : Math.min(alt[i] - chemin.sol[i], alt[i + 1] - chemin.sol[i + 1]), regFt, legalFt));
    }
    return { axe, couleurs };
}

export function altitudesBranches(legSegs, legPts, cruiseFt = 0) {
    const segs = Array.isArray(legSegs) && legSegs.length ? legSegs : (Number.isFinite(cruiseFt) && cruiseFt > 0 ? [{ f0: 0, f1: 1, altFt: cruiseFt }] : null);
    if (!segs || !Array.isArray(legPts) || legPts.length !== 1 + segs.length * 3) return [];
    return segs.map((s, i) => {
        const a = legPts[i * 3 + 1], b = legPts[i * 3 + 2];
        if (!a || !b || !Number.isFinite(s.altFt) || !(b[0] > a[0])) return null;
        return { fa: a[0], fb: b[0], altFt: s.altFt };
    }).filter(Boolean);
}

function textesAltitudes(branches, chemin, exag) {
    return branches.map(b => {
        const mil = (b.fa + b.fb) / 2;
        const demi = (positionSurChemin(chemin, b.fb).km - positionSurChemin(chemin, b.fa).km) / 2;
        return texteSurCoupe(chemin, exag, mil, b.altFt, { texte: `${Math.round(b.altFt)} ft`, style: 'altitude', vertical: 'bas', decalage: [0, -ECART_ALTITUDE_PX], cadreKm: { gauche: demi, droite: demi } });
    });
}

export function pointsTournants(profilPoints, waypoints) {
    if (!Array.isArray(waypoints) || waypoints.length <= 2) return [];
    return waypoints.slice(1, -1).map(w => {
        const frac = fracSurProfil(profilPoints, w);
        return frac == null ? null : { frac, texte: String(w.name || w.icao || '').trim() };
    }).filter(Boolean).sort((a, b) => a.frac - b.frac);
}

function textesRoute(chemin, exag, plancherFt, tournants, depart, arrivee, distTotalNm) {
    const code = v => String(v || '').trim().toUpperCase();
    const textes = [];
    const bas = { vertical: 'haut', decalage: [0, ECART_TEXTE_PX] };
    if (code(depart)) textes.push(texteSurCoupe(chemin, exag, 0, plancherFt, { texte: code(depart), style: 'nom', role: 'depart', aligne: 'left', ...bas }));
    if (code(arrivee)) textes.push(texteSurCoupe(chemin, exag, 1, plancherFt, { texte: code(arrivee), style: 'nom', role: 'arrivee', aligne: 'right', ...bas }));
    const bornes = [0, ...tournants.map(t => t.frac), 1];
    tournants.forEach((t, i) => {
        if (!t.texte) return;
        const espacement = Math.min(t.frac - bornes[i], bornes[i + 2] - t.frac);
        textes.push(texteSurCoupe(chemin, exag, t.frac, plancherFt, { texte: t.texte, style: 'nom', role: 'tournant', espacement, ...bas }, true));
    });
    for (let i = 0; i < bornes.length - 1; i++) {
        const demi = (positionSurChemin(chemin, bornes[i + 1]).km - positionSurChemin(chemin, bornes[i]).km) / 2;
        textes.push(texteSurCoupe(chemin, exag, (bornes[i] + bornes[i + 1]) / 2, plancherFt, {
            texte: `${Math.round((bornes[i + 1] - bornes[i]) * distTotalNm)} NM`, style: 'nm', vertical: 'haut',
            decalage: [0, ECART_TEXTE_PX + LIGNE_TEXTE_PX + 2], cadreKm: { gauche: demi, droite: demi },
        }));
    }
    return textes;
}

export function grilleIndexee(chemin, ft, exag) {
    const segments = [];
    const z = hauteurScene(ft, exag);
    for (let i = 0; i < chemin.xy.length - 1; i++) {
        const sa = chemin.sol[i], sb = chemin.sol[i + 1];
        if (ft <= sa && ft <= sb) continue;
        let ta = 0, tb = 1;
        if (ft <= sa) ta = (sa - ft) / (sa - sb);
        else if (ft <= sb) tb = (ft - sa) / (sb - sa);
        const a = chemin.xy[i], b = chemin.xy[i + 1];
        const at = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z];
        segments.push({ segment: [at(ta), at(tb)], i });
    }
    return segments;
}

function reperesCoupe(chemin, exag, plafondFt, plancherFt, tournants) {
    if (!chemin.xy.length) return null;
    const z = ft => hauteurScene(ft, exag);
    const p0 = chemin.xy[0];
    return {
        grille: graduationsFt(plafondFt, plancherFt).filter(ft => ft > plancherFt).map(ft => {
            const g = grilleIndexee(chemin, ft, exag);
            return { ft, segments: g.map(x => x.segment), reperes: g.map(x => pointRecul(chemin, x.i, RECUL_GRILLE)) };
        }),
        mat: [[p0[0], p0[1], z(plancherFt)], [p0[0], p0[1], z(plafondFt)]],
        verticales: tournants.map(t => {
            const pos = positionSurChemin(chemin, t.frac);
            const bas = Math.max(pos.sol, plancherFt);
            return bas < plafondFt ? [[pos.p[0], pos.p[1], z(bas)], [pos.p[0], pos.p[1], z(plafondFt)]] : null;
        }).filter(Boolean),
    };
}

function textesGraduations(chemin, exag, plafondFt, plancherFt) {
    if (!chemin.xy.length) return [];
    return graduationsFt(plafondFt, plancherFt).map(ft => texteSurCoupe(chemin, exag, 0, ft, {
        texte: `${Math.round(ft)} ft`, style: 'graduation', ft, aligne: 'right', decalage: [-ECART_GRADUATION_PX, 0],
    }));
}

function axesVue(azimut) {
    const a = azimut * Math.PI / 180;
    return { droite: [Math.cos(a), -Math.sin(a)], avant: [Math.sin(a), Math.cos(a)] };
}

function planSol(xy, azimut, zBase) {
    const { droite: dv, avant } = axesVue(azimut);
    let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
    xy.forEach(([x, y]) => {
        const u = x * dv[0] + y * dv[1], w = x * avant[0] + y * avant[1];
        u0 = Math.min(u0, u); u1 = Math.max(u1, u);
        w0 = Math.min(w0, w); w1 = Math.max(w1, w);
    });
    if (!Number.isFinite(u0)) return { coins: [], etendueKm: 0 };
    const etendueKm = Math.hypot(u1 - u0, w1 - w0);
    const m = Math.max(GRADUATION_MIN_KM, etendueKm * MARGE_SOL);
    const point = (u, w) => [dv[0] * u + avant[0] * w, dv[1] * u + avant[1] * w, zBase];
    return { coins: [point(u0 - m, w0 - m), point(u1 + m, w0 - m), point(u1 + m, w1 + m), point(u0 - m, w1 + m)], etendueKm };
}

function normaleVers(coins, haut) {
    const [a, b, c] = coins;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    const s = (n[0] * haut[0] + n[1] * haut[1] + n[2] * haut[2]) < 0 ? -1 : 1;
    return n.map(c2 => s * c2 / l);
}

function reliefPlein(chemin, z, zBase) {
    const facettes = [], sommets = [];
    const { xy, arriere, sol, fr, dirs } = chemin;
    const n = xy.length;
    const ajouter = (coins, altMoyFt, frac, face, normale) => {
        facettes.push({ coins, altMoyFt, frac, face, normale });
        sommets.push(...coins);
    };
    for (let i = 0; i < n - 1; i++) {
        const p = xy[i], q = xy[i + 1];
        const alt = (sol[i] + sol[i + 1]) / 2, frac = (fr[i] + fr[i + 1]) / 2;
        const d = droite(dirs[i]);
        ajouter([[p[0], p[1], zBase], [q[0], q[1], zBase], [q[0], q[1], z(sol[i + 1])], [p[0], p[1], z(sol[i])]], alt, frac, 'avant', [d[0], d[1], 0]);
    }
    for (let i = 0; i < n - 1; i++) {
        const p = arriere[i], q = arriere[i + 1];
        const g = gauche(dirs[i]);
        ajouter([[p[0], p[1], zBase], [q[0], q[1], zBase], [q[0], q[1], z(sol[i + 1])], [p[0], p[1], z(sol[i])]], (sol[i] + sol[i + 1]) / 2, (fr[i] + fr[i + 1]) / 2, 'arriere', [g[0], g[1], 0]);
    }
    for (let i = 0; i < n - 1; i++) {
        const coins = [[xy[i][0], xy[i][1], z(sol[i])], [xy[i + 1][0], xy[i + 1][1], z(sol[i + 1])], [arriere[i + 1][0], arriere[i + 1][1], z(sol[i + 1])], [arriere[i][0], arriere[i][1], z(sol[i])]];
        ajouter(coins, (sol[i] + sol[i + 1]) / 2, (fr[i] + fr[i + 1]) / 2, 'dessus', normaleVers(coins, [0, 0, 1]));
    }
    if (n >= 2) {
        const bout = (i, signe) => {
            const d = dirs[Math.min(i, dirs.length - 1)];
            ajouter([[xy[i][0], xy[i][1], zBase], [arriere[i][0], arriere[i][1], zBase], [arriere[i][0], arriere[i][1], z(sol[i])], [xy[i][0], xy[i][1], z(sol[i])]], sol[i], fr[i], 'bout', [signe * d[0], signe * d[1], 0]);
        };
        bout(0, -1);
        bout(n - 1, 1);
    }
    return { sommets, facettes };
}

export function construireCoupe({ profile, waypoints = null, legProfilePts = null, legSegs = null, cruiseFt = 0, zones = null, nuages = null, clearanceRegFt = 1000, clearanceLegalFt = 0, nuit = null, plafondFt = null, depart = '', arrivee = '', noTerrain = false } = {}) {
    const profilPoints = pointsValides(profile?.points);
    const sansRelief = !!(noTerrain || profile?.noTerrain);
    const a = profilPoints[0], b = profilPoints[profilPoints.length - 1];
    const repere = a ? repereLocal((a.lat + b.lat) / 2, (a.lon + b.lon) / 2) : repereLocal(0, 0);
    const chemin = construireChemin(profilPoints, repere);
    const legPts = Array.isArray(legProfilePts) && legProfilePts.length ? legProfilePts : [[0, cruiseFt], [1, cruiseFt]];
    const plafond = plafondCoupe({ plafondFt, profilPoints, cruiseFt, legPts: legProfilePts });
    const plancher = Math.min(0, ...chemin.sol);
    const azimutRoute = azimutLateral(chemin.xy[0], chemin.xy[chemin.xy.length - 1]);
    const sol0 = planSol(chemin.xy, azimutRoute, 0);
    const exag = exagerationCoupe({ etendueKm: sol0.etendueKm, hauteurFt: plafond - plancher });
    const z = ft => hauteurScene(ft, exag);
    const zBase = z(plancher);
    const sol = { coins: sol0.coins.map(([x, y]) => [x, y, zBase]) };
    const relief = reliefPlein(chemin, z, zBase);
    const avecRoute = profilPoints.length > 0;
    const espaces = avecRoute ? panneauxEspaces(zones, chemin, exag, plafond) : { volumes: [], textes: [] };
    const tournants = pointsTournants(profilPoints, waypoints);
    const distTotalNm = profileLengthKm(profilPoints) / KM_PAR_NM;
    const branches = altitudesBranches(legSegs, legProfilePts, cruiseFt);

    const cadre = [];
    [chemin.xy, chemin.arriere].forEach(l => l.forEach(([x, y]) => cadre.push([x, y, zBase], [x, y, z(plafond)])));

    return {
        repere,
        relief,
        noTerrain: sansRelief,
        volumes: espaces.volumes,
        nuages: nuagesSurCoupe(nuages, chemin, exag, plafond, plancher),
        trajectoire: avecRoute ? trajectoire(chemin, legPts, exag, clearanceRegFt, clearanceLegalFt, sansRelief, nuit) : null,
        sol,
        reperes: reperesCoupe(chemin, exag, plafond, plancher, tournants),
        textes: avecRoute ? [
            ...textesRoute(chemin, exag, plancher, tournants, depart, arrivee, distTotalNm),
            ...textesGraduations(chemin, exag, plafond, plancher),
            ...espaces.textes,
            ...textesAltitudes(branches, chemin, exag),
            ...textesNuages(nuages, chemin, exag, plafond),
            ...textesCb(nuages, chemin, exag, plafond),
        ] : [],
        cadre,
        exag,
        plafondFt: plafond,
        plancherFt: plancher,
        profondeurKm: chemin.profondeurKm,
        chemin,
        azimutVue: (azimutRoute + DECALAGE_TROIS_QUARTS) % 360,
        survol: {
            profilPoints,
            legPts: Array.isArray(legProfilePts) && legProfilePts.length ? legProfilePts : null,
            legSegs: Array.isArray(legSegs) && legSegs.length ? legSegs : null,
            cruiseFt: Number.isFinite(cruiseFt) ? cruiseFt : 0,
            regFt: clearanceRegFt,
            legalFt: clearanceLegalFt,
            nuit,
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
    const { profilPoints, groupes, nuit, noTerrain, regFt, legalFt } = scene.survol;
    const altFt = altitudeVolSurvol(scene.survol, frac);
    const solFt = solSurProfil(profilPoints, frac);
    return {
        frac,
        solFt,
        altFt,
        ...(noTerrain ? { margeFt: NaN, couleur: clearanceColor(NaN) } : margeSurvol({ nuit, frac, altFt, solFt, regFt, legalFt })),
        noTerrain: !!noTerrain,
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
        nuit: Array.isArray(etat.nuit) && etat.nuit.length ? etat.nuit : null,
        plafondFt: Number.isFinite(etat.plafondFt) && etat.plafondFt > 0 ? etat.plafondFt : null,
        depart: typeof etat.depart === 'string' ? etat.depart : '',
        arrivee: typeof etat.arrivee === 'string' ? etat.arrivee : '',
    };
}
