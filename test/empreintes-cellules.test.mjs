import { test } from 'node:test';
import assert from 'node:assert/strict';
import { empreinte, lireManifeste, aEnvoyer, nouveauManifeste, creerEnvoi } from '../scripts/empreintes-cellules.mjs';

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

test('coupure FTP en cours d\'envoi : reconnexion dans le bon dossier, le reste part', async () => {
    // Faux client : la connexion tombe au 3ᵉ envoi et reste fermée jusqu'à la reconnexion.
    let ferme = false, n = 0;
    const recus = [], reconnexions = [];
    const client = {
        async uploadFrom(_src, cible) {
            if (ferme) throw new Error('Client is closed because read ECONNRESET (data socket)');
            if (++n === 3) { ferme = true; throw new Error('read ECONNRESET'); }
            recus.push(cible);
        },
    };
    const reconnecter = async (dossier) => { reconnexions.push(dossier); ferme = false; };
    const { envoyer, etat } = creerEnvoi(client, reconnecter, { dormir: async () => {} });
    for (const c of ['1_1.json', '2_2.json', '3_3.json', '4_4.json']) assert.equal(await envoyer(c, c, 'data/airspaces/cells'), true, c);
    assert.deepEqual(recus, ['1_1.json', '2_2.json', '3_3.json', '4_4.json']);
    assert.deepEqual(reconnexions, ['data/airspaces/cells']);
    assert.equal(etat.echecsSuite, 0);
});

test('connexion perdue pour de bon : échecs comptés de suite, remis à zéro au premier succès', async () => {
    let enPanne = true;
    const client = { async uploadFrom() { if (enPanne) throw new Error('Client is closed'); } };
    let tentatives = 0;
    const { envoyer, etat } = creerEnvoi(client, async () => { tentatives++; throw new Error('refus'); }, { dormir: async () => {} });
    assert.equal(await envoyer('a', 'a', 'd'), false);
    assert.equal(await envoyer('b', 'b', 'd'), false);
    assert.equal(etat.echecsSuite, 2);
    assert.equal(tentatives, 4, 'deux reconnexions tentées par fichier (3 essais)');
    assert.match(etat.derniere.message, /closed/);
    enPanne = false;
    assert.equal(await envoyer('c', 'c', 'd'), true);
    assert.equal(etat.echecsSuite, 0);
});

test('upload-cells : la boucle des cellules s\'arrête après MAX_ECHECS_SUITE échecs de suite', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync(new URL('../scripts/upload-cells.mjs', import.meta.url), 'utf8');
    assert.match(src, /creerEnvoi\(client, reconnecter\)/);
    assert.match(src, /envoi\.etat\.echecsSuite < MAX_ECHECS_SUITE\) continue;/);
    assert.match(src, /'index des cellules vides', path\.posix\.dirname\(FICHIER_CELLULES_VIDES\)\)/);
});
