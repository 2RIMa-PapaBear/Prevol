// Zones de voltige (SIA, espaces « Vol ») : symbole de la carte OACI 1/500 000 (boucle et avion
// en piqué, rouges ; référence dans la boucle). Module métier, sans DOM : testable sous Node.
// Les noms, limites, horaires et remarques passent par les mêmes traducteurs que le parachutage.
import { chargerJson } from './json-compresse.js';
import { PARA_COULEUR, PARA_ZOOM_MIN, paraSurTerrain } from './parachutage.js';

export const VOLTIGE_COULEUR = PARA_COULEUR;
export const VOLTIGE_ZOOM_MIN = PARA_ZOOM_MIN;
// Hauteur du symbole et taille de la référence (px) selon le zoom.
export const voltigeTaille = (zoom) => (zoom >= 10 ? { h: 40, ref: 11 } : { h: 32, ref: 9 });
export const VOLTIGE_REF = { x: 49, y: 41, w: 44 };
// Boucle au trait et avion en bout de trajectoire, référence inscrite dans la boucle.
// viewBox 10 8 75 86 ; centre de la boucle (46, 44) = ancre du symbole.
export const VOLTIGE_VB = { x: 10, y: 8, w: 75, h: 86, cx: 46, cy: 44 };
export function voltigeSvg(h, couleur = VOLTIGE_COULEUR) {
    const { x, y, w: vw, h: vh } = VOLTIGE_VB;
    const w = Math.round(h * vw / vh);
    return `<svg width="${w}" height="${h}" viewBox="${x} ${y} ${vw} ${vh}" style="display:block;overflow:visible" aria-hidden="true">`
        + voltigeTraces(couleur) + '</svg>';
}
export function voltigeTraces(c = VOLTIGE_COULEUR) {
    return `<path d="M24 60 C14 46 18 20 44 15 C68 11 80 34 72 52 C66 64 52 70 40 72 C30 74 20 80 13 90" fill="none" stroke="${c}" stroke-width="5.5" stroke-linecap="round"/>`
        + `<path d="M79.76 71.11 Q78.41 69.94 76.22 71.27 L72.17 73.98 Q69.48 73.38 66.52 75.69 Q64.53 77.43 63.97 79.92 L62.06 81.78 L58.45 78.53 Q57.65 78.17 56.84 79.09 L59.5 84 L60.47 84.88 L67.82 81.54 Q75.03 77.47 78.35 74.36 Q80.28 72.66 79.76 71.11 Z" fill="${c}"/>`
        + `<path d="M76.51 74.99 Q76.78 77.36 72.37 80.22 L68.47 81.82 L67.87 80.95 Z" fill="${c}"/>`
        + `<path d="M63.33 81.63 L58.52 85.23 Q58.4 85.85 58.99 85.9 L64.09 82.74 Z" fill="${c}"/>`
        + `<path d="M77.36 66.84 Q80.75 70.43 82.9 74.86 Q79.63 71.19 77.36 66.84 Z" fill="${c}"/>`;
}

// Zone posée sur un aérodrome : symbole décalé au-dessus du terrain (le parachutage va en haut à gauche),
// pour ne cacher ni le terrain ni un site de parachutage au même endroit.
export const voltigeSurTerrain = paraSurTerrain;

let _promesse = null;
export function chargerVoltige() {
    _promesse ??= chargerJson('data/voltige.json', { signal: AbortSignal.timeout(15000) })
        .then((d) => (Array.isArray(d?.items) ? d : { items: [] }))
        .catch((e) => { _promesse = null; throw e; });
    return _promesse;
}
