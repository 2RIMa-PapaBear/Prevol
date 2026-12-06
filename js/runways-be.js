// Pistes des aérodromes de l'AIP belge (AD 2.12, Luxembourg compris) : data/be-runways.json, produit par
// scripts/fetch-runways-be.mjs, même format que data/sia-runways.json. Elles passent avant openAIP et
// OurAirports pour l'affichage (Info terrain) et le dessin des pistes sur la carte. Un terrain dont l'AIP ne
// publie pas les seuils (EBSH, pistes en herbe) n'a pas de piste dessinée : sa position serait inventée.
import { idbOpen, idbGet, idbPut, creerStores } from './idb.js';
import { chargerJson } from './json-compresse.js';

const IDB_NAME = 'meteo-taf-cache';
const IDB_VERSION = 2;
const IDB_STORE = 'sia-aux';
const TTL_MS = 7 * 24 * 3600 * 1000;
const CLE = 'be-runways:v1';
let _items = null;
let _airac = null;
let _promesse = null;

function _idbOpen() { return idbOpen(IDB_NAME, IDB_VERSION, creerStores(IDB_STORE, 'runways-geo', 'openaip')); }

export function loadBeRunways() {
    if (_items) return Promise.resolve(_items);
    _promesse ??= (async () => {
        let data = null;
        if (typeof document === 'undefined') {
            try {
                const { default: fs } = await import('node:fs');
                data = JSON.parse(fs.readFileSync(new URL('../data/be-runways.json', import.meta.url), 'utf8'));
            } catch { data = null; }
        } else {
            const cache = await idbGet(_idbOpen, IDB_STORE, CLE).catch(() => null);
            if (cache?.data && Date.now() - cache.ts < TTL_MS) data = cache.data;
            else {
                try {
                    data = await chargerJson(`data/be-runways.json?t=${cache?.ts || 0}`, { signal: AbortSignal.timeout(10000) });
                    idbPut(_idbOpen, IDB_STORE, CLE, { ts: Date.now(), data });
                } catch { data = cache?.data || null; }
            }
        }
        _items = data?.items || {};
        _airac = data?.airac || null;
        return _items;
    })();
    return _promesse;
}

const _belge = (icao) => /^E[BL][A-Z]{2}$/.test(String(icao || '').toUpperCase());
export function getBeRunways(icao) {
    if (!_items || !_belge(icao)) return null;
    return _items[String(icao).toUpperCase()] || null;
}
export function getBeRunwaysAirac() { return _airac; }

// Seuils au format de siaThresholds (js/sia-data.js) : seulement les pistes dont l'AIP donne les deux seuils.
export function beThresholds(icao) {
    const out = [];
    for (const r of getBeRunways(icao) || []) {
        if (!Number.isFinite(r.t1?.lat) || !Number.isFinite(r.t1?.lon) || !Number.isFinite(r.t2?.lat) || !Number.isFinite(r.t2?.lon)) continue;
        out.push({ lat: r.t1.lat, lon: r.t1.lon, lat2: r.t2.lat, lon2: r.t2.lon, desig: r.t1.id, desig2: r.t2.id, be: true });
    }
    return out;
}
// Pistes publiées par l'AIP belge sans position : la carte n'en dessine aucune (pas de croquis inventé).
export function bePistesSansPosition(icao) {
    const l = getBeRunways(icao);
    return !!(l?.length) && beThresholds(icao).length === 0;
}

export function _importForTests(items) { _items = items || {}; _promesse = Promise.resolve(_items); }
