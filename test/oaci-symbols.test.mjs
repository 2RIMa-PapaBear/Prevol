import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyOaciSymbol, classifyForeignSymbolOa, MIXTE_OVERRIDES, MANUAL_OVERRIDES, MILITARY_OVERRIDES, bearingDeg, oaciRunwayBearing, oaciIconRotation, oaciSymbolSvg, OACI_BAR_HEADING } from '../js/oaci-symbols.js';

const AF = (statut, prive = false) => ({ statut, prive });
const RW = surf => [{ d: '10/28', surf, main: true }];

describe('classifyOaciSymbol (règles SIA)', () => {
    test('civil, piste revêtue : asphalte/béton/revêtue → civil-piste-dur', () => {
        assert.equal(classifyOaciSymbol('LFBI', AF('CAP'), RW('asphalte')).icon, 'civil-piste-dur');
        assert.equal(classifyOaciSymbol('LFQB', AF('OFF'), RW('béton bitumineux')).icon, 'civil-piste-dur');
        assert.equal(classifyOaciSymbol('LFRN', AF('RST'), RW('revêtue')).icon, 'civil-piste-dur');
    });

    test('bande : gazon / non revêtue / terre', () => {
        assert.equal(classifyOaciSymbol('LFFH', AF('CAP'), RW('gazon')).icon, 'civil-bande');
        assert.equal(classifyOaciSymbol('LFXX', AF('CAP'), RW('non revêtue')).icon, 'civil-bande');
        assert.equal(classifyOaciSymbol('LFXY', AF('CAP'), RW('terre')).icon, 'civil-bande');
    });

    test('piste principale seule compte : principale en dur, secondaire en gazon', () => {
        const rws = [{ d: '09/27', surf: 'gazon' }, { d: '03/21', surf: 'asphalte', main: true }];
        assert.equal(classifyOaciSymbol('LFBI', AF('CAP'), rws).icon, 'civil-piste-dur');
    });

    test('sans revêtement renseigné → piste-dur par défaut', () => {
        assert.equal(classifyOaciSymbol('LFQZ', AF('CAP'), [{ d: '18/36', main: true }]).icon, 'civil-piste-dur');
        assert.equal(classifyOaciSymbol('LFQY', AF('CAP'), null).icon, 'civil-piste-dur');
    });

    test('militaire : statut MIL → militaire-<surface>', () => {
        assert.equal(classifyOaciSymbol('LFOA', AF('MIL'), RW('revêtue')).icon, 'militaire-piste-dur');
        assert.equal(classifyOaciSymbol('LFPR', AF('MIL'), RW('gazon')).icon, 'militaire-bande');
    });

    test('privé : statut PRV → prive ; drapeau prive seul (non fiable) → civil', () => {
        assert.equal(classifyOaciSymbol('LF01', AF('PRV'), RW('revêtue')).icon, 'prive');
        assert.equal(classifyOaciSymbol('LFPA', AF('CAP', true), RW('revêtue')).icon, 'civil-piste-dur');
    });

    test('hors France → null (pastille conservée)', () => {
        assert.equal(classifyOaciSymbol('EGKK', AF('CAP'), RW('asphalte')), null);
        assert.equal(classifyOaciSymbol('EBBR', null, null), null);
    });

    test('sans entrée sia-airfields ni override → null (à faire trancher par le pilote)', () => {
        assert.equal(classifyOaciSymbol('LFZZ', null, RW('gazon')), null);
    });

    test('MIXTE_OVERRIDES : table manuelle pilote → mixte-<surface>', () => {
        MIXTE_OVERRIDES.add('LFSL');
        try {
            assert.equal(classifyOaciSymbol('LFSL', AF('CAP'), RW('revêtue')).icon, 'mixte-piste-dur');
        } finally {
            MIXTE_OVERRIDES.delete('LFSL');
        }
    });
});

