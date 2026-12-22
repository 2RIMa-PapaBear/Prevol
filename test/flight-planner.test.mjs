import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { accelererHorloge } from './aide-horloge.mjs';
import {
    greatCircleDistanceNm,
    trueCourseDeg,
    windCorrection,
    trueToMagneticHdg,
    computeFuel,
    computeDiversionLeg, diversionTerrainMaxFt, navLogLegs, zSecuFt,
    cheapestWaypointInsertion,
    RESERVES,
    regulatoryReserveMin,
    TAXI_MIN_DEP, TAXI_MIN_ARR, INTEGRATION_MIN, forfaitEscaleMin,
    computeLeg2Fuel,
    withUnusableFuel,
    computeLocalFuelDevis, localReserveMin,
    clearanceMinFt, vfrCruiseLevel,
    _fallbackProfile,
    computeFlightPlan, computeMultiLegFlightPlan, obstaclesParBranche,
} from '../js/flight-planner.js';
import { memoSet, state } from '../js/core.js';
import { loadFrontieres, loadLimitesFir, _importForTests as _frontieresForTests, _importLimitesFirForTests as _limitesFirForTests } from '../js/frontieres.js';
import { enrichAirport, forgetAirport } from '../js/terrains.js';
import { destinationPoint } from '../js/geo.js';
import { solAdaptation } from '../js/marge-nuit.js';
import { _importCtrForTests } from '../js/ctr.js';
import { planZoneAltitudes } from '../js/zone-altitudes.js';

accelererHorloge();

describe('withUnusableFuel (inutilisable du manuel de vol — 19/09, navigations)', () => {
    test('0 ou absent : total inchangé, unusableL 0', () => {
        const f0 = withUnusableFuel({ tripFuelL: 18, reserveL: 4.5, groundL: 3, totalL: 25.5 }, 0);
        assert.equal(f0.totalL, 25.5);
        assert.equal(f0.unusableL, 0);
        const fU = withUnusableFuel({ tripFuelL: 18, reserveL: 4.5, groundL: 3, totalL: 25.5 }, undefined);
        assert.equal(fU.totalL, 25.5);
        assert.equal(fU.unusableL, 0);
    });

    test('6 L : total +6 (pilote : 1 h à 18 L/h → 18 + 3 + 4,5 + 6 = 31,5 L)', () => {
        const f = withUnusableFuel(computeFuel(60, 18, 15, 10), 6);
        assert.equal(f.tripFuelL, 18);
        assert.equal(f.groundL, 3);
        assert.equal(f.reserveL, 4.5);
        assert.equal(f.unusableL, 6);
        assert.equal(f.totalL, 31.5);
    });

    test('compose après la branche dégagement (total déjà majoré : 30,4 + 6 = 36,4)', () => {
        const f = withUnusableFuel({ totalL: 30.4, diversionL: 5 }, 6);
        assert.equal(f.totalL, 36.4);
        assert.equal(f.diversionL, 5);
    });
});

describe('computeDiversionLeg (branche dégagement du devis carburant)', () => {
    test('distance / temps / carburant depuis la destination (0,5° lat ≈ 30 NM)', () => {
        const d = computeDiversionLeg(47.0, -3.0, 47.5, -3.0, 30, 100);
        assert.equal(d.distNm, 30);
        assert.equal(d.gsKt, 100);
        assert.equal(d.timeMin, 24, 'Audit 07/11, C-12 : temps arrondi au supérieur');
        assert.equal(d.fuelL, 11.6);
    });

    test('fiche 27/09 NCO.OP.125 : GS recalculée sur le CAP dégagement — vent DE FACE', () => {
        const d = computeDiversionLeg(47.0, -3.0, 47.5, -3.0, 30, 100, { dir: 0, speedKt: 30 });
        assert.equal(d.gsKt, 70);
        assert.equal(d.timeMin, 31);
        assert.equal(d.fuelL, 15.4);
    });

    test('fiche 27/09 NCO.OP.125 : dégagement vent ARRIÈRE — GS majorée', () => {
        const d = computeDiversionLeg(47.0, -3.0, 47.5, -3.0, 30, 100, { dir: 180, speedKt: 30 });
        assert.equal(d.gsKt, 130);
        assert.equal(d.timeMin, 19);
        assert.equal(d.fuelL, 9.5);
    });

    test('Audit 07/11, C-08 : vent de face > TAS (GS ≤ 0) : tronçon impossible, ni temps ni carburant', () => {
        const d = computeDiversionLeg(47.0, -3.0, 47.5, -3.0, 30, 100, { dir: 0, speedKt: 150 });
        assert.equal(d.impossible, true);
        assert.equal(d.gsKt, undefined);
        assert.equal(d.timeMin, null);
        assert.equal(d.fuelL, null);
    });

    test('sans TAS : repli GS de référence ; sans GS ni conso → distance seule ; coordonnées invalides → null', () => {
        const d = computeDiversionLeg(47, -3, 47.5, -3, 30, 0, null, 100);
        assert.equal(d.distNm, 30);
        assert.equal(d.timeMin, 24);
        const d0 = computeDiversionLeg(47, -3, 47.5, -3, 0, 0);
        assert.equal(d0.distNm, 30);
        assert.equal(d0.timeMin, null);
        assert.equal(d0.fuelL, null);
        assert.equal(computeDiversionLeg(null, -3, 47.5, -3, 30, 100), null);
    });
});

describe('greatCircleDistanceNm', () => {
    test('distance Paris → Lyon ≈ 240 NM', () => {
        const d = greatCircleDistanceNm(49.00, 2.55, 45.72, 5.93);
        assert.ok(d > 230 && d < 250, `distance ${d} NM hors plage attendue`);
    });

    test('distance nulle pour mêmes coordonnées', () => {
        assert.equal(greatCircleDistanceNm(45, 5, 45, 5), 0);
    });

    test('symétrie : A→B = B→A', () => {
        const ab = greatCircleDistanceNm(48, 2, 43, 5);
        const ba = greatCircleDistanceNm(43, 5, 48, 2);
        assert.ok(Math.abs(ab - ba) < 0.001);
    });
});

describe('trueCourseDeg', () => {
    test('cap Est pour déplacement vers l\'Est', () => {
        const tc = trueCourseDeg(48.85, 2.35, 48.58, 7.73);
        assert.ok(tc > 70 && tc < 95, `cap ${tc}° hors plage Est`);
    });

    test('cap Nord pour déplacement vers le Nord', () => {
        const tc = trueCourseDeg(45, 5, 48, 5);
        assert.ok(tc > 355 || tc < 5, `cap ${tc}° pas proche du Nord`);
    });

    test('cap Sud pour déplacement vers le Sud', () => {
        const tc = trueCourseDeg(48, 5, 45, 5);
        assert.ok(tc > 175 && tc < 185, `cap ${tc}° pas proche du Sud`);
    });

    test('résultat dans [0, 360[', () => {
        const tc = trueCourseDeg(-45, -120, 60, 170);
        assert.ok(tc >= 0 && tc < 360);
    });
});

describe('windCorrection', () => {
    test('vent nul → pas de dérive, GS = TAS', () => {
        const r = windCorrection(90, 100, null);
        assert.equal(r.wcaDeg, 0);
        assert.equal(r.gsKt, 100);
        assert.equal(r.crosswindKt, 0);
    });

    test('vent plein travers de la gauche → WCA positif (crab à droite)', () => {
        const r = windCorrection(90, 100, { dir: 360, speedKt: 20 });
        assert.ok(r.wcaDeg < 0, `WCA ${r.wcaDeg}° devrait être négatif (crab à gauche)`);
        assert.ok(r.crosswindKt < 0, `crosswind ${r.crosswindKt} devrait être négatif (vent de la gauche)`);
        assert.ok(r.gsKt < 100, `GS ${r.gsKt} devrait être < TAS (correction angulaire)`);
    });

    test('vent de face → GS réduit, pas de dérive', () => {
        const r = windCorrection(90, 100, { dir: 90, speedKt: 20 });
        assert.ok(Math.abs(r.wcaDeg) < 0.5, `WCA ${r.wcaDeg}° devrait être ~0`);
        assert.equal(r.headwindKt, 20);
        assert.ok(r.gsKt < 85, `GS ${r.gsKt} devrait être ~80 (TAS*cos0 - HW)`);
    });

    test('vent arrière → GS augmenté', () => {
        const r = windCorrection(90, 100, { dir: 270, speedKt: 20 });
        assert.equal(r.headwindKt, -20);
        assert.ok(r.gsKt > 115, `GS ${r.gsKt} devrait être ~120`);
    });

    test('vent traversier ≥ TAS avec composante arrière → route intenable, GS 0', () => {
        // Vent 60 kt du 100° pour une route au 000° à 50 kt : traversier 59 kt > TAS.
        const r = windCorrection(0, 50, { dir: 100, speedKt: 60 });
        assert.equal(r.gsKt, 0, `GS ${r.gsKt} : l'avion ne peut pas tenir la route`);
    });

    test('TAS ≤ 0 → pas de calcul (sécurité)', () => {
        const r = windCorrection(90, 0, { dir: 0, speedKt: 30 });
        assert.equal(r.gsKt, 0);
        assert.equal(r.wcaDeg, 0);
    });
});

describe('trueToMagneticHdg', () => {
    test('déclinaison 0 → cap identique', () => {
        assert.equal(trueToMagneticHdg(180, 0), 180);
    });

    test('déclinaison Est positive → cap magnétique inférieur', () => {
        assert.equal(trueToMagneticHdg(90, 10), 80);
    });

    test('déclinaison Ouest négative → cap magnétique supérieur', () => {
        assert.equal(trueToMagneticHdg(180, -13), 193);
    });

    test('wrap-around 360°→0°', () => {
        assert.equal(trueToMagneticHdg(5, 10), 355);
    });
});

