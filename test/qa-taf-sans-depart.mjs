// QA du retour pilote 16/10 : en mode Navigation, demander le TAF d'un
// terrain SANS TAF ne doit PAS déplacer le point de départ — seul le message
// s'affiche. Deux cas : (1) SUBSTITUTION — le terrain n'a pas de TAF propre,
// celui du voisin le plus proche s'affiche avec son avertissement, le Départ
// (champ + plan LFRV→LFRC) ne bouge pas ; (2) AUCUN TAF — message d'erreur,
// le Départ ne bouge pas non plus (le terrain de référence interne est
// restauré). Usage : node test/qa-taf-sans-depart.mjs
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
await new Promise(r => server.listen(8690, r));

const target = (u) => {
    try {
        const dec = decodeURIComponent(u);
        const m = dec.match(/url=([^&]+)/);
        return m ? decodeURIComponent(m[1]) : dec;
    } catch { return u; }
};
const metarJson = (code) => `METAR ${code} 161200Z AUTO 27008KT 9999 FEW035 18/12 Q1021`;
const tafTxt = (code) => `TAF ${code} 161100Z 1612/1712 27008KT 9999 FEW035=`;

// État du mock : terrains sans TAF propre, puis extinction totale des TAF.
const mock = { sansTaf: new Set(['LFRQ']), tafEmpty: false };

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe', headless: 'new', args: ['--disable-gpu', '--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
await page.setRequestInterception(true);
page.on('request', req => {
    const u = target(req.url());
    if (/meteo-relais|aviationweather|open-meteo|api\.core\.openaip|corsproxy/i.test(req.url()) && !u.includes('airspaces/cells')) {
        console.log('  [req]', req.url().slice(0, 110));
    }
    if (u.includes('meteo-relais') || u.includes('script.google') || u.includes('corsproxy.io') || u.includes('aviationweather.gov')) {
        const headers = { 'Access-Control-Allow-Origin': '*' };
        if (u.includes('stationinfo') && u.includes('bbox=')) {
            const bb = u.match(/bbox=(-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)/) || [];
            const [s, w, n2, e2] = bb.slice(1).map(Number);
            const stations = [];
            let i = 0;
            for (let lat = Math.ceil(s); lat <= Math.floor(n2); lat += 1) {
                for (let lon = Math.ceil(w); lon <= Math.floor(e2); lon += 1) {
                    stations.push({ icaoId: `LF${Math.floor(i / 10)}${i % 10}`, site: `Mock ${i}`, lat: lat + 0.5, lon: lon + 0.5 });
                    i++;
                }
            }
            req.respond({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(stations.slice(0, 150)) });
        } else if (u.includes('stationinfo')) {
            req.respond({ status: 200, contentType: 'application/json', headers, body: '[]' });
        } else if (u.includes('/taf')) {
            const ids = (u.match(/ids=([A-Z0-9,]+)/)?.[1] || '').split(',').filter(Boolean);
            if (u.includes('format=raw')) {
                const id = ids[0] || '';
                const ok = !mock.tafEmpty && !mock.sansTaf.has(id);
                req.respond({ status: 200, contentType: 'text/plain', headers, body: ok ? tafTxt(id) : '' });
            } else if (mock.tafEmpty) {
                req.respond({ status: 200, contentType: 'application/json', headers, body: '[]' });
            } else {
                const withTaf = ids.filter(c => !mock.sansTaf.has(c));
                req.respond({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(withTaf.map(c => ({ icaoId: c, rawTaf: tafTxt(c) }))) });
            }
        } else if (u.includes('/metar')) {
            const ids = (u.match(/ids=([A-Z0-9,]+)/)?.[1] || '').split(',').filter(Boolean);
            req.respond({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(ids.map(c => ({ icaoId: c, rawOb: metarJson(c) }))) });
        } else {
            req.respond({ status: 200, contentType: 'application/json', headers, body: '[]' });
        }
    } else req.continue();
});

setTimeout(() => { console.log('KO  watchdog 180 s — QA interrompue'); process.exit(1); }, 180000);

let failures = 0;
const ok = m => console.log('OK  ' + m);
const ko = m => { failures++; console.log('KO  ' + m); };

const etat = () => page.evaluate(() => ({
    from: (document.getElementById('route-from-input')?.value || '').trim(),
    icao: (document.getElementById('icaoInput')?.value || '').trim(),
    taf: (document.getElementById('tafInput')?.value || '').slice(0, 90),
    fp: (document.querySelector('#flight-planner-panel .fp-route')?.textContent || '').replace(/\s+/g, ' ').trim(),
}));

// PIÈGE (17/10) : sw.js fait skipWaiting()+clients.claim() — le SW contrôle
// la page DÈS son enregistrement et ses fetch réseau échappent à
// l'interception de page (météo RÉELLE servie, mocks jamais vus). On
// neutralise l'enregistrement AVANT tout script applicatif.
await page.evaluateOnNewDocument(() => {
    try {
        navigator.serviceWorker.register = async () => ({ installing: null, waiting: null, active: null, scope: '/' });
    } catch { /* SW indisponible : rien à neutraliser */ }
});

