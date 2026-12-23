export const ZONE_POINT_RAYON_KM = 0.4;
const TYPES = new Set(['P', 'R', 'D']);

export function pointDeZone(type, contour, points) {
    if (!TYPES.has(type) || !Array.isArray(points) || points.length !== 1) return null;
    return /(?:grc|cir)\([^)]*:0m:/.test(String(contour || '')) ? points[0] : null;
}
export function anneauDuPoint([lon, lat], rayonKm = ZONE_POINT_RAYON_KM, cotes = 24) {
    const dLat = rayonKm / 111.32, dLon = dLat / Math.cos(lat * Math.PI / 180);
    const a4 = (x) => Math.round(x * 1e4) / 1e4;
    const ring = Array.from({ length: cotes }, (_, i) => {
        const a = i / cotes * 2 * Math.PI;
        return [a4(lon + dLon * Math.cos(a)), a4(lat + dLat * Math.sin(a))];
    });
    return [...ring, ring[0]];
}
