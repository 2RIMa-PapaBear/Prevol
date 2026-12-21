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
    assert.match(html, /<figure class="gd-capture">\s*<div class="gd-vue"><img [^>]*src="assets\/guides\/espaces-aeriens\/[^"]+\.webp"[^>]*alt="[^"]+"[^>]*>(?:<span class="repere"[^>]*>\d+<\/span>)+<\/div>\s*<figcaption>/);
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

const terrainsAccueil = (page) => [...lire(page).matchAll(/<button type="button" class="point-terrain" data-icao="(\w+)" data-lat="([\d.-]+)" data-lon="([\d.-]+)" data-pistes="([^"]+)" data-nom="([^"]+)" style="left:([\d.]+)%;top:([\d.]+)%" aria-label="([^"]+)"><\/button>/g)]
    .map(([, icao, lat, lon, pistes, nom, x, y, etiquette]) => ({ icao, lat: +lat, lon: +lon, pistes, nom, x: +x, y: +y, etiquette }));

test('accueil : la carte de France en première image, les garanties et la légende', () => {
    const html = lire('accueil.html');
    const hero = html.slice(html.indexOf('<section class="hero">'), html.indexOf('</section>'));
    const carte = hero.match(/<img [^>]*src="assets\/accueil\/france\.webp"[^>]*>/);
    assert.ok(carte, 'carte absente de la première section');
    assert.doesNotMatch(carte[0], /loading="lazy"/);
    assert.match(carte[0], /width="1368" height="1334"/);
    assert.match(hero, /IGN, Géoportail, Licence Ouverte 2\.0/);
    for (const g of ['Gratuit', 'Sans compte', 'Utilisable hors ligne', 'Suivi GPS en vol']) assert.ok(hero.includes(`<li>${g}</li>`), g);
    for (const n of ['france', 'france-760', 'coupe', 'coupe-760']) assert.ok(fs.statSync(path.join(ROOT, `assets/accueil/${n}.webp`)).size < 250_000, n);
});

test('accueil : terrains et pistes viennent des données, à leur place sur la carte', () => {
    const base = new Map(JSON.parse(lire('data/airports.json')).map(a => [a.icao, a]));
    const pistes = JSON.parse(lire('data/sia-runways.json')).items;
    const mercator = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI;
    const pxParDegre = 128 * 256 / 360;
    const fr = terrainsAccueil('accueil.html');
    assert.equal(fr.length, 34);
    assert.deepEqual(terrainsAccueil('en/index.html'), fr);
    for (const t of fr) {
        const a = base.get(t.icao);
        assert.deepEqual([t.lat, t.lon], [a.lat, a.lon], t.icao);
        assert.ok(t.etiquette.includes(t.icao));
        assert.ok(Math.abs(t.x - (t.lon + 5.3) * pxParDegre / 1368 * 100) < 0.01, t.icao);
        assert.ok(Math.abs(t.y - (mercator(51.35) - mercator(t.lat)) * pxParDegre / 1334 * 100) < 0.01, t.icao);
        const axes = new Map(pistes[t.icao].flatMap(p => [[p.t1?.id, p.brg], [p.t2?.id, (p.brg + 180) % 360]]));
        for (const p of t.pistes.split(' ')) {
            const [id, axe] = p.split(':');
            assert.ok(Math.abs(axes.get(id) - axe) < 0.06, `${t.icao} ${id}`);
        }
    }
});

test('SERA.5005 : la carte de l\'accueil prend la catégorie de l\'appli, et les minima de nuit la nuit', async () => {
    const js = lire('js/accueil-france.js');
    assert.match(js, /import\('\.\/vfr-minima\.js'\)/);
    assert.match(js, /metarCategorie\(brut, \{ controlled, isNight: true \}\)/);
    assert.match(js, /x\.cat = !c \|\| x\.perime \? 'NONE' : c\.cat;/);
    const { I18N } = await import('../js/core.js');
    for (const [l, i] of [['fr', 0], ['en', 1]]) {
        for (const cle of ['mapCatVmc', 'mapCatLim', 'mapCatImc']) {
            const libelles = js.match(/const LEGENDE = \{[\s\S]*?\};/)[0];
            assert.ok(libelles.includes(`'${I18N[l][cle]}'`), `${cle} ${i}`);
        }
    }
    const { metarCategorie, VFR_MINIMA } = await import('../js/vfr-minima.js');
    const brut = 'METAR LFLC 212000Z AUTO 08004KT 9999 BKN012 10/04 Q1011';
    assert.equal(metarCategorie(brut, null).cat, 'MARGINAL');
    assert.equal(metarCategorie(brut, { controlled: false, isNight: true }).cat, 'IMC');
    const html = lire('accueil.html');
    assert.match(html, /5&nbsp;km et 1&nbsp;500&nbsp;ft, les minima en CTR/);
    assert.deepEqual([VFR_MINIMA.CTRL_VISI_M, VFR_MINIMA.CTRL_CEIL_FT], [5000, 1500]);
    assert.match(html, /--seuil:50%[\s\S]*--seuil:30%/);
});

