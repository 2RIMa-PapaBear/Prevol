import { state, fetchAvecRelais, parseMetarQnhOat, parseWindGroupToKt, findActiveValueAtHour, bboxAwc } from './core.js';
import { parseWindLoose } from './metar.js';
import { densityAltitude, getPerformanceData } from './density-altitude.js';
import { getAirportByICAO } from './ui-module.js';
import { getActiveAircraft } from './aircraft-fleet.js';
import { resolveLoads, computeWb } from './wb-core.js';
import { selectBestRunway } from './engine.js';
import { getRunwaySurface, isSoftSurface, surfaceLabel, runwayBelongsToAirport } from './runway-surface.js';
import { siaRunwayLengthFt, getSiaAirfield, getSiaRunways } from './sia-data.js';
import { getDeclinationForIcao } from './magvar.js';
const DEFAULT_GROUND_ROLL = 830;
const DEFAULT_50FT = 1400;
const FT_TO_M = 0.3048;
const LS_RWY_LEN_PREFIX = 'rwy-length-';
function ftToM(ft) { return Math.round(ft * FT_TO_M); }
export function getRunwayLength(icao) {
    if (!icao) return null;

    const apt = getAirportByICAO(icao);
    const activeRwyName = apt ? _getActiveRunwayName(apt) : null;
    const siaLen = siaRunwayLengthFt(icao, activeRwyName || undefined);
    if (siaLen) return siaLen;

    if (!apt) return null;
    if (activeRwyName && apt.runwayLengths) {
        const len = apt.runwayLengths[activeRwyName];
        if (typeof len === 'number' && len > 0) return len;
    }
    if (typeof apt.longestRunway === 'number' && apt.longestRunway > 0) {
        return apt.longestRunway;
    }
    return null;
}
export function getActiveRunwayNameForIcao(icao, wind = null, magDeclination = 0) {
    const apt = getAirportByICAO(icao);
    return _getActiveRunwayName(apt, wind, magDeclination);
}
function _getActiveRunwayName(apt, wind = null, magDeclination = 0) {
    if (!apt || !Array.isArray(apt.runways) || apt.runways.length === 0) return null;
    if (state.activeRunwayName && runwayBelongsToAirport(apt, state.activeRunwayName)) {
        return state.activeRunwayName;
    }
    const rwyData = selectBestRunway(apt.runways, wind, state.forcedRunway, magDeclination);
    return rwyData?.active?.name || null;
}
export function isRunwayLengthAuto(icao) {
    if (!icao) return false;
    try {
        const v = parseInt(localStorage.getItem(LS_RWY_LEN_PREFIX + icao.toUpperCase()), 10);
        if (!isNaN(v) && v > 0) return false;
    } catch {  }
    return true;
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
// Atterrissage : ×1,05 par 1 000 ft et par 10 °C au-dessus d'ISA ; vent de face −10 % par 10 kt
// (plancher −30 %), vent arrière +20 % par 10 kt (plafond +60 %) ; ×1,10 par 10 % de masse ;
// ×1,05 par 1 % de pente DESCENDANTE (freinage défavorable). La pente montante n'est pas créditée.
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
    if (hw >= 0) windFactor = Math.max(0.70, 1 - (hw / 10) * 0.10);
    else windFactor = Math.min(1.60, 1 + (-hw / 10) * 0.20);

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

function _takeoffVerdict(icao, daResult, corr, surfaceCode, headwindKt = null) {
    const acRef = getAircraftRef();
    const rwyLen = getRunwayLength(icao);
    const isFr = state.lang === 'fr';
    const surfaceNote = _surfaceNote(corr, surfaceCode, isFr);
    const windNote = (headwindKt != null && headwindKt < 0)
        ? (isFr
            ? ` · vent arrière ${Math.abs(headwindKt)} kt +${Math.round((corr.windFactor - 1) * 100)} %`
            : ` · tailwind ${Math.abs(headwindKt)} kt +${Math.round((corr.windFactor - 1) * 100)}%`)
        : '';
    const marginPct = safetyMarginPct(acRef);
    const fiftyMargined = Math.round(corr.fiftyFt * (1 + marginPct / 100));
    if (rwyLen == null) {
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
            message: isFr
                ? `Roulement estimé ${ftToM(corr.groundRoll)} m (DA ${Math.round(daResult.da)} ft)${surfaceNote}${windNote} — longueur de piste inconnue`
                : `Est. roll ${ftToM(corr.groundRoll)} m (DA ${Math.round(daResult.da)} ft)${surfaceNote}${windNote} — runway length unknown`,
        };
    }
    const margin = rwyLen - fiftyMargined;
    const level = runwayLevel(corr.fiftyFt, fiftyMargined, rwyLen);

    const messages = {
        ok: isFr
            ? `Décollage OK — ${acRef.name}: 50 ft ${ftToM(fiftyMargined)} m (+${marginPct} %), piste ${ftToM(rwyLen)} m (marge ${ftToM(margin)} m)${surfaceNote}${windNote}`
            : `Takeoff OK — ${acRef.name}: 50 ft ${ftToM(fiftyMargined)} m (+${marginPct}%), rwy ${ftToM(rwyLen)} m (margin ${ftToM(margin)} m)${surfaceNote}${windNote}`,
        caution: isFr
            ? `Marge faible — ${acRef.name}: 50 ft ${ftToM(fiftyMargined)} m (+${marginPct} %), piste ${ftToM(rwyLen)} m${surfaceNote}${windNote}`
            : `Tight margin — ${acRef.name}: 50 ft ${ftToM(fiftyMargined)} m (+${marginPct}%), rwy ${ftToM(rwyLen)} m${surfaceNote}${windNote}`,
        limitative: isFr
            ? `PISTE LIMITATIVE (décollage) — brut ${ftToM(corr.fiftyFt)} m tient dans ${ftToM(rwyLen)} m, mais +${marginPct} % (${ftToM(fiftyMargined)} m) dépasse${surfaceNote}${windNote} : utilisable en respectant exactement les vitesses du manuel — pleins gaz sur freins, rotation au bon moment`
            : `LIMITING RUNWAY (takeoff) — raw ${ftToM(corr.fiftyFt)} m fits in ${ftToM(rwyLen)} m but +${marginPct}% (${ftToM(fiftyMargined)} m) does not${surfaceNote}${windNote}: fly the book speeds — full power before brake release, rotate on speed`,
        danger: isFr
            ? `DÉCOLLAGE IMPOSSIBLE — ${acRef.name}: même sans marge, brut ${ftToM(corr.fiftyFt)} m > piste ${ftToM(rwyLen)} m (manque ${ftToM(corr.fiftyFt - rwyLen)} m)${surfaceNote}${windNote}`
            : `TAKEOFF NOT POSSIBLE — ${acRef.name}: even raw ${ftToM(corr.fiftyFt)} m > rwy ${ftToM(rwyLen)} m (short by ${ftToM(corr.fiftyFt - rwyLen)} m)${surfaceNote}${windNote}`,
    };

    return {
        da: Math.round(daResult.da),
        groundRoll: corr.groundRoll,
        fiftyFt: corr.fiftyFt,
        fiftyMargined,
        marginPct,
        runwayLength: rwyLen,
        margin: Math.round(margin),
        level,
        surfaceNote,
        surfaceFactor: corr.surfaceFactor,
        surfaceState: corr.surfaceState,
        massFactor: corr.massFactor ?? 1,
        slopeFactor: corr.slopeFactor ?? 1,
        headwindKt,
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
    const wind = _parseWindForAxial(_windForActiveRunway());
    const roseRwy = state.activeRunwayName;
    const activeRwy = (roseRwy && runwayBelongsToAirport(apt, roseRwy) ? roseRwy : null)
        || getActiveRunwayNameForIcao(icao, wind, getDeclinationForIcao(icao));
    const headwindKt = _headwindOnEnd(icao, apt, activeRwy, wind);
    const extra = { surfaceCode, wet, contaminated, headwindKt, ..._massAndSlope(ac, icao, activeRwy) };

    const corr = correctedTakeoffDistance(daResult.pa, daResult.oat, extra);
    return _takeoffVerdict(icao, daResult, corr, surfaceCode, headwindKt);
}
export function evaluateTakeoffFromRaw(icao, metar) {
    if (!icao || !metar || metar.qnh == null || metar.oat == null) return null;
    const daResult = densityAltitude(metar.elevationFt ?? 0, metar.qnh, metar.oat);
    if (!daResult) return null;

    const surfaceCode = getRunwaySurface(icao);
    const { wet, contaminated } = _wetFromTokens(metar.raw || '');
    const ac = getActiveAircraft();
    const apt = getAirportByICAO(icao);
    const windGrp = parseWindGroupToKt(metar.raw);
    const wind = windGrp ? { dir: windGrp.dir, speed: windGrp.speed } : null;
    const roseRwy = state.activeRunwayName;
    const activeRwy = (roseRwy && runwayBelongsToAirport(apt, roseRwy) ? roseRwy : null)
        || getActiveRunwayNameForIcao(icao, wind, getDeclinationForIcao(icao));
    const headwindKt = _headwindOnEnd(icao, apt, activeRwy, wind);
    const corr = correctedTakeoffDistance(daResult.pa, daResult.oat,
        { surfaceCode, wet, contaminated, headwindKt, ..._massAndSlope(ac, icao, activeRwy) });
    return _takeoffVerdict(icao, daResult, corr, surfaceCode, headwindKt);
}
function _massAndSlope(ac, icao, activeRwyName) {
    const out = {};
    try {
        if (ac?.wb && Number.isFinite(ac.wb.refMassKg) && ac.wb.refMassKg > 0) {
            const loads = resolveLoads(ac.id);
            const calc = computeWb(ac.wb, loads);
            if (Number.isFinite(calc?.takeoff?.massKg) && calc.takeoff.massKg > 0) {
                out.massRatio = calc.takeoff.massKg / ac.wb.refMassKg;
            }
        }
    } catch {   }
    const slope = _calcRunwaySlopePct(icao, activeRwyName);
    if (slope != null) out.slopePct = slope;
    return out;
}
function _slopeForLanding(icao, rwyName) {
    const slope = _calcRunwaySlopePct(icao, rwyName);
    return slope == null ? {} : { slopePct: slope };
}
export function _rwyEndHeading(apt, rwyName) {
    if (!apt || !rwyName || !Array.isArray(apt.runways)) return null;
    const want = String(rwyName).replace(/[^\dLRC]/g, '');
    if (!want) return null;
    for (const rwyStr of apt.runways) {
        const parts = String(rwyStr).split('/');
        if (parts.length < 2) continue;
        for (const part of parts) {
            const m = part.match(/(\d{2}[LRC]?)(?:.*?(\d{3})°?)?/);
            if (!m) continue;
            if (m[1].replace(/[^\dLRC]/g, '') === want) {
                return m[2] ? parseInt(m[2], 10) : parseInt(want, 10) * 10;
            }
        }
    }
    return null;
}
function _windForActiveRunway() {
    const parsed = state.lastParsed;
    if (!parsed?.base) return null;
    if (parsed.isMetar) return parsed.base.vent?.[0]?.val || null;
    const h = state.manualTargetHour;
    if (h == null) return parsed.base.vent?.[0]?.val || null;
    let w = findActiveValueAtHour(parsed.base.vent, h);
    const tempos = parsed.tempo || [];
    for (let i = tempos.length - 1; i >= 0; i--) {
        if (h >= tempos[i].start && h < tempos[i].end && tempos[i].vent) { w = tempos[i].vent; break; }
    }
    return w || null;
}
function _headwindOnEnd(icao, apt, rwyName, wind) {
    if (!wind || wind.dir == null || !rwyName) return null;
    const hdg = _rwyEndHeading(apt, rwyName);
    if (hdg == null) return null;
    const dec = getDeclinationForIcao(icao) || 0;
    const magWindDir = (((wind.dir - dec) % 360) + 360) % 360;
    return Math.round(wind.speed * Math.cos((magWindDir - hdg) * Math.PI / 180));
}
export function _calcRunwaySlopePct(icao, rwyName) {
    try {
        if (!icao || !rwyName) return null;
        const rwys = getSiaRunways(icao);
        if (!Array.isArray(rwys) || !rwys.length) return null;
        const num = String(rwyName).split('/')[0].trim();
        let rwy = rwys.find(r => (r.d || '').includes(num));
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
        windFactor: corr.windFactor,
        slopeFactor: corr.slopeFactor ?? 1,
    };

    const rwyLen = getRunwayLength(icao);
    if (rwyLen == null) {
        return {
            ...base, marginPct: safetyMarginPct(ac), runwayLength: null, margin: null, level: 'unknown',
            message: isFr
                ? `Roulement atterrissage estimé ${ftToM(corr.rollFt)} m — longueur de piste inconnue`
                : `Est. landing roll ${ftToM(corr.rollFt)} m — runway length unknown`,
        };
    }
    const marginPct = safetyMarginPct(ac);
    const fiftyMargined = Math.round(corr.fiftyFt * (1 + marginPct / 100));
    const margin = rwyLen - fiftyMargined;
    const level = runwayLevel(corr.fiftyFt, fiftyMargined, rwyLen);
    const hwTxt = headwindKt == null ? '' : (isFr
        ? ` · vent ${headwindKt >= 0 ? 'de face' : 'arrière'} ${Math.abs(headwindKt)} kt`
        : ` · ${headwindKt >= 0 ? 'headwind' : 'tailwind'} ${Math.abs(headwindKt)} kt`);
    const messages = {
        ok: isFr
            ? `Atterrissage OK — 50 ft ${ftToM(fiftyMargined)} m (+${marginPct} %), piste ${ftToM(rwyLen)} m${hwTxt}`
            : `Landing OK — 50 ft ${ftToM(fiftyMargined)} m (+${marginPct}%), rwy ${ftToM(rwyLen)} m${hwTxt}`,
        caution: isFr
            ? `Marge faible — 50 ft ${ftToM(fiftyMargined)} m (+${marginPct} %), piste ${ftToM(rwyLen)} m${hwTxt}`
            : `Tight margin — 50 ft ${ftToM(fiftyMargined)} m (+${marginPct}%), rwy ${ftToM(rwyLen)} m${hwTxt}`,
        limitative: isFr
            ? `PISTE LIMITATIVE (atterrissage) — brut ${ftToM(corr.fiftyFt)} m tient dans ${ftToM(rwyLen)} m, mais +${marginPct} % (${ftToM(fiftyMargined)} m) dépasse${hwTxt} : posé court au seuil, visée de la zone d'aboutissement, remise de gaz sinon`
            : `LIMITING RUNWAY (landing) — raw ${ftToM(corr.fiftyFt)} m fits in ${ftToM(rwyLen)} m but +${marginPct}% (${ftToM(fiftyMargined)} m) does not${hwTxt}: aim for the touchdown zone, go around if not stable`,
        danger: isFr
            ? `ATTERRISSAGE IMPOSSIBLE — même sans marge, brut ${ftToM(corr.fiftyFt)} m > piste ${ftToM(rwyLen)} m (manque ${ftToM(corr.fiftyFt - rwyLen)} m)${hwTxt}`
            : `LANDING NOT POSSIBLE — even raw ${ftToM(corr.fiftyFt)} m > rwy ${ftToM(rwyLen)} m (short by ${ftToM(corr.fiftyFt - rwyLen)} m)${hwTxt}`,
    };
    return { ...base, fiftyMargined, marginPct, runwayLength: rwyLen, margin: Math.round(margin), level, message: messages[level] };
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
    const rwyWind = _parseWindForAxial(state.lastParsed?.base?.vent?.[0]?.val);
    const apt = getAirportByICAO(icao);
    if (rwyWind && rwyWind.dir != null && apt?.runways) {
        const dec = getDeclinationForIcao(icao) || 0;
        const sel = selectBestRunway(apt.runways, rwyWind, state.forcedRunway, dec);
        if (sel?.active) {
            const magWindDir = (((rwyWind.dir - dec) % 360) + 360) % 360;
            const angle = (magWindDir - sel.active.hdg) * Math.PI / 180;
            headwindKt = Math.round(rwyWind.speed * Math.cos(angle));
            const xw = Math.round(Math.max(rwyWind.speed, rwyWind.gust ?? 0) * Math.sin(angle));
            if (Math.abs(xw) >= 1) {
                crosswindKt = Math.abs(xw);
                crosswindSide = xw > 0 ? 'D' : 'G';
            }
            activeName = sel.active.name;
        }
    }

    const surfaceCode = getRunwaySurface(icao);
    const { wet, contaminated } = _detectWetFromMetar();
    const slopeRwy = activeName
        || (state.activeRunwayName && runwayBelongsToAirport(apt, state.activeRunwayName) ? state.activeRunwayName : null);
    const corr = correctedLandingDistance(daResult.pa, daResult.oat, ac.ldgRoll, ac.ldgFifty, {
        headwindKt: headwindKt ?? 0, surfaceCode, wet, contaminated,
        ..._slopeForLanding(icao, slopeRwy),
    });
    if (!corr) return null;
    return _landingVerdict(icao, daResult, corr, headwindKt, activeName || state.activeRunwayName, false, { crosswindKt, crosswindSide });
}
export function _parseWindForAxial(ventStr) {
    const w = parseWindLoose(ventStr);
    return w ? { dir: w.dir, speed: w.speed, gust: w.gust ?? null } : null;
}
export function evaluateLandingFromRaw(icao, metar) {
    const ac = getActiveAircraft();
    if (!ac?.ldgRoll || !ac?.ldgFifty) return null;
    if (!icao || !metar || metar.qnh == null || metar.oat == null) return null;
    const daResult = densityAltitude(metar.elevationFt ?? 0, metar.qnh, metar.oat);
    if (!daResult) return null;
    let headwindKt = null;
    let crosswindKt = null;
    let crosswindSide = null;
    let activeName = null;
    const windGrp = parseWindGroupToKt(metar.raw);
    const wind = windGrp ? { dir: windGrp.dir, speed: windGrp.speed, gust: windGrp.gust } : null;
    const apt = getAirportByICAO(icao);
    if (wind && wind.dir != null && apt?.runways) {
        const dec = getDeclinationForIcao(icao) || 0;
        const sel = selectBestRunway(apt.runways, wind, null, dec);
        if (sel?.active) {
            const magWindDir = (((wind.dir - dec) % 360) + 360) % 360;
            const angle = (magWindDir - sel.active.hdg) * Math.PI / 180;
            headwindKt = Math.round(wind.speed * Math.cos(angle));
            const xw = Math.round(Math.max(wind.speed, wind.gust ?? 0) * Math.sin(angle));
            if (Math.abs(xw) >= 1) {
                crosswindKt = Math.abs(xw);
                crosswindSide = xw > 0 ? 'D' : 'G';
            }
            activeName = sel.active.name;
        }
    }

    const surfaceCode = getRunwaySurface(icao);
    const { wet, contaminated } = _wetFromTokens(metar.raw || '');
    const corr = correctedLandingDistance(daResult.pa, daResult.oat, ac.ldgRoll, ac.ldgFifty, {
        headwindKt: headwindKt ?? 0, surfaceCode, wet, contaminated,
        ..._slopeForLanding(icao, activeName),
    });
    if (!corr) return null;
    return _landingVerdict(icao, daResult, corr, headwindKt, activeName, true, { crosswindKt, crosswindSide });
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

function _haversineNm(lat1, lon1, lat2, lon2) {
    const R = 3440.065, toRad = d => d * Math.PI / 180;
    const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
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
export function stopoverIcaos(route, poses) {
    if (!Array.isArray(route) || route.length < 3) return [];
    const set = new Set((Array.isArray(poses) ? poses : []).map(c => String(c).toUpperCase()));
    const out = [];
    for (const c of route.slice(1, -1)) {
        const code = String(c || '').toUpperCase();
        if (set.has(code) && /^[A-Z][A-Z0-9]{3}$/.test(code) && !out.includes(code)) out.push(code);
    }
    return out;
}
export async function evaluateLandingAtDestination(destIcao) {
    try {
        const code = String(destIcao || '').toUpperCase();
        if (!/^[A-Z][A-Z0-9]{3}$/.test(code)) return null;

        let hit = _destLdgCache.get(code);
        if (!hit || Date.now() - hit.ts >= _DEST_TTL_MS) {
            let raw = '', metarFrom = null, metarDistNm = null;
            const fb = await fetchMetarWithFallback(code);
            if (fb) { raw = fb.raw; metarFrom = fb.from; metarDistNm = fb.distNm; }
            if (!raw) return null;
            hit = { ts: Date.now(), raw, metarFrom, metarDistNm };
            _destLdgCache.set(code, hit);
        }
        const { qnh, oat } = parseMetarQnhOat(hit.raw);
        let landing = null;
        if (qnh != null && oat != null) {
            const elevFt = getSiaAirfield(code)?.elevFt ?? getAirportByICAO(code)?.elevation ?? 0;
            landing = evaluateLandingFromRaw(code, { raw: hit.raw, qnh, oat, elevationFt: elevFt });
            if (landing && hit.metarFrom) { landing.metarFrom = hit.metarFrom; landing.metarDistNm = hit.metarDistNm; }
        }
        return landing;
    } catch { return null; }
}
export function _wetFromTokens(raw) {
    const groups = String(raw || '').toUpperCase().split(/\s+/)
        .filter(t => /^[-+VC]{0,2}[A-Z]{2,8}$/.test(t))
        .map(t => t.replace(/^VC/, ''))
        .filter(t => /RA|SN|SG|PL|GR|GS|DZ|BR|SH|FZ|TS/.test(t));
    const contaminated = groups.some(g => /\+RA|SH|FZ|TS|SN|SG|PL|GR|GS/.test(g));
    const wet = !contaminated && groups.some(g => /RA|DZ|BR/.test(g));
    return { wet, contaminated };
}
function _detectWetFromMetar() {
    const parsed = state.lastParsed;
    if (!parsed || !parsed.base) return { wet: false, contaminated: false };
    const raw = (typeof document !== 'undefined'
        ? document.getElementById('tafInput')?.value
        : '') || '';
    const rawUpper = raw.toUpperCase();
    const tempsStr = (parsed.base.temps?.[0]?.val || '').toLowerCase();
    const has = (code, translations) => {
        if (new RegExp(`(^|\\s)[-+VC]{0,2}${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(rawUpper)) return true;
        return translations.some(t => tempsStr.includes(t));
    };
    const contaminated =
        has('+RA', ['pluie forte']) || has('SHRA', ['averse']) ||
        has('SN', ['neige']) || has('SG', ['neige en grains']) ||
        has('PL', ['granules de glace']) || has('FZRA', ['pluie se congelant', 'pluie verglaçante']) ||
        has('FZDZ', ['bruine verglaçante', 'bruine se congelant']) || has('GR', ['grêle']) || has('GS', ['grésil']);
    const wet = !contaminated && (
        has('RA', ['pluie']) || has('DZ', ['bruine']) || has('BR', ['brume'])
    );

    return { wet, contaminated };
}
