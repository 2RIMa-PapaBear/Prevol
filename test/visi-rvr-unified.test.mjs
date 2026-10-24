/* ================================================================
 * TESTS UNITAIRES — M1 (RVR à tendance) + M2 (extracteur visi/plafond
 * canonique partagé) — audit 23/10, fiches majeures du 4ᵉ passage.
 *
 * M1 : l'Annexe 3 COLLE la tendance au groupe RVR (R26/0600D) — l'ancienne
 * regex exigeait un slash ET un \b final impossible avant une lettre →
 * toute RVR en évolution (U/D/N) était perdue en silence.
 *
 * M2 : quatre décodeurs dérivés (couloir, pastilles carte, alternates,
 * watchdog) contredisaient le canonique sur la visi française à suffixe
 * ND/NDZ (« 0800ND » → null → pastille VMC à 800 m) et sur VV/// (ciel
 * obscurci lu « illimité »). Tous passent désormais par
 * vfr-minima.metarVisiCeilingHund — ce test verrouille l'extracteur.
 * ================================================================ */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const doc = new EventTarget();
doc.getElementById = () => null;
globalThis.document = doc;
globalThis.window = new EventTarget();
globalThis.localStorage = {
    getItem: () => null, setItem: () => {}, removeItem: () => {},
};

const { parseRvr } = await import('../js/metar.js');
const { metarVisiCeilingHund } = await import('../js/vfr-minima.js');
const { getFlightCategory } = await import('../js/core.js');

describe('M1 — parseRvr : tendances U/D/N collées (Annexe 3)', () => {
    test('R26/0600D → tendance D (ancienne regex : groupe ENTIER perdu)', () => {
        const r = parseRvr('METAR LFRB 261300Z 18015KT 1500 R26/0600D RA BKN008 Q1015=');
        assert.equal(r.length, 1);
        assert.equal(r[0].rwy, '26');
        assert.equal(r[0].minM, 600);
        assert.equal(r[0].trend, 'D');
    });
    test('R26/P2000U → plus de 2000 m, tendance U', () => {
        const r = parseRvr('R26/P2000U');
        assert.equal(r[0].minM, 2000);
        assert.equal(r[0].moreThan, true);
        assert.equal(r[0].trend, 'U');
    });
    test('R26L/0600V1200D → variable avec tendance', () => {
        const r = parseRvr('R26L/0600V1200D');
        assert.equal(r[0].rwy, '26L');
        assert.equal(r[0].minM, 600);
        assert.equal(r[0].maxM, 1200);
        assert.equal(r[0].trend, 'D');
    });
    test('R26/M0050N → moins de 50 m, tendance N', () => {
        const r = parseRvr('R26/M0050N');
        assert.equal(r[0].minM, 50);
        assert.equal(r[0].lessThan, true);
        assert.equal(r[0].trend, 'N');
    });
    test('régressions : sans tendance / avec slash / variable seule / fin « = »', () => {
        assert.deepEqual(parseRvr('R26/0600')[0], { rwy: '26', minM: 600, maxM: 600, lessThan: false, moreThan: false, trend: null });
        assert.equal(parseRvr('R26/0600/U')[0].trend, 'U');
        assert.equal(parseRvr('R26/0600V1200')[0].maxM, 1200);
        assert.equal(parseRvr('R26/0600=').length, 1);
    });
});

describe('M2 — metarVisiCeilingHund (extracteur canonique unique)', () => {
    test('visi française à suffixe ND/NDZ : 800 m lus, pas null (le bug « VMC à 800 m »)', () => {
        const raw = 'LFRN 231300Z 24008KT 0800ND RA SCT006 Q1015';
        const vc = metarVisiCeilingHund(raw);
        assert.equal(vc.visiM, 800);
        // SCT ≠ plafond (seuls BKN/OVC/VV définissent un plafond OACI) :
        assert.equal(vc.ceilHund, 999);
        // Et la catégorie pire-cas qui en découle est IMC (visi 800 < minima),
        // pas VMC comme avec l'ancienne regex qui perdait la visi ND :
        assert.equal(getFlightCategory(vc.visiM, vc.ceilHund, null).cat, 'IMC');
    });
    test('VV/// = ciel obscurci → plafond 0 (l\'ancien décodeur lisait 999)', () => {
        const vc = metarVisiCeilingHund('9999 VV/// 12/10 Q1015');
        assert.equal(vc.visiM, 10000);
        assert.equal(vc.ceilHund, 0);
    });
    test('9999 → 10 km ; CAVOK → 10 km + plafond illimité ; genre SC toléré', () => {
        assert.equal(metarVisiCeilingHund('9999 SCT050').visiM, 10000);
        const cav = metarVisiCeilingHund('CAVOK 10/05 Q1020');
        assert.equal(cav.visiM, 10000);
        assert.equal(cav.ceilHund, 999);
        assert.equal(metarVisiCeilingHund('BKN043SC').ceilHund, 43);
    });
    test('visi absente + nuages présents : visi null (ne juge pas), plafond décodé', () => {
        const vc = metarVisiCeilingHund('LFPB 231200Z VRB02KT BKN020 OVC030 08/06 Q1013');
        assert.equal(vc.visiM, null);
        assert.equal(vc.ceilHund, 20);
    });
    test('METAR US en statute miles : conversion canonique', () => {
        const vc = metarVisiCeilingHund('KXYZ 231753Z 18009KT 1 1/2SM BKN010 22/18 A3003');
        assert.equal(vc.visiM, 2414);
        assert.equal(vc.ceilHund, 10);
    });
    test('entrées dégénérées : null/vide → null', () => {
        assert.equal(metarVisiCeilingHund(null), null);
        assert.equal(metarVisiCeilingHund(''), null);
    });
});
