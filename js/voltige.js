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
// Symbole détouré de la légende OACI, boucle fermée, référence inscrite dans la boucle.
// viewBox 10 8 75 86 ; centre de la boucle (46, 44) = ancre du symbole.
export const VOLTIGE_VB = { x: 10, y: 8, w: 75, h: 86, cx: 46, cy: 44 };
export function voltigeSvg(h, couleur = VOLTIGE_COULEUR) {
    const { x, y, w: vw, h: vh } = VOLTIGE_VB;
    const w = Math.round(h * vw / vh);
    return `<svg width="${w}" height="${h}" viewBox="${x} ${y} ${vw} ${vh}" style="display:block;overflow:visible" aria-hidden="true">`
        + voltigeTraces(couleur) + '</svg>';
}
export function voltigeTraces(c = VOLTIGE_COULEUR) {
    return `<path d="M21.7,45 L21.8,43 L22,40.2 L22.2,37.1 L22.8,34.3 L23.5,31.7 L24.5,29 L25.7,26.5 L27,24.3 L28.5,22.4 L30.2,20.7 L32.2,19.2 L34.3,18 L37,16.8 L40.1,15.7 L43.2,14.9 L46.1,14.6 L49,14.7 L52.1,15.3 L55.1,16.1 L57.9,17.1 L60.3,18.2 L62.4,19.5 L64.4,20.9 L66.1,22.6 L67.5,24.5 L68.8,26.8 L69.9,29.3 L70.8,31.7 L71.5,34 L72,36.4 L72.3,38.8 L72.4,41.1 L72.4,43.3 L72.2,45.4 L71.9,47.5 L71.5,49.5 L71,51.2 L70.4,52.7 L69.6,54.3 L68.7,55.9 L67.7,57.7 L66.5,59.4 L65.2,61.2 L64.1,62.9 L63,64.7 L61.8,66.5 L60.9,68.2 L60.2,69.3 L61.4,70.3 L62.4,69.4 L63.8,68.2 L65.4,66.7 L66.9,65.1 L68.3,63.5 L69.7,61.7 L71.1,59.9 L72.3,58.1 L73.3,56.3 L74.2,54.5 L75,52.6 L75.7,50.5 L76.2,48.3 L76.6,45.9 L76.8,43.5 L76.8,40.9 L76.7,38.4 L76.4,35.7 L75.9,33 L75.2,30.3 L74.3,27.6 L73.1,24.8 L71.7,22 L69.9,19.4 L67.9,17.2 L65.6,15.2 L63,13.4 L60.1,11.9 L56.9,10.6 L53.4,9.5 L49.7,8.8 L45.9,8.6 L42.1,9.1 L38.3,10.1 L34.8,11.5 L31.7,13 L29,14.8 L26.6,16.9 L24.7,19.2 L23,21.7 L21.6,24.5 L20.5,27.6 L19.8,30.7 L19.2,33.7 L19,36.9 L19,40.2 L19.2,43 L19.3,45 Z" fill="${c}"/>`
        + `<path d="M12.5,91.5 Q28,88.5 41.5,81.5 Q45.5,80.8 46.5,82.6 Q33,90 13,92 Z" fill="${c}"/>`
        + `<ellipse cx="19.8" cy="49.2" rx="3.1" ry="3.6" transform="rotate(-25 19.8 49.2)" fill="${c}"/>`
        + `<path d="M29.2,50.6 L17,63.6" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`
        + `<path d="M21,54.6 L28,56.4 L33,58.6 L37.5,58 L41,58.4 L44,60 L47.5,62.2 L52.5,66.4 L56.5,70.2 L61,75 L64,77.2 L67,78 L73,77.4 L79,76.2 L83.2,75.8 L81.8,78.6 L77,80.6 L73,82.6 L70.5,83.6 L64,82.2 L56,80.2 L49.5,78.2 L43,75.6 L37,72.8 L32,69.6 L27.5,66 L24,62.4 L21.6,61.4 L18.4,60.4 L19.6,57.4 Z" fill="${c}"/>`;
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
