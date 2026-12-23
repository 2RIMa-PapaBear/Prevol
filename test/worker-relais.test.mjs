import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accelererHorloge } from './aide-horloge.mjs';

accelererHorloge();

const { default: worker, typeImageAeroweb } = await import('../worker/index.js');

// Cache Cloudflare simulé : clé = URL de la requête.
function installer(amont) {
    const store = new Map(), appels = [];
    globalThis.caches = { default: {
        match: async (req) => store.get(req.url)?.clone() ?? undefined,
        put: async (req, res) => { store.set(req.url, res); },
    } };
    const fetchAvant = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => { appels.push(String(url)); return amont(String(url), init); };
    const ctx = { waitUntil: (p) => p };
    return { store, appels, ctx, restaurer: () => { globalThis.fetch = fetchAvant; delete globalThis.caches; } };
}
const relais = (cible, extra = '') => new Request(`https://relais.test/?url=${encodeURIComponent(cible)}${extra}`);
const METAR = 'https://aviationweather.gov/api/data/metar?ids=LFRN&format=raw';

test('relais GET : une redirection vers un hôte non autorisé n\'est jamais suivie (aucune requête émise vers lui)', async () => {
    const env = installer((url, init) => {
        if (url.startsWith('https://evil.example')) return new Response('secret', { status: 200 });
        // Comportement de fetch : « follow » suit la redirection de lui-même, « manual » la rend au relais.
        if (init.redirect === 'manual') return new Response(null, { status: 302, headers: { Location: 'https://evil.example/x' } });
        return globalThis.fetch('https://evil.example/x');
    });
    try {
        const res = await worker.fetch(relais(METAR), {}, env.ctx);
        assert.match(await res.text(), /^PROXY_ERROR/);
        assert.ok(!env.appels.some(u => u.startsWith('https://evil.example')), env.appels.join(' '));
    } finally { env.restaurer(); }
});

test('relais GET : une redirection vers un chemin autorisé du même service est suivie', async () => {
    const CIBLE2 = 'https://aviationweather.gov/api/data/taf?ids=LFRN';
    const env = installer((url, init) => {
        if (url === METAR) return init.redirect === 'manual'
            ? new Response(null, { status: 301, headers: { Location: CIBLE2 } })
            : new Response('TAF LFRN', { status: 200 });
        return new Response('TAF LFRN', { status: 200 });
    });
    try {
        const res = await worker.fetch(relais(METAR), {}, env.ctx);
        assert.equal(await res.text(), 'TAF LFRN');
    } finally { env.restaurer(); }
});

test('relais GET : la durée de cache demandée (ttl) fait partie de la clé, un ttl court ne reçoit pas une copie gardée 300 s', async () => {
    const env = installer(() => new Response('METAR LFRN', { status: 200 }));
    try {
        await worker.fetch(relais(METAR, '&ttl=300'), {}, env.ctx);
        await worker.fetch(relais(METAR, '&ttl=30'), {}, env.ctx);
        assert.equal(env.appels.length, 2);
        assert.equal(env.store.size, 2);
    } finally { env.restaurer(); }
});

test('relais SIGMET : le XML AEROWEB en ISO-8859-1 garde ses accents jusqu\'à l\'appli', async () => {
    // « Côte » encodé en ISO-8859-1 : ô = 0xF4.
    const xml = '<?xml version="1.0" encoding="ISO-8859-1"?><root><fir>C\u00f4te</fir></root>';
    const octets = Uint8Array.from(xml, c => c.charCodeAt(0));
    const env = installer((url) => {
        if (url.endsWith('/login.php')) return new Response('', { headers: { 'set-cookie': 'PHPSESSID=a; path=/' } });
        if (url.endsWith('/login_valid.php')) return new Response('ok');
        return new Response(octets, { headers: { 'content-type': 'text/xml; charset=ISO-8859-1' } });
    });
    try {
        const res = await worker.fetch(new Request('https://relais.test/sigmet?codes=LFRR'), { AEROWEB_USER: 'u', AEROWEB_PASS: 'p' }, env.ctx);
        // L'appli lit le corps selon le charset annoncé (comme fetch().text() du navigateur).
        const charset = (res.headers.get('content-type').match(/charset=([^;]+)/i) || [, 'utf-8'])[1];
        const texte = new TextDecoder(charset).decode(await res.arrayBuffer());
        assert.match(texte, /<fir>C\u00f4te<\/fir>/);
    } finally { env.restaurer(); }
});

