import { sampleElevationsTerrarium } from './terrain-tiles.js';
import { distanceNm } from './geo.js';
import { idbOpen, idbGet } from './idb.js';
async function _fetchElevation(url) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);
    try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) return null;
        return await res.json();
    } finally {
        clearTimeout(timeoutId);
    }
}

const ENDPOINT = 'https://api.open-meteo.com/v1/elevation';
const FT_PER_M = 3.28084;

const DEFAULT_SAMPLES = 20;
// Un point par NM environ : une crête entre deux points de 3 NM n'était pas vue (audit du 06/12/2026, P2-15).
// Les tuiles Terrarium sont lues en local ; le repli Open-Meteo est interrogé par paquets de 100 points.
export const PAS_RELIEF_NM = 1;
const MAX_SAMPLES = 300;
const OM_MAX_POINTS = 100;
export function nbEchantillonsRelief(distNm) {
    return Math.max(20, Math.min(MAX_SAMPLES, Math.round(distNm / PAS_RELIEF_NM) + 1));
}

const _cache = new Map();
const TTL_MS = 24 * 60 * 60 * 1000;

export async function fetchRouteElevation(fromLat, fromLon, toLat, toLon, samples, endElevFt = null) {
    if (fromLat == null || toLat == null) return null;

    let n = DEFAULT_SAMPLES;
    if (samples == null) {
        const distNm = _haversineNm(fromLat, fromLon, toLat, toLon);
        n = nbEchantillonsRelief(distNm);
    } else {
        n = Math.max(2, Math.min(samples, MAX_SAMPLES));
    }

    const key = `${fromLat.toFixed(2)},${fromLon.toFixed(2)},${toLat.toFixed(2)},${toLon.toFixed(2)},${n}`
        + `,${
            Array.isArray(endElevFt) ? endElevFt.map(v => Number.isFinite(v) ? Math.round(v) : '').join('|') : ''
        }`;
    const cached = _cache.get(key);
    if (cached && Date.now() - cached.ts < TTL_MS) return cached.profile;
    try {
        const persisted = await _idbGetProfile(key);
        if (persisted?.profile && Date.now() - persisted.ts < TTL_MS) {
            _cache.set(key, { profile: persisted.profile, ts: persisted.ts });
            return persisted.profile;
        }
    } catch {  }

    try {
        const gc = _greatCirclePoints(fromLat, fromLon, toLat, toLon, n);
        const lats = gc.map(p => p.lat.toFixed(4));
        const lons = gc.map(p => p.lon.toFixed(4));
        let elevs = null;
        try {
            elevs = await sampleElevationsTerrarium(lats.map((v, i) => ({ lat: parseFloat(v), lon: parseFloat(lons[i]) })));
            if (Array.isArray(elevs) && elevs.length !== n) elevs = null;
        } catch { elevs = null; }
        if (!elevs) {
            elevs = [];
            for (let i0 = 0; i0 < n; i0 += OM_MAX_POINTS) {
                const url = `${ENDPOINT}?latitude=${lats.slice(i0, i0 + OM_MAX_POINTS).join(',')}&longitude=${lons.slice(i0, i0 + OM_MAX_POINTS).join(',')}`;
                let data;
                try {
                    data = await _fetchElevation(url);
                } catch (e) {
                    console.warn('Route elevation fetch error:', e.message);
                    return null;
                }
                if (!Array.isArray(data?.elevation)) return null;
                elevs.push(...data.elevation);
            }
        }
        if (!Array.isArray(elevs) || elevs.length !== n) return null;

        const points = [];
        for (let i = 0; i < n; i++) {
            const elevFt = Math.round(elevs[i] * FT_PER_M);
            const frac = i / (n - 1);
            points.push({
                lat: parseFloat(lats[i]),
                lon: parseFloat(lons[i]),
                elevFt,
                frac,
            });
        }
        if (Array.isArray(endElevFt)) {
            if (Number.isFinite(endElevFt[0])) points[0].elevFt = Math.round(endElevFt[0]);
            if (Number.isFinite(endElevFt[1])) points[points.length - 1].elevFt = Math.round(endElevFt[1]);
        }

        let maxFt = -Infinity, minFt = Infinity, sumFt = 0;
        for (const p of points) {
            if (p.elevFt > maxFt) maxFt = p.elevFt;
            if (p.elevFt < minFt) minFt = p.elevFt;
            sumFt += p.elevFt;
        }

        const profile = {
            points,
            maxFt,
            minFt,
            avgFt: Math.round(sumFt / points.length),
        };

        _cache.set(key, { profile, ts: Date.now() });
        _idbPutProfile(key, profile).catch(() => {});
        return profile;
    } catch (e) {
        console.warn('Route elevation fetch failed:', e.message);
        return null;
    }
}
const _IDB_NAME = 'route-elevation:v3';
const _ouvrirIdb = () => idbOpen(_IDB_NAME, 1, req => req.result.createObjectStore('cache', { keyPath: 'key' }));
async function _idbPutProfile(key, profile) {
    const db = await _ouvrirIdb();
    const tx = db.transaction('cache', 'readwrite');
    tx.objectStore('cache').put({ key, profile, ts: Date.now() });
}
const _idbGetProfile = (key) => idbGet(_ouvrirIdb, 'cache', key);

