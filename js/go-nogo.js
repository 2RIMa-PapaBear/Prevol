import { state, I18N, parseVisiToMeters, getCeiling, memoGet, getFlightCategory, findActiveValueAtHour, escapeHtml } from './core.js';
import { airspaceContextFor } from './vfr-minima.js';
import { selectBestRunway, contextePistes } from './engine.js';
import { parseWindLoose, hasUnmeasuredCeiling, metarDataGaps } from './metar.js';
import { analyzeWeatherAlerts, analyzeForecastAlerts, openThresholdsModal } from './weather.js';
import { getAirportByICAO } from './ui-module.js';
import { getPerformanceData, densityAltitude, evaluateDensityAltitude } from './density-altitude.js';
import { computeFlightWindow } from './flight-window.js';
import { fetchPressureTrend, evaluatePressureTrend } from './pressure-trend.js';
import { evaluateSigmetAirmet } from './sigmet.js';
import { fetchSigmetAirmet } from './sigmet.js';
import { getDeclinationForIcao } from './magvar.js';
import { evaluateIcingRisk, fetchFreezingLevel } from './freezing-level.js';
import { evaluateTakeoffPerformance } from './takeoff-performance.js';
import { getLastMetarObsMs, metarAgeMin, metarObsTimeMs, ageLevel, fmtAge } from './data-age.js';
import { getActiveAircraft } from './aircraft-fleet.js';
import { isLightTheme } from './night-mode.js';
import { carbIcingReason } from './carb-icing.js';
import { syncBriefingNav } from './briefing-nav.js';
import { tafWindCandidatesAt, worstRunwayWind } from './wind-components.js';
// Raisons bloquantes d'abord, ordre d'origine conservé à gravité égale.
export function sortReasons(reasons) {
    return reasons
        .map((r, i) => [r, i])
        .sort((a, b) => (b[0].level === 'danger') - (a[0].level === 'danger') || a[1] - b[1])
        .map(([r]) => r);
}
function _currentVmc(ctx) {
    const parsed = state.lastParsed;
    if (!parsed) return null;
    let visiStr, nuageStr;
    if (parsed.isMetar) {
        visiStr = parsed.base?.visi?.[0]?.val;
        nuageStr = parsed.base?.nuage?.[0]?.val;
    } else {
        const targetH = state.manualTargetHour === null
            ? (new Date().getUTCHours() + new Date().getUTCMinutes() / 60)
            : state.manualTargetHour;
        visiStr = findActiveValueAtHour(parsed.base?.visi, targetH);
        nuageStr = findActiveValueAtHour(parsed.base?.nuage, targetH);
    }
    // Visibilité absente = inconnue, jamais 10 km supposés : pas de faux GO sur une donnée manquante.
    const visiM = visiStr ? parseVisiToMeters(visiStr) : null;
    const ceilHund = getCeiling(nuageStr || '');
    const catObj = getFlightCategory(visiM, ceilHund, ctx ?? undefined);
    const ceilFt = ceilHund >= 999 ? null : ceilHund * 100;
    return { catObj, visiM, ceilFt, ceilUnknown: hasUnmeasuredCeiling(nuageStr || ''), gaps: metarDataGaps(visiStr, nuageStr) };
}

// Terrain, fenêtre jour/nuit et contexte d'espace aérien du message affiché (communs au verdict et au dossier).
function _vmcContext(parsed, icao) {
    const memo = memoGet(parsed.code);
    const apt = getAirportByICAO(icao);
    const lat = memo?.lat ?? apt?.lat ?? null;
    const lon = memo?.lon ?? apt?.lon ?? null;
    const flightWin = (lat != null && lon != null) ? computeFlightWindow(lat, lon) : null;
    const nightNow = flightWin?.status === 'night' || flightWin?.status === 'before';
    const navNight = state._navIsNight === true;
    const ctx = state._airspaceCtx ? { ...state._airspaceCtx, isNight: nightNow || navNight } : null;
    return { memo, apt, lat, lon, flightWin, nightNow, navNight, ctx };
}