const PNG = Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0]);
const PIB_VIDE = JSON.stringify({ 'status.message': JSON.stringify({ listnotams: { ADDep: { X: [{ id: 1 }] } } }) });
const PAGE_CONNEXION = '<html><body><form action="login_valid.php">Identifiant</form></body></html>';
const IMG_TEMSI = 'https://relais.test/temsi?img=sigwx/fr/france&date=20261206120000';

test('Audit 06/12, P1-1 [R119] : image TEMSI — session AEROWEB fermée, page de connexion écartée, reconnexion, image servie et gardée 30 min', async () => {
    let essais = 0;
    const env = installer((url) => {
        if (url.endsWith('/login.php')) return new Response('', { headers: { 'set-cookie': 'PHPSESSID=b; path=/' } });
        if (url.endsWith('/login_valid.php')) return new Response('ok');
        // Premier appel : AEROWEB a fermé la session et renvoie sa page de connexion en 200.
        return ++essais === 1
            ? new Response(PAGE_CONNEXION, { headers: { 'content-type': 'text/html' } })
            : new Response(PNG, { headers: { 'content-type': 'text/html' } });
    });
    try {
        const res = await worker.fetch(new Request(IMG_TEMSI), { AEROWEB_USER: 'u', AEROWEB_PASS: 'p' }, env.ctx);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('content-type'), 'image/png', 'type lu sur les octets, pas sur l’en-tête amont');
        assert.equal(essais, 2);
        const garde = [...env.store.values()].map(r => r.headers.get('content-type'));
        assert.ok(garde.every(ct => ct === 'image/png'), 'seule l’image est mise en cache : ' + garde.join(', '));
        assert.deepEqual([...env.store.values()].map(r => r.headers.get('cache-control')), ['public, max-age=1800']);
    } finally { env.restaurer(); }
});

test('Audit 06/12, P1-1 : image fronts — page HTML amont jamais rendue ni mise en cache, erreur JSON', async () => {
    const env = installer((url) => {
        if (url.endsWith('/login.php')) return new Response('', { headers: { 'set-cookie': 'PHPSESSID=c; path=/' } });
        if (url.endsWith('/login_valid.php')) return new Response('ok');
        return new Response(PAGE_CONNEXION, { headers: { 'content-type': 'image/png' } });
    });
    try {
        const res = await worker.fetch(new Request('https://relais.test/fronts?img=front/europeouest&date=20261206120000'),
            { AEROWEB_USER: 'u', AEROWEB_PASS: 'p' }, env.ctx);
        assert.equal(res.status, 502);
        assert.match(res.headers.get('content-type'), /application\/json/);
        assert.doesNotMatch(await res.text(), /<form/);
        assert.equal([...env.store.keys()].filter(k => /affiche_image/.test(k)).length, 0);
    } finally { env.restaurer(); }
});

