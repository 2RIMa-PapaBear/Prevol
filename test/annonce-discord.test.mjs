import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { composeAnnonce, envoie } from '../scripts/annonce-discord.mjs';

test('annonce : un fil par version, sans marqueur, doublon ni numéro de PR', () => {
    const a = composeAnnonce('1.768', ['[deploy] bump versions PWA', 'Piste fermée (#24)', 'Piste fermée', 'AIRAC: fréquences eAIP + sup AIP (2026-12-19)']);
    assert.equal(a.thread_name, 'Prévol v1.768');
    assert.equal(a.content.match(/^- /gm).length, 2);
    assert.match(a.content, /- Piste fermée\n- Données aéronautiques officielles mises à jour\n/);
    assert.match(a.content, /https:\/\/prevol-vfr\.fr$/);
});

test('annonce : aucune mention possible et moins de 2 000 caractères', () => {
    const a = composeAnnonce('1.768', Array.from({ length: 40 }, (_, i) => `${i} @everyone ${'*'.repeat(400)}`));
    assert.deepEqual(a.allowed_mentions, { parse: [] });
    assert.ok(a.content.length > 0);
    const b = composeAnnonce('1.768', Array.from({ length: 40 }, (_, i) => `${i} ${'a'.repeat(400)}`));
    assert.ok(b.content.length <= 2000, String(b.content.length));
    assert.match(b.content, /et 30 autres changements/);
    assert.ok(a.content.length <= 2000, String(a.content.length));
});

test('envoi : patiente sur 429, échoue sur une autre erreur', async () => {
    const attentes = [];
    let n = 0;
    const attend = async (ms) => { attentes.push(ms); };
    const fetchFn = async () => (n++ ? new Response('{}') : new Response('{"retry_after":2}', { status: 429 }));
    await envoie('https://discord.test/x', {}, { fetchFn, attend });
    assert.deepEqual(attentes, [2000]);
    await assert.rejects(envoie('https://discord.test/x', {}, { fetchFn: async () => new Response('non', { status: 400 }), attend }), /400/);
});

test('workflow : annonce après la mise en ligne, jamais bloquante', () => {
    const wf = fs.readFileSync(new URL('../.github/workflows/deploy-ftp.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const job = wf.slice(wf.indexOf('\n  annonce-discord:'));
    assert.match(job, /needs: \[deploy, deploy-pages\]/);
    assert.match(job, /continue-on-error: true/);
    assert.match(job, /needs\.deploy\.outputs\.marqueur != ''/);
});
