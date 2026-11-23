import { idbOpen, idbGet, idbPut, creerStores } from './idb.js';
const LIST_URL = () => 'data/icarus.json';
const CACHE_TTL_MS = 24 * 3600 * 1000;
const IDB_NAME = 'prevol-cache';
const IDB_STORE = 'cache';
function _idb() { return idbOpen(IDB_NAME, 1, creerStores(IDB_STORE)); }
function _idbGet(key) { return idbGet(_idb, IDB_STORE, key); }
function _idbPut(key, val) { return idbPut(_idb, IDB_STORE, key, val); }

let _index = null;
export async function loadIcarusIndex() {
    const key = 'icarus:index';
    const hit = await _idbGet(key);
    if (hit?.data?.icaos && Date.now() - hit.ts < CACHE_TTL_MS) { _index = hit.data; return _index; }
    try {
        const r = await fetch(LIST_URL() + '?t=' + (hit?.ts || 0), { signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const data = await r.json();
        if (!data?.icaos || !Object.keys(data.icaos).length) throw new Error('index Icarus vide');
        await _idbPut(key, { ts: Date.now(), data });
        _index = data;
        return _index;
    } catch (e) {
        console.warn('Index Icarus indisponible :', e.message);
        _index = hit?.data ?? null;
        return _index;
    }
}
export function icarusEntry(icao) {
    const c = String(icao || '').toUpperCase();
    return (c && _index?.icaos?.[c]) || null;
}
export function hasIcarus(icao) {
    return !!icarusEntry(icao);
}
export function _setIcarusIndexForTests(data) { _index = data; }
