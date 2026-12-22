import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
const _store = new Map();
globalThis.localStorage = {
    getItem: (k) => (_store.has(k) ? _store.get(k) : null),
    setItem: (k, v) => _store.set(k, String(v)),
    removeItem: (k) => _store.delete(k),
};

const fleet = await import('../js/aircraft-fleet.js');
const acdb = await import('../js/aircraft-database.js');
const wbCore = await import('../js/wb-core.js');
const { computeWb } = wbCore;
const { fichesProches } = await import('../js/immat.js');

beforeEach(() => { _store.clear(); });

describe('flotte — vitesse/conso de croisière', () => {
    test('avion par défaut (DR400/120, fiche POH 12/10) : champs perf présents', () => {
        const ac = fleet.getActiveAircraft();
        assert.equal(ac.name, 'Robin DR400-120 Petit Prince');
        assert.equal(ac.type, 'DR400-120');
        assert.equal(ac.cruiseSpeedKt, 104);
        assert.equal(ac.fuelBurnLph, 25);
        assert.equal(ac.groundRoll, 935);
        assert.equal(ac.fiftyFt, 2083);
        assert.ok(ac.wb, 'centrage embarqué dès le 1er lancement');
        assert.equal(ac.wb.mtowKg, 900);
    });

    test('addAircraft enregistre la perf ; valeurs invalides → null', () => {
        const ac = fleet.addAircraft({ name: 'DR400', groundRoll: 500, fiftyFt: 1100, cruiseSpeedKt: 105, fuelBurnLph: 22 });
        assert.equal(ac.cruiseSpeedKt, 105);
        assert.equal(ac.fuelBurnLph, 22);
        const bad = fleet.addAircraft({ name: 'X', groundRoll: 500, fiftyFt: 1100, cruiseSpeedKt: 'abc', fuelBurnLph: -5 });
        assert.equal(bad.cruiseSpeedKt, null);
        assert.equal(bad.fuelBurnLph, null);
    });

    test('updateAircraft PARTIEL : préserve nom/immat/distances, met à jour la perf', () => {
        const ac = fleet.addAircraft({ name: 'DR400', registration: 'F-GKAZ', groundRoll: 500, fiftyFt: 1100, cruiseSpeedKt: 105 });
        const up = fleet.updateAircraft(ac.id, { cruiseSpeedKt: 115, fuelBurnLph: 24 });
        assert.equal(up.name, 'DR400');
        assert.equal(up.registration, 'F-GKAZ');
        assert.equal(up.groundRoll, 500);
        assert.equal(up.fiftyFt, 1100);
        assert.equal(up.cruiseSpeedKt, 115);
        assert.equal(up.fuelBurnLph, 24);
    });

    test('updateAircraft partiel : champ perf absent reste null', () => {
        const ac = fleet.addAircraft({ name: 'X', groundRoll: 500, fiftyFt: 1100 });
        const up = fleet.updateAircraft(ac.id, { cruiseSpeedKt: 95 });
        assert.equal(up.cruiseSpeedKt, 95);
        assert.equal(up.fuelBurnLph, null);
    });
    test('jeu complet du formulaire flotte : strings → nombres, vides → null', () => {
        const ac = fleet.addAircraft({
            name: 'DR400', groundRoll: '500', fiftyFt: '1100', safetyMargin: '20',
            cruiseSpeedKt: '105', fuelBurnLph: '22',
        });
        assert.equal(ac.cruiseSpeedKt, 105);
        assert.equal(ac.fuelBurnLph, 22);
        const up = fleet.updateAircraft(ac.id, {
            name: 'DR400', groundRoll: '500', fiftyFt: '1100', safetyMargin: '20',
            cruiseSpeedKt: '', fuelBurnLph: null,
        });
        assert.equal(up.cruiseSpeedKt, null);
        assert.equal(up.fuelBurnLph, null);
    });
});

describe('flotte — régression id (bug updateAircraft)', () => {
    test('updateAircraft PRÉSERVE l\'id (sélection/ édition restent possibles)', () => {
        const ac = fleet.addAircraft({ name: 'DR400', groundRoll: 500, fiftyFt: 1100 });
        const up = fleet.updateAircraft(ac.id, { cruiseSpeedKt: 115, fuelBurnLph: 24 });
        assert.equal(up.id, ac.id);
        fleet.setActiveAircraft(ac.id);
        assert.equal(fleet.getActiveAircraft().name, 'DR400');
    });

    test('getFleet RÉPARE les enregistrements sans id et restaure la sélection', () => {
        _store.set('ac-fleet', JSON.stringify([
            { name: 'Cessna 172 SP', type: 'C172', groundRoll: 830, fiftyFt: 1400, safetyMargin: 20 },
            { id: 'ac_sain', name: 'DR400', groundRoll: 500, fiftyFt: 1100, safetyMargin: 20 },
        ]));
        _store.set('ac-active-id', JSON.stringify('ac_efface'));
        const repaired = fleet.getFleet();
        assert.ok(repaired.every(a => typeof a.id === 'string' && a.id.length > 0));
        assert.equal(fleet.getActiveAircraft().name, 'Cessna 172 SP');
        assert.ok(fleet.getFleet().every(a => a.id));
    });
});

describe('flotte — stockage plein : fiche gardée en mémoire pour la séance', () => {
    const setItemNormal = globalThis.localStorage.setItem;
    const remplir = () => { globalThis.localStorage.setItem = () => { throw new DOMException('plein', 'QuotaExceededError'); }; };
    const reparer = () => {
        globalThis.localStorage.setItem = setItemNormal;
        fleet.importFleetData(fleet.exportFleetData()); // réécrit les deux clés, vide la mémoire de secours
    };

    test('nouvelle pesée non enregistrée : l’écran garde la nouvelle masse à vide et le signale', () => {
        const ac = fleet.getActiveAircraft();
        const ancienne = ac.wb.emptyMassKg;
        remplir();
        try {
            fleet.updateAircraft(ac.id, { wb: { ...ac.wb, emptyMassKg: ancienne + 99 } });
            assert.equal(fleet.getActiveAircraft().wb.emptyMassKg, ancienne + 99, 'pas de retour silencieux à l’ancienne pesée');
            assert.equal(fleet.flotteNonEnregistree(), true);
        } finally { reparer(); }
    });

    test('stockage réparé : l’écriture suivante enregistre la fiche et lève l’alerte', () => {
        const ac = fleet.getActiveAircraft();
        remplir();
        fleet.updateAircraft(ac.id, { cruiseSpeedKt: 111 });
        reparer();
        assert.equal(fleet.flotteNonEnregistree(), false);
        assert.equal(JSON.parse(_store.get('ac-fleet')).find(a => a.id === ac.id).cruiseSpeedKt, 111);
    });

    test('premier lancement avec un stockage plein : l’avion par défaut garde le même identifiant', () => {
        remplir();
        try {
            const id = fleet.getActiveAircraft().id;
            assert.equal(fleet.getActiveAircraft().id, id);
            assert.equal(fleet.getFleet().length, 1);
        } finally { reparer(); }
    });
});

