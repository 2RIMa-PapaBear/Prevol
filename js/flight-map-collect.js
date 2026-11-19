
import {
    AIRSPACE_STYLE, AIRSPACE_GROUPS, MAX_BASE_FT, _limitFt, _limitTxt, _rdpKey,
    _expandFileItem, _decodeType, _decodeIcaoClass, _geometryToLatLngs, fetchAirspacesForBbox,
} from './airspaces.js';
import { zoneActiveToday } from './azba.js';
import { computeMapBounds, pickTileZoom, safeTileRange, mapArea } from './flight-map-pdf.js';
import { loadZoneFreqServices, zoneFreqInfo, terrainFreqText } from './airspace-freq.js';
import { parseRadioPoints } from './radio-points.js';
import { loadSiaAux, getSiaAirfield, getSiaRunways } from './sia-data.js';
import { classifyOaciSymbol, oaciRunwayBearing } from './oaci-symbols.js';
const _hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const SCREEN_COLORS = Object.fromEntries(
    Object.entries(AIRSPACE_STYLE).map(([k, v]) => [k, _hexRgb(v.color)])
);
const PRINT_COLORS = SCREEN_COLORS;
const PRINT_WEIGHT = {
    CTR: 0.8, TMA: 0.8, CTA: 0.7, SIV: 1.0, ATZ: 0.6,
    RESTRICTED: 0.9, DANGER: 0.9, PROHIBITED: 1.0, DROP: 0.9,
    'A': 1.0, 'B': 1.0, 'C': 0.9, 'D': 0.8, TMZ: 0.7, RMZ: 0.7,
};
export function chosenGroups() {
    if (typeof document === 'undefined') return null;
    const boxes = [...document.querySelectorAll('input[data-rp-airgroup]')];
    if (!boxes.length) return null;
    return new Set(boxes.filter(b => b.checked).map(b => b.dataset.rpAirgroup));
}
export function normalizeZones(items, { notams = [], now = Date.now(), services = null, groups = null } = {}) {
    const kindToGroup = {};
    for (const [g, def] of Object.entries(AIRSPACE_GROUPS)) for (const k of def.kinds) kindToGroup[k] = g;
    const allowed = groups === null ? null : new Set(
        [...groups].flatMap(g => AIRSPACE_GROUPS[g]?.kinds || [])
    );
    const out = [];
    for (const raw of items || []) {
        const as = raw && raw.geometry ? raw : _expandFileItem(raw);
        if (!as || !as.geometry || !as.geometry.coordinates) continue;
        const nameU = String(as.name || as.designator || '').toUpperCase();
        if (/\bFIR\b|\bUIR\b|\bLTA\b/.test(nameU)) continue;
        const kind0 = _decodeType(as) || 'OTHER';
        if (kind0 === 'CTA') continue;
        if (!as._sia && (as.type === 10 || as.type === 11 || as.type === 27)) continue;
        const baseFt = _limitFt(as.lowerLimit ?? as.lower) ?? 0;
        if (baseFt > MAX_BASE_FT) continue;
        if (allowed && !allowed.has(kind0)) continue;

        const kind = kind0;
        const color = PRINT_COLORS[kind] || PRINT_COLORS.OTHER;
        const dashedAzba = notams.length > 0
            && !zoneActiveToday({ hor: as.hor, key: _rdpKey(as.name) }, notams, now, null);
        const radiusKm = (as.radius && typeof as.radius.value === 'number') ? as.radius.value : 5;
        const rings = _geometryToLatLngs(as.geometry, radiusKm);
        if (!rings.length) continue;

        const style = AIRSPACE_STYLE[kind] || AIRSPACE_STYLE.OTHER;
        const lo = _limitTxt(as.lowerLimit) || 'SFC';
        const up = _limitTxt(as.upperLimit);
        let freq = null;
        if (services && (kind === 'CTR' || kind === 'TMA' || kind === 'SIV')) {
            const fi = zoneFreqInfo(as, kind, services);
            if (fi) freq = fi.tag ? `${fi.freq} ${fi.tag}` : fi.freq;
        }
        const DARK = [26, 26, 26];
        const SIVC = [43, 93, 52];
        const MARKED = new Set(['PROHIBITED', 'RESTRICTED', 'DANGER', 'A', 'B', 'C']);
        const SLASH = new Set(['RESTRICTED', 'DANGER', 'A', 'B', 'C']);
        const lineStyle = kind === 'SIV'
            ? { color: SIVC, w: 2.0, dash: [2, 4.5] }
            : (kind === 'RMZ' || kind === 'TMZ')
                ? { color: DARK, w: 1.0, dash: [3, 3, 8, 3] }
                : kind === 'CTR'
                    ? { color: DARK, w: 0.5, dash: [8, 3] }
                    : MARKED.has(kind)
                        ? { color, w: 0.55, dash: null }
                        : { color: DARK, w: 0.5, dash: null };
        const BANDED = { CTR: 5, TMA: 5 };
        out.push({
            rings,
            color, fill: color,
            lineStyle,
            bandW: BANDED[kind] ?? 0,
            crosses: kind === 'PROHIBITED',
            slashes: SLASH.has(kind),
            weight: PRINT_WEIGHT[kind] ?? 0.7,
            dashed: dashedAzba || kind === 'SIV',
            label: zoneMapLabel(as, kind, style),
            sub: up ? `${lo} - ${up}` : lo,
            kind,
            freq,
        });
    }
    return out;
}

