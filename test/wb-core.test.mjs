import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const _store = new Map();
globalThis.localStorage = {
    getItem: (k) => (_store.has(k) ? _store.get(k) : null),
    setItem: (k, v) => _store.set(k, String(v)),
    removeItem: (k) => _store.delete(k),
};

const wb = await import('../js/wb-core.js');
const fleet = await import('../js/aircraft-fleet.js');
const AC_WB = {
    units: { mass: 'kg', arm: 'mm' },
    emptyMassKg: 628, emptyArmMm: 295, mtowKg: 1100, fuelDensity: 0.72,
    envelope: [[740, 180], [1000, 228], [1100, 245], [1100, 490], [740, 520]],
    stations: [
        { name: 'Pilote', armMm: 340, maxKg: null, fuel: false },
        { name: 'Passager 1', armMm: 340, maxKg: null, fuel: false },
        { name: 'Passager 2', armMm: 1050, maxKg: null, fuel: false },
        { name: 'Passager 3', armMm: 1050, maxKg: null, fuel: false },
        { name: 'Bagages', armMm: 1600, maxKg: 40, fuel: false },
        { name: 'Carburant', armMm: 300, maxKg: null, fuel: true },
    ],
};
const LOADS = {
    masses: { 'Pilote': 82, 'Passager 1': 70, 'Passager 2': 78, 'Passager 3': 65, 'Bagages': 15 },
    fuelL: 100, burnL: 41,
};

beforeEach(() => { _store.clear(); });

describe('wb — conversions d\'unités (facteurs exacts)', () => {
    test('bras : mm/m/ft/in aller-retours exacts', () => {
        assert.equal(wb.armToMm(10, 'in'), 254);
        assert.equal(wb.armToMm(1, 'ft'), 304.8);
        assert.equal(wb.armToMm(0.5, 'm'), 500);
        assert.equal(wb.armFromMm(wb.armToMm(37.7, 'in'), 'in'), 37.7);
        assert.equal(wb.armFromMm(wb.armToMm(1.234, 'ft'), 'ft'), 1.234);
    });
    test('masse : kg/lbs aller-retour', () => {
        assert.ok(Math.abs(wb.massToKg(100, 'lbs') - 45.359237) < 1e-6);
        assert.ok(Math.abs(wb.massFromKg(wb.massToKg(890, 'lbs'), 'lbs') - 890) < 1e-9);
        assert.equal(wb.massToKg(890, 'kg'), 890);
    });
    test('décimales de bras : m → 3 (millièmes), in → 2, ft → 1, mm → 0', () => {
        assert.equal(wb.armDecimals('m'), 3);
        assert.equal(wb.armDecimals('in'), 2);
        assert.equal(wb.armDecimals('ft'), 1);
        assert.equal(wb.armDecimals('mm'), 0);
    });
    test('étiquettes des points : nom + masse avec unité, sans CG', () => {
        const r = wb.computeWb(AC_WB, LOADS);
        const svg = wb.wbChartSvg(AC_WB, r, true, 340);
        assert.ok(svg.includes('Décollage 1010 kg'));
        assert.ok(svg.includes('Arrivée 980 kg'));
        assert.ok(svg.includes('ZFW 938 kg'));
        assert.ok(!svg.includes('· 428'));
        assert.ok(svg.includes('Bras de levier (mm)'));
    });
});

describe('wb — géométrie de l\'enveloppe', () => {
    test('pointInEnvelope : dedans / dehors / bordure masse hors plage', () => {
        assert.equal(wb.pointInEnvelope(AC_WB.envelope, 1010, 428), true);
        assert.equal(wb.pointInEnvelope(AC_WB.envelope, 1010, 200), false);
        assert.equal(wb.pointInEnvelope(AC_WB.envelope, 1010, 510), false);
        assert.equal(wb.pointInEnvelope(AC_WB.envelope, 500, 400), false);
    });
    test('armLimitsAt : limites interpolées avant/arrière', () => {
        const { fwdMm, aftMm } = wb.armLimitsAt(AC_WB.envelope, 1010);
        assert.ok(Math.abs(fwdMm - 229.7) < 0.1);
        assert.ok(Math.abs(aftMm - 497.5) < 0.1);
        const none = wb.armLimitsAt(AC_WB.envelope, 1200);
        assert.equal(none.fwdMm, null);
    });
});

