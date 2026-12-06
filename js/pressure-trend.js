import { state, I18N, fetchAvecRelais } from './core.js';
export const TENDANCE_MIN_H = 2;
export async function fetchPressureTrend(icao) {
    if (!icao) return null;
    try {
        const url = `https://aviationweather.gov/api/data/metar?ids=${icao}&hours=4&format=json`;
        const data = await fetchAvecRelais(url, 'json');
        if (!Array.isArray(data) || data.length < 2) return null;
        const points = data
            .map(m => {
                const raw = m.rawOb || m.rawMetar || m.rawText || '';
                const qnhMatch = raw.match(/\bQ(\d{4})\b/);
                const inHgMatch = raw.match(/\bA(\d{4})\b/);
                let qnh = null;
                if (qnhMatch) qnh = parseInt(qnhMatch[1], 10);
                else if (inHgMatch) qnh = Math.round(parseInt(inHgMatch[1], 10) / 100 * 33.8639);
                let obsTime = m.observeTime ? new Date(m.observeTime) : null;
                if (!obsTime || isNaN(obsTime)) {
                    const timeMatch = raw.match(/\b(\d{2})(\d{2})(\d{2})Z\b/);
                    if (timeMatch) {
                        const now = new Date();
                        let t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(),
                            parseInt(timeMatch[1], 10), parseInt(timeMatch[2], 10), parseInt(timeMatch[3], 10));
                        while (t - now.getTime() > 12 * 3600e3) t -= 24 * 3600e3;
                        while (now.getTime() - t > 36 * 3600e3) t += 24 * 3600e3;
                        obsTime = new Date(t);
                    }
                }
                return qnh !== null && obsTime && !isNaN(obsTime) ? { qnh, time: obsTime.getTime() } : null;
            })
            .filter(Boolean)
            .sort((a, b) => a.time - b.time);

        if (points.length < 2) return null;

        const oldest = points[0];
        const newest = points[points.length - 1];
        const deltaHpa = newest.qnh - oldest.qnh;
        const hoursSpan = (newest.time - oldest.time) / 3600000;
        // Pente des moindres carrés sur tous les relevés, et 2 h d'écart au moins : avec des QNH entiers,
        // deux relevés à 30 min (1013 puis 1012) donnaient -2 hPa/h sur un simple arrondi (audit du 06/12/2026).
        if (hoursSpan < TENDANCE_MIN_H) return null;
        const xs = points.map(p => (p.time - oldest.time) / 3600000);
        const mx = xs.reduce((s, x) => s + x, 0) / xs.length;
        const my = points.reduce((s, p) => s + p.qnh, 0) / points.length;
        let num = 0, den = 0;
        points.forEach((p, i) => { num += (xs[i] - mx) * (p.qnh - my); den += (xs[i] - mx) ** 2; });
        const trendHpaPerHour = den > 0 ? num / den : deltaHpa / hoursSpan;

        return {
            trendHpaPerHour,
            deltaHpa,
            hoursSpan,
            currentQnh: newest.qnh,
            oldestQnh: oldest.qnh,
        };
    } catch (e) {
        console.warn('Pressure trend fetch failed:', e);
        return null;
    }
}
export function evaluatePressureTrend(trend) {
    if (!trend || trend.trendHpaPerHour == null) return null;
    const isFr = state.lang === 'fr';
    const rate = trend.trendHpaPerHour;
    if (rate > 0.5) {
        return {
            level: 'ok',
            icon: 'trending-up',
            message: isFr
                ? `Pression en hausse (${rate.toFixed(1)} hPa/h) — temps stable`
                : `Pressure rising (${rate.toFixed(1)} hPa/h) — stable weather`,
        };
    }
    const absRate = Math.abs(rate);
    if (absRate >= 3) {
        return {
            level: 'danger',
            icon: 'trending-down',
            message: isFr
                ? `Pression en forte baisse (${rate.toFixed(1)} hPa/h) — dégradation imminente`
                : `Pressure falling sharply (${rate.toFixed(1)} hPa/h) — imminent deterioration`,
        };
    }
    if (absRate >= 2) {
        return {
            level: 'caution',
            icon: 'trending-down',
            message: isFr
                ? `Pression en baisse (${rate.toFixed(1)} hPa/h) — dégradation probable`
                : `Pressure falling (${rate.toFixed(1)} hPa/h) — likely deterioration`,
        };
    }
    if (absRate >= 1) {
        return {
            level: 'caution',
            icon: 'trending-down',
            message: isFr
                ? `Pression en légère baisse (${rate.toFixed(1)} hPa/h) — à surveiller`
                : `Pressure slightly falling (${rate.toFixed(1)} hPa/h) — monitor`,
        };
    }

    return {
        level: 'ok',
        icon: 'minus',
        message: isFr
            ? `Pression stable (${rate.toFixed(1)} hPa/h)`
            : `Pressure stable (${rate.toFixed(1)} hPa/h)`,
    };
}
