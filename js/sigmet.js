import { state, I18N, fetchAvecRelais } from './core.js';
import { _distToSegmentNm } from './alternates.js';
const RELAY_SIGMET = 'https://meteo-relais.papabear56.workers.dev/sigmet';
const EN_FRANCE = (lat, lon) => lat >= 41 && lat <= 52 && lon >= -6 && lon <= 11;
export function parseAerowebSigmetXml(xml, doc) {
    const out = [];
    try {
        const d = doc
            || (typeof DOMParser !== 'undefined' ? new DOMParser().parseFromString(xml, 'text/xml') : null);
        if (!d) return out;
        d.querySelectorAll('message').forEach(m => {
            const raw = (m.textContent || '').trim();
            if (!raw || /pas de sigmet/i.test(raw)) return;
            for (const bloc of raw.split(/(?=(?:LF\w{2}|LFPW)\s+SIGMET\b)/i)) {
                const t = bloc.trim();
                if (/SIGMET/i.test(t) && t.length > 30) out.push({ raw: t, type: 'SIGMET' });
            }
        });
    } catch {   }
    return out;
}

export async function fetchSigmetAirmet(lat, lon, radiusDeg = 5) {
    if (lat == null || lon == null) return [];
    if (EN_FRANCE(lat, lon)) {
        try {
            const xml = await fetchAvecRelais(RELAY_SIGMET + '?codes=LFFF%20LFEE%20LFRR%20LFBB%20LFMH', 'text', 240);
            const items = parseAerowebSigmetXml(String(xml || ''));
            if (items.length) {
                return items.map(item => {
                    const allCoords = _extractCoords(item.raw);
                    return {
                        raw: item.raw,
                        type: item.type,
                        hazard: _inferHazard(item.raw),
                        obs: /OBS|OBSERVED/i.test(item.raw),
                        coords: allCoords,
                        polygon: allCoords.length >= 3 ? _toLeafletRing(allCoords) : null,
                        center: allCoords.length ? _centroid(allCoords) : null,
                        source: 'AEROWEB',
                    };
                });
            }
            if (/<\/root>/.test(String(xml || ''))) return [];
        } catch {  }
    }

    try {

        const url = `https://aviationweather.gov/api/data/sigmet?format=json`;
        const data = await fetchAvecRelais(url, 'json');

        if (!Array.isArray(data)) return null;

        const relevant = [];
        for (const item of data) {

            const raw = item.rawAirSigmet || item.rawText || item.raw || item.rawSigmet || '';
            if (!raw) continue;

            const coords = Array.isArray(item.coords) ? item.coords : [];
            const isNear = coords.some(c =>
                typeof c.lat === 'number' && typeof c.lon === 'number' &&
                Math.abs(c.lat - lat) <= radiusDeg && Math.abs(c.lon - lon) <= radiusDeg
            );

            const isNearFromText = coords.length === 0 && _isNearFromText(raw, lat, lon, radiusDeg);

            if (isNear || isNearFromText) {
                const allCoords = coords.length ? coords : _extractCoords(raw);
                relevant.push({
                    raw,
                    type: item.airSigmetType || (item.type === 'A' ? 'AIRMET' : 'SIGMET'),
                    hazard: item.hazard || _inferHazard(raw),
                    obs: /OBS|OBSERVED/i.test(raw),
                    coords: allCoords,
                    polygon: allCoords.length >= 3 ? _toLeafletRing(allCoords) : null,
                    center: allCoords.length ? _centroid(allCoords) : null,
                });
            }
        }

        return relevant;
    } catch (e) {
        console.warn('SIGMET/AIRMET fetch failed:', e);
        return null;
    }
}

