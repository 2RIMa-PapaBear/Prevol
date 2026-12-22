import { state, fetchAvecRelais, parseMetarQnhOat, parseWindGroupToKt, findActiveValueAtHour, bboxAwc, heureTafCourante } from './core.js';
import { parseWindLoose } from './metar.js';
import { densityAltitude, getPerformanceData } from './density-altitude.js';
import { getAirportByICAO } from './terrains.js';
import { getActiveAircraft } from './aircraft-fleet.js';
import { resolveLoads, computeWb, stopBurnsL } from './wb-core.js';
import { selectBestRunway, contextePistes, notamsConnus } from './engine.js';
import { getRunwaySurface, isSoftSurface, surfaceLabel, runwayBelongsToAirport } from './runway-surface.js';
import { siaRunwayFor, getSiaAirfield, getSiaRunways, siaDeclaredDistances } from './sia-data.js';
import { runwayDistanceNotams, applyRunwayNotams } from './runway-notam.js';
import { tafWindCandidatesAt, worstRunwayWind } from './wind-components.js';
import { getDeclinationForIcao } from './magvar.js';
import { distanceNm as _haversineNm } from './geo.js';
import { fenetreVol } from './notam-hazards.js';
const FT_TO_M = 0.3048;
// Déclinaison du terrain, coordonnées de la base fournies : un terrain sans déclinaison SIA (étranger)
// reçoit la valeur WMM dès le premier appel, et non 0°.
function _declTerrain(icao) {
    const a = getAirportByICAO(icao);
    return getDeclinationForIcao(icao, a && Number.isFinite(a.lat) ? { lat: a.lat, lon: a.lon } : null);
}
function ftToM(ft) { return Math.round(ft * FT_TO_M); }
export function ftToMNeed(ft) { return Math.ceil(ft * FT_TO_M - 1e-6); }
export function ftToMAvail(ft) { return Math.floor(ft * FT_TO_M + 1e-6); }
export function longueurDispoM(r) {
    return r?.runwayLengthM ?? (r?.runwayLength != null ? ftToMAvail(r.runwayLength) : null);
}
// Longueur physique hors distances déclarées : celle de la piste demandée (SIA, puis base des terrains).
// Piste inconnue de la base : la plus courte piste connue du terrain, jamais la plus longue. Si seule la plus
// longue est connue, elle est retenue et signalée (basis « longue »).
export function runwayLengthInfo(icao, rwyName = null) {
    if (!icao) return null;
    const apt = getAirportByICAO(icao);
    const nom = String(rwyName || (apt ? _getActiveRunwayName(apt) : '') || '').split('/')[0].trim().toUpperCase();
    if (nom) {
        const r = siaRunwayFor(icao, nom);
        if (r && typeof r.len === 'number' && r.len > 0) return { lenFt: Math.round(r.len * 3.28084), basis: 'piste' };
        const len = apt?.runwayLengths?.[nom];
        if (typeof len === 'number' && len > 0) return { lenFt: len, basis: 'piste' };
    }
    const sia = (getSiaRunways(icao) || []).map(r => (typeof r.len === 'number' ? Math.round(r.len * 3.28084) : null));
    const connues = (sia.length ? sia : Object.values(apt?.runwayLengths || {})).filter(v => typeof v === 'number' && v > 0);
    if (connues.length) {
        const min = Math.min(...connues);
        return { lenFt: min, basis: connues.some(v => v !== min) ? 'courte' : 'piste' };
    }
    if (typeof apt?.longestRunway === 'number' && apt.longestRunway > 0) {
        return { lenFt: apt.longestRunway, basis: (apt.runways?.length || 0) > 1 ? 'longue' : 'piste' };
    }
    return null;
}
export function getRunwayLength(icao, rwyName = null) {
    return runwayLengthInfo(icao, rwyName)?.lenFt ?? null;
}
const DECL_WINDOW_MS = 6 * 3600000;
export function getDeclaredForRunway(icao, rwyName, { nowMs = Date.now(), notams = notamsConnus() } = {}) {
    if (!icao) return null;
    let base = rwyName ? siaDeclaredDistances(icao, rwyName) : null;
    if (!base) {
        const phys = runwayLengthInfo(icao, rwyName);
        if (!phys) return null;
        const m = ftToMAvail(phys.lenFt);
        base = { rwy: rwyName ? String(rwyName).split('/')[0].trim().toUpperCase() : null, lenM: m, dispM: 0, tora: m, toda: m, asda: m, lda: m, source: 'physical', lengthBasis: phys.basis, missing: ['tora', 'toda', 'asda', 'lda'], notam: {} };
    }
    // Fenêtre : de maintenant à 6 h, étendue jusqu'au départ saisi et à l'atterrissage prévu (+ 1 h) :
    // un NOTAM actif à un moment quelconque de ce créneau réduit les distances (prudence).
    const departMs = fenetreVol(nowMs, state.planDepartHour).fromMs;
    const plan = state._lastNavPlan?.plan;
    const dureeMin = Number(plan?.totalTimeMin ?? plan?.legTimeMin) || 0;
    const fromMs = Math.min(nowMs, departMs);
    const toMs = Math.max(nowMs + DECL_WINDOW_MS, departMs + (dureeMin + 60) * 60000);
    const info = runwayDistanceNotams(notams || [], icao, fromMs, toMs);
    const out = base.rwy ? applyRunwayNotams(base, base.rwy, info) : { ...base, notam: {} };
    out.notamUnparsed = info.unparsed;
    return out;
}
function _declNote(decl, kinds, isFr) {
    if (!decl) return '';
    let note = '';
    for (const k of kinds) {
        if (decl.notam?.[k]) {
            note += isFr
                ? ` · ${k.toUpperCase()} ${decl.rwy} réduite à ${decl[k]} m (NOTAM ${decl.notam[k]})`
                : ` · ${k.toUpperCase()} ${decl.rwy} reduced to ${decl[k]} m (NOTAM ${decl.notam[k]})`;
        }
    }
    if (kinds.some(k => decl.missing?.includes(k) && !decl.notam?.[k])) {
        note += isFr
            ? ' · distances déclarées inconnues — longueur physique corrigée du seuil décalé'
            : ' · declared distances unknown — physical length less displaced threshold';
    }
    if (decl.lengthBasis === 'courte') {
        note += isFr
            ? ` · ${decl.rwy ? `piste ${decl.rwy} absente de la base` : 'piste en service inconnue'} — longueur de la plus courte piste du terrain`
            : ` · ${decl.rwy ? `runway ${decl.rwy} not in the database` : 'runway in use unknown'} — length of the shortest runway of the airfield`;
    } else if (decl.lengthBasis === 'longue') {
        note += isFr
            ? ' · longueur par piste inconnue — plus longue piste du terrain, à vérifier'
            : ' · per-runway length unknown — longest runway of the airfield, to be checked';
    }
    if (decl.notamUnparsed?.length) {
        note += isFr
            ? ` · NOTAM de piste (${decl.notamUnparsed.join(', ')}) — vérifier les distances`
            : ` · runway NOTAM (${decl.notamUnparsed.join(', ')}) — check declared distances`;
    }
    return note;
}
const _LVL_RANK = { ok: 0, caution: 1, limitative: 2, danger: 3 };
export function getActiveRunwayNameForIcao(icao, wind = null, magDeclination = 0) {
    const apt = getAirportByICAO(icao);
    return _getActiveRunwayName(apt, wind, magDeclination);
}
// Piste du verdict recalculée sur le vent COURANT (R-01, audit 09/11) : state.activeRunwayName, posé par la rose
// après l'évaluation, peut dater du message précédent ; il ne sert plus que de repli sans vent. Le choix du pilote
// (state.forcedRunway, paire « 07L-25R » ou paire et sens « 07L-25R/25R ») reste respecté par selectBestRunway.
function _getActiveRunwayName(apt, wind = null, magDeclination = 0) {
    if (!apt || !Array.isArray(apt.runways) || apt.runways.length === 0) return null;
    const fermees = contextePistes(apt.icao, apt);
    if (wind) {
        const sel = selectBestRunway(apt.runways, wind, state.forcedRunway, magDeclination, fermees);
        if (sel?.active?.name) return sel.active.name;
    }
    if (state.activeRunwayName && runwayBelongsToAirport(apt, state.activeRunwayName)) return state.activeRunwayName;
    return selectBestRunway(apt.runways, null, state.forcedRunway, magDeclination, fermees)?.active?.name || null;
}
export function getAircraftRef() {
    const ac = getActiveAircraft();
    return {
        name: ac.name,
        groundRoll: ac.groundRoll,
        fiftyFt: ac.fiftyFt,
        safetyMargin: ac.safetyMargin ?? 20,
    };
}
// Coefficients de revêtement (Safety Sense 7). Une piste contaminée n'est jamais moins
// pénalisante qu'une piste mouillée ; herbe mouillée à l'atterrissage : ×1,35.
const SURFACE = {
    takeoff: { soft: { dry: 1.20, wet: 1.30, contaminated: 1.30 }, hard: { dry: 1, wet: 1, contaminated: 1.25 } },
    landing: { soft: { dry: 1.20, wet: 1.35, contaminated: 1.35 }, hard: { dry: 1, wet: 1.15, contaminated: 1.25 } },
};
export function surfaceFactorFor(phase, soft, { wet = false, contaminated = false } = {}) {
    const t = SURFACE[phase][soft ? 'soft' : 'hard'];
    return contaminated ? t.contaminated : wet ? t.wet : t.dry;
}
// Décollage, méthode de référence (arbitrage pilote 15/09) : ×1,15 par 1 000 ft d'altitude pression,
// ×1,10 par 10 °C au-dessus d'ISA, revêtement selon SURFACE, ×1,20 par 10 % de masse au-delà de la
// masse de référence du manuel, ×1,05 par 1 % de pente montante, ×1,10 par 2 kt de vent arrière.
// Pente descendante et vent de face ne sont jamais crédités : le manuel ne publie pas ces réductions
// (fiches 6 et 14, audit 27/09). La marge de la fiche avion s'ajoute ensuite, dans le verdict.
export function correctedTakeoffDistance(pressureAltFt, oatDegC, opts = {}) {
    const ref = getAircraftRef();
    const zpK = Math.max(0, pressureAltFt) / 1000;
    const paFactor = Math.pow(1.15, zpK);
    const isaTemp = 15 - 1.98 * zpK;
    const devIsa = Math.max(0, oatDegC - isaTemp);
    const tempFactor = Math.pow(1.10, devIsa / 10);
    const soft = opts.surfaceCode ? isSoftSurface(opts.surfaceCode) : false;
    const surfaceFactor = surfaceFactorFor('takeoff', soft, opts);
    let massFactor = 1;
    if (Number.isFinite(opts.massRatio) && opts.massRatio > 1) {
        const excessPct = (opts.massRatio - 1) * 100;
        massFactor = Math.pow(1.20, excessPct / 10);
    }
    let slopeFactor = 1;
    if (Number.isFinite(opts.slopePct) && opts.slopePct > 0.05) {
        slopeFactor = Math.pow(1.05, opts.slopePct);
    }
    let windFactor = 1;
    const hwKt = Number.isFinite(opts.headwindKt) ? opts.headwindKt : 0;
    if (hwKt < 0) windFactor = 1 + Math.abs(hwKt) * 0.05;

    const factor = paFactor * tempFactor;
    const totalFactor = factor * surfaceFactor * massFactor * slopeFactor * windFactor;
    return {
        groundRoll: Math.round(ref.groundRoll * totalFactor),
        fiftyFt: Math.round(ref.fiftyFt * totalFactor),
        factor,
        paFactor,
        tempFactor,
        surfaceFactor,
        surfaceState: opts.contaminated ? 'contaminated' : (opts.wet ? 'wet' : 'dry'),
        massFactor,
        slopeFactor,
        windFactor,
    };
}
// Vent arrière à l'atterrissage, Safety Sense 7 (CAA) : +40 % pour un vent arrière égal à 10 % de la vitesse
// d'approche, soit ×(1 + 4 × vent arrière / Vapp). Vapp inconnue : 50 kt, le cas le plus défavorable d'un avion
// léger (+8 % par kt). Sans plafond.
export const VAPP_DEFAUT_KT = 50;
export function vappValide(v) {
    const n = Number(v);
    return Number.isFinite(n) && n >= 30 && n <= 150 ? n : null;
}
export function facteurVentArriereAtterrissage(ventArriereKt, vappKt) {
    const tw = Math.abs(Number(ventArriereKt) || 0);
    return 1 + 4 * tw / (vappValide(vappKt) ?? VAPP_DEFAUT_KT);
}
// Atterrissage : ×1,05 par 1 000 ft et par 10 °C au-dessus d'ISA ; vent arrière selon Safety Sense 7 (ci-dessus) ;
// vent de face crédité à 50 % (−0,5 % par kt, plancher ×0,85, décision pilote 07/11) ;
// ×1,10 par 10 % de masse ; ×1,05 par 1 % de pente DESCENDANTE. La pente montante n'est pas créditée.
export function correctedLandingDistance(pressureAltFt, oatDegC, refRollFt, refFiftyFt, opts = {}) {
    if (!Number.isFinite(refRollFt) || refRollFt <= 0
        || !Number.isFinite(refFiftyFt) || refFiftyFt <= 0) return null;

    const zpK = Math.max(0, pressureAltFt) / 1000;
    const paFactor = Math.pow(1.05, zpK);
    const isaTemp = 15 - 1.98 * zpK;
    const devIsa = Math.max(0, oatDegC - isaTemp);
    const tempFactor = Math.pow(1.05, devIsa / 10);

    let windFactor = 1;
    const hw = Number.isFinite(opts.headwindKt) ? opts.headwindKt : 0;
    if (hw >= 0) windFactor = Math.max(0.85, 1 - 0.5 * hw / 100);
    else windFactor = facteurVentArriereAtterrissage(hw, opts.approachSpeedKt);

    const soft = opts.surfaceCode ? isSoftSurface(opts.surfaceCode) : false;
    const surfaceFactor = surfaceFactorFor('landing', soft, opts);

    let massFactor = 1;
    if (Number.isFinite(opts.massRatio) && opts.massRatio > 1) {
        massFactor = Math.pow(1.10, ((opts.massRatio - 1) * 100) / 10);
    }
    let slopeFactor = 1;
    if (Number.isFinite(opts.slopePct) && opts.slopePct < -0.05) {
        slopeFactor = Math.pow(1.05, -opts.slopePct);
    }

    const f = paFactor * tempFactor * windFactor * surfaceFactor * massFactor * slopeFactor;
    return {
        rollFt: Math.round(refRollFt * f),
        fiftyFt: Math.round(refFiftyFt * f),
        paFactor, tempFactor, windFactor, surfaceFactor, massFactor, slopeFactor,
        surfaceState: opts.contaminated ? 'contaminated' : (opts.wet ? 'wet' : 'dry'),
    };
}
function _surfaceNote(corr, surfaceCode, isFr) {
    if (corr.surfaceFactor <= 1) return '';
    const surfLbl = surfaceCode ? surfaceLabel(surfaceCode) : '';
    const pct = Math.round((corr.surfaceFactor - 1) * 100);
    const st = corr.surfaceState;
    if (isSoftSurface(surfaceCode)) {
        if (st === 'contaminated') return isFr ? ` (revêtement ${surfLbl} contaminé +${pct}%)` : ` (${surfLbl} contaminated +${pct}%)`;
        if (st === 'wet') return isFr ? ` (revêtement ${surfLbl} humide +${pct}%)` : ` (wet ${surfLbl} +${pct}%)`;
        return isFr ? ` (revêtement ${surfLbl} +${pct}%)` : ` (${surfLbl} +${pct}%)`;
    }
    if (st === 'contaminated') return isFr ? ` (piste contaminée +${pct}%)` : ` (contaminated runway +${pct}%)`;
    if (st === 'wet') return isFr ? ` (piste humide +${pct}%)` : ` (wet runway +${pct}%)`;
    return isFr ? ` (piste humide/contaminée +${pct}%)` : ` (wet/contaminated +${pct}%)`;
}
// Marge de sécurité de la fiche avion (Flotte, 0 à 50 %) : majoration de la distance de passage des 50 ft
export function safetyMarginPct(ac) {
    const v = Number(ac?.safetyMargin);
    return Number.isFinite(v) ? Math.max(0, Math.min(50, v)) : 20;
}
// Seuil « marge faible » : moins de 20 % de la piste restant au-delà de la distance majorée
export const CAUTION_PCT = 20;
export function runwayLevel(rawFt, marginedFt, rwyLenFt, cautionPct = CAUTION_PCT) {
    if (rawFt > rwyLenFt) return 'danger';
    if (marginedFt > rwyLenFt) return 'limitative';
    const margin = rwyLenFt - marginedFt;
    return (margin / rwyLenFt) * 100 < cautionPct ? 'caution' : 'ok';
}

