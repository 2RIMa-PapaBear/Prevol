import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
} from '../js/flight-planner.js';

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

    test('NCO.OP.125 : forfait d\'escale — posé 15 min, touch-and-go 5 min (intégration), survol 0', () => {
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

    test('Arrêté OPS-ULM art. 4.1.4 : ULM : 15 min de jour ; la nuit reste 45 min (par prudence)', () => {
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

describe('Élévation des terrains : la valeur SIA d\'abord, airports.json en repli', () => {
    // LFKK (Montmeilleur) n'a pas d'élévation dans airports.json ; la SIA publie 2992 ft.
    const src = (f) => readFileSync(new URL(`../js/${f}`, import.meta.url), "utf8");
    test('flight-planner, takeoff-ui et flight-map-collect ne lisent jamais apt.elevation sans la SIA', () => {
        assert.doesNotMatch(src('flight-planner.js'), /elevFt: (from|to)Apt\?\.elevation/);
        assert.match(src('takeoff-ui.js'), /const elevationFt = getSiaAirfield\(icao\)\?\.elevFt \?\?/);
        assert.doesNotMatch(src('flight-map-collect.js'), /const elev = apt\?\.elevation;/);
    });
});
