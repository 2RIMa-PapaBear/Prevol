// Symboles d'activités OACI (parachutage, voltige, ballon captif, aéromodélisme, planeurs) : géométrie commune
// à la carte et au PDF, et placement sans chevauchement. Module métier, sans DOM : testable sous Node.
import { paraTaille, parachuteTraces, paraSurTerrain, PARA_DECALAGE_TERRAIN, PARA_DECALAGE_DIAG } from './parachutage.js';
import { VOLTIGE_VB, VOLTIGE_REF, voltigeTaille, voltigeTraces } from './voltige.js';
import { BALLON_VB, ballonTaille, ballonTraces } from './ballon.js';
import { AEROMOD_VB, aeromodTaille, aeromodTraces, aeromodCouleur } from './aeromodelisme.js';
import { PARA_COULEUR } from './parachutage.js';
import { PLANEUR_VB, planeurTaille, planeurTraces, VELISURFACE_VB, velisurfaceTaille, velisurfaceTraces, planeurVelisurface, planeurTreuille, CABLE_VB, cableTaille, cableTraces, treuilHorsPlaneur } from './planeur.js';

// vb : viewBox du tracé ; ancre : point du tracé posé sur le site ; terrain : emplacement autour d'un aérodrome,
// en unités de la carte (px), relatif au point du terrain (gauche, haut du symbole ; refG : référence à gauche).
const T = PARA_DECALAGE_TERRAIN, D = PARA_DECALAGE_DIAG;
export const ACTIVITES_SYMBOLES = {
    para: {
        vb: { x: 0, y: 0, w: 40, h: 48 }, ancre: { x: 20.5, y: 44 }, taille: paraTaille, traces: parachuteTraces,
        terrain: (w, h) => ({ left: -(w + D), top: -(h + D), refG: true }),
    },
    voltige: {
        vb: VOLTIGE_VB, ancre: { x: VOLTIGE_VB.cx, y: VOLTIGE_VB.cy }, taille: voltigeTaille, traces: voltigeTraces, refDedans: VOLTIGE_REF,
        terrain: (w, h) => ({ left: -w / 2, top: -(h + T) }),
    },
    ballon: {
        vb: BALLON_VB, ancre: { x: BALLON_VB.ax, y: BALLON_VB.ay }, taille: ballonTaille, traces: ballonTraces,
        terrain: null,
    },
    aeromodelisme: {
        vb: AEROMOD_VB, ancre: { x: AEROMOD_VB.cx, y: AEROMOD_VB.cy }, taille: aeromodTaille, traces: aeromodTraces, couleur: aeromodCouleur,
        terrain: (w) => ({ left: -w / 2, top: T }),
    },
    planeur: {
        vb: PLANEUR_VB, ancre: { x: PLANEUR_VB.cx, y: PLANEUR_VB.cy }, taille: planeurTaille, traces: planeurTraces, lisere: true,
        terrain: (w, h) => ({ left: T, top: -h / 2 }),
    },
    velisurface: {
        vb: VELISURFACE_VB, ancre: { x: VELISURFACE_VB.cx, y: VELISURFACE_VB.cy }, taille: velisurfaceTaille, traces: velisurfaceTraces, lisere: true,
        terrain: (w, h) => ({ left: T, top: -h / 2 }),
    },
    cable: {
        vb: CABLE_VB, ancre: { x: CABLE_VB.cx, y: CABLE_VB.cy }, taille: cableTaille, traces: cableTraces,
        terrain: (w, h) => ({ left: T, top: -h / 2 }),
    },
};
export const symboleActivite = (kind, site) => (kind !== 'planeur' ? kind : treuilHorsPlaneur(site) ? 'cable' : planeurVelisurface(site) ? 'velisurface' : kind);
export const activiteCable = (kind, site) => (kind === 'planeur' || kind === 'velisurface') && planeurTreuille(site);
// Ordre de placement : les sites d'aérodrome d'abord (emplacements fixes), puis par activité.
// À partir de ce zoom, les symboles d'activités s'affichent sans qu'il faille cocher leur case.
export const ACTIVITES_ZOOM_AUTO = 10;
export const ACTIVITES_ORDRE = ['para', 'voltige', 'planeur', 'velisurface', 'cable', 'ballon', 'aeromodelisme'];

export const couleurActivite = (kind, site) => ACTIVITES_SYMBOLES[kind]?.couleur?.(site) ?? PARA_COULEUR;

export function referenceDedans(kind, ref, place, taille) {
    const def = ACTIVITES_SYMBOLES[kind]?.refDedans;
    if (!def) return null;
    const k = place.h / ACTIVITES_SYMBOLES[kind].vb.h, n = Math.max(1, String(ref ?? '').length);
    return {
        x: place.left + (def.x - ACTIVITES_SYMBOLES[kind].vb.x) * k,
        y: place.top + (def.y - ACTIVITES_SYMBOLES[kind].vb.y) * k,
        taille: Math.min(taille, def.w * k / (0.68 * n)),
    };
}

