import { config } from './config.js';
import { state, escapeHtml } from './core.js';
import { getServiceFreq } from './freq-sia.js';
import { horLabel, MAX_BASE_FT, isRdpZone } from './airspace-profile.js';
import { bigDataUrl } from './data-base.js';
import { FICHIER_CELLULES_VIDES, decoderVides } from './cellules-vides.js';
import { getCurrentNotams, getLastNotamFetchTs } from './notam.js';
import { getAzbaNotams, getAzbaReleveA, demarrerAzba } from './azba-source.js';
// NOTAM qui allument les zones : le dossier de la route (s'il est chargé) et l'activité RTBA nationale
// (NOTAM AZBA, quelle que soit la route), sans doublon.
function _notamsZones() {
    const dossier = getCurrentNotams();
    const azba = getAzbaNotams();
    if (!azba.length) return dossier;
    const vus = new Set(dossier.map(n => `${n.series}${n.number}/${n.year}`));
    return dossier.concat(azba.filter(n => !vus.has(`${n.series}${n.number}/${n.year}`)));
}
import { zoneActivation, zoneActiveToday, zoneActivationDetails } from './azba.js';
import { airacInForce } from './sia-data.js';
import { zonePPermanente, routeTraverseAnneau } from './route-zones.js';
// Points [lat, lon] du plan de vol tracé sur la carte (route-weather.js), ou null sans plan de vol.
function _routePts() {
    const pts = typeof window !== 'undefined' ? window.__routePts : null;
    return Array.isArray(pts) && pts.length >= 2 ? pts : null;
}

export const RDP_COLOR = '#DC2626';
const BASE_URL = 'https://api.core.openaip.net/api/airspaces';

const IDB_NAME = 'openaip-cache';
const IDB_STORE = 'airspaces';
const IDB_VERSION = 1;
const TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_ZOOM = 4;
const MAX_VIEW_CELLS = 300;

export { MAX_BASE_FT };
const TYPE_MAP = {
    0:  'OTHER',
    1:  'RESTRICTED',
    2:  'DANGER',
    3:  'PROHIBITED',
    4:  'CTR',
    5:  'TMZ',
    6:  'RMZ',
    7:  'TMA',
    8:  'TMA',
    9:  'TMA',
    10: 'OTHER',
    11: 'OTHER',
    12: 'OTHER',
    13: 'ATZ',
    14: 'ATZ',
    15: 'GLIDER',
    16: 'DANGER',
    17: 'PROHIBITED',
    18: 'RESTRICTED',
    19: 'RESTRICTED',
    20: 'RESTRICTED',
    21: 'RESTRICTED',
    22: 'RESTRICTED',
    23: 'ATZ',
    24: 'ATZ',
    25: 'RESTRICTED',
    26: 'CTA',
    27: 'OTHER',
    28: 'DROP',
    29: 'RESTRICTED',
    30: 'OTHER',
    31: 'OTHER',
    32: 'OTHER',
    33: 'SIV',
    34: 'CTA',
    35: 'OTHER',
    36: 'CTR',
};
const TMA_LABELS_ON = false;
const SIA_TYPE_MAP = {
    4:  'CTR',
    5:  'TMA',
    34: 'CTA',
    33: 'SIV',
    6:  'ATZ',
    3:  'PROHIBITED',
    15: 'RESTRICTED',
    2:  'DANGER',
    1:  'DROP',
    14: 'GLIDER',
    11: 'TMZ',
    12: 'RMZ',
};

const ICAO_CLASS_MAP = {
    0: 'A',
    1: 'B',
    2: 'C',
    3: 'D',
    4: 'E',
    5: 'F',
    6: 'G',
    7: 'SPECIAL',
    8: 'NA',
};

// Opacité de l'aplat d'une zone sélectionnée (clic sur la carte ou dans le panneau Route).
export const ZONE_HIGHLIGHT_FILL = 0.22;
// Zone R/D/P active maintenant d'après le dossier NOTAM (AZBA comprises) : elle « s'allume »,
// aplat rouge plus franc et halo (classe CSS zone-allumee).
export const ZONE_ACTIVE_FILL = 0.32;
export const AIRSPACE_STYLE = {
    CTR:    { color: '#3B82F6', fill: 'rgba(59,130,246,0.10)', weight: 2, label: 'CTR',
              line: '#1A1A1A', lineW: 1.2, bandW: 12,
              dashArray: '14 5' },
    TMA:    { color: '#3B82F6', fill: 'rgba(59,130,246,0.10)', weight: 2, label: 'TMA',
              line: '#1A1A1A', lineW: 1.2, bandW: 12 },
    CTA:    { color: '#3B82F6', fill: 'rgba(59,130,246,0.10)', weight: 1.5, label: 'CTA',
              line: '#1A1A1A', lineW: 1.2, bandW: 10 },
    ATZ:    { color: '#FBBF24', fill: 'rgba(251,191,36,0.08)', weight: 1.2, label: 'ATZ' },
    ACRO:   { color: '#A855F7', fill: 'rgba(168,85,247,0.08)', weight: 1, label: 'Voltige' },
    'A':    { color: '#DC2626', fill: 'rgba(220,38,38,0.10)',  weight: 1.5, label: 'A',
              line: '#DC2626', lineW: 1.2, slashes: true },
    'B':    { color: '#DC2626', fill: 'rgba(220,38,38,0.10)',  weight: 1.5, label: 'B',
              line: '#DC2626', lineW: 1.2, slashes: true },
    'C':    { color: '#F97316', fill: 'rgba(249,115,22,0.10)', weight: 1.5, label: 'C',
              line: '#F97316', lineW: 1.2, slashes: true },
    'D':    { color: '#FBBF24', fill: 'rgba(251,191,36,0.10)', weight: 1.5, label: 'D' },
    'E':    { color: '#38BDF8', fill: 'rgba(56,189,248,0.06)', weight: 1, label: 'E' },
    'G':    { color: '#94A3B8', fill: 'rgba(148,163,184,0.04)', weight: 0.8, label: 'G' },
    RMZ:    { color: '#1A1A1A', fill: 'rgba(26,26,26,0.06)', weight: 1.5, label: 'RMZ',
              line: '#1A1A1A', lineW: 2.4, dashArray: '5 5 14 5' },
    TMZ:    { color: '#1A1A1A', fill: 'rgba(26,26,26,0.06)', weight: 1.5, label: 'TMZ',
              line: '#1A1A1A', lineW: 2.4, dashArray: '5 5 14 5' },
    'GLIDER': { color: '#4ADE80', fill: 'rgba(74,222,128,0.08)', weight: 1, label: 'Planel' },
    'DROP': { color: '#94A3B8', fill: 'rgba(148,163,184,0.08)', weight: 1, label: 'Parachut.' },
    'RESTRICTED': { color: RDP_COLOR, fill: 'rgba(220,38,38,0.18)', weight: 2, label: 'Réglementée',
              line: RDP_COLOR, lineW: 1.2, slashes: true },
    'DANGER': { color: RDP_COLOR, fill: 'rgba(220,38,38,0.12)', weight: 2, label: 'Dangereuse',
              line: RDP_COLOR, lineW: 1.2, slashes: true },
    'PROHIBITED': { color: RDP_COLOR, fill: 'rgba(220,38,38,0.25)', weight: 2.5, label: 'Interdite',
              line: '#DC2626', lineW: 1.2, crosses: true },
    'SIV':   { color: '#2B5D34', fill: 'rgba(43,93,52,0.07)', weight: 2.5, label: 'SIV',
              line: '#2B5D34', lineW: 4, dashArray: '3 7.5' },
    'OTHER': { color: '#94A3B8', fill: 'rgba(148,163,184,0.06)', weight: 1, label: '?' },
};
export const AIRSPACE_GROUPS = {
    ctr:    { kinds: ['CTR'], label: 'CTR', en: 'CTR', color: '#3B82F6' },
    tma:    { kinds: ['TMA'], label: 'TMA', en: 'TMA', color: '#3B82F6' },
    siv:    { kinds: ['SIV'], label: 'SIV', en: 'SIV', color: '#2B5D34' },
    atz:    { kinds: ['ATZ'], label: 'ATZ', en: 'ATZ', color: '#FBBF24' },
    rpd:    { kinds: ['RESTRICTED', 'PROHIBITED', 'DANGER', 'DROP'], label: 'Zones R · P · D', en: 'R · P · D areas', color: RDP_COLOR },
    tmz:    { kinds: ['TMZ', 'RMZ'], label: 'TMZ / RMZ', en: 'TMZ / RMZ', color: '#1A1A1A' },
    autres: { kinds: ['GLIDER', 'ACRO', 'OTHER'], label: 'Planeurs & autres', en: 'Glider & others', color: '#4ADE80' },
};
const _KIND_TO_GROUP = (() => {
    const m = {};
    for (const [g, def] of Object.entries(AIRSPACE_GROUPS)) for (const k of def.kinds) m[k] = g;
    return m;
})();

function _openDB() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') return reject(new Error('IDB indisponible'));
        const req = indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);

        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function _idbGet(key) {
    try {
        const db = await _openDB();
        return await new Promise((resolve) => {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const req = tx.objectStore(IDB_STORE).get(key);
            req.onsuccess = () => { db.close(); resolve(req.result || null); };
            req.onerror = () => { db.close(); resolve(null); };
        });
    } catch { return null; }
}

async function _idbPut(key, data) {
    try {
        const db = await _openDB();
        await new Promise((resolve) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).put({ data, ts: Date.now() }, key);
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onerror = () => { db.close(); resolve(); };
        });
    } catch {   }
}

