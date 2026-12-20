import { chargerJson } from './json-compresse.js';
import { idbGetAirports, idbPutAirports, AIRPORTS_DB_VERSION } from './db.js';

let AIRPORTS = [];

let AIRPORTS_BY_ICAO = new Map();

export const FICHIER_PROCHES = 'data/airports-proches.json';
export const EMPRISE_PROCHES = { minLat: 37, minLon: -10, maxLat: 56, maxLon: 15 };
const MARGE_DEG = 3;

let _partielle = false;
let _promesseComplete = null;

export function terrainsProches(liste) {
    const e = EMPRISE_PROCHES;
    return liste.filter(a => a.lat >= e.minLat && a.lat <= e.maxLat && a.lon >= e.minLon && a.lon <= e.maxLon);
}

function rebuildIndex() {
    const avant = AIRPORTS_BY_ICAO;
    AIRPORTS_BY_ICAO = new Map();
    for (const a of AIRPORTS) {
        if (a && a.icao) AIRPORTS_BY_ICAO.set(a.icao.toUpperCase(), a);
    }
    for (const [code, terrain] of avant) {
        if (terrain?.freeWp || !AIRPORTS_BY_ICAO.has(code)) AIRPORTS_BY_ICAO.set(code, terrain);
    }
}

function _poserBase(liste, partielle) {
    AIRPORTS = Array.isArray(liste) ? liste : [];
    _partielle = partielle;
    rebuildIndex();
}

export function baseCouvreZone(minLat, minLon, maxLat, maxLon) {
    if (!_partielle) return true;
    const e = EMPRISE_PROCHES;
    return minLat >= e.minLat && maxLat <= e.maxLat && minLon >= e.minLon && maxLon <= e.maxLon;
}

export function baseCouvrePoint(lat, lon) {
    if (!_partielle) return true;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    return baseCouvreZone(lat - MARGE_DEG, lon - MARGE_DEG, lat + MARGE_DEG, lon + MARGE_DEG);
}

export function baseCouvre(points) {
    if (!_partielle) return true;
    return points.filter(Boolean).every(p => {
        const t = typeof p === 'string' ? getAirportByICAO(p) : p;
        return !!t && baseCouvrePoint(t.lat, t.lon);
    });
}

export function basePartielle() {
    return _partielle;
}

const _urlVersion = (fichier) => `${fichier}?v=${AIRPORTS_DB_VERSION}`;

export function chargerBaseComplete() {
    if (AIRPORTS.length && !_partielle) return Promise.resolve(true);
    if (!_promesseComplete) {
        _promesseComplete = chargerJson(_urlVersion('data/airports.json')).then((data) => {
            if (!Array.isArray(data) || !data.length) throw new Error('base vide');
            _poserBase(data, false);
            idbPutAirports(AIRPORTS).catch(() => {});
            return true;
        }).catch((e) => {
            console.warn('Airports DB load failed:', e);
            return false;
        }).finally(() => { _promesseComplete = null; });
    }
    return _promesseComplete;
}

export async function assurerBase(points) {
    return baseCouvre(points) ? true : chargerBaseComplete();
}

export async function chargerBaseTerrains(points = null) {
    if (AIRPORTS.length) {
        rebuildIndex();
        return true;
    }
    const cached = await idbGetAirports();
    if (cached && cached.length > 0) {
        _poserBase(cached, false);
        return true;
    }
    if (points) {
        try {
            const proches = await chargerJson(_urlVersion(FICHIER_PROCHES));
            if (!AIRPORTS.length && Array.isArray(proches) && proches.length) _poserBase(proches, true);
        } catch (e) {
            console.warn('Terrains proches indisponibles :', e);
        }
        if (AIRPORTS.length && baseCouvre(points)) return true;
    }
    return (await chargerBaseComplete()) || AIRPORTS.length > 0;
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
