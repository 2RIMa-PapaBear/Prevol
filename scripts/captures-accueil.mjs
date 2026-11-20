#!/usr/bin/env node
// Captures de l'appli pour la page d'accueil (assets/accueil/), en journée simulée.
//
// L'horloge du navigateur est avancée au matin suivant (10 h 40, heure de Paris) et la dernière
// observation METAR réelle est rejouée avec son heure recalée sur ce matin-là. TAF, NOTAM et
// prévisions restent réels : ils couvrent déjà le lendemain.
//
// Usage : node scripts/captures-accueil.mjs [--base http://prevol.localhost:3001] [--out dossier] [--explore]
// L'hôte prevol.localhost simule la prod : pas de console de debug sur les captures.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const BASE = opt('--base', 'http://prevol.localhost:3001');
const OUT = path.resolve(opt('--out', 'assets/accueil'));
const EXPLORE = args.includes('--explore');
const EDGE = opt('--browser', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe');

// Lendemain, 09 h 40 Z (10 h 40 à Paris en hiver)
const sim = new Date();
sim.setUTCDate(sim.getUTCDate() + (sim.getUTCHours() >= 7 ? 1 : 0));
sim.setUTCHours(9, 40, 0, 0);
const OFFSET = sim.getTime() - Date.now();
const OBS = new Date(sim); OBS.setUTCMinutes(30); // dernière observation simulée : 09 h 30 Z
const pad = (n) => String(n).padStart(2, '0');
const ddhhmm = (d) => `${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// METAR : chaque observation est décalée du même écart, la plus récente tombe à 09 h 30 Z.
function recalerMetar(json) {
    const items = Array.isArray(json) ? json : [];
    const t = (it) => (typeof it.obsTime === 'number' ? it.obsTime * 1000 : Date.parse(it.reportTime || it.receiptTime || 0));
    const parStation = new Map();
    for (const it of items) {
        const k = it.icaoId || '?';
        parStation.set(k, Math.max(parStation.get(k) ?? 0, t(it) || 0));
    }
    for (const it of items) {
        const recent = parStation.get(it.icaoId || '?');
        if (!recent) continue;
        const delta = OBS.getTime() - recent;
        const nouv = new Date(t(it) + delta);
        if (typeof it.obsTime === 'number') it.obsTime = Math.round(nouv.getTime() / 1000);
        for (const k of ['reportTime', 'receiptTime']) if (it[k]) it[k] = new Date(Date.parse(it[k]) + delta).toISOString();
        if (it.rawOb) it.rawOb = it.rawOb.replace(/\b\d{6}Z\b/, ddhhmm(nouv) + 'Z');
    }
    return items;
}

// TAF : tous les groupes horaires sont décalés d'un même nombre d'heures, l'émission tombant
// une heure environ avant l'heure simulée. Le contenu de la prévision reste celui du TAF réel.
function jourVersDate(jj, hh, mm = 0) {
    const d = new Date(sim);
    if (jj > sim.getUTCDate() + 1) d.setUTCMonth(d.getUTCMonth() - 1);
    d.setUTCDate(jj); d.setUTCHours(hh, mm, 0, 0);
    return d;
}
const ddhh = (d) => `${pad(d.getUTCDate())}${pad(d.getUTCHours())}`;
function decalerTaf(raw, heures) {
    const dec = (d) => new Date(d.getTime() + heures * 3600e3);
    const fin = (jj, hh) => { // « 24 » = fin de journée
        const d = dec(jourVersDate(jj, 0));
        d.setTime(d.getTime() + hh * 3600e3);
        return d.getUTCHours() === 0 ? `${pad(new Date(d.getTime() - 864e5).getUTCDate())}24` : ddhh(d);
    };
    return raw
        .replace(/\b(\d{2})(\d{2})(\d{2})Z\b/g, (_, j, h, m) => ddhhmm(dec(jourVersDate(+j, +h, +m))) + 'Z')
        .replace(/\bFM(\d{2})(\d{2})(\d{2})\b/g, (_, j, h, m) => 'FM' + ddhhmm(dec(jourVersDate(+j, +h, +m))))
        .replace(/\b(\d{2})(\d{2})\/(\d{2})(\d{2})\b/g, (_, j1, h1, j2, h2) => `${ddhh(dec(jourVersDate(+j1, +h1)))}/${fin(+j2, +h2)}`)
        .replace(/\/(\d{2})(\d{2})Z\b/g, (_, j, h) => `/${ddhh(dec(jourVersDate(+j, +h)))}Z`);
}
function ecartTaf(raw) {
    const m = raw.match(/\b(\d{2})(\d{2})(\d{2})Z\b/);
    if (!m) return 0;
    const emis = jourVersDate(+m[1], +m[2], +m[3]);
    return Math.max(0, Math.round((sim.getTime() - 80 * 60e3 - emis.getTime()) / 3600e3));
}
function recalerTaf(body) {
    try {
        const json = JSON.parse(body);
        if (Array.isArray(json)) {
            for (const t of json) {
                const h = ecartTaf(t.rawTAF || '');
                if (t.rawTAF) t.rawTAF = decalerTaf(t.rawTAF, h);
                for (const k of ['issueTime', 'bulletinTime']) if (t[k]) t[k] = new Date(Date.parse(t[k]) + h * 3600e3).toISOString();
                for (const k of ['validTimeFrom', 'validTimeTo']) if (typeof t[k] === 'number') t[k] += h * 3600;
            }
            return JSON.stringify(json);
        }
    } catch { }
    return body.split(/\n(?=\S)/).map(b => decalerTaf(b, ecartTaf(b))).join('\n');
}

// SIGMET / AIRMET Météo-France (XML) : un message dont la validité « VALID jjhhmm/jjhhmm » est
// terminée à l'heure simulée n'existerait plus ce matin-là.
function retirerSigmetExpires(xml) {
    return xml.replace(/<sigmet\b[^>]*>(?:(?!<\/sigmet>)[\s\S])*<\/sigmet>/g, (bloc) => {
        const m = bloc.match(/VALID\s+\d{6}\/(\d{2})(\d{2})(\d{2})/);
        if (!m) return bloc;
        const fin = new Date(sim);
        const jour = +m[1];
        if (jour > sim.getUTCDate() + 1) fin.setUTCMonth(fin.getUTCMonth() - 1);
        fin.setUTCDate(jour); fin.setUTCHours(+m[2], +m[3], 0, 0);
        return fin.getTime() < sim.getTime() ? '' : bloc;
    });
}

const browser = await puppeteer.launch({
    executablePath: EDGE,
    headless: true,
    defaultViewport: { width: 1280, height: 900, deviceScaleFactor: 1 },
    args: ['--lang=fr-FR', '--host-resolver-rules=MAP prevol.localhost 127.0.0.1'],
});
const page = await browser.newPage();
await page.setBypassServiceWorker(true);
await page.evaluateOnNewDocument((off) => {
    const R = Date;
    class D extends R {
        constructor(...a) { if (a.length === 0) super(R.now() + off); else super(...a); }
        static now() { return R.now() + off; }
    }
    D.UTC = R.UTC; D.parse = R.parse;
    window.Date = D;
    try { localStorage.setItem('lang', 'fr'); } catch { }
}, OFFSET);

await page.setRequestInterception(true);
// Le relais n'accepte que les origines de l'appli : ses requêtes passent par Node, sans en-tête Origin.
const RELAIS = 'meteo-relais.papabear56.workers.dev';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS' };
page.on('request', async (req) => {
    const url = req.url();
    let u;
    try { u = new URL(url); } catch { return req.continue(); }
    if (u.hostname !== RELAIS) return req.continue();
    if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: CORS, body: '' });
    try {
        const headers = { ...req.headers() };
        for (const k of ['origin', 'referer', 'host']) delete headers[k];
        const res = await fetch(url, { method: req.method(), headers, body: req.method() === 'GET' || req.method() === 'HEAD' ? undefined : req.postData() });
        let body = await res.text();
        const cible = u.searchParams.get('url') || '';
        if (/\/api\/data\/metar\b/.test(cible)) {
            try { body = JSON.stringify(recalerMetar(JSON.parse(body))); } catch { }
        } else if (/\/api\/data\/taf\b/.test(cible)) {
            body = recalerTaf(body);
        } else if (/\/api\/data\/(isigmet|sigmet|airsigmet)\b/.test(cible)) {
            try { body = JSON.stringify(JSON.parse(body).filter(s => !(s.validTimeTo && s.validTimeTo * 1000 < sim.getTime()))); } catch { }
        } else if (u.pathname.startsWith('/sigmet')) {
            body = retirerSigmetExpires(body);
        }
        req.respond({ status: res.status, contentType: res.headers.get('content-type') || 'text/plain', headers: CORS, body });
    } catch { req.continue(); }
});
page.on('pageerror', e => console.warn('erreur page :', String(e).slice(0, 160)));
if (EXPLORE) {
    page.on('requestfailed', r => console.warn('échec :', r.url().slice(0, 160), r.failure()?.errorText));
    page.on('response', r => { if (r.status() >= 400) console.warn('HTTP', r.status(), r.url().slice(0, 160)); });
}

const lien = `${BASE}/index.html?icao=LFRS&taf=0&mode=nav&dest=LFRV&wp=${encodeURIComponent('LFRZ LFRH')}`;
console.log('Journée simulée :', sim.toISOString(), '—', lien);
await page.goto(lien, { waitUntil: 'networkidle2', timeout: 90000 });
await sleep(20000);

fs.mkdirSync(OUT, { recursive: true });
if (EXPLORE) {
    await page.screenshot({ path: path.join(OUT, '_page.png'), fullPage: true });
    console.log('Page entière :', path.join(OUT, '_page.png'));
    const boites = await page.evaluate(() => [...document.querySelectorAll('aside.card, #main-content, #metar-dashboard, #decrypted-widgets, .fp-section, .agglo-section, .fp-navlog, .ff-tiles, .ff-grid')]
        .filter(e => e.offsetParent).slice(0, 80)
        .map(e => { const r = e.getBoundingClientRect(); return `${e.tagName.toLowerCase()}#${e.id}.${String(e.className).split(' ').slice(0, 2).join('.')} y=${Math.round(r.top + scrollY)} h=${Math.round(r.height)} x=${Math.round(r.left)} w=${Math.round(r.width)} « ${(e.innerText || '').trim().slice(0, 40).replace(/\s+/g, ' ')} »`; }));
    console.log(boites.join('\n'));
    await browser.close();
    process.exit(0);
}

