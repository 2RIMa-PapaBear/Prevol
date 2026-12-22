import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyseNuit, pointsNuit, evaluerNuit, pireEvaluation, routeHorsAbords, altitudeMiniIndiqueeFt, altitudesAGarder, messagesNuit, margeAuPoint, couleurMarge, margeSurvol, margesTroncons } from '../js/marge-nuit.js';
import { I18N } from '../js/core.js';
import { bandSamplePoints, echantillonsBande, navLogLegs, obstaclesNearRoute, ZSECU_BAND_NM } from '../js/flight-planner.js';
import { distanceNm } from '../js/geo.js';

const P = (x, y) => ({ lat: 47 + y / 60, lon: x / (60 * Math.cos(47 * Math.PI / 180)) });
const profil = (points) => points.map((p, i) => ({ ...p, frac: i / (points.length - 1), elevFt: 0 }));
const ROUTE = profil(Array.from({ length: 41 }, (_, x) => P(x, 0)));
const VIRAGE = profil([
    ...Array.from({ length: 21 }, (_, x) => P(x, 0)),
    ...Array.from({ length: 14 }, (_, i) => P(20 - 10 * (i + 1) / 14, 10 * (i + 1) / 14)),
]);
const BANDE = ROUTE.flatMap((_, x) => Array.from({ length: 11 }, (_, k) => ({ ...P(x, k - 5), elevFt: 0 })));
const calc = ({ sommets = [], obstacles = [], bande = BANDE, points = ROUTE, obstaclesAxe = null, abords = [P(0, 0), P(40, 0)], correctionA }) => pointsNuit({
    points, bande: bande && [...bande, ...sommets], obstacles, obstaclesAxe, abords, correctionA,
});
const a = (pts, x) => pts[x];

test('FRA.5005 c) 5) [R180] : sommet à 3 NM de l’axe retenu, à 5 NM ignoré', () => {
    assert.equal(a(calc({ sommets: [{ ...P(20, 3), elevFt: 2000 }] }), 20).hautFt, 2000);
    assert.equal(a(calc({ sommets: [{ ...P(20, 5), elevFt: 2000 }] }), 20).hautFt, 0);
    assert.equal(a(calc({ sommets: [] }), 20).exigeFt, 1500);
});
test('FRA.5005 c) 5) : obstacle à 4 NM retenu', () => {
    assert.equal(a(calc({ obstacles: [{ ...P(20, 4), topFt: 1800 }] }), 20).hautFt, 1800);
});
test('FRA.5005 c) 5) : deux obstacles à portée, le plus élevé compte', () => {
    for (const [nord, sud] of [[900, 1800], [1800, 900]])
        assert.equal(a(calc({ obstacles: [{ ...P(20, 3), topFt: nord }, { ...P(20, -3), topFt: sud }] }), 20).hautFt, 1800);
});
test('FRA.5005 c) 5) : un sommet lu par le profil seul compte aussi pour les points voisins', () => {
    const pts = calc({ points: ROUTE.map((p, x) => x === 20 ? { ...p, elevFt: 900 } : p) });
    assert.deepEqual([a(pts, 15).hautFt, a(pts, 17).hautFt, a(pts, 20).hautFt], [0, 900, 900]);
});
test('FRA.5005 c) 5) : sommet entre deux points du profil, à moins de 8 km de la route', () => {
    const pts = calc({ sommets: [{ ...P(20.5, 4.3), elevFt: 2000 }] });
    assert.ok(a(pts, 20).hautFt === 2000 || a(pts, 21).hautFt === 2000);
});
test('FRA.5005 c) 5) : virage serré, sommet à l’extérieur retenu', () => {
    const pts = calc({ points: VIRAGE, sommets: [{ ...P(24, -1.5), elevFt: 2000 }] });
    assert.equal(a(pts, 20).hautFt, 2000);
});
test('Règlement (UE) 923/2012 art. 2 95 ter [R181] : plus de 3 000 ft sur 10 NM = 2 000 ft exigés', () => {
    for (const [elevFt, montagne, exige] of [[2999, false, 1500], [3000, false, 1500], [3001, true, 2000]]) {
        const p = a(calc({ sommets: [{ ...P(20, 4), elevFt }] }), 20);
        assert.deepEqual([p.montagne, p.exigeFt], [montagne, exige]);
    }
});
test('95 ter : relief à 6 NM du point, hors du cercle de 10 NM, ignoré', () => {
    assert.equal(a(calc({ sommets: [{ ...P(20, 6), elevFt: 4000 }] }), 20).montagne, false);
});
test('95 ter : un obstacle ne compte pas dans le dénivelé', () => {
    assert.equal(a(calc({ obstacles: [{ ...P(20, 4), topFt: 4000 }] }), 20).montagne, false);
});
test('95 ter : le fond de la mer ne compte pas dans le dénivelé', () => {
    const cote = BANDE.map(q => ({ ...q, elevFt: q.lat > 47 ? -3000 : 500 }));
    const p = a(calc({ bande: cote }), 20);
    assert.deepEqual([p.hautFt, p.montagne, p.exigeFt], [500, false, 1500]);
});
test('95 ter : bande non lue, le relief du profil suffit à reconnaître la montagne', () => {
    const p = a(calc({ bande: null, points: ROUTE.map((q, x) => ({ ...q, elevFt: x < 20 ? 0 : 4000 })) }), 20);
    assert.deepEqual([p.montagne, p.exigeFt, p.hautFt, p.doute], [true, 2000, null, true]);
});
test('FRA.5005 c) 5) : au large, la hauteur se compte depuis l’eau, pas depuis le fond', () => {
    const fond = pts => pts.map(p => ({ ...p, elevFt: -6000 }));
    const pts = calc({ points: fond(ROUTE), bande: fond(BANDE) });
    assert.deepEqual([a(pts, 20).axeFt, a(pts, 20).hautFt], [0, 0]);
    const e = evaluerNuit(pts, 1000, 0, 1);
    assert.deepEqual([e.level, e.minClearanceFt, e.exigeFt], ['danger', 1000, 1500]);
});
test('FRA.5005 c) [R182] : abords à moins de 12 km d’un terrain où l’avion se pose', () => {
    const pts = calc({ sommets: [{ ...P(3, 3), elevFt: 2500 }] });
    assert.deepEqual([a(pts, 6).abords, a(pts, 7).abords, a(pts, 33).abords, a(pts, 34).abords], [true, false, false, true]);
    assert.equal(evaluerNuit(pts, 3000, 0, 0.1), null);
});
test('FRA.5005 c) 5) [R182] : la route est jugée dès le passage des 12 km, entre deux points du profil', () => {
    const hauts = (ecart, x) => {
        const pts = calc({ abords: [P(-ecart, 0), P(40 + ecart, 0)], sommets: [{ ...P(x, 3), elevFt: 2500 }] });
        assert.deepEqual([a(pts, 6).abords, a(pts, 7).abords, a(pts, 33).abords, a(pts, 34).abords], [true, false, false, true]);
        return [a(pts, 7).hautFt, a(pts, 33).hautFt];
    };
    assert.deepEqual([hauts(0.45, 3), hauts(0.45, 37)], [[2500, 0], [0, 2500]]);
    assert.deepEqual([hauts(0.45, 2), hauts(0.45, 38)], [[0, 0], [0, 0]]);
    assert.deepEqual([hauts(-0.45, 3.5), hauts(-0.45, 36.5)], [[2500, 0], [0, 2500]]);
});
test('Obstacle sur l’axe : au point le plus proche seulement ; correction d’altitude prise à la fraction du point', () => {
    const pts = calc({ obstaclesAxe: [{ frac: 0.5, topFt: 1200 }], correctionA: frac => -240 * frac });
    assert.deepEqual([a(pts, 19).axeFt, a(pts, 20).axeFt, a(pts, 21).axeFt], [0, 1200, 0]);
    assert.equal(a(pts, 20).correctionFt, -120);
});
test('Relief non lu : hauteur inconnue ; obstacles non chargés : relief seul, avec un doute', () => {
    const sansRelief = a(calc({ bande: null }), 20);
    assert.deepEqual([sansRelief.hautFt, sansRelief.doute], [null, true]);
    const sansObst = a(calc({ sommets: [{ ...P(20, 3), elevFt: 2000 }], obstacles: null }), 20);
    assert.deepEqual([sansObst.hautFt, sansObst.doute], [2000, true]);
});
test('evaluerNuit : 1 499 ft de marge refusés, 1 500 acceptés', () => {
    const pts = calc({ sommets: [{ ...P(20, 3), elevFt: 2500 }] });
    assert.equal(evaluerNuit(pts, 4000, 0, 1).level, 'ok');
    const e = evaluerNuit(pts, 3999, 0, 1);
    assert.deepEqual([e.level, e.minClearanceFt, e.exigeFt, e.rayonKm, e.belowTerrain], ['danger', 1499, 1500, 8, false]);
});
test('evaluerNuit : « sous le relief » se juge sous la route, pas sur un sommet voisin', () => {
    const juge = (solFt) => {
        const points = ROUTE.map((p, x) => x === 20 ? { ...p, elevFt: solFt } : p);
        const e = evaluerNuit(calc({ points, sommets: [{ ...P(20, 3), elevFt: 4500 }] }), 4000, 0, 1);
        return [e.level, e.minClearanceFt, e.belowTerrain];
    };
    assert.deepEqual(juge(0), ['danger', -500, false]);
    assert.deepEqual(juge(4000), ['danger', -500, false]);
    assert.deepEqual(juge(4100), ['danger', -500, true]);
});
test('pireEvaluation : le niveau d’abord, puis l’écart à l’exigence', () => {
    const plaine = { minClearanceFt: 1400, exigeFt: 1500, level: 'danger', belowTerrain: false, rayonKm: 8, montagne: false };
    const montagne = { ...plaine, minClearanceFt: 1850, exigeFt: 2000, montagne: true };
    assert.equal(pireEvaluation(plaine, montagne).minClearanceFt, 1850);
    assert.equal(pireEvaluation({ ...plaine, level: 'ok' }, montagne).level, 'danger');
    const rouge = { ...plaine, minClearanceFt: 1450 }, vert = { ...montagne, level: 'ok' };
    for (const e of [pireEvaluation(rouge, vert), pireEvaluation(vert, rouge)])
        assert.deepEqual([e.minClearanceFt, e.level], [1450, 'danger']);
    assert.equal(pireEvaluation({ ...plaine, belowTerrain: true }, montagne).belowTerrain, true);
    assert.equal(pireEvaluation(null, plaine), plaine);
});

