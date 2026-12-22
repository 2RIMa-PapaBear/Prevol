import { fetchOpenMeteo } from './core.js';
import { dansDomaineArome } from './vent-prevu.js';

const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const MODELE_AROME = 'meteofrance_seamless';
const LEVELS_HPA = [1000, 950, 925, 900, 850, 800, 700];
const HPA_TO_FT = { 1000: 363, 950: 1775, 925: 2503, 900: 3246, 850: 4786, 800: 6396, 700: 9880 };
const KT_PER_KMH = 1 / 1.852;
const _cache = new Map();
const TTL_MS = 60 * 60 * 1000;
// Prévision horaire : 30 min d'écart en temps normal, 1 h quand le départ est juste avant la première heure.
const ECART_VENT_MAX_MS = 90 * 60 * 1000;
const heureUtc = (ms) => new Date(ms).toISOString().slice(0, 13) + ':00';

export function parModele(points) {
    const arome = points.filter(p => dansDomaineArome(p.lat, p.lon));
    const autres = points.filter(p => !arome.includes(p));
    return [{ modele: MODELE_AROME, points: arome }, { modele: null, points: autres }].filter(l => l.points.length);
}
export function niveauxAutour(altFt) {
    const auDessus = LEVELS_HPA.findIndex(p => HPA_TO_FT[p] >= altFt);
    const rang = auDessus < 0 ? LEVELS_HPA.length : auDessus;
    const debut = Math.max(0, Math.min(rang - 2, LEVELS_HPA.length - 4));
    return LEVELS_HPA.slice(debut, debut + 4);
}
function _cle(p, tMs, altFt) {
    const niveaux = altFt == null ? '' : '|' + niveauxAutour(altFt)[0];
    return `${p.lat.toFixed(1)},${p.lon.toFixed(1)}@${Math.floor(tMs / 3600000)}${niveaux}`;
}
export function pointsACharger(points, altFt) {
    const maintenant = Date.now();
    return points.filter(p => !(maintenant - (_cache.get(_cle(p, maintenant, altFt))?.ts ?? -Infinity) < TTL_MS));
}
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
export async function fetchWindsAloftMulti(points, targetMs, { altFt = null } = {}) {
    if (!Array.isArray(points) || points.length === 0) return null;
    const niveaux = altFt == null ? LEVELS_HPA : niveauxAutour(altFt);

    const out = new Array(points.length).fill(null);
    const todo = new Map();
    points.forEach((p, idx) => {
        if (p?.lat == null || p?.lon == null) return;
        const tMs = _targetMsFor(targetMs, idx);
        const key = _cle(p, tMs, altFt);
        const cached = _cache.get(key);
        if (cached && Date.now() - cached.ts < TTL_MS) { out[idx] = cached.winds; return; }
        const t = todo.get(key);
        if (t) t.idxs.push(idx);
        else todo.set(key, { key, lat: p.lat, lon: p.lon, idxs: [idx], targetMs: tMs });
    });
    if (todo.size === 0) return out;

    try {
        const vars = niveaux.flatMap(p => [`windspeed_${p}hPa`, `winddirection_${p}hPa`, `geopotential_height_${p}hPa`]).join(',');

        const list = [...todo.values()];
        const heures = list.map(t => Math.floor(t.targetMs / 3600e3) * 3600e3);
        const periode = altFt == null ? 'forecast_days=2'
            : `start_hour=${heureUtc(Math.min(...heures))}&end_hour=${heureUtc(Math.max(...heures) + 3600e3)}`;
        await Promise.all(parModele(list).map(async ({ modele, points: lot }) => {
            const url = `${ENDPOINT}?latitude=${lot.map(t => t.lat).join(',')}` +
                `&longitude=${lot.map(t => t.lon).join(',')}` +
                `&hourly=${vars}&${periode}&timezone=UTC${modele ? `&models=${modele}` : ''}`;

            let data;
            try { data = await fetchOpenMeteo(url); } catch { return; }
            const arr = Array.isArray(data) ? data : (data ? [data] : []);
            lot.forEach((t, i) => {
                const winds = _parseWindsLocation(arr[i], t.targetMs);
                if (!winds) return;
                _cache.set(t.key, { winds, ts: Date.now() });
                for (const idx of t.idxs) out[idx] = winds;
            });
        }));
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
