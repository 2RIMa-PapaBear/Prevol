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

test('vitrine : la nav Valence-Avignon, en captures de même format', () => {
    const html = lire('accueil.html');
    const hero = html.slice(html.indexOf('<section class="hero">'), html.indexOf('</section>'));
    const carte = hero.match(/<img [^>]*src="assets\/accueil\/nav-carte\.webp"[^>]*>/);
    assert.ok(carte, 'carte absente de la première section');
    assert.doesNotMatch(carte[0], /loading="lazy"/);
    for (const g of ['Gratuit', 'Sans compte', 'Utilisable hors ligne', 'Suivi GPS en vol']) assert.ok(hero.includes(`<li>${g}</li>`), g);
    const captures = [...html.matchAll(/<figure class="capture"><img ([^>]*)>/g)].map(m => m[1]);
    assert.equal(captures.length, 6);
    for (const c of captures) {
        assert.match(c, /width="1440" height="900"/);
        assert.match(c, /alt="[^"]+"/);
        for (const [f] of c.matchAll(/assets\/accueil\/[\w-]+\.webp/g)) assert.ok(fs.statSync(path.join(ROOT, f)).size < 250_000, f);
    }
});

test('vitrine : l\'animation reprend les chiffres de la capture, reste fixe si les animations sont réduites', () => {
    const js = lire('js/accueil-nav.js');
    const css = lire('css/accueil.css');
    assert.match(js, /DISTANCE_NM = 61, DUREE_MIN = 37/);
    assert.match(js, /if \(reduit\.matches\) \{ poser\(1\); return; \}/);
    assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{[^@]*\.anime \.etape \.capture img \{ clip-path/);
    for (const [page, litres] of [['accueil.html', '43,9'], ['en/index.html', '43.9']]) {
        const html = lire(page);
        const releve = html.slice(html.indexOf('<dl class="releve">'), html.indexOf('</dl>'));
        assert.deepEqual([...releve.matchAll(/<dd>([^<]+)<\/dd>/g)].map(m => m[1].replace('&nbsp;', ' ')), ['61 NM', '37 min', '101 kt', `${litres} L`], page);
        assert.match(html, /js\/accueil-nav\.js\?v=[\d.]+" defer/, page);
    }
});

test('vitrine : la position GPS simulée est annoncée comme telle', () => {
    const html = lire('accueil.html');
    assert.match(html.slice(html.indexOf('<h3>Suivi GPS en vol</h3>')), /^[\s\S]{0,400}Position simulée pour la capture/);
});

test('vitrine : le suivi du vol en avant, avec ses captures téléphone et tablette', () => {
    const html = lire('accueil.html');
    const bloc = html.slice(html.indexOf('<div class="suivi">'), html.indexOf('<dl class="fonctions">'));
    for (const n of ['suivi-telephone', 'suivi-tablette']) {
        const img = bloc.match(new RegExp(`<img [^>]*src="(assets/accueil/${n}\\.webp)"[^>]*alt="[^"]+"`));
        assert.ok(img, n);
        assert.ok(fs.statSync(path.join(ROOT, img[1])).size < 250_000, n);
    }
    assert.match(bloc, /Position simulée pour les captures/);
});

test('vitrine : bouton Discord en haut de page, lien Communauté conservé', () => {
    const html = lire('accueil.html');
    const tete = html.slice(html.indexOf('<header class="tete">'), html.indexOf('</header>'));
    assert.match(tete, /<a class="bouton dc-haut" href="https:\/\/[^"]+\/discord\/rejoindre"[^>]*aria-label="[^"]*Discord[^"]*"/);
    assert.match(tete, /<a href="#communaute">Communauté<\/a>/);
});

test('table des captures : chaque guide a son bandeau et au moins une capture', async () => {
    const { CAPTURES } = await import('../scripts/captures-guides-liste.mjs');
    const { PAGES } = await import('../scripts/seo-pages.mjs');
    const guides = PAGES.map(p => p.file).filter(f => f.startsWith('guide-'));
    for (const g of guides) {
        const slug = g.replace(/^guide-|\.html$/g, '');
        const lignes = CAPTURES.filter(c => c.guide === g);
        assert.ok(lignes.some(c => c.fichier === `assets/guides/${slug}/bandeau.webp`), `${g} : pas de bandeau`);
        assert.ok(lignes.some(c => !c.fichier.endsWith('/bandeau.webp')), `${g} : aucune capture dans le texte`);
    }
    const fichiers = CAPTURES.map(c => c.fichier);
    assert.equal(new Set(fichiers).size, fichiers.length, 'fichier en double');
    for (const c of CAPTURES) {
        const slug = c.guide.replace(/^guide-|\.html$/g, '');
        assert.ok(c.fichier.startsWith(`assets/guides/${slug}/`) && c.fichier.endsWith('.webp'), c.fichier);
        assert.ok(c.alt?.trim(), `${c.fichier} : alt vide`);
        if (!c.fichier.endsWith('/bandeau.webp')) assert.ok(c.legende?.trim(), `${c.fichier} : légende vide`);
        assert.match(c.lien, /^\?icao=[A-Z]{4}/, `${c.fichier} : lien`);
    }
    const departs = new Set(CAPTURES.map(c => c.lien.match(/icao=([A-Z]{4})/)[1]));
    assert.ok(departs.size >= 5, 'régions trop peu variées');
});

test('chaque guide : bandeau de carte et capture légendée', () => {
    for (const g of GUIDES) {
        const html = lire(g);
        assert.match(html, /<div class="gd-hero gd-bandeau">\s*<img class="gd-bandeau-fond" [^>]*alt="">/, `${g} : bandeau`);
        assert.match(html, /<figure class="gd-capture">\s*<img [^>]*loading="lazy"[^>]*alt="[^"]+">\s*<figcaption>[^]{20,}?<\/figcaption>/, `${g} : capture`);
    }
});

test('notices FR et EN : même présentation que les guides, même plan dans les deux langues', () => {
    const plan = {};
    for (const n of ['notice-fr.html', 'notice-en.html']) {
        const html = lire(n);
        for (const f of ['chart', 'pages', 'guides', 'notice']) assert.match(html, new RegExp(`<link rel="stylesheet" href="css/${f}\\.css`), `${n} : css/${f}.css`);
        assert.doesNotMatch(html, /<style[\s>]/, `${n} garde un <style> en ligne`);
        assert.match(html, /<div class="gd-hero gd-bandeau">\s*<img class="gd-bandeau-fond" [^>]*alt="">\s*<nav class="ariane"/, `${n} : bandeau`);
        const captures = [...html.matchAll(/<figure class="gd-capture[^"]*">\s*<img ([^>]*)>\s*<figcaption>[^<]{20,}/g)].map(m => m[1]);
        assert.ok(captures.length >= 10, `${n} : captures`);
        for (const c of captures) {
            assert.match(c, /alt="[^"]+"/);
            for (const [f] of c.matchAll(/assets\/[\w/-]+\.webp/g)) assert.ok(fs.existsSync(path.join(ROOT, f)), `${n} : ${f} introuvable`);
        }
        const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]));
        for (const [, a] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(a), `${n} : ancre #${a}`);
        const sommaire = html.slice(html.indexOf('<nav class="nt-sommaire"'), html.indexOf('</nav>', html.indexOf('<nav class="nt-sommaire"')));
        assert.equal((sommaire.match(/<li>/g) || []).length, 13, `${n} : rubriques`);
        plan[n] = [...html.matchAll(/<(h[234]|table|details|figure)\b/g)].map(m => m[1]).join(' ');
    }
    assert.equal(plan['notice-fr.html'], plan['notice-en.html']);
});
