const CACHE = 'mt-shell-v531';
const FAMILLE_SHELL = CACHE.startsWith('mt-shell-vtest-') ? /^mt-shell-vtest-/ : /^mt-shell-v\d+$/;
const TILES_CACHE = 'mt-tiles-v1';
const PDF_CACHE = 'mt-pdf-v1';
const TILES_MAX = 1500;
const PDF_MAX = 400;
const NO_CACHE_HOSTS = [
    'aviationweather.gov',
    'api.open-meteo.com',
    'nominatim.openstreetmap.org',
    'workers.dev',
    'corsproxy.io',
    'rainviewer.com',
];
const TILE_HOSTS = [
    'tile.openstreetmap.org',
    'opentopomap.org',
    's3.amazonaws.com',
    'geopf.fr',
    'arcgisonline.com',
];
const PRECACHE = [
    './',
    'index.html',
    'notice-fr.html',
    'notice-en.html',
    'favicon.ico',
    'icon.svg',
    'icon-180.png',
    'manifest.webmanifest',
    'js/app.js',
    'js/core.js',
    'js/regional-map.js',
    'js/ui-module.js',
    'js/gps.js',
    'js/data-age.js',
    'js/notam.js',
    'js/anti-flash.js',
    'js/lib-loader.js',
    'css/style.css',
];
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE)
            .then((cache) => Promise.all(PRECACHE.map((u) => cache.add(u)
                .catch((e) => console.warn('SW precache manquant :', u, e && e.message)))))
            .then(() => self.skipWaiting()),
    );
});
async function trimCache(name, max) {
    try {
        const c = await caches.open(name);
        const keys = await c.keys();
        if (keys.length > max) await caches.delete(name);
    } catch {  }
}
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((k) => k !== CACHE && FAMILLE_SHELL.test(k))
                    .map((k) => caches.delete(k)),
            ))
            .then(() => Promise.all([trimCache(TILES_CACHE, TILES_MAX), trimCache(PDF_CACHE, PDF_MAX)]))
            .then(() => self.clients.claim()),
    );
});
function isWeatherData(url) {
    const host = url.hostname;
    return NO_CACHE_HOSTS.some((h) => host === h || host.endsWith('.' + h));
}
function isTile(url) {
    const host = url.hostname;
    return TILE_HOSTS.some((h) => host === h || host.endsWith('.' + h))
        || url.pathname.startsWith('/data/airspaces/cells/')
        || url.pathname.includes('/data/agglomerations/');
}
const isVacPdf = (url) =>
    url.origin === self.location.origin && url.pathname.toLowerCase().endsWith('.pdf');
const isVersioned = (url) => /[?&]v=\d/.test(url.search);
async function staleWhileRevalidate(request, cacheName = CACHE) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request);
    const network = fetch(request).then((response) => {
        if (response && (response.ok || response.status === 0 || response.type === 'opaque')) {
            cache.put(request, response.clone()).catch(() => {});
        }
        return response;
    }).catch(() => cached || Response.error());
    return cached || network;
}
async function cacheFirst(request) {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request, { ignoreSearch: false });
    if (cached) return cached;
    const response = await fetch(request);
    if (response && (response.ok || response.status === 0)) {
        cache.put(request, response.clone()).catch(() => {});
    }
    return response;
}
async function networkFirst(request, cacheName = CACHE) {
    const cache = await caches.open(cacheName);
    try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response && response.ok) {
            cache.put(request, response.clone()).catch(() => {});
        }
        return response;
    } catch {
        return (await cache.match(request))
            || (cacheName === CACHE ? (await cache.match('./')) : null)
            || Response.error();
    }
}
self.addEventListener('fetch', (event) => {
    const req = event.request;
    const url = new URL(req.url);
    if (isWeatherData(url)) {
        event.respondWith(fetch(req, { cache: 'no-cache' }).catch(() => Response.error()));
        return;
    }
    if (req.mode === 'navigate') {
        event.respondWith(networkFirst(req));
        return;
    }
    if (req.method !== 'GET') return;
    if (url.origin === self.location.origin && isVersioned(url)) {
        event.respondWith(cacheFirst(req));
        return;
    }
    if (isTile(url)) {
        event.respondWith(staleWhileRevalidate(req, TILES_CACHE));
        return;
    }
    if (isVacPdf(url)) {
        event.respondWith(networkFirst(req, PDF_CACHE));
        return;
    }
    event.respondWith(networkFirst(req));
});