test('Audit 06/12, P1-1 : typeImageAeroweb reconnaît PNG, GIF, JPEG et WebP, rien d’autre', () => {
    assert.equal(typeImageAeroweb(PNG.buffer), 'image/png');
    assert.equal(typeImageAeroweb(new TextEncoder().encode('GIF89a......')), 'image/gif');
    assert.equal(typeImageAeroweb(Uint8Array.from([0xFF, 0xD8, 0xFF, 0xE0])), 'image/jpeg');
    assert.equal(typeImageAeroweb(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp');
    assert.equal(typeImageAeroweb(new TextEncoder().encode(PAGE_CONNEXION)), null);
    assert.equal(typeImageAeroweb(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
    assert.equal(typeImageAeroweb(new ArrayBuffer(0)), null);
});

test('Audit 06/12, P2-1 : chaque appel amont du worker a un délai d\'attente', async () => {
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(new URL('../worker/index.js', import.meta.url), 'utf8');
    const sansSignal = [];
    for (const m of src.matchAll(/(?<!async )\bfetch\(/g)) {
        let prof = 0, i = m.index + 5;
        for (; i < src.length; i++) {
            if (src[i] === '(') prof++;
            else if (src[i] === ')' && --prof === 0) break;
        }
        const appel = src.slice(m.index, i + 1);
        if (!/signal\s*[:,}]/.test(appel)) sansSignal.push(appel.split('\n')[0]);
    }
    assert.deepEqual(sansSignal, []);
});

test('Audit 06/12, P2-1 [R134] : délais d’attente du relais, 10 s AEROWEB, 15 s SOFIA, 40 s dossier AZBA', async () => {
    const delaiAvant = AbortSignal.timeout;
    AbortSignal.timeout = (delaiMs) => Object.assign(new AbortController().signal, { delaiMs });
    let lus = [];
    const env = installer((url, init) => {
        if (url.endsWith('/login.php')) return new Response('', { headers: { 'set-cookie': 'PHPSESSID=d; path=/' } });
        if (url.endsWith('/login_valid.php')) return new Response('ok');
        lus.push(init.signal.delaiMs);
        return new Response(url.includes('/affiche_image.php') ? PNG : PIB_VIDE);
    });
    const delais = async (url, init) => {
        lus = [];
        const res = await worker.fetch(new Request(url, init), { AEROWEB_USER: 'u', AEROWEB_PASS: 'p' }, env.ctx);
        assert.equal(res.status, 200, url);
        return lus;
    };
    try {
        assert.deepEqual(await delais(IMG_TEMSI), [10000]);
        assert.deepEqual(await delais('https://relais.test/notam', { method: 'POST', body: JSON.stringify({ route: ['LFRV', 'LFRS'] }) }), [15000, 15000], 'formulaire, puis dossier');
        assert.deepEqual(await delais('https://relais.test/azba'), [15000, 40000], 'formulaire, puis dossier');
    } finally { AbortSignal.timeout = delaiAvant; env.restaurer(); }
});

test('Audit 06/12, P2-2 : une demande NOTAM ne dépasse pas le budget de requêtes SOFIA', async () => {
    const { SOFIA_PIB_MAX } = await import('../worker/index.js');
    const codes = Array.from({ length: 25 }, (_, i) => 'LF' + String.fromCharCode(65 + (i % 26)) + String.fromCharCode(65 + Math.floor(i / 26)));
    let posts = 0;
    const env = installer(async (url, init) => {
        if (/notamform/.test(url)) return new Response('', { headers: { 'Set-Cookie': 'S=1; Path=/' } });
        posts++;
        const corps = String(init.body || '');
        // Le dossier de route entier échoue : le relais passe aux tronçons, puis aux zones et aux branches.
        if ((corps.match(/route%5B%5D/g) || []).length > 2) return new Response('err', { status: 500 });
        return new Response(PIB_VIDE, { status: 200 });
    });
    try {
        const legs = codes.slice(0, -1).map((c, i) => [c, codes[i + 1]]);
        const zones = Array.from({ length: 12 }, () => ({ lat: '4800N', long: '00200E', radiusNm: 10 }));
        const req = new Request('https://relais.test/notam', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ route: codes, legs, zones }),
        });
        const r = await worker.fetch(req, {}, env.ctx);
        assert.ok(posts <= SOFIA_PIB_MAX, `${posts} requêtes PIB`);
        assert.ok(env.appels.length < 50, `${env.appels.length} sous-requêtes`);
        if (r.status === 200) assert.equal((await r.json()).budgetSofiaAtteint, true);
    } finally { env.restaurer(); }
});

test('Audit 06/12, P2-5 : recherche de lieux gardée 24 h et soumise à la limite de débit', async () => {
    const { ttlRelais, TTL_LIEU_SEC } = await import('../worker/index.js');
    const lieu = 'https://nominatim.openstreetmap.org/search?q=Vannes&format=json';
    assert.equal(ttlRelais(new URL(lieu), '30'), TTL_LIEU_SEC);
    assert.equal(ttlRelais(new URL(METAR), '30'), 30);
    const env = installer(async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    try {
        const refuse = { LIMITEUR_METEO: { limit: async () => ({ success: false }) } };
        const r = await worker.fetch(relais(lieu), refuse, env.ctx);
        assert.equal(r.status, 429);
        assert.equal(env.appels.length, 0);
        const ok = { LIMITEUR_METEO: { limit: async () => ({ success: true }) } };
        assert.equal((await worker.fetch(relais(lieu), ok, env.ctx)).status, 200);
        assert.equal(env.appels.length, 1);
    } finally { env.restaurer(); }
});

const depuis = (cible, ip) => new Request(relais(cible).url, { headers: { 'cf-connecting-ip': ip } });

test('Audit 23/12, A-05 : météo et cartes du SIA limitées par réseau hors cache, une copie en cache reste servie', async () => {
    const env = installer(async () => new Response('METAR LFRN', { status: 200 }));
    const cles = [];
    const limite = { LIMITEUR_RELAIS: { limit: async ({ key }) => ({ success: cles.push(key) <= 1 }) } };
    try {
        assert.equal((await worker.fetch(depuis(METAR, '2001:db8:0:1::1'), limite, env.ctx)).status, 200);
        const copie = await worker.fetch(depuis(METAR, '2001:db8:0:1::2'), limite, env.ctx);
        assert.equal(copie.headers.get('X-Cache'), 'HIT');
        assert.equal(cles.length, 1, 'une réponse en cache ne compte pas');
        const carte = 'https://www.sia.aviation-civile.gouv.fr/media/dvd/eAIP_24_DEC_2026/FRANCE/AIRAC-2026-12-24/html/eAIP/Cartes/LFRN/AD_2_LFRN_ADC_01.pdf';
        for (const cible of [METAR.replace('LFRN', 'LFRV'), carte]) {
            const refus = await worker.fetch(depuis(cible, '2001:db8:0:1:ffff::3'), limite, env.ctx);
            assert.equal(refus.status, 429, cible);
            assert.match(await refus.text(), /^PROXY_ERROR/);
        }
        assert.equal(env.appels.length, 1);
        assert.equal(new Set(cles).size, 1, 'une seule clé par réseau : ' + cles.join(' '));
    } finally { env.restaurer(); }
});

test('Audit 23/12, A-05 : un paramètre inconnu, un port ou un identifiant dans l’adresse ne contournent pas le cache', async () => {
    const env = installer(async () => new Response('METAR LFRN', { status: 200 }));
    try {
        const variantes = [METAR, METAR + '&_t=1', METAR + '&x=2', METAR + '&ids=LFRV', METAR + '#3',
            METAR.replace('https://', 'https://a:b@'), METAR.replace('.gov/', '.gov:8443/'), 'https://aviationweather.gov/api/data/metar?format=raw&ids=LFRN'];
        for (const v of variantes) assert.equal((await worker.fetch(relais(v), {}, env.ctx)).status, 200, v);
        assert.deepEqual(env.appels, [METAR]);
    } finally { env.restaurer(); }
});

test('Audit 23/12, A-05 : les adresses demandées par l’appli arrivent telles quelles à la source', async () => {
    const env = installer(async () => new Response('[]', { status: 200 }));
    const adresses = [
        'https://aviationweather.gov/api/data/metar?ids=LFRN,LFRV&format=json',
        'https://aviationweather.gov/api/data/metar?ids=LFBZ%2CLFBH&format=json',
        'https://aviationweather.gov/api/data/metar?bbox=46.1,-4.25,49,0&format=json',
        'https://aviationweather.gov/api/data/metar?ids=LFRN&hours=4&format=json',
        'https://aviationweather.gov/api/data/stationinfo?bbox=46.1,-4.25,49,0&format=json',
        'https://aviationweather.gov/api/data/isigmet?format=json',
        'https://nominatim.openstreetmap.org/search?q=Saint-Brieuc%20ville&format=json&limit=1&featureType=settlement',
    ];
    try {
        for (const a of adresses) await worker.fetch(relais(a), {}, env.ctx);
        assert.deepEqual(env.appels, adresses);
    } finally { env.restaurer(); }
});

test('Audit 23/12, A-05 : les autres limites du relais comptent aussi par réseau', async () => {
    const env = installer(async () => new Response('{}', { status: 200 }));
    const cles = [];
    const refuse = { limit: async ({ key }) => { cles.push(key); return { success: false }; } };
    const limites = { LIMITEUR_METEO: refuse, LIMITEUR_NOTAM: refuse };
    try {
        for (const [chemin, method] of [['/azba', 'GET'], ['/notam', 'POST'], ['/?url=' + encodeURIComponent('https://nominatim.openstreetmap.org/search?q=Vannes'), 'GET']]) {
            cles.length = 0;
            for (const ip of ['2001:db8:0:1::1', '2001:DB8::1:aaaa:0:0:2']) {
                const r = await worker.fetch(new Request('https://relais.test' + chemin, { method, headers: { 'cf-connecting-ip': ip } }), limites, env.ctx);
                assert.equal(r.status, 429, chemin);
            }
            assert.equal(new Set(cles).size, 1, chemin + ' : ' + cles.join(' '));
        }
        assert.equal(env.appels.length, 0);
    } finally { env.restaurer(); }
});

test('Audit 23/12, C-14 : les fiches openAIP ont leur propre compte, elles ne bloquent plus les SIGMET', async () => {
    const env = installer(async () => new Response('{"items":[]}', { status: 200 }));
    const comptes = new Map();
    const limite = { limit: async ({ key }) => { comptes.set(key, (comptes.get(key) ?? 0) + 1); return { success: comptes.get(key) <= 60 }; } };
    const demander = async (chemin) => (await worker.fetch(new Request('https://relais.test' + chemin, { headers: { 'cf-connecting-ip': '192.0.2.7' } }),
        { LIMITEUR_METEO: limite, OPENAIP_API_KEY: 'cle-fictive' }, env.ctx)).status;
    try {
        const fiches = [];
        for (let i = 0; i < 70; i++) fiches.push(await demander(`/openaip/airports?search=EG${i}`));
        assert.deepEqual([200, 429].map(s => fiches.filter(f => f === s).length), [60, 10]);
        for (const chemin of ['/sigmet?codes=LFRR', '/temsi']) assert.notEqual(await demander(chemin), 429, chemin);
        assert.deepEqual([...comptes.values()], [70, 2]);
    } finally { env.restaurer(); }
});

test('Audit 23/12, A-05 : chaque limite du relais est déclarée, celle de la météo laisse passer une session chargée sans dépasser ce que la source accepte', () => {
    const { ratelimits } = JSON.parse(readFileSync(new URL('../worker/wrangler.jsonc', import.meta.url), 'utf8'));
    const code = readFileSync(new URL('../worker/index.js', import.meta.url), 'utf8');
    const utilisees = [...new Set(code.match(/LIMITEUR_[A-Z]+/g))].sort();
    assert.deepEqual(ratelimits.map(r => r.name).sort(), utilisees);
    assert.equal(new Set(ratelimits.map(r => r.namespace_id)).size, ratelimits.length);
    const { limit, period } = ratelimits.find(r => r.name === 'LIMITEUR_RELAIS').simple;
    const APPELS_SESSION_CHARGEE = 71, LIMITE_AVIATIONWEATHER = 100;
    assert.equal(period, 60);
    assert.ok(limit > APPELS_SESSION_CHARGEE && limit <= LIMITE_AVIATIONWEATHER, `${limit} par minute`);
});

test('relais NOTAM : une panne passagère de SOFIA (HTTP 500) est réessayée avant d’abandonner', async () => {
    const { avecRelancesSofia, ATTENTES_RELANCE_SOFIA_MS } = await import('../worker/index.js');
    let n = 0;
    const r = await avecRelancesSofia(async () => (++n < 3 ? { status: 500, pib: null } : { status: 200, pib: { listnotams: {} } }));
    assert.equal(n, 3);
    assert.deepEqual(r.pib, { listnotams: {} });

    n = 0;
    const echec = await avecRelancesSofia(async () => { n++; return { status: 503, pib: null }; });
    assert.equal(n, ATTENTES_RELANCE_SOFIA_MS.length + 1);
    assert.equal(echec.status, 503);

    n = 0;
    await avecRelancesSofia(async () => { n++; return { status: 400, pib: null }; });
    assert.equal(n, 1, 'une erreur de la demande (4xx) n’est pas réessayée');

    n = 0;
    await avecRelancesSofia(async () => { n++; return { status: 200, pib: { listnotams: {} } }; });
    assert.equal(n, 1);
});

test('relais NOTAM : limite du jour de SOFIA atteinte (PIB 9999) → erreur dédiée, sans relance ni dossiers par tronçon', async () => {
    const { ERREUR_QUOTA_SOFIA, estQuotaSofia } = await import('../worker/index.js');
    const page = '<html><body><table><tr><td>Status</td><td>400</td></tr><tr><td>Message</td><td>Le num\u00e9ro de s\u00e9quence du PIB 9999 a \u00e9t\u00e9 d\u00e9pass\u00e9 pour ce jour. Veuillez contacter le service d&apos;assistance d&apos;EAD</td></tr></table></body></html>';
    assert.equal(estQuotaSofia(400, page), true);
    assert.equal(estQuotaSofia(500, page), false);
    assert.equal(estQuotaSofia(400, '<html>Bad Request</html>'), false);
    let posts = 0;
    const env = installer(async (url) => {
        if (/notamform/.test(url)) return new Response('', { headers: { 'Set-Cookie': 'S=1; Path=/' } });
        posts++;
        return new Response(page, { status: 400, headers: { 'Content-Type': 'text/html;charset=utf-8' } });
    });
    try {
        const req = new Request('https://relais.test/notam', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ route: ['LFRV', 'LFRQ', 'LFRB'] }),
        });
        const r = await worker.fetch(req, {}, env.ctx);
        assert.equal(r.status, 502);
        assert.equal((await r.json()).error, ERREUR_QUOTA_SOFIA);
        assert.equal(posts, 1, 'chaque relance consommerait un numéro de dossier');
    } finally { env.restaurer(); }
});

