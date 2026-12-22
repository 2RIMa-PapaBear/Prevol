import { state, parseVisiToMeters, getCeiling, memoGet, getFlightCategory, findActiveValueAtHour, escapeHtml, heureTafCourante } from './core.js';
import { airspaceContextFor } from './vfr-minima.js';
import { selectBestRunway, contextePistes } from './engine.js';
import { parseWindLoose, hasUnmeasuredCeiling, metarDataGaps } from './metar.js';
import { analyzeWeatherAlerts, analyzeForecastAlerts, openThresholdsModal, getThresholds } from './weather.js';
import { getAirportByICAO } from './terrains.js';
import { getPerformanceData, densityAltitude, evaluateDensityAltitude, qnhEtTemperature } from './density-altitude.js';
import { computeFlightWindow } from './flight-window.js';
import { heureReferenceVol } from './notam-hazards.js';
import { fetchPressureTrend, evaluatePressureTrend } from './pressure-trend.js';
import { evaluateSigmetAirmet, sigmetsDeSecours } from './sigmet.js';
import { fetchSigmetAirmet } from './sigmet.js';
import { getDeclinationForIcao } from './magvar.js';
import { evaluateIcingRisk, fetchFreezingLevel, isothermeNecessaire } from './freezing-level.js';
import { evaluateTakeoffPerformance, ftToMNeed } from './takeoff-performance.js';
import { getLastMetarObsMs, metarAgeMin, metarObsTimeMs, ageLevel, fmtAge, aRecharger, RECHARGE_MS } from './data-age.js';
import { getActiveAircraft } from './aircraft-fleet.js';
import { isLightTheme } from './night-mode.js';
import { carbIcingReason } from './carb-icing.js';
import { syncBriefingNav } from './briefing-nav.js';
import { ventUtilisable, ventEnMetar, heureUtc } from './vent-mesure.js';
import { pointsAVenir } from './vent-prevu.js';
import { tafWindCandidatesAt, worstRunwayWind } from './wind-components.js';
// Raisons bloquantes d'abord, ordre d'origine conservé à gravité égale.
export function sortReasons(reasons) {
    return reasons
        .map((r, i) => [r, i])
        .sort((a, b) => (b[0].level === 'danger') - (a[0].level === 'danger') || a[1] - b[1])
        .map(([r]) => r);
}
export function verdictDesRaisons(reasons) {
    if (reasons.some(r => r.level === 'danger')) return 'NO-GO';
    return reasons.length ? 'CAUTION' : 'GO';
}
export function performancesNonVerifiees(parsed, icao, isFr) {
    const { qnh, oat } = qnhEtTemperature(parsed);
    const quoi = qnh == null && oat == null ? (isFr ? 'QNH et température absents' : 'QNH and temperature missing')
        : qnh == null ? (isFr ? 'QNH absent' : 'QNH missing') : (isFr ? 'température absente' : 'temperature missing');
    const cause = !parsed.isMetar
        ? (isFr ? 'un TAF ne donne pas le QNH, consultez le METAR' : 'a TAF gives no QNH, check the METAR')
        : qnh != null && oat != null
        ? (isFr ? `QNH et température mesurés à ${parsed.code}, pas à ${icao}` : `QNH and temperature measured at ${parsed.code}, not at ${icao}`)
        : (isFr ? `${quoi} du METAR` : `${quoi} from the METAR`);
    return { level: 'caution', icon: 'thermometer-sun', text: isFr
        ? `Densité-altitude et décollage non vérifiés — ${cause}`
        : `Density altitude and takeoff not checked — ${cause}` };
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
            ? heureTafCourante(parsed)
            : state.manualTargetHour;
        visiStr = findActiveValueAtHour(parsed.base?.visi, targetH);
        nuageStr = findActiveValueAtHour(parsed.base?.nuage, targetH);
    }
    // Visibilité absente = inconnue, jamais 10 km supposés : pas de faux GO sur une donnée manquante.
    let visiM = visiStr ? parseVisiToMeters(visiStr) : null;
    let ceilHund = getCeiling(nuageStr || '');
    let ceilUnknown = hasUnmeasuredCeiling(nuageStr || '');
    let pireTempo = false;
    let horsValidite = false;
    if (!parsed.isMetar) {
        const hv = state.manualTargetHour === null ? heureTafCourante(parsed) : state.manualTargetHour;
        horsValidite = Number.isFinite(parsed.startH) && Number.isFinite(parsed.endH) && (hv < parsed.startH || hv >= parsed.endH);
        // Pire cas à l'heure visée (R11) : ancienne valeur d'un BECMG en cours, TEMPO et PROB actifs.
        const h = state.manualTargetHour === null ? heureTafCourante(parsed) : state.manualTargetHour;
        const couvre = (b) => b && h >= b.start && h < b.end;
        for (const b of (parsed.base?.visi || []).filter(b => b.val && couvre(b))) {
            const m = parseVisiToMeters(b.val);
            if (m != null && visiM != null && m < visiM) visiM = m;
        }
        for (const b of (parsed.base?.nuage || []).filter(b => b.val && couvre(b))) {
            const c = getCeiling(b.val);
            if (c < ceilHund) ceilHund = c;
            if (hasUnmeasuredCeiling(b.val)) ceilUnknown = true;
        }
        for (const t of (parsed.tempo || []).filter(couvre)) {
            const m = t.visi ? parseVisiToMeters(t.visi) : null;
            if (m != null && visiM != null && m < visiM) { visiM = m; pireTempo = true; }
            const c = t.nuage ? getCeiling(t.nuage) : 999;
            if (c < ceilHund) { ceilHund = c; pireTempo = true; }
            if (t.nuage && hasUnmeasuredCeiling(t.nuage)) ceilUnknown = true;
        }
    }
    const catObj = getFlightCategory(visiM, ceilHund, ctx ?? undefined);
    const ceilFt = ceilHund >= 999 ? null : ceilHund * 100;
    return { catObj, visiM, ceilFt, ceilUnknown, pireTempo, horsValidite, gaps: metarDataGaps(visiStr, nuageStr) };
}

