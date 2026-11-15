// Cellules 1° du crawl openAIP qui ne contiennent aucun espace aérien (océans, déserts, Arctique).
// Plutôt qu'un fichier vide par cellule (plus de 22 000 sur Free, dont le compte est limité à
// 30 000 fichiers), un seul index : data/airspaces/cells-vides.json. Une cellule qui y figure est
// vide sans requête ; une cellule absente de l'index et du serveur reste « inconnue » (repli API).
// Format compact : pour chaque latitude, des plages de longitudes consécutives [début, fin].

export const FICHIER_CELLULES_VIDES = 'data/airspaces/cells-vides.json';

export function encoderVides(cles) {
    const parLat = new Map();
    for (const k of cles) {
        const [lat, lon] = String(k).split('_').map(Number);
        if (!Number.isInteger(lat) || !Number.isInteger(lon)) continue;
        (parLat.get(lat) ?? parLat.set(lat, []).get(lat)).push(lon);
    }
    const lat = {};
    for (const la of [...parLat.keys()].sort((a, b) => a - b)) {
        const lons = [...new Set(parLat.get(la))].sort((a, b) => a - b);
        const plages = [];
        for (const lo of lons) {
            const der = plages[plages.length - 1];
            if (der && lo === der[1] + 1) der[1] = lo;
            else plages.push([lo, lo]);
        }
        lat[la] = plages;
    }
    return { v: 1, lat };
}

export function decoderVides(obj) {
    const vides = new Set();
    if (!obj || obj.v !== 1 || typeof obj.lat !== 'object') return vides;
    for (const [la, plages] of Object.entries(obj.lat)) {
        if (!Array.isArray(plages)) continue;
        for (const [a, b] of plages) {
            if (!Number.isInteger(a) || !Number.isInteger(b) || b < a || b - a > 360) continue;
            for (let lo = a; lo <= b; lo++) vides.add(`${la}_${lo}`);
        }
    }
    return vides;
}
