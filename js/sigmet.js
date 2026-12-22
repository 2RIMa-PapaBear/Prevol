import { state, I18N, fetchAvecRelais } from './core.js';
import { distanceNm, _distToSegmentNm } from './geo.js';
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

// Un message « CNL SIGMET n » annule le SIGMET n de la même FIR : ni l'un ni l'autre ne compte plus.
export function retireSigmetAnnules(list) {
    if (!Array.isArray(list)) return list;
    const id = (raw) => { const m = /\b([A-Z]{4})\s+(SIGMET|AIRMET)\s+(\w+)/i.exec(raw || ''); return m ? `${m[1]} ${m[2]} ${m[3]}`.toUpperCase() : null; };
    const annules = new Set();
    for (const s of list) {
        const m = /\bCNL\s+(SIGMET|AIRMET)\s+(\w+)/i.exec(s?.raw || '');
        const fir = /\b([A-Z]{4})\s+(?:SIGMET|AIRMET)\b/i.exec(s?.raw || '');
        if (m && fir) annules.add(`${fir[1]} ${m[1]} ${m[2]}`.toUpperCase());
    }
    return list.filter(s => !/\bCNL\s+(?:SIGMET|AIRMET)\b/i.test(s?.raw || '') && !annules.has(id(s?.raw)));
}

export const SOURCE_SECOURS = 'aviationweather.gov';
const URL_SIGMET_SECOURS = 'https://aviationweather.gov/api/data/isigmet?format=json';
function _depuisTexte(raw, type, source) {
    const coords = _extractCoords(raw);
    return {
        raw, type, source,
        hazard: _inferHazard(raw),
        obs: /OBS|OBSERVED/i.test(raw),
        coords,
        polygon: coords.length >= 3 && !_limitesSigmet(raw).length ? _toLeafletRing(coords) : null,
        center: coords.length ? _centroid(coords) : null,
    };
}
export function sigmetsFranceSecours(data, nowMs = Date.now()) {
    if (!Array.isArray(data)) return [];
    const items = data
        .filter(x => /^LF(FF|EE|RR|BB|MM)$/.test(x?.firId || '') && x.rawSigmet)
        .map(x => _depuisTexte(String(x.rawSigmet).replace(/^W[A-Z]FR\d{2}\s+LFPW\s+\d{6}[^\n]*\n/, '').trim(), 'SIGMET', SOURCE_SECOURS));
    return retireSigmetAnnules(items).filter(s => sigmetEnVigueur(s, nowMs));
}
export function sigmetsDeSecours(list) {
    return Array.isArray(list) && list.some(s => s?.source === SOURCE_SECOURS);
}

export async function fetchSigmetAirmet(lat, lon, radiusDeg = 5) {
    if (lat == null || lon == null) return [];
    // En France, AEROWEB fait foi. En panne (relais en échec ou réponse sans </root>), les SIGMET français
    // d'aviationweather.gov servent de secours, signalés comme tels ; une liste de secours vide vaut
    // « SIGMET indisponibles » (null), jamais « aucun SIGMET » (audit 06/12, P1-3).
    if (EN_FRANCE(lat, lon)) {
        try {
            const xml = await fetchAvecRelais(RELAY_SIGMET + '?codes=LFFF%20LFEE%20LFRR%20LFBB%20LFMH', 'text', 240);
            const items = retireSigmetAnnules(parseAerowebSigmetXml(String(xml || '')));
            if (items.length) {
                return items.map(item => _depuisTexte(item.raw, item.type, 'AEROWEB'));
            }
            if (/<\/root>/.test(String(xml || ''))) return [];
        } catch {  }
        try {
            const secours = sigmetsFranceSecours(await fetchAvecRelais(URL_SIGMET_SECOURS, 'json', 240));
            return secours.length ? secours : null;
        } catch {  }
        return null;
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
                    polygon: allCoords.length >= 3 && !_limitesSigmet(raw).length ? _toLeafletRing(allCoords) : null,
                    center: allCoords.length ? _centroid(allCoords) : null,
                    validTo: item.validTimeTo ?? null,
                });
            }
        }

        return retireSigmetAnnules(relevant);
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
    // Longueur inhabituelle (E0050) : les degrés tiennent toujours sur degLen chiffres.
    const rest = digits.slice(degLen);
    return parseInt(digits.slice(0, degLen), 10) + (rest.length === 2 ? parseInt(rest, 10) / 60 : 0);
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
    DS: '#B45309',
    IFR: '#94A3B8',
    OTHER: '#FBBF24',
};

