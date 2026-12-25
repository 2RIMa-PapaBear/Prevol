const CACHE = 'mt-shell-v811';
const FAMILLE_SHELL = CACHE.startsWith('mt-shell-vtest-') ? /^mt-shell-vtest-/ : /^mt-shell-v\d+$/;
const TILES_CACHE = 'mt-tiles-v1';
// Tuiles gardées par le bouton « Hors ligne » de la carte (js/carte-hors-ligne-ui.js), élaguées par la page.
const ROUTE_TILES_CACHE = 'mt-tiles-route-v1';
const PDF_CACHE = 'mt-pdf-v1';
// Données JSON lues en cours de route (data/…, hors cellules d'espaces) : cache à part, que l'activation d'une
// nouvelle version n'efface pas. Dans le cache de la coquille, elles manquaient hors ligne après chaque mise à
// jour, jusqu'à leur prochaine lecture en ligne (audit du 06/12/2026, P2-19).
const DATA_CACHE = 'mt-data-v1';
const DATA_MAX = 150;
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
    'icon-192.png',
    'icon-512.png',
    'icon-maskable.svg',
    'icon-maskable-512.png',
    'manifest.webmanifest',
    'data/transition-altitudes.json',
    'data/parcs-nationaux.json',
    'data/frontieres.json',
    'data/territoire-be-lu.json',
    'data/fir-limites.json',
    'data/survol-reglemente.json',
    'data/reserves-naturelles.json',
    'css/fonts.css?v=1.829',
    'css/style.css?v=1.829',
    'css/wind-compass-styles.css?v=1.829',
    'js/anti-flash.js?v=1.829',
    'js/app.js?v=1.829',
    'js/canal-test.js?v=1.829',
    'js/gps.js?v=1.829',
    'js/lib-loader.js?v=1.829',
    'js/route-initiale.js?v=1.829',
    'js/vers-https.js?v=1.829',
    'vendor/geomag.js?v=1.829',
    'vendor/lucide-reduit.js?v=1.829',
    'vendor/qrcode.min.js?v=1.829',
    'vendor/suncalc.min.js?v=1.829',
    'js/accueil-france.js',
    'js/accueil-guides.js',
    'js/accueil-verifs.js',
    'js/activites-symboles.js',
    'js/aeromodelisme.js',
    'js/agglomerations-ui.js',
    'js/agglomerations.js',
    'js/aircraft-database.js',
    'js/aircraft-fleet.js',
    'js/aircraft-poh.js',
    'js/airspace-freq.js',
    'js/airspace-profile.js',
    'js/airspaces.js',
    'js/alternates.js',
    'js/anti-flash.js',
    'js/app.js',
    'js/atc-info.js',
    'js/azba-source.js',
    'js/azba.js',
    'js/ballon.js',
    'js/bandeaux.js',
    'js/barbules.js',
    'js/briefing-nav.js',
    'js/canal-test.js',
    'js/carb-icing-chart.js',
    'js/carb-icing.js',
    'js/carte-hors-ligne-ui.js',
    'js/carte-regionale-outils.js',
    'js/cellules-renvois.js',
    'js/cellules-vides.js',
    'js/cloud-section.js',
    'js/cockpit-mode.js',
    'js/collapsible.js',
    'js/compteur-core.js',
    'js/compteur-page.js',
    'js/compteur-ui.js',
    'js/config.js',
    'js/confirm-modal.js',
    'js/core.js',
    'js/ctr.js',
    'js/data-age.js',
    'js/data-base.js',
    'js/db.js',
    'js/demenagement-page.js',
    'js/demenagement-ui.js',
    'js/demenagement.js',
    'js/density-altitude.js',
    'js/dossier-vol.js',
    'js/elevation-chart.js',
    'js/engine.js',
    'js/espaces-chargement.js',
    'js/espaces-decodage.js',
    'js/espaces-etiquettes.js',
    'js/etiquette.js',
    'js/fir-layer.js',
    'js/fir-limites.js',
    'js/fleet-ui.js',
    'js/flight-file.js',
    'js/flight-map-collect.js',
    'js/flight-map-pdf.js',
    'js/flight-mode.js',
    'js/flight-plan-io.js',
    'js/flight-planner-ui.js',
    'js/flight-planner.js',
    'js/flight-window.js',
    'js/freezing-level.js',
    'js/freq-sia.js',
    'js/frequencies-ui.js',
    'js/frontieres-ui.js',
    'js/frontieres.js',
    'js/fronts.js',
    'js/fuel-tanks.js',
    'js/geo.js',
    'js/go-nogo.js',
    'js/gps-vols.js',
    'js/gps.js',
    'js/grib.js',
    'js/guides-anim.js',
    'js/icarus.js',
    'js/icones-prevol.js',
    'js/idb.js',
    'js/ifr-triangles-ui.js',
    'js/ifr-triangles.js',
    'js/immat.js',
    'js/itineraires-altitudes.js',
    'js/itineraires-vfr.js',
    'js/jauge-altitude-carte.js',
    'js/json-compresse.js',
    'js/langue-site.js',
    'js/leg-altitudes.js',
    'js/legende-carte.js',
    'js/lib-loader.js',
    'js/magvar.js',
    'js/manche-a-air-ui.js',
    'js/manche-a-air.js',
    'js/map-declutter.js',
    'js/map-gestures.js',
    'js/map-placement.js',
    'js/map-registry.js',
    'js/map-route-panel.js',
    'js/map-vue-fiche.js',
    'js/marge-nuit.js',
    'js/metar-lecture-en.js',
    'js/metar-lecture-page.js',
    'js/metar-lecture.js',
    'js/metar.js',
    'js/meteo-terrain-core.js',
    'js/meteo-terrain-ui.js',
    'js/modules-lourds.js',
    'js/navlog-donnees.js',
    'js/navlog-impression.js',
    'js/navlog-pdf.js',
    'js/night-mode.js',
    'js/notam-hazards.js',
    'js/notam.js',
    'js/nuages-arome-ui.js',
    'js/nuages-arome.js',
    'js/nuages-formes.js',
    'js/nuit-aero.js',
    'js/oaci-radionav.js',
    'js/oaci-symbols.js',
    'js/obstacles-route-ui.js',
    'js/obstacles-route.js',
    'js/obstacles-symboles.js',
    'js/openaip.js',
    'js/panel-order.js',
    'js/parachutage.js',
    'js/parcs-nationaux-ui.js',
    'js/parcs-nationaux.js',
    'js/pdf-annexes.js',
    'js/pdf-commun.js',
    'js/pdf-graphiques.js',
    'js/pdf-saisie-ui.js',
    'js/pdf-saisie.js',
    'js/pdf-svg.js',
    'js/pdfjs-global.js',
    'js/permalink.js',
    'js/plan-de-vol-oaci.js',
    'js/planeur.js',
    'js/planificateur-outils.js',
    'js/pressure-trend.js',
    'js/radar-layer.js',
    'js/radio-points-layer.js',
    'js/radio-points.js',
    'js/rayon-local-ui.js',
    'js/rdp-etiquettes.js',
    'js/regional-map.js',
    'js/retrait-point.js',
    'js/rose-3d.js',
    'js/rose-vor.js',
    'js/route-elevation.js',
    'js/route-initiale.js',
    'js/route-outils.js',
    'js/route-persist.js',
    'js/route-pins.js',
    'js/route-weather.js',
    'js/route-zones-ui.js',
    'js/route-zones.js',
    'js/runway-notam.js',
    'js/runway-paint.js',
    'js/runway-surface.js',
    'js/runways-be.js',
    'js/runways-geo.js',
    'js/scene-3d-commun.js',
    'js/scene-coupe-3d.js',
    'js/scene-vent-3d.js',
    'js/selecteur-dep-dest.js',
    'js/sia-data.js',
    'js/sigmet.js',
    'js/sigwx-dossier.js',
    'js/sup-sia.js',
    'js/survol-layer.js',
    'js/survol-reglemente.js',
    'js/sync-core.js',
    'js/sync-ui.js',
    'js/sync-vols.js',
    'js/taf-chart-capture.js',
    'js/takeoff-performance.js',
    'js/takeoff-profile.js',
    'js/takeoff-ui.js',
    'js/temsi.js',
    'js/terrain-tiles.js',
    'js/terrains.js',
    'js/territoire-be-lu.js',
    'js/textes-langue.js',
    'js/tuiles-couloir.js',
    'js/ui-module.js',
    'js/vac-circuits.js',
    'js/vac-georef.js',
    'js/vac-viewer.js',
    'js/vent-mesure-ui.js',
    'js/vent-mesure.js',
    'js/vent-prevu-ui.js',
    'js/vent-prevu.js',
    'js/vers-https.js',
    'js/vfr-minima.js',
    'js/vols-militaires-bas.js',
    'js/voltige.js',
    'js/vue-3d-ui.js',
    'js/wake-lock.js',
    'js/watchdog.js',
    'js/wb-core.js',
    'js/wb-ui.js',
    'js/weather.js',
    'js/widgets.js',
    'js/wind-components.js',
    'js/wind-layer.js',
    'js/winds-aloft.js',
    'js/zone-altitudes.js',
    'js/zone-crosses.js',
    'vendor/geomag.js',
    'vendor/jspdf.umd.min.js',
    'vendor/leaflet-rotate.js',
    'vendor/leaflet.min.css',
    'vendor/leaflet.min.js',
    'vendor/lucide-reduit.js',
    'vendor/lucide.min.js',
    'vendor/pdfjs-4.10.38.min.js',
    'vendor/pdfjs-worker-4.10.38.min.js',
    'vendor/qrcode.min.js',
    'vendor/suncalc.min.js',
    'css/accueil.css',
    'css/chart.css',
    'css/fonts.css',
    'css/guides.css',
    'css/notice.css',
    'css/pages.css',
    'css/style.css',
    'css/wind-compass-styles.css',
    'fonts/Archivo-400-700-latin.woff2',
    'fonts/DMMono-400-latin.woff2',
    'fonts/DMMono-500-latin.woff2',
    'fonts/DMSans-300-700-latin.woff2',
    'fonts/PatrickHand-400-latin.woff2',
];
const EMPREINTES = {};
const controleActif = Object.keys(EMPREINTES).length > 0;
const VERSION_APPLI = (PRECACHE.find((u) => u.startsWith('js/app.js?v=')) || '').split('?v=')[1];
function cheminAppli(url) {
    const base = new URL('./', self.location.href);
    const u = new URL(url, base);
    return u.origin === base.origin && u.pathname.startsWith(base.pathname) ? u.pathname.slice(base.pathname.length) : null;
}
const estPageAppli = (chemin) => chemin === '' || chemin === 'index.html' || chemin === 'index';
async function memeVersion(url, response) {
    if (!controleActif) return true;
    const chemin = cheminAppli(url);
    if (estPageAppli(chemin)) return (await response.text()).match(/js\/app\.js\?v=([\w.]+)/)?.[1] === VERSION_APPLI;
    const attendue = EMPREINTES[chemin];
    if (!attendue) return true;
    const somme = new Uint8Array(await self.crypto.subtle.digest('SHA-256', await response.arrayBuffer()));
    return [...somme.slice(0, 8)].map((o) => o.toString(16).padStart(2, '0')).join('') === attendue;
}
async function garderSiMemeVersion(cache, request, copie) {
    if (!controleActif || await memeVersion(request.url, copie.clone())) await cache.put(request, copie);
}
// Revalidation auprès du serveur (cache: 'no-cache') : un fichier inchangé revient en 304 sans être
// retéléchargé, et un fichier modifié n'est jamais repris tel quel du cache HTTP du navigateur.
const ESSAIS_PRECACHE = 3;
async function precacher(cache, u) {
    for (let essai = 1; ; essai++) {
        try {
            const r = await fetch(new Request(u, { cache: 'no-cache' }));
            if (!r.ok) throw new Error('HTTP ' + r.status);
            if (controleActif && !(await memeVersion(u, r.clone()))) throw new Error('autre version');
            return await cache.put(u, r.redirected ? new Response(await r.blob(), { status: r.status, statusText: r.statusText, headers: r.headers }) : r);
        } catch (e) {
            if (essai >= ESSAIS_PRECACHE) throw new Error('SW precache manquant : ' + u + ' (' + (e && e.message) + ')');
            await new Promise((ok) => setTimeout(ok, 1000 * essai));
        }
    }
}
// Un fichier encore absent après ses essais fait échouer l'installation : le navigateur garde alors l'ancienne
// version, complète, avec son cache, et réessaie plus tard. Une version incomplète ne remplace jamais une complète.
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE)
            .then((cache) => Promise.all(PRECACHE.map((u) => precacher(cache, u))))
            .then(() => self.skipWaiting()),
    );
});
// La page demande si la coquille est complète en cache (le navigateur peut l'avoir élaguée faute de place).
// Les fichiers absents sont retéléchargés d'abord : un module chargé à la demande ne reviendrait pas seul.
async function etatHorsLigne() {
    const c = await caches.open(CACHE);
    const absents = [];
    for (const u of PRECACHE) if (!(await c.match(u))) absents.push(u);
    const resultats = await Promise.allSettled(absents.map((u) => precacher(c, u)));
    return resultats.filter((r) => r.status === 'rejected').length;
}
self.addEventListener('message', (event) => {
    if (!event.data || event.data.type !== 'etat-hors-ligne' || !event.ports || !event.ports[0]) return;
    event.waitUntil(etatHorsLigne()
        .then((manquants) => event.ports[0].postMessage({ manquants }))
        .catch(() => event.ports[0].postMessage({ manquants: -1 })));
});
async function trimCache(name, max) {
    try {
        const c = await caches.open(name);
        const keys = await c.keys();
        // Les clés sortent dans l'ordre d'entrée : seules les plus anciennes partent, pas tout le cache.
        await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => c.delete(k)));
    } catch {  }
}
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((k) => k !== CACHE && FAMILLE_SHELL.test(k))
                    .map((k) => caches.delete(k)),
            ))
            .then(() => Promise.all([trimCache(TILES_CACHE, TILES_MAX), trimCache(PDF_CACHE, PDF_MAX), trimCache(DATA_CACHE, DATA_MAX)]))
            .then(() => self.clients.claim()),
    );
});
function isWeatherData(url) {
    const host = url.hostname;
    return NO_CACHE_HOSTS.some((h) => host === h || host.endsWith('.' + h));
}
const estSynchro = (url) => /\/sync\/sync\.php$/.test(url.pathname);
function isTile(url) {
    const host = url.hostname;
    return TILE_HOSTS.some((h) => host === h || host.endsWith('.' + h))
        || url.pathname.startsWith('/data/airspaces/cells/')
        || url.pathname.includes('/data/agglomerations/');
}
const HOTE_DONNEES = 'data.prevol-vfr.fr';
const origineDonnees = (url) => url.origin === self.location.origin || (url.protocol === 'https:' && url.hostname === HOTE_DONNEES);
const isDonnees = (url) =>
    origineDonnees(url) && /\/data\/.+\.json(\.gz)?$/.test(url.pathname) && !isTile(url);