export function texteVentPiste(headwindKt, crosswindKt, isFr) {
    if (headwindKt == null) return '';
    if (headwindKt === 0) {
        const travers = Math.round(Math.abs(crosswindKt ?? 0));
        if (travers < 1) return isFr ? 'vent calme' : 'calm wind';
        return isFr ? `vent de travers ${travers} kt` : `crosswind ${travers} kt`;
    }
    return isFr
        ? `vent ${headwindKt > 0 ? 'de face' : 'arrière'} ${Math.abs(headwindKt)} kt`
        : `${headwindKt > 0 ? 'headwind' : 'tailwind'} ${Math.abs(headwindKt)} kt`;
}
function _takeoffVerdict(icao, daResult, corr, surfaceCode, headwindKt = null, rwyName = null, windInfo = null, crosswindKt = null) {
    const acRef = getAircraftRef();
    const isFr = state.lang === 'fr';
    const decl = getDeclaredForRunway(icao, rwyName);
    const surfaceNote = _surfaceNote(corr, surfaceCode, isFr);
    const vrbNote = windInfo?.variable ? (isFr ? ' (VRB pris en arrière)' : ' (VRB taken as tailwind)') : '';
    const windNote = (headwindKt != null && headwindKt < 0)
        ? (isFr
            ? ` · vent arrière ${Math.abs(headwindKt)} kt${vrbNote} +${Math.round((corr.windFactor - 1) * 100)} %`
            : ` · tailwind ${Math.abs(headwindKt)} kt${vrbNote} +${Math.round((corr.windFactor - 1) * 100)}%`)
        : '';
    const marginPct = safetyMarginPct(acRef);
    const fiftyMargined = Math.round(corr.fiftyFt * (1 + marginPct / 100));
    const rollMargined = Math.round(corr.groundRoll * (1 + marginPct / 100));
    if (!decl) {
        return {
            da: Math.round(daResult.da),
            groundRoll: corr.groundRoll,
            fiftyFt: corr.fiftyFt,
            fiftyMargined,
            marginPct,
            runwayLength: null,
            margin: null,
            level: 'unknown',
            aircraftName: acRef.name,
            surfaceNote,
            surfaceCode: surfaceCode || null,
            headwindKt,
            crosswindKt,
            windFactor: corr.windFactor ?? 1,
            message: isFr
                ? `Roulement estimé ${ftToMNeed(corr.groundRoll)} m (DA ${Math.round(daResult.da)} ft)${surfaceNote}${windNote} — longueur de piste inconnue`
                : `Est. roll ${ftToMNeed(corr.groundRoll)} m (DA ${Math.round(daResult.da)} ft)${surfaceNote}${windNote} — runway length unknown`,
        };
    }
    // Décollage : roulement majoré ≤ TORA et passage des 50 ft majoré ≤ TODA (AIP AD 2.13 ; audit 07/11, C-17).
    const toraFt = Math.floor(decl.tora / FT_TO_M);
    const todaFt = Math.floor(decl.toda / FT_TO_M);
    const lvlRoll = runwayLevel(corr.groundRoll, rollMargined, toraFt);
    const lvlFifty = runwayLevel(corr.fiftyFt, fiftyMargined, todaFt);
    const level = _LVL_RANK[lvlRoll] > _LVL_RANK[lvlFifty] ? lvlRoll : lvlFifty;
    const margin = todaFt - fiftyMargined;
    const declNote = _declNote(decl, ['tora', 'toda'], isFr);
    const dist = `TORA ${decl.tora} m / TODA ${decl.toda} m`;
    const lim = _LVL_RANK[lvlRoll] > _LVL_RANK[lvlFifty]
        ? { raw: corr.groundRoll, mar: rollMargined, len: toraFt, lenM: decl.tora, what: isFr ? 'roulement' : 'ground roll', ref: 'TORA' }
        : { raw: corr.fiftyFt, mar: fiftyMargined, len: todaFt, lenM: decl.toda, what: '50 ft', ref: 'TODA' };
    const messages = {
        ok: isFr
            ? `Décollage OK — ${acRef.name}: roulement ${ftToMNeed(rollMargined)} m, 50 ft ${ftToMNeed(fiftyMargined)} m (+${marginPct} %), ${dist} (marge ${ftToMAvail(margin)} m)${surfaceNote}${windNote}${declNote}`
            : `Takeoff OK — ${acRef.name}: roll ${ftToMNeed(rollMargined)} m, 50 ft ${ftToMNeed(fiftyMargined)} m (+${marginPct}%), ${dist} (margin ${ftToMAvail(margin)} m)${surfaceNote}${windNote}${declNote}`,
        caution: isFr
            ? `Marge faible — ${acRef.name}: roulement ${ftToMNeed(rollMargined)} m, 50 ft ${ftToMNeed(fiftyMargined)} m (+${marginPct} %), ${dist}${surfaceNote}${windNote}${declNote}`
            : `Tight margin — ${acRef.name}: roll ${ftToMNeed(rollMargined)} m, 50 ft ${ftToMNeed(fiftyMargined)} m (+${marginPct}%), ${dist}${surfaceNote}${windNote}${declNote}`,
        limitative: isFr
            ? `PISTE LIMITATIVE (décollage) — ${lim.what} corrigé ${ftToMNeed(lim.raw)} m tient dans ${lim.ref} ${lim.lenM} m, mais +${marginPct} % (${ftToMNeed(lim.mar)} m) dépasse${surfaceNote}${windNote}${declNote} : utilisable en respectant exactement les vitesses du manuel — pleins gaz sur freins, rotation au bon moment`
            : `LIMITING RUNWAY (takeoff) — corrected ${lim.what} ${ftToMNeed(lim.raw)} m fits in ${lim.ref} ${lim.lenM} m but +${marginPct}% (${ftToMNeed(lim.mar)} m) does not${surfaceNote}${windNote}${declNote}: fly the book speeds — full power before brake release, rotate on speed`,
        danger: isFr
            ? `DÉCOLLAGE IMPOSSIBLE — ${acRef.name}: même sans marge, ${lim.what} corrigé ${ftToMNeed(lim.raw)} m > ${lim.ref} ${lim.lenM} m (manque ${ftToMNeed(lim.raw - lim.len)} m)${surfaceNote}${windNote}${declNote}`
            : `TAKEOFF NOT POSSIBLE — ${acRef.name}: even corrected ${lim.what} ${ftToMNeed(lim.raw)} m > ${lim.ref} ${lim.lenM} m (short by ${ftToMNeed(lim.raw - lim.len)} m)${surfaceNote}${windNote}${declNote}`,
    };

    return {
        da: Math.round(daResult.da),
        groundRoll: corr.groundRoll,
        fiftyFt: corr.fiftyFt,
        fiftyMargined,
        rollMargined,
        marginPct,
        runwayLength: todaFt,
        runwayLengthM: decl.toda,
        distLabel: decl.rwy ? `TODA ${decl.rwy}` : 'TODA',
        declared: decl,
        margin: Math.round(margin),
        level,
        surfaceNote,
        surfaceCode: surfaceCode || null,
        surfaceFactor: corr.surfaceFactor,
        surfaceState: corr.surfaceState,
        massFactor: corr.massFactor ?? 1,
        slopeFactor: corr.slopeFactor ?? 1,
        headwindKt,
        crosswindKt,
        windFactor: corr.windFactor ?? 1,
        message: messages[level],
    };
}
export function evaluateTakeoffPerformance(icao) {
    const perf = getPerformanceData();
    if (!perf) return null;

    const daResult = densityAltitude(perf.elevationFt, perf.qnh, perf.oat);
    if (!daResult) return null;
    const surfaceCode = getRunwaySurface(icao);
    const { wet, contaminated } = _detectWetFromMetar();
    const ac = getActiveAircraft();
    const apt = getAirportByICAO(icao);
    const winds = _windsForActiveRunway();
    const wind = _parseWindForAxial(winds[0]);
    const activeRwy = getActiveRunwayNameForIcao(icao, wind, _declTerrain(icao));
    const wc = _worstOnEnd(icao, apt, activeRwy, winds);
    const headwindKt = wc ? Math.round(wc.headwindKt) : null;
    const extra = { surfaceCode, wet, contaminated, headwindKt, ..._massAndSlope(ac, icao, activeRwy) };

    const corr = correctedTakeoffDistance(daResult.pa, daResult.oat, extra);
    return _takeoffVerdict(icao, daResult, corr, surfaceCode, headwindKt, activeRwy, wc?.headFrom, wc ? Math.round(wc.crosswindKt) : null);
}
// opts.escale : redécollage d'une étape (posé ou T&G), à la masse de l'avion à cette escale.
export function evaluateTakeoffFromRaw(icao, metar, opts = {}) {
    // Altitude du terrain inconnue : pas de calcul plutôt qu'un terrain supposé au niveau de la mer.
    if (!icao || !metar || metar.qnh == null || metar.oat == null || !Number.isFinite(metar.elevationFt)) return null;
    const daResult = densityAltitude(metar.elevationFt, metar.qnh, metar.oat);
    if (!daResult) return null;

    const surfaceCode = getRunwaySurface(icao);
    const { wet, contaminated } = _wetFromTokens(metar.raw || '');
    const ac = getActiveAircraft();
    const apt = getAirportByICAO(icao);
    const wind = parseWindGroupToKt(metar.raw);
    const activeRwy = getActiveRunwayNameForIcao(icao, wind, _declTerrain(icao));
    const wc = _worstOnEnd(icao, apt, activeRwy, wind ? [wind] : []);
    const headwindKt = wc ? Math.round(wc.headwindKt) : null;
    const corr = correctedTakeoffDistance(daResult.pa, daResult.oat,
        { surfaceCode, wet, contaminated, headwindKt, ..._massAndSlope(ac, icao, activeRwy, opts.escale ? 'escale' : 'takeoff') });
    const res = _takeoffVerdict(icao, daResult, corr, surfaceCode, headwindKt, activeRwy, wc?.headFrom, wc ? Math.round(wc.crosswindKt) : null);
    if (res && activeRwy) res.runwayName = activeRwy;
    return res;
}
export function _massAndSlope(ac, icao, activeRwyName, phase = 'takeoff') {
    const out = {};
    // Masse des distances du manuel ; à défaut la MTOW (convention de la base d'avions) : un avion créé dans
    // l'éditeur de flotte n'a pas de masse de référence, et restait sans majoration même au-delà de la MTOW.
    const refKg = ac?.wb?.refMassKg > 0 ? ac.wb.refMassKg : ac?.wb?.mtowKg;
    try {
        if (ac?.wb && Number.isFinite(refKg) && refKg > 0) {
            const loads = resolveLoads(ac.id);
            // Escale : carburant consommé jusqu'à l'étape déduit, comme dans le centrage.
            const calc = phase === 'escale'
                ? computeWb(ac.wb, { ...loads, stops: stopBurnsL(state._lastNavPlan?.plan) })
                : computeWb(ac.wb, loads);
            const mEscale = phase === 'escale'
                ? calc?.stops?.find(st => String(st.icao).toUpperCase() === String(icao).toUpperCase())?.massKg : null;
            const m = mEscale ?? calc?.[phase]?.massKg ?? calc?.takeoff?.massKg;
            if (Number.isFinite(m) && m > 0) out.massRatio = m / refKg;
        }
    } catch {   }
    const slope = _calcRunwaySlopePct(icao, activeRwyName);
    if (slope != null) out.slopePct = slope;
    return out;
}
// Cap magnétique d'un seuil. Le cap explicite des données (openAIP trueHeading) est vrai :
// on retranche la déclinaison (Est positive). Le numéro de piste est déjà magnétique.
export function _rwyEndHeading(apt, rwyName, declination = 0) {
    if (!apt || !rwyName || !Array.isArray(apt.runways)) return null;
    const want = String(rwyName).replace(/[^\dLRC]/g, '');
    if (!want) return null;
    for (const rwyStr of apt.runways) {
        const parts = String(rwyStr).split('/');
        for (const part of parts) {
            const m = part.match(/(\d{2}[LRC]?)(?:.*?(\d{3})°?)?/);
            if (!m) continue;
            if (m[1].replace(/[^\dLRC]/g, '') === want) {
                if (!m[2]) return parseInt(want, 10) * 10;
                const dec = Number.isFinite(declination) ? declination : 0;
                return ((Math.round(parseInt(m[2], 10) - dec) % 360) + 360) % 360 || 360;
            }
        }
    }
    return null;
}
export function _windsForActiveRunway() {
    const parsed = state.lastParsed;
    if (!parsed?.base) return [];
    if (parsed.isMetar) return tafWindCandidatesAt(parsed, null);
    const h = state.manualTargetHour ?? heureTafCourante(parsed);
    const list = tafWindCandidatesAt(parsed, h);
    return list.length ? list : [parsed.base.vent?.[0]?.val].filter(Boolean);
}
function _worstOnEnd(icao, apt, rwyName, winds) {
    if (!rwyName || !winds?.length) return null;
    const dec = _declTerrain(icao) || 0;
    const hdg = _rwyEndHeading(apt, rwyName, dec);
    if (hdg == null) return null;
    return worstRunwayWind(winds, hdg, dec);
}
export function _headwindOnEnd(icao, apt, rwyName, wind) {
    const c = _worstOnEnd(icao, apt, rwyName, wind ? [wind] : []);
    return c ? Math.round(c.headwindKt) : null;
}
export function _calcRunwaySlopePct(icao, rwyName) {
    try {
        if (!icao || !rwyName) return null;
        const rwys = getSiaRunways(icao);
        if (!Array.isArray(rwys) || !rwys.length) return null;
        const num = String(rwyName).split('/')[0].trim();
        let rwy = rwys.find(r => String(r.d || '').split('/').some(x => x.trim() === num));
        if (!rwy) {
            const base = num.replace(/[LRC]$/i, '');
            rwy = rwys.find(r => String(r.d || '').split('/')
                .some(x => x.replace(/[LRC]$/i, '') === base)) || null;
        }
        if (!rwy) return null;
        if (rwy?.t1?.altFt == null || rwy?.t2?.altFt == null) return null;
        if (!Number.isFinite(rwy.t1.altFt) || !Number.isFinite(rwy.t2.altFt)) return null;
        if (!Number.isFinite(rwy.len) || rwy.len <= 0) return null;

        const lenFt = rwy.len * 3.28084;
        const dAlt = rwy.t2.altFt - rwy.t1.altFt;
        const isT1 = String(rwy.t1?.id || '') === num;
        const slopePct = (isT1 ? dAlt : -dAlt) / lenFt * 100;
        const rounded = Math.round(slopePct * 10) / 10;
        return Math.abs(rounded) < 0.05 ? 0 : rounded;
    } catch { return null; }
}
function _landingVerdict(icao, daResult, corr, headwindKt, activeName, isForecast, extra = {}) {
    const ac = getActiveAircraft();
    const isFr = state.lang === 'fr';
    const base = {
        da: Math.round(daResult.da),
        rollFt: corr.rollFt,
        fiftyFt: corr.fiftyFt,
        headwindKt,
        runwayName: activeName || null,
        forecast: !!isForecast,
        crosswindKt: extra.crosswindKt ?? null,
        crosswindSide: extra.crosswindSide ?? null,
        surfaceFactor: corr.surfaceFactor,
        surfaceCode: extra.surfaceCode ?? null,
        windFactor: corr.windFactor,
        slopeFactor: corr.slopeFactor ?? 1,
    };

    const decl = getDeclaredForRunway(icao, activeName);
    const rwyLen = decl ? Math.floor(decl.lda / FT_TO_M) : null;
    const declNote = _declNote(decl, ['lda'], isFr);
    const ldaTxt = decl ? `LDA${decl.rwy ? ' ' + decl.rwy : ''} ${decl.lda} m` : '';
    if (rwyLen == null) {
        return {
            ...base, marginPct: safetyMarginPct(ac), runwayLength: null, runwayLengthM: null, margin: null, level: 'unknown',
            message: isFr
                ? `Roulement atterrissage estimé ${ftToMNeed(corr.rollFt)} m — longueur de piste inconnue`
                : `Est. landing roll ${ftToMNeed(corr.rollFt)} m — runway length unknown`,
        };
    }
    const marginPct = safetyMarginPct(ac);
    const fiftyMargined = Math.round(corr.fiftyFt * (1 + marginPct / 100));
    const margin = rwyLen - fiftyMargined;
    const level = runwayLevel(corr.fiftyFt, fiftyMargined, rwyLen);
    // Vent arrière : majoration Safety Sense 7 affichée, avec la vitesse d'approche retenue (celle de la fiche,
    // sinon 50 kt par défaut, à saisir dans la Flotte).
    const vapp = vappValide(ac?.approachSpeedKt);
    const twTxt = headwindKt != null && headwindKt < 0 && corr.windFactor > 1
        ? (isFr
            ? ` +${Math.round((corr.windFactor - 1) * 100)} % (Safety Sense 7, Vapp ${vapp ?? `${VAPP_DEFAUT_KT} kt par défaut, à saisir dans la Flotte`}${vapp ? ' kt' : ''})`
            : ` +${Math.round((corr.windFactor - 1) * 100)}% (Safety Sense 7, Vapp ${vapp ?? `${VAPP_DEFAUT_KT} kt by default, set it in the Fleet`}${vapp ? ' kt' : ''})`)
        : '';
    const hwTxt = headwindKt == null ? '' : ` · ${texteVentPiste(headwindKt, extra.crosswindKt, isFr)}${twTxt}`;
    const messages = {
        ok: isFr
            ? `Atterrissage OK — 50 ft ${ftToMNeed(fiftyMargined)} m (+${marginPct} %), ${ldaTxt}${hwTxt}${declNote}`
            : `Landing OK — 50 ft ${ftToMNeed(fiftyMargined)} m (+${marginPct}%), ${ldaTxt}${hwTxt}${declNote}`,
        caution: isFr
            ? `Marge faible — 50 ft ${ftToMNeed(fiftyMargined)} m (+${marginPct} %), ${ldaTxt}${hwTxt}${declNote}`
            : `Tight margin — 50 ft ${ftToMNeed(fiftyMargined)} m (+${marginPct}%), ${ldaTxt}${hwTxt}${declNote}`,
        limitative: isFr
            ? `PISTE LIMITATIVE (atterrissage) — 50 ft corrigé ${ftToMNeed(corr.fiftyFt)} m tient dans ${ldaTxt}, mais +${marginPct} % (${ftToMNeed(fiftyMargined)} m) dépasse${hwTxt}${declNote} : posé court au seuil, visée de la zone d'aboutissement, remise de gaz sinon`
            : `LIMITING RUNWAY (landing) — corrected 50 ft ${ftToMNeed(corr.fiftyFt)} m fits in ${ldaTxt} but +${marginPct}% (${ftToMNeed(fiftyMargined)} m) does not${hwTxt}${declNote}: aim for the touchdown zone, go around if not stable`,
        danger: isFr
            ? `ATTERRISSAGE IMPOSSIBLE — même sans marge, 50 ft corrigé ${ftToMNeed(corr.fiftyFt)} m > ${ldaTxt} (manque ${ftToMNeed(corr.fiftyFt - rwyLen)} m)${hwTxt}${declNote}`
            : `LANDING NOT POSSIBLE — even corrected 50 ft ${ftToMNeed(corr.fiftyFt)} m > ${ldaTxt} (short by ${ftToMNeed(corr.fiftyFt - rwyLen)} m)${hwTxt}${declNote}`,
    };
    return { ...base, fiftyMargined, marginPct, runwayLength: rwyLen, runwayLengthM: decl.lda, distLabel: decl?.rwy ? `LDA ${decl.rwy}` : 'LDA', declared: decl, margin: Math.round(margin), level, message: messages[level] };
}
export function evaluateLandingPerformance(icao) {
    const ac = getActiveAircraft();
    if (!ac?.ldgRoll || !ac?.ldgFifty) return null;

    const perf = getPerformanceData();
    if (!perf) return null;
    const daResult = densityAltitude(perf.elevationFt, perf.qnh, perf.oat);
    if (!daResult) return null;
    let headwindKt = null;
    let crosswindKt = null;
    let crosswindSide = null;
    let activeName = null;
    const apt = getAirportByICAO(icao);
    ({ headwindKt, crosswindKt, crosswindSide, activeName } = _landingWind(icao, apt, _windsForActiveRunway(), state.forcedRunway));

    const surfaceCode = getRunwaySurface(icao);
    const { wet, contaminated } = _detectWetFromMetar();
    const slopeRwy = activeName
        || (state.activeRunwayName && runwayBelongsToAirport(apt, state.activeRunwayName) ? state.activeRunwayName : null);
    const corr = correctedLandingDistance(daResult.pa, daResult.oat, ac.ldgRoll, ac.ldgFifty, {
        headwindKt: headwindKt ?? 0, surfaceCode, wet, contaminated, approachSpeedKt: ac.approachSpeedKt,
        ..._massAndSlope(ac, icao, slopeRwy, 'arrival'),
    });
    if (!corr) return null;
    // Piste de repli vérifiée : jamais celle d'un autre terrain (slopeRwy ne garde que celle du terrain évalué).
    return _landingVerdict(icao, daResult, corr, headwindKt, slopeRwy, false, { crosswindKt, crosswindSide, surfaceCode });
}
function _landingWind(icao, apt, winds, forced) {
    const out = { headwindKt: null, crosswindKt: null, crosswindSide: null, activeName: null };
    if (!winds?.length || !apt?.runways) return out;
    const first = typeof winds[0] === 'string' ? _parseWindForAxial(winds[0]) : winds[0];
    if (!first) return out;
    const dec = _declTerrain(icao) || 0;
    const sel = selectBestRunway(apt.runways, first, forced, dec, contextePistes(icao, apt));
    if (!sel?.active) return out;
    const w = worstRunwayWind(winds, sel.active.hdg, dec);
    out.activeName = sel.active.name;
    if (!w) return out;
    out.headwindKt = Math.round(w.headwindKt);
    const xw = Math.round(w.crosswindKt);
    if (xw >= 1) { out.crosswindKt = xw; out.crosswindSide = w.side; }
    return out;
}
export function _parseWindForAxial(ventStr) {
    const w = parseWindLoose(ventStr);
    return w ? { dir: w.dir, speed: w.speed, gust: w.gust ?? null, varFrom: w.varFrom ?? null, varTo: w.varTo ?? null } : null;
}
export function evaluateLandingFromRaw(icao, metar) {
    const ac = getActiveAircraft();
    if (!ac?.ldgRoll || !ac?.ldgFifty) return null;
    // Altitude du terrain inconnue : pas de calcul plutôt qu'un terrain supposé au niveau de la mer.
    if (!icao || !metar || metar.qnh == null || metar.oat == null || !Number.isFinite(metar.elevationFt)) return null;
    const daResult = densityAltitude(metar.elevationFt, metar.qnh, metar.oat);
    if (!daResult) return null;
    let headwindKt = null;
    let crosswindKt = null;
    let crosswindSide = null;
    let activeName = null;
    const wind = parseWindGroupToKt(metar.raw);
    const apt = getAirportByICAO(icao);
    ({ headwindKt, crosswindKt, crosswindSide, activeName } = _landingWind(icao, apt, wind ? [wind] : [], null));

    const surfaceCode = getRunwaySurface(icao);
    const { wet, contaminated } = _wetFromTokens(metar.raw || '');
    const corr = correctedLandingDistance(daResult.pa, daResult.oat, ac.ldgRoll, ac.ldgFifty, {
        headwindKt: headwindKt ?? 0, surfaceCode, wet, contaminated, approachSpeedKt: ac.approachSpeedKt,
        ..._massAndSlope(ac, icao, activeName, 'arrival'),
    });
    if (!corr) return null;
    return _landingVerdict(icao, daResult, corr, headwindKt, activeName, true, { crosswindKt, crosswindSide, surfaceCode });
}
const _destLdgCache = new Map();
const _DEST_TTL_MS = 10 * 60 * 1000;
async function _fetchMetarRaw(code) {
    try {
        const raw = String(await fetchAvecRelais(`https://aviationweather.gov/api/data/metar?ids=${code}&format=raw`, 'text', 300) || '').trim();
        const first = raw.split('\n')[0] || '';
        return first.length > 10 ? first : '';
    } catch { return ''; }
}