// Phénomène d'un SIGMET d'après son texte, abréviations OACI comprises (annexe 3, tableau A6-1) :
// TSGR (orage avec grêle), MTW (onde orographique), VA CLD (cendres), DS/SS (tempête de poussière ou de sable).
export function _inferHazard(raw) {
    const r = String(raw || '').toUpperCase();
    if (/\bTS(GR|GS|RA)?\b|\bTHUNDERSTORM|CONVECTIVE/.test(r)) return 'TS';
    if (/\bVA\s+(CLD|ERUPTION)\b|\bASH\b|\bVOLCANIC/.test(r)) return 'VA';
    if (/\bICE\b|\bICING|\bFZRA/.test(r)) return 'ICE';
    if (/\bTURB|\bTURBULENCE/.test(r)) return 'TURB';
    if (/\bMTW\b|\bMTN\s+WAVE|\bMOUNTAIN WAVE/.test(r)) return 'MTW';
    if (/\bHAIL|\bGR\b/.test(r)) return 'HAIL';
    if (/\b(HVY\s+)?(DS|SS)\b|\bDUSTSTORM|\bSANDSTORM/.test(r)) return 'DS';
    if (/\bIFR|\bCIG|\bVIS|\bMTN?\s+OBSC/.test(r)) return 'IFR';
    return 'OTHER';
}
// Filtre géographique du GO/NO-GO (M5, audit 27/09) : sans position ou sans géométrie, le SIGMET est retenu.
export const SIGMET_ROUTE_NM = 40;
// Prompt 21 (R101) : un SIGMET expiré ne compte plus, ni au GO/NO-GO ni sur la carte. Fin de validité tirée
// de validTimeTo (aviationweather.gov) ou de « VALID jjhhmm/jjhhmm » (AEROWEB), en UTC. Sans fin lisible,
// le SIGMET reste compté, par prudence.
export function finValiditeSigmet(s, nowMs = Date.now()) {
    const v = s?.validTo;
    if (v != null && v !== '') {
        const t = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v);
        if (Number.isFinite(t)) return t;
    }
    const m = /\bVALID\s+\d{6}\/(\d{2})(\d{2})(\d{2})\b/i.exec(String(s?.raw || ''));
    if (!m) return null;
    const j = +m[1], h = +m[2], mn = +m[3];
    if (j < 1 || j > 31 || h > 24 || mn > 59) return null;
    // Le mois n'est pas écrit : celui qui place la fin au plus près de maintenant (passage de fin de mois).
    const now = new Date(nowMs);
    let best = null;
    for (const k of [-1, 0, 1]) {
        const t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, j, h, mn);
        if (new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, j)).getUTCDate() !== j) continue;
        if (best == null || Math.abs(t - nowMs) < Math.abs(best - nowMs)) best = t;
    }
    return best;
}
export function sigmetEnVigueur(s, nowMs = Date.now()) {
    const fin = finValiditeSigmet(s, nowMs);
    return fin == null || nowMs <= fin;
}

