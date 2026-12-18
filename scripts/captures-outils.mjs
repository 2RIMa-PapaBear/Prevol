// Outils communs aux scripts de captures de l'appli (captures-accueil.mjs, captures-guides.mjs).
// Edge piloté par puppeteer-core, hôte prevol.localhost (simule la prod : pas de console de debug).
import puppeteer from 'puppeteer-core';
import path from 'node:path';

export const EDGE_DEFAUT = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export const RELAIS = 'meteo-relais.papabear56.workers.dev';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS' };

export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Lance Edge et ouvre un onglet prêt pour l'appli.
// decalageMs : avance l'horloge du navigateur (journée simulée) ; transformer(cible, body) : réécrit les réponses du relais.
export async function ouvrirNavigateur({ edge = EDGE_DEFAUT, explore = false, decalageMs = 0, transformer = null, viewport = { width: 1280, height: 900 } } = {}) {
    const browser = await puppeteer.launch({
        executablePath: edge,
        headless: true,
        defaultViewport: { ...viewport, deviceScaleFactor: 1 },
        args: ['--lang=fr-FR', '--host-resolver-rules=MAP prevol.localhost 127.0.0.1'],
    });
    const page = await browser.newPage();
    await page.setBypassServiceWorker(true);
    await page.evaluateOnNewDocument((off) => {
        if (off) {
            const R = Date;
            class D extends R {
                constructor(...a) { if (a.length === 0) super(R.now() + off); else super(...a); }
                static now() { return R.now() + off; }
            }
            D.UTC = R.UTC; D.parse = R.parse;
            window.Date = D;
        }
        try { localStorage.setItem('lang', 'fr'); } catch { }
    }, decalageMs);

    await page.setRequestInterception(true);
    // Le relais n'accepte que les origines de l'appli : ses requêtes passent par Node, sans en-tête Origin.
    page.on('request', async (req) => {
        let u;
        try { u = new URL(req.url()); } catch { return req.continue(); }
        if (u.hostname !== RELAIS) return req.continue();
        if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: CORS, body: '' });
        try {
            const headers = { ...req.headers() };
            for (const k of ['origin', 'referer', 'host']) delete headers[k];
            const res = await fetch(req.url(), { method: req.method(), headers, body: req.method() === 'GET' || req.method() === 'HEAD' ? undefined : req.postData() });
            const type = res.headers.get('content-type') || '';
            // Les images (TEMSI, WINTEM) restent binaires : lues en texte, elles seraient abîmées.
            let body = /^image\//.test(type) ? Buffer.from(await res.arrayBuffer()) : await res.text();
            if (transformer && typeof body === 'string') body = transformer(u, body);
            req.respond({ status: res.status, contentType: type || 'text/plain', headers: CORS, body });
        } catch { req.continue(); }
    });
    page.on('pageerror', e => console.warn('erreur page :', String(e).slice(0, 160)));
    if (explore) {
        page.on('requestfailed', r => console.warn('échec :', r.url().slice(0, 160), r.failure()?.errorText));
        page.on('response', r => { if (r.status() >= 400) console.warn('HTTP', r.status(), r.url().slice(0, 160)); });
    }
    return { browser, page };
}

// Rectangle d'un ou plusieurs blocs, en coordonnées de document : [haut du premier, bas du dernier].
export async function zone(page, selHaut, selBas = selHaut, { marge = 8, hauteurMax = null, x0 = null, x1 = null } = {}) {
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

// Enregistre une zone ; le format suit l'extension (.png, .jpg, .webp).
export async function capture(page, dossier, nom, clip, { qualite = 88 } = {}) {
    const ext = path.extname(nom).slice(1).replace('jpg', 'jpeg');
    const opts = { path: path.join(dossier, nom), captureBeyondViewport: true, type: ext };
    if (clip) opts.clip = clip;
    if (ext !== 'png') opts.quality = qualite;
    await page.screenshot(opts);
    console.log('✓', nom, clip ? `${Math.round(clip.width)}×${Math.round(clip.height)}` : 'écran');
}

export const remplir = (page, sel, valeurs) => page.evaluate((s, v) => {
    const champs = [...document.querySelectorAll(s)];
    champs.forEach((c, i) => { if (v[i] == null) return; c.value = v[i]; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })); });
    return champs.length;
}, sel, valeurs);
