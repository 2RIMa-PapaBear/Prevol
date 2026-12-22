import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ctrDepuisItems, chargerCtr, dansCtr, avecCtr, _importCtrForTests } from '../js/ctr.js';
import { _expandFileItem } from '../js/espaces-chargement.js';
import { situationAbords, situationTrajet, routeHorsAbords, HORS_ABORDS, ABORDS_SI_CTR_FERMEE, DANS_ABORDS } from '../js/marge-nuit.js';
import { destinationPoint } from '../js/geo.js';

const { items } = JSON.parse(readFileSync(new URL('../data/sia-airspaces.json', import.meta.url), 'utf8'));
const officiels = items.map(z => ({ ..._expandFileItem(z), _sia: true }));
const TERRAIN = { icao: 'LFXX', lat: 47, lon: 0 };
const vers = (cap, km) => destinationPoint(47, 0, cap, km / 1.852);
const carre = (nom, h24, o, e, auSol = true) => ({ nom, h24, auSol, sud: 46.95, nord: 47.05, ouest: o, est: e, anneaux: [[[o, 46.95], [e, 46.95], [e, 47.05], [o, 47.05], [o, 46.95]]] });
const situation = (ctrs, cap, km) => situationAbords(vers(cap, km), avecCtr([TERRAIN], ctrs));
after(() => _importCtrForTests(undefined));

test('CTR tirées des espaces du SIA : nom, H24, plancher au sol', () => {
    const ctrs = ctrDepuisItems(officiels), de = (nom) => ctrs.find(c => c.nom === nom);
    assert.ok(ctrs.length >= 100, `${ctrs.length} CTR`);
    assert.deepEqual(['CTR NICE', 'CTR CHAMBERY 1', 'CTR CANNES 2', 'CTR BORDEAUX MERIGNAC', 'CTR MARSAN', 'CTR LANVEOC 1'].map(n => [de(n).h24, de(n).auSol]), [[true, true], [false, true], [false, false], [true, true], [false, true], [false, true]]);
    assert.ok(dansCtr({ lat: 43.6653, lon: 7.215 }, de('CTR NICE')));
    assert.ok(!dansCtr({ lat: 45.7, lon: 4.9 }, de('CTR NICE')));
});
test('CTR : lecture en échec ou base non chargée = null, jamais « aucune CTR »', async () => {
    assert.equal(await chargerCtr(async () => null), null);
    assert.equal(await chargerCtr(async () => { throw new Error('hors ligne'); }), null);
    assert.ok((await chargerCtr(async () => officiels)).length >= 100);
});
test('FRA.5005 c) [R182] : abords jusqu’à la limite de la CTR, 12 km au plus, ou 12 km sans CTR', () => {
    const h24 = [carre('A', true, -0.05, 0.05)], horaires = [carre('A', false, -0.05, 0.05)];
    assert.deepEqual([3, 5, 11.9, 12.1].map(km => situation(h24, 90, km)), [DANS_ABORDS, HORS_ABORDS, HORS_ABORDS, HORS_ABORDS]);
    assert.deepEqual([3, 5, 11.9, 12.1].map(km => situation(horaires, 90, km)), [DANS_ABORDS, ABORDS_SI_CTR_FERMEE, ABORDS_SI_CTR_FERMEE, HORS_ABORDS]);
    assert.deepEqual([3, 11.9, 12.1].map(km => situation([], 90, km)), [DANS_ABORDS, DANS_ABORDS, HORS_ABORDS]);
    assert.deepEqual([3, 11.9, 12.1].map(km => situation(null, 90, km)), [ABORDS_SI_CTR_FERMEE, ABORDS_SI_CTR_FERMEE, HORS_ABORDS]);
    assert.equal(situation([carre('LARGE', true, -0.5, 0.5)], 90, 13), HORS_ABORDS);
});
test('FRA.5005 c) [R182] : CTR voisine, abords si elle est H24, à vérifier sinon ; CTR sans plancher au sol au-dessus du terrain, ignorée', () => {
    const sienne = carre('A', true, -0.05, 0.05);
    assert.equal(situation([sienne, carre('B', true, 0.05, 0.2)], 90, 7), DANS_ABORDS);
    assert.equal(situation([sienne, carre('B', false, 0.05, 0.2)], 90, 7), ABORDS_SI_CTR_FERMEE);
    assert.equal(situation([carre('HAUTE', true, -0.05, 0.05, false)], 90, 7), DANS_ABORDS);
});
test('FRA.5005 c) [R182] : la route est jugée dès la limite de la CTR, entre deux points du profil', () => {
    const profil = Array.from({ length: 21 }, (_, i) => ({ ...vers(90, i * 1.85), frac: i / 20 }));
    const hors = routeHorsAbords(profil, avecCtr([TERRAIN], [carre('A', true, -0.05, 0.05)]));
    assert.ok(Math.abs(Math.min(...hors.map(p => p.lon)) - 0.05) < 1e-5);
});
test('Trajet : une sortie de CTR entre deux points de la route est vue', () => {
    const abords = avecCtr([TERRAIN], [carre('A', true, -0.05, 0.05)]);
    assert.equal(situationTrajet([vers(90, 2), vers(270, 3), vers(90, 2)], abords), DANS_ABORDS);
    assert.equal(situationTrajet([vers(90, 2), vers(90, 6), vers(90, 2)], abords), HORS_ABORDS);
});
