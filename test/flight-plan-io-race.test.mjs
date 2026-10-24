import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
const doc = new EventTarget();
doc.getElementById = () => null;
const win = new EventTarget();
globalThis.document = doc;
globalThis.window = win;

const _ls = new Map();
globalThis.localStorage = {
    getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
    setItem: (k, v) => _ls.set(k, String(v)),
    removeItem: (k) => _ls.delete(k),
};
const _realSetTimeout = globalThis.setTimeout;
const _realSetInterval = globalThis.setInterval;
const _sansTimers = (fn) => {
    globalThis.setTimeout = () => 0;
    globalThis.setInterval = () => 0;
    try { return fn(); } finally {
        globalThis.setTimeout = _realSetTimeout;
        globalThis.setInterval = _realSetInterval;
    }
};
let restorePlan;
globalThis.setTimeout = () => 0;
globalThis.setInterval = () => 0;
try {
    await import('../js/regional-map.js');
    ({ restorePlan } = await import('../js/flight-plan-io.js'));
} finally {
    globalThis.setTimeout = _realSetTimeout;
    globalThis.setInterval = _realSetInterval;
}
const { state } = await import('../js/core.js');
const { getAirportByICAO } = await import('../js/ui-module.js');

describe('Import de plan avant initialisation de la carte (fiche 19)', () => {

    test('restorePlan : les etapes libres entrent dans state.route (ordre du fichier)', () => {
        const plan = {
            app: 'metar-taf-visualiseur', version: 1,
            dep: 'ABCD', dest: 'EFGH',
            wps: [{ name: 'Repere un', lat: 47.6, lon: -3.1 }, { name: 'Balise', lat: 48.1, lon: -2.2 }],
        };
        let ok = false;
        _sansTimers(() => { ok = restorePlan(plan, null); });
        assert.equal(ok, true, "l'import doit reussir");
        assert.deepEqual(state.route, ['ABCD', 'REPERE', 'BALISE', 'EFGH'],
            'route complete : les reperes libres ne sont plus filtres en silence');
    });

    test('les reperes sont enregistres au registre (coordonnees fideles au fichier)', () => {
        const r1 = getAirportByICAO('REPERE');
        assert.ok(r1, 'REPERE resout via le registre enrichi');
        assert.equal(r1.freeWp, true);
        assert.equal(r1.lat, 47.6);
        assert.equal(r1.lon, -3.1);
        assert.equal(r1.name, 'Repere un');
        const r2 = getAirportByICAO('BALISE');
        assert.ok(r2, 'BALISE resout aussi');
        assert.equal(r2.lat, 48.1);
    });

    test("restorePlan(points) : extremites libres de GPX/KML resolues (plus d'echec silencieux)", () => {
        const pts = [
            { lat: 47.0, lon: -3.0, name: 'Depart libre' },
            { lat: 48.0, lon: -2.0, name: 'Arrivee libre' },
        ];
        let ok = false;
        _sansTimers(() => { ok = restorePlan(pts); });
        assert.equal(ok, true, 'avant correctif : _resolveEndpoint renvoyait null, import refuse sans prevenir');
        assert.deepEqual(state.route, ['DEPART', 'ARRIVEE'],
            'les extremites libres portent leur slug, meme sans carte');
    });
});
