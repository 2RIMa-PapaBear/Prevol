import test from 'node:test';
import assert from 'node:assert/strict';
import { routeKey, legAltitudesFor, setLegAltitude, effectiveLegAltitudes } from '../js/leg-altitudes.js';
import { evaluateClearance, waypointFracs } from '../js/route-elevation.js';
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
    assert.equal(vide.minClearanceFt, null, 'plage sans point → neutre');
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
