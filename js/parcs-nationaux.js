import { sampleElevationsTerrarium } from './terrain-tiles.js';
import { altitudeMiniFt } from './agglomerations.js';

// Cœurs des parcs nationaux : survol motorisé interdit à moins de 1 000 m du sol, sauf autorisation du directeur
// du parc (décrets de chaque parc ; contours INPN, scripts/fetch-parcs-nationaux.mjs).
// La traversée est échantillonnée tous les PAS_M ; l'altitude minimale part du point le plus haut du relief
// sous la portion traversée.
export const PAS_M = 250;
// 200 points au plus : un point tous les 250 m jusqu'à 50 km de traversée (60 avant l'audit du 06/12/2026, soit
// 15 km seulement, au-delà une crête entre deux points pouvait échapper).
export const MAX_ECHANTILLONS = 200;
const FT_PAR_M = 3.28084;
const URL_DATA = 'data/parcs-nationaux.json';

let _data = null;
export function loadParcs(fetchFn = (u) => fetch(u, { signal: AbortSignal.timeout(12000) })) {
    _data ??= fetchFn(URL_DATA)
        .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
        .then(d => d.items || [])
        .catch(err => { _data = null; throw err; });
    return _data;
}

export { altitudeMiniFt };

// Pair-impair sur les anneaux d'un polygone (extérieur + trous) ; anneaux en [lat, lon].
function _dansPolygone(lat, lon, anneaux) {
    let dedans = false;
    for (const r of anneaux) {
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
            const [yi, xi] = r[i], [yj, xj] = r[j];
            if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) dedans = !dedans;
        }
    }
    return dedans;
}
export function dansParc(lat, lon, parc) {
    const [s, w, n, e] = parc.bbox;
    if (lat < s || lat > n || lon < w || lon > e) return false;
    return parc.polygones.some(p => _dansPolygone(lat, lon, p));
}

// Portions de la branche a→b à l'intérieur de chaque cœur, dans l'ordre de survol.
export function traverseesBranche(a, b, parcs) {
    const kx = 111320 * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180), ky = 110574;
    const len = Math.hypot((b.lon - a.lon) * kx, (b.lat - a.lat) * ky);
    const n = Math.max(1, Math.ceil(len / PAS_M));
    const cands = parcs.filter(p => {
        const [s, w, nn, e] = p.bbox;
        return !(Math.max(a.lat, b.lat) < s || Math.min(a.lat, b.lat) > nn || Math.max(a.lon, b.lon) < w || Math.min(a.lon, b.lon) > e);
    });
    const out = [];
    for (const parc of cands) {
        let cur = null;
        for (let i = 0; i <= n; i++) {
            const t = i / n;
            const lat = a.lat + (b.lat - a.lat) * t, lon = a.lon + (b.lon - a.lon) * t;
            if (dansParc(lat, lon, parc)) {
                if (!cur) out.push(cur = { parc, idx: [] });
                cur.idx.push(i);
            } else cur = null;
        }
    }
    return out.sort((x, y) => x.idx[0] - y.idx[0]).map(({ parc, idx }) => {
        const pas = Math.max(1, Math.ceil(idx.length / MAX_ECHANTILLONS));
        const pick = idx.filter((_, k) => k % pas === 0 || k === idx.length - 1);
        const pt = (i) => ({ lat: a.lat + (b.lat - a.lat) * i / n, lon: a.lon + (b.lon - a.lon) * i / n });
        return {
            id: parc.id, nom: parc.nom, url: parc.url, source: parc.source, hauteurM: parc.hauteurM,
            debutM: Math.round(len * idx[0] / n), finM: Math.round(len * idx[idx.length - 1] / n),
            points: pick.map(pt),
        };
    });
}

export async function evaluerParcs(legs, { load = loadParcs, elevations = sampleElevationsTerrarium } = {}) {
    if (!legs.length) return { legs: [], conflits: [] };
    const parcs = await load();
    const out = [];
    for (let i = 0; i < legs.length; i++) {
        const l = legs[i];
        const traversees = traverseesBranche(l.from, l.to, parcs);
        if (traversees.length) {
            let elev = null;
            try { elev = await elevations(traversees.flatMap(t => t.points)); } catch { elev = null; }
            let k = 0;
            for (const t of traversees) {
                const vals = elev ? elev.slice(k, k + t.points.length).filter(Number.isFinite) : [];
                k += t.points.length;
                t.solFt = vals.length ? Math.round(Math.max(0, ...vals) * FT_PAR_M) : null;
                t.altMiniFt = t.solFt != null ? altitudeMiniFt(t.solFt, t.hauteurM) : null;
                t.conflit = t.altMiniFt != null && Number.isFinite(l.altFt) && l.altFt < t.altMiniFt;
            }
        }
        out.push({ idx: i, from: l.from, to: l.to, altFt: l.altFt, traversees });
    }
    const conflits = out.flatMap(l => l.traversees.filter(t => t.conflit).map(t => ({ ...t, legIdx: l.idx })));
    return { legs: out, conflits };
}

let _memo = { key: null, promise: null };
export function evaluerParcsMemo(legs, opts = {}) {
    const key = JSON.stringify(legs.map(l => [l.from.lat, l.from.lon, l.to.lat, l.to.lon, l.altFt]));
    if (_memo.key !== key) {
        const promise = evaluerParcs(legs, opts);
        _memo = { key, promise };
        promise.catch(() => { if (_memo.promise === promise) _memo = { key: null, promise: null }; });
    }
    return _memo.promise;
}
