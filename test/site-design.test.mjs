// Refonte du site public : style carte aéro et captures de l'appli dans les guides.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const GUIDES = fs.readdirSync(ROOT).filter(f => /^guide-.*\.html$/.test(f));

test('guides : une feuille commune, plus de <style> en ligne', () => {
    for (const g of GUIDES) {
        const html = lire(g);
        assert.match(html, /<link rel="stylesheet" href="css\/guides\.css/, `${g} ne charge pas css/guides.css`);
        assert.doesNotMatch(html, /<style[\s>]/, `${g} garde un <style> en ligne`);
    }
});

test('guides.css : règles téléphone, pas de thème sombre', () => {
    const css = lire('css/guides.css');
    assert.match(css, /@media \(max-width: 700px\)/);
    assert.doesNotMatch(css, /prefers-color-scheme/);
});

test('guide pilote : bandeau de carte et capture légendée', () => {
    const html = lire('guide-espaces-aeriens.html');
    assert.match(html, /<img class="gd-bandeau-fond" src="assets\/guides\/espaces-aeriens\/bandeau\.webp"[^>]* alt=""/);
    assert.match(html, /<figure class="gd-capture">\s*<img [^>]*src="assets\/guides\/espaces-aeriens\/[^"]+\.webp"[^>]*alt="[^"]+"[^>]*>\s*<figcaption>/);
});

test('captures des guides : fichiers présents et légers', () => {
    for (const g of GUIDES) {
        for (const [, src] of lire(g).matchAll(/src="(assets\/guides\/[^"]+)"/g)) {
            assert.ok(fs.existsSync(path.join(ROOT, src)), `${g} : ${src} introuvable`);
        }
    }
    const dir = path.join(ROOT, 'assets/guides');
    const parcours = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? parcours(path.join(d, e.name)) : [path.join(d, e.name)]);
    for (const f of parcours(dir).filter(f => f.endsWith('.webp'))) {
        assert.ok(fs.statSync(f).size < 250_000, `${path.relative(ROOT, f)} dépasse 250 ko`);
    }
});

test('vitrine : vraie carte de l\'appli en tête', () => {
    const html = lire('accueil.html');
    const hero = html.slice(html.indexOf('<section class="hero">'), html.indexOf('</section>'));
    const img = hero.match(/<img [^>]*src="assets\/accueil\/hero-carte\.webp"[^>]*>/);
    assert.ok(img, 'image hero-carte absente de la première section');
    assert.doesNotMatch(img[0], /loading="lazy"/);
    assert.match(img[0], /alt="[^"]+"/);
    assert.ok(fs.existsSync(path.join(ROOT, 'assets/accueil/hero-carte.webp')));
});
