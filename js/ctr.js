import { anneauxExterieurs, _decodeType } from './espaces-decodage.js';

let _pourTests;
export const _importCtrForTests = (ctrs) => { _pourTests = ctrs; };

export function ctrDepuisItems(items) {
    return items.filter(z => _decodeType(z) === 'CTR').map(z => {
        const anneaux = anneauxExterieurs(z.geometry);
        const lats = anneaux.flat().map(([, lat]) => lat), lons = anneaux.flat().map(([lon]) => lon);
        return {
            nom: z.name, h24: z.hor === 'H24' && !/activable|possible activation/i.test(z.horTxt ?? ''), auSol: !(z.lowerLimit?.value > 0), anneaux,
            sud: Math.min(...lats), nord: Math.max(...lats), ouest: Math.min(...lons), est: Math.max(...lons),
        };
    }).filter(c => c.anneaux.length);
}

const itemsOfficiels = async () => (await import('./espaces-chargement.js')).itemsOfficiels();

export async function chargerCtr(lire = itemsOfficiels) {
    if (_pourTests !== undefined) return _pourTests;
    const items = await lire().catch(() => null);
    return items ? ctrDepuisItems(items) : null;
}

function dansAnneau(p, anneau) {
    let dedans = false;
    for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
        const [loA, laA] = anneau[i], [loB, laB] = anneau[j];
        if ((laA > p.lat) !== (laB > p.lat) && p.lon < (loB - loA) * (p.lat - laA) / (laB - laA) + loA) dedans = !dedans;
    }
    return dedans;
}

export const dansCtr = (p, c) => p.lat >= c.sud && p.lat <= c.nord && p.lon >= c.ouest && p.lon <= c.est
    && c.anneaux.some(a => dansAnneau(p, a));

export function avecCtr(terrains, ctrs) {
    return terrains.map(t => ({
        ...t, ctr: ctrs && { siennes: ctrs.filter(c => c.auSol && dansCtr(t, c)), toutes: ctrs },
    }));
}
