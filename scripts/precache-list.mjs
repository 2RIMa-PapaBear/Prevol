import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { terrainsProches, FICHIER_PROCHES } from '../js/terrains.js';

// Liste de précache du service worker : coquille, ressources versionnées de index.html (?v=) et TOUS les
// modules js/ (chargés sans ?v= par import()), vendor/, css/ et polices, pour que l'appli marche hors ligne
// même si un module n'a jamais été ouvert (audit 27/10, N6/N12). Régénérée par `npm run precache` (un test vérifie que sw.js est à jour).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHELL = ['./', 'index.html', 'notice-fr.html', 'notice-en.html', 'favicon.ico', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable.svg', 'icon-maskable-512.png', 'manifest.webmanifest', 'data/transition-altitudes.json', 'data/parcs-nationaux.json', 'data/frontieres.json', 'data/territoire-be-lu.json', 'data/fir-limites.json', 'data/survol-reglemente.json', 'data/reserves-naturelles.json'];
const DIRS = [['js', /^(?!config\.local\.js$).*\.js$/], ['vendor', /\.(js|css)$/], ['css', /\.css$/], ['fonts', /-latin\.woff2$/]];

export function precacheList(root = ROOT) {
    const idx = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const versioned = [...new Set([...idx.matchAll(/(?:src|href)="([^"]+\?v=[\d.]+)"/g)].map(m => m[1]))].sort();
    const files = [];
    for (const [dir, re] of DIRS) {
        const abs = path.join(root, dir);
        if (!fs.existsSync(abs)) continue;
        for (const f of fs.readdirSync(abs).sort()) if (re.test(f)) files.push(`${dir}/${f}`);
    }
    return [...SHELL, ...versioned, ...files];
}

// Version de la base d'aérodromes : empreinte du contenu de data/airports.json (fins de ligne ignorées, pour
// donner le même résultat sous Windows et en CI). Un fichier modifié change la version, donc le cache des navigateurs.
export function airportsVersion(root = ROOT) {
    const brut = fs.readFileSync(path.join(root, 'data', 'airports.json'), 'utf8').replace(/\r/g, '');
    return '2.' + crypto.createHash('sha256').update(brut).digest('hex').slice(0, 8);
}
export function writeAirportsVersion(root = ROOT) {
    const dbPath = path.join(root, 'js', 'db.js');
    const db = fs.readFileSync(dbPath, 'utf8');
    const re = /AIRPORTS_DB_VERSION = '[^']*'/;
    if (!re.test(db)) throw new Error('constante AIRPORTS_DB_VERSION introuvable dans js/db.js');
    const next = db.replace(re, `AIRPORTS_DB_VERSION = '${airportsVersion(root)}'`);
    if (next !== db) fs.writeFileSync(dbPath, next);
    return next !== db;
}

// Terrains de France et des pays voisins, chargés les premiers à la première visite : extrait de data/airports.json.
export function contenuProches(root = ROOT) {
    const liste = terrainsProches(JSON.parse(fs.readFileSync(path.join(root, 'data', 'airports.json'), 'utf8')));
    return `[\n${liste.map(a => JSON.stringify(a)).join(',\n')}\n]\n`;
}
export function writeProches(root = ROOT) {
    const chemin = path.join(root, FICHIER_PROCHES);
    const avant = fs.existsSync(chemin) ? fs.readFileSync(chemin, 'utf8').replace(/\r/g, '') : '';
    const apres = contenuProches(root);
    if (apres !== avant) fs.writeFileSync(chemin, apres);
    return apres !== avant;
}

export function writePrecache(root = ROOT) {
    const swPath = path.join(root, 'sw.js');
    const sw = fs.readFileSync(swPath, 'utf8');
    const nl = sw.includes('\r\n') ? '\r\n' : '\n';
    const bloc = `const PRECACHE = [${nl}${precacheList(root).map(u => `    '${u}',`).join(nl)}${nl}];`;
    const re = /const PRECACHE = \[[\s\S]*?\];/;
    if (!re.test(sw)) throw new Error('constante PRECACHE introuvable dans sw.js');
    const next = sw.replace(re, bloc);
    if (next !== sw) fs.writeFileSync(swPath, next);
    return next !== sw;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    console.log(writePrecache() ? 'sw.js : liste PRECACHE mise à jour' : 'sw.js : liste PRECACHE déjà à jour');
    console.log(writeAirportsVersion() ? 'js/db.js : version de la base aérodromes mise à jour' : 'js/db.js : version de la base aérodromes déjà à jour');
    console.log(writeProches() ? `${FICHIER_PROCHES} : mis à jour` : `${FICHIER_PROCHES} : déjà à jour`);
}
