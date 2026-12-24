// Dessin dans jsPDF des tracés SVG simples des symboles (path M L C Q A Z absolus, ellipse, circle, rect,
// rotation « rotate(a cx cy) »). Sans DOM : testable sous Node.
const _num = (s) => (String(s || '').match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number);
const _attr = (a, n) => (a.match(new RegExp(`(?:^|\\s)${n}="([^"]*)"`)) || [])[1] ?? null;
const _rgb = (c) => {
    const m = /^#([0-9a-f]{6})$/i.exec(String(c || '').trim());
    return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null;
};

// Arc SVG (paramètres de fin) → courbes de Bézier cubiques [[c1x,c1y,c2x,c2y,x,y], …].
function _arc(x1, y1, rx, ry, phi, fa, fs, x2, y2) {
    const out = [];
    if (!rx || !ry) return [[x1, y1, x2, y2, x2, y2]];
    const cp = Math.cos(phi), sp = Math.sin(phi);
    const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
    const x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
    rx = Math.abs(rx); ry = Math.abs(ry);
    const l = x1p ** 2 / rx ** 2 + y1p ** 2 / ry ** 2;
    if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
    const num = rx ** 2 * ry ** 2 - rx ** 2 * y1p ** 2 - ry ** 2 * x1p ** 2;
    const co = (fa === fs ? -1 : 1) * Math.sqrt(Math.max(0, num / (rx ** 2 * y1p ** 2 + ry ** 2 * x1p ** 2)));
    const cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
    const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
    const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!fs && dt > 0) dt -= 2 * Math.PI;
    if (fs && dt < 0) dt += 2 * Math.PI;
    const n = Math.ceil(Math.abs(dt) / (Math.PI / 2));
    const d = dt / n, kk = 4 / 3 * Math.tan(d / 4);
    const pt = (t) => [cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp];
    const dv = (t) => [-rx * Math.sin(t) * cp - ry * Math.cos(t) * sp, -rx * Math.sin(t) * sp + ry * Math.cos(t) * cp];
    for (let i = 0; i < n; i++) {
        const a = t1 + i * d, b = a + d;
        const [ax, ay] = pt(a), [bx, by] = pt(b), [dax, day] = dv(a), [dbx, dby] = dv(b);
        out.push([ax + kk * dax, ay + kk * day, bx - kk * dbx, by - kk * dby, bx, by]);
    }
    return out;
}
// Ellipse complète (centre, rayons, rotation en degrés) → sous-chemin de 4 Béziers.
function _ellipse(cx, cy, rx, ry, rotDeg) {
    const r = rotDeg * Math.PI / 180, cr = Math.cos(r), sr = Math.sin(r), kk = 4 / 3 * Math.tan(Math.PI / 8);
    const pt = (t) => [cx + rx * Math.cos(t) * cr - ry * Math.sin(t) * sr, cy + rx * Math.cos(t) * sr + ry * Math.sin(t) * cr];
    const dv = (t) => [-rx * Math.sin(t) * cr - ry * Math.cos(t) * sr, -rx * Math.sin(t) * sr + ry * Math.cos(t) * cr];
    const [x0, y0] = pt(0);
    const seg = [];
    for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2, b = a + Math.PI / 2;
        const [ax, ay] = pt(a), [bx, by] = pt(b), [dax, day] = dv(a), [dbx, dby] = dv(b);
        const f = kk * (Math.PI / 2) / (Math.PI / 2);
        seg.push([ax + f * dax, ay + f * day, bx - f * dbx, by - f * dby, bx, by]);
    }
    return [{ x: x0, y: y0, seg, closed: true }];
}
// Chemin SVG → sous-chemins { x, y, seg: [[c1x,c1y,c2x,c2y,x,y] | [x,y]], closed }.
export function svgCheminVersSegments(d) {
    const subs = [];
    let cur = null, x = 0, y = 0;
    const toks = String(d).match(/[MLCQAZHV]|-?\d*\.?\d+(?:e-?\d+)?/gi) || [];
    let i = 0, cmd = null;
    const n = () => +toks[i++];
    while (i < toks.length) {
        if (/^[A-Z]$/i.test(toks[i])) cmd = toks[i++].toUpperCase();
        if (cmd === 'Z') { if (cur) { cur.closed = true; x = cur.x; y = cur.y; } cur = null; continue; }
        if (cmd === 'M') { x = n(); y = n(); cur = { x, y, seg: [], closed: false }; subs.push(cur); cmd = 'L'; continue; }
        if (!cur) { cur = { x, y, seg: [], closed: false }; subs.push(cur); }
        if (cmd === 'L') { x = n(); y = n(); cur.seg.push([x, y]); }
        else if (cmd === 'H') { x = n(); cur.seg.push([x, y]); }
        else if (cmd === 'V') { y = n(); cur.seg.push([x, y]); }
        else if (cmd === 'C') { const c = [n(), n(), n(), n(), n(), n()]; cur.seg.push(c); x = c[4]; y = c[5]; }
        else if (cmd === 'Q') {
            const qx = n(), qy = n(), ex = n(), ey = n();
            cur.seg.push([x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), ex + 2 / 3 * (qx - ex), ey + 2 / 3 * (qy - ey), ex, ey]);
            x = ex; y = ey;
        } else if (cmd === 'A') {
            const [rx, ry, rot, fa, fs, ex, ey] = [n(), n(), n(), n(), n(), n(), n()];
            for (const c of _arc(x, y, rx, ry, rot * Math.PI / 180, fa, fs, ex, ey)) cur.seg.push(c);
            x = ex; y = ey;
        } else i++;
    }
    return subs;
}
// Éléments d'un tracé SVG → [{ subs, fill, stroke, sw, evenodd, cap }].
export function svgElements(traces) {
    const out = [];
    const re = /<(path|ellipse|circle|rect)\b([^>]*?)\/?>/g;
    let m;
    while ((m = re.exec(String(traces)))) {
        const [, tag, a] = m;
        let subs = [];
        if (tag === 'path') subs = svgCheminVersSegments(_attr(a, 'd'));
        else if (tag === 'ellipse' || tag === 'circle') {
            const cx = +_attr(a, 'cx'), cy = +_attr(a, 'cy');
            const rx = +(_attr(a, 'rx') ?? _attr(a, 'r')), ry = +(_attr(a, 'ry') ?? _attr(a, 'r'));
            const rot = /rotate\(([^)]*)\)/.exec(_attr(a, 'transform') || '');
            subs = _ellipse(cx, cy, rx, ry, rot ? _num(rot[1])[0] : 0);
        } else if (tag === 'rect') {
            const x = +_attr(a, 'x'), y = +_attr(a, 'y'), w = +_attr(a, 'width'), h = +_attr(a, 'height');
            subs = [{ x, y, seg: [[x + w, y], [x + w, y + h], [x, y + h]], closed: true }];
        }
        const fill = _attr(a, 'fill');
        out.push({
            subs,
            fill: fill === 'none' ? null : (_rgb(fill) || (fill == null && !_attr(a, 'stroke') ? [0, 0, 0] : null)),
            stroke: _rgb(_attr(a, 'stroke')),
            sw: +(_attr(a, 'stroke-width') ?? 1),
            evenodd: _attr(a, 'fill-rule') === 'evenodd',
            cap: _attr(a, 'stroke-linecap') || 'butt',
        });
    }
    return out;
}
export function lisereTraces(traces, largeur) {
    return String(traces).replace(/<(path|ellipse|circle|rect)\b([^>]*?)\/?>/g, (_, tag, a) => {
        const sw = _attr(a, 'stroke') ? +(_attr(a, 'stroke-width') ?? 1) : 0;
        const forme = a.replace(/\s(?:fill|stroke|stroke-width|stroke-linecap|stroke-linejoin)="[^"]*"/g, '');
        return `<${tag}${forme} fill="none" stroke="#ffffff" stroke-width="${sw + 2 * largeur}" stroke-linecap="round"/>`;
    });
}
// Dessine le tracé dans doc : le point (vb.x, vb.y) du viewBox va en (ox, oy), échelle s (pt par unité).
export function dessinerSvgPdf(doc, traces, ox, oy, s, vb = { x: 0, y: 0 }) {
    const X = (u) => ox + (u - vb.x) * s, Y = (v) => oy + (v - vb.y) * s;
    doc.setLineDashPattern([], 0);
    for (const el of svgElements(traces)) {
        if (!el.fill && !el.stroke) continue;
        for (const sub of el.subs) {
            let px = X(sub.x), py = Y(sub.y);
            const rel = sub.seg.map((c) => {
                if (c.length === 2) { const r = [X(c[0]) - px, Y(c[1]) - py]; px += r[0]; py += r[1]; return r; }
                const r = [X(c[0]) - px, Y(c[1]) - py, X(c[2]) - px, Y(c[3]) - py, X(c[4]) - px, Y(c[5]) - py];
                px = X(c[4]); py = Y(c[5]);
                return r;
            });
            if (rel.length) doc.lines(rel, X(sub.x), Y(sub.y), [1, 1], null, sub.closed || !!el.fill);
        }
        if (el.fill) {
            doc.setFillColor(...el.fill);
            if (el.evenodd) { try { doc.fill('evenodd'); } catch { doc.fill(); } } else doc.fill();
        } else {
            doc.setDrawColor(...el.stroke);
            doc.setLineWidth(el.sw * s);
            doc.setLineCap(el.cap === 'round' ? 'round' : 'butt');
            doc.stroke();
        }
    }
    doc.setLineCap('butt');
}
