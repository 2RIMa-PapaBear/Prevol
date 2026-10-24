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
await new Promise(r => server.listen(8663, r));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe', headless: 'new', args: ['--disable-gpu', '--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
await page.setRequestInterception(true);
page.on('request', req => {
    const u = req.url();
    if (/script\.google|corsproxy|aviationweather|open-meteo|api\.core\.openaip/.test(u)) {
        req.respond({ status: 200, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: ' ' });
    } else req.continue();
});
let failures = 0;
const ok = m => console.log('OK  ' + m);
const ko = m => { failures++; console.log('KO  ' + m); };

async function checkTerrain(icao, present, absent) {
    await page.goto(`http://127.0.0.1:8663/index.html?icao=${icao}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => document.getElementById('frequencies-widget')?.style.display === 'block' || document.getElementById('airfield-widget')?.style.display === 'block', { timeout: 30000 });
    let prev = '';
    for (let i = 0; i < 12; i++) {
        const cur = await page.evaluate(() => document.getElementById('frequencies-widget')?.innerText || '');
        if (cur && cur === prev) break;
        prev = cur;
        await new Promise(r => setTimeout(r, 1000));
    }
    await page.evaluate(() => document.querySelectorAll('.ss-head').forEach(h => { if (!h.parentElement.classList.contains('open')) h.click(); }));
    await new Promise(r => setTimeout(r, 200));
    const raw = await page.evaluate(() => (document.getElementById('frequencies-widget')?.innerText || '') + '\n' + (document.getElementById('airfield-widget')?.innerText || ''));
    const txt = raw.toUpperCase();
    if (process.env.QA_DEBUG) console.log(`--- ${icao} ---
` + raw.slice(0, 600));
    for (const s of present) {
        const pass = txt.includes(s.toUpperCase());
        if (!pass) console.log(`!!! ${icao} manque « ${s} » — texte complet:
` + raw);
        (pass ? ok : ko)(`${icao} contient « ${s} »`);
    }
    for (const s of absent) (!txt.includes(s.toUpperCase()) ? ok : ko)(`${icao} sans « ${s} »`);
    const fit = await page.evaluate(() => {
        const c = document.getElementById('airfield-widget')?.clientWidth ? document.getElementById('airfield-widget') : document.getElementById('frequencies-widget');
        return { scrollW: c.scrollWidth, clientW: c.clientWidth };
    });
    (fit.scrollW <= fit.clientW + 1 ? ok : ko)(`${icao} widget sans débordement (${fit.scrollW} ≤ ${fit.clientW})`);
}
await checkTerrain('LFRV', [
    '440 ft', 'VFR · IFR', 'Ouvert à la circulation aérienne publique',
    '04/22 ★', '039° vrai', '1530 × 45 m', 'revêtue', 'seuils 429/437 ft',
    '08/26', '995 × 60 m', 'non revêtue',
    'Horaires du service', 'HX', 'AFIS', '02 97 60 78 79',
    'Avitaillement', 'Automate',
    '122.605',
    'infos terrain : SIA (AIRAC 2026-09-03)',
], []);
{
    await page.goto('http://127.0.0.1:8663/index.html?icao=LFRV', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => document.getElementById('frequencies-widget')?.style.display === 'block' || document.getElementById('airfield-widget')?.style.display === 'block', { timeout: 30000 });
    await new Promise(r => setTimeout(r, 1200));
    const order = await page.evaluate(() => {
        const t = ((document.getElementById('frequencies-widget')?.innerText || '') + '\n' + (document.getElementById('airfield-widget')?.innerText || '')).toUpperCase();
        const idx = (s) => t.indexOf(s.toUpperCase());
        return { freq: idx('122.605'), piste: idx('★ PISTE PRINCIPALE'), hor: idx('HORAIRES DU SERVICE'), avt: idx('AVITAILLEMENT'), vac: idx('CARTE VAC') };
    });
    const seq = [order.freq, order.piste, order.hor, order.avt, order.vac];
    (seq.every((v, i) => v >= 0 && (i === 0 || v > seq[i - 1])) ? ok : ko)(`ordre sections ${JSON.stringify(order)}`);
}
await checkTerrain('LFOM', [], ['Horaires du service', 'Avitaillement']);
await checkTerrain('EGHH', [
    '08/26', '075°', 'base embarquée',
], ['Horaires du service', 'Avitaillement', 'vrai']);
{
    const t = (await page.evaluate(() => (document.getElementById('frequencies-widget')?.innerText || '') + '\n' + (document.getElementById('airfield-widget')?.innerText || ''))).toUpperCase();
    (/ALT\. TERRAIN :\s*\d+ FT/.test(t) ? ok : ko)('EGHH : ligne Alt. terrain chiffrée');
    (/\d{4} M/.test(t) ? ok : ko)('EGHH : longueur de piste en mètres');
    (/PAYS :|DÉCLINAISON :/.test(t) ? ok : ko)('EGHH : identité présente (pays ou déclinaison)');
}
{
    await page.goto('http://127.0.0.1:8663/index.html?icao=LFRS', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => document.getElementById('frequencies-widget')?.style.display === 'block' || document.getElementById('airfield-widget')?.style.display === 'block', { timeout: 30000 });
    await new Promise(r => setTimeout(r, 2000));
    const res = await page.evaluate(() => {
        const w = document.getElementById('frequencies-widget');
        const txt = w.innerText.toUpperCase();
        return {
            gonio: txt.includes('GONIO') || txt.includes('VDF'),
            nApproche: (w.innerText.match(/NANTES Approche/g) || []).length,
            badgesHO: [...w.querySelectorAll('span')].filter(s => s.textContent.trim() === 'HO' && /border/.test(s.getAttribute('style') || '')).length,
            remNa: txt.includes('NA 1'), remNb: txt.includes('NB 1'), remRs: txt.includes('RS 1'),
            remSup: txt.includes('SUPPLÉTIVE'), remLu: txt.includes('SECTEUR LU') || txt.includes('/SECTOR LU'),
        };
    });
    (!res.gonio ? ok : ko)('LFRS sans aucune GONIO/VDF');
    (res.nApproche === 6 ? ok : ko)(`LFRS : 6 approches officielles conservées (${res.nApproche})`);
    (res.badgesHO >= 8 ? ok : ko)(`LFRS : badges horaires HO affichés (${res.badgesHO})`);
    (res.remNa && res.remNb && res.remRs ? ok : ko)(`LFRS : observations secteurs NA/NB/RS affichées (${[res.remNa, res.remNb, res.remRs].filter(Boolean).length}/3)`);
    (res.remSup ? ok : ko)('LFRS : fréquence supplétive identifiée');
    (res.remLu ? ok : ko)('LFRS : secteur LU identifié');
}
await page.setViewport({ width: 390, height: 800 });
await page.goto('http://127.0.0.1:8663/index.html?icao=LFRV', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForFunction(() => document.getElementById('frequencies-widget')?.style.display === 'block', { timeout: 30000 });
await new Promise(r => setTimeout(r, 2000));
const fitM = await page.evaluate(() => {
    const c = document.getElementById('airfield-widget')?.clientWidth ? document.getElementById('airfield-widget') : document.getElementById('frequencies-widget');
    return { scrollW: c.scrollWidth, clientW: c.clientWidth };
});
(fitM.scrollW <= fitM.clientW + 1 ? ok : ko)(`mobile 390 : sans débordement (${fitM.scrollW} ≤ ${fitM.clientW})`);

await browser.close(); server.close();
console.log(failures ? `${failures} ÉCHEC(S)` : 'TOUT OK');
process.exit(failures ? 1 : 0);
