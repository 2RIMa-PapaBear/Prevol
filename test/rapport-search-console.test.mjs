import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    PROPRIETE, PROPRIETE_FREE, CANAL_TEST, corpsInspection, chemin, lignesAncienne, construireRapport, etatCanalTest, periodes,
    PAGES_INSPECTEES, ANCIENNES_INSPECTEES, lignesIndexation, inspecterTout, FICHES_INSPECTEES,
} from '../scripts/rapport-search-console.mjs';
import { PAGES } from '../scripts/seo-pages.mjs';
import { chargerTerrains } from '../scripts/pages-meteo.mjs';
import { fileURLToPath } from 'node:url';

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

test('indexation : toutes les pages publiques et l’index météo sont inspectées sur prevol-vfr.fr, trois anciennes adresses sur Free', () => {
    for (const p of PAGES) assert.ok(PAGES_INSPECTEES.includes(p.loc), p.file);
    assert.ok(PAGES_INSPECTEES.includes('https://prevol-vfr.fr/meteo/'));
    assert.ok(PAGES_INSPECTEES.every(u => u.startsWith('https://prevol-vfr.fr/')));
    assert.deepEqual(ANCIENNES_INSPECTEES, [PROPRIETE_FREE, PROPRIETE_FREE + 'accueil.html', PROPRIETE_FREE + 'guide-metar.html']);
    assert.deepEqual(corpsInspection('https://prevol-vfr.fr/guide-taf', PROPRIETE), { inspectionUrl: 'https://prevol-vfr.fr/guide-taf', siteUrl: PROPRIETE, languageCode: 'fr' });
});

