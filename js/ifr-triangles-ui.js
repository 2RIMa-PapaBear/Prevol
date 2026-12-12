import { IFR_COULEUR, triangleIfrPoints, chargerTrianglesIfr } from './ifr-triangles.js';
import { ITI_ZOOM_AUTO, ITI_ZOOM_MIN } from './itineraires-vfr.js';

const MOTIF_ID = 'oaci-ifr-points';

function _motif(svg) {
    if (!svg || svg.querySelector('#' + MOTIF_ID)) return;
    const NS = 'http://www.w3.org/2000/svg';
    let defs = svg.querySelector('defs');
    if (!defs) { defs = document.createElementNS(NS, 'defs'); svg.insertBefore(defs, svg.firstChild); }
    const pat = document.createElementNS(NS, 'pattern');
    pat.id = MOTIF_ID;
    pat.setAttribute('patternUnits', 'userSpaceOnUse');
    pat.setAttribute('width', 4);
    pat.setAttribute('height', 4);
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', 2);
    c.setAttribute('cy', 2);
    c.setAttribute('r', 0.8);
    c.setAttribute('fill', IFR_COULEUR);
    pat.appendChild(c);
    defs.appendChild(pat);
}

export function mountIfrTrianglesLayer(map, itineraires = null) {
    const groupe = L.layerGroup();
    const visibilite = () => {
        const z = map.getZoom();
        const voir = z >= ITI_ZOOM_MIN && (!!itineraires?.actif || z >= ITI_ZOOM_AUTO);
        if (voir && !map.hasLayer(groupe)) groupe.addTo(map);
        if (!voir && map.hasLayer(groupe)) map.removeLayer(groupe);
    };
    chargerTrianglesIfr().then((donnees) => {
        for (const it of donnees.items) {
            const [sommet, g, d] = triangleIfrPoints(it);
            const p = L.polygon([sommet, g, d], {
                stroke: false, fillColor: `url(#${MOTIF_ID})`, fillOpacity: 1, interactive: false,
                className: 'oaci-ifr-triangle',
            });
            p.on('add', () => _motif(p._path?.ownerSVGElement));
            groupe.addLayer(p);
            groupe.addLayer(L.polyline([g, sommet, d], { color: IFR_COULEUR, weight: 1.5, interactive: false }));
        }
        visibilite();
    }).catch(() => {});
    map.on('zoomend', visibilite);
    itineraires?.ecouter?.(visibilite);
    return groupe;
}