// Réseau d'abord ; hors ligne, la dernière copie gardée (même avec un autre ?t=), puis la copie du précache.
// La copie est rangée sous l'URL sans ?t= : une seule entrée par fichier, au lieu d'une par horodatage
// jusqu'à la prochaine activation (revue du 06/12/2026).
async function donneesReseauDabord(request) {
    const cache = await caches.open(DATA_CACHE);
    const u = new URL(request.url);
    const cle = u.origin + u.pathname;
    try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response && response.ok) cache.put(cle, response.clone()).catch(() => {});
        return response;
    } catch {
        return (await cache.match(cle))
            || (await cache.match(request, { ignoreSearch: true }))
            || (await (await caches.open(CACHE)).match(request, { ignoreSearch: true }))
            || Response.error();
    }
}
const isVacPdf = (url) =>
    origineDonnees(url) && url.pathname.toLowerCase().endsWith('.pdf');
// Prod : ?v=<n>.<n> ; canal test : ?v=test.<horodatage> (deploy-test.mjs). Même stratégie sur les deux canaux.
const isVersioned = (url) => /[?&]v=(\d|test\.)/.test(url.search);
// Le cache des tuiles n'était élagué qu'au changement de version : entre deux mises à jour il grossissait
// sans borne, et Chrome compte chaque tuile opaque pour plusieurs Mo de quota. Élagage toutes les 100 écritures.
const ELAGAGE_TOUTES = 100;
let _ecrituresTuiles = 0;
function noterEcritureTuile(cacheName) {
    if (cacheName !== TILES_CACHE || ++_ecrituresTuiles < ELAGAGE_TOUTES) return;
    _ecrituresTuiles = 0;
    trimCache(TILES_CACHE, TILES_MAX);
}
async function staleWhileRevalidate(request, cacheName = CACHE, secours = null) {
    const cache = await caches.open(cacheName);
    let cached = await cache.match(request);
    // Une tuile gardée par la carte (balise image) est opaque : la rendre à une requête CORS la ferait échouer.
    if (cached && cached.type === 'opaque' && request.mode === 'cors') cached = null;
    if (!cached && secours) {
        try { cached = await (await caches.open(secours)).match(request, { ignoreVary: true }); } catch {  }
    }
    const network = fetch(request).then((response) => {
        if (response && (response.ok || response.status === 0 || response.type === 'opaque')) {
            cache.put(request, response.clone()).then(() => noterEcritureTuile(cacheName), () => {});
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
        garderSiMemeVersion(cache, request, response.clone()).catch(() => {});
    }
    return response;
}
async function networkFirst(request, cacheName = CACHE) {
    const cache = await caches.open(cacheName);
    try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response && response.ok) {
            garderSiMemeVersion(cache, request, response.clone()).catch(() => {});
        }
        return response;
    } catch {
        // Pas de repli sur la page d'accueil ici : un module ou un JSON absent doit échouer, pas recevoir du HTML.
        return (await cache.match(request)) || Response.error();
    }
}
// Ouverture d'une page. Le réseau d'abord ; s'il ne répond pas en DELAI_PAGE_MS ou s'il échoue, la page part
// du cache, et tout ce qu'elle charge ensuite aussi (pagesSurCache) : mêler une page en cache à des modules
// venus du réseau donnerait deux versions de l'appli dans la même page.
const DELAI_PAGE_MS = 5000;
const pagesSurCache = new Set();
const pagesVerifiees = new Set();
function noterPage(pages, id) {
    if (!id) return;
    if (pages.size > 50) pages.clear();
    pages.add(id);
}
async function ouvrirPage(event) {
    const req = event.request;
    const cache = await caches.open(CACHE);
    const copie = (await cache.match(req)) || (await cache.match('./')) || null;
    let garder = true;
    const reseau = fetch(req, { cache: 'no-cache' }).then(async (response) => {
        if (!response || !response.ok) return response;
        const meme = !controleActif || await memeVersion(req.url, response.clone());
        if (garder && meme) {
            cache.put(req, response.clone()).catch(() => {});
            if (controleActif && estPageAppli(cheminAppli(req.url))) noterPage(pagesVerifiees, event.resultingClientId);
        }
        return response;
    });
    if (!copie) return reseau.catch(() => Response.error());
    let minuterie;
    const tropLent = new Promise((r) => { minuterie = setTimeout(r, DELAI_PAGE_MS, null); });
    const reponse = await Promise.race([reseau.catch(() => null), tropLent]);
    clearTimeout(minuterie);
    if (reponse) return reponse;
    garder = false;
    noterPage(pagesSurCache, event.resultingClientId);
    return copie;
}
self.addEventListener('fetch', (event) => {
    const req = event.request;
    const url = new URL(req.url);
    if (isWeatherData(url) || (req.method === 'GET' && estSynchro(url))) {
        event.respondWith(fetch(req, { cache: 'no-cache' }).catch(() => Response.error()));
        return;
    }
    if (req.mode === 'navigate') {
        event.respondWith(ouvrirPage(event));
        return;
    }
    if (req.method !== 'GET') return;
    if (url.origin === self.location.origin && isVersioned(url)) {
        event.respondWith(cacheFirst(req));
        return;
    }
    if (isTile(url)) {
        event.respondWith(staleWhileRevalidate(req, TILES_CACHE, ROUTE_TILES_CACHE));
        return;
    }
    if (isVacPdf(url)) {
        event.respondWith(networkFirst(req, PDF_CACHE));
        return;
    }
    if (isDonnees(url)) {
        event.respondWith(donneesReseauDabord(req));
        return;
    }
    const surCache = pagesSurCache.has(event.clientId)
        || (pagesVerifiees.has(event.clientId) && !!EMPREINTES[cheminAppli(req.url)]);
    event.respondWith(url.origin === self.location.origin && surCache
        ? cacheFirst(req)
        : networkFirst(req));
});