const solAuPoint = (hauteurs) => ROUTE.map((p, x) => ({ ...p, elevFt: hauteurs[x] ?? 0 }));
const DANS_ABORDS = { points: profil(Array.from({ length: 11 }, (_, x) => P(x, 0))), abords: [P(0, 0), P(10, 0)] };
const branche = (f0, f1, altFt, { trueFt = altFt, ...options } = {}) => ({
    f0, f1, altFt, trueFt, vraieA: ft => ft - ft * (altFt - trueFt) / altFt,
    gsKt: 100, nm: 40 * (f1 - f0), poseEnd: f1 === 1, dep: 'DEP', arr: 'ARR', ...options,
});
const analyse = (branches, { points = ROUTE, profil = { points }, bande = BANDE, sommets = [], obstacles = [], obstaclesAxe = [], abords = [P(0, 0), P(40, 0)], etranger = false } = {}) => analyseNuit({
    profil, bande: bande && [...bande, ...sommets], obstacles, obstaclesAxe, branches, abords, etranger,
});
const une = (altFt, options) => analyse([branche(0, 1, altFt)], options);

test('FRA.5005 c) 5) : montagne, 1 999 ft refusés, 2 000 acceptés', () => {
    const sommets = [{ ...P(20, 4), elevFt: 3001 }];
    const e = une(5000, { sommets }).clearance;
    assert.deepEqual([e.level, e.exigeFt, e.montagne, e.minClearanceFt, e.rayonKm], ['danger', 2000, true, 1999, 8]);
    assert.equal(une(5001, { sommets }).clearance.level, 'ok');
});
test('FRA.5005 c) 5) : pire de deux branches aux exigences différentes', () => {
    const { clearance, legClearances } = analyse([branche(0, 0.5, 4000), branche(0.5, 1, 4950)],
        { sommets: [{ ...P(10, 3), elevFt: 2600 }, { ...P(28, 3), elevFt: 3100 }] });
    assert.deepEqual(legClearances.map(e => [e.minClearanceFt, e.exigeFt, e.level]), [[1400, 1500, 'danger'], [1850, 2000, 'danger']]);
    assert.deepEqual([clearance.minClearanceFt, clearance.exigeFt], [1850, 2000]);
});
test('Croisière sous le relief, sommet voisin encore plus haut : l’information reste, même si ce relief est dans les abords', () => {
    const sommets = [{ ...P(20, 3), elevFt: 6000 }];
    const juge = (points) => {
        const e = une(4000, { points, sommets }).clearance;
        return [e.level, e.minClearanceFt, e.belowTerrain];
    };
    assert.deepEqual(juge(solAuPoint({ 20: 4100 })), ['danger', -2000, true]);
    assert.deepEqual(juge(solAuPoint({ 3: 4100 })), ['danger', -2000, true]);
    assert.deepEqual(juge(ROUTE), ['danger', -2000, false]);
});
test('FRA.5005 c) 5) : obstacle sur l’axe dans les abords, rouge', () => {
    const e = une(4000, { obstaclesAxe: [{ frac: 0.05, topFt: 3000 }] }).clearance;
    assert.deepEqual([e.level, e.minClearanceFt, e.exigeFt, e.rayonKm, e.montagne], ['danger', 1000, 1500, null, false]);
});
test('FRA.5005 c) [R182] : route hors des abords, avec le passage exact des 12 km à chaque entrée et sortie', () => {
    const hors = (...xs) => routeHorsAbords(ROUTE, xs.map(x => P(x, 0))).map(p => (p.lon / P(1, 0).lon).toFixed(2));
    const bornes = (xs) => [xs.length, xs[0], xs[1], xs.at(-2), xs.at(-1)];
    assert.deepEqual(bornes(hors(-0.45, 40.45)), [29, '7.00', '6.03', '33.00', '33.97']);
    assert.deepEqual(bornes(hors(0.45, 39.55)), [29, '7.00', '6.93', '33.00', '33.07']);
    assert.deepEqual(hors(0, 20, 40).filter(x => !x.endsWith('.00')), ['6.48', '13.52', '26.48', '33.52']);
    assert.deepEqual(routeHorsAbords(DANS_ABORDS.points, DANS_ABORDS.abords), []);
});
test('FRA.5005 c) [R182] : deux terrains distants de 24 à 25,33 km, le milieu hors des abords est ajouté à la route', () => {
    const entre = (km) => {
        const nm = km / 1.852;
        return { points: profil(Array.from({ length: 20 }, (_, i) => P(nm * i / 19, 0))), abords: [P(0, 0), P(nm, 0)], nm };
    };
    const hors = (km) => { const { points, abords } = entre(km); return routeHorsAbords(points, abords); };
    assert.deepEqual([23.9, 24.1, 25.3].map(km => hors(km).length), [0, 3, 3]);
    const { points, abords, nm } = entre(24.1);
    points[9].elevFt = 700;
    const [milieu] = routeHorsAbords(points, abords);
    assert.ok(distanceNm(milieu.lat, milieu.lon, P(nm / 2, 0).lat, P(nm / 2, 0).lon) < 0.01);
    assert.ok(Math.abs(milieu.frac - 0.5) < 0.001);
    assert.equal(milieu.elevFt, 700);
    assert.deepEqual(routeHorsAbords(points, [...abords, P(nm / 2, 3)]), []);
});
test('FRA.5005 c) 5) : route entière dans les abords, seul l’axe est jugé, sans ambre', () => {
    const { nuit, clearance: e } = une(2000, DANS_ABORDS);
    assert.ok(nuit.points.every(p => p.abords));
    assert.deepEqual([e.level, e.minClearanceFt, e.rayonKm, nuit.illisible], ['ok', 2000, null, false]);
});
test('FRA.5005 c) 5) : en mer dans les abords, la hauteur sur l’axe se compte depuis l’eau', () => {
    const points = DANS_ABORDS.points.map(p => ({ ...p, elevFt: -6000 }));
    const e = une(1400, { ...DANS_ABORDS, points }).clearance;
    assert.deepEqual([e.level, e.minClearanceFt, e.rayonKm, e.belowTerrain], ['danger', 1400, null, false]);
});
test('FRA.5005 c) 5) [R183] : relief non lu = ambre, jamais vert ; un rouge sur l’axe reste rouge', () => {
    const { nuit, clearance } = une(4000, { bande: null });
    assert.deepEqual([clearance.level, clearance.minClearanceFt, nuit.illisible], ['caution', 4000, true]);
    assert.equal(une(4000, { bande: null, points: solAuPoint({ 20: 3000 }) }).clearance.level, 'danger');
});
test('FRA.5005 c) 5) : relief manquant autour d’un seul point hors des abords = ambre', () => {
    const jusqua = (x) => une(4000, { bande: BANDE.filter(q => q.lon < P(x, 0).lon) });
    const troue = jusqua(20), abords = jusqua(34);
    assert.deepEqual([troue.nuit.points[30].hautFt, troue.nuit.illisible, troue.clearance.level], [null, true, 'caution']);
    assert.deepEqual([abords.nuit.points[40].hautFt, abords.nuit.illisible, abords.clearance.level], [null, false, 'ok']);
    assert.deepEqual([troue, abords].map(e => [...new Set(e.nuit.points.map(p => p.doute))]), [[true], [false]]);
});
test('FRA.5005 c) 5) : obstacles non chargés = ambre ; relief trop haut, rouge quand même', () => {
    for (const absents of [{ obstacles: null }, { obstaclesAxe: null }]) {
        const { nuit, clearance } = une(4000, absents);
        assert.deepEqual([clearance.level, nuit.illisible], ['caution', true]);
        assert.ok(nuit.points.every(p => p.doute));
    }
    assert.equal(une(4000, { obstacles: null, sommets: [{ ...P(20, 3), elevFt: 2600 }] }).clearance.level, 'danger');
});
test('FRA.5005 c) 5) : étranger = ambre, un rouge reste rouge', () => {
    const { nuit, clearance } = une(4000, { etranger: true });
    assert.deepEqual([clearance.level, nuit.etranger, nuit.illisible], ['caution', true, false]);
    assert.ok(nuit.points.every(p => p.doute));
    assert.equal(une(1000, { etranger: true }).clearance.level, 'danger');
});
test('FRA.5005 c) 5) [R184] : altitudes à garder au-delà de 12 km, gardées quand l’exigence ne dépasse la croisière que si la CTR est active', () => {
    const cadre = { nom: 'CTR', auSol: true };
    const carre = (h24) => { const [a, b] = [P(-3, -3), P(3, 3)]; const [sud, nord] = [a.lat, b.lat].sort((x, y) => x - y), [ouest, est] = [a.lon, b.lon].sort((x, y) => x - y);
        return { ...cadre, h24, sud, nord, ouest, est, anneaux: [[[ouest, sud], [est, sud], [est, nord], [ouest, nord], [ouest, sud]]] }; };
    const vol = (h24) => { const c = carre(h24); return analyse([branche(0, 1, 4000)], {
        sommets: [{ ...P(4.5, -4), elevFt: 2800 }, { ...P(9, 3), elevFt: 1700 }], abords: [{ ...P(0, 0), ctr: { siennes: [c], toutes: [c] } }, P(40, 0)] }); };
    const sens = plan => plan.nuit.consignes.map(c => c.sens);
    assert.deepEqual([vol(false).clearance.level, vol(false).clearance.douteCtr, sens(vol(false))], ['caution', true, ['montee']]);
    assert.deepEqual([vol(true).clearance.level, sens(vol(true))], ['danger', []]);
});
test('Profil absent de nuit : aucune marge, hauteur déclarée illisible', () => {
    assert.deepEqual(une(4000, { profil: null }), {
        nuit: { points: [], illisible: true, etranger: false, consignes: [], ctrNonLue: false }, clearance: null, legClearances: [],
    });
});
test('Altitude vraie par branche : elle seule est jugée ; à la jonction, la correction la plus défavorable', () => {
    const { nuit, clearance, legClearances } = analyse([branche(0, 0.5, 4000, { trueFt: 3900 }), branche(0.5, 1, 4000, { trueFt: 3700 })],
        { sommets: [{ ...P(28, 3), elevFt: 2500 }] });
    assert.deepEqual([10, 20, 30].map(x => nuit.points[x].correctionFt), [-100, -300, -300]);
    assert.deepEqual(legClearances.map(e => e.level), ['ok', 'danger']);
    assert.equal(clearance.minClearanceFt, 1200);
});