await page.goto('http://127.0.0.1:8690/index.html?icao=LFRV&mode=nav&dest=LFRC', { waitUntil: 'domcontentloaded', timeout: 30000 });
console.log('… goto fait');
await page.waitForFunction(() => (document.getElementById('route-from-input')?.value || '').trim() === 'LFRV', { timeout: 60000 });
console.log('… Départ rempli');
await page.waitForFunction(() => !!document.getElementById('fp-waypoints'), { timeout: 60000 });
console.log('… planner rendu');
await new Promise(r => setTimeout(r, 2500));
const e0 = await etat();
console.log('… état initial :', JSON.stringify(e0));

// ---- 1) TAF d'un terrain SANS TAF propre (LFRQ) : substitution du voisin ----
console.log('… clic TAF LFRQ');
await page.evaluate(() => {
    document.getElementById('icaoInput').value = 'LFRQ';
    document.getElementById('btn-fetch-taf').click();
});
console.log('… attente TAF substitué');
await page.waitForFunction(() => {
    const t = document.getElementById('tafInput')?.value || '';
    return t.startsWith('TAF') && !t.includes('LFRQ');
}, { timeout: 30000 }).then(() => ok('TAF du voisin substitué affiché (message visible)')).catch(async () => ko(`TAF substitué jamais affiché (tafInput = « ${(await etat()).taf} »)`));

const apresSub = await etat();
apresSub.icao === 'LFRQ' ? ok('case de recherche conserve le code demandé LFRQ (substitution signalée)') : ko(`case recherche = ${apresSub.icao}`);
apresSub.from === 'LFRV' ? ok('DÉPART IMMUABLE : champ Départ reste LFRV (TAF substitué)') : ko(`champ Départ = ${apresSub.from} (a suivi le TAF substitué !)`);
apresSub.fp.includes('LFRV') && apresSub.fp.includes('LFRC') ? ok(`plan inchangé : « ${apresSub.fp.slice(0, 40)} »`) : ko(`plan re-ancré : « ${apresSub.fp} »`);

// Le plan reste UTILISABLE : l'état interne du départ n'a pas suivi LFRQ.
const depInterne = await page.evaluate(() => window.__regionalMap && true);
depInterne ? ok('carte toujours montée (pas de re-ancrage)') : ko('carte démontée');

// ---- 2) AUCUN TAF nulle part : message d'erreur, départ immuable ----
await page.evaluate(() => { document.getElementById('icaoInput').value = 'LFRV'; document.getElementById('btn-fetch-metar').click(); });
await page.waitForFunction(() => (document.getElementById('tafInput')?.value || '').startsWith('METAR LFRV'), { timeout: 30000 });
mock.tafEmpty = true;
await page.evaluate(() => {
    document.getElementById('icaoInput').value = 'LFRT';
    document.getElementById('btn-fetch-taf').click();
});
await page.waitForFunction(() => {
    const t = document.getElementById('tafInput')?.value || '';
    return t && !t.startsWith('Recherche') && !t.startsWith('TAF') && !t.startsWith('METAR');
}, { timeout: 30000 }).then(() => ok('message d\u2019erreur affiché (aucun TAF disponible)')).catch(async () => ko(`message d'erreur jamais affiché (tafInput = « ${(await etat()).taf} »)`));

const apresErr = await etat();
apresErr.from === 'LFRV' ? ok('DÉPART IMMUABLE : champ Départ reste LFRV (TAF introuvable)') : ko(`champ Départ = ${apresErr.from} (a suivi la requête TAF échouée !)`);
apresErr.fp.includes('LFRV') && apresErr.fp.includes('LFRC') ? ok(`plan inchangé après échec : « ${apresErr.fp.slice(0, 40)} »`) : ko(`plan re-ancré après échec : « ${apresErr.fp} »`);

// Le terrain de référence interne est restauré : un re-calcul de plan
// (retouche de la destination) repart bien de LFRV.
await page.evaluate(() => {
    const t = document.getElementById('route-to-input');
    t.value = 'LFRQ';
    t.dispatchEvent(new Event('input', { bubbles: true }));
});
await new Promise(r => setTimeout(r, 2500));
const apresRetouche = await etat();
apresRetouche.fp.includes('LFRV') && apresRetouche.fp.includes('LFRQ') ? ok(`retouche destination après échec TAF : plan recalculé DEPUIS LFRV (« ${apresRetouche.fp.slice(0, 40)} »)`) : ko(`retouche destination : « ${apresRetouche.fp} » (départ interne avait bougé)`);

await browser.close();
server.close();
console.log(failures ? `${failures} ÉCHEC(S)` : 'TOUT OK');
process.exit(failures ? 1 : 0);
