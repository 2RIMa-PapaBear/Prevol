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
        const releve = html.slice(html.indexOf('<dl class="releve">')).split('</dl>')[0];
        assert.deepEqual([...releve.matchAll(/<dd>([^<]+)<\/dd>/g)].map(m => m[1].replace('&nbsp;', ' ')), ['61 NM', '37 min', '101 kt', `${litres} L`], page);
        assert.match(html, /js\/accueil-nav\.js\?v=[\d.]+" defer/, page);
    }
});

test('vitrine : le METAR décodé est celui de la capture, lu par le décodeur de l\'appli', async () => {
    const { lireMetar } = await import('../js/metar-lecture.js');
    const { getCeiling } = await import('../js/metar.js');
    const nu = (t) => t.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    for (const [page, plafond, visi] of [['accueil.html', 'Plafond 10 000 ft', '10 km ou plus'], ['en/index.html', 'Ceiling 10,000 ft', '10 km or more']]) {
        const html = lire(page);
        const bloc = html.slice(html.indexOf('<div class="metar">'), html.indexOf('<figure class="capture">'));
        const brut = [bloc.match(/<code>([^<]+)</)[1], ...[...bloc.matchAll(/<dt>([^<]+)</g)].map(m => m[1])].join(' ');
        assert.equal(brut, 'METAR LFLU 201300Z AUTO 17012KT 9999 FEW084 BKN100 OVC140 11/08 Q0999', page);
        assert.equal(getCeiling(brut), 100);
        const lu = JSON.stringify(lireMetar(brut)).replace(/\u00a0/g, ' ');
        for (const t of ['Vent du 170° à 12 nœuds', '10 km ou plus', '10 000 ft', '11 °C, point de rosée 8 °C', 'QNH 999 hPa']) assert.ok(lu.includes(t), t);
        const dd = [...bloc.matchAll(/<dd>(.*?)<\/dd>/g)].map(m => nu(m[1]));
        assert.deepEqual([dd[0], dd[1], dd[2], dd[4]], ['170°, 12 kt', visi, plafond, 'QNH 999 hPa'], page);
        assert.match(html, /<b>(PRUDENCE|CAUTION)<\/b>/, page);
    }
});

test('vitrine : la jauge de carburant suit les litres affichés', () => {
    const css = lire('css/accueil.css');
    const parts = [...css.matchAll(/\.jauge i:nth-child\(\d\) \{ flex: ([\d.]+); \}/g)].map(m => +m[1]);
    assert.deepEqual(parts, [15.2, 6.3, 12.5, 10]);
    for (const page of ['accueil.html', 'en/index.html']) {
        const html = lire(page);
        const bloc = html.slice(html.indexOf('<div class="carburant">'));
        const litres = [...bloc.matchAll(/<dd>([\d.,]+)&nbsp;L<\/dd>/g)].slice(0, 5).map(m => +m[1].replace(',', '.'));
        assert.deepEqual(litres, [...parts, 43.9], page);
    }
});

test('Règlement (UE) 923/2012, art. 2 : la nuit affichée à Avignon vient du calcul de l\'appli', async () => {
    const js = lire('js/accueil-soleil.js');
    assert.match(js, /import \{ aeroNightWindow, isAeroNight \} from '\.\/nuit-aero\.js'/);
    const lfmv = JSON.parse(lire('data/airports.json')).find(a => a.icao === 'LFMV');
    assert.ok(js.includes(`LAT = ${lfmv.lat}, LON = ${lfmv.lon}`));
    const engine = await import('../js/engine.js');
    const nuit = await import('../js/nuit-aero.js');
    assert.equal(engine.aeroNightWindow, nuit.aeroNightWindow);
});

test('vitrine : les pages du dossier en éventail', () => {
    for (const page of ['accueil.html', 'en/index.html']) {
        const html = lire(page);
        const bloc = html.slice(html.indexOf('<div class="eventail">'));
        const pages = [...bloc.matchAll(/<img src="(?:\.\.\/)?(assets\/accueil\/page-[a-z]+\.webp)" width="520" height="736" loading="lazy"[^>]*alt="[^"]+"/g)].map(m => m[1]);
        assert.equal(pages.length, 4, page);
        for (const f of pages) assert.ok(fs.statSync(path.join(ROOT, f)).size < 60_000, f);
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
