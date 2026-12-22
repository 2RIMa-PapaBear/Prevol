import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeFileTiles, tileReason, perfLevelText, rubriquesBloquantes } from '../js/flight-file.js';

const BASE = {
    metarAgeMin: 30, tafState: 'loaded', arrWeather: null,
    notamCount: 40, notamAgeMin: 5,
    vac: [{ icao: 'LFRV', hasVac: true, consulted: true }],
    fuelRequired: 60, fuelOnBoard: 65, diversion: true,
    takeoffLevel: 'ok', landingLevel: 'ok', wbLevel: 'ok',
};

describe('computeFileTiles (B1 v1)', () => {
    test('dossier complet → toutes les tuiles au vert', () => {
        const t = computeFileTiles(BASE);
        for (const k of ['weather', 'notam', 'vac', 'fuel', 'perf', 'wb']) {
            assert.equal(t[k].status, 'ok', k);
        }
    });

    test('METAR périmé / absent → météo ambre/rouge', () => {
        assert.equal(computeFileTiles({ ...BASE, metarAgeMin: 90 }).weather.status, 'warn');
        assert.equal(computeFileTiles({ ...BASE, metarAgeMin: 180 }).weather.status, 'danger');
        assert.equal(computeFileTiles({ ...BASE, metarAgeMin: null }).weather.status, 'danger');
    });

    test('TAF non consulté → ambre ; terrain SANS TAF (« none ») → sans objet, vert', () => {
        assert.equal(computeFileTiles({ ...BASE, tafState: null }).weather.status, 'warn');
        assert.equal(computeFileTiles({ ...BASE, tafState: 'none' }).weather.status, 'ok');
    });

    test('météo d\u2019arrivée indisponible → ambre', () => {
        assert.equal(computeFileTiles({ ...BASE, arrWeather: false }).weather.status, 'warn');
    });

    test('NOTAM : jamais chargé → rouge ; périmé (>30 min) → ambre', () => {
        assert.equal(computeFileTiles({ ...BASE, notamCount: 0 }).notam.status, 'danger');
        assert.equal(computeFileTiles({ ...BASE, notamAgeMin: 45 }).notam.status, 'warn');
    });

    test('VAC : à consulter → ambre ; terrain sans VAC publiée → sans objet (vert)', () => {
        assert.equal(computeFileTiles({ ...BASE, vac: [{ icao: 'LFRV', hasVac: true, consulted: false }] }).vac.status, 'warn');
        assert.equal(computeFileTiles({ ...BASE, vac: [{ icao: 'LFXX', hasVac: false }] }).vac.status, 'ok');
    });

    test('carburant : insuffisant → rouge ; devis inconnu → ambre ; sans dégagement reste OK (détail seul)', () => {
        assert.equal(computeFileTiles({ ...BASE, fuelOnBoard: 50 }).fuel.status, 'danger');
        assert.equal(computeFileTiles({ ...BASE, fuelRequired: null }).fuel.status, 'warn');
        const f = computeFileTiles({ ...BASE, diversion: false }).fuel;
        assert.equal(f.status, 'ok');
        assert.equal(f.diversion, false, 'dégagement absent porté dans le détail');
    });

    test('perfs : le pire niveau gagne ; non calculé → ambre', () => {
        assert.equal(computeFileTiles({ ...BASE, landingLevel: 'danger' }).perf.status, 'danger');
        assert.equal(computeFileTiles({ ...BASE, landingLevel: 'caution' }).perf.status, 'warn');
        assert.equal(computeFileTiles({ ...BASE, takeoffLevel: null }).perf.status, 'warn');
    });

    test('centrage : hors limites → rouge ; non configuré → ambre', () => {
        assert.equal(computeFileTiles({ ...BASE, wbLevel: 'out' }).wb.status, 'danger');
        assert.equal(computeFileTiles({ ...BASE, wbLevel: null }).wb.status, 'warn');
    });
});

