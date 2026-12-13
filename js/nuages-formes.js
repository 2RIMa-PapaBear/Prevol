import { aleaStable, repartitionNuages, niveauA } from './cloud-section.js';

export const COULEURS_NUAGE = { contour: '#334155', fond: '#FFFFFF', ombre: '#DCE8EC', ombreFoncee: '#C9D3D9' };
export const LARGEUR_CONTOUR_NUAGE = 1.6;
export const COULEUR_CB = '#A32D2D';
export const SOMMET_CB_MIN_FT = 13000;
export const LARGEUR_CB_MAX_PX = 84;
export const RAPPORT_LARGEUR_CB = 0.12;
const PAS_COURBE = 6;
const PAS_ARC = 16;

export class CheminEnregistre {
    constructor() {
        this.ops = [];
        this.sous = [];
        this.cour = null;
    }
    _ouvrir(x, y) {
        this.cour = [[x, y]];
        this.sous.push(this.cour);
    }
    _ajouter(x, y) {
        if (!this.cour) this._ouvrir(x, y);
        else this.cour.push([x, y]);
    }
    moveTo(x, y) {
        this.ops.push(['moveTo', x, y]);
        this._ouvrir(x, y);
    }
    lineTo(x, y) {
        this.ops.push(['lineTo', x, y]);
        this._ajouter(x, y);
    }
    closePath() {
        this.ops.push(['closePath']);
    }
    rect(x, y, w, h) {
        this.ops.push(['rect', x, y, w, h]);
        this.sous.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
        this.cour = null;
    }
    arc(x, y, r, a0, a1) {
        this.ops.push(['arc', x, y, r, a0, a1]);
        this.ellipse(x, y, r, r, 0, a0, a1, true);
    }
    ellipse(x, y, rx, ry, rot, a0, a1, deja = false) {
        if (!deja) this.ops.push(['ellipse', x, y, rx, ry, rot, a0, a1]);
        const n = Math.max(8, Math.ceil(Math.abs(a1 - a0) / (Math.PI * 2) * PAS_ARC));
        for (let i = 0; i <= n; i++) {
            const a = a0 + (a1 - a0) * i / n;
            this._ajouter(x + rx * Math.cos(a), y + ry * Math.sin(a));
        }
    }
    quadraticCurveTo(cx, cy, x, y) {
        this.ops.push(['quadraticCurveTo', cx, cy, x, y]);
        const [x0, y0] = this.cour?.[this.cour.length - 1] || [cx, cy];
        for (let i = 1; i <= PAS_COURBE; i++) {
            const t = i / PAS_COURBE, u = 1 - t;
            this._ajouter(u * u * x0 + 2 * u * t * cx + t * t * x, u * u * y0 + 2 * u * t * cy + t * t * y);
        }
    }
    bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
        this.ops.push(['bezierCurveTo', c1x, c1y, c2x, c2y, x, y]);
        const [x0, y0] = this.cour?.[this.cour.length - 1] || [c1x, c1y];
        for (let i = 1; i <= PAS_COURBE + 2; i++) {
            const t = i / (PAS_COURBE + 2), u = 1 - t;
            this._ajouter(
                u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x,
                u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y,
            );
        }
    }
}

export function rognerPolygone(poly, x0, y0, x1, y1) {
    const bords = [
        [p => p[0] - x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]],
        [p => x1 - p[0], (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
        [p => p[1] - y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]],
        [p => y1 - p[1], (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]],
    ];
    let sortie = poly;
    for (const [dedans, coupe] of bords) {
        const entree = sortie;
        sortie = [];
        entree.forEach((p, i) => {
            const q = entree[(i + 1) % entree.length];
            const dp = dedans(p) >= 0, dq = dedans(q) >= 0;
            if (dp) sortie.push(p);
            if (dp !== dq) sortie.push(coupe(p, q));
        });
        if (!sortie.length) return [];
    }
    return sortie;
}

