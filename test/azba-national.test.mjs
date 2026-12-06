// Activité RTBA nationale : NOTAM AZBA relevés sur SOFIA (série Z, code Q RRCA, créneaux par tronçon
// dans l'item E), filtre du Worker, source de l'appli et allumage des zones.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { azbaSlots, zoneActivation, zoneActivationDetails, zoneActiveToday, notamZoneKeys, parseItemD } from '../js/azba.js';
import { filtrerAzba, estNotamRtba, estNotamActivationZone } from '../worker/azba-filtre.mjs';
import { chargerAzba, getAzbaNotams, azbaUrl, AZBA_AGE_MAX_MS } from '../js/azba-source.js';
import { _rdpKey } from '../js/airspaces.js';

const Q = { code23: 'RR', code45: 'CA', traffic: 'IV', purpose: 'BO', scope: 'W', lower: 0, upper: 32 };
// NOTAM réels relevés sur SOFIA le 19/11/2026.
const Z618 = {
    series: 'Z', number: 618, year: 26, itemA: 'LFBB LFRR', qLine: Q, itemD: '',
    startValidity: '2026-11-19T09:00:00Z', endValidity: '2026-11-20T00:59:00Z',
    itemE: 'ZONES AIRFORCE RTBA ACT\nZONE R57 BRETAGNE\n0900-1100:ACTIVE\n1611-0059:ACTIVE\nZONE R147 CHARENTE\n0930-1100:ACTIVE\n1611-0059:ACTIVE',
};
const Z624 = {
    series: 'Z', number: 624, year: 26, itemA: 'LFEE LFFF', qLine: { ...Q, upper: 65 }, itemD: '',
    startValidity: '2026-11-20T08:30:00Z', endValidity: '2026-11-20T11:00:00Z',
    itemE: 'ZONES AIRFORCE RTBA ACT\nZONE R45A BOURGOGNE\n0900-1100:ACTIVE\nZONE R45S2 LANGRES\n0830-1100:ACTIVE\nZONE R45NS DAMBLAIN\n0830-1100:ACTIVE',
};
const Z625 = {
    series: 'Z', number: 625, year: 26, itemA: 'LFFF LFBB LFMM', qLine: { ...Q, upper: 55 }, itemD: '',
    startValidity: '2026-11-20T08:30:00Z', endValidity: '2026-11-20T11:00:00Z',
    itemE: 'ZONES AIRFORCE RTBA ACT\nZONE R139A CHER SUD\n0840-1000:ACTIVE\nZONE R143 AUVERGNE\n0840-1000:ACTIVE',
};
const T = (iso) => Date.parse(iso);

describe('azbaSlots : créneaux par tronçon de l’item E', () => {
    test('chaque tronçon a ses propres créneaux, en dates absolues', () => {
        const s = azbaSlots(Z625);
        assert.deepEqual([...s.keys()], ['R139A', 'R143']);
        assert.deepEqual(s.get('R139A'), [{ start: T('2026-11-20T08:40:00Z'), end: T('2026-11-20T10:00:00Z') }]);
    });
    test('un créneau qui passe minuit finit le lendemain, borné par la validité', () => {
        const p = azbaSlots(Z618).get('R57');
        assert.deepEqual(p, [
            { start: T('2026-11-19T09:00:00Z'), end: T('2026-11-19T11:00:00Z') },
            { start: T('2026-11-19T16:11:00Z'), end: T('2026-11-20T00:59:00Z') },
        ]);
    });
    test('suffixes de tronçon : chiffres et deux lettres (R45S2, R45NS)', () => {
        assert.deepEqual([...azbaSlots(Z624).keys()], ['R45A', 'R45S2', 'R45NS']);
    });
    test('un NOTAM ordinaire n’a pas de créneaux AZBA', () => {
        assert.equal(azbaSlots({ ...Z618, itemE: 'AREAS LF-R68 A B C ACTIVATED' }), null);
    });
});