describe('flotte — export / import', () => {
    const WB = { emptyMassKg: 740, emptyArmMm: 2.393, envelope: [[740, 2393], [1050, 2450], [1050, 2600], [740, 2600]], stations: [{ name: 'Pilote', armMm: 2400, maxKg: 130 }] };

    test('normalizeFleetImport : charge valide normalisée, ids et actif conservés', () => {
        const norm = fleet.normalizeFleetImport({
            app: 'metar-taf-pwa', kind: 'fleet', version: 1,
            fleet: [
                { id: 'a1', name: 'DR400-140', registration: 'f-xxxx', type: 'DR400', groundRoll: 170, fiftyFt: 335, safetyMargin: 20, cruiseSpeedKt: 110, fuelBurnLph: 30, wb: WB },
                { id: 'a2', name: 'Cessna 172', registration: '', type: 'C172' },
            ],
            activeId: 'a2',
        });
        assert.ok(norm);
        assert.equal(norm.fleet.length, 2);
        assert.equal(norm.fleet[0].id, 'a1');
        assert.equal(norm.fleet[0].registration, 'F-XXXX', 'immat majusculée');
        assert.equal(norm.fleet[0].wb.emptyMassKg, 740, 'bloc centrage conservé');
        assert.equal(norm.activeId, 'a2');
    });

    test('normalizeFleetImport : rejets (null, vide, mauvais type, plan de vol, entrée non objet, > 30)', () => {
        assert.equal(fleet.normalizeFleetImport(null), null);
        assert.equal(fleet.normalizeFleetImport({ fleet: [] }), null);
        assert.equal(fleet.normalizeFleetImport({ fleet: 'x' }), null);
        assert.equal(fleet.normalizeFleetImport({ kind: 'plan', fleet: [{ name: 'x' }] }), null);
        assert.equal(fleet.normalizeFleetImport({ fleet: [{ name: 'ok' }, 42] }), null);
        assert.equal(fleet.normalizeFleetImport({ fleet: Array.from({ length: 31 }, () => ({ name: 'x' })) }), null);
    });

    test('normalizeFleetImport : id manquant régénéré, actif inconnu → 1ᵉʳ avion, défauts comblés', () => {
        const norm = fleet.normalizeFleetImport({ fleet: [{ name: 'Sans id' }] });
        assert.ok(norm);
        assert.match(norm.fleet[0].id, /^ac_/);
        assert.equal(norm.activeId, norm.fleet[0].id);
        assert.equal(norm.fleet[0].groundRoll, 935, 'défaut DR400/120 comblé');
    });

    test('importFleetData : remplace flotte + actif (aller-retour avec exportFleetData)', () => {
        fleet.addAircraft({ name: 'DR400-140', registration: 'F-GABC', groundRoll: 170, fiftyFt: 335, wb: WB });
        const dump = fleet.exportFleetData();
        assert.equal(dump.kind, 'fleet');
        assert.equal(dump.fleet.length, 2);
        assert.ok(fleet.importFleetData(dump));
        assert.equal(fleet.getFleet().length, 2);
        assert.equal(fleet.getActiveAircraftId(), dump.activeId, 'actif préservé');
        assert.equal(fleet.importFleetData({}), false);
        assert.equal(fleet.getFleet().length, 2);
    });
});

describe('flotte — export / import d\'UN avion', () => {
    const WB = { emptyMassKg: 740, emptyArmMm: 2.393, envelope: [[740, 2393], [1050, 2450], [1050, 2600], [740, 2600]], stations: [{ name: 'Pilote', armMm: 2400, maxKg: 130 }] };

    test('exportAircraftData : conteneur flotte monoplace, centrage inclus', () => {
        const ac = fleet.addAircraft({ name: 'DR400-140', registration: 'F-GABC', groundRoll: 170, fiftyFt: 335, wb: WB });
        const dump = fleet.exportAircraftData(ac.id);
        assert.equal(dump.kind, 'fleet');
        assert.equal(dump.single, true);
        assert.equal(dump.fleet.length, 1);
        assert.equal(dump.fleet[0].wb.emptyMassKg, 740);
        assert.equal(fleet.exportAircraftData('inconnu'), null);
    });

    test('importAircraftData : remplace l\'avion en conservant id et actif', () => {
        const a = fleet.addAircraft({ name: 'Ancien', registration: 'F-OLD', groundRoll: 200, fiftyFt: 400 });
        const b = fleet.addAircraft({ name: 'Autre', registration: 'F-OTH' });
        fleet.setActiveAircraft(b.id);
        const dump = fleet.exportAircraftData(a.id);
        dump.fleet[0].name = 'DR400 neuf';
        dump.fleet[0].wb = WB;
        const res = fleet.importAircraftData(a.id, dump);
        assert.equal(res.ok, true);
        const apres = fleet.getFleet().find(x => x.id === a.id);
        assert.equal(apres.name, 'DR400 neuf');
        assert.equal(apres.wb.emptyMassKg, 740);
        assert.equal(fleet.getActiveAircraftId(), b.id, 'avion actif inchangé');
    });

    test('importAircraftData : refuse fichiers multi-avions et invalides', () => {
        const a = fleet.addAircraft({ name: 'Cible' });
        assert.equal(fleet.importAircraftData(a.id, { fleet: [{ name: 'x' }, { name: 'y' }] }).reason, 'not-single');
        assert.equal(fleet.importAircraftData(a.id, null).reason, 'not-single');
        assert.equal(fleet.importAircraftData(a.id, { fleet: [42] }).reason, 'not-single');
        assert.equal(fleet.importAircraftData('inconnu', { fleet: [{ name: 'x' }] }).reason, 'not-found');
        assert.equal(fleet.getFleet().find(x => x.id === a.id).name, 'Cible', 'cible intacte après refus');
    });

    test('aller-retour complet : export monoplace → import flotte (ajout)', () => {
        const a = fleet.addAircraft({ name: 'Transféré', registration: 'F-TRF', wb: WB });
        const dump = fleet.exportAircraftData(a.id);
        assert.ok(fleet.importFleetData(dump), 'un fichier monoplace est une flotte valide (remplace tout)');
        assert.equal(fleet.getFleet().length, 1);
        assert.equal(fleet.getFleet()[0].name, 'Transféré');
    });
});
import { VR_KT, vrForType, chronoThresholdKt } from '../js/aircraft-database.js';

test('vrForType : valeurs connues et fallback monomoteur club', () => {
    assert.equal(vrForType('C172'), 55);
    assert.equal(vrForType('DR400-180'), 55);
    assert.equal(vrForType('PA18'), 45, 'le Super Cub décolle tôt');
    assert.equal(vrForType('SR22'), 75);
    assert.equal(vrForType('INEXISTANT'), 55, 'type inconnu → 55 kt');
    assert.equal(vrForType(undefined), 55);
    const sansVr = Object.keys(VR_KT).filter(t => !Number.isFinite(VR_KT[t]));
    assert.deepEqual(sansVr, []);
});

