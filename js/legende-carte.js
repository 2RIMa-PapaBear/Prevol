const METEO_AFFICHEE = new Set(['VMC', 'MARGINAL', 'IMC']);
const DELAI_MS = 120;

export function cleTerrain({ isCurrent = false, cat = null, sub = null } = {}) {
    if (isCurrent) return 'courant';
    return !sub && METEO_AFFICHEE.has(cat) ? cat : 'sans-metar';
}

export function couleurVisible(cle, options = {}) {
    return METEO_AFFICHEE.has(cle) || options.fill === true || options.opacity !== 0;
}

export function segmentDansCadre(a, b, largeur, hauteur) {
    const dx = b.x - a.x, dy = b.y - a.y;
    let debut = 0, fin = 1;
    for (const [p, q] of [[-dx, a.x], [dx, largeur - a.x], [-dy, a.y], [dy, hauteur - a.y]]) {
        if (p === 0) {
            if (q < 0) return false;
            continue;
        }
        const t = q / p;
        if (p < 0) debut = Math.max(debut, t);
        else fin = Math.min(fin, t);
        if (debut > fin) return false;
    }
    return true;
}

export function traceDansCadre(points, largeur, hauteur) {
    if (points.length === 1) return segmentDansCadre(points[0], points[0], largeur, hauteur);
    return points.slice(1).some((p, i) => segmentDansCadre(points[i], p, largeur, hauteur));
}

export function clesVisibles(map) {
    const cles = new Set();
    const { x: largeur, y: hauteur } = map.getSize();
    map.eachLayer((couche) => {
        const cle = couche._legende;
        if (!cle || cles.has(cle) || !couleurVisible(cle, couche.options)) return;
        const positions = couche.getLatLngs ? couche.getLatLngs() : [couche.getLatLng()];
        if (traceDansCadre(positions.map((ll) => map.latLngToContainerPoint(ll)), largeur, hauteur)) cles.add(cle);
    });
    return cles;
}

export function appliquerLegende(rangees, cles) {
    for (const rangee of rangees) {
        const entrees = [...rangee.querySelectorAll('[data-leg]')];
        for (const e of entrees) e.hidden = !cles.has(e.dataset.leg);
        rangee.hidden = entrees.every((e) => e.hidden);
    }
}

export function monterLegendeCarte(map, rangees = document.querySelectorAll('.regional-map-legend')) {
    let minuterie = null;
    const actualiser = () => { minuterie = null; appliquerLegende(rangees, clesVisibles(map)); };
    const planifier = () => { minuterie ??= setTimeout(actualiser, DELAI_MS); };
    map.on('moveend zoomend resize layeradd layerremove', planifier);
    actualiser();
}
