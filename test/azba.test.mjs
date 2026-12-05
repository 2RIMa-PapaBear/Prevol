import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseItemD, notamZoneKeys, zoneActivation, zoneActiveToday, zoneActivationDetails, notamTrigger } from '../js/azba.js';
const N = (over = {}) => ({
    series: 'P', number: 123, year: 2026,
    startValidity: '2026-09-01T00:00:00Z', endValidity: '2026-09-30T23:59:00Z',
    itemD: '', itemE: '', ...over,
});
// Le détail d'activation est en UTC, comme l'item D du NOTAM.
const utcRange = (a, b) => `${a}-${b}`;
// Heures locales converties en UTC (lever et coucher du soleil sont fournis en heure locale).
const utcDeLocal = (a, b, at) => {
    const shift = new Date(at).getTimezoneOffset();
    const f = (s) => {
        const min = ((parseInt(s.slice(0, 2), 10) * 60 + parseInt(s.slice(2), 10) + shift) % 1440 + 1440) % 1440;
        return `${String(Math.floor(min / 60)).padStart(2, '0')}${String(min % 60).padStart(2, '0')}`;
    };
    return `${f(a)}-${f(b)}`;
};

describe('parseItemD (formats réels SOFIA 12/09)', () => {
    test('plage quotidienne simple (« 0600-1900 », « 0630-1530 »)', () => {
        for (const s of ['0600-1900', '0630-1530']) {
            const g = parseItemD(s);
            assert.equal(g.length, 1, s);
            assert.equal(g[0].from, s.slice(0, 4), s);
            assert.equal(g[0].to, s.slice(5), s);
            assert.equal(g[0].days, null, s);
            assert.equal(g[0].weekdays, null, s);
        }
    });

    test('groupes de jours du mois séparés par virgules', () => {
        const g = parseItemD('06 12 20 0700-1600, 09 16 0700-1030, 08 10 15 17 1200-1600');
        assert.equal(g.length, 3);
        assert.deepEqual([...g[0].days].sort((a, b) => a - b), [6, 12, 20]);
        assert.equal(g[0].from, '0700');
        assert.equal(g[0].to, '1600');
        assert.deepEqual([...g[2].days].sort((a, b) => a - b), [8, 10, 15, 17]);
        assert.equal(g[1].to, '1030');
    });

    test('SR-SS et MON-FRI 1200-SS', () => {
        const g1 = parseItemD('SR-SS');
        assert.equal(g1[0].from, 'SR');
        assert.equal(g1[0].to, 'SS');
        const g2 = parseItemD('MON-FRI 1200-SS');
        assert.deepEqual([...g2[0].weekdays].sort((a, b) => a - b), [1, 2, 3, 4, 5]);
        assert.equal(g2[0].from, '1200');
        assert.equal(g2[0].to, 'SS');
    });

    test('vide / H24 → null (activation permanente sur la validité)', () => {
        assert.equal(parseItemD(''), null);
        assert.equal(parseItemD(null), null);
        assert.equal(parseItemD('H24'), null);
    });
});

describe('notamZoneKeys (désignateurs cités dans l item E)', () => {
    test('formats espacé, collé, avec lettre, préfixe LF-', () => {
        assert.ok(notamZoneKeys(N({ itemE: 'ZONE R 71 ACTIVE PAR NOTAM' })).has('R71'));
        assert.ok(notamZoneKeys(N({ itemE: 'D56B ACT TIR' })).has('D56B'));
        const k3 = notamZoneKeys(N({ itemE: 'P 23 / LF-R278A' }));
        assert.ok(k3.has('P23') && k3.has('R278A'), [...k3].join(','));
    });

    test('sans désignateur → ensemble vide', () => {
        assert.equal(notamZoneKeys(N({ itemE: 'RWY 04 CLSD WIP' })).size, 0);
    });
});