const margeA = ({ nuit }, x, altFt) => margeAuPoint(nuit.points, x / 40, altFt);
const SOMMET_2500 = { sommets: [{ ...P(20, 3), elevFt: 2500 }] };
test('FRA.5005 c) 5) : marge au point, au-dessus du point le plus haut à 8 km, selon son exigence', () => {
    assert.deepEqual(margeA(une(3900, SOMMET_2500), 20, 3900), { margeFt: 1400, exigeFt: 1500, niveau: 'danger', rayonKm: 8 });
    assert.deepEqual(margeA(une(4000, SOMMET_2500), 20, 4000), { margeFt: 1500, exigeFt: 1500, niveau: 'ok', rayonKm: 8 });
    assert.deepEqual(margeA(une(3900, SOMMET_2500), 10, 3900), { margeFt: 3900, exigeFt: 1500, niveau: 'ok', rayonKm: null });
    const montagne = { sommets: [{ ...P(20, 4), elevFt: 3001 }] };
    assert.deepEqual(margeA(une(5000, montagne), 20, 5000), { margeFt: 1999, exigeFt: 2000, niveau: 'danger', rayonKm: 8 });
    assert.deepEqual(margeA(une(5001, montagne), 20, 5001), { margeFt: 2000, exigeFt: 2000, niveau: 'ok', rayonKm: 8 });
});
test('Marge au point : jugée à l’altitude vraie, même marge et même niveau que l’alerte', () => {
    const plan = analyse([branche(0, 1, 4000, { trueFt: 3700 })], SOMMET_2500);
    assert.deepEqual(margeA(plan, 20, 4000), { margeFt: 1200, exigeFt: 1500, niveau: 'danger', rayonKm: 8 });
    assert.deepEqual([plan.clearance.minClearanceFt, plan.clearance.level], [1200, 'danger']);
});
test('FRA.5005 c) 5) : obstacle sur l’axe dans les abords, marge rouge ; relief non lu dans les abords, l’axe seul est jugé', () => {
    assert.deepEqual(margeA(une(4000, { obstaclesAxe: [{ frac: 0.05, topFt: 3000 }] }), 2, 4000), { margeFt: 1000, exigeFt: 1500, niveau: 'danger', rayonKm: null });
    const plan = une(4000, { bande: BANDE.filter(q => q.lon < P(34, 0).lon) });
    assert.equal(plan.nuit.points[40].hautFt, null);
    assert.deepEqual(margeA(plan, 40, 4000), { margeFt: 4000, exigeFt: 1500, niveau: 'ok', rayonKm: null });
});
test('Profil et alerte : même niveau pour une même croisière, aucun point vert avec un doute', () => {
    for (const [altFt, options, attendu] of [
        [3900, SOMMET_2500, ['danger', 'ok']],
        [4000, SOMMET_2500, ['ok']],
        [4000, { obstaclesAxe: [{ frac: 0.05, topFt: 3000 }] }, ['danger', 'ok']],
        [4000, { bande: null }, ['caution']],
        [4000, { obstacles: null }, ['caution']],
        [4000, { etranger: true }, ['caution']],
        [3900, { ...SOMMET_2500, etranger: true }, ['caution', 'danger']],
        [2000, DANS_ABORDS, ['ok']],
    ]) {
        const { nuit, clearance } = une(altFt, options);
        assert.deepEqual([...new Set(nuit.points.map(p => margeAuPoint(nuit.points, p.frac, altFt).niveau))].sort(), attendu);
        assert.equal(clearance.level, ['danger', 'caution', 'ok'].find(n => attendu.includes(n)));
    }
});
test('Descente vers une croisière trop basse : marge rouge comme l’alerte, dès le point tournant, même encore haut', () => {
    const plan = (options) => analyse([branche(0, 0.5, 5000), branche(0.5, 1, 3000)], options);
    const attendu = { margeFt: 1000, exigeFt: 1500, niveau: 'danger' };
    const tournant = plan({ obstaclesAxe: [{ frac: 0.5, topFt: 2000 }] }), apres = plan({ sommets: [{ ...P(22, 3), elevFt: 2000 }] });
    assert.deepEqual([tournant, apres].map(p => p.clearance.level), ['danger', 'danger']);
    assert.deepEqual([margeA(tournant, 20, 5000), margeA(apres, 22, 4400)], [{ ...attendu, rayonKm: null }, { ...attendu, rayonKm: 8 }]);
});
test('Point tournant : chaque branche avec sa correction, ni rouge de trop, ni vert quand la montée commence trop bas', () => {
    const plan = (apres, elevFt, avant) => analyse([branche(0, 0.5, 3000, { arr: 'WPT', ...avant }), branche(0.5, 1, 5000, { dep: 'WPT', ...apres })],
        { sommets: [{ ...P(20, 3), elevFt }] });
    const froid = plan({ trueFt: 4800 }, 1350, { trueFt: 2880 });
    assert.equal(froid.clearance.level, 'ok');
    assert.deepEqual(margeA(froid, 20, 3000), { margeFt: 1530, exigeFt: 1500, niveau: 'ok', rayonKm: 8 });
    const qnhBas = plan({ trueFt: 4727, vraieA: ft => ft - 273 }, 1450);
    assert.deepEqual([qnhBas.clearance.level, qnhBas.nuit.consignes], ['ok', [{ sens: 'montee-tournant', icao: 'WPT', altFt: 3300 }]]);
    assert.deepEqual(margeA(qnhBas, 20, 3000), { margeFt: 1277, exigeFt: 1500, niveau: 'danger', rayonKm: 8 });
});
test('Marge au point : deux points du profil à la même fraction, le plus défavorable compte', () => {
    const points = ROUTE.map((p, x) => x === 3 ? { ...p, frac: ROUTE[2].frac, elevFt: 3000 } : p);
    assert.deepEqual(margeA(une(4000, { points }), 2, 4000), { margeFt: 1000, exigeFt: 1500, niveau: 'danger', rayonKm: null });
});
test('Couleur de la marge : rouge sous l’exigence, orange avec un doute, vert sinon', () => {
    assert.equal(couleurMarge({ margeFt: 1999, exigeFt: 2000, niveau: 'danger' }), '#EF4444');
    assert.equal(couleurMarge({ margeFt: 4000, exigeFt: 1500, niveau: 'caution' }), '#FBBF24');
    assert.equal(couleurMarge({ margeFt: 500, exigeFt: 1500, niveau: 'caution' }), '#FBBF24');
    assert.equal(couleurMarge({ margeFt: 1500, exigeFt: 1500, niveau: 'ok' }), '#4ADE80');
    assert.equal(couleurMarge({ margeFt: null, exigeFt: 1500, niveau: 'caution' }), '#94A3B8');
});
test('FRA.5005 c) 5) : marge au survol des profils 2D et 3D, même valeur et même niveau que l’alerte', () => {
    for (const [plan, x, altFt, margeFt, rayonKm, niveau, couleur] of [
        [une(3900, SOMMET_2500), 20, 3900, 1400, 8, 'danger', '#EF4444'],
        [une(4000, { obstaclesAxe: [{ frac: 0.05, topFt: 3000 }] }), 2, 4000, 1000, null, 'danger', '#EF4444'],
        [analyse([branche(0, 1, 4000, { trueFt: 3700 })], SOMMET_2500), 20, 4000, 1200, 8, 'danger', '#EF4444'],
        [une(4000, { ...SOMMET_2500, etranger: true }), 20, 4000, 1500, 8, 'caution', '#FBBF24'],
        [une(4000, SOMMET_2500), 20, 4000, 1500, 8, 'ok', '#4ADE80'],
    ]) {
        const m = margeSurvol({ nuit: plan.nuit.points, frac: x / 40, altFt, solFt: 0, regFt: 1000, legalFt: 500 });
        assert.deepEqual(m, { margeFt, exigeFt: 1500, niveau, rayonKm, couleur });
        assert.deepEqual([plan.clearance.minClearanceFt, plan.clearance.rayonKm, plan.clearance.level], [margeFt, rayonKm, niveau]);
    }
});
test('Marge au survol de nuit, QNH bas : 0 ft avion posé au départ, à l’escale et à l’arrivée, couleur gardée ; en l’air, la marge vraie', () => {
    const qnhBas = { trueFt: 3502, vraieA: ft => ft - 498 };
    const { nuit } = analyse([branche(0, 0.5, 4000, { ...qnhBas, poseEnd: true }), branche(0.5, 1, 4000, qnhBas)],
        { points: solAuPoint({ 10: 300 }), abords: [P(0, 0), P(20, 0), P(40, 0)] });
    const survol = (x, altFt, solFt) => {
        const { margeFt, couleur } = margeSurvol({ nuit: nuit.points, frac: x / 40, altFt, solFt, regFt: 1500, legalFt: 1500 });
        return [margeFt, couleur];
    };
    assert.deepEqual([0, 20, 40].map(x => survol(x, 0, 0)), Array(3).fill([0, '#EF4444']));
    assert.deepEqual([survol(39.6, 120, 0), survol(10, 300, 300)], [[-378, '#EF4444'], [-498, '#EF4444']]);
});
test('SERA.5005 f) 2) : marge au survol de jour, hauteur au-dessus du sol sous la route, couleurs inchangées', () => {
    const jour = (altFt) => margeSurvol({ nuit: null, frac: 0.5, altFt, solFt: 500, regFt: 1000, legalFt: 500 });
    assert.deepEqual(jour(3900), { margeFt: 3400, couleur: '#4ADE80' });
    assert.deepEqual(jour(1499.5), { margeFt: 999.5, couleur: '#4ADE80' });
    assert.deepEqual([jour(500), jour(400)], [{ margeFt: 0, couleur: '#EF4444' }, { margeFt: -100, couleur: '#EF4444' }]);
    assert.deepEqual([1500, 1499, 1000, 999, 400].map(ft => jour(ft).couleur), ['#4ADE80', '#FBBF24', '#FBBF24', '#EF4444', '#EF4444']);
});
test('Marge par tronçon : le bout le plus défavorable compte', () => {
    for (const [etranger, ailleurs] of [[false, 'ok'], [true, 'caution']]) {
        const { points } = une(3900, { ...SOMMET_2500, etranger }).nuit;
        const niveaux = margesTroncons(points, points.map(p => p.frac), points.map(() => 3900)).map(m => m.niveau);
        assert.deepEqual(niveaux, Array.from({ length: 40 }, (_, i) => (i >= 16 && i <= 23 ? 'danger' : ailleurs)));
    }
});

