import { chargerJson } from './json-compresse.js';
import { idbGetAirports, idbPutAirports, AIRPORTS_DB_VERSION } from './db.js';

let AIRPORTS = [];

let AIRPORTS_BY_ICAO = new Map();

function rebuildIndex() {
    const inDb = new Set(AIRPORTS.map(a => a && a.icao && a.icao.toUpperCase()));
    const runtimeKeep = [];
    for (const [k, v] of AIRPORTS_BY_ICAO) {
        if (!inDb.has(k)) runtimeKeep.push([k, v]);
    }
    AIRPORTS_BY_ICAO = new Map();
    for (const a of AIRPORTS) {
        if (a && a.icao) AIRPORTS_BY_ICAO.set(a.icao.toUpperCase(), a);
    }
    for (const [k, v] of runtimeKeep) {
        if (!AIRPORTS_BY_ICAO.has(k)) AIRPORTS_BY_ICAO.set(k, v);
    }
}

export async function chargerBaseTerrains() {
    const cached = await idbGetAirports();
    if (cached && cached.length > 0) {
        AIRPORTS = cached;
        rebuildIndex();
        return true;
    }

    try {
        const data = await chargerJson(`data/airports.json?v=${AIRPORTS_DB_VERSION}`);
        AIRPORTS = Array.isArray(data) ? data : [];
        rebuildIndex();

        idbPutAirports(AIRPORTS).catch(() => {});
        return true;
    } catch (e) {
        console.warn('Airports DB load failed:', e);
        AIRPORTS = [];
        rebuildIndex();
        return false;
    }
}

export function tousLesTerrains() {
    return AIRPORTS;
}

export function getAirportByICAO(icao) {
    if (!icao) return null;
    return AIRPORTS_BY_ICAO.get(icao.toUpperCase()) || null;
}

export function getAirportsInBbox(minLat, minLon, maxLat, maxLon) {
    return AIRPORTS
        .filter(a =>
            a.lat >= minLat && a.lat <= maxLat &&
            a.lon >= minLon && a.lon <= maxLon &&
            (a.longestRunway || 0) >= 1000
        )
        .map(a => ({ icao: a.icao, name: a.name, lat: a.lat, lon: a.lon }));
}

export function getAirportsByName(q, limit = 40) {
    const s = String(q || '').trim().toUpperCase();
    if (s.length < 2) return [];
    const out = [];
    for (const a of AIRPORTS) {
        if (!a?.icao) continue;
        if (a.icao.toUpperCase().includes(s) || String(a.name || '').toUpperCase().includes(s)) {
            out.push({ icao: a.icao, name: a.name, lat: a.lat, lon: a.lon });
            if (out.length >= limit) break;
        }
    }
    return out;
}

export function enrichAirport(icao, enriched) {
    if (!icao || !enriched) return;
    const key = icao.toUpperCase();
    const existing = AIRPORTS_BY_ICAO.get(key) || {};

    AIRPORTS_BY_ICAO.set(key, { ...existing, ...enriched, icao: key });
}

export function forgetAirport(icao) {
    if (!icao) return;
    const key = icao.toUpperCase();
    AIRPORTS_BY_ICAO.delete(key);
    const i = AIRPORTS.findIndex(a => a && a.icao && a.icao.toUpperCase() === key);
    if (i >= 0) AIRPORTS.splice(i, 1);
}
