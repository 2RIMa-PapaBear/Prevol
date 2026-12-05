import test from 'node:test';
import assert from 'node:assert/strict';
import { routeKey, legAltitudesFor, setLegAltitude, effectiveLegAltitudes } from '../js/leg-altitudes.js';
import {
    evaluateClearance, waypointFracs, chartTopFt, chartStepFt, flightProfilePoints,
} from '../js/route-elevation.js';
import { _legOliveText } from '../js/route-weather.js';

const mem = new Map();
globalThis.localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
};

test('leg-altitudes : stockage aligné sur la route, clé = signature', () => {
    mem.clear();
    const R = ['LFRV', 'WP1', 'LFBI'];
    assert.equal(routeKey(R), 'LFRV>WP1>LFBI');
    assert.equal(legAltitudesFor(R), null, 'rien stocké → null');

    setLegAltitude(R, 1, 3500);
    assert.deepEqual(legAltitudesFor(R), { key: routeKey(R), alts: [null, 3500] });

    setLegAltitude(R, 0, 1500.6);
    assert.deepEqual(legAltitudesFor(R).alts, [1501, 3500], 'arrondi au ft');

    setLegAltitude(R, 1, null);
    assert.deepEqual(legAltitudesFor(R).alts, [1501, null], 'Effacer = null sur CE tronçon');

    assert.equal(legAltitudesFor(['LFPO', 'LFRV']), null, 'autre route (autre clé) ignorée');
    assert.deepEqual(effectiveLegAltitudes(R, 2500), [1501, 2500], 'défaut comble les trous');
    assert.deepEqual(effectiveLegAltitudes(R, null), [1501, 2500], 'défaut absent → 2500');
    setLegAltitude(['LFPO'], 0, 2000);
    assert.equal(mem.size, 1, 'route < 2 étapes : rien écrit');
});

test('leg-altitudes : point ajouté ou retiré → les altitudes suivent la route', async () => {
    const { reportAltitudes, setLegAltitudes } = await import('../js/leg-altitudes.js');
    mem.clear();
    setLegAltitudes(['A', 'M1', 'B', 'C'], [1300, 2500, 2300]);
    assert.deepEqual(legAltitudesFor(['A', 'M1', 'X', 'B', 'C']).alts, [1300, 2500, 2500, 2300], 'branche coupée : même altitude des deux côtés');
    assert.deepEqual(legAltitudesFor(['A', 'M1', 'X', 'B', 'C']).alts, [1300, 2500, 2500, 2300], 'gardé sous la nouvelle clé');
    assert.deepEqual(legAltitudesFor(['A', 'X', 'B', 'C']).alts, [1300, 2500, 2300], 'point retiré : la plus basse des branches réunies');
    assert.equal(legAltitudesFor(['A', 'Y', 'C']), null, 'autre route : rien à reporter');
    assert.equal(reportAltitudes(['A', 'B'], [1000], ['A', 'C']), null, 'arrivée changée');
    assert.deepEqual(reportAltitudes(['A', 'B'], [1500], ['A', 'X', 'Y', 'B']), [1500, 1500, 1500]);
    mem.clear();
    setLegAltitudes(['A', 'B', 'C'], [1300, 2500]);
    setLegAltitude(['A', 'X', 'B', 'C'], 2, 3000);
    assert.deepEqual(legAltitudesFor(['A', 'X', 'B', 'C']).alts, [1300, 1300, 3000], 'réglage d’une branche après ajout : les autres gardées');
});

test('effectiveLegAltitudes : bornes et entrées invalides', () => {
    mem.clear();
    assert.equal(effectiveLegAltitudes(null, 2500), null);
    assert.equal(effectiveLegAltitudes(['LFPO'], 2500), null);
    assert.deepEqual(effectiveLegAltitudes(['LFPO', 'LFRT'], 0), [2500]);
});

