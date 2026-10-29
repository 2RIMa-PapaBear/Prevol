import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/152.0.4191.62/msedge.exe',
    headless: 'new',
    args: ['--disable-gpu', '--no-sandbox'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
await page.setRequestInterception(true);
page.on('request', req => {
    const u = req.url();
    if (u.includes('aviationweather.gov') || u.includes('script.google') || u.includes('script.googleusercontent.com') || u.includes('corsproxy.io')) {
        const raw = u.includes('format=raw');
        req.respond({
            status: 200, contentType: raw ? 'text/plain' : 'application/json',
            headers: { 'Access-Control-Allow-Origin': '*' },
            body: raw ? 'METAR LFRV 041200Z AUTO 27008KT 9999 FEW035 18/12 Q1021'
                      : JSON.stringify([{ icaoId: 'LFRV', rawOb: 'METAR LFRV 041200Z AUTO 27008KT 9999 FEW035 18/12 Q1021' }]),
        });
    } else req.continue();
});

await page.goto('http://papabear56.free.fr/index.html?icao=LFRV&mode=nav&dest=LFRC', { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForSelector('#ff-print', { timeout: 60000 });
await new Promise(r => setTimeout(r, 2000));

let pdfTab = null;
browser.on('targetcreated', async t => { try { const p = await t.page(); if (p) pdfTab = p; } catch { } });
await page.evaluate(() => document.getElementById('ff-print')?.click());
await page.waitForSelector('#navlog-confirm-modal [data-ok]', { timeout: 10000 });
await new Promise(r => setTimeout(r, 300));
await page.click('#navlog-confirm-modal [data-ok]');
let b64 = null;
for (let i = 0; i < 90 && !b64; i++) {
    await new Promise(r => setTimeout(r, 500));
    try {
        if (!pdfTab) continue;
        b64 = await pdfTab.evaluate(() => document.querySelector('iframe[src^="data:application/pdf"]')?.getAttribute('src').split('base64,')[1] || null);
    } catch {  }
}
await browser.close();
if (!b64) { console.log('KO : PDF non récupéré'); process.exit(1); }
fs.writeFileSync(path.join(root, 'test', 'mtow-prod.pdf'), Buffer.from(b64, 'base64'));
console.log(`PDF récupéré depuis la prod : ${Math.round(b64.length * 3 / 4 / 1024)} Ko`);
const _m = { exports: {} };
new Function('module', 'exports', 'require', fs.readFileSync(path.join(root, 'test', 'vendor-qa', 'pdfjs-3.11.174.min.js'), 'utf8'))(_m, _m.exports, require);
const pdfjsLib = _m.exports;
const _w = { exports: {} };
new Function('module', 'exports', 'require', fs.readFileSync(path.join(root, 'test', 'vendor-qa', 'pdfjs-worker-3.11.174.min.js'), 'utf8'))(_w, _w.exports, require);
globalThis.pdfjsWorker = _w.exports;

const doc = await pdfjsLib.getDocument({ data: new Uint8Array(Buffer.from(b64, 'base64')) }).promise;
let verdict = null;
for (let p = 1; p <= doc.numPages && !verdict; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const has = tc.items.some(it => /CENTROGRAMME/i.test(it.str));
    if (!has) continue;
    const hits = tc.items
        .filter(it => /MTOW/i.test(it.str))
        .map(it => ({ txt: it.str.trim(), x: Math.round(it.transform[4]), y: Math.round(it.transform[5]) }));
    console.log(`Page ${p} (centrogramme), occurrences MTOW :`, JSON.stringify(hits));
    const annot = hits.sort((a, b) => b.y - a.y)[0];
    verdict = annot;
}
if (!verdict) { console.log('KO : page centrogramme introuvable'); process.exit(1); }
const side = verdict.x < 160 ? 'GAUCHE du graphe (correctif actif)' : verdict.x > 280 ? 'DROITE du graphe (ANCIENNE position !)' : 'centre(?)';
console.log(`\nVERDICT : annotation « ${verdict.txt} » à x=${verdict.x}, y=${verdict.y} → ${side}`);