test('chronoThresholdKt : VR − 5 kt, plancher 10 kt', () => {
    assert.equal(chronoThresholdKt(55), 50);
    assert.equal(chronoThresholdKt(45), 40);
    assert.equal(chronoThresholdKt(13), 10, 'plancher bas');
    assert.equal(chronoThresholdKt(90), 85);
});
describe('flotte — limites par avion (A3)', () => {
    test('limite traversier enregistrée si valide, null sinon (seuils génériques conservés)', () => {
        const ok = fleet.addAircraft({ name: 'WT9', groundRoll: 500, fiftyFt: 1100, xwindLimitKt: 12 });
        assert.equal(ok.xwindLimitKt, 12);
        const vide = fleet.addAircraft({ name: 'X', groundRoll: 500, fiftyFt: 1100 });
        assert.equal(vide.xwindLimitKt, null);
        const absurde = fleet.addAircraft({ name: 'Y', groundRoll: 500, fiftyFt: 1100, xwindLimitKt: 99 });
        assert.equal(absurde.xwindLimitKt, null, '> 40 kt écarté');
    });

    test('réserve perso : clamp 0–60, défaut 0', () => {
        assert.equal(fleet.addAircraft({ name: 'A', groundRoll: 1, fiftyFt: 2 }).reserveExtraMin, 0);
        assert.equal(fleet.addAircraft({ name: 'B', groundRoll: 1, fiftyFt: 2, reserveExtraMin: 15 }).reserveExtraMin, 15);
        assert.equal(fleet.addAircraft({ name: 'C', groundRoll: 1, fiftyFt: 2, reserveExtraMin: 90 }).reserveExtraMin, 60);
    });
    test('carburant inutilisable : enregistré si valide, null sinon', () => {
        assert.equal(fleet.addAircraft({ name: 'WT9', groundRoll: 500, fiftyFt: 1100, unusableFuelL: 6 }).unusableFuelL, 6);
        assert.equal(fleet.addAircraft({ name: 'X', groundRoll: 1, fiftyFt: 2 }).unusableFuelL, null);
        assert.equal(fleet.addAircraft({ name: 'Y', groundRoll: 1, fiftyFt: 2, unusableFuelL: 0 }).unusableFuelL, null);
        assert.equal(fleet.addAircraft({ name: 'Z', groundRoll: 1, fiftyFt: 2, unusableFuelL: 500 }).unusableFuelL, null);
    });
    test('migration utilisable → inutilisable : 113 utilisables sur poste 119 L → 6 inutilisables', () => {
        const wb = {
            emptyMassKg: 354, emptyArmMm: 2641,
            envelope: [[405, 2704], [600, 2748], [600, 2824], [405, 2824]],
            stations: [{ name: 'Carburant', armMm: 2580, maxKg: 119, fuel: true }],
        };
        const ac = fleet.addAircraft({ name: 'WT9 old', groundRoll: 500, fiftyFt: 1100, usableFuelL: 113, wb });
        assert.equal(ac.usableFuelL, undefined, 'champ legacy supprimé');
        assert.equal(ac.unusableFuelL, 6);
        _store.set('ac-fleet', JSON.stringify([{ id: 'old1', name: 'Legacy', groundRoll: 500, fiftyFt: 1100, usableFuelL: 113, wb }]));
        const migrated = fleet.getFleet().find(a => a.id === 'old1');
        assert.equal(migrated.unusableFuelL, 6);
        assert.equal(migrated.usableFuelL, undefined);
        assert.equal(JSON.parse(_store.get('ac-fleet')).find(a => a.id === 'old1').unusableFuelL, 6, 'réécrit dans localStorage');
    });

    test('usableFuelOf : capacité du poste − inutilisable (WT9 119 − 6 = 113) ; null sans poste carburant', () => {
        const wb = {
            emptyMassKg: 354, emptyArmMm: 2641,
            envelope: [[405, 2704], [600, 2748], [600, 2824], [405, 2824]],
            stations: [{ name: 'Carburant', armMm: 2580, maxKg: 119, fuel: true }],
        };
        assert.equal(fleet.usableFuelOf(fleet.addAircraft({ name: 'WT9 u6', groundRoll: 1, fiftyFt: 2, unusableFuelL: 6, wb })), 113);
        assert.equal(fleet.usableFuelOf(fleet.addAircraft({ name: 'WT9 u0', groundRoll: 1, fiftyFt: 2, wb })), 119, 'sans inutilisable : capacité');
        assert.equal(fleet.usableFuelOf(fleet.addAircraft({ name: 'noWb', groundRoll: 1, fiftyFt: 2 })), null);
    });

    test('références atterrissage optionnelles ; le défaut DR400/120 les porte (POH)', () => {
        const def = fleet.getActiveAircraft();
        assert.equal(def.ldgRoll, 690);
        assert.equal(def.ldgFifty, 1640);
        const sans = fleet.addAircraft({ name: 'DR400', groundRoll: 500, fiftyFt: 1100 });
        assert.equal(sans.ldgRoll, null);
        assert.equal(sans.ldgFifty, null);
    });
});
describe('base avions — B2 : famille Robin/CAP/Rallye ≥ ancres POH (plus de ÷2)', () => {
    test('tous les types visés par l\u2019audit A1 du volet 4 dépassent l\u2019ancre POH 135 CDI', () => {
        const byType = Object.fromEntries(acdb.AIRCRAFT_DB.map(a => [a.type, a]));
        for (const t of ['DR400-160',
                         'DR400-200', 'DR400-220', 'DR401', 'DR500',
                         'R2120', 'CAP10', 'MS880', 'MS883', 'MS893']) {
            const a = byType[t];
            assert.ok(a, `type ${t} présent en base`);
            assert.ok(a.groundRoll >= 787, `${t} : roulement ${a.groundRoll} ft ≥ ancre 787`);
            assert.ok(a.fiftyFt >= 1444, `${t} : 50 ft ${a.fiftyFt} ft ≥ ancre 1 444`);
        }
        assert.equal(byType['DR400-180'].groundRoll, 1034);
        assert.equal(byType['DR400-180'].fiftyFt, 2001);
    });
});
describe('base avions — Diamond DA20-A1 Katana (fiche complète POH)', () => {
    test('recherche « da20 » : la fiche A1 est trouvée et intègre tous les champs', () => {
        const res = acdb.searchAircraft('da20');
        const a1 = res.find(a => a.type === 'DA20');
        assert.ok(a1, 'DA20-A1 trouvé');
        assert.equal(a1.name, 'Diamond DA20-A1 Katana');
        assert.equal(a1.groundRoll, 1115);
        assert.equal(a1.fiftyFt, 1608);
        assert.equal(a1.ldgRoll, 790);
        assert.equal(a1.ldgFifty, 1532);
        assert.equal(a1.xwindLimitKt, 15);
        assert.equal(a1.safetyMargin, 15);
        assert.equal(a1.cruiseSpeedKt, 110);
        assert.equal(a1.fuelBurnLph, 15.6);
        assert.equal(a1.unusableFuelL, 2);
        const st = n => a1.wb.stations.find(s => s.name === n);
        assert.equal(st('Bagages').maxKg, 20);
        assert.equal(st('Carburant').capacityL, 76, 'capacité TOTALE 76 L (§2.14), utilisable = 76 − 2');
        assert.equal(acdb.VR_KT.DA20, 53, 'POH §5.3.5 : décollage à 53 KIAS');
    });

    test('bloc centrage : référence emplanture, enveloppe 250-390 mm, 4 postes, MTOW 750', () => {
        const a1 = acdb.AIRCRAFT_DB.find(a => a.type === 'DA20');
        assert.ok(a1.wb);
        assert.equal(a1.wb.emptyMassKg, 520);
        assert.equal(a1.wb.emptyArmMm, 285);
        assert.equal(a1.wb.mtowKg, 750);
        assert.equal(a1.wb.refMassKg, 750, 'distances POH mesurées à 750 kg');
        assert.equal(a1.wb.fuelDensity, 0.72);
        assert.deepEqual(a1.wb.envelope, [[560, 250], [750, 250], [750, 390], [560, 390]]);
        assert.equal(a1.wb.stations.length, 4);
        const st = n => a1.wb.stations.find(s => s.name === n);
        assert.equal(st('Pilote').armMm, 143);
        assert.equal(st('Bagages').armMm, 824);
        assert.equal(st('Carburant').armMm, 824);
        assert.ok(a1.wb.stations.some(s => s.fuel), 'poste carburant présent');
        const ac = fleet.addAircraft({ ...a1 });
        assert.equal(ac.wb.mtowKg, 750);
        assert.equal(ac.wb.stations.length, 4);
        assert.equal(ac.ldgRoll, 790);
        assert.equal(ac.wb.stations.find(s => s.name === 'Pilote').maxKg, 130);
    });
});
describe('base avions — Robin DR400-120 Petit Prince (fiche complète POH)', () => {
    test('recherche « dr400 120 » : la fiche est trouvée et intègre tous les champs', () => {
        const res = acdb.searchAircraft('dr400 120');
        const dr = res.find(a => a.type === 'DR400-120');
        assert.ok(dr, 'DR400/120 trouvé');
        assert.equal(dr.name, 'Robin DR400-120 Petit Prince');
        assert.equal(dr.groundRoll, 935);
        assert.equal(dr.fiftyFt, 2083);
        assert.equal(dr.ldgRoll, 690);
        assert.equal(dr.ldgFifty, 1640);
        assert.equal(dr.xwindLimitKt, 22);
        assert.equal(dr.safetyMargin, 15);
        assert.equal(dr.cruiseSpeedKt, 104);
        assert.equal(dr.fuelBurnLph, 25);
        assert.equal(dr.unusableFuelL, 10);
        const st = n => dr.wb.stations.find(s => s.name === n);
        assert.equal(st('Bagages').maxKg, 40);
        assert.equal(st('Carburant').capacityL, 110, 'réservoir AR unique 110 L (p.1.6)');
        assert.equal(acdb.VR_KT['DR400-120'], 51, 'POH p.4.8 : décoller vers 90-100 km/h');
    });

    test('bloc centrage : référence BA partie rectangulaire, enveloppe à rampe AV, 5 postes', () => {
        const dr = acdb.AIRCRAFT_DB.find(a => a.type === 'DR400-120');
        assert.ok(dr.wb);
        assert.equal(dr.wb.emptyMassKg, 541);
        assert.equal(dr.wb.emptyArmMm, 309);
        assert.equal(dr.wb.mtowKg, 900);
        assert.equal(dr.wb.refMassKg, 900, 'distances POH mesurées à 900 kg');
        assert.equal(dr.wb.fuelDensity, 0.72);
        assert.deepEqual(dr.wb.envelope,
            [[540, 205], [750, 205], [900, 428], [900, 564], [540, 564]]);
        assert.equal(dr.wb.stations.length, 5);
        const st = n => dr.wb.stations.find(s => s.name === n);
        assert.equal(st('Pilote').armMm, 410);
        assert.equal(st('Banquette AR').armMm, 1190);
        assert.equal(st('Banquette AR').maxKg, 135, 'MDV éd. 10 p. 2.05 : banquette 135 kg (297 lb)');
        assert.equal(st('Carburant').armMm, 1120);
        assert.ok(dr.wb.stations.some(s => s.fuel), 'poste carburant présent');
        const ac = fleet.addAircraft({ ...dr });
        assert.equal(ac.wb.mtowKg, 900);
        assert.equal(ac.wb.stations.length, 5);
        assert.equal(ac.ldgRoll, 690);
        assert.equal(ac.wb.stations.find(s => s.name === 'Pilote').maxKg, 130,
            'sièges sans max POH → garde-fou standard');
    });
});
describe('base avions — Robin DR400-140B (fiche complète POH)', () => {
    test('recherche « dr400 140 » : la fiche est trouvée et intègre tous les champs', () => {
        const res = acdb.searchAircraft('dr400 140');
        const dr = res.find(a => a.type === 'DR400-140');
        assert.ok(dr, 'DR400/140B trouvé');
        assert.equal(dr.name, 'Robin DR400-140B');
        assert.equal(dr.groundRoll, 804);
        assert.equal(dr.fiftyFt, 1428);
        assert.equal(dr.ldgRoll, 591);
        assert.equal(dr.ldgFifty, 1460);
        assert.equal(dr.xwindLimitKt, 22);
        assert.equal(dr.safetyMargin, 15);
        assert.equal(dr.cruiseSpeedKt, 116);
        assert.equal(dr.fuelBurnLph, 25);
        assert.equal(dr.unusableFuelL, 1);
        const st = n => dr.wb.stations.find(s => s.name === n);
        assert.equal(st('Bagages').maxKg, 40);
        assert.equal(st('Pilote').maxKg, null, 'p. 2.05 : 77 kg = masse de référence, pas une limite par siège');
        assert.equal(st('Sièges AR').maxKg, 154, 'p. 2.05 : banquette 154 kg au total');
        assert.equal(st('Carburant').capacityL, 110, 'réservoir principal 110 L (2.06)');
        assert.equal(acdb.VR_KT['DR400-140'], 54, '7.24 : décollage à 100 km/h (54 kt)');
    });

    test('bloc centrage : enveloppe à rampe AV jusqu\u2019à 1000 kg, 5 postes, densité POH', () => {
        const dr = acdb.AIRCRAFT_DB.find(a => a.type === 'DR400-140');
        assert.ok(dr.wb);
        assert.equal(dr.wb.emptyMassKg, 600);
        assert.equal(dr.wb.emptyArmMm, 357);
        assert.equal(dr.wb.mtowKg, 1000);
        assert.equal(dr.wb.refMassKg, 1000, 'distances POH mesurées à 1000 kg');
        assert.equal(dr.wb.fuelDensity, 0.72);
        assert.deepEqual(dr.wb.envelope,
            [[650, 205], [750, 205], [1000, 428], [1000, 564], [650, 564]]);
        assert.equal(dr.wb.stations.length, 5);
        const st = n => dr.wb.stations.find(s => s.name === n);
        assert.equal(st('Pilote').armMm, 410);
        assert.equal(st('Sièges AR').armMm, 1190);
        assert.equal(st('Carburant').armMm, 1120);
        assert.ok(dr.wb.stations.some(s => s.fuel), 'poste carburant présent');
        const ac = fleet.addAircraft({ ...dr });
        assert.equal(ac.wb.mtowKg, 1000);
        assert.equal(ac.wb.stations.length, 5);
        assert.equal(ac.ldgRoll, 591);
        assert.equal(ac.wb.stations.find(s => s.name === 'Pilote').maxKg, 130,
            'siège sans max au manuel → garde-fou standard');
        assert.equal(ac.wb.stations.find(s => s.name === 'Sièges AR').maxKg, 154);
    });
});
describe('base avions — Diamond DA20-C1 (AFM rév. 28, 800 kg)', () => {
    test('enveloppe §2.8, postes fig. 6.7, réservoir 93 L, soute + extension 20 kg au total', () => {
        const c1 = acdb.AIRCRAFT_DB.find(a => a.type === 'DA20-C1');
        assert.equal(c1.wb.mtowKg, 800);
        assert.deepEqual(c1.wb.envelope, [[550, 202], [750, 202], [800, 205], [800, 309], [750, 317], [550, 317]]);
        const st = n => c1.wb.stations.find(s => s.name === n);
        assert.equal(st('Pilote').armMm, 143);
        assert.equal(st('Extension soute').armMm, 1575);
        assert.equal(st('Carburant').capacityL, 93);
        assert.equal(c1.unusableFuelL, 2);
        const ac = fleet.addAircraft({ ...c1 });
        assert.deepEqual(ac.wb.groupMax, [{ names: ['Bagages', 'Extension soute'], maxKg: 20 }]);
        const r = computeWb(ac.wb, { masses: { Pilote: 80, Bagages: 10, 'Extension soute': 15 }, fuelL: 50 });
        assert.equal(r.level, 'danger', 'AFM fig. 6.7 : 25 kg en soute + extension > 20 kg');
        assert.ok(r.overStations.some(o => o.name === 'Bagages + Extension soute'));
    });
});
describe('base avions — Dynamic WT9 LSA (fiche complète)', () => {
    test('recherche « wt9 » : la fiche complète est trouvée et intègre tous les champs', () => {
        const res = acdb.searchAircraft('wt9');
        const wt9 = res.find(a => a.type === 'WT9-LSA');
        assert.ok(wt9, 'WT9 LSA trouvé');
        assert.equal(wt9.name, 'Dynamic WT9 LSA');
        assert.equal(wt9.groundRoll, 482);
        assert.equal(wt9.fiftyFt, 1027);
        assert.equal(wt9.ldgRoll, 404, 'POH 2021 § 5.7 : roulement 404 ft, volets 24°');
        assert.equal(wt9.ldgFifty, 1358, 'POH 2021 § 5.7 : 1 358 ft depuis 15 m, volets 24°');
        assert.equal(wt9.xwindLimitKt, 12, 'manuel de vol WT9 LSA Speed S §2.15 : 6 m/s, 12 kt');
        assert.equal(wt9.safetyMargin, 15);
        assert.equal(wt9.cruiseSpeedKt, 100);
        assert.equal(wt9.fuelBurnLph, 18);
        const st = n => wt9.wb.stations.find(s => s.name === n);
        assert.deepEqual([st('Bagages avant').maxKg, st('Bagages avant').armMm], [20, 2580], 'POH 2021 §6.5.1 : bagages avant 2 × 10 kg');
        assert.deepEqual([st('Bagages arrière').maxKg, st('Bagages arrière').armMm], [40, 3795], 'POH 2021 §6.5.1 : bagages arrière 2 × 20 kg');
        assert.equal(st('Pilote').maxKg, 120, 'POH 2021 §2.4 : 120 kg par siège');
        assert.equal(wt9.wb.minPilotKg, 55, 'POH 2021 §6.4.2 : pilote 55 kg minimum');
        assert.equal(st('Carburant').capacityL, 126, 'manuel LSA §2.13 : 2 × 63 L');
        assert.equal(wt9.unusableFuelL, 7, 'POH 2021 §2.4 : 2 × 3,5 L inutilisables → 119 L utilisables sur 126');
        assert.equal(wt9.reserveExtraMin, 5);
    });

    test('bloc centrage embarqué : masse/CG à vide, MTOW 600, enveloppe, 5 postes dont carburant', () => {
        const wt9 = acdb.AIRCRAFT_DB.find(a => a.type === 'WT9-LSA');
        assert.ok(wt9.wb);
        assert.equal(wt9.wb.emptyMassKg, 354);
        assert.equal(wt9.wb.emptyArmMm, 2641);
        assert.equal(wt9.wb.mtowKg, 600, 'MTOW LSA enregistré (verdict dépassement)');
        assert.equal(wt9.wb.fuelDensity, 0.72);
        assert.ok(wt9.wb.envelope.length >= 3, 'au moins 3 points d\'enveloppe');
        assert.equal(wt9.wb.stations.length, 5);
        assert.ok(wt9.wb.stations.some(s => s.fuel), 'poste carburant présent');
        const ac = fleet.addAircraft({ ...wt9 });
        assert.equal(ac.wb.emptyMassKg, 354);
        assert.equal(ac.wb.mtowKg, 600);
        assert.equal(ac.wb.stations.length, 5);
        assert.equal(ac.ldgRoll, 404);
    });

    test('POH 2021 : un WT9 resté sur l\'ancienne fiche passe aux nouveaux chiffres, une seule fois', async () => {
        // Module neuf : le test « stockage plein » plus haut laisse des clés en mémoire dans l'instance partagée.
        const fleet = await import('../js/aircraft-fleet.js?poh2021');
        const ancien = {
            id: 'wt9old', name: 'Dynamic WT9 LSA', type: 'WT9-LSA', groundRoll: 482, fiftyFt: 1027, unusableFuelL: 6,
            wb: {
                units: { mass: 'kg', arm: 'm' }, emptyMassKg: 354, emptyArmMm: 2641, mtowKg: 600, refMassKg: 600,
                envelope: [[405, 2704], [600, 2748], [600, 2824], [405, 2824]],
                stations: [
                    { name: 'Pilote', armMm: 3130, maxKg: 115, fuel: false },
                    { name: 'Passager 1', armMm: 3130, maxKg: 115, fuel: false },
                    { name: 'Bagages', armMm: 3795, maxKg: 40, fuel: false },
                    { name: 'Carburant', armMm: 2580, capacityL: 126, fuel: true },
                ],
            },
        };
        _store.set('ac-fleet', JSON.stringify([ancien]));
        const ac = fleet.getFleet()[0];
        assert.equal(ac.unusableFuelL, 7, 'POH 2021 §2.4 : 2 × 3,5 L');
        assert.equal(ac.wb.minPilotKg, 55);
        assert.deepEqual(ac.wb.stations.map(s => `${s.name}/${s.maxKg ?? s.capacityL}`),
            ['Pilote/120', 'Passager 1/120', 'Bagages avant/20', 'Bagages arrière/40', 'Carburant/126']);
        fleet.updateAircraft('wt9old', { unusableFuelL: 6 });
        assert.equal(fleet.getFleet()[0].unusableFuelL, 6, 'valeur remise à la main par le pilote : conservée');
    });

    test('POH 2021 § 5.7 : un WT9 resté sur les distances d’atterrissage du manuel 2013 passe à 404 / 1 358 ft, une seule fois', async () => {
        const fleet = await import('../js/aircraft-fleet.js?atterrissage2021');
        _store.delete('ac-wt9-atterrissage-poh2021');
        _store.set('ac-fleet', JSON.stringify([
            { id: 'wt9a', name: 'Dynamic WT9 LSA', type: 'WT9-LSA', groundRoll: 482, fiftyFt: 1027, ldgRoll: 246, ldgFifty: 863 },
            { id: 'wt9b', name: 'WT9', type: 'WT9-LSA', groundRoll: 482, fiftyFt: 1027, ldgRoll: 300, ldgFifty: 900 },
            { id: 'dr', name: 'DR400', type: 'DR400-120', groundRoll: 935, fiftyFt: 2083, ldgRoll: 246, ldgFifty: 863 },
        ]));
        const [a, b, dr] = fleet.getFleet();
        assert.deepEqual([a.ldgRoll, a.ldgFifty], [404, 1358]);
        assert.deepEqual([b.ldgRoll, b.ldgFifty], [300, 900], 'valeurs du pilote conservées');
        assert.deepEqual([dr.ldgRoll, dr.ldgFifty], [246, 863], 'autre type non touché');
        fleet.updateAircraft('wt9a', { ldgRoll: 246, ldgFifty: 863 });
        assert.deepEqual([fleet.getFleet()[0].ldgRoll, fleet.getFleet()[0].ldgFifty], [246, 863], 'valeurs remises à la main : conservées');
    });

    test('POH 2021 : un WT9 retouché par le pilote garde ses postes', () => {
        const wb = {
            units: { mass: 'kg', arm: 'm' }, emptyMassKg: 360, emptyArmMm: 2641, mtowKg: 600,
            envelope: [[405, 2704], [600, 2748], [600, 2824], [405, 2824]],
            stations: [
                { name: 'Pilote', armMm: 3130, maxKg: 110, fuel: false },
                { name: 'Carburant', armMm: 2580, capacityL: 126, fuel: true },
            ],
        };
        _store.set('ac-fleet', JSON.stringify([{ id: 'wt9perso', name: 'WT9', type: 'WT9-LSA', groundRoll: 482, fiftyFt: 1027, wb }]));
        assert.deepEqual(fleet.getFleet()[0].wb.stations.map(s => s.name), ['Pilote', 'Carburant']);
    });

    test('la base ne contient JAMAIS d\'immatriculation ni d\'id (données personnelles)', () => {
        for (const ac of acdb.AIRCRAFT_DB) {
            assert.equal('registration' in ac, false, `${ac.name} sans immatriculation`);
            assert.equal(ac.id, undefined, `${ac.name} sans id`);
        }
        assert.ok(!JSON.stringify(acdb.AIRCRAFT_DB).includes('F-H'), 'aucun préfixe F-H');
    });

    test('VR_KT couvre tous les types de la base (chrono GPS)', () => {
        for (const ac of acdb.AIRCRAFT_DB) {
            assert.ok(acdb.VR_KT[ac.type] != null, `VR manquante pour ${ac.type}`);
        }
        assert.equal(acdb.VR_KT['WT9-LSA'], 50, 'VR WT9 LSA (pilote)');
        assert.equal(acdb.vrForType('WT9'), 50, 'rétro-compat : flotte existante type WT9');
        assert.equal(acdb.VR_KT.BULLDOG, 60, 'régression BULLOG/BULLDOG corrigée');
    });
});
describe('flotte — drapeau ULM (fiche 7)', () => {
    test('addAircraft enregistre isULM ; faux par défaut', () => {
        const ulm = fleet.addAircraft({ name: 'WT9 Dynamic', groundRoll: 300, fiftyFt: 800, isULM: true });
        assert.equal(ulm.isULM, true);
        const plane = fleet.addAircraft({ name: 'DR400', groundRoll: 500, fiftyFt: 1100 });
        assert.equal(plane.isULM, false);
    });

    test('updateAircraft partiel préserve isULM ; isULM:false le retire', () => {
        const ac = fleet.addAircraft({ name: 'WT9', groundRoll: 300, fiftyFt: 800, isULM: true });
        const keep = fleet.updateAircraft(ac.id, { cruiseSpeedKt: 110 });
        assert.equal(keep.isULM, true, 'mise à jour d\u2019un autre champ : conservé');
        const off = fleet.updateAircraft(ac.id, { isULM: false });
        assert.equal(off.isULM, false, 'décoché explicitement');
    });

    test('import JSON : chaîne "true" acceptée (exports/imports de fichiers)', () => {
        const ac = fleet.addAircraft({ name: 'Sky Ranger', groundRoll: 200, fiftyFt: 600, isULM: 'true' });
        assert.equal(ac.isULM, true);
    });
});