test('relais NOTAM : vol direct, SOFIA en échec deux fois puis rétabli → dossier servi', async () => {
    let posts = 0;
    const pib = JSON.stringify({ 'status.message': JSON.stringify({ listnotams: { ADDep: { X: [{ id: 1 }] } } }) });
    const env = installer(async (url) => {
        if (/notamform/.test(url)) return new Response('', { headers: { 'Set-Cookie': 'S=1; Path=/' } });
        posts++;
        return posts <= 2 ? new Response('err', { status: 500 }) : new Response(pib, { status: 200 });
    });
    try {
        const req = new Request('https://relais.test/notam', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ route: ['LFRV', 'LFRC'] }),
        });
        const r = await worker.fetch(req, {}, env.ctx);
        assert.equal(r.status, 200);
        assert.equal(posts, 3);
    } finally { env.restaurer(); }
});

const { fetchEnDouble, RELANCE_AMONT_MS } = await import('../worker/index.js');
const attendre = (ms) => new Promise(r => setTimeout(r, ms));
// Amont simulé : chaque appel répond après le délai donné (null : jamais), ou échoue ; il s'arrête si on l'annule.
function amontLent(delais, statuts = []) {
    const appels = [];
    const appeler = (url, init) => new Promise((ok, ko) => {
        const n = appels.length, d = delais[n];
        const appel = { n, annule: false };
        appels.push(appel);
        init.signal?.addEventListener('abort', () => { appel.annule = true; ko(init.signal.reason); });
        if (d === 'erreur') ko(new TypeError('réseau'));
        else if (d != null) setTimeout(() => ok(new Response(`réponse ${n + 1}`, { status: statuts[n] ?? 200 })), d);
    });
    return { appels, appeler };
}