function _bboxKey(minLat, minLon, maxLat, maxLon) {
    const r = (x) => Math.round(x * 2) / 2;
    return `bbox_${r(minLat)}_${r(minLon)}_${r(maxLat)}_${r(maxLon)}`;
}
let _oaQueue = Promise.resolve();
let _oaLastReq = 0;
const OA_MIN_SPACING_MS = 1500;
const OA_BACKOFF_MS = 20000;
const CELL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const _cellCache = new Map();
const _cellPending = new Map();
// Index des cellules vides (js/cellules-vides.js), lu à côté des cellules (même serveur, bigDataUrl).
// Sans index (hors ligne au premier lancement, fichier absent), retour à l'ancien comportement :
// requête de la cellule, puis repli API si elle manque.
let _videsPromise = null;
function _cellulesVides() {
    if (!_videsPromise) {
        _videsPromise = (async () => {
            try {
                const res = await fetch(bigDataUrl(FICHIER_CELLULES_VIDES), { signal: AbortSignal.timeout(12000) });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const obj = await res.json();
                _idbPut('cellules-vides', obj);
                return decoderVides(obj);
            } catch {
                const cached = await _idbGet('cellules-vides');
                return cached?.data ? decoderVides(cached.data) : null;
            }
        })();
    }
    return _videsPromise;
}
export function _expandFileItem(c) {
    const g = c.g;
    let geometry = null;
    if (g) {
        if (g.t === 0) geometry = { type: 'Point', coordinates: g.c };
        else if (g.t === 1) geometry = { type: 'Polygon', coordinates: g.c };
        else if (g.t === 2) geometry = { type: 'MultiPolygon', coordinates: g.c };
        else if (g.t === 3) geometry = { type: 'LineString', coordinates: g.c };
    }
    const lim = (l) => (Array.isArray(l)
        ? { value: l[0], unit: l[1], ...(l[2] === 1 ? { ref: 'ASFC' } : {}) }
        : null);
    return {
        _id: c.i, name: c.n, type: c.ty, icaoClass: c.ic,
        cl: c.cl,
        lowerLimit: lim(c.lo), upperLimit: lim(c.up),
        frequencies: c.f || [], radius: Array.isArray(c.r) ? { value: c.r[0] } : null,
        activity: c.act || null,
        hor: c.hor || null,
        geometry,
    };
}
function _loadCellItems(lat, lon) {
    const k = `${lat}_${lon}`;
    if (_cellCache.has(k)) return Promise.resolve(_cellCache.get(k));
    if (!_cellPending.has(k)) {
        _cellPending.set(k, (async () => {
            if ((await _cellulesVides())?.has(k)) {
                _cellCache.set(k, []);
                _cellPending.delete(k);
                return [];
            }
            const idbKey = `cellfile:${k}`;
            const cached = await _idbGet(idbKey);
            if (cached?.data && Date.now() - cached.ts < CELL_TTL_MS) {
                _cellCache.set(k, cached.data);
                return cached.data;
            }
            try {
                const res = await fetch(`${bigDataUrl(`data/airspaces/cells/${k}.json`)}?t=${cached?.ts || 0}`, {
                    signal: AbortSignal.timeout(12000),
                });
                if (res.status === 404) {
                    _cellCache.set(k, null);
                    return null;
                }
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const items = (await res.json()).items.map(_expandFileItem);
                _idbPut(idbKey, items);
                _cellCache.set(k, items);
                return items;
            } catch {
                _cellCache.set(k, cached?.data || null);
                return cached?.data || null;
            } finally {
                _cellPending.delete(k);
            }
        })());
    }
    return _cellPending.get(k);
}
const SIA_COVERAGE = [41, -63, 52, 12];
let _siaItems = null;
let _siaPending = null;
let _siaOk = false;

async function _loadSiaItems() {
    if (_siaItems) return _siaItems;
    _siaPending ??= (async () => {
        const stamp = (arr) => { for (const it of arr) it._sia = true; return arr; };
        const cached = await _idbGet('sia:airspaces:v7');
        const frais = cached?.data?.items?.length
            && Date.now() - cached.ts < CELL_TTL_MS
            && !(cached.data.airac && cached.data.airac < airacInForce());
        if (frais) { _siaItems = stamp(cached.data.items); _siaOk = true; return _siaItems; }
        try {
            const res = await fetch(`data/sia-airspaces.json?t=${cached?.ts || 0}`, { signal: AbortSignal.timeout(15000) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const d = await res.json();
            _siaItems = stamp(d.items.map(_expandFileItem));
            _siaOk = true;
            _idbPut('sia:airspaces:v7', { items: _siaItems, airac: d.airac });
        } catch {
            _siaOk = !!(cached?.data?.items?.length);
            _siaItems = stamp(cached?.data?.items || []);
        }
        return _siaItems;
    })();
    return _siaPending;
}
export function siaAirspacesOk() { return _siaOk === true; }
export function siaCoversPoint(lat, lon) {
    return lat >= SIA_COVERAGE[0] && lat <= SIA_COVERAGE[2]
        && lon >= SIA_COVERAGE[1] && lon <= SIA_COVERAGE[3];
}

function _bboxInSia(minLat, minLon, maxLat, maxLon) {
    return minLat >= SIA_COVERAGE[0] && maxLat <= SIA_COVERAGE[2]
        && minLon >= SIA_COVERAGE[1] && maxLon <= SIA_COVERAGE[3];
}
function _bboxOverlapsSia(minLat, minLon, maxLat, maxLon) {
    return minLat <= SIA_COVERAGE[2] && maxLat >= SIA_COVERAGE[0]
        && minLon <= SIA_COVERAGE[3] && maxLon >= SIA_COVERAGE[1];
}
function _siaItemsForArea(minLat, minLon, maxLat, maxLon) {
    if (!_siaItems) return [];
    const out = [];
    for (const it of _siaItems) {
        const ring = it.geometry?.coordinates?.[0];
        if (!Array.isArray(ring) || !ring.length) continue;
        let a = 90, b = -90, c = 180, d2 = -180;
        for (const [lon, lat] of ring) {
            if (lat < a) a = lat; if (lat > b) b = lat;
            if (lon < c) c = lon; if (lon > d2) d2 = lon;
        }
        if (b >= minLat && a <= maxLat && d2 >= minLon && c <= maxLon) out.push(it);
    }
    return out;
}
export function _rdpKey(name) {
    const n = String(name || '').toUpperCase();
    const noZeros = (k) => k.replace(/^(.)0+(\d)/, '$1$2');
    // Suffixe de tronçon : A, A1, S12, S6.1 ou NS (tronçons RTBA), même forme que notamZoneKeys (azba.js).
    let m = n.match(/^LF-([RDP]\d+)(?: ?([A-Z]{1,2}(?:\d{1,2}(?:\.\d)?)?))?(?: ?(\(\d+\)))?(?![A-Z0-9]|\.\d)/);
    if (m) return noZeros(m[1] + (m[2] || '') + (m[3] || ''));
    m = n.match(/^([RDP]) ?(\d+)(?: ?([A-Z]{1,2}(?:\d{1,2}(?:\.\d)?)?))?(?: ?(\(\d+\)))?( |$)/);
    return m ? noZeros(m[1] + m[2] + (m[3] || '') + (m[4] || '')) : null;
}
export function _isZrt(name) {
    return /^ZRT\b/i.test(String(name || '').trim());
}
const dropZrt = (items) => items.filter(it => !_isZrt(it.name));
export function _geomStats(z) {
    const lim = (l) => {
        if (!l || !Number.isFinite(+l.value)) return null;
        const u = String(l.unit ?? '').toUpperCase();
        if (u === '6' || u === 'FL') return Math.round(+l.value * 100);
        if (u === '1' || u === 'FT' || u === '') return Math.round(+l.value);
        if (u === 'M') return Math.round(+l.value * 3.28);
        return Math.round(+l.value);
    };
    const g = z.geometry;
    let bbox = null, area = 0, cx = 0, cy = 0, n = 0;
    if (g?.type === 'Point' && z.radius?.value > 0) {
        const [x, y] = g.coordinates;
        const d = z.radius.value / 60 / Math.cos(y * Math.PI / 180) || z.radius.value / 60;
        bbox = [x - d, y - z.radius.value / 60, x + d, y + z.radius.value / 60];
        area = Math.PI * (z.radius.value / 60) ** 2;
        cx = x; cy = y;
    } else {
        const ring = g?.coordinates?.[0];
        if (Array.isArray(ring) && ring.length >= 3) {
            let a = 90, b = -90, c = 180, d2 = -180, s = 0;
            for (let i = 0; i < ring.length; i++) {
                const [x, y] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
                s += x * y2 - x2 * y;
                if (y < a) a = y; if (y > b) b = y;
                if (x < c) c = x; if (x > d2) d2 = x;
                cx += x; cy += y; n++;
            }
            bbox = [c, a, d2, b];
            area = Math.abs(s) / 2;
            cx /= n; cy /= n;
        }
    }
    if (!bbox) return null;
    return { bbox, area, cx, cy, lo: lim(z.lowerLimit), up: lim(z.upperLimit) };
}
export function _geomDuplicate(a, b) {
    if (!a || !b) return false;
    const vertConnus = a.lo != null && b.lo != null && a.up != null && b.up != null;
    if (vertConnus && (Math.abs(a.lo - b.lo) > 200 || Math.abs(a.up - b.up) > 200)) return false;
    const strict = !vertConnus;
    const [ax0, ay0, ax1, ay1] = a.bbox, [bx0, by0, bx1, by1] = b.bbox;
    const iw = Math.min(ax1, bx1) - Math.max(ax0, bx0);
    const ih = Math.min(ay1, by1) - Math.max(ay0, by0);
    if (iw <= 0 || ih <= 0) return false;
    const iArea = iw * ih;
    const uArea = (ax1 - ax0) * (ay1 - ay0) + (bx1 - bx0) * (by1 - by0) - iArea;
    if (iArea / uArea < (strict ? 0.9 : 0.55)) return false;
    if (Math.hypot(a.cx - b.cx, a.cy - b.cy) > (strict ? 0.015 : 0.04)) return false;
    const r = a.area > 0 && b.area > 0 ? Math.max(a.area / b.area, b.area / a.area) : Infinity;
    return r <= (strict ? 1.06 : 1.45);
}
export function _dropOpenAipDuplicates(items, sia) {
    const norm = (n) => String(n || '').toUpperCase()
        .replace(/\s+PARTIE\s+(?=[A-Z0-9.]+$)/, ' ')
        .replace(/\b0+(\d)/g, '$1')
        .replace(/\s+/g, ' ').trim();
    const glued = (n) => norm(n).replace(/[^A-Z0-9]/g, '');
    const siaNames = new Set();
    for (const z of sia) {
        const n = String(z.name || '').toUpperCase();
        siaNames.add(n);
        siaNames.add(norm(z.name));
        siaNames.add(glued(z.name));
    }
    const siaRdp = new Set(sia.map(z => _rdpKey(z.name)).filter(Boolean));
    const siaStats = sia.map(s => ({ stat: _geomStats(s), item: s })).filter(x => x.stat);
    const twinFor = (z) => {
        const raw = String(z.name || '').toUpperCase(), n = norm(z.name), g = glued(z.name);
        const rk = _rdpKey(z.name);
        for (const s of sia) {
            const sn = String(s.name || '').toUpperCase();
            if (sn === raw || norm(s.name) === n || glued(s.name) === g) return s;
            if (rk && _rdpKey(s.name) === rk) return s;
        }
        const st = siaStats.length ? _geomStats(z) : null;
        if (st) for (const { stat, item } of siaStats) if (_geomDuplicate(st, stat)) return item;
        return null;
    };
    return items.filter(z => {
        if (sia.includes(z)) return true;
        const dropped = siaNames.has(String(z.name || '').toUpperCase())
            || siaNames.has(norm(z.name)) || siaNames.has(glued(z.name)) || siaRdp.has(_rdpKey(z.name))
            || (() => {
                const st = siaStats.length ? _geomStats(z) : null;
                return !!(st && siaStats.some(({ stat }) => _geomDuplicate(st, stat)));
            })();
        if (!dropped) return true;
        const freqs = (Array.isArray(z.frequencies) ? z.frequencies : []).filter(f => f && f.value);
        if (freqs.length) {
            const twin = twinFor(z);
            if (twin) {
                twin._oaFreqs ||= [];
                for (const f of freqs) {
                    if (!twin._oaFreqs.some(x => x.value === f.value)) twin._oaFreqs.push(f);
                }
            }
        }
        return false;
    });
}
const _REGULATED_KINDS = new Set(['RESTRICTED', 'DANGER', 'PROHIBITED', 'DROP']);
export function _siaOnlyFrance(items) {
    return items.filter(z => {
        if (z._sia || !_REGULATED_KINDS.has(_decodeType(z))) return true;
        const st = _geomStats(z);
        return !(st && siaCoversPoint(st.cy, st.cx));
    });
}

async function _loadCellsGrid(minLat, minLon, maxLat, maxLon) {
    await _loadSiaItems();
    const sia = _siaItemsForArea(minLat, minLon, maxLat, maxLon);

    const cells = [];
    for (let lat = Math.floor(minLat); lat < Math.ceil(maxLat); lat++)
        for (let lon = Math.floor(minLon); lon < Math.ceil(maxLon); lon++)
            cells.push([lat, lon]);
    const results = await Promise.all(cells.map(([la, lo]) => _loadCellItems(la, lo)));
    const items = [...sia];
    const missing = [];
    results.forEach((r, i) => {
        if (r) items.push(...r);
        else missing.push(cells[i]);
    });
    if (sia.length) return { items: dropZrt(_siaOnlyFrance(_dropOpenAipDuplicates(items, sia))), missing };
    return { items: dropZrt(items), missing };
}

export function fetchOpenAipItems(url) {
    if (!config.OPENAIP_API_KEY) return Promise.resolve(null);
    const run = async () => {
        const wait = _oaLastReq + OA_MIN_SPACING_MS - Date.now();
        if (wait > 0) await new Promise(r => setTimeout(r, wait));
        _oaLastReq = Date.now();
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const res = await fetch(url, {
                    headers: { 'x-openaip-api-key': config.OPENAIP_API_KEY },
                    signal: AbortSignal.timeout(15000),
                });
                if (res.ok) {
                    const d = await res.json();
                    return Array.isArray(d?.items) ? d.items : null;
                }
                if (res.status === 429 && attempt === 0) {
                    await new Promise(r => setTimeout(r, OA_BACKOFF_MS));
                    _oaLastReq = Date.now();
                    continue;
                }
                return null;
            } catch {
                if (attempt === 0) {
                    await new Promise(r => setTimeout(r, 1500));
                    _oaLastReq = Date.now();
                    continue;
                }
                return null;
            }
        }
        return null;
    };
    _oaQueue = _oaQueue.then(run, run);
    return _oaQueue;
}
const _memTiles = new Map();
export async function fetchAirspacesForBbox(minLat, minLon, maxLat, maxLon) {
    {
        const lat0 = Math.floor(minLat), lon0 = Math.floor(minLon);
        let lat1 = Math.ceil(maxLat), lon1 = Math.ceil(maxLon);
        if (lat1 - lat0 > 12) lat1 = lat0 + 12;
        if (lon1 - lon0 > 12) lon1 = lon0 + 12;
        const { items, missing } = await _loadCellsGrid(lat0, lon0, lat1, lon1);
        const inSia = _bboxInSia(lat0, lon0, lat1, lon1);
        if (items.length && (!missing.length || inSia)) return dropZrt(items);
        if (items.length && missing.length) {
            const api = await fetchAirspacesForBbox(missing[0][0], Math.min(...missing.map(c => c[1])), Math.max(...missing.map(c => c[0])) + 1, Math.max(...missing.map(c => c[1])) + 1);
            const byId = new Map(items.map(it => [it._id, it]));
            for (const it of (api || [])) byId.set(it._id, it);
            return dropZrt([...byId.values()]);
        }
    }
    const q = (x) => Math.floor(x);
    const cl = (x) => Math.ceil(x);
    const b = [q(minLat), q(minLon), cl(maxLat), cl(maxLon)];

    const tiles = [];
    for (let lat = b[0]; lat < b[2]; lat += 5) {
        for (let lon = b[1]; lon < b[3]; lon += 5) {
            tiles.push([lat, lon, Math.min(lat + 5, b[2]), Math.min(lon + 5, b[3])]);
        }
    }

    const byId = new Map();
    const absorb = (items) => {
        for (const it of (items || [])) byId.set(it._id ?? JSON.stringify(it.name) + byId.size, it);
    };

    for (const [t0, t1, t2, t3] of tiles) {
        const key = _bboxKey(t0, t1, t2, t3);
        const cached = await _idbGet(key);
        if (cached?.data && cached.ts > Date.now() - TTL_MS) {
            absorb(cached.data);
            _memTiles.set(key, cached.data);
            continue;
        }
        if (cached?.data) absorb(cached.data);
        const items = await fetchOpenAipItems(`${BASE_URL}?bbox=${t1},${t0},${t3},${t2}&limit=200`);
        if (items) {
            _idbPut(key, items);
            _memTiles.set(key, items);
            absorb(items);
        } else if (_memTiles.has(key)) {
            absorb(_memTiles.get(key));
        }
    }
    return [...byId.values()];
}