describe('cheapestWaypointInsertion', () => {
    const coords = {
        DEP:  { lat: 0, lon: 0 },
        DEST: { lat: 0, lon: 10 },
        MID:  { lat: 0, lon: 5 },
        NEAR: { lat: 0, lon: 2.5 },
        FAR:  { lat: 0, lon: 7.5 },
        OFF:  { lat: 1, lon: 5 },
    };
    const coordsOf = (code) => coords[code] || null;

    test('liste vide → seule position possible (0)', () => {
        assert.equal(cheapestWaypointInsertion('DEP', [], 'DEST', 'MID', coordsOf), 0);
    });

    test('étape intermédiaire insérée AVANT l\'étape lointaine', () => {
        const idx = cheapestWaypointInsertion('DEP', ['MID'], 'DEST', 'NEAR', coordsOf);
        assert.equal(idx, 0);
    });

    test('étape du dernier tronçon insérée APRÈS l\'étape existante', () => {
        const idx = cheapestWaypointInsertion('DEP', ['MID'], 'DEST', 'FAR', coordsOf);
        assert.equal(idx, 1);
    });

    test('insertion au meilleur endroit parmi plusieurs étapes', () => {
        const idx = cheapestWaypointInsertion('DEP', ['MID'], 'DEST', 'OFF', coordsOf);
        assert.ok(idx === 0 || idx === 1, `index inattendu : ${idx}`);
        const len = (codes) => {
            const pts = codes.map(c => coords[c]);
            let s = 0;
            for (let i = 0; i < pts.length - 1; i++) {
                s += greatCircleDistanceNm(pts[i].lat, pts[i].lon, pts[i + 1].lat, pts[i + 1].lon);
            }
            return s;
        };
        const withAt0 = len(['DEP', 'OFF', 'MID', 'DEST']);
        const withAt1 = len(['DEP', 'MID', 'OFF', 'DEST']);
        const best = withAt0 <= withAt1 ? 0 : 1;
        assert.equal(idx, best);
    });

    test('coordonnées manquantes → null (fallback ajout en fin)', () => {
        assert.equal(cheapestWaypointInsertion('DEP', ['MID'], 'DEST', 'XXX', coordsOf), null);
        assert.equal(cheapestWaypointInsertion('DEP', ['MID'], 'DEST', 'MID', () => null), null);
    });
});

describe('computeFuel', () => {
    test('calcul simple sans réserve', () => {
        const f = computeFuel(60, 35, 0);
        assert.equal(f.tripFuelL, 35);
        assert.equal(f.reserveL, 0);
        assert.equal(f.totalL, 35);
    });

    test('NCO.OP.125 : réserve jour (30 min)', () => {
        const f = computeFuel(60, 35, RESERVES.DAY_MIN);
        assert.equal(f.tripFuelL, 35);
        assert.equal(f.reserveL, 17.5);
        assert.equal(f.totalL, 52.5);
    });

    test('NCO.OP.125 : réserve nuit (45 min) > réserve jour', () => {
        const f = computeFuel(60, 35, RESERVES.NIGHT_MIN);
        assert.ok(f.reserveL > 17.5);
        assert.equal(f.reserveL, 26.3);
    });

    test('vol court arrondi correctement', () => {
        const f = computeFuel(15, 35, 30);
        assert.equal(f.tripFuelL, 8.8);
    });
    test('forfaits au sol : groundMin/groundL ajoutés au total', () => {
        const f = computeFuel(60, 18, 30, TAXI_MIN_DEP + TAXI_MIN_ARR + INTEGRATION_MIN);
        assert.equal(f.groundMin, 15);
        assert.equal(f.groundL, 4.5);
        assert.equal(f.tripFuelL, 18);
        assert.equal(f.reserveL, 9);
        assert.equal(f.totalL, 31.5);
    });

    test('sans forfaits (jambes du plan) : groundL nul, total inchangé', () => {
        const f = computeFuel(60, 35, 30);
        assert.equal(f.groundMin, 0);
        assert.equal(f.groundL, 0);
        assert.equal(f.totalL, 52.5);
    });

    test('constantes forfaits : 5 + 5 + 5 minutes', () => {
        assert.equal(TAXI_MIN_DEP, 5);
        assert.equal(TAXI_MIN_ARR, 5);
        assert.equal(INTEGRATION_MIN, 5);
    });

    test('NCO.OP.125 [R51] : forfait d\'escale — posé 15 min, touch-and-go 5 min (intégration), survol 0', () => {
        assert.equal(forfaitEscaleMin({ pose: true }), 15);
        assert.equal(forfaitEscaleMin({ pose: true, touch: true }), 5);
        assert.equal(forfaitEscaleMin({ pose: false }), 0);
        assert.equal(forfaitEscaleMin(), 0);
    });

    test('NCO.OP.125 : la conso d\'une branche inclut le forfait de l\'escale où elle arrive', () => {
        const plan = {
            declination: 0,
            legs: [
                { from: { icao: 'A' }, to: { icao: 'B' }, distanceNm: 30, legTimeMin: 18, fuel: { tripFuelL: 7.5 }, escale: { min: 15, L: 6.3 } },
                { from: { icao: 'B' }, to: { icao: 'C' }, distanceNm: 20, legTimeMin: 12, fuel: { tripFuelL: 5 }, escale: { min: 5, L: 2.1 } },
                { from: { icao: 'C' }, to: { icao: 'D' }, distanceNm: 10, legTimeMin: 6, fuel: { tripFuelL: 2.5 }, escale: { min: 0, L: 0 } },
            ],
            legPoses: [true, true, true], legTouches: [false, true, false],
        };
        const rows = navLogLegs(plan);
        assert.deepEqual(rows.map(r => r.fuelL), [13.8, 7.1, 2.5]);
        assert.deepEqual(rows.map(r => r.escaleL), [6.3, 2.1, 0]);
        assert.deepEqual(rows.map(r => r.fuelVolL), [7.5, 5, 2.5]);
        assert.equal(rows.totalFuelL, 23.4);
    });
});

describe('computeLeg2Fuel (projet deux étapes sans plein)', () => {
    test('étape 2 navigation : nav sans vent au TAS + forfaits + réserve', () => {
        const l = computeLeg2Fuel({ distNm: 50, tasKt: 100, fuelBurnLph: 18, reserveMin: 35 });
        assert.equal(l.isLocal, false);
        assert.equal(l.navTimeMin, 30);
        assert.equal(l.navL, 9);
        assert.equal(l.groundMin, 15);
        assert.equal(l.groundL, 4.5);
        assert.equal(l.reserveL, 10.5);
        assert.equal(l.totalL, 24);
    });

    test('étape 2 LOCALE : durée saisie + réserve 10 min', () => {
        const l = computeLeg2Fuel({ localMin: 30, tasKt: 100, fuelBurnLph: 18, reserveMin: 10 });
        assert.equal(l.isLocal, true);
        assert.equal(l.navTimeMin, 30);
        assert.equal(l.reserveL, 3);
        assert.equal(l.totalL, 16.5);
    });

    test('paramètres inutilisables → null', () => {
        assert.equal(computeLeg2Fuel({ distNm: 50, tasKt: 0, fuelBurnLph: 18, reserveMin: 30 }), null);
        assert.equal(computeLeg2Fuel({ tasKt: 100, fuelBurnLph: 18, reserveMin: 30 }), null);
        assert.equal(computeLeg2Fuel({ distNm: 0, localMin: 0, tasKt: 100, fuelBurnLph: 18, reserveMin: 30 }), null);
    });
});
describe('_fallbackProfile (repli sans relief, 20/09)', () => {
    test('interpolation extrémités + étapes : points réguliers, lat/lon suivis, drapeau', () => {
        const pr = _fallbackProfile([
            { lat: 47.60, lon: -3.10, elevFt: 150 },
            { lat: 48.60, lon: -1.00, elevFt: 250 },
        ]);
        assert.equal(pr.noTerrain, true, 'drapeau posé');
        assert.ok(pr.points.length >= 8, `points réguliers (${pr.points.length})`);
        assert.ok(pr.points[0].frac === 0 && pr.points.at(-1).frac === 1, 'frac 0 → 1');
        assert.equal(pr.points[0].elevFt, 150);
        assert.equal(pr.points.at(-1).elevFt, 250);
        assert.ok(pr.points.every(p => Number.isFinite(p.lat) && Number.isFinite(p.lon)),
            'lat/lon présents (zones aériennes calculables)');
        assert.equal(pr.minFt, 150); assert.equal(pr.maxFt, 250);
        assert.ok(pr.distTotalKm > 180 && pr.distTotalKm < 220, `distance LFRV→LFOO plausible (${pr.distTotalKm} km)`);
    });

    test('3 terrains (multi-étapes) : l’étape intermédiaire est un point du profil', () => {
        const pr = _fallbackProfile([
            { lat: 47.6, lon: -3.1, elevFt: 100 },
            { lat: 48.1, lon: -2.0, elevFt: 400 },
            { lat: 48.6, lon: -1.0, elevFt: 200 },
        ]);
        assert.equal(pr.maxFt, 400);
        const mid = pr.points.find(p => Math.abs(p.elevFt - 400) < 1 && p.frac > 0.2 && p.frac < 0.8);
        assert.ok(mid, 'sommet = l\u2019étape intermédiaire');
    });
});
describe('regulatoryReserveMin (fiche 7 — ULM vs avion certifié)', () => {
    test('NCO.OP.125 : avion certifié : 30 min jour, 45 min nuit', () => {
        assert.equal(regulatoryReserveMin({}), RESERVES.DAY_MIN);
        assert.equal(regulatoryReserveMin({ isNight: true }), RESERVES.NIGHT_MIN);
        assert.equal(regulatoryReserveMin(), RESERVES.DAY_MIN, 'sans arguments : avion de jour');
    });

    test('Arrêté OPS-ULM art. 4.1.4 [R26] : ULM : 15 min de jour ; la nuit reste 45 min (par prudence)', () => {
        assert.equal(regulatoryReserveMin({ isULM: true }), RESERVES.DAY_MIN_ULM);
        assert.equal(RESERVES.DAY_MIN_ULM, 15);
        assert.equal(regulatoryReserveMin({ isULM: true, isNight: true }), RESERVES.NIGHT_MIN);
    });

    test('computeFuel inchangé : la réserve ULM traverse le devis (15 min à 18 L/h)', () => {
        const f = computeFuel(60, 18, regulatoryReserveMin({ isULM: true }));
        assert.equal(f.reserveL, 4.5);
        assert.equal(f.totalL, 22.5);
    });
});

