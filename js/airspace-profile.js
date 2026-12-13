import { distanceNm } from './geo.js';

const FT_PER_M = 3.28084;
const ADMIN_NAME_RE = /\bFIR\b|\bUIR\b|\bLTA\b/;
// Pas de VFR au-dessus du FL195 (SERA.5005) : une zone de plancher plus haut ne concerne aucun vol de l'appli.
export const MAX_BASE_FT = 19500;
export const ALT_TOLERANCE_FT = 1000;
// Zones R, D et P toujours montrées dès que la route les traverse, quelle que soit l'altitude :
// activation et NOTAM restent à vérifier (consigne pilote 20/09).
const RDP_NAME_RE = /^(?:LF-)?[RDP][\s-]?\d/i;
export function isRdpZone(name) {
    return RDP_NAME_RE.test(String(name || '').trim());
}
const MIN_SPAN_FRAC = 0.012;
// Seuil aussi borné en distance : 1,2 % d'une nav de 200 NM faisait 2,4 NM, et le coin d'une CTR coupé sur
// 2 NM disparaissait de la liste. Au plus 0,5 NM (audit du 06/12/2026).
export const MIN_SPAN_NM = 0.5;
export function seuilTraversee(totalNm) {
    return totalNm > 0 ? Math.min(MIN_SPAN_FRAC, MIN_SPAN_NM / totalNm) : MIN_SPAN_FRAC;
}
const MERGE_TOL_FRAC = 0.02;
export function limitToFt(lim) {
    if (!lim || !Number.isFinite(lim.value)) return null;
    if (lim.unit === 6) return lim.value * 100;
    if (lim.unit === 0) return Math.round(lim.value * FT_PER_M);
    return Math.round(lim.value);
}
export function routeBbox(points, marginDeg = 0.4) {
    let minLat = Infinity, minLon = Infinity, maxLat = -Infinity, maxLon = -Infinity;
    for (const p of points) {
        if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
        minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
        minLon = Math.min(minLon, p.lon); maxLon = Math.max(maxLon, p.lon);
    }
    if (!Number.isFinite(minLat)) return null;
    return [minLat - marginDeg, minLon - marginDeg, maxLat + marginDeg, maxLon + marginDeg];
}