function _decodeAirspace(as) {
    const typeName = _decodeType(as);
    const classLetter = _decodeIcaoClass(as);
    return { kind: typeName, classLetter };
}

export function _decodeType(as) {
    const map = as._sia ? SIA_TYPE_MAP : TYPE_MAP;
    if (typeof as.type === 'number' && map[as.type]) {
        return map[as.type];
    }

    const t = String(as.type || '').toUpperCase();
    if (t === 'CTR' || t === 'D') return 'CTR';
    if (t === 'TMA') return 'TMA';
    if (t === 'CTA') return 'CTA';
    if (t === 'ATZ') return 'ATZ';
    if (t === 'RMZ') return 'RMZ';
    if (t === 'TMZ') return 'TMZ';
    if (t.includes('RESTRICTED') || t === 'R') return 'RESTRICTED';
    if (t.includes('DANGER') || t === 'Q') return 'DANGER';
    if (t.includes('PROHIBITED') || t === 'P') return 'PROHIBITED';
    if (t.includes('GLIDER') || t.includes('GLIDING')) return 'GLIDER';

    const name = String(as.name || as.designator || '').toUpperCase();
    if (/\bCTR\b/.test(name)) return 'CTR';
    if (/\bTMA\b/.test(name)) return 'TMA';
    if (/\bATZ\b/.test(name)) return 'ATZ';
    if (/\bRMZ\b/.test(name)) return 'RMZ';
    if (/\bTMZ\b/.test(name)) return 'TMZ';
    if (/RESTRICT|REGUL|RTBA|R\d{2,}/.test(name)) return 'RESTRICTED';
    if (/DANGER/.test(name)) return 'DANGER';
    if (/PROHIB/.test(name)) return 'PROHIBITED';
    if (/PARACHUTE|\bPA\b|\(PA\)/.test(name)) return 'DROP';
    if (/ACRO|VOLTIGE|AEROBAT/.test(name)) return 'ACRO';
    if (/GLIDER|PLANEUR|VOL.A.VOILE/.test(name)) return 'GLIDER';

    return 'OTHER';
}

