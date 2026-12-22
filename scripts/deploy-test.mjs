#!/usr/bin/env node
import { poserEmpreintes } from './empreintes-sw.mjs';
import { Client } from 'basic-ftp';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { ordreUpload, fichiersIgnores, donneesEnRetard } from './deploy-order.mjs';
import { ftpSecure } from './ftp-config.mjs';
import { noindexCanalTest } from './seo-pages.mjs';
import { controlerFichiersInterdits } from './fichiers-interdits.mjs';
import { DONNEES_COMPRESSEES, versCompresse, compresser } from './donnees-compressees.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REMOTE_TEST_DIR = 'test';

const DRY = process.argv.includes('--dry-run');
const MIRROR = process.argv.includes('--mirror');
const FORCER = new Set((process.argv.find(a => a.startsWith('--forcer='))?.slice(9) || '').split(',').filter(Boolean));
const EMPREINTES_PATH = path.join(ROOT, '.deploy-test-empreintes.json');

const log = (m) => console.log(m);
const warn = (m) => console.log('  ⚠ ' + m);
const ALLOWED = [
    'index.html', 'accueil.html', 'sw.js', 'manifest.webmanifest', 'favicon.ico', 'icon.svg', '.htaccess',
    'notice-fr.html', 'notice-en.html', 'en/',
    // Pages liées depuis l'accueil : sans elles, ses liens menaient à une 404 sur le canal test.
    'guide-metar.html', 'guide-taf.html', 'guide-fenetre-vfr.html', 'guide-log-de-nav.html', 'guide-carburant-vfr.html', 'guide-carte-vac.html', 'guide-vent-traversier.html', 'guide-notam.html', 'guide-temsi-wintem.html', 'guide-masse-centrage.html', 'guide-preparer-nav-vfr.html', 'guide-espaces-aeriens.html', 'guide-performances-decollage.html', 'guide-plan-de-vol-vfr.html', 'guide-calage-altimetrique.html', 'guide-hauteurs-minimales.html', 'guide-nuit-aeronautique.html', 'guide-transpondeur.html', 'guide-phraseologie-radio.html', 'guide-minima-personnels.html', 'guide-rtba-azba.html', 'guide-givrage-carburateur.html', 'guide-sigmet-gamet.html', 'guide-vol-ulm.html', 'guide-carte-oaci.html', 'guide-panne-radio.html', 'guide-terrain-degagement.html', 'assets/guides/',
    'installer-prevol.html', 'mentions-legales.html', 'confidentialite.html',
    'fonts/', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable.svg', 'icon-maskable-512.png', 'assets/oaci-symboles/',
    'js/', 'css/', 'vendor/', 'data/', 'assets/accueil/',
    // Synchronisation par code secret (aussi en prod, base séparée).
    'sync/',
];
const DENIED = [
    /^data\/airspaces\/cells\//,
    /^data\/vac-sia\//,
    /^data\/vac-be\//,
    /^js\/config\.local\.js$/,
];

