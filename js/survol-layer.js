import { state, escapeHtml } from './core.js';
import { chargerJson } from './json-compresse.js';
import { loadParcs } from './parcs-nationaux.js';
import { traitsLimite } from './fir-limites.js';
import { ACTIVITES_ZOOM_AUTO } from './activites-symboles.js';
import {
    SURVOL_COULEUR, SURVOL_ZOOM_MIN, PARC_POINTS, PRN_SVG, SUR_SVG,
    sensInterieur, hauteurSurvolTexte, centreAnneau, hauteurParcFt, fusionnerReserves, anneauxPrn, anneauPrincipal,
} from './survol-reglemente.js';

function _info(type, item) {
    const fr = state.lang !== 'en';
    const lib = type === 'sur'
        ? (fr ? 'Installation à survol réglementé' : 'Site with restricted overflight')
        : type === 'parc'
            ? (fr ? `Cœur du parc national ${item.nom}` : `${item.nom} national park core`)
            : (fr ? 'Parc ou réserve naturelle' : 'Park or nature reserve');
    const h = item.hauteurM ? `${hauteurParcFt(item.hauteurM)} ft ASFC` : `${Math.round(item.h)} ft ASFC`;
    const nom = item.nu || '';
    return `${escapeHtml(lib)}${item.n ? ` (${escapeHtml(item.n)})` : ''}${nom ? `<br><b>${escapeHtml(nom)}</b>` : ''}<br>${fr ? 'Hauteur minimale de survol' : 'Minimum overflight height'} : ${h}`;
}

export function monterSurvolReglemente(map) {
    const groupe = L.layerGroup().addTo(map);
    let donnees = null;
    let chargement = null;
    let coche = false;
    const ecouteurs = new Set();
    const visible = () => coche || map.getZoom() >= ACTIVITES_ZOOM_AUTO;
    const trait = { color: SURVOL_COULEUR, weight: 1.5, opacity: 1, interactive: false };

    const hauteur = (ll, txt) => L.marker(ll, {
        interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'survol-hauteur', iconSize: [0, 0], html: `<span>${escapeHtml(txt)}</span>` }),
    }).addTo(groupe);

    function contour(anneau, item, type) {
        L.polyline([...anneau, anneau[0]], trait).addTo(groupe);
        L.polyline([...anneau, anneau[0]], { color: '#000', weight: 10, opacity: 0, interactive: true })
            .bindTooltip(_info(type, item), { sticky: true }).addTo(groupe);
        const pts = [...anneau, anneau[0]].map((p) => { const q = map.latLngToLayerPoint(p); return [q.x, q.y]; });
        for (const [, , x, y] of traitsLimite(pts, sensInterieur(anneau), PARC_POINTS)) {
            L.circleMarker(map.layerPointToLatLng([x, y]), {
                radius: PARC_POINTS.rayon, stroke: false, fillColor: SURVOL_COULEUR, fillOpacity: 1, interactive: false,
            }).addTo(groupe);
        }
    }

    function symbole(item, type) {
        L.marker(item.p, {
            keyboard: false,
            icon: L.divIcon({ className: 'survol-symbole', iconSize: [14, 14], iconAnchor: [7, 7], html: type === 'sur' ? SUR_SVG : PRN_SVG }),
        }).bindTooltip(_info(type, item)).addTo(groupe);
        const txt = hauteurSurvolTexte(item);
        if (txt) hauteur(item.p, txt);
    }

    function dessiner() {
        groupe.clearLayers();
        if (!visible() || !donnees || map.getZoom() < SURVOL_ZOOM_MIN) return;
        const vue = map.getBounds().pad(0.2);
        for (const parc of donnees.parcs) {
            const [s, w, n, e] = parc.bbox;
            if (!vue.intersects([[s, w], [n, e]])) continue;
            let plus = null;
            for (const poly of parc.polygones) {
                contour(poly[0], parc, 'parc');
                if (!plus || poly[0].length > plus.length) plus = poly[0];
            }
            if (plus) hauteur(centreAnneau(plus), hauteurSurvolTexte(parc));
        }
        for (const item of donnees.prn) {
            const anneaux = anneauxPrn(item);
            if (anneaux) {
                if (!anneaux.some((a) => a.some((p) => vue.contains(p)))) continue;
                for (const a of anneaux) contour(a, item, 'prn');
                const txt = hauteurSurvolTexte(item);
                if (txt) hauteur(centreAnneau(anneauPrincipal(anneaux)), txt);
            } else if (vue.contains(item.p)) symbole(item, 'prn');
        }
        for (const item of donnees.sur) if (vue.contains(item.p)) symbole(item, 'sur');
    }

    function afficher() {
        if (visible() && !donnees) {
            chargement ??= Promise.all([
                chargerJson('data/survol-reglemente.json', { signal: AbortSignal.timeout(15000) }),
                loadParcs().catch(() => []),
                chargerJson('data/reserves-naturelles.json', { signal: AbortSignal.timeout(15000) }).catch(() => null),
            ]).then(([d, parcs, reserves]) => {
                donnees = { prn: fusionnerReserves(d?.prn, reserves), sur: d?.sur || [], parcs };
                dessiner();
            }).catch(() => { chargement = null; });
            return;
        }
        dessiner();
    }

    map.on('moveend zoomend', afficher);
    afficher();
    return {
        get actif() { return coche; },
        set(on) {
            coche = !!on;
            afficher();
            for (const f of ecouteurs) f();
        },
        ecouter(f) { ecouteurs.add(f); return () => ecouteurs.delete(f); },
        dessiner,
    };
}