describe('zoneActivation (statut du jour)', () => {
    const now = new Date('2026-09-13T10:00:00').getTime();

    test('plage quotidienne couvrant 10h → ACTIVE 0600-1900', () => {
        const r = zoneActivation('R71', [N({ itemD: '0600-1900', itemE: 'R 71' })], now);
        assert.equal(r.status, 'ACTIVE');
        assert.equal(r.detail, utcRange('0600', '1900'));
        assert.equal(r.notam.series, 'P');
    });

    test('plage à venir aujourd\u2019hui → PLANIFIEE', () => {
        const r = zoneActivation('R71', [N({ itemD: '1400-1700', itemE: 'R 71' })], now);
        assert.equal(r.status, 'PLANIFIEE');
        assert.equal(r.detail, utcRange('1400', '1700'));
    });

    test('jour du mois non prévu (13 absent de 06 12 20) → null', () => {
        assert.equal(zoneActivation('R71', [N({ itemD: '06 12 20 0700-1600', itemE: 'R 71' })], now), null);
    });

    test('DIMANCHE hors MON-FRI → null', () => {
        assert.equal(zoneActivation('R71', [N({ itemD: 'MON-FRI 1200-SS', itemE: 'R 71' })], now), null);
    });

    test('sans item D → ACTIVE H24 pendant la validité', () => {
        const r = zoneActivation('R71', [N({ itemE: 'R 71 ACT TIR' })], now);
        assert.equal(r.status, 'ACTIVE');
        assert.equal(r.detail, 'H24');
    });

    test('validité échue ou à venir → ignoré', () => {
        const echu = zoneActivation('R71', [N({ itemD: '0600-1900', itemE: 'R 71', startValidity: '2026-08-01T00:00:00Z', endValidity: '2026-09-01T00:00:00Z' })], now);
        assert.equal(echu, null);
        const futur = zoneActivation('R71', [N({ itemD: '0600-1900', itemE: 'R 71', startValidity: '2026-09-20T00:00:00Z', endValidity: '2026-09-30T00:00:00Z' })], now);
        assert.equal(futur, null);
    });

    test('zone sans NOTAM correspondant dans le dossier → null', () => {
        assert.equal(zoneActivation('D99', [N({ itemD: '0600-1900', itemE: 'R 71' })], now), null);
        assert.equal(zoneActivation('R71', [], now), null);
    });
});

describe('zoneActivation — item D en UTC (fiche audit n°1, 27/09)', () => {
    const Z = (s) => Date.parse(`2026-09-13T${s}:00Z`);

    test('0800-1000Z : ACTIVE à 08:30Z', () => {
        const r = zoneActivation('R71', [N({ itemD: '0800-1000', itemE: 'R 71' })], Z('08:30'));
        assert.equal(r?.status, 'ACTIVE');
    });

    test('0800-1000Z : terminée à 10:30Z → null', () => {
        assert.equal(zoneActivation('R71', [N({ itemD: '0800-1000', itemE: 'R 71' })], Z('10:30')), null);
    });

    test('1400-1700Z à 08:30Z → PLANIFIEE', () => {
        const r = zoneActivation('R71', [N({ itemD: '1400-1700', itemE: 'R 71' })], Z('08:30'));
        assert.equal(r?.status, 'PLANIFIEE');
    });

    test('plage traversant minuit UTC (1900-0600Z) : ACTIVE à 20:00Z', () => {
        const r = zoneActivation('R71', [N({ itemD: '1900-0600', itemE: 'R 71' })], Z('20:00'));
        assert.equal(r?.status, 'ACTIVE');
    });

    test('SR-SS : sunTimes en minutes locales → ACTIVE en pleine journée, détail en UTC', () => {
        const r = zoneActivation('R71', [N({ itemD: 'SR-SS', itemE: 'R 71' })],
            new Date('2026-09-13T12:00:00').getTime(), { sr: 6 * 60 + 10, ss: 21 * 60 + 20 });
        assert.equal(r?.status, 'ACTIVE');
        const at = new Date('2026-09-13T12:00:00').getTime();
        assert.equal(r.detail, utcDeLocal('0610', '2120', at));
    });
});

