import test from 'node:test';
import assert from 'node:assert/strict';
import { _distToRouteNm } from '../js/route-weather.js';

const NM_PER_DEG_LAT = 60;
const cosDeg = d => Math.cos(d * Math.PI / 180);
const ROUTE_NS = [[47, -3, 'CCCC'], [49, -3, 'DDDD']];
const ROUTE_EW_1DEG = [[47, -1.5, 'AAAA'], [47, -0.5, 'BBBB']];
const ROUTE_EW_SHORT = [[47, -1, 'AAAA'], [47, -3, 'BBBB']];
const ROUTE_2LEGS = [[47, -1, 'AAAA'], [47, -3, 'EEEE'], [49, -3, 'DDDD']];

test('couloir isotrope : 36 NM vrais vers l\'est et vers le nord → même distance', () => {
    const lonOff = 36 / (NM_PER_DEG_LAT * cosDeg(48));
    const dEast = _distToRouteNm(48, -3 + lonOff, ROUTE_NS);
    const dNorth = _distToRouteNm(47.6, -1, ROUTE_EW_1DEG);
    assert.ok(Math.abs(dEast - dNorth) < 0.3, `dEast=${dEast.toFixed(2)} dNorth=${dNorth.toFixed(2)}`);
    for (const d of [dEast, dNorth]) {
        assert.ok(d > 35 && d < 37, `distance attendue dans [35, 37], obtenue ${d.toFixed(2)}`);
    }
});

test('régression du METAR masqué : station 44 NM à l\'est désormais incluse', () => {
    const lonOff = 44 / (NM_PER_DEG_LAT * cosDeg(48));
    const d = _distToRouteNm(48, -3 + lonOff, ROUTE_NS);
    assert.ok(d < 48, `44 NM doit être dans le couloir 48 NM, obtenu ${d.toFixed(2)}`);
    assert.ok(d > 43 && d < 45, `distance attendue ~44, obtenue ${d.toFixed(2)}`);
});

test('écart latéral exact sur un méridien : 0,2° de longitude = 8,03 NM à 48°N', () => {
    const d = _distToRouteNm(48, -3.2, ROUTE_NS);
    const expected = NM_PER_DEG_LAT * cosDeg(48) * 0.2;
    assert.ok(Math.abs(d - expected) < 0.15, `attendu ${expected.toFixed(2)}, obtenu ${d.toFixed(2)}`);
});

test('au-delà des extrémités : distance orthodromique à l\'aérodrome le plus proche', () => {
    const halfDegLonNm = NM_PER_DEG_LAT * cosDeg(47) * 0.5;
    const dBeyondB = _distToRouteNm(47, -3.5, ROUTE_EW_SHORT);
    assert.ok(Math.abs(dBeyondB - halfDegLonNm) < 0.2, `au-delà de B : attendu ${halfDegLonNm.toFixed(2)}, obtenu ${dBeyondB.toFixed(2)}`);
    const dBeforeA = _distToRouteNm(47, -0.5, ROUTE_EW_SHORT);
    assert.ok(Math.abs(dBeforeA - halfDegLonNm) < 0.2, `derrière A : attendu ${halfDegLonNm.toFixed(2)}, obtenu ${dBeforeA.toFixed(2)}`);
});

test('route multi-tronçons : minimum sur les deux jambes', () => {
    const dNearLeg2 = _distToRouteNm(48, -3.2, ROUTE_2LEGS);
    assert.ok(Math.abs(dNearLeg2 - NM_PER_DEG_LAT * cosDeg(48) * 0.2) < 0.15,
        `attendu ~8,03, obtenu ${dNearLeg2.toFixed(2)}`);
    const dNearLeg1 = _distToRouteNm(47.1, -2, ROUTE_2LEGS);
    assert.ok(dNearLeg1 > 5.5 && dNearLeg1 < 6.5, `attendu ~6, obtenu ${dNearLeg1.toFixed(2)}`);
});
test('diversionSegment : tracé pointillé arrivée → dégagement', async () => {
    const { diversionSegment } = await import('../js/route-weather.js');
    const pts = [[47.6, -2.7, 'LFRV'], [46.7, -1.4, 'LFRI'], [47.1, -1.6, 'LFRS']];
    const coords = (c) => (c === 'LFRN' ? { lat: 48.07, lon: -1.73 } : null);
    const s = diversionSegment(pts, 'lfrn', coords);
    assert.deepEqual(s.from, [47.1, -1.6], 'part de la destination');
    assert.deepEqual(s.to, [48.07, -1.73]);
    assert.equal(s.icao, 'LFRN');
    assert.equal(s.destIcao, 'LFRS');
    assert.equal(diversionSegment(pts, null, coords), null, 'sans dégagement');
    assert.equal(diversionSegment(pts, 'LFRS', coords), null, 'dégagement = destination');
    assert.equal(diversionSegment(pts, 'LFZZ', coords), null, 'terrain sans coordonnées');
    assert.equal(diversionSegment([pts[0]], 'LFRN', coords), null, 'route incomplète');
});