describe('zoneActivation avec un NOTAM AZBA', () => {
    const N = [Z618, Z624, Z625];
    test('active pendant son créneau, pas pendant celui d’un autre tronçon du même NOTAM', () => {
        assert.equal(zoneActivation('R139A', N, T('2026-11-20T09:00:00Z'))?.status, 'ACTIVE');
        // R139A s'arrête à 10:00 alors que le NOTAM court jusqu'à 11:00.
        assert.equal(zoneActivation('R139A', N, T('2026-11-20T10:30:00Z')), null);
    });
    test('créneau de nuit : encore active après minuit UTC', () => {
        assert.equal(zoneActivation('R57', N, T('2026-11-20T00:30:00Z'))?.status, 'ACTIVE');
        assert.equal(zoneActivation('R57', N, T('2026-11-20T01:00:00Z')), null);
    });
    test('planifiée entre deux créneaux du même jour', () => {
        assert.equal(zoneActivation('R57', N, T('2026-11-19T13:00:00Z'))?.status, 'PLANIFIEE');
    });
    test('la clé R45 seule n’allume pas les tronçons R45S2 ou R45NS', () => {
        assert.equal(zoneActivation('R45', N, T('2026-11-20T09:00:00Z')), null);
        assert.equal(zoneActivation('R45NS', N, T('2026-11-20T09:00:00Z'))?.status, 'ACTIVE');
    });
    test('zoneActiveToday : tronçon cité mais créneau passé → non active', () => {
        assert.equal(zoneActiveToday({ hor: 'NOTAM', key: 'R139A' }, N, T('2026-11-20T10:30:00Z')), false);
        assert.equal(zoneActiveToday({ hor: 'NOTAM', key: 'R57' }, N, T('2026-11-19T18:45:00Z')), true);
    });
});

describe('zoneActivationDetails : fiche complète', () => {
    test('créneau en cours, source AZBA, niveaux de la ligne Q', () => {
        const [d] = zoneActivationDetails('R57', [{ ...Z618, _source: 'azba' }], T('2026-11-19T18:45:00Z'));
        assert.equal(d.status, 'ACTIVE');
        assert.equal(d.source, 'azba');
        assert.equal(d.rtba, true);
        assert.equal(d.upperFt, 3200);
        assert.deepEqual(d.periods, [{ start: T('2026-11-19T16:11:00Z'), end: T('2026-11-20T00:59:00Z') }]);
    });
    test('le NOTAM du lendemain, publié la veille, figure dans la fiche', () => {
        const d = zoneActivationDetails('R45S2', [Z624], T('2026-11-19T18:45:00Z'));
        assert.equal(d.length, 1);
        assert.deepEqual(d[0].periods, [{ start: T('2026-11-20T08:30:00Z'), end: T('2026-11-20T11:00:00Z') }]);
        // ... sans allumer la zone la veille.
        assert.equal(zoneActivation('R45S2', [Z624], T('2026-11-19T18:45:00Z')), null);
    });
});

describe('désignateurs de tronçon (NOTAM et noms de zones)', () => {
    test('même clé côté NOTAM et côté zone', () => {
        for (const [nom, cle] of [['R 45 S1', 'R45S1'], ['R 45 S6.1', 'R45S6.1'], ['R 49 H3', 'R49H3'], ['R 45 NS', 'R45NS'], ['R 3103 L', 'R3103L']]) {
            assert.equal(_rdpKey(nom), cle, nom);
            assert.ok(notamZoneKeys({ itemE: `ZONE ${nom} ACT` }).has(cle), nom);
            assert.ok(notamZoneKeys({ itemE: `LF-${nom.replace(/ /g, '')} ACT` }).has(cle), nom);
        }
    });
    test('deux lettres qui forment un mot : la clé sans suffixe est gardée', () => {
        const k = notamZoneKeys({ itemE: 'R 45 TO R 46 ACT' });
        assert.ok(k.has('R45') && k.has('R46'));
    });
    test('zéros de tête retirés comme côté zone', () => {
        assert.ok(notamZoneKeys({ itemE: 'R042 ACT' }).has('R42'));
    });
    test('item D : plusieurs plages dans un même groupe sont toutes gardées', () => {
        const g = parseItemD('MON 0830-1100 1230-1600, TUE 0830-1100');
        assert.equal(g.length, 3);
        assert.deepEqual(g.map(x => `${x.from}-${x.to}`), ['0830-1100', '1230-1600', '0830-1100']);
    });
});