test('accueil : une seule requête météo, après le chargement, et un état sans réseau', () => {
    const js = lire('js/accueil-france.js');
    assert.equal(js.match(/\bfetch\(/g).length, 1);
    assert.doesNotMatch(js, /^import /m);
    assert.match(js, /requestIdleCallback/);
    assert.match(js, /Météo indisponible/);
    for (const page of ['accueil.html', 'en/index.html']) assert.match(lire(page), /<script type="module" src="(\.\.\/)?js\/accueil-verifs\.js/, page);
});

test('accueil : mouvement coupé si les animations sont réduites, et bouton pour arrêter l\'avion', () => {
    const css = lire('css/accueil.css');
    assert.equal(css.match(/animation: /g).length, css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference)')).match(/animation: /g).length);
    assert.match(lire('js/accueil-france.js'), /arrete = reduit\.matches/);
    assert.match(lire('js/accueil-france.js'), /Arrêter l'avion/);
});

test('accueil : le carburant suit les litres affichés, réserves de l\'appli', async () => {
    const parts = [...lire('css/accueil.css').matchAll(/\.jauge i:nth-child\(\d\) \{ flex: ([\d.]+); \}/g)].map(m => +m[1]);
    assert.deepEqual(parts, [17.9, 6.3, 12.5, 10]);
    assert.equal(+parts.reduce((s, p) => s + p, 0).toFixed(1), 46.7);
    for (const page of ['accueil.html', 'en/index.html']) {
        const html = lire(page);
        const bloc = html.slice(html.indexOf('<div class="verif-vue carburant">'));
        const litres = [...bloc.matchAll(/<dd>([\d.,]+)&nbsp;L<\/dd>/g)].slice(0, 5).map(m => +m[1].replace(',', '.'));
        assert.deepEqual(litres, [...parts, 46.7], page);
    }
    const { regulatoryReserveMin } = await import('../js/flight-planner.js');
    assert.deepEqual([regulatoryReserveMin(), regulatoryReserveMin({ isNight: true })], [30, 45]);
});

test('Règlement (UE) 923/2012, art. 2 : la nuit affichée à l\'accueil vient du calcul de l\'appli', async () => {
    assert.match(lire('js/accueil-verifs.js'), /import \{ aeroNightWindow, isAeroNight \} from '\.\/nuit-aero\.js'/);
    const engine = await import('../js/engine.js');
    const nuit = await import('../js/nuit-aero.js');
    assert.equal(engine.aeroNightWindow, nuit.aeroNightWindow);
});

test('accueil : six vérifications, dont les pages du dossier en éventail', () => {
    for (const page of ['accueil.html', 'en/index.html']) {
        const html = lire(page);
        assert.equal(html.match(/<li class="verif" data-verif=/g).length, 6, page);
        const bloc = html.slice(html.indexOf('<div class="verif-vue eventail">'));
        const pages = [...bloc.matchAll(/<img src="(?:\.\.\/)?(assets\/accueil\/page-[a-z]+\.webp)" width="520" height="736" loading="lazy"[^>]*alt="[^"]+"/g)].map(m => m[1]);
        assert.equal(pages.length, 4, page);
        for (const f of pages) assert.ok(fs.statSync(path.join(ROOT, f)).size < 60_000, f);
    }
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
        assert.match(html, /<figure class="gd-capture">\s*<div class="gd-vue"><img [^>]*loading="lazy"[^>]*alt="[^"]+">[^]*?<\/div>\s*<figcaption>[^]{20,}?<\/figcaption>/, `${g} : capture`);
        const vue = html.match(/<div class="gd-vue">([^]*?)<\/div>/)[1];
        const reperes = [...vue.matchAll(/<span class="repere" style="--x:([\d.]+)%;--y:([\d.]+)%;--i:(\d+)" aria-hidden="true">(\d+)<\/span>/g)];
        const legende = html.match(/<ol class="gd-reperes">([^]*?)<\/ol>/);
        assert.ok(reperes.length >= 2 && legende, `${g} : repères de la capture`);
        assert.equal((legende[1].match(/<li>/g) || []).length, reperes.length, `${g} : une ligne de légende par repère`);
        reperes.forEach(([, x, y, i, n], k) => {
            assert.ok(+x >= 0 && +x <= 100 && +y >= 0 && +y <= 100, `${g} : repère ${n} hors de l'image`);
            assert.equal(+n, k + 1);
            assert.equal(+i, k);
        });
        assert.match(html, /<script src="(?:\.\.\/)?js\/guides-anim\.js\?v=[\d.]+" defer><\/script>/, `${g} : animation des captures`);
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

test('guides EN : mêmes repères que les guides FR, légendes traduites', () => {
    for (const g of GUIDES) {
        const fr = lire(g), en = lire(`en/${g}`);
        const pos = (h) => [...h.matchAll(/<span class="repere" style="([^"]+)"/g)].map(m => m[1]).join(' ');
        assert.equal(pos(en), pos(fr), `${g} : repères`);
        const lignes = (h) => [...(h.match(/<ol class="gd-reperes">([^]*?)<\/ol>/)?.[1] ?? '').matchAll(/<li>([^<]+)<\/li>/g)].map(m => m[1]);
        assert.equal(lignes(en).length, lignes(fr).length, `${g} : légende EN`);
        assert.notDeepEqual(lignes(en), lignes(fr), `${g} : légende EN non traduite`);
    }
});

test('bandeaux des guides : tracé sous le voile, mouvement coupé si les animations sont réduites', () => {
    const css = lire('css/guides.css');
    const anim = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference)'));
    assert.match(anim, /\.gd-bandeau-fond, \.gd-trace \{ animation: gd-derive 5s/);
    assert.doesNotMatch(css.slice(0, css.indexOf('@media (prefers-reduced-motion: no-preference)')), /animation:/);
    for (const g of GUIDES) {
        const t = lire(g).match(/<svg class="gd-trace" viewBox="0 0 1178 680" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path pathLength="1" d="M[\d -]+(?: L[\d -]+)+(?: Z)?"\/><\/svg>/);
        if (t) assert.ok(lire(`en/${g}`).includes(t[0]), `${g} : tracé EN`);
    }
});

test('accueil FR et EN : mention « à titre indicatif » près de la carte et de la check-list', () => {
    for (const [p, t] of [['accueil.html', 'Données fournies à titre indicatif&nbsp;: ne pas les utiliser pour un vol réel.'], ['en/index.html', 'Data for information only: do not use it for a real flight.']]) {
        const html = lire(p);
        assert.equal(html.split(`<p class="indicatif">${t}</p>`).length - 1, 2, p);
        const v = html.indexOf('id="verifs"');
        assert.ok(html.indexOf('class="indicatif"') < v && html.indexOf('class="indicatif"', v) > v, `${p} : place`);
    }
});

test('accueil FR et EN : les guides rangés par étape de la préparation, chacun avec sa vignette', () => {
    const etapes = {};
    for (const p of ['accueil.html', 'en/index.html']) {
        const html = lire(p);
        const bloc = html.slice(html.indexOf('<ol class="etapes">'), html.indexOf('</ol>', html.indexOf('<ol class="etapes">')));
        const liens = [...bloc.matchAll(/<a href="(guide-[a-z0-9-]+\.html)"><img src="((?:\.\.\/)?assets\/guides\/[a-z0-9-]+\/vignette\.webp)" width="400" height="220" loading="lazy" decoding="async" alt=""><strong>[^<]+<\/strong><span>[^]+?<\/span><small>\d+(?:&nbsp;min de lecture| min read)<\/small><\/a>/g)];
        assert.deepEqual(liens.map(m => m[1]).sort(), [...GUIDES].sort(), `${p} : guides de la vitrine`);
        for (const [, , src] of liens) {
            const f = path.join(ROOT, src.replace(/^\.\.\//, ''));
            assert.ok(fs.existsSync(f) && fs.statSync(f).size < 40_000, `${p} : ${src}`);
        }
        etapes[p] = [...bloc.matchAll(/<li class="etape">\s*<svg class="point-report"[^]*?<h3>[^<]+<\/h3>\s*<ul class="cartes">([^]*?)<\/ul>/g)].map(m => (m[1].match(/<li>/g) || []).length);
        assert.equal(etapes[p].length, 6, `${p} : étapes`);
        assert.match(html, /<script src="(?:\.\.\/)?js\/accueil-guides\.js\?v=[\d.]+" defer><\/script>/);
    }
    assert.deepEqual(etapes['accueil.html'], etapes['en/index.html']);
    const css = lire('css/accueil.css');
    const anim = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference)'));
    assert.match(anim, /\.etapes\.anime \.cartes li \{ opacity: 0;/);
    assert.match(css, /scroll-snap-type: x mandatory/);
});
