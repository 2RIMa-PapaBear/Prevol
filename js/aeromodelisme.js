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
// Modèle réduit vu de dessus et radiocommande avec ses ondes, dans un cercle.
// viewBox 58 0 78 75 ; centre du cercle (95.6, 39) = ancre du symbole.
export const AEROMOD_VB = { x: 58, y: 0, w: 78, h: 75, cx: 95.6, cy: 39 };
export function aeromodSvg(h, couleur = AEROMOD_COULEUR) {
    const { x, y, w: vw, h: vh } = AEROMOD_VB;
    const w = Math.round(h * vw / vh);
    return `<svg width="${w}" height="${h}" viewBox="${x} ${y} ${vw} ${vh}" style="display:block;overflow:visible" aria-hidden="true">`
        + aeromodTraces(couleur) + '</svg>';
}
function _avionDessus(c) {
    const cx = 106, cy = 27, k = 1.15, a = Math.PI / 4;
    const P = (x, y) => `${(cx + (x * Math.cos(a) - y * Math.sin(a)) * k).toFixed(2)} ${(cy + (x * Math.sin(a) + y * Math.cos(a)) * k).toFixed(2)}`;
    return `<path d="M${P(0, -12)} Q${P(1.8, -10)} ${P(1.8, -6)} L${P(1.8, -3)} L${P(13, 0)} L${P(13, 2.6)} L${P(1.6, 1.6)} L${P(1.2, 8)} L${P(5.2, 10)} L${P(5.2, 12)} L${P(0, 11.2)} L${P(-5.2, 12)} L${P(-5.2, 10)} L${P(-1.2, 8)} L${P(-1.6, 1.6)} L${P(-13, 2.6)} L${P(-13, 0)} L${P(-1.8, -3)} L${P(-1.8, -6)} Q${P(-1.8, -10)} ${P(0, -12)} Z" fill="${c}"/>`;
}
export function aeromodTraces(c = AEROMOD_COULEUR) {
    return `<circle cx="95.6" cy="39" r="32.5" fill="none" stroke="${c}" stroke-width="3.2"/>`
        + _avionDessus(c)
        + `<path d="M76.5 45 L86.5 45 A2.5 2.5 0 0 1 89 47.5 L89 54.5 A2.5 2.5 0 0 1 86.5 57 L76.5 57 A2.5 2.5 0 0 1 74 54.5 L74 47.5 A2.5 2.5 0 0 1 76.5 45 Z" fill="${c}"/>`
        + '<circle cx="79.5" cy="51" r="1.8" fill="#ffffff"/><circle cx="84.5" cy="51" r="1.8" fill="#ffffff"/>'
        + `<path d="M79 45 L73 33" stroke="${c}" stroke-width="2.4" stroke-linecap="round" fill="none"/>`
        + `<path d="M83.29 30.64 A6 6 0 0 1 90.36 37.71 M83.29 24.98 A11 11 0 0 1 96.02 37.71" fill="none" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/>`;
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
