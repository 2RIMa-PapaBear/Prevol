import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chargeConfigLocale } from '../js/config.js';
import { urlsInterdites, fichiersInterditsEnLigne, controlerFichiersInterdits } from '../scripts/fichiers-interdits.mjs';

test('config.local.js : chargé sur le poste local seulement, jamais en ligne', () => {
    for (const h of ['localhost', '127.0.0.1', '[::1]']) assert.equal(chargeConfigLocale(h), true, h);
    for (const h of ['prevol.localhost', 'papabear56.pages-perso.free.fr', 'papabear56.free.fr', '', undefined, 'localhost.evil.com']) {
        assert.equal(chargeConfigLocale(h), false, String(h));
    }
    const src = fs.readFileSync(new URL('../js/config.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /'\/js\/config\.local\.js'/, 'le canal test ne va plus le chercher à la racine de la prod');
});

test('fichiers interdits : racine et canal test, secret en ligne = échec', async () => {
    const urls = urlsInterdites('https://x');
    assert.deepEqual(urls, ['https://x/js/config.local.js', 'https://x/deploy.config.json',
        'https://x/test/js/config.local.js', 'https://x/test/deploy.config.json']);
    const reponses = (table) => async (url) => {
        const s = table[url.split('?')[0].replace(/^https:\/\/[^/]+\//, '')];
        if (s === 'reseau') throw new Error('réseau');
        return { ok: s === 200, status: s ?? 404 };
    };
    assert.deepEqual(await fichiersInterditsEnLigne(reponses({}), 'https://x'), { enLigne: [], injoignables: [] });
    const r = await fichiersInterditsEnLigne(reponses({ 'test/js/config.local.js': 200, 'deploy.config.json': 'reseau' }), 'https://x');
    assert.deepEqual(r, { enLigne: ['https://x/test/js/config.local.js'], injoignables: ['https://x/deploy.config.json'] });

    const avant = process.exitCode;
    const sortie = [];
    const errOrig = console.error; console.error = (m) => sortie.push(m);
    try {
        assert.equal(await controlerFichiersInterdits(() => {}, reponses({ 'js/config.local.js': 200 })), false);
        assert.equal(process.exitCode, 1, 'la commande de déploiement échoue');
        assert.match(sortie.join('\n'), /FICHIER SECRET EN LIGNE/);
    } finally { console.error = errOrig; process.exitCode = avant; }
    assert.equal(await controlerFichiersInterdits(() => {}, reponses({})), true);
});

test('les deux scripts de déploiement font le contrôle', () => {
    for (const f of ['deploy-ftp.mjs', 'deploy-test.mjs']) {
        const src = fs.readFileSync(new URL(`../scripts/${f}`, import.meta.url), 'utf8');
        assert.ok((src.match(/await controlerFichiersInterdits\(log\)/g) ?? []).length >= 2, `${f} : après envoi et quand il n'y a rien à envoyer`);
    }
});