describe('Worker : filtrerAzba', () => {
    test('garde les NOTAM RTBA, une seule fois, et écarte le reste', () => {
        const autre = { series: 'R', number: 3453, year: 26, qLine: { code23: 'RR', code45: 'CA' }, itemE: 'AREAS LF-R68 A B C ACTIVATED' };
        const pib = { listnotams: { FIR: [{ sortedNotamsByImpactedAerodromes: [{ sortedNotamsByPurpose: [{ notam: [Z618, autre] }] }] }], Other: { x: [Z618, Z624] } } };
        const out = filtrerAzba(pib);
        assert.deepEqual(out.map(n => n.number), [618, 624]);
        assert.equal(out[0].itemE, Z618.itemE);
        assert.equal(estNotamRtba(autre), false);
    });
    // NOTAM réels relevés sur SOFIA le 20/11/2026.
    const R3385 = { series: 'R', number: 3385, year: 26, itemA: 'LFBB', qLine: { code23: 'RR', code45: 'CA' }, itemD: '16 17 19 20 0730-1530 1930-0030', startValidity: '2026-11-16T07:30:00Z', endValidity: '2026-11-21T23:00:00Z', itemE: 'LF-R203C LA COURTINE ACTIVATED.' };
    const R1522 = { series: 'R', number: 1522, year: 26, itemA: 'LFMM', qLine: { code23: 'RD', code45: 'CA' }, itemD: '', startValidity: '2026-05-23T19:35:00Z', endValidity: '2026-11-22T06:10:00Z', itemE: 'LF-D596 A/B/C ACTIVATED' };
    test('garde aussi les activations de zones R et D françaises (RRCA, RDCA)', () => {
        const zrt = { series: 'R', number: 2909, year: 26, itemA: 'LFOP', qLine: { code23: 'RT', code45: 'CA' }, itemE: "TEMPORARY RESTRICTED AREA (ZRT) 'DRONE ROUEN DEP'" };
        const etrangere = { series: 'F', number: 3528, year: 26, itemA: 'EBBU', qLine: { code23: 'RR', code45: 'CA' }, itemE: 'EBR67 NIVELLES ACT' };
        const modifiee = { series: 'R', number: 1636, year: 26, itemA: 'LFBB', qLine: { code23: 'RR', code45: 'CH' }, itemE: 'LF-R249 MODIFIED' };
        const pib = { listnotams: { FIR: [R3385, R1522, zrt, etrangere, modifiee] } };
        assert.deepEqual(filtrerAzba(pib).map(n => n.number).sort(), [1522, 3385]);
        assert.equal(estNotamActivationZone(R3385), true);
        assert.equal(estNotamActivationZone(zrt), false);
        assert.equal(estNotamActivationZone(etrangere), false);
        assert.equal(estNotamActivationZone(modifiee), false);
    });
    test('une zone R activée par NOTAM s’allume pendant ses créneaux de l’item D', () => {
        assert.equal(zoneActivation('R203C', [R3385], T('2026-11-20T08:00:00Z'))?.status, 'ACTIVE');
        // Entre les deux créneaux (0730-1530 et 1930-0030) : pas active, seulement prévue plus tard.
        const apres = zoneActivation('R203C', [R3385], T('2026-11-20T17:00:00Z'));
        assert.equal(apres?.status, 'PLANIFIEE');
        // Créneau en UTC, comme l'item D du NOTAM, même quand il passe minuit.
        assert.equal(apres.detail, '1930-0030');
    });
});