describe('saisies pilote + orientation piste (27/09)', () => {
    test('MANUAL_OVERRIDES : LFVM/LFVP civil-dur, LFPI hélistation, LFPY désaffecté', () => {
        assert.equal(classifyOaciSymbol('LFVM', null, null).icon, 'civil-piste-dur');
        assert.equal(classifyOaciSymbol('LFVP', null, null).icon, 'civil-piste-dur');
        assert.equal(classifyOaciSymbol('LFPI', null, null).icon, 'civil-helistation');
        assert.equal(classifyOaciSymbol('LFPY', null, null).icon, 'desaffecte');
    });

    test('bearingDeg : plein Est = 90°, plein Nord = 0°', () => {
        const bE = bearingDeg({ lat: 0, lon: 0 }, { lat: 0, lon: 1 });
        const bN = bearingDeg({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });
        assert.ok(Math.abs(bE - 90) < 0.01);
        assert.ok(Math.abs(bN - 0) < 0.01);
    });

    test('oaciRunwayBearing : seuils SIA t1/t2 (cap vrai) prioritaire sur brg', () => {
        const rws = [{ d: '09/27', main: true, brg: 275,
            t1: { lat: 0, lon: 0 }, t2: { lat: 0, lon: 1 } }];
        assert.ok(Math.abs(oaciRunwayBearing('LFXX', rws) - 90) < 0.01);
        const seulementBrg = [{ d: '11/29', main: true, brg: 112 }];
        assert.equal(oaciRunwayBearing('LFXX', seulementBrg), 112);
        assert.equal(oaciRunwayBearing('LFXX', null), null);
    });

    test('oaciIconRotation : canal piste dessiné à ~40° dans le pictogramme', () => {
        assert.equal(oaciIconRotation('civil-piste-dur', 40), 0);
        assert.equal(oaciIconRotation('civil-piste-dur', 220), 0);
        assert.equal(oaciIconRotation('civil-piste-dur', 50), 10);
        assert.equal(oaciIconRotation('civil-piste-dur', 320), -80);
        assert.equal(oaciIconRotation('civil-piste-dur', 133.5), 93.5 - 180);
        assert.equal(oaciIconRotation('civil-bande', 50), 0);
        assert.equal(oaciIconRotation('prive', 50), 0);
        assert.equal(oaciIconRotation('militaire-piste-dur', null), 0);
    });
});

describe('symboles des terrains : légende OACI retouchée (taquets et barres arrondis)', () => {
    test('piste en dur civile : 4 taquets arrondis, disque r36, barre blanche orientée au cap', () => {
        const svg = oaciSymbolSvg('civil-piste-dur', 90);
        assert.equal((svg.match(/stroke-linecap="round"/g) || []).length, 4, '4 taquets');
        assert.ok(svg.includes('<circle cx="50" cy="50" r="36" fill="#174294"/>'), 'disque');
        assert.ok(svg.includes('<path d="M80 44 A6 6 0 0 1 80 56 L20 56 A6 6 0 0 1 20 44 Z" fill="#ffffff"/>'), 'barre est-ouest pour un cap 090');
    });

    test('piste en dur mixte : anneau blanc r35 et disque r27 ; militaire rouge, sans taquets', () => {
        const mx = oaciSymbolSvg('mixte-piste-dur', 40);
        assert.ok(mx.includes('r="35" fill="none" stroke="#174294"') && mx.includes('r="27" fill="#174294"'));
        const mil = oaciSymbolSvg('militaire-piste-dur', 90);
        assert.ok(mil.includes('r="27" fill="#E03020"'));
        assert.ok(!mil.includes('stroke-linecap="round"'), 'militaire : pas de taquets');
    });

    test('piste de plus de 2300 m : la piste elle-même, bouts arrondis', () => {
        const svg = oaciSymbolSvg('civil-piste-dur', 0, 3000);
        assert.ok(svg.includes('A11 11 0 0 1') && !svg.includes('<circle'));
    });

    test('bande : anneau vide r34, sans orientation', () => {
        const bande = oaciSymbolSvg('civil-bande', 90);
        assert.ok(bande.includes('r="34" fill="none"') && !bande.includes('#ffffff'));
    });

    test('hélistation : H au trait ; hydro : ancre à anneau ; privé : P au trait ; désaffecté : croix sans taquets', () => {
        assert.ok(oaciSymbolSvg('civil-helistation', null).includes('stroke-width="8"'));
        assert.ok(oaciSymbolSvg('civil-hydro', null).includes('r="4.5"'));
        assert.ok(oaciSymbolSvg('prive', null).includes('A10 10 0 0 1 53 50'));
        const d = oaciSymbolSvg('desaffecte', null);
        assert.ok(d.includes('#141414') && d.includes('M34 34 L66 66 M66 34 L34 66'));
        assert.equal((d.match(/stroke-linecap="round"/g) || []).length, 1, 'croix seule, sans taquets');
    });

    test('nom inconnu → null ; cap normalisé mod 180', () => {
        assert.equal(oaciSymbolSvg('civil-foo', 90), null);
        assert.equal(oaciSymbolSvg('nimporte', 90), null);
        assert.equal(oaciSymbolSvg('civil-piste-dur', 270), oaciSymbolSvg('civil-piste-dur', 90));
        assert.equal(oaciSymbolSvg('civil-piste-dur', null), oaciSymbolSvg('civil-piste-dur', OACI_BAR_HEADING));
    });
});