// Conditions VMC du message affiché, mêmes règles que le verdict (SERA.5005) : 'ok', 'caution', 'danger',
// 'unverified' (visibilité ou nuages non transmis) ou null sans message. Sert à la tuile Météo du dossier de vol.
export function currentVmcLevel() {
    const parsed = state.lastParsed;
    if (!parsed) return null;
    const { ctx } = _vmcContext(parsed, state.requestedIcao || parsed.code);
    const vmc = _currentVmc(ctx);
    if (!vmc) return null;
    const level = vmc.catObj?.verdict?.level;
    if (level === 'danger') return 'danger';
    if (vmc.gaps?.visi || vmc.gaps?.cloud) return 'unverified';
    return level === 'caution' ? 'caution' : level === 'ok' ? 'ok' : 'unverified';
}

export function evaluateGoNoGo() {
    const parsed = state.lastParsed;
    if (!parsed) return null;

    const isFr = state.lang === 'fr';
    const icao = state.requestedIcao || parsed.code;
    const reasons = [];
    let verdict = 'GO';

    const { memo, apt, lat, lon, flightWin, nightNow, navNight, ctx } = _vmcContext(parsed, icao);
    const vmc = _currentVmc(ctx);
    const gaps = vmc?.gaps ?? { visi: true, cloud: true };
    const catObj = vmc?.catObj ?? { cat: 'UNKNOWN', verdict: { vmc: 'UNKNOWN', level: 'unknown', key: 'unknown' } };
    if (parsed.isMetar) {
        const rawTxt = (typeof document !== 'undefined' ? document.getElementById('tafInput')?.value : '') || '';
        const obsMs = metarObsTimeMs(rawTxt) ?? getLastMetarObsMs();
        const ageMin = obsMs != null ? metarAgeMin(obsMs) : null;
        const lvl = ageLevel(ageMin);
        if (lvl === 'old') {
            verdict = 'NO-GO';
            reasons.push({
                level: 'danger',
                icon: 'clock-alert',
                text: isFr
                    ? `METAR périmé (observé il y a ${fmtAge(ageMin)}) — actualisez avant toute décision`
                    : `Stale METAR (observed ${fmtAge(ageMin)} ago) — refresh before deciding`,
            });
        } else if (lvl === 'aging') {
            if (verdict === 'GO') verdict = 'CAUTION';
            reasons.push({
                level: 'caution',
                icon: 'clock-alert',
                text: isFr
                    ? `METAR de ${fmtAge(ageMin)} — pensez à actualiser`
                    : `METAR ${fmtAge(ageMin)} old — consider refreshing`,
            });
        }
    }
    // Message d'une autre station collé à la main (R-02, audit 09/11) : vent et pistes ne sont pas ceux du terrain
    // sélectionné. La substitution automatique par la station la plus proche a déjà son propre avertissement.
    if (parsed?.code && state.requestedIcao && !state.warningMessage
        && String(parsed.code).toUpperCase() !== String(state.requestedIcao).toUpperCase()) {
        if (verdict === 'GO') verdict = 'CAUTION';
        reasons.push({
            level: 'caution',
            icon: 'map-pin-off',
            text: isFr
                ? `Message de la station ${parsed.code} — pistes, traversier et perfs analysés pour ${state.requestedIcao}`
                : `Message from station ${parsed.code} — runway, crosswind and performance analysed for ${state.requestedIcao}`,
        });
    }
    const zoneLbl = ctx?.zone
        ? ` (${ctx.zone}${ctx.classe ? ` · cl. ${ctx.classe}` : ''}${ctx.unknown ? (isFr ? ' · zones indisponibles' : ' · zones unavailable') : ''})`
        : (ctx?.unknown ? (isFr ? ' (zones indisponibles — repli contrôlé)' : ' (zones unavailable — controlled fallback)')
            : (ctx && !ctx.controlled ? (isFr ? ' (classe G)' : ' (class G)') : ''));
    const v = catObj.verdict;
    // Visibilité ou nuages non transmis : VMC non vérifiables, jamais supposées (SERA.5005 ; audit 07/11, R-01).
    if ((gaps.visi || gaps.cloud) && v.level !== 'danger') {
        verdict = 'NO-GO';
        const quoi = gaps.visi && gaps.cloud ? (isFr ? 'visibilité/nuages' : 'visibility/clouds')
            : gaps.visi ? (isFr ? 'visibilité' : 'visibility') : (isFr ? 'nuages' : 'clouds');
        reasons.push({
            level: 'danger',
            icon: 'cloud-off',
            text: parsed.isMetar
                ? (isFr ? `METAR incomplet (${quoi} non transmis) — VMC non vérifiables` : `Incomplete METAR (${quoi} not reported) — VMC cannot be checked`)
                : (isFr ? `Prévision incomplète (${quoi} absents) — VMC non vérifiables` : `Incomplete forecast (${quoi} missing) — VMC cannot be checked`),
        });
    } else if (v.level === 'danger') {
        verdict = 'NO-GO';
        reasons.push({
            level: 'danger',
            icon: 'cloud-fog',
            text: isFr
                ? `Conditions IMC — sous les minima VMC${zoneLbl} (SERA.5005)`
                : `IMC conditions — below VMC minima${zoneLbl} (SERA.5005)`,
        });
    } else if (v.level === 'caution') {
        if (verdict === 'GO') verdict = 'CAUTION';
        reasons.push({
            level: 'caution',
            icon: 'cloud-drizzle',
            text: v.key === 'ctrl_clearance'
                ? (isFr
                    ? `Plafond ${vmc.ceilFt} ft — marge réduite pour rester à 1000 ft sous les nuages (SERA.5001)`
                    : `Ceiling ${vmc.ceilFt} ft — reduced margin to stay 1000 ft below cloud (SERA.5001)`)
                : v.key === 'unctrl_lowceil'
                ? (isFr
                    ? `Plafond ${vmc.ceilFt} ft hors zone contrôlée — « hors nuages » légal (SERA.5005) mais très bas : garde 500 ft de hauteur minimale (SERA.3105)`
                    : `Ceiling ${vmc.ceilFt} ft uncontrolled — “clear of cloud” legal (SERA.5005) but very low: 500 ft minimum-height guard (SERA.3105)`)
                : (isFr
                    ? `Sous les minima VMC de l'espace contrôlé — VFR spécial possible sur clairance (≥ 1500 m, ≥ 600 ft, jour)`
                    : `Below VMC minima in controlled airspace — special VFR possible on clearance (≥ 1500 m, ≥ 600 ft, day)`),
        });
    }
    for (const z of ctx?.zonesRdp || []) {
        if (verdict === 'GO') verdict = 'CAUTION';
        reasons.push({
            level: 'caution',
            icon: 'octagon-alert',
            text: isFr ? `Zone ${z} sur le terrain — vérifier l\u2019activité` : `Area ${z} over the airfield — check its activity`,
        });
    }
    if (vmc?.ceilUnknown && v.level === 'ok') {
        if (verdict === 'GO') verdict = 'CAUTION';
        reasons.push({
            level: 'caution',
            icon: 'cloud-fog',
            text: isFr
                ? 'Couverture BKN/OVC de base non mesurée (station automatique) — plafond inconnu, VMC non confirmées'
                : 'BKN/OVC layer with unmeasured base (automatic station) — ceiling unknown, VMC not confirmed',
        });
    }

    const raw = document.getElementById('tafInput')?.value || '';
    let alerts = [];
    if (parsed.isMetar) {
        alerts = analyzeWeatherAlerts(raw);
    } else {
        const targetH = state.manualTargetHour === null
            ? (new Date().getUTCHours() + new Date().getUTCMinutes() / 60)
            : state.manualTargetHour;
        if (targetH >= parsed.startH && targetH <= parsed.endH) {
            alerts = analyzeForecastAlerts(parsed, targetH);
        }
    }

    const dangerAlerts = alerts.filter(a => a.level === 'danger');
    const warningAlerts = alerts.filter(a => a.level === 'warning');

    if (dangerAlerts.length > 0) {
        if (verdict !== 'NO-GO') verdict = 'NO-GO';
        dangerAlerts.forEach(a => {
            reasons.push({ level: 'danger', icon: a.icon, text: _formatAlertText(a, isFr) });
        });
    }
    if (warningAlerts.length > 0) {
        if (verdict === 'GO') verdict = 'CAUTION';
        warningAlerts.forEach(a => {
            reasons.push({ level: 'caution', icon: a.icon, text: _formatAlertText(a, isFr) });
        });
    }

    const nr = nightReason({
        nightNow, navNight,
        closingMin: flightWin?.status === 'closing' ? flightWin.minutesLeft : null,
        vfrDayOnly: !!getActiveAircraft()?.vfrDayOnly,
    }, isFr);
    if (nr) {
        if (nr.level === 'danger') { verdict = 'NO-GO'; reasons.unshift(nr); }
        else { if (verdict === 'GO') verdict = 'CAUTION'; reasons.push(nr); }
    }

    const perf = getPerformanceData();
    if (perf) {
        const daResult = densityAltitude(perf.elevationFt, perf.qnh, perf.oat);
        if (daResult) {
            const evalDa = evaluateDensityAltitude(daResult.da);
            if (evalDa && evalDa.level !== 'ok') {
                if (verdict === 'GO') verdict = 'CAUTION';
                reasons.push({ level: evalDa.level, icon: 'thermometer-sun', text: evalDa.message });
            }
        }
    }

    const toResult = evaluateTakeoffPerformance(icao);
    if (toResult) {
        if (toResult.level === 'danger') {
            if (verdict !== 'NO-GO') verdict = 'NO-GO';
            reasons.push({ level: 'danger', icon: 'plane-takeoff', text: toResult.message });
        } else if (toResult.level === 'caution' || toResult.level === 'limitative') {
            if (verdict === 'GO') verdict = 'CAUTION';
            reasons.push({ level: 'caution', icon: 'plane-takeoff', text: toResult.message });
        }
    }

    if (state._pressureTrend) {
        const evalPt = evaluatePressureTrend(state._pressureTrend);
        if (evalPt && evalPt.level !== 'ok') {
            if (verdict === 'GO') verdict = 'CAUTION';
            reasons.push({ level: evalPt.level, icon: evalPt.icon, text: evalPt.message });
        }
    }

    if (state._sigmetsUnavailable) {
        if (verdict === 'GO') verdict = 'CAUTION';
        reasons.push({ level: 'caution', icon: 'cloud-off', text: isFr
            ? 'SIGMET indisponibles (échec du chargement) — vérifier sur AEROWEB avant le vol'
            : 'SIGMET unavailable (load failed) — check AEROWEB before flight' });
    }

    if (state._sigmets && state._sigmets.length > 0) {
        // Un SIGMET ne compte que s'il approche le terrain ou la route du plan (M5, audit 27/09) ; sans
        // géométrie exploitable, il est retenu par prudence.
        const routePts = [{ lat, lon }];
        for (const c of (Array.isArray(state.route) ? state.route : [])) {
            const code = String(c).toUpperCase();
            const m = memoGet(code);
            const a = m?.lat == null ? getAirportByICAO(code) : null;
            if ((m?.lat ?? a?.lat) != null) routePts.push({ lat: m?.lat ?? a.lat, lon: m?.lon ?? a.lon });
        }
        const sigAlerts = evaluateSigmetAirmet(state._sigmets, routePts);
        sigAlerts.forEach(a => {
            if (a.level === 'danger') {
                if (verdict !== 'NO-GO') verdict = 'NO-GO';
            } else if (verdict === 'GO') verdict = 'CAUTION';
            reasons.push({ level: a.level, icon: a.icon, text: a.text });
        });
    }

    if (state._freezingLevel != null) {
        const nuageStr = parsed.base?.nuage?.[0]?.val || '';
        const tempStr = parsed.base?.temp?.[0]?.val || '';
        const tM = tempStr.match(/(-?\d+)\s*°C\s*\/\s*(-?\d+)\s*°C/);
        const tempC = tM ? parseInt(tM[1], 10) : null;
        const tdC = tM ? parseInt(tM[2], 10)
            : (typeof state._freezingDewC === 'number' ? state._freezingDewC : null);
        const icing = evaluateIcingRisk(state._freezingLevel, nuageStr, tempC, tdC);
        if (icing && icing.level !== 'ok') {
            if (icing.level === 'danger') {
                if (verdict !== 'NO-GO') verdict = 'NO-GO';
            } else if (verdict === 'GO') verdict = 'CAUTION';
            reasons.push({ level: icing.level, icon: 'snowflake', text: icing.message });
        }
    }

    const tdM = (parsed.base?.temp?.[0]?.val || '').match(/(-?\d+)\s*°C\s*\/\s*(-?\d+)\s*°C/);
    const carb = tdM ? carbIcingReason(parseInt(tdM[1], 10), parseInt(tdM[2], 10), isFr) : null;
    if (carb) {
        if (verdict === 'GO') verdict = 'CAUTION';
        reasons.push(carb);
    }

    const windStrs = tafWindCandidatesAt(parsed, parsed.isMetar ? null : _targetHour());
    const xr = crosswindReason(windStrs, apt?.runways, getDeclinationForIcao(icao), getActiveAircraft()?.xwindLimitKt, isFr, contextePistes(icao, apt));
    if (xr) {
        reasons.push(xr);
        if (xr.level === 'danger') verdict = 'NO-GO';
        else if (verdict === 'GO') verdict = 'CAUTION';
    }
    const _light = isLightTheme();
    const colors = {
        'GO': _light ? '#0E7C4A' : '#86EFAC',
        'CAUTION': _light ? '#A84C06' : '#FBBF24',
        'NO-GO': _light ? '#B91C1C' : '#EF6464',
    };

    const cat = (gaps.visi || gaps.cloud || (vmc?.ceilUnknown && v.level === 'ok')) && v.level !== 'danger' ? 'UNKNOWN' : catObj.cat;
    const acv = getActiveAircraft();
    const aircraftName = acv ? `${acv.name || ''}${acv.registration ? ` (${acv.registration})` : ''}`.trim() : '';
    return { verdict, reasons: sortReasons(reasons), color: colors[verdict] || '#94A3B8', cat, aircraftName };
}
// Nuit aéronautique (règlement (UE) 923/2012, art. 2) : NO-GO ; « fin de journée proche » n'existe que de jour.
export function nightReason({ nightNow = false, navNight = false, closingMin = null, vfrDayOnly = false } = {}, isFr = true) {
    if (nightNow || navNight) {
        const quoi = nightNow
            ? (isFr ? 'Nuit aéronautique' : 'Aeronautical night')
            : (isFr ? 'Arrivée de nuit' : 'Night arrival');
        return {
            level: 'danger',
            icon: 'moon',
            night: true,
            text: vfrDayOnly
                ? (isFr ? `${quoi} — avion limité au VFR de jour (manuel de vol)` : `${quoi} — aircraft limited to day VFR (flight manual)`)
                : (isFr ? `${quoi} — qualification nuit requise` : `${quoi} — night rating required`),
        };
    }
    if (Number.isFinite(closingMin) && closingMin >= 1) {
        return {
            level: 'caution',
            icon: 'sunset',
            text: isFr ? `Fin de journée proche (${closingMin} min avant la nuit)` : `Daylight ending soon (${closingMin} min before night)`,
        };
    }
    return null;
}
function _targetHour() {
    return state.manualTargetHour === null || state.manualTargetHour === undefined
        ? (new Date().getUTCHours() + new Date().getUTCMinutes() / 60)
        : state.manualTargetHour;
}
export function crosswindReason(windStrs, runways, declination, xwindLimitKt, isFr = true, fermees = null) {
    const list = (Array.isArray(windStrs) ? windStrs : [windStrs]).filter(Boolean);
    if (!list.length || !Array.isArray(runways) || !runways.length) return null;
    const dec = Number.isFinite(declination) ? declination : 0;
    const rwyData = selectBestRunway(runways, parseWindLoose(list[0]), null, dec, fermees);
    if (!rwyData?.active) return null;
    const w = worstRunwayWind(list, rwyData.active.hdg, dec);
    if (!w) return null;
    const xw = Math.round(w.crosswindKt * 10) / 10;
    const xwT = xwindThresholds(xwindLimitKt);
    if (xw < xwT.caution) return null;
    const rwy = rwyData.active.name;
    const lim = xwT.limit ? (isFr ? ` (limite avion ${xwT.limit} kt)` : ` (aircraft limit ${xwT.limit} kt)`) : '';
    const src = w.crossFrom || w;
    const kt = Math.round(xw);
    let text;
    if (src.variable) {
        text = isFr
            ? `Vent variable VRB — traversier pris à 100 % (${kt} kt) sur ${rwy}${lim}`
            : `Variable wind VRB — crosswind taken at 100% (${kt} kt) on ${rwy}${lim}`;
    } else if (src.sector) {
        const sec = `${String(src.sector.from).padStart(3, '0')}V${String(src.sector.to).padStart(3, '0')}`;
        text = isFr
            ? `Vent traversier ${kt} kt sur ${rwy} (secteur ${sec}, rafales comprises)${lim} — vérifiez les limites avion`
            : `Crosswind ${kt} kt on ${rwy} (sector ${sec}, gusts included)${lim} — check aircraft limits`;
    } else {
        text = isFr
            ? `Vent traversier ${kt} kt sur ${rwy}${lim} — vérifiez les limites avion`
            : `Crosswind ${kt} kt on ${rwy}${lim} — check aircraft limits`;
    }
    return { level: xw >= xwT.danger ? 'danger' : 'caution', icon: 'wind', text, crosswindKt: xw, runway: rwy };
}
export function xwindThresholds(xwindLimitKt) {
    const limit = Number.isFinite(xwindLimitKt) && xwindLimitKt > 0 ? xwindLimitKt : null;
    return {
        limit,
        caution: limit ? Math.min(12, Math.round(limit * 0.8)) : 12,
        danger: limit ?? 15,
    };
}