describe('flotte — postes homonymes (A7, audit 27/09)', () => {
    const wbHomonymes = {
        emptyMassKg: 500, emptyArmMm: 400,
        envelope: [[500, 400], [600, 380], [600, 500], [500, 500]],
        stations: [
            { name: 'Passager', armMm: 1000, maxKg: 130 },
            { name: 'Passager', armMm: 1400, maxKg: 130 },
        ],
    };

    test('sanitize : homonymes → « Passager 2 » (clés masses uniques)', () => {
        const ac = fleet.addAircraft({ name: 'Deux', wb: wbHomonymes });
        assert.deepEqual(ac.wb.stations.map(s => s.name), ['Passager', 'Passager 2']);
    });

    test('getFleet : enregistrement déjà homonyme → dédoublonné à la lecture', () => {
        _store.set('ac-fleet', JSON.stringify([{
            id: 'ac_vieux', name: 'Vieux', groundRoll: 400, fiftyFt: 800, wb: wbHomonymes,
        }]));
        fleet.getFleet();
        const stored = JSON.parse(_store.get('ac-fleet'));
        assert.deepEqual(stored[0].wb.stations.map(s => s.name), ['Passager', 'Passager 2']);
    });

    test('computeWb : 70 kg au 1ᵉʳ « Passager » → +70 kg (et non +140)', async () => {
        const { computeWb } = await import('../js/wb-core.js');
        const ac = fleet.addAircraft({ name: 'Trois', wb: wbHomonymes });
        const res = computeWb(ac.wb, { masses: { 'Passager': 70 }, fuelL: 0, burnL: 0 });
        assert.equal(res.takeoff.massKg, 570, '500 à vide + 70 une seule fois');
    });

    test('computeWb : masses distinctes par poste suffixé → somme exacte', async () => {
        const { computeWb } = await import('../js/wb-core.js');
        const ac = fleet.addAircraft({ name: 'Quatre', wb: wbHomonymes });
        const res = computeWb(ac.wb, { masses: { 'Passager': 70, 'Passager 2': 30 }, fuelL: 0, burnL: 0 });
        assert.equal(res.takeoff.massKg, 600);
    });
});

