import { texteLimiteDouble } from './rdp-etiquettes.js';

export const _ptLat = (p) => (Array.isArray(p) ? p[0] : p?.lat);
export const _ptLng = (p) => (Array.isArray(p) ? p[1] : p?.lng);
export const _prjX = (lng) => lng * Math.PI / 180;
export const _prjY = (lat) => Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * Math.PI / 360));
const SIV_FLAT_MAX_DEG = 45;
const SIV_FLAT_MIN_RATIO = 0.65;
const _segInclDeg = (dx, dy) => {
    let a = Math.atan2(dy, dx) * 180 / Math.PI;
    if (a > 90) a -= 180; else if (a < -90) a += 180;
    return Math.abs(a);
};
export function _clipSegRect(ax, ay, bx, by, x0, x1, y0, y1) {
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dy = by - ay;
    const p = [-dx, dx, -dy, dy], q = [ax - x0, x1 - ax, ay - y0, y1 - ay];
    for (let i = 0; i < 4; i++) {
        if (p[i] === 0) { if (q[i] < 0) return null; }
        else {
            const r = q[i] / p[i];
            if (p[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
            else { if (r < t0) return null; if (r < t1) t1 = r; }
        }
    }
    return t1 > t0 ? { t0, t1 } : null;
}
export function _tmaLabelText(cls, name, lowerTxt, upperTxt) {
    const l1 = /^[A-G]$/.test(cls || '') ? `[${cls}] ${name}` : String(name || '');
    const k = (s) => String(s || '').replace(/\s*ft\s*(AMSM|AMSL|sol)?\s*$/i, '');
    return { l1, l2: `${k(lowerTxt)} - ${k(upperTxt)}` };
}
// Nom d'une CTR ou d'une TMA comme sur la carte OACI : « CTR SAINT NAZAIRE 2 » → « CTR 2 St NAZAIRE ».
export function _ctrLabelNom(name, type = 'CTR') {
    let s = String(name || '').trim().replace(new RegExp(`^${type}\\s+`, 'i'), '');
    let part = '';
    const m = s.match(/^(.*?)[\s-]+0*(\d+)$/);
    if (m) { s = m[1]; part = m[2]; }
    s = s.replace(/\bSAINTE\b/gi, 'Ste').replace(/\bSAINT\b/gi, 'St');
    return part ? `${type} ${part} ${s}` : `${type} ${s}`;
}
// Limites verticales d'une CTR, plancher d'abord : « SFC - 1500 », « 1500 - 2500 », « SFC - 2000 ASFC », « SFC - FL080 ».
export function _ctrLabelAlt(lowerTxt, upperTxt) {
    const k = (t) => String(t || '').replace(/\s*ft\s*sol\s*$/i, ' ASFC').replace(/\s*ft\s*(AMSL)?\s*$/i, '');
    return `${k(lowerTxt)} - ${k(upperTxt)}`;
}
// Fréquence d'une CTR, suivie d'un astérisque quand le service n'est pas H24 (horaires : voir AIP).
export function _ctrLabelAltDouble(as, lowerTxt, upperTxt) {
    return _ctrLabelAlt(texteLimiteDouble(lowerTxt, as?.lowerLimit2), texteLimiteDouble(upperTxt, as?.upperLimit2));
}
export function _ctrLabelFreq(freq, hor) {
    if (!freq) return null;
    return `(${freq}${hor && hor !== 'H24' ? '*' : ''})`;
}
export function _reechantillonner(pts, pas) {
    if (!Array.isArray(pts) || pts.length < 2) return pts;
    const out = [pts[0]];
    let reste = pas;
    for (let i = 1; i < pts.length; i++) {
        let a = pts[i - 1];
        const b = pts[i];
        let d = Math.hypot(b.x - a.x, b.y - a.y);
        while (d >= reste) {
            const r = reste / d;
            a = { x: a.x + (b.x - a.x) * r, y: a.y + (b.y - a.y) * r };
            out.push(a);
            d -= reste;
            reste = pas;
        }
        reste -= d;
    }
    const fin = pts[pts.length - 1], der = out[out.length - 1];
    if (Math.hypot(fin.x - der.x, fin.y - der.y) > 0.5) out.push(fin);
    return out;
}
export function _sansRetour(pts, normales) {
    const out = [pts[0]];
    let der = pts[0];
    for (let j = 1; j < pts.length; j++) {
        const n = normales[j], p = pts[j];
        if ((p.x - der.x) * n.y - (p.y - der.y) * n.x > 0) der = p;
        out.push(der);
    }
    return out;
}
export function _virageTotalDeg(pts) {
    let total = 0, prec = null;
    for (let j = 1; j < pts.length; j++) {
        const dx = pts[j].x - pts[j - 1].x, dy = pts[j].y - pts[j - 1].y;
        if (Math.hypot(dx, dy) < 0.5) continue;
        const a = Math.atan2(dy, dx) * 180 / Math.PI;
        if (prec != null) total += Math.abs(((a - prec + 540) % 360) - 180);
        prec = a;
    }
    return total;
}
export function _coudeMaxDeg(pts, portee) {
    const caps = [];
    for (let j = 1; j < pts.length; j++) {
        const dx = pts[j].x - pts[j - 1].x, dy = pts[j].y - pts[j - 1].y;
        if (Math.hypot(dx, dy) >= 0.5) caps.push(Math.atan2(dy, dx) * 180 / Math.PI);
    }
    let max = 0;
    for (let j = portee; j < caps.length; j++) max = Math.max(max, Math.abs(((caps[j] - caps[j - portee] + 540) % 360) - 180));
    return max;
}
export function _netTurnDeg(pts) {
    if (!Array.isArray(pts) || pts.length < 3) return 0;
    const n = pts.length;
    const a = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180 / Math.PI;
    const b = Math.atan2(pts[n - 1].y - pts[n - 2].y, pts[n - 1].x - pts[n - 2].x) * 180 / Math.PI;
    let t = b - a;
    while (t > 180) t -= 360;
    while (t < -180) t += 360;
    return t;
}
export const _isArcPts = (pts) => Math.abs(_netTurnDeg(pts)) >= 18;
export function sivLabelEdge(ring, center = null, view = null) {
    return sivLabelEdgeAll(ring, center, view, 1)[0] || null;
}
export function sivLabelEdgeAll(ring, center = null, view = null, max = 4) {
    if (!Array.isArray(ring) || ring.length < 3) return [];
    const clat = center == null ? null : _ptLat(center);
    const clng = center == null ? null : _ptLng(center);
    const rect = view && typeof view === 'object' && view.rx > 0 && view.ry > 0 ? view : null;
    const circR = typeof view === 'number' && view > 0 ? view
        : rect ? Math.hypot(rect.rx, rect.ry) : 0;
    const near = clat != null && clng != null && circR > 0
        ? { x: _prjX(clng), y: _prjY(clat) } : null;
    const tiers = { global: [], circ: [], rect: [] };
    for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const alat = _ptLat(a), alng = _ptLng(a), blat = _ptLat(b), blng = _ptLng(b);
        if (alat == null || blat == null || alng == null || blng == null) continue;
        const ax = _prjX(alng), ay = _prjY(alat);
        const bx2 = _prjX(blng), by2 = _prjY(blat);
        const d2 = (bx2 - ax) ** 2 + (by2 - ay) ** 2;
        if (d2 <= 0) continue;
        const flat = _segInclDeg(bx2 - ax, by2 - ay) <= SIV_FLAT_MAX_DEG;
        const seg = { alat, alng, blat, blng, flat };
        tiers.global.push({ ...seg, r2: d2, mt: 0.5 });
        if (near) {
            if (Math.hypot((ax + bx2) / 2 - near.x, (ay + by2) / 2 - near.y) <= circR) {
                tiers.circ.push({ ...seg, r2: d2, mt: 0.5 });
            }
            if (rect) {
                const cl = _clipSegRect(ax, ay, bx2, by2,
                    near.x - rect.rx, near.x + rect.rx, near.y - rect.ry, near.y + rect.ry);
                if (cl && cl.t1 > cl.t0 + 1e-9) {
                    tiers.rect.push({ ...seg, r2: d2 * (cl.t1 - cl.t0) ** 2, mt: (cl.t0 + cl.t1) / 2 });
                }
            }
        }
    }
    for (const k of Object.keys(tiers)) tiers[k].sort((x, y) => y.r2 - x.r2);
    const R2 = SIV_FLAT_MIN_RATIO * SIV_FLAT_MIN_RATIO;
    const withHead = (tier) => {
        if (!tier.length) return [];
        const flat = tier.filter(c => c.flat);
        const head = (flat[0] && flat[0].r2 >= R2 * tier[0].r2) ? flat[0] : tier[0];
        return [head, ...tier.filter(c => c !== head)];
    };
    const out = [];
    for (const tier of [withHead(tiers.rect), withHead(tiers.circ), withHead(tiers.global)]) {
        for (const c of tier) {
            if (out.length >= max) break;
            if (!out.some(o => o.alat === c.alat && o.alng === c.alng && o.blat === c.blat && o.blng === c.blng)) out.push(c);
        }
    }
    if (!out.length || !tiers.global.length) return [];
    let cx = 0, cy = 0;
    for (const p of ring) {
        if (_ptLat(p) == null || _ptLng(p) == null) continue;
        cx += _ptLng(p); cy += _ptLat(p);
    }
    const n = ring.length || 1;
    return out.map(seg => ({
        ...seg,
        mlat: seg.alat + seg.mt * (seg.blat - seg.alat),
        mlng: seg.alng + seg.mt * (seg.blng - seg.alng),
        clat: cy / n, clng: cx / n,
    }));
}
export function sivLabelScreen(pa, pb, pc) {
    if (!pa || !pb || !pc) return { angle: 0, side: 1 };
    let ex = pb.x - pa.x, ey = pb.y - pa.y;
    let angle = Math.atan2(ey, ex) * 180 / Math.PI;
    if (angle > 90 || angle < -90) { ex = -ex; ey = -ey; angle += angle > 0 ? -180 : 180; }
    const cross = ex * (pc.y - pa.y) - ey * (pc.x - pa.x);
    return { angle, side: cross > 0 ? 1 : -1 };
}
// Quadrilatère écran (4 points {x,y}) et anneau écran (points {x,y}) : se coupent, ou l'un contient l'autre.
function _segCoupe(a, b, c, d) {
    const o = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}
function _dansEcran(p, pts) {
    let dedans = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const a = pts[i], b = pts[j];
        if (((a.y > p.y) !== (b.y > p.y)) && (p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x)) dedans = !dedans;
    }
    return dedans;
}
export function _quadSurAnneau(q, anneau) {
    if (q.some((p) => _dansEcran(p, anneau))) return true;
    if (anneau.some((p) => _dansEcran(p, q))) return true;
    for (let i = 0; i < anneau.length; i++) {
        const a = anneau[i], b = anneau[(i + 1) % anneau.length];
        for (let k = 0; k < 4; k++) if (_segCoupe(a, b, q[k], q[(k + 1) % 4])) return true;
    }
    return false;
}
const _rectAnneaux = new WeakMap();
function _rectAnneau(ring) {
    let r = _rectAnneaux.get(ring);
    if (!r) {
        r = [Infinity, -Infinity, Infinity, -Infinity];
        for (const p of ring) {
            if (p[0] < r[0]) r[0] = p[0];
            if (p[0] > r[1]) r[1] = p[0];
            if (p[1] < r[2]) r[2] = p[1];
            if (p[1] > r[3]) r[3] = p[1];
        }
        _rectAnneaux.set(ring, r);
    }
    return r;
}
export function _pointInRing(lat, lng, ring) {
    const r = _rectAnneau(ring);
    if (lat < r[0] || lat > r[1] || lng < r[2] || lng > r[3]) return false;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const lati = ring[i][0], loni = ring[i][1];
        const latj = ring[j][0], lonj = ring[j][1];
        if (((lati > lat) !== (latj > lat)) &&
            (lng < (lonj - loni) * (lat - lati) / (latj - lati) + loni)) {
            inside = !inside;
        }
    }
    return inside;
}
