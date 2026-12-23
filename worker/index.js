const HOSTS_AUTORISES = new Set([
    'aviationweather.gov',
    'nominatim.openstreetmap.org',
]);
const SIA_CARTE_PDF = /^\/media\/dvd\/eAIP_[A-Z0-9_]+\/FRANCE\/AIRAC-\d{4}-\d{2}-\d{2}\/html\/eAIP\/Cartes\/[A-Z0-9]{4}\/AD_2_[A-Z0-9]{4}_[A-Z0-9_]+\.pdf$/;

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'X-Content-Type-Options': 'nosniff',
};
import { mergePibChunks, ajouterZonesPib } from './fusion-pib.mjs';
import { ventMesure } from './vent-mesure.mjs';
import { nuagesArome } from './nuages-arome.mjs';
import { filtrerAzba, AZBA_ZONE, AZBA_DUREE_MIN, AZBA_CACHE_SEC } from './azba-filtre.mjs';
import { reseauClient } from '../serveur/reseau.mjs';

const TTL_PDF_SEC = 7 * 86400;
const ROUTES_A_COMPTE = /^\/(notam|temsi|fronts|sigmet|azba|vent|nuages|openaip\/airports)$/;
const ROUTES_LIMITEES = /^\/(temsi|fronts|sigmet|azba|vent|nuages|openaip\/airports)$/;
const TTL_MAX_METEO_SEC = 300;
const TTL_MAX_STATIONS_SEC = 3600;
// Recherche de lieux Nominatim : un nom de lieu ne change pas d'un jour à l'autre, et la charte d'usage de
// Nominatim demande de garder les réponses en cache (audit du 06/12/2026, P2-5).
export const TTL_LIEU_SEC = 86400;
export function ttlRelais(cible, ttlParam) {
    if (cible.hostname === 'nominatim.openstreetmap.org') return TTL_LIEU_SEC;
    const max = /\/stationinfo$/.test(cible.pathname) ? TTL_MAX_STATIONS_SEC : TTL_MAX_METEO_SEC;
    return Math.min(max, Math.max(30, parseInt(ttlParam || '180', 10) || 180));
}
// Le relais ne sert que les chemins dont l'appli a besoin : l'API de données d'AviationWeather, la recherche
// Nominatim et les cartes PDF du SIA. Tout autre chemin de ces hôtes est refusé.
export function cibleAutorisee(cible) {
    if (!cible || cible.protocol !== 'https:') return null;
    const h = cible.hostname, p = cible.pathname;
    if (h === 'www.sia.aviation-civile.gouv.fr') return SIA_CARTE_PDF.test(p) ? 'sia' : null;
    if (h === 'aviationweather.gov' || h.endsWith('.aviationweather.gov')) return /^\/api\/data\/[a-z]+$/.test(p) ? 'meteo' : null;
    if (h === 'nominatim.openstreetmap.org') return /^\/(search|reverse)$/.test(p) ? 'lieu' : null;
    return null;
}
const PARAMS_RELAIS = {
    meteo: ['ids', 'bbox', 'hours', 'format'],
    lieu: ['q', 'format', 'limit', 'featureType'],
    sia: [],
};
function cibleNettoyee(cible, genre) {
    const recus = cible.search.slice(1).split('&');
    const gardes = PARAMS_RELAIS[genre].map(nom => recus.find(p => p.startsWith(nom + '='))).filter(Boolean);
    return new URL(`https://${cible.hostname}${cible.pathname}${gardes.length ? '?' + gardes.join('&') : ''}`);
}
const reseauDemandeur = (request) => reseauClient(request.headers.get('cf-connecting-ip'));
// Une réponse METAR dont le plus récent message a plus de 2 h vient d'une copie périmée chez AviationWeather
// (vu le 21/12/2026 : liste de 20 h 30 UTC servie à 22 h 36) : le relais la transmet sans la garder en cache.
export const METAR_PERIME_MS = 2 * 3600e3;
export const METAR_A_REVERIFIER_MS = 45 * 60e3;
export const ATTENTE_METAR_MS = 700;
const TTL_METAR_ANCIEN_SEC = 60;
export function obsMetarRecente(cible, corps, maintenant = Date.now()) {
    if (!/\/api\/data\/metar$/.test(cible.pathname)) return null;
    let heures;
    if (cible.searchParams.get('format') === 'json') {
        let liste;
        try { liste = JSON.parse(corps); } catch { return null; }
        if (!Array.isArray(liste)) return null;
        heures = liste.map(m => Number(m?.obsTime) * 1000);
    } else {
        const d = new Date(maintenant);
        heures = [...String(corps).matchAll(/\b[A-Z][A-Z0-9]{3} (\d{2})(\d{2})(\d{2})Z\b/g)].map(([, j, h, mn]) =>
            Math.max(...[0, -1].map(k => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, +j, +h, +mn)).filter(t => t <= maintenant + 3600e3)));
    }
    heures = heures.filter(t => Number.isFinite(t) && t > 0);
    return heures.length ? Math.max(...heures) : null;
}
export function metarPerime(cible, corps, maintenant = Date.now()) {
    const recent = obsMetarRecente(cible, corps, maintenant);
    return recent != null && maintenant - recent > METAR_PERIME_MS;
}
export function metarAReverifier(cible, corps, maintenant = Date.now()) {
    const recent = obsMetarRecente(cible, corps, maintenant);
    return recent != null && maintenant - recent > METAR_A_REVERIFIER_MS;
}
export async function metarLePlusRecent(cible, corps, redemander, attenteMs = ATTENTE_METAR_MS) {
    if (!metarAReverifier(cible, corps)) return corps;
    try {
        await new Promise(r => setTimeout(r, attenteMs));
        const second = await redemander();
        return (obsMetarRecente(cible, second) ?? 0) > obsMetarRecente(cible, corps) ? second : corps;
    } catch { return corps; }
}
export function hoteFinalAutorise(h) {
    return HOSTS_AUTORISES.has(h) || h.endsWith('.aviationweather.gov') || h === 'www.sia.aviation-civile.gouv.fr';
}
export function origineAutorisee(request) {
    const o = request.headers.get('origin');
    if (!o) return true;
    let u; try { u = new URL(o); } catch { return false; }
    if (u.protocol === 'https:' && u.host === 'papabear56.pages-perso.free.fr') return true;
    if (u.protocol === 'http:' && u.host === 'papabear56.free.fr') return true;
    if (u.protocol === 'https:' && /^(?:(?:www|test)\.)?prevol-vfr\.fr$/.test(u.host)) return true;
    if (u.protocol === 'https:' && /^(?:[a-z0-9-]+\.)?prevol-vfr\.pages\.dev$/.test(u.host)) return true;
    // *.localhost (ex. prevol.localhost, qui simule la prod sans les outils de debug) : le navigateur
    // le résout toujours vers la boucle locale, c'est donc le poste du développeur.
    if (/^https?:$/.test(u.protocol) && /^(127\.0\.0\.1|(?:[a-z0-9-]+\.)*localhost|\[::1\])(:\d+)?$/.test(u.host)) return true;
    return false;
}

