import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    fs.readFile(path.join(root, p), (e, d) => {
        if (e) { res.writeHead(404); res.end(); return; }
        const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json' }[path.extname(p)] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': mime }); res.end(d);
    });
});
await new Promise(r => server.listen(8653, r));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe', headless: 'new', args: ['--disable-gpu', '--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
await page.setRequestInterception(true);
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(String(e).slice(0, 160)));
page.on('request', req => {
    const u = req.url();
    if (/script\.google|corsproxy|aviationweather|open-meteo|api\.core\.openaip/.test(u)) {
        req.respond({ status: 200, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: ' ' });
    } else req.continue();
});
let failures = 0;
const ok = m => console.log('OK  ' + m);
const ko = m => { failures++; console.log('KO  ' + m); };

await page.goto('http://127.0.0.1:8653/index.html?icao=LFRV&mode=nav&dest=LFRN', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForFunction(() => document.getElementById('fp-waypoints'), { timeout: 30000 });
await page.waitForFunction(() => document.querySelectorAll('.pin-hit').length > 5, { timeout: 30000 });
await page.evaluate(() => document.getElementById('regional-map')?.scrollIntoView({ block: 'center' }));
await new Promise(r => setTimeout(r, 800));
const editeur = await page.evaluate(() => {
    const cont = document.getElementById('regional-map');
    if (!cont) return { err: 'conteneur carte absent' };
    const r = cont.getBoundingClientRect();
    const x = r.left + r.width * 0.15, y = r.top + r.height * 0.75;
    cont.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y }));
    return new Promise(res => setTimeout(() => res({ err: null, input: !!document.querySelector('.fw-name-input') }), 1200));
});
(!editeur.err && editeur.input ? ok : ko)(editeur.err || 'clic droit carte : éditeur de waypoint ouvert');
const creation = await page.evaluate(() => {
    const inp = document.querySelector('.fw-name-input');
    if (!inp) return { err: 'pas d éditeur' };
    inp.value = 'QA PT LIBRE';
    document.querySelector('.fw-ok-btn')?.click();
    return new Promise(res => setTimeout(() => res({
        err: null,
        wp: document.getElementById('fp-waypoints')?.value || '',
        label: [...document.querySelectorAll('.free-wp-label')].map(e => e.textContent).join('|'),
        x: !!document.querySelector('.free-wp-label .wp-del-x[data-code]'),
    }), 1500));
});
if (creation.err) ko(creation.err);
else {
    console.log('waypoints :', JSON.stringify(creation.wp), '· repères :', JSON.stringify(creation.label));
    (String(creation.wp).split(' ').includes('QA') ? ok : ko)('Valider : repère « QA » (slug du nom, plus de ZZxx) AJOUTÉ au champ Waypoints');
    (/QA PT LIBRE/.test(creation.label) ? ok : ko)('marqueur ambre + étiquette posés sur la carte');
    (creation.x ? ok : ko)('étiquette du repère : bouton « × » de suppression (data-code)');
}
const cible = await page.evaluate(() => {
    const inp = document.querySelector('.fw-name-input');
    if (inp) return { err: 'éditeur encore ouvert' };
    const paths = [...document.querySelectorAll('#regional-map path')];
    const ambre = paths.find(p => (p.getAttribute('fill') || '').toUpperCase() === '#FBBF24'
        && Math.abs(p.getBoundingClientRect().width - 14) <= 2.5);
    if (!ambre) return { err: 'path du repère introuvable' };
    const r = ambre.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let pt = null;
    for (let a = 0; a < 16 && !pt; a++) {
        const x = cx + 6 * Math.cos(a * Math.PI / 8), y = cy + 6 * Math.sin(a * Math.PI / 8);
        if (document.elementFromPoint(x, y) === ambre) pt = { x, y };
    }
    if (!pt) pt = { x: cx + 6, y: cy };
    return { err: null, x: pt.x, y: pt.y, w: r.width };
});
if (cible.err) ko(cible.err);
else {
    const popup = await page.evaluate((x, y) => {
        const hits = [...document.querySelectorAll('#regional-map .pin-hit')];
        const hitDiv = hits.find(d => { const r = d.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
        if (!hitDiv) return { err: 'hit du repère introuvable', n: hits.length };
        hitDiv.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
        return new Promise(res => setTimeout(() => {
            const p = document.querySelector('#regional-map .leaflet-popup');
            res({ err: null, ouvert: !!p, texte: p?.innerText?.slice(0, 60) || '', boutons: p ? [...p.querySelectorAll('button')].map(b => b.textContent.trim()) : [] });
        }, 900));
    }, cible.x, cible.y);
    if (popup.err) ko(popup.err + (popup.n != null ? ` (${popup.n} hits)` : ''));
    else {
        console.log('popup repère :', JSON.stringify(popup.boutons));
        (popup.ouvert ? ok : ko)('clic sur le repère : popup ouvert');
        (popup.boutons.some(b => /Renommer|Rename/i.test(b)) ? ok : ko)('popup : bouton Renommer');
        (popup.boutons.some(b => /Supprimer|Delete/i.test(b)) ? ko : ok)('popup : PLUS de bouton Supprimer (le « × » de l\'étiquette le remplace)');
        (popup.boutons.some(b => /\+\s*Plan/i.test(b)) ? ko : ok)('popup : pas de « + Plan » (repère déjà dans le plan)');
    }
    const apresDroit = await page.evaluate(() => {
        document.querySelector('#regional-map .leaflet-popup-close-button')?.click();
        const wp = document.getElementById('fp-waypoints');
        if (wp) { wp.value = ''; wp.dispatchEvent(new Event('change')); }
        return new Promise(res => setTimeout(() => {
            const paths = [...document.querySelectorAll('#regional-map path')];
            const ambre = paths.find(p => (p.getAttribute('fill') || '').toUpperCase() === '#FBBF24'
                && Math.abs(p.getBoundingClientRect().width - 14) <= 2.5);
            if (!ambre) return res({ wp: '', err: 'repère disparu' });
            const r = ambre.getBoundingClientRect();
            const x = r.left + r.width / 2, y = r.top + r.height / 2;
            const hits = [...document.querySelectorAll('#regional-map .pin-hit')];
            const hitDiv = hits.find(d => { const hr = d.getBoundingClientRect(); return x >= hr.left && x <= hr.right && y >= hr.top && y <= hr.bottom; });
            if (!hitDiv) return res({ wp: '', err: `hit introuvable (${hits.length} hits)` });
            hitDiv.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y }));
            setTimeout(() => res({ wp: document.getElementById('fp-waypoints')?.value || '', editeur: !!document.querySelector('.fw-name-input') }), 1000);
        }, 600));
    });
    console.log('après clic droit (repère retiré du plan) :', JSON.stringify(apresDroit));
    (String(apresDroit.wp).split(' ').includes('QA') ? ok : ko)('clic droit sur le repère : re-ajouté au plan' + (apresDroit.err ? ` — ${apresDroit.err}` : ''));
}
(pageErrors.length === 0 ? ok : ko)(pageErrors.length === 0 ? 'aucune erreur JS (fix `hit` vérifié)' : 'ERREURS JS : ' + pageErrors.join(' ; '));

await browser.close(); server.close();
console.log(failures ? `${failures} ÉCHEC(S)` : 'TOUT OK');
process.exit(failures ? 1 : 0);
