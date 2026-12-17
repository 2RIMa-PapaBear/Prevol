#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { construireSite } from './construire-site.mjs';
import { donneesEnRetard } from './deploy-order.mjs';
import { controlerFichiersInterdits, SITE_PAGES, SITE_PAGES_TEST } from './fichiers-interdits.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PROJET_PAGES = 'prevol-vfr';
export const BRANCHE_PROD = 'Version-2.0';
export const WRANGLER = 'wrangler@4.152.0';

const arg = (nom) => process.argv.find(a => a.startsWith(`--${nom}=`))?.slice(nom.length + 3);
const CANAL = arg('canal') ?? 'test';
const DRY = process.argv.includes('--dry-run');
const log = (m) => console.log(m);

if (!['prod', 'test'].includes(CANAL)) { console.error('--canal=prod ou --canal=test'); process.exit(2); }
const branche = CANAL === 'prod' ? BRANCHE_PROD : (arg('branche') ?? 'test');
const sortie = path.join(ROOT, 'dist');

const { fichiers } = await construireSite({ root: ROOT, sortie, canal: CANAL, log });
if (CANAL === 'test' && !process.argv.includes('--donnees-anciennes')) {
    const retard = donneesEnRetard(ROOT, fichiers.filter(f => f.endsWith('.json')));
    if (retard.length) {
        console.error('Données SIA plus anciennes que la prod (origin/Version-2.0) — le canal test afficherait « CYCLE PÉRIMÉ » :');
        for (const r of retard) console.error(`  ${r.rel} : ${r.local} ici, ${r.prod} en prod`);
        console.error('Fusionnez d’abord la prod, ou passez --donnees-anciennes.');
        process.exit(3);
    }
}
if (DRY) { log(`DRY-RUN : rien n'a été envoyé (projet ${PROJET_PAGES}, branche ${branche}).`); process.exit(0); }

const args = ['--yes', WRANGLER, 'pages', 'deploy', 'dist', `--project-name=${PROJET_PAGES}`, `--branch=${branche}`, '--commit-dirty=true'];
const r = spawnSync('npx', args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
if (r.status !== 0) { console.error(`wrangler pages deploy a échoué (code ${r.status}).`); process.exit(r.status || 1); }

const site = CANAL === 'prod' ? SITE_PAGES : (branche === 'test' ? SITE_PAGES_TEST : null);
if (site) await controlerFichiersInterdits(log, fetch, site, ['']);
log(`\nDéployé sur Cloudflare Pages (${branche})${site ? ` : ${site}/` : ''}`);
