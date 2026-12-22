import { state, I18N, fetchAvecRelais, memoGet, escapeHtml, bboxAwc } from './core.js';
import { getAirportByICAO, getAirportsInBbox } from './terrains.js';
import { parseWindGroupToKt, CAT_COLORS, parseMetarQnhOat } from './core.js';
import { getSiaAirfield } from './sia-data.js';
import { evaluateLandingFromRaw, fetchTafWithFallback } from './takeoff-performance.js';
import { airspaceContextFor, metarCategorie, metarVisiCeilingHund, tafVisiCeilingAt, evaluateVfrMinima } from './vfr-minima.js';
import { distanceNm, _distToSegmentNm } from './geo.js';
import { minutesJusquAtterrissage } from './route-outils.js';
import { AGE_THRESHOLDS, metarObsTimeMs, metarAgeMin, ageLevel, fmtAge } from './data-age.js';

const R_NM = 3440.065;
const _toRad = d => d * Math.PI / 180;
function _angDist(lat1, lon1, lat2, lon2) { return distanceNm(lat1, lon1, lat2, lon2) / R_NM; }

// Au-delà de 25 NM, le METAR d'une autre station ne dit plus rien du terrain : candidat écarté.
export const METAR_EMPRUNT_MAX_NM = 25;
export function _attachMetars(candidates, metarByCode, pool) {
    const emitters = pool.filter(s => s.code && metarByCode[s.code]);
    return candidates.map(c => {
        if (c.code && metarByCode[c.code]) {
            return { ...c, raw: metarByCode[c.code], metarFrom: null, metarDistNm: null };
        }
        let best = null;
        for (const s of emitters) {
            const d = distanceNm(c.lat, c.lon, s.lat, s.lon);
            if (!best || d < best.d) best = { s, d };
        }
        if (!best || best.d > METAR_EMPRUNT_MAX_NM) return null;
        return {
            ...c,
            raw: metarByCode[best.s.code],
            metarFrom: best.s.code,
            metarDistNm: Math.round(best.d),
        };
    }).filter(Boolean);
}
export const _parseMetarQnhOat = parseMetarQnhOat;
export function metarAncien(raw, nowMs = Date.now()) {
    const age = metarAgeMin(metarObsTimeMs(raw, nowMs), nowMs);
    return age == null || age >= AGE_THRESHOLDS.metar.agingMin;
}
export function ageMetarHtml(obsMs, nowMs = Date.now()) {
    const age = metarAgeMin(obsMs, nowMs);
    return `<span class="alt-age ${ageLevel(age) ?? 'old'}" data-obs="${obsMs ?? ''}">METAR ${fmtAge(age)}</span>`;
}
export function categorieAffichee(r, isFr = true, nowMs = Date.now()) {
    if (metarAncien(r.raw, nowMs)) {
        return { cat: 'NONE', libelle: isFr ? 'ANCIEN' : 'OLD', titre: isFr ? 'METAR trop ancien : VMC non vérifiables' : 'METAR too old: VMC cannot be checked' };
    }
    const cat = r.cat.cat;
    if (cat === 'NONE') return { cat, libelle: 'INCPL', titre: isFr ? 'METAR incomplet : VMC non vérifiables' : 'Incomplete METAR: VMC cannot be checked' };
    return { cat, libelle: cat === 'MARGINAL' && isFr ? 'LIMITE' : cat, titre: '' };
}
export function plafondAffiche(raw, illimite = '∞', unite = 'ft') {
    const vc = metarVisiCeilingHund(raw);
    if (!vc || vc.ceilUnknown) return '—';
    return vc.ceilHund >= 999 ? illimite : `${vc.ceilHund * 100}${unite}`;
}
export function degagementPdf(r, isFr = true, nowMs = Date.now()) {
    const { cat, libelle } = categorieAffichee(r, isFr, nowMs);
    return {
        cat: cat === 'NONE' ? libelle : cat,
        ceilStr: plafondAffiche(r.raw, I18N[isFr ? 'fr' : 'en'].lblWidgetUnlimited, ' ft'),
    };
}
// Heure d'arrivée estimée du plan de nav affiché : départ prévu + durée jusqu'à l'atterrissage ; null sans plan.
async function _etaPlanMs() {
    try {
        const plan = state._lastNavPlan?.plan;
        if (!plan) return null;
        const { heureReferenceVol } = await import('./notam-hazards.js');
        const min = minutesJusquAtterrissage(plan);
        return Number.isFinite(min) ? heureReferenceVol(Date.now(), state.lastParsed, state.manualTargetHour, state.planDepartHour) + min * 60000 : null;
    } catch { return null; }
}
// TAF propre de chaque dégagement, lu à l'heure d'arrivée estimée (+ 30 min) : le METAR actuel ne dit pas
// le temps qu'il fera au moment du déroutement (audit du 06/12/2026).
async function _attachTafEta(rows, ctxByCode) {
    const etaMs = await _etaPlanMs();
    if (!Number.isFinite(etaMs)) return;
    let analyserTAF;
    try { ({ analyserTAF } = await import('./engine.js')); } catch { return; }
    await Promise.all(rows.map(async (row) => {
        try {
            const t = row.code ? await fetchTafWithFallback(row.code) : null;
            if (!t?.raw || t.from) return;
            const vc = tafVisiCeilingAt(analyserTAF(t.raw), etaMs + 30 * 60000);
            if (!vc) return;
            const v = evaluateVfrMinima({ controlled: !!ctxByCode[row.code]?.controlled, visiM: vc.visiM, ceilingFt: vc.ceilingFt });
            row.tafEta = { level: v.level, key: v.key, whenMs: etaMs + 30 * 60000 };
        } catch {  }
    }));
}
function _attachLandingPerf(rows) {
    return rows.map(row => {
        const { qnh, oat } = _parseMetarQnhOat(row.raw);
        if (!row.code || qnh == null || oat == null) return { ...row, ldg: null };
        const elevationFt = getSiaAirfield(row.code)?.elevFt
            ?? getAirportByICAO(row.code)?.elevation ?? null;
        return { ...row, ldg: evaluateLandingFromRaw(row.code, { raw: row.raw, qnh, oat, elevationFt }) };
    });
}
export function _diversionScore(r, destPt, afInfo = null) {
    const catPenalty = { VMC: 0, MARGINAL: 3, IMC: 12 }[r.cat?.cat] ?? 8;
    // Un dégagement doit d'abord être atterrissable par l'avion actif (NCO.OP.105) : atterrissage impossible
    // = score infini, le terrain reste listé mais n'est jamais proposé.
    const ldgPenalty = { ok: 0, caution: 1, limitative: 8, danger: Infinity }[r.ldg?.level] ?? 0;
    const distNm = distanceNm(destPt.lat, destPt.lon, r.lat, r.lon);
    const af = afInfo !== null ? afInfo : getSiaAirfield(r.code);
    const h24 = /H24/i.test(String(af?.horAtsCode || af?.horAts || ''));
    const prive = !!af?.prive;
    const horsSia = !af;
    return {
        score: catPenalty + ldgPenalty + distNm * 0.15 + (h24 ? 0 : 2) + (prive ? 6 : 0) + (horsSia ? 10 : 0),
        distNm: Math.round(distNm), h24, prive, horsSia,
        ldg: r.ldg?.level ?? null,
    };
}
// Jamais proposé : un terrain IMC, ou un terrain où l'atterrissage est impossible pour l'avion actif (NCO.OP.105).
export function recommendedAlternate(rows, destPt, afInfoOf = null, nowMs = Date.now()) {
    let best = null;
    for (const r of rows || []) {
        if (metarAncien(r?.raw, nowMs)) continue;
        if (r?.cat?.cat === 'IMC') continue;
        if (r?.cat?.cat === 'NONE') continue; // METAR incomplet : VMC non vérifiables
        // Jamais recommandé sur le METAR d'une autre station, ni sous les minima du TAF à l'heure d'arrivée
        // estimée (audit du 06/12/2026) : le terrain reste dans la liste, avec son « * » ou sa mention TAF.
        if (r?.metarFrom) continue;
        if (r?.tafEta?.level === 'danger') continue;
        const s = _diversionScore(r, destPt, afInfoOf ? afInfoOf(r.code) : null);
        if (!Number.isFinite(s.score)) continue;
        if (!best || s.score < best.score) best = { code: r.code, score: s.score };
    }
    return best?.code ?? null;
}
function _corridorAirports(minLat, minLon, maxLat, maxLon) {
    return getAirportsInBbox(minLat, minLon, maxLat, maxLon)
        .map(a => ({ code: _validIcao(a.icao), name: a.name || '', lat: a.lat, lon: a.lon }))
        .filter(a => a.code && Number.isFinite(a.lat) && Number.isFinite(a.lon));
}
export function _pickEvenSpread(rows, maxRows, routeLen, anchorRadiusNm = 25) {
    const anchors = Array.from({ length: maxRows }, (_, i) => (i + 0.5) * (routeLen || 1) / maxRows);
    const pairs = [];
    rows.forEach((r, ri) => {
        anchors.forEach((a, ai) => {
            const cost = Math.hypot(r.offsetNm, r.atdNm - a);
            if (cost <= anchorRadiusNm) pairs.push({ ai, ri, cost });
        });
    });
    pairs.sort((x, y) => x.cost - y.cost);
    const usedRow = new Set(), usedAnchor = new Set(), picks = [];
    for (const p of pairs) {
        if (usedAnchor.has(p.ai) || usedRow.has(p.ri)) continue;
        usedAnchor.add(p.ai); usedRow.add(p.ri);
        picks.push(rows[p.ri]);
        if (picks.length >= maxRows) break;
    }
    picks.sort((a, b) => a.atdNm - b.atdNm);
    return picks;
}
export async function getEnRouteAlternates(routePts, maxOffsetNm = 25, maxRows = 8) {
    if (!Array.isArray(routePts) || routePts.length < 2) return null;
    try {
        const lats = routePts.map(p => p.lat), lons = routePts.map(p => p.lon);
        const latMargin = maxOffsetNm / 60;
        const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
        const lonMargin = latMargin / Math.max(0.2, Math.cos(_toRad(midLat)));
        const bbox = [
            Math.min(...lats) - latMargin, Math.min(...lons) - lonMargin,
            Math.max(...lats) + latMargin, Math.max(...lons) + lonMargin,
        ].map(v => v.toFixed(3)).join(',');
        const routeIcaos = new Set(routePts.map(p => String(p.icao || '').toUpperCase()).filter(Boolean));
        const candidates = [];

        const localItems = _corridorAirports(
            Math.min(...lats) - latMargin, Math.min(...lons) - lonMargin,
            Math.max(...lats) + latMargin, Math.max(...lons) + lonMargin);
        if (localItems.length) {
            candidates.push(...localItems);
        } else {
            const stationsUrl = `https://aviationweather.gov/api/data/stationinfo?bbox=${bbox}&format=json`;
            const stations = await fetchAvecRelais(stationsUrl, 'json', 3600);
            if (!Array.isArray(stations)) return null;
            for (const s of stations) {
                if (s.lat == null || s.lon == null) continue;
                candidates.push({ code: _validIcao(s.icaoId || s.id), name: s.site || s.name || '', lat: s.lat, lon: s.lon });
            }
        }
        const segLens = [];
        let routeLen = 0;
        for (let i = 0; i < routePts.length - 1; i++) {
            const L = _angDist(routePts[i].lat, routePts[i].lon, routePts[i + 1].lat, routePts[i + 1].lon) * R_NM;
            segLens.push(L);
            routeLen += L;
        }
        const kept = [];
        for (const c of candidates) {
            if (c.code && routeIcaos.has(c.code)) continue;
            if (routePts.some(p => distanceNm(c.lat, c.lon, p.lat, p.lon) < 1.5)) continue;
            let best = null, bestPos = 0;
            let cumul = 0;
            for (let i = 0; i < routePts.length - 1; i++) {
                const d = _distToSegmentNm(c, routePts[i], routePts[i + 1]);
                if (!best || d.nm < best.nm) { best = d; bestPos = cumul + d.atdNm; }
                cumul += segLens[i];
            }
            if (best.nm <= maxOffsetNm) {
                kept.push({ ...c, offsetNm: Math.round(best.nm), side: best.side, atdNm: bestPos });
            }
        }
        if (!kept.length) return null;
        const picked = _pickEvenSpread(kept, maxRows, routeLen, maxOffsetNm);
        if (!picked.length) return null;
        const poolMargin = latMargin + 25 / 60;
        const poolBbox = [
            Math.min(...lats) - poolMargin, Math.min(...lons) - lonMargin - 25 / 60 / Math.max(0.2, Math.cos(_toRad(midLat))),
            Math.max(...lats) + poolMargin, Math.max(...lons) + lonMargin + 25 / 60 / Math.max(0.2, Math.cos(_toRad(midLat))),
        ].map(v => v.toFixed(3)).join(',');
        const poolUrl = `https://aviationweather.gov/api/data/stationinfo?bbox=${poolBbox}&format=json`;
        const stations = await fetchAvecRelais(poolUrl, 'json', 3600);
        if (!Array.isArray(stations)) return null;
        const pool = stations
            .map(s => ({ code: _validIcao(s.icaoId || s.id), name: s.site || s.name || '', lat: s.lat, lon: s.lon }))
            .filter(s => s.code && s.lat != null && s.lon != null);

        const metarIds = [...new Set([...picked.map(c => c.code).filter(Boolean), ...pool.map(s => s.code)])].slice(0, 60);
        const metarUrl = `https://aviationweather.gov/api/data/metar?ids=${metarIds.join(',')}&format=json`;
        const metars = await fetchAvecRelais(metarUrl, 'json');
        if (!Array.isArray(metars)) return null;
        const metarByCode = {};
        metars.forEach(m => {
            const code = _validIcao(m.icaoId || m.stationId);
            if (code) metarByCode[code] = m.rawOb || m.rawMetar || m.rawText || '';
        });
        const ctxByCode = {};
        await Promise.all(picked.map(async c => {
            if (!c.code || c.lat == null) return;
            try { ctxByCode[c.code] = await airspaceContextFor(c.code, c.lat, c.lon); } catch {  }
        }));

        const rows = _attachMetars(picked, metarByCode, pool)
            .map(s => {
                const cat = _categoryFromMetar(s.raw, ctxByCode[s.code] ?? null);
                if (!cat) return null;
                return { ...s, cat, raw: s.raw };
            })
            .filter(Boolean);
        if (!rows.length) return null;
        return _attachLandingPerf(rows);
    } catch (e) {
        console.warn('En-route alternates load failed:', e);
        return null;
    }
}

