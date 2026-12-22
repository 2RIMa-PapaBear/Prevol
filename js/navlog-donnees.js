import { navLogLegs, routeTitleCodes, meanGroundSpeedKt, RESERVES } from './flight-planner.js';
import { distanceNm } from './geo.js';
import { _legProfile } from './planificateur-outils.js';
import { profileLengthKm } from './route-elevation.js';
import { texteVolsMilitaires } from './vols-militaires-bas.js';
import { messagesNuit } from './marge-nuit.js';
import { I18N } from './core.js';

const _deg3 = v => (Number.isFinite(v) ? String(Math.round(v) % 360).padStart(3, '0') : '');

export function dureeLog(min) {
    if (!min || min < 0) return '—';
    const eh = Math.floor(min / 60), em = Math.round(min % 60);
    return eh > 0 ? `${eh}h${String(em).padStart(2, '0')}` : `${em} min`;
}

export function frequenceLog(f) {
    return f ? `${f.freq.toFixed(3)}${f.type ? ' ' + f.type : ''}` : '';
}

export function profilLogNav(plan, { alt = null, fromIcao, toIcao, nomPoint = (c) => c }) {
    const prof = plan.elevationProfile;
    if (!prof?.points?.length) return null;
    const fracDe = (w) => {
        let frac = null, bestD = Infinity;
        for (const pt of prof.points) {
            if (pt.lat == null || pt.lon == null) continue;
            const d = distanceNm(pt.lat, pt.lon, w.lat, w.lon);
            if (d < bestD) { bestD = d; frac = pt.frac; }
        }
        return frac;
    };
    return {
        fromIcao, toIcao,
        distTotalKm: Math.round(profileLengthKm(prof.points)),
        minFt: prof.minFt, maxFt: prof.maxFt,
        cruiseAltFt: alt ?? plan.cruiseAltFt,
        legProfile: _legProfile(plan),
        points: prof.points.map(pt => ({ frac: pt.frac, elevFt: pt.elevFt })),
        waypoints: (plan.legs?.length && plan.waypoints?.length > 2)
            ? plan.waypoints.slice(1, -1).map((w, i) => ({ icao: w.icao, name: nomPoint(w.icao), frac: prof.finsBranches?.[i] ?? fracDe(w) })).filter(w => w.frac != null)
            : [],
        routeAirspaces: plan.routeAirspaces ?? null,
        espacesIncomplets: !!plan.espacesAeriensIncomplets,
    };
}

