import { distanceNm, _distToSegmentNm } from './geo.js';
import { dansCtr } from './ctr.js';
import { evaluateClearance, clearanceColor, altitudeOnProfile, PROFILE_CLIMB_FPM, PROFILE_DESCENT_FPM } from './route-elevation.js';

// FRA.5005 c) 5) : 1 500 ft au-dessus de l'obstacle le plus élevé dans un rayon de 8 km, 2 000 ft en région accidentée ou montagneuse.
export const RAYON_NUIT_KM = 8;
export const MARGE_NUIT_FT = 1500;
export const MARGE_NUIT_MONTAGNE_FT = 2000;
// FRA.5005 c) : les abords s'arrêtent à la limite de la CTR ; sans CTR, à moins de 12 km de l'aérodrome.
export const ABORDS_KM = 12;
export const HORS_ABORDS = 0, ABORDS_SI_CTR_FERMEE = 1, DANS_ABORDS = 2;
// Règlement (UE) 923/2012, art. 2, 95 ter : zone montagneuse, plus de 3 000 ft de différence d'altitude du terrain sur 10 NM.
export const MONTAGNE_DENIVELE_FT = 3000;
export const MONTAGNE_DISTANCE_NM = 10;

const KM_PAR_NM = 1.852;
const PAS_TRAJET_NM = 0.1;
const GRAVITE = { ok: 0, caution: 1, danger: 2 };
const TEXTES_CONSIGNE = {
    montee: 'nuitMontee', 'montee-tournant': 'nuitMonteeTournant',
    descente: 'nuitDescente', 'descente-tournant': 'nuitDescenteTournant',
};

const solOuEauFt = elevFt => Math.max(0, elevFt);

const distanceKm = (p, t) => distanceNm(p.lat, p.lon, t.lat, t.lon) * KM_PAR_NM;

function situationTerrain(p, t) {
    if (distanceKm(p, t) >= ABORDS_KM) return HORS_ABORDS;
    if (t.ctr === undefined) return DANS_ABORDS;
    if (t.ctr === null) return ABORDS_SI_CTR_FERMEE;
    const { siennes, toutes } = t.ctr;
    if (!siennes.length) return DANS_ABORDS;
    const permanente = siennes.some(c => c.h24);
    const autour = toutes.filter(c => dansCtr(p, c));
    if (autour.some(c => c.h24 || (!permanente && siennes.includes(c)))) return DANS_ABORDS;
    return autour.length || !permanente ? ABORDS_SI_CTR_FERMEE : HORS_ABORDS;
}

export function situationAbords(p, abords) {
    return Math.max(HORS_ABORDS, ...abords.map(t => situationTerrain(p, t)));
}

export const dansAbords = (p, abords) => situationAbords(p, abords) === DANS_ABORDS;

function partJusquaLimite(p, voisin, t, situation) {
    if (t.ctr === undefined) return (distanceKm(p, t) - ABORDS_KM) / (distanceKm(p, t) - distanceKm(voisin, t));
    let dehors = 0, dedans = 1;
    for (let i = 0; i < 20; i++) {
        const milieu = (dehors + dedans) / 2;
        if (situationTerrain(versVoisin(p, voisin, milieu), t) >= situation) dedans = milieu;
        else dehors = milieu;
    }
    return dedans;
}

function partJusquauxAbords(p, voisin, abords) {
    const situation = situationAbords(voisin, abords);
    const passages = situationAbords(p, abords) >= situation ? [] : abords.filter(t => situationTerrain(voisin, t) >= situation)
        .map(t => partJusquaLimite(p, voisin, t, situation));
    return passages.length ? Math.min(...passages) : null;
}

const versVoisin = (p, voisin, part) => ({ lat: p.lat + (voisin.lat - p.lat) * part, lon: p.lon + (voisin.lon - p.lon) * part });

function milieuHorsAbords(p, q, abords) {
    const deP = abords.filter(t => dansAbords(p, [t])), deQ = abords.filter(t => dansAbords(q, [t]));
    if (!deP.length || !deQ.length || deP.some(t => deQ.includes(t))) return [];
    const sortie = 1 - partJusquauxAbords(q, p, deP), entree = partJusquauxAbords(p, q, deQ);
    const part = (sortie + entree) / 2;
    const milieu = { ...versVoisin(p, q, part), frac: p.frac + (q.frac - p.frac) * part, elevFt: Math.max(p.elevFt, q.elevFt) };
    return sortie < entree && !dansAbords(milieu, abords) ? [milieu] : [];
}

