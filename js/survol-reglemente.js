// Légende SCAN OACI 2026, règles de survol : parcs et réserves (contour pointé, ou cercle pointé s'ils sont très
// petits) et installations à marque distinctive (carré pointé). Hauteur écrite seulement si elle diffère de 1000 ft.
export const SURVOL_COULEUR = '#DC2626';
export const SURVOL_HAUTEUR_DEFAUT_FT = 1000;
export const SURVOL_ZOOM_MIN = 8;
export const PARC_POINTS = { pas: 14, long: 3.5, rayon: 1.6 };

export function sensInterieur(anneau) {
    let a = 0;
    for (let i = 0; i < anneau.length; i++) {
        const [y1, x1] = anneau[i], [y2, x2] = anneau[(i + 1) % anneau.length];
        a += x1 * y2 - x2 * y1;
    }
    return a > 0 ? -1 : 1;
}

// Cœurs des parcs nationaux : 1000 m du décret écrits en pieds arrondis à la centaine supérieure, comme le SIA (3300 ft ASFC).
export const hauteurParcFt = (m) => Math.ceil(m * 3.28084 / 100) * 100;

export function hauteurSurvolTexte(item) {
    if (item.hauteurM) return `${hauteurParcFt(item.hauteurM)} ASFC`;
    return Number.isFinite(item.h) && item.h !== SURVOL_HAUTEUR_DEFAUT_FT ? `${Math.round(item.h)} ASFC` : null;
}

export function fusionnerReserves(prn, reserves) {
    const parPrn = new Map((reserves?.items || []).map((r) => [r.n, r]));
    return (prn || []).map((p) => {
        const r = !p.c && parPrn.get(p.n);
        return r?.anneaux?.length ? { ...p, cs: r.anneaux, reserve: r.nom } : p;
    });
}

export const anneauxPrn = (item) => item.cs || (item.c ? [item.c] : null);

export function anneauPrincipal(anneaux) {
    return anneaux.reduce((m, a) => (!m || a.length > m.length ? a : m), null);
}

export function centreAnneau(anneau) {
    let la = 0, lo = 0;
    for (const [y, x] of anneau) { la += y; lo += x; }
    return [la / anneau.length, lo / anneau.length];
}

export const PRN_SVG = `<svg viewBox="0 0 14 14" width="14" height="14" style="display:block"><circle cx="7" cy="7" r="5.6" fill="#fff"/><circle cx="7" cy="7" r="5.6" fill="none" stroke="${SURVOL_COULEUR}" stroke-width="1.5" stroke-dasharray="1.6 1.1"/><circle cx="7" cy="7" r="1.7" fill="${SURVOL_COULEUR}"/></svg>`;
export const SUR_SVG = `<svg viewBox="0 0 14 14" width="14" height="14" style="display:block"><rect x="0.8" y="0.8" width="12.4" height="12.4" rx="2.4" fill="${SURVOL_COULEUR}"/><circle cx="7" cy="7" r="4.1" fill="#fff"/><circle cx="7" cy="7" r="1.7" fill="${SURVOL_COULEUR}"/></svg>`;
