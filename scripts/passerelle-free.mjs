#!/usr/bin/env node
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES, adresse } from './seo-pages.mjs';
import { controlerFichiersInterdits } from './fichiers-interdits.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENTREE = 'passerelle/passerelle.js';
export const SW_SORTIE = 'passerelle/sw.js';

const lire = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

export function modulesPasserelle(entree = ENTREE, lireFichier = lire) {
    const vus = new Set();
    const pile = [entree];
    while (pile.length) {
        const f = pile.pop();
        if (vus.has(f)) continue;
        vus.add(f);
        for (const m of lireFichier(f).matchAll(/\bfrom\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
            pile.push(path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1])));
        }
    }
    return [...vus].sort();
}

export function pagePasserelle(fichier, version) {
    const cible = adresse(fichier);
    return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<link rel="canonical" href="${cible}">
<title>Prévol · prevol-vfr.fr</title>
<link rel="icon" href="favicon.ico">
<style>
:root{--sp-2:8px;--sp-3:12px;--fs-corps:16px}
body{font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;margin:0;min-height:100vh;font-size:16px;line-height:1.5}
main{display:grid;place-items:center;min-height:60vh;padding:16px}
a{color:#7dd3fc;font-weight:700}
</style>
<script type="module" src="${ENTREE}?v=${version}"></script>
</head>
<body>
<main><a href="${cible}">prevol-vfr.fr</a></main>
</body>
</html>
`;
}

export function fichiersPasserelle(lireFichier = lire) {
    const modules = modulesPasserelle(ENTREE, lireFichier);
    const version = createHash('sha256').update(modules.map(lireFichier).join('\n')).digest('hex').slice(0, 10);
    return [
        ...PAGES.map((p) => ({ distant: p.file, contenu: pagePasserelle(p.file, version) })),
        { distant: 'sw.js', contenu: lireFichier(SW_SORTIE) },
        ...modules.map((m) => ({ distant: m, contenu: lireFichier(m) })),
    ];
}

async function envoyer(fichiers) {
    const { Client } = await import('basic-ftp');
    const { ftpSecure } = await import('./ftp-config.mjs');
    const { Readable } = await import('node:stream');
    const c = JSON.parse(lire('deploy.config.json'));
    const client = new Client(30000);
    await client.access({ host: c.host, user: c.user, password: c.password, port: c.port || 21, secure: ftpSecure(c.secure) });
    try {
        for (const f of fichiers) {
            const distant = (c.remoteRoot || '/') + f.distant;
            await client.ensureDir(path.posix.dirname(distant));
            await client.cd('/');
            await client.uploadFrom(Readable.from([Buffer.from(f.contenu)]), distant);
            console.log(`  ✓ ${f.distant}`);
        }
    } finally { client.close(); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
    const fichiers = fichiersPasserelle();
    const dry = process.argv.includes('--dry-run');
    console.log(dry ? '=== SIMULATION : passerelle Free ===' : '=== PASSERELLE FREE ===');
    if (dry) for (const f of fichiers) console.log(`  ↑ ${f.distant} (${Buffer.byteLength(f.contenu)} o)`);
    else {
        await envoyer(fichiers);
        await controlerFichiersInterdits(console.log);
    }
}