describe('clearanceMinFt — marge de franchissement conseillée (FRA.5005 c) 5) la nuit, document SERA/FR v2.3 p. 54)', () => {
    test('SERA.5005 f) 2), FRA.5005 c) 5) : 1000 ft conseillés le jour (500 ft réglementaires : clearanceLegalFt), 1500 ft la NUIT (mise en œuvre française)', () => {
        assert.equal(clearanceMinFt(false), 1000);
        assert.equal(clearanceMinFt(), 1000, 'défaut : jour');
        assert.equal(clearanceMinFt(true), 1500);
    });
});

describe('vfrCruiseLevel — niveaux semi-circulaires VFR (appendice 3 SERA, lot 3 du 06/10)', () => {
    test('sous 3 000 ft : pas de niveau semi-circulaire imposé → null', () => {
        assert.equal(vfrCruiseLevel(2500, 90), null);
        assert.equal(vfrCruiseLevel(2999, 270), null);
        assert.equal(vfrCruiseLevel(null, 90), null);
        assert.equal(vfrCruiseLevel(4000, NaN), null);
    });

    test('sous l\'altitude de transition (5 000 ft, AIP ENR 1.7) : altitude QNH, pas de FL', () => {
        assert.deepEqual(vfrCruiseLevel(3300, 90), { flFt: 3500, label: '3 500 ft', band: '000-179', isAltitude: true });
        assert.deepEqual(vfrCruiseLevel(3300, 270), { flFt: 4500, label: '4 500 ft', band: '180-359', isAltitude: true });
    });

    test('routes 000-179° : impairs + 500 (3 500 ft, FL055, …)', () => {
        assert.deepEqual(vfrCruiseLevel(5500, 0), { flFt: 5500, label: 'FL055', band: '000-179', isAltitude: false });
        assert.deepEqual(vfrCruiseLevel(6400, 179), { flFt: 5500, label: 'FL055', band: '000-179', isAltitude: false });
        assert.deepEqual(vfrCruiseLevel(4500, 90), { flFt: 5500, label: 'FL055', band: '000-179', isAltitude: false });
    });

    test('routes 180-359° : pairs + 500 (4 500 ft, FL065, …) — 180° inclus dans la bande ouest', () => {
        assert.deepEqual(vfrCruiseLevel(6500, 180), { flFt: 6500, label: 'FL065', band: '180-359', isAltitude: false });
        assert.deepEqual(vfrCruiseLevel(9500, 359), { flFt: 10500, label: 'FL105', band: '180-359', isAltitude: false });
    });

    test('au-dessus de FL100 et plafond VFR FL195 (SERA.5005 d) 2))', () => {
        assert.deepEqual(vfrCruiseLevel(12500, 90), { flFt: 13500, label: 'FL135', band: '000-179', isAltitude: false });
        assert.equal(vfrCruiseLevel(12500, 90).flFt, 13500, 'équidistance 115/135 → le plus haut');
        assert.deepEqual(vfrCruiseLevel(19000, 90), { flFt: 19500, label: 'FL195', band: '000-179', isAltitude: false });
        assert.equal(vfrCruiseLevel(25000, 90), null, 'au-dessus du plafond VFR : plus de suggestion');
    });

    test('caps circulaires : 0° et 360° = même route', () => {
        assert.deepEqual(vfrCruiseLevel(4500, 0), vfrCruiseLevel(4500, 360));
    });
});

describe('computeLocalFuelDevis — devis vol local partagé (fiche 26 : le refresh de la tuile Carburant oubliait l\u2019inutilisable)', () => {
    test('avion : 1 h à 18 L/h + inutilisable 6 L → 18 + 3 + 9 + 6 = 36 L (correction pilote 05/10 : réserve jour avion 30 min, arrêté 24/07/1991 §5.6.4)', () => {
        const d = computeLocalFuelDevis(60, { fuelBurnLph: 18, unusableFuelL: 6 });
        assert.equal(d.local, true);
        assert.equal(d.tripMin, 60);
        assert.equal(d.tripFuelL, 18);
        assert.equal(d.groundMin, TAXI_MIN_DEP + TAXI_MIN_ARR);
        assert.equal(d.groundL, 3);
        assert.equal(d.reserveMin, 30);
        assert.equal(d.reserveL, 9);
        assert.equal(d.unusableL, 6);
        assert.equal(d.totalL, 36);
    });

    test('Arrêté du 24/07/1991 § 5.6.4 : localReserveMin (F1 + correction pilote 05/10) : 30 avion jour / 15 ULM jour / 45 nuit', () => {
        assert.equal(localReserveMin({}), 30);
        assert.equal(localReserveMin({ isULM: true }), 15);
        assert.equal(localReserveMin({}, true), 45);
        assert.equal(localReserveMin({ isULM: true }, true), 45);
        const d = computeLocalFuelDevis(60, { fuelBurnLph: 18, unusableFuelL: 6, isULM: true });
        assert.equal(d.reserveBaseMin, 15);
        assert.equal(d.reserveL, 4.5);
        assert.equal(d.totalL, 31.5);
    });

    test("l'inutilisable est TOUJOURS dans le total (0 si absent/nul) — cœur de la fiche 26", () => {
        const sans = computeLocalFuelDevis(60, {});
        assert.equal(sans.unusableL, 0);
        assert.equal(sans.totalL, 58.4, 'Audit 07/11, C-12 : total = somme non arrondie (58,33 L), arrondie au supérieur');
        const avec = computeLocalFuelDevis(60, { unusableFuelL: 6.25 });
        assert.equal(avec.unusableL, 6.3);
        assert.equal(avec.totalL, 64.6);
    });

    test('réserve perso de l\u2019avion majorée (reserveExtraMin)', () => {
        const d = computeLocalFuelDevis(60, { fuelBurnLph: 35, reserveExtraMin: 5 });
        assert.equal(d.reserveMin, 35);
        assert.equal(d.reserveL, 20.5, 'Audit 07/11, C-12 : carburant arrondi au supérieur');
        assert.equal(d.reserveBaseMin, 30);
        assert.equal(d.reserveExtraMin, 5);
        assert.equal(d.totalL, 61.3);
    });

    test('arrondi au dixième OLIVE PAR OLIVE (plus d\u2019écart 0,1 L entre rendu complet et refresh à la frappe)', () => {
        const d = computeLocalFuelDevis(45, { fuelBurnLph: 25, unusableFuelL: 2 });
        assert.equal(d.tripFuelL, 18.8);
        assert.equal(d.groundL, 4.2);
        assert.equal(d.reserveL, 12.5);
        assert.equal(d.totalL, 37.5);
        assert.equal(d.totalL, Math.round((d.tripFuelL + d.groundL + d.reserveL + d.unusableL) * 10) / 10);
    });
});
describe('computeDiversionLeg — cap de la branche dégagement', () => {
    test('route vraie et cap vrai sans vent', () => {
        const d = computeDiversionLeg(47.0, -3.0, 47.5, -3.0, 30, 100);
        assert.equal(d.trueCourse, 0);
        assert.equal(d.trueHeading, 0);
        const e = computeDiversionLeg(47.0, -3.0, 47.0, -2.0, 30, 100);
        assert.equal(e.trueCourse, 90);
    });
    test('vent de travers : le cap corrige la dérive', () => {
        const d = computeDiversionLeg(47.0, -3.0, 47.5, -3.0, 30, 100, { dir: 90, speedKt: 20 });
        assert.equal(d.trueCourse, 0);
        assert.ok(d.trueHeading > 0 && d.trueHeading < 20, `cap face au vent d'est, reçu ${d.trueHeading}`);
    });
});

test('computeDiversionLeg : vent de face > TAS → gsFallback signalé', () => {
    const fort = computeDiversionLeg(48, 2, 48.5, 2, 30, 100, { dir: 0, speedKt: 120 });
    assert.equal(fort.gsFallback, true);
    assert.equal(fort.impossible, true);
    assert.equal(fort.fuelL, null);
    const normal = computeDiversionLeg(48, 2, 48.5, 2, 30, 100, { dir: 0, speedKt: 20 });
    assert.equal(normal.gsFallback, false);
    assert.equal(normal.timeMin, 28);
});