export const RELANCE_AMONT_MS = 800;
export function fetchEnDouble(url, init = {}, { delaiMs = RELANCE_AMONT_MS, appeler = (u, i) => fetch(u, { ...i, signal: i.signal }) } = {}) {
    return new Promise((resoudre, rejeter) => {
        const controles = [];
        let fini = false, echecs = 0, premiereErreur = null, reponseEnErreur = null, minuteur = null;
        const terminer = () => { fini = true; clearTimeout(minuteur); };
        const echec = () => {
            echecs++;
            if (init.signal?.aborted || echecs >= 2) {
                terminer();
                if (reponseEnErreur) resoudre(reponseEnErreur);
                else rejeter(premiereErreur);
            } else if (controles.length < 2) {
                clearTimeout(minuteur);
                lancer();
            }
        };
        const lancer = () => {
            const controle = new AbortController();
            controles.push(controle);
            const signal = init.signal ? AbortSignal.any([init.signal, controle.signal]) : controle.signal;
            appeler(url, { ...init, signal }).then((reponseAmont) => {
                if (fini) return;
                if (reponseAmont.status >= 500) { reponseEnErreur ??= reponseAmont; echec(); return; }
                terminer();
                controles.forEach(c => { if (c !== controle) c.abort(); });
                resoudre(reponseAmont);
            }, (e) => {
                if (fini) return;
                premiereErreur ??= e;
                echec();
            });
        };
        lancer();
        minuteur = setTimeout(() => { if (!fini && controles.length < 2) lancer(); }, delaiMs);
    });
}

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        if (ROUTES_A_COMPTE.test(url.pathname) && !origineAutorisee(request)) {
            return reponse(403, JSON.stringify({ error: 'Origin non autorisee' }), 'application/json');
        }
        // Le contrôle d'origine n'arrête que les navigateurs : un script sans en-tête Origin passe. Les routes
        // servies avec le compte AEROWEB (et /azba, qui interroge SOFIA) ont donc aussi leur limite de débit.
        if (request.method === 'GET' && ROUTES_LIMITEES.test(url.pathname) && env.LIMITEUR_METEO) {
            const compte = url.pathname === '/openaip/airports' ? 'openaip:' : '';
            const { success } = await env.LIMITEUR_METEO.limit({ key: compte + reseauDemandeur(request) });
            if (!success) return reponse(429, JSON.stringify({ error: 'trop de requetes, reessayer dans une minute' }), 'application/json');
        }
        if (request.method === 'POST' && url.pathname === '/notam') {
            if (env.LIMITEUR_NOTAM) {
                const { success } = await env.LIMITEUR_NOTAM.limit({ key: reseauDemandeur(request) });
                if (!success) return reponse(429, JSON.stringify({ error: 'trop de requetes NOTAM, reessayer dans une minute' }), 'application/json');
            }
            try {
                return await pibNotam(request);
            } catch (e) {
                return reponse(502, JSON.stringify({ error: String(e && e.message || 'erreur amont').slice(0, 200) }), 'application/json');
            }
        }
        if (request.method === 'GET' && url.pathname === '/temsi') {
            try {
                return await temsiFrance(request, env, ctx);
            } catch (e) {
                return reponse(502, JSON.stringify({ error: String(e && e.message || 'erreur amont').slice(0, 200) }), 'application/json');
            }
        }
        if (request.method === 'GET' && url.pathname === '/fronts') {
            try {
                return await frontsFrance(request, env, ctx);
            } catch (e) {
                return reponse(502, JSON.stringify({ error: String(e && e.message || 'erreur amont').slice(0, 200) }), 'application/json');
            }
        }
        if (request.method === 'GET' && url.pathname === '/azba') {
            try {
                return await azbaFrance(ctx);
            } catch (e) {
                return reponse(502, JSON.stringify({ error: String(e && e.message || 'erreur amont').slice(0, 200) }), 'application/json');
            }
        }
        if (request.method === 'GET' && url.pathname === '/sigmet') {
            try {
                return await sigmetFrance(request, env, ctx);
            } catch (e) {
                return reponse(502, JSON.stringify({ error: String(e && e.message || 'erreur amont').slice(0, 200) }), 'application/json');
            }
        }
        if (request.method === 'GET' && url.pathname === '/vent') {
            const { status, corps } = await ventMesure(url.searchParams.get('station'), env, ctx);
            return reponse(status, JSON.stringify(corps), 'application/json');
        }
        if (request.method === 'GET' && url.pathname === '/nuages') {
            const { status, corps, type } = await nuagesArome(url.searchParams, env, ctx);
            return reponse(status, corps, type);
        }
        if (request.method === 'GET' && url.pathname === '/openaip/airports') {
            try {
                return await aeroportsOpenAip(url, env, ctx);
            } catch (e) {
                return reponse(502, JSON.stringify({ error: String(e && e.message || 'erreur amont').slice(0, 200) }), 'application/json');
            }
        }
        if (request.method === 'GET' && url.pathname === '/discord/rejoindre') {
            return await discordRejoindre(ctx);
        }
        if (request.method === 'GET' && url.pathname === '/discord') {
            try {
                return await discordServeur(ctx);
            } catch (e) {
                return reponse(502, JSON.stringify({ error: String(e && e.message || 'erreur amont').slice(0, 200) }), 'application/json');
            }
        }
        return handleGet(request, env, ctx);
    },
};
// Recherche d'aérodromes openAIP (par nom ou code OACI) avec la clé gardée en secret du worker
// (wrangler secret put OPENAIP_API_KEY) : l'appli publiée n'a plus de clé à exposer.
const OPENAIP_AEROPORTS = 'https://api.core.openaip.net/api/airports';
const TTL_AEROPORTS_SEC = 86400;
export function paramsAeroportsOpenAip(params) {
    const search = String(params.get('search') || '').trim();
    if (search.length < 2 || search.length > 60) return null;
    const limit = borne(params.get('limit') ?? undefined, 1, 20, 8);
    return { search, limit };
}
async function aeroportsOpenAip(url, env, ctx) {
    if (!env.OPENAIP_API_KEY) return reponse(503, JSON.stringify({ error: 'cle openAIP absente du relais' }), 'application/json');
    const p = paramsAeroportsOpenAip(url.searchParams);
    if (!p) return reponse(400, JSON.stringify({ error: 'search : 2 a 60 caracteres' }), 'application/json');
    const cible = `${OPENAIP_AEROPORTS}?search=${encodeURIComponent(p.search)}&limit=${p.limit}`;
    const cache = caches.default;
    const cle = new Request(cible, { method: 'GET' });
    const enCache = await cache.match(cle);
    if (enCache) {
        const sortie = reponse(200, enCache.body, 'application/json');
        sortie.headers.set('X-Cache', 'HIT');
        return sortie;
    }
    const amont = await fetch(cible, {
        headers: { 'x-openaip-api-key': env.OPENAIP_API_KEY, 'User-Agent': 'papabear56-meteo-relais/1.0' },
        signal: AbortSignal.timeout(10000),
    });
    if (!amont.ok) return reponse(502, JSON.stringify({ error: `openAIP HTTP ${amont.status}` }), 'application/json');
    const corps = await amont.text();
    ctx.waitUntil(cache.put(cle, new Response(corps, {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${TTL_AEROPORTS_SEC}` },
    })));
    const sortie = reponse(200, corps, 'application/json');
    sortie.headers.set('X-Cache', 'MISS');
    return sortie;
}
const AEROWEB = 'https://aviation.meteo.fr';
// Délais d'attente des sources amont : un serveur muet ne retient plus la requête jusqu'à la limite du worker,
// l'appli reçoit une erreur et passe à son repli (audit du 06/12/2026, P2-1).
export const DELAI_AEROWEB_MS = 10000;
export const DELAI_SOFIA_MS = 15000;
export const DELAI_SOFIA_AZBA_MS = 40000;
const FIR_FRANCE_DEFAULT = 'LFFF LFEE LFRR LFBB LFMH';
let _aeroSession = { cookie: null, ts: 0 };
const AERO_SESSION_TTL_MS = 25 * 60 * 1000;

async function aerowebLogin(env) {
    if (_aeroSession.cookie && Date.now() - _aeroSession.ts < AERO_SESSION_TTL_MS) return _aeroSession.cookie;
    const page = await fetch(AEROWEB + '/login.php', { signal: AbortSignal.timeout(6000) });
    const baseCookie = (page.headers.get('set-cookie') || '').split(';')[0];
    if (!baseCookie) throw new Error('AEROWEB: pas de cookie de session');
    const r = await fetch(AEROWEB + '/ajax/login_valid.php', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: baseCookie },
        body: 'login=' + encodeURIComponent(env.AEROWEB_USER) + '&password=' + md5(env.AEROWEB_PASS),
        signal: AbortSignal.timeout(6000),
    });
    const t = await r.text();
    if (t.trim() !== 'ok') throw new Error('AEROWEB: login refusé (' + t.trim().slice(0, 40) + ')');
    const rawSet = typeof r.headers.getSetCookie === 'function'
        ? r.headers.getSetCookie()
        : String(r.headers.get('set-cookie') || '').split(/,(?=[^;]+?=)/);
    const extra = rawSet.map(c => String(c).split(';')[0].trim()).filter(Boolean);
    const cookies = [baseCookie, ...extra].join('; ');
    _aeroSession = { cookie: cookies, ts: Date.now() };
    return cookies;
}
const TEMSI_TYPE_OK = /^(sigwx|wintemp)\/fr\/france(\/fl\d{2,3})?$/;
// Type d'une image AEROWEB, lu sur ses premiers octets et non sur l'en-tête : une session fermée côté
// AEROWEB renvoie sa page de connexion en HTTP 200 sous l'adresse de l'image (audit du 06/12/2026, P1-1).
export function typeImageAeroweb(bytes) {
    const b = new Uint8Array(bytes instanceof ArrayBuffer ? bytes : (bytes?.buffer ?? new ArrayBuffer(0)), bytes?.byteOffset ?? 0, Math.min(12, bytes?.byteLength ?? 0));
    if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'image/png';
    if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
    if (b.length >= 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg';
    if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46
        && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
    return null;
}
// Seule une image est servie et mise en cache. Autre chose (page de connexion, erreur HTML) : session
// effacée, reconnexion, un second essai, puis une erreur JSON ; une page HTML amont n'est jamais rendue.
async function imageAeroweb(urlImg, env, ctx, libelle) {
    const cache = caches.default;
    const cle = new Request(urlImg);
    const hit = await cache.match(cle);
    if (hit) {
        const bytes = await hit.arrayBuffer();
        const type = typeImageAeroweb(bytes);
        if (type) {
            const out = reponse(200, bytes, type);
            out.headers.set('X-Cache', 'HIT');
            return out;
        }
        ctx.waitUntil(cache.delete(cle));
    }
    for (let essai = 1; essai <= 2; essai++) {
        const cookie = await aerowebLogin(env);
        const r = await fetch(urlImg, { headers: { cookie }, signal: AbortSignal.timeout(DELAI_AEROWEB_MS) });
        if (!r.ok) return reponse(502, JSON.stringify({ error: 'image ' + libelle + ' indisponible (HTTP ' + r.status + ')' }), 'application/json');
        const bytes = await r.arrayBuffer();
        const type = typeImageAeroweb(bytes);
        if (type) {
            ctx.waitUntil(cache.put(cle, new Response(bytes, { headers: { 'content-type': type, 'cache-control': 'public, max-age=1800' } })));
            const out = reponse(200, bytes, type);
            out.headers.set('Cache-Control', 'public, max-age=1800');
            return out;
        }
        _aeroSession = { cookie: null, ts: 0 };
    }
    return reponse(502, JSON.stringify({ error: 'image ' + libelle + ' indisponible (AEROWEB n’a pas renvoyé d’image)' }), 'application/json');
}

export function parseTemsiLayers(html) {
    const layers = [];
    const reBlock = /<span>([^<]+)<\/span>([\s\S]*?)(?=<span>|$)/g;
    let m;
    while ((m = reBlock.exec(html))) {
        const label = m[1].replace(/\s+/g, ' ').trim();
        const body = m[2];
        const type = (body.match(/type=([a-z0-9/_]+)&date=/i) || [])[1];
        const utc = [...body.matchAll(/goCartesAnim\(\d+,'(\d{14})',19,/g)].map(e => e[1]);
        const echeances = [...new Set(utc)];
        if (!type || !echeances.length) continue;
        layers.push({
            key: /wintemp/i.test(type) ? 'wintem' : 'temsi',
            label,
            type,
            echeances: echeances.map(u => ({ utc: u, label: u.slice(8, 10) + 'h UTC' })),
        });
    }
    return layers;
}

async function temsiFrance(request, env, ctx) {
    if (!env.AEROWEB_USER || !env.AEROWEB_PASS) {
        return reponse(503, JSON.stringify({ error: 'secrets AEROWEB absents (wrangler secret put AEROWEB_USER / AEROWEB_PASS)' }), 'application/json');
    }
    const params = new URL(request.url).searchParams;
    const cache = caches.default;
    const imgType = params.get('img');
    if (imgType) {
        if (!TEMSI_TYPE_OK.test(imgType)) return reponse(400, JSON.stringify({ error: 'type TEMSI invalide' }), 'application/json');
        const date = (params.get('date') || '').replace(/\D/g, '');
        if (!/^\d{14}$/.test(date)) return reponse(400, JSON.stringify({ error: 'date invalide (YYYYMMDDHHMMSS)' }), 'application/json');
        const urlImg = AEROWEB + '/affiche_image.php?type=' + imgType + '&date=' + date + '&mode=img';
        return imageAeroweb(urlImg, env, ctx, 'TEMSI');
    }
    const cleListe = new Request(AEROWEB + '/temsi/liste/france');
    const hitListe = await cache.match(cleListe);
    if (hitListe) {
        const out = reponse(200, hitListe.body, 'application/json');
        out.headers.set('X-Cache', 'HIT');
        return out;
    }
    const urlListe = AEROWEB + '/get_domaine_layers_echeances.php?domaine=19';
    let html = '';
    for (let essai = 1; essai <= 2; essai++) {
        const cookie = await aerowebLogin(env);
        const r = await fetch(urlListe, { headers: { cookie }, signal: AbortSignal.timeout(DELAI_AEROWEB_MS) });
        html = await r.text();
        if (/goCartesAnim/.test(html)) break;
        _aeroSession = { cookie: null, ts: 0 };
    }
    const layers = parseTemsiLayers(html);
    if (!layers.length) {
        return reponse(502, JSON.stringify({ error: 'réponse AEROWEB inattendue (pas de couches TEMSI)' }), 'application/json');
    }
    const json = JSON.stringify({ generatedAt: new Date().toISOString(), domain: 'FRANCE', layers });
    ctx.waitUntil(cache.put(cleListe, new Response(json, { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=600' } })));
    const out = reponse(200, json, 'application/json');
    out.headers.set('Cache-Control', 'public, max-age=600');
    return out;
}
const FRONTS_TYPE_OK = /^front\/[a-z]+$/;
export function parseFrontsLayers(html) {
    const pairs = [...String(html).matchAll(/affiche_image\.php\?[^"']*?type=([a-z0-9/_]+)&date=(\d{14})[^"']*?mode=img/gi)];
    const byType = new Map();
    for (const m of pairs) {
        if (!FRONTS_TYPE_OK.test(m[1])) continue;
        if (!byType.has(m[1])) byType.set(m[1], new Set());
        byType.get(m[1]).add(m[2]);
    }
    const layers = [];
    for (const [type, set] of byType) {
        const echeances = [...set].sort();
        if (!echeances.length) continue;
        layers.push({
            key: 'fronts',
            label: /europe/.test(type) ? 'Europe ouest' : type,
            type,
            echeances: echeances.map(u => ({ utc: u, label: u.slice(8, 10) + 'h UTC' })),
        });
    }
    return layers;
}

const DWD_CARTES = 'https://opendata.dwd.de/weather/charts/analysis/';
export const TYPE_FRONTS_DWD = 'dwd/atlantique';
const DWD_AGE_MAX_MS = 24 * 3600e3;
const CLE_FRONTS_DWD = 'https://opendata.dwd.de/fronts/liste';
export function parseFrontsDwd(html, maintenant = Date.now()) {
    const dates = [...String(html).matchAll(/ana_bwkman_dwdna_O_000000_000000_(\d{12})_WV12SW\.png/g)].map(m => m[1]).sort();
    const d = dates.at(-1);
    if (!d) return [];
    const t = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12));
    if (!(maintenant - t <= DWD_AGE_MAX_MS)) return [];
    return [{ key: 'fronts', label: 'Atlantique - Europe (analyse DWD)', type: TYPE_FRONTS_DWD, echeances: [{ utc: d + '00', label: d.slice(8, 10) + 'h UTC' }] }];
}
async function listeFrontsDwd(ctx) {
    const r = await fetch(DWD_CARTES, { signal: AbortSignal.timeout(DELAI_AEROWEB_MS) });
    const layers = r.ok ? parseFrontsDwd(await r.text()) : [];
    if (!layers.length) return null;
    const json = JSON.stringify({ generatedAt: new Date().toISOString(), domain: 'ATLANTIQUE EUROPE', source: 'DWD', layers });
    ctx.waitUntil(caches.default.put(new Request(CLE_FRONTS_DWD), new Response(json, { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' } })));
    return reponse(200, json, 'application/json');
}
async function imageFrontsDwd(date, ctx) {
    if (!/^\d{14}$/.test(date)) return reponse(400, JSON.stringify({ error: 'date invalide (YYYYMMDDHHMMSS)' }), 'application/json');
    const nom = 'ana_bwkman_dwdna_O_000000_000000_' + date.slice(0, 12) + '_WV12SW.png';
    const urlImg = DWD_CARTES + 'Z__C_EDZW_LATEST_tka01%2C' + nom + '_LATEST_WV12SW.png';
    const cle = new Request(urlImg);
    const hit = await caches.default.match(cle);
    if (hit) return reponse(200, hit.body, 'image/png');
    const r = await fetch(urlImg, { signal: AbortSignal.timeout(DELAI_AEROWEB_MS) });
    const bytes = r.ok ? await r.arrayBuffer() : null;
    if (!bytes || typeImageAeroweb(bytes) !== 'image/png') return reponse(502, JSON.stringify({ error: 'image fronts DWD indisponible' }), 'application/json');
    ctx.waitUntil(caches.default.put(cle, new Response(bytes, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=1800' } })));
    return reponse(200, bytes, 'image/png');
}
async function frontsFrance(request, env, ctx) {
    const params = new URL(request.url).searchParams;
    const img = params.get('img');
    if (img === TYPE_FRONTS_DWD) return imageFrontsDwd((params.get('date') || '').replace(/\D/g, ''), ctx);
    if (img) return frontsAeroweb(request, env, ctx);
    const secours = await caches.default.match(new Request(CLE_FRONTS_DWD));
    if (secours) return reponse(200, secours.body, 'application/json');
    let sortie;
    try { sortie = await frontsAeroweb(request, env, ctx); }
    catch (e) { sortie = reponse(502, JSON.stringify({ error: String(e?.message || 'erreur amont').slice(0, 200) }), 'application/json'); }
    if (sortie.status === 200) return sortie;
    return (await listeFrontsDwd(ctx).catch(() => null)) || sortie;
}
async function frontsAeroweb(request, env, ctx) {
    if (!env.AEROWEB_USER || !env.AEROWEB_PASS) {
        return reponse(503, JSON.stringify({ error: 'secrets AEROWEB absents (wrangler secret put AEROWEB_USER / AEROWEB_PASS)' }), 'application/json');
    }
    const params = new URL(request.url).searchParams;
    const cache = caches.default;
    const imgType = params.get('img');
    if (imgType) {
        if (!FRONTS_TYPE_OK.test(imgType)) return reponse(400, JSON.stringify({ error: 'type fronts invalide' }), 'application/json');
        const date = (params.get('date') || '').replace(/\D/g, '');
        if (!/^\d{14}$/.test(date)) return reponse(400, JSON.stringify({ error: 'date invalide (YYYYMMDDHHMMSS)' }), 'application/json');
        const urlImg = AEROWEB + '/affiche_image.php?type=' + imgType + '&date=' + date + '&mode=img';
        return imageAeroweb(urlImg, env, ctx, 'fronts');
    }
    const cleListe = new Request(AEROWEB + '/fronts/liste/europeouest');
    const hitListe = await cache.match(cleListe);
    if (hitListe) {
        const out = reponse(200, hitListe.body, 'application/json');
        out.headers.set('X-Cache', 'HIT');
        return out;
    }
    const urlListe = AEROWEB + '/anim_carte_front.php?tt=xxx&width=600&height=539&layer=front/europeouest&prof_avant=-18';
    let html = '';
    for (let essai = 1; essai <= 2; essai++) {
        const cookie = await aerowebLogin(env);
        const r = await fetch(urlListe, { headers: { cookie }, signal: AbortSignal.timeout(DELAI_AEROWEB_MS) });
        html = await r.text();
        if (/affiche_image\.php/.test(html)) break;
        _aeroSession = { cookie: null, ts: 0 };
    }
    const layers = parseFrontsLayers(html);
    if (!layers.length) {
        return reponse(502, JSON.stringify({ error: 'réponse AEROWEB inattendue (pas de cartes fronts)' }), 'application/json');
    }
    const json = JSON.stringify({ generatedAt: new Date().toISOString(), domain: 'EUROPE OUEST', layers });
    ctx.waitUntil(cache.put(cleListe, new Response(json, { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=600' } })));
    const out = reponse(200, json, 'application/json');
    out.headers.set('Cache-Control', 'public, max-age=600');
    return out;
}
function utf8_encode ( str_data ) {

    str_data = str_data.replace(/\r\n/g,"\n");
    var utftext = "";

    for (var n = 0; n < str_data.length; n++) {
        var c = str_data.charCodeAt(n);
        if (c < 128) {
            utftext += String.fromCharCode(c);
        } else if((c > 127) && (c < 2048)) {
            utftext += String.fromCharCode((c >> 6) | 192);
            utftext += String.fromCharCode((c & 63) | 128);
        } else {
            utftext += String.fromCharCode((c >> 12) | 224);
            utftext += String.fromCharCode(((c >> 6) & 63) | 128);
            utftext += String.fromCharCode((c & 63) | 128);
        }
    }

    return utftext;
}

function md5 ( str ) {

    var RotateLeft = function(lValue, iShiftBits) {
            return (lValue<<iShiftBits) | (lValue>>>(32-iShiftBits));
        };

    var AddUnsigned = function(lX,lY) {
            var lX4,lY4,lX8,lY8,lResult;
            lX8 = (lX & 0x80000000);
            lY8 = (lY & 0x80000000);
            lX4 = (lX & 0x40000000);
            lY4 = (lY & 0x40000000);
            lResult = (lX & 0x3FFFFFFF)+(lY & 0x3FFFFFFF);
            if (lX4 & lY4) {
                return (lResult ^ 0x80000000 ^ lX8 ^ lY8);
            }
            if (lX4 | lY4) {
                if (lResult & 0x40000000) {
                    return (lResult ^ 0xC0000000 ^ lX8 ^ lY8);
                } else {
                    return (lResult ^ 0x40000000 ^ lX8 ^ lY8);
                }
            } else {
                return (lResult ^ lX8 ^ lY8);
            }
        };

    var F = function(x,y,z) { return (x & y) | ((~x) & z); };
    var G = function(x,y,z) { return (x & z) | (y & (~z)); };
    var H = function(x,y,z) { return (x ^ y ^ z); };
    var I = function(x,y,z) { return (y ^ (x | (~z))); };

    var FF = function(a,b,c,d,x,s,ac) {
            a = AddUnsigned(a, AddUnsigned(AddUnsigned(F(b, c, d), x), ac));
            return AddUnsigned(RotateLeft(a, s), b);
        };

    var GG = function(a,b,c,d,x,s,ac) {
            a = AddUnsigned(a, AddUnsigned(AddUnsigned(G(b, c, d), x), ac));
            return AddUnsigned(RotateLeft(a, s), b);
        };

    var HH = function(a,b,c,d,x,s,ac) {
            a = AddUnsigned(a, AddUnsigned(AddUnsigned(H(b, c, d), x), ac));
            return AddUnsigned(RotateLeft(a, s), b);
        };

    var II = function(a,b,c,d,x,s,ac) {
            a = AddUnsigned(a, AddUnsigned(AddUnsigned(I(b, c, d), x), ac));
            return AddUnsigned(RotateLeft(a, s), b);
        };

    var ConvertToWordArray = function(str) {
            var lWordCount;
            var lMessageLength = str.length;
            var lNumberOfWords_temp1=lMessageLength + 8;
            var lNumberOfWords_temp2=(lNumberOfWords_temp1-(lNumberOfWords_temp1 % 64))/64;
            var lNumberOfWords = (lNumberOfWords_temp2+1)*16;
            var lWordArray=Array(lNumberOfWords-1);
            var lBytePosition = 0;
            var lByteCount = 0;
            while ( lByteCount < lMessageLength ) {
                lWordCount = (lByteCount-(lByteCount % 4))/4;
                lBytePosition = (lByteCount % 4)*8;
                lWordArray[lWordCount] = (lWordArray[lWordCount] | (str.charCodeAt(lByteCount)<<lBytePosition));
                lByteCount++;
            }
            lWordCount = (lByteCount-(lByteCount % 4))/4;
            lBytePosition = (lByteCount % 4)*8;
            lWordArray[lWordCount] = lWordArray[lWordCount] | (0x80<<lBytePosition);
            lWordArray[lNumberOfWords-2] = lMessageLength<<3;
            lWordArray[lNumberOfWords-1] = lMessageLength>>>29;
            return lWordArray;
        };

    var WordToHex = function(lValue) {
            var WordToHexValue="",WordToHexValue_temp="",lByte,lCount;
            for (lCount = 0;lCount<=3;lCount++) {
                lByte = (lValue>>>(lCount*8)) & 255;
                WordToHexValue_temp = "0" + lByte.toString(16);
                WordToHexValue = WordToHexValue + WordToHexValue_temp.substr(WordToHexValue_temp.length-2,2);
            }
            return WordToHexValue;
        };

    var x=Array();
    var k,AA,BB,CC,DD,a,b,c,d;
    var S11=7, S12=12, S13=17, S14=22;
    var S21=5, S22=9 , S23=14, S24=20;
    var S31=4, S32=11, S33=16, S34=23;
    var S41=6, S42=10, S43=15, S44=21;

    str = utf8_encode(str);
    x = ConvertToWordArray(str);
    a = 0x67452301; b = 0xEFCDAB89; c = 0x98BADCFE; d = 0x10325476;

    for (k=0;k<x.length;k+=16) {
        AA=a; BB=b; CC=c; DD=d;
        a=FF(a,b,c,d,x[k+0], S11,0xD76AA478);
        d=FF(d,a,b,c,x[k+1], S12,0xE8C7B756);
        c=FF(c,d,a,b,x[k+2], S13,0x242070DB);
        b=FF(b,c,d,a,x[k+3], S14,0xC1BDCEEE);
        a=FF(a,b,c,d,x[k+4], S11,0xF57C0FAF);
        d=FF(d,a,b,c,x[k+5], S12,0x4787C62A);
        c=FF(c,d,a,b,x[k+6], S13,0xA8304613);
        b=FF(b,c,d,a,x[k+7], S14,0xFD469501);
        a=FF(a,b,c,d,x[k+8], S11,0x698098D8);
        d=FF(d,a,b,c,x[k+9], S12,0x8B44F7AF);
        c=FF(c,d,a,b,x[k+10],S13,0xFFFF5BB1);
        b=FF(b,c,d,a,x[k+11],S14,0x895CD7BE);
        a=FF(a,b,c,d,x[k+12],S11,0x6B901122);
        d=FF(d,a,b,c,x[k+13],S12,0xFD987193);
        c=FF(c,d,a,b,x[k+14],S13,0xA679438E);
        b=FF(b,c,d,a,x[k+15],S14,0x49B40821);
        a=GG(a,b,c,d,x[k+1], S21,0xF61E2562);
        d=GG(d,a,b,c,x[k+6], S22,0xC040B340);
        c=GG(c,d,a,b,x[k+11],S23,0x265E5A51);
        b=GG(b,c,d,a,x[k+0], S24,0xE9B6C7AA);
        a=GG(a,b,c,d,x[k+5], S21,0xD62F105D);
        d=GG(d,a,b,c,x[k+10],S22,0x2441453);
        c=GG(c,d,a,b,x[k+15],S23,0xD8A1E681);
        b=GG(b,c,d,a,x[k+4], S24,0xE7D3FBC8);
        a=GG(a,b,c,d,x[k+9], S21,0x21E1CDE6);
        d=GG(d,a,b,c,x[k+14],S22,0xC33707D6);
        c=GG(c,d,a,b,x[k+3], S23,0xF4D50D87);
        b=GG(b,c,d,a,x[k+8], S24,0x455A14ED);
        a=GG(a,b,c,d,x[k+13],S21,0xA9E3E905);
        d=GG(d,a,b,c,x[k+2], S22,0xFCEFA3F8);
        c=GG(c,d,a,b,x[k+7], S23,0x676F02D9);
        b=GG(b,c,d,a,x[k+12],S24,0x8D2A4C8A);
        a=HH(a,b,c,d,x[k+5], S31,0xFFFA3942);
        d=HH(d,a,b,c,x[k+8], S32,0x8771F681);
        c=HH(c,d,a,b,x[k+11],S33,0x6D9D6122);
        b=HH(b,c,d,a,x[k+14],S34,0xFDE5380C);
        a=HH(a,b,c,d,x[k+1], S31,0xA4BEEA44);
        d=HH(d,a,b,c,x[k+4], S32,0x4BDECFA9);
        c=HH(c,d,a,b,x[k+7], S33,0xF6BB4B60);
        b=HH(b,c,d,a,x[k+10],S34,0xBEBFBC70);
        a=HH(a,b,c,d,x[k+13],S31,0x289B7EC6);
        d=HH(d,a,b,c,x[k+0], S32,0xEAA127FA);
        c=HH(c,d,a,b,x[k+3], S33,0xD4EF3085);
        b=HH(b,c,d,a,x[k+6], S34,0x4881D05);
        a=HH(a,b,c,d,x[k+9], S31,0xD9D4D039);
        d=HH(d,a,b,c,x[k+12],S32,0xE6DB99E5);
        c=HH(c,d,a,b,x[k+15],S33,0x1FA27CF8);
        b=HH(b,c,d,a,x[k+2], S34,0xC4AC5665);
        a=II(a,b,c,d,x[k+0], S41,0xF4292244);
        d=II(d,a,b,c,x[k+7], S42,0x432AFF97);
        c=II(c,d,a,b,x[k+14],S43,0xAB9423A7);
        b=II(b,c,d,a,x[k+5], S44,0xFC93A039);
        a=II(a,b,c,d,x[k+12],S41,0x655B59C3);
        d=II(d,a,b,c,x[k+3], S42,0x8F0CCC92);
        c=II(c,d,a,b,x[k+10],S43,0xFFEFF47D);
        b=II(b,c,d,a,x[k+1], S44,0x85845DD1);
        a=II(a,b,c,d,x[k+8], S41,0x6FA87E4F);
        d=II(d,a,b,c,x[k+15],S42,0xFE2CE6E0);
        c=II(c,d,a,b,x[k+6], S43,0xA3014314);
        b=II(b,c,d,a,x[k+13],S44,0x4E0811A1);
        a=II(a,b,c,d,x[k+4], S41,0xF7537E82);
        d=II(d,a,b,c,x[k+11],S42,0xBD3AF235);
        c=II(c,d,a,b,x[k+2], S43,0x2AD7D2BB);
        b=II(b,c,d,a,x[k+9], S44,0xEB86D391);
        a=AddUnsigned(a,AA);
        b=AddUnsigned(b,BB);
        c=AddUnsigned(c,CC);
        d=AddUnsigned(d,DD);
    }

    var temp = WordToHex(a)+WordToHex(b)+WordToHex(c)+WordToHex(d);

    return temp.toLowerCase();
}


// AEROWEB répond en ISO-8859-1 : text() décoderait en UTF-8 et remplacerait chaque accent par U+FFFD.
const texteLatin1 = async (r) => new TextDecoder('iso-8859-1').decode(await r.arrayBuffer());

async function sigmetFrance(request, env, ctx) {
    if (!env.AEROWEB_USER || !env.AEROWEB_PASS) {
        return reponse(503, JSON.stringify({ error: 'secrets AEROWEB absents (wrangler secret put AEROWEB_USER / AEROWEB_PASS)' }), 'application/json');
    }
    const params = new URL(request.url).searchParams;
    let codes = (params.get('codes') || FIR_FRANCE_DEFAULT).toUpperCase().replace(/[^A-Z ]/g, '');
    codes = codes.split(/\s+/).filter(c => /^[A-Z]{4}$/.test(c)).slice(0, 8).join(' ') || FIR_FRANCE_DEFAULT;
    const cache = caches.default;
    const cle = new Request(AEROWEB + '/sigmet/' + codes, { method: 'GET' });
    const enCache = await cache.match(cle);
    if (enCache) {
        const sortie = reponse(200, enCache.body, 'text/xml; charset=UTF-8');
        sortie.headers.set('X-Cache', 'HIT');
        return sortie;
    }

    const cookie = await aerowebLogin(env);
    const r = await fetch(AEROWEB + '/affichemessages_sigmet.php', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
        body: 'mode=xml&codes=' + encodeURIComponent(codes),
        signal: AbortSignal.timeout(DELAI_AEROWEB_MS),
    });
    let xml = await texteLatin1(r);
    if (!/<\/root>|<fir/.test(xml)) {
        _aeroSession = { cookie: null, ts: 0 };
        const cookie2 = await aerowebLogin(env);
        const r2 = await fetch(AEROWEB + '/affichemessages_sigmet.php', {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: cookie2 },
            body: 'mode=xml&codes=' + encodeURIComponent(codes),
            signal: AbortSignal.timeout(DELAI_AEROWEB_MS),
        });
        xml = await texteLatin1(r2);
    }
    if (!/<\/root>|<fir/.test(xml)) {
        return reponse(502, JSON.stringify({ error: 'réponse AEROWEB inattendue' }), 'application/json');
    }
    const sortie = reponse(200, xml, 'text/xml; charset=UTF-8');
    try {
        ctx.waitUntil(caches.default.put(cle, new Response(xml, {
            headers: {
                'Content-Type': 'text/xml; charset=UTF-8',
                'Cache-Control': 'public, s-maxage=240',
            },
        })));
    } catch {   }
    return sortie;
}

async function handleGet(request, env, ctx) {
        if (request.method === 'OPTIONS') return reponse(204, null);
        if (request.method === 'HEAD') return reponse(200, null);
        if (request.method !== 'GET') return reponse(405, 'Méthode non supportée');
        // Un autre site ne peut pas se servir du relais depuis un navigateur.
        if (!origineAutorisee(request)) return reponse(403, '<ERREUR origine non autorisée/>');

        const params = new URL(request.url).searchParams;
        const cibleBrute = params.get('url');
        if (!cibleBrute) return reponse(400, '<ERREUR paramètre url manquant/>');

        let cible;
        try { cible = new URL(cibleBrute); } catch { return reponse(400, '<ERREUR url invalide/>'); }

        const genre = cibleAutorisee(cible);
        if (!genre) return reponse(403, '<ERREUR hôte non autorisé/>');
        cible = cibleNettoyee(cible, genre);
        const estSiaCarte = genre === 'sia';

        const ttl = estSiaCarte ? TTL_PDF_SEC : ttlRelais(cible, params.get('ttl'));
        const cache = caches.default;
        // La durée demandée fait partie de la clé (paramètre de requête : le cache ignore le fragment) : une copie gardée 300 s ne sert pas une demande à 30 s.
        const cleUrl = new URL(cible.toString());
        if (!estSiaCarte) cleUrl.searchParams.set('__ttl', String(ttl));
        const cle = new Request(cleUrl.toString(), { method: 'GET' });
        const enCache = await cache.match(cle);
        if (enCache) {
            const sortie = reponse(200, enCache.body, enCache.headers.get('Content-Type'));
            sortie.headers.set('X-Cache', 'HIT');
            return sortie;
        }
        // Nominatim limite chaque client à une requête par seconde : le relais, qui parle pour tous les
        // utilisateurs, a sa limite par réseau (P2-5).
        const limiteur = genre === 'lieu' ? env?.LIMITEUR_METEO : env?.LIMITEUR_RELAIS;
        if (limiteur) {
            const { success } = await limiteur.limit({ key: (genre === 'lieu' ? 'lieu:' : '') + reseauDemandeur(request) });
            if (!success) return reponse(429, 'PROXY_ERROR: trop de requetes, reessayer dans une minute');
        }
        // Délai borné : un amont qui ne répond plus (constaté sur aviationweather.gov le 03/11/2026)
        // gardait la requête ouverte au-delà de 15 s ; l'appli bascule plus vite sur son repli.
        // Redirections suivies à la main : chaque adresse est contrôlée avant d'être appelée (avec « follow »,
        // la requête partait vers l'hôte redirigé avant le contrôle de l'adresse finale).
        let amont;
        try {
            const signal = AbortSignal.timeout(estSiaCarte ? 25000 : 8000);
            let adresse = cible;
            for (let saut = 0; ; saut++) {
                const init = { headers: { 'User-Agent': 'papabear56-meteo-relais/1.0' }, redirect: 'manual', signal };
                amont = genre === 'meteo' ? await fetchEnDouble(adresse.toString(), init) : await fetch(adresse.toString(), { ...init, signal });
                if (amont.status < 300 || amont.status > 399) break;
                let suivante = null;
                try { suivante = new URL(amont.headers.get('Location') || '', adresse); } catch { }
                if (saut >= 4 || !suivante || !cibleAutorisee(suivante)) {
                    return reponse(200, 'PROXY_ERROR: redirection hors hote autorise');
                }
                adresse = suivante;
            }
        } catch (e) {
            const delai = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
            console.error('relais amont injoignable', cible.hostname, e && e.message);
            return reponse(200, delai ? 'PROXY_ERROR: amont trop lent' : 'PROXY_ERROR: amont injoignable');
        }
        let hoteFinal;
        try { hoteFinal = new URL(amont.url || cible.toString()).hostname; } catch { hoteFinal = ''; }
        if (!hoteFinalAutorise(hoteFinal)) {
            return reponse(200, 'PROXY_ERROR: redirection hors hote autorise');
        }
        if (amont.status !== 200 && amont.status !== 204) {
            return reponse(200, `PROXY_ERROR: HTTP ${amont.status}`);
        }
        const typeAmont = amont.headers.get('Content-Type') || 'text/plain';
        if (typeAmont.includes('application/pdf')) {
            const buf = await amont.arrayBuffer();
            const sortie = reponse(200, buf, 'application/pdf');
            sortie.headers.set('X-Cache', 'MISS');
            ctx.waitUntil(cache.put(cle, new Response(buf, {
                headers: { 'Content-Type': 'application/pdf', 'Cache-Control': `public, max-age=${TTL_PDF_SEC}` },
            })));
            return sortie;
        }

        const corps = await metarLePlusRecent(cible, await amont.text(), async () => {
            const r = await fetch(cible.toString(), { headers: { 'User-Agent': 'papabear56-meteo-relais/1.0' }, redirect: 'manual', signal: AbortSignal.timeout(2500) });
            return r.status === 200 ? r.text() : '';
        });
        const ttlCorps = metarAReverifier(cible, corps) ? Math.min(ttl, TTL_METAR_ANCIEN_SEC) : ttl;
        // Une page HTML amont n'est jamais rendue telle quelle sous l'origine du relais : elle part en texte.
        const type = /text\/html|xhtml/i.test(typeAmont) ? 'text/plain; charset=utf-8' : typeAmont;
        const sortie = reponse(200, corps, type);
        sortie.headers.set('X-Cache', 'MISS');
        const estPageHtml = corps.trim().startsWith('<') && !corps.toLowerCase().includes('<?xml');
        if (!estPageHtml && !metarPerime(cible, corps)) {
            const aStocker = new Response(corps, {
                headers: {
                    'Content-Type': type,
                    'Cache-Control': `public, max-age=${ttlCorps}`,
                },
            });
            ctx.waitUntil(cache.put(cle, aStocker));
        }
        return sortie;
}
const NOTAM_BODY_MAX = 16 * 1024;
const NOTAM_ROUTE_MAX = 25;
const NOTAM_ZONES_MAX = 12;
// Budget commun des requêtes PIB envoyées à SOFIA par une demande NOTAM : avec la page du formulaire, on reste
// sous les 50 sous-requêtes du plan gratuit Cloudflare. Dans l'ordre : dossier de route, repli par tronçons,
// zones des points libres, dossiers de départ des branches ; au-delà, l'appel n'est pas fait et compte comme
// indisponible (audit du 06/12/2026, P2-2).
export const SOFIA_PIB_MAX = 48;
export const ATTENTES_RELANCE_SOFIA_MS = [1500, 3000];
export const ERREUR_QUOTA_SOFIA = 'SOFIA quota journalier atteint';
export function estQuotaSofia(status, texte) {
    return status === 400 && /s\S{1,8}quence du PIB/i.test(String(texte || '')) && /d\S{1,8}pass/i.test(String(texte || ''));
}
export async function avecRelancesSofia(essayer, attentes = ATTENTES_RELANCE_SOFIA_MS) {
    for (let i = 0; ; i++) {
        const r = await essayer();
        if (r.pib || r.status < 500 || i >= attentes.length) return r;
        await new Promise(ok => setTimeout(ok, attentes[i]));
    }
}
const isCodeNotam = (c) => { const s = String(c || '').toUpperCase(); return /^[A-Z][A-Z0-9]{3}$/.test(s) && !/^ZZ[A-Z]{2}$/.test(s); };
const borne = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
// SOFIA attend la durée de validité en HHMM (0001 à 9600) ; en minutes brutes il répond 500 (constaté le 30/10/2026).
export function dureeSofia(min) {
    const m = Math.min(96 * 60, Math.max(1, Math.round(Number(min)) || 1));
    return String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0');
}
export function validerParamsNotam(brut) {
    const p = (brut && typeof brut === 'object') ? brut : {};
    const route = (Array.isArray(p.route) ? p.route : []).filter(isCodeNotam).map(c => String(c).toUpperCase());
    if (route.length < 1) return { erreur: 'route vide' };
    if (route.length > NOTAM_ROUTE_MAX) return { erreur: `route trop longue (max ${NOTAM_ROUTE_MAX})` };
    const legs = (Array.isArray(p.legs) ? p.legs : [])
        .filter(l => Array.isArray(l) && l.length === 2 && isCodeNotam(l[0]) && isCodeNotam(l[1]))
        .slice(0, NOTAM_ROUTE_MAX - 1)
        .map(([a, b]) => [String(a).toUpperCase(), String(b).toUpperCase()]);
    const dms = (v, re) => (typeof v === 'string' && re.test(v) ? v : null);
    let area = null;
    if (p.area) {
        const lat = dms(p.area.lat, /^\d{4}[NS]$/), long = dms(p.area.long, /^\d{5}[EW]$/);
        if (!lat || !long) return { erreur: 'zone invalide' };
        area = { lat, long, radiusNm: borne(p.area.radiusNm, 1, 100, 30) };
    }
    // N5 : cercles de zone qui couvrent les tronçons touchant un point libre, inconnu de SOFIA.
    // Le nombre est plafonné pour rester sous la limite de sous-requêtes du worker.
    const zones = (Array.isArray(p.zones) ? p.zones : [])
        .map(z => ({ lat: dms(z?.lat, /^\d{4}[NS]$/), long: dms(z?.long, /^\d{5}[EW]$/), radiusNm: borne(z?.radiusNm, 1, 100, 20) }))
        .filter(z => z.lat && z.long)
        .slice(0, Math.max(0, Math.min(NOTAM_ZONES_MAX, 40 - legs.length)));
    const validFrom = typeof p.validFrom === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(p.validFrom)
        ? p.validFrom : null;
    return {
        route, legs, area, zones, validFrom,
        durationMin: borne(p.durationMin, 1, 4320, 1200),
        flLower: borne(p.flLower, 0, 999, 0),
        flUpper: borne(p.flUpper, 0, 999, 999),
        widthNm: borne(p.widthNm, 1, 50, 15),
        radiusAdNm: borne(p.radiusAdNm, 1, 100, 30),
    };
}
async function pibNotam(request) {
    const SOFIA = 'https://sofia-briefing.aviation-civile.gouv.fr';
    const taille = Number(request.headers.get('content-length') || 0);
    if (taille > NOTAM_BODY_MAX) return reponse(413, JSON.stringify({ error: 'requete trop volumineuse' }), 'application/json');
    const texte = await request.text();
    if (texte.length > NOTAM_BODY_MAX) return reponse(413, JSON.stringify({ error: 'requete trop volumineuse' }), 'application/json');
    let brut;
    try { brut = JSON.parse(texte); } catch { return reponse(400, JSON.stringify({ error: 'JSON invalide' }), 'application/json'); }
    const params = validerParamsNotam(brut);
    if (params.erreur) return reponse(400, JSON.stringify({ error: params.erreur }), 'application/json');
    const isCode = isCodeNotam;
    const route = params.route;
    const page = await fetch(`${SOFIA}/sofia/pages/notamform.html`, { headers: { 'User-Agent': 'papabear56-meteo-relais/1.0' }, signal: AbortSignal.timeout(DELAI_SOFIA_MS) });
    const cookie = (page.headers.get('Set-Cookie') || '').split(';')[0];
    const body = new URLSearchParams({
        ':operation': params.area ? 'postAreaPibRequest' : 'postNarrowRoutePibRequest',
        'valid_from': params.validFrom || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        'duration': dureeSofia(params.durationMin),
        'traffic': 'V',
        'fl_lower': String(params.flLower ?? 0),
        'fl_upper': String(params.flUpper ?? 999),
        'width': String(params.widthNm),
        'radiusAD': String(params.radiusAdNm),
        'uuid': crypto.randomUUID(),
        'isFromSofia': 'true',
    });
    if (params.area) {
        body.set('lat', params.area.lat);
        body.set('long', params.area.long);
        body.set('radius', String(params.area.radiusNm));
    } else {
        route.forEach(c => body.append('route[]', c));
    }

    let pibRestants = SOFIA_PIB_MAX;
    let budgetRefus = false;
    const posterSofia = (corps) => {
        if (pibRestants <= 0) { budgetRefus = true; return Promise.reject(new Error('budget SOFIA épuisé')); }
        pibRestants--;
        return posterSofiaSansBudget(corps);
    };
    const posterSofiaSansBudget = (corps) => fetch(`${SOFIA}/sofia`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            ...(cookie ? { 'Cookie': cookie } : {}),
            'Referer': `${SOFIA}/sofia/pages/notamform.html`,
            'X-Requested-With': 'XMLHttpRequest',
            'Accept': 'application/json, text/javascript, */*; q=0.01',
            'User-Agent': 'papabear56-meteo-relais/1.0',
        },
        body: corps.toString(),
        signal: AbortSignal.timeout(DELAI_SOFIA_MS),
    });
    let quotaJour = false;
    const lirePib = async (res) => {
        const t = await res.text();
        if (estQuotaSofia(res.status, t)) quotaJour = true;
        if (res.status !== 200 || !t.trim().startsWith('{')) return null;
        return JSON.parse(JSON.parse(t)['status.message']);
    };
    const appelSofia = async () => {
        const { status, pib: pibLu } = await avecRelancesSofia(async () => {
            const res = await posterSofia(body);
            return { status: res.status, pib: await lirePib(res) };
        });
        if (!pibLu) throw new Error(quotaJour ? ERREUR_QUOTA_SOFIA : `SOFIA HTTP ${status}`);
        return pibLu;
    };
    const legPib = async (a, b) => {
        const lp = new URLSearchParams();
        for (const [k, v] of body.entries()) {
            if (k === 'route[]' || k === 'lat' || k === 'long' || k === 'radius') continue;
            if (k === ':operation') { lp.set(k, 'postNarrowRoutePibRequest'); continue; }
            lp.append(k, v);
        }
        lp.append('route[]', a); lp.append('route[]', b);
        return lirePib(await posterSofia(lp));
    };
    const zonePib = async (z) => {
        const zp = new URLSearchParams();
        for (const [k, v] of body.entries()) {
            if (k === 'route[]' || k === 'lat' || k === 'long' || k === 'radius') continue;
            zp.set(k, k === ':operation' ? 'postAreaPibRequest' : v);
        }
        zp.set('lat', z.lat); zp.set('long', z.long); zp.set('radius', String(z.radiusNm));
        return lirePib(await posterSofia(zp));
    };

    const inner = await appelSofia().catch(async (e) => {
        if (route.length < 2 || params.area || quotaJour) throw e;
        const chunks = await Promise.all(route.slice(0, -1).map((_, i) =>
            legPib(route[i], route[i + 1]).catch(() => null)));
        const valid = chunks.filter(c => c && c.listnotams);
        if (!valid.length) throw e;
        return mergePibChunks(valid);
    });
    if (!inner || !inner.listnotams) throw new Error('PIB sans listnotams');
    let pib = inner;
    if (params.zones.length && !params.area) {
        const zonesPib = await Promise.all(params.zones.map(z => zonePib(z).catch(() => null)));
        pib = ajouterZonesPib(inner, zonesPib);
        pib.zonesCouvertes = { demandees: params.zones.length, obtenues: zonesPib.filter(z => z?.listnotams).length };
    }
    const legs = params.legs;
    if (legs.length) {
        const dossiers = await Promise.all(legs.map(async ([a, b]) => {
            if (!isCode(a) || !isCode(b)) return [a, null];
            try {
                const leg = await legPib(a, b);
                const dep = {};
                let n = 0;
                for (const [cat, list] of Object.entries(leg?.listnotams?.ADDep || {}))
                    if (Array.isArray(list) && list.length) { dep[cat] = list; n += list.length; }
                return [a, n ? dep : {}];
            } catch { return [a, null]; }
        }));
        pib.waypointDossiers = Object.fromEntries(dossiers.filter(([a]) => a));
    }
    if (budgetRefus) pib.budgetSofiaAtteint = true; // seulement si une requête a vraiment été refusée
    return reponse(200, JSON.stringify(pib), 'application/json');
}

// Activité RTBA de toute la métropole (NOTAM AZBA), indépendante de la route : un dossier de zone SOFIA
// réduit aux NOTAM RTBA (worker/azba-filtre.mjs). Mis en cache 30 min : un seul appel SOFIA par
// demi-heure, quel que soit le nombre d'utilisateurs.
// Le dossier SOFIA pèse environ 3,4 Mo et met près de 30 s à venir : le dernier relevé est servi tout de suite
// et, s'il a plus de 30 min, rafraîchi en arrière-plan. Il reste en cache 6 h ; l'appli l'écarte après 12 h.
const AZBA_CLE_CACHE = 'https://sofia-briefing.aviation-civile.gouv.fr/prevol-cache/azba';
let _azbaRafraichissement = null;
async function azbaFrance(ctx) {
    const cache = caches.default;
    const cle = new Request(AZBA_CLE_CACHE, { method: 'GET' });
    const enCache = await cache.match(cle);
    if (enCache) {
        const corps = await enCache.text();
        let age = Infinity;
        try { age = Date.now() - Date.parse(JSON.parse(corps).fetchedAt); } catch { }
        if (!(age < AZBA_CACHE_SEC * 1000) && !_azbaRafraichissement) {
            _azbaRafraichissement = azbaReleve(cache, cle).catch(() => null).finally(() => { _azbaRafraichissement = null; });
            ctx.waitUntil(_azbaRafraichissement);
        }
        const sortie = reponse(200, corps, 'application/json');
        sortie.headers.set('X-Cache', age < AZBA_CACHE_SEC * 1000 ? 'HIT' : 'STALE');
        return sortie;
    }
    // Premier relevé : le calcul continue même si l'appli abandonne, pour que le cache soit rempli.
    const releve = azbaReleve(cache, cle);
    ctx.waitUntil(releve.catch(() => null));
    return reponse(200, await releve, 'application/json');
}
async function azbaReleve(cache, cle) {
    const SOFIA = 'https://sofia-briefing.aviation-civile.gouv.fr';
    const page = await fetch(`${SOFIA}/sofia/pages/notamform.html`, { headers: { 'User-Agent': 'papabear56-meteo-relais/1.0' }, signal: AbortSignal.timeout(DELAI_SOFIA_MS) });
    const cookie = (page.headers.get('Set-Cookie') || '').split(';')[0];
    const body = new URLSearchParams({
        ':operation': 'postAreaPibRequest',
        'valid_from': new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        'duration': dureeSofia(AZBA_DUREE_MIN),
        'traffic': 'V',
        'fl_lower': '0',
        'fl_upper': '999',
        'width': '15',
        'radiusAD': '30',
        'uuid': crypto.randomUUID(),
        'isFromSofia': 'true',
        'lat': AZBA_ZONE.lat,
        'long': AZBA_ZONE.long,
        'radius': String(AZBA_ZONE.radiusNm),
    });
    const res = await fetch(`${SOFIA}/sofia`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            ...(cookie ? { 'Cookie': cookie } : {}),
            'Referer': `${SOFIA}/sofia/pages/notamform.html`,
            'X-Requested-With': 'XMLHttpRequest',
            'Accept': 'application/json, text/javascript, */*; q=0.01',
            'User-Agent': 'papabear56-meteo-relais/1.0',
        },
        body: body.toString(),
        signal: AbortSignal.timeout(DELAI_SOFIA_AZBA_MS),
    });
    const t = await res.text();
    if (res.status !== 200 || !t.trim().startsWith('{')) throw new Error(`SOFIA HTTP ${res.status}`);
    const pib = JSON.parse(JSON.parse(t)['status.message']);
    if (!pib?.listnotams) throw new Error('PIB sans listnotams');
    const corps = JSON.stringify({ fetchedAt: new Date().toISOString(), source: 'SOFIA', notams: filtrerAzba(pib) });
    await cache.put(cle, new Response(corps, {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=21600' },
    })).catch(() => { });
    return corps;
}

// Carte Discord de la page de présentation : Discord ne sert pas son widget.json aux navigateurs
// (pas d'en-tête CORS). Le relais le lit, en cache 5 min, et ne renvoie que le nécessaire : ni avatar,
// ni identifiant. L'IP des visiteurs n'atteint donc jamais Discord.
const DISCORD_WIDGET = 'https://discord.com/api/guilds/597089320389574666/widget.json';
const TTL_DISCORD_SEC = 300;
export function resumeDiscord(d) {
    if (!d || typeof d !== 'object') return null;
    const texte = (v, max) => String(v ?? '').slice(0, max);
    return {
        name: texte(d.name, 60),
        presence_count: Math.max(0, d.presence_count | 0),
        channels: (Array.isArray(d.channels) ? d.channels : []).slice(0, 20)
            .map(s => ({ name: texte(s && s.name, 60), position: (s && s.position) | 0 })),
        members: (Array.isArray(d.members) ? d.members : []).slice(0, 20)
            .map(m => ({ username: texte(m && m.username, 40), status: ['online', 'idle', 'dnd'].includes(m && m.status) ? m.status : 'online' })),
    };
}
async function discordServeur(ctx) {
    const cache = caches.default;
    const cle = new Request(DISCORD_WIDGET, { method: 'GET' });
    const enCache = await cache.match(cle);
    if (enCache) {
        const sortie = reponse(200, enCache.body, 'application/json');
        sortie.headers.set('X-Cache', 'HIT');
        return sortie;
    }
    const amont = await fetch(DISCORD_WIDGET, { headers: { 'User-Agent': 'papabear56-meteo-relais/1.0' }, signal: AbortSignal.timeout(8000) });
    if (!amont.ok) return reponse(502, JSON.stringify({ error: `Discord HTTP ${amont.status}` }), 'application/json');
    const brut = await amont.json();
    memoriserInvite(ctx, inviteDiscord(brut));
    const resume = resumeDiscord(brut);
    if (!resume) return reponse(502, JSON.stringify({ error: 'reponse Discord illisible' }), 'application/json');
    const corps = JSON.stringify(resume);
    ctx.waitUntil(cache.put(cle, new Response(corps, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${TTL_DISCORD_SEC}` } })));
    const sortie = reponse(200, corps, 'application/json');
    sortie.headers.set('Cache-Control', `public, max-age=${TTL_DISCORD_SEC}`);
    return sortie;
}

