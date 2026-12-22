import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
const _ls = new Map();
globalThis.localStorage = {
    getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
    setItem: (k, v) => _ls.set(k, String(v)),
    removeItem: (k) => _ls.delete(k),
};

const { pressureAltitude, isaTemp, densityAltitude, evaluateDensityAltitude, getDaThreshold, setDaThreshold } =
    await import('../js/density-altitude.js');

describe('density-altitude — formules documentées', () => {

    test('pressureAltitude : PA = élévation + 27,3 × (1013,25 − QNH), pente 27,3 ft/hPa (m10, audit 23/10)', () => {
        assert.equal(pressureAltitude(2000, 1013.25), 2000);
        assert.equal(pressureAltitude(0, 983.25), 819);
        assert.equal(pressureAltitude(500, 1033.25), -46);
    });

    test('isaTemp : 15 °C au niveau mer, −1,98 °C par 1000 ft', () => {
        assert.equal(isaTemp(0), 15);
        assert.ok(Math.abs(isaTemp(1000) - 13.02) < 1e-9);
        assert.ok(Math.abs(isaTemp(2000) - 11.04) < 1e-9);
        assert.ok(Math.abs(isaTemp(5000) - 5.1) < 1e-9);
    });

    test("densityAltitude : exemple du commentaire (2000 ft, QNH 1013, OAT 30 °C)", () => {
        const r = densityAltitude(2000, 1013, 30);
        assert.ok(Math.abs(r.pa - 2006.825) < 1e-9);
        assert.ok(Math.abs(r.isaT - 11.0264865) < 1e-6);
        assert.ok(Math.abs(r.da - 4260.8784) < 0.01);
        assert.equal(r.oat, 30);
        assert.ok(r.da > 3000);
    });

    test('densityAltitude : entrées nulles ou non numériques → null', () => {
        assert.equal(densityAltitude(null, 1013, 20), null);
        assert.equal(densityAltitude(2000, null, 20), null);
        assert.equal(densityAltitude(2000, '', 20), null, 'QNH vide (METAR sans groupe Q) → null, pas ~27 000 ft');
        assert.equal(densityAltitude(2000, 1013, null), null);
        assert.equal(densityAltitude(2000, NaN, 20), null);
        assert.equal(densityAltitude(2000, 1013, undefined), null);
        assert.equal(densityAltitude(2000, 1013, 'abc'), null);
    });
});

describe('density-altitude — évaluation du risque', () => {

    test('Estimation Prévol [R189] : evaluateDensityAltitude, seuils ok / caution / danger (défaut 3000 ft, +1500)', () => {
        assert.equal(evaluateDensityAltitude(2999).level, 'ok');
        assert.equal(evaluateDensityAltitude(3000).level, 'caution', 'borne basse inclusive');
        assert.equal(evaluateDensityAltitude(4499).level, 'caution');
        assert.equal(evaluateDensityAltitude(4500).level, 'danger', '3000 + 1500 = 4500, borne inclusive');
        assert.equal(evaluateDensityAltitude(0).level, 'ok');
    });

    test('evaluateDensityAltitude : message en français avec DA arrondie', () => {
        const r = evaluateDensityAltitude(4260.785762);
        assert.equal(r.level, 'caution');
        assert.ok(r.message.includes('4261 ft'), `message: ${r.message}`);
        assert.ok(r.message.includes('surveiller'));
        const d = evaluateDensityAltitude(5123.6);
        assert.equal(d.level, 'danger');
        assert.ok(d.message.includes('5124 ft'), 'Math.round(5123,6) = 5124');
        assert.ok(d.message.includes('ÉLEVÉE'));
    });

    test('evaluateDensityAltitude : entrées invalides → null', () => {
        assert.equal(evaluateDensityAltitude(null), null);
        assert.equal(evaluateDensityAltitude(NaN), null);
        assert.equal(evaluateDensityAltitude('abc'), null);
    });

    test('getDaThreshold / setDaThreshold : défaut 3000, persistance, valeur aberrante', () => {
        assert.equal(getDaThreshold(), 3000);
        setDaThreshold(2500);
        assert.equal(getDaThreshold(), 2500);
        assert.equal(evaluateDensityAltitude(2600).level, 'caution');
        setDaThreshold('pas-un-nombre');
        assert.equal(getDaThreshold(), 3000);
    });
});
