import { memoGet } from './core.js';
import { getOfficialDeclination } from './sia-data.js';

const _sessionCache = new Map();
const LS_KEY = 'magvar-cache-v2';
const LS_TTL_MS = 30 * 86400e3;

function _readLs() {
    try {
        const cache = JSON.parse(localStorage.getItem(LS_KEY)) || {};
        const now = Date.now();
        for (const k of Object.keys(cache)) {
            const ts = Number(cache[k]?.ts);
            if (!Number.isFinite(ts) || now - ts > LS_TTL_MS) delete cache[k];
        }
        return cache;
    } catch {
        return {};
    }
}

function _writeLs(key, dec) {
    try {
        const cache = _readLs();
        cache[key] = { v: dec, ts: Date.now() };
        localStorage.setItem(LS_KEY, JSON.stringify(cache));
    } catch {

    }
}

// coords {lat, lon} facultatives : repli WMM sur la position quand le point n'a pas d'OACI ou pas encore de
// coordonnées en mémoire (M8, audit 27/10 : la déclinaison valait 0, soit 1 à 2° d'erreur de cap en France)
export function getDeclinationForIcao(icao, coords = null) {
    const dec = _declinationForIcao(icao);
    if (dec != null) return dec;
    return coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lon)
        ? getMagneticDeclination(coords.lat, coords.lon) : 0;
}
function _declinationForIcao(icao) {
    if (!icao) return null;
    const key = String(icao).toUpperCase();

    if (_sessionCache.has(key)) return _sessionCache.get(key);
    const sia = getOfficialDeclination(key);
    if (typeof sia === 'number') {
        _sessionCache.set(key, sia);
        _writeLs(key, sia);
        return sia;
    }

    const lsCache = _readLs();
    if (typeof lsCache[key]?.v === 'number') {
        _sessionCache.set(key, lsCache[key].v);
        return lsCache[key].v;
    }
    _fetchAndCache(icao);
    return _sessionCache.get(key) ?? null;
}

export async function getDeclinationForIcaoAsync(icao) {
    if (!icao) return 0;
    const key = icao.toUpperCase();
    if (_sessionCache.has(key)) return _sessionCache.get(key);

    const sia = getOfficialDeclination(key);
    if (typeof sia === 'number') {
        _sessionCache.set(key, sia);
        _writeLs(key, sia);
        return sia;
    }

    const lsCache = _readLs();
    if (typeof lsCache[key]?.v === 'number') {
        _sessionCache.set(key, lsCache[key].v);
        return lsCache[key].v;
    }

    _fetchAndCache(icao);
    return _sessionCache.get(key) ?? 0;
}

function _getCoords(icao) {
    const memo = memoGet(icao);
    if (memo && typeof memo.lat === 'number') {
        return { lat: memo.lat, lon: memo.lon };
    }
    return { lat: null, lon: null };
}
function _fetchAndCache(icao) {
    if (!icao) return;
    const { lat, lon } = _getCoords(icao);
    if (lat == null || lon == null) return;
    try {
        if (typeof window !== 'undefined' && window.geomag && typeof window.geomag.field === 'function') {
            const result = window.geomag.field(lat, lon, 0);
            const dec = result?.declination;
            if (typeof dec === 'number' && !isNaN(dec)) {
                _writeLs(icao.toUpperCase(), dec);
                _sessionCache.set(icao.toUpperCase(), dec);
            }
        }
    } catch {
    }
}

export async function preloadDeclination(icao) {
    if (!icao) return;
    const key = icao.toUpperCase();
    if (_sessionCache.has(key)) return;
    const lsCache = _readLs();
    if (typeof lsCache[key]?.v === 'number') {
        _sessionCache.set(key, lsCache[key].v);
        return;
    }
    _fetchAndCache(icao);
}

export function getMagneticDeclination(lat, lon) {
    if (lat == null || lon == null) return 0;
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    if (_sessionCache.has(key)) return _sessionCache.get(key);
    const lsCache = _readLs();
    if (typeof lsCache[key]?.v === 'number') return lsCache[key].v;
    try {
        if (typeof window !== 'undefined' && window.geomag && typeof window.geomag.field === 'function') {
            const dec = window.geomag.field(lat, lon, 0)?.declination;
            if (typeof dec === 'number' && !isNaN(dec)) {
                _sessionCache.set(key, dec);
                _writeLs(key, dec);
                return dec;
            }
        }
    } catch {
    }
    return 0;
}

export function trueToMagnetic(trueHdg, lat, lon) {
    if (trueHdg == null) return null;
    const dec = getMagneticDeclination(lat, lon);
    return (((trueHdg - dec) % 360) + 360) % 360;
}

export function magneticToTrue(magHdg, lat, lon) {
    if (magHdg == null) return null;
    const dec = getMagneticDeclination(lat, lon);
    return (((magHdg + dec) % 360) + 360) % 360;
}

export function _clearSessionCache() {
    _sessionCache.clear();
}
export function injectMagvar(icao, dec) {
    if (!icao || typeof dec !== 'number' || isNaN(dec)) return;
    const key = icao.toUpperCase();
    _sessionCache.set(key, dec);
    _writeLs(key, dec);
}