describe('zoneActivation — bouclage minuit local (fiche audit n°27)', () => {
    const Z = (s) => Date.parse(`2026-09-13T${s}:00Z`);

    test('2300-2350Z : ACTIVE à 23:15Z (heures locales du lendemain)', () => {
        const r = zoneActivation('R71', [N({ itemD: '2300-2350', itemE: 'R 71' })], Z('23:15'));
        assert.equal(r?.status, 'ACTIVE');
        assert.equal(r.detail, '2300-2350');
    });

    test('0000-0050Z : ACTIVE à 00:15Z (heures locales de la veille)', () => {
        const r = zoneActivation('R71', [N({ itemD: '0000-0050', itemE: 'R 71' })], Z('00:15'));
        assert.equal(r?.status, 'ACTIVE');
    });

    test('2200-0200Z : ACTIVE à 23:00Z (traversée minuit après bouclage)', () => {
        const r = zoneActivation('R71', [N({ itemD: '2200-0200', itemE: 'R 71' })], Z('23:00'));
        assert.equal(r?.status, 'ACTIVE');
    });

    test('2300-2350Z : PLANIFIEE à 22:30Z, terminée (null) à 23:55Z', () => {
        const avant = zoneActivation('R71', [N({ itemD: '2300-2350', itemE: 'R 71' })], Z('22:30'));
        assert.equal(avant?.status, 'PLANIFIEE');
        assert.equal(zoneActivation('R71', [N({ itemD: '2300-2350', itemE: 'R 71' })], Z('23:55')), null);
    });
});

describe('zoneActiveToday (B2 v2 : trait plein / pointillé)', () => {
    const now = new Date('2026-09-13T10:00:00').getTime();
    const NACT = (over = {}) => N({ itemD: '0600-1900', itemE: 'R 71', ...over });

    test('hor=NOTAM avec activation du jour (même à venir) → PLEIN', () => {
        assert.equal(zoneActiveToday({ hor: 'NOTAM', key: 'R71' }, [NACT()], now), true);
        assert.equal(zoneActiveToday({ hor: 'NOTAM', key: 'R71' }, [NACT({ itemD: '1400-1700' })], now), true, 'plage à venir aujourd\u2019hui = zone active CE JOUR');
    });

    test('hor=NOTAM sans activation ce jour (06 12 20 alors qu\u2019on est le 13) → POINTILLÉ', () => {
        assert.equal(zoneActiveToday({ hor: 'NOTAM', key: 'R71' }, [NACT({ itemD: '06 12 20 0700-1600' })], now), false);
    });

    test('hor=NOTAM mais dossier vide ou sans correspondance → PLEIN (pas d\u2019info ≠ inactive)', () => {
        assert.equal(zoneActiveToday({ hor: 'NOTAM', key: 'R71' }, [], now), true);
        assert.equal(zoneActiveToday({ hor: 'NOTAM', key: 'R71' }, [NACT({ itemE: 'D 42' })], now), true);
    });

    test('H24, HX, hor absent, zone non R/D/P → PLEIN (statu quo)', () => {
        assert.equal(zoneActiveToday({ hor: 'H24', key: 'R71' }, [NACT({ itemD: '06 12 20 0700-1600' })], now), true);
        assert.equal(zoneActiveToday({ hor: 'HX', key: 'R71' }, [NACT({ itemD: '06 12 20 0700-1600' })], now), true);
        assert.equal(zoneActiveToday({ hor: null, key: null }, [NACT()], now), true);
    });
});

describe('zoneActivation : jours de l\'item D en UTC (B9, audit 25/10)', () => {
    const N = (itemD) => ({ itemE: 'R45A ACTIVE', itemD, series: 'R', number: 1, year: 26,
        startValidity: '2026-10-01T00:00:00Z', endValidity: '2026-11-30T00:00:00Z' });
    test('jour 25 seul, 0000-0500Z : actif à 00:30Z le 25, même si l\'heure locale est différente', () => {
        const r = zoneActivation('R45A', [N('25 0000-0500')], Date.parse('2026-10-25T00:30:00Z'));
        assert.equal(r?.status, 'ACTIVE');
    });
    test('jour 25 seul : inactif à 23:30Z le 24 (le 25 en heure de Paris, mais pas en UTC)', () => {
        const r = zoneActivation('R45A', [N('25 0000-0500')], Date.parse('2026-10-24T23:30:00Z'));
        assert.equal(r, null);
    });
    test('jours sans horaire : ACTIVE H24 le jour UTC indiqué', () => {
        const r = zoneActivation('R45A', [N('25')], Date.parse('2026-10-25T12:00:00Z'));
        assert.equal(r?.detail, 'H24');
    });
});

