import { airacInForce } from './sia-data.js';

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const RADIO_POINTS_URL = 'data/radio-points.json';
export const OBSTACLES_URL = 'data/obstacles.json';
export const LAYER_MIN_ZOOM = { vor: 6, 'vor-dme': 6, ndb: 6, dme: 6, tacan: 6, 'vor-tacan': 6, vrp: 6, obstacle: 10 };
export const LABEL_MIN_ZOOM = { vor: 7, 'vor-dme': 7, ndb: 7, dme: 7, tacan: 7, 'vor-tacan': 7, vrp: 11, obstacle: 13 };
export const LAYER_MAX_POINTS = { vor: 400, 'vor-dme': 400, ndb: 400, dme: 400, tacan: 400, 'vor-tacan': 400, vrp: 800, obstacle: 800 };
export const OBSTACLE_CATS = ['EOLIENNE', 'ANTENNE', 'CHEMINEE', 'CHATEAU_D_EAU', 'BATIMENT', 'AUTRE'];
export function classifyNavaid(freq, unit) {
    if (unit === 1) return 'NDB';
    if (unit === 2) return 'VOR';
    if (freq != null && freq >= 150 && freq <= 1100) return 'NDB';
    return 'VOR';
}
export function parseRadioPoints(json) {
    if (!json || !Array.isArray(json.navaids) || !Array.isArray(json.vrps)) return null;
    const SIA_KIND = { vor: 'vor', 'vor-dme': 'vor-dme', ndb: 'ndb', dme: 'dme', tacan: 'tacan', 'vor-tacan': 'vor-tacan' };
    const buckets = { vor: [], 'vor-dme': [], ndb: [], dme: [], tacan: [], 'vor-tacan': [], vrp: [] };
    for (const n of json.navaids) {
        const [type, ident, lat, lon, freq, unit, meta] = n;
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || !ident) continue;
        const it = {
            ident, lat, lon, freq: Number.isFinite(freq) ? freq : null, type,
            officialName: Array.isArray(meta) && meta[0] ? String(meta[0]) : null,
            rangeNm: Array.isArray(meta) && Number.isFinite(meta[1]) ? meta[1] : null,
        };
        const k = SIA_KIND[type] ?? (classifyNavaid(freq, unit) === 'NDB' ? 'ndb' : 'vor');
        buckets[k].push(it);
    }
    const { vrp } = buckets;
    for (const v of json.vrps) {
        const [name, lat, lon, cc, desc] = v;
        if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        vrp.push({ name: String(name), lat, lon, cc: cc || '', desc: desc || null, sia: cc === 'FR' && !!desc });
    }
    return {
        ...buckets, generatedAt: json.generatedAt || '', counts: json.counts || {},
        siaAirac: json.siaAirac || '', siaVrpAirac: json.siaVrpAirac || '',
    };
}
export function airacCacheOk(parsed, keys, nowMs) {
    if (!parsed) return false;
    const ref = airacInForce(nowMs ?? Date.now());
    return keys.every(k => !parsed[k] || !(parsed[k] < ref));
}
export function filterBbox(items, west, south, east, north) {
    if (east >= west) {
        return items.filter(p => p.lat >= south && p.lat <= north && p.lon >= west && p.lon <= east);
    }
    return items.filter(p => p.lat >= south && p.lat <= north
        && (p.lon >= west || p.lon <= east));
}
export function visibleKinds(zoom) {
    return {
        vor: zoom >= LAYER_MIN_ZOOM.vor,
        'vor-dme': zoom >= LAYER_MIN_ZOOM['vor-dme'],
        ndb: zoom >= LAYER_MIN_ZOOM.ndb,
        dme: zoom >= LAYER_MIN_ZOOM.dme,
        tacan: zoom >= LAYER_MIN_ZOOM.tacan,
        'vor-tacan': zoom >= LAYER_MIN_ZOOM['vor-tacan'],
        vrp: zoom >= LAYER_MIN_ZOOM.vrp,
        obstacle: zoom >= LAYER_MIN_ZOOM.obstacle,
    };
}
export function formatFreq(freq, unit) {
    if (freq == null) return '';
    // VHF toujours au format XXX.XX MHz
    return unit === 1 ? `${freq} kHz` : `${(+freq).toFixed(2)} MHz`;
}
export function parseObstacles(json) {
    if (!json || !Array.isArray(json.obstacles)) return null;
    const obstacles = [];
    for (const [cat, lat, lon, hFt, elevFt, lgt, name, type] of json.obstacles) {
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const c = Number.isFinite(+cat) ? Math.min(5, Math.max(0, +cat)) : 5;
        obstacles.push({
            cat: c, lat, lon,
            hFt: Number.isFinite(+hFt) && +hFt > 0 ? Math.round(+hFt) : null,
            elevFt: Number.isFinite(+elevFt) ? Math.round(+elevFt) : null,
            lgt: lgt === 1 || lgt === true ? 1 : 0,
            name: name ? String(name) : '',
            type: type ? String(type) : '',
        });
    }
    return { obstacles, generatedAt: json.generatedAt || '', airac: json.airac || '' };
}
const IDB_NAME = 'radio-points-cache';
const IDB_STORE = 'world';