export const DEGAGEMENT_RAYON_NM = 40;
export function _nearDestination(candidates, destPt, excludeIcaos = [], radiusNm = DEGAGEMENT_RAYON_NM, max = 12) {
    const excl = new Set(excludeIcaos.map(c => String(c || '').toUpperCase()));
    const seen = new Set();
    return candidates
        .filter(c => c.code && !excl.has(c.code) && Number.isFinite(c.lat) && Number.isFinite(c.lon))
        .map(c => ({ ...c, distArrNm: distanceNm(destPt.lat, destPt.lon, c.lat, c.lon) }))
        .filter(c => c.distArrNm >= 1.5 && c.distArrNm <= radiusNm)
        .sort((a, b) => a.distArrNm - b.distArrNm)
        .filter(c => (seen.has(c.code) ? false : (seen.add(c.code), true)))
        .slice(0, max);
}
export async function getDestinationAlternates(destPt, excludeIcaos = [], maxRows = 6, radiusNm = DEGAGEMENT_RAYON_NM) {
    if (!destPt || !Number.isFinite(destPt.lat) || !Number.isFinite(destPt.lon)) return null;
    try {
        const latM = radiusNm / 60;
        const lonM = latM / Math.max(0.2, Math.cos(_toRad(destPt.lat)));
        const poolLatM = latM + 25 / 60;
        const poolLonM = poolLatM / Math.max(0.2, Math.cos(_toRad(destPt.lat)));
        const poolBbox = [destPt.lat - poolLatM, destPt.lon - poolLonM, destPt.lat + poolLatM, destPt.lon + poolLonM]
            .map(v => v.toFixed(3)).join(',');
        const stations = await fetchAvecRelais(`https://aviationweather.gov/api/data/stationinfo?bbox=${poolBbox}&format=json`, 'json', 3600);
        if (!Array.isArray(stations)) return null;
        const pool = stations
            .map(s => ({ code: _validIcao(s.icaoId || s.id), name: s.site || s.name || '', lat: s.lat, lon: s.lon }))
            .filter(s => s.code && s.lat != null && s.lon != null);
        let candidates = _corridorAirports(destPt.lat - latM, destPt.lon - lonM, destPt.lat + latM, destPt.lon + lonM);
        if (!candidates.length) candidates = pool;
        const near = _nearDestination(candidates, destPt, excludeIcaos, radiusNm, maxRows * 2);
        if (!near.length) return null;

        const metarIds = [...new Set([...near.map(c => c.code), ...pool.map(s => s.code)])].slice(0, 60);
        const metars = await fetchAvecRelais(`https://aviationweather.gov/api/data/metar?ids=${metarIds.join(',')}&format=json`, 'json');
        if (!Array.isArray(metars)) return null;
        const metarByCode = {};
        metars.forEach(m => {
            const code = _validIcao(m.icaoId || m.stationId);
            if (code) metarByCode[code] = m.rawOb || m.rawMetar || m.rawText || '';
        });
        const ctxByCode = {};
        await Promise.all(near.map(async c => {
            try { ctxByCode[c.code] = await airspaceContextFor(c.code, c.lat, c.lon); } catch {  }
        }));
        const rows = _attachMetars(near, metarByCode, pool)
            .map(s => {
                const cat = _categoryFromMetar(s.raw, ctxByCode[s.code] ?? null);
                return cat ? { ...s, cat } : null;
            })
            .filter(Boolean)
            .slice(0, maxRows);
        if (!rows.length) return null;
        await _attachTafEta(rows, ctxByCode);
        return _attachLandingPerf(rows);
    } catch (e) {
        console.warn('Destination alternates load failed:', e);
        return null;
    }
}