let _trendIcao = null;

export async function refreshPressureTrend(icao) {
    if (!icao || icao === _trendIcao && state._pressureTrend) return;
    _trendIcao = icao;
    state._pressureTrend = null;
    const trend = await fetchPressureTrend(icao);
    if (trend && _trendIcao === icao) {
        state._pressureTrend = trend;

        renderGoNoGo();
    }
}

let _sigmetIcao = null;
let _sigmetCoords = null;

export async function refreshSigmet(lat, lon, icao) {
    if (lat == null || lon == null) return;
    const key = `${lat.toFixed(1)},${lon.toFixed(1)}`;
    if (icao === _sigmetIcao && _sigmetCoords === key && state._sigmets) return;
    _sigmetIcao = icao;
    _sigmetCoords = key;
    state._sigmets = null;
    const sigmets = await fetchSigmetAirmet(lat, lon);
    if (_sigmetIcao === icao) {
        state._sigmetsUnavailable = sigmets == null;
        state._sigmets = sigmets;
        document.dispatchEvent(new CustomEvent('sigmets-updated', { detail: sigmets }));
        renderGoNoGo();
    }
}

let _freezingIcao = null;

export async function refreshFreezingLevel(icao) {
    if (!icao || icao === _freezingIcao && state._freezingLevel != null) return;
    _freezingIcao = icao;
    state._freezingLevel = null;
    state._freezingDewC = null;
    const fl = await fetchFreezingLevel(icao);
    if (fl && _freezingIcao === icao) {
        state._freezingLevel = fl.altFt;
        state._freezingDewC = fl.dewPointC;
        renderGoNoGo();
    }
}

