import { sampleElevationsTerrarium } from './terrain-tiles.js';
import { obstaclesPresSegment, altitudeMiniObstacleFt, MARGE_OBSTACLE_AGGLO_FT } from './obstacles-route.js';

// Survol des agglomérations (arrêté du 10/10/1957 modifié) : la hauteur minimale dépend de la largeur moyenne
// de l'agglomération — < 1 200 m : 500 m (1 000 m multi/turbine) ; 1 200-3 600 m : 1 000 m ; > 3 600 m : 1 500 m.
// S'y ajoute SERA.5005 f) 1) : 300 m (1 000 ft) au-dessus de l'obstacle le plus élevé dans un rayon de 600 m.
export const SEUIL_MOYENNE_M = 1200;
export const SEUIL_GRANDE_M = 3600;
export const RAYON_M = 600;
export const PAS_M = 100;
// Sol d'une agglomération : un point de relief tous les 500 m de survol, 40 au plus (audit du 06/12/2026 :
// 5 points ne suffisaient pas pour une grande ville survolée sur 10 km).
export const PAS_SOL_M = 500;
export const SOL_POINTS_MAX = 40;
export const EXCLUSION_AD_M = 3704;
const FT_PAR_M = 3.28084;
const CELL_DIR = 'data/agglomerations';

export function classeAgglo(largeurM) {
    if (largeurM > SEUIL_GRANDE_M) return 'grande';
    if (largeurM >= SEUIL_MOYENNE_M) return 'moyenne';
    return 'petite';
}

export function hauteurMiniM(largeurM, multi = false) {
    const c = classeAgglo(largeurM);
    if (c === 'grande') return 1500;
    if (c === 'moyenne') return 1000;
    return multi ? 1000 : 500;
}

export function altitudeMiniFt(solFt, hauteurM) {
    return Math.ceil((solFt + hauteurM * FT_PAR_M) / 100) * 100;
}

export function decodeAnneau(enc) {
    const pts = [];
    let lon = 0, lat = 0;
    for (let i = 0; i + 1 < enc.length; i += 2) {
        lon += enc[i]; lat += enc[i + 1];
        pts.push([lat / 1e4, lon / 1e4]);
    }
    return pts;
}

export function expandItem(it) {
    const [id, nom, largeurM, km2, bb, anneaux] = it;
    return { id, nom, largeurM, km2, bbox: bb, rings: anneaux.map(decodeAnneau) };
}

export function cellKeysForBbox(s, w, n, e) {
    const keys = [];
    for (let lat = Math.floor(s); lat <= Math.floor(n); lat++) {
        for (let lon = Math.floor(w); lon <= Math.floor(e); lon++) keys.push(`${lat}_${lon}`);
    }
    return keys;
}

let _index = null;
const _cells = new Map();
async function _loadIndex(fetchFn) {
    _index ??= fetchFn(`${CELL_DIR}/index.json`)
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null)
        .then(d => { if (!d) _index = null; return d; });
    return _index;
}
function _loadCell(k, fetchFn) {
    if (!_cells.has(k)) {
        _cells.set(k, fetchFn(`${CELL_DIR}/${k}.json`)
            .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
            .then(d => d.items.map(expandItem))
            .catch(err => { _cells.delete(k); throw err; }));
    }
    return _cells.get(k);
}

export async function loadAgglomerations([s, w, n, e], fetchFn = (u) => fetch(u, { signal: AbortSignal.timeout(12000) })) {
    const index = await _loadIndex(fetchFn);
    if (!index) throw new Error('index des agglomérations indisponible');
    const keys = cellKeysForBbox(s, w, n, e).filter(k => index.cells?.[k]);
    const lists = await Promise.all(keys.map(k => _loadCell(k, fetchFn)));
    const byId = new Map();
    for (const list of lists) for (const a of list) if (!byId.has(a.id)) byId.set(a.id, a);
    return [...byId.values()];
}

function _projector(lat0, lon0) {
    const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110574;
    return {
        xy: (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky],
        ll: (x, y) => ({ lat: lat0 + y / ky, lon: lon0 + x / kx }),
    };
}