const avecMilieux = (points, abords) => points.flatMap((p, i) => (i ? [...milieuHorsAbords(points[i - 1], p, abords), p] : [p]));

export function routeHorsAbords(profil, abords) {
    const points = avecMilieux(profil, abords);
    return points.flatMap((p, i) => (dansAbords(p, abords) ? [] : [p, ...[points[i - 1], points[i + 1]]
        .filter(voisin => voisin && dansAbords(voisin, abords)).map(voisin => versVoisin(p, voisin, partJusquauxAbords(p, voisin, abords)))]));
}

export function situationTrajet(points, abords) {
    return Math.min(...points.flatMap((p, i) => {
        const suivant = points[i + 1] ?? p;
        const pas = Math.max(1, Math.ceil(distanceNm(p.lat, p.lon, suivant.lat, suivant.lon) / PAS_TRAJET_NM));
        return Array.from({ length: pas }, (_, k) => situationAbords(versVoisin(p, suivant, k / pas), abords));
    }));
}

function aPortee(trajet, rayonNm) {
    const lats = trajet.map(p => p.lat), lons = trajet.map(p => p.lon);
    const dLat = rayonNm / 60 + 0.02, dLon = dLat / Math.cos(lats[0] * Math.PI / 180);
    const sud = Math.min(...lats) - dLat, nord = Math.max(...lats) + dLat;
    const ouest = Math.min(...lons) - dLon, est = Math.max(...lons) + dLon;
    return q => q.lat >= sud && q.lat <= nord && q.lon >= ouest && q.lon <= est
        && trajet.slice(1).some((fin, k) => _distToSegmentNm(q, trajet[k], fin).nm <= rayonNm);
}

export function pointsNuit({ points, bande, obstacles, obstaclesAxe, abords, correctionA = () => 0, vraieA }) {
    const axeFt = points.map(p => solOuEauFt(p.elevFt));
    for (const o of obstaclesAxe ?? []) {
        const i = points.reduce((m, p, k) => Math.abs(p.frac - o.frac) < Math.abs(points[m].frac - o.frac) ? k : m, 0);
        axeFt[i] = Math.max(axeFt[i], o.topFt);
    }
    const relief = [...points.map(p => ({ ...p, duProfil: true })), ...(bande ?? [])]
        .map(q => ({ ...q, elevFt: solOuEauFt(q.elevFt) })).sort((p, q) => q.elevFt - p.elevFt);
    const sommets = [...(obstacles ?? [])].sort((p, q) => q.topFt - p.topFt);
    return points.map((p, i) => {
        const situation = situationAbords(p, abords);
        const bouts = [points[i - 1] ?? p, points[i + 1] ?? p].map(voisin => ({ voisin, part: partJusquauxAbords(p, voisin, abords) ?? 0.5 }));
        const [debut, fin] = bouts.map(({ voisin, part }) => versVoisin(p, voisin, Math.max(0.5, part)));
        const [debutFrac, finFrac] = bouts.map(({ voisin, part }) => p.frac + (voisin.frac - p.frac) * part);
        const autour = aPortee([debut, p, fin], RAYON_NUIT_KM / KM_PAR_NM);
        const cercle = aPortee([p, p], MONTAGNE_DISTANCE_NM / 2);
        const bandeLue = relief.some(q => !q.duProfil && autour(q));
        const montagne = relief.find(cercle).elevFt - relief.findLast(cercle).elevFt > MONTAGNE_DENIVELE_FT;
        return {
            frac: p.frac, debutFrac, finFrac,
            axeFt: axeFt[i],
            hautFt: bandeLue ? Math.max(axeFt[i], relief.find(autour).elevFt, sommets.find(autour)?.topFt ?? -Infinity) : null,
            exigeFt: montagne ? MARGE_NUIT_MONTAGNE_FT : MARGE_NUIT_FT,
            montagne,
            abords: situation === DANS_ABORDS,
            douteCtr: situation === ABORDS_SI_CTR_FERMEE,
            doute: !bandeLue || !obstacles,
            correctionFt: correctionA(p.frac),
            vraieA: ft => vraieA(ft, p.frac),
        };
    });
}

