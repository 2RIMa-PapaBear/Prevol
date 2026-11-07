// Une fiche qui décale la carte pour s'afficher la remet à sa place en se fermant, quelle que soit la couche qui
// l'a ouverte. Rien ne bouge si le pilote a lui-même déplacé ou zoomé la carte entre-temps.
// Quand une fiche en remplace une autre (liste d'un compteur → fiche d'un repère), c'est la vue d'avant la
// première qui revient à la fermeture de la dernière.
const _cartes = new WeakSet();
// maxHeight ne compte que le contenu : s'y ajoutent les marges de la fiche, sa pointe et le recentrage (≈ 90 px).
const MARGE_HAUTEUR_FICHE_PX = 90;
const MIN_HAUTEUR_FICHE_PX = 120;

export function retourVueApresFiche(map) {
    if (!map || _cartes.has(map)) return;
    _cartes.add(map);
    let origine = null;
    map.on('autopanstart', () => {
        if (!origine) origine = map.containerPointToLayerPoint([0, 0]);
    });
    map.on('dragstart zoomstart', () => { origine = null; });
    // Fiche ouverte : les boutons de la carte passent derrière elle (voir .fiche-ouverte dans style.css).
    const conteneur = map.getContainer();
    map.on('popupopen', (e) => {
        conteneur.classList.add('fiche-ouverte');
        // Une fiche plus haute que la carte (METAR long, sur téléphone) défile dans la hauteur disponible
        // au lieu de sortir du cadre par le haut.
        const popup = e.popup;
        const max = Math.max(MIN_HAUTEUR_FICHE_PX, map.getSize().y - MARGE_HAUTEUR_FICHE_PX);
        if (popup && popup.options.maxHeight !== max) {
            popup.options.maxHeight = max;
            popup.update();
        }
    });
    map.on('popupclose', () => {
        setTimeout(() => {
            if (!(map._popup && map.hasLayer(map._popup))) conteneur.classList.remove('fiche-ouverte');
        }, 0);
    });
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
