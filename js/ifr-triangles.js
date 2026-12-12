// GEN 1.7 § 16.9.2.1 et légende SCAN OACI 2026 : aérodrome avec activités IFR hors espace aérien contrôlé,
// triangle dans l'axe de la piste d'approche aux instruments, pointe au seuil (data/ifr-hors-controle.json,
// scripts/fetch-ifr-triangles.mjs).
import { chargerJson } from './json-compresse.js';
import { destinationPoint } from './geo.js';

export const IFR_COULEUR = '#E03020';
export const IFR_LONGUEUR_NM = 6;
export const IFR_BASE_NM = 1.2;

export function triangleIfrPoints(item, longueurNm = IFR_LONGUEUR_NM, baseNm = IFR_BASE_NM) {
    const [lat, lon] = item.sommet;
    const centre = destinationPoint(lat, lon, item.rel, longueurNm);
    const g = destinationPoint(centre.lat, centre.lon, (item.rel + 270) % 360, baseNm / 2);
    const d = destinationPoint(centre.lat, centre.lon, (item.rel + 90) % 360, baseNm / 2);
    return [[lat, lon], [g.lat, g.lon], [d.lat, d.lon]];
}

let _promesse = null;
export function chargerTrianglesIfr() {
    _promesse ??= chargerJson('data/ifr-hors-controle.json', { signal: AbortSignal.timeout(15000) })
        .then((d) => (Array.isArray(d?.items) ? d : { items: [] }))
        .catch((e) => { _promesse = null; throw e; });
    return _promesse;
}
