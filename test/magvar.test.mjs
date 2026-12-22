import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
};
let DEC = 1.5;
globalThis.window = { geomag: { field: () => ({ declination: DEC }) } };

const { trueToMagnetic, magneticToTrue, getMagneticDeclination, injectMagvar, getDeclinationForIcao, _clearSessionCache } =
    await import('../js/magvar.js');

describe('magvar : conversions cap vrai ↔ magnétique (D3, audit 25/10)', () => {
    beforeEach(() => { store.clear(); _clearSessionCache(); DEC = 1.5; });

    test('déclinaison Est : magnétique = vrai − déclinaison', () => {
        assert.equal(trueToMagnetic(90, 47.6, -2.7), 88.5);
        assert.equal(magneticToTrue(88.5, 47.6, -2.7), 90);
    });

    test('déclinaison Ouest et passage par le nord', () => {
        DEC = -2;
        assert.equal(trueToMagnetic(359, 10.11, 20.22), 1);
        assert.equal(magneticToTrue(1, 10.11, 20.22), 359);
        DEC = 3;
        assert.equal(trueToMagnetic(1, 30.33, 40.44), 358);
    });

    test('cap absent → null ; position absente → déclinaison inconnue (null), jamais 0', () => {
        assert.equal(trueToMagnetic(null, 47, -2), null);
        assert.equal(magneticToTrue(undefined, 47, -2), null);
        assert.equal(getMagneticDeclination(null, -2), null);
        assert.equal(getMagneticDeclination(47, NaN), null);
    });

    test('déclinaison mise en cache par position (localStorage) avec horodatage', () => {
        getMagneticDeclination(48.01, -3.02);
        const cache = JSON.parse(store.get('magvar-cache-v2'));
        assert.equal(cache['48.01,-3.02'].v, 1.5);
        assert.ok(Number.isFinite(cache['48.01,-3.02'].ts));
    });

    test('entrée de cache périmée (> 30 j) purgée à la lecture', () => {
        store.set('magvar-cache-v2', JSON.stringify({ '11.00,22.00': { v: 9, ts: Date.now() - 31 * 86400e3 } }));
        DEC = 0.7;
        assert.equal(getMagneticDeclination(11, 22), 0.7, 'valeur périmée ignorée, recalcul geomag');
    });

    test('injectMagvar : valeur officielle prioritaire pour le terrain', () => {
        injectMagvar('lfzz', -0.4);
        assert.equal(getDeclinationForIcao('LFZZ'), -0.4);
        injectMagvar('LFZY', NaN);
        assert.equal(JSON.parse(store.get('magvar-cache-v2')).LFZY, undefined, 'NaN refusé');
    });
});

describe('magvar : point sans OACI ni coordonnées en mémoire (M8, audit 27/10)', () => {
    beforeEach(() => { store.clear(); _clearSessionCache(); DEC = 1.5; });
    test('repli WMM sur les coordonnées fournies au lieu de 0', () => {
        DEC = -0.7;
        assert.equal(getDeclinationForIcao('', { lat: 47.6, lon: -2.7 }), -0.7);
        assert.equal(getDeclinationForIcao('XPOINT', { lat: 47.61, lon: -2.71 }), -0.7);
    });
    test('sans OACI ni coordonnées : inconnue (null)', () => {
        assert.equal(getDeclinationForIcao(''), null);
        assert.equal(getDeclinationForIcao(null, { lat: NaN, lon: 1 }), null);
    });
    test('modèle magnétique non chargé : null, et aucune conversion de cap', () => {
        const geomag = globalThis.window.geomag;
        delete globalThis.window.geomag;
        try {
            assert.equal(getDeclinationForIcao('XSANS', { lat: 12.34, lon: 56.78 }), null);
            assert.equal(trueToMagnetic(90, 12.34, 56.78), null);
            assert.equal(magneticToTrue(90, 12.34, 56.78), null);
        } finally { globalThis.window.geomag = geomag; }
    });
});

describe('magvar : point libre déplacé (déclinaison suivie par position, pas par code)', () => {
    beforeEach(() => { store.clear(); _clearSessionCache(); });

    test('un point libre « LAC » déplacé de Brest en Corse prend la déclinaison de sa nouvelle position', async () => {
        const { memoSet } = await import('../js/core.js');
        const geomagAvant = globalThis.window.geomag;
        globalThis.window.geomag = { field: (lat, lon) => ({ declination: 0.6 + 0.25 * lon }) };
        try {
            memoSet('LAC', { lat: 48.4, lon: -4.5, freeWp: true });
            assert.equal(getDeclinationForIcao('LAC'), 0.6 + 0.25 * -4.5);
            memoSet('LAC', { lat: 42.7, lon: 9.4, freeWp: true });
            assert.equal(getDeclinationForIcao('LAC'), 0.6 + 0.25 * 9.4);
            _clearSessionCache();
            assert.equal(getDeclinationForIcao('LAC'), 0.6 + 0.25 * 9.4);
        } finally {
            globalThis.window.geomag = geomagAvant;
        }
    });
});

describe('Cache de déclinaison : une seule clé, celle que lit magvar.js', () => {
    test('app.js n\'écrit plus l\'ancienne clé « magvar-cache » que rien ne relit', async () => {
        const { readFileSync } = await import('node:fs');
        const src = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
        assert.doesNotMatch(src, /['"]magvar-cache['"]/);
    });
});