test('relais météo : sans réponse d\'aviationweather au bout de 0,8 s, une deuxième demande part et la première réponse arrivée est servie', async () => {
    const a = amontLent([null, 100]);
    const r = await fetchEnDouble(METAR, {}, { appeler: a.appeler });
    assert.equal(RELANCE_AMONT_MS, 800);
    assert.equal(await r.text(), 'réponse 2');
    assert.equal(a.appels.length, 2);
    assert.equal(a.appels[0].annule, true, 'la demande bloquée est annulée');
});

test('relais météo : réponse rapide, une seule demande', async () => {
    const a = amontLent([300, 100]);
    const r = await fetchEnDouble(METAR, {}, { appeler: a.appeler });
    assert.equal(await r.text(), 'réponse 1');
    await attendre(2000);
    assert.equal(a.appels.length, 1);
});

test('relais météo : la première demande, lente, répond avant la seconde : elle est servie et la seconde annulée', async () => {
    const a = amontLent([1000, 3000]);
    const r = await fetchEnDouble(METAR, {}, { appeler: a.appeler });
    assert.equal(await r.text(), 'réponse 1');
    assert.equal(a.appels[1].annule, true);
});

test('relais météo : échec réseau immédiat, la deuxième demande part sans attendre ; deux échecs, l\'erreur remonte', async () => {
    const a = amontLent(['erreur', 50]);
    assert.equal(await (await fetchEnDouble(METAR, {}, { appeler: a.appeler, delaiMs: 60000 })).text(), 'réponse 2');
    const b = amontLent(['erreur', 'erreur']);
    await assert.rejects(fetchEnDouble(METAR, {}, { appeler: b.appeler }), /réseau/);
    assert.equal(b.appels.length, 2);
});

