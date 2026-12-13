import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { finValiditeSigmet, sigmetEnVigueur, evaluateSigmetAirmet } from '../js/sigmet.js';
import { aRecharger, RECHARGE_MS } from '../js/data-age.js';

const Z = (iso) => Date.parse(iso);
const ts = (valid) => ({ type: 'SIGMET', hazard: 'TS', coords: [], raw: `LFFF SIGMET 3 VALID ${valid} LFPW- LFFF FRANCE FIR EMBD TS OBS` });

test('SERA.12005 : SIGMET VALID 271200/271600 en vigueur à 14 h, écarté à 16 h 01', () => {
    const s = ts('271200/271600');
    assert.equal(finValiditeSigmet(s, Z('2026-11-27T14:00:00Z')), Z('2026-11-27T16:00:00Z'));
    assert.equal(sigmetEnVigueur(s, Z('2026-11-27T14:00:00Z')), true);
    assert.equal(sigmetEnVigueur(s, Z('2026-11-27T16:00:00Z')), true, 'jusqu’à la fin comprise');
    assert.equal(sigmetEnVigueur(s, Z('2026-11-27T16:01:00Z')), false);
});

test('SERA.12005 : passage de fin de mois (302200/010200)', () => {
    const s = ts('302200/010200');
    assert.equal(finValiditeSigmet(s, Z('2026-11-30T23:00:00Z')), Z('2026-12-01T02:00:00Z'));
    assert.equal(sigmetEnVigueur(s, Z('2026-12-01T01:30:00Z')), true);
    assert.equal(sigmetEnVigueur(s, Z('2026-12-01T02:30:00Z')), false);
});

test('SERA.12005 : validTimeTo (aviationweather.gov) en secondes ou ISO', () => {
    assert.equal(finValiditeSigmet({ validTo: 1795831200 }), 1795831200000);
    assert.equal(finValiditeSigmet({ validTo: '2026-11-27T16:00:00Z' }), Z('2026-11-27T16:00:00Z'));
});

test('SERA.12005 : sans fin de validité lisible, le SIGMET reste compté', () => {
    assert.equal(finValiditeSigmet({ raw: 'LFFF SIGMET 3 EMBD TS' }), null);
    assert.equal(sigmetEnVigueur({ raw: 'LFFF SIGMET 3 EMBD TS' }, Z('2026-11-27T16:01:00Z')), true);
    assert.equal(sigmetEnVigueur({}, Z('2026-11-27T16:01:00Z')), true);
});

test('SERA.12005 : un SIGMET orage expiré ne force plus le danger', () => {
    const s = ts('271200/271600');
    assert.equal(evaluateSigmetAirmet([s], null, undefined, Z('2026-11-27T14:00:00Z'))[0].level, 'danger');
    assert.deepEqual(evaluateSigmetAirmet([s], null, undefined, Z('2026-11-27T16:01:00Z')), []);
});

test('Prompt 21 : même terrain, pas de rechargement à 10 min, rechargement à 16 min ; échec ou autre terrain : toujours', () => {
    const t0 = Z('2026-11-27T08:00:00Z');
    const dernier = { cle: 'LFRN', t: t0 };
    assert.equal(aRecharger(dernier, 'LFRN', t0 + 10 * 60000, RECHARGE_MS.sigmet), false);
    assert.equal(aRecharger(dernier, 'LFRN', t0 + 16 * 60000, RECHARGE_MS.sigmet), true);
    assert.equal(aRecharger(null, 'LFRN', t0, RECHARGE_MS.sigmet), true, 'échec précédent : on réessaie');
    assert.equal(aRecharger(dernier, 'LFRD', t0 + 60000, RECHARGE_MS.sigmet), true);
    assert.equal(aRecharger(dernier, 'LFRN', t0 + 59 * 60000, RECHARGE_MS.lente), false);
    assert.equal(aRecharger(dernier, 'LFRN', t0 + 61 * 60000, RECHARGE_MS.lente), true);
});

test('Prompt 21 : les trois chargements du GO/NO-GO passent par aRecharger, la carte écarte les SIGMET expirés', () => {
    const gng = fs.readFileSync(new URL('../js/go-nogo.js', import.meta.url), 'utf8');
    assert.match(gng, /aRecharger\(_trendCharge, icao, Date\.now\(\), RECHARGE_MS\.lente\)/);
    assert.match(gng, /aRecharger\(_sigmetCharge, cle, Date\.now\(\), RECHARGE_MS\.sigmet\)/);
    // Clé « terrain@heure du vol » depuis l'audit du 06/12/2026 (P2-9) : un nouveau créneau recharge l'isotherme.
    assert.match(gng, /aRecharger\(_freezingCharge, cle, Date\.now\(\), RECHARGE_MS\.lente\)/);
    assert.match(gng, /const cle = icao \+ '@' \+ Math\.round\(cibleMs \/ 3600000\);/);
    const carte = fs.readFileSync(new URL('../js/carte-regionale-outils.js', import.meta.url), 'utf8');
    assert.match(carte, /if \(!sigmetEnVigueur\(s\)\) continue;/);
});

test('SERA.12005 : un SIGMET d’annulation (CNL) et le SIGMET qu’il annule sont retirés', async () => {
    const { retireSigmetAnnules } = await import('../js/sigmet.js');
    const s3 = { raw: 'LFFF SIGMET 3 VALID 051200/051600 LFPW- LFFF FRANCE FIR EMBD TS OBS N4800 E00200 - N4900 E00300 - N4800 E00400' };
    const s4 = { raw: 'LFFF SIGMET 4 VALID 051300/051600 LFPW- LFFF FRANCE FIR CNL SIGMET 3 051200/051600=' };
    const s5 = { raw: 'LFEE SIGMET 3 VALID 051200/051600 LFPW- LFEE REIMS FIR SEV TURB FCST' };
    assert.deepEqual(retireSigmetAnnules([s3, s4, s5]), [s5]);
});

test('SERA.12005 : longitude à 4 chiffres « E0050 » lue 5°, pas 0,83°', async () => {
    const { _extractCoords } = await import('../js/sigmet.js');
    const c = _extractCoords('WI N4800 E0050 - N4900 E0060');
    assert.equal(c[0].lon, 5);
    assert.equal(c[1].lon, 6);
});