export function evaluerNuit(pts, altVraieFt, f0, f1) {
    const juges = pts.filter(p => !p.abords && p.hautFt != null && p.frac >= f0 && p.frac <= f1);
    return pireEvaluation(...[false, true].map(douteCtr => evaluerHauteur(juges.filter(p => !!p.douteCtr === douteCtr), altVraieFt, douteCtr)));
}

function evaluerHauteur(juges, altVraieFt, douteCtr) {
    if (!juges.length) return null;
    const pire = juges.reduce((m, p) => p.hautFt + p.exigeFt > m.hautFt + m.exigeFt ? p : m);
    const minClearanceFt = altVraieFt - pire.hautFt;
    return {
        minClearanceFt,
        exigeFt: pire.exigeFt,
        level: minClearanceFt >= pire.exigeFt ? 'ok' : douteCtr ? 'caution' : 'danger',
        ...(douteCtr && minClearanceFt < pire.exigeFt ? { douteCtr } : {}),
        belowTerrain: juges.some(p => altVraieFt < p.axeFt),
        rayonKm: RAYON_NUIT_KM,
        montagne: pire.montagne,
    };
}

export function pireEvaluation(a, b) {
    if (!a || !b) return a ?? b;
    const ecart = e => e.minClearanceFt == null ? Infinity : e.minClearanceFt - e.exigeFt;
    const pire = (GRAVITE[b.level] - GRAVITE[a.level] || ecart(a) - ecart(b)) > 0 ? b : a;
    return { ...pire, belowTerrain: a.belowTerrain || b.belowTerrain };
}

const evaluerAxe = (points, altVraieFt, obstacles, f0, f1) => ({
    ...evaluateClearance({ points }, altVraieFt, MARGE_NUIT_FT, obstacles, f0, f1, MARGE_NUIT_FT),
    exigeFt: MARGE_NUIT_FT, rayonKm: null, montagne: false,
});

const jamaisVert = (e, doute) => (e.level === 'ok' && doute ? { ...e, level: 'caution' } : e);

function plusProches(pts, frac) {
    const ecart = p => Math.abs(p.frac - frac);
    const mini = Math.min(...pts.map(ecart));
    return pts.filter(p => ecart(p) === mini);
}

export function margeAuPoint(pts, frac, altIndiqueeFt) {
    const pire = plusProches(pts, frac).map(p => {
        const altVraieFt = p.vraieA(altIndiqueeFt);
        const axe = evaluerAxe([{ frac: p.frac, elevFt: p.axeFt }], altVraieFt, null, p.frac, p.frac);
        return jamaisVert(pireEvaluation(axe, evaluerNuit([p], altVraieFt, p.frac, p.frac)), p.doute);
    }).reduce(pireEvaluation);
    return { margeFt: pire.minClearanceFt, exigeFt: pire.exigeFt, niveau: pire.level, rayonKm: pire.rayonKm };
}

export function couleurMarge({ margeFt, niveau }) {
    return clearanceColor(Number.isFinite(margeFt) ? 2 - GRAVITE[niveau] : NaN, 2, 1);
}

export function margeSurvol({ nuit, frac, altFt, solFt, regFt, legalFt }) {
    if (!nuit) return { margeFt: altFt - solFt, couleur: clearanceColor(Math.round(altFt - solFt), regFt, legalFt) };
    const marge = margeAuPoint(nuit, frac, altFt);
    const pose = Math.round(altFt) === Math.round(solFt) && plusProches(nuit, frac).some(p => p.pose);
    return { ...marge, margeFt: pose ? 0 : marge.margeFt, couleur: couleurMarge(marge) };
}

