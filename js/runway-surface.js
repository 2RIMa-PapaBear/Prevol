import { state, surfaceLabel as _surfaceLabel, SOFT_SURFACES, refineSiaSurfaceCode } from './core.js';
import { getAirportByICAO } from './terrains.js';
import { selectBestRunway, contextePistes } from './engine.js';
import { siaRunwayFor, siaSurfaceCode, getSiaRunways } from './sia-data.js';
export const surfaceLabel = _surfaceLabel;
export function isSoftSurface(code) {
    return SOFT_SURFACES.has(code);
}
export function getRunwaySurface(icao, rwyName) {
    const apt = getAirportByICAO(icao);
    const activeName = rwyName || (apt ? _resolveActiveRunwayName(apt) : null);
    const siaRw = siaRunwayFor(icao, activeName);
    const siaCode = siaRw && siaRw.surf ? siaSurfaceCode(siaRw.surf) : null;
    if (siaCode && siaCode !== 'GRV') return siaCode;
    if (!apt) return siaCode || null;
    const refine = (oaci) => refineSiaSurfaceCode(siaCode, oaci);
    if (rwyName && apt.runwaySurfaces) return refine(apt.runwaySurfaces[rwyName.toUpperCase()] || null);
    if (apt.runwaySurfaces && activeName) return refine(apt.runwaySurfaces[activeName] || null);
    return refine(apt.surface || null);
}
export function getActiveRunwaySurfaceInfo(icao) {
    const code = getRunwaySurface(icao);
    if (!code) return null;
    return { code, label: surfaceLabel(code) };
}
export function runwayBelongsToAirport(apt, rwyName) {
    if (!apt || !Array.isArray(apt.runways) || !rwyName) return false;
    const sia = apt.icao ? (getSiaRunways(apt.icao) || []).map(r => r?.d) : [];
    return [...apt.runways, ...sia].some(str => {
        const nums = String(str).match(/\d{2}[LRC]?/g);
        return nums != null && nums.includes(rwyName);
    });
}
function _resolveActiveRunwayName(apt) {
    if (!apt || !Array.isArray(apt.runways) || apt.runways.length === 0) return null;
    if (state.activeRunwayName && runwayBelongsToAirport(apt, state.activeRunwayName)) {
        return state.activeRunwayName;
    }
    const rwyData = selectBestRunway(apt.runways, null, state.forcedRunway, 0, contextePistes(apt.icao, apt));
    return rwyData?.active?.name || null;
}
