#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INDEXNOW_KEY, PAGES, ROBOTS_TEST, SITE, noindexCanalTest } from './seo-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const erreurs = [];
const alertes = [];
const err = (page, m) => erreurs.push(`${page} : ${m}`);
const alerte = (page, m) => alertes.push(`${page} : ${m}`);

const lire = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const existe = (rel) => fs.existsSync(path.join(ROOT, rel));
const sansCommentaires = (html) => html.replace(/<!--[\s\S]*?-->/g, '');
const sansScriptsNiStyles = (html) => html.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '');
const attr = (balise, nom) => balise.match(new RegExp(`\\s${nom}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))?.slice(1).find(v => v !== undefined);
const balises = (html, nom) => [...html.matchAll(new RegExp(`<${nom}\\b[^>]*>`, 'gi'))].map(m => m[0]);
const metaNom = (html, nom) => balises(html, 'meta').filter(b => (attr(b, 'name') || '').toLowerCase() === nom);
const decoder = (s) => s.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const ids = (html) => new Set([...html.matchAll(/\sid\s*=\s*["']([^"']+)["']/gi)].map(m => m[1]));

const ANCRES_REMPLIES_PAR_JS = new Set(['accueil.html#contact']);

const cacheHtml = new Map();
function page(rel) {
    if (!cacheHtml.has(rel)) cacheHtml.set(rel, sansCommentaires(lire(rel)));
    return cacheHtml.get(rel);
}

function listeAutorisee(script) {
    const src = lire(`scripts/${script}`);
    const bloc = src.match(/const ALLOWED = \[([\s\S]*?)\];/)?.[1] ?? '';
    return [...bloc.matchAll(/'([^']+)'/g)].map(m => m[1]);
}
const autoriseProd = listeAutorisee('deploy-ftp.mjs');
const estDeploye = (rel) => autoriseProd.some(a => rel === a || (a.endsWith('/') && rel.startsWith(a)));

function verifierLien(source, brut, cible) {
    const url = decoder(brut.trim());
    if (!url || /^(mailto:|tel:|javascript:|data:|blob:|sms:)/i.test(url)) return;
    let relatif;
    if (url.startsWith(SITE)) relatif = url.slice(SITE.length);
    else if (/^(https?:)?\/\//i.test(url)) return;
    else relatif = url;
    const [cheminEtQuery, fragment] = relatif.split('#');
    let chemin = cheminEtQuery.split('?')[0];
    const depuisRacine = url.startsWith(SITE) || chemin.startsWith('/');
    if (chemin.startsWith('/')) chemin = chemin.slice(1);
    chemin = path.posix.normalize(depuisRacine ? chemin || 'index.html' : path.posix.join(path.posix.dirname(source), chemin || path.posix.basename(source)));
    if (chemin === '.' || chemin.endsWith('/')) chemin = path.posix.join(chemin, 'index.html');
    // Pages météo par terrain : générées à la construction du site (scripts/pages-meteo.mjs), absentes du dépôt.
    if (/^(en\/)?meteo\//.test(chemin)) return;
    if (!existe(chemin) && url.startsWith(SITE) && existe(`${chemin}.html`)) chemin = `${chemin}.html`;
    if (!existe(chemin)) { err(source, `lien interne cassé (${cible}) : ${url}`); return; }
    if (!estDeploye(chemin)) err(source, `lien vers un fichier jamais envoyé en prod : ${url}`);
    if (fragment && ANCRES_REMPLIES_PAR_JS.has(`${chemin}#${fragment}`)) return;
    if (fragment && chemin.endsWith('.html') && !ids(page(chemin)).has(decodeURIComponent(fragment))) {
        err(source, `ancre introuvable : ${url}`);
    }
}

const ANCIENS_HOTES = /papabear56\.(?:pages-perso\.)?free\.fr/i;

const titres = new Map();
const descriptions = new Map();

for (const p of PAGES) {
    if (!existe(p.file)) { err(p.file, 'page absente'); continue; }
    if (!estDeploye(p.file)) err(p.file, 'absente de la liste ALLOWED de deploy-ftp.mjs');
    const brut = page(p.file);
    const html = sansScriptsNiStyles(brut);
    const tete = html.split(/<\/head>/i)[0];

    const lang = attr(balises(brut, 'html')[0] || '', 'lang');
    if (!lang) err(p.file, 'attribut lang absent sur <html>');

    const t = [...tete.matchAll(/<title>([\s\S]*?)<\/title>/gi)].map(m => decoder(m[1].trim()));
    if (t.length !== 1 || !t[0]) err(p.file, `il faut exactement un <title> non vide (trouvé : ${t.length})`);
    else {
        if (t[0].length > 70) alerte(p.file, `title long (${t[0].length} car.), Google le coupera`);
        if (!/Prévol/.test(t[0])) alerte(p.file, 'le title ne contient pas « Prévol »');
        if (titres.has(t[0])) err(p.file, `title identique à ${titres.get(t[0])}`);
        titres.set(t[0], p.file);
    }

    const d = metaNom(tete, 'description');
    const desc = d.length === 1 ? decoder(attr(d[0], 'content') || '').trim() : '';
    if (d.length !== 1 || !desc) err(p.file, `il faut exactement une meta description non vide (trouvé : ${d.length})`);
    else {
        if (desc.length < 70 || desc.length > 170) alerte(p.file, `meta description de ${desc.length} car. (idéal 70 à 170)`);
        if (descriptions.has(desc)) err(p.file, `meta description identique à ${descriptions.get(desc)}`);
        descriptions.set(desc, p.file);
    }

    if (ANCIENS_HOTES.test(tete)) err(p.file, 'en-tête qui cite encore l\'ancienne adresse Free');

    const canon = balises(tete, 'link').filter(b => (attr(b, 'rel') || '').toLowerCase() === 'canonical');
    if (canon.length !== 1) err(p.file, `il faut exactement une balise canonical (trouvé : ${canon.length})`);
    else if (attr(canon[0], 'href') !== p.loc) err(p.file, `canonical ${attr(canon[0], 'href')} au lieu de ${p.loc}`);

    const robots = metaNom(tete, 'robots').map(b => (attr(b, 'content') || '').toLowerCase());
    if (robots.some(r => /noindex|none/.test(r))) err(p.file, 'noindex présent en prod');
    if (!/noindex/.test(noindexCanalTest(lire(p.file)).match(/<meta\s+name=["']robots["'][^>]*>/i)?.[0] || '')) {
        err(p.file, 'le canal test ne recevrait pas noindex');
    }

    for (const og of p.changefreq === 'yearly' ? [] : ['og:title', 'og:description', 'og:url', 'og:image']) {
        if (!balises(tete, 'meta').some(b => attr(b, 'property') === og)) alerte(p.file, `${og} absent`);
    }
    const ogUrl = balises(tete, 'meta').find(b => attr(b, 'property') === 'og:url');
    if (ogUrl && attr(ogUrl, 'content') !== p.loc) err(p.file, `og:url ${attr(ogUrl, 'content')} au lieu de ${p.loc}`);

    for (const m of brut.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
        try {
            const j = JSON.parse(m[1]);
            for (const bloc of Array.isArray(j) ? j : [j]) {
                if (bloc['@context'] !== 'https://schema.org') err(p.file, 'JSON-LD sans @context https://schema.org');
                if (!bloc['@type']) err(p.file, 'JSON-LD sans @type');
            }
        } catch (e) {
            err(p.file, `JSON-LD invalide : ${e.message}`);
        }
    }

    const h1 = (html.match(/<h1\b/gi) || []).length;
    if (h1 !== 1) alerte(p.file, `${h1} balise(s) <h1> (une seule attendue)`);

    for (const img of balises(html, 'img')) {
        if (attr(img, 'alt') === undefined) err(p.file, `image sans attribut alt : ${img.slice(0, 80)}`);
    }

    const alternates = balises(tete, 'link').filter(b => (attr(b, 'rel') || '').toLowerCase() === 'alternate' && attr(b, 'hreflang'));
    for (const a of alternates) {
        const href = attr(a, 'href') || '';
        const cible = PAGES.find(x => x.loc === href);
        if (!cible) { err(p.file, `hreflang vers une page hors sitemap : ${href}`); continue; }
        if (cible.file === p.file) continue;
        const retour = balises(page(cible.file).split(/<\/head>/i)[0], 'link')
            .some(b => (attr(b, 'rel') || '').toLowerCase() === 'alternate' && attr(b, 'href') === p.loc);
        if (!retour) err(p.file, `hreflang sans réciproque dans ${cible.file}`);
    }

    for (const nom of ['a', 'link', 'img', 'script', 'source', 'iframe']) {
        for (const b of balises(html, nom)) {
            if (nom === 'link' && /preconnect|dns-prefetch/i.test(attr(b, 'rel') || '')) continue;
            for (const a of ['href', 'src']) {
                const v = attr(b, a);
                if (v !== undefined) verifierLien(p.file, v, `<${nom} ${a}>`);
            }
        }
    }
    for (const b of balises(brut, 'script')) {
        const v = attr(b, 'src');
        if (v !== undefined) verifierLien(p.file, v, '<script src>');
    }
}

const robotsTxt = existe('robots.txt') ? lire('robots.txt') : '';
if (!robotsTxt) err('robots.txt', 'absent');
else {
    if (!robotsTxt.includes(`Sitemap: ${SITE}sitemap.xml`)) err('robots.txt', `ligne « Sitemap: ${SITE}sitemap.xml » absente`);
    if (/^\s*Disallow:\s*\/\s*$/mi.test(robotsTxt)) err('robots.txt', 'Disallow: / bloque tout le site');
    if (!/^\s*Disallow:\s*\/test\/\s*$/mi.test(robotsTxt)) alerte('robots.txt', 'Disallow: /test/ absent (à poser une fois /test/ sorti de l\'index)');
}

const sitemap = existe('sitemap.xml') ? lire('sitemap.xml') : '';
if (!sitemap) err('sitemap.xml', 'absent');
else {
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
    for (const p of PAGES) if (!locs.includes(p.loc)) err('sitemap.xml', `URL absente : ${p.loc}`);
    for (const l of locs) {
        if (l.includes('/test/')) err('sitemap.xml', `URL du canal test : ${l}`);
        if (!PAGES.some(p => p.loc === l)) err('sitemap.xml', `URL inconnue de seo-pages.mjs : ${l}`);
    }
    for (const m of sitemap.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(m[1])) err('sitemap.xml', `lastmod invalide : ${m[1]}`);
    }
}

const fichierCle = `${INDEXNOW_KEY}.txt`;
if (!existe(fichierCle) || lire(fichierCle).trim() !== INDEXNOW_KEY) err(fichierCle, 'fichier de clé IndexNow absent ou différent de la clé');
if (!autoriseProd.includes(fichierCle)) err(fichierCle, 'absent de la liste ALLOWED de deploy-ftp.mjs');

if (!/noindexCanalTest\(/.test(lire('scripts/deploy-test.mjs'))) err('deploy-test.mjs', `n'applique plus « ${ROBOTS_TEST} » au canal test`);

try {
    const m = JSON.parse(lire('manifest.webmanifest'));
    for (const k of ['name', 'short_name', 'description', 'start_url', 'icons']) if (!m[k]) err('manifest.webmanifest', `champ ${k} absent`);
    if (!m.screenshots?.length) alerte('manifest.webmanifest', 'aucune capture (screenshots) : fenêtre d\'installation basique');
} catch (e) {
    err('manifest.webmanifest', `JSON invalide : ${e.message}`);
}

for (const a of alertes) console.log(`  ⚠ ${a}`);
for (const e of erreurs) console.log(`  ✗ ${e}`);
console.log(`\nGarde-fou SEO : ${PAGES.length} pages, ${erreurs.length} erreur(s), ${alertes.length} alerte(s).`);
process.exit(erreurs.length ? 1 : 0);