describe('flotte — M3 (audit 23/10) : consommations décimales préservées', () => {
    test('addAircraft garde 15,6 L/h (DA20 POH §5.3.2) — parseInt tronquait à 15', () => {
        const ac = fleet.addAircraft({ name: 'DA20 test', cruiseSpeedKt: 98, fuelBurnLph: 15.6 });
        assert.equal(ac.fuelBurnLph, 15.6);
    });
    test('updateAircraft préserve aussi les décimales (+ inutilisable décimal)', () => {
        const ac = fleet.addAircraft({ name: 'Décimal', fuelBurnLph: 7.4, unusableFuelL: 1.5 });
        const up = fleet.updateAircraft(ac.id, { fuelBurnLph: 8.2 });
        assert.equal(up.fuelBurnLph, 8.2);
        assert.equal(up.unusableFuelL, 1.5);
    });
    test('valeur non numérique → null (pas de NaN, pas de régression)', () => {
        const ac = fleet.addAircraft({ name: 'Chaîne', fuelBurnLph: 'abc' });
        assert.equal(ac.fuelBurnLph, null);
    });
});

describe('flotte — avion limité au VFR de jour (audit 27/10)', () => {
    test('vfrDayOnly enregistré, faux par défaut', () => {
        assert.equal(fleet.addAircraft({ name: 'WT9', groundRoll: 500, fiftyFt: 1100, vfrDayOnly: true }).vfrDayOnly, true);
        assert.equal(fleet.addAircraft({ name: 'DR400', groundRoll: 500, fiftyFt: 1100 }).vfrDayOnly, false);
    });
    test('la fiche WT9 LSA de la base est limitée au VFR de jour (manuel LSA § 2.12)', () => {
        const wt9 = acdb.searchAircraft('wt9').find(a => a.type === 'WT9-LSA');
        assert.equal(wt9.vfrDayOnly, true);
    });
});

