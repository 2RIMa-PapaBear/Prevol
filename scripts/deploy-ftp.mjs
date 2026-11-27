#!/usr/bin/env node

import { Client } from 'basic-ftp';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bumpVersions } from './bump-version.mjs';
import { ordreUpload } from './deploy-order.mjs';
import { ftpSecure } from './ftp-config.mjs';
import { ecrireSitemap } from './sitemap.mjs';
import { controlerFichiersInterdits } from './fichiers-interdits.mjs';
import { DONNEES_COMPRESSEES, SCRIPT_COMPRESSION, versCompresse, compresser } from './donnees-compressees.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_PATH = path.join(ROOT, 'deploy.config.json');
const STATE_PATH = path.join(ROOT, 'deploy.state.json');
const ALLOWED = [
    'index.html', 'accueil.html', 'sw.js', 'manifest.webmanifest', 'favicon.ico', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable.svg', 'icon-maskable-512.png', '.htaccess',
    'notice-fr.html', 'notice-en.html',
    'robots.txt', 'sitemap.xml', 'og-image.png', '0e1ec4c08714a3ac84cd140282ddb605.txt',
    'googlede163c2d99f6240d.html',
    'guide-metar.html', 'guide-taf.html', 'guide-fenetre-vfr.html', 'guide-log-de-nav.html', 'guide-carburant-vfr.html', 'guide-carte-vac.html', 'assets/guides/',
    'mentions-legales.html', 'confidentialite.html',
    'fonts/',
    'js/', 'css/', 'vendor/', 'data/', 'assets/accueil/',
    'sync/',
];
const DENIED = [/^data\/airspaces\/cells\//];

const DRY = process.argv.includes('--dry-run');
const sinceArg = process.argv.find(a => a.startsWith('--since='));
const ALL = process.argv.includes('--all');
const BUMP = process.argv.includes('--bump');
const MINIFY_SYNC = process.argv.includes('--minify-sync');
const NO_MINIFY = process.argv.includes('--no-minify');
let esbuild = null;
try { esbuild = (await import('esbuild')).default; } catch { }

const minifiable = (f) =>
    !NO_MINIFY && !!esbuild
    && ((/^js\/.+\.js$/.test(f) && !/\.min\.js$/.test(f)) || /^css\/.+\.css$/.test(f));

const minifyToTemp = async (f) => {
    const source = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const { code } = await esbuild.transform(source, {
        loader: f.endsWith('.css') ? 'css' : 'js',
        minify: true,
        legalComments: 'none',
        target: 'es2020',
    });
    const tmp = path.join(os.tmpdir(), 'prevol-min', f.replace(/[\\/]/g, '__'));
    fs.mkdirSync(path.dirname(tmp), { recursive: true });
    fs.writeFileSync(tmp, code);
    return tmp;
};

const compresseToTemp = (f) => {
    const tmp = path.join(os.tmpdir(), 'prevol-gz', versCompresse(f).replace(/[\/]/g, '__'));
    fs.mkdirSync(path.dirname(tmp), { recursive: true });
    fs.writeFileSync(tmp, compresser(ROOT, f));
    return tmp;
};

const log = (m) => console.log(m);
const ok = (m) => console.log('  ✓ ' + m);
const warn = (m) => console.log('  ⚠ ' + m);

const isAllowed = (f) => !DENIED.some(re => re.test(f))
    && ALLOWED.some(p => f === p || f === p.replace(/\/$/, '') || f.startsWith(p));

function git(cmd) {
    return execSync(cmd, { cwd: ROOT, encoding: 'utf8' }).trim();
}
function lastDeployMarker() {
    try { return git("git log -1 --grep '^\\[deploy\\]' --format=%H"); } catch { return null; }
}
function collectFiles() {
    if (MINIFY_SYNC) {
        const uploads = git('git ls-files').split('\n').filter(Boolean).filter(isAllowed).filter(minifiable);
        return { uploads, deletes: [], headSha: git('git rev-parse HEAD') };
    }
    if (ALL) {
        const files = git('git ls-files').split('\n').filter(Boolean).filter(isAllowed);
        return { uploads: files, deletes: [] };
    }
    const state = fs.existsSync(STATE_PATH) ? JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')) : null;
    const base = sinceArg ? sinceArg.slice(8) : (state?.lastSha || lastDeployMarker());
    if (!base) {
        console.error('Aucun point de départ : lancez d\'abord avec --since=<ref> (ex. --since=8824988) ou --all.');
        process.exit(1);
    }
    const baseSha = git(`git rev-parse --verify "${base}^{commit}"`);
    const headSha = git('git rev-parse HEAD');
    if (baseSha === headSha) {
        return { uploads: [], deletes: [], base, headSha, note: 'rien de nouveau depuis le dernier déploiement' };
    }
    const lines = git(`git diff --name-status --no-renames ${baseSha}..HEAD`).split('\n').filter(Boolean);
    const uploads = [], deletes = [], skipped = [];
    for (const line of lines) {
        const [status, file] = line.split('\t');
        if (!isAllowed(file)) { skipped.push(file); continue; }
        if (status === 'D') deletes.push(file);
        else uploads.push(file);
    }
    if (lines.some(l => l.split('	')[1] === SCRIPT_COMPRESSION)) {
        for (const f of DONNEES_COMPRESSEES) if (!uploads.includes(f) && fs.existsSync(path.join(ROOT, f))) uploads.push(f);
    }
    if (skipped.length) {
        log(`Fichiers modifiés hors périmètre prod (ignorés) : ${skipped.join(', ')}`);
    }
    return { uploads, deletes, base, headSha };
}
function warnDirty() {
    const dirty = git('git status --porcelain').split('\n').filter(Boolean)
        .map(l => l.slice(3).trim()).filter(isAllowed);
    if (dirty.length) warn(`modifications locales non commitées ignorées : ${dirty.join(', ')}`);
}
async function verifyProd() {
    const nc = Date.now();
    const grab = async (url) => (await fetch(`${url}?nocache=${nc}`).catch(() => null))?.text() ?? null;
    const [swHtml, idx] = await Promise.all([
        grab('https://papabear56.pages-perso.free.fr/sw.js'),
        grab('https://papabear56.pages-perso.free.fr/index.html'),
    ]);
    log('\n--- Vérification prod ---');
    if (swHtml == null || idx == null) { warn('prod injoignable au curl — vérifiez à la main'); return; }
    const prodCache = swHtml.match(/CACHE = '([^']+)'/)?.[1];
    const localCache = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/CACHE = '([^']+)'/)?.[1];
    const prodV = [...new Set((idx.match(/v=\d+\.\d+/g) ?? []))].sort().join(', ');
    const localV = [...new Set((fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/v=\d+\.\d+/g) ?? []))].sort().join(', ');
    ok(`sw.js prod : ${prodCache} (local : ${localCache})`);
    ok(`index.html prod : ${prodV} (local : ${localV})`);
    if (prodCache !== localCache) warn('le CACHE de sw.js diffère du local — bump oublié ? Les PWA ne se rafrachiront pas.');
    if (prodV !== localV) warn('les ?v= d\'index.html diffèrent du local — bump oublié ?');
    await controlerFichiersInterdits(log);
}
function resolveConfig() {
    if (fs.existsSync(CONFIG_PATH)) {
        const c = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
        return { remoteRoot: '/', ...c, secure: ftpSecure(c.secure) };
    }
    if (process.env.FTP_HOST && process.env.FTP_USER && process.env.FTP_PASSWORD) {
        return { host: process.env.FTP_HOST, user: process.env.FTP_USER, password: process.env.FTP_PASSWORD, secure: ftpSecure(undefined), remoteRoot: '/' };
    }
    return null;
}

