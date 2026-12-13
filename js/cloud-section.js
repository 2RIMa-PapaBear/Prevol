import { fetchOpenMeteo } from './core.js';

const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const MODEL = 'meteofrance_arome_france';
const LEVELS_HPA = [1000, 975, 950, 925, 900, 850, 800, 700, 600];
const WIND_LEVELS_HPA = [1000, 925, 850];
const MAX_SAMPLES = 16;
const KMH_TO_KT = 1 / 1.852;

const FT_PER_M = 3.28084;
const _cache = new Map();
const TTL_MS = 60 * 60 * 1000;
export function sampleProfilePoints(points, maxPoints = MAX_SAMPLES) {
    if (!Array.isArray(points) || points.length < 2) return null;
    const cap = Math.max(2, Math.floor(maxPoints) || MAX_SAMPLES);
    const n = points.length;
    if (n <= cap) return Array.from({ length: n }, (_, i) => i);
    const idx = [];
    for (let k = 0; k < cap; k++) {
        idx.push(Math.round(k * (n - 1) / (cap - 1)));
    }
    return [...new Set(idx)];
}
export function coverOpacity(coverPct) {
    const c = Number(coverPct);
    if (!Number.isFinite(c) || c < 10) return 0;
    return Math.round((0.10 + (Math.min(100, c) - 10) / 90 * 0.62) * 1000) / 1000;
}
export function coverOkta(coverPct) {
    const c = Number(coverPct);
    if (!Number.isFinite(c)) return 0;
    return Math.max(0, Math.min(8, Math.round(c / 12.5)));
}
export function coverClass(coverPct) {
    const okta = coverOkta(coverPct);
    if (okta < 1) return null;
    if (okta <= 2) return 'FEW';
    if (okta <= 4) return 'SCT';
    if (okta <= 7) return 'BKN';
    return 'OVC';
}
export function chartCeilingFt(terrainMaxFt, cruiseFt, cloudTopFt) {
    const base = Math.max(Number(terrainMaxFt) || 0, Number(cruiseFt) || 0) * 1.2 + 100;
    const byClouds = Math.min(2 * (Number(cruiseFt) || 0),
        (Number(cloudTopFt) || 0) * 1.2 + 100);
    return Math.max(base, byClouds);
}
function _interpSeq(lv, altFt, vals) {
    if (altFt <= lv[0].altFt) return vals[0];
    if (altFt >= lv[lv.length - 1].altFt) return vals[vals.length - 1];
    for (let k = 0; k < lv.length - 1; k++) {
        if (altFt >= lv[k].altFt && altFt <= lv[k + 1].altFt) {
            const f = (altFt - lv[k].altFt) / (lv[k + 1].altFt - lv[k].altFt);
            return vals[k] + (vals[k + 1] - vals[k]) * f;
        }
    }
    return vals[vals.length - 1];
}
export function interpLevelValue(levels, altFt, key) {
    const lv = (Array.isArray(levels) ? levels : [])
        .filter(l => Number.isFinite(l[key]) && Number.isFinite(l.altFt));
    if (!lv.length) return null;
    return _interpSeq(lv, altFt, lv.map(l => l[key]));
}
export function windAtAltitude(levels, altFt) {
    const lv = (Array.isArray(levels) ? levels : [])
        .filter(l => Number.isFinite(l.windKt) && Number.isFinite(l.windDir) && Number.isFinite(l.altFt));
    if (!lv.length) return null;
    const us = lv.map(l => -l.windKt * Math.sin(l.windDir * Math.PI / 180));
    const vs = lv.map(l => -l.windKt * Math.cos(l.windDir * Math.PI / 180));
    const u = _interpSeq(lv, altFt, us);
    const v = _interpSeq(lv, altFt, vs);
    return {
        kt: Math.round(Math.hypot(u, v)),
        dirFrom: (Math.round(Math.atan2(-u, -v) * 180 / Math.PI) + 360) % 360,
    };
}
// Mesuré contre 23 045 METAR (36 terrains, 23/10-06/11/2026) : à 37,5 %, 24 % des plafonds de 3 000 ft ou moins
// étaient ratés et la base sortait trop haute (+222 ft) ; à 12,5 %, 10 % de ratés et -193 ft, pour 28 % de fausses
// alertes par ciel clair au lieu de 12 %. Même seuil que le dessin des nuages (SEUIL_MASSE_PCT).
export const SEUIL_BASE_PCT = 12.5;
export function cloudBaseFt(levels, minCoverPct = SEUIL_BASE_PCT) {
    if (!Array.isArray(levels)) return null;
    for (const l of levels) {
        if (Number.isFinite(l.altFt) && Number.isFinite(l.cover) && l.cover >= minCoverPct) return l.altFt;
    }
    return null;
}
export function texteBaseNuage(ft) {
    return String(Math.round(ft / 100) * 100).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
export function cloudBaseColor(baseFt) {
    if (!Number.isFinite(baseFt)) return null;
    if (baseFt < 1500) return '#dc2626';
    if (baseFt < 3000) return '#ea580c';
    if (baseFt < 5000) return '#ca8a04';
    return '#16a34a';
}
export function cloudTopFt(section, minCoverPct = 15) {
    if (!section?.samples) return 0;
    let top = 0;
    for (const s of section.samples) {
        for (const lv of s.levels || []) {
            if (lv.cover >= minCoverPct && lv.altFt > top) top = lv.altFt;
        }
    }
    return top;
}
// Heure de passage hors de la prévision AROME (au-delà d'environ 48 h) : pas de colonne plutôt que la dernière
// heure disponible présentée comme celle du vol (audit du 06/12/2026).
export const ECART_HEURE_MAX_MS = 90 * 60 * 1000;
export function _parseLocation(d, targetMs, groundFt) {
    const h = d?.hourly;
    if (!h || !Array.isArray(h.time) || h.time.length === 0) return null;
    let i = 0, best = Infinity;
    for (let k = 0; k < h.time.length; k++) {
        const t = Date.parse(String(h.time[k]) + (String(h.time[k]).endsWith('Z') ? '' : 'Z'));
        if (!Number.isFinite(t)) continue;
        const dd = Math.abs(t - targetMs);
        if (dd < best) { best = dd; i = k; }
    }
    if (best > ECART_HEURE_MAX_MS) return null;

    const levels = [];
    for (const p of LEVELS_HPA) {
        const cover = h[`cloud_cover_${p}hPa`]?.[i];
        const zM = h[`geopotential_height_${p}hPa`]?.[i];
        if (typeof cover !== 'number' || typeof zM !== 'number') continue;
        const altFt = Math.round(zM * FT_PER_M);
        if (altFt < groundFt - 50) continue;
        const lv = { hPa: p, altFt, cover: Math.round(Math.max(0, Math.min(100, cover))) };
        if (WIND_LEVELS_HPA.includes(p)) {
            const tC = h[`temperature_${p}hPa`]?.[i];
            const wS = h[`wind_speed_${p}hPa`]?.[i];
            const wD = h[`wind_direction_${p}hPa`]?.[i];
            if (typeof tC === 'number') lv.tempC = Math.round(tC * 10) / 10;
            if (typeof wS === 'number' && typeof wD === 'number') {
                lv.windKt = Math.round(wS * KMH_TO_KT);
                lv.windDir = Math.round(wD);
            }
        }
        levels.push(lv);
    }
    levels.sort((a, b) => a.altFt - b.altFt);
    if (!levels.length) return null;
    const num = (k) => { const v = h[k]?.[i]; return typeof v === 'number' ? v : null; };
    return {
        levels,
        meta: { cape: num('cape'), weatherCode: num('weather_code'), showersMm: num('showers'), highCover: num('cloud_cover_high') },
    };
}
// Masse dessinée à partir d'un okta : même seuil pour le dessin et pour les pastilles.
export const SEUIL_MASSE_PCT = 12.5;
// Estimation de la famille de nuage : AROME via Open-Meteo ne donne ni genre, ni base, ni sommet.
// Seuils de départ à ajuster sur des cas réels. L'absence de « CB possible » ne prouve pas l'absence de CB.
export const COUVERT_MIN_PCT = 31.25;
export const CAPE_DEVELOPPEMENT_JKG = 200;
export const CAPE_CB_JKG = 1000;
export const AVERSES_MIN_MM = 0.1;
export const NIVEAUX_CONTIGUS_MIN = 3;
export const CODES_ORAGE = [95, 96, 97, 99];
export function familleColonne(sample) {
    const lv = (sample?.levels || []).filter(l => Number.isFinite(l.altFt)).sort((a, b) => a.altFt - b.altFt);
    const cape = Number.isFinite(sample?.cape) ? sample.cape : 0;
    const instable = cape >= CAPE_DEVELOPPEMENT_JKG || (sample?.showersMm ?? 0) >= AVERSES_MIN_MM;
    // L'épaisseur seule ne suffit pas : 3 niveaux bas ne font que 2 000 ft environ, y compris en air stable.
    const familles = new Map(lv.map(l => [l.hPa, instable ? 'developpement' : 'couche']));
    let run = 0, plusLongue = 0;
    for (const l of lv) {
        run = l.cover >= COUVERT_MIN_PCT ? run + 1 : 0;
        plusLongue = Math.max(plusLongue, run);
    }
    const orage = CODES_ORAGE.includes(sample?.weatherCode);
    return { familles, cb: orage || (cape >= CAPE_CB_JKG && plusLongue >= NIVEAUX_CONTIGUS_MIN) };
}
// Tronçons contigus de la route où un CB est possible, avec sa base et le plus haut niveau connu du modèle.
export function groupesCb(samples) {
    const groupes = [];
    let g = null;
    for (const s of samples || []) {
        if (!familleColonne(s).cb) { g = null; continue; }
        const lv = (s.levels || []).filter(l => Number.isFinite(l.altFt)).sort((a, b) => a.altFt - b.altFt);
        const base = cloudBaseFt(lv, COUVERT_MIN_PCT) ?? lv[0]?.altFt ?? 0;
        const sommet = lv.length ? lv[lv.length - 1].altFt : 0;
        if (!g) { g = { f0: s.frac, f1: s.frac, baseFt: base, sommetFt: sommet }; groupes.push(g); continue; }
        g.f1 = s.frac;
        g.baseFt = Math.min(g.baseFt, base);
        g.sommetFt = Math.max(g.sommetFt, sommet);
    }
    return groupes.map(x => ({ ...x, frac: (x.f0 + x.f1) / 2 }));
}
export function nuagesHautsPresents(samples) {
    return (samples || []).some(s => Number.isFinite(s.highCover) && s.highCover >= SEUIL_MASSE_PCT);
}
export function aleaStable(s) {
    const v = Math.sin(s * 12.9898) * 43758.5453;
    return v - Math.floor(v);
}
// Répartit les nuages d'un niveau sur la largeur : la part occupée suit la couverture (FEW et SCT espacés,
// BKN troué, OVC continu). Positions stables pour une même largeur, mais illustratives : le modèle donne un
// pourcentage, pas l'emplacement de chaque nuage.
export function repartitionNuages(couvertureA, largeurPx, graine, largeurMin = 22, largeurMax = 40) {
    const out = [];
    let px = aleaStable(graine) * 12, k = 0;
    while (px < largeurPx) {
        const c = couvertureA(px / largeurPx);
        if (!(c >= SEUIL_MASSE_PCT / 100)) { px += 6; continue; }
        k++;
        const w = (largeurMin + aleaStable(graine + k) * (largeurMax - largeurMin)) * (c > 0.85 ? 1.3 : 1);
        out.push({ x: px, w, cover: c, k });
        const ecart = c >= 0.88 ? -w * 0.3 : w * (1 - c) / c * (0.75 + 0.5 * aleaStable(graine + k * 3));
        px += Math.max(6, w + ecart);
    }
    return out;
}
// Colonnes prêtes à dessiner : pour chaque niveau, couverture, altitude, épaisseur et famille estimée.
export function indexerNuages(samples) {
    return (samples || []).map(s => {
        const { familles } = familleColonne(s);
        const lv = (s.levels || []).filter(l => Number.isFinite(l.altFt)).sort((a, b) => a.altFt - b.altFt);
        const parHpa = new Map();
        lv.forEach((l, i) => {
            const bas = lv[i - 1], haut = lv[i + 1];
            const demiHautFt = haut ? (haut.altFt - l.altFt) / 2 : (bas ? (l.altFt - bas.altFt) / 2 : 500);
            const demiBasFt = bas ? (l.altFt - bas.altFt) / 2 : demiHautFt;
            parHpa.set(l.hPa, { cover: l.cover, altFt: l.altFt, demiBasFt, demiHautFt, famille: familles.get(l.hPa) });
        });
        return { frac: s.frac, parHpa };
    });
}
export function niveauA(index, hPa, frac) {
    if (!index?.length) return null;
    let i = 0;
    while (i < index.length - 2 && index[i + 1].frac <= frac) i++;
    const a = index[i], b = index[Math.min(i + 1, index.length - 1)];
    const A = a.parHpa.get(hPa), B = b.parHpa.get(hPa);
    if (!A && !B) return null;
    const u = b.frac > a.frac ? Math.max(0, Math.min(1, (frac - a.frac) / (b.frac - a.frac))) : 0;
    const mix = (k) => { const x = (A ?? B)[k], y = (B ?? A)[k]; return x + (y - x) * u; };
    return {
        cover: (A?.cover ?? 0) + ((B?.cover ?? 0) - (A?.cover ?? 0)) * u,
        altFt: mix('altFt'), demiBasFt: mix('demiBasFt'), demiHautFt: mix('demiHautFt'),
        famille: (u < 0.5 ? (A ?? B) : (B ?? A)).famille,
    };
}
export async function fetchCloudSection(profilePoints, opts = {}) {
    const idxs = sampleProfilePoints(profilePoints);
    if (!idxs) return null;

    const totalMs = (Number.isFinite(opts.totalMinutes) && opts.totalMinutes > 0)
        ? opts.totalMinutes * 60000 : 0;

    const out = new Array(idxs.length).fill(null);
    const todo = new Map();
    idxs.forEach((pi, k) => {
        const p = profilePoints[pi];
        if (p?.lat == null || p?.lon == null) return;
        const tMs = (Number.isFinite(opts.departMs) ? opts.departMs : Date.now()) + Math.round(p.frac * totalMs);
        const key = `${p.lat.toFixed(1)},${p.lon.toFixed(1)}@${Math.floor(tMs / 3600000)}`;
        const cached = _cache.get(key);
        if (cached && Date.now() - cached.ts < TTL_MS) { out[k] = cached.parsed; return; }
        const t = todo.get(key);
        if (t) t.pos.push(k);
        else todo.set(key, { key, lat: p.lat, lon: p.lon, pos: [k], targetMs: tMs, groundFt: p.elevFt ?? 0 });
    });
    if (todo.size === 0) {
        return out.every(l => l) ? _sectionOf(idxs, profilePoints, out) : null;
    }

    try {
        const vars = LEVELS_HPA.flatMap(p => [`cloud_cover_${p}hPa`, `geopotential_height_${p}hPa`])
            .concat(WIND_LEVELS_HPA.flatMap(p => [`temperature_${p}hPa`, `wind_speed_${p}hPa`, `wind_direction_${p}hPa`]))
            .concat(['cape', 'weather_code', 'showers', 'cloud_cover_high'])
            .join(',');
        const list = [...todo.values()];
        const url = `${ENDPOINT}?latitude=${list.map(t => t.lat).join(',')}` +
            `&longitude=${list.map(t => t.lon).join(',')}` +
            `&hourly=${vars}&forecast_days=2&timezone=UTC&models=${MODEL}`;

        let data;
        try { data = await fetchOpenMeteo(url); } catch { return null; }
        const arr = Array.isArray(data) ? data : (data ? [data] : null);
        if (!arr) return null;

        list.forEach((t, i) => {
            const parsed = _parseLocation(arr[i], t.targetMs, t.groundFt);
            if (!parsed) return;
            _cache.set(t.key, { parsed, ts: Date.now() });
            for (const k of t.pos) out[k] = parsed;
        });
        if (out.every(l => !l)) return null;
        return _sectionOf(idxs, profilePoints, out);
    } catch (e) {
        console.warn('Cloud section fetch failed:', e.message);
        return null;
    }
}
function _sectionOf(idxs, points, parsedArr) {
    const samples = [];
    idxs.forEach((pi, k) => {
        const parsed = parsedArr[k];
        if (!parsed) return;
        const p = points[pi];
        samples.push({ frac: p.frac, lat: p.lat, lon: p.lon, levels: parsed.levels, ...parsed.meta });
    });
    return samples.length ? { samples } : null;
}
export function _clearCache() { _cache.clear(); }
