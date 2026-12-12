export const FIR_STYLE = { couleur: '#000000', trait: 1.5, pas: 40, long: 6 };

const _cle = ([x, y]) => `${x.toFixed(4)},${y.toFixed(4)}`;

function _aire(ring) {
    let a = 0;
    for (let i = 0; i < ring.length; i++) {
        const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
        a += x1 * y2 - x2 * y1;
    }
    return a / 2;
}

function _ferme(ring) {
    const r = ring.slice();
    if (r.length > 1 && _cle(r[0]) === _cle(r[r.length - 1])) r.pop();
    return r;
}

const TOL_DEG = 0.0015;

function _distSeg([px, py], [x1, y1], [x2, y2]) {
    const k = Math.cos(py * Math.PI / 180);
    const ax = (x1 - px) * k, ay = y1 - py, bx = (x2 - px) * k, by = y2 - py;
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    return Math.hypot(ax + dx * t, ay + dy * t);
}

function _surBord(p, a) {
    const [x, y] = p;
    if (x < a.bb[0] - TOL_DEG || x > a.bb[2] + TOL_DEG || y < a.bb[1] - TOL_DEG || y > a.bb[3] + TOL_DEG) return false;
    for (let i = 0; i < a.r.length; i++) {
        if (_distSeg(p, a.r[i], a.r[(i + 1) % a.r.length]) < TOL_DEG) return true;
    }
    return false;
}

function _insererSommets(r, autres) {
    const out = [];
    for (let i = 0; i < r.length; i++) {
        const p1 = r[i], p2 = r[(i + 1) % r.length];
        out.push(p1);
        const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
        const l2 = dx * dx + dy * dy;
        if (!l2) continue;
        const ajouts = [];
        for (const q of autres) {
            const t = ((q[0] - p1[0]) * dx + (q[1] - p1[1]) * dy) / l2;
            if (t <= 1e-6 || t >= 1 - 1e-6) continue;
            if (_distSeg(q, p1, p2) < TOL_DEG && Math.hypot(q[0] - p1[0], q[1] - p1[1]) > TOL_DEG && Math.hypot(q[0] - p2[0], q[1] - p2[1]) > TOL_DEG) ajouts.push([t, q]);
        }
        ajouts.sort((u, v) => u[0] - v[0]).forEach(([, q]) => out.push(q));
    }
    return out;
}

export function limitesFir(firs) {
    const bruts = firs.map((f) => _ferme(f.ring));
    const anneaux = firs.map((f, j) => {
        const r = _insererSommets(bruts[j], bruts.filter((_, k) => k !== j).flat());
        const xs = r.map((q) => q[0]), ys = r.map((q) => q[1]);
        return { nom: f.nom, r, g: _aire(r) > 0 ? 1 : -1, bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    });
    const lignes = [];
    for (const a of anneaux) {
        const n = a.r.length;
        const etat = (i) => {
            const p1 = a.r[i], p2 = a.r[(i + 1) % n];
            const m = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
            const voisins = anneaux.filter((v) => v !== a && [p1, m, p2].every((q) => _surBord(q, v)));
            if (!voisins.length) return a.g;
            return voisins.every((v) => a.nom < v.nom) ? 0 : null;
        };
        const etats = Array.from({ length: n }, (_, i) => etat(i));
        let debut = etats.findIndex((e, i) => e !== etats[(i - 1 + n) % n]);
        if (debut < 0) debut = 0;
        let courante = null;
        for (let j = 0; j < n; j++) {
            const i = (debut + j) % n;
            const e = etats[i];
            if (e === null) { courante = null; continue; }
            const [x1, y1] = a.r[i], [x2, y2] = a.r[(i + 1) % n];
            if (!courante || courante.g !== e) {
                courante = { c: [[y1, x1]], g: e };
                lignes.push(courante);
            }
            courante.c.push([y2, x2]);
        }
    }
    return lignes;
}

export function traitsLimite(pts, cote, { pas = FIR_STYLE.pas, long = FIR_STYLE.long } = {}) {
    const out = [];
    let prochain = pas / 2;
    let parcouru = 0;
    let k = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
        const dx = x2 - x1, dy = y2 - y1;
        const l = Math.hypot(dx, dy);
        if (!l) continue;
        const nx = -dy / l, ny = dx / l;
        while (prochain <= parcouru + l) {
            const t = (prochain - parcouru) / l;
            const x = x1 + dx * t, y = y1 + dy * t;
            const s = cote === 0 ? (k % 2 ? -1 : 1) : cote;
            out.push([x, y, x + nx * long * s, y + ny * long * s]);
            prochain += pas;
            k++;
        }
        parcouru += l;
    }
    return out;
}
