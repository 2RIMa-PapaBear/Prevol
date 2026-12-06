import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const doc = new EventTarget();
doc.getElementById = () => null;
globalThis.document = doc;
globalThis.window = new EventTarget();
const _ls = new Map();
globalThis.localStorage = {
    getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
    setItem: (k, v) => _ls.set(k, String(v)),
    removeItem: (k) => _ls.delete(k),
};
const _realSetTimeout = globalThis.setTimeout;
const _realSetInterval = globalThis.setInterval;
let fp, engine;
globalThis.setTimeout = () => 0;
globalThis.setInterval = () => 0;
try {
    fp = await import('../js/flight-planner.js');
    engine = await import('../js/engine.js');
} finally {
    globalThis.setTimeout = _realSetTimeout;
    globalThis.setInterval = _realSetInterval;
}
const T = (h, m) => new Date(Date.UTC(2026, 5, 21, h, m, 0));
const TIMES = { dawn: T(3, 14), sunrise: T(4, 0), sunset: T(21, 30), dusk: T(22, 16) };
globalThis.SunCalc = { getTimes: () => ({ ...TIMES }) };
const { memoSet } = await import('../js/core.js');
memoSet('LFRV', { icao: 'LFRV', lat: 47.72, lon: -2.75 });

describe('B1 — réserves réglementaires jour/nuit (ancres)', () => {
    test('Arrêté du 24/07/1991 § 5.6.4, arrêté OPS-ULM art. 4.1.4 : localReserveMin : 30 jour / 45 nuit / 15 ULM jour / 45 ULM nuit', () => {
        assert.equal(fp.localReserveMin({}, false), 30);
        assert.equal(fp.localReserveMin({}, true), 45);
        assert.equal(fp.localReserveMin({ isULM: true }, false), 15);
        assert.equal(fp.localReserveMin({ isULM: true }, true), 45);
        assert.equal(fp.regulatoryReserveMin({ isNight: true }), 45);
    });
});

describe('B1 — computeLocalFuelDevis(tripMin, ac, isNight)', () => {
    const ac = { fuelBurnLph: 25, unusableFuelL: 6 };
    test('Arrêté du 24/07/1991 § 5.6.4 : jour (et rétrocompatibilité sans 3ᵉ argument) : réserve 30 min', () => {
        const d = fp.computeLocalFuelDevis(60, ac, false);
        assert.equal(d.reserveBaseMin, 30);
        assert.equal(d.reserveL, 12.5);
        assert.equal(d.totalL, 47.7);
        const d2 = fp.computeLocalFuelDevis(60, ac);
        assert.equal(d2.reserveBaseMin, 30);
    });
    test('Arrêté du 24/07/1991 § 5.6.4 : nuit : réserve finale 45 min — l\'écart B1 comblé (+6,3 L ici)', () => {
        const n = fp.computeLocalFuelDevis(60, ac, true);
        assert.equal(n.reserveBaseMin, 45);
        assert.equal(n.reserveMin, 45);
        assert.equal(n.reserveL, 18.8);
        assert.equal(n.totalL, 54.0);
        assert.ok(n.totalL > fp.computeLocalFuelDevis(60, ac, false).totalL);
    });
});

describe('B1 — localFlightIsNight(icao, tripMin, nowMs)', () => {
    test('vol de jour entier → false', () => {
        assert.equal(fp.localFlightIsNight('LFRV', 60, T(12, 0)), false);
    });
    test('Règlement (UE) 923/2012 art. 2 : décollage 21:30Z + 60 min : l\'arrivée 22:30 dépasse le crépuscule 22:16 → true', () => {
        assert.equal(fp.localFlightIsNight('LFRV', 60, T(21, 30)), true);
    });
    test('Règlement (UE) 923/2012 art. 2 : départ de nuit (23:00Z) → true ; avant l\'aube (02:00Z) → true', () => {
        assert.equal(fp.localFlightIsNight('LFRV', 30, T(23, 0)), true);
        assert.equal(fp.localFlightIsNight('LFRV', 30, T(2, 0)), true);
    });
    test('terrain inconnu → false (devis jour, bannière crépuscules garde-fou)', () => {
        assert.equal(fp.localFlightIsNight('ZZZZ', 60, T(21, 30)), false);
    });
});

describe('Audit 06/12, P2-6 — heure du vol local', () => {
    test('Règlement (UE) 923/2012 art. 2 : vol local prévu à 21:30Z, préparé à 12:00Z → jugé à 21:30Z, donc de nuit (réserve 45 min)', async () => {
        const { state } = await import('../js/core.js');
        const avant = { p: state.planDepartHour, h: state.manualTargetHour, l: state.lastParsed };
        try {
            state.lastParsed = null; state.manualTargetHour = null; state.planDepartHour = 21.5;
            const h = fp.heureDuVolMs(T(12, 0).getTime());
            assert.equal(h, T(21, 30).getTime());
            assert.equal(fp.localFlightIsNight('LFRV', 60, h), true);
            assert.equal(fp.localFlightIsNight('LFRV', 60, T(12, 0)), false, 'à l’heure de préparation, le même vol serait de jour');
        } finally { state.planDepartHour = avant.p; state.manualTargetHour = avant.h; state.lastParsed = avant.l; }
    });
    test('R109 : l’heure choisie sur le TAF passe avant le départ prévu ; sans l’une ni l’autre, maintenant', async () => {
        const { heureReferenceVol } = await import('../js/notam-hazards.js');
        const taf = { isMetar: false, startYear: 2026, startMonth: 6, startDay: 21 };
        const now = T(12, 0).getTime();
        assert.equal(heureReferenceVol(now, taf, 22, 15), T(22, 0).getTime());
        assert.equal(heureReferenceVol(now, taf, null, 15), T(15, 0).getTime());
        assert.equal(heureReferenceVol(now, { isMetar: true }, 22, null), now, 'un METAR n’a pas d’heure choisie');
        assert.equal(heureReferenceVol(now, null, null, null), now);
    });
});

describe('B1 — engine.flightIsNight(dep, dest, depMs, durMin)', () => {
    const dep = { lat: 47.2, lon: -1.6 };
    const dest = { lat: 48.7, lon: 2.4 };
    test('départ et arrivée de jour → false', () => {
        assert.equal(engine.flightIsNight(dep, dest, T(12, 0), 60), false);
    });
    test('Règlement (UE) 923/2012 art. 2 : arrivée estimée après le crépuscule → true (le cas B1 : 21:00 + 90 min = 22:30)', () => {
        assert.equal(engine.flightIsNight(dep, dest, T(21, 0), 90), true);
    });
    test('Règlement (UE) 923/2012 art. 2 : départ de nuit → true même si l\'arrivée est de jour (aube)', () => {
        assert.equal(engine.flightIsNight(dep, dest, T(2, 30), 120), true);
    });
    test('SunCalc indisponible → null (la saisie manuelle reprend la main)', () => {
        const had = globalThis.SunCalc;
        delete globalThis.SunCalc;
        assert.equal(engine.flightIsNight(dep, dest, T(21, 0), 90), null);
        globalThis.SunCalc = had;
    });
    test('ancre isAeroNight sur les mêmes bornes stubbées', () => {
        assert.equal(engine.isAeroNight(47.2, -1.6, T(12, 0)), false);
        assert.equal(engine.isAeroNight(47.2, -1.6, T(23, 0)), true);
    });
});