test('Marge par tronçon : un point de contrôle placé entre deux points du tracé compte aussi', () => {
    const { points } = une(3900, SOMMET_2500).nuit;
    assert.deepEqual(margesTroncons(points, [0, 1], [3900, 3900]).map(m => [m.margeFt, m.niveau]), [[1400, 'danger']]);
    assert.deepEqual(margesTroncons(points, [0, 0.25], [3900, 3900]).map(m => m.niveau), ['ok']);
});
test('Altitude minimale indiquée : le plus haut des deux contrôles, correction d’altitude ajoutée', () => {
    const p = { axeFt: 1000, hautFt: 2000, exigeFt: 2000, abords: false, correctionFt: 0 };
    assert.equal(altitudeMiniIndiqueeFt(p), 4000);
    assert.equal(altitudeMiniIndiqueeFt({ ...p, correctionFt: -120 }), 4120);
    assert.equal(altitudeMiniIndiqueeFt({ ...p, abords: true }), 2500);
    assert.equal(altitudeMiniIndiqueeFt({ ...p, hautFt: null }), 2500);
});
const consignes = (branches, options) => analyse(branches, options).nuit.consignes;
const surRoute = (nm, posesNm) => ({
    points: profil(Array.from({ length: nm + 1 }, (_, x) => P(x, 0))),
    bande: Array.from({ length: nm + 1 }, (_, x) => Array.from({ length: 11 }, (_, k) => ({ ...P(x, k - 5), elevFt: 0 }))).flat(),
    abords: posesNm.map(x => P(x, 0)),
});
test('FRA.5005 c) 5) [R184] : altitude à garder en descente', () => {
    const { nuit, clearance } = une(4000, { sommets: [{ ...P(33, 3), elevFt: 1500 }] });
    assert.deepEqual(nuit.consignes, [{ sens: 'descente', icao: 'ARR', altFt: 3000 }]);
    assert.equal(clearance.level, 'ok');
});
test('FRA.5005 c) 5) [R184] : altitude à garder en montée', () => {
    const sommets = [{ ...P(7, 3), elevFt: 1500 }];
    assert.deepEqual(consignes([branche(0, 1, 4000)], { sommets }), [{ sens: 'montee', icao: 'DEP', altFt: 3000 }]);
    assert.deepEqual(consignes([branche(0, 1, 4000, { trueFt: 3880 })], { sommets }), [{ sens: 'montee', icao: 'DEP', altFt: 3200 }]);
});
test('FRA.5005 c) [R184] : point libre au départ ou à l’arrivée, la consigne ne parle jamais de 12 km autour de lui', () => {
    const vers = (x, options) => consignes([branche(0, 1, 4000, options)], { sommets: [{ ...P(x, 3), elevFt: 1500 }] });
    assert.deepEqual(vers(33, { arrSansAbords: true }), [{ sens: 'descente-tournant', icao: 'ARR', altFt: 3000 }]);
    assert.deepEqual(vers(7, { depSansAbords: true }), [{ sens: 'montee-tournant', icao: 'DEP', altFt: 3000 }]);
});
test('FRA.5005 c) 5) [R184] : altitude à garder après un point tournant', () => {
    assert.deepEqual(consignes(
        [branche(0, 1 / 3, 3000, { nm: 20, arr: 'WPT' }), branche(1 / 3, 1, 5000, { nm: 40, dep: 'WPT' })],
        { ...surRoute(60, [0, 60]), sommets: [{ ...P(25, 3), elevFt: 3000 }] },
    ), [{ sens: 'montee-tournant', icao: 'WPT', altFt: 4500 }]);
});
test('FRA.5005 c) 5) [R184] : altitude à garder en montée après un posé', () => {
    assert.deepEqual(consignes(
        [branche(0, 1 / 3, 3000, { nm: 20, arr: 'WPT', poseEnd: true }), branche(1 / 3, 1, 5000, { nm: 40, dep: 'WPT' })],
        { ...surRoute(60, [0, 20, 60]), sommets: [{ ...P(27, 3), elevFt: 1500 }] },
    ), [{ sens: 'montee', icao: 'WPT', altFt: 3000 }]);
});
test('FRA.5005 c) 5) [R184] : pente jugée dès le passage des 12 km, pas seulement au point du profil', () => {
    const plan = (x, elevFt) => consignes([branche(0, 1, 4000)], { sommets: [{ ...P(x, 3), elevFt }] });
    assert.deepEqual(plan(7, 1400), [{ sens: 'montee', icao: 'DEP', altFt: 2900 }]);
    assert.deepEqual(plan(33, 600), [{ sens: 'descente', icao: 'ARR', altFt: 2100 }]);
    const [p7, p20, p33] = [7, 20, 33].map(x => a(calc({}), x));
    assert.deepEqual([p7.debutFrac, p7.finFrac, p20.debutFrac, p20.finFrac, p33.debutFrac, p33.finFrac].map(f => (40 * f).toFixed(2)),
        ['6.48', '7.50', '19.50', '20.50', '32.50', '33.52']);
});
test('FRA.5005 c) 5) [R184] : survol à 5 NM du départ ou de l’arrivée, même consigne que la route directe', () => {
    const survol = (x, sommetX) => consignes([branche(0, x / 40, 4000, { arr: 'WPT' }), branche(x / 40, 1, 4000, { dep: 'WPT' })],
        { sommets: [{ ...P(sommetX, 3), elevFt: 1500 }] });
    assert.deepEqual(survol(5, 7), [{ sens: 'montee', icao: 'DEP', altFt: 3000 }]);
    assert.deepEqual(survol(35, 33), [{ sens: 'descente', icao: 'ARR', altFt: 3000 }]);
});
test('FRA.5005 c) 5) [R184] : montée commencée sur une branche et finie sur la suivante, une seule consigne', () => {
    assert.deepEqual(consignes([branche(0, 0.2, 4000, { arr: 'WPT' }), branche(0.2, 1, 4000, { dep: 'WPT' })],
        { sommets: [{ ...P(8, 3), elevFt: 2400 }] }), [{ sens: 'montee', icao: 'DEP', altFt: 3900 }]);
});
test('FRA.5005 c) 5) [R184] : altitude à garder en descente jusqu’à un point tournant', () => {
    const { nuit, clearance } = analyse(
        [branche(0, 5 / 6, 5000, { nm: 50, arr: 'WPT' }), branche(5 / 6, 1, 3000, { nm: 10, dep: 'WPT' })],
        { ...surRoute(60, [0, 60]), sommets: [{ ...P(45, 3), elevFt: 3000 }] });
    assert.deepEqual(nuit.consignes, [{ sens: 'descente-tournant', icao: 'WPT', altFt: 4500 }]);
    assert.equal(clearance.level, 'ok');
});
test('Altitudes à garder : même point tournant passé deux fois dans un vol, une seule consigne, la plus haute', () => {
    const [d, w, x] = ['DEP', 'WPT', 'AUTRE'];
    const branches = [[d, w, 3000], [w, x, 5000], [x, w, 3000], [w, 'ARR', 5000]]
        .map(([dep, arr, altFt], i) => branche(i / 4, (i + 1) / 4, altFt, { nm: 20, dep, arr }));
    for (const [premier, second] of [[3000, 2800], [2800, 3000]])
        assert.deepEqual(consignes(branches, { ...surRoute(80, [0, 80]), sommets: [{ ...P(25, 3), elevFt: premier }, { ...P(65, 3), elevFt: second }] }),
            [{ sens: 'montee-tournant', icao: 'WPT', altFt: 4500 }, { sens: 'descente', icao: 'ARR', altFt: second + 1500 }]);
});
test('Altitudes à garder : une branche de longueur nulle ne supprime rien, et son posé sépare deux vols', () => {
    const route = (options) => [
        branche(0, 0.5, 4000, { arr: 'A' }), branche(0.5, 0.5, 4000, { nm: 0.4, dep: 'A', arr: 'B', ...options }), branche(0.5, 1, 4000, { dep: 'B' }),
    ];
    assert.deepEqual(consignes(route(), { sommets: [{ ...P(33, 3), elevFt: 1500 }] }), [{ sens: 'descente', icao: 'ARR', altFt: 3000 }]);
    assert.deepEqual(consignes(route({ poseEnd: true }), {
        abords: [P(0, 0), P(20, 0), P(40, 0)], sommets: [{ ...P(13, 3), elevFt: 1300 }, { ...P(27, 3), elevFt: 1300 }],
    }), [{ sens: 'descente', icao: 'B', altFt: 2800 }, { sens: 'montee', icao: 'B', altFt: 2800 }]);
});
test('Croisière trop basse dans un sens : aucune consigne de ce sens, l’alerte rouge le dit ; l’autre sens reste', () => {
    const deux = (x1, x2) => {
        const { nuit, clearance } = une(4000, { sommets: [{ ...P(x1, 3), elevFt: 3000 }, { ...P(x2, 3), elevFt: 1500 }] });
        return [clearance.level, nuit.consignes];
    };
    assert.deepEqual(deux(28, 33), ['danger', []]);
    assert.deepEqual(deux(12, 7), ['danger', []]);
    assert.deepEqual(deux(20, 33), ['danger', [{ sens: 'descente', icao: 'ARR', altFt: 3000 }]]);
});
test('Croisière trop basse au point tournant : la branche la plus basse compte, comme pour l’alerte rouge', () => {
    const { nuit, clearance } = analyse(
        [branche(0, 1 / 3, 3000, { nm: 20, arr: 'WPT' }), branche(1 / 3, 1, 5000, { nm: 40, dep: 'WPT' })],
        { ...surRoute(60, [0, 60]), sommets: [{ ...P(23, 3), elevFt: 3000 }] });
    assert.deepEqual([clearance.level, nuit.consignes], ['danger', []]);
});
const deuxBranches = (partage, [alt1, options1], [alt2, options2], sommets) => {
    const { nuit, clearance } = analyse(
        [branche(0, partage, alt1, { arr: 'WPT', ...options1 }), branche(partage, 1, alt2, { dep: 'WPT', ...options2 })],
        { sommets: sommets.map(([x, elevFt]) => ({ ...P(x, 3), elevFt })) });
    return [clearance.level, nuit.consignes];
};
const FROID_3000 = [3000, { trueFt: 2880 }], FROID_5000 = [5000, { trueFt: 4800 }];
test('FRA.5005 c) 5) [R184] : exigence tenue de justesse au point tournant, chaque branche avec sa correction, consigne gardée', () => {
    assert.deepEqual(deuxBranches(0.5, FROID_3000, FROID_5000, [[7, 1360], [20, 1350]]), ['ok', [{ sens: 'montee', icao: 'DEP', altFt: 3000 }]]);
    assert.deepEqual(deuxBranches(31 / 40, FROID_5000, FROID_3000, [[32, 1350]]), ['ok', [{ sens: 'descente', icao: 'ARR', altFt: 3000 }]]);
});
test('Altitudes à garder : exigence tenue de justesse au seul point tournant, aucune consigne', () => {
    for (const [avant, apres] of [[FROID_3000, FROID_5000], [FROID_5000, FROID_3000]])
        assert.deepEqual(deuxBranches(0.5, avant, apres, [[20, 1350]]), ['ok', []]);
});
test('FRA.5005 c) 5) [R184] : QNH plus bas après le point tournant, l’altitude de la première branche n’y suffit plus', () => {
    assert.deepEqual(deuxBranches(0.5, [3000], [5000, { trueFt: 4727, vraieA: ft => ft - 273 }], [[22, 1450]]),
        ['ok', [{ sens: 'montee-tournant', icao: 'WPT', altFt: 3300 }]]);
});
test('Croisière déjà trop basse : pas de consigne', () => {
    const descente = (altFt, elevFt) => consignes([branche(0, 1, altFt)], { sommets: [{ ...P(33, 3), elevFt }] }).map(c => c.altFt);
    assert.deepEqual(descente(4000, 3000), []);
    assert.deepEqual([descente(4000, 2501), descente(4000, 2500)], [[], [4000]]);
    assert.deepEqual(descente(3950, 2420), [3950]);
});
test('Rien sous l’exigence', () => {
    assert.deepEqual(consignes([branche(0, 1, 4000)]), []);
});
test('Sommet dans les abords seulement : pas de consigne', () => {
    assert.deepEqual(consignes([branche(0, 1, 4000)], { sommets: [{ ...P(38, 3), elevFt: 2500 }] }), []);
});
test('Altitudes à garder : montée comptée depuis le sol de départ, descente depuis le sol d’arrivée', () => {
    const sens = (x, solA) => altitudesAGarder(calc({ sommets: [{ ...P(x, 3), elevFt: 1500 }] }), [branche(0, 1, 4000)], solA).map(c => c.sens);
    const depart = frac => (frac === 0 ? 300 : 0), arrivee = frac => (frac === 1 ? 1100 : 0);
    assert.deepEqual([sens(7, () => 0), sens(7, depart), sens(7, arrivee)], [['montee'], [], ['montee']]);
    assert.deepEqual([sens(33, () => 0), sens(33, depart), sens(33, arrivee)], [['descente'], ['descente'], []]);
});