let _ctxIcao = null;
export async function refreshAirspaceCtx(icao) {
    if (!icao) return;
    const apt = getAirportByICAO(icao);
    const memo = memoGet(icao);
    const lat = memo?.lat ?? apt?.lat ?? null;
    const lon = memo?.lon ?? apt?.lon ?? null;
    if (lat == null || lon == null) { _ctxIcao = null; state._airspaceCtx = null; return; }
    if (icao === _ctxIcao && state._airspaceCtx) return;
    _ctxIcao = icao;
    state._airspaceCtx = null;
    let ctx = null;
    try { ctx = await airspaceContextFor(icao, lat, lon); } catch {  }
    if (_ctxIcao !== icao) return;
    let isNight = false;
    try { isNight = ['night', 'before'].includes(computeFlightWindow(lat, lon)?.status); } catch {  }
    state._airspaceCtx = {
        zone: ctx?.zone ?? null,
        classe: ctx?.classe ?? '',
        controlled: !!ctx?.controlled,
        unknown: !!ctx?.unknown,
        zonesRdp: Array.isArray(ctx?.zonesRdp) ? ctx.zonesRdp : [],
        isNight,
    };
    renderGoNoGo();
    document.dispatchEvent(new CustomEvent('airspace-ctx-updated', { detail: state._airspaceCtx }));
}

