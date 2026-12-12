// Ballons captifs (SIA, espaces « Bal ») : symbole de la carte OACI 1/500 000 (ballon rouge à bande
// blanche, référence en haut à droite). Module métier, sans DOM : testable sous Node.
// Les noms, limites, horaires et remarques passent par les mêmes traducteurs que le parachutage.
import { chargerJson } from './json-compresse.js';
import { PARA_COULEUR, PARA_ZOOM_MIN } from './parachutage.js';

export const BALLON_COULEUR = PARA_COULEUR;
export const BALLON_ZOOM_MIN = PARA_ZOOM_MIN;
// Hauteur du symbole et taille de la référence (px) selon le zoom.
export const ballonTaille = (zoom) => (zoom >= 10 ? { h: 24, ref: 14 } : { h: 20, ref: 12 });
// Enveloppe pleine à fuseaux blancs, suspentes, nacelle.
// viewBox 6 24 50 60 ; ancre du symbole = bas de la nacelle (30.6, 78.8), posé sur le site.
export const BALLON_VB = { x: 6, y: 24, w: 50, h: 60, ax: 30.6, ay: 78.8 };
export function ballonSvg(h, couleur = BALLON_COULEUR) {
    const { x, y, w: vw, h: vh } = BALLON_VB;
    const w = Math.round(h * vw / vh);
    return `<svg width="${w}" height="${h}" viewBox="${x} ${y} ${vw} ${vh}" style="display:block;overflow:visible" aria-hidden="true">`
        + ballonTraces(couleur) + '</svg>';
}
export function ballonTraces(c = BALLON_COULEUR) {
    return `<path d="M22 62 C13 55 11.5 48 11.5 42 C11.5 31 20 26.5 30.75 26.5 C41.5 26.5 50 31 50 42 C50 48 48.5 55 39.5 62 Z" fill="${c}"/>`
        + '<path d="M30.75 28 C25 36 25 52 28.5 61.5 M30.75 28 C36.5 36 36.5 52 33 61.5" stroke="#ffffff" stroke-width="1.8" fill="none"/>'
        + `<path d="M23 62 L26 71.5 M38.5 62 L35.5 71.5" stroke="${c}" stroke-width="1.6" stroke-linecap="round" fill="none"/>`
        + `<path d="M25 71.5 L36.5 71.5 L35.5 78.8 L26 78.8 Z" fill="${c}"/>`;
}

let _promesse = null;
export function chargerBallon() {
    _promesse ??= chargerJson('data/ballon.json', { signal: AbortSignal.timeout(15000) })
        .then((d) => (Array.isArray(d?.items) ? d : { items: [] }))
        .catch((e) => { _promesse = null; throw e; });
    return _promesse;
}