describe('wb — enveloppe : ordre des sommets certifié (fiche 16)', () => {
    const ZIG = [[740, 180], [740, 520], [1000, 228], [1000, 505], [1100, 245], [1100, 490]];
    const NOTCH = [
        [700, 200], [700, 500], [1100, 500], [1100, 400],
        [900, 400], [900, 300], [1100, 300], [1100, 200],
    ];
    const NOTCH_WB = () => ({ ...AC_WB, envelope: NOTCH });

    test('envelopeSelfCrossings : 0 sur un périmètre certifié (même concave), > 0 sur le zigzag', () => {
        assert.equal(wb.envelopeSelfCrossings(AC_WB.envelope), 0);
        assert.equal(wb.envelopeSelfCrossings(NOTCH), 0);
        assert.ok(wb.envelopeSelfCrossings(ZIG) > 0);
    });
    test('la flotte conserve l\'ordre des sommets TEL QUEL (aucun réordonnancement)', () => {
        const ac = fleet.addAircraft({
            name: 'Z', groundRoll: 500, fiftyFt: 1100,
            wb: { ...AC_WB, envelope: ZIG },
        });
        assert.deepEqual(ac.wb.envelope, ZIG);
    });
    test('enveloppe concave : un point dans l\'échancrure est HORS enveloppe', () => {
        assert.equal(wb.pointInEnvelope(NOTCH, 1000, 350), false);
        assert.equal(wb.pointInEnvelope(NOTCH, 800, 350), true);
        assert.equal(wb.pointInEnvelope(NOTCH, 1000, 250), true);
        const { fwdMm, aftMm } = wb.armLimitsAt(NOTCH, 1000);
        assert.equal(fwdMm, 200);
        assert.equal(aftMm, 500);
    });
    test('enveloppe concave : verdict computeWb = danger pour un CG dans l\'échancrure', () => {
        const r = wb.computeWb(NOTCH_WB(), { masses: { 'Pilote': 82, 'Passager 1': 70 }, fuelL: 200, burnL: 0 });
        assert.equal(r.takeoff.massKg, 924);
        assert.ok(Math.abs(r.takeoff.cgMm - 303.2) < 0.1);
        assert.equal(r.points.takeoff.inside, false);
        assert.equal(r.points.zfw.inside, true);
        assert.equal(r.level, 'danger');
        const svg = wb.wbChartSvg(NOTCH_WB(), r, true, 340);
        assert.ok(svg.includes('<polygon') && !svg.includes('NaN'));
    });
});

