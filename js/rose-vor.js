// Légende SCAN OACI 2026 : rose compas alignée sur le nord magnétique, associée aux VOR, VOR-DME et VOR-TACAN.
// Proportions relevées sur la carte OACI 1/500 000 (VOR-DME LGL L'AIGLE) : rayon 7,2 NM, graduations tous les 10°
// vers l'intérieur (plus longues tous les 30°), flèche du centre vers le nord magnétique, triangles pleins à l'est, au sud et à l'ouest.
import { destinationPoint } from './geo.js';

export const ROSE_KINDS = ['vor', 'vor-dme', 'vor-tacan'];
export const ROSE_RAYON_NM = 7.2;
export const ROSE_GRAD = { pas: 10, long: 0.075, long30: 0.13 };
export const ROSE_CARDINAL = { long: 0.19, base: 0.08 };
export const ROSE_POINTE_NORD = { long: 0.145, base: 0.065 };

export function declinaisonGeomag(lat, lon) {
    try {
        const g = typeof window !== 'undefined' ? window.geomag : globalThis.geomag;
        const d = g?.field?.(lat, lon, 0)?.declination;
        return Number.isFinite(d) ? d : null;
    } catch { return null; }
}

export function roseVorGeometrie(lat, lon, declinaison, rayonNm = ROSE_RAYON_NM) {
    if (!Number.isFinite(declinaison)) return null;
    const pt = (brgMag, distR) => {
        const p = destinationPoint(lat, lon, (brgMag + declinaison + 360) % 360, distR * rayonNm);
        return [p.lat, p.lon];
    };
    const graduations = [];
    for (let b = 0; b < 360; b += ROSE_GRAD.pas) {
        if (b % 90 === 0) continue;
        graduations.push([pt(b, 1), pt(b, 1 - (b % 30 === 0 ? ROSE_GRAD.long30 : ROSE_GRAD.long))]);
    }
    const triangle = (b, { long, base }) => {
        const demi = Math.atan(base / 2 / (1 - long)) * 180 / Math.PI;
        return [pt(b, 1), pt(b - demi, 1 - long), pt(b + demi, 1 - long)];
    };
    return {
        centre: [lat, lon],
        rayonNm,
        graduations,
        cardinaux: [90, 180, 270].map((b) => triangle(b, ROSE_CARDINAL)),
        nord: { ligne: [[lat, lon], pt(0, 1 - ROSE_POINTE_NORD.long)], pointe: triangle(0, ROSE_POINTE_NORD) },
    };
}