// Bouton « Rejoindre » : l'invitation permanente porte le nom de son auteur (« PapaBear t'a invité(e) »).
// Celle du widget n'en a pas : Discord affiche alors « Vous avez été invité(e) à rejoindre Prevol ».
// Elle expire au bout de 24 h et Discord la renouvelle : le relais redirige vers celle du moment.
// Discord refuse par moments les appels venus de Cloudflare (adresses partagées, limite de requêtes) :
// le relais réessaie, puis reprend la dernière invitation lue (par ce bouton ou par la carte de l'accueil)
// tant qu'elle n'expire pas, et ne se rabat sur l'invitation permanente qu'en dernier recours.
const DISCORD_INVITE_PERMANENTE = 'https://discord.gg/dVsG5xhukp';
const CLE_INVITE = DISCORD_WIDGET + '?invite=1';
const CLE_INVITE_DERNIERE = DISCORD_WIDGET + '?invite=derniere';
const MARGE_INVITE_MS = 15 * 60 * 1000;
export function inviteDiscord(d) {
    const v = d && typeof d.instant_invite === 'string' ? d.instant_invite : '';
    return /^https:\/\/discord\.(com|gg)\/(invite\/)?[A-Za-z0-9-]{2,32}$/.test(v) ? v : null;
}
// Durée de vie à donner à la dernière invitation connue : jusqu'à 15 min avant son expiration.
// Expiration inconnue : 30 min seulement, l'invitation pouvant dater de près de 24 h.
export function dureeInviteSec(expiresAt, maintenant = Date.now()) {
    const fin = Date.parse(expiresAt || '');
    if (!Number.isFinite(fin)) return 1800;
    return Math.max(0, Math.floor((fin - MARGE_INVITE_MS - maintenant) / 1000));
}
async function lireWidgetInvite() {
    for (let essai = 0; essai < 2; essai++) {
        if (essai) await new Promise(r => setTimeout(r, 400));
        try {
            const amont = await fetch(DISCORD_WIDGET, { headers: { 'User-Agent': 'papabear56-meteo-relais/1.0' }, signal: AbortSignal.timeout(4000) });
            if (amont.ok) return inviteDiscord(await amont.json());
            if (amont.status !== 429 && amont.status < 500) return null;
        } catch { /* nouvel essai */ }
    }
    return null;
}
function memoriserInvite(ctx, invite) {
    if (!invite) return;
    const cache = caches.default;
    ctx.waitUntil((async () => {
        await cache.put(new Request(CLE_INVITE), new Response(invite, { headers: { 'Cache-Control': `public, max-age=${TTL_DISCORD_SEC}` } }));
        // Expiration lue auprès de Discord ; sans réponse, durée prudente.
        let expire = null;
        try {
            const code = invite.split('/').pop();
            const r = await fetch(`https://discord.com/api/v10/invites/${code}`, { headers: { 'User-Agent': 'papabear56-meteo-relais/1.0' }, signal: AbortSignal.timeout(4000) });
            if (r.ok) expire = (await r.json()).expires_at;
        } catch { /* durée prudente */ }
        const duree = dureeInviteSec(expire);
        if (duree > 60) await cache.put(new Request(CLE_INVITE_DERNIERE), new Response(invite, { headers: { 'Cache-Control': `public, max-age=${duree}` } }));
    })().catch(() => {}));
}
async function discordRejoindre(ctx) {
    const cache = caches.default;
    let source = 'cache';
    let cible = await cache.match(new Request(CLE_INVITE)).then(r => r && r.text(), () => null);
    if (!cible) {
        source = 'widget';
        cible = await lireWidgetInvite();
        if (cible) memoriserInvite(ctx, cible);
    }
    if (!cible) {
        source = 'derniere';
        cible = await cache.match(new Request(CLE_INVITE_DERNIERE)).then(r => r && r.text(), () => null);
    }
    if (!cible) source = 'secours';
    return new Response(null, { status: 302, headers: { Location: cible || DISCORD_INVITE_PERMANENTE, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Discord-Source': source } });
}

function reponse(statut, corps, type = 'text/plain') {
    return new Response(corps, { status: statut, headers: { ...CORS, 'Content-Type': type } });
}
