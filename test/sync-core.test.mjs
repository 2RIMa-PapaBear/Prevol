import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    nouveauCode, normaliserCode, identifiantDuCode, chiffrer, dechiffrer,
    lireReglages, ecrireReglages, empreinte, decider, estCleSynchro,
} from '../js/sync-core.js';

function stockage(entrees) {
    const m = new Map(Object.entries(entrees));
    return {
        get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null,
        getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k),
        brut: m,
    };
}

test('code : 26 signes sans 0, 1, O ni I, saisie tolérante', () => {
    const code = nouveauCode();
    assert.match(code, /^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){5}-[A-HJ-NP-Z2-9]{2}$/);
    assert.equal(normaliserCode(code.toLowerCase().replace(/-/g, ' ')), code);
    assert.equal(normaliserCode('abcd'), null);
    assert.equal(normaliserCode(code.replace(/^./, '0')), null);
    assert.notEqual(nouveauCode(), code);
});

test('identifiant : stable pour un code, différent d’un code à l’autre, sans révéler le code', async () => {
    const code = nouveauCode();
    const id = await identifiantDuCode(code);
    assert.match(id, /^[0-9a-f]{64}$/);
    assert.equal(await identifiantDuCode(code), id);
    assert.notEqual(await identifiantDuCode(nouveauCode()), id);
    assert.ok(!id.includes(code.replace(/-/g, '').toLowerCase()));
});

test('chiffrement : aller-retour, illisible avec un autre code, altération détectée', async () => {
    const code = nouveauCode();
    const contenu = { v: 1, donnees: { 'ac-fleet': '[{"registration":"F-GABC"}]' } };
    const blob = await chiffrer(code, contenu);
    assert.ok(!Buffer.from(blob, 'base64').toString('latin1').includes('F-GABC'));
    assert.deepEqual(await dechiffrer(code, blob), contenu);
    await assert.rejects(dechiffrer(nouveauCode(), blob));
    const octets = Buffer.from(blob, 'base64');
    octets[octets.length - 1] ^= 1;
    await assert.rejects(dechiffrer(code, octets.toString('base64')));
    assert.notEqual(await chiffrer(code, contenu), blob); // IV tiré à chaque envoi
});

test('réglages : seules les clés prévues partent, le code et l’état de synchro jamais', () => {
    assert.ok(estCleSynchro('ac-fleet') && estCleSynchro('ac-wb-loads-abc'));
    assert.ok(!estCleSynchro('sync-code') && !estCleSynchro('sync-etat') && !estCleSynchro('search-history'));
    const st = stockage({ 'favorites': '["LFRN"]', 'ac-fleet': '[]', 'sync-code': 'X', 'search-history': '[]' });
    assert.deepEqual(Object.keys(lireReglages(st)), ['ac-fleet', 'favorites']);
});

test('réglages reçus : remplacent les clés synchronisées, ignorent le reste', () => {
    const st = stockage({ 'ac-fleet': '[1]', 'ac-wb-loads-a': '{}', 'sync-code': 'MON-CODE', 'search-history': '[]' });
    const r = ecrireReglages(st, { 'ac-fleet': '[2]', 'favorites': '["LFRN"]', 'sync-code': 'PIRATE', 'autre': 'x' });
    assert.deepEqual(r, { ok: true, changes: 3 });
    assert.equal(st.getItem('ac-fleet'), '[2]');
    assert.equal(st.getItem('favorites'), '["LFRN"]');
    assert.equal(st.getItem('ac-wb-loads-a'), null);
    assert.equal(st.getItem('sync-code'), 'MON-CODE');
    assert.equal(st.getItem('autre'), null);
    assert.equal(st.getItem('search-history'), '[]');
});

