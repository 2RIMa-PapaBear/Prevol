import { loadObstacles } from './radio-points.js';

// Survol d'obstacles (SERA.5005 f) 2)) : hors agglomération, pas moins de 150 m (500 ft) au-dessus de l'obstacle
// le plus élevé dans un rayon de 150 m. Recherche à RAYON_M de la trace pour couvrir l'écart de navigation VFR,
// hors EXCLUSION_AD_M autour des aérodromes de la route (décollage / atterrissage), comme pour les agglomérations.
export const MARGE_OBSTACLE_FT = 500;
export const MARGE_OBSTACLE_AGGLO_FT = 1000;
export const RAYON_M = 600;
export const EXCLUSION_AD_M = 3704;
export const GROUPE_M = 1500;
export const CAT_EOLIENNE = 0;

export function altitudeMiniObstacleFt(topFt, margeFt = MARGE_OBSTACLE_FT) {
    return Math.ceil((topFt + margeFt) / 100) * 100;
}

export function projector(lat0, lon0) {
    const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110574;
    return {
        xy: (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky],
        ll: (x, y) => ({ lat: lat0 + y / ky, lon: lon0 + x / kx }),
    };
}

// Distance (m) d'un point au segment a→b et abscisse (m) de sa projection sur le segment
export function distSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    return { d: Math.hypot(px - (ax + t * dx), py - (ay + t * dy)), s: t * Math.sqrt(l2) };
}

// Obstacles à moins de `rayon` du segment a→b, triés le long de la branche
export function obstaclesPresSegment(a, b, obstacles, { rayon = RAYON_M, exclusions = [] } = {}) {
    const proj = projector((a.lat + b.lat) / 2, (a.lon + b.lon) / 2);
    const [ax, ay] = proj.xy(a.lat, a.lon), [bx, by] = proj.xy(b.lat, b.lon);
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const dLat = (rayon + 50) / 110574, dLon = (rayon + 50) / (111320 * Math.cos((a.lat + b.lat) / 2 * Math.PI / 180));
    const s = Math.min(a.lat, b.lat) - dLat, n = Math.max(a.lat, b.lat) + dLat;
    const w = Math.min(a.lon, b.lon) - dLon, e = Math.max(a.lon, b.lon) + dLon;
    const excl = exclusions.map(p => proj.xy(p.lat, p.lon));
    const out = [];
    for (const o of obstacles) {
        if (!Number.isFinite(o.elevFt) || o.lat < s || o.lat > n || o.lon < w || o.lon > e) continue;
        const [px, py] = proj.xy(o.lat, o.lon);
        const { d, s: abs } = distSegment(px, py, ax, ay, bx, by);
        if (d > rayon) continue;
        // L'exemption porte sur le point de la trace en face de l'obstacle, proche du terrain
        const tx = ax + (bx - ax) * abs / len, ty = ay + (by - ay) * abs / len;
        if (excl.some(([ex, ey]) => Math.hypot(tx - ex, ty - ey) < EXCLUSION_AD_M)) continue;
        out.push({ o, distM: Math.round(d), absM: Math.round(abs) });
    }
    return out.sort((x, y) => x.absM - y.absM);
}

// Regroupe les obstacles proches (chaînage à GROUPE_M) : un parc éolien devient une seule ligne
export function grouperObstacles(hits, distM = GROUPE_M) {
    if (!hits.length) return [];
    const lat0 = hits[0].o.lat, proj = projector(lat0, hits[0].o.lon);
    const xy = hits.map(h => proj.xy(h.o.lat, h.o.lon));
    const parent = hits.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < hits.length; i++) {
        for (let j = i + 1; j < hits.length; j++) {
            const eol = hits[i].o.cat === CAT_EOLIENNE && hits[j].o.cat === CAT_EOLIENNE;
            if (eol && Math.hypot(xy[i][0] - xy[j][0], xy[i][1] - xy[j][1]) <= distM) parent[find(i)] = find(j);
        }
    }
    const groups = new Map();
    hits.forEach((h, i) => {
        const r = find(i);
        if (!groups.has(r)) groups.set(r, []);
        groups.get(r).push(h);
    });
    return [...groups.values()].map(membres => {
        const haut = membres.reduce((m, h) => (h.o.elevFt > m.o.elevFt ? h : m));
        const eolien = membres.every(h => h.o.cat === CAT_EOLIENNE);
        const lats = membres.map(h => h.o.lat), lons = membres.map(h => h.o.lon);
        return {
            id: `${haut.o.lat.toFixed(5)},${haut.o.lon.toFixed(5)}`,
            eolien, nombre: membres.length,
            type: eolien ? 'Éolienne' : (haut.o.type || 'Obstacle'),
            topFt: haut.o.elevFt, hFt: haut.o.hFt, balise: membres.some(h => h.o.lgt),
            lat: haut.o.lat, lon: haut.o.lon,
            distM: Math.min(...membres.map(h => h.distM)),
            absM: Math.min(...membres.map(h => h.absM)),
            bbox: [Math.min(...lats), Math.min(...lons), Math.max(...lats), Math.max(...lons)],
            points: membres.map(h => ({ lat: h.o.lat, lon: h.o.lon })),
        };
    }).sort((x, y) => x.absM - y.absM);
}

export async function chargerObstacles() {
    const d = await loadObstacles();
    if (!d?.obstacles?.length) throw new Error('base d’obstacles indisponible');
    // Copie gardée d'un cycle expiré (réseau absent) : le contrôle la signale (audit du 06/12/2026).
    const liste = d.obstacles.slice();
    liste.perimee = d.stale === true;
    return liste;
}

// legs : [{ from, to, altFt, margeFt }] — renvoie par branche les groupes d'obstacles et leur altitude mini (sommet + marge, 500 ft par défaut)
export async function evaluerObstacles(legs, { exclusions = [], load = chargerObstacles } = {}) {
    if (!legs.length) return { legs: [], conflits: [] };
    const obstacles = await load();
    const out = legs.map((l, idx) => {
        const groupes = grouperObstacles(obstaclesPresSegment(l.from, l.to, obstacles, { exclusions }));
        for (const g of groupes) {
            g.altMiniFt = altitudeMiniObstacleFt(g.topFt, l.margeFt);
            g.conflit = Number.isFinite(l.altFt) && l.altFt < g.altMiniFt;
        }
        return { idx, from: l.from, to: l.to, altFt: l.altFt, margeFt: l.margeFt ?? MARGE_OBSTACLE_FT, groupes };
    });
    const conflits = out.flatMap(l => l.groupes.filter(g => g.conflit).map(g => ({ ...g, legIdx: l.idx, leg: l })));
    return { legs: out, conflits, basePerimee: obstacles.perimee === true };
}

let _memo = { key: null, promise: null };
export function evaluerObstaclesMemo(legs, opts = {}) {
    const key = JSON.stringify([legs.map(l => [l.from.lat, l.from.lon, l.to.lat, l.to.lon, l.altFt, l.margeFt]), opts.exclusions]);
    if (_memo.key !== key) {
        const promise = evaluerObstacles(legs, opts);
        _memo = { key, promise };
        promise.catch(() => { if (_memo.promise === promise) _memo = { key: null, promise: null }; });
    }
    return _memo.promise;
}

export function _resetObstaclesMemo() { _memo = { key: null, promise: null }; }
