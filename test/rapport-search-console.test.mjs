import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    PROPRIETE, PROPRIETE_FREE, CANAL_TEST, corpsInspection, chemin, lignesAncienne, construireRapport, etatCanalTest, periodes,
} from '../scripts/rapport-search-console.mjs';

const vide = { clicks: 0, impressions: 0, ctr: 0, position: 0 };
const base = (extra = {}) => ({
    periodes: periodes(new Date('2026-12-21T06:30:00Z')),
    totaux: { actuelle: { clicks: 4, impressions: 120, ctr: 4 / 120, position: 18 }, precedente: vide },
    requetes: { actuelle: [], precedente: [] },
    pages: {
        actuelle: [{ keys: ['https://prevol-vfr.fr/guide-taf'], clicks: 3, impressions: 80, ctr: 0, position: 12 }],
        precedente: [],
    },
    ...extra,
});

test('le rapport lit la propriété Domaine prevol-vfr.fr, le canal test reste sur Free', () => {
    assert.equal(PROPRIETE, 'sc-domain:prevol-vfr.fr');
    assert.equal(PROPRIETE_FREE, 'https://papabear56.pages-perso.free.fr/');
    assert.ok(CANAL_TEST.startsWith(PROPRIETE_FREE));
    assert.ok(CANAL_TEST.endsWith('/test/'));
    assert.deepEqual(corpsInspection(CANAL_TEST), { inspectionUrl: CANAL_TEST, siteUrl: PROPRIETE_FREE, languageCode: 'fr' });
});

test('chemin : adresses du nouveau domaine, de www et de Free réduites au chemin', () => {
    assert.equal(chemin('https://prevol-vfr.fr/'), '/');
    assert.equal(chemin('https://prevol-vfr.fr/guide-taf'), '/guide-taf');
    assert.equal(chemin('https://www.prevol-vfr.fr/accueil'), '/accueil');
    assert.equal(chemin('https://papabear56.pages-perso.free.fr/test/'), '/test/');
    assert.equal(chemin('http://papabear56.free.fr/index.html'), '/index.html');
    assert.equal(chemin('https://autre.example/prevol-vfr.fr/x'), 'https://autre.example/prevol-vfr.fr/x');
});

test('les pages du rapport s’affichent par leur chemin', () => {
    const md = construireRapport(base());
    assert.match(md, /\| \/guide-taf \| 3 /);
    assert.doesNotMatch(md, /https:\/\/prevol-vfr\.fr\/guide-taf/);
});

test('ancienne adresse : section affichée tant que Free reçoit des impressions', () => {
    const ancienne = { actuelle: { clicks: 2, impressions: 40 }, precedente: { clicks: 5, impressions: 90 } };
    const md = construireRapport(base({ ancienne }));
    assert.match(md, /## Ancienne adresse \(Free\)/);
    assert.match(md, /\| Clics \| 2 \(▼ -3\) \| 5 \|/);
    assert.match(md, /\| Impressions \| 40 \(▼ -50\) \| 90 \|/);
    assert.ok(md.indexOf('## Ancienne adresse') < md.indexOf('## Thèmes suivis'));
});

test('ancienne adresse : rien sans données Free ou sans impressions', () => {
    assert.deepEqual(lignesAncienne(null), []);
    assert.deepEqual(lignesAncienne({ actuelle: vide, precedente: vide }), []);
    assert.doesNotMatch(construireRapport(base()), /Ancienne adresse/);
});

test('canal test : l’inspection s’affiche par le chemin /test/', () => {
    const etat = etatCanalTest({ pagesTest: [], inspection: { verdict: 'NEUTRAL', coverageState: 'Exclue par la balise noindex' }, robots: '' });
    assert.equal(etat.pret, true);
    assert.ok(etat.lignes.some(l => l.includes('Inspection de /test/ : Exclue par la balise noindex')));
});
