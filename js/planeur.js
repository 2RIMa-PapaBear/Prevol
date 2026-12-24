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
// Planeur vu de dessus : ailes longues et effilées, fuselage fin, empennage.
// viewBox 4 7 131 43 ; ancre au milieu du fuselage (62, 30).
export const PLANEUR_VB = { x: 4, y: 7, w: 131, h: 43, cx: 62, cy: 30 };
export function planeurSvg(h, couleur = PLANEUR_COULEUR) {
    const { x, y, w: vw, h: vh } = PLANEUR_VB;
    const w = Math.round(h * vw / vh);
    return `<svg width="${w}" height="${h}" viewBox="${x} ${y} ${vw} ${vh}" style="display:block;overflow:visible" aria-hidden="true">`
        + planeurTraces(couleur) + '</svg>';
}
export function planeurTraces(c = PLANEUR_COULEUR) {
    return `<path d="M6 25.5 Q36 22.8 61 22.4 L67 22.4 Q92 22.8 122 25.5 Q92 26.8 67 27.4 L61 27.4 Q36 26.8 6 25.5 Z" fill="${c}"/>`
        + `<path d="M64 9 Q66.6 9 66.8 14 L66 46 L62 46 L61.2 14 Q61.4 9 64 9 Z" fill="${c}"/>`
        + `<path d="M55 45.5 L73 45.5" stroke="${c}" stroke-width="3.2" stroke-linecap="round" fill="none"/>`;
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
    const R = 9.8, n = 12, f = (x) => x.toFixed(2);
    let d = '';
    for (let i = 0; i < n; i++) {
        const a0 = i / n * 2 * Math.PI, a1 = a0 + 0.55 * 2 * Math.PI / n;
        d += `M${f(12 + R * Math.cos(a0))} ${f(12 + R * Math.sin(a0))} A${R} ${R} 0 0 1 ${f(12 + R * Math.cos(a1))} ${f(12 + R * Math.sin(a1))} `;
    }
    return `<path d="${d.trim()}" fill="none" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="12" r="2.1" fill="${c}"/>`;
}

// Câble de treuillage en clair : commun avec le vol libre, et autres treuillages sur le même terrain.
// site.cable = { commun: ['vol libre'], voisins: [{ ref: '924-2', activite: 'vol libre' }] }
const _ACT = { 'vol libre': ['le vol libre', 'hang gliding and paragliding'], 'parachutisme ascensionnel': ['le parachutisme ascensionnel', 'parascending'] };
export function cableEnClair(site, fr = true) {
    const c = site?.cable || {};
    const act = (a) => (_ACT[a] || [a, a])[fr ? 0 : 1];
    if (treuilHorsPlaneur(site)) {
        return [fr ? `Câble de treuillage pour ${site.act.map(act).join(' et ')}.` : `Winch cable for ${site.act.map(act).join(' and ')}.`];
    }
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

export const CABLE_VB = { x: 0, y: 0, w: 40, h: 40, cx: 20, cy: 20 };
export const cableTaille = (zoom) => (zoom >= 10 ? { h: 28, ref: 14 } : { h: 24, ref: 12 });
export function cableTraces(c = PLANEUR_COULEUR) {
    const lettres = 'M10 16.6 Q9 15.5 7.8 15.5 Q5.2 15.5 5.2 20 Q5.2 24.5 7.8 24.5 Q9 24.5 10 23.4'
        + ' M11.6 24.5 L14 15.5 L16.4 24.5 M12.4 21.6 L15.6 21.6'
        + ' M18.4 15.5 L18.4 24.5 L20.6 24.5 Q22.8 24.3 22.8 22.2 Q22.8 20 20.6 19.8 L18.4 19.8 M20.6 19.8 Q22.3 19.6 22.3 17.6 Q22.3 15.7 20.6 15.5 L18.4 15.5'
        + ' M25 15.5 L25 24.5 L28.6 24.5'
        + ' M34.6 15.5 L30.6 15.5 L30.6 24.5 L34.6 24.5 M30.6 19.8 L34 19.8';
    return `<circle cx="20" cy="20" r="18.4" fill="#ffffff"/><circle cx="20" cy="20" r="18.4" fill="none" stroke="${c}" stroke-width="2.4"/>`
        + `<path d="${lettres}" fill="none" stroke="${c}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`;
}
export const treuilHorsPlaneur = (site) => Array.isArray(site?.act) && site.act.length > 0;

let _promesse = null;
export function chargerPlaneur() {
    _promesse ??= chargerJson('data/planeur.json', { signal: AbortSignal.timeout(15000) })
        .then((d) => (Array.isArray(d?.items) ? d : { items: [] }))
        .catch((e) => { _promesse = null; throw e; });
    return _promesse;
}
