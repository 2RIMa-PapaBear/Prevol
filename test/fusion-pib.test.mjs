import test from 'node:test';
import assert from 'node:assert';
import { mergeNotamLists, mergePibChunks } from '../worker/fusion-pib.mjs';

const notam = (id) => ({ id: String(id), series: 'A', number: id, qLine: { traffic: 'V' } });
const chunk = (dep, arr, firIds, extra = {}) => ({
    pibUid: `uid-${dep}`,
    validFrom: '2026-09-12T12:00:00Z',
    listnotams: {
        ADDep: { code: dep, name: `N${dep}`, procedures: firIds.map(notam) },
        ADDes: { code: arr, name: `N${arr}`, balisage: firIds.map(notam) },
        ADDeg: [], ADSur: [], Other: [],
        FIR: {
            organisation_espace_procedures: [{
                code23: 'AT',
                sortedNotamsByImpactedAerodromes: [{
                    code: 'LFRB', name: 'BREST',
                    sortedNotamsByPurpose: [{ purpose: 'NBO', notam: firIds.map(notam) }],
                }],
            }],
        },
        ...extra,
    },
});

test('mergeNotamLists : union dédupliquée par id', () => {
    assert.deepEqual(mergeNotamLists([notam(1), notam(2)], [notam(2), notam(3)]).map(n => n.id), ['1', '2', '3']);
    assert.deepEqual(mergeNotamLists(null, [notam(1)]).map(n => n.id), ['1']);
});

test('mergePibChunks : ADDep du premier tronçon, ADDes du dernier', () => {
    const out = mergePibChunks([chunk('LFRV', 'LFTA', [10]), chunk('LFTA', 'LFBH', [20])]);
    assert.equal(out.listnotams.ADDep.code, 'LFRV', 'départ global = tronçon 1');
    assert.equal(out.listnotams.ADDes.code, 'LFBH', 'arrivée globale = dernier tronçon');
});

test('mergePibChunks : FIR fusionnée, NOTAM communs aux 2 tronçons comptés une fois', () => {
    const out = mergePibChunks([chunk('LFRV', 'LFTA', [10]), chunk('LFTA', 'LFBH', [10, 20])]);
    const fir = out.listnotams.FIR.organisation_espace_procedures;
    const notams = fir[0].sortedNotamsByImpactedAerodromes[0].sortedNotamsByPurpose[0].notam;
    assert.deepEqual(notams.map(n => n.id), ['10', '20'], 'dédup par id');
    assert.equal(out.nbNotams, 2, 'recompte = NOTAM distincts');
});

test('mergePibChunks : ADDeg fusionnés, tronçons vides tolérés', () => {
    const avecDeg = chunk('A', 'B', [1], {
        ADDeg: [{ code: 'LFRE', name: 'ROCHE', procedures: [notam(5)] }],
    });
    const out = mergePibChunks([avecDeg, chunk('B', 'C', [2], {
        ADDeg: [{ code: 'LFRE', name: 'ROCHE', balisage: [notam(5), notam(6)] }],
    }), null]);
    const deg = out.listnotams.ADDeg;
    const ids = Object.values(deg).flat().map(n => n.id).sort();
    assert.deepEqual(ids, ['5', '6'], 'dégagements dédupliqués par id');
    assert.ok(deg.procedures?.length === 1 && deg.balisage?.length === 1, 'catégories fusionnées');
    assert.equal(out.pibUid, 'uid-A', 'en-tête du premier tronçon');
    assert.equal(out.nbNotams, 4);
});

test('mergePibChunks : aucun chunk exploitable → erreur explicite', () => {
    assert.throws(() => mergePibChunks([null, { listnotams: null }]), /aucun tronçon/);
});

test('mergePibChunks ne modifie pas les tronçons reçus (un même terrain dans deux tronçons)', () => {
    const chunk = (id) => ({ listnotams: { ADDep: {}, ADDes: {}, ADDeg: [{ code: 'LFRN', aerodrome: [{ id }] }], FIR: {} } });
    const a = chunk('A1'), b = chunk('B1');
    const avant = JSON.stringify([a, b]);
    mergePibChunks([a, b]);
    assert.strictEqual(JSON.stringify([a, b]), avant);
});
