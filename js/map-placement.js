// Placement des informations de route sur la carte, sans DOM ni Leaflet : tout est calculé en pixels écran
// (x vers la droite, y vers le bas), sauf les directions de noms, en est/nord géographiques.

// Format de l'étiquette d'étape selon la place à l'écran : pastille d'une ligne (environ 240 px) si la branche
// est longue et presque dans l'axe, bloc de deux lignes sinon, cap seul sur une branche très courte.
const ETIQ_LIGNE_MIN_PX = 270;
const ETIQ_LIGNE_PENTE_MAX = 0.2;
const ETIQ_BLOC_MIN_PX = 56;
const ETIQ_ECART_PX = 6;

export function formatEtiquetteEtape(dxPx, dyPx) {
    const dx = Math.abs(dxPx), dy = Math.abs(dyPx);
    const longueur = Math.hypot(dx, dy);
    if (longueur >= ETIQ_LIGNE_MIN_PX && Math.min(dx, dy) / Math.max(dx, dy) <= ETIQ_LIGNE_PENTE_MAX) return 'ligne';
    return longueur >= ETIQ_BLOC_MIN_PX ? 'bloc' : 'cap';
}

// Une étiquette sur deux de chaque côté de la route : dessus/dessous sur une branche est-ouest, droite/gauche sur
// une branche nord-sud. L'écart grandit avec la pente pour que la route ne passe pas sous l'étiquette.
export function placementEtiquetteEtape(dxPx, dyPx, rang, largeurPx, hauteurPx) {
    const dx = Math.abs(dxPx), dy = Math.abs(dyPx);
    const premier = rang % 2 === 0;
    if (dx >= dy) {
        const ecart = ETIQ_ECART_PX + (dx > 0 ? (largeurPx / 2) * (dy / dx) : 0);
        return premier ? { direction: 'top', offset: [0, -ecart] } : { direction: 'bottom', offset: [0, ecart] };
    }
    const ecart = ETIQ_ECART_PX + (hauteurPx / 2) * (dx / dy);
    return premier ? { direction: 'right', offset: [ecart, 0] } : { direction: 'left', offset: [-ecart, 0] };
}

export function rangEtiquetteDroite(dxPx, dyPx) {
    if (Math.abs(dxPx) >= Math.abs(dyPx)) return dxPx > 0 ? 1 : 0;
    return dyPx < 0 ? 0 : 1;
}

const _chevauche = (a, b) => a.x < b.x + b.l && b.x < a.x + a.l && a.y < b.y + b.h && b.y < a.y + a.h;

// Position libre la plus proche pour une étiquette : dans le cadre de la carte, hors des boutons et des noms.
// Rectangles { x, y, l, h } dans le repère du cadre { l, h }. sensVertical : -1 vers le haut, 1 vers le bas (une
// étiquette reste de son côté de la route), 0 sans préférence. S'il n'y a pas de place de ce côté, elle peut passer
// de l'autre ; sans aucune position libre, elle est seulement ramenée dans le cadre.
export function decalageEtiquette(rect, cadre, obstacles = [], sensVertical = 0, marge = 4) {
    const borne = (v, min, max) => Math.max(min, Math.min(v, max));
    const x0 = borne(rect.x, marge, cadre.l - marge - rect.l);
    const y0 = borne(rect.y, marge, cadre.h - marge - rect.h);
    const xs = [x0, ...obstacles.flatMap(o => [o.x - marge - rect.l, o.x + o.l + marge])];
    const ys = [y0, ...obstacles.flatMap(o => [o.y - marge - rect.h, o.y + o.h + marge])];
    let meilleur = null;
    for (const x of xs) {
        if (x < marge || x + rect.l > cadre.l - marge) continue;
        for (const y of ys) {
            if (y < marge || y + rect.h > cadre.h - marge) continue;
            const dy = y - rect.y;
            if (sensVertical && dy !== 0 && Math.sign(dy) !== sensVertical && y !== y0) continue;
            const candidat = { x, y, l: rect.l, h: rect.h };
            if (obstacles.some(o => _chevauche(candidat, o))) continue;
            const cout = Math.hypot(x - rect.x, y - rect.y);
            if (!meilleur || cout < meilleur.cout) meilleur = { cout, dx: x - rect.x, dy };
        }
    }
    if (meilleur) return { dx: meilleur.dx, dy: meilleur.dy };
    if (sensVertical) return decalageEtiquette(rect, cadre, obstacles, 0, marge);
    return { dx: x0 - rect.x, dy: y0 - rect.y };
}

// Une étiquette d'étape ne s'affiche que si plus de 60 % de sa branche se voit à l'écran.
export const PART_VISIBLE_MIN = 0.6;

// Part d'un segment écran dans le cadre { l, h } et hors des obstacles { x, y, l, h }, de 0 à 1.
export function partVisibleSegment(a, b, cadre, obstacles = [], pas = 60) {
    let visibles = 0;
    for (let i = 0; i <= pas; i++) {
        const t = i / pas;
        const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
        const dansCadre = x >= 0 && y >= 0 && x <= cadre.l && y <= cadre.h;
        if (dansCadre && !obstacles.some(o => x >= o.x && x <= o.x + o.l && y >= o.y && y <= o.y + o.h)) visibles++;
    }
    return visibles / (pas + 1);
}

// Altitude à prendre pour tout un groupe de repères : la plus élevée de leurs altitudes mini, à appliquer une fois
// à chaque branche concernée. Rend null si aucun repère n'a d'altitude.
export function monteeGroupe(reperes) {
    const valides = reperes.filter(r => Number.isFinite(r?.altMiniFt));
    if (!valides.length) return null;
    const branches = new Map();
    for (const r of valides) if (!branches.has(r.legIdx)) branches.set(r.legIdx, r);
    return { altFt: Math.max(...valides.map(r => r.altMiniFt)), branches: [...branches.values()] };
}

// Regroupe des points proches à l'écran. Rend des listes d'index, dans l'ordre d'arrivée.
export function regrouperProches(points, seuilPx) {
    const groupes = [];
    points.forEach((p, i) => {
        const g = groupes.find(c => Math.hypot(c.x - p.x, c.y - p.y) < seuilPx);
        if (!g) { groupes.push({ x: p.x, y: p.y, index: [i] }); return; }
        g.index.push(i);
        g.x += (p.x - g.x) / g.index.length;
        g.y += (p.y - g.y) / g.index.length;
    });
    return groupes.map(g => g.index);
}

const OPPOSE = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
export const directionOpposee = (direction) => OPPOSE[direction];

// Nom d'un terrain de départ ou d'arrivée : du côté opposé à sa route. Vecteur vers le voisin, en est/nord.
export function directionNomTerrain(estVersVoisin, nordVersVoisin) {
    if (Math.abs(estVersVoisin) >= Math.abs(nordVersVoisin)) return estVersVoisin > 0 ? 'left' : 'right';
    return nordVersVoisin > 0 ? 'bottom' : 'top';
}

// Nom d'un point tournant : perpendiculaire à la route, à l'extérieur du virage.
export function directionNomPoint(versPrecedent, versSuivant) {
    const unite = ([e, n]) => { const d = Math.hypot(e, n) || 1; return [e / d, n / d]; };
    const p = unite(versPrecedent), s = unite(versSuivant);
    const axeEstOuest = Math.abs(s[0] - p[0]) >= Math.abs(s[1] - p[1]);
    const estVoisins = p[0] + s[0], nordVoisins = p[1] + s[1];
    if (axeEstOuest) return nordVoisins > 1e-6 ? 'bottom' : 'top';
    return estVoisins > 1e-6 ? 'left' : 'right';
}