describe('NOTAM « trigger » (code Q en TT) : annonce d\'un SUP AIP, aucune zone activée', () => {
    // R1168/26 réel : annonce du SUP AIP 077/26, sans item D, qui met LF-D18 A1 en sommeil.
    const R1168 = N({
        series: 'R', number: 1168, year: 26,
        startValidity: '2026-05-01T00:00:00Z', endValidity: '2027-04-30T23:59:00Z',
        qLine: { code23: 'RT', code45: 'TT' }, itemD: undefined,
        itemE: "NOTAM TRIGGER - SUP AIP 077/26. CREATION DE 7 ZONES REGLEMENTEES TEMPORAIRES ('ZRT') AU PROFIT D'ACTIVITES SPECIFIQUES DEFENSE, MISE EN SOMMEIL DES ZONES LF-D18A1 ET A2 ET MODIFICATION DES ZONES LF-D18A3 ET A5 EN FIR BREST ET BORDEAUX.",
    });
    const t = Date.parse('2026-11-29T12:00:00Z');
    test('reconnu comme trigger par son code Q', () => {
        assert.equal(notamTrigger(R1168), true);
        assert.equal(notamTrigger(N({ qLine: { code23: 'RD', code45: 'CA' } })), false);
    });
    test('D18 A1 et D18 A3 ne sont pas allumées', () => {
        assert.equal(zoneActivation('D18A1', [R1168], t), null);
        assert.equal(zoneActivation('D18A3', [R1168], t), null);
    });
    test('une zone à activation par NOTAM reste pleine (pas « inactive aujourd\'hui »)', () => {
        assert.equal(zoneActiveToday({ hor: 'NOTAM', key: 'D18A1' }, [R1168], t), true);
    });
    test('le NOTAM reste listé dans la fiche de la zone, sans activation', () => {
        const fiche = zoneActivationDetails('D18A1', [R1168], t);
        assert.equal(fiche.length, 1);
        assert.equal(fiche[0].status, 'OFF');
    });
});

describe('item D : plages de jours et créneau qui passe minuit', () => {
    const Z = (d) => N({ itemD: d, itemE: 'R 71' });
    test('« 12-15 0800-1700 » : jours 12 à 15 seulement', () => {
        assert.deepEqual([...parseItemD('12-15 0800-1700')[0].days], [12, 13, 14, 15]);
        assert.equal(zoneActivation('R71', [Z('12-15 0800-1700')], Date.parse('2026-09-13T10:00:00Z'))?.status, 'ACTIVE');
        assert.equal(zoneActivation('R71', [Z('12-15 0800-1700')], Date.parse('2026-09-20T10:00:00Z')), null);
    });
    test('« 29-02 » à cheval sur deux mois : 29, 30, 31, 1, 2', () => {
        assert.deepEqual([...parseItemD('29-02 0800-1700')[0].days].sort((a, b) => a - b), [1, 2, 29, 30, 31]);
    });
    test('« 12 2200-0200 » : encore actif le 13 à 01:00Z', () => {
        assert.equal(zoneActivation('R71', [Z('12 2200-0200')], Date.parse('2026-09-13T01:00:00Z'))?.status, 'ACTIVE');
        assert.notEqual(zoneActivation('R71', [Z('12 2200-0200')], Date.parse('2026-09-12T01:00:00Z'))?.status, 'ACTIVE', 'pas la nuit du 11 au 12');
    });
});

describe('Champ D : plusieurs jours, chacun avec sa plage, dans un même groupe', () => {
    test('« MON 0800-1200 WED 1400-1600 » : lundi le matin seulement, mercredi l\'après-midi seulement', () => {
        const g = parseItemD('MON 0800-1200 WED 1400-1600');
        const vu = g.map(x => [[...(x.weekdays || [])].join(), x.from, x.to]);
        assert.deepEqual(vu, [['1', '0800', '1200'], ['3', '1400', '1600']]);
    });
    test('« MON WED 0800-1200 » reste une plage commune aux deux jours', () => {
        const g = parseItemD('MON WED 0800-1200');
        assert.deepEqual(g.map(x => [[...x.weekdays].join(), x.from, x.to]), [['1,3', '0800', '1200']]);
    });
    test('« 05 0830-1100 1230-1600 » garde les deux plages du même jour', () => {
        const g = parseItemD('05 0830-1100 1230-1600');
        assert.deepEqual(g.map(x => [[...x.days].join(), x.from, x.to]), [['5', '0830', '1100'], ['5', '1230', '1600']]);
    });
});

test('Champ D : un mot inconnu après une plage n\'ouvre pas une journée entière', () => {
    const g = parseItemD('MON 0800-1200 EXC');
    assert.deepEqual(g.map(x => [[...x.weekdays].join(), x.from, x.to]), [['1', '0800', '1200']]);
});
