#!/usr/bin/env node
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import worker, { dureeSofia } from '../worker/index.js';
import { filtrerAzba, AZBA_ZONE, AZBA_DUREE_MIN } from '../worker/azba-filtre.mjs';

const SOFIA = 'https://sofia-briefing.aviation-civile.gouv.fr';
let _cookie = '';
async function sofiaSession() {
    const page = await fetch(`${SOFIA}/sofia/pages/notamform.html`);
    _cookie = (page.headers.get('set-cookie') || page.headers.get('Set-Cookie') || '').split(';')[0];
}

async function sofiaPibOnce(body, cookie) {
    const res = await fetch(`${SOFIA}/sofia`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Cookie': cookie,
            'Referer': `${SOFIA}/sofia/pages/notamform.html`,
            'X-Requested-With': 'XMLHttpRequest',
            'Accept': 'application/json, text/javascript, */*; q=0.01',
        },
        body: body.toString(),
    });
    const txt = await res.text();
    if (res.status !== 200 || !txt.trim().startsWith('{')) throw new Error(`SOFIA HTTP ${res.status}`);
    return JSON.parse(JSON.parse(txt)['status.message']);
}
async function sofiaPib(body) {
    if (!_cookie) await sofiaSession();
    try {
        return await sofiaPibOnce(body, _cookie);
    } catch (e) {
        await sofiaSession();
        return await sofiaPibOnce(body, _cookie);
    }
}

function baseBody(p) {
    const b = new URLSearchParams({
        ':operation': p.area ? 'postAreaPibRequest' : 'postNarrowRoutePibRequest',
        'valid_from': p.validFrom || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        'duration': dureeSofia(p.durationMin || 1200),
        'traffic': 'V',
        'fl_lower': String(p.flLower ?? 0),
        'fl_upper': String(p.flUpper ?? 999),
        'width': String(p.widthNm || 15),
        'radiusAD': String(p.radiusAdNm || 30),
        'uuid': crypto.randomUUID(),
        'isFromSofia': 'true',
    });
    if (p.area) {
        b.set('lat', String(p.area.lat || ''));
        b.set('long', String(p.area.long || ''));
        b.set('radius', String(p.area.radiusNm || 30));
    } else {
        (p.route || []).forEach(c => b.append('route[]', c));
    }
    return b;
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (code, obj) => new Response(JSON.stringify(obj), { status: code, headers: { ...CORS, 'Content-Type': 'application/json' } });

// /notam passe par le gestionnaire du Worker lui-même : validation, zones des points libres (N5),
// dossiers par branche, repli tronçon par tronçon et contrôle d'origine restent ceux de la prod.
// /azba garde une version locale : celle du Worker s'appuie sur le cache Cloudflare (caches.default).
export async function relais(request) {
    const url = new URL(request.url);
    if (url.pathname === '/notam') return worker.fetch(request, {}, { waitUntil() {} });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method === 'GET' && url.pathname.startsWith('/azba')) {
        // Même contrat que la route /azba du Worker (sans son cache de 30 min).
        try {
            const pib = await sofiaPib(baseBody({ area: AZBA_ZONE, durationMin: AZBA_DUREE_MIN }));
            if (!pib?.listnotams) return json(502, { error: 'PIB sans listnotams' });
            return json(200, { fetchedAt: new Date().toISOString(), source: 'SOFIA', notams: filtrerAzba(pib) });
        } catch (e) {
            return json(502, { error: String(e.message || e).slice(0, 200) });
        }
    }
    return new Response(null, { status: 404 });
}

function demarrer() {
    const server = http.createServer(async (req, res) => {
        try {
            const corpsReq = await new Promise((ok) => { const d = []; req.on('data', c => d.push(c)); req.on('end', () => ok(Buffer.concat(d))); });
            const entetes = new Headers();
            for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') entetes.set(k, v);
            const request = new Request(`http://127.0.0.1:8787${req.url}`, {
                method: req.method, headers: entetes,
                body: ['GET', 'HEAD'].includes(req.method) ? undefined : corpsReq,
            });
            const r = await relais(request);
            res.writeHead(r.status, Object.fromEntries(r.headers));
            res.end(Buffer.from(await r.arrayBuffer()));
        } catch (e) {
            res.writeHead(502, { ...CORS, 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: String(e.message || e).slice(0, 200) }));
        }
    });
    server.listen(8787, '127.0.0.1', () => console.log('DEV-NOTAM-RELAY prêt sur http://127.0.0.1:8787/notam (gestionnaire du Worker, en local)'));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) demarrer();
