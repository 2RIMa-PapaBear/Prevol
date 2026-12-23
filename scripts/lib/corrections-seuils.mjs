// Seuils de piste faux dans l'export XML du SIA, vérifiés sur l'orthophoto IGN et sur la carte VAC le 23/12/2026.
// Une correction ne s'applique que si le SIA publie encore exactement les valeurs fausses (`publie`) :
// dès qu'il les corrige, ses valeurs reprennent la main et la ligne peut être retirée d'ici.
export const CORRECTIONS_SEUILS = [
    // Seuil 26 publié à 520 m du vrai (904 m entre seuils pour 1408 m de piste) : recalculé avec la longueur et
    // l'orientation publiées. Altitudes publiées en mètres dans un champ en pieds : valeurs de la carte VAC.
    {
        icao: 'LFQW', d: '08/26',
        publie: { t1: { lat: 47.637756, lon: 6.195031, altFt: 360 }, t2: { lat: 47.640067, lon: 6.206733, altFt: 381 } },
        corrige: { t1: { lat: 47.637756, lon: 6.195031, altFt: 1181 }, t2: { lat: 47.639453, lon: 6.213632, altFt: 1249 } },
    },
    // Seuil 33R à 235 m du vrai : position corrigée par le SIA au cycle du 24/12/2026.
    {
        icao: 'LFNE', d: '15L/33R',
        publie: { t2: { lat: 43.661858, lon: 5.015622, altFt: 246 } },
        corrige: { t2: { lat: 43.6602, lon: 5.013761, altFt: 246 } },
    },
    // Seuils 08L et 26R intervertis : 08L était à l'est.
    {
        icao: 'LFMZ', d: '08L/26R',
        publie: { t1: { lat: 43.177072, lon: 2.738625, altFt: 194 }, t2: { lat: 43.175639, lon: 2.728964, altFt: 200 } },
        corrige: { t1: { lat: 43.175639, lon: 2.728964, altFt: 200 }, t2: { lat: 43.177072, lon: 2.738625, altFt: 194 } },
    },
];

// Corrige `items` (OACI → pistes) sur place ; renvoie les pistes corrigées et celles dont la donnée SIA a changé.
export function corrigerSeuils(items) {
    const corriges = [], perimes = [];
    for (const { icao, d, publie, corrige } of CORRECTIONS_SEUILS) {
        const piste = items[icao]?.find(r => r.d === d);
        const encoreFaux = piste && Object.entries(publie).every(([t, v]) =>
            Object.entries(v).every(([k, x]) => piste[t]?.[k] === x));
        if (encoreFaux) for (const [t, v] of Object.entries(corrige)) Object.assign(piste[t], v);
        (encoreFaux ? corriges : perimes).push(`${icao} ${d}`);
    }
    return { corriges, perimes };
}
