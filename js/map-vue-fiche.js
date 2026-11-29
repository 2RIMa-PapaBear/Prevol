// Une fiche qui décale la carte pour s'afficher la remet à sa place en se fermant, quelle que soit la couche qui
// l'a ouverte. Rien ne bouge si le pilote a lui-même déplacé ou zoomé la carte entre-temps.
// Quand une fiche en remplace une autre (liste d'un compteur → fiche d'un repère), c'est la vue d'avant la
// première qui revient à la fermeture de la dernière.
const _cartes = new WeakSet();
// maxHeight ne compte que le contenu : s'y ajoutent les marges de la fiche, sa pointe et le recentrage (≈ 90 px).
const MARGE_HAUTEUR_FICHE_PX = 90;
const MIN_HAUTEUR_FICHE_PX = 120;
// Largeur plancher des fiches (contenu) ; la place prise par les boutons de part et d'autre de la carte
// et les marges intérieures de la fiche (2 × 50 + 26 px, voir route-pins.js) reste libre.
const LARGEUR_MIN_FICHE_PX = 210;
const MARGE_LARGEUR_FICHE_PX = 126;
// Place des colonnes de boutons de part et d'autre de la carte, laissée libre par les fiches.
export const FICHE_MARGE_BOUTONS_PX = 50;

export function retourVueApresFiche(map) {
    if (!map || _cartes.has(map)) return;
    _cartes.add(map);
    let origine = null;
    map.on('autopanstart', () => {
        if (!origine) origine = map.containerPointToLayerPoint([0, 0]);
    });
    map.on('dragstart zoomstart', () => { origine = null; });
    // Les boutons de la carte (+, −, position, cadrer, agrandir…) restent toujours visibles, par-dessus les fiches :
    // la carte défile pour que la fiche s'ouvre entre les deux colonnes de boutons (marge FICHE_MARGE_BOUTONS_PX).
    const conteneur = map.getContainer();
    map.on('popupopen', (e) => {
        conteneur.classList.add('fiche-ouverte');
        // Une fiche plus haute que la carte (METAR long, sur téléphone) défile dans la hauteur disponible
        // au lieu de sortir du cadre par le haut.
        const popup = e.popup;
        if (!popup) return;
        let maj = false;
        if (!popup.options.autoPanPaddingTopLeft) {
            popup.options.autoPanPaddingTopLeft = [FICHE_MARGE_BOUTONS_PX, 10];
            popup.options.autoPanPaddingBottomRight = [FICHE_MARGE_BOUTONS_PX, 10];
            maj = true;
        }
        const max = Math.max(MIN_HAUTEUR_FICHE_PX, map.getSize().y - MARGE_HAUTEUR_FICHE_PX);
        if (popup.options.maxHeight !== max) { popup.options.maxHeight = max; maj = true; }
        // Leaflet prend la largeur de la plus longue ligne : une fiche de terrain au nom court (« LFTQ Pouance »)
        // sortait étroite, lignes et boutons tassés. Largeur plancher, bornée par la place entre les boutons.
        if (/\bagglo-popup\b/.test(popup.options.className || '')) {
            const min = Math.min(LARGEUR_MIN_FICHE_PX, Math.max(140, map.getSize().x - MARGE_LARGEUR_FICHE_PX));
            if ((popup.options.minWidth || 0) < min) { popup.options.minWidth = min; maj = true; }
        }
        if (maj) popup.update();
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