describe('wb — calcul des points (jeu de la maquette)', () => {
    test('décollage / arrivée / ZFW : masses et CG attendus', () => {
        const r = wb.computeWb(AC_WB, LOADS);
        assert.equal(r.takeoff.massKg, 1010);
        assert.ok(Math.abs(r.takeoff.cgMm - 428.4) < 0.1);
        assert.equal(r.zfw.massKg, 938);
        assert.ok(Math.abs(r.zfw.cgMm - 438.26) < 0.1);
        assert.ok(Math.abs(r.arrival.massKg - 980.48) < 0.01);
        assert.ok(Math.abs(r.arrival.cgMm - 432.2) < 0.1);
        assert.equal(r.fuelKg, 72);
        assert.ok(Math.abs(r.burnKg - 29.52) < 0.01);
    });
    test('verdict : les 3 points dedans → ok, marges positives', () => {
        const r = wb.computeWb(AC_WB, LOADS);
        assert.equal(r.level, 'ok');
        assert.equal(r.mtowOk, true);
        for (const p of ['takeoff', 'arrival', 'zfw']) {
            assert.equal(r.points[p].inside, true, p);
            assert.ok(r.points[p].fwdMm > 0 && r.points[p].aftMm > 0, p);
        }
        assert.ok(Math.abs(r.points.takeoff.fwdMm - 198.7) < 0.1);
        assert.ok(Math.abs(r.points.takeoff.aftMm - 69.1) < 0.1);
    });
    test('hors enveloppe : bagages massifs → danger + marges négatives', () => {
        const bad = { ...LOADS, masses: { ...LOADS.masses, 'Bagages': 120 } };
        const r = wb.computeWb(AC_WB, bad);
        assert.equal(r.points.zfw.inside, false);
        assert.equal(r.level, 'danger');
        assert.ok(r.points.zfw.aftMm < 0);
    });
    test('MTOW dépassé → danger même dans l\'enveloppe', () => {
        const r = wb.computeWb(AC_WB, { masses: { 'Pilote': 82, 'Passager 1': 70, 'Bagages': 60 }, fuelL: 100, burnL: 41 });
        assert.equal(r.takeoff.massKg, 912);
        assert.equal(r.mtowOk, true);
        assert.deepEqual(r.overStations.map(s => s.name), ['Bagages'], 'bagages 60 kg > max 40 kg (audit 27/10, M1)');
        assert.equal(r.level, 'danger');
        const r2 = wb.computeWb(AC_WB, { masses: {}, fuelL: 660, burnL: 0 });
        assert.ok(r2.takeoff.massKg > 1100);
        assert.equal(r2.mtowOk, false);
        assert.equal(r2.level, 'danger');
    });
    test('essence consommée clampée au carburant embarqué', () => {
        const r = wb.computeWb(AC_WB, { masses: {}, fuelL: 50, burnL: 200 });
        assert.ok(Math.abs(r.arrival.massKg - r.zfw.massKg) < 1e-9);
        assert.ok(Math.abs(r.arrivalFuelKg) < 1e-9);
    });
    test('chargement vide : ZFW = masse à vide, CG = bras à vide', () => {
        const r = wb.computeWb(AC_WB, { masses: {}, fuelL: 0, burnL: 0 });
        assert.equal(r.zfw.massKg, 628);
        assert.equal(r.zfw.cgMm, 295);
        assert.equal(r.takeoff.massKg, 628);
    });
});

describe('wb — chargement du jour (persistance + plan)', () => {
    test('readWbLoads/writeWbLoads aller-retour, null si absent', () => {
        assert.equal(wb.readWbLoads('ac_x'), null);
        wb.writeWbLoads('ac_x', LOADS);
        assert.deepEqual(wb.readWbLoads('ac_x'), LOADS);
    });
    test('resolveLoads : essence consommée TOUJOURS du plan courant, le reste mémorisé', () => {
        // Litre supérieur depuis l'audit du 06/12/2026 : 96,4 L requis → 97 L chargés, jamais « Manque 0,4 L ».
        assert.deepEqual(wb.resolveLoads('ac_y', { fuel: { totalL: 96.4, tripFuelL: 58.3 } }),
            { masses: {}, fuelL: 97, burnL: 58.3 });
        assert.equal(wb.resolveLoads('ac_z', { fuel: { totalL: 96.4, tripFuelL: 46.3, groundL: 6.3 } }).burnL, 52.6,
            'Audit 07/11, C-14 : carburant brûlé à l’arrivée = trajet + roulage et escales');
        assert.equal(wb.resolveLoads('ac_y', null).fuelL, 0);
        wb.writeWbLoads('ac_y', { masses: { Pilote: 80 }, fuelL: 60, burnL: 20 });
        assert.deepEqual(wb.resolveLoads('ac_y', { fuel: { totalL: 96.4, tripFuelL: 58.3 } }),
            { masses: { Pilote: 80 }, fuelL: 60, burnL: 58.3 });
        assert.deepEqual(wb.resolveLoads('ac_y', null),
            { masses: { Pilote: 80 }, fuelL: 60, burnL: 20 });
    });
    test('stockage plein : échec signalé, chargement relu pendant la séance, puis enregistré une fois le stockage réparé', () => {
        const setItem = globalThis.localStorage.setItem;
        const ancien = { masses: { Pilote: 70 }, fuelL: 50, burnL: 10 };
        const nouveau = { masses: { Pilote: 95, Bagages: 30 }, fuelL: 100, burnL: 10 };
        assert.equal(wb.writeWbLoads('ac_plein', ancien), true);
        try {
            globalThis.localStorage.setItem = () => { throw new DOMException('plein', 'QuotaExceededError'); };
            assert.equal(wb.writeWbLoads('ac_plein', nouveau), false);
            assert.deepEqual(wb.readWbLoads('ac_plein'), nouveau);
            assert.deepEqual(wb.resolveLoads('ac_plein', null).masses, nouveau.masses,
                'la perf décollage et le dossier de vol relisent le chargement saisi, pas l’ancien');
        } finally {
            globalThis.localStorage.setItem = setItem;
        }
        assert.equal(wb.writeWbLoads('ac_plein', nouveau), true);
        assert.deepEqual(JSON.parse(globalThis.localStorage.getItem('ac-wb-loads-ac_plein')), nouveau);
    });
});