describe('diversionTerrainMaxFt — Z sécu de la branche dégagement', () => {
    test('point le plus haut entre relief et obstacles', () => {
        const prof = { points: [{ elevFt: 120 }, { elevFt: 640 }, { elevFt: 300 }] };
        assert.equal(diversionTerrainMaxFt(prof, null), 640);
        assert.equal(diversionTerrainMaxFt(prof, [{ topFt: 905 }, { topFt: 400 }]), 905, 'obstacle plus haut que le relief');
        assert.equal(diversionTerrainMaxFt(prof, [{ topFt: null }]), 640, 'obstacle sans hauteur ignoré');
        assert.equal(diversionTerrainMaxFt(null, null), null, 'rien de connu → pas de Z sécu');
        assert.equal(diversionTerrainMaxFt({ points: [{ elevFt: NaN }] }, []), null);
    });
});

describe('navLogLegs — source unique des tronçons (écran et PDF)', () => {
    const plan = {
        declination: 2, clearanceRegFt: 1000, cruiseAltFt: 2500,
        legs: [
            { from: { icao: 'LFRV' }, to: { icao: 'LFRI' }, distanceNm: 40, trueCourse: 100, magHeading: 95, legTimeMin: 24, groundSpeed: 100, cruiseAltFt: 2500, fuel: { tripFuelL: 10 } },
            { from: { icao: 'LFRI' }, to: { icao: 'LFRS' }, distanceNm: 60, trueCourse: null, magHeading: null, legTimeMin: 36, groundSpeed: 100, cruiseAltFt: 3500, fuel: { tripFuelL: 15 } },
        ],
        legPoses: [true, false],
        elevationProfile: { points: [{ frac: 0.1, elevFt: 300 }, { frac: 0.5, elevFt: 900 }, { frac: 0.9, elevFt: 150 }] },
        obstacles: [{ frac: 0.8, topFt: 1100 }],
        fuel: { diversion: { icao: 'LFRE', distNm: 31, trueCourse: 270, magHeading: 268, timeMin: 24, fuelL: 8, terrainMaxFt: 125 } },
    };
    const rows = navLogLegs(plan, { tasKt: 100 });

    test('Z sécu par tronçon : relief et obstacles de la portion, marge réglementaire, 500 ft supérieurs', () => {
        assert.equal(rows[0].zSecuFt, 1500, 'tronçon 1 (0-40 NM) : 300 ft + 1000 → 1500');
        assert.equal(rows[1].zSecuFt, 2500, 'tronçon 2 : obstacle 1100 ft + 1000 → 2500');
        assert.equal(rows[2].zSecuFt, 1500, 'dégagement : 125 ft + 1000 → 1500');
    });
    test('route magnétique calculée une seule fois ; route inconnue → null (plus de « 000 » imprimé)', () => {
        assert.equal(rows[0].rmDeg, 98);
        assert.equal(rows[1].rmDeg, null);
        assert.equal(rows[1].cmDeg, null);
        assert.equal(rows[2].rmDeg, 268);
    });
    test('distances restantes, temps sans vent, poses et ligne dégagement', () => {
        assert.deepEqual(rows.map(r => r.distRemainNm), [100, 60, 31]);
        assert.deepEqual(rows.map(r => r.tsvMin), [24, 36, 19 + INTEGRATION_MIN]);
        assert.deepEqual(rows.map(r => r.pose), [true, false, false]);
        assert.deepEqual(rows.map(r => r.diversion), [false, false, true]);
        assert.deepEqual(rows.map(r => r.zRetFt), [2500, 3500, null]);
    });
    test('touch-and-go : seulement sur une étape posée intermédiaire', () => {
        const tg = navLogLegs({ ...plan, legTouches: [true, false] }, { tasKt: 100 });
        assert.deepEqual(tg.map(r => r.touch), [true, false, undefined]);
        assert.deepEqual(tg.map(r => r.pose), [true, false, false], 'un touch reste un atterrissage');
        const sansPose = navLogLegs({ ...plan, legPoses: [false, false], legTouches: [true, false] }, { tasKt: 100 });
        assert.equal(sansPose[0].touch, false, 'survol : jamais de touch');
    });
    test('plan à un seul tronçon et relief inconnu', () => {
        const one = navLogLegs({ from: { icao: 'LFRV' }, to: { icao: 'LFRS' }, distanceNm: 50, trueCourse: 120, magHeading: 118, legTimeMin: 30, cruiseAltFt: 2000, fuel: { tripFuelL: 12 } });
        assert.equal(one.length, 1);
        assert.equal(one[0].zSecuFt, null);
        assert.equal(one[0].fuelL, 12);
        assert.equal(one[0].poseEnd, true);
        assert.equal(zSecuFt(1400, 1500), 3000, 'marge de nuit');
    });
});

describe('Heure d\'atterrissage prévue (nuit aéronautique)', () => {
    test('départ = mise en route : roulage départ, intégration et escales comptés, pas le roulage arrivée', async () => {
        const { minutesJusquAtterrissage } = await import('../js/flight-planner.js');
        // 60 min de vol, forfait sol 15 min (5 roulage départ + 5 roulage arrivée + 5 intégration) + escale 15 min.
        assert.equal(minutesJusquAtterrissage({ totalTimeMin: 60, fuel: { groundMin: 30 } }), 85);
        assert.equal(minutesJusquAtterrissage({ legTimeMin: 40, fuel: { groundMin: 15 } }), 50);
        assert.equal(minutesJusquAtterrissage({ totalTimeMin: null, fuel: null }), 0);
    });
});

describe('computeMultiLegFlightPlan : total et déclinaison', () => {
    test('le temps total est la somme des temps de branche affichés ; la déclinaison est arrondie au dixième', async () => {
        const core = await import('../js/core.js');
        core.memoSet('ZZTA', { lat: 47.0, lon: 1.0 });
        core.memoSet('ZZTB', { lat: 47.31, lon: 1.13 });
        core.memoSet('ZZTC', { lat: 47.62, lon: 1.27 });
        const fetchAvant = globalThis.fetch, warnAvant = console.warn, winAvant = globalThis.window;
        console.warn = () => {};
        globalThis.fetch = async () => { throw new Error('hors ligne'); };
        globalThis.window = { ...(winAvant || {}), geomag: { field: () => ({ declination: 1.23456 }) } };
        try {
            const { computeMultiLegFlightPlan } = await import('../js/flight-planner.js');
            const plan = await computeMultiLegFlightPlan(['ZZTA', 'ZZTB', 'ZZTC'], { cruiseAltFt: 3000, tasKt: 105, fuelBurnLph: 30 });
            const somme = plan.legs.reduce((s, l) => s + l.legTimeMin, 0);
            assert.equal(plan.totalTimeMin, somme);
            assert.equal(plan.declination, 1.2);
        } finally { globalThis.fetch = fetchAvant; console.warn = warnAvant; globalThis.window = winAvant; }
    });
});