export function zoneMapLabel(as, kind, style = {}) {
    const name = String(as?.name || style.label || kind).trim();
    if (kind !== 'CTR' && kind !== 'TMA') return name;
    let cls = '';
    try { cls = String(_decodeIcaoClass(as) || as?.icaoClass || as?.classe || '').trim().toUpperCase(); } catch { cls = ''; }
    if (/^[A-G]$/.test(cls) && !new RegExp(`\\(${cls}\\)$`).test(name)) return `${name} (${cls})`;
    return name;
}

const LEGEND_GROUPS = (isFr) => ([
    { kinds: ['CTR'], color: _hexRgb(AIRSPACE_GROUPS.ctr.color), label: isFr ? 'CTR (tirets)' : 'CTR (dashed)', dashed: true },
    { kinds: ['TMA'], color: _hexRgb(AIRSPACE_GROUPS.tma.color), label: isFr ? 'TMA (trait plein)' : 'TMA (solid)' },
    { kinds: ['SIV'], color: _hexRgb(AIRSPACE_GROUPS.siv.color), label: 'SIV', dashed: true },
    { kinds: ['ATZ'], color: _hexRgb(AIRSPACE_GROUPS.atz.color), label: 'ATZ' },
    {
        kinds: ['RESTRICTED', 'PROHIBITED', 'DANGER', 'DROP', 'A', 'B', 'C', 'D'],
        color: _hexRgb(AIRSPACE_GROUPS.rpd.color), label: isFr ? 'Zones R · P · D' : 'R · P · D',
    },
    { kinds: ['TMZ', 'RMZ'], color: _hexRgb(AIRSPACE_GROUPS.tmz.color), label: 'TMZ · RMZ' },
]);
export function zoneLegend(zones, isFr = true) {
    const kinds = new Set(zones.map((z) => z.kind));
    return LEGEND_GROUPS(isFr)
        .filter((g) => g.kinds.some((k) => kinds.has(k)))
        .map((g) => ({ label: g.label, color: g.color, dashed: !!g.dashed }));
}

