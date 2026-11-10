import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const doc = new EventTarget();
doc.getElementById = () => null;
doc.querySelector = () => null;
doc.querySelectorAll = () => [];
doc.body = { classList: { contains: () => false, add() {}, remove() {}, toggle() {} } };
doc.documentElement = { classList: { contains: () => false, add() {}, remove() {}, toggle() {} } };
globalThis.document = doc;
globalThis.window = new EventTarget();
const _ls = new Map();
globalThis.localStorage = {
    getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
    setItem: (k, v) => _ls.set(k, String(v)),
    removeItem: (k) => _ls.delete(k),
};
globalThis.setTimeout = () => 0;
globalThis.setInterval = () => 0;
const core = await import('../js/core.js');
const engine = await import('../js/engine.js');
const metar = await import('../js/metar.js');
const gng = await import('../js/go-nogo.js');

describe('Audit 09/11/2026', () => {
    test('R-02 audit 09/11 : station ≠ terrain sélectionné → au mieux CAUTION, raison citant les deux codes', () => {
        globalThis.SunCalc = undefined;
        core.state.lastParsed = engine.analyserMETAR('LFRV 092030Z 24010KT 9999 FEW030 12/09 Q1014');
        core.state.requestedIcao = 'LFRB';
        core.state.warningMessage = '';
        try {
            const r = gng.evaluateGoNoGo();
            assert.notEqual(r.verdict, 'GO');
            assert.ok(r.reasons.some(x => /LFRV/.test(x.text) && /LFRB/.test(x.text)), 'raison avec les deux codes');
            core.state.requestedIcao = 'LFRV';
            const meme = gng.evaluateGoNoGo();
            assert.ok(!meme.reasons.some(x => /Message de la station/.test(x.text)), 'même station : pas de raison');
        } finally {
            core.state.lastParsed = null;
            core.state.requestedIcao = null;
        }
    });

    test('R-05 audit 09/11 (OACI Doc 8896) : 9999 et CAVOK = « ≥ 10 km », relu comme 10 000 m', () => {
        assert.equal(engine.analyserMETAR('LFRV 091200Z 24010KT 9999 FEW030 12/09 Q1014').base.visi[0].val, '≥ 10 km');
        assert.equal(engine.analyserMETAR('LFRV 091200Z 24010KT CAVOK 12/09 Q1014').base.visi[0].val, '≥ 10 km');
        assert.equal(metar.parseVisiToMeters('≥ 10 km'), 10000);
        assert.equal(metar.parseVisiToMeters('> 10 km'), 10000);
    });

    test('R-03 audit 09/11 : l\'IMC cite les seuils opérationnels Prévol en plus de SERA.5005', () => {
        globalThis.SunCalc = undefined;
        core.state.lastParsed = engine.analyserMETAR('LFRV 091200Z 24010KT 1000 BR OVC003 12/11 Q1014');
        core.state.requestedIcao = 'LFRV';
        try {
            const r = gng.evaluateGoNoGo();
            assert.equal(r.verdict, 'NO-GO');
            assert.ok(r.reasons.some(x => /SERA\.5005, seuils opérationnels Prévol/.test(x.text)));
        } finally {
            core.state.lastParsed = null;
            core.state.requestedIcao = null;
        }
    });
});

test('Pistes parallèles : la plus longue est retenue, au vent comme sans vent (R90)', () => {
    const rw = ['07L (071°)/25R (251°)', '07R (071°)/25L (251°)'];
    const ctx = { fermees: new Set(), longueur: (n) => ({ '07L': 700, '25R': 700, '07R': 3100, '25L': 3100 })[n] ?? null };
    assert.equal(engine.selectBestRunway(rw, { dir: 240, speed: 10 }, null, 0, ctx).active.name, '25L');
    assert.equal(engine.selectBestRunway(rw, { dir: 60, speed: 8 }, null, 0, ctx).active.name, '07R');
    assert.equal(engine.selectBestRunway(rw, null, null, 0, ctx).active.id, '07R-25L');
    assert.equal(engine.selectBestRunway(rw, { dir: 240, speed: 10 }, '07L-25R', 0, ctx).active.name, '25R', 'choix du pilote');
    assert.equal(engine.selectBestRunway(rw, { dir: 240, speed: 10 }, null, 0, { fermees: new Set(['25L', '07R']), longueur: ctx.longueur }).active.name, '25R', 'la longue fermée');
    const croisees = ['04/22', '08/26'];
    const lg = (n) => ({ '04': 1500, '22': 1500, '08': 900, '26': 900 })[n];
    assert.equal(engine.selectBestRunway(croisees, { dir: 80, speed: 10 }, null, 0, { longueur: lg }).active.name, '08', 'le vent prime sur la longueur');
});