describe('flotte — mise à jour proposée depuis la base des avions', () => {
    const wt9 = () => structuredClone(acdb.AIRCRAFT_DB.find(a => a.type === 'WT9-LSA'));

    test('un avion créé depuis sa fiche, ou l\'avion par défaut, ne déclenche aucune proposition', () => {
        fleet.getFleet();
        for (const c of acdb.AIRCRAFT_DB.filter(c => c.wb)) fleet.addAircraft(structuredClone(c));
        assert.deepEqual(fleet.fleetDbUpdates(), []);
    });

    test('fiche différente : écarts listés ; la mise à jour garde masse à vide et réglages personnels', () => {
        const a = fleet.addAircraft({ ...wt9(), registration: 'F-HAYA' });
        const st = a.wb.stations;
        fleet.updateAircraft(a.id, {
            cruiseSpeedKt: 95, unusableFuelL: 6,
            wb: { ...a.wb, emptyMassKg: 360, emptyArmMm: 2650, stations: [st[0], st[1], { name: 'Bagages', armMm: 3795, maxKg: 40 }, st[4]] },
        });
        const m = fleet.fleetDbUpdates().find(x => x.id === a.id);
        assert.deepEqual(m.changes.map(c => c.key), ['unusableFuelL', 'wb.stations']);
        assert.equal(m.label, 'F-HAYA');
        const r = fleet.applyDbUpdate(a.id);
        assert.deepEqual([r.wb.emptyMassKg, r.wb.emptyArmMm, r.cruiseSpeedKt, r.registration], [360, 2650, 95, 'F-HAYA']);
        assert.equal(r.unusableFuelL, 7);
        assert.deepEqual(r.wb.stations.map(s => s.name), ['Pilote', 'Passager 1', 'Bagages avant', 'Bagages arrière', 'Carburant']);
        assert.equal(fleet.fleetDbUpdates().some(x => x.id === a.id), false);
    });

    test('Safety Sense 7 : vitesse d’approche saisie par le pilote, absente de la base, jamais signalée ni effacée', () => {
        const c1 = structuredClone(acdb.AIRCRAFT_DB.find(a => a.type === 'DA20-C1'));
        assert.equal(c1.approachSpeedKt, undefined, 'la base ne la renseigne pas pour le DA20-C1');
        const a = fleet.addAircraft({ ...c1, approachSpeedKt: 60, unusableFuelL: 1 });
        const m = fleet.fleetDbUpdates().find(x => x.id === a.id);
        assert.ok(m && !m.changes.some(c => c.key === 'approachSpeedKt'));
        assert.equal(fleet.applyDbUpdate(a.id).approachSpeedKt, 60);
    });

    test('Safety Sense 7 : WT9 de la flotte sans vitesse d’approche → mise à jour proposée (65 kt, POH § 4.5.9)', () => {
        const { approachSpeedKt, ...sans } = wt9();
        assert.equal(approachSpeedKt, 65);
        const a = fleet.addAircraft(sans);
        const m = fleet.fleetDbUpdates().find(x => x.id === a.id);
        assert.deepEqual(m.changes.map(c => c.key), ['approachSpeedKt']);
        assert.equal(fleet.applyDbUpdate(a.id).approachSpeedKt, 65);
    });

    test('« Garder mes fiches » : la proposition ne revient pas tant que la fiche de la base ne change pas', () => {
        const a = fleet.addAircraft({ ...wt9(), unusableFuelL: 6 });
        assert.ok(fleet.fleetDbUpdates().some(x => x.id === a.id));
        fleet.dismissDbUpdate(a.id);
        assert.equal(fleet.fleetDbUpdates().some(x => x.id === a.id), false);
        assert.equal(fleet.getFleet().find(x => x.id === a.id).unusableFuelL, 6, 'fiche du pilote inchangée');
    });

    test('avion sans type connu ou sans centrage : jamais concerné', () => {
        fleet.addAircraft({ name: 'Perso', groundRoll: 400, fiftyFt: 800 });
        fleet.addAircraft({ name: 'WT9 sans centrage', type: 'WT9-LSA', groundRoll: 400, fiftyFt: 800 });
        assert.deepEqual(fleet.fleetDbUpdates(), []);
    });
});

