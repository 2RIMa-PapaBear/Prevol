// Ajustement mesuré à l'œil sur le satellite (flèches de la console de debug), gardé tant que la carte VAC est
// la même : items.<OACI>.ajustementM = { nordM, estM, vacHash }. Il vaut vérification : la mention « calage
// approximatif » est retirée. Un ajustement 0/0 retire la mention sans déplacer la carte.
const r6 = (v) => Math.round(v * 1e6) / 1e6;

// Applique l'ajustement à item.calage. Renvoie 'applique', 'perime' (carte changée, ajustement retiré) ou null.
export function appliquerAjustement(item) {
    const aj = item.ajustementM, c = item.calage;
    if (!aj || !c) return null;
    if (aj.vacHash !== c.vacHash) { delete item.ajustementM; return 'perime'; }
    c.confirme = true;
    delete c.pisteVerifiee;
    if (!aj.nordM && !aj.estM) return 'applique';
    const [[s0, w0], [n0, e0]] = c.bounds;
    const dLat = aj.nordM / 111320, dLon = aj.estM / (111320 * Math.cos((s0 + n0) / 2 * Math.PI / 180));
    c.bounds = [[r6(s0 + dLat), r6(w0 + dLon)], [r6(n0 + dLat), r6(e0 + dLon)]];
    c.ajustementM = { nordM: aj.nordM, estM: aj.estM };
    return 'applique';
}