function _isNearFromText(raw, lat, lon, radiusDeg) {
    const coords = _extractCoords(raw);
    return coords.some(c =>
        Math.abs(c.lat - lat) <= radiusDeg && Math.abs(c.lon - lon) <= radiusDeg
    );
}
export function _extractCoords(raw) {
    const coords = [];
    const push = (latDigits, ns, lonDigits, ew) => {
        const lat = _dmsToDeg(latDigits, 2);
        const lon = _dmsToDeg(lonDigits, 3);
        if (lat == null || lon == null) return;
        coords.push({ lat: ns === 'S' ? -lat : lat, lon: ew === 'W' ? -lon : lon });
    };

    const reIcao = /\b([NS])(\d{2,4})\s*([EW])(\d{2,5})/g;
    const reInverse = /\b(\d{2,4})([NS])\s*(\d{2,5})([EW])/g;
    let m;
    while ((m = reIcao.exec(raw)) !== null) push(m[2], m[1], m[4], m[3]);
    while ((m = reInverse.exec(raw)) !== null) push(m[1], m[2], m[3], m[4]);
    return coords;
}
function _dmsToDeg(digits, degLen) {
    if (digits.length === degLen) return parseInt(digits, 10);
    if (digits.length === degLen + 2) {
        return parseInt(digits.slice(0, degLen), 10) + parseInt(digits.slice(degLen), 10) / 60;
    }
    const rest = digits.slice(2);
    return parseInt(digits.slice(0, 2), 10) + (rest ? parseInt(rest, 10) / 60 : 0);
}
function _toLeafletRing(coords) {
    return coords.map(c => [c.lat, c.lon]);
}
function _centroid(coords) {
    if (!coords.length) return null;
    const sum = coords.reduce((acc, c) => ({ lat: acc.lat + c.lat, lon: acc.lon + c.lon }), { lat: 0, lon: 0 });
    return { lat: sum.lat / coords.length, lon: sum.lon / coords.length };
}
export const HAZARD_COLORS = {
    TS: '#EF4444',
    ICE: '#3B82F6',
    TURB: '#F97316',
    MTW: '#A855F7',
    HAIL: '#EF4444',
    VA: '#6B7280',
    IFR: '#94A3B8',
    OTHER: '#FBBF24',
};

function _inferHazard(raw) {
    const r = raw.toUpperCase();
    if (/\bTS\b|\bTHUNDERSTORM|CONVECTIVE/.test(r)) return 'TS';
    if (/\bICE\b|\bICING|\bFZRA/.test(r)) return 'ICE';
    if (/\bTURB|\bTURBULENCE/.test(r)) return 'TURB';
    if (/\bMTN|\bMOUNTAIN WAVE/.test(r)) return 'MTW';
    if (/\bHAIL|\bGR\b/.test(r)) return 'HAIL';
    if (/\bASH|\bVOLCANIC/.test(r)) return 'VA';
    if (/\bIFR|\bCIG|\bVIS/.test(r)) return 'IFR';
    return 'OTHER';
}
// Filtre géographique du GO/NO-GO (M5, audit 27/09) : sans position ou sans géométrie, le SIGMET est retenu.
export const SIGMET_ROUTE_NM = 40;