function _distSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function _touche(px, py, rings, rayon) {
    let inside = false;
    for (const r of rings) {
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
            const [ax, ay] = r[i], [bx, by] = r[j];
            if ((ay > py) !== (by > py) && px < (bx - ax) * (py - ay) / (by - ay) + ax) inside = !inside;
            if (_distSegment(px, py, ax, ay, bx, by) <= rayon) return true;
        }
    }
    return inside;
}

// Agglomérations survolées par la branche a→b (à moins de RAYON_M de la trace, échantillonnée tous les PAS_M),
// hors des EXCLUSION_AD_M autour des aérodromes de la route. Triées dans l'ordre de survol.
export function survolsBranche(a, b, aggloms, { exclusions = [], multi = false } = {}) {
    const proj = _projector((a.lat + b.lat) / 2, (a.lon + b.lon) / 2);
    const [ax, ay] = proj.xy(a.lat, a.lon), [bx, by] = proj.xy(b.lat, b.lon);
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.ceil(len / PAS_M));
    const marge = RAYON_M + 1;
    const minX = Math.min(ax, bx) - marge, maxX = Math.max(ax, bx) + marge;
    const minY = Math.min(ay, by) - marge, maxY = Math.max(ay, by) + marge;
    const cands = [];
    for (const ag of aggloms) {
        const [s, w, nn, e] = ag.bbox;
        const [x0, y0] = proj.xy(s, w), [x1, y1] = proj.xy(nn, e);
        if (x1 < minX || x0 > maxX || y1 < minY || y0 > maxY) continue;
        cands.push({ ag, x0: x0 - marge, y0: y0 - marge, x1: x1 + marge, y1: y1 + marge, rings: null });
    }
    if (!cands.length) return [];
    const excl = exclusions.map(p => proj.xy(p.lat, p.lon));
    const hits = new Map();
    for (let i = 0; i <= n; i++) {
        const t = i / n;
        const px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
        if (excl.some(([ex, ey]) => Math.hypot(px - ex, py - ey) < EXCLUSION_AD_M)) continue;
        for (const c of cands) {
            if (px < c.x0 || px > c.x1 || py < c.y0 || py > c.y1) continue;
            c.rings ??= c.ag.rings.map(r => r.map(([lat, lon]) => proj.xy(lat, lon)));
            if (!_touche(px, py, c.rings, RAYON_M)) continue;
            let h = hits.get(c.ag.id);
            if (!h) hits.set(c.ag.id, h = { ag: c.ag, first: i, idx: [] });
            h.idx.push(i);
        }
    }
    return [...hits.values()].sort((x, y) => x.first - y.first).map(({ ag, idx }) => {
        const nb = Math.min(SOL_POINTS_MAX, Math.max(5, Math.ceil(idx.length * PAS_M / PAS_SOL_M) + 1));
        const pick = idx.length <= nb ? idx : Array.from({ length: nb }, (_, k) => idx[Math.round(k * (idx.length - 1) / (nb - 1))]);
        const pt = (i) => proj.ll(ax + (bx - ax) * i / n, ay + (by - ay) * i / n);
        return {
            id: ag.id, nom: ag.nom, largeurM: ag.largeurM, km2: ag.km2, bbox: ag.bbox, rings: ag.rings,
            classe: classeAgglo(ag.largeurM),
            hauteurM: hauteurMiniM(ag.largeurM, multi),
            debutM: Math.round(len * idx[0] / n),
            finM: Math.round(len * idx[idx.length - 1] / n),
            centre: pt(idx[Math.floor(idx.length / 2)]),
            debut: pt(idx[0]), fin: pt(idx[idx.length - 1]),
            points: pick.map(pt),
        };
    });
}

export function routeLegsOf(plan) {
    if (!plan) return [];
    if (Array.isArray(plan.legs) && plan.legs.length) {
        return plan.legs.map(l => ({ from: l.from, to: l.to, altFt: l.cruiseAltFt ?? plan.cruiseAltFt }));
    }
    if (plan.from && plan.to) return [{ from: plan.from, to: plan.to, altFt: plan.cruiseAltFt }];
    return [];
}