test('relais météo : le délai global annule les deux demandes', async () => {
    const a = amontLent([null, null]);
    const global = new AbortController();
    const p = fetchEnDouble(METAR, { signal: global.signal }, { appeler: a.appeler });
    await attendre(1000);
    global.abort(new DOMException('trop long', 'TimeoutError'));
    await assert.rejects(p, (e) => e.name === 'TimeoutError');
    assert.ok(a.appels.every(x => x.annule));
});

test('relais GET : la deuxième demande ne vaut que pour aviationweather, pas pour la recherche de lieux', async () => {
    let n = 0;
    const env = installer(() => (n++ === 0 ? new Promise(ok => setTimeout(() => ok(new Response('[]')), 1500)) : new Response('[]')));
    try {
        await worker.fetch(relais('https://nominatim.openstreetmap.org/search?q=Vannes&format=json'), {}, env.ctx);
        assert.equal(env.appels.length, 1);
        n = 0;
        await worker.fetch(relais(METAR), {}, env.ctx);
        assert.equal(env.appels.length, 3);
    } finally { env.restaurer(); }
});

test('relais météo : une erreur 502 arrivée la première n\'est pas servie si l\'autre demande aboutit', async () => {
    const a = amontLent([2000, 100], [200, 502]);
    const r = await fetchEnDouble(METAR, {}, { appeler: a.appeler });
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'réponse 1');
    assert.equal(a.appels.length, 2);
});

