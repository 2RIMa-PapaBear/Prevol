import { test } from 'node:test';
import assert from 'node:assert/strict';
import { empreinte, lireManifeste, aEnvoyer, nouveauManifeste } from '../scripts/empreintes-cellules.mjs';

const cellule = (ts, items) => Buffer.from(JSON.stringify({ ts, n: items.length, items }));
const zone = (f) => ({ i: 'a', n: 'AARHUS TWR', f: [{ value: f }] });

test('même taille, contenu différent : la cellule repart', () => {
    const avant = cellule('2026-09-01T00:00:00Z', [zone('118.525')]);
    const apres = cellule('2026-11-27T00:00:00Z', [zone('118.530')]);
    assert.equal(avant.length, apres.length);
    const h0 = empreinte('56_10.json', avant), h1 = empreinte('56_10.json', apres);
    assert.notEqual(h0, h1);
    assert.deepEqual(aEnvoyer(new Map([['56_10.json', h1]]), new Set(['56_10.json']), { '56_10.json': h0 }), ['56_10.json']);
});

test('seule la date du run change : rien ne repart', () => {
    const h0 = empreinte('56_10.json', cellule('2026-09-01T00:00:00Z', [zone('118.530')]));
    const h1 = empreinte('56_10.json', cellule('2026-11-27T00:00:00Z', [zone('118.530')]));
    assert.equal(h0, h1);
    assert.deepEqual(aEnvoyer(new Map([['56_10.json', h1]]), new Set(['56_10.json']), { '56_10.json': h0 }), []);
});

test('autre fichier que les cellules : empreinte des octets', () => {
    assert.notEqual(empreinte('renvois.json', Buffer.from('{"ts":1}')), empreinte('renvois.json', Buffer.from('{"ts":2}')));
});

test('sans manifeste en ligne, tout repart ; fichier absent du serveur, il repart', () => {
    const locales = new Map([['1_1.json', 'x'], ['2_2.json', 'y']]);
    assert.deepEqual(aEnvoyer(locales, new Set(['1_1.json', '2_2.json']), null), ['1_1.json', '2_2.json']);
    assert.deepEqual(aEnvoyer(locales, new Set(['1_1.json']), { '1_1.json': 'x', '2_2.json': 'y' }), ['2_2.json']);
    assert.equal(lireManifeste('pas du json'), null);
    assert.equal(lireManifeste('{"v":2,"e":{}}'), null);
    assert.deepEqual(lireManifeste('{"v":1,"e":{"1_1.json":"x"}}'), { '1_1.json': 'x' });
});

test('un envoi raté garde son ancienne empreinte et repart au run suivant', () => {
    const locales = new Map([['1_1.json', 'neuf1'], ['2_2.json', 'neuf2'], ['3_3.json', 'neuf3']]);
    const ancien = { '1_1.json': 'vieux1', '2_2.json': 'vieux2', '9_9.json': 'disparu' };
    const m = nouveauManifeste(locales, ancien, new Set(['1_1.json']));
    assert.deepEqual(m, { v: 1, e: { '1_1.json': 'neuf1', '2_2.json': 'vieux2' } });
    assert.deepEqual(aEnvoyer(locales, new Set(['1_1.json', '2_2.json', '3_3.json']), m.e), ['2_2.json', '3_3.json']);
});