describe('wb — SVG du centrogramme', () => {
    const r = wb.computeWb(AC_WB, LOADS);
    test('contient enveloppe, 3 points, axes, MTOW ; pas de NaN, point vide absent', () => {
        const svg = wb.wbChartSvg(AC_WB, r, true, 340);
        assert.ok(svg.includes('<polygon'));
        assert.ok(svg.includes('MTOW'));
        assert.ok(!svg.includes('NaN') && !svg.includes('undefined'));
        assert.equal((svg.match(/<circle/g) || []).length, 3);
        assert.ok(!svg.includes('Vide'));
        assert.ok(svg.includes('Bras de levier (mm)'));
        assert.ok(svg.includes('Masse (kg)'));
    });
    test('hidePointLabels : points sans étiquettes textuelles', () => {
        const svg = wb.wbChartSvg(AC_WB, r, true, 340, { hidePointLabels: true });
        assert.equal((svg.match(/<circle/g) || []).length, 3);
        assert.ok(!svg.includes('Décollage'));
    });
    test('unités lbs/in : axes et enveloppe convertis', () => {
        const acLbs = { ...AC_WB, units: { mass: 'lbs', arm: 'in' } };
        const svg = wb.wbChartSvg(acLbs, r, true, 340, { hidePointLabels: true });
        assert.ok(svg.includes('Bras de levier (in)'));
        assert.ok(svg.includes('Masse (lbs)'));
    });
});

