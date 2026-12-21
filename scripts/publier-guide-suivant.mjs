#!/usr/bin/env node
// Publie le premier guide de la file a-paraitre/file.json : la page passe à la racine, entre dans PAGES
// (seo-pages.mjs, sitemap), dans la liste ALLOWED des scripts de déploiement et dans son bloc de la vitrine.
// Lancé chaque jour par .github/workflows/publier-guide.yml, qui teste, commite et déploie la prod.
// Usage : node scripts/publier-guide-suivant.mjs [--dry-run]
// Sortie GitHub (GITHUB_OUTPUT) : publie=true|false, titre=<titre du guide>.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'a-paraitre', 'file.json');
const NOMBRES = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize',
    'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf', 'vingt', 'vingt et un', 'vingt-deux', 'vingt-trois',
    'vingt-quatre', 'vingt-cinq', 'vingt-six', 'vingt-sept', 'vingt-huit', 'vingt-neuf', 'trente'];

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
    'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'twenty-one', 'twenty-two', 'twenty-three',
    'twenty-four', 'twenty-five', 'twenty-six', 'twenty-seven', 'twenty-eight', 'twenty-nine', 'thirty'];

const lire = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const majuscule = (s) => s[0].toUpperCase() + s.slice(1);

// Ligne PAGES du guide, insérée après le dernier guide publié.
export function ajouterPage(seo, file) {
    if (seo.includes(`file: '${file}'`)) throw new Error(`${file} est déjà dans PAGES`);
    const lignes = seo.split('\n');
    const en = file.startsWith('en/');
    const dernier = lignes.findLastIndex(l => (en ? /\{ file: 'en\/guide-/ : /\{ file: 'guide-/).test(l));
    if (dernier < 0) throw new Error('aucun guide dans PAGES');
    lignes.splice(dernier + 1, 0, `    { file: '${file}', loc: adresse('${file}'), changefreq: 'monthly', priority: '${en ? '0.6' : '0.7'}' },`);
    return lignes.join('\n');
}

// Scripts de déploiement : le guide entre dans leur liste ALLOWED, juste avant 'assets/guides/'
// (seo-check.mjs et les tests lisent ces listes telles qu'elles sont écrites).
export const SCRIPTS_DEPLOIEMENT = ['scripts/construire-site.mjs', 'scripts/deploy-ftp.mjs', 'scripts/deploy-test.mjs'];
export function ajouterPerimetre(src, file) {
    if (src.includes(`'${file}'`)) throw new Error(`${file} est déjà dans ALLOWED`);
    const n = src.split(" 'assets/guides/',").length - 1;
    if (n !== 1) throw new Error(`'assets/guides/' trouvé ${n} fois au lieu d'une`);
    return src.replace(" 'assets/guides/',", ` '${file}', 'assets/guides/',`);
}

// Temps de lecture du corps d'un guide, à 200 mots par minute.
export function minutesLecture(html) {
    const debut = html.indexOf('<div class="gd-body">');
    const corps = html.slice(debut < 0 ? 0 : debut).replace(/<(script|style|svg|table)[^]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ');
    return Math.max(1, Math.round((corps.match(/[\p{L}\d]+(?:['’-][\p{L}\d]+)*/gu) || []).length / 200));
}

// Carte d'un guide sur la vitrine : vignette du bandeau, titre, résumé, temps de lecture.
export function carteGuide({ file, titre, resume }, minutes, anglais = false) {
    const vignette = `${anglais ? '../' : ''}assets/guides/${file.replace(/^guide-|\.html$/g, '')}/vignette.webp`;
    return `<li><a href="${file}"><img src="${vignette}" width="400" height="220" loading="lazy" decoding="async" alt=""><strong>${titre}</strong><span>${resume}</span><small>${minutes}${anglais ? ' min read' : '&nbsp;min de lecture'}</small></a></li>`;
}

// Carte du guide en fin de son étape sur la vitrine, et nombre de guides de l'intro écrit en lettres.
export function ajouterVitrine(html, g, nbGuides, anglais = false, minutes = 1) {
    const { file, bloc } = g;
    if (html.includes(`href="${file}"`)) throw new Error(`${file} est déjà sur la vitrine`);
    const h3 = html.indexOf(`<h3>${bloc}</h3>`);
    if (h3 < 0) throw new Error(`bloc « ${bloc} » introuvable sur la vitrine`);
    const fin = html.indexOf('</ul>', h3);
    const debutLigne = html.lastIndexOf('\n', fin) + 1;
    const indent = html.slice(debutLigne, fin);
    const li = `${indent}    ${carteGuide(g, minutes, anglais)}\n`;
    html = html.slice(0, debutLigne) + li + html.slice(debutLigne);
    const re = anglais ? /(<p class="intro">)([^<]+?)( guides to do)/ : /(<p class="intro">)([^<]+?)( guides pour faire)/;
    if (!re.test(html)) throw new Error('intro des guides introuvable sur la vitrine');
    return html.replace(re, `$1${majuscule((anglais ? NUMBERS : NOMBRES)[nbGuides] ?? String(nbGuides))}$3`);
}

export async function publierSuivant({ dry = false } = {}) {
    const file = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (!file.length) return null;
    const g = file[0];
    const source = path.join(ROOT, 'a-paraitre', g.file);
    if (!fs.existsSync(source)) throw new Error(`a-paraitre/${g.file} introuvable`);
    const sourceEn = path.join(ROOT, 'a-paraitre', 'en', g.file);
    if (!fs.existsSync(sourceEn)) throw new Error(`a-paraitre/en/${g.file} introuvable`);
    if (fs.existsSync(path.join(ROOT, g.file))) throw new Error(`${g.file} existe déjà à la racine`);

    const seo = ajouterPage(ajouterPage(lire('scripts/seo-pages.mjs'), g.file), `en/${g.file}`);
    const nb = (seo.match(/\{ file: 'guide-/g) || []).length;
    const vitrine = ajouterVitrine(lire('accueil.html'), g, nb, false, minutesLecture(fs.readFileSync(source, 'utf8')));
    const vitrineEn = ajouterVitrine(lire('en/index.html'), { file: g.file, ...g.en }, nb, true, minutesLecture(fs.readFileSync(sourceEn, 'utf8')));
    const scripts = SCRIPTS_DEPLOIEMENT.map(f => [f, ajouterPerimetre(lire(f), g.file)]);
    if (dry) return g;

    fs.renameSync(source, path.join(ROOT, g.file));
    fs.renameSync(sourceEn, path.join(ROOT, 'en', g.file));
    fs.writeFileSync(path.join(ROOT, 'scripts/seo-pages.mjs'), seo);
    fs.writeFileSync(path.join(ROOT, 'accueil.html'), vitrine);
    fs.writeFileSync(path.join(ROOT, 'en/index.html'), vitrineEn);
    for (const [f, src] of scripts) fs.writeFileSync(path.join(ROOT, f), src);
    fs.writeFileSync(FILE, JSON.stringify(file.slice(1), null, 2) + '\n');
    // Autre processus : seo-pages.mjs relu avec la nouvelle page.
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/sitemap.mjs')], { cwd: ROOT, stdio: 'inherit' });
    return g;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const g = await publierSuivant({ dry: process.argv.includes('--dry-run') });
    const sortie = process.env.GITHUB_OUTPUT;
    if (sortie) fs.appendFileSync(sortie, `publie=${g ? 'true' : 'false'}\ntitre=${g?.titre ?? ''}\n`);
    console.log(g ? `${process.argv.includes('--dry-run') ? 'Serait publié' : 'Guide publié'} : ${g.file} (${g.titre})` : 'File vide : aucun guide à publier.');
}
