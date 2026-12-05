import { test } from 'node:test';
import assert from 'node:assert/strict';

const worker = (await import('../worker/index.js')).default;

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
