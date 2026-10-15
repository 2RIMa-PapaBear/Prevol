// QA du champ Départ SAISISSABLE (retour pilote 13/10) : dans la barre
// Départ → Destination, le code OACI se tape directement dans la case
// Départ. Dès qu'il est valide (4 caractères), il est reporté dans la case
// de recherche météo (#icaoInput) et le METAR est téléchargé — même chemin
// que « Définir comme départ » de la carte (carte régionale, plan de nav,
// dossier suivent). Vérifie aussi : valeur initiale au démarrage, purge du
// plan au changement de départ, restauration du code au blur d'une saisie
// invalide, et validation explicite par Entrée.
// Usage : node test/qa-departure-input.mjs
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
await new Promise(r => server.listen(8667, r));

// Décodage de l'URL cible, quelle que soit l'enveloppe (worker ?url=, ancien
// relais Apps Script, corsproxy, appel direct aviationweather.gov).
const target = (u) => {
    try {
        const dec = decodeURIComponent(u);
        const m = dec.match(/url=([^&]+)/);
        return m ? decodeURIComponent(m[1]) : dec;
    } catch { return u; }
};

const metarFor = (code) => `METAR ${code} 041200Z AUTO 27008KT 9999 FEW035 18/12 Q1021`;

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe', headless: 'new', args: ['--disable-gpu', '--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
await page.setRequestInterception(true);
page.on('request', req => {
    const u = target(req.url());
    if (u.includes('meteo-relais') || u.includes('script.google') || u.includes('corsproxy.io') || u.includes('aviationweather.gov')) {
        const headers = { 'Access-Control-Allow-Origin': '*' };
        if (u.includes('stationinfo') && u.includes('bbox=')) {
            const bb = u.match(/bbox=(-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)/) || [];
            const [s, w, n, e] = bb.slice(1).map(Number);
            const stations = [];
            let i = 0;
            for (let lat = Math.ceil(s); lat <= Math.floor(n); lat += 1) {
                for (let lon = Math.ceil(w); lon <= Math.floor(e); lon += 1) {
                    stations.push({ icaoId: `LF${Math.floor(i / 10)}${i % 10}`, site: `Mock ${i}`, lat: lat + 0.5, lon: lon + 0.5 });
                    i++;
                }
            }
            req.respond({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(stations.slice(0, 150)) });
        } else if (u.includes('stationinfo') && u.includes('ids=')) {
            req.respond({ status: 200, contentType: 'application/json', headers, body: '[]' });
        } else if (u.includes('/metar') || u.includes('/taf')) {
            const isTaf = u.includes('/taf');
            const ids = (u.match(/ids=([A-Z0-9,]+)/)?.[1] || '').split(',').filter(Boolean);
            const body = isTaf
                ? JSON.stringify(ids.map(c => ({ icaoId: c, rawTaf: `TAF ${c} 041100Z 0412/0512 27008KT 9999 FEW035=` })))
                : JSON.stringify(ids.map(c => ({ icaoId: c, rawOb: metarFor(c) })));
            req.respond({ status: 200, contentType: 'application/json', headers, body });
        } else {
            req.respond({ status: 200, contentType: 'application/json', headers, body: '[]' });
        }
    } else req.continue();
});

// Watchdog global : la QA ne doit pas suspendre la CI.
setTimeout(() => { console.log('KO  watchdog 180 s — QA interrompue'); process.exit(1); }, 180000);

let failures = 0;
const ok = m => console.log('OK  ' + m);
const ko = m => { failures++; console.log('KO  ' + m); };