describe('wb — intégration flotte (sanitize du bloc)', () => {
    test('addAircraft conserve un bloc wb valide, le rejette si invalide', () => {
        const ac = fleet.addAircraft({ name: 'DR400', groundRoll: 500, fiftyFt: 1100, wb: AC_WB });
        assert.equal(ac.wb.emptyMassKg, 628);
        assert.equal(ac.wb.units.mass, 'kg');
        const bad = fleet.addAircraft({
            name: 'X', groundRoll: 500, fiftyFt: 1100,
            wb: { emptyMassKg: 600, emptyArmMm: 300, envelope: [[700, 100], [700, 500]] },
        });
        assert.equal(bad.wb, null);
    });
    test('updateAircraft partiel : wb absent → préservé, wb null → effacé', () => {
        const ac = fleet.addAircraft({ name: 'DR400', groundRoll: 500, fiftyFt: 1100, wb: AC_WB });
        const kept = fleet.updateAircraft(ac.id, { cruiseSpeedKt: 115 });
        assert.equal(kept.wb.emptyMassKg, 628);
        const cleared = fleet.updateAircraft(ac.id, { wb: null });
        assert.equal(cleared.wb, null);
    });
    test('postes : un seul poste carburant conservé, bornes appliquées', () => {
        const ac = fleet.addAircraft({
            name: 'X', groundRoll: 500, fiftyFt: 1100,
            wb: { ...AC_WB, stations: [...AC_WB.stations, { name: 'Fuel 2', armMm: 300, fuel: true }] },
        });
        assert.equal(ac.wb.stations.filter(s => s.fuel).length, 1);
        assert.equal(ac.wb.stations[4].name, 'Bagages');
        assert.equal(ac.wb.stations[4].maxKg, 40);
    });
    test('postes sans bras : conservés (armMm null), bloc valide, ignorés au calcul', () => {
        const partial = {
            ...AC_WB,
            stations: [
                { name: 'Pilote', armMm: null, fuel: false },
                { name: 'Bagages', armMm: 1600, maxKg: 40, fuel: false },
                { name: 'Carburant', armMm: null, fuel: true },
            ],
        };
        const ac = fleet.addAircraft({ name: 'X', groundRoll: 500, fiftyFt: 1100, wb: partial });
        assert.equal(ac.wb.emptyMassKg, 628);
        assert.equal(ac.wb.stations.length, 3);
        assert.equal(ac.wb.stations[0].armMm, null);
        const r = wb.computeWb(ac.wb, { masses: { 'Pilote': 82, 'Bagages': 15 }, fuelL: 100, burnL: 41 });
        assert.equal(r.rows.length, 2);
        assert.equal(r.takeoff.massKg, 628 + 15);
        assert.equal(r.fuelKg, 0);
    });

    test('aucun poste : bloc valide, chargement = masse à vide', () => {
        const ac = fleet.addAircraft({
            name: 'Y', groundRoll: 500, fiftyFt: 1100,
            wb: { emptyMassKg: 600, emptyArmMm: 300, envelope: AC_WB.envelope, stations: [] },
        });
        assert.equal(ac.wb.stations.length, 0);
        const r = wb.computeWb(ac.wb, { masses: {}, fuelL: 50, burnL: 10 });
        assert.equal(r.takeoff.massKg, 600);
        assert.equal(r.zfw.cgMm, 300);
    });

    test('max des postes standards réinjectés quand vides (Pilote/Pax 130, Bagages 40)', () => {
        const ac = fleet.addAircraft({
            name: 'W', groundRoll: 500, fiftyFt: 1100,
            wb: { ...AC_WB, stations: AC_WB.stations.map(s => ({ ...s, maxKg: null })) },
        });
        const byName = Object.fromEntries(ac.wb.stations.map(s => [s.name, s]));
        assert.equal(byName['Pilote'].maxKg, 130);
        assert.equal(byName['Passager 2'].maxKg, 130);
        assert.equal(byName['Bagages'].maxKg, 40);
        assert.equal(byName['Carburant'].maxKg, null);
    });
});