export function cheminCumulus(p, ombre, x0, w, base, h, graine) {
    const n = Math.max(3, Math.round(w / 7));
    for (let i = 0; i <= n; i++) {
        const t = i / n, x = x0 + t * w;
        const hh = h * Math.pow(Math.sin(Math.PI * (0.08 + 0.84 * t)), 0.65);
        const r = Math.max(3, Math.min(h * 0.34, hh * 0.42) * (0.8 + 0.45 * aleaStable(graine * 11 + i)));
        p.moveTo(x + r, base - hh + r);
        p.arc(x, base - hh + r, r, 0, Math.PI * 2);
        p.rect(x - w / n / 2 - 0.5, base - hh + r, w / n + 1, Math.max(0, hh - r));
        if (i % 2 === 0 && hh > 7) {
            const q = r * 0.75, y = base - hh * 0.3;
            ombre.moveTo(x + q, y);
            ombre.arc(x, y, q, 0, Math.PI * 2);
        }
    }
}
export function cheminCouche(p, ombre, x0, w, base, h, graine) {
    const n = Math.max(4, Math.round(w / 9)), haut = [], bas = [];
    for (let i = 0; i <= n; i++) {
        const t = i / n, x = x0 + t * w;
        const e = Math.pow(Math.sin(Math.PI * (0.03 + 0.94 * t)), 0.45);
        haut.push([x, base - h * e * (0.74 + 0.26 * aleaStable(graine * 7 + i))]);
        bas.push([x, base - h * 0.1 * e * aleaStable(graine * 5 + i)]);
    }
    p.moveTo(x0, base - 1);
    haut.forEach((a, i) => {
        const b = haut[i + 1] || a;
        p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    });
    p.lineTo(x0 + w, base - 1);
    for (let i = n; i >= 0; i--) {
        const a = bas[i], b = bas[i - 1] || a;
        p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    p.closePath();
    ombre.ellipse(x0 + w / 2, base - h * 0.08, w * 0.36, h * 0.2, 0, 0, Math.PI * 2);
}
export function cheminCb(p, ombre, ombreFoncee, cx, base, top, W) {
    const n = 7;
    for (let k = 0; k <= n; k++) {
        const y = base + (top - base) * (k / n);
        const r = W * (0.17 + 0.09 * aleaStable(k + 3));
        const dx = W * 0.2 * (aleaStable(k + 9) - 0.5);
        p.moveTo(cx + dx + r, y);
        p.arc(cx + dx, y, r, 0, Math.PI * 2);
        if (k < n) {
            const q = r * 0.55;
            ombre.moveTo(cx + dx - r * 0.2 + q, y);
            ombre.arc(cx + dx - r * 0.2, y, q, 0, Math.PI * 2);
        }
    }
    p.rect(cx - W * 0.16, top, W * 0.32, base - top);
    for (let i = -2; i <= 2; i++) {
        const x = cx + i * W * 0.2, r = W * 0.14;
        p.moveTo(x + r, base);
        p.arc(x, base, r, 0, Math.PI * 2);
        ombreFoncee.moveTo(x + r * 0.6, base + r * 0.5);
        ombreFoncee.arc(x, base + r * 0.5, r * 0.6, 0, Math.PI * 2);
    }
    p.moveTo(cx - W * 0.5, top + W * 0.06);
    p.bezierCurveTo(cx - W * 0.35, top - W * 0.16, cx + W * 0.4, top - W * 0.2, cx + W * 1.25, top - W * 0.06);
    p.bezierCurveTo(cx + W * 0.7, top + W * 0.05, cx + W * 0.3, top + W * 0.12, cx + W * 0.12, top + W * 0.18);
    p.closePath();
}

export function dispositionNuages({ index, groupesCb = [], plotW, x0, xOf, yOf, padT, plotH, creer }) {
    const items = [];
    const niveaux = [...new Set((index || []).flatMap(s => [...s.parHpa.keys()]))].sort((a, b) => a - b);
    for (const hPa of niveaux) {
        const p = creer(), ombre = creer();
        const segs = repartitionNuages(f => (niveauA(index, hPa, f)?.cover ?? 0) / 100, plotW, hPa);
        for (const s of segs) {
            const m = niveauA(index, hPa, Math.min(1, (s.x + s.w / 2) / plotW));
            if (!m) continue;
            const bande = yOf(m.altFt - m.demiBasFt) - yOf(m.altFt + m.demiHautFt);
            const dev = m.famille === 'developpement';
            const h = Math.max(7, bande * (0.5 + 0.5 * s.cover) * (dev ? 1.25 : 1));
            const base = yOf(m.altFt) + h / 2;
            if (base < padT || base - h > padT + plotH) continue;
            (dev ? cheminCumulus : cheminCouche)(p, ombre, x0 + s.x, s.w, base, h, s.k + hPa);
        }
        items.push({ type: 'masse', p, ombre, ombreFoncee: null });
    }
    if (groupesCb.length) {
        const W = Math.min(LARGEUR_CB_MAX_PX, plotW * RAPPORT_LARGEUR_CB);
        for (const g of groupesCb) {
            const p = creer(), ombre = creer(), ombreFoncee = creer();
            const cx = xOf(g.frac);
            const yHaut = yOf(Math.max(g.sommetFt, SOMMET_CB_MIN_FT));
            cheminCb(p, ombre, ombreFoncee, cx, yOf(g.baseFt), yHaut >= padT ? Math.max(yHaut, padT + W * 0.22) : yHaut, W);
            items.push({ type: 'cb', p, ombre, ombreFoncee, cx, W });
        }
    }
    return items;
}
