#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INDEXNOW_KEY, PAGES, SITE } from './seo-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DRY = process.argv.includes('--dry-run');
const ALL = process.argv.includes('--all');
const since = process.argv.find(a => a.startsWith('--since='))?.slice(8);

function fichiersModifies() {
    if (ALL) return PAGES.map(p => p.file);
    if (!since) {
        console.log('IndexNow : ni --since=<réf> ni --all, rien à signaler.');
        process.exit(0);
    }
    if (!/^[A-Za-z0-9._/~^-]{1,100}$/.test(since)) {
        console.error('IndexNow : référence --since invalide.');
        process.exit(0);
    }
    return execFileSync('git', ['diff', '--name-only', '--no-renames', `${since}..HEAD`], { cwd: ROOT, encoding: 'utf8' })
        .split('\n').filter(Boolean);
}

const modifies = new Set(fichiersModifies());
const urlList = PAGES.filter(p => modifies.has(p.file)).map(p => p.loc);
if (!urlList.length) {
    console.log('IndexNow : aucune page indexable modifiée.');
    process.exit(0);
}
const host = new URL(SITE).host;
const corps = { host, key: INDEXNOW_KEY, keyLocation: `${SITE}${INDEXNOW_KEY}.txt`, urlList };
console.log(`IndexNow : ${urlList.length} page(s)`);
for (const u of urlList) console.log(`  → ${u}`);
if (DRY) {
    console.log('Simulation : rien n\'a été envoyé.');
    process.exit(0);
}

const cle = await fetch(corps.keyLocation, { cache: 'no-store' }).then(r => r.ok ? r.text() : '').catch(() => '');
if (cle.trim() !== INDEXNOW_KEY) {
    console.log(`::warning::IndexNow non envoyé : le fichier de clé ${corps.keyLocation} est absent ou différent.`);
    process.exit(0);
}
try {
    const r = await fetch('https://api.indexnow.org/indexnow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(corps),
        signal: AbortSignal.timeout(20000),
    });
    if (r.status === 200 || r.status === 202) console.log(`IndexNow : accepté (HTTP ${r.status}).`);
    else console.log(`::warning::IndexNow a répondu HTTP ${r.status} : ${(await r.text()).slice(0, 200)}`);
} catch (e) {
    console.log(`::warning::IndexNow injoignable : ${e.message}`);
}