test('relais météo : une erreur 502 rapide fait partir la deuxième demande aussitôt', async () => {
    const a = amontLent([50, 100], [502, 200]);
    const r = await fetchEnDouble(METAR, {}, { appeler: a.appeler, delaiMs: 60000 });
    assert.equal(await r.text(), 'réponse 2');
});

test('relais météo : deux erreurs, ou une erreur 502 puis un échec réseau : la réponse en erreur est rendue, sans troisième demande', async () => {
    const a = amontLent([50, 50], [502, 503]);
    assert.equal((await fetchEnDouble(METAR, {}, { appeler: a.appeler })).status, 502);
    assert.equal(a.appels.length, 2);
    const b = amontLent([50, 'erreur'], [502]);
    assert.equal((await fetchEnDouble(METAR, {}, { appeler: b.appeler })).status, 502);
});

test('relais météo : une réponse 429 ou 404 est servie telle quelle, sans deuxième demande', async () => {
    for (const statut of [429, 404]) {
        const a = amontLent([50, 50], [statut, 200]);
        assert.equal((await fetchEnDouble(METAR, {}, { appeler: a.appeler })).status, statut);
        assert.equal(a.appels.length, 1);
    }
});

test('Relais METAR [R159] : message de plus de 45 min, une seconde demande part et le plus récent est servi', async () => {
    const groupe = (min) => { const d = new Date(Date.now() - min * 60000); return [d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()].map(v => String(v).padStart(2, '0')).join('') + 'Z'; };
    const raw = (min) => `METAR LFRN ${groupe(min)} AUTO 31006KT 9999`;
    const json = (min) => JSON.stringify([{ icaoId: 'LFRN', obsTime: Math.floor(Date.now() / 1000) - min * 60 }]);
    const JSON_URL = METAR.replace('format=raw', 'format=json');
    const cas = async (cible, reponses) => {
        let n = 0;
        const env = installer(() => { const r = reponses[Math.min(n++, reponses.length - 1)]; if (r instanceof Error) throw r; return new Response(r); });
        try {
            const res = await worker.fetch(relais(cible), {}, env.ctx);
            return { corps: await res.text(), appels: env.appels.length, cache: [...env.store.values()][0]?.headers.get('Cache-Control') ?? null };
        } finally { env.restaurer(); }
    };
    for (const [url, m] of [[METAR, raw], [JSON_URL, json]]) {
        const vieux = m(66), neuf = m(6), perime = m(300);
        assert.deepEqual(await cas(url, [vieux, neuf]), { corps: neuf, appels: 2, cache: 'public, max-age=180' });
        assert.deepEqual(await cas(url, [neuf]), { corps: neuf, appels: 1, cache: 'public, max-age=180' });
        assert.equal((await cas(url, [m(43), neuf])).appels, 1);
        assert.equal((await cas(url, [m(47), neuf])).appels, 2);
        assert.deepEqual(await cas(url, [vieux, perime]), { corps: vieux, appels: 2, cache: 'public, max-age=60' }, 'jamais le plus ancien');
        assert.deepEqual(await cas(url, [vieux, new TypeError('réseau')]), { corps: vieux, appels: 2, cache: 'public, max-age=60' });
        assert.deepEqual(await cas(url, [perime]), { corps: perime, appels: 2, cache: null }, 'plus de 2 h : jamais en cache');
    }
});

