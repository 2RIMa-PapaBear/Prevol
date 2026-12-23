import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { urlCarteVac, editionVisee, estPdfComplet, bilanCartes, memeDessin, reporterMesures, MAX_DISPARUES } from '../scripts/lib/maj-vac.mjs';

const page = (n, decalage = 0) => ({ segs: Array.from({ length: n }, (_, i) => [i + decalage, 0, i + decalage, 10]), courbes: [{ pts: [[1, 1], [2, 2]] }] });

test('Cartes VAC : adresse de la carte au SIA pour un cycle', () => {
    assert.equal(urlCarteVac('2026-12-24', 'LFPE'),
        'https://www.sia.aviation-civile.gouv.fr/media/dvd/eAIP_24_DEC_2026/Atlas-VAC/PDF_AIPparSSection/VAC/AD/AD-2.LFPE.pdf');
    assert.match(urlCarteVac('2027-02-04', 'LFRV'), /eAIP_04_FEB_2027/);
});

test('Cartes VAC : édition en vigueur, ou celle de la base XML si elle est déjà importée', () => {
    assert.equal(editionVisee('2026-11-26', '2026-11-26'), '2026-11-26');
    assert.equal(editionVisee('2026-11-26', '2026-12-24'), '2026-12-24');
    assert.equal(editionVisee('2026-12-24', '2026-11-26'), '2026-12-24');
    assert.equal(editionVisee('2026-12-24', '2026-12-24', '2026-11-26'), '2026-11-26');
});

test('Cartes VAC : un PDF coupé ou une page d’erreur est refusé', () => {
    assert.ok(estPdfComplet(Buffer.from('%PDF-1.6 … %%EOF\n')));
    assert.ok(!estPdfComplet(Buffer.from('%PDF-1.6 …')));
    assert.ok(!estPdfComplet(Buffer.from('<html>%%EOF</html>')));
});

test('Cartes VAC : une seule carte non reçue suffit à tout refuser', () => {
    const b = bilanCartes(['LFAA', 'LFBB'], { LFAA: 200, LFBB: 503 });
    assert.match(b.refus, /LFBB \(503\)/);
    assert.equal(bilanCartes(['LFAA'], { LFAA: 404 }).refus, 'édition non publiée');
});

test('Cartes VAC : terrains ouverts et fermés suivis, disparition massive refusée', () => {
    const b = bilanCartes(['LFAA', 'LFBB'], { LFAA: 200, LFBB: 404, LFCC: 200, LFDD: 404 });
    assert.equal(b.refus, null);
    assert.deepEqual([b.recues, b.nouvelles, b.disparues], [['LFAA', 'LFCC'], ['LFCC'], ['LFBB']]);
    const index = Array.from({ length: MAX_DISPARUES + 2 }, (_, i) => `LF${String(i).padStart(2, '0')}`);
    const statuts = Object.fromEntries(index.map((c, i) => [c, i ? 404 : 200]));
    assert.match(bilanCartes(index, statuts).refus, /absentes/);
});

test('Cartes VAC : le réglage manuel ne suit que si le dessin est le même', () => {
    assert.ok(memeDessin(page(500), page(500)));
    assert.ok(memeDessin(page(500), page(503)), 'quelques traits ajoutés');
    assert.ok(!memeDessin(page(500), page(600)), 'trop de traits ajoutés');
    assert.ok(!memeDessin(page(500), page(500, 3)), 'dessin déplacé');
    const bouge = (d) => { const p = page(500); p.segs[7] = p.segs[7].map(v => v + d); return p; };
    assert.ok(memeDessin(page(500), bouge(0.5)), 'arrondi du tracé');
    assert.ok(!memeDessin(page(500), bouge(40)), 'un seul trait déplacé');
    assert.ok(!memeDessin({ segs: [], courbes: [] }, { segs: [], courbes: [] }), 'page vide');
});

test('Cartes VAC : le réglage périmé d’une autre carte n’est pas repris', () => {
    const item = { ajustementM: { nordM: 46, estM: 20, vacHash: 'a' }, calageSecours: { vacHash: 'vieux' } };
    assert.equal(reporterMesures(item, 'a', 'b'), 1);
    assert.equal(item.ajustementM.vacHash, 'b');
    assert.equal(item.calageSecours.vacHash, 'vieux');
    assert.equal(reporterMesures(undefined, 'a', 'b'), 0);
});

test('Cartes VAC : le workflow quotidien contrôle les cartes avant de les commiter', () => {
    const yml = readFileSync(new URL('../.github/workflows/update-airac-eaip.yml', import.meta.url), 'utf8');
    const recup = yml.indexOf('node scripts/fetch-vac-sia.mjs'), controle = yml.indexOf('npm test -- vac-georef freq-vac'), envoi = yml.indexOf('git add data/freq-sia.json');
    assert.ok(recup > 0 && recup < controle && controle < envoi);
    assert.match(yml, /git add data\/freq-sia\.json data\/sup-sia\.json data\/vac-sia data\/vac-circuits\.json data\/freq-vac\.json/);
});
