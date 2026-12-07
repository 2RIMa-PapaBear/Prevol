import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { remarquesAltitude, altitudeMaxRemarque } from '../scripts/lib/remarques-altitude.mjs';
import { altitudesRdp } from '../js/rdp-etiquettes.js';
import { limiteNotam, zoneActivationDetails } from '../js/azba.js';
import { filtrerAzba } from '../worker/azba-filtre.mjs';

const L = (value, unit, sol) => ({ value, unit, ...(sol ? { ref: 'ASFC' } : {}) });

test('Remarques du SIA : phrases d’altitude gardées, altitude maximale d’un tronçon RTBA', () => {
    const rq = remarquesAltitude('Gestionnaire : CDPGE Athis-Mons.#Altitude maximale du plafond 4400 ft AMSL.#Contournement obligatoire.');
    assert.deepEqual(rq, ['Altitude maximale du plafond 4400 ft AMSL.']);
    assert.equal(altitudeMaxRemarque(rq), 4400);
    assert.equal(altitudeMaxRemarque(['Altitude maxi du tronçon : 2 500 ft AMSL.']), 2500);
    assert.equal(altitudeMaxRemarque(['Altitude maxi : 2100 AMSL dans les limites latérales de la TMA AVORD part 1.1.']), null);
    assert.deepEqual(remarquesAltitude('CAG/CAM: contournement en-dessous du plafond réel annoncé :#BASEFUSCO'),
        ['CAG/CAM: contournement en-dessous du plafond réel annoncé : BASEFUSCO']);
    assert.deepEqual(remarquesAltitude('NICE APP (&lt; FL175)'), ['NICE APP (< FL175)']);
    assert.deepEqual(remarquesAltitude('Gestionnaire : CCER Istres.'), []);
});

test('Données SIA : R 69 et R 152 portent l’altitude maximale de la légende OACI (4400 et 4900 ft AMSL)', () => {
    const it = JSON.parse(fs.readFileSync(new URL('../data/sia-airspaces.json', import.meta.url), 'utf8')).items;
    assert.equal(it.find(z => z.n === 'R 69').amx, 4400);
    assert.equal(it.find(z => z.n === 'R 152').amx, 4900);
    assert.ok(it.find(z => z.n === 'R 13 C').rq.some(t => /plafond réel/i.test(t)));
});

test('Étiquettes R, P, D comme la carte OACI : plafond souligné depuis le sol, fraction sinon, « + » au-delà du FL115', () => {
    assert.deepEqual(altitudesRdp(L(0, 1), L(1500, 1)), [{ t: '1500', souligne: true }]);
    assert.deepEqual(altitudesRdp(L(0, 1), L(500, 1, true)), [{ t: '500 ASFC', souligne: true }]);
    assert.deepEqual(altitudesRdp(L(0, 1), L(95, 6)), [{ t: 'FL 095', souligne: true }]);
    assert.deepEqual(altitudesRdp(L(0, 1), L(999, 6)), [{ t: '+', souligne: true }]);
    assert.deepEqual(altitudesRdp(L(800, 1, true), L(2700, 1, true), 4400), [
        { t: 'ALT MAX : 4400', altMax: true }, { t: '2700 ASFC', barre: true }, { t: '800 ASFC' },
    ]);
    assert.deepEqual(altitudesRdp(L(4200, 1), L(195, 6)), [{ t: '+', barre: true }, { t: '4200' }]);
});

test('NOTAM : cases F et G lues, sauf pour un NOTAM RTBA (enveloppe de plusieurs tronçons)', () => {
    assert.deepEqual(limiteNotam('GND'), { txt: 'SFC', ft: 0, ref: 'SFC' });
    assert.deepEqual(limiteNotam('500FT AGL'), { txt: '500 ft AGL', ft: 500, ref: 'ASFC' });
    assert.deepEqual(limiteNotam('4200FT AMSL'), { txt: '4200 ft AMSL', ft: 4200, ref: 'AMSL' });
    assert.deepEqual(limiteNotam('FL85'), { txt: 'FL085', ft: 8500, ref: 'FL' });
    assert.equal(limiteNotam('BIDON'), null);
    const now = Date.parse('2026-12-08T10:00:00Z');
    const base = { series: 'R', number: 3678, year: 26, startValidity: '2026-12-08T08:00:00Z', endValidity: '2026-12-08T18:00:00Z', qLine: { code23: 'RR', code45: 'CA', lower: 42, upper: 195 } };
    const [d] = zoneActivationDetails('R68A', [{ ...base, itemE: 'LF-R68 A B C ACTIVATED', itemF: '4200FT AMSL', itemG: 'FL195' }], now);
    assert.equal(d.plancherNotam.txt, '4200 ft AMSL');
    assert.equal(d.plafondNotam.txt, 'FL195');
    const [r] = zoneActivationDetails('R45A', [{ ...base, series: 'Z', itemE: 'ZONES AIRFORCE RTBA ACT\nZONE R45A BOURGOGNE\n0900-1100:ACTIVE', itemF: 'SFC', itemG: 'FL085' }], now);
    assert.equal(r.plafondNotam, null);
    const [n] = filtrerAzba({ listnotams: [{ ...base, itemE: 'LF-R68 A B C ACTIVATED', itemA: 'LFEE', itemF: '4200FT AMSL', itemG: 'FL195' }] });
    assert.equal(n.itemF, '4200FT AMSL');
    assert.equal(n.itemG, 'FL195');
});
