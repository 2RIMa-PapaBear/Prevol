// Tuiles du fond de carte le long de la route, pour les garder hors ligne. Calcul pur, sans DOM : la page
// (carte-hors-ligne-ui.js) les télécharge, le service worker les sert ensuite sans réseau.

export const CACHE_TUILES_ROUTE = 'mt-tiles-route-v1';
// Plafond du cache des tuiles de route : au-delà, les tuiles des routes les plus anciennes sont retirées.
export const MAX_TUILES_ROUTE = 8000;

// Seuls les fonds IGN (Géoplateforme, Licence Ouverte 2.0) se pré-téléchargent. Les conditions d'OpenStreetMap,
// d'OpenTopoMap et d'Esri interdisent le téléchargement en masse ou le stockage hors ligne.
export const FONDS_IGN = {
    'ign-plan': {
        url: 'https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png',
        koParTuile: 25,
    },
    'ign-ortho': {
        url: 'https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/jpeg',
        koParTuile: 40,
    },
};

// Niveaux de zoom gardés : de la vue d'ensemble (7) à la lecture du relief et des villages (12).
export const ZOOMS_ROUTE = [7, 8, 9, 10, 11, 12];
// Demi-largeur du couloir de part et d'autre de la route, en NM.
export const MARGE_ROUTE_NM = 10;

const RAD = Math.PI / 180;
const LAT_MAX = 85.05112878;

export function tuileX(lon, z) {
    const n = 2 ** z;
    return Math.min(n - 1, Math.max(0, Math.floor((lon + 180) / 360 * n)));
}
export function tuileY(lat, z) {
    const n = 2 ** z;
    const l = Math.max(-LAT_MAX, Math.min(LAT_MAX, lat)) * RAD;
    return Math.min(n - 1, Math.max(0, Math.floor((1 - Math.log(Math.tan(l) + 1 / Math.cos(l)) / Math.PI) / 2 * n)));
}

// Points pris le long de chaque branche, au plus tous les `pasNm` NM, extrémités comprises.
function echantillonner(points, pasNm) {
    const out = [];
    for (let i = 0; i < points.length; i++) {
        const [lat, lon] = points[i];
        if (i === 0) { out.push([lat, lon]); continue; }
        const [lat0, lon0] = points[i - 1];
        const dNm = Math.hypot((lat - lat0) * 60, (lon - lon0) * 60 * Math.cos((lat + lat0) / 2 * RAD));
        const n = Math.max(1, Math.ceil(dNm / pasNm));
        for (let k = 1; k <= n; k++) out.push([lat0 + (lat - lat0) * k / n, lon0 + (lon - lon0) * k / n]);
    }
    return out;
}

// Tuiles {z, x, y} couvrant un couloir de `margeNm` NM autour de la route, sans doublon.
export function tuilesCouloir(points, { margeNm = MARGE_ROUTE_NM, zooms = ZOOMS_ROUTE } = {}) {
    const pts = (Array.isArray(points) ? points : [])
        .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (!pts.length) return [];
    const ech = echantillonner(pts, Math.max(1, margeNm / 2));
    const vu = new Set();
    const out = [];
    for (const z of zooms) {
        for (const [lat, lon] of ech) {
            const dLat = margeNm / 60;
            const dLon = margeNm / (60 * Math.max(0.01, Math.cos(lat * RAD)));
            const x0 = tuileX(lon - dLon, z), x1 = tuileX(lon + dLon, z);
            const y0 = tuileY(lat + dLat, z), y1 = tuileY(lat - dLat, z);
            for (let x = x0; x <= x1; x++) {
                for (let y = y0; y <= y1; y++) {
                    const cle = `${z}/${x}/${y}`;
                    if (vu.has(cle)) continue;
                    vu.add(cle);
                    out.push({ z, x, y });
                }
            }
        }
    }
    return out;
}

export function urlTuile(modele, { z, x, y }) {
    return modele.replace('{z}', z).replace('{x}', x).replace('{y}', y);
}

// Taille estimée en Mo, arrondie au Mo supérieur.
export function estimationMo(nbTuiles, fond) {
    const ko = FONDS_IGN[fond]?.koParTuile ?? 30;
    return Math.max(1, Math.ceil(nbTuiles * ko / 1024));
}
