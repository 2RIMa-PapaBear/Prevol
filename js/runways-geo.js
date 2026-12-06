import { siaThresholds } from './sia-data.js';
import { loadBeRunways, beThresholds } from './runways-be.js';
import { idbOpen, idbGet, idbPut, creerStores } from './idb.js';

const CSV_URL = 'https://davidmegginson.github.io/ourairports-data/runways.csv';
const IDB_NAME = 'meteo-taf-cache';
const IDB_VERSION = 2;
const IDB_STORE = 'runways-geo';
let _thresholdsByIcao = null;
let _loadPromise = null;

function _idbOpen() { return idbOpen(IDB_NAME, IDB_VERSION, creerStores('sia-aux', IDB_STORE, 'openaip')); }
export const SEUILS_CSV_MS = 30 * 24 * 3600 * 1000;
function _idbGet(key) { return idbGet(_idbOpen, IDB_STORE, key); }
function _idbPut(key, value) { return idbPut(_idbOpen, IDB_STORE, key, value); }


function _parseCsv(csv) {
    const lines = csv.split('\n');
    const result = new Map();
    const header = _parseCsvLine(lines[0]);
    const idxIdent = header.indexOf('airport_ident');
    const idxLeDesig = header.indexOf('le_ident');
    const idxLeLat = header.indexOf('le_latitude_deg');
    const idxLeLon = header.indexOf('le_longitude_deg');
    const idxHeDesig = header.indexOf('he_ident');
    const idxHeLat = header.indexOf('he_latitude_deg');
    const idxHeLon = header.indexOf('he_longitude_deg');

    if (idxIdent < 0) return result;

    for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        if (!line || !line.includes(',')) continue;
        const cols = _parseCsvLine(line);
        const ident = cols[idxIdent];
        if (!ident || ident.length !== 4) continue;

        const leDesig = cols[idxLeDesig];
        const leLat = parseFloat(cols[idxLeLat]);
        const leLon = parseFloat(cols[idxLeLon]);
        const heDesig = cols[idxHeDesig];
        const heLat = parseFloat(cols[idxHeLat]);
        const heLon = parseFloat(cols[idxHeLon]);
        if (!isFinite(leLat) && !isFinite(heLat)) continue;

        if (!result.has(ident)) result.set(ident, []);
        result.get(ident).push({
            desig: leDesig || '', lat: leLat, lon: leLon,
            desig2: heDesig || '', lat2: heLat, lon2: heLon,
        });
    }
    return result;
}
function _parseCsvLine(line) {
    const cols = [];
    let cur = '', inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
            else inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
            cols.push(cur); cur = '';
        } else {
            cur += ch;
        }
    }
    cols.push(cur);
    return cols;
}
export async function loadRunwaysCsv() {
    if (_thresholdsByIcao) return _thresholdsByIcao;
    if (_loadPromise) return _loadPromise;

    _loadPromise = (async () => {
        // Seuils OurAirports gardés 30 jours, puis relus : un seuil étranger déplacé finit par être vu. La copie
        // ancienne (ou celle de l'ancien format, sans date) ne sert plus qu'en secours (audit du 06/12/2026).
        const CACHE_KEY = 'thresholds-v2';
        const cached = await _idbGet(CACHE_KEY);
        const ancienne = typeof cached?.csv === 'string' && cached.csv.length > 1000 ? cached.csv
            : await _idbGet('thresholds-v1').then(v => (typeof v === 'string' && v.length > 1000 ? v : null)).catch(() => null);
        if (ancienne && cached?.csv === ancienne && Date.now() - (cached.ts || 0) < SEUILS_CSV_MS) {
            _thresholdsByIcao = _parseCsv(ancienne);
            return _thresholdsByIcao;
        }
        const secours = () => {
            if (!ancienne) return null;
            _thresholdsByIcao = _parseCsv(ancienne);
            return _thresholdsByIcao;
        };
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 25000);
            const res = await fetch(CSV_URL, { signal: controller.signal });
            clearTimeout(timeoutId);
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const csv = await res.text();
            if (!csv || csv.length < 1000) return secours();
            _thresholdsByIcao = _parseCsv(csv);
            _idbPut(CACHE_KEY, { csv, ts: Date.now() });
            return _thresholdsByIcao;
        } catch (e) {
            console.warn('Runways CSV load failed:', e.message);
            return secours();
        }
    })();
    // Échec sans copie : pas mémorisé, l'appel suivant réessaie.
    const p = _loadPromise;
    p.then(r => { if (!r && _loadPromise === p) _loadPromise = null; });
    return p;
}
export async function getRunwayThresholds(icao) {
    if (!icao) return [];
    const sia = siaThresholds(icao);
    if (sia.length > 0) return sia;
    // Belgique et Luxembourg : seuils de l'AIP (AD 2.12) avant OurAirports.
    await loadBeRunways().catch(() => null);
    const be = beThresholds(icao);
    if (be.length > 0) return be;
    const map = await loadRunwaysCsv();
    if (!map) return [];
    return map.get(icao.toUpperCase()) || [];
}
export function runwaysGeoReady() {
    return _thresholdsByIcao !== null;
}