async function deploy(uploads, deletes, headSha) {
    const cfg = resolveConfig();
    if (!cfg) {
        console.error('Identifiants FTP introuvables — deploy.config.json (local) ou FTP_HOST/FTP_USER/FTP_PASSWORD (CI).');
        process.exit(1);
    }
    const client = new Client(30000);
    await client.access({
        host: cfg.host, user: cfg.user, password: cfg.password,
        port: cfg.port || 21, secure: cfg.secure,
    });
    log(`Connecté à ${cfg.host} — ${uploads.length} upload(s), ${deletes.length} suppression(s)`);
    const madeDirs = new Set();
    try {
        for (const f of ordreUpload(uploads)) {
            const remote = (cfg.remoteRoot || '/') + f;
            const dir = path.posix.dirname(remote);
            if (!madeDirs.has(dir)) { await client.ensureDir(dir); madeDirs.add(dir); }
            const localPath = minifiable(f) ? await minifyToTemp(f) : path.join(ROOT, f);
            let done = false;
            for (let attempt = 1; attempt <= 3 && !done; attempt++) {
                try {
                    await client.uploadFrom(localPath, remote);
                    done = true;
                } catch (e) {
                    if (attempt === 3) throw e;
                    warn(`${f} : tentative ${attempt} échouée (${e.message}) — nouvelle essai`);
                }
            }
            ok(`upload ${f}${minifiable(f) ? ' (minifié)' : ''}`);
            if (DONNEES_COMPRESSEES.includes(f)) {
                await client.uploadFrom(compresseToTemp(f), versCompresse(remote));
                ok(`upload ${versCompresse(f)} (compressé)`);
            }
        }
        for (const f of deletes) {
            const remote = (cfg.remoteRoot || '/') + f;
            try { await client.remove(remote); ok(`supprimé ${f}`); }
            catch { warn(`suppression impossible de ${f} (fichier absent côté serveur ?)`); }
            if (DONNEES_COMPRESSEES.includes(f)) await client.remove(versCompresse(remote)).catch(() => {});
        }
    } finally {
        client.close();
    }
}
const saveState = (sha) => fs.writeFileSync(STATE_PATH,
    JSON.stringify({ lastSha: sha, at: new Date().toISOString() }, null, 2));