export function donneesLogNav(plan, {
    tasKt = null, alt = null, burn = null, isNight = false, isFr = true, local = false,
    nomPoint = (c) => c, nomTerrain = () => null, frequence = () => null,
    avion = null, depart = { departJour: '', departHeure: '' },
} = {}) {
    const isMulti = Array.isArray(plan.legs) && plan.legs.length > 0;
    const legs = isMulti ? plan.legs : [{
        from: plan.from, to: plan.to, distanceNm: plan.distanceNm,
        trueCourse: plan.trueCourse, magHeading: plan.magHeading, legTimeMin: plan.legTimeMin,
    }];
    const fromIcao = legs[0].from.icao;
    const toIcao = legs[legs.length - 1].to.icao;
    const totalNm = isMulti ? plan.totalDistanceNm : plan.distanceNm;
    const totalMin = isMulti ? plan.totalTimeMin : plan.legTimeMin;
    const navLegs = navLogLegs(plan, { tasKt });
    const _v = v => v ?? '';
    const rows = local ? [] : navLegs.map(r => ({
        from: nomPoint(r.fromIcao), to: nomPoint(r.toIcao), diversion: r.diversion || undefined,
        distRemain: r.distRemainNm != null ? Math.round(r.distRemainNm) : '', dist: r.distNm != null ? Math.round(r.distNm) : '',
        zSecu: _v(r.zSecuFt), zRet: _v(r.zRetFt),
        rm: _deg3(r.rmDeg), cm: _deg3(r.cmDeg), tc: r.trueCourse ?? '',
        tsv: _v(r.tsvMin), tav: _v(r.tavMin),
        pose: r.pose, touch: r.touch,
    }));
    const h = Math.floor((totalMin || 0) / 60), m = Math.round((totalMin || 0) % 60);
    const timeLabel = totalMin ? (h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`) : '';
    const firstLeg = legs[0];
    const wc = (isMulti ? firstLeg.windCorrection : plan.windCorrection) || {};
    const fuel = plan.fuel || {};
    const calc = {
        isFr,
        local,
        fromIcao, toIcao,
        routeTitle: routeTitleCodes(plan).map(nomPoint).join(' - '),
        fromName: nomTerrain(fromIcao) || fromIcao,
        toName: nomTerrain(toIcao) || toIcao,
        waypoints: (isMulti && plan.waypoints?.length > 2)
            ? plan.waypoints.slice(1, -1).map(w => nomPoint(w.icao)).join(' · ') : '',
        cruiseAltFt: alt ?? plan.cruiseAltFt, tasKt,
        fuelBurnLph: burn ?? '', isNight: !!isNight,
        ...depart,
        perfSource: plan.tasSource === 'manual' ? 'manual' : 'aircraft',
        aircraftName: avion?.registration || avion?.name || '',
        distanceNm: totalNm != null ? Math.round(totalNm) : '',
        distanceKm: (() => { const km = isMulti ? plan.totalDistanceKm : plan.distanceKm; return km != null ? Math.round(km) : ''; })(),
        trueCourse: firstLeg.trueCourse ?? '', magHeading: firstLeg.magHeading ?? '',
        declination: plan.declination ?? firstLeg.declination ?? null, declinaisonInconnue: !!plan.declinaisonInconnue,
        wind: plan.wind || null, ventIndisponible: !!plan.ventIndisponible, driftDeg: wc.driftDeg,
        groundSpeed: meanGroundSpeedKt(isMulti ? plan.legs : [plan]) ?? '',
        timeLabel,
        fuel: {
            tripL: fuel.tripFuelL, reserveL: fuel.reserveL, totalL: fuel.totalL,
            legsL: navLogLegs(plan).totalFuelL ?? fuel.tripFuelL,
            reserveMin: fuel.reserveMin ?? (isNight ? RESERVES.NIGHT_MIN : RESERVES.DAY_MIN),
            groundMin: fuel.groundMin ?? 0, groundL: fuel.groundL ?? 0,
            diversionL: fuel.diversionL || 0,
            unusableL: fuel.unusableL || 0,
            divIcao: fuel.diversion?.icao || null,
            divDistNm: fuel.diversion?.distNm ?? null,
            divTimeMin: fuel.diversion?.timeMin ?? null,
            divObstaclesInconnus: !!fuel.diversion?.obstaclesInconnus,
            divReliefInconnu: !Number.isFinite(fuel.diversion?.terrainMaxFt),
        },
        clearance: plan.clearance ? {
            maxFt: plan.elevationProfile?.maxFt ?? '',
            minClearanceFt: plan.clearance.minClearanceFt, level: plan.clearance.level,
            clearanceRegFt: plan.clearanceRegFt ?? 1000,
            clearanceLegalFt: plan.clearanceLegalFt ?? 500,
            belowTerrain: !!plan.clearance.belowTerrain,
            rayonKm: plan.clearance.rayonKm ?? null,
        } : null,
        nuit: messagesNuit(plan, I18N[isFr ? 'fr' : 'en'], isFr, nomPoint),
        volsMilitaires: plan.volsMilitaires ? texteVolsMilitaires(plan, isFr) : null,
        isMultiLeg: isMulti,
        legs: navLegs.map(r => ({
            from: nomPoint(r.fromIcao), to: nomPoint(r.toIcao), dist: r.distNm != null ? Math.round(r.distNm) : '',
            hdg: r.cmDeg ?? '', tc: r.trueCourse ?? '', eteLabel: dureeLog(r.tavMin),
            fuelL: r.fuelL ?? '', freq: frequenceLog(frequence(r.toIcao)),
            pose: r.pose, touch: r.touch, diversion: r.diversion || undefined,
        })),
    };
    return { isMulti, legs, fromIcao, toIcao, totalNm, totalMin, navLegs, rows, timeLabel, calc };
}
