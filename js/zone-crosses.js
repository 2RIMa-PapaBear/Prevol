export function _crossSegments2D(pts, spec, slash = false) {
    const p = (pts || []).slice();
    if (p.length >= 2) {
        const a = p[0], b = p[p.length - 1];
        if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) p.pop();
    }
    const n = p.length;
    if (n < 3 || !(spec?.size > 0) || !(spec?.spacing > 0) || !(spec?.inset >= 0)) return [];
    let signed = 0;
    for (let i = 0; i < n; i++) {
        const a = p[i], b = p[(i + 1) % n];
        signed += a[0] * b[1] - b[0] * a[1];
    }
    const mathLeft = signed > 0;
    const edges = [];
    for (let i = 0; i < n; i++) {
        const a = p[i], b = p[(i + 1) % n];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const len = Math.hypot(dx, dy);
        if (len < 1e-9) continue;
        const ux = dx / len, uy = dy / len;
        edges.push({
            x: a[0], y: a[1], ux, uy,
            nx: mathLeft ? -uy : uy,
            ny: mathLeft ? ux : -ux,
        });
    }
    const m = edges.length;
    if (m < 3) return [];
    const TURN_SHARP = Math.sin(25 * Math.PI / 180);
    const verts = [];
    let rowPerim = 0;
    for (let j = 0; j < m; j++) {
        const e = edges[j], f = edges[(j + m - 1) % m];
        let bx = f.nx + e.nx, by = f.ny + e.ny;
        const bl = Math.hypot(bx, by);
        if (bl < 1e-9) { bx = e.nx; by = e.ny; } else { bx /= bl; by /= bl; }
        const dot = f.ux * e.ux + f.uy * e.uy;
        const cosHalf = Math.sqrt(Math.max(0, (1 + dot) / 2));
        const miter = spec.inset / Math.max(cosHalf, 0.4);
        verts.push({
            x: e.x + bx * miter, y: e.y + by * miter,
            sharp: Math.abs(f.ux * e.uy - f.uy * e.ux) >= TURN_SHARP
                && ((f.ux * e.uy - f.uy * e.ux > 0) === mathLeft),
        });
    }
    const row = [];
    for (let j = 0; j < m; j++) {
        const a = verts[j], b = verts[(j + 1) % m];
        const dx = b.x - a.x, dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len < 1e-9) continue;
        row.push({
            cum: rowPerim, x: a.x, y: a.y, ux: dx / len, uy: dy / len, len,
            sharpStart: verts[j].sharp,
            sharpEnd: verts[(j + 1) % m].sharp,
        });
        rowPerim += len;
    }
    if (row.length < 3 || rowPerim < spec.size * 1.2) return [];
    const h = spec.size / 2, q = Math.SQRT1_2;
    const pad = Math.max(spec.inset, q * h * 1.02);
    const count = Math.max(2, Math.round(rowPerim / spec.spacing));
    const step = rowPerim / count;
    const inside = (x, y) => {
        let c = false;
        for (let i = 0, j = n - 1; i < n; j = i++) {
            const a = p[i], b = p[j];
            if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
        }
        return c;
    };
    const eps = spec.size * 0.08;
    const distEdge = (x, y) => {
        let dmin = Infinity;
        for (let i = 0; i < n; i++) {
            const a = p[i], b = p[(i + 1) % n];
            const dx = b[0] - a[0], dy = b[1] - a[1];
            const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
            const ex = x - (a[0] + t * dx), ey = y - (a[1] + t * dy);
            const d2 = ex * ex + ey * ey;
            if (d2 < dmin) dmin = d2;
        }
        return Math.sqrt(dmin);
    };
    const okPt = (x, y) => inside(x, y) || distEdge(x, y) <= eps;
    const out = [];
    let ei = 0;
    for (let k = 0; k < count; k++) {
        const s = (k + 0.5) * step;
        while (ei + 1 < row.length && s >= row[ei + 1].cum) ei++;
        const e = row[ei];
        const tMin = e.sharpStart ? pad : 0;
        const tMax = Math.max(tMin, e.len - (e.sharpEnd ? pad : 0));
        const t = Math.min(Math.max(s - e.cum, tMin), tMax);
        const cx = e.x + e.ux * t;
        const cy = e.y + e.uy * t;
        const ax1 = (e.ux - e.uy) * q * h, ay1 = (e.ux + e.uy) * q * h;
        const ax2 = (e.ux + e.uy) * q * h, ay2 = (e.uy - e.ux) * q * h;
        const s1 = [[cx - ax1, cy - ay1], [cx + ax1, cy + ay1]];
        if (slash) {
            if (s1.every(([x, y]) => okPt(x, y))) out.push(s1);
        } else {
            const s2 = [[cx - ax2, cy - ay2], [cx + ax2, cy + ay2]];
            if (s1.concat(s2).every(([x, y]) => okPt(x, y))) out.push(s1, s2);
        }
    }
    return out;
}
export function _pZoneCrossSegments(ring, spec, slash = false) {
    if (!Array.isArray(ring) || ring.length < 3) return [];
    const lat0 = ring[0][0], lon0 = ring[0][1];
    const kLat = 111320;
    const kLon = 111320 * Math.cos(lat0 * Math.PI / 180) || 1;
    const pts = ring.map(([la, lo]) => [(lo - lon0) * kLon, (la - lat0) * kLat]);
    return _crossSegments2D(pts, spec, slash)
        .map(seg => seg.map(([x, y]) => [lat0 + y / kLat, lon0 + x / kLon]));
}
