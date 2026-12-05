import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseWaypointsField, formatWaypointsField, registerFreeWpResolver } from '../js/flight-planner-ui.js';
const fakeRegistry = new Map([
    ['ZZAA', { name: 'BNE (VOR)' }],
    ['ZZAB', { name: 'LOR (NDB)' }],
    ['ZZAC', { name: '4851N 00221W' }],
]);
registerFreeWpResolver((token) => {
    const t = String(token || '').trim().toUpperCase();
    for (const [code, wp] of fakeRegistry) {
        const first = String(wp.name).split(/\s+/)[0].replace(/[^\w-]/g, '').toUpperCase();
        if (first === t || String(wp.name).trim().toUpperCase() === t) return code;
    }
    return null;
});

describe('parseWaypointsField — noms affichés → codes', () => {
    test('codes OACI 4 caractères passent tels quels', () => {
        assert.deepEqual(parseWaypointsField('lfrz LFer'), ['LFRZ', 'LFER']);
    });

    test('noms de repères résolus en codes ZZxx', () => {
        assert.deepEqual(parseWaypointsField('LFRZ BNE LOR'), ['LFRZ', 'ZZAA', 'ZZAB']);
    });

    test('nom complet d\'un repère résolu aussi', () => {
        assert.deepEqual(parseWaypointsField('lor (ndb)'), ['ZZAB']);
    });

    test('tokens inconnus écartés, doublons dédupliqués', () => {
        assert.deepEqual(parseWaypointsField('LFRZ XYZ PARIS LFRZ bne'), ['LFRZ', 'ZZAA']);
    });

    test('aller-retour par la même route : un point peut revenir, mais pas deux fois de suite', () => {
        assert.deepEqual(parseWaypointsField('LFRI LFOV LFRM LFOV LFRI'), ['LFRI', 'LFOV', 'LFRM', 'LFOV', 'LFRI']);
        assert.deepEqual(parseWaypointsField('LFRI LFRI LFOV'), ['LFRI', 'LFOV']);
    });

    test('départ répété en tête ou destination répétée en fin : retirés (sinon branche de 0 NM)', () => {
        assert.deepEqual(parseWaypointsField('LFRN LFBH LFBD', { dep: 'LFRN', dest: 'LFBD' }), ['LFBH']);
        assert.deepEqual(parseWaypointsField('lfrn LFRN LFBH', { dep: 'LFRN', dest: 'LFBD' }), ['LFBH']);
        assert.deepEqual(parseWaypointsField('LFBH LFRN LFOV', { dep: 'LFRN', dest: 'LFBD' }), ['LFBH', 'LFRN', 'LFOV'], 'retour par le départ en cours de route : gardé');
        assert.deepEqual(parseWaypointsField('LFRN LFBD', { dep: 'LFRN', dest: 'LFBD' }), []);
    });

    test('valeur vide → liste vide', () => {
        assert.deepEqual(parseWaypointsField('   '), []);
    });

    test('codes à chiffres (CNU8) acceptés — convention OACI alphanumérique', () => {
        assert.deepEqual(parseWaypointsField('CNU8'), ['CNU8']);
    });
});

describe('formatWaypointsField — codes → valeur affichée', () => {
    test('codes OACI inchangés, ZZxx sans base locale → code (repli)', () => {
        const v = formatWaypointsField(['LFRZ', 'ZZAA']);
        assert.equal(v, 'LFRZ ZZAA');
        assert.ok(!v.includes('undefined'));
    });

    test('liste vide → chaîne vide', () => {
        assert.equal(formatWaypointsField([]), '');
        assert.equal(formatWaypointsField(null), '');
    });
});
