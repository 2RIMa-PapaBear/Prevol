import { state, fetchAvecRelais, memoGet, parseMetarQnhOat, parseWindGroupToKt } from './core.js';
import { signalerModuleIndisponible, chargerModule } from './bandeaux.js';
import { getAirportByICAO } from './terrains.js';
import { _wpDisplayName, _legMainFreq, _departPlanMs, _departPourPdf, _legProfile } from './planificateur-outils.js';
import { getActiveAircraft } from './aircraft-fleet.js';
import { getActiveRunwayNameForIcao, texteVentPiste, evaluateTakeoffFromRaw, evaluateLandingFromRaw, evaluateLandingAtDestination, fetchTafWithFallback, getAircraftRef, stopoverIcaos, ftToMNeed, ftToMAvail, longueurDispoM } from './takeoff-performance.js';
import { takeoffProfileSvg, landingProfileSvg, svgForPrint } from './takeoff-profile.js';
import { collectFileInputs, computeFileTiles } from './flight-file.js';
import { getVacIndexInfo, getVacConsultedTs } from './vac-viewer.js';
import { getLastMetarObsMs } from './data-age.js';
import { getLastNotamFetchTs } from './notam.js';
import { getSelectedNotams, getCurrentNotams } from './notam.js';
import { computeWb, resolveLoads, stopBurnsL, carburantAuxiliaireL } from './wb-core.js';
import { nightCoverRows, greatCircleDistanceNm, computeLocalFuelDevis, localFlightIsNight, heureDuVolMs, navLogLegs, routeTitleCodes, legMapLabel } from './flight-planner.js';
import { profileLengthKm } from './route-elevation.js';
import { donneesLogNav } from './navlog-donnees.js';
import { getActiveRunwaySurfaceInfo, isSoftSurface } from './runway-surface.js';
import { getEnRouteAlternates, metarAncien } from './alternates.js';
import { getSiaAirfield } from './sia-data.js';

// Schéma de piste du PDF : le SVG de l'écran (takeoff-profile.js) rendu en image, pour que
// le dossier imprimé montre exactement la même représentation.
const PROFILE_PRINT_W = 600;
async function _profilePng(svg) {
    try {
        const src = svgForPrint(svg);
        const vb = src.match(/viewBox="0 0 ([0-9.]+) ([0-9.]+)"/);
        if (!vb) return null;
        const w = Number(vb[1]), h = Number(vb[2]), k = 3;
        const url = URL.createObjectURL(new Blob([src], { type: 'image/svg+xml' }));
        try {
            const img = new Image();
            await new Promise((ok, ko) => { img.onload = ok; img.onerror = ko; img.src = url; });
            const cv = document.createElement('canvas');
            cv.width = Math.round(w * k); cv.height = Math.round(h * k);
            const c = cv.getContext('2d');
            c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, cv.width, cv.height);
            c.drawImage(img, 0, 0, cv.width, cv.height);
            return { url: cv.toDataURL('image/png'), ratio: h / w };
        } finally { URL.revokeObjectURL(url); }
    } catch { return null; }
}
// Étapes posées d'un plan multi-tronçons (codes OACI, dans l'ordre du vol).
const _stopsPosees = (plan) => (Array.isArray(plan?.waypoints) && plan.waypoints.length > 2)
    ? stopoverIcaos(plan.waypoints.map(w => w.icao),
        plan.waypoints.slice(1).filter((w, i) => plan.legPoses?.[i]).map(w => w.icao))
    : [];