// minClearanceFt : marge conseillée (orange en dessous) ; legalMinFt : hauteur minimale réglementaire (rouge en dessous).
export function evaluateClearance(profile, cruiseAltFt, minClearanceFt = 1000, obstacles = null, frFrom = 0, frTo = 1, legalMinFt = 0) {
    if (!profile?.points?.length) return { minClearanceFt: null, worstPoint: null, worstObstacle: null, level: 'ok' };

    const a = Number.isFinite(frFrom) ? frFrom : 0;
    const b = Number.isFinite(frTo) ? frTo : 1;
    const lo = Math.min(a, b), hi = Math.max(a, b);
    let worst = null;
    let worstClear = Infinity;
    let worstObstacle = null;

    let pts = profile.points.filter(p => p.frac >= lo && p.frac <= hi);
    const fr = profile.points.map(p => p.frac).filter(Number.isFinite);
    if (!pts.length && fr.length && lo <= Math.max(...fr) && hi >= Math.min(...fr)) {
        const mid = (lo + hi) / 2;
        const near = profile.points.reduce((m, p) =>
            (Number.isFinite(p.frac) && (!m || Math.abs(p.frac - mid) < Math.abs(m.frac - mid)) ? p : m), null);
        pts = near ? [near] : [];
    }
    for (const p of pts) {
        const clear = cruiseAltFt - p.elevFt;
        if (clear < worstClear) {
            worstClear = clear;
            worst = p;
        }
    }
    if (!worst) return { minClearanceFt: null, worstPoint: null, worstObstacle: null, level: 'ok' };
    if (Array.isArray(obstacles)) {
        for (const o of obstacles) {
            if (!Number.isFinite(o.topFt)) continue;
            if (Number.isFinite(o.frac) && (o.frac < lo || o.frac > hi)) continue;
            const clear = cruiseAltFt - o.topFt;
            if (clear < worstClear) {
                worstClear = clear;
                worstObstacle = o;
            }
        }
    }

    let level = 'ok';
    if (worstClear < 0 || worstClear < legalMinFt) level = 'danger';
    else if (worstClear < minClearanceFt) level = 'caution';

    return { minClearanceFt: worstClear, worstPoint: worst, worstObstacle, level, belowTerrain: worstClear < 0 };
}

export function waypointFracs(profile, waypoints) {
    if (!profile?.points?.length || !Array.isArray(waypoints) || waypoints.length < 2) return null;
    const fr = [];
    for (const wp of waypoints) {
        if (wp?.lat == null || wp?.lon == null) return null;
        // Les étapes se suivent : chacune est cherchée après la précédente (circuit fermé, aller-retour).
        const apres = fr.length ? fr[fr.length - 1] : -Infinity;
        let best = null, bestD = Infinity;
        for (const p of profile.points) {
            if (p.lat == null || p.lon == null || !(p.frac >= apres)) continue;
            const d = _haversineNm(p.lat, p.lon, wp.lat, wp.lon);
            if (d < bestD) { bestD = d; best = p.frac; }
        }
        if (best == null) return null;
        fr.push(best);
    }
    return fr;
}

