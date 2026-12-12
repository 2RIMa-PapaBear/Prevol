import { chargerJson } from './json-compresse.js';
import { FIR_STYLE, traitsLimite } from './fir-limites.js';

export const FIR_ZOOM_MIN = 6;

export function monterLimitesFir(map, espaces) {
    const groupe = L.layerGroup().addTo(map);
    let lignes = null;
    let chargement = null;
    let visible = false;
    const style = { color: FIR_STYLE.couleur, weight: FIR_STYLE.trait, opacity: 1, interactive: false, lineCap: 'butt' };

    function dessiner() {
        groupe.clearLayers();
        if (!visible || !lignes || map.getZoom() < FIR_ZOOM_MIN) return;
        const vue = map.getBounds().pad(0.2);
        const traits = [];
        for (const l of lignes) {
            if (!l.c.some((p) => vue.contains(p))) continue;
            L.polyline(l.c, style).addTo(groupe);
            const pts = l.c.map((p) => { const q = map.latLngToLayerPoint(p); return [q.x, q.y]; });
            for (const [x1, y1, x2, y2] of traitsLimite(pts, -l.g)) {
                const a = map.layerPointToLatLng([x1, y1]);
                if (!vue.contains(a)) continue;
                traits.push([a, map.layerPointToLatLng([x2, y2])]);
            }
        }
        if (traits.length) L.polyline(traits, style).addTo(groupe);
    }

    function afficher(on) {
        visible = on;
        if (visible && !lignes) {
            chargement ??= chargerJson('data/fir-limites.json', { signal: AbortSignal.timeout(15000) })
                .then((d) => { lignes = Array.isArray(d?.lignes) ? d.lignes : []; dessiner(); })
                .catch(() => { chargement = null; });
            return;
        }
        dessiner();
    }

    map.on('moveend zoomend', dessiner);
    espaces.onVisible(afficher);
    return { dessiner };
}
