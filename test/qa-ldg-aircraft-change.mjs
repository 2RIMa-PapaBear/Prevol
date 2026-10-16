// QA du retour pilote 15/10 : en mode NAVIGATION, changer d'avion dans le
// cadre « Performances piste » ne recalculait PAS l'atterrissage de la
// destination — le cache 10 min de evaluateLandingAtDestination avalait le
// résultat COMPLET (distances de l'ANCIEN avion comprises). Vérifie : le
// sélecteur change l'avion actif → décollage ET atterrissage suivent, dans
// les deux sens (A→B→A), avec une flotte semée aux références très
// différentes. Usage : node test/qa-ldg-aircraft-change.mjs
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
await new Promise(r => server.listen(8688, r));

// Décodage de l'URL cible, quelle que soit l'enveloppe (worker ?url=, ancien
// relais Apps Script, corsproxy, appel direct aviationweather.gov).
const target = (u) => {
    try {
        const dec = decodeURIComponent(u);
        const m = dec.match(/url=([^&]+)/);
        return m ? decodeURIComponent(m[1]) : dec;
    } catch { return u; }
};
const metarJson = (code) => `METAR ${code} 161200Z AUTO 27008KT 9999 FEW035 18/12 Q1021`;
const metarRaw = (code) => `${code} 161200Z AUTO 27010KT 9999 FEW030 15/12 Q1013`;