export const PROFILE_CLIMB_FPM = 700;
export const PROFILE_DESCENT_FPM = 500;

export function chartTopFt(highestFt) {
    return Math.ceil(((Number(highestFt) || 0) + 1000) / 500) * 500;
}

export function chartStepFt(topFt) {
    const n = Math.max(1, Math.ceil((Number(topFt) || 500) / 8 / 500));
    return 500 * n;
}

export function flightProfilePoints(segs, groundAt) {
    if (!Array.isArray(segs) || !segs.length || typeof groundAt !== 'function') return null;
    let curFt = groundAt(segs[0].f0);
    const pts = [[segs[0].f0, curFt]];
    for (const s of segs) {
        if (!Number.isFinite(s.f0) || !Number.isFinite(s.f1) || !Number.isFinite(s.altFt)) continue;
        const gs = s.gsKt > 0 ? s.gsKt : 100;
        const nm = s.nm > 0 ? s.nm : 1;
        const span = s.f1 - s.f0;
        if (span <= 0) continue;
        const nmToFrac = span / nm;
        const endFt = s.poseEnd ? groundAt(s.f1) : s.altFt;
        const delta = s.altFt - curFt;
        let upNm = (delta > 0 ? delta / PROFILE_CLIMB_FPM : -delta / PROFILE_DESCENT_FPM) * gs / 60;
        let downNm = Math.max(0, s.altFt - endFt) / PROFILE_DESCENT_FPM * gs / 60;
        let upFrac = upNm * nmToFrac;
        let downFrac = downNm * nmToFrac;
        if (upFrac + downFrac > span) {
            const k = span / (upFrac + downFrac);
            upFrac *= k;
            downFrac *= k;
        }
        pts.push([s.f0 + upFrac, s.altFt]);
        pts.push([s.f1 - downFrac, s.altFt]);
        pts.push([s.f1, endFt]);
        curFt = endFt;
    }
    return pts;
}

export function _clearCache() { _cache.clear(); }
export async function fetchMultiSegmentElevation(segments, wpElevFt = null) {
    if (!Array.isArray(segments) || !segments.length) return null;

    const profiles = [];
    const distances = [];
    let totalNm = 0;

    for (let s = 0; s < segments.length; s++) {
        const [fla, flo, tla, tlo] = segments[s];
        const ends = Array.isArray(wpElevFt) ? [wpElevFt[s], wpElevFt[s + 1]] : null;
        const prof = await fetchRouteElevation(fla, flo, tla, tlo, null, ends);
        if (!prof) return null;
        const nm = _haversineNm(fla, flo, tla, tlo);
        profiles.push(prof);
        distances.push(nm);
        totalNm += nm;
    }

    if (totalNm === 0) return null;
    const allPoints = [];
    let cumNm = 0;
    for (let s = 0; s < profiles.length; s++) {
        const prof = profiles[s];
        const segNm = distances[s];
        const start = allPoints.length > 0 ? 1 : 0;
        for (let i = start; i < prof.points.length; i++) {
            const p = prof.points[i];
            const localFrac = i / (prof.points.length - 1);
            const globalFrac = (cumNm + localFrac * segNm) / totalNm;
            allPoints.push({ ...p, frac: globalFrac });
        }
        cumNm += segNm;
    }

    const elevs = allPoints.map(p => p.elevFt);
    return {
        points: allPoints,
        maxFt: Math.max(...elevs),
        minFt: Math.min(...elevs),
        avgFt: Math.round(elevs.reduce((a, b) => a + b, 0) / elevs.length),
    };
}

export function altitudeOnProfile(pts, frac) {
    if (!Array.isArray(pts) || !pts.length || !Number.isFinite(frac)) return null;
    if (frac <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
        const [f0, a0] = pts[i - 1], [f1, a1] = pts[i];
        if (frac <= f1) return f1 > f0 ? a0 + (a1 - a0) * (frac - f0) / (f1 - f0) : a1;
    }
    return pts[pts.length - 1][1];
}