describe('flotte : clé de stockage abîmée ou identifiant piégé', () => {
    for (const brut of ['null', '{}', '42', '[null]', '[42,"x"]']) {
        test(`ac-fleet = ${brut} : la flotte se reconstruit sans erreur`, () => {
            _store.set('ac-fleet', brut);
            const liste = fleet.getFleet();
            assert.ok(Array.isArray(liste) && liste.length >= 1);
            assert.ok(liste.every(a => a && typeof a === 'object' && typeof a.id === 'string'));
            assert.ok(fleet.getActiveAircraft());
        });
    }

    test('import : un identifiant hors de [A-Za-z0-9_-]{1,64} est remplacé', () => {
        const piege = '"><img src=x onerror=alert(1)>';
        const norm = fleet.normalizeFleetImport({ fleet: [{ name: 'X', id: piege }], activeId: piege });
        assert.match(norm.fleet[0].id, /^[\w-]{1,64}$/);
        assert.equal(norm.activeId, norm.fleet[0].id);
    });

    test('stockage : un identifiant piégé déjà enregistré est remplacé à la lecture', () => {
        _store.set('ac-fleet', JSON.stringify([{ name: 'X', id: 'a"b<c' }]));
        assert.match(fleet.getFleet()[0].id, /^[\w-]{1,64}$/);
    });
});