// Évaluation complète : chargement des cellules, survols par branche, sol (max des points survolés),
// obstacle le plus élevé à moins de RAYON_M de la portion survolée, altitude minimale et conflit avec l'altitude
// prévue de la branche. Relief indisponible : seule la contrainte d'obstacle est retenue (borne basse).
export async function evaluerSurvols(legs, { multi = false, exclusions = [], load = loadAgglomerations, elevations = sampleElevationsTerrarium, obstacles = null } = {}) {
    if (!legs.length) return { legs: [], conflits: [] };
    let s = 90, w = 180, n = -90, e = -180;
    for (const l of legs) for (const p of [l.from, l.to]) {
        s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lon); e = Math.max(e, p.lon);
    }
    const aggloms = await load([s - 0.05, w - 0.05, n + 0.05, e + 0.05]);
    let obs = null;
    if (obstacles) { try { obs = await obstacles(); } catch { obs = null; } }
    const out = [];
    for (let i = 0; i < legs.length; i++) {
        const l = legs[i];
        const survols = survolsBranche(l.from, l.to, aggloms, { exclusions, multi });
        if (survols.length) {
            let elev = null;
            try { elev = await elevations(survols.flatMap(sv => sv.points)); } catch { elev = null; }
            let k = 0;
            for (const sv of survols) {
                const vals = elev ? elev.slice(k, k + sv.points.length).filter(Number.isFinite) : [];
                k += sv.points.length;
                sv.solFt = vals.length ? Math.round(Math.max(0, ...vals) * FT_PAR_M) : null;
                sv.margeNuitSolFt = (l.margeFt ?? 0) > sv.hauteurM * FT_PAR_M ? l.margeFt : null;
                const altSol = sv.solFt == null ? null : sv.margeNuitSolFt ? altitudeMiniObstacleFt(sv.solFt, sv.margeNuitSolFt) : altitudeMiniFt(sv.solFt, sv.hauteurM);
                const proches = obs ? obstaclesPresSegment(sv.debut, sv.fin, obs, { rayon: RAYON_M }) : [];
                const haut = proches.reduce((m, h) => (!m || h.o.elevFt > m.o.elevFt ? h : m), null);
                sv.obstacleMax = haut ? { topFt: haut.o.elevFt, hFt: haut.o.hFt, type: haut.o.type, lat: haut.o.lat, lon: haut.o.lon } : null;
                sv.margeObstacleFt = Math.max(MARGE_OBSTACLE_AGGLO_FT, l.margeFt ?? 0);
                const altObs = haut ? altitudeMiniObstacleFt(haut.o.elevFt, sv.margeObstacleFt) : null;
                const cands = [altSol, altObs].filter(v => v != null);
                sv.altMiniFt = cands.length ? Math.max(...cands) : null;
                sv.motif = altObs != null && (altSol == null || altObs > altSol) ? 'obstacle' : 'sol';
                sv.conflit = sv.altMiniFt != null && Number.isFinite(l.altFt) && l.altFt < sv.altMiniFt;
            }
        }
        out.push({ idx: i, from: l.from, to: l.to, altFt: l.altFt, margeFt: l.margeFt, survols });
    }
    const conflits = out.flatMap(l => l.survols.filter(sv => sv.conflit).map(sv => ({ ...sv, legIdx: l.idx, leg: l })));
    return { legs: out, conflits };
}

let _memo = { key: null, promise: null };
export function evaluerSurvolsMemo(legs, opts = {}) {
    const key = JSON.stringify([legs.map(l => [l.from.lat, l.from.lon, l.to.lat, l.to.lon, l.altFt, l.margeFt]), !!opts.multi, opts.exclusions]);
    if (_memo.key !== key) {
        const promise = evaluerSurvols(legs, opts);
        _memo = { key, promise };
        promise.catch(() => { if (_memo.promise === promise) _memo = { key: null, promise: null }; });
    }
    return _memo.promise;
}

export function _resetAgglomerationsCache() {
    _index = null; _cells.clear(); _memo = { key: null, promise: null };
}