test('indexation : compte des pages indexées, tableau des autres avec état et dernière visite', () => {
    const pages = [
        { url: 'https://prevol-vfr.fr/guide-taf', resultat: { verdict: 'PASS', coverageState: 'Envoyée et indexée', lastCrawlTime: '2026-12-18T10:00:00Z' } },
        { url: 'https://prevol-vfr.fr/accueil', resultat: { verdict: 'PARTIAL', coverageState: 'Indexée, mais bloquée' } },
        { url: 'https://prevol-vfr.fr/guide-transpondeur', resultat: { verdict: 'NEUTRAL', coverageState: 'Détectée, actuellement non indexée' } },
        { url: 'https://prevol-vfr.fr/guide-notam', resultat: { verdict: 'NEUTRAL', coverageState: 'Explorée, actuellement non indexée', lastCrawlTime: '2026-12-17T08:00:00Z' } },
        { url: 'https://prevol-vfr.fr/meteo/', resultat: null },
    ];
    const md = lignesIndexation(pages).join('\n');
    assert.match(md, /^## Indexation des pages/);
    assert.match(md, /2 pages indexées sur 5 \(1 inspection indisponible\)\./);
    assert.match(md, /\| \/guide-transpondeur \| Détectée, actuellement non indexée \| jamais \|/);
    assert.match(md, /\| \/guide-notam \| Explorée, actuellement non indexée \| 2026-12-17 \|/);
    assert.match(md, /\| \/meteo\/ \| inspection indisponible \| — \|/);
    assert.doesNotMatch(md, /\| \/guide-taf \||\| \/accueil \|/);
});

test('indexation : toutes indexées, une ligne suffit ; rien sans inspection', () => {
    const md = lignesIndexation([{ url: 'https://prevol-vfr.fr/', resultat: { verdict: 'PASS' } }]).join('\n');
    assert.match(md, /1 page indexée sur 1\./);
    assert.match(md, /Toutes les pages publiques sont indexées\./);
    assert.doesNotMatch(md, /\|/);
    assert.deepEqual(lignesIndexation([], []), []);
});

test('indexation : l’ancienne adresse montre l’état Google et la page canonique qu’il retient', () => {
    const anciennes = [
        { url: PROPRIETE_FREE + 'guide-metar.html', resultat: { verdict: 'NEUTRAL', coverageState: 'Page avec redirection', lastCrawlTime: '2026-12-20T09:00:00Z', googleCanonical: 'https://prevol-vfr.fr/guide-metar' } },
        { url: PROPRIETE_FREE, resultat: { verdict: 'NEUTRAL', coverageState: 'Exclue par la balise noindex', googleCanonical: PROPRIETE_FREE } },
        { url: PROPRIETE_FREE + 'accueil.html', resultat: null },
    ];
    const md = lignesIndexation([], anciennes).join('\n');
    assert.match(md, /- \/guide-metar\.html : Page avec redirection, dernière visite 2026-12-20, canonique retenue par Google : \/guide-metar \(prevol-vfr\.fr\)\./);
    assert.match(md, /- \/ : Exclue par la balise noindex, dernière visite jamais, canonique retenue par Google : \/ \(Free\)\./);
    assert.match(md, /- \/accueil\.html : inspection indisponible\./);
    assert.doesNotMatch(md, /pages indexées/);
});

test('indexation : section placée après la vue d’ensemble, absente sans inspection', () => {
    const indexation = { pages: [{ url: 'https://prevol-vfr.fr/guide-taf', resultat: { verdict: 'NEUTRAL', coverageState: 'Détectée, actuellement non indexée' } }], anciennes: [] };
    const md = construireRapport(base({ indexation }));
    assert.ok(md.indexOf('## Vue d’ensemble') < md.indexOf('## Indexation des pages'));
    assert.ok(md.indexOf('## Indexation des pages') < md.indexOf('## Thèmes suivis'));
    assert.doesNotMatch(construireRapport(base()), /Indexation des pages/);
});

test('indexation : chaque adresse inspectée sur sa propriété, un refus de Google n’arrête pas les autres', async () => {
    const corps = [], avertis = [];
    const f = async (url, o) => {
        assert.equal(url, 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect');
        assert.equal(o.headers.Authorization, 'Bearer jeton');
        const b = JSON.parse(o.body);
        corps.push(b);
        if (b.inspectionUrl.endsWith('/accueil')) return new Response('quota', { status: 429 });
        return new Response(JSON.stringify({ inspectionResult: { indexStatusResult: { verdict: 'PASS', coverageState: 'Envoyée et indexée' } } }));
    };
    const r = await inspecterTout('jeton', ['https://prevol-vfr.fr/', 'https://prevol-vfr.fr/accueil', 'https://prevol-vfr.fr/guide-taf'], PROPRIETE, f, (m) => avertis.push(m));
    assert.deepEqual(corps.map(b => b.siteUrl), [PROPRIETE, PROPRIETE, PROPRIETE]);
    assert.deepEqual(r.map(x => x.resultat?.verdict ?? null), ['PASS', null, 'PASS']);
    assert.deepEqual(avertis, ['Inspection de /accueil : inspection refusée (HTTP 429)']);
});

test('indexation : échantillon de fiches météo existantes, dans les deux langues, compté à part des pages', () => {
    const codes = new Set(chargerTerrains(fileURLToPath(new URL('..', import.meta.url))).terrains.map(t => t.code));
    assert.equal(FICHES_INSPECTEES.length, 10);
    for (const u of FICHES_INSPECTEES) assert.ok(codes.has(u.match(/^https:\/\/prevol-vfr\.fr\/(?:en\/)?meteo\/([A-Z]{4})$/)?.[1]), u);
    assert.equal(FICHES_INSPECTEES.filter(u => u.includes('/en/')).length, 5);
    assert.ok(PAGES_INSPECTEES.includes('https://prevol-vfr.fr/en/meteo/'));
    const fiches = [
        { url: 'https://prevol-vfr.fr/meteo/LFRN', resultat: { verdict: 'PASS', coverageState: 'Envoyée et indexée', lastCrawlTime: '2026-12-26T10:00:00Z' } },
        { url: 'https://prevol-vfr.fr/en/meteo/LFRN', resultat: { verdict: 'NEUTRAL', coverageState: 'Détectée, actuellement non indexée' } },
        { url: 'https://prevol-vfr.fr/meteo/LFAB', resultat: null },
    ];
    const md = construireRapport(base({ indexation: { pages: [], anciennes: [], fiches } }));
    assert.match(md, /Fiches météo \(échantillon\) : 1 sur 3 dans Google\./);
    assert.match(md, /- \/meteo\/LFRN : Envoyée et indexée, dernière visite 2026-12-26\./);
    assert.match(md, /- \/en\/meteo\/LFRN : Détectée, actuellement non indexée, dernière visite jamais\./);
    assert.match(md, /- \/meteo\/LFAB : inspection indisponible\./);
    assert.doesNotMatch(md, /pages? indexée/);
});