// Instant où se juge la nuit : l'heure choisie sur le TAF, sinon le départ prévu du plan de nav,
// sinon maintenant. Un TAF regardé pour 19 h de novembre est jugé de nuit, même consulté à 14 h.
export function _heureReferenceNuit(parsed, nowMs = Date.now()) {
    return new Date(heureReferenceVol(nowMs, parsed, state.manualTargetHour, state.planDepartHour));
}

// Terrain, fenêtre jour/nuit et contexte d'espace aérien du message affiché (communs au verdict et au dossier).
function _vmcContext(parsed, icao) {
    const memo = memoGet(parsed.code);
    const apt = getAirportByICAO(icao);
    const lat = memo?.lat ?? apt?.lat ?? null;
    const lon = memo?.lon ?? apt?.lon ?? null;
    const flightWin = (lat != null && lon != null) ? computeFlightWindow(lat, lon, _heureReferenceNuit(parsed)) : null;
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
    if (level === 'ok') return vmc.ceilUnknown ? 'plafond_inconnu' : 'ok';
    return level === 'caution' ? 'caution' : 'unverified';
}

export function evaluateGoNoGo() {
    const parsed = state.lastParsed;
    if (!parsed) return null;

    const isFr = state.lang === 'fr';
    const icao = state.requestedIcao || parsed.code;
    const reasons = [];

    const { apt, lat, lon, flightWin, nightNow, navNight, ctx } = _vmcContext(parsed, icao);
    const vmc = _currentVmc(ctx);
    const gaps = vmc?.gaps ?? { visi: true, cloud: true };
    const catObj = vmc?.catObj ?? { cat: 'UNKNOWN', verdict: { vmc: 'UNKNOWN', level: 'unknown', key: 'unknown' } };
    if (parsed.isMetar) {
        const rawTxt = (typeof document !== 'undefined' ? document.getElementById('tafInput')?.value : '') || '';
        const obsMs = metarObsTimeMs(rawTxt) ?? getLastMetarObsMs();
        const ageMin = obsMs != null ? metarAgeMin(obsMs) : null;
        const lvl = ageLevel(ageMin);
        if (lvl === 'old') {
            reasons.push({
                level: 'danger',
                icon: 'clock-alert',
                text: isFr
                    ? `METAR périmé (observé il y a ${fmtAge(ageMin)}) — actualisez avant toute décision`
                    : `Stale METAR (observed ${fmtAge(ageMin)} ago) — refresh before deciding`,
            });
        } else if (lvl === 'aging') {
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
        reasons.push({
            level: 'caution',
            icon: 'map-pin-off',
            text: isFr
                ? `Message de la station ${parsed.code} — pistes et traversier analysés pour ${state.requestedIcao}`
                : `Message from station ${parsed.code} — runway and crosswind analysed for ${state.requestedIcao}`,
        });
    }
    const zoneLbl = ctx?.zone
        ? ` (${ctx.zone}${ctx.classe ? ` · cl. ${ctx.classe}` : ''}${ctx.unknown ? (isFr ? ' · zones indisponibles' : ' · zones unavailable') : ''})`
        : (ctx?.unknown ? (isFr ? ' (zones indisponibles — repli contrôlé)' : ' (zones unavailable — controlled fallback)')
            : (ctx && !ctx.controlled ? (isFr ? ' (classe G)' : ' (class G)') : ''));
    const v = catObj.verdict;
    // Visibilité ou nuages non transmis : VMC non vérifiables, jamais supposées (SERA.5005 ; audit 07/11, R-01).
    if ((gaps.visi || gaps.cloud) && v.level !== 'danger') {
        const quoi = gaps.visi && gaps.cloud ? (isFr ? 'visibilité/nuages' : 'visibility/clouds')
            : gaps.visi ? (isFr ? 'visibilité' : 'visibility') : (isFr ? 'nuages' : 'clouds');
        reasons.push({
            level: 'danger',
            icon: 'cloud-off',
            text: vmc?.horsValidite
                ? (isFr ? 'Heure visée hors de la période de validité du TAF — VMC non vérifiables' : 'Target time outside the TAF validity period — VMC cannot be checked')
                : parsed.isMetar
                ? (isFr ? `METAR incomplet (${quoi} non transmis) — VMC non vérifiables` : `Incomplete METAR (${quoi} not reported) — VMC cannot be checked`)
                : (isFr ? `Prévision incomplète (${quoi} absents) — VMC non vérifiables` : `Incomplete forecast (${quoi} missing) — VMC cannot be checked`),
        });
    } else if (v.level === 'danger') {
        reasons.push({
            level: 'danger',
            icon: 'cloud-fog',
            text: isFr
                ? `Conditions IMC${vmc?.pireTempo ? ' en TEMPO/PROB' : ''} — sous les minima VMC${zoneLbl} (SERA.5005)`
                : `IMC conditions${vmc?.pireTempo ? ' in TEMPO/PROB' : ''} — below VMC minima${zoneLbl} (SERA.5005)`,
        });
    } else if (v.level === 'caution') {
        reasons.push({
            level: 'caution',
            icon: 'cloud-drizzle',
            text: v.key === 'ctrl_clearance'
                ? (isFr
                    ? `Plafond ${vmc.ceilFt} ft — marge réduite pour rester à 1000 ft sous les nuages (SERA.5001)`
                    : `Ceiling ${vmc.ceilFt} ft — reduced margin to stay 1000 ft below cloud (SERA.5001)`)
                : v.key === 'unctrl_lowceil'
                ? (isFr
                    ? `Plafond ${vmc.ceilFt} ft hors zone contrôlée — « hors nuages » légal (SERA.5005) mais très bas : gardez 500 ft de hauteur minimale (SERA.3105)`
                    : `Ceiling ${vmc.ceilFt} ft uncontrolled — “clear of cloud” legal (SERA.5005) but very low: 500 ft minimum-height guard (SERA.3105)`)
                : (isFr
                    ? `Sous les minima VMC de l'espace contrôlé — VFR spécial possible sur clairance (≥ 1500 m, ≥ 600 ft, jour)`
                    : `Below VMC minima in controlled airspace — special VFR possible on clearance (≥ 1500 m, ≥ 600 ft, day)`),
        });
    }
    for (const z of ctx?.zonesRdp || []) {
        reasons.push({
            level: 'caution',
            icon: 'octagon-alert',
            text: isFr ? `Zone ${z} sur le terrain — vérifier l\u2019activité` : `Area ${z} over the airfield — check its activity`,
        });
    }
    if (vmc?.ceilUnknown && v.level === 'ok') {
        reasons.push({
            level: 'caution',
            icon: 'cloud-fog',
            text: isFr
                ? 'Couverture BKN/OVC de base non mesurée (station automatique) — plafond inconnu, VMC non confirmées'
                : 'BKN/OVC layer with unmeasured base (automatic station) — ceiling unknown, VMC not confirmed',
        });
    }

    const raw = (typeof document !== 'undefined' ? document.getElementById('tafInput')?.value : '') || '';
    let alerts = [];
    if (parsed.isMetar) {
        alerts = analyzeWeatherAlerts(raw);
    } else {
        const targetH = state.manualTargetHour === null
            ? heureTafCourante(parsed)
            : state.manualTargetHour;
        if (targetH >= parsed.startH && targetH < parsed.endH) {
            alerts = analyzeForecastAlerts(parsed, targetH);
        }
    }

    const dangerAlerts = alerts.filter(a => a.level === 'danger');
    const warningAlerts = alerts.filter(a => a.level === 'warning');

    dangerAlerts.forEach(a => {
        reasons.push({ level: 'danger', icon: a.icon, text: _formatAlertText(a, isFr) });
    });
    warningAlerts.forEach(a => {
        reasons.push({ level: 'caution', icon: a.icon, text: _formatAlertText(a, isFr) });
    });

    const nr = nightReason({
        nightNow, navNight,
        closingMin: flightWin?.status === 'closing' ? flightWin.minutesLeft : null,
        vfrDayOnly: !!getActiveAircraft()?.vfrDayOnly,
        qualifNuit: qualifNuitPilote(),
    }, isFr);
    if (nr?.level === 'danger') reasons.unshift(nr);
    else if (nr) reasons.push(nr);

    const toResult = evaluateTakeoffPerformance(icao);
    const pisteJugee = !!toResult && toResult.level !== 'unknown';
    const perf = getPerformanceData();
    if (!perf) reasons.push(performancesNonVerifiees(parsed, icao, isFr));
    if (perf?.elevUnknown) {
        reasons.push({ level: 'caution', icon: 'mountain', text: isFr
            ? 'Altitude du terrain inconnue — densité-altitude et distances de décollage non calculées'
            : 'Airfield elevation unknown — density altitude and takeoff distances not computed' });
    }
    if (perf) {
        const daResult = densityAltitude(perf.elevationFt, perf.qnh, perf.oat);
        if (daResult) {
            const evalDa = evaluateDensityAltitude(daResult.da);
            if (evalDa && evalDa.level !== 'ok') {
                // Une raison rouge donne toujours NO-GO. Quand la longueur de piste est connue, les distances
                // de décollage jugent la piste : la densité-altitude reste alors une prudence.
                const level = evalDa.level === 'danger' && !pisteJugee ? 'danger' : 'caution';
                const suite = level === 'danger' ? (isFr ? ', longueur de piste inconnue' : ', runway length unknown') : '';
                reasons.push({ level, icon: 'thermometer-sun', text: evalDa.message + suite });
            }
        }
    }
    if (toResult?.level === 'unknown') {
        reasons.push({ level: 'caution', icon: 'plane-takeoff', text: isFr
            ? `Longueur de piste inconnue — décollage non vérifié (roulement estimé ${ftToMNeed(toResult.groundRoll)} m)`
            : `Runway length unknown — takeoff not checked (estimated roll ${ftToMNeed(toResult.groundRoll)} m)` });
    }

    if (toResult) {
        if (toResult.level === 'danger') {
            reasons.push({ level: 'danger', icon: 'plane-takeoff', text: toResult.message });
        } else if (toResult.level === 'caution' || toResult.level === 'limitative') {
            reasons.push({ level: 'caution', icon: 'plane-takeoff', text: toResult.message });
        }
    }

    if (state._pressureTrend) {
        const evalPt = evaluatePressureTrend(state._pressureTrend);
        if (evalPt && evalPt.level !== 'ok') {
            // Raison rouge (baisse d'au moins 3 hPa/h) : NO-GO, comme toute raison rouge.
            reasons.push({ level: evalPt.level, icon: evalPt.icon, text: evalPt.message });
        }
    }

    if (state._sigmetsUnavailable) {
        reasons.push({ level: 'caution', icon: 'cloud-off', text: isFr
            ? 'SIGMET indisponibles (échec du chargement) — vérifier sur AEROWEB avant le vol'
            : 'SIGMET unavailable (load failed) — check AEROWEB before flight' });
    }

    if (sigmetsDeSecours(state._sigmets)) {
        reasons.push({ level: 'caution', icon: 'cloud-off', text: isFr
            ? 'AEROWEB injoignable : SIGMET d\u2019une source de secours, sans AIRMET ni GAMET — vérifier sur aviation.meteo.fr avant le vol'
            : 'AEROWEB unreachable: SIGMET from a backup source, without AIRMET or GAMET — check aviation.meteo.fr before flight' });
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
        const planNav = state._lastNavPlan?.plan;
        const altVolFt = Math.max(0, ...[planNav?.cruiseAltFt, ...(planNav?.legCruiseFt || [])].filter(Number.isFinite));
        const sigAlerts = evaluateSigmetAirmet(state._sigmets, routePts, undefined, undefined, altVolFt);
        sigAlerts.forEach(a => {
            reasons.push({ level: a.level, icon: a.icon, text: a.text });
        });
    }

    reasons.push(...icingReasons(parsed, parsed.isMetar ? null : _targetHour(), isFr));

    const tdM = (parsed.base?.temp?.[0]?.val || '').match(/(-?\d+)\s*°C\s*\/\s*(-?\d+)\s*°C/);
    const carb = tdM ? carbIcingReason(parseInt(tdM[1], 10), parseInt(tdM[2], 10), isFr) : null;
    if (carb) reasons.push(carb);

    const windStrs = tafWindCandidatesAt(parsed, parsed.isMetar ? null : _targetHour());
    const xr = crosswindReason(windStrs, apt?.runways, getDeclinationForIcao(icao, { lat, lon }), getActiveAircraft()?.xwindLimitKt, isFr, contextePistes(icao, apt), state.forcedRunway);
    if (xr) reasons.push(xr);
    if (parsed.isMetar && !windStrs.length) {
        reasons.push({ level: 'caution', icon: 'wind', text: isFr
            ? 'Vent absent du METAR — traversier et rafales non vérifiés'
            : 'Wind missing from the METAR — crosswind and gusts not checked' });
    }
    if (parsed.isMetar && ventUtilisable(state._ventMesure, icao, parsed.code)) {
        const vm = measuredWindReason(state._ventMesure, apt?.runways, getDeclinationForIcao(icao, { lat, lon }),
            getActiveAircraft()?.xwindLimitKt, getThresholds(), isFr, contextePistes(icao, apt), state.forcedRunway);
        if (vm) reasons.push(vm);
    }
    if (parsed.isMetar) {
        const vp = forecastWindReason(pointsAVenir(state._ventPrevu, icao, parsed.code), apt?.runways, getDeclinationForIcao(icao, { lat, lon }),
            getActiveAircraft()?.xwindLimitKt, getThresholds(), isFr, contextePistes(icao, apt), state.forcedRunway);
        if (vp) reasons.push(vp);
    }
    const verdict = verdictDesRaisons(reasons);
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
// Réglage du pilote « qualifié VFR de nuit », décoché par défaut, gardé sur l'appareil et synchronisé.
export const CLE_QUALIF_NUIT = 'pilote-qualif-nuit';
export function qualifNuitPilote() {
    try { return globalThis.localStorage?.getItem(CLE_QUALIF_NUIT) === '1'; } catch { return false; }
}
export function setQualifNuitPilote(oui) {
    try {
        if (oui) globalThis.localStorage?.setItem(CLE_QUALIF_NUIT, '1');
        else globalThis.localStorage?.removeItem(CLE_QUALIF_NUIT);
    } catch { }
}
// Nuit aéronautique (règlement (UE) 923/2012, art. 2) : NO-GO, sauf pilote qualifié VFR de nuit sur un avion
// autorisé de nuit (PRUDENCE) ; « fin de journée proche » n'existe que de jour.
export function nightReason({ nightNow = false, navNight = false, closingMin = null, vfrDayOnly = false, qualifNuit = false } = {}, isFr = true) {
    if (nightNow || navNight) {
        const quoi = nightNow
            ? (isFr ? 'Nuit aéronautique' : 'Aeronautical night')
            : (isFr ? 'Départ, arrivée ou réserve de nuit' : 'Night departure, arrival or reserve');
        if (qualifNuit && !vfrDayOnly) {
            return {
                level: 'caution',
                icon: 'moon',
                night: true,
                text: isFr
                    ? `${quoi} — vol VFR de nuit : réserve 45 min (NCO.OP.125), 1 500 ft au-dessus du point le plus haut à 8 km, 2 000 ft en montagne ; plan de vol si vous volez de nuit hors des abords (CTR, ou 12 km)`
                    : `${quoi} — night VFR flight: 45 min reserve (NCO.OP.125), 1,500 ft above the highest point within 8 km, 2,000 ft in mountainous areas; flight plan if you fly at night beyond the aerodrome vicinity (CTR, or 12 km)`,
            };
        }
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
        ? heureTafCourante(state.lastParsed)
        : state.manualTargetHour;
}
export function icingReasons(parsed, heure = null, isFr = true) {
    // Nuages et température à l'heure visée, pas au premier groupe du TAF (audit du 06/12/2026, P2-9).
    const auGroupe = (blocs) => (heure == null ? blocs?.[0]?.val : findActiveValueAtHour(blocs, heure)) || '';
    const tM = auGroupe(parsed.base?.temp).match(/(-?\d+)\s*°C\s*\/\s*(-?\d+)\s*°C/);
    const tempC = tM ? parseInt(tM[1], 10) : null;
    const tdC = tM ? parseInt(tM[2], 10)
        : (typeof state._freezingDewC === 'number' ? state._freezingDewC : null);
    // Le pire du groupe de base et des TEMPO/PROB en cours à l'heure visée (R104).
    const nuagesTempo = heure == null ? []
        : (parsed.tempo || []).filter(b => b.nuage && heure >= b.start && heure < b.end).map(b => b.nuage);
    const nuages = [auGroupe(parsed.base?.nuage), ...nuagesTempo];
    const RANG = { ok: 0, caution: 1, danger: 2 };
    const icing = nuages
        .map(n => evaluateIcingRisk(state._freezingLevel, n, tempC, tdC))
        .reduce((pire, r) => (r && (!pire || (RANG[r.level] ?? 0) > (RANG[pire.level] ?? 0)) ? r : pire), null);
    const raisons = icing && icing.level !== 'ok' ? [{ level: icing.level, icon: 'snowflake', text: icing.message }] : [];
    if (state._freezingUnavailable && icing?.level !== 'danger' && isothermeNecessaire(nuages, tempC)) {
        raisons.push({ level: 'caution', icon: 'cloud-off', text: isFr
            ? 'Isotherme 0 °C indisponible — givrage en nuage non vérifié'
            : 'Freezing level unavailable — in-cloud icing not checked' });
    }
    return raisons;
}
// forcedId : piste choisie par le pilote (paire « 07-25 » ou paire et sens « 07-25/25 »), respectée comme pour les performances.
export function crosswindReason(windStrs, runways, declination, xwindLimitKt, isFr = true, fermees = null, forcedId = null) {
    const list = (Array.isArray(windStrs) ? windStrs : [windStrs]).filter(Boolean);
    if (!list.length || !Array.isArray(runways) || !runways.length) return null;
    const dec = Number.isFinite(declination) ? declination : 0;
    const rwyData = selectBestRunway(runways, parseWindLoose(list[0]), forcedId, dec, fermees);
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
export function measuredWindReason(vent, runways, declination, xwindLimitKt, seuils, isFr = true, fermees = null, forcedId = null) {
    const constats = [];
    const travers = crosswindReason([ventEnMetar(vent)], runways, declination, xwindLimitKt, isFr, fermees, forcedId);
    if (travers) constats.push(isFr ? `traversier ${Math.round(travers.crosswindKt)} kt sur ${travers.runway}` : `crosswind ${Math.round(travers.crosswindKt)} kt on ${travers.runway}`);
    if (seuils.gusts.enabled && vent.gustKt != null && vent.gustKt >= seuils.gusts.warning) constats.push(isFr ? `rafales ${vent.gustKt} kt` : `gusts ${vent.gustKt} kt`);
    if (seuils.wind.enabled && vent.kt >= seuils.wind.warning) constats.push(isFr ? `vent moyen ${vent.kt} kt` : `mean wind ${vent.kt} kt`);
    if (!constats.length) return null;
    const km = isFr ? String(vent.km).replace('.', ',') : vent.km;
    return {
        level: 'caution',
        icon: 'wind',
        text: isFr
            ? `Vent mesuré à ${km} km du terrain : ${constats.join(', ')} — mesure brute, vérifiez avant le vol`
            : `Wind measured ${km} km from the airfield: ${constats.join(', ')} — raw measurement, check before flight`,
    };
}
export function forecastWindReason(points, runways, declination, xwindLimitKt, seuils, isFr = true, fermees = null, forcedId = null) {
    const alertes = [];
    let travers = null, rafales = null, moyen = null;
    for (const p of points || []) {
        const x = crosswindReason([ventEnMetar(p)], runways, declination, xwindLimitKt, isFr, fermees, forcedId);
        const g = seuils.gusts.enabled && p.gustKt != null && p.gustKt >= seuils.gusts.warning;
        const v = seuils.wind.enabled && p.kt >= seuils.wind.warning;
        if (!x && !g && !v) continue;
        alertes.push(p.ms);
        if (x && (!travers || x.crosswindKt > travers.crosswindKt)) travers = x;
        if (g) rafales = Math.max(rafales ?? 0, p.gustKt);
        if (v) moyen = Math.max(moyen ?? 0, p.kt);
    }
    if (!alertes.length) return null;
    const constats = [];
    if (travers) constats.push(isFr ? `traversier ${Math.round(travers.crosswindKt)} kt sur ${travers.runway}` : `crosswind ${Math.round(travers.crosswindKt)} kt on ${travers.runway}`);
    if (rafales != null) constats.push(isFr ? `rafales ${rafales} kt` : `gusts ${rafales} kt`);
    if (moyen != null) constats.push(isFr ? `vent moyen ${moyen} kt` : `mean wind ${moyen} kt`);
    const [de, a] = [heureUtc(alertes[0]), heureUtc(alertes.at(-1))];
    const quand = de === a ? (isFr ? `vers ${de}` : `around ${de}`) : (isFr ? `entre ${de} et ${a}` : `between ${de} and ${a}`);
    return {
        level: 'caution',
        icon: 'wind',
        text: isFr
            ? `Vent prévu ${quand}, au plus fort : ${constats.join(', ')} — prévision de modèle, vérifiez avant le vol`
            : `Forecast wind ${quand}, at its strongest: ${constats.join(', ')} — model forecast, check before flight`,
    };
}
export function xwindThresholds(xwindLimitKt) {
    const limit = Number.isFinite(xwindLimitKt) && xwindLimitKt > 0 ? xwindLimitKt : null;
    return {
        limit,
        caution: limit ? Math.min(12, Math.round(limit * 0.8)) : 12,
        danger: limit ?? 15,
    };
}

// Chargement réussi le plus récent ({ cle, t }) : rechargé à chaque actualisation une fois RECHARGE_MS passé.
// Les valeurs restent affichées pendant le rechargement du même terrain ; un échec les retire.
let _trendIcao = null, _trendCharge = null;

export async function refreshPressureTrend(icao) {
    if (!icao || state._pressureTrend && !aRecharger(_trendCharge, icao, Date.now(), RECHARGE_MS.lente)) return;
    if (_trendIcao !== icao) state._pressureTrend = null;
    _trendIcao = icao;
    const trend = await fetchPressureTrend(icao);
    if (_trendIcao !== icao) return;
    state._pressureTrend = trend || null;
    _trendCharge = trend ? { cle: icao, t: Date.now() } : null;
    renderGoNoGo();
}

let _sigmetCle = null, _sigmetCharge = null;

export async function refreshSigmet(lat, lon, icao) {
    if (lat == null || lon == null) return;
    const cle = `${icao}|${lat.toFixed(1)},${lon.toFixed(1)}`;
    if (state._sigmets && !aRecharger(_sigmetCharge, cle, Date.now(), RECHARGE_MS.sigmet)) return;
    if (_sigmetCle !== cle) state._sigmets = null;
    _sigmetCle = cle;
    const sigmets = await fetchSigmetAirmet(lat, lon);
    if (_sigmetCle === cle) {
        state._sigmetsUnavailable = sigmets == null;
        state._sigmets = sigmets;
        _sigmetCharge = sigmets == null ? null : { cle, t: Date.now() };
        document.dispatchEvent(new CustomEvent('sigmets-updated', { detail: sigmets }));
        renderGoNoGo();
    }
}

let _freezingIcao = null, _freezingCharge = null;

export async function refreshFreezingLevel(icao) {
    // Isotherme 0 °C à l'heure du vol (heure TAF choisie ou départ prévu), comme la nuit (audit du 06/12/2026).
    const cibleMs = _heureReferenceNuit(state.lastParsed).getTime();
    const cle = icao + '@' + Math.round(cibleMs / 3600000);
    if (!icao || state._freezingLevel != null && !aRecharger(_freezingCharge, cle, Date.now(), RECHARGE_MS.lente)) return;
    if (_freezingIcao !== cle) { state._freezingLevel = null; state._freezingDewC = null; state._freezingUnavailable = false; }
    _freezingIcao = cle;
    const fl = await fetchFreezingLevel(icao, cibleMs);
    if (_freezingIcao !== cle) return;
    state._freezingUnavailable = !fl;
    state._freezingLevel = fl ? fl.altFt : null;
    state._freezingDewC = fl ? fl.dewPointC : null;
    _freezingCharge = fl ? { cle, t: Date.now() } : null;
    renderGoNoGo();
}

// Contexte d'espace aérien du terrain : `isNight` est recalculé à chaque lecture, pour que les minima
// et les couleurs basculent à la nuit aéronautique même si la page reste ouverte (SERA.5005 c)).
export function contexteEspaceAerien(base, lat, lon, maintenant = () => new Date()) {
    return Object.defineProperty({ ...base }, 'isNight', {
        enumerable: true,
        get() {
            try { return ['night', 'before'].includes(computeFlightWindow(lat, lon, maintenant())?.status); } catch { return false; }
        },
    });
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
    state._airspaceCtx = contexteEspaceAerien({
        zone: ctx?.zone ?? null,
        classe: ctx?.classe ?? '',
        controlled: !!ctx?.controlled,
        unknown: !!ctx?.unknown,
        zonesRdp: Array.isArray(ctx?.zonesRdp) ? ctx.zonesRdp : [],
    }, lat, lon);
    renderGoNoGo();
    document.dispatchEvent(new CustomEvent('airspace-ctx-updated', { detail: state._airspaceCtx }));
}

// Motifs dépliés par le pilote : le bandeau se redessine souvent (SIGMET, tendance QNH, thème).
const _motifsOuverts = new Set();
let _bandeauOuvert = false;
export const RAISONS_VISIBLES = 3;

export function libelleDepliage(nbRaisons, avecDetail, ouvert, isFr = true, visibles = RAISONS_VISIBLES) {
    if (ouvert) return isFr ? 'Replier' : 'Collapse';
    const reste = Math.max(0, nbRaisons - visibles);
    if (reste > 0) return isFr ? `+${reste} autre${reste > 1 ? 's' : ''} · détails` : `+${reste} more · details`;
    return avecDetail ? (isFr ? 'Détails' : 'Details') : null;
}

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
        const libelle = libelleDepliage(result.reasons.length, result.reasons.some(r => splitReason(r.text).detail), _bandeauOuvert, isFr);
        if (libelle) reasonsHtml += `<button type="button" class="go-nogo-deplier" aria-expanded="${_bandeauOuvert}">${escapeHtml(libelle)} <span aria-hidden="true">${_bandeauOuvert ? '▴' : '▾'}</span></button>`;
    } else if (result.verdict === 'GO') {
        reasonsHtml = `<div style="margin-top:6px; padding:6px 8px; font-size:var(--fs-legende); color:var(--c-ok); display:flex; align-items:center; gap:6px;">
            <span style="width:6px; height:6px; border-radius:50%; background:var(--c-ok); flex-shrink:0;"></span>
            ${isFr ? 'Tous les paramètres sont au vert.' : 'All parameters are green.'}
        </div>`;
    }

    container.innerHTML = `
        <div class="go-nogo-content go-nogo-bandeau${_bandeauOuvert ? ' ouvert' : ''}" title="${isFr ? 'Verdict établi en fonction de vos réglages des minimums VFR.' : 'Verdict based on your VFR minima settings.'}">
            <div class="go-nogo-verdict-block">
                <div class="go-nogo-icon" style="background:${result.color}22; border-color:${result.color};">
                    <i data-lucide="${icons[result.verdict]}" style="color:${result.color};"></i>
                </div>
                <div class="go-nogo-tete">
                    <div class="go-nogo-mot" style="color:${result.color};">${result.verdict === 'CAUTION' && isFr ? 'PRUDENCE' : result.verdict}</div>
                    <div class="sr-only">${verdictLabels[result.verdict]}</div>
                    <div class="go-nogo-aircraft">${escapeHtml(result.aircraftName || '—')}</div>
                </div>
            </div>
            <div class="go-nogo-milieu">${reasonsHtml}</div>
            <div class="go-nogo-cote">
                <button type="button" id="go-nogo-prep" class="go-nogo-prep" hidden></button>
                <button id="go-nogo-config" class="go-nogo-config-btn" title="${isFr ? 'Réglages des Minimums VFR' : 'VFR minima settings'}">
                    <i data-lucide="settings"></i><span>${isFr ? 'Minimums' : 'Minima'}</span>
                </button>
            </div>
        </div>
    `;
    container.style.background = result.color + '15';
    container.style.borderColor = result.color;
    container.style.borderLeftWidth = '5px';
    container.style.display = 'block';
    if (window.lucide) window.lucide.createIcons({ root: container });

    annoncerVerdict(result, isFr);
    container.querySelector('#go-nogo-config')?.addEventListener('click', openThresholdsModal);
    container.querySelector('.go-nogo-deplier')?.addEventListener('click', () => {
        _bandeauOuvert = !_bandeauOuvert;
        renderGoNoGo();
    });
    container.querySelectorAll('.go-nogo-reason-btn').forEach(b => b.addEventListener('click', () => {
        if (!_bandeauOuvert) {
            _bandeauOuvert = true;
            _motifsOuverts.add(b.dataset.titre);
            renderGoNoGo();
            return;
        }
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
    else if (alert.category === 'temperature') unit = ' °C';
    else if (alert.category === 'qnh') unit = ' hPa';
    return alert.value !== null ? `${alert.title}: ${alert.value}${unit}` : alert.title;
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('fleet-changed', () => { try { renderGoNoGo(); } catch { } });
}