test('réglages reçus, stockage plein : tout ou rien, la synchro suivante réessaie sans conflit', () => {
    const avant = { 'ac-fleet': 'ANCIENNE', 'ac-active-id': 'A', 'ac-wb-loads-B': 'chargB', 'favorites': '["LFRS"]' };
    const serveur = { 'ac-fleet': 'NOUVELLE', 'ac-active-id': 'C', 'ac-wb-loads-C': 'chargC', 'favorites': '["LFRS","LFRZ"]' };
    const st = stockage(avant);
    let ecritures = 0;
    const setItem = st.setItem;
    st.setItem = (k, v) => {
        if (++ecritures === 3) throw new DOMException('plein', 'QuotaExceededError');
        return setItem(k, v);
    };
    const etat = { rev: 7, empreinte: empreinte(lireReglages(st)) };
    assert.deepEqual(ecrireReglages(st, serveur), { ok: false, changes: 0 });
    assert.deepEqual(Object.fromEntries(st.brut), avant, 'rien d’écrit, rien de supprimé : flotte et avion actif restent appariés');
    assert.equal(decider({ etat, empreinteLocale: empreinte(lireReglages(st)), revServeur: 8, empreinteServeur: empreinte(serveur) }), 'recevoir',
        'pas de faux conflit, donc jamais de demi-état proposé à l’envoi');
});

test('empreinte : identique pour les mêmes données, différente sinon', () => {
    assert.equal(empreinte({ a: '1' }), empreinte({ a: '1' }));
    assert.notEqual(empreinte({ a: '1' }), empreinte({ a: '2' }));
});

test('décision : envoyer, recevoir, rien ou conflit selon ce qui a changé', () => {
    const etat = { rev: 2, empreinte: 'a' };
    assert.equal(decider({ etat: null, empreinteLocale: 'a', revServeur: 0 }), 'envoyer');
    assert.equal(decider({ etat: null, empreinteLocale: 'a', revServeur: 3, empreinteServeur: 'a' }), 'aligner');
    assert.equal(decider({ etat: null, empreinteLocale: 'a', revServeur: 3, empreinteServeur: 'b' }), 'conflit');
    assert.equal(decider({ etat, empreinteLocale: 'a', revServeur: 2 }), 'rien');
    assert.equal(decider({ etat, empreinteLocale: 'b', revServeur: 2 }), 'envoyer');
    assert.equal(decider({ etat, empreinteLocale: 'a', revServeur: 3, empreinteServeur: 'c' }), 'recevoir');
    assert.equal(decider({ etat, empreinteLocale: 'b', revServeur: 3, empreinteServeur: 'c' }), 'conflit');
    assert.equal(decider({ etat, empreinteLocale: 'b', revServeur: 3, empreinteServeur: 'b' }), 'aligner');
});

test('décision : serveur vide ou revenu en arrière, l’appareil n’est jamais écrasé d’office', () => {
    const etat = { rev: 5, empreinte: 'a' };
    assert.equal(decider({ etat, empreinteLocale: 'a', revServeur: 0, empreinteServeur: null }), 'absent');
    assert.equal(decider({ etat, empreinteLocale: 'b', revServeur: 0, empreinteServeur: null }), 'absent');
    assert.equal(decider({ etat, empreinteLocale: 'a', revServeur: 4, empreinteServeur: 'c' }), 'conflit');
    assert.equal(decider({ etat, empreinteLocale: 'b', revServeur: 4, empreinteServeur: 'c' }), 'conflit');
    assert.equal(decider({ etat, empreinteLocale: 'a', revServeur: 1, empreinteServeur: 'a' }), 'aligner');
    assert.equal(decider({ etat, empreinteLocale: 'a', revServeur: 6, empreinteServeur: 'c' }), 'recevoir');
});

test('réglages : un contenu absent n’efface rien, un contenu vide envoyé par un appareil est appliqué', () => {
    const st = stockage({ 'ac-fleet': '[1]' });
    for (const rien of [null, undefined, 'texte', []]) assert.deepEqual(ecrireReglages(st, rien), { ok: false, changes: 0 });
    assert.equal(st.getItem('ac-fleet'), '[1]');
    assert.deepEqual(ecrireReglages(st, {}), { ok: true, changes: 1 });
});

test('sync/ publié en prod et sur le canal test', () => {
    const prod = fs.readFileSync(new URL('../scripts/deploy-ftp.mjs', import.meta.url), 'utf8');
    const canal = fs.readFileSync(new URL('../scripts/deploy-test.mjs', import.meta.url), 'utf8');
    const liste = (s) => s.match(/const ALLOWED = \[([\s\S]*?)\];/)[1];
    assert.ok(/'sync\/'/.test(liste(prod)));
    assert.ok(/'sync\/'/.test(liste(canal)));
});
