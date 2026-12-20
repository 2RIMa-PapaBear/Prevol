import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { composeAnnonce, envoie } from '../scripts/annonce-discord.mjs';
import { composeDonnees, heureDeParis, memeContenu } from '../scripts/annonce-donnees.mjs';

test('annonce : lignes « Discord: » rangées par rubrique, titre tiré de la première', () => {
    const a = composeAnnonce('1.768', [
        'AIRAC: fréquences eAIP + sup AIP (2026-12-19)',
        'Nouveau guide : Le givrage carburateur',
        'Interne\n\nDiscord: correction: Les déroutements s\'appellent « Dégagements »\nDiscord: Nouveauté : Vue 3D',
        'Cartes\n\nDiscord: données: Cartes VAC du nouveau cycle',
    ]);
    assert.equal(a.thread_name, 'v1.768 – Vue 3D');
    const ordre = ['Nouveautés', '- Vue 3D', 'Corrections', '- Les déroutements', 'Guides', '- Nouveau guide : Le givrage'].map(x => a.content.indexOf(x));
    assert.ok(ordre.every((n, i) => n > (ordre[i - 1] ?? -1)), String(ordre));
    assert.equal(a.content.match(/^- /gm).length, 3);
    assert.doesNotMatch(a.content, /Données|Cartes VAC/);
    assert.match(a.content, /https:\/\/prevol-vfr\.fr$/);
});

test('annonce : sans ligne « Discord: », pas de fil', () => {
    assert.equal(composeAnnonce('1.768', ['[deploy] bump versions PWA', 'AIRAC: fréquences eAIP + sup AIP (2026-12-19)', 'openAIP: maj automatique espaces (exports) (2026-12-19)', 'x\n\nDiscord: données: Cartes VAC', 'Rapport Search Console', 'Annonce Discord : réglage']), null);
});

test('annonce : un deux-points dans le texte n\'est pas pris pour une rubrique', () => {
    assert.match(composeAnnonce('1.768', ['x\n\nDiscord: NOTAM : piste fermée signalée']).content, /Nouveautés\*\*\n- NOTAM : piste fermée signalée/);
});

test('annonce : aucune mention possible, limites Discord respectées', () => {
    for (const c of ['*', 'a']) {
        const a = composeAnnonce('1.768', Array.from({ length: 40 }, (_, i) => `x\n\nDiscord: ${i} @everyone ${c.repeat(400)}`));
        assert.deepEqual(a.allowed_mentions, { parse: [] });
        assert.ok(a.content.length <= 2000, String(a.content.length));
        assert.ok(a.thread_name.length <= 100);
        assert.match(a.content, /et \d+ autres changements/);
    }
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

test('données : un seul des deux créneaux tombe à 18 h à Paris, été comme hiver', () => {
    const hiver = new Date('2026-12-25T17:40:00Z'), ete = new Date('2027-07-02T16:40:00Z');
    assert.deepEqual(['0 16 * * 5', '0 17 * * 5'].map(c => heureDeParis(c, hiver)), [false, true]);
    assert.deepEqual(['0 16 * * 5', '0 17 * * 5'].map(c => heureDeParis(c, ete)), [true, false]);
});

test('données : la seule date de génération ne compte pas comme un changement', () => {
    assert.equal(memeContenu('{"generatedAt":"a","items":[1]}', '{"generatedAt":"b","items":[1]}'), true);
    assert.equal(memeContenu('{"generatedAt":"a","items":[1]}', '{"generatedAt":"b","items":[2]}'), false);
    assert.equal(memeContenu('', '{"items":[]}'), false);
});

test('données : nouveaux SUP AIP VFR seulement, familles modifiées, limite Discord', () => {
    const date = new Date('2026-12-25T17:00:00Z');
    const sup = (num, vfr = true) => ({ num, vfr, subject: 'a'.repeat(400) });
    const a = composeDonnees({ date, fichiers: ['data/freq-sia.json', 'data/vac-sia/LFRV.pdf'], supAvant: [sup('1/2026')], supApres: [sup('1/2026'), sup('2/2026', false), ...Array.from({ length: 12 }, (_, i) => sup(`${i + 10}/2026`))], lignes: ['Cartes belges'] });
    assert.equal(a.thread_name, 'Données aéronautiques – 25 décembre 2026');
    assert.doesNotMatch(a.content, /- [12]\/2026/);
    assert.match(a.content, /et 4 de plus/);
    assert.match(a.content, /- Fréquences\n- Cartes VAC\n- Cartes belges/);
    assert.ok(a.content.length <= 2000);
    const b = composeDonnees({ date, fichiers: [], supAvant: [sup('1/2026')], supApres: [sup('1/2026')] });
    assert.match(b.content, /Aucun nouveau SUP AIP/);
});