const { uploads, deletes, headSha = git('git rev-parse HEAD'), note } = collectFiles();
warnDirty();
if (note) {
    log(note);
    if (!DRY) saveState(headSha);
    process.exit(0);
}
if (!uploads.length && !deletes.length) {
    log('Rien à déployer.');
    if (!DRY) await controlerFichiersInterdits(log);
    process.exit(process.exitCode ?? 0);
}

log(DRY ? '=== SIMULATION (dry-run) — rien ne sera envoyé ===' : '=== DÉPLOIEMENT FTP ===');
for (const f of uploads) log(`  ↑ ${f}${DONNEES_COMPRESSEES.includes(f) ? ` (+ ${versCompresse(f)})` : ''}`);
for (const f of deletes) log(`  × ${f} (suppression)`);
if (BUMP) {
    if (DRY) {
        log('  ↻ bump versions PWA : serait appliqué (?v= et CACHE incrémentés)');
    } else {
        const b = bumpVersions(ROOT);
        b.write();
        for (const f of ['index.html', 'sw.js']) if (!uploads.includes(f)) uploads.push(f);
        log(`  ↻ bump appliqué : index.html ?v=${b.vHtml} · sw.js CACHE='${b.vShell}'`);
        if (ecrireSitemap()) {
            if (!uploads.includes('sitemap.xml')) uploads.push('sitemap.xml');
            log('  ↻ sitemap.xml régénéré (lastmod tirés de git)');
        }
    }
}

if (DRY) {
    log('\nDry-run terminé — aucun fichier envoyé, état inchangé.');
} else {
    await deploy(uploads, deletes, headSha);
    saveState(headSha);
    await verifyProd();
}
