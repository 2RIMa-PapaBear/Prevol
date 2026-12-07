// Aéromodélisme (SIA, espaces « Aer ») : symbole de la carte OACI 1/500 000 (cercle et lanceur de
// planeur rouges, référence en haut à droite). Module métier, sans DOM : testable sous Node.
// Les noms, limites, horaires et remarques passent par les mêmes traducteurs que le parachutage.
import { chargerJson } from './json-compresse.js';
import { PARA_ZOOM_MIN, paraSurTerrain } from './parachutage.js';

export const AEROMOD_COULEUR = '#EF7F05';
export const AEROMOD_COULEURS = { jusqua1000: '#EF7F05', jusqua2000: '#AE4191', auDela: '#E30A16' };
export function aeromodCouleur(site) {
    const h = site?.h;
    if (!Number.isFinite(h) || h <= 1000) return AEROMOD_COULEURS.jusqua1000;
    return h <= 2000 ? AEROMOD_COULEURS.jusqua2000 : AEROMOD_COULEURS.auDela;
}
export const AEROMOD_ZOOM_MIN = PARA_ZOOM_MIN;
// Hauteur du symbole et taille de la référence (px) selon le zoom.
export const aeromodTaille = (zoom) => (zoom >= 10 ? { h: 26, ref: 14 } : { h: 22, ref: 12 });
// Symbole détouré de la légende OACI. viewBox 58 0 78 75 ; centre du cercle (95.6, 39) = ancre du symbole.
export const AEROMOD_VB = { x: 58, y: 0, w: 78, h: 75, cx: 95.6, cy: 39 };
export function aeromodSvg(h, couleur = AEROMOD_COULEUR) {
    const { x, y, w: vw, h: vh } = AEROMOD_VB;
    const w = Math.round(h * vw / vh);
    return `<svg width="${w}" height="${h}" viewBox="${x} ${y} ${vw} ${vh}" style="display:block;overflow:visible" aria-hidden="true">`
        + aeromodTraces(couleur) + '</svg>';
}
export function aeromodTraces(c = AEROMOD_COULEUR) {
    return `<ellipse cx="95.6" cy="39" rx="33.3" ry="32.9" fill="none" stroke="${c}" stroke-width="3"/>`
        + `<ellipse cx="95.9" cy="23.6" rx="16.8" ry="2.1" transform="rotate(49.1 95.9 23.6)" fill="${c}"/>`
        + `<path d="M84,24.6 L100.6,25.8" stroke="${c}" stroke-width="2.8" stroke-linecap="round"/>`
        + `<path d="M82.6,21.3 L86.3,24.4 L83.6,27.2 Z" fill="${c}"/>`
        + `<path d="M99.4,19.6 Q102.4,18.4 103.2,21.2 M101,27.8 Q104,27.6 104,24.8" stroke="${c}" stroke-width="1" fill="none"/>`
        + `<circle cx="97.4" cy="32" r="2.4" fill="${c}"/>`
        + `<path d="M93.4,35.2 L88.6,29.6 L86.6,26.4 M92.6,26.6 L96,30 M99.8,38.8 L106,46" stroke="${c}" stroke-width="2" stroke-linecap="round" fill="none"/>`
        + `<path d="M95,34.4 L99.6,36 L100.8,39.6 L97.2,42 L95.8,47 L95.4,50.6 L89.2,50.8 L89.6,45.8 L92.2,40 Z" fill="${c}"/>`
        + `<path d="M93,48.5 L88.4,55.2 L80,56 L76.4,57.6 L75,56.2 L75.4,52.8 L81,52.8 L86.6,52.2 L89.4,46.6 Z" fill="${c}"/>`
        + `<path d="M92.4,49 L96.6,48.4 L98.8,56 L99.6,63.4 L103.6,65.4 L102.6,67 L98,66.6 L96.8,57.6 Z" fill="${c}"/>`;
}

// Site posé sur un aérodrome : symbole décalé sous le terrain (la voltige est au-dessus, le parachutage
// en haut à gauche).
export const aeromodSurTerrain = paraSurTerrain;

let _promesse = null;
export function chargerAeromodelisme() {
    _promesse ??= chargerJson('data/aeromodelisme.json', { signal: AbortSignal.timeout(15000) })
        .then((d) => (Array.isArray(d?.items) ? d : { items: [] }))
        .catch((e) => { _promesse = null; throw e; });
    return _promesse;
}