function _validIcao(v) {
    const s = String(v || '').toUpperCase();
    return /^[A-Z][A-Z0-9]{3}$/.test(s) ? s : '';
}

export async function showAlternates(icao) {
    const container = document.getElementById('alternates-container');
    if (!container) return;

    const depIcao = String(icao || '').toUpperCase();
    const toVal = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase();
    const boucleEtapee = toVal === depIcao && Array.isArray(state.route) && state.route.length >= 3;
    if (document.body.classList.contains('mode-nav')
        && /^[A-Z][A-Z0-9]{3}$/.test(toVal) && (toVal !== depIcao || boucleEtapee)) {
        const pts = _routePtsFromUI(depIcao, toVal);
        if (pts) {
            const token = ++_altSeq;
            const last = pts[pts.length - 1];
            const destPt = String(last.icao).toUpperCase() === toVal ? last : null;
            const [rows, divRows] = await Promise.all([
                getEnRouteAlternates(pts, 25, 8),
                getDestinationAlternates(destPt, pts.map(p => p.icao)).catch(() => null),
            ]);
            if (token !== _altSeq) return;
            if (rows?.length || divRows?.length) {
                _render(rows || [], depIcao, { mode: 'route', to: toVal, destPt, divRows: divRows || [] });
                container.style.display = 'block';
                return;
            }
        }
    }
    if (document.body.classList.contains('mode-nav') && state.diversionIcao) {
        state.diversionIcao = null;
        document.dispatchEvent(new CustomEvent('diversion-changed', { detail: {} }));
    }

    const apt = getAirportByICAO(icao);
    const memo = memoGet(icao);
    const lat = memo?.lat ?? apt?.lat ?? null;
    const lon = memo?.lon ?? apt?.lon ?? null;

    if (lat == null || lon == null) {
        container.style.display = 'none';
        return;
    }

    try {

        const stationsUrl = `https://aviationweather.gov/api/data/stationinfo?bbox=${bboxAwc(lat - 3, lon - 3, lat + 3, lon + 3)}&format=json`;
        const stations = await fetchAvecRelais(stationsUrl, 'json', 3600);
        if (!Array.isArray(stations)) { container.style.display = 'none'; return; }

        const nearby = stations
            .map(s => ({
                code: s.icaoId || s.id,
                name: s.site || s.name || '',
                lat: s.lat, lon: s.lon,
                dist: Math.pow(s.lat - lat, 2) + Math.pow(s.lon - lon, 2),
            }))
            .filter(s => s.code && /^[A-Z][A-Z0-9]{3}$/.test(s.code) && s.code !== icao.toUpperCase())
            .sort((a, b) => a.dist - b.dist)
            .slice(0, 12);

        if (nearby.length === 0) { container.style.display = 'none'; return; }

        const metarUrl = `https://aviationweather.gov/api/data/metar?ids=${nearby.map(s => s.code).join(',')}&format=json`;
        const metars = await fetchAvecRelais(metarUrl, 'json');
        if (!Array.isArray(metars)) { container.style.display = 'none'; return; }

        const metarByCode = {};
        metars.forEach(m => {
            const code = (m.icaoId || m.stationId || '').toUpperCase();
            if (code) metarByCode[code] = m.rawOb || m.rawMetar || m.rawText || '';
        });
        const ctxByCode = {};
        await Promise.all(nearby.map(async s => {
            if (!s.code || s.lat == null) return;
            try { ctxByCode[s.code.toUpperCase()] = await airspaceContextFor(s.code, s.lat, s.lon); } catch {  }
        }));

        const rows = nearby
            .map(s => {
                const raw = metarByCode[s.code.toUpperCase()];
                if (!raw) return null;
                const cat = _categoryFromMetar(raw, ctxByCode[s.code.toUpperCase()] ?? null);
                if (!cat) return null;
                return { ...s, cat, raw };
            })
            .filter(Boolean);

        if (rows.length === 0) { container.style.display = 'none'; return; }

        const catPriority = { VMC: 0, MARGINAL: 1, IMC: 2 };
        rows.sort((a, b) => (catPriority[a.cat.cat] ?? 9) - (catPriority[b.cat.cat] ?? 9) || a.dist - b.dist);

        _render(rows.slice(0, 6), icao, { mode: 'local' });
        container.style.display = 'block';

    } catch (e) {
        console.warn('Alternates load failed:', e);
        container.style.display = 'none';
    }
}

