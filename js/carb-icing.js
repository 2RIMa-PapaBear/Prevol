// Zones du diagramme « Température / Point de rosée » de l'AESA (Piston Engine Icing), repris par la FFA
// (Règle pratique « Temps d'hiver », décembre 2022, docs/2022-12-RP Temps d'hiver.pdf).
// Chaque ligne : [T, rosée basse, rosée haute] en °C,
// relevée sur le diagramme (précision d'environ un demi-degré) ; interpolation linéaire entre deux lignes.
// Les zones sont emboîtées : la plus sévère qui contient le point l'emporte. Une rosée haute égale à T
// est la droite de saturation (100 % d'humidité).
// Le diagramme est un support de sensibilisation, sans distinction d'installation motrice : le BEA
// (étude « Givrage du dispositif d'admission d'air des moteurs à pistons », décembre 2023,
// docs/Synthese_etude_givrage_VF_041223.pdf) relève que le risque réel des installations récentes est en
// général nettement moindre. Aucune température de carburateur n'est estimée : le BEA mesure un
// refroidissement très variable selon l'installation.
export const ZONES_GIVRAGE_CARBU = [
    // Bleu : givrage sévère quelle que soit la puissance.
    { level: 'serious', bords: [
        [-1.4, -1.4, -1.4], [0, -1.3, 0], [2, -1, 2], [4, -0.5, 4], [6, 0.2, 6], [8, 1.1, 8], [10, 2.4, 10],
        [12, 4.2, 12], [14, 6.4, 14], [15, 8.1, 15], [15.5, 9.5, 14.9], [15.75, 10.5, 14.1], [16, 12.5, 12.5],
    ] },
    // Vert : givrage modéré en croisière, sévère en puissance de descente.
    { level: 'moderate', bords: [
        [-2.8, -2.8, -2.8], [-2, -2.7, -2], [0, -2.5, 0], [2, -2.1, 2], [4, -1.6, 4], [6, -1.1, 6], [8, -0.3, 8],
        [10, 0.5, 10], [12, 1.5, 12], [14, 2.7, 14], [16, 4, 16], [18, 5.3, 18], [20, 7, 20], [22, 8.9, 22],
        [23, 9.9, 23], [23.5, 10.6, 23.3], [24, 11.3, 22.8], [25, 13.3, 21.2], [25.5, 14.7, 20], [26, 16.7, 18],
        [26.3, 17.4, 17.4],
    ] },
    // Jaune : givrage sévère en puissance de descente.
    { level: 'descent', bords: [
        [-6.2, -6.2, -6.2], [-6, -6.2, -6], [-4, -6, -4], [-2, -5.7, -2], [0, -5.2, 0], [2, -4.9, 2], [4, -4.4, 4],
        [6, -3.9, 6], [8, -3.2, 8], [10, -2.5, 10], [12, -1.6, 12], [14, -0.5, 14], [16, 0.4, 16], [18, 1.6, 18],
        [20, 2.8, 20], [22, 4.3, 22], [24, 5.9, 24], [26, 7.6, 26], [27, 8.7, 26.7], [28, 9.8, 26.2],
        [29, 10.9, 25.6], [30, 12.7, 24.5], [31, 14.5, 23.3], [31.5, 15.7, 22.2], [32, 18.8, 20.1],
        [32.2, 19.5, 19.5],
    ] },
    // Orange : givrage léger, en croisière comme en descente.
    { level: 'light', bords: [
        [-13.6, -13.6, -13.6], [-12, -13.3, -12], [-10, -12.6, -10], [-8, -12, -8], [-6, -11.2, -6],
        [-4, -10.6, -4], [-2, -9.8, -2], [0, -9, 0], [2, -8.3, 2], [4, -7.6, 4], [6, -6.8, 6], [8, -6, 8],
        [10, -5.1, 10], [12, -4.2, 12], [14, -3.2, 14], [16, -2.2, 16], [18, -1.2, 18], [20, 0.1, 20],
        [22, 1.2, 22], [24, 2.5, 24], [26, 3.9, 26], [28, 5.5, 28], [29, 6.3, 29], [30, 7.4, 30],
        [31, 8.2, 29.5], [32, 9.2, 28.8], [33, 10.4, 28.1], [34, 11.7, 27.3], [35, 12.9, 26.4], [36, 14.9, 25],
        [37, 17.3, 23.2], [37.4, 20.2, 20.2],
    ] },
];

function _dansZone(bords, t, td) {
    if (t < bords[0][0] || t > bords[bords.length - 1][0]) return false;
    let i = 1;
    while (i < bords.length - 1 && bords[i][0] < t) i++;
    const [t0, bas0, haut0] = bords[i - 1], [t1, bas1, haut1] = bords[i];
    const k = t1 === t0 ? 0 : (t - t0) / (t1 - t0);
    return td >= bas0 + k * (bas1 - bas0) - 1e-9 && td <= haut0 + k * (haut1 - haut0) + 1e-9;
}

export function evaluateCarbIcing(oatC, tdC) {
    if (typeof oatC !== 'number' || isNaN(oatC) ||
        typeof tdC !== 'number' || isNaN(tdC)) return null;
    if (tdC > oatC) return null;
    const level = ZONES_GIVRAGE_CARBU.find(z => _dansZone(z.bords, oatC, tdC))?.level || 'none';
    return { level, spread: Math.round((oatC - tdC) * 10) / 10 };
}
// Raison du verdict GO/NO-GO. Seule la zone « sévère à toutes puissances » passe le verdict
// en PRUDENCE : les zones de descente couvrent l'essentiel de l'année en France
// et noieraient les autres alertes.
export function carbIcingReason(oatC, tdC, isFr) {
    const r = evaluateCarbIcing(oatC, tdC);
    if (r?.level !== 'serious') return null;
    return {
        level: 'caution',
        icon: 'snowflake',
        text: isFr
            ? `Givrage carburateur sévère à toutes puissances (T ${oatC} °C, écart ${r.spread} °C) — réchauffage carbu au point fixe et en vol`
            : `Serious carburettor icing at any power (OAT ${oatC} °C, spread ${r.spread} °C) — carb heat at run-up and in flight`,
    };
}