function _distNm(a, b) {
    const R = 3440.065, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const s = Math.sin(dLat / 2) ** 2
        + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

function _ptInPoly(pt, coords) {
    let inside = false;
    for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
        const yi = coords[i].lat, xi = coords[i].lon, yj = coords[j].lat, xj = coords[j].lon;
        if ((yi > pt.lat) !== (yj > pt.lat)
            && pt.lon < ((xj - xi) * (pt.lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}
function _cross(o, a, b) {
    return (a.lon - o.lon) * (b.lat - o.lat) - (a.lat - o.lat) * (b.lon - o.lon);
}
function _segmentsIntersect(p1, p2, q1, q2) {
    const d1 = _cross(q1, q2, p1), d2 = _cross(q1, q2, p2);
    const d3 = _cross(p1, p2, q1), d4 = _cross(p1, p2, q2);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}
// Proximité SIGMET/route : terrains dans le polygone, tronçon qui le coupe, ou distance tronçon–polygone
// sous le seuil, mesurée sur chaque tronçon et pas seulement aux terrains (audit 07/11, R-11).
export function _sigmetNear(s, pts, maxNm = SIGMET_ROUTE_NM) {
    if (!Array.isArray(pts) || !pts.length) return true;
    const coords = s?.coords;
    if (!Array.isArray(coords) || coords.length === 0) return true;
    const route = pts.filter(p => p?.lat != null && p?.lon != null);
    if (!route.length) return true;
    const edges = coords.length === 1 ? [[coords[0], coords[0]]]
        : coords.map((a, k) => [a, coords[(k + 1) % coords.length]]);
    for (const p of route) {
        if (coords.length >= 3 && _ptInPoly(p, coords)) return true;
        for (const [a, b] of edges) {
            const d = a === b ? _distNm(p, a) : _distToSegmentNm(p, a, b).nm;
            if (d <= maxNm) return true;
        }
    }
    for (let k = 0; k < route.length - 1; k++) {
        const a = route[k], b = route[k + 1];
        if (a.lat === b.lat && a.lon === b.lon) continue;
        for (const [c, d] of edges) {
            if (c !== d && _segmentsIntersect(a, b, c, d)) return true;
        }
        for (const c of coords) {
            if (_distToSegmentNm(c, a, b).nm <= maxNm) return true;
        }
    }
    return false;
}

export function evaluateSigmetAirmet(sigmets, pts = null, maxNm = SIGMET_ROUTE_NM) {
    if (!sigmets || sigmets.length === 0) return [];
    const isFr = state.lang === 'fr';
    const results = [];

    const hazardLabels = {
        'TS': { fr: 'Orages (SIGMET)', en: 'Thunderstorms (SIGMET)', icon: 'cloud-lightning', level: 'danger' },
        'ICE': { fr: 'Givrage (SIGMET/AIRMET)', en: 'Icing (SIGMET/AIRMET)', icon: 'snowflake', level: 'danger' },
        'TURB': { fr: 'Turbulence (SIGMET/AIRMET)', en: 'Turbulence (SIGMET/AIRMET)', icon: 'wind', level: 'caution' },
        'MTW': { fr: 'Onde de montagne', en: 'Mountain wave', icon: 'mountain-snow', level: 'caution' },
        'HAIL': { fr: 'Grêle', en: 'Hail', icon: 'cloud-hail', level: 'danger' },
        'VA': { fr: 'Cendres volcaniques', en: 'Volcanic ash', icon: 'cloudy', level: 'danger' },
        'IFR': { fr: 'Conditions IFR (AIRMET)', en: 'IFR conditions (AIRMET)', icon: 'cloud-fog', level: 'caution' },
        'OTHER': { fr: 'Phénomène météo significatif', en: 'Significant weather', icon: 'alert-triangle', level: 'caution' },
    };

    // Un SIGMET signale un phénomène sévère par définition (turbulence et onde de montagne comprises) : danger.
    // Un AIRMET signale un phénomène modéré : prudence (audit 07/11, R-12).
    const byHazard = new Map();
    for (const s of sigmets) {
        if (!_sigmetNear(s, pts, maxNm)) continue;
        const lbl = hazardLabels[s.hazard] || hazardLabels.OTHER;
        const isAirmet = /AIRMET/i.test(String(s.type || ''));
        const level = isAirmet ? 'caution'
            : (s.hazard === 'TURB' || s.hazard === 'MTW') ? 'danger' : lbl.level;
        const prev = byHazard.get(s.hazard);
        if (prev && (prev.level === 'danger' || level !== 'danger')) continue;
        byHazard.set(s.hazard, { level, icon: lbl.icon, text: isFr ? lbl.fr : lbl.en });
    }
    results.push(...byHazard.values());

    return results;
}