const TILE_HOSTS = ['a', 'b', 'c'];
const PDF_BASEMAPS = {
    satellite: {
        url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        maxNative: 19, label: 'Esri World Imagery',
    },
    'ign-ortho': {
        url: (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&FORMAT=image/jpeg`,
        maxNative: 19, label: 'IGN — Géoportail — Licence Ouverte 2.0',
    },
    'ign-plan': {
        url: (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&FORMAT=image/png`,
        maxNative: 19, label: 'IGN Plan — Géoportail — Licence Ouverte 2.0',
    },
    osm: {
        url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
        maxNative: 19, label: '© OpenStreetMap contributors',
    },
    terrain: {
        url: (z, x, y) => `https://${TILE_HOSTS[(x + y * 3) % 3]}.tile.opentopomap.org/${z}/${x}/${y}.png`,
        maxNative: 17, label: '© OpenTopoMap (CC-BY-SA)',
    },
};
export function chosenBasemap(storage = null) {
    let saved = null;
    try { saved = (storage || localStorage).getItem('mt-basemap'); } catch { }
    return PDF_BASEMAPS[saved] ? saved : 'ign-plan';
}

export const TILE_FALLBACK_BG = '#F2EFE9';
const TILE_TIMEOUT_MS = 8000;
function _loadTileImg(src, timeoutMs = TILE_TIMEOUT_MS) {
    return new Promise((resolve) => {
        const img = new Image();
        let done = false;
        const end = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
        const t = setTimeout(() => end(null), timeoutMs);
        img.crossOrigin = 'anonymous';
        img.onload = () => end(img.naturalWidth > 0 || img.width > 0 ? img : null);
        img.onerror = () => end(null);
        img.src = src + (src.includes('?') ? '&' : '?') + 'cors=1';
    });
}
export async function compositeBasemapTiles(bounds, range, key) {
    if (typeof document === 'undefined') return null;
    const bm = PDF_BASEMAPS[key] || PDF_BASEMAPS['ign-plan'];
    const bw = range.nx * 256, bh = range.ny * 256;
    let canvas, ctx;
    try {
        canvas = document.createElement('canvas');
        canvas.width = bw; canvas.height = bh;
        ctx = canvas.getContext('2d');
        ctx.fillStyle = TILE_FALLBACK_BG;
        ctx.fillRect(0, 0, bw, bh);
    } catch { return null; }
    const dz = Math.max(0, range.z - bm.maxNative);
    const nz = range.z - dz;
    const ntx0 = Math.floor(range.x0 / 2 ** dz), nty0 = Math.floor(range.y0 / 2 ** dz);
    const ntx1 = Math.floor((range.x0 + range.nx - 1) / 2 ** dz), nty1 = Math.floor((range.y0 + range.ny - 1) / 2 ** dz);
    const scale = 256 * 2 ** dz;
    const jobs = [];
    for (let tx = ntx0; tx <= ntx1; tx++) for (let ty = nty0; ty <= nty1; ty++) jobs.push({ tx, ty });
    const deadline = Date.now() + 30000;
    const loaded = new Set();
    const runPass = async (list) => {
        let i = 0;
        const worker = async () => {
            while (i < list.length && Date.now() < deadline) {
                const j = list[i++];
                const img = await _loadTileImg(bm.url(nz, j.tx, j.ty), Math.max(1000, Math.min(TILE_TIMEOUT_MS, deadline - Date.now())));
                if (img) {
                    ctx.drawImage(img, j.tx * scale - range.x0 * 256, j.ty * scale - range.y0 * 256, scale, scale);
                    loaded.add(j);
                }
            }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
    };
    await runPass(jobs);
    const missing = jobs.filter(j => !loaded.has(j));
    if (missing.length && Date.now() < deadline) await runPass(missing);
    if (!loaded.size) return null;
    try {
        return { z: range.z, single: { data: canvas.toDataURL('image/jpeg', 0.82), fmt: 'JPEG' }, label: bm.label, missingTiles: jobs.length - loaded.size };
    } catch { return null; }
}

export const compositeOtmTiles = (bounds, range) => compositeBasemapTiles(bounds, range, 'terrain');
export async function withOaciInfo(pts) {
    try { await loadSiaAux(); } catch {  }
    let aptByCode = null;
    try {
        let json = null;
        if (typeof document === 'undefined') {
            const { default: fs } = await import('node:fs');
            const { default: path } = await import('node:path');
            const { fileURLToPath } = await import('node:url');
            const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
            json = JSON.parse(fs.readFileSync(path.join(root, 'data', 'airports.json'), 'utf8'));
        } else {
            const res = await fetch('data/airports.json', { cache: 'no-store' });
            if (res.ok) json = await res.json();
        }
        const items = json?.items || json || [];
        aptByCode = new Map((Array.isArray(items) ? items : []).map((a) => [a.icao, a]));
    } catch {  }
    return (pts || []).map((p) => {
        if (!p?.code) return p;
        // Hors France, le symbole vient de data/airports.json (cap et revêtement de la plus longue piste).
        const apt = aptByCode?.get(String(p.code).toUpperCase()) || null;
        const cls = classifyOaciSymbol(p.code, null, null, apt);
        if (!cls) return p;
        const elev = apt?.elevation;
        return {
            ...p,
            oaci: { icon: cls.icon, bearing: oaciRunwayBearing(p.code, null, apt) },
            elevFt: Number.isFinite(elev) ? Math.round(elev) : null,
        };
    });
}
export async function collectNavaids(bounds, route) {
    let json = null;
    try {
        if (typeof document === 'undefined') {
            const { default: fs } = await import('node:fs');
            const { default: path } = await import('node:path');
            const { fileURLToPath } = await import('node:url');
            const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
            json = JSON.parse(fs.readFileSync(path.join(root, 'data', 'radio-points.json'), 'utf8'));
        } else {
            const res = await fetch('data/radio-points.json', { cache: 'no-store' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            json = await res.json();
        }
    } catch { return []; }
    const parsed = parseRadioPoints(json);
    if (!parsed) return [];
    const all = [];
    for (const k of ['vor', 'vor-dme', 'ndb', 'dme', 'tacan', 'vor-tacan'])
        for (const it of parsed[k] || []) all.push({ kind: k, ident: it.ident, lat: it.lat, lon: it.lon, freq: it.freq, name: it.officialName || null });
    const inBox = all.filter((n) => n.lat >= bounds.minLat && n.lat <= bounds.maxLat
        && n.lon >= bounds.minLon && n.lon <= bounds.maxLon);
    const d2 = (n) => Math.min(...(route || []).map((p) => (p.lat - n.lat) ** 2 + (p.lon - n.lon) ** 2));
    return inBox.sort((a, b2) => d2(a) - d2(b2)).slice(0, 24);
}
export async function buildFlightMapData({
    isFr = true, generatedLabel = '', routeLabel = '',
    route = [], alternates = [], notams = [],
} = {}) {
    if (!route.length && !alternates.length) return null;
    const bounds = computeMapBounds(route, alternates, { aspect: mapArea().w / mapArea().h });
    const z = pickTileZoom(bounds);
    const range = safeTileRange(bounds, z);

    let tiles = null;
    try { tiles = await compositeBasemapTiles(bounds, range, chosenBasemap()); } catch {  }
    let items = [];
    try {
        items = await fetchAirspacesForBbox(bounds.minLat, bounds.minLon, bounds.maxLat, bounds.maxLon) || [];
    } catch {  }
    let services = null;
    try { services = await loadZoneFreqServices(); } catch {  }
    const withTerrainFreq = async (pts) => {
        const out = [];
        for (const p of pts || []) {
            if (!p || !p.code) { out.push(p); continue; }
            let t = null;
            try { t = await terrainFreqText(p.code); } catch {  }
            out.push(t ? { ...p, freq: t } : p);
        }
        return out;
    };
    const routeT = await withOaciInfo(await withTerrainFreq(route));
    const alternatesT = await withOaciInfo(await withTerrainFreq(alternates));

    const zones = normalizeZones(items, { notams, now: Date.now(), services, groups: chosenGroups() });
    const legend = zoneLegend(zones, isFr);
    const hasAzbaDash = zones.some((zn) => zn.dashed && zn.kind !== 'SIV');
    const navaids = await collectNavaids(bounds, route);
    return {
        isFr, generatedLabel, routeLabel,
        bounds, tiles,
        route: routeT, alternates: alternatesT, zones, legend, navaids,
        legendNote: hasAzbaDash
            ? (isFr ? 'Plein : active ou sans info · pointillé : non active ce jour (AZBA)'
                : 'Solid: active or unknown · dashed: not active today (AZBA)')
            : '',
    };
}