function _distNm(a, b) { return distanceNm(a.lat, a.lon, b.lat, b.lon); }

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
// Zone décrite par des limites et non par un polygone (annexe 3, A6-1) : « N OF LINE N4500 W00100 - N4600 E00500 »,
// « S OF N4630 », « W OF E00300 », éventuellement reliées par AND. Le SIGMET couvre tout le côté désigné
// de la FIR, pas seulement les abords de la ligne.
const _DIRS = { N: [0, 1], NE: [1, 1], E: [1, 0], SE: [1, -1], S: [0, -1], SW: [-1, -1], W: [-1, 0], NW: [-1, 1] };
export function _limitesSigmet(raw) {
    const r = String(raw || '').toUpperCase();
    const out = [];
    let m;
    const reLigne = /\b(NE|NW|SE|SW|N|E|S|W)\s+OF\s+LINE\s+((?:[NS]\d{2,4}\s*[EW]\d{3,5}(?:\s*-\s*)?)+)/g;
    while ((m = reLigne.exec(r)) !== null) {
        const ligne = _extractCoords(m[2]);
        if (ligne.length >= 2) out.push({ dir: m[1], ligne });
    }
    const reLat = /\b(N|S)\s+OF\s+([NS])(\d{2,4})\b(?!\s*[EW]\d)/g;
    while ((m = reLat.exec(r)) !== null) {
        const v = _dmsToDeg(m[3], 2);
        if (v != null) out.push({ dir: m[1], lat: m[2] === 'S' ? -v : v });
    }
    const reLon = /\b(E|W)\s+OF\s+([EW])(\d{3,5})\b/g;
    while ((m = reLon.exec(r)) !== null) {
        const v = _dmsToDeg(m[3], 3);
        if (v != null) out.push({ dir: m[1], lon: m[2] === 'W' ? -v : v });
    }
    return out;
}
function _ligneProche(p, ligne) {
    let best = null;
    for (let k = 0; k < ligne.length - 1; k++) {
        const d = _distToSegmentNm(p, ligne[k], ligne[k + 1]).nm;
        if (!best || d < best.d) best = { a: ligne[k], b: ligne[k + 1], d };
    }
    return best;
}
function _duCote(p, l) {
    if (l.lat != null) return l.dir === 'N' ? p.lat >= l.lat : p.lat <= l.lat;
    if (l.lon != null) return l.dir === 'E' ? p.lon >= l.lon : p.lon <= l.lon;
    const seg = _ligneProche(p, l.ligne);
    if (!seg) return true;
    const [dx, dy] = _DIRS[l.dir];
    const ref = { lat: (seg.a.lat + seg.b.lat) / 2 + dy, lon: (seg.a.lon + seg.b.lon) / 2 + dx };
    const cp = _cross(seg.a, seg.b, p), cr = _cross(seg.a, seg.b, ref);
    return cp === 0 || (cp > 0) === (cr > 0);
}
function _distLimiteNm(p, l) {
    if (l.lat != null) return Math.abs(p.lat - l.lat) * 60;
    if (l.lon != null) return Math.abs(p.lon - l.lon) * 60 * Math.cos(p.lat * Math.PI / 180);
    return _ligneProche(p, l.ligne)?.d ?? Infinity;
}
function _pointsRoute(route, pasNm = 5) {
    const out = [route[0]];
    for (let k = 0; k < route.length - 1; k++) {
        const a = route[k], b = route[k + 1];
        const n = Math.max(1, Math.ceil(_distNm(a, b) / pasNm));
        for (let i = 1; i <= n; i++) out.push({ lat: a.lat + (b.lat - a.lat) * i / n, lon: a.lon + (b.lon - a.lon) * i / n });
    }
    return out;
}
function _procheZoneLimites(limites, route, maxNm) {
    const pts = _pointsRoute(route);
    for (const p of pts) {
        if (limites.every(l => _duCote(p, l))) return true;
    }
    // Hors zone mais à moins de maxNm d'une limite, du bon côté des autres.
    for (const p of pts) {
        for (const l of limites) {
            if (_distLimiteNm(p, l) <= maxNm && limites.every(o => o === l || _duCote(p, o))) return true;
        }
    }
    return false;
}
// Proximité SIGMET/route : terrains dans le polygone, tronçon qui le coupe, ou distance tronçon–polygone
// sous le seuil, mesurée sur chaque tronçon et pas seulement aux terrains (audit 07/11, R-11).
export function _sigmetNear(s, pts, maxNm = SIGMET_ROUTE_NM) {
    if (!Array.isArray(pts) || !pts.length) return true;
    const route = pts.filter(p => p?.lat != null && p?.lon != null);
    if (!route.length) return true;
    const limites = _limitesSigmet(s?.raw);
    if (limites.length) return _procheZoneLimites(limites, route, maxNm);
    const coords = s?.coords;
    if (!Array.isArray(coords) || coords.length === 0) return true;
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

export const SIGMET_PLANCHER_VOL_FT = 10000;
export const SIGMET_MARGE_VERTICALE_FT = 2000;
export function baseSigmetFt(raw) {
    const r = String(raw || '').toUpperCase();
    if (/\bSFC\b/.test(r)) return 0;
    if (/\b\d+\s*(?:FT|M)\b/.test(r)) return null;
    const bases = [...r.matchAll(/\bFL\s?(\d{3})\s*(?:\/|-|AND)\s*(?:FL\s?)?\d{3}\b|\bABV\s+FL\s?(\d{3})\b/g)]
        .map(m => Number(m[1] ?? m[2]) * 100);
    return bases.length ? Math.min(...bases) : null;
}
export function sigmetAuDessusDuVol(s, altVolFt = null) {
    if (s?.hazard !== 'TURB' && s?.hazard !== 'ICE') return false;
    const base = baseSigmetFt(s.raw);
    const plafond = Math.max(SIGMET_PLANCHER_VOL_FT, (Number.isFinite(altVolFt) ? altVolFt : 0) + SIGMET_MARGE_VERTICALE_FT);
    return base != null && base > plafond;
}
export function evaluateSigmetAirmet(sigmets, pts = null, maxNm = SIGMET_ROUTE_NM, nowMs = Date.now(), altVolFt = null) {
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
        'DS': { fr: 'Tempête de poussière ou de sable', en: 'Dust or sand storm', icon: 'tornado', level: 'danger' },
        'IFR': { fr: 'Conditions IFR (AIRMET)', en: 'IFR conditions (AIRMET)', icon: 'cloud-fog', level: 'caution' },
        'OTHER': { fr: 'Phénomène météo significatif', en: 'Significant weather', icon: 'alert-triangle', level: 'caution' },
    };

    // Un SIGMET signale un phénomène sévère par définition (turbulence et onde de montagne comprises) : danger.
    // Un AIRMET signale un phénomène modéré : prudence (audit 07/11, R-12).
    const byHazard = new Map();
    for (const s of sigmets) {
        if (!sigmetEnVigueur(s, nowMs)) continue;
        if (!_sigmetNear(s, pts, maxNm)) continue;
        if (sigmetAuDessusDuVol(s, altVolFt)) continue;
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
