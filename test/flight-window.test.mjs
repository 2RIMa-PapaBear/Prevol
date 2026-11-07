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
let computeFlightWindow;
globalThis.setTimeout = () => 0;
globalThis.setInterval = () => 0;
try {
    ({ computeFlightWindow } = await import('../js/flight-window.js'));
} finally {
    globalThis.setTimeout = _realSetTimeout;
    globalThis.setInterval = _realSetInterval;
}
const T = (h, m, s = 0) => new Date(Date.UTC(2026, 5, 21, h, m, s));
const TIMES = { dawn: T(3, 14), sunrise: T(4, 0), sunset: T(21, 30), dusk: T(22, 16) };
globalThis.SunCalc = { getTimes: () => ({ ...TIMES }) };

describe('computeFlightWindow — nuit la plus prudente (décision pilote 07/11/2026)', () => {
    test('Règlement (UE) 923/2012 art. 2 : aeroStart = max(aube, lever − 30), aeroEnd = min(crépuscule, coucher + 30)', () => {
        const w = computeFlightWindow(47.2, -1.6, T(12, 0));
        assert.equal(w.aeroStart.getTime(), T(3, 30).getTime());
        assert.equal(w.aeroEnd.getTime(), T(22, 0).getTime());
        assert.equal(w.civil, true);
    });

    test('statuts : before avant l\'aube, open dans la fenêtre, night après le crépuscule', () => {
        const before = computeFlightWindow(47.2, -1.6, T(2, 0));
        assert.equal(before.status, 'before');
        assert.equal(before.minutesLeft, Math.round((T(3, 30) - T(2, 0)) / 60000));
        const open = computeFlightWindow(47.2, -1.6, T(12, 0));
        assert.equal(open.status, 'open');
        assert.equal(open.minutesLeft, Math.round((T(22, 0) - T(12, 0)) / 60000));
        assert.equal(computeFlightWindow(47.2, -1.6, T(23, 0)).status, 'night');
    });

    test('« closing » dans la dernière demi-heure de jour', () => {
        assert.equal(computeFlightWindow(47.2, -1.6, T(21, 58)).status, 'closing');
        assert.equal(computeFlightWindow(47.2, -1.6, T(21, 29)).status, 'open');
        assert.equal(computeFlightWindow(47.2, -1.6, T(21, 59, 30)).status, 'night');
    });

    test('repli « heures aéro » ±30 min si dawn/dusk indisponibles (haute latitude)', () => {
        globalThis.SunCalc = { getTimes: () => ({ ...TIMES, dawn: new Date('invalide'), dusk: new Date('invalide') }) };
        const w = computeFlightWindow(70, 20, T(12, 0));
        assert.equal(w.aeroStart.getTime(), T(3, 30).getTime());
        assert.equal(w.aeroEnd.getTime(), T(22, 0).getTime());
        assert.equal(w.civil, false);
    });

    test('SunCalc absent ou coordonnées nulles → null', () => {
        const had = globalThis.SunCalc;
        delete globalThis.SunCalc;
        assert.equal(computeFlightWindow(47.2, -1.6, T(12, 0)), null);
        globalThis.SunCalc = had;
        assert.equal(computeFlightWindow(null, null, T(12, 0)), null);
    });
});