export function _decodeIcaoClass(as) {
    if (typeof as.icaoClass === 'number') return ICAO_CLASS_MAP[as.icaoClass] || '';
    const c = String(as.icaoClass || (as._sia ? as.cl : '') || '').toUpperCase();
    return /^[A-G]$/.test(c) ? c : '';
}
export function _limitFt(lim) {
    if (!lim || !isFinite(lim.value)) return null;
    if (lim.unit === 6) return lim.value * 100;
    if (lim.unit === 0) return Math.round(lim.value * 3.28084);
    return Math.round(lim.value);
}
export function _limitTxt(lim) {
    const ft = _limitFt(lim);
    if (ft == null) return null;
    if (ft <= 0) return 'SFC';
    if (lim.ref === 'ASFC') return `${ft} ft sol`;
    if (lim.unit === 6) {
        return `FL${String(Math.round(ft / 100)).padStart(3, '0')}`;
    }
    return `${ft} ft AMSL`;
}
const _ptLat = (p) => (Array.isArray(p) ? p[0] : p?.lat);
const _ptLng = (p) => (Array.isArray(p) ? p[1] : p?.lng);
const _prjX = (lng) => lng * Math.PI / 180;
const _prjY = (lat) => Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * Math.PI / 360));
const SIV_FLAT_MAX_DEG = 45;
const SIV_FLAT_MIN_RATIO = 0.65;
const _segInclDeg = (dx, dy) => {
    let a = Math.atan2(dy, dx) * 180 / Math.PI;
    if (a > 90) a -= 180; else if (a < -90) a += 180;
    return Math.abs(a);
};
export function _clipSegRect(ax, ay, bx, by, x0, x1, y0, y1) {
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dy = by - ay;
    const p = [-dx, dx, -dy, dy], q = [ax - x0, x1 - ax, ay - y0, y1 - ay];
    for (let i = 0; i < 4; i++) {
        if (p[i] === 0) { if (q[i] < 0) return null; }
        else {
            const r = q[i] / p[i];
            if (p[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
            else { if (r < t0) return null; if (r < t1) t1 = r; }
        }
    }
    return t1 > t0 ? { t0, t1 } : null;
}
export function _tmaLabelText(cls, name, lowerTxt, upperTxt) {
    const l1 = /^[A-G]$/.test(cls || '') ? `[${cls}] ${name}` : String(name || '');
    const k = (s) => String(s || '').replace(/\s*ft\s*(AMSM|AMSL|sol)?\s*$/i, '');
    return { l1, l2: `${k(lowerTxt)} - ${k(upperTxt)}` };
}
export function _netTurnDeg(pts) {
    if (!Array.isArray(pts) || pts.length < 3) return 0;
    const n = pts.length;
    const a = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180 / Math.PI;
    const b = Math.atan2(pts[n - 1].y - pts[n - 2].y, pts[n - 1].x - pts[n - 2].x) * 180 / Math.PI;
    let t = b - a;
    while (t > 180) t -= 360;
    while (t < -180) t += 360;
    return t;
}
export const _isArcPts = (pts) => Math.abs(_netTurnDeg(pts)) >= 18;
export function sivLabelEdge(ring, center = null, view = null) {
    return sivLabelEdgeAll(ring, center, view, 1)[0] || null;
}
export function sivLabelEdgeAll(ring, center = null, view = null, max = 4) {
    if (!Array.isArray(ring) || ring.length < 3) return [];
    const clat = center == null ? null : _ptLat(center);
    const clng = center == null ? null : _ptLng(center);
    const rect = view && typeof view === 'object' && view.rx > 0 && view.ry > 0 ? view : null;
    const circR = typeof view === 'number' && view > 0 ? view
        : rect ? Math.hypot(rect.rx, rect.ry) : 0;
    const near = clat != null && clng != null && circR > 0
        ? { x: _prjX(clng), y: _prjY(clat) } : null;
    const tiers = { global: [], circ: [], rect: [] };
    for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const alat = _ptLat(a), alng = _ptLng(a), blat = _ptLat(b), blng = _ptLng(b);
        if (alat == null || blat == null || alng == null || blng == null) continue;
        const ax = _prjX(alng), ay = _prjY(alat);
        const bx2 = _prjX(blng), by2 = _prjY(blat);
        const d2 = (bx2 - ax) ** 2 + (by2 - ay) ** 2;
        if (d2 <= 0) continue;
        const flat = _segInclDeg(bx2 - ax, by2 - ay) <= SIV_FLAT_MAX_DEG;
        const seg = { alat, alng, blat, blng, flat };
        tiers.global.push({ ...seg, r2: d2, mt: 0.5 });
        if (near) {
            if (Math.hypot((ax + bx2) / 2 - near.x, (ay + by2) / 2 - near.y) <= circR) {
                tiers.circ.push({ ...seg, r2: d2, mt: 0.5 });
            }
            if (rect) {
                const cl = _clipSegRect(ax, ay, bx2, by2,
                    near.x - rect.rx, near.x + rect.rx, near.y - rect.ry, near.y + rect.ry);
                if (cl && cl.t1 > cl.t0 + 1e-9) {
                    tiers.rect.push({ ...seg, r2: d2 * (cl.t1 - cl.t0) ** 2, mt: (cl.t0 + cl.t1) / 2 });
                }
            }
        }
    }
    for (const k of Object.keys(tiers)) tiers[k].sort((x, y) => y.r2 - x.r2);
    const R2 = SIV_FLAT_MIN_RATIO * SIV_FLAT_MIN_RATIO;
    const withHead = (tier) => {
        if (!tier.length) return [];
        const flat = tier.filter(c => c.flat);
        const head = (flat[0] && flat[0].r2 >= R2 * tier[0].r2) ? flat[0] : tier[0];
        return [head, ...tier.filter(c => c !== head)];
    };
    const out = [];
    for (const tier of [withHead(tiers.rect), withHead(tiers.circ), withHead(tiers.global)]) {
        for (const c of tier) {
            if (out.length >= max) break;
            if (!out.some(o => o.alat === c.alat && o.alng === c.alng && o.blat === c.blat && o.blng === c.blng)) out.push(c);
        }
    }
    if (!out.length || !tiers.global.length) return [];
    let cx = 0, cy = 0;
    for (const p of ring) {
        if (_ptLat(p) == null || _ptLng(p) == null) continue;
        cx += _ptLng(p); cy += _ptLat(p);
    }
    const n = ring.length || 1;
    return out.map(seg => ({
        ...seg,
        mlat: seg.alat + seg.mt * (seg.blat - seg.alat),
        mlng: seg.alng + seg.mt * (seg.blng - seg.alng),
        clat: cy / n, clng: cx / n,
    }));
}
export function sivLabelScreen(pa, pb, pc) {
    if (!pa || !pb || !pc) return { angle: 0, side: 1 };
    let ex = pb.x - pa.x, ey = pb.y - pa.y;
    let angle = Math.atan2(ey, ex) * 180 / Math.PI;
    if (angle > 90 || angle < -90) { ex = -ex; ey = -ey; angle += angle > 0 ? -180 : 180; }
    const cross = ex * (pc.y - pa.y) - ey * (pc.x - pa.x);
    return { angle, side: cross > 0 ? 1 : -1 };
}

function _baseFt(as) {
    return _limitFt(as.lowerLimit ?? as.lower) ?? 0;
}
function _zoneSunTimes(as) {
    try {
        const ring = as.geometry?.coordinates?.[0];
        if (Array.isArray(ring) && ring.length && window.SunCalc) {
            let lat = 0, lon = 0;
            for (const [lo, la] of ring.slice(0, 50)) { lat += la; lon += lo; }
            const t = window.SunCalc.getTimes(Date.now(), lat / Math.min(50, ring.length), lon / Math.min(50, ring.length));
            if (t?.sunrise instanceof Date && t?.sunset instanceof Date) {
                return {
                    sr: t.sunrise.getHours() * 60 + t.sunrise.getMinutes(),
                    ss: t.sunset.getHours() * 60 + t.sunset.getMinutes(),
                };
            }
        }
    } catch {   }
    return null;
}
function _activationLine(as, isFr) {
    try {
        const key = _rdpKey(as.name);
        if (!key) return '';
        const notams = _notamsZones();
        if (!notams.length) return '';

        const act = zoneActivation(key, notams, Date.now(), _zoneSunTimes(as));
        if (!act) return '';
        // Créneaux en UTC, comme dans le NOTAM : « 0730-1530 » devient « 07:30-15:30 Z ».
        const hhmm = (s) => (String(s) === 'H24' ? 'H24' : String(s).replace(/(\d{2})(\d{2})/g, '$1:$2') + ' Z');
        const ref = `${act.notam.series} ${act.notam.number}/${String(act.notam.year).slice(-2)}`;
        if (act.status === 'ACTIVE') {
            return `<span style="color:#EF4444;font-weight:700;">${isFr ? 'ACTIVE maintenant' : 'ACTIVE now'}${act.detail && act.detail !== 'H24' ? ` · ${isFr ? 'jusqu\u2019à' : 'until'} ${hhmm(act.detail.split('-')[1])}` : ''} (${escapeHtml(ref)})</span><br>`;
        }
        return `<span style="color:#F59E0B;font-weight:600;">${isFr ? 'Active aujourd\u2019hui' : 'Active today'} ${hhmm(act.detail)} (${escapeHtml(ref)})</span><br>`;
    } catch { return ''; }
}
// Fiche d'une zone citée par le dossier NOTAM (AZBA comprises), au format :
//   RTBA - R 57 [ACTIVE]
//   1800 ft AGL
//   ───────────
//   800 ft AGL
//   Active du jj/mm/aaaa hh:mm au jj/mm/aaaa hh:mm
// puis la référence NOTAM et son texte complet. Renvoie '' si aucun NOTAM en vigueur ne cite la zone.
function _limiteFiche(lim) {
    const ft = _limitFt(lim);
    if (ft == null) return '—';
    if (ft <= 0) return 'SFC';
    if (lim.ref === 'ASFC') return `${ft} ft AGL`;
    if (lim.unit === 6) return `FL${String(Math.round(ft / 100)).padStart(3, '0')}`;
    return `${ft} ft AMSL`;
}
function _activationCard(as, isFr, { name, st, lit, freqTxt }) {
    try {
        const key = _rdpKey(as.name);
        const notams = key ? _notamsZones() : [];
        const list = zoneActivationDetails(key, notams, Date.now(), _zoneSunTimes(as));
        if (!list.length) return '';
        const p = (x) => String(x).padStart(2, '0');
        // Date et heure UTC, comme dans les NOTAM : « 23/11/2026 23:59 Z ». Une heure locale à côté portait
        // à confusion, car elle pouvait tomber le lendemain de la date affichée.
        const date = (ms) => {
            if (ms == null) return '?';
            const d = new Date(ms);
            return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} Z`;
        };
        const now = Date.now();
        const type = list.some(a => a.rtba) ? 'RTBA' : st.label;
        const periodes = [];
        for (const a of list) for (const per of a.periods) periodes.push(per);
        periodes.sort((x, y) => (x.start ?? 0) - (y.start ?? 0));
        const vues = new Set();
        const lignes = periodes.filter(per => {
            const k = `${per.start}-${per.end}`;
            if (vues.has(k)) return false;
            vues.add(k);
            return true;
        }).map(per => {
            const enCours = (per.start == null || per.start <= now) && (per.end == null || now < per.end);
            const passee = per.end != null && per.end <= now;
            return `<div class="zone-act-periode${enCours ? ' en-cours' : ''}${passee ? ' passee' : ''}">
                <span>${isFr ? 'Active du' : 'Active from'}</span><b>${date(per.start)}</b>
                <span>${isFr ? 'au' : 'to'}</span><b>${date(per.end)}</b>
            </div>`;
        }).join('');
        const notamsTxt = list.map(a => {
            const ref = `${a.notam.series} ${a.notam.number}/${String(a.notam.year).slice(-2)}`;
            return `<details class="zone-act-notam">
                <summary>NOTAM ${escapeHtml(ref)}${a.itemD ? ` · ${escapeHtml(a.itemD)}` : ''}</summary>
                ${a.itemE ? `<div class="zone-act-texte">${escapeHtml(a.itemE)}</div>` : ''}
            </details>`;
        }).join('');
        const hm = (t) => t ? new Date(t).toLocaleTimeString(isFr ? 'fr-FR' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : null;
        const majDossier = list.some(a => a.source === 'dossier') ? hm(getLastNotamFetchTs()) : null;
        const majAzba = list.some(a => a.source === 'azba') ? hm(getAzbaReleveA()) : null;
        // Relevé national : NOTAM AZBA (RTBA) ou NOTAM d'activation de zones R et D de toute la France.
        const nationalRtba = list.some(a => a.source === 'azba' && a.rtba);
        const sources = [
            majAzba ? (isFr
                ? `NOTAM ${nationalRtba ? 'AZBA' : 'd’activation'} de toute la France relevés sur SOFIA à ${majAzba}`
                : `${nationalRtba ? 'AZBA' : 'activation'} NOTAMs for all of France read from SOFIA at ${majAzba}`) : null,
            list.some(a => a.source === 'dossier') ? (isFr ? `dossier NOTAM chargé${majDossier ? ` à ${majDossier}` : ''}` : `NOTAM briefing loaded${majDossier ? ` at ${majDossier}` : ''}`) : null,
        ].filter(Boolean).join(isFr ? ' et ' : ' and ');
        return `<div class="agglo-pop zone-pop zone-act-fiche${lit ? ' zone-pop-active' : ''}" style="--zone-c:${st.color};">
            <div class="agglo-pop-head"><span class="zone-pop-sw"></span>${escapeHtml(`${type} - ${name}`)}${lit ? '<span class="zone-pop-badge">ACTIVE</span>' : ''}</div>
            <div class="zone-act-limites">
                <b>${escapeHtml(_limiteFiche(as.upperLimit ?? as.upper))}</b>
                <b>${escapeHtml(_limiteFiche(as.lowerLimit ?? as.lower))}</b>
            </div>
            ${lignes || `<div class="agglo-pop-row">${isFr ? 'Pas d’activation prévue aujourd’hui' : 'No activation planned today'}</div>`}
            ${notamsTxt}
            ${freqTxt ? `<div class="agglo-pop-note zone-pop-freq">${freqTxt}</div>` : ''}
            <div class="agglo-pop-note">${isFr
                ? `Heures UTC (Z). D’après : ${sources}. Ne remplace pas la consultation des NOTAM, SUP AIP et cartes AZBA.`
                : `Times in UTC (Z). From: ${sources}. Does not replace checking NOTAMs, AIP SUPs and AZBA charts.`}</div>
        </div>`;
    } catch { return ''; }
}

export function _geometryToLatLngs(geometry, radiusKm = 5) {
    if (!geometry || !geometry.coordinates) return [];
    const type = geometry.type;
    const rings = [];

    if (type === 'Polygon') {

        geometry.coordinates.forEach(ring => {
            rings.push(ring.map(([lon, lat]) => [lat, lon]));
        });
    } else if (type === 'MultiPolygon') {
        geometry.coordinates.forEach(poly => {
            poly.forEach(ring => {
                rings.push(ring.map(([lon, lat]) => [lat, lon]));
            });
        });
    } else if (type === 'LineString') {

        rings.push(geometry.coordinates.map(([lon, lat]) => [lat, lon]));
    } else if (type === 'Point') {

        const [lon, lat] = geometry.coordinates;
        const ring = [];
        const R = 6378.137;
        const steps = 36;
        for (let i = 0; i <= steps; i++) {
            const brg = (i / steps) * 2 * Math.PI;
            const dLat = (radiusKm / R) * (180 / Math.PI);
            const dLon = (radiusKm / R) * (180 / Math.PI) / Math.cos(lat * Math.PI / 180);
            ring.push([lat + dLat * Math.sin(brg), lon + dLon * Math.cos(brg)]);
        }
        rings.push(ring);
    }
    return rings;
}
export { _crossSegments2D, _pZoneCrossSegments } from './zone-crosses.js';
import { _pZoneCrossSegments } from './zone-crosses.js';

function _pointInRing(lat, lng, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const lati = ring[i][0], loni = ring[i][1];
        const latj = ring[j][0], lonj = ring[j][1];
        if (((lati > lat) !== (latj > lat)) &&
            (lng < (lonj - loni) * (lat - lati) / (latj - lati) + loni)) {
            inside = !inside;
        }
    }
    return inside;
}

export function createAirspaceController(map) {
    let layerGroup = L.layerGroup().addTo(map);
    let visible = false;
    const ZONE_POPUPS = true;
    const HIGHLIGHT_FILL = ZONE_HIGHLIGHT_FILL;
    let activeGroups = new Set();
    let lastItems = null;
    let loaded = false;
    let controlsEl = null;
    let lastBboxKey = null;

    let highlighted = null;
    let openZonePopup = null;
    let openZonePoly = null;
    let polyMeta = new Map();
    let bandLayers = [];
    let crossLayers = [];
    let sivLabelZones = [];
    let sivLabelMarkers = [];

    let _loadEpoch = 0;

    async function loadForBounds(bounds) {
        const epoch = ++_loadEpoch;
        let minLat = Math.floor(bounds.getSouth()), minLon = Math.floor(bounds.getWest());
        let maxLat = Math.ceil(bounds.getNorth()), maxLon = Math.ceil(bounds.getEast());
        const spanLat = maxLat - minLat, spanLon = maxLon - minLon;
        if (spanLat * spanLon > MAX_VIEW_CELLS) {
            const s = Math.sqrt(MAX_VIEW_CELLS / (spanLat * spanLon));
            const cutLat = Math.floor(spanLat * (1 - s) / 2);
            const cutLon = Math.floor(spanLon * (1 - s) / 2);
            minLat += cutLat; maxLat -= cutLat;
            minLon += cutLon; maxLon -= cutLon;
        }
        const viewKey = `${minLat}_${minLon}_${maxLat}_${maxLon}`;
        if (viewKey === lastBboxKey && loaded) return;
        const { items: fileItems, missing } = await _loadCellsGrid(minLat, minLon, maxLat, maxLon);
        if (epoch !== _loadEpoch) return;
        lastBboxKey = viewKey; loaded = true;

        const byId = new Map();
        const absorb = (items) => {
            for (const it of (items || [])) byId.set(it._id ?? JSON.stringify(it.name) + byId.size, it);
        };
        absorb(fileItems);
        if (byId.size) {
            lastItems = dropZrt([...byId.values()]);
            _render(lastItems);
        }

        if (missing.length) {
            const mLat0 = Math.min(...missing.map(c => c[0]));
            const mLat1 = Math.max(...missing.map(c => c[0])) + 1;
            const mLon0 = Math.min(...missing.map(c => c[1]));
            const mLon1 = Math.max(...missing.map(c => c[1])) + 1;
            for (let lat = mLat0; lat < mLat1; lat += 5) {
                for (let lon = mLon0; lon < mLon1; lon += 5) {
                    const items = await fetchOpenAipItems(`${BASE_URL}?bbox=${lon},${lat},${Math.min(lon + 5, mLon1)},${Math.min(lat + 5, mLat1)}&limit=200`);
                    if (epoch !== _loadEpoch) return;
                    if (items) absorb(items);
                    if (byId.size) {
                        lastItems = dropZrt([...byId.values()]);
                        _render(lastItems);
                    }
                }
            }
        }
    }
    const ZOOM_BAND_SCALE = { 7: 0.5, 8: 0.7, 9: 0.85, 10: 0.9 };
    function _bandWidth(bandW) {
        const z = map.getZoom();
        const f = z <= 6 ? 0 : (ZOOM_BAND_SCALE[z] ?? 1);
        return f ? bandW * f : 0;
    }
    let _clipSeq = 0;
    function _clipBandInside(band, ring) {
        const el = band._path;
        if (!el || !el.ownerSVGElement) return;
        const svg = el.ownerSVGElement;
        const NS = 'http://www.w3.org/2000/svg';
        let defs = svg.querySelector('defs');
        if (!defs) { defs = document.createElementNS(NS, 'defs'); svg.insertBefore(defs, svg.firstChild); }
        const cp = document.createElementNS(NS, 'clipPath');
        cp.id = 'oaci-band-clip-' + (++_clipSeq);
        const p = document.createElementNS(NS, 'path');
        cp.appendChild(p);
        defs.appendChild(cp);
        el.setAttribute('clip-path', 'url(#' + cp.id + ')');
        band._oaciClipEl = cp;
        band._oaciClipPath = p;
        _syncClipD(band);
    }

    function _syncClipD(band) {
        if (!band?._oaciClipPath || !band._path) return;
        const d = band._path.getAttribute('d');
        if (d) band._oaciClipPath.setAttribute('d', d);
    }

    function updateBands() {
        bandLayers.forEach(b => {
            const w = _bandWidth(b.bandW);
            if (w) b.poly.setStyle({ weight: w, opacity: 0.5 });
            else b.poly.setStyle({ opacity: 0 });
            _syncClipD(b.poly);
        });
    }
    const P_CROSS_PX = { size: 12, spacing: 12 * Math.SQRT1_2, inset: 12 * Math.SQRT1_2 / 2 + 0.3, weight: 1.2 };
    function _crossSpec() {
        const z = map.getZoom();
        const f = z <= 6 ? 0 : (ZOOM_BAND_SCALE[z] ?? 1);
        if (!f) return null;
        const mpp = 156543.03392 * Math.cos(map.getCenter().lat * Math.PI / 180) / 2 ** z;
        return {
            size: P_CROSS_PX.size * f * mpp,
            spacing: P_CROSS_PX.spacing * f * mpp,
            inset: P_CROSS_PX.inset * f * mpp,
        };
    }
    function updateCrosses() {
        const spec = _crossSpec();
        for (const c of crossLayers) {
            if (spec) {
                c.poly.setLatLngs(_pZoneCrossSegments(c.ring, spec, c.slash));
                c.poly.setStyle({ opacity: 0.95 });
            } else {
                c.poly.setStyle({ opacity: 0 });
            }
        }
    }

    function _render(items) {
        bandLayers.forEach(b => { b.poly?._oaciClipEl?.remove(); });
        layerGroup.clearLayers();
        polyMeta.clear();
        bandLayers = [];
        crossLayers = [];
        sivLabelZones = [];
        sivLabelMarkers = [];
        highlighted = null;
        if (!Array.isArray(items)) return;

        const isFr = state.lang === 'fr';
        let count = 0;
        const litPolys = [];
        const notams = _notamsZones();
        const routePts = _routePts();
        const ringSigs = new Set();
        const ringSig = ring => ring.map(pt => pt[0].toFixed(4) + ',' + pt[1].toFixed(4)).join(';');

        items.forEach(as => {
            if (!isRdpZone(as.name || as.designator)) {
                const baseFt = _baseFt(as);
                if (baseFt > MAX_BASE_FT) return;
            }
            if (/\bFIR\b|\bUIR\b|\bLTA\b/.test(String(as.name || as.designator || '').toUpperCase())) return;
            if (!as._sia && (as.type === 10 || as.type === 11 || as.type === 27)) return;

            const kind = _decodeAirspace(as);
            if (kind.kind === 'CTA') return;
            const zoneKey = _rdpKey(as.name);
            const radiusKm = (as.radius && typeof as.radius.value === 'number') ? as.radius.value : 5;
            let rings = null;
            // Zone P active H24 traversée par le plan de vol : allumée d'office, sans NOTAM (AIP ENR 5.1).
            const pRoute = kind.kind === 'PROHIBITED' && !!routePts && zonePPermanente(as.hor)
                && (rings = _geometryToLatLngs(as.geometry, radiusKm)).some(r => routeTraverseAnneau(routePts, r));
            const lit = pRoute || (!!(zoneKey && notams.length)
                && zoneActivation(zoneKey, notams, Date.now(), _zoneSunTimes(as))?.status === 'ACTIVE');
            // Une zone active (AZBA, NOTAM) s'affiche toujours, même couche Espaces ou case R · P · D décochée.
            if (!lit && !(visible && activeGroups.has(_KIND_TO_GROUP[kind.kind] || 'autres'))) return;
            const style = AIRSPACE_STYLE[kind.kind] || AIRSPACE_STYLE.OTHER;
            const activeToday = notams.length === 0
                || zoneActiveToday({ hor: as.hor, key: zoneKey }, notams, Date.now(), _zoneSunTimes(as));
            const st = activeToday ? style : { ...style, dashArray: '8 5' };
            rings ??= _geometryToLatLngs(as.geometry, radiusKm);

            const name = as.name || as.designator || style.label;
            const lower = _limitTxt(as.lowerLimit ?? as.lower) ?? 'SFC';
            const upper = _limitTxt(as.upperLimit ?? as.upper) ?? '∞';
            const cls = kind.classLetter;

            const clsDisplay = /^[A-G]$/.test(cls) ? ` · classe ${cls}` : '';
            const freqTxt = (Array.isArray(as.frequencies) ? as.frequencies : [])
                .filter(f => f && f.value)
                .map(f => {
                    const fixed = f.name ? getServiceFreq(f.name) : null;
                    return `${fixed || f.value}${f.name ? ` ${escapeHtml(f.name)}` : ''}`;
                })
                .join('<br>');
            const tooltip = `<strong>${escapeHtml(name)}</strong><br>
                <span style="color:${st.color};font-weight:700;">${st.label}</span>${clsDisplay}<br>
                ${as.activity ? `<span style="font-style:italic;">${escapeHtml(as.activity)}</span><br>` : ''}${as.hor ? `<span style="font-style:italic;">${escapeHtml(horLabel(as.hor, isFr, as.horTxt))}</span><br>` : ''}${_activationLine(as, isFr)}${isFr ? 'Alt.' : 'Alt.'}: ${lower} → ${upper}
                ${freqTxt ? `<br><span style="font-family:'DM Mono',monospace;">${freqTxt}</span>` : ''}`;
            const activation = _activationLine(as, isFr).replace(/<br>$/, '');
            const card = _activationCard(as, isFr, { name, st, lit, freqTxt }) || `<div class="agglo-pop zone-pop" style="--zone-c:${st.color};">
                <div class="agglo-pop-head"><span class="zone-pop-sw"></span>${escapeHtml(st.label)}${clsDisplay}${pRoute ? '<span class="zone-pop-badge">ACTIVE</span>' : ''}</div>
                <div class="agglo-pop-name">${escapeHtml(name)}</div>
                ${pRoute ? `<div class="agglo-pop-row">${isFr ? 'Active H24, traversée par votre route' : 'Active H24, crossed by your route'}</div>` : ''}
                ${as.activity ? `<div class="agglo-pop-row">${escapeHtml(as.activity)}</div>` : ''}${as.hor ? `<div class="agglo-pop-row">${escapeHtml(horLabel(as.hor, isFr, as.horTxt))}</div>` : ''}${activation ? `<div class="agglo-pop-row">${activation}</div>` : ''}
                <div class="agglo-pop-alt">${isFr ? 'Plancher' : 'Floor'} <b>${escapeHtml(lower)}</b> · ${isFr ? 'plafond' : 'ceiling'} <b>${escapeHtml(upper)}</b>
                    ${activeToday ? '' : `<span>${isFr ? 'Non active aujourd’hui (NOTAM)' : 'Not active today (NOTAM)'}</span>`}</div>
                ${freqTxt ? `<div class="agglo-pop-note zone-pop-freq">${freqTxt}</div>` : ''}
            </div>`;
            let sivLabelDone = false;
            rings.forEach((ring, ringIdx) => {
                if (ring.length < 2) return;
                const sig = ringSig(ring);
                if (kind.kind === 'SIV' && ringSigs.has(sig)) return;
                ringSigs.add(sig);
                const finalDash = activeToday ? st.dashArray : (st.dashArray || '8 5');
                if (st.bandW && activeToday) {
                    const w = _bandWidth(st.bandW || 12);
                    if (w) {
                        const band = L.polygon(ring, {
                            stroke: true, color: st.color, weight: w,
                            opacity: 0.5,
                            fill: false, interactive: false,
                            lineCap: 'butt', lineJoin: 'round',
                        });
                        layerGroup.addLayer(band);
                        _clipBandInside(band, ring);
                        bandLayers.push({ poly: band, bandW: st.bandW || 12 });
                    }
                }
                if (st.crosses || st.slashes) {
                    const slash = !!st.slashes;
                    const spec = _crossSpec();
                    const xl = L.polyline(spec ? _pZoneCrossSegments(ring, spec, slash) : [], {
                        color: st.color, weight: P_CROSS_PX.weight,
                        opacity: spec ? 0.95 : 0,
                        interactive: false, lineCap: 'butt',
                    });
                    layerGroup.addLayer(xl);
                    crossLayers.push({ poly: xl, ring, slash });
                }
                const poly = L.polygon(ring, {
                    color: st.line || st.color,
                    weight: st.lineW || st.weight,
                    fillColor: st.color,
                    fillOpacity: lit ? ZONE_ACTIVE_FILL : 0,
                    dashArray: finalDash,
                    interactive: true,
                    ...(lit ? { weight: (st.lineW || st.weight) + 1.5, className: 'zone-allumee' } : {}),
                });
                if (lit) litPolys.push(poly);

                poly.bindTooltip(tooltip, { sticky: true, direction: 'top' });
                // Pas d'info-bulle de survol par-dessus l'étiquette ouverte
                poly.on('tooltipopen', () => { if (openZonePopup) poly.closeTooltip(); });

                poly.on('click', (e) => {
                    L.DomEvent.stopPropagation(e);
                    _highlightPoly(poly);
                    poly.closeTooltip();
                    if (!ZONE_POPUPS) return;
                    const latlng = e.latlng;
                    if (openZonePoly === poly && openZonePopup) {
                        map.closePopup(openZonePopup);
                        return;
                    }
                    let stacked = _findStackedAt(latlng.lat, latlng.lng);
                    if (!stacked.length) stacked = [{ poly, ...(polyMeta.get(poly) || {}) }];
                    if (stacked.length) {
                        _showStackPopup(latlng, stacked, isFr, poly);
                    }
                });

                polyMeta.set(poly, {
                    ring, style: st, tooltip, card, lit,

                    summary: `${st.label} — ${escapeHtml(name)} (${lower} → ${upper})`,
                });
                layerGroup.addLayer(poly);
                count++;
                if ((kind.kind === 'SIV' || (TMA_LABELS_ON && kind.kind === 'TMA')) && !sivLabelDone && ring.length >= 3) {
                    sivLabelDone = true;
                    if (kind.kind === 'SIV') {
                        const own = (Array.isArray(as.frequencies) ? as.frequencies : [])
                            .find((f) => f && f.value);
                        const fq = own ? String(own.name ? (getServiceFreq(own.name) || own.value) : own.value) : null;
                        const nom = /^SIV\b/i.test(name) ? name : `SIV ${name}`;
                        sivLabelZones.push({ ring, nom, fq, lower, upper, type: 'SIV' });
                    } else {
                        const { l1, l2 } = _tmaLabelText(cls, name, lower, upper);
                        sivLabelZones.push({ ring, l1, l2, type: 'TMA' });
                    }
                }
            });
        });

        // Comme sur la carte AZBA du SIA : une zone active reste visible même sous une zone inactive.
        for (const p of litPolys) p.bringToFront();
        litSig = _litSignature(items);
        _placeSivLabels();

        if (controlsEl) {
            const badge = controlsEl.querySelector('.airspace-count');
            if (badge) {
                badge.textContent = visible && count > 0 ? `${count}` : '';
                badge.style.display = visible && count > 0 ? 'inline-block' : 'none';
            }
        }
    }
    function _placeSivLabels() {
        for (const m of sivLabelMarkers) layerGroup.removeLayer(m);
        sivLabelMarkers = [];
        if (!sivLabelZones.length || map.getZoom() < 9) return;
        const ctr = map.getCenter();
        const b = map.getBounds();
        const halfLon = (_prjX(b.getEast()) - _prjX(b.getWest())) / 2;
        const halfLat = (_prjY(b.getNorth()) - _prjY(b.getSouth())) / 2;
        const VIEW = { rx: 1.2 * halfLon, ry: 1.2 * halfLat };
        const centerPt = map.latLngToContainerPoint(ctr);
        const cands = [];
        for (const z of sivLabelZones) {
            const edges = sivLabelEdgeAll(z.ring, ctr, VIEW, 4);
            if (!edges.length) continue;
            let sc = null, pt = null;
            for (const e of edges) {
                sc = sivLabelScreen(
                    map.latLngToLayerPoint([e.alat, e.alng]),
                    map.latLngToLayerPoint([e.blat, e.blng]),
                    map.latLngToLayerPoint([e.clat, e.clng]),
                );
                pt = map.latLngToContainerPoint([e.mlat, e.mlng]);
                break;
            }
            if (!sc || !pt) continue;
            cands.push({
                z, edges, sc0: sc, pt0: pt,
                dCenter: Math.hypot(pt.x - centerPt.x, pt.y - centerPt.y),
            });
        }
        cands.sort((a, c) => a.dCenter - c.dCenter);
        const labelHtml = (z, deg, ty) => {
            if (z.type === 'TMA') {
                return `<div class="siv-lab tma-lab" style="transform: rotate(${deg.toFixed(1)}deg) translate(-50%, ${ty}px);">`
                    + `<span>${escapeHtml(z.l1)}</span>`
                    + `<span class="siv-lab-lim tma-lab-lim">${escapeHtml(z.l2)}</span>`
                    + `</div>`;
            }
            return `<div class="siv-lab" style="transform: rotate(${deg.toFixed(1)}deg) translate(-50%, ${ty}px);">`
                + `<span>${escapeHtml(z.nom)}${z.fq ? ` <span class="siv-lab-f">(${escapeHtml(z.fq)})</span>` : ''}</span>`
                + `<span class="siv-lab-lim">${escapeHtml(z.lower)} → ${escapeHtml(z.upper)}</span>`
                + `</div>`;
        };
        let _arcUid = 0;
        const tmaArcIcon = (z, e, t, side, W) => {
            const n = z.ring.length;
            let idx = -1;
            for (let i = 0; i < n; i++) {
                const a = z.ring[i], b = z.ring[(i + 1) % n];
                if (_ptLat(a) === e.alat && _ptLng(a) === e.alng
                    && _ptLat(b) === e.blat && _ptLng(b) === e.blng) { idx = i; break; }
            }
            if (idx < 0) return null;
            const P = z.ring.map(p => map.latLngToContainerPoint([_ptLat(p), _ptLng(p)]));
            const anchorPx = map.latLngToContainerPoint([
                e.alat + t * (e.blat - e.alat), e.alng + t * (e.blng - e.alng),
            ]);
            const half = (W + 16) / 2;
            const walk = (startIdx, dir) => {
                const pts = [];
                let need = half, i = startIdx, cur = anchorPx, guard = 0;
                while (need > 0 && guard++ <= n) {
                    const p = P[i];
                    const d = Math.hypot(p.x - cur.x, p.y - cur.y);
                    if (d <= need) {
                        pts.push(p);
                        need -= d; cur = p; i = (i + dir + n) % n;
                    } else {
                        const r = need / d;
                        pts.push({ x: cur.x + (p.x - cur.x) * r, y: cur.y + (p.y - cur.y) * r });
                        need = 0;
                    }
                }
                return pts;
            };
            const back = walk(idx, -1).reverse();
            const fwd = walk((idx + 1) % n, 1);
            const chain = [...back, anchorPx, ...fwd];
            if (chain.length < 3 || !_isArcPts(chain)) return null;
            const c0 = chain[0], c1 = chain[chain.length - 1];
            const head = Math.atan2(c1.y - c0.y, c1.x - c0.x) * 180 / Math.PI;
            if (head > 90 || head < -90) chain.reverse();
            const normals = chain.map((p, j) => {
                const a = chain[Math.max(0, j - 1)], b = chain[Math.min(chain.length - 1, j + 1)];
                const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
                return { x: -dy / l * side, y: dx / l * side };
            });
            const offset = (d) => chain.map((p, j) => ({
                x: p.x + normals[j].x * d, y: p.y + normals[j].y * d,
            }));
            const d1 = 5 + 11.5, d2 = 5 + 27;
            const line1 = offset(d1), line2 = offset(d2);
            for (const q of [line1[0], line1[Math.floor(line1.length / 2)], line1[line1.length - 1]]) {
                const ll = map.containerPointToLatLng(q);
                if (!_pointInRing(ll.lat, ll.lng, z.ring)) return null;
            }
            const m = 10;
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (const p of [...line1, ...line2]) { x0 = Math.min(x0, p.x - m); y0 = Math.min(y0, p.y - m); x1 = Math.max(x1, p.x + m); y1 = Math.max(y1, p.y + m); }
            const w = Math.ceil(x1 - x0), h = Math.ceil(y1 - y0);
            const to = (pts) => pts.map((p, j) => `${j ? 'L' : 'M'}${(p.x - x0).toFixed(1)},${(p.y - y0).toFixed(1)}`).join('');
            const uid = 'tmaArc' + (++_arcUid);
            const tl = map.containerPointToLatLng({ x: x0, y: y0 });
            return {
                tl: [tl.lat, tl.lng],
                icon: L.divIcon({
                    className: 'siv-lab-pin',
                    iconSize: [w, h], iconAnchor: [0, 0],
                    html: `<svg class="tma-arc" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
                        + `<path id="${uid}1" d="${to(line1)}" fill="none"/>`
                        + `<path id="${uid}2" d="${to(line2)}" fill="none"/>`
                        + `<text class="t1"><textPath href="#${uid}1" startOffset="50%" text-anchor="middle">${escapeHtml(z.l1)}</textPath></text>`
                        + `<text class="t2"><textPath href="#${uid}2" startOffset="50%" text-anchor="middle">${escapeHtml(z.l2)}</textPath></text>`
                        + `</svg>`,
                }),
            };
        };
        const placed = [];
        for (const c of cands) {
            const z = c.z;
            const first = c.edges[0];
            let sc = c.sc0;
            let lab = L.marker([first.mlat, first.mlng], {
                icon: L.divIcon({
                    className: 'siv-lab-pin', iconSize: [0, 0],
                    html: labelHtml(z, sc.angle, sc.side > 0 ? 5 : -(5 + 35)),
                }),
                interactive: false,
                keyboard: false,
                zIndexOffset: 1200,
            });
            layerGroup.addLayer(lab);
            sivLabelMarkers.push(lab);
            try {
            const el = lab.getElement()?.querySelector('.siv-lab');
            const W = el ? el.offsetWidth : ((z.type === 'TMA' ? z.l1.length : z.nom.length) * 8 + 46);
            const H = el ? el.offsetHeight : 34;
            let pick = null;
            const sz = map.getSize();
            const routeSegs = (Array.isArray(window.__routePts) ? window.__routePts : [])
                .map(p => map.latLngToContainerPoint(p));
            const segs = [];
            for (let i = 0; i + 1 < routeSegs.length; i++) segs.push([routeSegs[i], routeSegs[i + 1]]);
            const distSeg = (px, py, a, b) => {
                const dx = b.x - a.x, dy = b.y - a.y;
                const l2 = dx * dx + dy * dy || 1;
                const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2));
                return Math.hypot(px - a.x - t * dx, py - a.y - t * dy);
            };
            const touchesRoute = (px, py) => segs.some(([a, b]) => distSeg(px, py, a, b) <= 12);
            const badness = (c) => c.out + c.frame + c.route;
            const better = (a, b) => !b || badness(a) < badness(b)
                || (badness(a) === badness(b) && a.route < b.route)
                || (badness(a) === badness(b) && a.route === b.route && a.frame < b.frame)
                || (badness(a) === badness(b) && a.route === b.route && a.frame === b.frame && a.k < b.k)
                || (badness(a) === badness(b) && a.route === b.route && a.frame === b.frame && a.k === b.k && a.gap > b.gap);
            search: for (let k = 0; k < c.edges.length; k++) {
                const e = c.edges[k];
                const sc2 = sivLabelScreen(
                    map.latLngToLayerPoint([e.alat, e.alng]),
                    map.latLngToLayerPoint([e.blat, e.blng]),
                    map.latLngToLayerPoint([e.clat, e.clng]),
                );
                if (!sc2) continue;
                const ty = sc2.side > 0 ? 5 : -(5 + 35);
                const th = sc2.angle * Math.PI / 180, cos = Math.cos(th), sin = Math.sin(th);
                const pinAt = (t) => {
                    const lat = e.alat + t * (e.blat - e.alat);
                    const lng = e.alng + t * (e.blng - e.alng);
                    const p = map.latLngToContainerPoint([lat, lng]);
                    return { lat, lng, x: p.x, y: p.y };
                };
                const cornersOut = (pin) => {
                    let out = 0, frame = 0, route = 0;
                    for (const [x, y] of [[0, 0], [W, 0], [W, H], [0, H], [W / 2, H / 2]]) {
                        const lx = x - W / 2, ly = y + ty;
                        const px = pin.x + lx * cos - ly * sin;
                        const py = pin.y + lx * sin + ly * cos;
                        if (px < 0 || px > sz.x || py < 0 || py > sz.y) frame++;
                        const ll = map.containerPointToLatLng({ x: px, y: py });
                        if (!_pointInRing(ll.lat, ll.lng, z.ring)) out++;
                        if (segs.length && touchesRoute(px, py)) route++;
                    }
                    return { out, frame, route };
                };
                const tGrid = [...new Set([0, 0.05, -0.05, 0.1, -0.1, 0.15, -0.15, 0.2, -0.2, 0.25, -0.25,
                    0.3, -0.3, 0.35, -0.35, 0.4, -0.4, 0.45, -0.45]
                    .map(o => Math.min(0.96, Math.max(0.04, e.mt + o))))];
                for (const t of tGrid) {
                    const pin = pinAt(t);
                    const { out, frame, route } = cornersOut(pin);
                    const gap = placed.length
                        ? Math.min(...placed.map(p => Math.hypot(p.x - pin.x, p.y - pin.y)))
                        : Infinity;
                    const base = { k, t, out, frame, route, gap, pin, deg: sc2.angle, ty, edge: e, side: sc2.side };
                    if (out === 0 && frame === 0 && route === 0 && gap >= 150) { pick = base; break search; }
                    if (better(base, pick)) pick = base;
                }
            }
            if (pick.frame >= 3) {
                layerGroup.removeLayer(lab);
                sivLabelMarkers.pop();
                continue;
            }
            if (pick.k !== 0 || pick.t !== first.mt) {
                lab.setLatLng([pick.pin.lat, pick.pin.lng]);
                lab.setIcon(L.divIcon({ className: 'siv-lab-pin', iconSize: [0, 0], html: labelHtml(z, pick.deg, pick.ty) }));
            }
            if (z.type === 'TMA') {
                const arc = tmaArcIcon(z, pick.edge, pick.t, pick.side, W);
                if (arc) {
                    lab.setLatLng(arc.tl);
                    lab.setIcon(arc.icon);
                }
            }
            placed.push(pick.pin);
            } catch (err) {
                console.error('étiquette SIV', z.nom, ':', err?.message || err);
            }
        }
    }

    function _highlightPoly(poly) {
        if (highlighted === poly) return;
        _unhighlight();
        poly.bringToFront();
        const st = (polyMeta.get(poly) || {}).style || {};
        // Zone sélectionnée : aplat translucide de sa couleur de bordure
        const lit = (polyMeta.get(poly) || {}).lit;
        poly.setStyle({ weight: (st.lineW || st.weight || 2) + 2.5, fillColor: st.color, fillOpacity: lit ? ZONE_ACTIVE_FILL : HIGHLIGHT_FILL });
        highlighted = poly;
    }

    function _unhighlight() {
        if (highlighted && polyMeta.has(highlighted)) {
            const m = polyMeta.get(highlighted);
            const w = m.style.lineW || m.style.weight;
            highlighted.setStyle({ color: m.style.line || m.style.color, weight: m.lit ? w + 1.5 : w, fillOpacity: m.lit ? ZONE_ACTIVE_FILL : 0 });
        }
        highlighted = null;
    }

    function _findStackedAt(lat, lng) {
        const found = [];
        polyMeta.forEach((m, poly) => {
            if (_pointInRing(lat, lng, m.ring)) {
                found.push({ poly, ...m });
            }
        });
        return found;
    }

    // Étiquette de la zone cliquée (même gabarit que les obstacles) ; les autres zones
    // superposées au point cliqué sont listées dessous et deviennent la zone affichée au clic.
    function _showStackPopup(latlng, stacked, isFr, fromPoly = null) {
        let cur = Math.max(0, stacked.findIndex(s => s.poly === fromPoly));
        const html = () => `${stacked[cur].card || stacked[cur].tooltip}${stacked.length > 1 ? `
            <div class="airspace-stack zone-pop-stack">
                <div class="airspace-stack-title">${isFr ? `Aussi à cet endroit (${stacked.length - 1})` : `Also here (${stacked.length - 1})`}</div>
                ${stacked.map((s, i) => (i === cur ? '' : `
                    <div class="airspace-stack-item" data-idx="${i}">
                        <span class="airspace-dot" style="background:${s.style.color};"></span>
                        <span class="airspace-stack-name">${s.summary}</span>
                    </div>`)).join('')}
            </div>` : ''}`;
        const popup = L.popup({ className: 'agglo-popup', maxWidth: 320, closeButton: true })
            .setLatLng(latlng)
            .setContent(html())
            .openOn(map);
        openZonePopup = popup; openZonePoly = fromPoly;

        const bind = () => {
            popup.getElement()?.querySelectorAll('.airspace-stack-item').forEach(el => {
                el.addEventListener('click', (ev) => {
                    L.DomEvent.stopPropagation(ev);
                    const target = stacked[parseInt(el.dataset.idx, 10)];
                    if (!target) return;
                    cur = stacked.indexOf(target);
                    _highlightPoly(target.poly);
                    openZonePoly = target.poly;
                    popup.setContent(html());
                    bind();
                });
            });
        };
        bind();
    }

    // La couche reste sur la carte : couche Espaces masquée, elle ne dessine que les zones actives.
    function toggle(on) {
        visible = on;
        if (!map.hasLayer(layerGroup)) layerGroup.addTo(map);
        if (!loaded) loadForBounds(map.getBounds());
        else if (lastItems) _render(lastItems);
        if (controlsEl) {
            const btn = controlsEl.querySelector('.precip-toggle-airspaces');
            if (btn) {
                btn.classList.toggle('active', visible);
                btn.setAttribute('aria-pressed', String(visible));
            }
        }
    }

    function mountControls(el) {
        controlsEl = el;
        const isFr = state.lang === 'fr';

        let btn = el.querySelector('.precip-toggle-airspaces');
        if (!btn) {
            const group = document.createElement('div');
            group.className = 'precip-control-group';
            group.innerHTML = `
                <button class="precip-toggle precip-toggle-airspaces" aria-pressed="false" title="${isFr ? 'Espaces aériens (CTR, TMA, classes...)' : 'Airspaces (CTR, TMA, classes...)'}">
                    <i data-lucide="hexagon" style="width:14px;height:14px;"></i>
                    <span>${isFr ? 'Espaces' : 'Airspaces'}</span>
                    <span class="airspace-count" style="display:none; font-size:11px; background:rgba(56,189,248,0.2); color:#38BDF8; padding:0 5px; border-radius:8px; margin-left:2px; font-weight:700;"></span>
                </button>
            `;
            el.appendChild(group);
            btn = group.querySelector('.precip-toggle-airspaces');
            btn.addEventListener('click', () => toggle(!visible));
            if (window.lucide) window.lucide.createIcons({ root: el });
        }
    }

    function onMapMove() {
        updateBands();
        updateCrosses();
        if ((visible || _notamsZones().length || _routePts()) && map.getZoom() >= MIN_ZOOM) {
            loadForBounds(map.getBounds());
        }
        _placeSivLabels();
    }

    function onMapClick() {
        _unhighlight();
        map.closePopup();
    }

    map.on('moveend', onMapMove);
    map.on('zoomend', onMapMove);
    map.on('click', onMapClick);
    map.on('popupclose', (e) => {
        if (e.popup !== openZonePopup) return;
        // Ouvrir l'étiquette d'une autre zone ferme celle-ci : ne pas éteindre la nouvelle sélection
        if (highlighted === openZonePoly) _unhighlight();
        openZonePopup = null; openZonePoly = null;
    });
    // Dossier NOTAM ou relevé AZBA arrivé : redessiner, ou charger les zones si la couche Espaces
    // n'a jamais été ouverte (les zones actives s'affichent sans elle).
    const onNotamReady = () => {
        if (loaded && lastItems) _render(lastItems);
        else if (_notamsZones().length && map.getZoom() >= MIN_ZOOM) loadForBounds(map.getBounds());
    };
    document.addEventListener('notam-dossier-ready', onNotamReady);
    // Plan de vol tracé, modifié ou effacé : les zones P traversées s'allument ou s'éteignent.
    const onRouteDrawn = () => {
        if (loaded && lastItems) _render(lastItems);
        else if (_routePts() && map.getZoom() >= MIN_ZOOM) loadForBounds(map.getBounds());
    };
    document.addEventListener('route-drawn', onRouteDrawn);
    // Activité RTBA nationale : relevée dès que la carte existe, puis toutes les 30 min.
    document.addEventListener('azba-updated', onNotamReady);
    demarrerAzba();

    // Une zone s'allume ou s'éteint à l'heure de son créneau : contrôle chaque minute,
    // nouveau rendu seulement si l'ensemble des zones actives a changé.
    let litSig = '';
    function _litSignature(items) {
        const notams = _notamsZones();
        if (!notams.length || !Array.isArray(items)) return '';
        const now = Date.now();
        const keys = [];
        for (const as of items) {
            const k = _rdpKey(as.name);
            if (k && zoneActivation(k, notams, now, _zoneSunTimes(as))?.status === 'ACTIVE') keys.push(k);
        }
        return keys.sort().join(',');
    }
    const litTimer = setInterval(() => {
        if (!loaded || !lastItems) return;
        if (_litSignature(lastItems) !== litSig) _render(lastItems);
    }, 60 * 1000);

    function setGroup(g, on) {
        if (!AIRSPACE_GROUPS[g]) return;
        if (on) activeGroups.add(g); else activeGroups.delete(g);
        if (lastItems) _render(lastItems);
    }
    function getGroups() {
        const out = {};
        for (const g of Object.keys(AIRSPACE_GROUPS)) out[g] = activeGroups.has(g);
        return out;
    }

    return {
        mountControls,
        setGroup,
        getGroups,
        loadForBounds,
        toggle,
        get visible() { return visible; },
        destroy() {
            map.off('moveend', onMapMove);
            map.off('zoomend', onMapMove);
            map.off('click', onMapClick);
            document.removeEventListener('notam-dossier-ready', onNotamReady);
            document.removeEventListener('route-drawn', onRouteDrawn);
            document.removeEventListener('azba-updated', onNotamReady);
            clearInterval(litTimer);
            map.removeLayer(layerGroup);
            layerGroup = null;
            controlsEl = null;
            highlighted = null;
            polyMeta.clear();
            bandLayers = [];
            crossLayers = [];
        },
    };
}
