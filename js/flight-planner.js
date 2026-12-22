import { state, memoGet, parseMetarQnhOat } from './core.js';
import { getAirportByICAO } from './terrains.js';
import { getActiveAircraft } from './aircraft-fleet.js';
import { getDeclinationForIcao } from './magvar.js';
import { fetchWindsAloft, fetchWindsAloftMulti, getWindAtAltitude, weightedMeanWind } from './winds-aloft.js';
import { alerteVolsMilitaires } from './vols-militaires-bas.js';
import { fetchRouteElevation, evaluateClearance, fetchMultiSegmentElevation, _greatCirclePoints } from './route-elevation.js';
import { computeRouteAirspaces, routeBbox } from './airspace-profile.js';
import { fetchAirspacesForBbox, espacesIncomplets } from './airspaces.js';
import { loadFreqSources, getServiceFreq } from './freq-sia.js';
import { getSiaAirfield } from './sia-data.js';
import { isAeroNight } from './engine.js';
import { heureReferenceVol } from './notam-hazards.js';
import { distanceNm as greatCircleDistanceNm, initialBearingDeg, destinationPoint, _distToSegmentNm } from './geo.js';
import { analyseNuit, pointsNuit, routeHorsAbords, MARGE_NUIT_MONTAGNE_FT, RAYON_NUIT_KM } from './marge-nuit.js';
import { avecCtr, chargerCtr } from './ctr.js';
import { estPointLibre, limiteProche, loadFrontieres, loadLimitesFir, passagesFrontieres, sortDeFrance } from './frontieres.js';
import { TAXI_MIN_DEP, TAXI_MIN_ARR, INTEGRATION_MIN, minutesJusquAtterrissage, cheapestWaypointInsertion, escaleCode, estTerrainFrancais, trierDestinations } from './route-outils.js';
export { TAXI_MIN_DEP, TAXI_MIN_ARR, INTEGRATION_MIN, minutesJusquAtterrissage, cheapestWaypointInsertion, escaleCode, estTerrainFrancais, trierDestinations };
function _officialElevFt(icao, apt = null) {
    return getSiaAirfield(icao)?.elevFt ?? apt?.elevation ?? null;
}
export function _fallbackProfile(anchors) {
    const ok = (anchors || []).filter(a => Number.isFinite(a?.lat) && Number.isFinite(a?.lon));
    if (ok.length < 2) ok.push({ ...ok[0] });
    const PER_SEG = 8;
    const points = [];
    let distKm = 0;
    for (let s = 0; s < ok.length - 1; s++) {
        const a = ok[s], b = ok[s + 1];
        distKm += greatCircleDistanceNm(a.lat, a.lon, b.lat, b.lon) * 1.852;
        for (let i = 0; i < PER_SEG; i++) {
            const t = i / PER_SEG;
            points.push({
                frac: null,
                lat: a.lat + (b.lat - a.lat) * t,
                lon: a.lon + (b.lon - a.lon) * t,
                elevFt: Math.round((a.elevFt ?? 0) + ((b.elevFt ?? 0) - (a.elevFt ?? 0)) * t),
            });
        }
    }
    const last = ok[ok.length - 1];
    points.push({ frac: 1, lat: last.lat, lon: last.lon, elevFt: Math.round(last.elevFt ?? 0) });
    points.forEach((p, i) => { p.frac = i / (points.length - 1); });
    const elevs = points.map(p => p.elevFt);
    return {
        points,
        minFt: Math.min(...elevs),
        maxFt: Math.max(...elevs),
        distTotalKm: Math.round(distKm),
        noTerrain: true,
    };
}
// Renvoie les espaces traversés et s'ils sont incomplets (cellule ou base SIA non chargée) : à signaler.
async function loadRouteAirspaces(elevProfile, cruiseAltFt) {
    if (!elevProfile?.points?.length) return { groups: null, incomplets: false };
    const bbox = routeBbox(elevProfile.points);
    if (!bbox) return { groups: null, incomplets: false };
    let incomplets = true;
    try { incomplets = await espacesIncomplets(bbox[0], bbox[1], bbox[2], bbox[3]); } catch {  }
    return { groups: await _routeAirspaceGroups(bbox, elevProfile, cruiseAltFt), incomplets };
}
async function _routeAirspaceGroups(bbox, elevProfile, cruiseAltFt) {
    try {
        const items = await fetchAirspacesForBbox(bbox[0], bbox[1], bbox[2], bbox[3]);
        if (!items?.length) return null;
        loadFreqSources();
        const groups = computeRouteAirspaces(elevProfile.points, items, { cruiseAltFt });
        for (const g of groups || []) {
            const fixed = getServiceFreq(g.name);
            if (fixed) g.freq = fixed;
        }
        return groups;
    } catch { return null; }
}
// Réserve finale en navigation : 30 min de jour (NCO.OP.125, plus strict que les 20 min de l'arrêté
// du 24/07/1991 § 5.6.3), 45 min de nuit ; ULM 15 min de jour (arrêté du 17/02/2025, annexe § 4.1.4, inchangé
// par l'arrêté du 16/03/2026, relu le 06/12/2026). L'ULM vole de jour (art. 3, II, 3°) : la nuit reste à 45 min.
const RESERVE_MIN_DAY = 30;
const RESERVE_MIN_NIGHT = 45;
const RESERVE_MIN_DAY_ULM = 15;
export function regulatoryReserveMin({ isNight = false, isULM = false } = {}) {
    if (isNight) return RESERVE_MIN_NIGHT;
    return isULM ? RESERVE_MIN_DAY_ULM : RESERVE_MIN_DAY;
}
const GROUND_MIN = TAXI_MIN_DEP + TAXI_MIN_ARR + INTEGRATION_MIN;
// Forfait d'une escale intermédiaire : posé complet = intégration + roulage à l'arrivée + roulage au redépart ;
// touch-and-go = intégration au circuit seule (pas de roulage) ; survol = rien.
export function forfaitEscaleMin({ pose = false, touch = false } = {}) {
    if (!pose) return 0;
    return touch ? INTEGRATION_MIN : TAXI_MIN_DEP + TAXI_MIN_ARR + INTEGRATION_MIN;
}
// Vol local au voisinage du départ : 30 min de jour, 45 min de nuit (arrêté du 24/07/1991 § 5.6.4).
// La nuit est retenue dès que le départ ou la fin estimée du vol y tombe (localFlightIsNight).
export const LOCAL_RESERVE_MIN_DAY = 30;
export const LOCAL_RESERVE_MIN_NIGHT = 45;
export function localReserveMin(ac = {}, isNight = false) {
    if (isNight) return LOCAL_RESERVE_MIN_NIGHT;
    return ac?.isULM ? RESERVE_MIN_DAY_ULM : LOCAL_RESERVE_MIN_DAY;
}
// Rayon d'action d'un vol local (NM) : aller puis retour au terrain en « min » minutes de vol à la TAS
// de croisière, vent nul. Moitié de la distance parcourue ; null sans durée ou sans vitesse.
export function rayonActionLocalNm(min, tasKt) {
    const m = Number(min), v = Number(tasKt);
    if (!Number.isFinite(m) || m <= 0 || !Number.isFinite(v) || v <= 0) return null;
    return v * Math.min(m, 600) / 60 / 2;
}
// Altitude VRAIE de croisière (M4, audit 23/10) : l'altitude indiquée surestime l'altitude vraie
// par QNH bas (27,3 ft/hPa) ou air froid (4 ft par 1 000 ft et par °C sous ISA). Calé au QNH du départ,
// l'altimètre ne se trompe que si le QNH baisse en route : la retenue QNH est un pire cas, dit comme tel. La marge au relief
// se calcule sur l'altitude vraie, et seul le sens défavorable est appliqué : chaud ou anticyclone
// ne donnent aucun crédit.
export function trueCruiseAltitude(cruiseFt, qnh, oat, source = null, elevFt = 0) {
    const alt = Number.isFinite(cruiseFt) ? cruiseFt : 0;
    const elev = Number.isFinite(elevFt) ? elevFt : 0;
    let qnhPenaltyFt = 0;
    if (Number.isFinite(qnh) && qnh > 0) {
        qnhPenaltyFt = Math.max(0, 27.3 * (1013.25 - qnh));
    }
    let tempPenaltyFt = 0;
    if (Number.isFinite(oat)) {
        const deltaIsa = oat - (15 - 1.98 * (elev / 1000));
        tempPenaltyFt = Math.max(0, 4 * (Math.max(0, alt - elev) / 1000) * -deltaIsa);
    }
    return {
        trueFt: Math.round(alt - qnhPenaltyFt - tempPenaltyFt),
        qnhPenaltyFt: Math.round(qnhPenaltyFt),
        tempPenaltyFt: Math.round(tempPenaltyFt),
        source: qnhPenaltyFt || tempPenaltyFt ? source : null,
    };
}
const altVraieA = wx => ft => trueCruiseAltitude(ft, wx?.qnh, wx?.oat, null, wx?.elevFt).trueFt;
// QNH et température du DÉPART, lus seulement si le terrain affiché est ce départ : pas de correction
// plutôt qu'une correction calée sur un autre terrain.
export function _depQnhOat(fromIcao) {
    try {
        const lp = state?.lastParsed;
        if (!lp?.raw) return null;
        const shown = String(lp.code || '').toUpperCase();
        const req = String(state?.requestedIcao || '').toUpperCase();
        if (shown !== String(fromIcao).toUpperCase() && req !== String(fromIcao).toUpperCase()) return null;
        if (lp.isMetar === false) return null;
        const wx = parseMetarQnhOat(lp.raw) || {};
        return (wx.qnh != null || wx.oat != null) ? { ...wx, elevFt: _officialElevFt(fromIcao, getAirportByICAO(fromIcao)) ?? 0 } : null;
    } catch { return null; }
}
// METAR propre du terrain de début d'une branche (pas de station voisine : la pression d'un autre terrain
// n'est pas celle-ci). Absent ou illisible : null, la branche garde le départ.
async function _legQnhOat(icao) {
    try {
        if (!/^[A-Z][A-Z0-9]{3}$/.test(String(icao || ''))) return null;
        const { fetchMetarWithFallback } = await import('./takeoff-performance.js');
        const m = await fetchMetarWithFallback(icao);
        if (!m?.raw || m.from) return null;
        const wx = parseMetarQnhOat(m.raw) || {};
        return (wx.qnh != null || wx.oat != null)
            ? { ...wx, elevFt: _officialElevFt(icao, getAirportByICAO(icao)) ?? 0 } : null;
    } catch { return null; }
}
// Pire cas de deux relevés : QNH le plus bas, température la plus froide (sens défavorable seulement).
export function pireQnhOat(dep, leg, depIcao, legIcao) {
    if (!leg) return dep ? { ...dep, source: `METAR ${depIcao}` } : null;
    if (!dep) return { ...leg, source: `METAR ${legIcao}` };
    const qnhLeg = leg.qnh != null && (dep.qnh == null || leg.qnh < dep.qnh);
    const oatLeg = leg.oat != null && (dep.oat == null || leg.oat < dep.oat);
    return {
        qnh: qnhLeg ? leg.qnh : dep.qnh,
        oat: oatLeg ? leg.oat : dep.oat,
        elevFt: oatLeg ? leg.elevFt : dep.elevFt,
        source: `METAR ${qnhLeg || oatLeg ? legIcao : depIcao}`,
    };
}
// Marge conseillée : 1 000 ft le jour, 1 500 ft la nuit (FRA.5005 c) 5)).
export function clearanceMinFt(isNight = false) {
    return isNight ? 1500 : 1000;
}
// Hauteur minimale réglementaire : 500 ft au-dessus du sol, de l'eau ou de l'obstacle (SERA.5005 f) 2)) le jour,
// 1 500 ft la nuit (FRA.5005 c) 5)).
export function clearanceLegalFt(isNight = false) {
    return isNight ? 1500 : 500;
}
export const SEMICIRCULAR_MIN_FT = 3000;
export const TRANSITION_ALT_FT = 5000;
// groundFt : sol le plus bas sous la route. La règle s'applique dès que la croisière passe à plus de 3 000 ft
// au-dessus du sol (ASFC, SERA.5005 g)) sur une partie du trajet.
// taFt : altitude de transition de la zone traversée (transitionAltitudeFor), 5 000 ft par défaut.
export function vfrCruiseLevel(cruiseAltFt, trackDeg, groundFt = 0, taFt = TRANSITION_ALT_FT) {
    const sol = Number.isFinite(groundFt) ? Math.max(0, groundFt) : 0;
    if (!Number.isFinite(cruiseAltFt) || cruiseAltFt - sol < SEMICIRCULAR_MIN_FT
        || !Number.isFinite(trackDeg)) return null;
    const odd = (((trackDeg % 360) + 360) % 360) < 180;
    const base = Math.floor(cruiseAltFt / 1000);
    const cands = [];
    for (let n = base - 2; n <= base + 2; n++) {
        if (n < 3 || n > 19) continue;
        if (n % 2 === (odd ? 1 : 0)) cands.push(n * 1000 + 500);
    }
    if (!cands.length) return null;
    const flFt = cands.reduce((a, b) => (Math.abs(b - cruiseAltFt) <= Math.abs(a - cruiseAltFt) ? b : a));
    const ta = Number.isFinite(taFt) && taFt > 0 ? taFt : TRANSITION_ALT_FT;
    const isAltitude = flFt <= ta;
    const label = isAltitude
        ? `${Math.floor(flFt / 1000)} ${String(flFt % 1000).padStart(3, '0')} ft`
        : 'FL' + String(flFt / 100).padStart(3, '0');
    return { flFt, label, band: odd ? '000-179' : '180-359', isAltitude };
}
// Altitudes de transition différentes de 5 000 ft (export AIXM du SIA, scripts/fetch-transition-alt.mjs).
// Une TA est fixée par TMA (AIP ENR 1.7) ; faute de géométrie TMA rattachée, on retient la TA des aérodromes
// le plus proche de chaque point de la route, à moins de TA_RAYON_NM ; sur la route, la plus haute de ces TA.
export const TA_RAYON_NM = 30;
let _taData = null;
export function loadTransitionAltitudes(fetchFn = (u) => fetch(u)) {
    _taData ??= fetchFn('data/transition-altitudes.json')
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null)
        .then(d => { if (!d) _taData = null; return d; });
    return _taData;
}
export function transitionAltitudeFor(points, items) {
    let best = null;
    for (const p of points || []) {
        if (!Number.isFinite(p?.lat) || !Number.isFinite(p?.lon)) continue;
        let near = null;
        for (const [icao, nom, lat, lon, taFt] of items || []) {
            if (!(taFt > 0)) continue;
            const d = greatCircleDistanceNm(p.lat, p.lon, lat, lon);
            if (d <= TA_RAYON_NM && (!near || d < near.d)) near = { d, taFt, icao, nom };
        }
        if (near && (!best || near.taFt > best.taFt)) best = { taFt: near.taFt, icao: near.icao, nom: near.nom };
    }
    return best || { taFt: TRANSITION_ALT_FT, icao: null, nom: null };
}
async function _routeTransitionAlt(points) {
    try {
        const d = await loadTransitionAltitudes();
        const pts = (points || []).filter((_, i, a) => i % 5 === 0 || i === a.length - 1);
        return transitionAltitudeFor(pts, d?.items);
    } catch { return transitionAltitudeFor([], []); }
}
// Heure de départ du plan : celle choisie par le pilote (params.departMs), sinon maintenant.
const _departMs = (params) => (Number.isFinite(params?.departMs) ? params.departMs : Date.now());
// Comme flightIsNight (R69) : nuit dès qu'une partie de [départ, arrivée + réserve] tombe dans la nuit.
// Heure du vol local : celle du verdict (heure choisie sur le TAF, sinon départ prévu, sinon maintenant).
// Un vol prévu ce soir et préparé l'après-midi est jugé de nuit (audit du 06/12/2026, P2-6).
export function heureDuVolMs(nowMs = Date.now()) {
    return heureReferenceVol(nowMs, state.lastParsed, state.manualTargetHour, state.planDepartHour);
}
export function localFlightIsNight(icao, tripMin, nowMs = heureDuVolMs(), reserveMin = LOCAL_RESERVE_MIN_DAY) {
    if (typeof SunCalc === 'undefined' || !icao) return false;
    const memo = memoGet(icao);
    const apt = memo?.lat == null ? getAirportByICAO(icao) : null;
    const lat = memo?.lat ?? apt?.lat ?? null;
    const lon = memo?.lon ?? apt?.lon ?? null;
    if (lat == null || lon == null) return false;
    const nowNum = nowMs instanceof Date ? nowMs.getTime() : Number(nowMs);
    const endMs = nowNum + (Math.max(0, tripMin || 0) + Math.max(0, reserveMin || 0)) * 60000;
    return isAeroNight(lat, lon, new Date(nowNum)) || isAeroNight(lat, lon, new Date(endMs));
}
export const ceil1 = (x) => Math.ceil(x * 10 - 1e-6) / 10 + 0;
export const ceilMin = (x) => Math.ceil(x - 1e-6) + 0;
export function computeLocalFuelDevis(tripMin, ac = {}, isNight = false) {
    // Consommation absente de la fiche avion : 35 L/h par défaut, signalé au pilote (burnDefaut).
    const burnDefaut = !(ac?.fuelBurnLph > 0);
    const burn = burnDefaut ? 35 : ac.fuelBurnLph;
    const groundMin = TAXI_MIN_DEP + TAXI_MIN_ARR;
    const reserveBaseMin = localReserveMin(ac, isNight);
    const reserveMin = reserveBaseMin + (ac?.reserveExtraMin || 0);
    const tripRaw = tripMin / 60 * burn, groundRaw = groundMin / 60 * burn, reserveRaw = reserveMin / 60 * burn;
    const unusableRaw = (ac?.unusableFuelL > 0) ? ac.unusableFuelL : 0;
    const tripL = ceil1(tripRaw);
    const groundL = ceil1(groundRaw);
    const reserveL = ceil1(reserveRaw);
    const unusableL = ceil1(unusableRaw);
    return {
        local: true, tripMin, tripFuelL: tripL, burnLph: burn, burnDefaut,
        groundMin, groundL,
        reserveMin, reserveL,
        reserveBaseMin, reserveExtraMin: ac?.reserveExtraMin || 0,
        unusableL,
        totalL: ceil1(tripRaw + groundRaw + reserveRaw + unusableRaw),
    };
}
const OBSTACLE_CORRIDOR_NM = 0.5;
const EPS_FRAC = 1e-9;
// Z sécu : relief et obstacles retenus dans une bande de ±5 NM de part et d'autre de la route (décision pilote
// 07/11 ; audit C-05), relief lu tous les 0,25 NM et, à part, à leur propre zoom, sur les parallèles à ±2,5 et ±5 NM.
export const ZSECU_BAND_NM = 5;
const ZSECU_PAS_NM = 0.25;
const ZSECU_OFFSETS_NM = [-5, -2.5, 2.5, 5];
// SERA.5005 f) 2) : un obstacle proche de plusieurs branches (aller-retour, point tournant) se juge à l'altitude de chacune.
export function obstaclesParBranche(profil, obstacles, corridorNm) {
    const points = profil?.points ?? [], fins = profil?.finsBranches ?? [1];
    const parBranche = fins.flatMap((f1, i) => {
        const f0 = fins[i - 1] ?? 0;
        const branche = fins.length > 1 ? points.filter(p => p.frac >= f0 - EPS_FRAC && p.frac <= f1 + EPS_FRAC) : points;
        return (obstaclesNearRoute(branche, obstacles, corridorNm) ?? []).map(o => ({ ...o, frac: Math.min(f1, f0 + o.frac * (f1 - f0)) }));
    });
    return parBranche.length ? parBranche : null;
}
export function obstaclesNearRoute(points, obstacles, corridorNm) {
    const pts = (points || []).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));
    if (pts.length < 2 || !obstacles?.length) return null;
    const cumNm = [0];
    let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
    for (let i = 0; i < pts.length; i++) {
        if (i) cumNm.push(cumNm[i - 1] + greatCircleDistanceNm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon));
        if (pts[i].lat < minLat) minLat = pts[i].lat;
        if (pts[i].lat > maxLat) maxLat = pts[i].lat;
        if (pts[i].lon < minLon) minLon = pts[i].lon;
        if (pts[i].lon > maxLon) maxLon = pts[i].lon;
    }
    const totalNm = cumNm[cumNm.length - 1] || 1;
    const padLat = corridorNm / 60 + 0.02;
    const padLon = corridorNm / (60 * Math.max(0.2, Math.cos((minLat + maxLat) / 2 * Math.PI / 180))) + 0.03;
    const out = [];
    for (const o of obstacles) {
        if (o.elevFt == null) continue;
        if (o.lat < minLat - padLat || o.lat > maxLat + padLat
            || o.lon < minLon - padLon || o.lon > maxLon + padLon) continue;
        let best = null;
        for (let i = 0; i < pts.length - 1; i++) {
            const d = _distToSegmentNm(o, pts[i], pts[i + 1]);
            if (!best || d.nm < best.nm) best = { nm: d.nm, atdNm: cumNm[i] + d.atdNm };
        }
        if (best && best.nm <= corridorNm) {
            out.push({
                lat: o.lat, lon: o.lon,
                frac: Math.min(1, Math.max(0, best.atdNm / totalNm)),
                topFt: o.elevFt, hFt: o.hFt ?? null,
                type: o.type || '', name: o.name || '',
                distNm: Math.round(best.nm * 10) / 10,
            });
        }
    }
    out.sort((a, b) => a.frac - b.frac);
    return out.length ? out : null;
}
async function _baseObstacles() {
    try {
        const mod = await import('./radio-points.js');
        const data = await mod.loadObstacles();
        return data?.obstacles ?? null;
    } catch { return null; }
}
async function _routeObstacles(elevProfile, corridorNm = OBSTACLE_CORRIDOR_NM) {
    if (!elevProfile?.points?.length) return null;
    return obstaclesParBranche(elevProfile, await _baseObstacles(), corridorNm);
}
const _destPoint = destinationPoint;
const _bearingDeg = (a, b) => initialBearingDeg(a.lat, a.lon, b.lat, b.lon);
export function bandSamplePoints(points, offsetsNm = ZSECU_OFFSETS_NM) {
    const pts = (points || []).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));
    const out = [];
    for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        if (a === b) continue;
        const brg = _bearingDeg(a, b);
        for (const off of offsetsNm) {
            const q = _destPoint(pts[i].lat, pts[i].lon, brg + (off < 0 ? -90 : 90), Math.abs(off));
            out.push({ ...q, frac: pts[i].frac ?? null });
        }
    }
    return out;
}
function _secteurExterieur(t, versAvant, versApres) {
    const out = [];
    const devant = (brg, vers) => Math.cos((brg - vers) * Math.PI / 180) > 0;
    for (let r = ZSECU_PAS_NM; r <= ZSECU_BAND_NM; r += ZSECU_PAS_NM) {
        const n = Math.ceil(2 * Math.PI * r / ZSECU_PAS_NM);
        for (let k = 0; k < n; k++) {
            const brg = 360 * k / n;
            if (!devant(brg, versAvant) && !devant(brg, versApres)) out.push({ ..._destPoint(t.lat, t.lon, brg, r), frac: t.frac });
        }
    }
    return out;
}
export function echantillonsBande(points, fracsTournants = []) {
    const pts = (points || []).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));
    const out = bandSamplePoints(pts);
    let brgAvant = null;
    for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const longNm = greatCircleDistanceNm(a.lat, a.lon, b.lat, b.lon), brg = _bearingDeg(a, b);
        if (!longNm) continue;
        const tournant = brgAvant != null && fracsTournants.includes(a.frac);
        if (tournant) out.push(..._secteurExterieur(a, brgAvant + 180, brg));
        const n = Math.ceil(longNm / ZSECU_PAS_NM);
        for (let k = brgAvant == null || tournant ? 0 : 1; k <= n; k++) {
            const axe = _destPoint(a.lat, a.lon, brg, longNm * k / n);
            const frac = a.frac + (b.frac - a.frac) * k / n;
            for (let off = -ZSECU_BAND_NM; off <= ZSECU_BAND_NM; off += ZSECU_PAS_NM) {
                out.push({ ..._destPoint(axe.lat, axe.lon, brg + (off < 0 ? -90 : 90), Math.abs(off)), frac });
            }
        }
        brgAvant = brg;
    }
    return out;
}
async function _lireRelief(samples) {
    try {
        const { sampleElevationsTerrarium } = await import('./terrain-tiles.js');
        const elevsM = await sampleElevationsTerrarium(samples);
        if (!Array.isArray(elevsM) || elevsM.length !== samples.length) return [];
        return samples.map((p, k) => ({ ...p, elevFt: Math.round(elevsM[k] * 3.28084) }))
            .filter(p => p.frac != null && Number.isFinite(p.elevFt));
    } catch { return []; }
}
async function _bandTerrain(elevProfile, fracsTournants) {
    if (!elevProfile?.points?.length || elevProfile.noTerrain) return { terrain: null, fineOk: false };
    const fine = await _lireRelief(echantillonsBande(elevProfile.points, fracsTournants));
    const terrain = [...fine, ...await _lireRelief(bandSamplePoints(elevProfile.points))];
    return { terrain: terrain.length ? terrain : null, fineOk: fine.length > 0 };
}
async function _zSecuBand(elevReal, fracsTournants) {
    if (!elevReal?.points?.length) return null;
    const [{ terrain, fineOk }, base] = await Promise.all([_bandTerrain(elevReal, fracsTournants), _baseObstacles()]);
    return {
        widthNm: ZSECU_BAND_NM, terrain, obstacles: obstaclesParBranche(elevReal, base, ZSECU_BAND_NM),
        terrainOk: fineOk, obstaclesOk: base?.length > 0,
    };
}
const _estEtranger = w => !estPointLibre(w.icao) && !estTerrainFrancais(getAirportByICAO(w.icao) ?? w);
async function _horsDeFrance(points, terrains) {
    const [frontieres, limitesFir] = await Promise.all([loadFrontieres(), loadLimitesFir()]);
    return !frontieres || terrains.some(_estEtranger) || passagesFrontieres(points, frontieres).length > 0 || sortDeFrance(points, limitesFir);
}
async function _controleNuit({ waypoints, elevReal, zSecuBand, routeObstacles, branches, abords }) {
    const siBaseLue = obstacles => (zSecuBand?.obstaclesOk ? obstacles ?? [] : null);
    // FRA.5005 c) : CTR, ou 12 km autour d'un aérodrome ; un point libre n'en est pas un.
    const [ctrs, frontieres, limitesFir] = await Promise.all([chargerCtr(), loadFrontieres(), loadLimitesFir()]);
    const terrains = avecCtr(abords.filter(w => !estPointLibre(w.icao)), ctrs);
    return analyseNuit({
        profil: elevReal,
        bande: zSecuBand?.terrainOk ? zSecuBand.terrain : null,
        obstacles: siBaseLue(zSecuBand?.obstacles),
        obstaclesAxe: siBaseLue(routeObstacles),
        branches: branches.map(b => ({ ...b, depSansAbords: estPointLibre(b.dep), arrSansAbords: estPointLibre(b.arr) })),
        abords: terrains,
        etranger: await _horsDeFrance(waypoints, waypoints)
            || limiteProche(routeHorsAbords(elevReal?.points ?? [], terrains), frontieres, limitesFir, RAYON_NUIT_KM),
    });
}

