// Activité planeurs (SIA, sites de treuillage « TrPla », « TrPVL » et « TrVL » qui concernent les planeurs) :
// symbole « activités de GLD » de la carte OACI 1/500 000 (planeur rouge, référence en haut à droite).
// Chaque site est un lancement au treuil : un câble monte du sol jusqu'au plafond publié.
// Module métier, sans DOM : testable sous Node.
import { chargerJson } from './json-compresse.js';
import { PARA_COULEUR, PARA_ZOOM_MIN, paraSurTerrain } from './parachutage.js';

export const PLANEUR_COULEUR = PARA_COULEUR;
export const PLANEUR_ZOOM_MIN = PARA_ZOOM_MIN;
// Hauteur du symbole et taille de la référence (px) selon le zoom : symbole très allongé (3 pour 1).
export const planeurTaille = (zoom) => (zoom >= 10 ? { h: 18, ref: 14 } : { h: 15, ref: 12 });
// Symbole détouré de la légende OACI : empennage, fuselage, aile lointaine et aile proche, en perspective.
// viewBox 4 7 131 43 ; ancre au milieu du fuselage (62, 30).
export const PLANEUR_VB = { x: 4, y: 7, w: 131, h: 43, cx: 62, cy: 30 };
export function planeurSvg(h, couleur = PLANEUR_COULEUR) {
    const { x, y, w: vw, h: vh } = PLANEUR_VB;
    const w = Math.round(h * vw / vh);
    return `<svg width="${w}" height="${h}" viewBox="${x} ${y} ${vw} ${vh}" style="display:block;overflow:visible" aria-hidden="true">`
        + planeurTraces(couleur) + '</svg>';
}
export function planeurTraces(c = PLANEUR_COULEUR) {
    return `<path fill="${c}" d="`
        // Empennage : stabilisateur et dérive.
        + 'M29,23 L33,21 L40,19 L49,17 L55,16.4 L55.6,17.6 L50,19.5 L46.5,21 L47.5,28 L39,28.5 L38.5,24.5 L34.5,24.8 L29,24.8 Z '
        // Fuselage, nez à droite.
        + 'M39,28 L58,26.5 L72,26 L86,25.8 L89,27 L92.5,29.5 L94.5,32 L93,33.5 L86,34.3 L72,34.4 L62,34 L56,32 L50,31.2 L39,30.8 Z '
        // Aile lointaine (vers le haut à droite) et aile proche (vers le bas à gauche).
        + 'M80,25.4 L128,8.6 L132.8,8.7 L132.2,10.4 L88,27 Z '
        + 'M60,30 L70,33.5 L57,35.5 L14,47.6 L6,47.8 L6,46 Z"/>';
}
export const planeurSurTerrain = paraSurTerrain;
const _remarques = (site) => (site?.volumes || []).flatMap((v) => v.rem || []).join(' ');
// Légende SCAN OACI 2026 : vélisurface (site que l'export SIA désigne ainsi), cercle rouge tireté et point central.
export const planeurVelisurface = (site) => /v[ée]lisurface/i.test(`${site?.nom || ''} ${_remarques(site)}`);
// Légende SCAN OACI 2026 : « CABLE » à côté d'une activité treuillée, quand les remarques SIA le précisent.
export const planeurTreuille = (site) => /treuil|c[âa]ble/i.test(_remarques(site));
export const VELISURFACE_VB = { x: 0, y: 0, w: 24, h: 24, cx: 12, cy: 12 };
export const velisurfaceTaille = (zoom) => (zoom >= 10 ? { h: 20, ref: 14 } : { h: 17, ref: 12 });
export function velisurfaceTraces(c = PLANEUR_COULEUR) {
    const R = 11, r = 8.6, n = 10, plein = 0.58, pas = 4, f = (x) => x.toFixed(2);
    const p = (rr, a) => `${f(12 + rr * Math.cos(a))},${f(12 + rr * Math.sin(a))}`;
    let d = '';
    for (let i = 0; i < n; i++) {
        const a0 = i / n * 2 * Math.PI, a1 = a0 + plein * 2 * Math.PI / n;
        const ext = [], int = [];
        for (let k = 0; k <= pas; k++) { const a = a0 + (a1 - a0) * k / pas; ext.push(p(R, a)); int.unshift(p(r, a)); }
        d += `M${ext.join(' L')} L${int.join(' L')} Z `;
    }
    const pt = [];
    for (let k = 0; k < 8; k++) pt.push(p(1.9, k * Math.PI / 4));
    d += `M${pt.join(' L')} Z`;
    return `<path fill="${c}" d="${d}"/>`;
}

// Câble de treuillage en clair : commun avec le vol libre, et autres treuillages sur le même terrain.
// site.cable = { commun: ['vol libre'], voisins: [{ ref: '924-2', activite: 'vol libre' }] }
const _ACT = { 'vol libre': ['le vol libre', 'hang gliding and paragliding'], 'parachutisme ascensionnel': ['le parachutisme ascensionnel', 'parascending'] };
export function cableEnClair(site, fr = true) {
    const c = site?.cable || {};
    const act = (a) => (_ACT[a] || [a, a])[fr ? 0 : 1];
    const lignes = [];
    lignes.push(c.commun?.length
        ? (fr ? `Câble de treuillage commun aux planeurs et ${c.commun.map((a) => act(a).replace(/^le /, 'au ')).join(', ')}.`
            : `Winch cable shared by gliders and ${c.commun.map(act).join(', ')}.`)
        : (fr ? 'Câble de treuillage réservé aux planeurs.' : 'Winch cable for gliders only.'));
    for (const v of c.voisins || []) {
        lignes.push(fr
            ? `Autre câble de treuillage ${site.ad ? "sur l'aérodrome" : 'sur le site'} : ${act(v.activite)} (référence ${v.ref}).`
            : `Another winch cable ${site.ad ? 'on the aerodrome' : 'on the site'}: ${act(v.activite)} (reference ${v.ref}).`);
    }
    return lignes;
}

let _promesse = null;
export function chargerPlaneur() {
    _promesse ??= chargerJson('data/planeur.json', { signal: AbortSignal.timeout(15000) })
        .then((d) => (Array.isArray(d?.items) ? d : { items: [] }))
        .catch((e) => { _promesse = null; throw e; });
    return _promesse;
}