describe('Bande de la Z sécu dans un plan calculé (relief et obstacles simulés)', () => {
    const POINTS = {
        ZZUA: { lat: 48, lon: 0.5 }, ZZUB: { lat: 46.9, lon: 2.3 },
        ZZUC: { lat: 47, lon: -1 }, ZZUD: { lat: 47, lon: -0.5 },
        ZZUE: { lat: 45, lon: 0 }, ZZUF: { lat: 45, lon: 0.5 }, ZZUG: { lat: 45.3, lon: 0.5 },
        ZZUH: { lat: 44, lon: 4 }, VIRAGE: { lat: 44, lon: 4.5 }, ZZUI: { lat: 44.2, lon: 4.2 },
        ZZUJ: { lat: 48, lon: 4.015625 }, ZZUK: { lat: 46.9, lon: 5.815625 },
        ZZUL: { lat: 48, lon: 7.53125 }, ZZUM: { lat: 46.9, lon: 9.33125 },
        ZZUN: { lat: 46, lon: 10 }, ZZUO: { lat: 46, lon: 10.5 }, ZZUP: { lat: 46.3, lon: 10.5 },
        LFZA: { lat: 46.5, lon: -0.5 }, LFZB: { lat: 46.5, lon: 0 }, LFZC: { lat: 46.5, lon: 0.5 }, EGZB: { lat: 46.5, lon: 0 },
        LFZD: { lat: 45.7, lon: -0.5 }, LFZE: { lat: 45.7, lon: 0 }, LFZF: { lat: 45.7, lon: 0.5 },
        LFZG: { lat: 46, lon: 2.5 }, LFZH: { lat: 46, lon: 2.69194 }, LFZI: { lat: 46.33333, lon: 2.69194 },
        LFZJ: { lat: 49.9, lon: 3.5 }, LFZK: { lat: 50.9, lon: 3.5 },
        LFZL: { lat: 48, lon: 4.015625 }, LFZM: { lat: 46.9, lon: 5.815625 },
        ZZUQ: { lat: 43.5, lon: 1 }, ZZUS: { lat: 43.6, lon: 1.35 }, LFZN: { lat: 50.3083, lon: 4.03 },
        LFZO: { lat: 46, lon: 3.17178 },
        ZZUT: { lat: 49.53, lon: 0.09 }, MERSUD: { lat: 50, lon: -0.1 }, MERNORD: { lat: 50.5, lon: -0.25 }, ZZUU: { lat: 50.84, lon: -0.3 },
    };
    const OBSTACLE_LOIN = [1, 43, 5, 100, 900, 0, '', '', 0];
    const PARAMS = { cruiseAltFt: 6000, tasKt: 100, fuelBurnLph: 30 };
    const bloc = (nom, d) => {
        const lg = Buffer.alloc(4); lg.writeUInt32BE(d.length);
        return Buffer.concat([lg, Buffer.from(nom, 'ascii'), d, Buffer.alloc(4)]);
    };
    const tuile = (altM) => {
        const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(256, 0); ihdr.writeUInt32BE(256, 4); ihdr[8] = 8; ihdr[9] = 2;
        const pixel = Buffer.from([128 + Math.floor(altM / 256), altM % 256, 0]);
        const ligne = Buffer.concat([Buffer.alloc(1), ...Array(256).fill(pixel)]);
        return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloc('IHDR', ihdr),
            bloc('IDAT', deflateSync(Buffer.concat(Array(256).fill(ligne)))), bloc('IEND', Buffer.alloc(0))]);
    };
    let altTuileM = () => 0, altOpenMeteoM = null, baseObstacles = null, fetchAvant, warnAvant, winAvant;
    before(() => {
        for (const [c, p] of Object.entries(POINTS)) memoSet(c, p);
        _importCtrForTests([]);
        fetchAvant = globalThis.fetch; warnAvant = console.warn; winAvant = globalThis.window;
        console.warn = () => {};
        globalThis.window = { ...(winAvant || {}), geomag: { field: () => ({ declination: 1 }) } };
        globalThis.fetch = async (u) => {
            const t = String(u).match(/terrarium\/(\d+)\/(\d+)\/(\d+)/);
            if (t) {
                const altM = altTuileM(+t[1], +t[2], +t[3]);
                return altM == null ? new Response(null, { status: 404 }) : new Response(tuile(altM));
            }
            if (String(u).includes('/v1/elevation') && altOpenMeteoM) {
                const lats = new URL(u).searchParams.get('latitude').split(',');
                return new Response(JSON.stringify({ elevation: lats.map(v => altOpenMeteoM(+v)) }));
            }
            if (String(u).includes('data/obstacles.json') && baseObstacles) return new Response(JSON.stringify({ obstacles: baseObstacles }));
            throw new Error('hors ligne');
        };
    });
    after(() => { globalThis.fetch = fetchAvant; console.warn = warnAvant; globalThis.window = winAvant; _importCtrForTests(undefined); });

    test('longue route : la bande fine passe à un zoom plus faible, les points de l’ancienne bande gardent le leur', async () => {
        altTuileM = (z) => (z === 11 ? 400 : 300);
        const { zSecuBand } = await computeFlightPlan('ZZUA', 'ZZUB', PARAMS);
        const alts = zSecuBand.terrain.map(p => p.elevFt);
        assert.deepEqual([Math.min(...alts), Math.max(...alts)], [984, 1312]);
    });
    test('Z sécu : une tuile de la bande fine manque, celle de l’ancienne bande reste ; terrainOk est faux', async () => {
        altTuileM = (z, x, y) => (z === 10 ? null : x === 1054 && y === 717 ? 1000 : 400);
        const plan = await computeFlightPlan('ZZUJ', 'ZZUK', PARAMS);
        assert.equal(Math.max(...plan.zSecuBand.terrain.map(p => p.elevFt)), 3281);
        assert.equal(navLogLegs(plan)[0].zSecuFt, 4500);
        assert.equal(plan.zSecuBand.terrainOk, false);
    });
    test('Z sécu : une tuile de l’ancienne bande manque, la bande fine reste ; terrainOk est vrai', async () => {
        altTuileM = (z, x, y) => (z === 10 ? 1000 : x === 1074 && y === 717 ? null : 400);
        const plan = await computeFlightPlan('ZZUL', 'ZZUM', PARAMS);
        assert.ok(plan.zSecuBand.terrain.every(p => p.elevFt === 3281));
        assert.equal(navLogLegs(plan)[0].zSecuFt, 4500);
        assert.equal(plan.zSecuBand.terrainOk, true);
    });
    test('point tournant : le secteur extérieur au virage est lu, à la fraction du tournant', async () => {
        altTuileM = () => 0;
        const { zSecuBand } = await computeMultiLegFlightPlan(['ZZUH', 'VIRAGE', 'ZZUI'], PARAMS);
        const dehors = zSecuBand.terrain.filter(p => greatCircleDistanceNm(p.lat, p.lon, 43.985, 4.59) <= 0.18);
        assert.ok(dehors.length > 0);
        assert.ok(dehors.every(p => Math.abs(p.frac - 22 / 40) < 1e-9), `frac ${dehors[0].frac}`);
    });
    test('point tournant déplacé de 640 m, profil gardé en mémoire : le secteur extérieur au virage reste lu', async () => {
        altTuileM = () => 0;
        for (const repere of [{ lat: 43.498, lon: 1.502 }, { lat: 43.503, lon: 1.498 }]) {
            memoSet('ZZUR', repere);
            const { zSecuBand } = await computeMultiLegFlightPlan(['ZZUQ', 'ZZUR', 'ZZUS'], PARAMS);
            const dehors = zSecuBand.terrain.filter(p => greatCircleDistanceNm(p.lat, p.lon, 43.475, 1.588) <= 0.18);
            assert.deepEqual([...new Set(dehors.map(p => p.frac))], [22 / 31]);
        }
    });
    test('« aucun obstacle dans la bande » et « base d’obstacles non lue » ne se confondent pas', async () => {
        altTuileM = () => 0;
        const lu = async (base) => {
            baseObstacles = base;
            const { zSecuBand } = await computeFlightPlan('ZZUC', 'ZZUD', PARAMS);
            return [zSecuBand.obstacles, zSecuBand.obstaclesOk];
        };
        assert.deepEqual(await lu([[1, 43, 5, 100, 900, 0, '', '', 0]]), [null, true]);
        assert.deepEqual(await lu([]), [null, false]);
        assert.deepEqual(await lu(null), [null, false]);
    });
    test('FRA.5005 c) 5) : dégagement de nuit en zone montagneuse, Z sécu à 2 000 ft de marge ; 1 000 ft le jour', async () => {
        altTuileM = (z, x) => (x % 2 ? 1000 : 0);
        const vol = (isNight) => computeFlightPlan('ZZUE', 'ZZUF', { ...PARAMS, isNight, diversionIcao: 'ZZUG' });
        const nuit = await vol(true), jour = await vol(false);
        assert.deepEqual([nuit.fuel.diversion.montagne, navLogLegs(nuit).at(-1).zSecuFt], [true, 5500]);
        assert.deepEqual([jour.fuel.diversion.montagne, navLogLegs(jour).at(-1).zSecuFt], [undefined, 4500]);
    });
    test('FRA.5005 c) 5) : dégagement de nuit, tuiles en échec, le relief Open-Meteo de l’axe suffit pour la marge de 2 000 ft', async () => {
        altTuileM = () => null;
        altOpenMeteoM = (lat) => (lat > 46.15 ? 1524 : 304.8);
        const plan = await computeFlightPlan('ZZUN', 'ZZUO', { ...PARAMS, isNight: true, diversionIcao: 'ZZUP' });
        assert.deepEqual([plan.zSecuBand.terrain, plan.zSecuBand.terrainOk], [null, false]);
        assert.deepEqual([plan.fuel.diversion.montagne, navLogLegs(plan).at(-1).zSecuFt], [true, 7000]);
    });
    test('FRA.5005 c) 5) : relief illisible à 8 km, nav directe et nav à branches en ambre de nuit ; de jour, rien ne s’ajoute', async () => {
        altTuileM = () => null; altOpenMeteoM = () => 0; baseObstacles = [OBSTACLE_LOIN];
        const vols = async (isNight) => [
            await computeFlightPlan('LFZD', 'LFZE', { ...PARAMS, isNight }),
            await computeMultiLegFlightPlan(['LFZD', 'LFZE', 'LFZF'], { ...PARAMS, isNight }),
        ];
        for (const p of await vols(false))
            assert.deepEqual([p.isNight, p.nuit, p.clearance.level, 'exigeFt' in p.clearance], [false, null, 'ok', false]);
        for (const p of await vols(true))
            assert.deepEqual([p.isNight, p.nuit.illisible, p.nuit.etranger, p.clearance.level, p.clearance.exigeFt], [true, true, false, 'caution', 1500]);
    });
    test('FRA.5005 c) 5) : bande fine non lue de nuit, l’ancienne bande seule ne suffit pas : ambre', async () => {
        altTuileM = (z) => (z === 10 ? null : 400); baseObstacles = [OBSTACLE_LOIN];
        const { zSecuBand, nuit, clearance } = await computeFlightPlan('LFZL', 'LFZM', { ...PARAMS, isNight: true });
        assert.ok(zSecuBand.terrain.length > 0);
        assert.deepEqual([zSecuBand.terrainOk, nuit.illisible, nuit.etranger, clearance.level], [false, true, false, 'caution']);
        assert.ok(nuit.points.every(p => p.hautFt === null));
    });
    test('FRA.5005 c) 5) : de nuit, aucun obstacle près de la route = pas d’ambre ; base d’obstacles non lue = ambre', async () => {
        altTuileM = () => 0;
        const lu = async (base) => {
            baseObstacles = base;
            const { nuit, clearance } = await computeFlightPlan('LFZA', 'LFZC', { ...PARAMS, isNight: true });
            return [nuit.illisible, nuit.etranger, clearance.level];
        };
        assert.deepEqual(await lu([OBSTACLE_LOIN]), [false, false, 'ok']);
        assert.deepEqual(await lu(null), [true, false, 'caution']);
    });
    test('FRA.5005 c) 5) : obstacle à 3 NM d’un terrain survolé, rouge de nuit ; terrain où l’avion se pose, dans les abords', async () => {
        altTuileM = () => 0; baseObstacles = [[1, 46.55, 0, 500, 5000, 0, '', '', 0]];
        const vol = async (options) => (await computeMultiLegFlightPlan(['LFZA', 'LFZB', 'LFZC'], { ...PARAMS, ...options })).clearance;
        const survol = await vol({ isNight: true });
        assert.deepEqual([survol.level, survol.minClearanceFt, survol.exigeFt, survol.rayonKm], ['danger', 1000, 1500, 8]);
        assert.equal((await vol({ isNight: true, poses: ['LFZB'] })).level, 'ok');
        assert.equal((await vol({ isNight: true, poses: ['LFZB'], touches: ['LFZB'] })).level, 'ok');
        const jour = await vol({ isNight: false });
        assert.deepEqual([jour.level, jour.minClearanceFt], ['ok', 6000]);
    });
    test('FRA.5005 c) 5) : obstacle sous la route dans les abords du départ, rouge de nuit par le seul contrôle de l’axe', async () => {
        altTuileM = () => 0; baseObstacles = [[1, 46.5, -0.455, 500, 5000, 0, '', '', 0]];
        const nuit = { ...PARAMS, isNight: true };
        for (const { clearance: e } of [await computeFlightPlan('LFZA', 'LFZC', nuit), await computeMultiLegFlightPlan(['LFZA', 'LFZB', 'LFZC'], nuit)])
            assert.deepEqual([e.level, e.minClearanceFt, e.exigeFt, e.rayonKm], ['danger', 1000, 1500, null]);
    });
    test('FRA.5005 c) 5) [R184] : altitude à garder en descente tirée du plan, nav directe et nav à branches, au bon terrain', async () => {
        altTuileM = () => 0;
        const nuit = { ...PARAMS, tasKt: 120, isNight: true };
        const lu = ({ clearance, nuit: { consignes } }) => [clearance.level, consignes];
        baseObstacles = [[1, 46.55, 0.3, 300, 300, 0, '', '', 0]];
        assert.deepEqual(lu(await computeFlightPlan('LFZA', 'LFZC', nuit)), ['ok', [{ sens: 'descente', icao: 'LFZC', altFt: 1800 }]]);
        baseObstacles = [[1, 46.55, -0.2, 300, 300, 0, '', '', 0]];
        const branches = async (poses) => lu(await computeMultiLegFlightPlan(['LFZA', 'LFZB', 'LFZC'], { ...nuit, poses }));
        assert.deepEqual(await branches(['LFZB']), ['ok', [{ sens: 'descente', icao: 'LFZB', altFt: 1800 }]]);
        assert.deepEqual(await branches([]), ['ok', []]);
    });
    test('FRA.5005 c) 5) [R184] : QNH 995 au départ, la descente se juge sur l’altitude vraie, nav directe et nav à branches', async () => {
        altTuileM = () => 0; baseObstacles = [OBSTACLE_LOIN];
        const avant = state.lastParsed, nuit = { ...PARAMS, tasKt: 120, isNight: true };
        const lu = async () => [await computeFlightPlan('LFZA', 'LFZC', nuit), await computeMultiLegFlightPlan(['LFZA', 'LFZB', 'LFZC'], nuit)]
            .map(p => [p.clearance.level, p.nuit.consignes]);
        assert.deepEqual(await lu(), [['ok', []], ['ok', []]]);
        state.lastParsed = { isMetar: true, code: 'LFZA', raw: 'METAR LFZA 221200Z 00000KT 9999 15/10 Q0995' };
        try {
            const attendu = ['ok', [{ sens: 'descente', icao: 'LFZC', altFt: 2000 }]];
            assert.deepEqual(await lu(), [attendu, attendu]);
        } finally { state.lastParsed = avant; }
    });
    test('FRA.5005 c) 5) : branche de 8 NM suivie d’une branche plus haute, le tournant est jugé aussi à l’altitude d’arrivée', async () => {
        altTuileM = () => 0; baseObstacles = [[1, 46, 2.79391, 500, 2000, 0, '', '', 0]];
        const plan = await computeMultiLegFlightPlan(['LFZG', 'LFZH', 'LFZI'], { ...PARAMS, isNight: true, legAltitudesFt: [3000, 6000] });
        assert.deepEqual(plan.legClearances.map(e => [e.level, e.minClearanceFt]), [['danger', 1000], ['ok', 4000]]);
        assert.deepEqual([plan.clearance.level, plan.clearance.minClearanceFt], ['danger', 1000]);
    });
    test('FRA.5005 c) 5) [R183] : terrain étranger survolé ou frontière franchie, abords compris = ambre ; un point libre ne compte pas', async () => {
        altTuileM = () => 0; baseObstacles = [OBSTACLE_LOIN];
        enrichAirport('PTLIBRE', { lat: 46.5, lon: 0, name: 'Point libre', freeWp: true });
        enrichAirport('PTBELGE', { lat: 50.515, lon: 4.302, name: 'Point libre', freeWp: true });
        try {
            const juge = async (route) => {
                const { nuit, clearance } = await computeMultiLegFlightPlan(route, { ...PARAMS, isNight: true });
                return [nuit.etranger, nuit.illisible, clearance.level];
            };
            assert.deepEqual(await juge(['LFZA', 'EGZB', 'LFZC']), [true, false, 'caution']);
            assert.deepEqual(await juge(['LFZA', 'PTLIBRE', 'LFZC']), [false, false, 'ok']);
            assert.deepEqual(await juge(['LFZJ', 'LFZK']), [true, false, 'caution']);
            assert.deepEqual(await juge(['LFZN', 'PTBELGE', 'LFZN']), [true, false, 'caution']);
        } finally { forgetAirport('PTLIBRE'); forgetAirport('PTBELGE'); }
    });
    test('FRA.5005 c) 5) : frontières non lues = ambre de nuit', async () => {
        altTuileM = () => 0; baseObstacles = [OBSTACLE_LOIN];
        const frontieres = await loadFrontieres();
        _frontieresForTests(null);
        try {
            const { nuit, clearance } = await computeFlightPlan('LFZA', 'LFZC', { ...PARAMS, isNight: true });
            assert.deepEqual([nuit.etranger, nuit.illisible, clearance.level], [true, false, 'caution']);
        } finally { _frontieresForTests(frontieres); }
    });
    test('FRA.5005 c) 5) [R183] : frontière à 8 km ou moins au seul passage des 12 km = ambre ; à 8 km ou moins dans les abords seulement, rien', async () => {
        altTuileM = () => 0; baseObstacles = [OBSTACLE_LOIN];
        const frontieres = await loadFrontieres();
        const juge = async (lat, lon) => {
            _frontieresForTests({ items: [{ n: 'BELGIUM_FRANCE', pays: ['BE', 'FR'], c: [[lat, lon], [46.7, lon]] }] });
            const { nuit, clearance } = await computeFlightPlan('LFZA', 'LFZC', { ...PARAMS, isNight: true });
            return [nuit.etranger, nuit.illisible, clearance.level];
        };
        try {
            assert.deepEqual(await juge(46.5625, -0.39), [true, false, 'caution']);
            assert.deepEqual(await juge(46.55, -0.475), [false, false, 'ok']);
        } finally { _frontieresForTests(frontieres); }
    });
    const DEPART = { lat: 46.5, lon: 0.5 };
    const aEst = (p, nm) => destinationPoint(p.lat, p.lon, 90, nm);
    const auNord = (p, nm) => destinationPoint(p.lat, p.lon, 0, nm);
    const tour = (p, topFt) => [1, p.lat, p.lon, 500, topFt, 0, '', '', 0];
    const verdictNuit = ({ clearance: c }) => [c.level, c.minClearanceFt, c.exigeFt];
    const ROUGE_500 = ['danger', 500, 1500], NUIT_3000 = { ...PARAMS, cruiseAltFt: 3000, isNight: true };
    test('FRA.5005 c) 5) [R182] : terrains distants de 24 à 25,33 km, la hauteur est contrôlée au milieu ; à 23,9 km, tout est dans les abords', async () => {
        altTuileM = () => 0;
        memoSet('LFYE', DEPART);
        for (const [code, km, attendu] of [['LFYF', 23.9, ['ok', 3000, 1500]], ['LFYG', 24.1, ROUGE_500], ['LFYH', 25.3, ROUGE_500], ['LFYI', 25.4, ROUGE_500], ['LFYJ', 30, ROUGE_500]]) {
            memoSet(code, aEst(DEPART, km / 1.852));
            baseObstacles = [tour(auNord(aEst(DEPART, km / 3.704), 3 / 1.852), 2500)];
            assert.deepEqual(verdictNuit(await computeFlightPlan('LFYE', code, NUIT_3000)), attendu, `${km} km`);
            const { clearance } = await computeFlightPlan('LFYE', code, { ...NUIT_3000, isNight: false });
            assert.deepEqual([clearance.level, clearance.minClearanceFt], ['ok', 3000], `${km} km de jour`);
        }
    });
    test('FRA.5005 c) [R182] : obstacle entre la limite de la CTR et 12 km, rouge si la CTR est H24, ambre sinon ou si elle n’est pas lue ; sans CTR, dans les abords', async () => {
        altTuileM = () => 0;
        memoSet('LFYE', DEPART); memoSet('LFYF', aEst(DEPART, 40));
        baseObstacles = [tour(auNord(aEst(DEPART, 4), 3.9), 2500)];
        const ctr = (h24) => ({ nom: 'CTR ESSAI', h24, auSol: true, sud: 46.4, nord: 46.6, ouest: 0.4, est: 0.6, anneaux: [[[0.4, 46.4], [0.6, 46.4], [0.6, 46.6], [0.4, 46.6], [0.4, 46.4]]] });
        try {
            for (const [ctrs, attendu, nonLue] of [[[ctr(true)], ROUGE_500, false], [[ctr(false)], ['caution', 500, 1500], false], [null, ['caution', 500, 1500], true], [[], ['ok', 3000, 1500], false]]) {
                _importCtrForTests(ctrs);
                for (const plan of [await computeFlightPlan('LFYE', 'LFYF', NUIT_3000), await computeMultiLegFlightPlan(['LFYE', 'LFYF'], NUIT_3000)])
                    assert.deepEqual([verdictNuit(plan), plan.nuit.ctrNonLue], [attendu, nonLue]);
            }
        } finally { _importCtrForTests([]); }
    });
    test('SERA.5005 f) 2) [R16] [R68] : aller-retour, un obstacle proche des deux passages compte pour chacun, sous la route et dans la Z sécu', async () => {
        altTuileM = () => 0;
        memoSet('LFYE', DEPART); memoSet('LFYF', aEst(DEPART, 40));
        const vol = async (decalageNm) => {
            baseObstacles = [tour(auNord(aEst(DEPART, 20), decalageNm), 2600)];
            return computeMultiLegFlightPlan(['LFYE', 'LFYF', 'LFYE'], { ...PARAMS, legAltitudesFt: [5500, 3000] });
        };
        const pres = await vol(0.3), loin = await vol(4);
        assert.deepEqual(pres.legClearances.map(e => [e.level, e.minClearanceFt]), [['ok', 2900], ['danger', 400]]);
        assert.deepEqual([pres, loin].map(p => navLogLegs(p).map(l => l.zSecuFt)), [[4000, 4000], [4000, 4000]]);
        assert.deepEqual(loin.zSecuBand.obstacles.map(o => Math.round(o.frac * 100) / 100), [0.25, 0.75]);
    });
    test('FRA.5005 c) 5) [R182] : deux posés à 13,3 NM dans une nav à branches, la hauteur est contrôlée entre les deux', async () => {
        altTuileM = () => 0;
        const pose1 = aEst(DEPART, 20), pose2 = aEst(pose1, 13.3);
        for (const [code, p] of [['LFYE', DEPART], ['LFYK', pose1], ['LFYL', pose2], ['LFYM', aEst(pose2, 25)]]) memoSet(code, p);
        baseObstacles = [tour(auNord(aEst(pose1, 6.65), 3 / 1.852), 2500)];
        const { legClearances } = await computeMultiLegFlightPlan(['LFYE', 'LFYK', 'LFYL', 'LFYM'], { ...NUIT_3000, poses: ['LFYK', 'LFYL'] });
        assert.deepEqual(legClearances.map(e => [e.level, e.minClearanceFt]), [['ok', 3000], ['danger', 500], ['ok', 3000]]);
    });
    test('FRA.5005 c) 5) [R182] : terrains à 13,2 NM, l’altitude adaptée aux zones tient compte du milieu hors des abords', async () => {
        altTuileM = () => 0;
        memoSet('LFYE', DEPART); memoSet('LFYN', aEst(DEPART, 13.2));
        baseObstacles = [tour(auNord(aEst(DEPART, 6.6), 1.6), 2100)];
        const plan = await computeFlightPlan('LFYE', 'LFYN', { ...NUIT_3000, cruiseAltFt: 5500 });
        const { branches, conflits } = planZoneAltitudes({
            legs: [{ f0: 0, f1: 1, altFt: 5500 }], totalNm: 13.2, segs: [{ zone: 'LF-R 99', lo: 3400, up: 19500, fa: 0.2, fb: 0.8 }],
            solAt: solAdaptation(plan, 13.2), hauteurMiniFt: 0,
        });
        assert.deepEqual(branches[0].morceaux.map(m => m.altFt), [5500]);
        assert.deepEqual(conflits.map(c => [c.plafondFt, c.solMiniFt]), [[3200, 3600]]);
    });
    test('FRA.5005 c) [R182] : arrivée, escale posée et départ sur un point libre, sans abords ; sur un aérodrome, dans les abords', async () => {
        altTuileM = () => 0;
        const milieu = aEst(DEPART, 30), libre = (p) => ({ ...p, name: 'Point libre', freeWp: true });
        for (const [code, p] of [['LFYE', DEPART], ['LFYO', milieu], ['LFYP', aEst(milieu, 30)]]) memoSet(code, p);
        enrichAirport('PTMILIEU', libre(milieu)); enrichAirport('PTDEPART', libre(DEPART));
        try {
            for (const [dep, mil, attendu] of [['PTDEPART', 'PTMILIEU', ROUGE_500], ['LFYE', 'LFYO', ['ok', 3000, 1500]]]) {
                baseObstacles = [tour(auNord(milieu, 5 / 1.852), 2500)];
                assert.deepEqual(verdictNuit(await computeFlightPlan('LFYE', mil, NUIT_3000)), attendu, `arrivée ${mil}`);
                assert.deepEqual(verdictNuit(await computeMultiLegFlightPlan(['LFYE', mil, 'LFYP'], { ...NUIT_3000, poses: [mil] })), attendu, `escale ${mil}`);
                baseObstacles = [tour(auNord(DEPART, 5 / 1.852), 2500)];
                assert.deepEqual(verdictNuit(await computeFlightPlan(dep, 'LFYP', NUIT_3000)), attendu, `départ ${dep}`);
            }
            baseObstacles = [OBSTACLE_LOIN];
            const { nuit } = await computeFlightPlan('PTDEPART', 'PTMILIEU', NUIT_3000);
            assert.deepEqual(nuit.consignes, [{ sens: 'montee-tournant', icao: 'PTDEPART', altFt: 1500 }, { sens: 'descente-tournant', icao: 'PTMILIEU', altFt: 1500 }]);
        } finally { forgetAirport('PTMILIEU'); forgetAirport('PTDEPART'); }
    });
    const poserTerrains = (terrains) => { for (const [code, [lat, lon]] of Object.entries(terrains)) memoSet(code, { lat, lon }); };
    test('FRA.5005 c) 5) [R183] : sortie de France par la mer, au-dessus de Jersey ou de Douvres, ou limite de FIR longée en mer (Le Touquet–Cherbourg) = ambre de nuit, rien de jour ; routes intérieures inchangées', async () => {
        altTuileM = () => 0; baseObstacles = [OBSTACLE_LOIN];
        poserTerrains({ LFRT: [48.5375, -2.8567], LFRC: [49.6508, -1.4753], LFAT: [50.5147, 1.6275], LFTH: [43.0972, 6.1461], LFKJ: [41.9239, 8.8025], LFBZ: [43.4683, -1.5311], LFBD: [44.8286, -0.7153] });
        enrichAirport('PTDOUVRES', { lat: 51.13, lon: 1.25, name: 'Point libre', freeWp: true });
        enrichAirport('PTMONACO', { lat: 43.68, lon: 7.38, name: 'Point libre', freeWp: true });
        try {
            for (const [route, etranger] of [[['LFRT', 'LFRC'], true], [['LFAT', 'PTDOUVRES', 'LFAT'], true], [['LFTH', 'PTMONACO'], true], [['LFTH', 'LFKJ'], false], [['LFAT', 'LFRC'], true], [['LFBZ', 'LFBD'], false]]) {
                const { nuit, clearance } = await computeMultiLegFlightPlan(route, { ...PARAMS, isNight: true });
                assert.deepEqual([nuit.etranger, nuit.illisible, clearance.level], [etranger, false, etranger ? 'caution' : 'ok'], route.join('–'));
                assert.equal((await computeMultiLegFlightPlan(route, { ...PARAMS, isNight: false })).clearance.level, 'ok', route.join('–'));
            }
        } finally { forgetAirport('PTDOUVRES'); forgetAirport('PTMONACO'); }
    });
    test('FRA.5005 c) 5) [R183] : dégagement hors de France, ou base d\'obstacles non lue : obstacles inconnus signalés de nuit seulement', async () => {
        altTuileM = () => 0; baseObstacles = [OBSTACLE_LOIN];
        poserTerrains({ LFOB: [49.4544, 2.1128], LFAQ: [49.9715, 2.6977], EBKT: [50.8172, 3.2047], LFAC: [50.962, 1.955], LFRT: [48.5375, -2.8567], LFRC: [49.6508, -1.4753] });
        const lu = async (dep, dest, diversionIcao, isNight = true) => [
            await computeFlightPlan(dep, dest, { ...PARAMS, isNight, diversionIcao }),
            await computeMultiLegFlightPlan([dep, dest], { ...PARAMS, isNight, diversionIcao }),
        ].map(p => p.fuel.diversion.obstaclesInconnus);
        assert.deepEqual(await lu('LFOB', 'LFAQ', 'EBKT'), [true, true]);
        assert.deepEqual(await lu('LFOB', 'LFAQ', 'LFAC'), [false, false]);
        assert.deepEqual(await lu('LFOB', 'LFRT', 'LFRC'), [true, true]);
        assert.deepEqual(await lu('LFOB', 'LFAQ', 'EBKT', false), [undefined, undefined]);
        const frontieres = await loadFrontieres();
        _frontieresForTests(null);
        try { assert.deepEqual(await lu('LFOB', 'LFAQ', 'LFAC'), [true, true]); } finally { _frontieresForTests(frontieres); }
        const limites = await loadLimitesFir();
        _limitesFirForTests(null);
        try { assert.deepEqual(await lu('LFOB', 'LFAQ', 'LFAC'), [true, true]); } finally { _limitesFirForTests(limites); }
        for (const base of [[], null]) {
            baseObstacles = base;
            assert.deepEqual(await lu('LFOB', 'LFAQ', 'LFAC'), [true, true]);
            assert.deepEqual(await lu('LFOB', 'LFAQ', 'LFAC', false), [undefined, undefined]);
        }
    });
    test('FRA.5005 c) 5) [R183] : limites de FIR non lues = ambre de nuit', async () => {
        altTuileM = () => 0; baseObstacles = [OBSTACLE_LOIN];
        const limites = await loadLimitesFir();
        _limitesFirForTests(null);
        try {
            const { nuit, clearance } = await computeFlightPlan('LFZA', 'LFZC', { ...PARAMS, isNight: true });
            assert.deepEqual([nuit.etranger, nuit.illisible, clearance.level], [true, false, 'caution']);
        } finally { _limitesFirForTests(limites); }
    });
    test('FRA.5005 c) 5) : QNH 985 au départ, la hauteur se juge sur l’altitude vraie, nav directe et nav à branches, de nuit et de jour', async () => {
        altTuileM = () => 0; baseObstacles = [[1, 46.5, 0.25, 500, 4000, 0, '', '', 0]];
        const avant = state.lastParsed;
        state.lastParsed = { isMetar: true, code: 'LFZA', raw: 'METAR LFZA 221200Z 00000KT 9999 15/10 Q0985' };
        try {
            const vols = async (isNight) => [
                await computeFlightPlan('LFZA', 'LFZC', { ...PARAMS, isNight }),
                await computeMultiLegFlightPlan(['LFZA', 'LFZB', 'LFZC'], { ...PARAMS, isNight, legAltitudesFt: [5000, 6000] }),
            ];
            const nuit = await vols(true), jour = await vols(false);
            assert.deepEqual(nuit.map(p => [p.clearance.level, p.clearance.minClearanceFt]), [['danger', 1229], ['danger', 1229]]);
            assert.deepEqual(jour.map(p => [p.clearance.level, p.clearance.minClearanceFt]), [['ok', 1229], ['ok', 1229]]);
            assert.ok(nuit.every(p => p.nuit.points.every(q => q.correctionFt === -771)));
        } finally { state.lastParsed = avant; }
    });
    const margesDeJour = async (route, legAltitudesFt) => {
        altTuileM = () => 0; baseObstacles = null;
        enrichAirport('TOURNANT', { ...POINTS.LFZH, elevation: 1600 });
        try {
            const { legClearances, clearance } = await computeMultiLegFlightPlan(route, { ...PARAMS, legAltitudesFt });
            return [...legClearances, clearance].map(e => [e.minClearanceFt, e.level]);
        } finally { forgetAirport('TOURNANT'); }
    };
    test('SERA.5005 f) 2) : point tournant à 8 NM, jugé à l’altitude de la branche qui y arrive', async () => {
        assert.deepEqual(await margesDeJour(['LFZG', 'TOURNANT', 'LFZI'], [2000, 4500]), [[400, 'danger'], [2900, 'ok'], [400, 'danger']]);
    });
    test('SERA.5005 f) 2) : point tournant à 8 NM, branche suivante plus basse', async () => {
        assert.deepEqual(await margesDeJour(['LFZG', 'TOURNANT', 'LFZI'], [4500, 2000]), [[2900, 'ok'], [400, 'danger'], [400, 'danger']]);
    });
    test('SERA.5005 f) 2) : point tournant à 20 NM, branches longues : résultat inchangé', async () => {
        assert.deepEqual(await margesDeJour(['LFZI', 'TOURNANT', 'LFZO'], [2000, 4500]), [[400, 'danger'], [2900, 'ok'], [400, 'danger']]);
    });
    test('SERA.5005 f) 2) : dernière branche de 8 NM, le terrain d’arrivée est compté comme après une branche longue', async () => {
        assert.deepEqual(await margesDeJour(['LFZI', 'LFZG', 'TOURNANT'], [4500, 2000]), [[4500, 'ok'], [400, 'danger'], [400, 'danger']]);
        assert.deepEqual(await margesDeJour(['LFZG', 'LFZI', 'TOURNANT'], [4500, 2000]), [[4500, 'ok'], [400, 'danger'], [400, 'danger']]);
    });
    const margesAntenne = async ({ branchesNm: [nm1, nm2], cap2 = 0, antenneNm, alts, options = {} }) => {
        const vers = (p, cap, nm) => destinationPoint(p.lat, p.lon, cap, nm);
        const tournant = vers(POINTS.LFZG, 90, nm1);
        const antenne = antenneNm < 0 ? vers(POINTS.LFZG, 90, nm1 + antenneNm) : vers(tournant, cap2, antenneNm);
        altTuileM = () => 0; baseObstacles = [[1, antenne.lat, antenne.lon, 300, 1600, 0, '', '', 0]];
        enrichAirport('TOURNANT', { ...tournant, freeWp: true });
        enrichAirport('ARRIVEE', { ...vers(tournant, cap2, nm2), freeWp: true });
        try {
            const { legClearances, clearance } = await computeMultiLegFlightPlan(['LFZG', 'TOURNANT', 'ARRIVEE'], { ...PARAMS, ...options, legAltitudesFt: alts });
            return [...legClearances, clearance].map(e => [e.minClearanceFt, e.level]);
        } finally { forgetAirport('TOURNANT'); forgetAirport('ARRIVEE'); }
    };
    test('SERA.5005 f) 2) : antenne 0,3 NM après le tournant, seconde branche plus basse, courte ou longue première branche', async () => {
        for (const nm1 of [7.6, 19.6])
            assert.deepEqual(await margesAntenne({ branchesNm: [nm1, 20.4], antenneNm: 0.3, alts: [4500, 2000] }), [[2900, 'ok'], [400, 'danger'], [400, 'danger']]);
    });
    test('SERA.5005 f) 2) : antenne au tournant ou 0,3 NM avant, première branche plus basse', async () => {
        for (const antenneNm of [0, -0.3])
            assert.deepEqual(await margesAntenne({ branchesNm: [8.4, 19.6], antenneNm, alts: [2000, 4500] }), [[400, 'danger'], [2900, 'ok'], [400, 'danger']]);
    });
    test('SERA.5005 f) 2) [R16] : obstacle ramené au bout de sa branche, jamais au-delà malgré l’arrondi', () => {
        const est = (nm) => destinationPoint(46, 2, 90, nm);
        let depassements = 0;
        for (let a = 1; a <= 25; a++) for (let b = 1; b <= 25; b++) {
            const total = a + b + 20, fins = [a / total, (a + b) / total, 1];
            if (fins[0] + (fins[1] - fins[0]) > fins[1]) depassements++;
            const points = [0, a, a + b, total].map(nm => ({ ...est(nm), frac: nm / total }));
            const apres = est(a + b + 0.3);
            const vus = obstaclesParBranche({ points, finsBranches: fins }, [{ lat: apres.lat, lon: apres.lon, elevFt: 1600, topFt: 1600 }], 0.5);
            assert.ok(vus.some(o => o.frac >= fins[0] && o.frac <= fins[1]), `branches ${a} et ${b} NM`);
        }
        assert.ok(depassements > 0, 'aucun arrondi couvert');
    });
    test('SERA.5005 f) 2) : virage serré, antenne à 0,8 NM du tournant et à 0,4 NM de la seconde branche, jugée sur les deux', async () => {
        assert.deepEqual(await margesAntenne({ branchesNm: [7.6, 20.4], cap2: 300, antenneNm: -0.8, alts: [4500, 2000] }), [[2900, 'ok'], [400, 'danger'], [400, 'danger']]);
    });
    test('SERA.5005 f) 2) : antenne 0,7 NM avant un virage à angle droit, jugée sur la seule première branche', async () => {
        assert.deepEqual(await margesAntenne({ branchesNm: [7.6, 20.4], antenneNm: -0.7, alts: [4500, 2000] }), [[2900, 'ok'], [2000, 'ok'], [2000, 'ok']]);
    });
    test('FRA.5005 c) 5) : antenne 0,3 NM après un terrain où l’avion se pose, jugée de nuit à l’altitude de la branche qui en repart', async () => {
        assert.deepEqual(await margesAntenne({ branchesNm: [7.6, 20.4], antenneNm: 0.3, alts: [4500, 2000], options: { isNight: true, poses: ['TOURNANT'] } }),
            [[2900, 'ok'], [400, 'danger'], [400, 'danger']]);
    });
    test('SERA.5005 f) 2) : au-dessus de la mer, la hauteur se compte depuis la surface', async () => {
        altTuileM = () => -42; baseObstacles = null;
        const branche2 = async (altFt) => {
            const plan = await computeMultiLegFlightPlan(['ZZUT', 'MERSUD', 'MERNORD', 'ZZUU'], { ...PARAMS, legAltitudesFt: [1500, altFt, 1500] });
            return [plan.legClearances[1].minClearanceFt, plan.legClearances[1].level];
        };
        assert.deepEqual(await branche2(450), [450, 'danger']);
        assert.deepEqual(await branche2(900), [900, 'caution']);
    });
});

describe('Élévation des terrains : la valeur SIA d\'abord, airports.json en repli', () => {
    // LFKK (Montmeilleur) n'a pas d'élévation dans airports.json ; la SIA publie 2992 ft.
    const src = (f) => readFileSync(new URL(`../js/${f}`, import.meta.url), "utf8");
    test('flight-planner, takeoff-ui et flight-map-collect ne lisent jamais apt.elevation sans la SIA', () => {
        assert.doesNotMatch(src('flight-planner.js'), /elevFt: (from|to)Apt\?\.elevation/);
        assert.match(src('takeoff-ui.js'), /const elevationFt = getSiaAirfield\(icao\)\?\.elevFt \?\?/);
        assert.doesNotMatch(src('flight-map-collect.js'), /const elev = apt\?\.elevation;/);
    });
});