test('evaluateClearance : plage frac (marge par tronçon)', () => {
    const prof = {
        points: [
            { lat: 0, lon: 0, frac: 0, elevFt: 500 },
            { lat: 0.2, lon: 0, frac: 0.5, elevFt: 3000 },
            { lat: 0.4, lon: 0, frac: 1, elevFt: 500 },
        ],
    };
    const total = evaluateClearance(prof, 4000, 1000);
    assert.equal(total.minClearanceFt, 1000);
    assert.equal(total.worstPoint.frac, 0.5);

    const halfLow = evaluateClearance(prof, 4000, 1000, null, 0, 0.25);
    assert.equal(halfLow.worstPoint.frac, 0, 'tronçon bas : le relief haut (autre tronçon) ne pollue plus');
    assert.equal(halfLow.minClearanceFt, 3500);
    assert.equal(halfLow.level, 'ok');

    const halfMid = evaluateClearance(prof, 4000, 1000, null, 0.4, 0.6);
    assert.equal(halfMid.worstPoint.frac, 0.5);

    const obstacles = [
        { topFt: 3200, frac: 0.1 },
        { topFt: 2800, frac: 0.5 },
    ];
    const oHalf = evaluateClearance(prof, 4000, 1000, obstacles, 0, 0.25);
    assert.equal(oHalf.worstObstacle.topFt, 3200, 'obstacle DANS la plage retenu');
    const oEmpty = evaluateClearance(prof, 4000, 1000, obstacles, 0.7, 1);
    assert.equal(oEmpty.worstObstacle, null, 'obstacles hors plage ignorés');

    const vide = evaluateClearance(prof, 4000, 1000, null, 2, 3);
    assert.equal(vide.minClearanceFt, null, 'plage hors route → neutre');

    const inverse = evaluateClearance(prof, 4000, 1000, null, 0.6, 0.4);
    assert.equal(inverse.worstPoint?.frac, 0.5, 'bornes inversées (route qui revient sur elle-même) : plage remise en ordre');
    const trou = evaluateClearance(prof, 3500, 1000, null, 0.55, 0.6);
    assert.equal(trou.worstPoint?.frac, 0.5, 'tronçon sans échantillon : point le plus proche, jamais « ok » par défaut');
    assert.equal(trou.level, 'caution');
});

test('waypointFracs : fracs des étapes dans le profil concaténé', () => {
    const prof = {
        points: Array.from({ length: 21 }, (_, i) => ({
            lat: i * 0.05, lon: 0, frac: i / 20, elevFt: 100,
        })),
    };
    const fr = waypointFracs(prof, [{ lat: 0, lon: 0 }, { lat: 0.5, lon: 0 }, { lat: 1, lon: 0 }]);
    assert.deepEqual(fr, [0, 0.5, 1]);
    assert.equal(waypointFracs(prof, null), null);
    assert.equal(waypointFracs(null, [{ lat: 0, lon: 0 }]), null);
});

test('olive : format une ligne Cap - Dist - Temps - Altitude', () => {
    const leg = { magHeading: 92, distanceNm: 23.4, legTimeMin: 13 };
    const all = { cap: true, dist: true, time: true };
    assert.equal(_legOliveText(leg, null, all, 2500), '092° - 23 NM - 13 min - 2500 ft');
    assert.equal(_legOliveText(leg, null, { cap: true, dist: false, time: false }, 2500), '092° - 2500 ft');
    assert.equal(_legOliveText(leg, null, { cap: false, dist: true, time: true }, 12000), '23 NM - 13 min - 12000 ft');
    assert.equal(_legOliveText({ magHeading: 5, distanceNm: 3, legTimeMin: 75 }, null, all, 1000), '005° - 3 NM - 1h15 - 1000 ft');
    assert.equal(_legOliveText(null, null, { cap: false, dist: false, time: false }, null), '', 'aucune partie → vide');
    assert.equal(_legOliveText(leg, null, all, null), '092° - 23 NM - 13 min', 'altitude absente tolérée');
});

test('cadre et échelle : +1000 ft au-dessus du plus haut, graduations multiples de 500', () => {
    assert.equal(chartTopFt(2500), 3500);
    assert.equal(chartTopFt(2300), 3500, 'arrondi au multiple de 500 supérieur');
    assert.equal(chartTopFt(14000), 15000);
    assert.equal(chartTopFt(0), 1000);
    assert.equal(chartStepFt(3500), 500);
    assert.equal(chartStepFt(1000), 500);
    assert.equal(chartStepFt(11000), 1500, 'pas multiplié quand le cadre est haut (≤ 8 graduations)');
    assert.equal(chartStepFt(15000), 2000);
});