describe('Tuile Météo : conditions VMC, pas seulement l’âge du METAR', () => {
    test('SERA.5005 : IMC avec un METAR récent → rouge, raison « conditions IMC »', () => {
        const inp = { ...BASE, metarAgeMin: 6, vmcLevel: 'danger' };
        const t = computeFileTiles(inp);
        assert.equal(t.weather.status, 'danger');
        assert.equal(t.weather.vmc, 'danger');
        assert.equal(tileReason('weather', t, inp, true), 'conditions IMC');
        assert.equal(tileReason('weather', t, inp, false), 'IMC conditions');
    });

    test('SERA.5005 : visibilité ou nuages non transmis → rouge, VMC non vérifiables', () => {
        const inp = { ...BASE, vmcLevel: 'unverified' };
        const t = computeFileTiles(inp);
        assert.equal(t.weather.status, 'danger');
        assert.equal(tileReason('weather', t, inp, true), 'VMC non vérifiables');
    });

    test('SERA.5005 : conditions limites → ambre, raison « conditions VMC limites »', () => {
        const inp = { ...BASE, vmcLevel: 'caution' };
        const t = computeFileTiles(inp);
        assert.equal(t.weather.status, 'warn');
        assert.equal(tileReason('weather', t, inp, true), 'conditions VMC limites');
    });

    test('R174 : plafond non mesuré → ambre, raison écrite, impression locale toujours possible', () => {
        const inp = { ...BASE, vmcLevel: 'plafond_inconnu' };
        const t = computeFileTiles(inp);
        assert.equal(t.weather.status, 'warn');
        assert.equal(tileReason('weather', t, inp, true), 'plafond non mesuré');
        assert.equal(tileReason('weather', t, inp, false), 'ceiling not measured');
        assert.deepEqual(rubriquesBloquantes(t), []);
    });
    test('R174 : les autres motifs bloquent l’impression comme avant', () => {
        const bloque = (extra) => rubriquesBloquantes(computeFileTiles({ ...BASE, ...extra }));
        assert.deepEqual(bloque({}), []);
        for (const extra of [{ vmcLevel: 'caution' }, { vmcLevel: 'danger' }, { vmcLevel: 'unverified' }, { vmcLevel: 'plafond_inconnu', tafState: null }, { vmcLevel: 'plafond_inconnu', metarAgeMin: 90 }]) {
            assert.deepEqual(bloque(extra), ['weather'], JSON.stringify(extra));
        }
        assert.deepEqual(bloque({ wbLevel: null, notamCount: 0 }), ['notam', 'wb']);
    });

    test('conditions limites ne masquent pas un METAR périmé (reste rouge)', () => {
        assert.equal(computeFileTiles({ ...BASE, metarAgeMin: 180, vmcLevel: 'caution' }).weather.status, 'danger');
    });

    test('VMC, ou conditions inconnues (pas de message analysé) → statut inchangé', () => {
        assert.equal(computeFileTiles({ ...BASE, vmcLevel: 'ok' }).weather.status, 'ok');
        assert.equal(computeFileTiles({ ...BASE, vmcLevel: null }).weather.status, 'ok');
        assert.equal(computeFileTiles({ ...BASE, tafState: null, vmcLevel: 'ok' }).weather.status, 'warn');
    });
});

describe('Tuile Perfs piste : piste limitative distincte de la marge faible', () => {
    test('distance tenue sans marge mais pas avec → ambre, « piste limitative »', () => {
        const inp = { ...BASE, takeoffLevel: 'limitative' };
        const t = computeFileTiles(inp);
        assert.equal(t.perf.status, 'warn');
        assert.equal(tileReason('perf', t, inp, true), 'piste limitative');
        assert.equal(tileReason('perf', t, inp, false), 'limiting runway');
        assert.equal(perfLevelText('limitative', true), ' : piste limitative');
        assert.equal(perfLevelText('limitative', false), ': limiting runway');
    });

    test('atterrissage limitatif → « piste limitative » aussi', () => {
        const inp = { ...BASE, landingLevel: 'limitative' };
        assert.equal(tileReason('perf', computeFileTiles(inp), inp, true), 'piste limitative');
    });

    test('marge au-dessus de la distance majorée mais faible → « marge faible » inchangé', () => {
        const inp = { ...BASE, takeoffLevel: 'caution' };
        assert.equal(tileReason('perf', computeFileTiles(inp), inp, true), 'marge faible');
        assert.equal(perfLevelText('caution', true), ' : marge faible');
    });

    test('limitatif au décollage, impossible à l’atterrissage → rouge, « marge insuffisante »', () => {
        const inp = { ...BASE, takeoffLevel: 'limitative', landingLevel: 'danger' };
        const t = computeFileTiles(inp);
        assert.equal(t.perf.status, 'danger');
        assert.equal(tileReason('perf', t, inp, true), 'marge insuffisante');
    });
});

test('longueur de piste inconnue : dite telle quelle, jamais « marge faible »', () => {
    assert.equal(perfLevelText('unknown', true), '\u00a0: piste inconnue');
    assert.equal(perfLevelText('unknown', false), ': runway unknown');
});