let _altSeq = 0;
function _routePtsFromUI(depIcao, toVal) {
    let seq = [depIcao, toVal];
    if (Array.isArray(state.route) && state.route.length >= 2) {
        const first = String(state.route[0] || '').toUpperCase();
        const last = String(state.route[state.route.length - 1] || '').toUpperCase();
        if (first === depIcao && last === toVal) {
            seq = state.route.map(c => String(c || '').toUpperCase());
        }
    }
    const pts = [];
    for (const code of seq) {
        const apt = getAirportByICAO(code);
        const memo = memoGet(code);
        const lat = memo?.lat ?? apt?.lat ?? null, lon = memo?.lon ?? apt?.lon ?? null;
        if (lat == null || lon == null) continue;
        pts.push({ icao: code, lat, lon });
    }
    return pts.length >= 2 ? pts : null;
}

let _rendu = null, _minuterieAges = null;
const _nbAnciens = (rows, ctx) => [...rows, ...(ctx.divRows || [])].filter(r => metarAncien(r.raw)).length;
function _majAges() {
    const { rows, depIcao, ctx, anciens } = _rendu;
    if (_nbAnciens(rows, ctx) !== anciens) { _render(rows, depIcao, ctx); return; }
    document.querySelectorAll('#alternates-list .alt-age').forEach(el => { el.outerHTML = ageMetarHtml(Number(el.dataset.obs) || null); });
}
function _render(rows, depIcao, ctx = { mode: 'local' }) {
    const isFr = state.lang === 'fr';
    const list = document.getElementById('alternates-list');
    if (!list) return;
    _rendu = { rows, depIcao, ctx, anciens: _nbAnciens(rows, ctx) };
    if (!_minuterieAges) { _minuterieAges = setInterval(_majAges, 60000); _minuterieAges?.unref?.(); }

    const catColors = CAT_COLORS;
    const isRoute = ctx.mode === 'route';
    const divRows = isRoute ? (ctx.divRows || []) : [];
    state.degagementsProposes = divRows.map(r => r.code);
    document.dispatchEvent(new CustomEvent('degagements-proposes'));
    const titleEl = document.getElementById('lbl-alternates');
    if (titleEl) {
        titleEl.textContent = isRoute
            ? (isFr ? 'Dégagements' : 'Alternates')
            : (I18N[state.lang]?.alternatesTitle || 'Alternates');
    }
    if (isRoute && state.diversionIcao && !divRows.some(r => r.code === state.diversionIcao)) {
        state.diversionIcao = null;
        document.dispatchEvent(new CustomEvent('diversion-changed', { detail: { from: depIcao, to: ctx.to } }));
    }
    const recoCode = (isRoute && ctx.destPt && !state.diversionIcao)
        ? recommendedAlternate(divRows, ctx.destPt)
        : null;
    // « INCOMPLET » abrégé : en toutes lettres, il élargissait la colonne et poussait le bouton de dégagement hors de l'écran du téléphone.
    const headers = (extra) => [isFr ? 'Terrain' : 'Airfield', 'Cat.', 'Visi', isFr ? 'Plafond' : 'Ceiling', isFr ? 'Vent' : 'Wind', ...extra]
        .map(h => `<div class="alt-header">${h}</div>`).join('');
    const cells = (r) => {
        const { cat, libelle, titre } = categorieAffichee(r, isFr);
        const color = catColors[cat];
        const visiM = r.cat.visiM;
        const ceilFt = r.cat.ceilHund === 999 ? null : r.cat.ceilHund * 100;
        const wind = r.cat.wind;
        const visiStr = visiM == null ? '—' : (visiM >= 10000 ? '≥10km' : `${visiM}m`);
        const ceilStr = plafondAffiche(r.raw);
        const windStr = wind ? `${wind.dir === null ? 'VRB' : String(wind.dir).padStart(3, '0') + '°'} ${wind.speed}${wind.gust ? 'G' + wind.gust : ''}` : '—';
        const star = r.metarFrom ? '*' : '';
        const nameTitle = r.metarFrom
            ? `${r.name} — ${isFr ? 'METAR de' : 'METAR from'} ${r.metarFrom} (${r.metarDistNm} NM)`
            : r.name;
        return `
            <div class="alt-cell alt-cell-name" title="${escapeHtml(nameTitle)}" data-icao="${escapeHtml(r.code)}">
                <span class="alt-code">${escapeHtml(r.code)}${star}</span>
                <span class="alt-name">${escapeHtml(r.name)}</span>
                ${ageMetarHtml(metarObsTimeMs(r.raw))}
                ${r.tafEta?.level === 'danger' ? `<span class="alt-taf-eta" style="color:var(--fg-bad-soft, var(--c-bad));font-size:var(--fs-legende);">${(I18N[state.lang] || I18N.fr).altTafEtaDanger}</span>` : ''}
            </div>
            <div class="alt-cell" style="color:${color}; font-weight:800;"${titre ? ` title="${titre}"` : ''}>${libelle}</div>
            <div class="alt-cell" style="${visiM != null && visiM < 5000 ? 'color:var(--fg-bad-soft, var(--c-bad));' : ''}">${visiStr}</div>
            <div class="alt-cell" style="${ceilFt !== null && ceilFt < 1500 ? 'color:var(--fg-bad-soft, var(--c-bad));' : ''}">${ceilStr}</div>
            <div class="alt-cell">${windStr}</div>`;
    };
    const divCell = (r) => {
        const chosen = state.diversionIcao === r.code;
        const reco = recoCode === r.code;
        const d = ctx.destPt ? _diversionScore(r, ctx.destPt) : { distNm: null, h24: false, prive: false };
        const bits = d.distNm != null ? [`${d.distNm} NM ${isFr ? 'de l’arrivée' : 'from destination'}`] : [];
        if (d.h24) bits.push('H24');
        if (d.prive) bits.push(isFr ? 'privé' : 'private');
        if (d.horsSia) bits.push(isFr ? 'absent des données SIA civiles (militaire ?)' : 'not in civil SIA data (military?)');
        if (d.ldg === 'limitative') bits.push(isFr ? 'piste limitative' : 'limiting runway');
        if (d.ldg === 'danger') bits.push(isFr ? 'piste insuffisante' : 'runway too short');
        const title = chosen
            ? (isFr ? `Terrain de dégagement du devis carburant (${bits.join(' · ')}) — cliquer pour retirer` : `Fuel plan alternate field (${bits.join(' · ')}) — click to clear`)
            : (isFr ? `Utiliser comme terrain de dégagement — branche carburant du plan (${bits.join(' · ')})` : `Use as alternate field — fuel plan branch (${bits.join(' · ')})`);
        const ldgLevel = r.ldg?.level || null;
        const ldgWarn = (ldgLevel === 'danger' || ldgLevel === 'limitative')
            ? `<span class="alt-ldg-warn${ldgLevel === 'danger' ? ' danger' : ''}" title="${escapeHtml(r.ldg.message || '')}">⚠</span>`
            : '';
        return `
            <div class="alt-cell">${d.distNm != null ? `${d.distNm} NM` : '—'}</div>
            <div class="alt-cell alt-div-cell">
                ${ldgWarn}
                <button class="alt-divert${chosen ? ' on' : ''}${reco ? ' reco' : ''}" data-icao="${escapeHtml(r.code)}"
                    title="${escapeHtml(title)}" aria-pressed="${chosen ? 'true' : 'false'}">
                    <i data-lucide="${chosen ? 'flag' : 'plus'}" style="width:14px;height:14px;"></i>
                </button>
                ${reco ? `<span class="alt-reco">${isFr ? 'Recom\u00ADmandé' : 'Sug\u00ADgested'}</span>` : ''}
            </div>`;
    };

    let html = '';
    if (isRoute) {
        const dest = escapeHtml(ctx.to || '');
        html += `<div class="alt-subtitle">${isFr ? `Dégagement — autour de l’arrivée <strong>${dest}</strong>` : `Alternate — around destination <strong>${dest}</strong>`}</div>`;
        html += divRows.length
            ? `<div class="alternates-grid route">${headers([isFr ? 'Dist. arr.' : 'From dest.', isFr ? 'Dégage\u00ADment' : 'Alter\u00ADnate'])}${divRows.map(r => cells(r) + divCell(r)).join('')}</div>`
            : `<div class="alt-empty">${isFr ? `Aucun terrain avec METAR à moins de ${DEGAGEMENT_RAYON_NM} NM de l’arrivée.` : `No airfield with a METAR within ${DEGAGEMENT_RAYON_NM} NM of destination.`}</div>`;
        if (rows.length) {
            html += `<div class="alt-subtitle">${isFr ? 'En route — déroutement' : 'En route — diversion'}</div>`;
            html += `<div class="alternates-grid route enroute">${headers([isFr ? 'Écart' : 'Off rte'])}${rows.map(r => cells(r)
                + `<div class="alt-cell">${r.offsetNm} NM ${r.side >= 0 ? (isFr ? 'D' : 'R') : (isFr ? 'G' : 'L')}</div>`).join('')}</div>`;
        }
    } else {
        html += `<div class="alternates-grid">${headers([])}${rows.map(cells).join('')}</div>`;
    }

    html += `<div style="font-size:var(--fs-legende); color:var(--text-muted); margin-top:10px; line-height:1.5;">
        <i data-lucide="info" style="width:14px;height:14px;vertical-align:middle;"></i>
        ${isRoute
            ? (isFr
                ? `<strong>Dégagement</strong> : terrains à moins de ${DEGAGEMENT_RAYON_NM} NM de l’arrivée, du plus proche au plus éloigné. Le bouton <strong>+</strong> le désigne terrain de dégagement : la branche carburant (arrivée → dégagement) s'ajoute au devis — Trajet + Dégagement + Réserve. <strong>En route</strong> : 8 terrains régulièrement espacés le long du trajet, pour un déroutement. « * » : METAR de la station la plus proche. Cliquez un terrain pour le charger. <strong>⚠</strong> : piste limitative ou insuffisante pour l'avion actif (performances d'atterrissage de la flotte, jamais recommandée si insuffisante).`
                : `<strong>Alternate</strong>: airfields within ${DEGAGEMENT_RAYON_NM} NM of destination, nearest first. The <strong>+</strong> button marks it as the alternate field: its fuel branch (destination → alternate) is added to the fuel plan — Trip + Alternate + Reserve. <strong>En route</strong>: 8 airfields evenly spaced along the route, for a diversion. "*": METAR from the nearest reporting station. Click a field to load it. <strong>⚠</strong>: limiting or insufficient runway for the active aircraft (fleet landing performance — never suggested when insufficient).`)
            : (isFr
                ? `Dégagements possibles autour de <strong>${escapeHtml(depIcao)}</strong>, triés par viabilité (catégorie de vol puis proximité). Cliquez un terrain pour le charger.`
                : `Viable alternates around <strong>${escapeHtml(depIcao)}</strong>, sorted by flight category then proximity. Click a field to load it.`)}
    </div>`;

    list.innerHTML = html;
    if (window.lucide) window.lucide.createIcons({ root: list });

    list.querySelectorAll('.alt-cell-name').forEach(cell => {
        cell.style.cursor = 'pointer';
        cell.addEventListener('click', () => {
            const targetIcao = cell.dataset.icao;
            if (targetIcao) {
                document.getElementById('icaoInput').value = targetIcao;
                document.getElementById('btn-fetch-metar').click();
            }
        });
    });
    if (isRoute) {
        list.querySelectorAll('.alt-divert').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const code = btn.dataset.icao;
                state.diversionIcao = (state.diversionIcao === code) ? null : code;
                _render(rows, depIcao, ctx);
                document.dispatchEvent(new CustomEvent('diversion-changed', { detail: { from: depIcao, to: ctx.to } }));
            });
        });
    }
}

function _categoryFromMetar(raw, ctx = null) {
    const wind = parseWindGroupToKt(raw);
    // VMC/IMC selon la classe d'espace du terrain (SERA.5005), pire cas si elle est inconnue.
    // Visibilité ou plafond absents : catégorie « NONE », jamais VMC (R38).
    const { cat, visiM, ceilHund } = metarCategorie(raw, ctx);

    return { cat: metarAncien(raw) ? 'NONE' : cat, visiM, ceilHund, wind };
}