const KT_TO_KMH = 1.852;

export { greatCircleDistanceNm };

export function trueCourseDeg(lat1, lon1, lat2, lon2) {
    const toRad = (d) => d * Math.PI / 180;
    const toDeg = (r) => r * 180 / Math.PI;
    const φ1 = toRad(lat1), φ2 = toRad(lat2);
    const Δλ = toRad(lon2 - lon1);
    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function windCorrection(tcTrueCap, tasKt, wind) {
    if (!wind || tasKt <= 0) {
        return { wcaDeg: 0, driftDeg: 0, gsKt: tasKt, headwindKt: 0, crosswindKt: 0 };
    }
    const toRad = (d) => d * Math.PI / 180;

    const angle = toRad(wind.dir - tcTrueCap);
    const crosswind = wind.speedKt * Math.sin(angle);
    const headwind = wind.speedKt * Math.cos(angle);

    const sinWca = Math.max(-1, Math.min(1, crosswind / tasKt));
    const wcaRad = Math.asin(sinWca);
    const wcaDeg = wcaRad * 180 / Math.PI;

    // Vent traversier ≥ TAS : aucun cap ne tient la route, quelle que soit la composante arrière.
    const gsKt = Math.abs(crosswind) >= tasKt ? 0 : Math.max(0, tasKt * Math.cos(wcaRad) - headwind);

    return {
        wcaDeg: Math.round(wcaDeg * 10) / 10,
        driftDeg: Math.round(-wcaDeg * 10) / 10,
        gsKt: Math.round(gsKt),
        headwindKt: Math.round(headwind),
        crosswindKt: Math.round(crosswind),
    };
}

export function legDeclination(depDecl, arrDecl) {
    const a = Number.isFinite(depDecl) ? depDecl : null, b = Number.isFinite(arrDecl) ? arrDecl : null;
    if (a == null && b == null) return null;
    return Math.round(((a ?? b) + (b ?? a)) / 2 * 10) / 10;
}
export function magneticTrackDeg(trueCourse, declination = 0) {
    if (!Number.isFinite(trueCourse) || !Number.isFinite(declination)) return null;
    return ((trueCourse - declination) % 360 + 360) % 360;
}
export function trueToMagneticHdg(trueHdg, declination) {
    if (!Number.isFinite(trueHdg) || !Number.isFinite(declination)) return null;
    return Math.round((((trueHdg - declination) % 360) + 360) % 360);
}

export function climbExtraFuelL({ cruiseAltFt, depElevFt = 0, climbFpm, climbBurnLph, fuelBurnLph }) {
    if (!(climbFpm > 0) || !(climbBurnLph > 0) || !(fuelBurnLph > 0) || !Number.isFinite(cruiseAltFt)) return 0;
    const climbMin = Math.max(0, cruiseAltFt - (Number.isFinite(depElevFt) ? depElevFt : 0)) / climbFpm;
    return Math.max(0, climbMin / 60 * (climbBurnLph - fuelBurnLph));
}
export function computeFuel(legTimeMin, fuelBurnLph, reserveMin, groundMin = 0, extraTripL = 0) {
    const tripFuelL = (legTimeMin / 60) * fuelBurnLph + (extraTripL > 0 ? extraTripL : 0);
    const reserveL = (reserveMin / 60) * fuelBurnLph;
    const groundL = (groundMin / 60) * fuelBurnLph;
    return {
        tripFuelL: ceil1(tripFuelL),
        tripRawL: tripFuelL,
        reserveL: ceil1(reserveL),
        groundMin: Math.round(groundMin),
        groundL: ceil1(groundL),
        totalL: ceil1(tripFuelL + reserveL + groundL),
        totalRawL: tripFuelL + reserveL + groundL,
    };
}
// Branche dégagement (NCO.OP.125) : carburant pour rejoindre la destination, puis le dégagement, plus
// la réserve. La vitesse sol est recalculée sur le cap de la branche avec le vent : la moyenne de la
// route ignorait un vent de face sur le déroutement (audit 27/09).
export function computeDiversionLeg(destLat, destLon, divLat, divLon, fuelBurnLph, tasKt, wind = null, refGsKt = 0) {
    if (!Number.isFinite(destLat) || !Number.isFinite(destLon)
        || !Number.isFinite(divLat) || !Number.isFinite(divLon)) return null;
    const distNm = greatCircleDistanceNm(destLat, destLon, divLat, divLon);
    const out = { distNm: Math.round(distNm * 10) / 10, timeMin: null, fuelL: null, gsFallback: false };
    let gsKt = 0, gsFallback = false;
    const tc = trueCourseDeg(destLat, destLon, divLat, divLon);
    out.trueCourse = Math.round(tc);
    out.trueHeading = Math.round(tc) % 360;
    if (tasKt > 0) {
        const wcDiv = windCorrection(tc, tasKt, wind);
        gsFallback = !(wcDiv.gsKt > 0);
        gsKt = gsFallback ? 0 : wcDiv.gsKt;
        out.impossible = gsFallback;
        if (!gsFallback && Number.isFinite(wcDiv.wcaDeg)) out.trueHeading = Math.round((tc + wcDiv.wcaDeg + 360) % 360);
    } else if (refGsKt > 0) {
        gsKt = refGsKt;
    }
    out.gsFallback = gsFallback;
    if (!(gsKt > 0)) return out;
    out.gsKt = gsKt;
    if (!(fuelBurnLph > 0)) return out;
    const timeMin = distNm / gsKt * 60 + INTEGRATION_MIN;
    out.timeMin = ceilMin(timeMin);
    out.fuelRawL = timeMin / 60 * fuelBurnLph;
    out.fuelL = ceil1(out.fuelRawL);
    return out;
}
function _diversionFor(toLat, toLon, diversionIcao, fuelBurnLph, tasKt, wind, declination = null) {
    const code = String(diversionIcao || '').toUpperCase();
    if (!code) return null;
    const apt = getAirportByICAO(code);
    const memo = memoGet(code);
    const lat = memo?.lat ?? apt?.lat ?? null;
    const lon = memo?.lon ?? apt?.lon ?? null;
    if (lat == null || lon == null) return null;
    const d = computeDiversionLeg(toLat, toLon, lat, lon, fuelBurnLph, tasKt, wind);
    if (!d) return null;
    const declDiv = legDeclination(declination, getDeclinationForIcao(code, { lat, lon }));
    return { icao: code, ...d, declination: declDiv, magHeading: trueToMagneticHdg(d.trueHeading, declDiv) };
}
export function diversionTerrainMaxFt(profile, obstacles, bandTerrain = null) {
    let max = -Infinity;
    for (const p of profile?.points || []) if (Number.isFinite(p.elevFt) && p.elevFt > max) max = p.elevFt;
    for (const p of bandTerrain || []) if (Number.isFinite(p.elevFt) && p.elevFt > max) max = p.elevFt;
    for (const o of obstacles || []) if (Number.isFinite(o.topFt) && o.topFt > max) max = o.topFt;
    return max === -Infinity ? null : Math.round(max);
}
// Z sécu : point le plus haut + marge réglementaire, arrondi aux 500 ft supérieurs (null si relief inconnu).
export function zSecuFt(highestFt, marginFt = 1000) {
    return Number.isFinite(highestFt) ? Math.ceil((highestFt + marginFt) / 500) * 500 : null;
}
const _margeFt = (plan, montagne) => (montagne ? MARGE_NUIT_MONTAGNE_FT : plan.clearanceRegFt ?? 1000);
export function margeZSecuFt(plan, f0, f1) {
    return _margeFt(plan, plan.nuit?.points.some(p => p.montagne && p.frac >= f0 && p.frac <= f1));
}
// Tronçons du plan, source unique de l'écran et du PDF (log de nav, résumé, profil).
// Valeurs brutes (null si inconnues) : la mise en forme reste à l'affichage.
export function navLogLegs(plan, { tasKt = null } = {}) {
    if (!plan) return [];
    const multi = Array.isArray(plan.legs) && plan.legs.length > 0;
    const legs = multi ? plan.legs : [{
        from: plan.from, to: plan.to, distanceNm: plan.distanceNm, trueCourse: plan.trueCourse,
        magHeading: plan.magHeading, legTimeMin: plan.legTimeMin, groundSpeed: plan.groundSpeed,
        cruiseAltFt: plan.cruiseAltFt, fuel: { tripFuelL: plan.fuel?.tripFuelL },
    }];
    const declDe = (b) => (b.declination !== undefined ? b.declination : plan.declination ?? null);
    const prof = plan.elevationProfile;
    const total = legs.reduce((s, lg) => s + (lg.distanceNm || 0), 0);
    const terrainOk = !!prof?.points?.length && total > 0 && !prof.noTerrain;
    const num = v => (Number.isFinite(v) ? v : null);
    let start = 0;
    let remain = total;
    const out = legs.map((lg, i) => {
        const a = start, b = start + (lg.distanceNm || 0);
        start = b;
        let highest = null;
        if (terrainOk) {
            for (const p of prof.points) {
                const f = p.frac == null ? null : p.frac * total;
                if (f != null && f >= a - 1 && f <= b + 1 && Number.isFinite(p.elevFt) && (highest == null || p.elevFt > highest)) highest = p.elevFt;
            }
            for (const p of (plan.zSecuBand?.terrain || [])) {
                const f = p.frac == null ? null : p.frac * total;
                if (f != null && f >= a - 1 && f <= b + 1 && Number.isFinite(p.elevFt) && (highest == null || p.elevFt > highest)) highest = p.elevFt;
            }
            for (const o of (plan.zSecuBand?.obstacles || plan.obstacles || [])) {
                const f = (o.frac ?? -1) * total;
                if (f >= a - 1 && f <= b + 1 && Number.isFinite(o.topFt) && (highest == null || o.topFt > highest)) highest = o.topFt;
            }
        }
        const row = {
            fromIcao: lg.from?.icao ?? null, toIcao: lg.to?.icao ?? null,
            distNm: num(lg.distanceNm), distRemainNm: num(remain),
            trueCourse: num(lg.trueCourse), rmDeg: magneticTrackDeg(lg.trueCourse, declDe(lg)), cmDeg: num(lg.magHeading),
            zSecuFt: zSecuFt(highest, margeZSecuFt(plan, (a - 1) / total, (b + 1) / total)), zRetFt: num(lg.cruiseAltFt ?? plan.cruiseAltFt),
            gsKt: num(lg.groundSpeed),
            tsvMin: (tasKt && lg.distanceNm) ? Math.round(lg.distanceNm / tasKt * 60) : null,
            tavMin: num(lg.legTimeMin),
            // Conso de la branche = vol + forfait de l'escale où elle arrive (déjà compté dans le roulage du devis).
            fuelVolL: num(lg.fuel?.tripFuelL),
            escaleMin: num(lg.escale?.min) ?? 0,
            escaleL: num(lg.escale?.L) ?? 0,
            fuelL: Number.isFinite(lg.fuel?.tripFuelL)
                ? Math.round((lg.fuel.tripFuelL + (num(lg.escale?.L) ?? 0)) * 10) / 10 : null,
            pose: multi && i < legs.length - 1 && !!plan.legPoses?.[i],
            touch: multi && i < legs.length - 1 && !!plan.legPoses?.[i] && !!plan.legTouches?.[i],
            poseEnd: multi ? (plan.legPoses ? !!plan.legPoses[i] : i === legs.length - 1) : true,
            diversion: false,
        };
        remain -= lg.distanceNm || 0;
        return row;
    });
    out.totalFuelL = plan.fuel?.impossible || out.some(r => r.fuelL == null)
        ? null : Math.round(out.reduce((s, r) => s + (r.fuelL || 0), 0) * 10) / 10;
    const div = plan.fuel?.diversion;
    if (div?.icao && Number.isFinite(div.distNm)) {
        out.push({
            fromIcao: legs[legs.length - 1].to?.icao ?? null, toIcao: div.icao,
            distNm: div.distNm, distRemainNm: div.distNm,
            trueCourse: num(div.trueCourse), rmDeg: magneticTrackDeg(div.trueCourse, declDe(div)), cmDeg: num(div.magHeading),
            zSecuFt: zSecuFt(div.terrainMaxFt, _margeFt(plan, div.montagne)), zRetFt: null, gsKt: num(div.gsKt),
            tsvMin: (tasKt && div.distNm) ? Math.round(div.distNm / tasKt * 60 + INTEGRATION_MIN) : null,
            tavMin: num(div.timeMin), fuelL: num(div.fuelL),
            pose: false, poseEnd: true, diversion: true, gsFallback: !!div.gsFallback,
        });
    }
    return out;
}
async function _withDiversionTerrain(div, destLat, destLon, destElevFt, isNight) {
    if (!div?.icao) return div;
    try {
        const apt = getAirportByICAO(div.icao);
        const memo = memoGet(div.icao);
        const lat = memo?.lat ?? apt?.lat ?? null;
        const lon = memo?.lon ?? apt?.lon ?? null;
        if (lat == null || lon == null) return div;
        const terrain = { icao: div.icao, lat, lon };
        if (isNight) div.obstaclesInconnus = await _horsDeFrance([{ lat: destLat, lon: destLon }, terrain], [terrain]) || !(await _baseObstacles())?.length;
        const prof = await fetchRouteElevation(destLat, destLon, lat, lon, null,
            [destElevFt ?? null, _officialElevFt(div.icao, apt)]);
        if (!prof?.points?.length || prof.noTerrain) return div;
        const [obstacles, { terrain: relief }] = await Promise.all([_routeObstacles(prof, ZSECU_BAND_NM), _bandTerrain(prof)]);
        const terrainMaxFt = diversionTerrainMaxFt(prof, obstacles, relief);
        if (terrainMaxFt != null) div.terrainMaxFt = terrainMaxFt;
        if (isNight) div.montagne = pointsNuit({ points: prof.points, bande: relief, abords: [] }).some(p => p.montagne);
    } catch { }
    return div;
}
function _withDiversion(fuel, diversion) {
    if (diversion?.impossible) return fuel.impossible ? { ...fuel, diversion, diversionL: null } : fuelImpossible({ ...fuel, diversion, diversionL: null });
    if (!diversion?.fuelL) return { ...fuel, diversion: diversion ?? null, diversionL: 0 };
    return {
        ...fuel,
        diversion,
        diversionL: diversion.fuelL,
        totalL: ceil1((fuel.totalRawL ?? fuel.totalL) + (diversion.fuelRawL ?? diversion.fuelL)),
        totalRawL: (fuel.totalRawL ?? fuel.totalL) + (diversion.fuelRawL ?? diversion.fuelL),
    };
}
export function fuelImpossible(fuel) {
    return { ...fuel, impossible: true, tripFuelL: null, totalL: null };
}
// Le carburant inutilisable du manuel n'est jamais consommable mais reste dans le réservoir :
// le total requis l'inclut (retour pilote 19/09).
export function withUnusableFuel(fuel, unusableFuelL) {
    const unusableL = Math.round(((unusableFuelL > 0) ? unusableFuelL : 0) * 10) / 10;
    if (!(unusableL > 0)) return { ...fuel, unusableL: 0 };
    return {
        ...fuel,
        unusableL,
        totalL: fuel.totalL == null ? null : ceil1((fuel.totalRawL ?? fuel.totalL) + unusableL),
    };
}
export function computeLeg2Fuel({ distNm = null, localMin = null, tasKt, fuelBurnLph, reserveMin }) {
    if (!(tasKt > 0) || !(fuelBurnLph > 0)) return null;
    const isLocal = !(distNm > 0);
    const navTimeMin = isLocal ? localMin : distNm / tasKt * 60;
    if (!(navTimeMin > 0)) return null;
    const navL = navTimeMin / 60 * fuelBurnLph;
    const groundL = GROUND_MIN / 60 * fuelBurnLph;
    const reserveL = reserveMin / 60 * fuelBurnLph;
    return {
        isLocal,
        navTimeMin: ceilMin(navTimeMin),
        navL: ceil1(navL),
        groundMin: GROUND_MIN,
        groundL: ceil1(groundL),
        reserveMin,
        reserveL: ceil1(reserveL),
        totalL: ceil1(navL + groundL + reserveL),
    };
}
// Bilan carburant d'une 2ᵉ étape enchaînée sans ravitaillement. saisie : { icao, min } du formulaire ;
// terrain : { lat, lon, name } du code saisi s'il est connu ; dest1 : arrivée de l'étape 1 ; fuelL : carburant
// embarqué (0 ou null si non saisi) ; capaciteL : capacité totale des réservoirs ; totalL1 : requis de l'étape 1.
// Vers un terrain : réserve réglementaire ; sans terrain, vol local de saisie.min minutes : réserve de vol local.
export function leg2Bilan({ saisie = {}, terrain = null, dest1 = null, ac = null, isNight = false,
    tasKt, burnLph, fuelL = null, capaciteL = null, totalL1 = null } = {}) {
    const icao = String(saisie.icao || '').toUpperCase();
    const icaoValide = /^[A-Z][A-Z0-9]{3}$/.test(icao);
    const localMin = Math.max(0, Math.min(600, Math.round(parseFloat(saisie.min)) || 0));
    let info = null;
    if (icaoValide && terrain?.lat != null && terrain?.lon != null && dest1?.lat != null && dest1?.lon != null) {
        info = { icao, name: terrain.name && terrain.name !== icao ? terrain.name : null,
                 distNm: greatCircleDistanceNm(dest1.lat, dest1.lon, terrain.lat, terrain.lon) };
    }
    const perso = Number.isFinite(ac?.reserveExtraMin) ? Math.max(0, Math.min(60, ac.reserveExtraMin)) : 0;
    const leg2 = (info || localMin > 0) ? computeLeg2Fuel({
        distNm: info ? info.distNm : null,
        localMin: info ? null : localMin,
        tasKt, fuelBurnLph: burnLph,
        reserveMin: (info ? regulatoryReserveMin({ isNight, isULM: !!ac?.isULM }) : localReserveMin(ac, isNight)) + perso,
    }) : null;
    const onBoardRaw = fuelL > 0 ? fuelL : null;
    // Embarqué et requis comptent tous deux l'inutilisable : plafond = capacité totale.
    const usable = capaciteL;
    const onBoard = (onBoardRaw != null && usable != null) ? Math.min(onBoardRaw, usable) : onBoardRaw;
    const req2legs = (leg2 && totalL1 != null) ? Math.round((totalL1 + leg2.totalL) * 10) / 10 : null;
    const manque = (req2legs != null && onBoard != null) ? Math.round((req2legs - onBoard) * 10) / 10 : null;
    return { icao: info ? info.icao : (icaoValide ? icao : ''), icaoInconnu: !info && icaoValide,
             info, localMin, leg2, onBoard, onBoardRaw, usable, req2legs, manque };
}

export async function computeFlightPlan(fromIcao, toIcao, params) {
    if (!Number.isFinite(params?.tasKt) || params.tasKt <= 0) return null;
    if (!fromIcao || !toIcao || fromIcao === toIcao) return null;
    if (!params || typeof params.cruiseAltFt !== 'number') return null;
    const _legAlt0 = Array.isArray(params.legAltitudesFt) ? params.legAltitudesFt[0] : null;
    if (Number.isFinite(_legAlt0) && _legAlt0 > 0) params = { ...params, cruiseAltFt: Math.round(_legAlt0) };

    const fromApt = getAirportByICAO(fromIcao);
    const toApt = getAirportByICAO(toIcao);
    const fromMemo = memoGet(fromIcao);
    const toMemo = memoGet(toIcao);

    const fromLat = fromMemo?.lat ?? fromApt?.lat ?? null;
    const fromLon = fromMemo?.lon ?? fromApt?.lon ?? null;
    const toLat = toMemo?.lat ?? toApt?.lat ?? null;
    const toLon = toMemo?.lon ?? toApt?.lon ?? null;

    if (fromLat == null || toLat == null) return null;

    const distNm = greatCircleDistanceNm(fromLat, fromLon, toLat, toLon);
    const distKm = Math.round(distNm * KT_TO_KMH);
    const tc = trueCourseDeg(fromLat, fromLon, toLat, toLon);

    const midLat = (fromLat + toLat) / 2;
    const midLon = (fromLon + toLon) / 2;
    const midEtaMs = _departMs(params) + (distNm / (params.tasKt || 100)) * 3600000 / 2;
    const winds = await fetchWindsAloft(midLat, midLon, midEtaMs);
    const wind = winds ? getWindAtAltitude(winds, params.cruiseAltFt) : null;

    const declination = legDeclination(getDeclinationForIcao(fromIcao, { lat: fromLat, lon: fromLon }), getDeclinationForIcao(toIcao, { lat: toLat, lon: toLon }));

    const wc = windCorrection(tc, params.tasKt, wind);

    const trueHdg = (tc + wc.wcaDeg + 360) % 360;
    const magHdg = trueToMagneticHdg(trueHdg, declination);

    const gsKt = wc.gsKt > 0 ? wc.gsKt : null;
    const legTimeMin = gsKt ? distNm / gsKt * 60 : null;
    const reserveMin = regulatoryReserveMin(params)
        + (Number.isFinite(params.reserveExtraMin) ? Math.max(0, Math.min(60, params.reserveExtraMin)) : 0);
    const diversion = await _withDiversionTerrain(
        _diversionFor(toLat, toLon, params.diversionIcao, params.fuelBurnLph, params.tasKt, wind, declination),
        toLat, toLon, _officialElevFt(toIcao, toApt), params.isNight);
    const fuel0 = withUnusableFuel(_withDiversion(
        { ...computeFuel(legTimeMin ?? 0, params.fuelBurnLph, reserveMin, GROUND_MIN,
            climbExtraFuelL({ ...params, depElevFt: _officialElevFt(fromIcao, fromApt) })), reserveMin },
        diversion), params.unusableFuelL);
    const fuel = gsKt ? fuel0 : fuelImpossible(fuel0);

    const elevReal = await fetchRouteElevation(fromLat, fromLon, toLat, toLon, null,
        [_officialElevFt(fromIcao, fromApt), _officialElevFt(toIcao, toApt)]);
    const elevProfile = elevReal ?? _fallbackProfile([
        { lat: fromLat, lon: fromLon, elevFt: _officialElevFt(fromIcao, fromApt) ?? 0 },
        { lat: toLat, lon: toLon, elevFt: _officialElevFt(toIcao, toApt) ?? 0 },
    ]);
    const [routeObstacles, zSecuBand] = await Promise.all([_routeObstacles(elevReal), _zSecuBand(elevReal)]);
    const transitionAlt = await _routeTransitionAlt(elevProfile?.points);
    const clearanceRegFt = clearanceMinFt(params.isNight);
    const legalClearanceFt = clearanceLegalFt(params.isNight);
    const depWx = _depQnhOat(fromIcao);
    const trueCruise = trueCruiseAltitude(params.cruiseAltFt, depWx?.qnh, depWx?.oat,
        depWx ? `METAR ${fromIcao}` : null, depWx?.elevFt);
    const extremites = [{ icao: fromIcao, lat: fromLat, lon: fromLon }, { icao: toIcao, lat: toLat, lon: toLon }];
    const { nuit, clearance } = params.isNight ? await _controleNuit({
        waypoints: extremites, abords: extremites, elevReal, zSecuBand, routeObstacles,
        branches: [{ f0: 0, f1: 1, altFt: params.cruiseAltFt, trueFt: trueCruise.trueFt, vraieA: altVraieA(depWx), gsKt, nm: distNm, poseEnd: true, dep: fromIcao, arr: toIcao }],
    }) : {
        nuit: null,
        clearance: elevReal
            ? evaluateClearance(elevProfile, trueCruise.trueFt, clearanceRegFt, routeObstacles, 0, 1, legalClearanceFt)
            : null,
    };
    const { groups: routeAirspaces, incomplets: espacesAeriensIncomplets } = await loadRouteAirspaces(elevProfile, params.cruiseAltFt);
    const volsMilitaires = elevReal ? alerteVolsMilitaires(elevProfile, [{
        debutMs: _departMs(params), finMs: _departMs(params) + (legTimeMin ?? 0) * 60000,
        altFt: params.cruiseAltFt, frFrom: 0, frTo: 1,
        from: { lat: fromLat, lon: fromLon }, to: { lat: toLat, lon: toLon },
    }]) : null;

    return {
        from: { icao: fromIcao, lat: fromLat, lon: fromLon, elevFt: _officialElevFt(fromIcao, fromApt) },
        to: { icao: toIcao, lat: toLat, lon: toLon, elevFt: _officialElevFt(toIcao, toApt) },
        distanceNm: Math.round(distNm * 10) / 10,
        distanceKm: distKm,
        trueCourse: Math.round(tc),
        declination,
        wind: wind ? { ...wind, altFt: params.cruiseAltFt } : null,
        // Vent prévu absent (réseau, prévision hors de l'heure) : calcul sans vent, à signaler. Un calme réel vaut { speedKt: 0 }.
        ventIndisponible: !wind,
        declinaisonInconnue: declination == null || (!!diversion && diversion.declination == null),
        windCorrection: wc,
        trueHeading: Math.round(trueHdg),
        magHeading: magHdg,
        groundSpeed: gsKt,
        gsFallback: !gsKt,
        legTimeMin: legTimeMin == null ? null : ceilMin(legTimeMin),
        fuel,
        cruiseAltFt: params.cruiseAltFt,
        legCruiseFt: [params.cruiseAltFt],
        tasKt: params.tasKt,
        elevationProfile: elevProfile,
        obstacles: routeObstacles,
        zSecuBand,
        isNight: !!params.isNight,
        nuit,
        clearance,
        clearanceRegFt,
        clearanceLegalFt: legalClearanceFt,
        transitionAlt,
        trueCruise,
        routeAirspaces,
        espacesAeriensIncomplets,
        volsMilitaires,
    };
}

// Dossier de vol : la nuit aéronautique (règlement (UE) 923/2012, art. 2) figure en tête de la synthèse ;
// un avion limité au VFR de jour y est NO-GO (manuel de vol).
export function nightCoverRows({ night = false, vfrDayOnly = false } = {}, isFr = true) {
    if (!night) return [];
    return [vfrDayOnly
        ? { status: 'danger', label: isFr ? 'NO-GO : avion VFR jour, vol de nuit' : 'NO-GO: day-VFR aircraft, night flight',
            detail: isFr ? 'Une partie du vol (départ, arrivée ou réserve) tombe dans la nuit aéronautique' : 'Part of the flight (departure, arrival or reserve) falls within aeronautical night', ref: '' }
        : { status: 'warn', label: isFr ? 'Vol de nuit' : 'Night flight',
            detail: isFr ? 'Nuit aéronautique : qualification nuit, réserve 45 min (NCO.OP.125), 1 500 ft au-dessus du point le plus haut à 8 km, 2 000 ft en montagne' : 'Aeronautical night: night rating, 45 min reserve (NCO.OP.125), 1,500 ft above the highest point within 8 km, 2,000 ft in mountainous areas', ref: '' }];
}
export function getDefaultAircraftPerf() {
    const ac = getActiveAircraft();
    // Fiche avion incomplète : 110 kt et 35 L/h par défaut, signalés au pilote (tasDefaut, burnDefaut).
    return {
        tasKt: ac?.cruiseSpeedKt ?? 110,
        fuelBurnLph: ac?.fuelBurnLph ?? 35,
        tasDefaut: ac?.cruiseSpeedKt == null,
        burnDefaut: ac?.fuelBurnLph == null,
        reserveExtraMin: ac?.reserveExtraMin ?? 0,
        unusableFuelL: ac?.unusableFuelL ?? 0,
        climbFpm: ac?.climbFpm ?? null,
        climbBurnLph: ac?.climbBurnLph ?? null,
        isULM: !!ac?.isULM,
    };
}
export async function computeMultiLegFlightPlan(route, params) {
    if (!Number.isFinite(params?.tasKt) || params.tasKt <= 0) return null;
    if (!Array.isArray(route) || route.length < 2) return null;
    if (!params || typeof params.cruiseAltFt !== 'number') return null;
    const waypoints = [];
    for (const icao of route) {
        const apt = getAirportByICAO(icao);
        const memo = memoGet(icao);
        const lat = memo?.lat ?? apt?.lat ?? null;
        const lon = memo?.lon ?? apt?.lon ?? null;
        if (lat == null || lon == null) return null;
        waypoints.push({ icao, lat, lon, elevFt: _officialElevFt(icao, apt), name: apt?.name || icao });
    }

    const legs = [];
    let totalDistanceNm = 0, totalTimeMin = 0;
    let totalTripFuelL = 0;
    let impossible = false;
    const reserveMin = regulatoryReserveMin(params)
        + (Number.isFinite(params.reserveExtraMin) ? Math.max(0, Math.min(60, params.reserveExtraMin)) : 0);
    const legWindPoints = [];
    const legWindDistNm = [];
    for (let i = 0; i < waypoints.length - 1; i++) {
        const a = waypoints[i], b = waypoints[i + 1];
        const gc = _greatCirclePoints(a.lat, a.lon, b.lat, b.lon, 3);
        legWindPoints.push(gc[1] ?? {
            lat: (a.lat + b.lat) / 2,
            lon: (a.lon + b.lon) / 2,
        });
        legWindDistNm.push(greatCircleDistanceNm(a.lat, a.lon, b.lat, b.lon));
    }
    const _tasKt = params.tasKt || 100;
    let _cumNm = 0;
    const _depMs = _departMs(params);
    const legEtasMs = legWindDistNm.map(d => {
        const midNm = _cumNm + d / 2; _cumNm += d;
        return _depMs + (midNm / _tasKt) * 3600000;
    });
    const legWindsRaw = await fetchWindsAloftMulti(legWindPoints, legEtasMs);
    const legAltOf = i => {
        const v = Array.isArray(params.legAltitudesFt) ? params.legAltitudesFt[i] : null;
        return Number.isFinite(v) && v > 0 ? Math.round(v) : params.cruiseAltFt;
    };
    const legWinds = legWindPoints.map((_, i) =>
        (legWindsRaw?.[i] ? getWindAtAltitude(legWindsRaw[i], legAltOf(i)) : null));
    const declDepart = getDeclinationForIcao(route[0], waypoints[0]);
    const declination = declDepart == null ? null : Math.round(declDepart * 10) / 10;

    const passages = passagesEscale(waypoints.map(w => w.icao));
    const legPoses = waypoints.slice(1).map((w, i) =>
        i === waypoints.length - 2 || escaleActive(params.poses, w.icao, passages[i + 1]));
    // Montée comptée sur chaque branche qui monte : depuis le terrain après un posé, sinon depuis
    // l'altitude de la branche précédente (une branche suivante plus haute coûte aussi sa montée).
    const altDebutBranche = (i) => (i === 0 || legPoses[i - 1]) ? waypoints[i].elevFt : legAltOf(i - 1);
    const legDistNm = [];
    for (let i = 0; i < waypoints.length - 1; i++) {
        const a = waypoints[i], b = waypoints[i + 1];
        const distNm = greatCircleDistanceNm(a.lat, a.lon, b.lat, b.lon);
        const tc = trueCourseDeg(a.lat, a.lon, b.lat, b.lon);
        const altFt = legAltOf(i);
        const wind = legWinds[i] ?? null;
        const wc = windCorrection(tc, params.tasKt, wind);
        const trueHdg = (tc + wc.wcaDeg + 360) % 360;
        const declLeg = legDeclination(getDeclinationForIcao(a.icao, a), getDeclinationForIcao(b.icao, b));
        const magHdg = trueToMagneticHdg(trueHdg, declLeg);
        const gsKt = wc.gsKt > 0 ? wc.gsKt : null;
        const legTimeMin = gsKt ? distNm / gsKt * 60 : null;
        const fuel = gsKt ? computeFuel(legTimeMin, params.fuelBurnLph, reserveMin, 0,
            climbExtraFuelL({ ...params, cruiseAltFt: altFt, depElevFt: altDebutBranche(i) })) : { tripFuelL: null, impossible: true };
        if (!gsKt) impossible = true;

        legs.push({
            from: { icao: a.icao, lat: a.lat, lon: a.lon },
            to: { icao: b.icao, lat: b.lat, lon: b.lon },
            distanceNm: Math.round(distNm * 10) / 10,
            trueCourse: Math.round(tc),
            cruiseAltFt: altFt,
            wind: wind ? { ...wind, altFt } : null,
            windCorrection: wc,
            trueHeading: Math.round(trueHdg),
            magHeading: magHdg,
            declination: declLeg,
            groundSpeed: gsKt,
            gsFallback: !gsKt,
            legTimeMin: legTimeMin == null ? null : ceilMin(legTimeMin),
            fuel,
        });
        legDistNm.push(distNm);

        totalDistanceNm += distNm;
        totalTimeMin += legTimeMin == null ? 0 : ceilMin(legTimeMin);
        totalTripFuelL += fuel.tripRawL ?? 0;
    }
    const legCoords = [];
    for (let i = 0; i < waypoints.length - 1; i++) {
        legCoords.push([waypoints[i].lat, waypoints[i].lon, waypoints[i + 1].lat, waypoints[i + 1].lon]);
    }
    const elevReal = await fetchMultiSegmentElevation(legCoords, waypoints.map(w => w.elevFt));
    const elevProfile = elevReal ?? _fallbackProfile(
        waypoints.map(w => ({ lat: w.lat, lon: w.lon, elevFt: w.elevFt ?? 0 })));
    const bornes = elevReal && [0, ...elevReal.finsBranches];
    const [routeObstacles, zSecuBand] = await Promise.all([_routeObstacles(elevReal), _zSecuBand(elevReal, bornes?.slice(1, -1))]);
    const transitionAlt = await _routeTransitionAlt(elevProfile?.points);
    const clearanceRegFt = clearanceMinFt(params.isNight);
    const legalClearanceFt = clearanceLegalFt(params.isNight);
    const depWx = _depQnhOat(waypoints[0]?.icao);
    // Chaque branche est corrigée sur le pire du départ et de son terrain de début (METAR propre seulement) :
    // à 300 NM, la pression n'est plus celle du départ (audit du 06/12/2026).
    const legWx = await Promise.all(legs.map((_, i) => i === 0 ? null : _legQnhOat(waypoints[i]?.icao)));
    const pireWx = (i) => pireQnhOat(depWx, legWx[i], waypoints[0]?.icao, waypoints[i]?.icao);
    const altVraieFt = (i) => altVraieA(pireWx(i))(legs[i].cruiseAltFt);
    const trueCruise = trueCruiseAltitude(params.cruiseAltFt, depWx?.qnh, depWx?.oat,
        depWx ? `METAR ${waypoints[0]?.icao}` : null, depWx?.elevFt);
    let clearance = null, legClearances = [], nuit = null;
    if (params.isNight) {
        const branches = bornes ? legs.map((lg, i) => ({
            f0: bornes[i], f1: bornes[i + 1],
            altFt: lg.cruiseAltFt, trueFt: altVraieFt(i), vraieA: altVraieA(pireWx(i)), gsKt: lg.groundSpeed, nm: lg.distanceNm,
            poseEnd: legPoses[i], dep: lg.from.icao, arr: lg.to.icao,
        })) : [{
            f0: 0, f1: 1, altFt: params.cruiseAltFt, trueFt: trueCruise.trueFt, vraieA: altVraieA(depWx), gsKt: null, nm: totalDistanceNm,
            poseEnd: true, dep: waypoints[0].icao, arr: waypoints.at(-1).icao,
        }];
        ({ nuit, clearance, legClearances } = await _controleNuit({
            waypoints, elevReal, zSecuBand, routeObstacles, branches,
            abords: waypoints.filter((_, i) => i === 0 || legPoses[i - 1]),
        }));
    } else if (bornes) {
        for (let i = 0; i < legs.length; i++) {
            const c = evaluateClearance(elevProfile, altVraieFt(i), clearanceRegFt, routeObstacles,
                bornes[i], bornes[i + 1], legalClearanceFt);
            legClearances.push(c);
            if (!clearance || clearance.minClearanceFt == null
                || (c.minClearanceFt != null && c.minClearanceFt < clearance.minClearanceFt)) clearance = c;
        }
    }
    // Espaces retenus jusqu'à la branche la plus haute : une TMA traversée par une branche montée n'est pas
    // écartée sur l'altitude de base (audit du 06/12/2026, P2-17).
    const altPlusHaute = Math.max(params.cruiseAltFt || 0, ...legs.map(l => Number(l?.cruiseAltFt)).filter(Number.isFinite));
    const { groups: routeAirspaces, incomplets: espacesAeriensIncomplets } = await loadRouteAirspaces(elevProfile, altPlusHaute || params.cruiseAltFt);

    const totalReserveL = (reserveMin / 60) * params.fuelBurnLph;
    // Touch-and-go : atterrissage compté comme une étape (perfs, VAC, masse) mais sans forfait sol.
    const legTouches = waypoints.slice(1).map((w, i) =>
        i < waypoints.length - 2 && legPoses[i] && escaleActive(params.touches, w.icao, passages[i + 1]));
    // Chaque branche porte le forfait de l'escale où elle arrive ; la dernière arrive à destination (forfait de base).
    legs.forEach((lg, i) => {
        const min = i < legs.length - 1 ? forfaitEscaleMin({ pose: legPoses[i], touch: legTouches[i] }) : 0;
        lg.escale = { min, L: ceil1(min / 60 * params.fuelBurnLph) };
    });
    const groundMin = GROUND_MIN + legs.reduce((s, lg) => s + lg.escale.min, 0);
    const groundL = (groundMin / 60) * params.fuelBurnLph;
    const dest = waypoints[waypoints.length - 1];
    const destWind = legWinds[legWinds.length - 1] ?? null;
    const diversion = await _withDiversionTerrain(
        _diversionFor(dest.lat, dest.lon, params.diversionIcao, params.fuelBurnLph, params.tasKt, destWind, getDeclinationForIcao(dest.icao, dest)),
        dest.lat, dest.lon, dest.elevFt, params.isNight);
    const wind = weightedMeanWind(legWinds.map((w, i) => ({ wind: w, weight: legDistNm[i] })));
    const fuel0 = withUnusableFuel(_withDiversion({
        tripFuelL: ceil1(totalTripFuelL),
        reserveL: ceil1(totalReserveL),
        groundMin,
        groundL: ceil1(groundL),
        totalL: ceil1(totalTripFuelL + totalReserveL + groundL),
        totalRawL: totalTripFuelL + totalReserveL + groundL,
        reserveMin,
    }, diversion), params.unusableFuelL);
    const fuel = impossible ? fuelImpossible(fuel0) : fuel0;
    let volsMilitaires = null;
    if (bornes) {
        let t = _depMs;
        volsMilitaires = alerteVolsMilitaires(elevProfile, legs.map((lg, i) => {
            const debutMs = t;
            t += ((lg.legTimeMin ?? 0) + (lg.escale?.min ?? 0)) * 60000;
            return { debutMs, finMs: debutMs + (lg.legTimeMin ?? 0) * 60000, altFt: lg.cruiseAltFt, frFrom: bornes[i], frTo: bornes[i + 1], from: lg.from, to: lg.to };
        }));
    }
    return {
        volsMilitaires,
        waypoints,
        legs,
        totalDistanceNm: Math.round(totalDistanceNm * 10) / 10,
        totalDistanceKm: Math.round(totalDistanceNm * KT_TO_KMH),
        totalTimeMin: impossible ? null : ceilMin(totalTimeMin),
        wind: wind ? { ...wind, altFt: params.cruiseAltFt } : null,
        ventIndisponible: legs.some(l => !l.wind),
        declinaisonInconnue: legs.some(l => l.declination == null) || (!!diversion && diversion.declination == null),
        declination,
        fuel,
        cruiseAltFt: params.cruiseAltFt,
        legCruiseFt: legs.map(l => l.cruiseAltFt),
        legPoses,
        legTouches,
        tasKt: params.tasKt,
        elevationProfile: elevProfile,
        obstacles: routeObstacles,
        zSecuBand,
        isNight: !!params.isNight,
        nuit,
        clearance,
        legClearances,
        clearanceRegFt,
        clearanceLegalFt: legalClearanceFt,
        transitionAlt,
        trueCruise,
        routeAirspaces,
        espacesAeriensIncomplets,
        isMultiLeg: true,
    };
}
// Escales (state.routePoses / routeTouches) : « LFXX » vaut pour chaque passage du terrain ; « LFXX#2 » pour son
// 2ᵉ passage seulement, pour qu'un aller-retour puisse se poser à l'aller sans se poser au retour (ou l'inverse).
// Rang de passage (1, 2…) de chaque point de la route, le départ compris.
export function passagesEscale(route) {
    const vus = new Map();
    return (route || []).map(c => {
        const k = escaleCode(c);
        const n = (vus.get(k) || 0) + 1;
        vus.set(k, n);
        return n;
    });
}
export function escaleActive(liste, code, passage) {
    const k = escaleCode(code);
    return (Array.isArray(liste) ? liste : []).some(c => {
        const s = String(c || '').trim().toUpperCase();
        return s === k || s === `${k}#${passage}`;
    });
}
// Survol → posé → touch-and-go → survol, pour le seul passage visé quand le terrain revient plusieurs fois.
export function basculerEscale(poses, touches, route, code, passage) {
    const k = escaleCode(code);
    const nb = passagesEscale(route).filter((n, i) => escaleCode(route[i]) === k).length;
    let p = (poses || []).map(c => String(c).toUpperCase());
    let t = (touches || []).map(c => String(c).toUpperCase());
    // Terrain répété : une entrée « LFXX » est éclatée en un passage par entrée avant de basculer celui-ci.
    const eclater = (l) => (nb > 1 && l.includes(k))
        ? [...l.filter(c => c !== k), ...Array.from({ length: nb }, (_, j) => `${k}#${j + 1}`)] : l;
    p = eclater(p); t = eclater(t);
    const cle = nb > 1 ? `${k}#${passage}` : k;
    const sans = (l) => l.filter(c => c !== k && c !== `${k}#${passage}`);
    const pose = escaleActive(p, k, passage), touch = escaleActive(t, k, passage);
    if (!pose) { p = [...sans(p), cle]; t = sans(t); }
    else if (!touch) t = [...sans(t), cle];
    else { p = sans(p); t = sans(t); }
    return { poses: [...new Set(p)], touches: [...new Set(t)] };
}
// Route parcourue à l'envers : le passage n sur N d'un terrain devient le passage N + 1 − n.
export function inverserEscales(liste, route) {
    const nb = new Map();
    for (const c of route || []) nb.set(escaleCode(c), (nb.get(escaleCode(c)) || 0) + 1);
    return (liste || []).map(c => {
        const m = String(c).toUpperCase().match(/^(.*)#(\d+)$/);
        if (!m) return c;
        const n = nb.get(m[1]) || 0;
        return n ? `${m[1]}#${n + 1 - Number(m[2])}` : c;
    });
}
export async function computeMultiLegFromPair(fromIcao, toIcao, params) {
    return computeMultiLegFlightPlan([fromIcao, toIcao], params);
}

export const RESERVES = { DAY_MIN: RESERVE_MIN_DAY, NIGHT_MIN: RESERVE_MIN_NIGHT, DAY_MIN_ULM: RESERVE_MIN_DAY_ULM };
export function meanGroundSpeedKt(legs) {
    const ok = (legs || []).filter(l => l && !l.diversion && Number.isFinite(l.distanceNm) && l.distanceNm > 0 && Number.isFinite(l.groundSpeed) && l.groundSpeed > 0);
    if (!ok.length || ok.length !== (legs || []).filter(l => l && !l.diversion).length) return null;
    const dist = ok.reduce((a, l) => a + l.distanceNm, 0);
    const heures = ok.reduce((a, l) => a + l.distanceNm / l.groundSpeed, 0);
    return Math.round(dist / heures);
}
export function routeTitleCodes(plan) {
    const wps = plan?.waypoints;
    if (!Array.isArray(wps) || wps.length < 2) return [plan?.from?.icao, plan?.to?.icao].filter(Boolean);
    const escales = wps.slice(1, -1).filter((w, i) => plan.legPoses?.[i]).map(w => w.icao);
    return [wps[0].icao, ...escales, wps[wps.length - 1].icao];
}
export function legMapLabel(r) {
    if (!r) return '';
    const parts = [];
    if (Number.isFinite(r.cmDeg)) parts.push(`${String(Math.round(r.cmDeg) % 360).padStart(3, '0')}°`);
    if (Number.isFinite(r.distNm)) parts.push(`${Math.round(r.distNm)} NM`);
    if (Number.isFinite(r.tavMin)) parts.push(`${r.tavMin} min`);
    if (Number.isFinite(r.zRetFt)) parts.push(`${Math.round(r.zRetFt).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} ft`);
    return parts.join(' · ');
}
