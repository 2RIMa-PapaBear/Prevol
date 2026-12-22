import { state, memoGet, parseVisiToMeters, getCeiling, findActiveValueAtHour, evaluateVmc, VMC_MINIMA, parseWindGroupToKt, parseMetarQnhOat, getFlightCategory } from './core.js';
import { minutesJusquAtterrissage } from './route-outils.js';
import { hasUnmeasuredCeiling, parseDirectionalMinVisi, DIRECTIONAL_VISI_LIMIT_M } from './metar.js';
// Visibilité retenue pour les minima : la minimale directionnelle si elle est sous 1 500 m (N15).
function _withDirectionalMin(visiM, cleaned) {
    const d = parseDirectionalMinVisi(cleaned);
    return (visiM != null && d && d.m < DIRECTIONAL_VISI_LIMIT_M) ? Math.min(visiM, d.m) : visiM;
}
export const VFR_MINIMA = VMC_MINIMA;
export function evaluateVfrMinima({ controlled, visiM, ceilingFt, isNight = false, altFt = null, groundFt = null }) {
    const visi = Number.isFinite(visiM) ? visiM : null;
    const plafond = Number.isFinite(ceilingFt) ? ceilingFt : null;
    const v = evaluateVmc({ controlled, visiM: visi, ceilingFt: plafond, isNight, altFt, groundFt });
    if ((visi == null || plafond == null) && v.key !== 'sp_needed' && v.level !== 'danger') return { level: 'unknown', key: 'unknown' };
    return { level: v.level, key: v.key };
}
const VISI_METRES = /^\d{4}(NDV|NDZ|ND)?$/;
const _observation = (raw) => String(raw).split(/\s(?:RMK|NOSIG|BECMG|TEMPO)\b/)[0];
export function metarVisiCeilingHund(raw) {
    if (!raw) return null;
    const cleaned = String(raw).replace(/=+\s*$/, '');
    const tokens = cleaned.split(/\s+/);
    let visiM = null;
    const clouds = [];
    let remarques = false;
    for (const t of tokens) {
        if (t === 'RMK') remarques = true;
        if (t === 'CAVOK') { visiM ??= 10000; continue; }
        if (!remarques && visiM == null && VISI_METRES.test(t)) {
            const v = parseInt(t.slice(0, 4), 10);
            visiM = v >= 9999 ? 10000 : v;
            continue;
        }
        if (/^(FEW|SCT|BKN|OVC|VV)(\d{3}|\/\/\/)/.test(t)) clouds.push(t);
    }
    if (visiM == null) {
        const sm = cleaned.match(/(?:^|\s)([PM]?\d+(?:\s\d+\/\d+)?(?:\/\d+)?)SM(?=\s|$)/);
        if (sm) visiM = parseVisiToMeters(sm[0].trim());
    }
    visiM = _withDirectionalMin(visiM, cleaned);
    const ceilHund = clouds.length ? getCeiling(clouds.join(' ')) : 999;
    // Donnée absente ou non mesurée : la catégorie ne peut pas être VMC (R-01, audit 07/11).
    const visiUnknown = visiM == null;
    const ciel = /(?:^|\s)(?:CAVOK|NSC|NCD|SKC|CLR|(?:FEW|SCT|BKN|OVC|VV)(?:\d{3}|\/{3}))/.test(_observation(cleaned));
    const ceilUnknown = ceilHund >= 999 && (!ciel || clouds.some(c => /^(BKN|OVC)\/\/\//.test(c)));
    return { visiM, ceilHund, visiUnknown, ceilUnknown };
}
// Catégorie d'un METAR brut (getFlightCategory), « NONE » quand la visibilité ou le plafond
// manquent et que le message n'est pas déjà IMC : jamais de VMC sur une donnée absente.
export function metarCategorie(raw, ctx = null) {
    const vc = metarVisiCeilingHund(raw);
    const visiM = vc ? vc.visiM : null;
    const ceilHund = vc ? vc.ceilHund : 999;
    const res = getFlightCategory(visiM, ceilHund, ctx);
    if ((!vc || vc.visiUnknown || vc.ceilUnknown) && res.cat !== 'IMC') {
        return { ...res, cat: 'NONE', class: 'cat-none', incomplet: true, visiM, ceilHund };
    }
    return { ...res, visiM, ceilHund };
}
// Valeurs affichées dans la bulle METAR de la carte. Le plafond suit getCeiling, comme le GO/NO-GO :
// BKN, OVC ou VV le plus bas ; VV/// (ciel invisible, hauteur non mesurée) compte pour un plafond à 0.
export function metarPopupDonnees(raw) {
    if (!raw) return null;
    const d = { wind: null, visi: null, ceiling: null, temp: null, dew: null, qnh: null };
    const wg = parseWindGroupToKt(raw);
    if (wg) {
        const dir = wg.variable ? 'VRB' : wg.dir + '°';
        d.wind = `${dir} ${wg.speed} kt` + (wg.gust != null ? ` (G ${wg.gust})` : '');
    }
    const vc = metarVisiCeilingHund(raw);
    if (/\bCAVOK\b/.test(_observation(raw))) d.visi = 'CAVOK';
    else {
        const m = vc?.visiM;
        if (m != null) {
            d.visi = m >= 10000 ? '≥ 10 km' : (m >= 1000 ? (m / 1000).toFixed(m % 1000 ? 1 : 0) + ' km' : m + ' m');
        }
    }
    const ceilHund = vc?.ceilHund;
    if (ceilHund != null && ceilHund < 999) {
        d.ceiling = ceilHund * 100 + ' ft' + (/\bVV\/\/\//.test(raw) && ceilHund === 0 ? ' (VV///)' : '');
    }
    d.plafondInconnu = !!vc?.ceilUnknown;
    const tm = raw.match(/\s(M?\d{2})\/(M?\d{2})?\s/);
    if (tm) {
        const parseT = (s) => s == null ? null : (s.startsWith('M') ? '-' + s.slice(1) : s) + '°C';
        d.temp = parseT(tm[1]);
        d.dew = parseT(tm[2]);
    }
    const qnhVal = parseMetarQnhOat(raw).qnh;
    if (qnhVal != null) d.qnh = qnhVal + ' hPa';
    return d;
}
export function metarVisiCeiling(raw) {
    if (!raw) return null;
    const cleaned = String(raw).replace(/=+\s*$/, '');
    const tokens = cleaned.split(/\s+/);
    let visiM = null;
    const clouds = [];
    let remarques = false;
    for (const t of tokens) {
        if (t === 'RMK') remarques = true;
        if (/(KT|MPS|KMH)$/.test(t) && (/^\d{3}/.test(t) || /^VRB/.test(t) || /^\/{3,}/.test(t))) continue;
        if (t === 'CAVOK') { visiM ??= 10000; continue; }
        if (!remarques && visiM == null && VISI_METRES.test(t)) {
            const v = parseInt(t.slice(0, 4), 10);
            visiM = v >= 9999 ? 10000 : v;
            continue;
        }
        if (/^(FEW|SCT|BKN|OVC|VV)\d{3}/.test(t) || /^VV\/{3}/.test(t)) {
            clouds.push(t);
        }
    }
    if (visiM == null) {
        const sm = cleaned.match(/(?:^|\s)([PM]?\d+(?:\s\d+\/\d+)?(?:\/\d+)?)SM(?=\s|$)/);
        if (sm) visiM = parseVisiToMeters(sm[0].trim());
    }
    visiM = _withDirectionalMin(visiM, cleaned);
    const hund = getCeiling(clouds.join(' '));
    const inconnu = hund === 999 && metarVisiCeilingHund(raw).ceilUnknown;
    if (visiM == null && inconnu) return null;
    if (inconnu) return { visiM, ceilingFt: null, ceilingUnknown: true, clouds: clouds.join(' ') };
    const ceilingFt = (hund === 999) ? 99999 : hund * 100;
    return { visiM, ceilingFt, clouds: clouds.join(' ') };
}
function _tafHourFor(tafData, dateMs) {
    const anchor = Date.UTC(tafData.startYear, tafData.startMonth - 1, tafData.startDay);
    return (dateMs - anchor) / 3600000;
}
export function tafVisiCeilingAt(tafData, dateMs) {
    if (!tafData?.base) return null;
    const h = _tafHourFor(tafData, dateMs);
    const visiStr = findActiveValueAtHour(tafData.base.visi, h) || null;
    const nuageStr = findActiveValueAtHour(tafData.base.nuage, h) || null;
    if (!visiStr && !nuageStr) return null;

    let visiM = visiStr ? parseVisiToMeters(visiStr) : null;
    let hund = nuageStr ? getCeiling(nuageStr) : null;
    let unmeasured = !!nuageStr && hasUnmeasuredCeiling(nuageStr);
    const covering = (blocks) => (blocks || []).filter(b => b.val && h >= b.start && h < b.end);
    for (const b of covering(tafData.base.visi)) {
        const v = parseVisiToMeters(b.val);
        if (v != null && (visiM == null || v < visiM)) visiM = v;
    }
    for (const b of covering(tafData.base.nuage)) {
        const c = getCeiling(b.val);
        if (c != null && (hund == null || c < hund)) hund = c;
        if (hasUnmeasuredCeiling(b.val)) unmeasured = true;
    }
    // TEMPO et PROB actifs à l'heure cible : on retient le plus pénalisant de la base et des TEMPO (M7, audit 27/09).
    for (const b of (tafData.tempo || [])) {
        if (h >= b.start && h < b.end) {
            const tVisi = b.visi ? parseVisiToMeters(b.visi) : null;
            if (tVisi != null && (visiM == null || tVisi < visiM)) visiM = tVisi;
            const tHund = b.nuage ? getCeiling(b.nuage) : null;
            if (tHund != null && (hund == null || tHund < hund)) hund = tHund;
            // Couche BKN/OVC non mesurée dans un TEMPO : plafond inconnu, comme pour la base (audit du 06/12/2026).
            if (b.nuage && hasUnmeasuredCeiling(b.nuage)) unmeasured = true;
        }
    }
    if (visiM == null && hund == null) return null;
    const ceilingUnknown = unmeasured && hund === 999;
    return {
        visiM,
        ceilingFt: hund == null || ceilingUnknown ? null : (hund === 999 ? 99999 : hund * 100),
        ...(ceilingUnknown ? { ceilingUnknown: true } : {}),
        hour: Math.round(h * 10) / 10,
    };
}
const _ctxCache = new Map();
const CTX_TTL = 30 * 60 * 1000;
const _contexteInconnu = () => ({ zone: null, type: '', classe: '', controlled: true, unknown: true, ts: Date.now() });
export async function airspaceContextFor(icao, lat, lon) {
    return _airspaceContext(icao, lat, lon);
}

async function _airspaceContext(icao, lat, lon) {
    const key = icao || `${lat.toFixed(3)}|${lon.toFixed(3)}`;
    const hit = _ctxCache.get(key);
    if (hit && Date.now() - hit.ts < CTX_TTL) return hit;
    let out = { zone: null, type: '', classe: '', controlled: false, unknown: false, ts: Date.now() };
    let siaOk = false, inSiaCov = false;
    try {
        const { fetchAirspacesForBbox, _decodeType, _decodeIcaoClass, siaAirspacesOk, siaCoversPoint } =
            await import('./airspaces.js');
        const { pointInAirspace, limitToFt } = await import('./airspace-profile.js');
        inSiaCov = siaCoversPoint(lat, lon);
        const d = 0.15;
        const items = await fetchAirspacesForBbox(lat - d, lon - d, lat + d, lon + d);
        if (!Array.isArray(items)) throw new Error('cellules de zones indisponibles');
        // Lu après le chargement : avant, au premier appel, la base passait pour absente et un terrain sans
        // CTR ni TMA au sol perdait ses zones R, D, P (contexte « inconnu »).
        siaOk = siaAirspacesOk();
        let best = null;
        const zonesRdp = [];
        for (const it of items) {
            const lo = limitToFt(it.lowerLimit);
            if (lo == null || lo > 200) continue;
            if (!pointInAirspace(lat, lon, it.geometry)) continue;
            const type = _decodeType(it) || '';
            const classe = _decodeIcaoClass(it) || '';
            if (/^(RESTRICTED|DANGER|PROHIBITED)$/.test(type)) {
                const nom = String(it.name || '').trim().slice(0, 28);
                if (nom && !zonesRdp.includes(nom)) zonesRdp.push(nom);
                continue;
            }
            const rank = type.includes('CTR') ? 3 : (/TMA|CTA/.test(type) ? 2 : 0);
            const score = rank * 10 + (/^[A-E]$/.test(classe) ? 1 : 0);
            if (!best || score > best.score) best = { score, it, type, classe };
        }
        if (best) {
            out = {
                zone: String(best.it.name || best.type || '').trim().slice(0, 28),
                type: best.type, classe: best.classe,
                controlled: /CTR|TMA|CTA/.test(best.type) || /^[A-E]$/.test(best.classe),
                unknown: false,
                zonesRdp,
                ts: Date.now(),
            };
        } else if (zonesRdp.length && !(inSiaCov && !siaOk)) {
            out = { ...out, zonesRdp, ts: Date.now() };
        } else if (inSiaCov && !siaOk) {
            // Contexte inconnu ≠ espace non contrôlé : repli sur les minima « contrôlés », plus prudents (N5, audit 27/09).
            out = _contexteInconnu();
        }
    } catch {
        // Contexte inconnu ≠ espace non contrôlé : repli sur les minima « contrôlés », plus prudents (N5, audit 27/09).
        out = _contexteInconnu();
    }
    if (!out.unknown) _ctxCache.set(key, out);
    return out;
}
// Points évalués et heure de chacun, à partir de l'heure de départ saisie (mise en route).
// Le METAR ne vaut que pour un départ dans l'heure ; au-delà, le TAF à l'heure de départ.
export function pointsVfrMinima(plan, departMs, nowMs = Date.now()) {
    const wps = Array.isArray(plan?.waypoints) && plan.waypoints.length ? plan.waypoints : null;
    const dep = wps ? wps[0] : plan?.from;
    const arr = wps ? wps[wps.length - 1] : plan?.to;
    const pts = [];
    const depKind = departMs - nowMs <= 60 * 60000 ? 'metar' : 'taf';
    if (dep?.lat != null) pts.push({ role: 'dep', icao: dep.icao, lat: dep.lat, lon: dep.lon, when: departMs, kind: depKind });
    if (wps && wps.length > 2 && Array.isArray(plan.legs)) {
        let cum = 0;
        for (let i = 0; i + 1 < wps.length && i < plan.legs.length; i++) {
            cum += plan.legs[i].legTimeMin ?? 0;
            const w = wps[i + 1];
            if (i + 1 < wps.length - 1 && w?.lat != null && plan.legPoses?.[i]) {
                pts.push({ role: 'etape', icao: w.icao, lat: w.lat, lon: w.lon, when: departMs + cum * 60000, kind: 'taf' });
            }
        }
    }
    if (arr?.lat != null) pts.push({ role: 'dest', icao: arr.icao, lat: arr.lat, lon: arr.lon, when: departMs + minutesJusquAtterrissage(plan) * 60000, kind: 'taf' });
    return pts;
}
export async function collectVfrMinima(plan, departMs = Date.now()) {
    const [{ fetchMetarWithFallback, fetchTafWithFallback },
           { analyserTAF },
           { getAirportByICAO }] = await Promise.all([
        import('./takeoff-performance.js'),
        import('./engine.js'),
        import('./terrains.js'),
    ]);
    const pts = pointsVfrMinima(plan, departMs, Date.now());
    const etaMs = departMs + minutesJusquAtterrissage(plan) * 60000;
    const wps = Array.isArray(plan.waypoints) && plan.waypoints.length ? plan.waypoints : null;
    const arr = wps ? wps[wps.length - 1] : plan.to;
    const divIcao = String(state?.diversionIcao || '').toUpperCase();
    if (/^[A-Z][A-Z0-9]{3}$/.test(divIcao) && divIcao !== String(arr?.icao || '').toUpperCase()) {
        const apt = getAirportByICAO(divIcao);
        const memo = memoGet(divIcao);
        const lat = memo?.lat ?? apt?.lat ?? null, lon = memo?.lon ?? apt?.lon ?? null;
        if (lat != null) pts.push({ role: 'div', icao: divIcao, lat, lon, when: etaMs + 30 * 60000, kind: 'taf' });
    }

    const rows = [];
    for (const p of pts) {
        const row = { role: p.role, icao: p.icao, name: null, zone: null, classe: '',
                      controlled: false, unknown: false, visiM: null, ceilingFt: null, source: null,
                      when: p.when, isNight: false, verdict: { level: 'unknown', key: 'unknown' } };
        try {
            const apt = getAirportByICAO(p.icao);
            row.name = apt?.name && apt.name !== p.icao ? apt.name : null;
            if (Number.isFinite(apt?.elevation)) row.elevFt = apt.elevation;
        } catch {  }
        try {
            const ctx = await _airspaceContext(p.icao, p.lat, p.lon);
            row.zone = ctx.zone; row.classe = ctx.classe; row.controlled = ctx.controlled;
            row.unknown = ctx.unknown === true;
            row.zonesRdp = Array.isArray(ctx.zonesRdp) ? ctx.zonesRdp : [];
        } catch {  }
        try {
            if (p.kind === 'metar') {
                const m = await fetchMetarWithFallback(p.icao);
                const vc = metarVisiCeiling(m?.raw);
                if (vc) {
                    row.visiM = vc.visiM; row.ceilingFt = vc.ceilingFt;
                    row.source = m?.from ? `METAR ${m.from} · ${m.distNm} NM` : 'METAR';
                }
            } else {
                const t = await fetchTafWithFallback(p.icao);
                const taf = t?.raw ? analyserTAF(t.raw) : null;
                const vc = taf ? tafVisiCeilingAt(taf, p.when) : null;
                if (vc && vc.visiM != null) {
                    row.visiM = vc.visiM; row.ceilingFt = vc.ceilingFt;
                    row.source = t?.from ? `TAF ETA ${t.from} · ${t.distNm} NM` : 'TAF ETA';
                }
                if (row.visiM == null) {
                    const m = await fetchMetarWithFallback(p.icao);
                    const mvc = metarVisiCeiling(m?.raw);
                    if (mvc) {
                        row.visiM = mvc.visiM; row.ceilingFt = mvc.ceilingFt;
                        row.source = m?.from ? `METAR ${m.from} · ${m.distNm} NM` : 'METAR';
                    }
                }
            }
        } catch {  }
        try {
            const { isAeroNight } = await import('./engine.js');
            row.isNight = isAeroNight(p.lat, p.lon, new Date(p.when));
        } catch {  }
        // Minima jugés au tour de piste (1 000 ft sol, terrain en altitude compris) : la bande 1 500 m de
        // SERA.5005 a) vaut jusqu'à 1 000 ft ASFC ; au-delà, 5 km (R73 ; audit du 06/12/2026).
        const elev = row.elevFt ?? null;
        row.verdict = evaluateVfrMinima({ controlled: row.controlled, visiM: row.visiM, ceilingFt: row.ceilingFt, isNight: row.isNight,
            altFt: elev != null ? elev + 1000 : null, groundFt: elev });
        rows.push(row);
    }
    return rows;
}