describe('MIXTE_OVERRIDES (saisies pilote)', () => {
    test('LFRH Lorient Lann-Bihoué : civil et militaire malgré statut SIA « RST »', () => {
        assert.ok(MIXTE_OVERRIDES.has('LFRH'));
        assert.ok(!MILITARY_OVERRIDES.has('LFRH'));
        assert.equal(classifyOaciSymbol('LFRH', AF('RST'), RW('béton')).icon, 'mixte-piste-dur');
        MIXTE_OVERRIDES.delete('LFRH');
        try {
            assert.equal(classifyOaciSymbol('LFRH', AF('RST'), RW('béton')).icon, 'civil-piste-dur');
        } finally {
            MIXTE_OVERRIDES.add('LFRH');
        }
    });
});

describe('étrangers : RETOUR AUX OLIVES MÉTÉO (retour pilote 28/09)', () => {
    test('hors France → null (olive météo), même avec une base connue', () => {
        assert.equal(classifyOaciSymbol('EGKK', null, null, { surface: 'ASP' }), null);
        assert.equal(classifyOaciSymbol('EBGB', null, null, { surface: 'GRS' }), null);
    });

    test('étranger inconnu de la base → null (pastille)', () => {
        assert.equal(classifyOaciSymbol('ZZZZ', null, null, null), null);
    });

    test('un LF reste prioritairement SIA (civil et militaire LFRH malgré base)', () => {
        assert.equal(classifyOaciSymbol('LFRH', { statut: 'RST' }, [{ d: '07/25', surf: 'béton', main: true }], { surface: 'ASP' }).icon, 'mixte-piste-dur');
    });
});

describe('type étranger depuis openAIP (classifyForeignSymbolOa)', () => {
    test('militaire openAIP → militaire-<surface> ; surface GRS → bande', () => {
        assert.equal(classifyForeignSymbolOa({ military: true, type: 'AD', surface: 'ASP' }).icon, 'militaire-piste-dur');
        assert.equal(classifyForeignSymbolOa({ military: true, type: 'AD', surface: 'GRS' }).icon, 'militaire-bande');
    });
    test('fermé (AD-CLSD) → désaffecté ; HELI → hélistation ; civil sinon', () => {
        assert.equal(classifyForeignSymbolOa({ military: false, type: 'AD-CLSD', surface: 'ASP' }).icon, 'desaffecte');
        assert.equal(classifyForeignSymbolOa({ military: false, type: 'HELI', surface: null }).icon, 'civil-helistation');
        assert.equal(classifyForeignSymbolOa({ military: false, type: 'AD', surface: 'ASP' }).icon, 'civil-piste-dur');
    });
    test('objet vide → null (classement base conservé)', () => {
        assert.equal(classifyForeignSymbolOa(null), null);
    });
});