// Flotte semée : références d'atterrissage TRÈS différentes (rapport 2,5×).
const FLEET = [
    { id: 'AC_A', name: 'Alpha LDG long', type: 'DR400-120', groundRoll: 935, fiftyFt: 2083, ldgRoll: 1000, ldgFifty: 2500, cruiseSpeedKt: 104, fuelBurnLph: 25 },
    { id: 'AC_B', name: 'Bravo LDG court', type: 'DR400-140', groundRoll: 804, fiftyFt: 1428, ldgRoll: 400, ldgFifty: 900, cruiseSpeedKt: 116, fuelBurnLph: 25 },
];

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe', headless: 'new', args: ['--disable-gpu', '--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
await page.setRequestInterception(true);
page.on('request', req => {
    const u = target(req.url());
    if (u.includes('meteo-relais') || u.includes('script.google') || u.includes('corsproxy.io') || u.includes('aviationweather.gov')) {
        const headers = { 'Access-Control-Allow-Origin': '*' };
        if (u.includes('stationinfo') && u.includes('bbox=')) {
            req.respond({ status: 200, contentType: 'application/json', headers, body: '[]' });
        } else if (u.includes('stationinfo')) {
            req.respond({ status: 200, contentType: 'application/json', headers, body: '[]' });
        } else if (u.includes('/metar') && u.includes('format=raw')) {
            // Atterrissage de destination : METAR BRUT de l'arrivée.
            const id = (u.match(/ids=([A-Z0-9,]+)/)?.[1] || '').split(',')[0] || 'LFRC';
            req.respond({ status: 200, contentType: 'text/plain', headers, body: metarRaw(id) });
        } else if (u.includes('/metar') || u.includes('/taf')) {
            const ids = (u.match(/ids=([A-Z0-9,]+)/)?.[1] || '').split(',').filter(Boolean);
            req.respond({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(ids.map(c => ({ icaoId: c, rawOb: metarJson(c), rawTaf: `TAF ${c} 161100Z 1612/1712 27008KT 9999 FEW035=` }))) });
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

// Flotte semée AVANT tout script de la page.
await page.evaluateOnNewDocument((fleet) => {
    localStorage.setItem('ac-fleet', JSON.stringify(fleet));
    localStorage.setItem('ac-active-id', fleet[0].id);
}, FLEET);

await page.goto('http://127.0.0.1:8688/index.html?icao=LFRV&mode=nav&dest=LFRC', { waitUntil: 'domcontentloaded', timeout: 30000 });

// Le widget « Performances piste » rend + l'atterrissage de LFRC calculé
// (météo de l'arrivée au relais mocké).
await page.waitForFunction(() => !!document.getElementById('to-aircraft-select'), { timeout: 60000 });
await page.waitForFunction(() => {
    const t = document.querySelector('.to-ldg-body')?.textContent || '';
    return /Roulement\s*:?\s*\d+\s*m/.test(t) && t.includes('LFRC');
}, { timeout: 60000 }).then(() => ok('atterrissage de destination LFRC calculé (avion Alpha au boot)')).catch(() => ko('atterrissage LFRC jamais calculé au boot'));

const readPerf = () => page.evaluate(() => {
    const grab = (sel, re) => { const t = document.querySelector(sel)?.textContent || ''; const m = t.match(re); return m ? Number(m[1]) : null; };
    return {
        selValue: document.getElementById('to-aircraft-select')?.value,
        toRoll: grab('.to-metrics-grid', /Roulement\s*:?\s*(\d+)\s*m/),
        ldgRoll: grab('.to-ldg-body', /Roulement\s*:?\s*(\d+)\s*m/),
        ldg50: grab('.to-ldg-body', /Franch\. 50ft\s*:?\s*(\d+)\s*m/),
    };
});

const alphaBefore = await readPerf();
alphaBefore.selValue === 'AC_A' ? ok('avion actif = Alpha au démarrage') : ko(`avion actif = ${alphaBefore.selValue}`);
alphaBefore.ldgRoll != null ? ok(`atterrissage Alpha : roulement ${alphaBefore.ldgRoll} m (réf. 1000 ft)`) : ko('atterrissage Alpha sans valeur de roulement');

// ---- Geste du pilote : changement d'avion dans « Performances piste » ----
await page.select('#to-aircraft-select', 'AC_B');
await page.evaluate(() => document.getElementById('to-aircraft-select').dispatchEvent(new Event('change', { bubbles: true })));

// L'atterrissage DOIT suivre (recalcul avec les réf. de Bravo — le cache ne
// sert que le METAR). Attente : la valeur de roulement change.
let followed = false;
try {
    await page.waitForFunction((old) => {
        const t = document.querySelector('.to-ldg-body')?.textContent || '';
        const m = t.match(/Roulement\s*:?\s*(\d+)\s*m/);
        return m && Number(m[1]) !== old;
    }, { timeout: 20000 }, alphaBefore.ldgRoll);
    followed = true;
} catch { /* diagnostic ci-dessous */ }
const beta = await readPerf();
if (followed && beta.selValue === 'AC_B') {
    ok(`avion actif = Bravo ; atterrissage recalculé : roulement ${alphaBefore.ldgRoll} → ${beta.ldgRoll} m`);
} else {
    ko(`atterrissage NON recalculé après changement d'avion (roulement ${alphaBefore.ldgRoll} → ${beta.ldgRoll ?? '—'} m, avion ${beta.selValue})`);
}
beta.ldgRoll != null && alphaBefore.ldgRoll != null && beta.ldgRoll < alphaBefore.ldgRoll * 0.6
    ? ok('les distances suivent bien les réf. POH de Bravo (40 % des réf. d\'Alpha)')
    : ko(`écart inattendu : Alpha ${alphaBefore.ldgRoll} m vs Bravo ${beta.ldgRoll} m`);
beta.toRoll != null && beta.toRoll < (alphaBefore.toRoll ?? 0) * 0.95
    ? ok(`décollage suivait déjà : ${alphaBefore.toRoll} → ${beta.toRoll} m`)
    : ko(`décollage : ${alphaBefore.toRoll} → ${beta.toRoll} m`);

// ---- Retour à Alpha : la valeur doit revenir (les deux sens suivent) ----
await page.select('#to-aircraft-select', 'AC_A');
await page.evaluate(() => document.getElementById('to-aircraft-select').dispatchEvent(new Event('change', { bubbles: true })));
let back = false;
try {
    await page.waitForFunction((want) => {
        const t = document.querySelector('.to-ldg-body')?.textContent || '';
        const m = t.match(/Roulement\s*:?\s*(\d+)\s*m/);
        return m && Number(m[1]) === want;
    }, { timeout: 20000 }, alphaBefore.ldgRoll);
    back = true;
} catch { /* diagnostic */ }
back ? ok(`retour à Alpha : roulement restauré à ${alphaBefore.ldgRoll} m (recalcul, pas de cache périmé)`)
     : ko(`retour à Alpha : roulement ${(await readPerf()).ldgRoll} m ≠ ${alphaBefore.ldgRoll} m`);

await browser.close();
server.close();
console.log(failures ? `${failures} ÉCHEC(S)` : 'TOUT OK');
process.exit(failures ? 1 : 0);
