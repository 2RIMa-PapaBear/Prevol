import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { dataAgeUpdate, tafConsulte, noterTaf } from '../js/data-age.js';
import { state, I18N, sansMessageMeteo, rechercheMeteoEnCours } from '../js/core.js';
import { computeFileTiles, tileReason, perfLevelText, rubriquesBloquantes, rubriquesDuPanneau, etatTaf } from '../js/flight-file.js';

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

describe('TAF dit chargé seulement s’il a été consulté [R178]', () => {
    const METAR = 'METAR LFRV 221100Z AUTO 24008KT 9999 NSC 15/02 Q1015';
    test('METAR affiché : l’état vient du TAF déjà consulté, sinon « à charger »', () => {
        assert.equal(sansMessageMeteo(METAR), false);
        assert.equal(etatTaf(METAR), null);
        assert.equal(etatTaf(METAR, 'loaded'), 'loaded');
        assert.equal(etatTaf(METAR, 'none'), 'none');
        assert.equal(etatTaf('LFRV 221100Z AUTO 24008KT 9999 NSC 15/02 Q1015'), null);
    });
    test('« TAF à charger » : ambre, impression locale possible ; les autres motifs passent devant', () => {
        const juge = (extra) => { const inp = { ...BASE, tafState: null, ...extra }; const t = computeFileTiles(inp); return [t.weather.status, tileReason('weather', t, inp, true), rubriquesBloquantes(t).join()]; };
        assert.deepEqual(juge({}), ['warn', 'TAF à charger', '']);
        assert.deepEqual(juge({ vmcLevel: 'plafond_inconnu' }), ['warn', 'plafond non mesuré', '']);
        assert.deepEqual(juge({ vmcLevel: 'caution' }), ['warn', 'conditions VMC limites', 'weather']);
        assert.deepEqual(juge({ metarAgeMin: 90 }), ['warn', 'METAR de 1 h 30', 'weather']);
    });
    test('mémoire du TAF : par terrain, oubliée 12 h après l’émission', (ctx) => {
        const avant = state.requestedIcao, doc = globalThis.document;
        ctx.after(() => { state.requestedIcao = avant; if (doc === undefined) delete globalThis.document; else globalThis.document = doc; });
        globalThis.document = { getElementById: () => null };
        const emis = new Date(Math.floor(Date.now() / 60000) * 60000 - 60 * 60000);
        const z = [emis.getUTCDate(), emis.getUTCHours(), emis.getUTCMinutes()].map((x) => String(x).padStart(2, '0')).join('') + 'Z';
        state.requestedIcao = 'LFRV';
        dataAgeUpdate(`METAR LFRV ${z} AUTO 24008KT 9999 NSC 15/02 Q1015`);
        assert.equal(tafConsulte(), null);
        dataAgeUpdate(`TAF LFRV ${z} 2212/2312 24010KT CAVOK`, { type: 'taf' });
        assert.equal(tafConsulte(), 'loaded');
        assert.equal(tafConsulte(emis.getTime() + 719 * 60000), 'loaded');
        assert.equal(tafConsulte(emis.getTime() + 720 * 60000), null);
        state.requestedIcao = 'LFRN';
        assert.equal(tafConsulte(), null);
        noterTaf('none');
        assert.equal(tafConsulte(), 'none');
        state.requestedIcao = 'LFRV';
        assert.equal(tafConsulte(), 'loaded');
    });
});

describe('Longueur de piste inconnue [R176]', () => {
    test('ambre, raison écrite, impression locale possible', () => {
        for (const extra of [{ takeoffLevel: 'unknown', landingLevel: 'unknown' }, { takeoffLevel: 'unknown', landingLevel: null }, { landingLevel: 'unknown' }]) {
            const inp = { ...BASE, ...extra };
            const t = computeFileTiles(inp);
            assert.equal(t.perf.status, 'warn');
            assert.equal(tileReason('perf', t, inp, true), 'longueur de piste inconnue');
            assert.equal(tileReason('perf', t, inp, false), 'runway length unknown');
            assert.deepEqual(rubriquesBloquantes(t), []);
        }
    });
    test('non calculé, marge faible, limitative ou insuffisant : l’impression reste bloquée', () => {
        for (const extra of [{ takeoffLevel: null }, { takeoffLevel: 'unknown', landingLevel: 'caution' }, { landingLevel: 'limitative' }, { takeoffLevel: 'unknown', landingLevel: 'danger' }]) {
            assert.deepEqual(rubriquesBloquantes(computeFileTiles({ ...BASE, ...extra })), ['perf'], JSON.stringify(extra));
        }
    });
    test('R174, R176 : le bouton Imprimer relu sur les tuiles affichées suit la même règle', () => {
        const panneau = (t) => ({ querySelector: (s) => { const x = t[s.match(/data-goto="(\w+)"/)[1]]; return x && { dataset: { status: x.status, imprimable: x.imprimable ? '1' : '' } }; } });
        const lu = (extra) => rubriquesBloquantes(rubriquesDuPanneau(panneau(computeFileTiles({ ...BASE, ...extra }))));
        assert.deepEqual(lu({ vmcLevel: 'plafond_inconnu', takeoffLevel: 'unknown' }), []);
        assert.deepEqual(lu({ vmcLevel: 'caution', wbLevel: 'out' }), ['weather', 'wb']);
        assert.deepEqual(rubriquesBloquantes(rubriquesDuPanneau(panneau({}))), ['weather', 'notam', 'fuel', 'perf', 'wb']);
    });
});

describe('État du TAF [R177]', () => {
    const msg = (lang, cle, type) => I18N[lang][cle].replace('{type}', type).replace('{req}', 'LFRV');
    for (const lang of ['fr', 'en']) test(`aucun message, erreur ou recherche : jamais « chargé » (${lang})`, () => {
        assert.equal(etatTaf(msg(lang, 'errNoMsgNear', 'TAF')), 'none');
        assert.equal(etatTaf(msg(lang, 'errNoMsgNear', 'METAR')), null);
        for (const cle of ['errNetwork', 'errDb', 'errZone', 'searchInProgress']) {
            assert.equal(etatTaf(`${I18N[lang][cle]} (LFRV)`), null, cle);
            assert.ok(sansMessageMeteo(I18N[lang][cle]), cle);
        }
        for (const type of ['TAF', 'METAR']) assert.ok(sansMessageMeteo(msg(lang, 'errNoMsgNear', type)));
        assert.equal(rechercheMeteoEnCours(I18N[lang].searchInProgress), true);
        assert.equal(rechercheMeteoEnCours(I18N[lang].errNetwork), false);
    });
    test('vrais messages reconnus ; texte d’erreur inconnu ou vide : à charger', () => {
        for (const m of ['TAF LFRV 221100Z 2212/2312 24010KT 9999 BKN030', 'LFRV 221100Z 2212/2312 24010KT 9999 SCT030']) {
            assert.equal(etatTaf(m), 'loaded', m);
            assert.equal(sansMessageMeteo(m), false, m);
        }
        for (const m of ['', null, undefined, 'The operation was aborted due to timeout (LFRV)']) assert.equal(etatTaf(m), null);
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
        for (const extra of [{ vmcLevel: 'caution' }, { vmcLevel: 'danger' }, { vmcLevel: 'unverified' }, { vmcLevel: 'plafond_inconnu', metarAgeMin: 90 }]) {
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
