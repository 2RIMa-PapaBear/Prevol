import test from 'node:test';
import { deepEqual, equal, ok } from 'node:assert/strict';
import { selectEcheancesForWindow, utc14ToMs } from '../js/sigwx-dossier.js';

const D = '20261002';
const u = (h, m = 0) => `${D}${String(h).padStart(2, '0')}${String(m).padStart(2, '0')}00`;
const ms = (h, m = 0) => Date.UTC(2026, 9, 2, h, m);
const WINTEM = [u(15), u(18), u(21), '20261003000000', '20261003030000'];

test('utc14ToMs : format AEROWEB 14 chiffres', () => {
    equal(utc14ToMs('20261002150000'), Date.UTC(2026, 9, 2, 15), 'parse explicite UTC');
    ok(Number.isNaN(utc14ToMs('15h00')), 'format invalide → NaN');
});

test('vol DANS une plage : une seule carte retenue', () => {
    const sel = selectEcheancesForWindow(WINTEM, ms(15), ms(16));
    deepEqual(sel.map(e => e.utc), [u(15)], 'carte 15 h seule');
});

test('vol À CHEVAL sur deux plages : les DEUX cartes (totalité du vol)', () => {
    const sel = selectEcheancesForWindow(WINTEM, ms(15), ms(17));
    deepEqual(sel.map(e => e.utc), [u(15), u(18)], 'cartes 15 h + 18 h');
});

test('vol long sur série 3 h : 3 cartes, sans plafond', () => {
    const sel = selectEcheancesForWindow(WINTEM, ms(14), ms(22, 30));
    deepEqual(sel.map(e => e.utc), [u(15), u(18), u(21)], '3 cartes WinTEM');
});

test('plafond fronts = 2 : première + dernière retenues', () => {
    const sel = selectEcheancesForWindow(WINTEM, ms(14), ms(22, 30), 2);
    deepEqual(sel.map(e => e.utc), [u(15), u(21)], 'bornes de couverture, milieu écarté');
});

test('TEMSI à échéance unique sans recouvrement : repli sur la seule carte', () => {
    const sel = selectEcheancesForWindow([u(15)], ms(9), ms(10, 30));
    deepEqual(sel.map(e => e.utc), [u(15)], 'repli : la plus proche du milieu');
});

test('fronts 6-12 h : vol 20 h → analyse 12 h + prévision 00 h', () => {
    const FRONTS = [u(0), u(6), u(12), '20261003000000', '20261003120000', '20261004000000'];
    const sel = selectEcheancesForWindow(FRONTS, ms(10), Date.UTC(2026, 9, 3, 6), 2);
    deepEqual(sel.map(e => e.utc), [u(12), '20261003000000']);
});

test('entrées [{utc}] désordonnées : retenues triées par heure', () => {
    const sel = selectEcheancesForWindow(
        [{ utc: u(21) }, { utc: u(15) }, { utc: u(18) }], ms(15), ms(17));
    deepEqual(sel.map(e => e.utc), [u(15), u(18)]);
});

test('liste vide ou invalide : aucune carte', () => {
    deepEqual(selectEcheancesForWindow([], ms(15), ms(17)), []);
    deepEqual(selectEcheancesForWindow(null, ms(15), ms(17)), []);
    deepEqual(selectEcheancesForWindow(['n/a', ''], ms(15), ms(17)), []);
});