test('relais fronts : AEROWEB en panne, la dernière analyse du DWD est servie, puis son image', async () => {
    const d = new Date(Date.now() - 3 * 3600e3).toISOString().replace(/\D/g, '').slice(0, 10) + '00';
    const env = installer((url) => {
        if (url.startsWith('https://aviation.meteo.fr')) return new Response('refus', { status: 403 });
        if (url.endsWith('.png')) return new Response(PNG);
        return new Response(`<a href="Z__C_EDZW_LATEST_tka01%2Cana_bwkman_dwdna_O_000000_000000_${d}_WV12SW.png_LATEST_WV12SW.png">`);
    });
    const secrets = { AEROWEB_USER: 'u', AEROWEB_PASS: 'p' };
    const { TYPE_FRONTS_DWD } = await import('../worker/index.js');
    const demande = (q = '') => worker.fetch(new Request('https://relais.test/fronts' + q), secrets, env.ctx);
    try {
        const liste = await (await demande()).json();
        assert.equal(liste.source, 'DWD');
        assert.equal(liste.layers[0].type, TYPE_FRONTS_DWD);
        const avant = env.appels.length;
        await demande();
        assert.equal(env.appels.length, avant, 'secours gardé 5 min : AEROWEB pas resollicité à chaque pilote');
        const img = await demande(`?img=${encodeURIComponent(TYPE_FRONTS_DWD)}&date=${liste.layers[0].echeances[0].utc}`);
        assert.equal(img.status, 200);
        assert.equal(img.headers.get('content-type'), 'image/png');
        assert.equal((await demande(`?img=${encodeURIComponent(TYPE_FRONTS_DWD)}&date=../x`)).status, 400);
    } finally { env.restaurer(); }
});
