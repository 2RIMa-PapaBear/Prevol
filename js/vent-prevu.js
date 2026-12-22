export const HORIZON_MS = 6 * 3600e3;
export const PAS_MS = 15 * 60e3;
const HEURE_MS = 3600e3;
const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const MODELE = 'meteofrance_arome_france_15min';

export function dansDomaineArome(lat, lon) {
    return Number.isFinite(lat) && Number.isFinite(lon) && lat >= 37.5 && lat <= 55.4 && lon >= -12 && lon <= 16;
}

export function urlVentPrevu(lat, lon, nowMs = Date.now()) {
    const debut = Math.floor(nowMs / HEURE_MS) * HEURE_MS;
    const iso = (ms) => new Date(ms).toISOString().slice(0, 16);
    return `${ENDPOINT}?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&models=${MODELE}`
        + '&minutely_15=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kn&timezone=UTC'
        + `&start_minutely_15=${iso(debut)}&end_minutely_15=${iso(debut + HORIZON_MS + HEURE_MS)}`;
}

export function assemblerPrevision(icao, donnees) {
    const m = donnees?.minutely_15;
    if (!Array.isArray(m?.time) || donnees.minutely_15_units?.wind_speed_10m !== 'kn') return null;
    const points = [];
    m.time.forEach((t, i) => {
        const ms = Date.parse(t + ':00Z');
        const [ff, dd, raf] = [m.wind_speed_10m?.[i], m.wind_direction_10m?.[i], m.wind_gusts_10m?.[i]];
        if (!Number.isFinite(ms) || !Number.isFinite(ff)) return;
        const kt = Math.round(ff);
        const gustKt = Number.isFinite(raf) && Math.round(raf) > kt ? Math.round(raf) : null;
        points.push({ ms, dir: Number.isFinite(dd) && kt > 0 ? dd : null, kt, gustKt });
    });
    return points.length ? { icao: String(icao).toUpperCase(), points } : null;
}

export function pointsAVenir(prevision, icao, codeMessage, nowMs = Date.now()) {
    const code = String(icao || '').toUpperCase();
    if (!prevision || !code || prevision.icao !== code || String(codeMessage || '').toUpperCase() === code) return [];
    return prevision.points.filter(p => p.ms > nowMs - PAS_MS && p.ms <= nowMs + HORIZON_MS);
}

export function parHeure(points) {
    const heures = new Map();
    for (const p of points) {
        const ms = Math.floor(p.ms / HEURE_MS) * HEURE_MS;
        const h = heures.get(ms);
        if (!h) { heures.set(ms, { ms, dir: p.dir, kt: p.kt, gustKt: p.gustKt }); continue; }
        if (p.kt > h.kt) { h.kt = p.kt; h.dir = p.dir; }
        if (p.gustKt != null) h.gustKt = Math.max(h.gustKt ?? 0, p.gustKt);
    }
    return [...heures.values()].slice(0, 6);
}