export function clearanceColor(clearanceFt, regFt = 1000, legalFt = 0) {
    if (!Number.isFinite(clearanceFt)) return '#94A3B8';
    if (clearanceFt < 0 || clearanceFt < legalFt) return '#EF4444';
    if (clearanceFt < regFt) return '#FBBF24';
    return '#4ADE80';
}

export function aerodromesVue3d(points, fromIcao, toIcao) {
    if (!Array.isArray(points) || points.length < 1) return [];
    const bout = (p, icao) => {
        const code = typeof icao === 'string' ? icao.trim().toUpperCase() : '';
        if (!code || !Number.isFinite(p?.lat) || !Number.isFinite(p?.lon)) return null;
        return { icao: code, lat: p.lat, lon: p.lon, elevFt: Number.isFinite(p.elevFt) ? p.elevFt : 0 };
    };
    const liste = [bout(points[0], fromIcao), bout(points[points.length - 1], toIcao)].filter(Boolean);
    return liste.filter((a, i) => liste.findIndex(b => b.icao === a.icao) === i);
}

export function profileLengthKm(points) {
    if (!Array.isArray(points)) return 0;
    let km = 0;
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if ([a?.lat, a?.lon, b?.lat, b?.lon].every(Number.isFinite)) {
            km += _haversineNm(a.lat, a.lon, b.lat, b.lon, false) * 1.852;
        }
    }
    return km;
}

function _haversineNm(lat1, lon1, lat2, lon2, round = true) {
    const nm = distanceNm(lat1, lon1, lat2, lon2);
    return round ? Math.round(nm) : nm;
}
export function _greatCirclePoints(lat1, lon1, lat2, lon2, n) {
    if (!(n >= 2)) return n === 1 ? [{ lat: lat1, lon: lon1 }] : [];
    const toRad = d => d * Math.PI / 180;
    const toDeg = r => r * 180 / Math.PI;
    const f1 = toRad(lat1), l1 = toRad(lon1), f2 = toRad(lat2), l2 = toRad(lon2);
    const d = 2 * Math.asin(Math.min(1, Math.sqrt(
        Math.sin((f2 - f1) / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin((l2 - l1) / 2) ** 2)));
    const out = [];
    for (let i = 0; i < n; i++) {
        if (d < 1e-9) { out.push({ lat: lat1, lon: lon1 }); continue; }
        const t = i / (n - 1);
        const a = Math.sin((1 - t) * d) / Math.sin(d);
        const b = Math.sin(t * d) / Math.sin(d);
        const x = a * Math.cos(f1) * Math.cos(l1) + b * Math.cos(f2) * Math.cos(l2);
        const y = a * Math.cos(f1) * Math.sin(l1) + b * Math.cos(f2) * Math.sin(l2);
        const z = a * Math.sin(f1) + b * Math.sin(f2);
        out.push({
            lat: toDeg(Math.atan2(z, Math.hypot(x, y))),
            lon: toDeg(Math.atan2(y, x)),
        });
    }
    return out;
}

// Point en route projeté sur le segment de profil le plus proche, pas posé sur le point de profil le plus
// proche : les changements d'altitude du dessin tombent à l'aplomb du point (audit du 06/12/2026).
export function fracSurProfil(points, wp) {
    if (!Array.isArray(points) || !wp) return null;
    const pts = points.filter(p => p.lat != null && p.lon != null && Number.isFinite(p.frac));
    if (!pts.length) return null;
    if (pts.length === 1) return pts[0].frac;
    const k = Math.cos(wp.lat * Math.PI / 180);
    let best = null, bestD = Infinity;
    for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        const ax = (a.lon - wp.lon) * k, ay = a.lat - wp.lat;
        const bx = (b.lon - wp.lon) * k, by = b.lat - wp.lat;
        const dx = bx - ax, dy = by - ay;
        const l2 = dx * dx + dy * dy;
        const u = l2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
        const d = (ax + u * dx) ** 2 + (ay + u * dy) ** 2;
        if (d < bestD) { bestD = d; best = a.frac + u * (b.frac - a.frac); }
    }
    return best;
}