// Taille du symbole (unités de sortie) : hauteur h donnée, largeur au prorata du viewBox.
export function dimensionsSymbole(kind, h) {
    const vb = ACTIVITES_SYMBOLES[kind].vb;
    return { w: Math.round(h * vb.w / vb.h * 100) / 100, h };
}
// Boîte par défaut (relative au point du site) : emplacement de terrain sur un aérodrome, sinon ancre sur le site.
// k : unités de sortie par px de carte (1 sur la carte).
export function boiteParDefaut(kind, site, h, k = 1) {
    const def = ACTIVITES_SYMBOLES[kind];
    const { w } = dimensionsSymbole(kind, h);
    if (def.terrain && paraSurTerrain(site)) {
        const t = def.terrain(w / k, h / k);
        return { left: t.left * k, top: t.top * k, w, h, refG: !!t.refG };
    }
    const { vb, ancre } = def;
    return { left: -w * (ancre.x - vb.x) / vb.w, top: -h * (ancre.y - vb.y) / vb.h, w, h, refG: false };
}

// Emprise de la référence, portée en haut à droite du symbole (à gauche si refG).
function _boiteRef(b, ref, taille, k, kind) {
    if (ACTIVITES_SYMBOLES[kind]?.refDedans) return { left: b.left, top: b.top, w: 0, h: 0 };
    const w = String(ref ?? '').length * 0.58 * taille;
    const top = b.top - 0.45 * taille;
    return { left: b.refG ? b.left - k - w : b.left + b.w + k, top, w, h: taille };
}
const _recouvrement = (a, b, m) => Math.max(0, Math.min(a.left + a.w, b.left + b.w) + m - Math.max(a.left, b.left))
    * Math.max(0, Math.min(a.top + a.h, b.top + b.h) + m - Math.max(a.top, b.top));

// Place les symboles sans qu'ils se recouvrent, ni leur référence. entrees : [{ kind, site, x, y, h, ref }]
// (x, y : position écran du site ; h : hauteur du symbole ; ref : taille de la référence), mêmes unités.
// occupes : boîtes déjà prises { left, top, w, h } en coordonnées absolues. k : unités par px de carte.
// Pour chaque entrée, dans l'ordre reçu : { left, top, w, h, refG } relatif au site.
export function placerActivites(entrees, { k = 1, occupes = [], marge = 2 * k } = {}) {
    const prises = occupes.map((o) => ({ ...o }));
    const res = new Array(entrees.length);
    const ordre = entrees.map((e, i) => i).sort((i, j) => {
        const a = entrees[i], b = entrees[j];
        const ta = paraSurTerrain(a.site) && ACTIVITES_SYMBOLES[a.kind].terrain ? 0 : 1;
        const tb = paraSurTerrain(b.site) && ACTIVITES_SYMBOLES[b.kind].terrain ? 0 : 1;
        return ta - tb || ACTIVITES_ORDRE.indexOf(a.kind) - ACTIVITES_ORDRE.indexOf(b.kind) || i - j;
    });
    for (const i of ordre) {
        const e = entrees[i];
        const base = boiteParDefaut(e.kind, e.site, e.h, k);
        const { w, h } = base;
        const cands = [base];
        // Emplacements autour du point, comme sur un aérodrome : dessus, en haut à gauche, à droite, dessous,
        // en bas à gauche ; puis décalages croissants dans huit directions.
        cands.push(
            { left: -w / 2, top: -(h + T * k), w, h, refG: false },
            { left: -(w + D * k), top: -(h + D * k), w, h, refG: true },
            { left: T * k, top: -h / 2, w, h, refG: false },
            { left: -w / 2, top: T * k, w, h, refG: false },
            { left: -(w + D * k), top: D * k, w, h, refG: true },
        );
        const pas = Math.max(w, h) * 0.6 + 4 * k;
        for (const r of [1, 2, 3]) {
            for (const [dx, dy] of [[1, 0], [0, -1], [-1, 0], [0, 1], [1, -1], [-1, -1], [-1, 1], [1, 1]]) {
                cands.push({ ...base, left: base.left + dx * r * pas, top: base.top + dy * r * pas, refG: dx < 0 });
            }
        }
        let choix = null, mini = Infinity;
        for (const c of cands) {
            const sym = { left: e.x + c.left, top: e.y + c.top, w, h };
            const ref = _boiteRef(sym, e.site?.ref, e.ref, k, e.kind);
            let s = 0;
            for (const p of prises) s += _recouvrement(sym, p, marge) + _recouvrement(ref, p, marge);
            if (s < mini) { mini = s; choix = c; }
            if (s === 0) break;
        }
        res[i] = choix;
        const sym = { left: e.x + choix.left, top: e.y + choix.top, w, h, refG: choix.refG };
        prises.push(sym, _boiteRef(sym, e.site?.ref, e.ref, k, e.kind));
    }
    return res;
}