// Motifs dépliés par le pilote : le bandeau se redessine souvent (SIGMET, tendance QNH, thème).
const _motifsOuverts = new Set();

// Phrase lue par le lecteur d'écran : le verdict et les titres de ses raisons, sans les détails.
export function phraseVerdict(result, isFr = true) {
    if (!result) return '';
    const libelle = result.verdict === 'CAUTION' ? (isFr ? 'PRUDENCE' : 'CAUTION') : result.verdict;
    const raisons = result.reasons || [];
    const bloquantes = raisons.filter(r => r.level === 'danger').length;
    if (!raisons.length) return `Verdict ${libelle}.`;
    const titres = raisons.map(r => splitReason(r.text).titre).join(', ');
    const n = raisons.length;
    const compte = isFr
        ? `${n} raison${n > 1 ? 's' : ''}${bloquantes ? `, dont ${bloquantes} bloquante${bloquantes > 1 ? 's' : ''}` : ''}`
        : `${n} reason${n > 1 ? 's' : ''}${bloquantes ? `, ${bloquantes} blocking` : ''}`;
    return `Verdict ${libelle}${isFr ? ' : ' : ': '}${compte}. ${titres}.`;
}

// Le bandeau n'est plus une zone d'annonce : redessiné à chaque SIGMET ou tendance QNH,
// il faisait relire tout son contenu. On n'annonce que si le verdict ou ses raisons changent.
let _derniereAnnonce = '';
function annoncerVerdict(result, isFr) {
    const phrase = phraseVerdict(result, isFr);
    if (!phrase || phrase === _derniereAnnonce) return;
    _derniereAnnonce = phrase;
    const zone = document.getElementById('sr-announcements');
    if (zone) zone.textContent = phrase;
}

