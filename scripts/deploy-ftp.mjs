#!/usr/bin/env node

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bumpVersions } from './bump-version.mjs';
import { ecrireSitemap } from './sitemap.mjs';
import { controlerFichiersInterdits } from './fichiers-interdits.mjs';
import { DONNEES_COMPRESSEES, SCRIPT_COMPRESSION } from './donnees-compressees.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE_PATH = path.join(ROOT, 'deploy.state.json');
const ALLOWED = [
    'index.html', 'accueil.html', 'sw.js', 'manifest.webmanifest', 'favicon.ico', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable.svg', 'icon-maskable-512.png', '.htaccess',
    'notice-fr.html', 'notice-en.html', 'en/',
    'robots.txt', 'sitemap.xml', 'og-image.png', '0e1ec4c08714a3ac84cd140282ddb605.txt',
    'googlede163c2d99f6240d.html',
    'guide-metar.html', 'guide-taf.html', 'guide-fenetre-vfr.html', 'guide-log-de-nav.html', 'guide-carburant-vfr.html', 'guide-carte-vac.html', 'guide-vent-traversier.html', 'guide-notam.html', 'guide-temsi-wintem.html', 'guide-masse-centrage.html', 'guide-preparer-nav-vfr.html', 'guide-espaces-aeriens.html', 'guide-performances-decollage.html', 'guide-plan-de-vol-vfr.html', 'guide-calage-altimetrique.html', 'guide-hauteurs-minimales.html', 'guide-nuit-aeronautique.html', 'guide-transpondeur.html', 'guide-phraseologie-radio.html', 'guide-minima-personnels.html', 'guide-rtba-azba.html', 'guide-givrage-carburateur.html', 'guide-sigmet-gamet.html', 'guide-vol-ulm.html', 'guide-carte-oaci.html', 'guide-panne-radio.html', 'guide-terrain-degagement.html', 'assets/guides/',
    'installer-prevol.html', 'mentions-legales.html', 'confidentialite.html',
    'fonts/',
    'js/', 'css/', 'vendor/', 'data/', 'assets/accueil/',
    'sync/',
];
const DENIED = [/^data\/airspaces\/cells\//];

const DRY = process.argv.includes('--dry-run');
const sinceArg = process.argv.find(a => a.startsWith('--since='));
const ALL = process.argv.includes('--all');
const BUMP = process.argv.includes('--bump');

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

log(DRY ? '=== SIMULATION (dry-run) ===' : '=== PRÉPARATION DE LA PROD (Cloudflare Pages) ===');
for (const f of uploads) log(`  • ${f}`);
for (const f of deletes) log(`  × ${f} (supprimé)`);
if (BUMP) {
    if (DRY) {
        log('  ↻ bump versions PWA : serait appliqué (?v= et CACHE incrémentés)');
    } else {
        const b = bumpVersions(ROOT);
        b.write();
        ok(`bump appliqué : index.html ?v=${b.vHtml} · sw.js CACHE='${b.vShell}'`);
        if (ecrireSitemap()) ok('sitemap.xml régénéré (lastmod tirés de git)');
    }
}

if (DRY) {
    log('\nDry-run terminé, état inchangé.');
} else {
    saveState(headSha);
    await controlerFichiersInterdits(log);
}