describe('pointInEnvelopeTolerant — CG sur la limite (A6, audit 27/09)', () => {
    const RECT = [[500, 400], [600, 400], [600, 500], [500, 500]];

    test('ray-casting strict : un point SUR l arête est dehors (bug documenté)', () => {
        assert.equal(wb.pointInEnvelope(RECT, 600, 450), false, '600 kg pile sur l arête max');
    });

    test('tolérant : le point sur l arête est dedans (convention POH inclusive)', () => {
        assert.equal(wb.pointInEnvelopeTolerant(RECT, 600, 450), true);
        assert.equal(wb.pointInEnvelopeTolerant(RECT, 550, 400), true, 'arête avant');
        assert.equal(wb.pointInEnvelopeTolerant(RECT, 550, 500), true, 'arrière');
        assert.equal(wb.pointInEnvelopeTolerant(RECT, 650, 450), false, '1 kg+ dehors : rejeté');
        assert.equal(wb.pointInEnvelopeTolerant(RECT, 550, 510), false, '10 mm dehors : rejeté');
    });

    test('Manuel de vol, limites incluses (A6) : computeWb : CG pile sur la limite arrière → verdict ok (pas danger)', async () => {
        const acWb = {
            units: { mass: 'kg', arm: 'mm' },
            emptyMassKg: 500, emptyArmMm: 400, mtowKg: 700, fuelDensity: 0.72,
            envelope: RECT,
            stations: [{ name: 'Pax', armMm: 700, maxKg: 130, fuel: false }],
        };
        const res = wb.computeWb(acWb, { masses: { 'Pax': 100 }, fuelL: 0, burnL: 0 });
        assert.equal(Math.round(res.takeoff.cgMm), 450);
        assert.equal(res.takeoff.massKg, 600, 'pile sur l arête de masse max');
        assert.equal(res.level, 'ok', `attendu ok, reçu ${res.level}`);
    });
});
describe('wb — étapes posées (escales intermédiaires)', () => {
    test('stopBurnsL : conso cumulée jusqu\'à chaque étape posée, arrivée exclue', () => {
        const plan = {
            legs: [
                { to: { icao: 'LFHT' }, fuel: { tripFuelL: 12.4 } },
                { to: { icao: 'LFHP' }, fuel: { tripFuelL: 8.1 } },
                { to: { icao: 'LFMH' }, fuel: { tripFuelL: 10 } },
            ],
            legPoses: [true, false, true],
        };
        assert.deepEqual(wb.stopBurnsL(plan), [{ icao: 'LFHT', burnL: 12.4 }]);
        assert.deepEqual(wb.stopBurnsL({ ...plan, legPoses: [true, true, true] }),
            [{ icao: 'LFHT', burnL: 12.4 }, { icao: 'LFHP', burnL: 20.5 }]);
        assert.deepEqual(wb.stopBurnsL(null), []);
        assert.deepEqual(wb.stopBurnsL({ legs: plan.legs }), [], 'sans legPoses : aucune étape');
    });
    test('computeWb : point d\'étape entre décollage et arrivée, sur la droite carburant', () => {
        const r = wb.computeWb(AC_WB, { ...LOADS, stops: [{ icao: 'LFHT', burnL: 20 }] });
        assert.equal(r.stops.length, 1);
        const st = r.stops[0];
        assert.equal(st.icao, 'LFHT');
        assert.ok(Math.abs(st.massKg - (r.takeoff.massKg - 20 * 0.72)) < 1e-9);
        assert.ok(st.massKg < r.takeoff.massKg && st.massKg > r.arrival.massKg);
        assert.equal(st.point.inside, true);
        assert.equal(r.level, 'ok');
    });
    test('computeWb : étape hors enveloppe → danger', () => {
        const masses = { 'Pilote': 70, 'Passager 2': 90, 'Passager 3': 90, 'Bagages': 60 };
        const r = wb.computeWb(AC_WB, { masses, fuelL: 150, burnL: 0, stops: [{ icao: 'LFHT', burnL: 150 }] });
        assert.equal(r.stops[0].massKg, r.zfw.massKg, 'conso plafonnée au carburant embarqué');
        assert.equal(r.stops[0].point.inside, false, 'CG arrière hors limite à l’étape');
        assert.equal(r.level, 'danger');
        assert.deepEqual(wb.computeWb(AC_WB, LOADS).stops, [], 'sans étape : liste vide');
    });
});

describe('wb — masse maxi au décollage (saisie bloquée au maximum)', () => {
    const env = [[405, 2704], [542.5, 2704], [600, 2748], [600, 2824], [465.3, 2824]];
    test('MTOW renseignée : elle prime', () => {
        assert.equal(wb.maxTakeoffMassKg({ mtowKg: 580, envelope: env }), 580);
    });
    test('MTOW absente : haut de l\'enveloppe', () => {
        assert.equal(wb.maxTakeoffMassKg({ mtowKg: null, envelope: env }), 600);
    });
    test('ni MTOW ni enveloppe : aucune limite', () => {
        assert.equal(wb.maxTakeoffMassKg({ mtowKg: null, envelope: [] }), null);
    });
});

