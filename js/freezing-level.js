import { state, getCeiling } from './core.js';
import { memoGet, fetchOpenMeteo } from './core.js';

const _cache = new Map();
const TTL_MS = 30 * 60 * 1000;
const VFR_ICING_MAX_FT = 10000;

export async function fetchFreezingLevel(icao) {
    if (!icao) return null;

    const cached = _cache.get(icao);
    if (cached && Date.now() - cached.ts < TTL_MS) return cached.value;

    const memo = memoGet(icao);
    const lat = memo?.lat ?? null;
    const lon = memo?.lon ?? null;
    if (lat == null || lon == null) return null;

    try {

        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=freezing_level_height,relative_humidity_2m,dew_point_2m&timezone=auto`;
        let data;
        try { data = await fetchOpenMeteo(url); } catch { return null; }
        if (!data) return null;

        const heightM = data?.current?.freezing_level_height;
        if (typeof heightM !== 'number' || isNaN(heightM)) return null;

        const altFt = Math.round(heightM * 3.28084);

        const value = {
            altFt,
            source: 'Open-Meteo',
            humidity: typeof data?.current?.relative_humidity_2m === 'number' ? data.current.relative_humidity_2m : null,
            dewPointC: typeof data?.current?.dew_point_2m === 'number' ? data.current.dew_point_2m : null,
        };
        _cache.set(icao, { value, ts: Date.now() });
        return value;
    } catch (e) {
        console.warn('Freezing level fetch failed:', e);
        return null;
    }
}
export function evaluateIcingRisk(freezingLevelFt, nuageStr, tempC = null, tdC = null) {
    if (freezingLevelFt == null || isNaN(freezingLevelFt)) return null;
    if (!nuageStr) return null;

    const isFr = state.lang === 'fr';
    const flLabel = Math.round(freezingLevelFt);
    const fl0Msg = isFr
        ? `Isotherme 0°C à ${flLabel} ft`
        : `Freezing level at ${flLabel} ft`;
    const ceilHund = getCeiling(nuageStr);
    const ceilingFt = (ceilHund >= 999) ? null : ceilHund * 100;
    const hasSignificantCloud = ceilingFt != null;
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
    if (thermoLevel == null && ceilingFt == null) return null;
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
    if (ceilingFt != null && ceilingFt >= freezingLevelFt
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
    let message;
    if (level === 'ok') {
        if (ceilingFt != null && ceilingFt < freezingLevelFt) {
            message = isFr ? `${fl0Msg} — plafond sous l'isotherme` : `${fl0Msg} — ceiling below freezing level`;
        } else if (ceilingFt != null && ceilingFt >= freezingLevelFt && freezingLevelFt > VFR_ICING_MAX_FT) {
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
