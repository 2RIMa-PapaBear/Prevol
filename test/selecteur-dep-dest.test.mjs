import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basculeDepDest } from '../js/selecteur-dep-dest.js';

const route = { depart: 'LFRN', destination: 'LFRS' };

// Enchaîne les clics comme le gestionnaire d'app.js et renvoie le terrain affiché après chacun.
function cliquer(cotes, depart = { affiche: 'LFRN', departMemo: null, vueDest: false }) {
    let etat = { ...depart };
    const vus = [];
    for (const cote of cotes) {
        const a = basculeDepDest(cote, { ...route, ...etat });
        if (a) etat = { affiche: a.icao, departMemo: a.departMemo, vueDest: a.vueDest };
        vus.push(etat.affiche);
    }
    return { vus, etat };
}

test('TAF destination puis METAR départ : retour au départ', () => {
    assert.deepEqual(cliquer(['dest', 'dep']).vus, ['LFRS', 'LFRN']);
});

test('deux clics sur TAF destination : le départ reste le départ', () => {
    const { vus, etat } = cliquer(['dest', 'dest']);
    assert.deepEqual(vus, ['LFRS', 'LFRS']);
    assert.equal(etat.departMemo, 'LFRN');
    assert.deepEqual(cliquer(['dest', 'dest', 'dep']).vus.at(-1), 'LFRN');
});

test('second clic sur le bouton actif : aucune action', () => {
    assert.equal(basculeDepDest('dest', { ...route, affiche: 'LFRS', departMemo: 'LFRN', vueDest: true }), null);
    assert.equal(basculeDepDest('dep', { ...route, affiche: 'LFRN', departMemo: null, vueDest: false }), null);
});

test('destination vide ou invalide : TAF destination ne fait rien', () => {
    for (const destination of ['', 'LF', 'L1-2']) {
        assert.equal(basculeDepDest('dest', { depart: 'LFRN', destination, affiche: 'LFRN', vueDest: false }), null);
    }
});

test('autre terrain affiché : METAR départ ramène le départ de la route', () => {
    const a = basculeDepDest('dep', { ...route, affiche: 'LFRB', departMemo: null, vueDest: false });
    assert.deepEqual(a, { icao: 'LFRN', departMemo: null, vueDest: false, message: 'metar' });
});

test('terrain affiché égal à la destination : le départ mémorisé est celui de la route', () => {
    const a = basculeDepDest('dest', { ...route, affiche: 'LFRS', departMemo: null, vueDest: false });
    assert.equal(a.departMemo, 'LFRN');
});

test('codes en minuscules ou avec espaces acceptés', () => {
    const a = basculeDepDest('dest', { depart: ' lfrn ', destination: 'lfrs', affiche: 'lfrn', vueDest: false });
    assert.deepEqual(a, { icao: 'LFRS', departMemo: 'LFRN', vueDest: true, message: 'taf' });
});
