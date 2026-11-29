// Ballons captifs (SIA, espaces « Bal ») : symbole de la carte OACI 1/500 000 (ballon rouge à bande
// blanche, référence en haut à droite). Module métier, sans DOM : testable sous Node.
// Les noms, limites, horaires et remarques passent par les mêmes traducteurs que le parachutage.
import { chargerJson } from './json-compresse.js';
import { PARA_COULEUR, PARA_ZOOM_MIN } from './parachutage.js';

export const BALLON_COULEUR = PARA_COULEUR;
export const BALLON_ZOOM_MIN = PARA_ZOOM_MIN;
// Hauteur du symbole et taille de la référence (px) selon le zoom.
export const ballonTaille = (zoom) => (zoom >= 10 ? { h: 24, ref: 14 } : { h: 20, ref: 12 });
// Symbole détouré de la légende OACI : enveloppe pleine évidée d'une bande, suspentes, nacelle.
// viewBox 6 24 50 60 ; ancre du symbole = bas de la nacelle (30.6, 78.8), posé sur le site.
export const BALLON_VB = { x: 6, y: 24, w: 50, h: 60, ax: 30.6, ay: 78.8 };
export function ballonSvg(h, couleur = BALLON_COULEUR) {
    const { x, y, w: vw, h: vh } = BALLON_VB;
    const w = Math.round(h * vw / vh);
    return `<svg width="${w}" height="${h}" viewBox="${x} ${y} ${vw} ${vh}" style="display:block;overflow:visible" aria-hidden="true">`
        + ballonTraces(couleur) + '</svg>';
}
export function ballonTraces(c = BALLON_COULEUR) {
    return `<path fill-rule="evenodd" fill="${c}" d="M21,61.6 C14.5,57.5 12.5,51.5 12.5,45 A18.25,17 0 0 1 49,45 C49,51.5 47,57.5 40.4,61.6 Z`
        + ' M16.2,38.4 Q30.75,41.6 45.3,38.4 A16,15 0 0 1 46.9,46.2 Q30.75,51.6 14.6,46.2 A16,15 0 0 1 16.2,38.4 Z"/>'
        + `<path d="M21.4,61.5 L25.2,72 M40.1,61.5 L36.3,72" stroke="${c}" stroke-width="1.7" fill="none"/>`
        + `<rect x="24.6" y="72" width="12" height="6.8" fill="${c}"/>`;
}

let _promesse = null;
export function chargerBallon() {
    _promesse ??= chargerJson('data/ballon.json', { signal: AbortSignal.timeout(15000) })
        .then((d) => (Array.isArray(d?.items) ? d : { items: [] }))
        .catch((e) => { _promesse = null; throw e; });
    return _promesse;
}
