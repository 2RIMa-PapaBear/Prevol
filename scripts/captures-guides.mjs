#!/usr/bin/env node
// Captures de l'appli pour les guides (assets/guides/<guide>/), d'après scripts/captures-guides-liste.mjs.
//
// Usage : node scripts/captures-guides.mjs [--guide metar] [--base http://prevol.localhost:3001] [--browser chemin-edge] [--explore] [--decalage 19]
// --decalage : avance l'horloge du navigateur, en heures (capture de jour faite le soir).
// Lancer d'abord `npm install --no-save puppeteer-core` (une fois) et `npm run serve -- 3001`. Une capture dont le bloc est introuvable est remplacée
// par une copie d'écran `<nom>.a-revoir.png` : à régler dans la liste, puis relancer avec --guide.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ouvrirNavigateur, zone, capture, sleep, EDGE_DEFAUT } from './captures-outils.mjs';
import { CAPTURES } from './captures-guides-liste.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const BASE = opt('--base', 'http://prevol.localhost:3001');
const GUIDE = opt('--guide', null);
const EXPLORE = args.includes('--explore');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Clic au cœur d'une zone de la carte, désignée par le début de son info-bulle (« TMA PARIS 2 ») : ouvre sa fiche.
async function cliquerZone(page, nom, zoom) {
    const pt = await page.evaluate(async (nom, zoom) => {
        const attendre = (ms) => new Promise(r => setTimeout(r, ms));
        const panel = document.getElementById('regional-map-panel');
        if (!panel.classList.contains('open')) { (await import('./js/regional-map.js')).openRegionalMap(); await attendre(3000); }
        for (const g of ['ctr', 'tma', 'atz', 'rpd', 'tmz']) {
            const cb = document.querySelector(`input[data-rp-airgroup="${g}"]`);
            if (cb && !cb.checked) cb.click();
        }
        const carte = (await import('./js/map-registry.js')).getRegisteredMap();
        panel.scrollIntoView({ block: 'center' });
        await attendre(6000);
        const texte = (l) => { const t = l.getTooltip?.()?.getContent?.(); return t ? String(typeof t === 'string' ? t : t.textContent).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : ''; };
        let zone = null;
        carte.eachLayer(l => { if (!zone && l.getLatLngs && texte(l).startsWith(nom + ' ')) zone = l; });
        if (!zone) return null;
        let anneau = zone.getLatLngs();
        while (Array.isArray(anneau[0])) anneau = anneau[0];
        const dedans = (lat, lon) => {
            let ok = false;
            for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
                const a = anneau[i], b = anneau[j];
                if ((a.lat > lat) !== (b.lat > lat) && lon < (b.lng - a.lng) * (lat - a.lat) / (b.lat - a.lat) + a.lng) ok = !ok;
            }
            return ok;
        };
        const bb = zone.getBounds(), c = bb.getCenter();
        let cible = dedans(c.lat, c.lng) ? c : null;
        for (let k = 1; !cible && k < 20; k++) {
            for (let i = 0; i <= k && !cible; i++) for (let j = 0; j <= k && !cible; j++) {
                const lat = bb.getSouth() + (bb.getNorth() - bb.getSouth()) * i / k, lon = bb.getWest() + (bb.getEast() - bb.getWest()) * j / k;
                if (dedans(lat, lon)) cible = { lat, lng: lon };
            }
        }
        carte.setView(cible, zoom, { animate: false });
        await attendre(5000);
        zone.fire('click', { latlng: L.latLng(cible.lat, cible.lng) });
        await attendre(1500);
        [...document.querySelectorAll('.leaflet-popup .airspace-stack-item')].find(el => el.textContent.includes(` — ${nom} (`))?.click();
        return true;
    }, nom, zoom);
    if (!pt) throw new Error(`zone introuvable sur la carte : ${nom}`);
    await sleep(2000);
}