function isAllowed(rel) {
    if (!ALLOWED.some(a => rel.startsWith(a))) return false;
    return !DENIED.some(re => re.test(rel));
}
function walkLocal(dir, base, out) {
    for (const f of fs.readdirSync(dir)) {
        if (f.startsWith('.') && !(f === '.htaccess' && (base === '' || base === 'sync'))) continue;
        const full = path.join(dir, f);
        const rel = base ? `${base}/${f}` : f;
        if (fs.statSync(full).isDirectory()) walkLocal(full, rel, out);
        else if (isAllowed(rel)) out.push(rel);
    }
}
const ignores = fichiersIgnores(ROOT);
if (!ignores) { console.error('git indisponible : impossible d’exclure les fichiers ignorés (secrets, générés) — abandon.'); process.exit(2); }
const localFiles = [];
walkLocal(ROOT, '', localFiles);
const exclus = localFiles.filter(rel => ignores.has(rel));
if (exclus.length) warn(`fichiers ignorés par git exclus du canal test : ${exclus.length}`);
localFiles.splice(0, localFiles.length, ...localFiles.filter(rel => !ignores.has(rel)).sort());
log(`Fichiers locaux (canal test) : ${localFiles.length}`);
const retard = donneesEnRetard(ROOT, localFiles);
if (retard.length && !process.argv.includes('--donnees-anciennes')) {
    console.error('Données SIA plus anciennes que la prod (origin/Version-2.0) — le canal test afficherait « CYCLE PÉRIMÉ » :');
    for (const r of retard) console.error(`  ${r.rel} : ${r.local} ici, ${r.prod} en prod`);
    console.error('Fusionnez d’abord la prod : git fetch origin && git merge origin/Version-2.0 (ou --donnees-anciennes pour passer outre).');
    process.exit(3);
}
const TS = Date.now();
const patched = new Map();
{
    const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    patched.set('index.html',
        Buffer.from(idx.replace(/\?v=(\d+)\.(\d+)/g, `?v=test.${TS}`), 'utf8'));

    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    // Les ?v= de PRECACHE suivent ceux de index.html : sinon le précache du canal test garde les adresses de la prod
    // et les CSS et app.js de test ne sont pas disponibles hors ligne.
    const swPatched = sw.replace(/CACHE = '(mt-shell-v)(\d+)'/, `CACHE = 'mt-shell-vtest-${TS}'`)
        .replace(/\?v=(\d+)\.(\d+)/g, `?v=test.${TS}`);
    if (swPatched === sw) warn("constante CACHE 'mt-shell-vN' introuvable dans sw.js — shell test non versionné");
    patched.set('sw.js', Buffer.from(swPatched, 'utf8'));

    const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
    man.name = `${man.name} — TEST`;
    man.short_name = `${man.short_name} T`;
    patched.set('manifest.webmanifest', Buffer.from(JSON.stringify(man, null, 2), 'utf8'));

    for (const rel of DONNEES_COMPRESSEES.filter(f => localFiles.includes(f))) {
        patched.set(versCompresse(rel), compresser(ROOT, rel));
        localFiles.push(versCompresse(rel));
    }
    localFiles.sort();
    patched.set('sw.js', Buffer.from(poserEmpreintes(swPatched, (f) => patched.get(f) ?? fs.readFileSync(path.join(ROOT, f))), 'utf8'));

    for (const rel of localFiles.filter(f => f.endsWith('.html'))) {
        const html = patched.has(rel) ? patched.get(rel).toString('utf8') : fs.readFileSync(path.join(ROOT, rel), 'utf8');
        patched.set(rel, Buffer.from(noindexCanalTest(html), 'utf8'));
    }
}

function sizeOf(rel) {
    return patched.has(rel) ? patched.get(rel).length : fs.statSync(path.join(ROOT, rel)).size;
}
function empreinte(rel) {
    const contenu = patched.has(rel) ? patched.get(rel) : fs.readFileSync(path.join(ROOT, rel));
    return createHash('sha1').update(contenu).digest('hex');
}
let empreintes = {};
try { empreintes = JSON.parse(fs.readFileSync(EMPREINTES_PATH, 'utf8')); } catch { }
const aEnvoyer = (rel) => ALWAYS.has(rel) || FORCER.has(rel)
    || remoteFiles.get(rel) !== sizeOf(rel)
    || (empreintes[rel] !== undefined && empreintes[rel] !== empreinte(rel));