async function _nearestReportingStations(icao, max = 3) {
    const apt = getAirportByICAO(icao);
    if (!apt) return [];
    try {
        const d = 1.5;
        const bbox = bboxAwc(apt.lat - d, apt.lon - d, apt.lat + d, apt.lon + d);
        const js = await fetchAvecRelais(`https://aviationweather.gov/api/data/stationinfo?bbox=${bbox}&format=json`, 'json', 3600);
        if (!Array.isArray(js)) return [];
        return js
            .filter(s => s.icaoId && String(s.icaoId).toUpperCase() !== icao && s.lat != null && s.lon != null)
            .map(s => ({ code: String(s.icaoId).toUpperCase(), distNm: Math.round(_haversineNm(apt.lat, apt.lon, s.lat, s.lon)) }))
            .sort((a, b) => a.distNm - b.distNm)
            .slice(0, max);
    } catch { return []; }
}
export async function fetchMetarWithFallback(icao) {
    const code = String(icao || '').toUpperCase();
    if (!/^[A-Z][A-Z0-9]{3}$/.test(code)) return null;
    const own = await _fetchMetarRaw(code);
    if (own) return { raw: own, from: null, distNm: null };
    for (const st of await _nearestReportingStations(code, 3)) {
        const r2 = await _fetchMetarRaw(st.code);
        if (r2) return { raw: r2, from: st.code, distNm: st.distNm };
    }
    return null;
}
async function _fetchTafRaw(code) {
    try {
        const raw = String(await fetchAvecRelais(`https://aviationweather.gov/api/data/taf?ids=${code}&format=raw`, 'text', 300) || '').trim();
        return raw.length > 20 ? raw : '';
    } catch { return ''; }
}
export async function fetchTafWithFallback(icao) {
    const code = String(icao || '').toUpperCase();
    if (!/^[A-Z][A-Z0-9]{3}$/.test(code)) return null;
    const own = await _fetchTafRaw(code);
    if (own) return { raw: own, from: null, distNm: null };
    for (const st of await _nearestReportingStations(code, 3)) {
        const r2 = await _fetchTafRaw(st.code);
        if (r2) return { raw: r2, from: st.code, distNm: st.distNm };
    }
    return null;
}
// Rang du passage qui fait l'escale (le même que stopoverIcaos) : « LFXX#2 » (T&G au retour seulement)
// ne marque plus le passage aller ; « LFXX » vaut pour tous les passages (audit du 06/12/2026).
export function rangEscale(route, poses, icao) {
    const set = new Set((poses || []).map(c => String(c).toUpperCase()));
    const vus = new Map();
    const r = Array.isArray(route) ? route : [];
    for (let i = 0; i < r.length; i++) {
        const code = String(r[i] || '').toUpperCase();
        const n = (vus.get(code) || 0) + 1;
        vus.set(code, n);
        if (i === 0 || i === r.length - 1 || code !== icao) continue;
        if (set.has(code) || set.has(`${code}#${n}`)) return n;
    }
    return 1;
}
export function estTouchEscale(route, poses, touches, icao) {
    const rang = rangEscale(route, poses, icao);
    return (touches || []).some(t => { const s = String(t).toUpperCase(); return s === icao || s === `${icao}#${rang}`; });
}
export function stopoverIcaos(route, poses) {
    if (!Array.isArray(route) || route.length < 3) return [];
    // « LFXX » vaut pour chaque passage, « LFXX#2 » pour le 2ᵉ passage seulement (aller-retour).
    const set = new Set((Array.isArray(poses) ? poses : []).map(c => String(c).toUpperCase()));
    const vus = new Map();
    const out = [];
    route.forEach((c, i) => {
        const code = String(c || '').toUpperCase();
        const n = (vus.get(code) || 0) + 1;
        vus.set(code, n);
        if (i === 0 || i === route.length - 1) return;
        if ((set.has(code) || set.has(`${code}#${n}`)) && /^[A-Z][A-Z0-9]{3}$/.test(code) && !out.includes(code)) out.push(code);
    });
    return out;
}
// METAR d'un terrain de la route (ou de la station la plus proche), gardé 10 min.
async function _metarTerrain(code) {
    let hit = _destLdgCache.get(code);
    if (!hit || Date.now() - hit.ts >= _DEST_TTL_MS) {
        const fb = await fetchMetarWithFallback(code);
        if (!fb?.raw) return null;
        hit = { ts: Date.now(), raw: fb.raw, metarFrom: fb.from, metarDistNm: fb.distNm };
        _destLdgCache.set(code, hit);
    }
    return hit;
}
// Redécollage d'une étape (posé ou T&G) : météo du terrain, masse à l'escale.
export async function evaluateTakeoffAtStop(icao) {
    try {
        const code = String(icao || '').toUpperCase();
        if (!/^[A-Z][A-Z0-9]{3}$/.test(code)) return null;
        const hit = await _metarTerrain(code);
        if (!hit) return null;
        const { qnh, oat } = parseMetarQnhOat(hit.raw);
        if (qnh == null || oat == null) return null;
        const elevFt = getSiaAirfield(code)?.elevFt ?? getAirportByICAO(code)?.elevation ?? null;
        const res = evaluateTakeoffFromRaw(code, { raw: hit.raw, qnh, oat, elevationFt: elevFt }, { escale: true });
        if (res && hit.metarFrom) { res.metarFrom = hit.metarFrom; res.metarDistNm = hit.metarDistNm; }
        return res;
    } catch { return null; }
}
export async function evaluateLandingAtDestination(destIcao) {
    try {
        const code = String(destIcao || '').toUpperCase();
        if (!/^[A-Z][A-Z0-9]{3}$/.test(code)) return null;

        const hit = await _metarTerrain(code);
        if (!hit) return null;
        const { qnh, oat } = parseMetarQnhOat(hit.raw);
        let landing = null;
        if (qnh != null && oat != null) {
            const elevFt = getSiaAirfield(code)?.elevFt ?? getAirportByICAO(code)?.elevation ?? null;
            landing = evaluateLandingFromRaw(code, { raw: hit.raw, qnh, oat, elevationFt: elevFt });
            if (landing) landing.metarRaw = hit.raw;
            if (landing && hit.metarFrom) { landing.metarFrom = hit.metarFrom; landing.metarDistNm = hit.metarDistNm; }
        }
        return landing;
    } catch { return null; }
}
// Groupe de temps présent d'un METAR ou d'un TAF (OACI annexe 3) : récent (RE), intensité ou voisinage,
// descripteur, puis jusqu'à trois phénomènes. Un mot qui ne suit pas cette forme n'est pas du temps présent :
// indicatif de station (LFSN, LFSG, LFPL), code couleur militaire (GRN), NOSIG, CAVOK.
const WX_GROUP = /^(?:RE)?(?:[-+]|VC)?(?:MI|PR|BC|DR|BL|SH|TS|FZ)?(?:DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PO|SQ|FC|SS|DS){0,3}$/;
// État de la piste déduit du message, une seule lecture pour le départ et la destination, quelle que soit la
// langue de l'interface. Contaminée : pluie forte, averse, orage, précipitation verglaçante, neige, grêle, grésil.
// Mouillée : pluie, bruine, brume. Seuls les groupes placés après le groupe date-heure sont lus.
// Temps présent seulement : la lecture s'arrête aux remarques et à la première tendance
// (TEMPO, BECMG, PROB, FM, NOSIG). Une pluie prévue plus tard ne mouille pas la piste maintenant.
export function _wetFromTokens(raw) {
    const mots = String(raw || '').toUpperCase().split(/\s+/).filter(Boolean);
    const iHeure = mots.findIndex(t => /^\d{6}Z$/.test(t));
    const debut = iHeure + 1;
    const iFin = mots.findIndex((t, i) => i > debut && /^(RMK|TEMPO|BECMG|NOSIG|PROB\d{2}|FM\d{6})$/.test(t));
    const groups = mots.slice(debut, iFin < 0 ? undefined : iFin)
        .filter(t => WX_GROUP.test(t))
        .map(t => t.replace(/^RE/, '').replace(/^VC/, ''))
        .filter(t => /RA|SN|SG|PL|GR|GS|DZ|BR|SH|FZ|TS/.test(t));
    const contaminated = groups.some(g => /\+.*RA|SH|FZ|TS|SN|SG|PL|GR|GS/.test(g));
    const wet = !contaminated && groups.some(g => /RA|DZ|BR/.test(g));
    return { wet, contaminated };
}
// METAR : temps présent. TAF : groupes actifs à l'heure visée (base, BECMG en cours, TEMPO et PROB).
export function _detectWetFromMetar(parsed = state.lastParsed, heure = null) {
    if (!parsed || !parsed.base) return { wet: false, contaminated: false };
    if (!parsed.isMetar) {
        const h = heure ?? (state.manualTargetHour == null ? heureTafCourante(parsed) : state.manualTargetHour);
        const actif = (b) => b && h >= b.start && h < b.end && b.brut;
        const segs = [...(parsed.base.temps || []).filter(actif), ...(parsed.tempo || []).filter(actif)].map(b => b.brut);
        if (segs.length) {
            const r = segs.map(_wetFromTokens);
            const contaminated = r.some(x => x.contaminated);
            return { wet: !contaminated && r.some(x => x.wet), contaminated };
        }
    }
    return _wetFromTokens(parsed.raw || '');
}