function _openDB() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') return reject(new Error('IDB indisponible'));
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function _idbGet(key = RP_CACHE_KEY) {
    try {
        const db = await _openDB();
        return await new Promise((resolve, reject) => {
            const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key);
            req.onsuccess = () => { db.close(); resolve(req.result || null); };
            req.onerror = () => { db.close(); resolve(null); };
        });
    } catch { return null; }
}

async function _idbPut(entry, key = RP_CACHE_KEY) {
    try {
        const db = await _openDB();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).put(entry, key);
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onerror = () => { db.close(); resolve(); };
        });
    } catch {  }
}
const RP_CACHE_KEY = 'data-v6';
const _idbGetObstacles = () => _idbGet('obstacles-sia2');
const _idbPutObstacles = (entry) => _idbPut(entry, 'obstacles-sia2');
export async function loadRadioPoints(opts = {}) {
    const doFetch = opts.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
    const now = opts.now ?? Date.now();

    const cached = await _idbGet();
    if (cached?.parsed && (now - cached.ts) < WEEK_MS
        && airacCacheOk(cached.parsed, ['siaAirac', 'siaVrpAirac'], now)) {
        return { ...cached.parsed, stale: false };
    }

    if (!doFetch) return cached?.parsed ? { ...cached.parsed, stale: true } : null;
    try {
        const bust = (now - (cached?.ts ?? 0)) >= WEEK_MS ? `?t=${now}` : '';
        const res = await doFetch(RADIO_POINTS_URL + bust, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const parsed = parseRadioPoints(await res.json());
        if (!parsed) throw new Error('format inattendu');
        await _idbPut({ parsed, ts: now });
        return { ...parsed, stale: false };
    } catch {
        return cached?.parsed ? { ...cached.parsed, stale: true } : null;
    }
}
export async function loadObstacles(opts = {}) {
    const doFetch = opts.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
    const now = opts.now ?? Date.now();

    const cached = await _idbGetObstacles();
    if (cached?.parsed && (now - cached.ts) < WEEK_MS
        && airacCacheOk(cached.parsed, ['airac'], now)) {
        return { ...cached.parsed, stale: false };
    }
    if (!doFetch) return cached?.parsed ? { ...cached.parsed, stale: true } : null;
    try {
        const bust = (now - (cached?.ts ?? 0)) >= WEEK_MS ? `?t=${now}` : '';
        const res = await doFetch(OBSTACLES_URL + bust, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const parsed = parseObstacles(await res.json());
        if (!parsed) throw new Error('format inattendu');
        await _idbPutObstacles({ parsed, ts: now });
        return { ...parsed, stale: false };
    } catch {
        return cached?.parsed ? { ...cached.parsed, stale: true } : null;
    }
}