export function renderGoNoGo() {
    const container = document.getElementById('go-nogo-banner');
    if (!container) return;

    const result = evaluateGoNoGo();
    const isFr = state.lang === 'fr';

    if (!result) {
        container.style.display = 'none';
        return;
    }

    const icons = {
        'GO': 'check-circle',
        'CAUTION': 'alert-triangle',
        'NO-GO': 'x-octagon',
    };

    const verdictLabels = {
        'GO': isFr ? 'GO — Vous pouvez voler' : 'GO — You can fly',
        'CAUTION': isFr ? 'PRUDENCE — Vol possible, soyez vigilant' : 'CAUTION — Flying possible, stay alert',
        'NO-GO': isFr ? 'NO-GO — Vol déconseillé/interdit' : 'NO-GO — Flight not recommended/prohibited',
    };

    let reasonsHtml = '';
    if (result.reasons.length > 0) {
        // Lecture en deux temps : le motif en couleur, son détail atténué en dessous (2 lignes,
        // dépliable d'un toucher). Les motifs arrivent déjà triés, bloquants en tête (sortReasons).
        reasonsHtml = '<ul class="go-nogo-reasons">';
        result.reasons.forEach(r => {
            const { titre, detail } = splitReason(r.text);
            const niv = r.level === 'danger' ? 'bad' : 'warn';
            reasonsHtml += detail
                ? `<li class="go-nogo-reason go-nogo-reason--${niv}"><button type="button" class="go-nogo-reason-btn" data-titre="${escapeHtml(titre)}" aria-expanded="${_motifsOuverts.has(titre)}">
                    <span class="go-nogo-reason-dot" aria-hidden="true"></span>
                    <span class="go-nogo-reason-txt"><span class="go-nogo-reason-titre">${escapeHtml(titre)}</span><span class="sr-only"> — </span><span class="go-nogo-reason-detail">${escapeHtml(detail)}</span></span>
                </button></li>`
                : `<li class="go-nogo-reason go-nogo-reason--${niv}"><span class="go-nogo-reason-row">
                    <span class="go-nogo-reason-dot" aria-hidden="true"></span>
                    <span class="go-nogo-reason-txt"><span class="go-nogo-reason-titre">${escapeHtml(titre)}</span></span>
                </span></li>`;
        });
        reasonsHtml += '</ul>';
    } else if (result.verdict === 'GO') {
        reasonsHtml = `<div style="margin-top:6px; padding:6px 8px; font-size:var(--fs-legende); color:rgba(74,222,128,0.9); display:flex; align-items:center; gap:6px;">
            <span style="width:6px; height:6px; border-radius:50%; background:var(--c-ok); flex-shrink:0;"></span>
            ${isFr ? 'Tous les paramètres sont au vert.' : 'All parameters are green.'}
        </div>`;
    }

    container.innerHTML = `
        <div class="go-nogo-content" style="display:flex; flex-direction:column; height:100%;" title="${isFr ? 'Verdict établi en fonction de vos réglages des minimums VFR.' : 'Verdict based on your VFR minima settings.'}">
            <div class="go-nogo-verdict-block" style="display:flex; flex-direction:column; align-items:center; gap:4px; padding-top:12px; padding-bottom:8px;">
                <div class="go-nogo-icon" style="width:53px; height:53px; border-radius:50%; background:${result.color}22; border:3px solid ${result.color}; display:flex; align-items:center; justify-content:center;">
                    <i data-lucide="${icons[result.verdict]}" style="width:29px; height:29px; color:${result.color};"></i>
                </div>
                <div style="font-size:var(--fs-titre); font-weight:900; color:${result.color}; letter-spacing:1px; line-height:1;">${result.verdict === 'CAUTION' && isFr ? 'PRUDENCE' : result.verdict}</div>
                <div style="font-size:var(--fs-legende); color:var(--text-muted); text-align:center; line-height:1.2;">${verdictLabels[result.verdict]}</div>
                <div class="go-nogo-aircraft" style="font-size:var(--fs-legende); color:var(--text-color); text-align:center; line-height:1.2;">${isFr ? 'Avion' : 'Aircraft'} : <strong>${escapeHtml(result.aircraftName || '—')}</strong></div>
            </div>
            ${reasonsHtml}
            <button type="button" id="go-nogo-prep" class="go-nogo-prep" hidden></button>
            <button id="go-nogo-config" class="go-nogo-config-btn" title="${isFr ? 'Réglages des Minimums VFR' : 'VFR minima settings'}" style="background:none; border:none; cursor:pointer; padding:3px; border-radius:6px; color:var(--text-muted); display:flex; align-items:center; margin-left:auto; margin-top:auto; align-self:flex-end;">
                <i data-lucide="settings" style="width:16px;height:16px;"></i>
            </button>
        </div>
    `;
    container.style.background = result.color + '15';
    container.style.borderColor = result.color;
    container.style.borderLeftWidth = '5px';
    container.style.display = 'flex';
    if (window.lucide) window.lucide.createIcons({ root: container });

    annoncerVerdict(result, isFr);
    container.querySelector('#go-nogo-config')?.addEventListener('click', openThresholdsModal);
    container.querySelectorAll('.go-nogo-reason-btn').forEach(b => b.addEventListener('click', () => {
        const ouvert = b.getAttribute('aria-expanded') !== 'true';
        b.setAttribute('aria-expanded', String(ouvert));
        if (ouvert) _motifsOuverts.add(b.dataset.titre); else _motifsOuverts.delete(b.dataset.titre);
    }));
    syncBriefingNav();
}

// « Conditions IMC — sous les minima VMC (…) » → titre « Conditions IMC », détail « sous les minima… ».
// Sans tiret long, ou si le titre serait trop long pour se lire d'un coup d'œil, tout reste en titre.
export function splitReason(text) {
    const s = String(text ?? '');
    const k = s.indexOf(' — ');
    if (k > 0 && k <= 70) return { titre: s.slice(0, k).trim(), detail: s.slice(k + 3).trim() };
    return { titre: s, detail: '' };
}

function _formatAlertText(alert, isFr) {
    if (alert.category === 'phenomenon') return alert.title;
    let unit = '';
    if (alert.category === 'ceiling') unit = ' ft';
    else if (alert.category === 'visibility') unit = ' m';
    else if (alert.category === 'wind' || alert.category === 'gusts') unit = ' kt';
    return alert.value !== null ? `${alert.title}: ${alert.value}${unit}` : alert.title;
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('fleet-changed', () => { try { renderGoNoGo(); } catch { } });
}
