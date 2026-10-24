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
const T = (h, m) => new Date(Date.UTC(2026, 5, 21, h, m, 0));
const TIMES = { dawn: T(3, 14), sunrise: T(4, 0), sunset: T(21, 30), dusk: T(22, 16) };
globalThis.SunCalc = { getTimes: () => ({ ...TIMES }) };

describe('computeFlightWindow — crépuscules civils (M6, audit 27/09)', () => {
    test('aeroStart/aeroEnd = aube et fin de crépuscule civils, PAS lever/coucher ±30 min', () => {
        const w = computeFlightWindow(47.2, -1.6, T(12, 0));
        assert.equal(w.aeroStart.getTime(), TIMES.dawn.getTime());
        assert.equal(w.aeroEnd.getTime(), TIMES.dusk.getTime());
        assert.equal(w.civil, true);
        assert.notEqual(w.aeroStart.getTime(), T(3, 30).getTime());
        assert.notEqual(w.aeroEnd.getTime(), T(22, 0).getTime());
    });

    test('statuts : before avant l\'aube, open dans la fenêtre, night après le crépuscule', () => {
        const before = computeFlightWindow(47.2, -1.6, T(2, 0));
        assert.equal(before.status, 'before');
        assert.equal(before.minutesLeft, Math.round((TIMES.dawn - T(2, 0)) / 60000));
        const open = computeFlightWindow(47.2, -1.6, T(12, 0));
        assert.equal(open.status, 'open');
        assert.equal(open.minutesLeft, Math.round((TIMES.dusk - T(12, 0)) / 60000));
        assert.equal(computeFlightWindow(47.2, -1.6, T(23, 0)).status, 'night');
    });

    test('« closing » dans la dernière demi-heure de jour civil', () => {
        assert.equal(computeFlightWindow(47.2, -1.6, T(21, 59)).status, 'closing');
        assert.equal(computeFlightWindow(47.2, -1.6, T(21, 30)).status, 'open');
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
