import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const doc = new EventTarget();
doc.getElementById = () => null;
globalThis.document = doc;
globalThis.window = new EventTarget();
globalThis.localStorage = {
    getItem: () => null, setItem: () => {}, removeItem: () => {},
};

const fp = await import('../js/flight-planner.js');

describe('M4 — trueCruiseAltitude(cruiseFt, qnh, oat)', () => {
    test('le cas de l\'audit : FL055, QNH 985, ISA−15 → vraie ≈ 4399 ft (−1101 ft)', () => {
        const oat = (15 - 1.98 * 5.5) - 15;
        const tc = fp.trueCruiseAltitude(5500, 985, oat, 'METAR LFLP');
        assert.equal(tc.qnhPenaltyFt, 771);
        assert.equal(tc.tempPenaltyFt, 330);
        assert.equal(tc.trueFt, 4399);
        assert.equal(tc.source, 'METAR LFLP');
    });
    test('QNH haut / air chaud : AUCUN crédit (sens pénalisant seul)', () => {
        const isa = 15 - 1.98 * 5.5;
        const tc = fp.trueCruiseAltitude(5500, 1030, isa + 10, null);
        assert.equal(tc.qnhPenaltyFt, 0);
        assert.equal(tc.tempPenaltyFt, 0);
        assert.equal(tc.trueFt, 5500);
        assert.equal(tc.source, null);
    });
    test('QNH 1013 ISA : aucune correction ; entrées inconnues → aucune', () => {
        const tc0 = fp.trueCruiseAltitude(3500, 1013.25, 15 - 1.98 * 3.5);
        assert.equal(tc0.trueFt, 3500);
        const tcNull = fp.trueCruiseAltitude(3500, null, null);
        assert.equal(tcNull.trueFt, 3500);
        assert.equal(tcNull.source, null);
    });
    test('QNH seul connu (température absente) : correction calage seule', () => {
        const tc = fp.trueCruiseAltitude(4500, 990, null);
        assert.equal(tc.qnhPenaltyFt, Math.round(27.3 * 23.25));
        assert.equal(tc.tempPenaltyFt, 0);
        assert.equal(tc.trueFt, 4500 - 635);
    });
});