function sourceOf(rel) {
    return patched.has(rel)
        ? Readable.from(patched.get(rel))
        : path.join(ROOT, rel);
}
function credentials() {
    const cfgPath = path.join(ROOT, 'deploy.config.json');
    if (fs.existsSync(cfgPath)) {
        const c = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        if (c.host && c.user && c.password) return { host: c.host, user: c.user, password: c.password, port: c.port || 21, secure: ftpSecure(c.secure) };
    }
    if (process.env.FTP_HOST && process.env.FTP_USER && process.env.FTP_PASSWORD) {
        return { host: process.env.FTP_HOST, user: process.env.FTP_USER, password: process.env.FTP_PASSWORD, port: 21, secure: ftpSecure(undefined) };
    }
    console.error('Identifiants FTP introuvables : posez deploy.config.json à la racine');
    process.exit(2);
}
async function walkRemote(client) {
    const files = new Map();
    async function walk(rel) {
        for (const f of await client.list()) {
            if (f.type === 1) files.set(rel ? `${rel}/${f.name}` : f.name, f.size);
            else if (f.type === 2 && f.name !== '.' && f.name !== '..') {
                await client.cd(f.name);
                await walk(rel ? `${rel}/${f.name}` : f.name);
                await client.cd('..');
            }
        }
    }
    try {
        await client.cd(REMOTE_TEST_DIR);
        await walk('');
        await client.cd('..');
    } catch {
    }
    return files;
}
const client = new Client(30000);
let remoteFiles;
try {
    await client.access(credentials());
    remoteFiles = await walkRemote(client);
    log(`Fichiers distants (test/) : ${remoteFiles.size}`);
} catch (e) {
    console.error('Connexion FTP impossible : ' + String(e.message).slice(0, 120));
    client.close();
    process.exit(1);
}
const ALWAYS = new Set(['index.html', 'sw.js']);
const toUpload = ordreUpload(localFiles.filter(aEnvoyer));
const remoteOnly = [...remoteFiles.keys()].filter(r => !localFiles.includes(r));
log(`À envoyer : ${toUpload.length} · À jour : ${localFiles.length - toUpload.length}` +
    (remoteOnly.length ? ` · Distants orphelins : ${remoteOnly.length}${MIRROR ? ' (suppression)' : ' (rapport seul — --mirror pour supprimer)'}` : ''));
toUpload.slice(0, 10).forEach(f => log('  ↑ ' + f));
if (toUpload.length > 10) log(`  … +${toUpload.length - 10} autres`);
remoteOnly.slice(0, 5).forEach(f => warn('orphelin : ' + f));

if (DRY) { log('\nDRY-RUN : rien n\'a été envoyé. (La racine de production n\'est jamais touchée par ce script.)'); client.close(); process.exit(0); }
if (!toUpload.length && !(MIRROR && remoteOnly.length)) {
    log('Rien à faire — canal test déjà synchronisé. (Racine de production non touchée.)');
    client.close();
    await controlerFichiersInterdits(log);
    process.exit(process.exitCode ?? 0);
}
await client.ensureDir(REMOTE_TEST_DIR);
let cwd = '';
async function cdTo(dir) {
    if (dir === cwd) return;
    for (let i = 0; i < cwd.split('/').filter(Boolean).length; i++) await client.cd('..');
    if (dir) await client.ensureDir(dir);
    cwd = dir;
}

let sent = 0, errors = 0;
for (const rel of toUpload) {
    const dir = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel);
    await cdTo(dir);
    let done = false;
    for (let attempt = 1; attempt <= 3 && !done; attempt++) {
        try {
            await client.uploadFrom(sourceOf(rel), path.posix.basename(rel));
            done = true;
        } catch (e) {
            if (attempt === 3) { errors++; console.error(`  ✗ ${rel} : ${String(e.message).slice(0, 80)}`); }
            else await new Promise(r => setTimeout(r, 3000 * attempt));
        }
    }
    if (done) empreintes[rel] = empreinte(rel);
    if (done && ++sent % 10 === 0) log(`  … ${sent}/${toUpload.length} envoyés`);
}

if (MIRROR && remoteOnly.length) {
    let del = 0;
    for (const rel of remoteOnly) {
        const dir = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel);
        try {
            await cdTo(dir);
            await client.remove(path.posix.basename(rel));
            del++;
        } catch {  }
    }
    log(`Orphelins distants supprimés : ${del}/${remoteOnly.length}`);
}
client.close();

for (const rel of localFiles) if (empreintes[rel] === undefined && remoteFiles.get(rel) === sizeOf(rel)) empreintes[rel] = empreinte(rel);
fs.writeFileSync(EMPREINTES_PATH, JSON.stringify(empreintes));

log(`\nCANAL TEST : ${sent} envoyé(s), ${errors} en erreur` +
    (errors ? ' — RELANCER la commande : elle reprend là où elle s\'est arrêtée.' : ' — terminé.'));
log('URL : https://papabear56.pages-perso.free.fr/test/  (HTTP : http://papabear56.free.fr/test/)');
log('Version affichée au footer : vtest.' + TS);
log('La RACINE de production n\'a pas été modifiée.');
await controlerFichiersInterdits(log);
process.exit(errors ? 1 : (process.exitCode ?? 0));
