import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { codesADemander, telechargerCarte, telechargerCartes, MAX_DISPARUES } from '../scripts/lib/maj-vac.mjs';
import { comparerCartes, rapportCartes, CODE_A_JOUR, CODE_ECART, CODE_INCOMPLET } from '../scripts/lib/controle-vac.mjs';

const PDF = Buffer.from('%PDF-1.6 carte %%EOF');
const reponse = (status, corps = PDF) => ({ status, arrayBuffer: async () => corps });
const index = { airac: '2026-12-24', icacos: ['LFAA', 'LFBB'] };
const comparer = (o = {}) => comparerCartes({ index, statuts: { LFAA: 200, LFBB: 200 }, modifiees: [], enVigueur: '2026-12-24', ...o });

test('Cartes VAC : terrains demandés sans doublon, métropole seule', () => {
    assert.deepEqual(codesADemander(['LFBB', 'LFAA'], [{ code: 'LFAA' }, { code: 'LFCC' }, { code: 'EBBR' }, { code: 'LF2A1' }]), ['LFAA', 'LFBB', 'LFCC']);
});

test('Cartes VAC : téléchargement relancé après une erreur ou un PDF coupé, jamais après un 404', async () => {
    const suite = (...r) => { let n = 0; const f = async () => { const x = r[n++]; if (x instanceof Error) throw x; return x; }; return { f, appels: () => n }; };
    const attentes = [], attendre = async (ms) => { attentes.push(ms); };
    const a = suite(reponse(503), reponse(200, Buffer.from('%PDF coupé')), reponse(200));
    assert.deepEqual(await telechargerCarte('2026-12-24', 'LFAA', { f: a.f, attendre }), { statut: 200, buf: PDF });
    assert.deepEqual(attentes, [2000, 4000]);
    const b = suite(reponse(404), reponse(200));
    assert.deepEqual(await telechargerCarte('2026-12-24', 'LFAA', { f: b.f, attendre }), { statut: 404 });
    assert.equal(b.appels(), 1);
    const panne = Object.assign(new Error('délai'), { name: 'TimeoutError' });
    const c = suite(panne, panne, panne, reponse(200));
    assert.deepEqual(await telechargerCarte('2026-12-24', 'LFAA', { f: c.f, attendre }), { statut: 'TimeoutError' });
    assert.equal(c.appels(), 3);
});

test('Cartes VAC : toutes les cartes demandées une fois, dans la limite de requêtes simultanées', async () => {
    let enCours = 0, max = 0;
    const vues = [], codes = ['LFAA', 'LFBB', 'LFCC', 'LFDD', 'LFEE'];
    const f = async (url) => {
        max = Math.max(max, ++enCours);
        await new Promise(r => setImmediate(r));
        enCours--;
        return reponse(url.includes('LFCC') ? 404 : 200);
    };
    const statuts = await telechargerCartes('2026-12-24', codes, { parallele: 2, f, surCarte: c => vues.push(c) });
    assert.deepEqual(statuts, { LFAA: 200, LFBB: 200, LFCC: 404, LFDD: 200, LFEE: 200 });
    assert.deepEqual(vues.sort(), ['LFAA', 'LFBB', 'LFDD', 'LFEE']);
    assert.equal(max, 2);
});

test('Contrôle VAC : cartes identiques', () => {
    const r = comparer();
    assert.equal(r.code, CODE_A_JOUR);
    const md = rapportCartes(r, '2026-12-28');
    assert.match(md, /2 contrôlées/);
    assert.match(md, /Toutes les cartes sont identiques/);
    assert.doesNotMatch(md, /npm run/);
});

test('Contrôle VAC : carte modifiée, nouvelle ou retirée signalée', () => {
    const r = comparer({ statuts: { LFAA: 200, LFBB: 404, LFCC: 200 }, modifiees: ['LFAA'] });
    assert.equal(r.code, CODE_ECART);
    assert.deepEqual([r.modifiees, r.nouvelles, r.disparues], [['LFAA'], ['LFCC'], ['LFBB']]);
    const md = rapportCartes(r, '2026-12-28');
    assert.match(md, /Cartes modifiées par le SIA \(1\)\n\n- \[LFAA\]\(https:.*eAIP_24_DEC_2026.*AD-2\.LFAA\.pdf\)/);
    assert.match(md, /Cartes absentes de Prévol \(1\)\n\n- \[LFCC\]/);
    assert.match(md, /Cartes retirées par le SIA \(1\)\n\n- LFBB/);
    assert.match(md, /npm run vac-sia -- --force/);
    assert.doesNotMatch(md, /identiques/);
});

test('Contrôle VAC : une carte non reçue n’est jamais annoncée à jour', () => {
    const r = comparer({ statuts: { LFAA: 200, LFBB: 503 } });
    assert.equal(r.code, CODE_INCOMPLET);
    const md = rapportCartes(r, '2026-12-28');
    assert.match(md, /Contrôle incomplet :\*\* cartes non reçues : LFBB \(503\)/);
    assert.doesNotMatch(md, /identiques/);
    assert.equal(comparer({ statuts: { LFAA: 200, LFBB: 503 }, modifiees: ['LFAA'] }).code, CODE_ECART);
});

test('Contrôle VAC : édition retirée du site, aucune fausse alerte de carte retirée', () => {
    const vide = comparer({ statuts: { LFAA: 404, LFBB: 404 } });
    assert.deepEqual([vide.code, vide.disparues], [CODE_INCOMPLET, []]);
    assert.match(comparer({ statuts: { LFAA: 'TypeError', LFBB: 'TypeError' } }).refus, /aucune carte reçue du SIA \(TypeError\)/);
    const icacos = Array.from({ length: MAX_DISPARUES + 2 }, (_, i) => `LF${String(i).padStart(2, '0')}`);
    const r = comparer({ index: { ...index, icacos }, statuts: Object.fromEntries(icacos.map((c, i) => [c, i ? 404 : 200])) });
    assert.deepEqual([r.code, r.disparues], [CODE_INCOMPLET, []]);
});

test('Contrôle VAC : cycle en vigueur plus récent que les cartes', () => {
    const r = comparer({ enVigueur: '2027-01-21' });
    assert.equal(r.code, CODE_ECART);
    const md = rapportCartes(r, '2027-01-25');
    assert.match(md, /AIRAC 2027-01-21 est en vigueur/);
    assert.match(md, /`npm run vac-sia`/);
    assert.equal(comparer({ enVigueur: '2026-11-26' }).code, CODE_A_JOUR);
});

test('Contrôle VAC : le workflow n’écrit pas dans le dépôt et ne ferme l’Issue que si tout est contrôlé', () => {
    const y = readFileSync(new URL('../.github/workflows/controle-vac.yml', import.meta.url), 'utf8');
    assert.match(y, /contents: read/);
    assert.doesNotMatch(y, /git (commit|push)/);
    assert.match(y, /elif \[ "\$CODE" = "0" \]; then\s+if \[ -n "\$NUM" \]; then\s+gh issue close/);
});
