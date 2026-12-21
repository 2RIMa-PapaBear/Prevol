// Guides à paraître (a-paraitre/file.json) : publiés un par jour par .github/workflows/publier-guide.yml.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ajouterPage, ajouterVitrine, ajouterPerimetre, minutesLecture } from '../scripts/publier-guide-suivant.mjs';
import { CAPTURES } from '../scripts/captures-guides-liste.mjs';
import { PAGES } from '../scripts/seo-pages.mjs';

const GUIDES = PAGES.map(p => p.file).filter(f => f.startsWith('guide-'));

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const FILE = JSON.parse(lire('a-paraitre/file.json'));

test('file à paraître : page, bloc de la vitrine, captures et liens prêts', () => {
    const vitrine = lire('accueil.html');
    const publies = new Set(GUIDES);
    for (const g of FILE) {
        assert.ok(fs.existsSync(path.join(ROOT, 'a-paraitre', g.file)), `${g.file} absent de a-paraitre/`);
        assert.ok(!publies.has(g.file), `${g.file} déjà publié`);
        assert.ok(vitrine.includes(`<h3>${g.bloc}</h3>`), `${g.file} : bloc « ${g.bloc} » absent de la vitrine`);
        assert.ok(g.titre?.trim() && g.resume?.trim(), `${g.file} : titre ou résumé vide`);
        const html = lire(`a-paraitre/${g.file}`);
        assert.match(html, new RegExp(`<link rel="canonical" href="https://prevol-vfr.fr/${g.file.replace(/\.html$/, '')}">`));
        assert.ok(fs.existsSync(path.join(ROOT, 'assets/guides', g.file.replace(/^guide-|\.html$/g, ''), 'vignette.webp')), `${g.file} : vignette de la vitrine absente`);
        // Les images sont posées d'avance dans assets/guides/ : le jour venu, il n'y a rien à capturer.
        for (const [, src] of html.matchAll(/src="(assets\/guides\/[^"]+)"/g)) {
            assert.ok(fs.existsSync(path.join(ROOT, src)), `${g.file} : ${src} introuvable`);
            assert.ok(CAPTURES.some(c => c.fichier === src), `${g.file} : ${src} hors de captures-guides-liste.mjs`);
        }
        // Un guide ne renvoie qu'à des guides déjà en ligne le jour de sa parution.
        for (const [, lien] of html.matchAll(/href="(guide-[a-z0-9-]+\.html)"/g)) {
            assert.ok(publies.has(lien), `${g.file} renvoie à ${lien}, pas encore publié`);
        }
        const en = lire(`a-paraitre/en/${g.file}`);
        assert.match(en, new RegExp(`<link rel="canonical" href="https://prevol-vfr.fr/en/${g.file.replace(/\.html$/, '')}">`));
        assert.ok(lire('en/index.html').includes(`<h3>${g.en?.bloc}</h3>`), `${g.file} : bloc anglais « ${g.en?.bloc} » absent de en/index.html`);
        assert.ok(g.en.titre?.trim() && g.en.resume?.trim(), `${g.file} : titre ou résumé anglais vide`);
        publies.add(g.file);
    }
});

test('publication : ligne PAGES après le dernier guide, lien et nombre de guides sur la vitrine', () => {
    const seo = ajouterPage("    { file: 'guide-a.html', loc: x },\n    { file: 'notice-fr.html', loc: y },", 'guide-b.html');
    assert.equal(seo.split('\n')[1], "    { file: 'guide-b.html', loc: adresse('guide-b.html'), changefreq: 'monthly', priority: '0.7' },");
    assert.throws(() => ajouterPage(seo, 'guide-b.html'), /déjà/);
    const html = '<p class="intro">Vingt guides pour faire</p>\n<h3>Radio</h3>\n    <ul>\n        <li>x</li>\n    </ul>';
    const out = ajouterVitrine(html, { file: 'guide-b.html', bloc: 'Radio', titre: 'B', resume: 'R' }, 21, false, 4);
    assert.equal(ajouterPerimetre("    'guide-a.html', 'assets/guides/',", 'guide-b.html'), "    'guide-a.html', 'guide-b.html', 'assets/guides/',");
    assert.match(out, /Vingt et un guides pour faire/);
    assert.match(out, /<li>x<\/li>\n        <li><a href="guide-b\.html"><img src="assets\/guides\/b\/vignette\.webp" width="400" height="220" loading="lazy" decoding="async" alt=""><strong>B<\/strong><span>R<\/span><small>4&nbsp;min de lecture<\/small><\/a><\/li>\n    <\/ul>/);
    assert.equal(minutesLecture('<div class="gd-body">' + 'mot '.repeat(1000) + '</div>'), 5);
    const seoEn = ajouterPage("    { file: 'guide-a.html', loc: x },\n    { file: 'en/guide-a.html', loc: x },", 'en/guide-b.html');
    assert.equal(seoEn.split('\n')[2], "    { file: 'en/guide-b.html', loc: adresse('en/guide-b.html'), changefreq: 'monthly', priority: '0.6' },");
    const htmlEn = '<p class="intro">Twenty guides to do the work</p>\n<h3>Radio</h3>\n    <ul>\n    </ul>';
    const outEn = ajouterVitrine(htmlEn, { file: 'guide-b.html', bloc: 'Radio', titre: 'B', resume: 'R' }, 27, true, 3);
    assert.match(outEn, /Twenty-seven guides to do/);
    assert.match(outEn, /<img src="\.\.\/assets\/guides\/b\/vignette\.webp"[^>]*><strong>B<\/strong><span>R<\/span><small>3 min read<\/small>/);
});