describe('second réservoir à un autre bras', () => {
    const DEUX = {
        units: { mass: 'kg', arm: 'm' }, emptyMassKg: 620, emptyArmMm: 323, mtowKg: 1050, fuelDensity: 0.72,
        envelope: [[500, 205], [750, 205], [1050, 428], [1050, 564], [500, 564]],
        stations: [
            { name: 'Pilote', armMm: 410, maxKg: null, fuel: false },
            { name: 'Carburant', armMm: 1120, capacityL: 110, maxKg: null, fuel: true },
            { name: 'Réservoirs d’aile', armMm: 100, maxKg: 57.6, fuel: false, reservoir: true },
        ],
    };
    const proche = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

    test('masse et moment au décollage, sans carburant au point ZFW', () => {
        const c = wb.computeWb(DEUX, { masses: { Pilote: 160, 'Réservoirs d’aile': 57.6 }, fuelL: 100, burnL: 0 });
        proche(c.zfw.massKg, 780);
        proche(c.fuelKg, 129.6);
        proche(c.takeoff.massKg, 909.6);
        proche(c.takeoff.cgMm, (620 * 323 + 160 * 410 + 72 * 1120 + 57.6 * 100) / 909.6);
    });

    test('consommation : le principal d’abord, puis le second réservoir', () => {
        const c = wb.computeWb(DEUX, { masses: { Pilote: 160, 'Réservoirs d’aile': 57.6 }, fuelL: 50, burnL: 100 });
        proche(c.arrival.massKg, 780 + 21.6);
        proche(c.arrival.cgMm, (620 * 323 + 160 * 410 + 21.6 * 100) / 801.6);
        proche(c.arrivalFuelKg, 21.6);
    });

    test('hors enveloppe si l’autre réservoir est vidé d’abord : verdict refusé', () => {
        const etroit = { ...DEUX, envelope: [[500, 320], [1050, 320], [1050, 385], [500, 385]] };
        const loads = { masses: { Pilote: 160, 'Réservoirs d’aile': 57.6 }, fuelL: 80, burnL: 78 };
        const c = wb.computeWb(etroit, loads);
        assert.ok(c.points.takeoff.inside && c.points.arrival.inside && c.points.zfw.inside);
        assert.equal(c.ordreConsoOk, false);
        assert.equal(c.level, 'danger');
    });

    test('un seul réservoir : ordre de consommation sans effet', () => {
        assert.equal(wb.computeWb(AC_WB, LOADS).ordreConsoOk, true);
    });

    test('litres, capacité et quantité embarquée', () => {
        assert.equal(wb.kgDepuisLitres(80, DEUX), 57.6);
        assert.equal(wb.litresDepuisKg(57.6, DEUX), 80);
        assert.equal(wb.litresDepuisKg(undefined, DEUX), '');
        assert.equal(wb.capaciteAuxiliaireL(DEUX), 80);
        assert.equal(wb.carburantAuxiliaireL(DEUX, { 'Réservoirs d’aile': 28.8 }), 40);
        assert.equal(wb.carburantAuxiliaireL(AC_WB, LOADS.masses), 0);
        assert.equal(wb.carburantAuxiliaireL(null, null), 0);
    });

    test('formulaire : maximum du second réservoir en litres, aller-retour sans écart', () => {
        const d = wb.saisieDepuisWb(DEUX);
        assert.equal(d.stations[2].max, '80');
        assert.deepEqual(wb.wbDepuisSaisie(d).stations[2], { name: 'Réservoirs d’aile', fuel: false, armMm: 100, maxKg: 57.6, reservoir: true });
    });

    test('pesée absente : champs vides, centrage refusé ; bras en mm exacts', () => {
        const d = wb.saisieDepuisWb({ ...DEUX, emptyMassKg: null, emptyArmMm: null });
        assert.deepEqual([d.emptyMass, d.emptyArm], ['', '']);
        assert.equal(wb.wbDepuisSaisie(d), null);
        assert.equal(wb.armToMm(2.035, 'm'), 2035);
    });
});