export function margesTroncons(pts, fracs, altsFt) {
    const marges = fracs.map((frac, i) => margeAuPoint(pts, frac, altsFt[i]));
    const trace = fracs.map((frac, i) => [frac, altsFt[i]]);
    return marges.slice(1).map((fin, i) => {
        const entre = pts.filter(p => p.frac > fracs[i] && p.frac < fracs[i + 1])
            .map(p => margeAuPoint(pts, p.frac, altitudeOnProfile(trace.slice(i, i + 2), p.frac)));
        return [marges[i], ...entre, fin].reduce((pire, m) => (GRAVITE[m.niveau] > GRAVITE[pire.niveau] ? m : pire));
    });
}

const altitudeMiniVraieFt = p => Math.max(p.axeFt + MARGE_NUIT_FT, p.abords || p.hautFt == null ? -Infinity : p.hautFt + p.exigeFt);

export function altitudeMiniIndiqueeFt(p) {
    return altitudeMiniVraieFt(p) - p.correctionFt;
}

export function solAdaptation(plan, totalNm) {
    if (!plan.nuit) return null;
    const { illisible, points } = plan.nuit;
    const fenetre = 1 / Math.max(totalNm, 1);
    const milieu = (p, voisin = p) => (p.frac + voisin.frac) / 2;
    const touche = (p, i, frac) => Math.max(p.finFrac, milieu(p, points[i + 1])) >= frac - fenetre
        && Math.min(p.debutFrac, milieu(p, points[i - 1])) <= frac + fenetre;
    return frac => {
        const minis = illisible ? [] : points.filter((p, i) => touche(p, i, frac)).map(altitudeMiniIndiqueeFt);
        return minis.length ? Math.max(...minis) : null;
    };
}

const dureeMin = b => (b.nm > 0 ? b.nm : 1) / (b.gsKt > 0 ? b.gsKt : 100) * 60;
const partFaite = (b, frac) => Math.max(0, Math.min(1, (frac - b.f0) / (b.f1 - b.f0)));
const rejoindre = (ft, cibleFt, min) => (ft < cibleFt
    ? Math.min(cibleFt, ft + PROFILE_CLIMB_FPM * min)
    : Math.max(cibleFt, ft - PROFILE_DESCENT_FPM * min));

function consignesDuVol(vol, pts, solA) {
    const depart = vol[0], arrivee = vol.at(-1), volees = vol.filter(b => b.f1 > b.f0);
    const solDepart = solA(depart.f0), solArrivee = solA(arrivee.f1);
    const montee = frac => volees.reduce((ft, b) => rejoindre(ft, b.altFt, dureeMin(b) * partFaite(b, frac)), solDepart);
    const descente = frac => volees.reduce((ft, b) => ft + PROFILE_DESCENT_FPM * dureeMin(b) * (1 - partFaite(b, frac)), solArrivee);
    const consignes = (sens, altitudeA, depuisTerrain, terrain, tournant) => {
        const auTerrain = { sens: terrain.sansAbords ? `${sens}-tournant` : sens, icao: terrain.icao };
        const trouvees = [];
        for (const p of pts.filter(q => !q.abords)) {
            const miniFt = altitudeMiniVraieFt(p);
            const siennes = depuisTerrain.filter(b => p.frac >= b.f0 && p.frac <= b.f1);
            const prevueFt = b => Math.min(altitudeA(Math.max(p.debutFrac, b.f0)), altitudeA(Math.min(p.finFrac, b.f1)));
            const basses = siennes.filter(b => b.vraieA(prevueFt(b)) < miniFt);
            if (basses.length && siennes.some(b => b.trueFt < miniFt)) {
                if (p.douteCtr && siennes.every(b => b.trueFt >= p.axeFt + MARGE_NUIT_FT)) continue;
                return [];
            }
            for (const b of basses) {
                const j = depuisTerrain.indexOf(b);
                const k = depuisTerrain.slice(0, j).findLastIndex(s => b.vraieA(s.altFt) < miniFt) + 1;
                const altFt = Math.min(Math.ceil((miniFt + b.altFt - b.trueFt) / 100) * 100, ...depuisTerrain.slice(k, j + 1).map(s => s.altFt));
                const limite = k ? { sens: `${sens}-tournant`, icao: depuisTerrain[k][tournant] } : auTerrain;
                const deja = trouvees.find(c => c.sens === limite.sens && c.icao === limite.icao);
                if (deja) deja.altFt = Math.max(deja.altFt, altFt);
                else trouvees.push({ ...limite, altFt });
            }
        }
        return trouvees;
    };
    return [
        ...consignes('montee', montee, volees, { icao: depart.dep, sansAbords: depart.depSansAbords }, 'dep'),
        ...consignes('descente', descente, [...volees].reverse(), { icao: arrivee.arr, sansAbords: arrivee.arrSansAbords }, 'arr'),
    ];
}

