import { fetchOpenMeteo } from './core.js';

const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const LEVELS_HPA = [1000, 975, 950, 925, 900, 850, 800, 700];
const HPA_TO_FT = { 1000: 363, 975: 1061, 950: 1775, 925: 2503, 900: 3246, 850: 4786, 800: 6396, 700: 9880 };
const KT_PER_KMH = 1 / 1.852;
const _cache = new Map();
const TTL_MS = 60 * 60 * 1000;
// Prévision horaire : 30 min d'écart en temps normal, 1 h quand le départ est juste avant la première heure.
const ECART_VENT_MAX_MS = 90 * 60 * 1000;
function _targetMsFor(targetMs, idx) {
    if (Array.isArray(targetMs)) {
        const t = targetMs[idx];
        return Number.isFinite(t) ? t : Date.now();
    }
    return Number.isFinite(targetMs) ? targetMs : Date.now();
}
function _parseWindsLocation(d, targetMs) {
    const h = d?.hourly;
    if (!h || !Array.isArray(h.time) || h.time.length === 0) return null;
    let i = 0, best = Infinity;
    for (let k = 0; k < h.time.length; k++) {
        const t = Date.parse(String(h.time[k]) + (String(h.time[k]).endsWith('Z') ? '' : 'Z'));
        if (!Number.isFinite(t)) continue;
        const dd = Math.abs(t - targetMs);
        if (dd < best) { best = dd; i = k; }
    }
    // Au-delà, le vent serait celui d'une autre heure (prévision périmée, arrivée hors fenêtre) : pas de vent inventé.
    if (best > ECART_VENT_MAX_MS) return null;

    const winds = [];
    for (const p of LEVELS_HPA) {
        const speedKmh = h[`windspeed_${p}hPa`]?.[i];
        const dir = h[`winddirection_${p}hPa`]?.[i];
        if (typeof speedKmh !== 'number' || typeof dir !== 'number') continue;
        const ghM = h[`geopotential_height_${p}hPa`]?.[i];
        const altFt = typeof ghM === 'number' && Number.isFinite(ghM) ? Math.round(ghM * 3.28084) : HPA_TO_FT[p];
        winds.push({ altFt, speedKt: Math.round(speedKmh * KT_PER_KMH), dir });
    }
    winds.sort((a, b) => a.altFt - b.altFt);
    return winds.length ? winds : null;
}
export async function fetchWindsAloftMulti(points, targetMs) {
    if (!Array.isArray(points) || points.length === 0) return null;

    const out = new Array(points.length).fill(null);
    const todo = new Map();
    points.forEach((p, idx) => {
        if (p?.lat == null || p?.lon == null) return;
        const tMs = _targetMsFor(targetMs, idx);
        const key = `${p.lat.toFixed(1)},${p.lon.toFixed(1)}@${Math.floor(tMs / 3600000)}`;
        const cached = _cache.get(key);
        if (cached && Date.now() - cached.ts < TTL_MS) { out[idx] = cached.winds; return; }
        const t = todo.get(key);
        if (t) t.idxs.push(idx);
        else todo.set(key, { key, lat: p.lat, lon: p.lon, idxs: [idx], targetMs: tMs });
    });
    if (todo.size === 0) return out;

    try {
        const vars = LEVELS_HPA.flatMap(p => [`windspeed_${p}hPa`, `winddirection_${p}hPa`, `geopotential_height_${p}hPa`]).join(',');

        const list = [...todo.values()];
        const url = `${ENDPOINT}?latitude=${list.map(t => t.lat).join(',')}` +
            `&longitude=${list.map(t => t.lon).join(',')}` +
            `&hourly=${vars}&forecast_days=2&timezone=UTC`;

        let data;
        try { data = await fetchOpenMeteo(url); } catch { return out; }
        const arr = Array.isArray(data) ? data : (data ? [data] : null);
        if (!arr) return out;

        list.forEach((t, i) => {
            const winds = _parseWindsLocation(arr[i], t.targetMs);
            if (!winds) return;
            _cache.set(t.key, { winds, ts: Date.now() });
            for (const idx of t.idxs) out[idx] = winds;
        });
        return out;
    } catch (e) {
        console.warn('Winds aloft multi fetch failed:', e.message);
        return out;
    }
}
export async function fetchWindsAloft(lat, lon, targetMs) {
    if (lat == null || lon == null) return null;
    const arr = await fetchWindsAloftMulti([{ lat, lon }], targetMs);
    return arr ? arr[0] : null;
}
export function weightedMeanWind(entries) {
    if (!Array.isArray(entries)) return null;
    let u = 0, v = 0, w = 0;
    for (const e of entries) {
        const wt = Number(e?.weight);
        const wind = e?.wind;
        if (!wind || !(wt > 0) || !Number.isFinite(wind.speedKt) || !Number.isFinite(wind.dir)) continue;
        const rad = wind.dir * Math.PI / 180;
        u -= Math.sin(rad) * wind.speedKt * wt;
        v -= Math.cos(rad) * wind.speedKt * wt;
        w += wt;
    }
    if (!w) return null;
    const speedKt = Math.round(Math.hypot(u, v) / w);
    if (speedKt === 0) return { speedKt: 0, dir: 0 };
    const dir = ((Math.round(Math.atan2(-u, -v) * 180 / Math.PI) + 360) % 360) % 360;
    return { speedKt, dir };
}
export function getWindAtAltitude(winds, altFt) {
    if (!Array.isArray(winds) || winds.length === 0) return null;
    if (altFt <= winds[0].altFt) return { speedKt: winds[0].speedKt, dir: winds[0].dir };
    const last = winds[winds.length - 1];
    if (altFt >= last.altFt) return { speedKt: last.speedKt, dir: last.dir };
    for (let i = 0; i < winds.length - 1; i++) {
        const a = winds[i], b = winds[i + 1];
        if (altFt >= a.altFt && altFt <= b.altFt) {
            const t = b.altFt > a.altFt ? (altFt - a.altFt) / (b.altFt - a.altFt) : 0;
            const ua = -Math.sin(a.dir * Math.PI / 180) * a.speedKt, va = -Math.cos(a.dir * Math.PI / 180) * a.speedKt;
            const ub = -Math.sin(b.dir * Math.PI / 180) * b.speedKt, vb = -Math.cos(b.dir * Math.PI / 180) * b.speedKt;
            const u = ua + (ub - ua) * t, v = va + (vb - va) * t;
            const speedKt = Math.round(Math.hypot(u, v));
            if (speedKt === 0) return { speedKt: 0, dir: _interpAngle(a.dir, b.dir, t) };
            const dir = ((Math.round(Math.atan2(-u, -v) * 180 / Math.PI) % 360) + 360) % 360;
            return { speedKt, dir };
        }
    }
    return null;
}
function _interpAngle(a, b, t) {
    let diff = b - a;
    if (diff > 180) diff -= 360;
    else if (diff < -180) diff += 360;
    let r = a + diff * t;
    return Math.round(((r % 360) + 360) % 360);
}
export function _clearCache() { _cache.clear(); }
