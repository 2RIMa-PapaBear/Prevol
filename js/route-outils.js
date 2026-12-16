import { distanceNm as greatCircleDistanceNm } from './geo.js';

export { greatCircleDistanceNm };

export const TAXI_MIN_DEP = 5;
export const TAXI_MIN_ARR = 5;
export const INTEGRATION_MIN = 5;

export function minutesJusquAtterrissage(plan) {
    const vol = plan?.totalTimeMin ?? plan?.legTimeMin ?? 0;
    const sol = Number.isFinite(plan?.fuel?.groundMin) ? Math.max(0, plan.fuel.groundMin - TAXI_MIN_ARR) : 0;
    return (Number.isFinite(vol) ? vol : 0) + sol;
}

export function cheapestWaypointInsertion(depIcao, wps, destIcao, newIcao, coordsOf) {
    const dep = coordsOf(depIcao);
    const dest = coordsOf(destIcao);
    const x = coordsOf(newIcao);
    const legCoords = wps.map(coordsOf);
    if (!dep || !dest || !x || legCoords.some(c => !c)) return null;

    const legLen = (seq) => {
        let s = 0;
        for (let i = 0; i < seq.length - 1; i++) {
            s += greatCircleDistanceNm(seq[i].lat, seq[i].lon, seq[i + 1].lat, seq[i + 1].lon);
        }
        return s;
    };

    let bestIdx = null;
    let bestLen = Infinity;
    for (let i = 0; i <= wps.length; i++) {
        const seq = [dep, ...legCoords.slice(0, i), x, ...legCoords.slice(i), dest];
        const len = legLen(seq);
        if (len < bestLen) { bestLen = len; bestIdx = i; }
    }
    return bestIdx;
}

export const escaleCode = (c) => String(c || '').trim().toUpperCase().replace(/#\d+$/, '');

export const estTerrainFrancais = (a) => a?.country === 'France' || /^LF[A-Z0-9]{2}$/.test(String(a?.icao || '').toUpperCase());

export function trierDestinations(matches, valUpper, distanceDe = () => null) {
    const fr = matches.filter(estTerrainFrancais);
    const base = fr.length ? fr : [...matches];
    const startsWithCode = a => a.icao && a.icao.toUpperCase().startsWith(valUpper);
    const dist = a => distanceDe(a) ?? 1e9;
    return base
        .sort((a, b) => (startsWithCode(b) ? 1 : 0) - (startsWithCode(a) ? 1 : 0) || dist(a) - dist(b))
        .slice(0, 8);
}

let _resolveFreeWpToken = null;
export function registerFreeWpResolver(fn) { _resolveFreeWpToken = fn; }

export function parseWaypointsField(value, { dep = '', dest = '' } = {}) {
    const codes = _parseWaypointCodes(value);
    const d = String(dep || '').toUpperCase(), a = String(dest || '').toUpperCase();
    while (d && codes[0] === d) codes.shift();
    while (a && codes[codes.length - 1] === a) codes.pop();
    return codes;
}

function _parseWaypointCodes(value) {
    const out = [];
    for (const t of String(value || '').toUpperCase().split(/\s+/)) {
        if (!t) continue;
        if (/^[A-Z][A-Z0-9]{3}$/.test(t)) { out.push(t); continue; }
        const code = _resolveFreeWpToken?.(t);
        if (code && /^[A-Z0-9][A-Z0-9-]{0,9}$/.test(code)) out.push(code);
    }
    return out.filter((c, i) => c !== out[i - 1]);
}

export function planARafraichir({ from, to, display, recalcul } = {}) {
    return !!from && !!to && !recalcul && display !== undefined && display !== 'none';
}

export function deplacerPoint(codes, de, vers) {
    const liste = Array.isArray(codes) ? [...codes] : [];
    if (!Number.isInteger(de) || !Number.isInteger(vers)) return liste;
    if (de < 0 || de >= liste.length || vers < 0 || vers >= liste.length || de === vers) return liste;
    const [point] = liste.splice(de, 1);
    liste.splice(vers, 0, point);
    return liste;
}

export function formatWaypointsField(codes) {
    return (Array.isArray(codes) ? codes : [])
        .map(c => String(c).toUpperCase())
        .join(' ');
}
