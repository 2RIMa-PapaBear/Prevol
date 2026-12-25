import { ANNONCES, ESSAI, annonceDuJour, jourDeParis } from '../scripts/annonce-ponctuelle.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { envoie, lignesAnnoncees } from '../scripts/annonce-discord.mjs';
import { composeDonnees, heureDeParis, memeContenu } from '../scripts/annonce-donnees.mjs';

const date = new Date('2026-12-25T17:00:00Z');
const sansSup = { date, fichiers: [], supAvant: [], supApres: [] };

test('semaine : lignes « Discord: » et « Annonce-hebdo: » rangées par rubrique, données à part', () => {
    const a = composeDonnees({ ...sansSup, messages: [
        'AIRAC: fréquences eAIP + sup AIP (2026-12-19)',
        'Nouveau guide : Le givrage carburateur',
        'Interne\n\nDiscord: correction: Les déroutements s\'appellent « Dégagements »\nAnnonce-hebdo: Nouveauté : Vue 3D',
        'Cartes\n\nDiscord: données: Cartes VAC du nouveau cycle',
    ] });
    assert.equal(a.thread_name, 'Prévol cette semaine – 25 décembre 2026');
    const ordre = ['Nouveautés', '- Vue 3D', 'Corrections', '- Les déroutements', 'Guides', '- Nouveau guide : Le givrage'].map(x => a.content.indexOf(x));
    assert.ok(ordre.every((n, i) => n > (ordre[i - 1] ?? -1)), String(ordre));
    assert.doesNotMatch(a.content, /Cartes VAC du nouveau cycle/);
    assert.match(a.content, /https:\/\/prevol-vfr\.fr$/);
});

test('semaine : « Discord-retrait: » écarte la ligne identique d\'un autre commit, et elle seule', () => {
    const messages = ['A\n\nDiscord: nouveauté: Vue 3D\nDiscord: données: Cartes VAC', 'B\n\nDiscord: nouveauté: Vue 3D du vent', 'C\r\n\r\nDiscord-retrait: Vue 3D\r\n'];
    assert.deepEqual(lignesAnnoncees(messages).map(l => l.texte), ['Cartes VAC', 'Vue 3D du vent']);
    const a = composeDonnees({ ...sansSup, messages });
    assert.match(a.content, /- Vue 3D du vent/);
    assert.doesNotMatch(a.content, /- Vue 3D\n|retrait/);
    assert.deepEqual(lignesAnnoncees(['A\n\nDiscord: données: Cartes VAC', 'B\n\nDiscord-retrait: Cartes VAC']), []);
});

test('semaine : sans ligne ni données, un fil qui le dit', () => {
    const a = composeDonnees({ ...sansSup, messages: ['[deploy] bump versions PWA', 'Rapport Search Console'] });
    assert.match(a.content, /Aucune nouveauté, aucun nouveau SUP AIP/);
});

test('semaine : un deux-points dans le texte n\'est pas pris pour une rubrique', () => {
    assert.match(composeDonnees({ ...sansSup, messages: ['x\n\nDiscord: NOTAM : piste fermée signalée'] }).content, /Nouveautés\*\*\n- NOTAM : piste fermée signalée/);
});

test('semaine : aucune mention possible, limites Discord respectées', () => {
    const sup = (num) => ({ num, vfr: true, subject: 'a'.repeat(400) });
    for (const c of ['*', 'a']) {
        const a = composeDonnees({ date, fichiers: ['data/freq-sia.json'], supAvant: [], supApres: Array.from({ length: 12 }, (_, i) => sup(`${i}/2026`)),
            lignes: Array.from({ length: 9 }, () => c.repeat(400)), messages: Array.from({ length: 40 }, (_, i) => `x\n\nDiscord: ${i} @everyone ${c.repeat(400)}`) });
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

test('workflow : plus aucun fil Discord à chaque mise en ligne', () => {
    const wf = fs.readFileSync(new URL('../.github/workflows/deploy-ftp.yml', import.meta.url), 'utf8');
    assert.doesNotMatch(wf, /annonce-discord|DISCORD_WEBHOOK_URL/);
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
    assert.equal(a.thread_name, 'Prévol cette semaine – 25 décembre 2026');
    assert.doesNotMatch(a.content, /- [12]\/2026/);
    assert.match(a.content, /et 4 de plus/);
    assert.match(a.content, /- Fréquences\n- Cartes VAC\n- Cartes belges/);
    assert.ok(a.content.length <= 2000);
    const b = composeDonnees({ date, fichiers: [], supAvant: [sup('1/2026')], supApres: [sup('1/2026')] });
    assert.match(b.content, /aucun nouveau SUP AIP/);
});

test('annonce ponctuelle : envoyée le jour prévu à Paris, jamais une autre année ni un autre jour', () => {
    const a = annonceDuJour(new Date('2027-03-01T08:00:00Z'));
    assert.match(a.content, /avant le 31 mars 2027/);
    assert.match(a.content, /https:\/\/prevol-vfr\.fr/);
    assert.equal(a.thread_name, undefined);
    assert.match(a.content, /^@everyone\n/);
    assert.deepEqual(a.allowed_mentions, { parse: ['everyone'] });
    assert.equal(annonceDuJour(new Date('2028-03-01T08:00:00Z')), null);
    assert.equal(annonceDuJour(new Date('2027-03-02T08:00:00Z')), null);
});

test('annonce ponctuelle : le message d\'essai prévient tout le monde et ne reprend pas l\'annonce', () => {
    assert.match(ESSAI.content, /essai/);
    assert.match(ESSAI.content, /^@everyone\n/);
    assert.doesNotMatch(ESSAI.content, /31 mars/);
    assert.deepEqual(ESSAI.allowed_mentions, { parse: ['everyone'] });
});

test('annonce ponctuelle : jour lu à l\'heure de Paris, limites de Discord respectées', () => {
    assert.equal(jourDeParis(new Date('2027-02-28T23:30:00Z')), '2027-03-01');
    for (const { jour, titre } of ANNONCES) {
        const a = annonceDuJour(new Date(`${jour}T12:00:00Z`));
        assert.ok(a.content.length <= 2000, titre);
    }
});
