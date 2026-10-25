import { fetchOpenMeteo } from './core.js';

const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const MODEL = 'meteofrance_arome_france';
const LEVELS_HPA = [1000, 975, 950, 925, 900, 850, 800, 700, 600];
const WIND_LEVELS_HPA = [1000, 925, 850];
const MAX_SAMPLES = 16;
const KMH_TO_KT = 1 / 1.852;

const FT_PER_M = 3.28084;
const _cache = new Map();
const TTL_MS = 60 * 60 * 1000;
export function sampleProfilePoints(points, maxPoints = MAX_SAMPLES) {
    if (!Array.isArray(points) || points.length < 2) return null;
    const cap = Math.max(2, Math.floor(maxPoints) || MAX_SAMPLES);
    const n = points.length;
    if (n <= cap) return Array.from({ length: n }, (_, i) => i);
    const idx = [];
    for (let k = 0; k < cap; k++) {
        idx.push(Math.round(k * (n - 1) / (cap - 1)));
    }
    return [...new Set(idx)];
}
export function coverOpacity(coverPct) {
    const c = Number(coverPct);
    if (!Number.isFinite(c) || c < 10) return 0;
    return Math.round((0.10 + (Math.min(100, c) - 10) / 90 * 0.62) * 1000) / 1000;
}
export function coverOkta(coverPct) {
    const c = Number(coverPct);
    if (!Number.isFinite(c)) return 0;
    return Math.max(0, Math.min(8, Math.round(c / 12.5)));
}
export function coverClass(coverPct) {
    const okta = coverOkta(coverPct);
    if (okta < 1) return null;
    if (okta <= 2) return 'FEW';
    if (okta <= 4) return 'SCT';
    if (okta <= 7) return 'BKN';
    return 'OVC';
}
export function chartCeilingFt(terrainMaxFt, cruiseFt, cloudTopFt) {
    const base = Math.max(Number(terrainMaxFt) || 0, Number(cruiseFt) || 0) * 1.2 + 100;
    const byClouds = Math.min(2 * (Number(cruiseFt) || 0),
        (Number(cloudTopFt) || 0) * 1.2 + 100);
    return Math.max(base, byClouds);
}
function _interpSeq(lv, altFt, vals) {
    if (altFt <= lv[0].altFt) return vals[0];
    if (altFt >= lv[lv.length - 1].altFt) return vals[vals.length - 1];
    for (let k = 0; k < lv.length - 1; k++) {
        if (altFt >= lv[k].altFt && altFt <= lv[k + 1].altFt) {
            const f = (altFt - lv[k].altFt) / (lv[k + 1].altFt - lv[k].altFt);
            return vals[k] + (vals[k + 1] - vals[k]) * f;
        }
    }
    return vals[vals.length - 1];
}
export function interpLevelValue(levels, altFt, key) {
    const lv = (Array.isArray(levels) ? levels : [])
        .filter(l => Number.isFinite(l[key]) && Number.isFinite(l.altFt));
    if (!lv.length) return null;
    return _interpSeq(lv, altFt, lv.map(l => l[key]));
}
export function windAtAltitude(levels, altFt) {
    const lv = (Array.isArray(levels) ? levels : [])
        .filter(l => Number.isFinite(l.windKt) && Number.isFinite(l.windDir) && Number.isFinite(l.altFt));
    if (!lv.length) return null;
    const us = lv.map(l => -l.windKt * Math.sin(l.windDir * Math.PI / 180));
    const vs = lv.map(l => -l.windKt * Math.cos(l.windDir * Math.PI / 180));
    const u = _interpSeq(lv, altFt, us);
    const v = _interpSeq(lv, altFt, vs);
    return {
        kt: Math.round(Math.hypot(u, v)),
        dirFrom: (Math.round(Math.atan2(-u, -v) * 180 / Math.PI) + 360) % 360,
    };
}
export function cloudBaseFt(levels, minCoverPct = 37.5) {
    if (!Array.isArray(levels)) return null;
    for (const l of levels) {
        if (Number.isFinite(l.altFt) && Number.isFinite(l.cover) && l.cover >= minCoverPct) return l.altFt;
    }
    return null;
}
export function cloudBaseColor(baseFt) {
    if (!Number.isFinite(baseFt)) return null;
    if (baseFt < 1500) return '#dc2626';
    if (baseFt < 3000) return '#ea580c';
    if (baseFt < 5000) return '#ca8a04';
    return '#16a34a';
}
export function cloudTopFt(section, minCoverPct = 15) {
    if (!section?.samples) return 0;
    let top = 0;
    for (const s of section.samples) {
        for (const lv of s.levels || []) {
            if (lv.cover >= minCoverPct && lv.altFt > top) top = lv.altFt;
        }
    }
    return top;
}
function _parseLocation(d, targetMs, groundFt) {
    const h = d?.hourly;
    if (!h || !Array.isArray(h.time) || h.time.length === 0) return null;
    let i = 0, best = Infinity;
    for (let k = 0; k < h.time.length; k++) {
        const t = Date.parse(String(h.time[k]) + (String(h.time[k]).endsWith('Z') ? '' : 'Z'));
        if (!Number.isFinite(t)) continue;
        const dd = Math.abs(t - targetMs);
        if (dd < best) { best = dd; i = k; }
    }

    const levels = [];
    for (const p of LEVELS_HPA) {
        const cover = h[`cloud_cover_${p}hPa`]?.[i];
        const zM = h[`geopotential_height_${p}hPa`]?.[i];
        if (typeof cover !== 'number' || typeof zM !== 'number') continue;
        const altFt = Math.round(zM * FT_PER_M);
        if (altFt < groundFt - 50) continue;
        const lv = { hPa: p, altFt, cover: Math.round(Math.max(0, Math.min(100, cover))) };
        if (WIND_LEVELS_HPA.includes(p)) {
            const tC = h[`temperature_${p}hPa`]?.[i];
            const wS = h[`wind_speed_${p}hPa`]?.[i];
            const wD = h[`wind_direction_${p}hPa`]?.[i];
            if (typeof tC === 'number') lv.tempC = Math.round(tC * 10) / 10;
            if (typeof wS === 'number' && typeof wD === 'number') {
                lv.windKt = Math.round(wS * KMH_TO_KT);
                lv.windDir = Math.round(wD);
            }
        }
        levels.push(lv);
    }
    levels.sort((a, b) => a.altFt - b.altFt);
    return levels.length ? levels : null;
}
export async function fetchCloudSection(profilePoints, opts = {}) {
    const idxs = sampleProfilePoints(profilePoints);
    if (!idxs) return null;

    const totalMs = (Number.isFinite(opts.totalMinutes) && opts.totalMinutes > 0)
        ? opts.totalMinutes * 60000 : 0;

    const out = new Array(idxs.length).fill(null);
    const todo = new Map();
    idxs.forEach((pi, k) => {
        const p = profilePoints[pi];
        if (p?.lat == null || p?.lon == null) return;
        const tMs = Date.now() + Math.round(p.frac * totalMs);
        const key = `${p.lat.toFixed(1)},${p.lon.toFixed(1)}@${Math.floor(tMs / 3600000)}`;
        const cached = _cache.get(key);
        if (cached && Date.now() - cached.ts < TTL_MS) { out[k] = cached.levels; return; }
        const t = todo.get(key);
        if (t) t.pos.push(k);
        else todo.set(key, { key, lat: p.lat, lon: p.lon, pos: [k], targetMs: tMs, groundFt: p.elevFt ?? 0 });
    });
    if (todo.size === 0) {
        return out.every(l => l) ? _sectionOf(idxs, profilePoints, out) : null;
    }

    try {
        const vars = LEVELS_HPA.flatMap(p => [`cloud_cover_${p}hPa`, `geopotential_height_${p}hPa`])
            .concat(WIND_LEVELS_HPA.flatMap(p => [`temperature_${p}hPa`, `wind_speed_${p}hPa`, `wind_direction_${p}hPa`]))
            .join(',');
        const list = [...todo.values()];
        const url = `${ENDPOINT}?latitude=${list.map(t => t.lat).join(',')}` +
            `&longitude=${list.map(t => t.lon).join(',')}` +
            `&hourly=${vars}&forecast_days=2&timezone=UTC&models=${MODEL}`;

        let data;
        try { data = await fetchOpenMeteo(url); } catch { return null; }
        const arr = Array.isArray(data) ? data : (data ? [data] : null);
        if (!arr) return null;

        list.forEach((t, i) => {
            const levels = _parseLocation(arr[i], t.targetMs, t.groundFt);
            if (!levels) return;
            _cache.set(t.key, { levels, ts: Date.now() });
            for (const k of t.pos) out[k] = levels;
        });
        if (out.every(l => !l)) return null;
        return _sectionOf(idxs, profilePoints, out);
    } catch (e) {
        console.warn('Cloud section fetch failed:', e.message);
        return null;
    }
}
function _sectionOf(idxs, points, levelsArr) {
    const samples = [];
    idxs.forEach((pi, k) => {
        const levels = levelsArr[k];
        if (!levels) return;
        const p = points[pi];
        samples.push({ frac: p.frac, lat: p.lat, lon: p.lon, levels });
    });
    return samples.length ? { samples } : null;
}
export function _clearCache() { _cache.clear(); }