async function _generateNavLogPdf(opts = {}) {
    try {
        await _generateNavLogPdfInto(opts);
    } catch (err) {
        console.error('Nav log PDF generation failed:', err);
        signalerModuleIndisponible(err);
    }
}
export async function printFlightFile({ fuelShort = null, onStart = null } = {}) {
    const isFr = state.lang === 'fr';
    const local = !(typeof document !== 'undefined' && document.body?.classList.contains('mode-nav'));
    const ok = await _confirmNavLogPdf(isFr, { file: true, local, fuelShort });
    if (!ok) return;
    onStart?.();
    await _generateNavLogPdf({ file: true, local });
}
async function _generateNavLogPdfInto({ file = false, local = false } = {}) {
    const { drawNavLogPdf, drawNotamAnnex, drawFileCover, drawWeatherPage, drawVacPages, drawElevationProfilePage, drawSigwxPages, drawSigwxAbsence, sigwxManquantes, poserChampsLog, CHAMP_HEA, CHAMP_HRA } = await import('./navlog-pdf.js');
    // Ce qu'il faut à la saisie en vol : point d'arrivée de chaque ligne (passage GPS) et temps
    // de branche (HEA). La ligne de dégagement n'est pas suivie : on n'y va qu'en cas de besoin.
    const _metaSaisie = (lignesNav, branches, volLocal) => {
        if (volLocal) return { points: [], lignes: [] };
        const lignes = lignesNav.map((r, i) => ({ champHea: CHAMP_HEA(i), champHra: CHAMP_HRA(i), tavMin: r.tavMin ?? null, diversion: !!r.diversion }));
        const points = [];
        lignesNav.forEach((r, i) => {
            if (r.diversion) return;
            const to = branches[i]?.to;
            const apt = to?.lat == null ? getAirportByICAO(r.toIcao) : null;
            const lat = to?.lat ?? apt?.lat, lon = to?.lon ?? apt?.lon;
            if (Number.isFinite(lat) && Number.isFinite(lon)) points.push({ champ: CHAMP_HRA(i), code: r.toIcao || '', lat, lon });
        });
        return { points, lignes: lignes.filter(l => !l.diversion) };
    };
    const { drawFlightMapPage } = await import('./flight-map-pdf.js');
    const { buildFlightMapData } = await import('./flight-map-collect.js');
    let stash = state._lastNavPlan;
    if (local) {
        const icao = String(state.requestedIcao || '').toUpperCase();
        const apt = getAirportByICAO(icao);
        const memo = memoGet(icao);
        const lat = memo?.lat ?? apt?.lat ?? null;
        const lon = memo?.lon ?? apt?.lon ?? null;
        if (!/^[A-Z][A-Z0-9]{3}$/.test(icao) || lat == null || lon == null) return;
        const ac0 = getActiveAircraft() || {};
        const burn = ac0.fuelBurnLph ?? 35;
        const min = parseInt(document.getElementById('wb-local-min')?.value, 10) || 0;
        const devis = computeLocalFuelDevis(min, ac0, localFlightIsNight(icao, min));
        stash = {
            plan: {
                from: { icao, lat, lon, elevFt: apt?.elevation ?? null },
                to: { icao, lat, lon, elevFt: apt?.elevation ?? null },
                distanceNm: null, distanceKm: null,
                trueCourse: null, magHeading: null, trueHeading: null,
                wind: null, windCorrection: {}, groundSpeed: null,
                legTimeMin: min,
                fuel: {
                    tripFuelL: devis.tripFuelL, groundMin: devis.groundMin, groundL: devis.groundL,
                    reserveMin: devis.reserveMin, reserveL: devis.reserveL, unusableL: devis.unusableL,
                    totalL: devis.totalL,
                    diversionL: 0, diversion: null,
                },
                cruiseAltFt: null, tasKt: null, declination: null,
                elevationProfile: null, obstacles: [], clearance: null,
                routeAirspaces: null, waypoints: null, legs: null,
            },
            tas: null, alt: null, burn, isNight: false, isFr: state.lang === 'fr',
        };
    }
    if (!stash?.plan) return;
    const { plan, tas } = stash;
    if (!window.jspdf?.jsPDF) {
        try { await window.__chargerLib('vendor/jspdf.umd.min.js'); }
        catch { console.warn('jsPDF indisponible (vendor/jspdf.umd.min.js)'); return; }
    }
    let vacPagesData = [];
    // Cartes VAC de tous les terrains du vol : départ, étapes posées, arrivée, dégagement.
    async function _collectVacPages() {
        const out = [];
        try {
            const { vacPageImages } = await import('./vac-viewer.js');
            const fr = state.lang === 'fr';
            const stops = (!local && isMulti) ? _stopsPosees(plan).filter(c => c !== toIcao) : [];
            const terrains = [
                [fromIcao, fr ? 'Départ' : 'Dep.'],
                ...stops.map(c => [c, fr ? 'Étape' : 'Stop']),
                [toIcao, fr ? 'Arrivée' : 'Arr.'],
                [state.diversionIcao, fr ? 'Dégagement' : 'Alt.'],
            ];
            const vus = new Set();
            for (const [icao, role] of terrains) {
                if (!icao || vus.has(icao)) continue;
                vus.add(icao);
                const r = await vacPageImages(icao);
                if (r?.pages?.length) out.push({ icao, label: `${role} ${icao}`, airac: r.airac, pages: r.pages });
            }
        } catch (e) { console.warn('cartes VAC ignorées :', e.message); }
        return out;
    }

    const { isMulti, legs, fromIcao, toIcao, totalNm, totalMin, navLegs, rows, timeLabel, calc } = donneesLogNav(plan, {
        tasKt: tas, alt: stash.alt, burn: stash.burn, isNight: stash.isNight, isFr: state.lang === 'fr', local,
        nomPoint: _wpDisplayName, nomTerrain: (c) => getAirportByICAO(c)?.name, frequence: _legMainFreq,
        avion: getActiveAircraft(), depart: _departPourPdf(),
    });
    let metarRaw = '', qnh = null, windDir = null, windKt = null;
    try {
        metarRaw = String(await fetchAvecRelais(`https://aviationweather.gov/api/data/metar?ids=${fromIcao}&format=raw`) || '').trim().split('\n')[0] || '';
        qnh = parseMetarQnhOat(metarRaw).qnh ?? null;
        const wGrp = parseWindGroupToKt(metarRaw);
        if (wGrp) { windDir = wGrp.variable ? 'VRB' : wGrp.dir; windKt = wGrp.speed; }
    } catch {  }

    const ac = getActiveAircraft() || {};
    const decl = plan.declination ?? 0;
    const rwyWind = (windKt != null && windDir != null)
        ? { dir: windDir === 'VRB' ? null : windDir, speed: windKt }
        : null;
    const runway = getActiveRunwayNameForIcao(fromIcao, rwyWind, decl) || '';
    const prof = plan.elevationProfile;
    const FT_TO_M = ft => ftToMNeed(ft);
    const FT_TO_M_DISPO = ft => ftToMAvail(ft);
    const isFr3 = state.lang === 'fr';
    let takeoff = null;
    const mT = metarRaw.match(/\s(M?\d{2})\/M?\d{2}\s/);
    const oat = mT ? (mT[1].startsWith('M') ? -parseInt(mT[1].slice(1), 10) : parseInt(mT[1], 10)) : null;
    if (qnh != null && oat != null) {
        const t = evaluateTakeoffFromRaw(fromIcao, {
            raw: metarRaw, qnh, oat,
            elevationFt: getSiaAirfield(fromIcao)?.elevFt ?? getAirportByICAO(fromIcao)?.elevation ?? null,
        });
        if (t) {
            const surf = getActiveRunwaySurfaceInfo(fromIcao);
            const acRef = getAircraftRef();
            takeoff = {
                da: t.da,
                groundRollM: FT_TO_M(t.groundRoll), fiftyFtM: FT_TO_M(t.fiftyFt),
                fiftyMarM: FT_TO_M(t.fiftyMargined ?? t.fiftyFt * 1.2), marginPct: t.marginPct ?? 20,
                runwayLengthM: longueurDispoM(t),
                distLabel: t.declared ? `TORA ${t.declared.tora} / TODA ${t.declared.toda}` : null,
                marginM: t.margin != null ? FT_TO_M_DISPO(t.margin) : null,
                level: t.level, message: t.message,
                refLabel: `${FT_TO_M(acRef.groundRoll)}/${FT_TO_M(acRef.fiftyFt)}`,
                surfaceLabel: surf ? surf.label : '—',
                surfaceSoft: surf ? isSoftSurface(surf.code) : false,
                surfacePct: t.surfaceFactor > 1 ? Math.round((t.surfaceFactor - 1) * 100) : 0,
                surfaceState: t.surfaceState || 'dry',
                windTxt: t.headwindKt == null ? '' : ` · ${texteVentPiste(t.headwindKt, t.crosswindKt, isFr3)}`,
                profilePng: await _profilePng(takeoffProfileSvg({ ...t, runwayName: t.runwayName || runway }, isFr3, PROFILE_PRINT_W)),
            };
        }
    }
    let landing = null;
    if (local && qnh != null && oat != null) {
        const l = evaluateLandingFromRaw(fromIcao, {
            raw: metarRaw, qnh, oat,
            elevationFt: getSiaAirfield(fromIcao)?.elevFt ?? getAirportByICAO(fromIcao)?.elevation ?? null,
        });
        if (l) {
            const fiftyMarginedFt = l.fiftyMargined ?? Math.round(l.fiftyFt * 1.2);
            landing = {
                icao: fromIcao,
                da: l.da,
                rollM: FT_TO_M(l.rollFt), fiftyM: FT_TO_M(fiftyMarginedFt), fiftyRawM: FT_TO_M(l.fiftyFt), marginPct: l.marginPct ?? 20,
                runwayLengthM: longueurDispoM(l),
                distLabel: l.distLabel || null,
                marginM: l.margin != null ? FT_TO_M_DISPO(l.margin) : null,
                level: l.level, message: l.message,
                headwindKt: l.headwindKt, crosswindKt: l.crosswindKt ?? null, crosswindSide: l.crosswindSide ?? null,
                rwy: l.runwayName, forecast: l.forecast,
                refLabel: (ac.ldgRoll && ac.ldgFifty) ? `${FT_TO_M(ac.ldgRoll)}/${FT_TO_M(ac.ldgFifty)}` : '—',
                profilePng: await _profilePng(landingProfileSvg({ ...l, runwayName: l.runwayName || runway }, isFr3, PROFILE_PRINT_W)),
            };
        }
    } else if (!local && toIcao) {
        landing = await _ldgPdf(await evaluateLandingAtDestination(toIcao), toIcao);
    }
    const stopLandings = [];
    if (!local && isMulti && ac.ldgRoll && ac.ldgFifty) {
        const stops = _stopsPosees(plan).filter(c => c !== toIcao);
        for (const c of stops) {
            stopLandings.push({ icao: c, landing: await _ldgPdf(await evaluateLandingAtDestination(c), c) });
        }
    }
    const divIcao = state.diversionIcao;
    if (!local && divIcao && divIcao !== toIcao && ac.ldgRoll && ac.ldgFifty) {
        stopLandings.push({ icao: divIcao, kind: 'div', landing: await _ldgPdf(await evaluateLandingAtDestination(divIcao), divIcao) });
    }
    async function _ldgPdf(l, icao) {
        if (!l) return null;
        const fiftyMarginedFt = l.fiftyMargined ?? Math.round(l.fiftyFt * 1.2);
        return {
            icao,
            da: l.da,
            rollM: FT_TO_M(l.rollFt), fiftyM: FT_TO_M(fiftyMarginedFt), fiftyRawM: FT_TO_M(l.fiftyFt), marginPct: l.marginPct ?? 20,
            runwayLengthM: longueurDispoM(l),
            distLabel: l.distLabel || null,
            marginM: l.margin != null ? FT_TO_M_DISPO(l.margin) : null,
            level: l.level, message: l.message,
            headwindKt: l.headwindKt, crosswindKt: l.crosswindKt ?? null, crosswindSide: l.crosswindSide ?? null,
            rwy: l.runwayName, forecast: l.forecast,
            metarFrom: l.metarFrom || null, metarDistNm: l.metarDistNm ?? null,
            metarRaw: l.metarRaw || null,
            refLabel: (ac.ldgRoll && ac.ldgFifty) ? `${FT_TO_M(ac.ldgRoll)}/${FT_TO_M(ac.ldgFifty)}` : '—',
            profilePng: await _profilePng(landingProfileSvg(l, isFr3, PROFILE_PRINT_W)),
        };
    }
    let profile = null;
    if (prof?.points?.length) {
        profile = {
            fromIcao, toIcao,
            distTotalKm: Math.round(profileLengthKm(prof.points)),
            minFt: prof.minFt, maxFt: prof.maxFt,
            cruiseAltFt: stash.alt ?? plan.cruiseAltFt,
            legProfile: _legProfile(plan),
            points: prof.points.map(pt => ({ frac: pt.frac, elevFt: pt.elevFt })),
            waypoints: (isMulti && plan.waypoints?.length > 2)
                ? plan.waypoints.slice(1, -1).map(w => {
                    let frac = null, bestD = Infinity;
                    for (const pt of prof.points) {
                        if (pt.lat == null || pt.lon == null) continue;
                        const d = greatCircleDistanceNm(pt.lat, pt.lon, w.lat, w.lon);
                        if (d < bestD) { bestD = d; frac = pt.frac; }
                    }
                    return { icao: w.icao, name: _wpDisplayName(w.icao), frac };
                }).filter(w => w.frac != null)
                : [],
            routeAirspaces: plan.routeAirspaces ?? null,
            espacesIncomplets: !!plan.espacesAeriensIncomplets,
        };
    }
    const routePts = local
        ? [plan.from]
        : (isMulti && plan.waypoints?.length)
            ? plan.waypoints.map(w => ({ icao: w.icao, lat: w.lat, lon: w.lon }))
            : [plan.from, plan.to].map(a => ({ icao: a.icao, lat: a.lat, lon: a.lon }));
    const altRows = await getEnRouteAlternates(routePts, 25, local ? 6 : 8).catch(() => null);
    let alternates = null;
    if (altRows?.length) {
        alternates = {
            maxOffsetNm: 25,
            rows: altRows.map(r => ({
                code: r.code, name: r.name, cat: metarAncien(r.raw) ? (isFr3 ? 'ANCIEN' : 'OLD') : r.cat.cat,
                visiStr: r.cat.visiM == null ? '—' : (r.cat.visiM >= 10000 ? '10 km+' : `${r.cat.visiM} m`),
                ceilStr: r.cat.ceilHund === 999 ? '—' : `${r.cat.ceilHund * 100} ft`,
                windStr: r.cat.wind
                    ? `${r.cat.wind.dir == null ? 'VRB' : String(r.cat.wind.dir).padStart(3, '0') + '°'} ${r.cat.wind.speed}${r.cat.wind.gust ? 'G' + r.cat.wind.gust : ''} kt`
                    : '—',
                offsetNm: Math.round(r.offsetNm),
                side: r.side >= 0 ? (isFr3 ? 'D' : 'R') : (isFr3 ? 'G' : 'L'),
                metarFrom: r.metarFrom || null, metarDistNm: r.metarDistNm ?? null,
                ldgLevel: r.ldg?.level ?? null,
            })),
        };
    }
    const perf = { isFr: isFr3, fromIcao, toIcao, runway, takeoff, profile, alternates, landing, stopLandings };
    let centro = null;
    if (ac?.wb) {
        const loads = resolveLoads(ac.id, plan);
        centro = {
            isFr: isFr3, fromIcao,
            reg: ac.registration || ac.name, type: ac.type || '',
            wb: ac.wb,
            calc: computeWb(ac.wb, local ? loads : { ...loads, stops: stopBurnsL(plan) }),
            fuelL: loads.fuelL, burnL: loads.burnL, auxL: carburantAuxiliaireL(ac.wb, loads.masses),
        };
    }

    // Frontière franchie : la ligne « Plan de vol ATS » du log devient « PLAN DE VOL OBLIGATOIRE » (SERA.4001 b) 6)).
    const pdv = local ? null : await chargerModule('./frontieres-ui.js')
        .then(m => m.plandeVolPourPdf(state._lastNavPlan?.plan)).catch(() => null);
    const doc = drawNavLogPdf(window.jspdf.jsPDF, {
        isFr: state.lang === 'fr',
        aircraftType: ac.type || '', aircraftReg: ac.registration || '',
        qnh, windDir, windKt, runway,
        distanceNm: totalNm ?? '', timeLabel,
        metarRaw, rows, calc, perf, centro, pdv,
    });
    const _notamAnnexe = () => {
        try {
            let selNotams = getSelectedNotams();
            if (file && !selNotams.length) selNotams = getCurrentNotams();
            if (selNotams.length) drawNotamAnnex(doc, selNotams, state.lang === 'fr');
        } catch (e) { console.warn('annexe NOTAM ignorée :', e.message); }
    };
    if (file) {
        try {
            const finp = await collectFileInputs();
            const tiles = computeFileTiles(finp);
            const vacInfo = await getVacIndexInfo();
            const hhmm = (ts) => ts ? new Date(ts).toLocaleTimeString([], { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hour12: false }) + ' UTC' : '';
            const lvlTxt = (l) => l === 'ok' ? 'OK' : (l === 'caution' || l === 'limitative' ? '!' : '!!');
            const rows = [
                ...nightCoverRows({
                    night: local ? localFlightIsNight(fromIcao, totalMin || 0) : !!(state._navIsNight || stash?.isNight),
                    vfrDayOnly: !!getActiveAircraft()?.vfrDayOnly,
                }, isFr3),
                { status: tiles.weather.status, label: isFr3 ? 'Météo' : 'Weather',
                    detail: `METAR ${finp.metarAgeMin != null ? finp.metarAgeMin + ' min' : '—'} · TAF `
                        + (finp.tafState === 'loaded' ? 'OK' : finp.tafState === 'none' ? (isFr3 ? 'sans objet' : 'n/a') : (isFr3 ? 'à charger' : 'missing'))
                        + (finp.arrWeather != null ? ` · ${isFr3 ? 'arrivée' : 'dest.'} ${finp.arrWeather ? 'OK' : '?'}` : ''),
                    ref: hhmm(getLastMetarObsMs()) },
                { status: tiles.notam.status, label: 'NOTAM',
                    detail: finp.notamCount
                        ? `${finp.notamCount} NOTAM · ${isFr3 ? 'générés il y a' : 'fetched'} ${finp.notamAgeMin ?? '—'} min`
                        : (isFr3 ? 'aucun dossier chargé' : 'no briefing loaded'),
                    ref: hhmm(getLastNotamFetchTs()) },
                { status: tiles.vac.status, label: 'VAC',
                    detail: `${tiles.vac.items.filter(v => v.consulted).length}/${tiles.vac.items.length} ${isFr3 ? 'consultées' : 'viewed'}`,
                    ref: vacInfo.airac || '' },
                { status: tiles.fuel.status, label: isFr3 ? 'Carburant' : 'Fuel',
                    detail: finp.fuelRequired != null
                        ? `${isFr3 ? 'requis' : 'req.'} ${finp.fuelRequired} L · ${isFr3 ? 'embarqué' : 'on board'} ${finp.fuelOnBoard ?? '—'} L`
                            + (finp.mode === 'nav' ? ` · ${isFr3 ? 'dégagement' : 'alt.'} ${state.diversionIcao || '—'}` : '')
                        : (isFr3 ? 'devis non renseigné' : 'no fuel plan yet'), ref: '' },
                { status: tiles.perf.status, label: isFr3 ? 'Perfs piste' : 'Rwy perf',
                    detail: `${isFr3 ? 'décollage' : 'takeoff'} ${finp.takeoffLevel ? lvlTxt(finp.takeoffLevel) : '—'} · ${isFr3 ? 'atterrissage' : 'landing'} ${finp.landingLevel ? lvlTxt(finp.landingLevel) : '—'}`, ref: '' },
                { status: tiles.wb.status, label: isFr3 ? 'Centrage' : 'Balance',
                    detail: tiles.wb.status === 'ok' ? (isFr3 ? 'dans l\u2019enveloppe' : 'within envelope')
                        : tiles.wb.status === 'danger' ? (isFr3 ? 'HORS LIMITES' : 'OUT OF LIMITS')
                        : (isFr3 ? 'non configuré (flotte)' : 'not configured (fleet)'), ref: '' },
            ];
                const generatedLabel = new Date().toLocaleString([], { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' }) + ' UTC';
            const ac = getActiveAircraft() || {};
            vacPagesData = await _collectVacPages();
            const n0 = doc.getNumberOfPages();
            drawFileCover(doc, {
                isFr: isFr3, generatedLabel,
                routeLabel: local
                    ? `${fromIcao} · ${isFr3 ? 'vol local' : 'local flight'}`
                    : `${routeTitleCodes(plan).map(_wpDisplayName).join(' - ')}${state.diversionIcao ? ` · ${isFr3 ? 'dégagement' : 'alt.'} ${state.diversionIcao}` : ''}`,
                aircraftLabel: `${ac.name || ''}${ac.registration ? ' (' + ac.registration + ')' : ''}`.trim() || '—',
                rows, vac: tiles.vac.items.map(v => ({ icao: v.icao, ts: getVacConsultedTs(v.icao), jointe: vacPagesData.some(x => x.icao === v.icao) })),
                vacAirac: vacInfo.airac,
            });
            const displayed = (document.getElementById('tafInput')?.value || '').trim().split('\n')[0] || '';
            const depType = state.lastParsed?.isMetar === false ? 'TAF' : 'METAR';
            let dep = null;
            if (displayed) {
                const isDepMsg = String(state.requestedIcao || '').toUpperCase() === fromIcao;
                dep = {
                    title: isDepMsg
                        ? `${isFr3 ? 'Départ' : 'Departure'} ${fromIcao} - ${depType}`
                        : `${isFr3 ? 'Message affiché' : 'Displayed message'} - ${depType}`,
                    raw: displayed,
                    decode: depType === 'METAR',
                };
            }
            if (metarRaw && dep && metarRaw.trim() !== String(dep.raw || '').trim()) {
                dep.metarUsed = metarRaw;
            } else if (metarRaw && !dep) {
                dep = { title: `${isFr3 ? 'Départ' : 'Departure'} ${fromIcao} - METAR`, raw: metarRaw, decode: true };
            }
            const { captureTafChart } = await import('./taf-chart-capture.js');
            const terrains = [];
            const addTafBlock = async (role, icao, ldg = null) => {
                if (!icao) return;
                const tf = await fetchTafWithFallback(icao);
                if (!tf?.raw && !ldg?.metarRaw) return;
                const t = {
                    label: `${role} ${icao}`,
                    tafRaw: tf?.raw || null,
                    note: tf?.from ? `${isFr3 ? 'station' : 'stn'} ${tf.from}, ${tf.distNm} NM` : undefined,
                    metarRaw: ldg?.metarRaw || null,
                    metarNote: ldg?.metarFrom ? `${isFr3 ? 'station' : 'stn'} ${ldg.metarFrom}${ldg.metarDistNm != null ? `, ${ldg.metarDistNm} NM` : ''}` : undefined,
                };
                const cap = tf?.raw ? await captureTafChart(tf.raw) : null;
                if (cap) { t.chart = cap.imgData; t.chartRatio = cap.ratio; t.chartFmt = cap.fmt; }
                terrains.push(t);
            };
            if (!local) {
                for (const st of stopLandings.filter(x => x.kind !== 'div')) {
                    await addTafBlock(isFr3 ? 'Étape' : 'Stopover', st.icao, st.landing);
                }
            }
            if (state.diversionIcao && state.diversionIcao !== toIcao) {
                await addTafBlock(isFr3 ? 'Déroutement' : 'Alternate', state.diversionIcao, stopLandings.find(x => x.kind === 'div')?.landing);
            }
            await addTafBlock(local ? (isFr3 ? 'Terrain' : 'Field') : (isFr3 ? 'Arrivée' : 'Destination'), toIcao, local ? null : landing);
            drawWeatherPage(doc, { isFr: isFr3, generatedLabel, dep, terrains });
            try {
                const { collectSigwxCharts } = await import('./sigwx-dossier.js');
                const charts = await collectSigwxCharts({ totalMin: totalMin || 0, isFr: isFr3, departMs: local ? heureDuVolMs() : _departPlanMs() });
                if (charts.length) drawSigwxPages(doc, charts, isFr3);
                drawSigwxAbsence(doc, sigwxManquantes(charts), isFr3);
            } catch (e) {
                console.warn('cartes TEMSI/WinTEM/fronts ignorées :', e.message);
                try { drawSigwxAbsence(doc, sigwxManquantes([]), isFr3); } catch {  }
            }
            doc.movePage(n0 + 1, 1);
        } catch (e) {
            console.warn('pages dossier de vol ignorées :', e.message);
        }
    }
    _notamAnnexe();
    if (file && profile) {
        try { drawElevationProfilePage(doc, profile); }
        catch (e) { console.warn('page profil d\u2019élévation ignorée :', e.message); }
    }
    let carteOmise = '';
    if (file) {
        try {
            const lignesLog = local ? [] : navLogLegs(plan).filter(r => !r.diversion);
            const mapRoute = routePts
                .map((p, i) => ({
                    legInfo: i > 0 ? legMapLabel(lignesLog[i - 1]) : '',
                    gsKt: i > 0 ? lignesLog[i - 1]?.gsKt ?? null : null,
                    lat: p.lat, lon: p.lon,
                    code: _wpDisplayName(p.icao),
                    name: getAirportByICAO(p.icao)?.name || '',
                    role: i === 0 ? 'dep' : (i === routePts.length - 1 ? 'dest' : 'wp'),
                    pose: i > 0 && i < routePts.length - 1 && !!lignesLog[i - 1]?.pose,
                    touch: i > 0 && i < routePts.length - 1 && !!lignesLog[i - 1]?.touch,
                }))
                .filter((p) => p.lat != null && p.lon != null);
            const mapAlts = (altRows || [])
                .filter((r) => r.lat != null && r.lon != null)
                .map((r) => ({ lat: r.lat, lon: r.lon, code: r.code, name: r.name }));
            if (state.diversionIcao && state.diversionIcao !== toIcao && state.diversionIcao !== fromIcao) {
                const di = mapAlts.findIndex((a) => a.code === state.diversionIcao);
                const d = di >= 0 ? mapAlts[di] : getAirportByICAO(state.diversionIcao);
                if (d?.lat != null && d.lon != null) {
                    const dv = plan.fuel?.diversion;
                    const info = (dv && String(dv.icao).toUpperCase() === state.diversionIcao) ? dv : null;
                    const divInfo = info ? [
                        info.distNm != null ? `${Math.round(info.distNm)} NM` : '',
                        info.magHeading != null ? `${String(info.magHeading).padStart(3, '0')}°` : '',
                        info.timeMin != null ? `${info.timeMin} min` : '',
                        info.fuelL != null ? `${info.fuelL} L` : '',
                    ].filter(Boolean).join(' · ') : '';
                    if (di >= 0) mapAlts[di] = { ...mapAlts[di], diversion: true, divInfo };
                    else mapAlts.push({ lat: d.lat, lon: d.lon, code: state.diversionIcao, name: d.name, diversion: true, divInfo });
                }
            }
            const mapData = await buildFlightMapData({
                isFr: isFr3,
                generatedLabel: new Date().toLocaleString([], { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' }) + ' UTC',
                routeLabel: local
                    ? `${fromIcao} · ${isFr3 ? 'vol local' : 'local flight'}`
                    : `${routeTitleCodes(plan).map(_wpDisplayName).join(' - ')}${state.diversionIcao ? ` · ${isFr3 ? 'dégagement' : 'alt.'} ${state.diversionIcao}` : ''}`,
                route: mapRoute,
                alternates: mapAlts,
                notams: getCurrentNotams(),
                // Activation des zones jugée à l'heure du vol, pas à celle où le dossier est fait (P2-7).
                heureVolMs: local ? heureDuVolMs() : _departPlanMs(),
            });
            if (mapData) drawFlightMapPage(doc, mapData);
        } catch (e) {
            console.warn('carte de vol ignorée :', e.message);
            carteOmise = ` — carte omise : ${String(e.message || e).slice(0, 60)}`;
        }
    }
    // Cartes VAC jointes au dossier comme au simple log de nav.
    if (!file) vacPagesData = await _collectVacPages();
    if (vacPagesData.length) {
        try { drawVacPages(doc, vacPagesData, isFr3); }
        catch (e) { console.warn('cartes VAC ignorées :', e.message); }
    }
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const filename = file
        ? (local ? `Dossier_${fromIcao}_local_${today}.pdf` : `Dossier_${fromIcao}-${toIcao}_${today}.pdf`)
        : `Log-nav_${fromIcao}-${toIcao}_${today}.pdf`;
    const title = file
        ? (local
            ? (isFr3 ? `Dossier de vol local ${fromIcao}` : `Local flight file ${fromIcao}`)
            : (isFr3 ? `Dossier de vol ${fromIcao}-${toIcao}` : `Flight file ${fromIcao}-${toIcao}`))
        : (isFr3 ? `Log de nav ${fromIcao}-${toIcao}` : `Nav log ${fromIcao}-${toIcao}`);
    // Champs à remplir posés en dernier, une fois les pages du dossier à leur place.
    try { poserChampsLog(doc); } catch (e) { console.warn('champs du log ignorés :', e.message); }
    const blob = doc.output('blob');
    // Le dossier est gardé sur l'appareil pour être rempli en vol (saisie, stylet, heures GPS).
    try {
        const { enregistrerDossier } = await import('./dossier-vol.js');
        await enregistrerDossier({ blob, title, filename, meta: _metaSaisie(navLegs, legs, local) });
    } catch (e) { console.warn('dossier non conservé :', e.message); }
    // Le PDF s'affiche dans la visionneuse de l'appli (pdf.js, hors ligne) ; à défaut, il est téléchargé.
    try {
        const { openPdfViewer } = await import('./vac-viewer.js');
        const { creerSaisieDossier } = await import('./pdf-saisie-ui.js');
        if (await openPdfViewer(blob, {
            title, filename, icon: 'file-text',
            subtitle: carteOmise ? carteOmise.replace(/^ — /, '') : '',
            saisie: creerSaisieDossier(),
        })) return;
    } catch (e) {
        console.warn('visionneuse PDF indisponible :', e.message);
    }
    doc.save(filename);
}
function _confirmNavLogPdf(isFr, { file = false, local = false, fuelShort = null } = {}) {
    return new Promise(resolve => {
        document.getElementById('navlog-confirm-modal')?.remove();
        const modal = document.createElement('div');
        modal.id = 'navlog-confirm-modal';
        modal.className = 'modal-overlay visible';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        const items = local ? (isFr ? [
            ['clock', '<b>Durée estimée</b> — le devis carburant (durée + roulage + réserve + inutilisable) en découle'],
            ['gauge', '<b>QNH et vent du terrain</b> — METAR capturé à l\'instant de la génération, souvent périmé au décollage'],
            ['radio', '<b>Piste en service et fréquences</b> — à confirmer sur une carte VAC / NOTAM à jour'],
            ['fuel', '<b>Carburant embarqué</b> — à recouper avec la jauge avant le vol'],
        ] : [
            ['clock', '<b>Estimated duration</b> — the fuel quote (duration + taxi + reserve + unusable) follows from it'],
            ['gauge', '<b>Field QNH and wind</b> — METAR captured when generated, likely outdated at takeoff'],
            ['radio', '<b>Runway in use and frequencies</b> — confirm against an up-to-date VAC chart / NOTAM'],
            ['fuel', '<b>Fuel on board</b> — cross-check against the gauge before the flight'],
        ]) : (isFr ? [
            ['compass', '<b>Caps (RM/CM) et dérive</b> — recalculés avec le vent <i>estimé</i> au moment du calcul, pas le vent réel'],
            ['mountain', '<b>Altitudes</b> — Z sécu (bande ±5 NM : relief et obstacles + 1000 ft) et altitude retenue, à confronter au relief réel et aux zones réglementées'],
            ['clock', '<b>Temps de vol (Tsv/Tav) et vitesse sol</b> — dépendants du vent réel rencontré'],
            ['fuel', '<b>Carburant</b> — trajet et réserve à recouper avec le POH de l\'avion et la consommation réelle'],
            ['radio', '<b>Fréquences et piste en service</b> — à confirmer sur une carte VAC / NOTAM à jour'],
            ['gauge', '<b>QNH et vent de départ</b> — METAR capturé à l\'instant de la génération, souvent périmé au décollage'],
        ] : [
            ['compass', '<b>Headings (MH/CH) and drift</b> — computed with the <i>estimated</i> wind at calculation time, not the actual wind'],
            ['mountain', '<b>Altitudes</b> — MSA (±5 NM band: terrain and obstacles + 1000 ft) and chosen level, to be checked against actual terrain and restricted areas'],
            ['clock', '<b>ETE and ground speed</b> — depend on the actual wind encountered'],
            ['fuel', '<b>Fuel</b> — trip and reserve to be cross-checked against the aircraft POH and actual consumption'],
            ['radio', '<b>Frequencies and runway in use</b> — confirm against an up-to-date VAC chart / NOTAM'],
            ['gauge', '<b>Departure QNH and wind</b> — METAR captured when generated, likely outdated at takeoff'],
        ]);

        modal.innerHTML = `
            <div class="modal-content fp-modal-docs">
                <div class="modal-header">
                    <h2 class="fp-modal-title">
                        <i data-lucide="alert-triangle" style="width:20px;height:20px;color:var(--c-warn);"></i>
                        ${file
                            ? (local
                                ? (isFr ? 'Dossier de vol local — à vérifier avant impression' : 'Local flight file — verify before printing')
                                : (isFr ? 'Dossier de vol — à vérifier avant impression' : 'Flight file — verify before printing'))
                            : (isFr ? 'À vérifier avant d\'imprimer' : 'Verify before printing')}
                    </h2>
                    <button class="btn-close-modal" data-cancel title="${isFr ? 'Annuler' : 'Cancel'}" aria-label="${isFr ? 'Annuler' : 'Cancel'}"><i data-lucide="x"></i></button>
                </div>
                <div class="modal-body fp-docs-body">
                    ${fuelShort ? `<div class="fp-fuel-short" role="alert">
                        <i data-lucide="fuel" style="width:16px;height:16px;flex-shrink:0;"></i>
                        <span><b>${isFr ? 'Carburant insuffisant' : 'Insufficient fuel'}</b> — ${isFr ? 'embarqué' : 'on board'} ${fuelShort.onBoard} L, ${isFr ? 'requis' : 'required'} ${fuelShort.required} L.</span>
                        <button type="button" class="btn-secondary fp-fuel-goto" data-goto-fuel>${isFr ? 'Aller au carburant' : 'Go to fuel'}</button>
                    </div>` : ''}
                    <p class="fp-para">
                        ${isFr
                            ? (local
                                ? 'Ce dossier de vol local est <b>généré automatiquement</b> (METAR, NOTAM, devis carburant du widget Centrage). Ces valeurs sont une <b>aide à la préparation, pas une garantie</b>. Avant le vol, vérifiez chaque valeur :'
                                : 'Ce dossier de vol est <b>généré automatiquement</b> à partir des données du planificateur (vent Open-Meteo estimé à l\'altitude de croisière, relief, performances saisies). Ces valeurs sont une <b>aide à la préparation, pas une garantie</b>. Avant tout usage en vol, vérifiez chaque valeur :')
                            : (local
                                ? 'This local flight file is <b>generated automatically</b> (METAR, NOTAM, fuel quote from the Balance widget). These values are a <b>preparation aid, not a guarantee</b>. Before the flight, verify every value:'
                                : 'This nav log is <b>generated automatically</b> from the flight planner data (estimated Open-Meteo wind at cruise altitude, terrain, entered performance). These values are a <b>preparation aid, not a guarantee</b>. Before any in-flight use, verify every value:')}
                    </p>
                    <div class="fp-docs-list">
                        ${items.map(([icon, txt]) => `
                            <div class="fp-docs-item">
                                <i data-lucide="${icon}" style="width:14px;height:14px;color:var(--primary);flex-shrink:0;margin-top:2px;"></i>
                                <span>${txt}</span>
                            </div>`).join('')}
                    </div>
                    <div class="fp-docs-sep">
                        <div class="fp-docs-kicker">
                            <i data-lucide="clipboard-check" style="width:14px;height:14px;vertical-align:middle;"></i>
                            ${isFr ? ' Documents à bord — cochez après vérification' : 'Documents on board — tick after checking'}
                        </div>
                        <div class="fp-docs-grid">
                            ${(isFr ? [
                                '<b>Licence</b> et certificat médical (ou licence ULM) à jour',
                                '<b>Carnet de vol</b> à jour',
                                '<b>Documents avion</b> : immatriculation, assurance RC, manuel de vol / fiche de pesée',
                                '<b>Cartes du jour</b> : VAC départ / arrivée / dégagement + dossier de vol',
                            ] : [
                                '<b>Licence</b> and medical (or microlight licence) valid',
                                '<b>Logbook</b> up to date',
                                '<b>Aircraft documents</b>: registration, RC insurance, POH / weight &amp; balance sheet',
                                '<b>Today\u2019s charts</b>: departure / destination / alternate VAC + nav log',
                            ]).map(d => `
                                <label class="fp-docs-label">
                                    <input type="checkbox" class="docs-check fp-docs-check">
                                    <span>${d}</span>
                                </label>`).join('')}
                        </div>
                    </div>
                    <p class="fp-para-muted">
                        ${isFr
                            ? 'Les champs laissés vides (pilote, c/sign, heures, horomètres, HEA/HRA, checks) sont à <b>compléter à la main</b>.'
                            : 'Empty fields (pilot, c/sign, times, hobbs, ETA/ATA, checks) must be <b>filled in by hand</b>.'}
                    </p>
                    <div class="fp-warn-box">
                        <i data-lucide="scale" style="width:14px;height:14px;vertical-align:middle;"></i>
                        ${isFr
                            ? ' Ce document ne remplace ni le POH de l\'avion, ni les cartes officielles, ni la préparation réglementaire du vol. <b>Le commandant de bord reste seul responsable</b> de la vérification des informations et de ses décisions.'
                            : ' This document does not replace the aircraft POH, official charts or the regulatory flight preparation. <b>The pilot-in-command remains solely responsible</b> for verifying the information and for their decisions.'}
                    </div>
                </div>
                <div class="modal-footer">
                    <button class="btn-secondary" data-cancel>${isFr ? 'Annuler' : 'Cancel'}</button>
                    <button class="btn-primary" data-ok disabled>
                        <i data-lucide="printer" style="width:14px;height:14px;"></i>
                        ${file
                            ? (isFr ? 'J\'ai vérifié — générer le dossier' : 'Verified — generate the file')
                            : (isFr ? 'J\'ai vérifié — générer et ouvrir' : 'Verified — generate & open')}
                    </button>
                </div>
            </div>`;

        document.body.appendChild(modal);
        if (window.lucide) window.lucide.createIcons({ root: modal });

        const onKey = (e) => { if (e.key === 'Escape') done(false); };
        const done = (val) => {
            document.removeEventListener('keydown', onKey);
            modal.remove();
            resolve(val);
        };
        modal.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', () => done(false)));
        modal.querySelector('[data-ok]').addEventListener('click', () => done(true));
        modal.querySelector('[data-goto-fuel]')?.addEventListener('click', () => {
            done(false);
            import('./flight-file.js').then(m => m.gotoFlightFileTile('fuel')).catch(signalerModuleIndisponible);
        });
        modal.addEventListener('click', e => { if (e.target === modal) done(false); });
        document.addEventListener('keydown', onKey);
        const docsBoxes = [...modal.querySelectorAll('.docs-check')];
        const okBtn = modal.querySelector('[data-ok]');
        const syncOk = () => {
            const all = docsBoxes.length > 0 && docsBoxes.every(b => b.checked);
            okBtn.disabled = !all;
            okBtn.style.opacity = all ? '' : '0.45';
            okBtn.style.cursor = all ? '' : 'not-allowed';
        };
        docsBoxes.forEach(b => b.addEventListener('change', syncOk));
        syncOk();

        modal.querySelector('[data-ok]').focus();
    });
}
