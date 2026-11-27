// Une zone openAIP n'est rangée que dans la cellule 1° de son premier sommet (scripts/fetch-airspaces.mjs).
// Une route qui recoupe la zone sans toucher cette cellule doit pourtant la voir : l'index des renvois
// donne, pour chaque cellule, les cellules d'origine des zones dont le rectangle englobant la recoupe.
// Un seul fichier, envoyé avec les cellules (npm run cells), plutôt que des copies de zones :
// dupliquer chaque zone dans toutes ses cellules dépasserait le quota de 30 000 fichiers de Free.

export const FICHIER_RENVOIS = 'data/airspaces/cells/renvois.json';

// Rectangle [latMin, lonMin, latMax, lonMax] d'une géométrie (coordonnées imbriquées [lon, lat], au
// format GeoJSON comme au format compact des cellules), élargi du rayon (NM) pour un cercle.
export function rectangleZone(coords, rayonNm = 0) {
    let la0 = 90, la1 = -90, lo0 = 180, lo1 = -180;
    const parcourir = (c) => {
        if (!Array.isArray(c)) return;
        if (typeof c[0] === 'number') {
            const [lo, la] = c;
            if (!Number.isFinite(lo) || !Number.isFinite(la)) return;
            if (la < la0) la0 = la; if (la > la1) la1 = la;
            if (lo < lo0) lo0 = lo; if (lo > lo1) lo1 = lo;
            return;
        }
        for (const x of c) parcourir(x);
    };
    parcourir(coords);
    if (la0 > la1) return null;
    const r = rayonNm > 0 ? rayonNm / 60 : 0;
    const rLon = r ? r / Math.max(0.1, Math.cos(((la0 + la1) / 2) * Math.PI / 180)) : 0;
    return [la0 - r, lo0 - rLon, la1 + r, lo1 + rLon];
}

// zonesParCellule : Map « lat_lon » → zones au format compact ({ g: { c }, r }).
export function calculerRenvois(zonesParCellule) {
    const renvois = new Map();
    for (const [origine, zones] of zonesParCellule) {
        for (const z of zones) {
            const rect = rectangleZone(z.g?.c, z.r?.[0]);
            // Zone à cheval sur l'antiméridien : son rectangle ferait le tour du globe.
            if (!rect || rect[3] - rect[1] > 180) continue;
            for (let la = Math.floor(rect[0]); la <= Math.floor(rect[2]); la++) {
                for (let lo = Math.floor(rect[1]); lo <= Math.floor(rect[3]); lo++) {
                    const k = `${la}_${lo}`;
                    if (k !== origine) (renvois.get(k) ?? renvois.set(k, new Set()).get(k)).add(origine);
                }
            }
        }
    }
    const r = {};
    for (const k of [...renvois.keys()].sort()) r[k] = [...renvois.get(k)].sort();
    return { v: 1, r };
}

// Cellules d'origine à charger en plus des cellules demandées (sans doublon ni cellule déjà demandée).
export function cellulesRenvoyees(index, cles) {
    if (!index || index.v !== 1 || typeof index.r !== 'object') return [];
    const deja = new Set(cles);
    const plus = new Set();
    for (const k of cles) {
        const liste = index.r[k];
        if (!Array.isArray(liste)) continue;
        for (const o of liste) if (typeof o === 'string' && !deja.has(o)) plus.add(o);
    }
    return [...plus];
}

// Cellule gardée sur l'appareil : servie sans requête seulement si elle vient du run de l'index en ligne
// (ts de renvois.json). Un délai seul (7 jours) mélangeait l'index du dernier run et des cellules de la
// semaine d'avant : une zone renvoyée pouvait manquer, un plafond corrigé rester ancien. Sans index daté
// (ancien index, hors ligne au premier lancement), retour au délai.
export const CELLULE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export function celluleAJour(cachee, tsIndex, now = Date.now()) {
    if (!cachee?.data) return false;
    if (tsIndex) return cachee.run === tsIndex;
    return now - cachee.ts < CELLULE_TTL_MS;
}