test('Audit 06/12, P2-18 : les modèles sans centrage sont marqués génériques, les fiches complètes non', async () => {
    const { AIRCRAFT_DB, estModeleGenerique } = await import('../js/aircraft-database.js');
    const par = (n) => AIRCRAFT_DB.find(a => a.name === n);
    assert.equal(estModeleGenerique(par('Cessna 152')), true);
    assert.equal(estModeleGenerique(par('Dynamic WT9 LSA')), false);
    assert.equal(estModeleGenerique(null), false);
    assert.ok(AIRCRAFT_DB.filter(estModeleGenerique).length > 100);
});

describe('base avions — fiches tirées des manuels de vol', () => {
    const poh = acdb.AIRCRAFT_DB.filter(a => a.source);
    const avecPesee = (a) => {
        const bras = a.wb.envelope.map(p => p[1]);
        const d = wbCore.saisieDepuisWb(a.wb);
        d.emptyMass = String(Math.round(a.wb.mtowKg * 0.6));
        d.emptyArm = ((Math.min(...bras) + Math.max(...bras)) / 2000).toFixed(3);
        return { ...structuredClone(a), groundRoll: a.groundRoll ?? 777, fiftyFt: a.fiftyFt ?? 1777, wb: wbCore.wbDepuisSaisie(d) };
    };

    test('chaque fiche cite son manuel, son type est unique, et sa pesée reste à saisir', () => {
        assert.ok(poh.length > 90);
        for (const a of poh) {
            assert.ok(a.source.doc, `${a.type} : manuel cité`);
            assert.ok(a.name.length <= 40 && a.type.length <= 20, `${a.type} : longueur`);
            assert.equal(acdb.AIRCRAFT_DB.filter(x => x.type === a.type).length, 1, `${a.type} unique`);
            assert.equal(a.wb.emptyMassKg, null, `${a.type} : aucune masse à vide d'un autre avion`);
            assert.equal(a.wb.emptyArmMm, null, `${a.type} : aucun bras à vide d'un autre avion`);
            assert.equal(wbCore.wbDepuisSaisie(wbCore.saisieDepuisWb(a.wb)), null, `${a.type} : centrage refusé sans pesée`);
        }
    });

    test('masses, enveloppe et distances cohérentes', () => {
        for (const a of poh) {
            const haut = Math.max(...a.wb.envelope.map(p => p[0]));
            assert.ok(haut - a.wb.mtowKg >= 0 && haut - a.wb.mtowKg < 1.05, `${a.type} : enveloppe jusqu'à la MTOW`);
            assert.ok(a.wb.refMassKg == null || a.wb.refMassKg <= a.wb.mtowKg, `${a.type} : masse de référence`);
            assert.equal(wbCore.envelopeSelfCrossings(a.wb.envelope), 0, `${a.type} : enveloppe non croisée`);
            assert.equal(a.wb.stations.filter(s => s.fuel).length, 1, `${a.type} : un poste carburant`);
            for (const s of a.wb.stations) assert.ok(Number.isFinite(s.armMm), `${a.type} ${s.name} : bras`);
            if (a.groundRoll && a.fiftyFt) assert.ok(a.fiftyFt > a.groundRoll, `${a.type} : décollage`);
            if (a.ldgRoll && a.ldgFifty) assert.ok(a.ldgFifty > a.ldgRoll, `${a.type} : atterrissage`);
        }
    });

    test('créé depuis sa fiche avec une pesée, un avion ne déclenche aucune mise à jour', () => {
        for (const a of poh) {
            _store.clear();
            const ac = fleet.addAircraft(avecPesee(a));
            assert.ok(ac.wb, `${a.type} : centrage enregistré`);
            assert.deepEqual(fleet.fleetDbUpdates().filter(m => m.id === ac.id), [], a.type);
        }
    });

    test('champ non publié : la saisie du pilote n’est ni signalée ni effacée', () => {
        const ac = fleet.addAircraft({ ...avecPesee(poh.find(a => a.type === 'D112-MDV')), groundRoll: 650, fiftyFt: 1400, ldgRoll: 500, ldgFifty: 900 });
        assert.deepEqual(fleet.fleetDbUpdates().filter(m => m.id === ac.id), []);
        fleet.updateAircraft(ac.id, { xwindLimitKt: 30 });
        assert.deepEqual(fleet.fleetDbUpdates().find(m => m.id === ac.id).changes.map(c => c.key), ['xwindLimitKt']);
        const r = fleet.applyDbUpdate(ac.id);
        assert.deepEqual([r.groundRoll, r.fiftyFt, r.ldgRoll, r.ldgFifty, r.xwindLimitKt], [650, 1400, 500, 900, 15]);
    });

    test('autonomie : le second réservoir compte dans le carburant utilisable', () => {
        const ac = fleet.addAircraft(avecPesee(poh.find(a => a.type === 'DR400-160-MDV')));
        assert.equal(fleet.fuelCapacityOf(ac), 110);
        assert.equal(fleet.usableFuelOf(ac), 189);
    });

    test('la recherche donne les fiches de manuel avant les modèles génériques', () => {
        const types = acdb.searchAircraft('152').map(a => a.type);
        assert.ok(types.indexOf('F152') >= 0 && types.indexOf('F152') < types.indexOf('C152'));
    });

    test('liste du formulaire : deux groupes, chaque index désigne sa fiche', () => {
        const g = acdb.groupesFiches();
        assert.equal(g.manuel.length + g.generiques.length, acdb.AIRCRAFT_DB.length);
        for (const x of [...g.manuel, ...g.generiques]) assert.equal(acdb.AIRCRAFT_DB[x.index], x.ac);
        assert.ok(g.manuel.every(x => x.ac.wb) && g.generiques.every(x => !x.ac.wb));
    });

    test('note de source : manuel, réserve et pesée, en français et en anglais', () => {
        const a = poh.find(x => x.type === 'DR400-160-MDV');
        assert.match(acdb.texteSourceFiche(a), /Doc\. 1002519 éd\. 10 rév\. 7.*réservoir optionnel \(50 L\).*pesée/);
        assert.match(acdb.texteSourceFiche(a, false), /Doc\. 1002519 ed\. 10 rev\. 7.*Optional tank.*weighing report/);
        assert.equal(acdb.texteSourceFiche(acdb.AIRCRAFT_DB[0]), '');
        assert.equal(acdb.texteSourceFiche(null), '');
    });

    test('immatriculation : la variante du registre donne la fiche de son manuel en premier', () => {
        const premiers = (type, modele) => fichesProches({ type, modele }).map(a => a.type);
        assert.deepEqual(premiers('DR40', 'DR.400 180 Regent').slice(0, 2).sort(), ['DR400-180-ANC', 'DR400-180-MDV']);
        assert.equal(premiers('DR40', 'DR.400 180R Remorqueur')[0], 'DR400-180R');
        assert.equal(premiers('DR40', 'DR.400 120 Petit Prince')[0], 'DR400-120');
        assert.equal(premiers('P28A', 'PA-28 181 Archer II')[0], 'PA28-181-II');
        assert.equal(premiers('P28A', 'PA-28 181 Archer III')[0], 'PA28-181-III');
        assert.equal(premiers('DA40', 'Diamond Star DA40D')[0], 'DA40D');
        assert.equal(premiers('C172', 'F172M')[0], 'F172M');
        assert.equal(premiers('RALL', '')[0], 'MS880');
    });
});
