const IDB_NAME = 'meteo-taf-cache';
const IDB_VERSION = 1;
const IDB_STORE = 'sia-aux';
const TTL_MS = 7 * 24 * 3600 * 1000;

let _runways = null;
let _airfields = null;
let _byCode = null;
let _auxAirac = null;
let _loadPromise = null;
function _idbOpen() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') return reject(new Error('IDB indisponible'));
        const req = indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
            ['runways-geo', 'openaip'].forEach(s => {
                if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
            });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
function _idbGet(key) {
    return _idbOpen().then(db => new Promise(resolve => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
    })).catch(() => null);
}
function _idbPut(key, value) {
    return _idbOpen().then(db => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put({ ts: Date.now(), data: value }, key);
    }).catch(() => {});
}
export async function loadSiaAux() {
    if (_runways && _airfields) return { runways: _runways, airfields: _airfields };
    _loadPromise ??= (async () => {
        if (typeof document === 'undefined') {
            try {
                const { default: fs } = await import('node:fs');
                const { default: path } = await import('node:path');
                const { fileURLToPath } = await import('node:url');
                const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
                _runways = JSON.parse(fs.readFileSync(path.join(root, 'data', 'sia-runways.json'), 'utf8')).items || {};
                const af = JSON.parse(fs.readFileSync(path.join(root, 'data', 'sia-airfields.json'), 'utf8'));
                _airfields = Array.isArray(af?.items) ? af.items : [];
                _auxAirac = af?.airac || null;
                _byCode = new Map(_airfields.map(t => [t.code, t]));
                return { runways: _runways, airfields: _airfields };
            } catch { return { runways: {}, airfields: [] }; }
        }
        const use = async (key, file) => {
            const cached = await _idbGet(key);
            if (cached?.data && Date.now() - cached.ts < TTL_MS
                && !(cached.data.airac && cached.data.airac < airacInForce())) return cached.data;
            try {
                const res = await fetch(`${file}?t=${cached?.ts || 0}`, { signal: AbortSignal.timeout(10000) });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                _idbPut(key, data);
                return data;
            } catch {
                return cached?.data || null;
            }
        };
        const [rw, af] = await Promise.all([
            use('sia-runways:v2', 'data/sia-runways.json'),
            use('sia-airfields:v2', 'data/sia-airfields.json'),
        ]);
        _runways = rw?.items || {};
        _airfields = Array.isArray(af?.items) ? af.items : [];
        _auxAirac = af?.airac || null;
        _byCode = new Map(_airfields.map(t => [t.code, t]));
        return { runways: _runways, airfields: _airfields };
    })();
    return _loadPromise;
}
export function getSiaRunways(icao) {
    if (!icao || !_runways) return null;
    return _runways[String(icao).toUpperCase()] || null;
}
export function siaRunwayFor(icao, rwyName) {
    const list = getSiaRunways(icao);
    if (!list || !rwyName) return null;
    const n = String(rwyName).toUpperCase().split('/')[0].trim();
    return list.find(r => r.d.split('/').some(x => x.trim() === n)) || null;
}
export function getSiaAuxAirac() {
    return _auxAirac;
}
export function airacCycleInfo(airacDateStr, nowMs = Date.now()) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(airacDateStr || ''));
    if (!m) return null;
    const effectiveMs = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    const nextMs = effectiveMs + 28 * 86400e3;
    return { effectiveMs, nextMs, expired: nowMs >= nextMs };
}
export const AIRAC_ANCHOR_MS = Date.UTC(2026, 6, 9);
export const AIRAC_DAY_MS = 28 * 86400e3;

export function airacInForce(nowMs = Date.now()) {
    const k = Math.max(0, Math.floor((nowMs - AIRAC_ANCHOR_MS) / AIRAC_DAY_MS));
    return new Date(AIRAC_ANCHOR_MS + k * AIRAC_DAY_MS).toISOString().slice(0, 10);
}
export function getSiaAirfield(icao) {
    if (!icao || !_byCode) return null;
    return _byCode.get(String(icao).toUpperCase()) || null;
}
export function getOfficialDeclination(icao) {
    const af = getSiaAirfield(icao);
    return af && typeof af.magVar === 'number' ? af.magVar : null;
}
export function siaRunwayLengthFt(icao, rwyName) {
    const r = siaRunwayFor(icao, rwyName) || (getSiaRunways(icao) || []).find(r => r.main) || null;
    return r && typeof r.len === 'number' ? Math.round(r.len * 3.28084) : null;
}
function _distM(a, b) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}
// Distances déclarées par QFU (AIP AD 2.13) ; à défaut, longueur physique, LDA diminuée du seuil décalé (audit 07/11, C-17).
export function siaDeclaredDistances(icao, rwyName) {
    if (!rwyName) return null;
    const want = String(rwyName).toUpperCase().split('/')[0].trim();
    const r = siaRunwayFor(icao, want);
    if (!r || typeof r.len !== 'number') return null;
    const thr = [r.t1, r.t2].find(t => t && String(t.id).toUpperCase() === want) || null;
    const dispM = thr?.d && Number.isFinite(thr.lat) && Number.isFinite(thr.d.lat) ? Math.round(_distM(thr, thr.d)) : 0;
    const dd = thr?.dd || {};
    const fb = { tora: r.len, toda: r.len, asda: r.len, lda: Math.max(0, r.len - dispM) };
    const out = { rwy: want, lenM: r.len, dispM, notam: {} };
    const missing = [];
    for (const k of ['tora', 'toda', 'asda', 'lda']) {
        if (Number.isFinite(dd[k]) && dd[k] > 0) out[k] = dd[k];
        else { out[k] = fb[k]; missing.push(k); }
    }
    out.source = missing.length === 0 ? 'declared' : (missing.length === 4 ? 'physical' : 'partial');
    out.missing = missing;
    return out;
}
export function siaSurfaceCode(surf) {
    const s = String(surf || '').toLowerCase();
    if (!s) return null;
    if (/herbe|grass/.test(s)) return 'GRS';
    if (/non rev|terre|gravier|sable/.test(s)) return 'GRV';
    if (/rev|macadam|béton|bitum|concre|asph|durm|pav/.test(s)) return 'ASP';
    return null;
}
export function siaThresholds(icao) {
    const list = getSiaRunways(icao);
    if (!list) return [];
    const out = [];
    for (const r of list) {
        if (!r.t1 || !r.t2) continue;
        out.push({ lat: r.t1.lat, lon: r.t1.lon, lat2: r.t2.lat, lon2: r.t2.lon, desig: r.t1.id, desig2: r.t2.id, sia: true });
    }
    return out;
}
export function _importForTests(runways, airfields) {
    _runways = runways || {};
    _airfields = Array.isArray(airfields) ? airfields : [];
    _byCode = new Map(_airfields.map(t => [t.code, t]));
}