describe('notamZoneKeys : sous-secteurs énumérés', () => {
    test('« A B C », « A/B/C », « A AND B » et « A, B ET C » donnent chaque sous-secteur', () => {
        assert.deepEqual([...notamZoneKeys({ itemE: 'AREAS LF-R68 A B C ACTIVATED' })], ['R68A', 'R68B', 'R68C']);
        assert.deepEqual([...notamZoneKeys({ itemE: 'LF-D596 A/B/C ACTIVATED' })], ['D596A', 'D596B', 'D596C']);
        assert.deepEqual([...notamZoneKeys({ itemE: 'R203 A AND B ACT' })], ['R203A', 'R203B']);
        assert.deepEqual([...notamZoneKeys({ itemE: 'R 45 A, B ET C' })], ['R45A', 'R45B', 'R45C']);
    });
    test('un mot qui suit n’est pas pris pour un sous-secteur', () => {
        assert.deepEqual([...notamZoneKeys({ itemE: 'R 45 A ACTIVATED' })], ['R45A']);
        assert.deepEqual([...notamZoneKeys({ itemE: "LF-R3B 'VOUZIERS SECHAULT' ACT" })], ['R3B']);
    });
});

describe('appli : chargerAzba', () => {
    test('l’URL passe par le relais et les NOTAM sont marqués « azba »', async () => {
        assert.match(azbaUrl(), /\/azba$/);
        const fetchedAt = new Date().toISOString();
        const ok = await chargerAzba({ fetchImpl: async () => ({ ok: true, json: async () => ({ fetchedAt, notams: [Z618] }) }) });
        assert.equal(ok, true);
        assert.equal(getAzbaNotams().length, 1);
        assert.equal(getAzbaNotams()[0]._source, 'azba');
        // Un relevé trop ancien n'est plus utilisé.
        assert.equal(getAzbaNotams(Date.now() + AZBA_AGE_MAX_MS + 1000).length, 0);
    });
    test('relais en erreur : les données précédentes sont gardées', async () => {
        const ok = await chargerAzba({ fetchImpl: async () => ({ ok: false, json: async () => ({ error: 'SOFIA HTTP 500' }) }) });
        assert.equal(ok, false);
        assert.equal(getAzbaNotams().length, 1);
    });
});

describe('Audit 06/12, P2-12 : état du relevé AZBA, pour que la carte dise quand l’activité RTBA est inconnue', () => {
    test('aucun relevé réussi : « attente » avant la première réponse, « absent » après un échec', async () => {
        const src = await import('../js/azba-source.js?p2-12-absent');
        assert.equal(src.etatAzba(), 'attente');
        assert.equal(await src.chargerAzba({ fetchImpl: async () => { throw new Error('réseau'); } }), false);
        assert.equal(src.etatAzba(), 'absent');
    });
    test('relevé réussi : « ok » pendant 12 h, « ancien » au-delà, même si un relevé suivant échoue', async () => {
        const src = await import('../js/azba-source.js?p2-12-ancien');
        const fetchedAt = '2026-12-06T08:00:00Z';
        assert.equal(await src.chargerAzba({ fetchImpl: async () => ({ ok: true, json: async () => ({ fetchedAt, notams: [Z618] }) }) }), true);
        assert.equal(src.etatAzba(T(fetchedAt) + 3600e3), 'ok');
        assert.equal(await src.chargerAzba({ fetchImpl: async () => ({ ok: false, json: async () => ({ error: 'SOFIA HTTP 500' }) }) }), false);
        assert.equal(src.etatAzba(T(fetchedAt) + src.AZBA_AGE_MAX_MS + 1000), 'ancien');
    });
});