const messages = (plan, langue = 'fr') => messagesNuit(
    { clearance: null, ...plan, nuit: { points: [], illisible: false, etranger: false, consignes: [], ...plan.nuit } },
    I18N[langue], langue === 'fr').map(m => [m.niveau, m.texte.replace(/\u00a0/g, ' ')]);
const ROUGE_8_KM = { level: 'danger', minClearanceFt: 429, exigeFt: 2000, montagne: true, rayonKm: 8, belowTerrain: false };
test('Messages de nuit : hauteur trop faible à 8 km, avec l’exigence et la zone montagneuse', () => {
    assert.deepEqual(messages({ clearance: ROUGE_8_KM }), [['danger',
        'Sous la hauteur minimale de nuit : 2 000 ft exigés au-dessus du point le plus haut à 8 km, zone montagneuse (FRA.5005 c) 5)). Augmentez l\'altitude.']]);
    assert.deepEqual(messages({ clearance: { ...ROUGE_8_KM, exigeFt: 1500, montagne: false } }), [['danger',
        'Sous la hauteur minimale de nuit : 1 500 ft exigés au-dessus du point le plus haut à 8 km (FRA.5005 c) 5)). Augmentez l\'altitude.']]);
    assert.deepEqual(messages({ clearance: ROUGE_8_KM }, 'en'), [['danger',
        'Below the minimum night height: 2,000 ft required above the highest point within 8 km, mountainous area (FRA.5005 c) 5)). Climb higher.']]);
});
test('Messages de nuit : hauteur trop faible sous la route', () => {
    assert.deepEqual(messages({ clearance: { ...ROUGE_8_KM, exigeFt: 1500, montagne: false, rayonKm: null } }), [['danger',
        'Sous la hauteur minimale de nuit : 1 500 ft exigés au-dessus du relief et des obstacles sous la route (FRA.5005 c) 5)). Augmentez l\'altitude.']]);
});
test('Messages de nuit : croisière sous le relief, quel que soit le contrôle le plus défavorable', () => {
    for (const rayonKm of [8, null])
        assert.deepEqual(messages({ clearance: { ...ROUGE_8_KM, rayonKm, belowTerrain: true } }),
            [['danger', 'Altitude de croisière SOUS le relief — augmentez l\'altitude']]);
});
test('Messages de nuit : hauteur non vérifiée, avec ou sans profil ; cette ligne masque celle de l’étranger', () => {
    const attendu = [['caution', 'Hauteur de nuit non vérifiée dans un rayon de 8 km']];
    assert.deepEqual(messages({ nuit: { illisible: true } }), attendu);
    assert.deepEqual(messages({ clearance: { ...ROUGE_8_KM, level: 'caution' }, nuit: { illisible: true, etranger: true } }), attendu);
});
test('Messages de nuit : hauteur trop faible entre la CTR et 12 km, horaires à vérifier ou CTR non chargées', () => {
    const doute = { ...ROUGE_8_KM, level: 'caution', douteCtr: true };
    const [[niveau, horaires], ...suite] = messages({ clearance: doute });
    assert.deepEqual([niveau, suite], ['caution', []]);
    assert.match(horaires, /^Hauteur insuffisante si la CTR est active à l'heure du vol .* 2 000 ft exigés .* zone montagneuse .* Vérifiez les horaires de la CTR/);
    assert.match(messages({ clearance: doute, nuit: { ctrNonLue: true } })[0][1], /^Limites des CTR non chargées .*\(2 000 ft exigés/);
    assert.match(messages({ clearance: doute }, 'en')[0][1], /^Height too low if the CTR is active .* 2,000 ft required/);
    assert.match(messages({ clearance: doute, nuit: { ctrNonLue: true } }, 'en')[0][1], /^CTR boundaries not loaded/);
});
test('Messages de nuit : étranger', () => {
    assert.deepEqual(messages({ nuit: { etranger: true } }),
        [['caution', 'Obstacles non connus hors de France : hauteur de nuit vérifiée sur le relief seul']]);
});
test('Messages de nuit : altitudes à garder, les quatre formes', () => {
    const nuit = { consignes: [{ sens: 'montee', icao: 'LFLC', altFt: 4500 }, { sens: 'montee-tournant', icao: 'WPT', altFt: 900 },
        { sens: 'descente-tournant', icao: 'VALLON', altFt: 6200 }, { sens: 'descente', icao: 'LFHP', altFt: 5400 }] };
    assert.deepEqual(messages({ nuit }), [
        ['info', 'Montez à 4 500 ft avant de vous éloigner de plus de 12 km de LFLC, ou avant la limite de la CTR si elle est plus proche.'],
        ['info', 'Montez à 900 ft avant de passer WPT.'],
        ['info', 'En descente, restez à 6 200 ft ou plus jusqu\'à VALLON.'],
        ['info', 'En descente, restez à 5 400 ft ou plus jusqu\'à 12 km de LFHP, ou jusqu\'à la limite de la CTR si elle est plus proche.'],
    ]);
    assert.deepEqual(messages({ nuit }, 'en'), [
        ['info', 'Climb to 4,500 ft before going more than 12 km from LFLC, or before the CTR boundary if it is closer.'],
        ['info', 'Climb to 900 ft before passing WPT.'],
        ['info', 'On descent, stay at 6,200 ft or above until VALLON.'],
        ['info', 'On descent, stay at 5,400 ft or above until 12 km from LFHP, or until the CTR boundary if it is closer.'],
    ]);
});
test('Messages de nuit : rouge, puis ambre, puis altitudes à garder ; rien de jour', () => {
    const nuit = { etranger: true, consignes: [{ sens: 'descente', icao: 'LFLB', altFt: 7200 }] };
    assert.deepEqual(messages({ clearance: ROUGE_8_KM, nuit }).map(([niveau]) => niveau), ['danger', 'caution', 'info']);
    assert.deepEqual(messagesNuit({ nuit: null, clearance: { ...ROUGE_8_KM, minClearanceFt: 300 } }, I18N.fr, true), []);
});
test('Messages de nuit : nom du point repris de l’appelant, milliers jamais coupés en bout de ligne', () => {
    const nuit = { points: [], illisible: false, etranger: false, consignes: [{ sens: 'montee-tournant', icao: 'CHATEAU', altFt: 4500 }] };
    assert.equal(messagesNuit({ nuit }, I18N.fr, true, () => 'Château d’eau')[0].texte, 'Montez à 4\u00a0500 ft avant de passer Château d’eau.');
    const axe = messagesNuit({ nuit: { ...nuit, consignes: [] }, clearance: { ...ROUGE_8_KM, rayonKm: null } }, I18N.fr, true)[0].texte;
    assert.match(axe, /1\u00a0500 ft exigés/);
});

const planDeuxBranches = ({ nuit, solFt = 4000, terrain = null }) => ({
    legs: [{ distanceNm: 20 }, { distanceNm: 20 }],
    clearanceRegFt: nuit ? 1500 : 1000,
    elevationProfile: { points: ROUTE.map(p => ({ ...p, elevFt: solFt })) },
    zSecuBand: { terrain },
    nuit: nuit ? { points: ROUTE.map(p => ({ frac: p.frac, montagne: p.frac > 0.6 })) } : null,
});

test('Bande : aucun point à plus de 0,18 NM d’un échantillon, de −5 à +5 NM', () => {
    const e = echantillonsBande(ROUTE);
    for (const [x, y] of [[10.12, 3.37], [0.1, -4.9], [27.6, 0.6], [39.9, 4.95], [10.5, 3.12], [10.3, 3.25]])
        assert.ok(Math.min(...e.map(q => distanceNm(q.lat, q.lon, P(x, y).lat, P(x, y).lon))) <= 0.18, `${x} ${y}`);
});
test('Bande : les points de l’ancienne bande restent lus (la Z sécu ne baisse jamais)', () => {
    const cles = new Set(echantillonsBande(ROUTE).map(q => `${q.lat.toFixed(6)},${q.lon.toFixed(6)}`));
    for (const q of bandSamplePoints(ROUTE)) assert.ok(cles.has(`${q.lat.toFixed(6)},${q.lon.toFixed(6)}`));
});
test('Bande : virage serré, le secteur extérieur est lu', () => {
    const e = echantillonsBande(VIRAGE, [VIRAGE[20].frac]);
    for (const [x, y] of [[24, -1], [20.8, 0.8]])
        assert.ok(Math.min(...e.map(q => distanceNm(q.lat, q.lon, P(x, y).lat, P(x, y).lon))) <= 0.18, `${x} ${y}`);
});
test('Bande : tournant à 8 NM du départ, passé deux fois, le secteur extérieur est lu à la fraction de chaque passage', () => {
    const xy = [[0, 0], [8, 0], [3, 5], [8, 0], [0, 0]];
    const points = profil([P(0, 0), ...xy.slice(1).flatMap(([x, y], i) => Array.from({ length: 19 }, (_, k) =>
        P(xy[i][0] + (x - xy[i][0]) * (k + 1) / 19, xy[i][1] + (y - xy[i][1]) * (k + 1) / 19)))]);
    const s = P(12, -1);
    const dehors = echantillonsBande(points, [19 / 76, 38 / 76, 57 / 76]).filter(q => distanceNm(q.lat, q.lon, s.lat, s.lon) <= 0.18);
    assert.deepEqual([...new Set(dehors.map(q => q.frac))], [19 / 76, 57 / 76]);
});
test('Bande : le long de la branche suivante, aucun échantillon ne porte la fraction du tournant', () => {
    const tournant = VIRAGE[20], devant = VIRAGE[24];
    const e = echantillonsBande(VIRAGE, [tournant.frac]).filter(q => distanceNm(q.lat, q.lon, devant.lat, devant.lon) <= 0.18);
    assert.ok(e.length > 0 && e.every(q => Math.abs(q.frac - tournant.frac) > 1e-9));
});
test('Z sécu de jour : un sommet à 4 NM après le tournant ne compte que pour la seconde branche', () => {
    const terrain = echantillonsBande(ROUTE, [ROUTE[20].frac])
        .map(q => ({ ...q, elevFt: distanceNm(q.lat, q.lon, P(24, 0).lat, P(24, 0).lon) <= 0.2 ? 5000 : 0 }));
    assert.deepEqual(navLogLegs(planDeuxBranches({ nuit: false, solFt: 0, terrain })).map(r => r.zSecuFt), [1000, 6000]);
});
test('Bande : un obstacle garde sa position, lue par le contrôle à 8 km', () => {
    const obstacles = obstaclesNearRoute(ROUTE, [{ ...P(20, 4), elevFt: 1800 }], ZSECU_BAND_NM);
    assert.equal(a(calc({ obstacles }), 20).hautFt, 1800);
});
test('Z sécu de nuit [R68] : 2 000 ft sur la seule branche en montagne, 1 500 ailleurs, 1 000 le jour', () => {
    assert.deepEqual(navLogLegs(planDeuxBranches({ nuit: true })).map(r => r.zSecuFt), [5500, 6000]);
    assert.deepEqual(navLogLegs(planDeuxBranches({ nuit: false })).map(r => r.zSecuFt), [5000, 5000]);
});