await page.goto('http://127.0.0.1:8667/index.html?icao=LFRV&mode=nav&dest=LFRC', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForFunction(() => document.querySelector('#regional-map .leaflet-pane'), { timeout: 60000 });

// Stabilisation : le planificateur doit exister ET un délai calme laisse
// la cascade asynchrone du démarrage (carte, voisins, météo de route)
// s'éteindre — saisir pendant la cascade expose des courses dans la
// reconstruction de carte (préexistantes, hors périmètre de cette QA).
await page.waitForFunction(() => !!document.getElementById('fp-waypoints'), { timeout: 60000 });
await new Promise(r => setTimeout(r, 3000));

// 1) Valeur initiale : le METAR du départ (permalien ?icao=LFRV) doit
//    remplir la case Départ au démarrage.
await page.waitForFunction(() => /^LFRV$/.test((document.getElementById('route-from-input')?.value || '').trim()), { timeout: 60000 });
ok('démarrage : case Départ = LFRV (remplie par le METAR du permalien)');
const icao0 = await page.evaluate(() => (document.getElementById('icaoInput')?.value || '').trim());
icao0 === 'LFRV' ? ok('case de recherche météo = LFRV') : ko(`case de recherche météo = ${icao0}`);

// 2) Saisie réelle au clavier : un clic (le code existant est sélectionné
//    au focus) puis LFRD caractère par caractère — le déclenchement doit
//    se faire AU 4ᵉ caractère, sans bouton ni Entrée.
await page.click('#route-from-input');
await page.type('#route-from-input', 'LFRD', { delay: 60 });
ok('frappe « LFRD » dans la case Départ');
await page.waitForFunction(() => (document.getElementById('icaoInput')?.value || '').trim() === 'LFRD', { timeout: 20000 });
const icaoAfter = await page.evaluate(() => (document.getElementById('icaoInput')?.value || '').trim());
icaoAfter === 'LFRD' ? ok('code reporté dans la case de recherche métar (auto au 4ᵉ caractère)') : ko(`case recherche = ${icaoAfter}`);
await page.waitForFunction(() => (document.getElementById('tafInput')?.value || '').includes('METAR LFRD'), { timeout: 20000 });
ok('METAR de LFRD téléchargé et affiché');
const fromAfter = await page.evaluate(() => (document.getElementById('route-from-input')?.value || '').trim());
fromAfter === 'LFRD' ? ok('case Départ conserve « LFRD » (saisie non écrasée par le chargement)') : ko(`case Départ = ${fromAfter}`);

// 3) Le plan de navigation suit le nouveau départ (en-tête LFRD → LFRC).
await page.waitForFunction(() => {
    const h = (document.querySelector('#flight-planner-panel .fp-route')?.textContent || '').replace(/\s+/g, ' ');
    return h.includes('LFRD') && h.includes('LFRC');
}, { timeout: 30000 }).then(() => ok('plan de navigation recalculé : LFRD → LFRC')).catch(() => ko('plan de navigation sans LFRD → LFRC'));

// 4) Blur d'une saisie invalide : rien n'a été appliqué, la case Départ
//    restaure le départ réel (pas de code fantôme).
await page.click('#route-from-input');
await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
await page.type('#route-from-input', 'LFR', { delay: 40 });   // 3 caractères : jamais valide
await page.click('#icaoInput');   // clic ailleurs = blur (case de recherche, toujours visible)
await new Promise(r => setTimeout(r, 400));
const fromBlur = await page.evaluate(() => (document.getElementById('route-from-input')?.value || '').trim());
fromBlur === 'LFRD' ? ok('blur sur saisie invalide : Départ restauré à LFRD') : ko(`après blur invalide, Départ = ${fromBlur}`);

// 5) Validation explicite par ENTRÉE : code retapé (le 4ᵉ caractère a déjà
//    déclenché, Entrée doit rester sans erreur ni double chargement bloquant).
await page.click('#route-from-input');
await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
await page.type('#route-from-input', 'LFRO', { delay: 40 });
await page.keyboard.press('Enter');
try {
    await page.waitForFunction(() => (document.getElementById('tafInput')?.value || '').includes('METAR LFRO'), { timeout: 20000 });
} catch (e) {
    let alive = 'inconnu';
    try { await page.evaluate(() => document.title); alive = 'page VIVANTE'; } catch { alive = 'page GELÉE'; }
    console.log(`diagnostic étape 5 : ${alive} ; tafInput = ${JSON.stringify(await page.evaluate(() => (document.getElementById('tafInput')?.value || '').slice(0, 60)).catch(() => '(injoignable)'))} ; icaoInput = ${JSON.stringify(await page.evaluate(() => document.getElementById('icaoInput')?.value).catch(() => '(injoignable)'))}`);
    throw e;
}
ok('Entrée : METAR de LFRO téléchargé');
const icaoEnter = await page.evaluate(() => (document.getElementById('icaoInput')?.value || '').trim());
icaoEnter === 'LFRO' ? ok('case de recherche météo = LFRO') : ko(`case recherche = ${icaoEnter}`);

await browser.close();
server.close();
console.log(failures ? `${failures} ÉCHEC(S)` : 'TOUT OK');
process.exit(failures ? 1 : 0);