const liste = CAPTURES.filter(c => !GUIDE || c.guide === `guide-${GUIDE}.html`);
if (!liste.length) { console.error('Aucune capture pour', GUIDE); process.exit(1); }

const { browser, page } = await ouvrirNavigateur({ edge: opt('--browser', EDGE_DEFAUT), explore: EXPLORE, decalageMs: Number(opt('--decalage', 0)) * 3600000 });
const aRevoir = [];
let lienCourant = null;

for (const c of liste) {
    const cible = path.join(ROOT, c.fichier);
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    try {
        await page.setViewport(c.carte ? { width: 1200, height: 700, deviceScaleFactor: 1 } : { width: 1280, height: 900, deviceScaleFactor: c.echelle ?? 1 });
        if (c.lien !== lienCourant || c.avant?.length || c.carte) {
            await page.goto(`${BASE}/index.html${c.lien}`, { waitUntil: 'networkidle2', timeout: 90000 });
            await sleep(15000);
            lienCourant = c.lien;
        }
        for (const a of c.avant ?? []) {
            if (a.clic) await page.click(a.clic);
            if (a.script) await page.evaluate(a.script);
            if (a.attente) await sleep(a.attente);
            if (a.zoneCarte) await cliquerZone(page, a.zoneCarte, a.zoom ?? 10);
        }
        if (c.carte) {
            await page.evaluate(async () => {
                (await import('./js/regional-map.js')).openRegionalMap();
                document.getElementById('regional-map-panel')?.scrollIntoView();
            });
            await page.waitForSelector('.map-fs-btn', { timeout: 90000 });
            await sleep(2000);
            const plein = await page.evaluate(() => {
                document.querySelector('.map-fs-btn')?.click();
                return document.getElementById('regional-map-panel')?.classList.contains('map-fullscreen');
            });
            if (!plein) throw new Error('carte plein cadre non ouverte');
            await sleep(3000);
            await page.addStyleTag({ content: '#regional-map-panel .leaflet-control-container, #regional-map-panel .mrp, #regional-map-panel .map-layers-bar, #regional-map-panel .gps-map-cluster, #regional-map-panel .leaflet-tooltip, #regional-map-panel.map-fullscreen #elevation-profile-container, #regional-map-panel.map-fullscreen .regional-map-legend, header.card, #regional-map-panel .rp-menu, .basemap-floating { display: none !important; }' });
            await page.evaluate(async (zoom, centre) => {
                for (const g of ['ctr', 'tma', 'atz', 'rpd']) {
                    const el = document.querySelector(`[data-rp-airgroup="${g}"]`);
                    const cb = el?.matches('input') ? el : el?.querySelector('input');
                    if (cb && !cb.checked) cb.click();
                }
                const carte = (await import('./js/map-registry.js')).getRegisteredMap();
                const { getAirportByICAO } = await import('./js/terrains.js');
                const q = new URLSearchParams(location.search);
                const pts = [q.get('icao'), q.get('dest')].map(i => i && getAirportByICAO(i)).filter(a => a?.lat != null);
                carte?.invalidateSize();
                if (centre) carte?.setView(centre, zoom, { animate: false });
                else if (pts.length) carte?.setView([pts.reduce((s, a) => s + a.lat, 0) / pts.length, pts.reduce((s, a) => s + a.lon, 0) / pts.length], zoom, { animate: false });
                else carte?.setZoom(zoom, { animate: false });
            }, c.zoom ?? (/[?&]dest=/.test(c.lien) ? 9 : 10), c.centre ?? null);
            await sleep(12000);
            const r = await page.evaluate(() => {
                document.documentElement.style.overflow = 'hidden';
                window.scrollTo(0, 0);
                const b = document.getElementById('regional-map').getBoundingClientRect();
                return { x: b.left, y: b.top, width: b.width, height: b.height };
            });
            await page.screenshot({ path: cible, type: 'webp', quality: 50, clip: r });
            console.log('✓', path.basename(cible), `${Math.round(r.width)}×${Math.round(r.height)}`);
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