// Rectangle d'un ou plusieurs blocs, en coordonnées de document : [haut du premier, bas du dernier].
async function zone(selHaut, selBas = selHaut, { marge = 8, hauteurMax = null, x0 = null, x1 = null } = {}) {
    const r = await page.evaluate((a, b) => {
        const A = document.querySelector(a), B = document.querySelector(b);
        if (!A || !B) return null;
        const ra = A.getBoundingClientRect(), rb = B.getBoundingClientRect();
        return { top: ra.top + scrollY, bottom: rb.bottom + scrollY, left: Math.min(ra.left, rb.left), right: Math.max(ra.right, rb.right) };
    }, selHaut, selBas);
    if (!r) throw new Error(`bloc introuvable : ${selHaut}`);
    const left = (x0 ?? r.left) - marge, right = (x1 ?? r.right) + marge;
    let height = r.bottom - r.top + 2 * marge;
    if (hauteurMax) height = Math.min(height, hauteurMax);
    return { x: Math.max(0, left), y: Math.max(0, r.top - marge), width: right - left, height };
}
async function capture(nom, clip) {
    const png = nom.endsWith('.png');
    await page.screenshot({ path: path.join(OUT, nom), clip, captureBeyondViewport: true, type: png ? 'png' : 'jpeg', ...(png ? {} : { quality: 88 }) });
    console.log('✓', nom, `${Math.round(clip.width)}×${Math.round(clip.height)}`);
}
const remplir = (sel, valeurs) => page.evaluate((s, v) => {
    const champs = [...document.querySelectorAll(s)];
    champs.forEach((c, i) => { if (v[i] == null) return; c.value = v[i]; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })); });
    return champs.length;
}, sel, valeurs);

