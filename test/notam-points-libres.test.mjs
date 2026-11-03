import test from 'node:test';
import assert from 'node:assert/strict';
import { zonesPointsLibres } from '../js/notam.js';
import { ajouterZonesPib } from '../worker/fusion-pib.mjs';

const R = 3440.1, rad = d => d * Math.PI / 180;
const distNm = (a, b) => {
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
        + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
};
// Point décalé de `nm` perpendiculairement au tronçon a→b, à la fraction f.
const decale = (a, b, f, nm) => {
    const p = { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f };
    const k = Math.cos(rad(p.lat));
    const dx = (b.lon - a.lon) * k, dy = b.lat - a.lat, n = Math.hypot(dx, dy);
    return { lat: p.lat + (dx / n) * nm / 60, lon: p.lon - (dy / n) * nm / 60 / k };
};
const couvert = (zones, p) => zones.some(z => distNm(z, p) <= z.radiusNm);
const verifierCouloir = (zones, a, b, demi = 15) => {
    for (let f = 0; f <= 1; f += 0.05)
        for (const s of [-1, 1])
            assert.ok(couvert(zones, decale(a, b, f, s * demi)), `point à ${demi} NM non couvert (f=${f.toFixed(2)})`);
};

const PTS = {
    LFRN: { lat: 48.07, lon: -1.73, free: false },
    WP1: { lat: 47.60, lon: -2.40, free: true },
    LFRV: { lat: 47.72, lon: -2.72, free: false },
    LFRD: { lat: 48.59, lon: -2.08, free: false },
};
const coordOf = c => PTS[c] || null;

test('N5 (audit 27/10) : demi-couloir NOTAM de 15 NM couvert autour d\'un point libre', () => {
    const zones = zonesPointsLibres(['LFRN', 'WP1', 'LFRV'], coordOf);
    assert.ok(zones.length >= 2 && zones.length <= 12);
    verifierCouloir(zones, PTS.LFRN, PTS.WP1);
    verifierCouloir(zones, PTS.WP1, PTS.LFRV);
});

test('N5 : aucune zone quand la route n\'a que des codes OACI', () => {
    assert.deepEqual(zonesPointsLibres(['LFRN', 'LFRD'], coordOf), []);
});

test('N5 : au-delà du budget de cercles, le rayon grandit et le couloir reste couvert', () => {
    const pts = { A: { lat: 43.0, lon: -1.5, free: false } };
    const route = ['A'];
    for (let i = 1; i <= 8; i++) { pts[`W${i}`] = { lat: 43 + i * 0.75, lon: -1.5 + i * 0.6, free: true }; route.push(`W${i}`); }
    const zones = zonesPointsLibres(route, c => pts[c], { max: 12 });
    assert.ok(zones.length <= 12);
    assert.ok(zones[0].radiusNm > 20);
    for (let i = 0; i + 1 < route.length; i++) verifierCouloir(zones, pts[route[i]], pts[route[i + 1]]);
});

const notam = id => ({ id: String(id), qLine: { traffic: 'V' } });
const pibRoute = {
    pibUid: 'route',
    listnotams: {
        ADDep: { procedures: [notam(1)] }, ADDes: { balisage: [notam(2)] },
        ADDeg: [], ADSur: [], Other: [], FIR: {},
    },
};

test('N5 : les NOTAM de zone rejoignent le PIB de route, départ et arrivée conservés', () => {
    const zone = { listnotams: { ADSur: [{ code: 'LFXX', procedures: [notam(3), notam(1)] }], Other: [], FIR: {} } };
    const p = ajouterZonesPib(pibRoute, [zone, null]);
    assert.deepEqual(p.listnotams.ADDep, pibRoute.listnotams.ADDep);
    assert.deepEqual(p.listnotams.ADDes, pibRoute.listnotams.ADDes);
    assert.deepEqual(p.listnotams.ADSur.procedures.map(n => n.id), ['3', '1']);
    assert.equal(p.pibUid, 'route');
});

test('N5 : sans zone exploitable, le PIB de route est rendu tel quel', () => {
    assert.equal(ajouterZonesPib(pibRoute, [null, {}]), pibRoute);
});

test('N5 : le relais filtre les zones invalides et plafonne leur nombre', async () => {
    const { validerParamsNotam } = await import('../worker/index.js');
    const z = { lat: '4736N', long: '00224W', radiusNm: 20 };
    const p = validerParamsNotam({ route: ['LFRN', 'LFRV'], zones: [z, { lat: 'x', long: '00224W' }, ...Array(20).fill(z)] });
    assert.equal(p.zones.length, 12);
    assert.deepEqual(p.zones[0], z);
    const legs = Array.from({ length: 24 }, () => ['LFRN', 'LFRV']);
    assert.equal(validerParamsNotam({ route: ['LFRN', 'LFRV'], legs, zones: Array(12).fill(z) }).zones.length, 12);
    assert.equal(validerParamsNotam({ route: ['LFRN', 'LFRV'], legs: Array(40).fill(['LFRN', 'LFRV']), zones: [z] }).zones.length, 1);
});
