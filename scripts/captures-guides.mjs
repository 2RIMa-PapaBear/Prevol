#!/usr/bin/env node
// Captures de l'appli pour les guides (assets/guides/<guide>/), d'après scripts/captures-guides-liste.mjs.
//
// Usage : node scripts/captures-guides.mjs [--guide metar] [--base http://prevol.localhost:3001] [--browser chemin-edge] [--explore]
// Lancer d'abord `npm install --no-save puppeteer-core` (une fois) et `npm run serve -- 3001`. Une capture dont le bloc est introuvable est remplacée
// par une copie d'écran `<nom>.a-revoir.png` : à régler dans la liste, puis relancer avec --guide.
import fs from 'node:fs';
import path from 'node:path';
import { ouvrirNavigateur, zone, capture, sleep, EDGE_DEFAUT } from './captures-outils.mjs';
import { CAPTURES } from './captures-guides-liste.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const BASE = opt('--base', 'http://prevol.localhost:3001');
const GUIDE = opt('--guide', null);
const EXPLORE = args.includes('--explore');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');

const liste = CAPTURES.filter(c => !GUIDE || c.guide === `guide-${GUIDE}.html`);
if (!liste.length) { console.error('Aucune capture pour', GUIDE); process.exit(1); }

const { browser, page } = await ouvrirNavigateur({ edge: opt('--browser', EDGE_DEFAUT), explore: EXPLORE });
const aRevoir = [];
let lienCourant = null;

for (const c of liste) {
    const cible = path.join(ROOT, c.fichier);
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    try {
        await page.setViewport(c.carte ? { width: 1200, height: 700, deviceScaleFactor: 1 } : { width: 1280, height: 900, deviceScaleFactor: 1 });
        if (c.lien !== lienCourant || c.avant?.length || c.carte) {
            await page.goto(`${BASE}/index.html${c.lien}`, { waitUntil: 'networkidle2', timeout: 90000 });
            await sleep(15000);
            lienCourant = c.lien;
        }
        for (const a of c.avant ?? []) {
            if (a.clic) await page.click(a.clic);
            if (a.script) await page.evaluate(a.script);
            if (a.attente) await sleep(a.attente);
        }
        if (c.carte) {
            await page.evaluate(() => document.getElementById('regional-map-panel')?.scrollIntoView());
            await sleep(1000);
            await page.click('.map-fs-btn');
            await sleep(9000);
            await capture(page, path.dirname(cible), path.basename(cible), null, { qualite: 60 });
            lienCourant = null;
        } else {
            const z = c.zone;
            await capture(page, path.dirname(cible), path.basename(cible), await zone(page, z.haut, z.bas ?? z.haut, { hauteurMax: z.hauteurMax ?? null }), { qualite: 82 });
        }
    } catch (e) {
        const repli = cible.replace(/\.webp$/, '.a-revoir.png');
        await page.screenshot({ path: repli }).catch(() => {});
        aRevoir.push(`${c.fichier} : ${String(e.message || e).slice(0, 120)}`);
        console.warn('✗', c.fichier, '→', path.basename(repli));
        lienCourant = null;
    }
}
await browser.close();
if (aRevoir.length) {
    console.log(`\n${aRevoir.length} capture(s) à revoir :\n` + aRevoir.join('\n'));
    process.exitCode = 1;
}
