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

describe('deplacerPoint : ordre des points de passage', async () => {
    const { deplacerPoint } = await import('../js/route-outils.js');
    test('monter un point le fait passer avant son voisin', () => {
        assert.deepEqual(deplacerPoint(['LFPB', 'LFOB', 'ZZAA'], 1, 0), ['LFOB', 'LFPB', 'ZZAA']);
    });
    test('descendre un point le fait passer après son voisin', () => {
        assert.deepEqual(deplacerPoint(['LFPB', 'LFOB', 'ZZAA'], 1, 2), ['LFPB', 'ZZAA', 'LFOB']);
    });
    test('glisser le premier point en dernière position', () => {
        assert.deepEqual(deplacerPoint(['A1AA', 'B2BB', 'C3CC', 'D4DD'], 0, 3), ['B2BB', 'C3CC', 'D4DD', 'A1AA']);
    });
    test('hors limites, même place ou index invalide : liste inchangée, copie neuve', () => {
        const l = ['LFPB', 'LFOB'];
        assert.deepEqual(deplacerPoint(l, 0, -1), l);
        assert.deepEqual(deplacerPoint(l, 1, 2), l);
        assert.deepEqual(deplacerPoint(l, 1, 1), l);
        assert.deepEqual(deplacerPoint(l, NaN, 0), l);
        assert.notEqual(deplacerPoint(l, 0, 1), l);
        assert.deepEqual(l, ['LFPB', 'LFOB']);
        assert.deepEqual(deplacerPoint(null, 0, 1), []);
    });
});

describe('planARafraichir : recalcul du plan affiché (changement d’avion, arrivée des données SIA)', async () => {
    const { planARafraichir } = await import('../js/route-outils.js');
    test('plan affiché avec départ et destination : recalcul', () => {
        assert.equal(planARafraichir({ from: 'LFRV', to: 'LFKK', display: 'block' }), true);
        assert.equal(planARafraichir({ from: 'LFRV', to: 'LFKK', display: '' }), true);
    });
    test('panneau masqué, absent, plan incomplet ou recalcul en cours : rien', () => {
        assert.equal(planARafraichir({ from: 'LFRV', to: 'LFKK', display: 'none' }), false);
        assert.equal(planARafraichir({ from: 'LFRV', to: 'LFKK', display: undefined }), false);
        assert.equal(planARafraichir({ from: null, to: 'LFKK', display: 'block' }), false);
        assert.equal(planARafraichir({ from: 'LFRV', to: '', display: 'block' }), false);
        assert.equal(planARafraichir({ from: 'LFRV', to: 'LFKK', display: 'block', recalcul: true }), false);
        assert.equal(planARafraichir(), false);
    });
});