function _pointInRing(lat, lon, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const lati = ring[i][1], loni = ring[i][0];
        const latj = ring[j][1], lonj = ring[j][0];
        if (((lati > lat) !== (latj > lat)) &&
            (lon < (lonj - loni) * (lat - lati) / (latj - lati) + loni)) {
            inside = !inside;
        }
    }
    return inside;
}
// Axes de voltige du SIA : anneau d'aire nulle (2 points distincts). Le ray-casting n'y voit jamais rien :
// ils se lisent comme un segment, avec une marge latérale d'1 NM.
const AXE_MARGE_NM = 1;
function _distSegmentNm(lat, lon, a, b) {
    const k = Math.cos(lat * Math.PI / 180);
    const ax = (a[0] - lon) * k, ay = a[1] - lat, bx = (b[0] - lon) * k, by = b[1] - lat;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    return Math.hypot(ax + t * dx, ay + t * dy) * 60;
}
function _dansAnneau(lat, lon, ring) {
    const distincts = [];
    for (const p of ring) if (!distincts.some(q => q[0] === p[0] && q[1] === p[1])) distincts.push(p);
    if (distincts.length === 2) return _distSegmentNm(lat, lon, distincts[0], distincts[1]) <= AXE_MARGE_NM;
    return _pointInRing(lat, lon, ring);
}
export function pointInAirspace(lat, lon, geometry, radiusKm = 5) {
    if (!geometry) return false;
    const type = geometry.type;
    // GeoJSON : premier anneau = contour extérieur, les suivants = trous.
    const dansPoly = (poly) => !!poly?.length && _dansAnneau(lat, lon, poly[0])
        && !poly.slice(1).some(trou => _pointInRing(lat, lon, trou));
    if (type === 'Polygon') return dansPoly(geometry.coordinates);
    if (type === 'MultiPolygon') return geometry.coordinates.some(dansPoly);
    if (type === 'Point') {
        const [clon, clat] = geometry.coordinates;
        return distanceNm(lat, lon, clat, clon) * 1.852 <= radiusKm;
    }
    return false;
}
export function crossedRanges(points, geometry, radiusKm, minSpan = MIN_SPAN_FRAC) {
    const runs = [];
    let start = null;
    for (const p of points) {
        if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
        const inside = pointInAirspace(p.lat, p.lon, geometry, radiusKm);
        if (inside && start == null) start = p.frac;
        if (!inside && start != null) {
            runs.push([start, p.frac]);
            start = null;
        }
    }
    if (start != null) runs.push([start, points[points.length - 1].frac]);
    return runs.filter(r => r[1] - r[0] >= minSpan);
}
const DENSIFY_NM = 0.25;
const _nmBetween = (a, b) => distanceNm(a.lat, a.lon, b.lat, b.lon);
export function densifyRoutePoints(points, stepNm = DENSIFY_NM) {
    const ok = (points || []).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Number.isFinite(p.frac));
    if (ok.length < 2) return ok;
    const out = [];
    for (let i = 0; i < ok.length - 1; i++) {
        const a = ok[i], b = ok[i + 1];
        const n = Math.max(1, Math.ceil(_nmBetween(a, b) / stepNm));
        for (let k = 0; k < n; k++) {
            const t = k / n;
            out.push({ frac: a.frac + (b.frac - a.frac) * t, lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t });
        }
    }
    out.push(ok[ok.length - 1]);
    return out;
}
const CLIMB_FT_PER_NM = 300;
export function plannedAltitudeAt(frac, { totalNm, cruiseFt, depElevFt = 0, arrElevFt = 0 }) {
    const x = frac * totalNm;
    const climb = depElevFt + x * CLIMB_FT_PER_NM;
    const desc = arrElevFt + (totalNm - x) * CLIMB_FT_PER_NM;
    return Math.min(cruiseFt, climb, desc);
}
const OPENAIP_CLASS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
function _icaoClass(as) {
    if (typeof as.icaoClass === 'number') return OPENAIP_CLASS[as.icaoClass] || '';
    const c = String(as.icaoClass || as.cl || '').toUpperCase();
    return /^[A-G]$/.test(c) ? c : '';
}
export function serviceDisplayName(as) {
    const f = Array.isArray(as.frequencies) ? as.frequencies.find(x => x && x.value) : null;
    const raw = (f?.name || as.name || as.designator || '?').toString().trim();
    return raw.replace(/\s+information$/i, ' INFO').toUpperCase();
}
export function serviceFreq(as) {
    const f = Array.isArray(as.frequencies) ? as.frequencies.find(x => x && x.value) : null;
    return f ? String(f.value) : null;
}
export function horLabel(hor, isFr = true, horTxt = null) {
    const h = String(hor || '').trim().toUpperCase();
    if (!h) return '';
    const txtRaw = String(horTxt || '').trim();
    const L = {
        'H24':   { fr: 'H24 — jour et nuit', en: 'H24 — day & night' },
        'HJ':    { fr: 'HJ — jour (lever→coucher du soleil)', en: 'HJ — day (sunrise→sunset)' },
        'HN':    { fr: 'HN — nuit (coucher→lever du soleil)', en: 'HN — night (sunset→sunrise)' },
        'HO':    { fr: 'HO — sur demande', en: 'HO — on request' },
        'HX':    { fr: 'HX — horaires variables', en: 'HX — variable hours' },
        'NOTAM': { fr: 'Activation par NOTAM', en: 'Activation by NOTAM' },
    };
    if (!L[h] && txtRaw) return txtRaw;
    return L[h] ? L[h][isFr ? 'fr' : 'en'] : h;
}
function _mergeRanges(ranges) {
    const sorted = ranges.map(r => [...r]).sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const r of sorted) {
        const last = out[out.length - 1];
        if (last && r[0] - last[1] < MERGE_TOL_FRAC) last[1] = Math.max(last[1], r[1]);
        else out.push([...r]);
    }
    return out;
}
export function espaceRetenuCoupe(as) {
    if (ADMIN_NAME_RE.test(String(as.name || as.designator || '').toUpperCase())) return false;
    if (!as._sia && (as.type === 10 || as.type === 11 || as.type === 27)) return false;
    if (String(as.name || as.designator || '').toUpperCase().includes('CTA') && !/^[A-D]$/.test(_icaoClass(as))) return false;
    return true;
}
export function profilPlanifie(points, cruise) {
    let totalNm = 0;
    for (let i = 1; i < points.length; i++) {
        if (Number.isFinite(points[i].lat) && Number.isFinite(points[i - 1].lat)) totalNm += _nmBetween(points[i - 1], points[i]);
    }
    const prof = cruise != null ? {
        totalNm, cruiseFt: cruise,
        depElevFt: Number.isFinite(points[0].elevFt) ? points[0].elevFt : 0,
        arrElevFt: Number.isFinite(points[points.length - 1].elevFt) ? points[points.length - 1].elevFt : 0,
    } : null;
    return { totalNm, prof };
}
export function plagesAuNiveauPlanifie(ranges, dense, prof, up) {
    return ranges.filter(([fa, fb]) => {
        let minAlt = Infinity;
        for (const p of dense) {
            if (p.frac < fa || p.frac > fb) continue;
            minAlt = Math.min(minAlt, plannedAltitudeAt(p.frac, prof));
        }
        if (!Number.isFinite(minAlt)) minAlt = plannedAltitudeAt((fa + fb) / 2, prof);
        return up >= minAlt - ALT_TOLERANCE_FT;
    });
}
export function preparerNiveauCroisiere(points, cruiseFt) {
    const cruise = Number.isFinite(cruiseFt) && cruiseFt > 0 ? cruiseFt : null;
    if (cruise == null || !Array.isArray(points) || points.length < 2) return null;
    const elevs = points.map(p => p.elevFt).filter(Number.isFinite);
    return {
        cruise,
        elevMin: elevs.length ? Math.min(...elevs) : 0,
        elevMax: elevs.length ? Math.max(...elevs) : 0,
        dense: densifyRoutePoints(points),
        prof: profilPlanifie(points, cruise).prof,
    };
}
export function espaceAuNiveauDeCroisiere(as, points, cruiseFt, prepare = undefined) {
    const pre = prepare === undefined ? preparerNiveauCroisiere(points, cruiseFt) : prepare;
    if (!pre) return true;
    if (isRdpZone(as.name || as.designator)) return true;
    const asfc = (lim) => !!(lim && lim.ref === 'ASFC');
    const loLim = as.lowerLimit ?? as.lower, upLim = as.upperLimit ?? as.upper;
    const lo = (limitToFt(loLim) ?? 0) + (asfc(loLim) ? pre.elevMin : 0);
    const upRaw = limitToFt(upLim);
    const up = upRaw == null ? null : upRaw + (asfc(upLim) ? pre.elevMax : 0);
    if (lo > pre.cruise + ALT_TOLERANCE_FT) return false;
    if (up == null) return true;
    const ranges = crossedRanges(pre.dense, as.geometry, (as.radius && Number.isFinite(as.radius.value)) ? as.radius.value : 5, 0);
    return !ranges.length || plagesAuNiveauPlanifie(ranges, pre.dense, pre.prof, up).length > 0;
}
export function computeRouteAirspaces(points, items, opts) {
    if (!Array.isArray(points) || points.length < 2 || !Array.isArray(items)) return null;
    const cruise = Number.isFinite(opts?.cruiseAltFt) && opts.cruiseAltFt > 0 ? opts.cruiseAltFt : null;
    // Limites « ASFC » (au-dessus du sol) converties avec le relief de la route : plancher sur le sol le
    // plus bas, plafond sur le plus haut, ce qui élargit toujours la zone (M13, audit 27/09).
    const _elevs = points.map(p => p.elevFt).filter(Number.isFinite);
    const elevMin = _elevs.length ? Math.min(..._elevs) : 0;
    const elevMax = _elevs.length ? Math.max(..._elevs) : 0;
    const _asfc = (lim) => !!(lim && lim.ref === 'ASFC');
    const dense = densifyRoutePoints(points);
    const { totalNm, prof } = profilPlanifie(points, cruise);

    const byKey = new Map();
    for (const as of items) {
        if (!espaceRetenuCoupe(as)) continue;
        const rdp = isRdpZone(as.name || as.designator);
        const loLim = as.lowerLimit ?? as.lower, upLim = as.upperLimit ?? as.upper;
        const lo = (limitToFt(loLim) ?? 0) + (_asfc(loLim) ? elevMin : 0);
        const upRaw = limitToFt(upLim);
        const up = upRaw == null ? null : upRaw + (_asfc(upLim) ? elevMax : 0);
        if (up == null || up <= 0) continue;
        if (lo > MAX_BASE_FT && !rdp) continue;
        if (up <= lo) continue;
        if (cruise != null && !rdp && lo > cruise + ALT_TOLERANCE_FT) continue;

        const allRanges = crossedRanges(dense.length >= 2 ? dense : points, as.geometry,
            (as.radius && Number.isFinite(as.radius.value)) ? as.radius.value : 5, rdp ? 0 : seuilTraversee(totalNm));
        const ranges = (cruise == null || rdp) ? allRanges : plagesAuNiveauPlanifie(allRanges, dense, prof, up);
        if (!ranges.length) continue;

        const name = serviceDisplayName(as);
        const freq = serviceFreq(as);
        const zone = String(as.name || as.designator || '').trim();
        const key = String(name || '').replace(/\s+/g, ' ').trim().toUpperCase();
        let g = byKey.get(key);
        if (!g) { g = { name, freq: null, lo: Infinity, up: -Infinity, ranges: [], segs: [] }; byKey.set(key, g); }
        if (freq && !g.freq) g.freq = freq;
        g.lo = Math.min(g.lo, lo);
        g.up = Math.max(g.up, up);
        g.ranges.push(...ranges);
        for (const [fa, fb] of ranges) {
            g.segs.push({ fa, fb, lo, up, cls: _icaoClass(as) || null, zone, freq, act: as.activity || null, hor: as.hor || null, horTxt: as.horTxt || null });
        }
    }
    const groups = [...byKey.values()].map(g => {
        const byZone = new Map();
        for (const s of g.segs) {
            const zk = String(s.zone || '').replace(/\s+/g, ' ').trim().toUpperCase();
            const list = byZone.get(zk) || [];
            const overl = list.find(m => s.fa <= m.fb + MERGE_TOL_FRAC && s.fb >= m.fa - MERGE_TOL_FRAC);
            if (overl) {
                overl.fa = Math.min(overl.fa, s.fa);
                overl.fb = Math.max(overl.fb, s.fb);
                overl.lo = Math.min(overl.lo, s.lo);
                overl.up = Math.max(overl.up, s.up);
                overl.cls ??= s.cls;
                overl.act ??= s.act;
                overl.hor ??= s.hor;
                overl.horTxt ??= s.horTxt;
                overl.freq ??= s.freq;
            } else {
                list.push({ fa: s.fa, fb: s.fb, lo: s.lo, up: s.up, cls: s.cls, zone: s.zone, freq: s.freq, act: s.act, hor: s.hor, horTxt: s.horTxt });
                byZone.set(zk, list);
            }
        }
        const ranges = _mergeRanges(g.ranges);
        return {
            name: g.name, freq: g.freq, lo: g.lo, up: g.up,
            span: Math.max(...ranges.map(r => r[1] - r[0])),
            ranges,
            segs: [...byZone.values()].flat().sort((a, b) => a.fa - b.fa),
        };
    });
    if (!groups.length) return null;
    groups.sort((a, b) => b.span - a.span);
    return groups;
}