// Chargement du jour : pilote, passager, banquette, bagages, puis carburant embarqué.
await remplir('#wb-widget input[type="number"][data-key]:not([data-key="fuel"]):not([data-key="burn"])', [82, 75, 0, 12]);
await remplir('#wb-fuel-l', [100]);
await sleep(2500);

// 1. Briefing : fenêtre de vol, route, recherche et tableau de bord
await capture('briefing-verdict.jpg', await zone('#flight-window-banner', '#metar-dashboard'));
// 2. Dossier de vol : tuiles de préparation
await capture('dossier-de-vol.jpg', await zone('#flight-file-panel', '#flight-file-panel', { marge: 0 }));
// 3. Performances piste
await capture('perfs-piste.jpg', await zone('#takeoff-widget', '#takeoff-widget', { marge: 0 }));
// 4. Centrage
await capture('centrage.jpg', await zone('#wb-widget', '#wb-widget', { marge: 0, hauteurMax: 908 }));
// 5. Calcul de navigation (haut du panneau)
await capture('calcul-navigation.jpg', await zone('#flight-planner-panel', '#flight-planner-panel', { marge: 0, hauteurMax: 912 }));
// 6. Relief sous la route et survols d'agglomérations
await page.evaluate(() => {
    const rel = [...document.querySelectorAll('#flight-planner-panel .fp-section')].find(s => /Relief sous la route/.test(s.innerText));
    rel?.setAttribute('data-capture', 'relief');
});
await capture('survol-agglomerations.jpg', await zone('[data-capture="relief"]', '.agglo-section', { hauteurMax: 462 }));

// 7. Dossier NOTAM (SOFIA) sur la route
await page.click('#notam-search').catch(() => {});
await sleep(15000);
await capture('dossier-notam.png', await zone('#notam-panel', '#notam-panel', { marge: 0, hauteurMax: 560 }));

// 8. Vérifications avant impression
await page.evaluate(() => import('./js/flight-planner-ui.js').then(m => { m.printFlightFile(); }));
await sleep(2500);
await capture('avant-impression.jpg', await zone('#navlog-confirm-modal .modal-content', '#navlog-confirm-modal .modal-content', { marge: 0, hauteurMax: 722 }));
await page.keyboard.press('Escape');
await page.evaluate(() => document.getElementById('navlog-confirm-modal')?.remove());

// 9. Graphique TAF et ligne Soleil
await page.click('#btn-fetch-taf');
await sleep(8000);
await capture('graphique-taf.jpg', await zone('#lbl-info', '#main-content', { x0: 265, x1: 1015 }));

// 10. Carte plein cadre : panneau Route et profil d'élévation
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
await page.evaluate(() => document.getElementById('regional-map-panel')?.scrollIntoView());
await sleep(1500);
await page.click('.map-fs-btn');
await sleep(9000);
await page.screenshot({ path: path.join(OUT, 'carte-navigation.jpg'), type: 'jpeg', quality: 88 });
console.log('✓ carte-navigation.jpg 1440×1000');

await browser.close();