test('flightProfilePoints : pentes 700/500, sol aux poses, survol sans descente', () => {
    const g = () => 0;
    const seg1 = { f0: 0, f1: 0.5, altFt: 2500, gsKt: 120, nm: 50, poseEnd: true };
    const pts = flightProfilePoints([seg1], g);
    assert.equal(pts.length, 4);
    assert.deepEqual(pts[0], [0, 0], 'départ au sol');
    const upNm = 2500 / 700 * 120 / 60;
    assert.ok(Math.abs(pts[1][0] - upNm / 50 * 0.5) < 1e-9, 'montée à 700 ft/min (vitesse sol 120 kt), en fraction de ROUTE');
    assert.equal(pts[1][1], 2500);
    const downNm = 2500 / 500 * 120 / 60;
    assert.ok(Math.abs(pts[2][0] - (0.5 - downNm / 50 * 0.5)) < 1e-9, 'descente à 500 ft/min');
    assert.deepEqual(pts[3], [0.5, 0], 'étape POSÉE : retour au sol');

    const survol = flightProfilePoints([
        { f0: 0, f1: 0.5, altFt: 2500, gsKt: 120, nm: 50, poseEnd: false },
        { f0: 0.5, f1: 1, altFt: 3500, gsKt: 120, nm: 50, poseEnd: true },
    ], g);
    assert.deepEqual(survol[3], [0.5, 2500], 'SURVOL : pas de descente au sol à l\'étape');
    assert.equal(survol[4][1], 3500, 'tronçon suivant : remontée au nouveau palier');
    const up2Nm = 1000 / 700 * 120 / 60;
    assert.ok(Math.abs(survol[4][0] - (0.5 + up2Nm / 50 * 0.5)) < 1e-9, 'remontée depuis l\'altitude de survol');
    assert.deepEqual(survol[6], [1, 0], 'arrivée : retour au sol');

    const court = flightProfilePoints([{ f0: 0, f1: 0.1, altFt: 9000, gsKt: 90, nm: 9, poseEnd: true }], g);
    assert.ok(court[1][0] <= 0.1 && court[2][0] >= 0 && court[1][0] >= court[2][0] - 1e-9,
        'tronçon court : montée+descence bornées au tronçon (palier réduit)');
    const quatre = flightProfilePoints([0, 1, 2, 3].map(i => (
        { f0: i / 4, f1: (i + 1) / 4, altFt: 2500, gsKt: 100, nm: 25, poseEnd: i === 3 })), g);
    const upFrac = (2500 / 700 * 100 / 60) / 100;
    assert.ok(Math.abs(quatre[1][0] - upFrac) < 1e-9, '4 tronçons : pente rapportée à la route entière (pas 4× trop longue)');
    assert.ok(quatre[2][0] - quatre[1][0] > 0.15, '4 tronçons : palier conservé (étiquette visible)');
    assert.equal(flightProfilePoints([], g), null);
    assert.equal(flightProfilePoints(null, g), null);
});

test('profileLengthKm : longueur LE LONG de la route (B2, audit 25/10), pas départ→arrivée', async () => {
    const { profileLengthKm } = await import('../js/route-elevation.js');
    const boucle = [{ lat: 48, lon: -3 }, { lat: 48, lon: -2 }, { lat: 48, lon: -3 }];
    const aller = profileLengthKm(boucle.slice(0, 2));
    assert.ok(aller > 70 && aller < 80, `1° de longitude à 48° N ≈ 74,5 km (${aller})`);
    assert.ok(Math.abs(profileLengthKm(boucle) - 2 * aller) < 1e-9, 'route en boucle : aller + retour, plus 0 km');
    assert.equal(profileLengthKm([]), 0);
    assert.equal(profileLengthKm(null), 0);
    assert.equal(profileLengthKm([{ lat: 48, lon: -3 }, { lat: null, lon: 2 }]), 0, 'point invalide ignoré');
});

test('survol du profil : altitude sur la ligne dessinée et couleur réglementaire (B10, audit 25/10)', async () => {
    const { altitudeOnProfile, clearanceColor } = await import('../js/route-elevation.js');
    const pts = [[0, 0], [0.1, 2500], [0.9, 2500], [1, 0]];
    assert.equal(altitudeOnProfile(pts, 0.05), 1250, 'en montée : interpolée, pas l\'altitude du palier');
    assert.equal(altitudeOnProfile(pts, 0.5), 2500);
    assert.ok(Math.abs(altitudeOnProfile(pts, 0.95) - 1250) < 1e-6, 'en descente');
    assert.equal(altitudeOnProfile(pts, -1), 0);
    assert.equal(altitudeOnProfile(pts, 2), 0);
    assert.equal(altitudeOnProfile(null, 0.5), null);
    assert.equal(clearanceColor(-10), '#EF4444', 'sous le relief : rouge');
    assert.equal(clearanceColor(400), '#FBBF24', 'sous la marge réglementaire 1000 ft : orange (plus de vert dès 0 ft)');
    assert.equal(clearanceColor(1200, 1500), '#FBBF24', 'marge de nuit 1500 ft');
    assert.equal(clearanceColor(1600, 1500), '#4ADE80');
});

test('waypointFracs : circuit fermé A → B → C → A, le retour est en fin de profil', () => {
    // Triangle : A(0,0) → B(0,1) → C(1,0.5) → A(0,0), points du profil dans l'ordre du vol.
    const seg = (a, b, f0, f1, n = 10) => Array.from({ length: n }, (_, i) => ({
        lat: a[0] + (b[0] - a[0]) * i / n, lon: a[1] + (b[1] - a[1]) * i / n, frac: f0 + (f1 - f0) * i / n, elevFt: 0,
    }));
    const A = [0, 0], B = [0, 1], C = [1, 0.5];
    const points = [...seg(A, B, 0, 1 / 3), ...seg(B, C, 1 / 3, 2 / 3), ...seg(C, A, 2 / 3, 1), { lat: 0, lon: 0, frac: 1, elevFt: 0 }];
    const fr = waypointFracs({ points }, [A, B, C, A].map(([lat, lon]) => ({ lat, lon })));
    assert.deepEqual(fr.map(f => Math.round(f * 100) / 100), [0, 0.33, 0.67, 1]);
});
