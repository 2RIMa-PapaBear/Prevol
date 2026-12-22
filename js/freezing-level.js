import { state, getCeiling } from './core.js';
import { hasUnmeasuredCeiling } from './metar.js';
import { memoGet, fetchOpenMeteo } from './core.js';
import { getAirportByICAO } from './terrains.js';

const _cache = new Map();
const TTL_MS = 30 * 60 * 1000;
const VFR_ICING_MAX_FT = 10000;
export const ISOTHERME_T_MAX_C = 10;
export function isothermeNecessaire(nuages, tempC) {
    return (tempC == null || tempC <= ISOTHERME_T_MAX_C) && nuages.some(n => getCeiling(n) < 999 || hasUnmeasuredCeiling(n));
}

// Heure du vol (ms) : la valeur horaire la plus proche, à 90 min au plus ; sinon la valeur actuelle
// (audit du 06/12/2026 : un TAF regardé pour demain était jugé sur le 0 °C d'aujourd'hui).
export function valeurHoraireProche(hourly, cibleMs, champ, ecartMaxMs = 90 * 60000) {
    const temps = hourly?.time;
    const vals = hourly?.[champ];
    if (!Array.isArray(temps) || !Array.isArray(vals) || !Number.isFinite(cibleMs)) return null;
    let best = null, bestEcart = Infinity;
    temps.forEach((h, i) => {
        const ms = Date.parse(String(h).endsWith('Z') ? h : h + 'Z');
        const ecart = Math.abs(ms - cibleMs);
        if (Number.isFinite(ms) && ecart < bestEcart && typeof vals[i] === 'number') { best = vals[i]; bestEcart = ecart; }
    });
    return bestEcart <= ecartMaxMs ? best : null;
}
export async function fetchFreezingLevel(icao, cibleMs = null) {
    if (!icao) return null;
    const heureCible = Number.isFinite(cibleMs) && Math.abs(cibleMs - Date.now()) > 90 * 60000 ? cibleMs : null;
    const cleCache = heureCible == null ? icao : `${icao}@${Math.round(heureCible / 3600000)}`;

    const cached = _cache.get(cleCache);
    if (cached && Date.now() - cached.ts < TTL_MS) return cached.value;

    const memo = memoGet(icao);
    const apt = getAirportByICAO(icao);
    const lat = memo?.lat ?? apt?.lat ?? null;
    const lon = memo?.lon ?? apt?.lon ?? null;
    if (lat == null || lon == null) return null;

    try {

        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=freezing_level_height,relative_humidity_2m,dew_point_2m`
            + (heureCible != null ? '&hourly=freezing_level_height,relative_humidity_2m,dew_point_2m&timezone=GMT&forecast_days=3' : '&timezone=auto');
        let data;
        try { data = await fetchOpenMeteo(url); } catch { return null; }
        if (!data) return null;

        const horaire = (champ) => heureCible != null ? valeurHoraireProche(data?.hourly, heureCible, champ) : null;
        const heightM = horaire('freezing_level_height') ?? data?.current?.freezing_level_height;
        if (typeof heightM !== 'number' || isNaN(heightM)) return null;

        const altFt = Math.round(heightM * 3.28084);

        const value = {
            altFt,
            source: 'Open-Meteo',
            humidity: horaire('relative_humidity_2m') ?? (typeof data?.current?.relative_humidity_2m === 'number' ? data.current.relative_humidity_2m : null),
            dewPointC: horaire('dew_point_2m') ?? (typeof data?.current?.dew_point_2m === 'number' ? data.current.dew_point_2m : null),
            heureMs: heureCible != null && horaire('freezing_level_height') != null ? heureCible : null,
        };
        _cache.set(cleCache, { value, ts: Date.now() });
        return value;
    } catch (e) {
        console.warn('Freezing level fetch failed:', e);
        return null;
    }
}
export function evaluateIcingRisk(freezingLevelFt, nuageStr, tempC = null, tdC = null) {
    const isoConnu = freezingLevelFt != null && !isNaN(freezingLevelFt);
    if (!nuageStr) return null;

    const isFr = state.lang === 'fr';
    const flLabel = Math.round(freezingLevelFt);
    const fl0Msg = isFr
        ? `Isotherme 0°C à ${flLabel} ft`
        : `Freezing level at ${flLabel} ft`;
    const ceilHund = getCeiling(nuageStr);
    const ceilingFt = (ceilHund >= 999) ? null : ceilHund * 100;
    const baseInconnue = /\b(BKN|OVC)(?!\s*\d)/.test(nuageStr);
    const hasSignificantCloud = ceilingFt != null || baseInconnue;
    let thermoLevel = null;
    if (typeof tempC === 'number' && !isNaN(tempC)) {
        const spread = (typeof tdC === 'number' && !isNaN(tdC)) ? (tempC - tdC) : null;
        const saturated = spread != null && spread <= 2;
        const veryDry = spread != null && spread > 5;

        if (tempC > 2 || veryDry) {
            thermoLevel = 'ok';
        } else if (tempC >= -2 && tempC <= 2) {
            thermoLevel = (hasSignificantCloud || saturated) ? 'danger' : 'caution';
        } else if (tempC >= -15) {
            thermoLevel = (hasSignificantCloud || saturated) ? 'caution' : 'ok';
        } else {
            thermoLevel = 'ok';
        }
    }
    if (thermoLevel == null && !hasSignificantCloud) return null;
    const SEV = { ok: 0, caution: 1, danger: 2 };
    let level = 'ok';
    let detail = '';

    if (thermoLevel != null && SEV[thermoLevel] > SEV[level]) {
        level = thermoLevel;
        const tLabel = `${Math.round(tempC)}°C`;
        const tdLabel = (typeof tdC === 'number' && !isNaN(tdC)) ? `${Math.round(tdC)}°C` : null;
        if (level === 'danger') {
            detail = isFr
                ? `GIVRAGE PROBABLE — T ${tLabel}${tdLabel ? `, Td ${tdLabel}` : ''}`
                : `LIKELY ICING — OAT ${tLabel}${tdLabel ? `, dew ${tdLabel}` : ''}`;
        } else if (level === 'caution') {
            detail = isFr
                ? `Risque de givrage — T ${tLabel}${tdLabel ? `, Td ${tdLabel}` : ''}`
                : `Icing risk — OAT ${tLabel}${tdLabel ? `, dew ${tdLabel}` : ''}`;
        }
    }
    if (isoConnu && ceilingFt != null && ceilingFt >= freezingLevelFt
        && freezingLevelFt <= VFR_ICING_MAX_FT && level !== 'danger') {
        const margin = ceilingFt - freezingLevelFt;
        if (margin < 2000) {
            level = 'danger';
            detail = isFr
                ? `GIVRAGE PROBABLE — plafond ${ceilingFt} ft au-dessus de l'isotherme 0°C (${flLabel} ft)`
                : `LIKELY ICING — ceiling ${ceilingFt} ft above freezing level (${flLabel} ft)`;
        } else if (level !== 'caution') {
            level = 'caution';
            detail = isFr
                ? `Risque de givrage en nuage — ${fl0Msg}`
                : `Icing risk in cloud — ${fl0Msg}`;
        }
    }
    if (isoConnu && baseInconnue && freezingLevelFt <= VFR_ICING_MAX_FT && level === 'ok') {
        level = 'caution';
        detail = isFr
            ? `Givrage en nuage possible — base des nuages non mesurée, isotherme 0°C à ${flLabel} ft`
            : `In-cloud icing possible — cloud base not measured, freezing level at ${flLabel} ft`;
    }
    if (!isoConnu && level === 'ok') return null;
    let message;
    if (level === 'ok') {
        if (ceilingFt != null && ceilingFt < freezingLevelFt) {
            message = isFr ? `${fl0Msg} — plafond sous l'isotherme` : `${fl0Msg} — ceiling below freezing level`;
        } else if (freezingLevelFt > VFR_ICING_MAX_FT && hasSignificantCloud) {
            message = isFr
                ? `${fl0Msg} — air négatif hors altitudes VFR usuelles`
                : `${fl0Msg} — negative air beyond usual VFR altitudes`;
        } else {
            message = isFr ? `${fl0Msg} — pas de risque détecté` : `${fl0Msg} — no risk detected`;
        }
    } else {
        message = detail;
    }

    return { level, message };
}