export function altitudesAGarder(pts, branches, solA) {
    const vols = [];
    branches.forEach((b, i) => {
        if (!i || branches[i - 1].poseEnd) vols.push([]);
        vols.at(-1).push(b);
    });
    return vols.flatMap(vol => consignesDuVol(vol, pts, solA));
}

export function messagesNuit({ nuit, clearance }, t, isFr, nomPoint = code => code) {
    if (!nuit) return [];
    const nombre = v => v.toLocaleString(isFr ? 'fr-FR' : 'en-US');
    const messages = [];
    if (clearance?.level === 'danger') {
        const sousMini = clearance.rayonKm === RAYON_NUIT_KM
            ? t.nuitSousMini.replace('{exige}', nombre(clearance.exigeFt)).replace('{montagne}', clearance.montagne ? t.nuitMontagne : '')
            : t.nuitSousMiniAxe;
        messages.push({ niveau: 'danger', texte: clearance.belowTerrain ? t.nuitSousRelief : sousMini });
    }
    if (clearance?.douteCtr) {
        messages.push({
            niveau: 'caution',
            texte: (nuit.ctrNonLue ? t.nuitCtrNonLue : t.nuitCtrHoraires).replace('{exige}', nombre(clearance.exigeFt)).replace('{montagne}', clearance.montagne ? t.nuitMontagne : ''),
        });
    }
    if (nuit.illisible || nuit.etranger) messages.push({ niveau: 'caution', texte: nuit.illisible ? t.nuitNonVerifiee : t.nuitEtranger });
    for (const { sens, icao, altFt } of nuit.consignes) {
        messages.push({ niveau: 'info', texte: t[TEXTES_CONSIGNE[sens]].replace('{alt}', nombre(altFt)).replace('{icao}', nomPoint(icao)) });
    }
    return messages.map(m => ({ ...m, texte: m.texte.replace(/(\d)\s(?=\d{3})/g, '$1\u00a0') }));
}

export function analyseNuit({ profil, bande, obstacles, obstaclesAxe, branches, abords, etranger }) {
    const sol = avecMilieux(profil?.points ?? [], abords).map(p => ({ ...p, elevFt: solOuEauFt(p.elevFt) }));
    const pireBranche = (frac, valeur) => Math.min(...branches.filter(b => frac >= b.f0 && frac <= b.f1).map(valeur));
    const points = pointsNuit({
        points: sol, bande, obstacles, obstaclesAxe, abords,
        correctionA: frac => pireBranche(frac, b => b.trueFt - b.altFt),
        vraieA: (ft, frac) => pireBranche(frac, b => b.vraieA(Math.min(ft, b.altFt))),
    });
    const illisible = !sol.length || !bande || !obstacles || !obstaclesAxe || points.some(p => !p.abords && p.hautFt == null);
    const doute = illisible || etranger;
    const pose = frac => frac === branches[0].f0 || branches.some(b => b.poseEnd && b.f1 === frac);
    const legClearances = !sol.length ? [] : branches.map(({ trueFt, f0, f1 }) => jamaisVert(
        pireEvaluation(evaluerAxe(sol, trueFt, obstaclesAxe, f0, f1), evaluerNuit(points, trueFt, f0, f1)), doute));
    const solA = frac => sol.reduce((m, p) => Math.abs(p.frac - frac) < Math.abs(m.frac - frac) ? p : m).elevFt;
    const consignes = sol.length ? altitudesAGarder(points, branches, solA) : [];
    return {
        nuit: {
            points: points.map(p => ({ ...p, doute, pose: pose(p.frac) })), illisible, etranger, consignes,
            ctrNonLue: abords.some(t => t.ctr === null),
        },
        clearance: legClearances.reduce((pire, e) => pireEvaluation(pire, e), null),
        legClearances,
    };
}
