// Une fiche qui décale la carte pour s'afficher la remet à sa place en se fermant, quelle que soit la couche qui
// l'a ouverte. Rien ne bouge si le pilote a lui-même déplacé ou zoomé la carte entre-temps.
// Quand une fiche en remplace une autre (liste d'un compteur → fiche d'un repère), c'est la vue d'avant la
// première qui revient à la fermeture de la dernière.
const _cartes = new WeakSet();

export function retourVueApresFiche(map) {
    if (!map || _cartes.has(map)) return;
    _cartes.add(map);
    let origine = null;
    map.on('autopanstart', () => {
        if (!origine) origine = map.containerPointToLayerPoint([0, 0]);
    });
    map.on('dragstart zoomstart', () => { origine = null; });
    map.on('popupclose', () => {
        setTimeout(() => {
            if (!origine) return;
            if (map._popup && map.hasLayer(map._popup)) return;
            const actuel = map.containerPointToLayerPoint([0, 0]);
            const dx = Math.round(origine.x - actuel.x), dy = Math.round(origine.y - actuel.y);
            origine = null;
            if (dx || dy) map.panBy([dx, dy]);
        }, 0);
    });
}
