// Tests du module flotte (js/aircraft-fleet.js) sous Node, avec un stub
// localStorage. Tourne via `npm test`.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Stub localStorage (aircraft-fleet.js y persiste la flotte).
const _store = new Map();
globalThis.localStorage = {
    getItem: (k) => (_store.has(k) ? _store.get(k) : null),
    setItem: (k, v) => _store.set(k, String(v)),
    removeItem: (k) => _store.delete(k),
};

const fleet = await import('../js/aircraft-fleet.js');
const acdb = await import('../js/aircraft-database.js');

beforeEach(() => { _store.clear(); });

describe('flotte — vitesse/conso de croisière', () => {
    test('avion par défaut (DR400/120, fiche POH 12/10) : champs perf présents', () => {
        const ac = fleet.getActiveAircraft();
        assert.equal(ac.name, 'Robin DR400-120 Petit Prince');
        assert.equal(ac.type, 'DR400-120');
        assert.equal(ac.cruiseSpeedKt, 104);   // POH 75 % : 192 km/h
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

    // Régression _doSave() du modal flotte : les inputs vitesse/conso existaient
    // mais n'étaient pas lus à l'enregistrement (valeurs perdues en ajout,
    // modifications ignorées en édition).
    test('jeu complet du formulaire flotte : strings → nombres, vides → null', () => {
        // Ajout : .value des inputs (chaînes) converties par _sanitize.
        const ac = fleet.addAircraft({
            name: 'DR400', groundRoll: '500', fiftyFt: '1100', safetyMargin: '20',
            cruiseSpeedKt: '105', fuelBurnLph: '22',
        });
        assert.equal(ac.cruiseSpeedKt, 105);
        assert.equal(ac.fuelBurnLph, 22);
        // Édition : champ vidé volontairement → null (retour aux défauts).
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
        // Flotte corrompue par le bug : 1er avion sans id, actif périmé.
        _store.set('ac-fleet', JSON.stringify([
            { name: 'Cessna 172 SP', type: 'C172', groundRoll: 830, fiftyFt: 1400, safetyMargin: 20 },
            { id: 'ac_sain', name: 'DR400', groundRoll: 500, fiftyFt: 1100, safetyMargin: 20 },
        ]));
        _store.set('ac-active-id', JSON.stringify('ac_efface'));
        const repaired = fleet.getFleet();
        assert.ok(repaired.every(a => typeof a.id === 'string' && a.id.length > 0));
        // L'actif périmé retombe sur le premier réparé, pas sur le hasard.
        assert.equal(fleet.getActiveAircraft().name, 'Cessna 172 SP');
        // La réparation est persistée : un 2e accès est stable.
        assert.ok(fleet.getFleet().every(a => a.id));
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
        assert.equal(dump.fleet.length, 2);   // défaut C172 + DR400
        assert.ok(fleet.importFleetData(dump));
        assert.equal(fleet.getFleet().length, 2);
        assert.equal(fleet.getActiveAircraftId(), dump.activeId, 'actif préservé');
        // Charge invalide : refusée, flotte intacte.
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
        // Modifie la charge : nouveau nom + centrage complet.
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

// VR / seuil chrono décollage (item ⑤, 09/09) — vitesses de rotation
// représentatives de la base avions.
import { VR_KT, vrForType, chronoThresholdKt } from '../js/aircraft-database.js';

test('vrForType : valeurs connues et fallback monomoteur club', () => {
    assert.equal(vrForType('C172'), 55);
    assert.equal(vrForType('DR400-180'), 55);
    assert.equal(vrForType('PA18'), 45, 'le Super Cub décolle tôt');
    assert.equal(vrForType('SR22'), 75);
    assert.equal(vrForType('INEXISTANT'), 55, 'type inconnu → 55 kt');
    assert.equal(vrForType(undefined), 55);
    // Tous les types de la base ont une VR renseignée (pas de 55 implicite oublié)
    const sansVr = Object.keys(VR_KT).filter(t => !Number.isFinite(VR_KT[t]));
    assert.deepEqual(sansVr, []);
});

test('chronoThresholdKt : VR − 5 kt, plancher 10 kt', () => {
    assert.equal(chronoThresholdKt(55), 50);
    assert.equal(chronoThresholdKt(45), 40);
    assert.equal(chronoThresholdKt(13), 10, 'plancher bas');
    assert.equal(chronoThresholdKt(90), 85);
});

// ---- A3 : limites par avion (vent traversier, réserve perso, atterrissage) --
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

    // Carburant INUTILISABLE (L, manuel de vol — 19/09) : le plafond
    // d'emport vaut capacité du poste − inutilisable, le devis local
    // l'ajoute au total requis.
    test('carburant inutilisable : enregistré si valide, null sinon', () => {
        assert.equal(fleet.addAircraft({ name: 'WT9', groundRoll: 500, fiftyFt: 1100, unusableFuelL: 6 }).unusableFuelL, 6);
        assert.equal(fleet.addAircraft({ name: 'X', groundRoll: 1, fiftyFt: 2 }).unusableFuelL, null);
        assert.equal(fleet.addAircraft({ name: 'Y', groundRoll: 1, fiftyFt: 2, unusableFuelL: 0 }).unusableFuelL, null);
        assert.equal(fleet.addAircraft({ name: 'Z', groundRoll: 1, fiftyFt: 2, unusableFuelL: 500 }).unusableFuelL, null);
    });

    // MIGRATION (19/09) : l'ancien champ « utilisable » (113 L sur un poste
    // de 119 L) devient « inutilisable » (119 − 113 = 6 L).
    test('migration utilisable → inutilisable : 113 utilisables sur poste 119 L → 6 inutilisables', () => {
        const wb = {
            emptyMassKg: 354, emptyArmMm: 2641,
            envelope: [[405, 2704], [600, 2748], [600, 2824], [405, 2824]],
            stations: [{ name: 'Carburant', armMm: 2580, maxKg: 119, fuel: true }],
        };
        const ac = fleet.addAircraft({ name: 'WT9 old', groundRoll: 500, fiftyFt: 1100, usableFuelL: 113, wb });
        assert.equal(ac.usableFuelL, undefined, 'champ legacy supprimé');
        assert.equal(ac.unusableFuelL, 6);

        // Lecture directe du localStorage ancien format : getFleet convertit
        // et réécrit la flotte une seule fois.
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
        const def = fleet.getActiveAircraft();   // flotte neuve → DR400/120 par défaut
        assert.equal(def.ldgRoll, 690);
        assert.equal(def.ldgFifty, 1640);
        const sans = fleet.addAircraft({ name: 'DR400', groundRoll: 500, fiftyFt: 1100 });
        assert.equal(sans.ldgRoll, null);
        assert.equal(sans.ldgFifty, null);
    });
});

// ---- Base avions (js/aircraft-database.js) : B2 audit 27/09 — famille ----
// Robin/CAP/Rallye : plus de distances de décollage optimistes d'un facteur ≈2.
// Ancres : POH DR400/135 CDI (787/1 444 ft, 980 kg SL/ISA sans vent) et
// AOPA 1994 DR400/180 (1 034/2 001 ft, 1 100 kg). CAP 10/Rallye/ATL :
// plancher conservateur = ancre 135 CDI en attendant les POH.
describe('base avions — B2 : famille Robin/CAP/Rallye ≥ ancres POH (plus de ÷2)', () => {
    test('tous les types visés par l\u2019audit A1 du volet 4 dépassent l\u2019ancre POH 135 CDI', () => {
        const byType = Object.fromEntries(acdb.AIRCRAFT_DB.map(a => [a.type, a]));
        // 12/10 : DR400-120 et DR400-140B retirés de la liste — ils ont
        // désormais LEUR POH (fiches complètes ci-dessous), le plancher
        // d'ancre ne s'applique plus (le 140B POH donne 1 428 ft au 50 ft,
        // 16 ft sous l'ancre 1 444 — valeurs imprimées du manuel).
        for (const t of ['DR400-160',
                         'DR400-200', 'DR400-220', 'DR401', 'DR500',
                         'R2120', 'CAP10', 'MS880', 'MS883', 'MS893']) {
            const a = byType[t];
            assert.ok(a, `type ${t} présent en base`);
            assert.ok(a.groundRoll >= 787, `${t} : roulement ${a.groundRoll} ft ≥ ancre 787`);
            assert.ok(a.fiftyFt >= 1444, `${t} : 50 ft ${a.fiftyFt} ft ≥ ancre 1 444`);
        }
        // L'ancre sourcée AOPA, telle quelle :
        assert.equal(byType['DR400-180'].groundRoll, 1034);
        assert.equal(byType['DR400-180'].fiftyFt, 2001);
    });
});

// ---- Base avions (js/aircraft-database.js) : fiche complète DA20-A1 ----
// Intégrée le 12/10 depuis le Manuel de Vol DA20-A1-100 du pilote (doc
// DA202-100-VLA-F, éd. 20/12/2000, rév. 2003/2004, trad. Aérosport) :
// Rotax 912 S3 100 cv, JAR-VLA, MTOW 750 kg. Remplace la ligne générique
// 560/1 080 ft (roulement optimiste d'un facteur ≈2, cf. famille Robin).
describe('base avions — Diamond DA20-A1 Katana (fiche complète POH)', () => {
    test('recherche « da20 » : la fiche A1 est trouvée et intègre tous les champs', () => {
        const res = acdb.searchAircraft('da20');
        const a1 = res.find(a => a.type === 'DA20');
        assert.ok(a1, 'DA20-A1 trouvé');
        assert.equal(a1.name, 'Diamond DA20-A1 Katana');
        // §5.3.5 décollage (fig. 5.5 SCAN, lecture 750 kg SL/ISA sans vent
        // ≈ 340 m / 490 m, recoupée par l'exemple POH 312/434 m à 725 kg
        // 3 000 ft 10 kt de face + specs publiées 341 m) :
        assert.equal(a1.groundRoll, 1115);
        assert.equal(a1.fiftyFt, 1608);
        // §5.3.11 atterrissage (TABLEAU fig. 5.11 : 241 m / 467 m à 750 kg
        // SL/ISA, approche 57 kt, volets LDG) :
        assert.equal(a1.ldgRoll, 790);
        assert.equal(a1.ldgFifty, 1532);
        assert.equal(a1.xwindLimitKt, 15);      // §2.16 traversier démontré
        assert.equal(a1.safetyMargin, 15);
        assert.equal(a1.cruiseSpeedKt, 110);    // 65 % SL ≈ 117 kt TAS (fig. 5.8), marge planning
        assert.equal(a1.fuelBurnLph, 15.6);     // §5.3.2 : 65 % SL = 15,6 L/h
        assert.equal(a1.unusableFuelL, 2);      // §2.14 : 76 L dont 74 utilisables
        const st = n => a1.wb.stations.find(s => s.name === n);
        assert.equal(st('Bagages').maxKg, 20);  // §2.7 avec filet
        // m13 (audit 23/10) : le poste porte la capacité TOTALE 76 L —
        // l'utilisable (74) vient de usableFuelOf (capacité − inutilisable),
        // convention des 3 autres fiches POH (110−10, 110−1, 119−6).
        assert.equal(st('Carburant').maxKg, 76, 'capacité TOTALE 76 L (§2.14), utilisable = 76 − 2');
        assert.equal(acdb.VR_KT.DA20, 53, 'POH §5.3.5 : décollage à 53 KIAS');
    });

    test('bloc centrage : référence emplanture, enveloppe 250-390 mm, 4 postes, MTOW 750', () => {
        const a1 = acdb.AIRCRAFT_DB.find(a => a.type === 'DA20');
        assert.ok(a1.wb);
        assert.equal(a1.wb.emptyMassKg, 520);   // EXEMPLE §6.4 — pesée à faire
        assert.equal(a1.wb.emptyArmMm, 285);
        assert.equal(a1.wb.mtowKg, 750);
        assert.equal(a1.wb.refMassKg, 750, 'distances POH mesurées à 750 kg');
        assert.equal(a1.wb.fuelDensity, 0.72);
        assert.deepEqual(a1.wb.envelope, [[560, 250], [750, 250], [750, 390], [560, 390]]);
        assert.equal(a1.wb.stations.length, 4);
        const st = n => a1.wb.stations.find(s => s.name === n);
        assert.equal(st('Pilote').armMm, 143);      // §6.4 : pilote+passager +143 mm
        assert.equal(st('Bagages').armMm, 824);
        assert.equal(st('Carburant').armMm, 824);
        assert.ok(a1.wb.stations.some(s => s.fuel), 'poste carburant présent');
        // La fiche doit passer telle quelle le sanitize flotte (ajout réel).
        const ac = fleet.addAircraft({ ...a1 });
        assert.equal(ac.wb.mtowKg, 750);
        assert.equal(ac.wb.stations.length, 4);
        assert.equal(ac.ldgRoll, 790);
        // Sanitize : sièges sans max POH → garde-fou standard 130 kg
        assert.equal(ac.wb.stations.find(s => s.name === 'Pilote').maxKg, 130);
    });
});

// ---- Base avions (js/aircraft-database.js) : fiche complète DR400/120 ----
// Intégrée le 12/10 depuis le Manuel de Vol DR 400/120 « Petit Prince » du
// pilote (compilé Ed.1 1975 → Ed.6 Sept.80 Rev.8 Fév.89, SCAN : OCR +
// relecture des planches). Lycoming O-235-L2A 118 cv, MTOW 900 kg, hélice
// Sensenich (limitation acoustique Ed.5 1980). Remplace l'ancre 135 CDI —
// reste AU-DESSUS (Petit Prince réputé long à décoller).
describe('base avions — Robin DR400-120 Petit Prince (fiche complète POH)', () => {
    test('recherche « dr400 120 » : la fiche est trouvée et intègre tous les champs', () => {
        const res = acdb.searchAircraft('dr400 120');
        const dr = res.find(a => a.type === 'DR400-120');
        assert.ok(dr, 'DR400/120 trouvé');
        assert.equal(dr.name, 'Robin DR400-120 Petit Prince');
        // Supplément hélice p.7.10, 900 kg SL/Std vent nul volets 1er cran :
        // roulement 285 m = 935 ft, 15 m 635 m = 2 083 ft (béton) ;
        // recoupé par le tableau McCauley Ed.1 (375/800 m, encore plus long).
        assert.equal(dr.groundRoll, 935);
        assert.equal(dr.fiftyFt, 2083);
        // p.7.14 atterrissage 900 kg SL/Std volets 2e cran : 210 m = 690 ft
        // roulement, 500 m = 1 640 ft sur 15 m (béton).
        assert.equal(dr.ldgRoll, 690);
        assert.equal(dr.ldgFifty, 1640);
        assert.equal(dr.xwindLimitKt, 22);      // p.5.1 : 40 km/h démontré
        assert.equal(dr.safetyMargin, 15);
        assert.equal(dr.cruiseSpeedKt, 104);    // p.7.12 : 192 km/h ~75 %
        assert.equal(dr.fuelBurnLph, 25);       // p.7.12 : 25 L/h à 75 %
        assert.equal(dr.unusableFuelL, 10);     // p.1.6 : 10 derniers L = vol horizontal seulement
        const st = n => dr.wb.stations.find(s => s.name === n);
        assert.equal(st('Bagages').maxKg, 40);  // plaque « Soute à bagages 40 kg »
        assert.equal(st('Carburant').maxKg, 110, 'réservoir AR unique 110 L (p.1.6)');
        assert.equal(acdb.VR_KT['DR400-120'], 51, 'POH p.4.8 : décoller vers 90-100 km/h');
    });

    test('bloc centrage : référence BA partie rectangulaire, enveloppe à rampe AV, 5 postes', () => {
        const dr = acdb.AIRCRAFT_DB.find(a => a.type === 'DR400-120');
        assert.ok(dr.wb);
        assert.equal(dr.wb.emptyMassKg, 541);   // EXEMPLE p.4.1bis — pesée à faire
        assert.equal(dr.wb.emptyArmMm, 309);
        assert.equal(dr.wb.mtowKg, 900);
        assert.equal(dr.wb.refMassKg, 900, 'distances POH mesurées à 900 kg');
        assert.equal(dr.wb.fuelDensity, 0.72);
        // p.2.2 + graphique : AV 205 mm jusqu'à 750 kg puis rampe à 428 mm
        // à 900 kg ; AR 564 mm toutes masses ; de 540 à 900 kg.
        assert.deepEqual(dr.wb.envelope,
            [[540, 205], [750, 205], [900, 428], [900, 564], [540, 564]]);
        assert.equal(dr.wb.stations.length, 5);
        const st = n => dr.wb.stations.find(s => s.name === n);
        assert.equal(st('Pilote').armMm, 410);       // p.4.1 : passagers AV
        assert.equal(st('Banquette AR').armMm, 1190);
        assert.equal(st('Carburant').armMm, 1120);   // essence AR
        assert.ok(dr.wb.stations.some(s => s.fuel), 'poste carburant présent');
        // La fiche doit passer telle quelle le sanitize flotte (ajout réel).
        const ac = fleet.addAircraft({ ...dr });
        assert.equal(ac.wb.mtowKg, 900);
        assert.equal(ac.wb.stations.length, 5);
        assert.equal(ac.ldgRoll, 690);
        assert.equal(ac.wb.stations.find(s => s.name === 'Pilote').maxKg, 130,
            'sièges sans max POH → garde-fou standard');
    });
});

// ---- Base avions (js/aircraft-database.js) : fiche complète DR400/140B ----
// Intégrée le 12/10 depuis le Manuel de Vol DR400/140B du pilote (C.E.A.P.R.,
// Éd.6 1992 rév.6 nov. 2010, SCAN : OCR + relecture image). Lycoming O-320-D2A
// 140 cv, MTOW 1000 kg (cat. N). Remplace l'ancre 135 CDI.
describe('base avions — Robin DR400-140B (fiche complète POH)', () => {
    test('recherche « dr400 140 » : la fiche est trouvée et intègre tous les champs', () => {
        const res = acdb.searchAircraft('dr400 140');
        const dr = res.find(a => a.type === 'DR400-140');
        assert.ok(dr, 'DR400/140B trouvé');
        assert.equal(dr.name, 'Robin DR400-140B');
        // Supplément 7.24 TABLEAU (ft imprimés) : 1000 kg SL/Std vent nul
        // volets 1er cran — roulement 245 m = 804 ft, 15 m 435 m = 1 428 ft.
        assert.equal(dr.groundRoll, 804);
        assert.equal(dr.fiftyFt, 1428);
        // Charte 5.07 (calibrée sur l'exemple imprimé 950 kg = 170/425 m) :
        // 1000 kg SL/vent nul ≈ 180 m = 591 ft / ≈ 445 m = 1 460 ft.
        assert.equal(dr.ldgRoll, 591);
        assert.equal(dr.ldgFifty, 1460);
        assert.equal(dr.xwindLimitKt, 22);      // p.4.x : 40 km/h démontré
        assert.equal(dr.safetyMargin, 15);
        assert.equal(dr.cruiseSpeedKt, 116);   // 7.26 : 216 km/h à 2 400 tr/min
        assert.equal(dr.fuelBurnLph, 25);      // 7.26 : mixture optimale 25 L/h
        assert.equal(dr.unusableFuelL, 1);     // 2.06 : 110 L dont 109 consommables
        const st = n => dr.wb.stations.find(s => s.name === n);
        assert.equal(st('Bagages').maxKg, 40);        // 2.07
        assert.equal(st('Pilote').maxKg, 77);         // 2.05 : sièges 2×77 kg
        assert.equal(st('Carburant').maxKg, 110, 'réservoir principal 110 L (2.06)');
        assert.equal(acdb.VR_KT['DR400-140'], 54, '7.24 : décollage à 100 km/h (54 kt)');
    });

    test('bloc centrage : enveloppe à rampe AV jusqu\u2019à 1000 kg, 5 postes, densité POH', () => {
        const dr = acdb.AIRCRAFT_DB.find(a => a.type === 'DR400-140');
        assert.ok(dr.wb);
        assert.equal(dr.wb.emptyMassKg, 600);   // EXEMPLE 6.5/6.7 — pesée à faire
        assert.equal(dr.wb.emptyArmMm, 357);
        assert.equal(dr.wb.mtowKg, 1000);
        assert.equal(dr.wb.refMassKg, 1000, 'distances POH mesurées à 1000 kg');
        assert.equal(dr.wb.fuelDensity, 0.72);  // 6.5 : 1 L AVGAS = 0,72 kg
        // 2.04 + diagramme 6.6 : AV 205 mm jusqu'à 750 kg puis rampe à
        // 428 mm à 1000 kg ; AR 564 mm constant ; de 650 à 1000 kg.
        assert.deepEqual(dr.wb.envelope,
            [[650, 205], [750, 205], [1000, 428], [1000, 564], [650, 564]]);
        assert.equal(dr.wb.stations.length, 5);
        const st = n => dr.wb.stations.find(s => s.name === n);
        assert.equal(st('Pilote').armMm, 410);       // 6.6 : 0,360-0,410 réglable
        assert.equal(st('Sièges AR').armMm, 1190);
        assert.equal(st('Carburant').armMm, 1120);
        assert.ok(dr.wb.stations.some(s => s.fuel), 'poste carburant présent');
        // La fiche doit passer telle quelle le sanitize flotte (ajout réel).
        const ac = fleet.addAircraft({ ...dr });
        assert.equal(ac.wb.mtowKg, 1000);
        assert.equal(ac.wb.stations.length, 5);
        assert.equal(ac.ldgRoll, 591);
        assert.equal(ac.wb.stations.find(s => s.name === 'Pilote').maxKg, 77,
            'max par siège POH conservé (pas le garde-fou 130)');
    });
});

// ---- Base avions (js/aircraft-database.js) : fiche complète Dynamic WT9 ----
// Intégrée le 17/09 depuis la config flotte du pilote (export JSON, version
// LSA 600 kg), sans l'immatriculation. La fiche étendue pré-remplit TOUT le
// formulaire via l'autocomplétion du nom (fleet-ui.js _applySuggestion).
describe('base avions — Dynamic WT9 LSA (fiche complète)', () => {
    test('recherche « wt9 » : la fiche complète est trouvée et intègre tous les champs', () => {
        const res = acdb.searchAircraft('wt9');
        const wt9 = res.find(a => a.type === 'WT9-LSA');
        assert.ok(wt9, 'WT9 LSA trouvé');
        assert.equal(wt9.name, 'Dynamic WT9 LSA');
        // A12-v4 FINAL FINAL (01/10 nuit, POH DE LA BONNE VERSION —
        // « WT9 Dynamic LSA / Club FG912T » AS-POH-03-000 rév. 12.12.2013,
        // MTOW 600 = F-HAYA, couche texte) : §5.2.3 décollage revêtu
        // **482/1 027 ft** (volets 15°, ISA 0 m, 600 kg ; herbe 568/1 142) ;
        // §2.7 sièges 120 kg, BAGAGES 40,0 kg (limite LSA — le 10 kg était
        // la limite de la version UL/Club 472,5 !), pilote seul mini 54 kg ;
        // §2.15(a) traversier démontré 24 kt ; atterrissage 246/863 confirmé
        // à 600 kg (§5.2.4) ; VNE 276 km/h (149 kt).
        assert.equal(wt9.groundRoll, 482);
        assert.equal(wt9.fiftyFt, 1027);
        assert.equal(wt9.ldgRoll, 246);
        assert.equal(wt9.ldgFifty, 863);
        assert.equal(wt9.xwindLimitKt, 24);
        assert.equal(wt9.safetyMargin, 15);
        assert.equal(wt9.cruiseSpeedKt, 100);   // enveloppe conservatrice (75 % = 124 kt)
        assert.equal(wt9.fuelBurnLph, 18);       // 18 L/h à 75 %
        const st = n => wt9.wb.stations.find(s => s.name === n);
        assert.equal(st('Bagages').maxKg, 40);   // §2.7 LSA 600 (le 10 = version UL/Club)
        assert.equal(st('Pilote').maxKg, 120);   // §2.7
        assert.equal(wt9.unusableFuelL, 6, '6 L inutilisables (pilote, ≈ les 2×2,9 L du §2.13 LSA) → 113 L utilisables sur 119');
        assert.equal(wt9.reserveExtraMin, 5);
    });

    test('bloc centrage embarqué : masse/CG à vide, MTOW 600, enveloppe, 4 postes dont carburant', () => {
        const wt9 = acdb.AIRCRAFT_DB.find(a => a.type === 'WT9-LSA');
        assert.ok(wt9.wb);
        assert.equal(wt9.wb.emptyMassKg, 354);
        assert.equal(wt9.wb.emptyArmMm, 2641);
        assert.equal(wt9.wb.mtowKg, 600, 'MTOW LSA enregistré (verdict dépassement)');
        assert.equal(wt9.wb.fuelDensity, 0.72);
        assert.ok(wt9.wb.envelope.length >= 3, 'au moins 3 points d\'enveloppe');
        assert.equal(wt9.wb.stations.length, 4);
        assert.ok(wt9.wb.stations.some(s => s.fuel), 'poste carburant présent');
        // La fiche doit passer telle quelle le sanitize flotte (ajout réel).
        const ac = fleet.addAircraft({ ...wt9 });
        assert.equal(ac.wb.emptyMassKg, 354);
        assert.equal(ac.wb.mtowKg, 600);
        assert.equal(ac.wb.stations.length, 4);
        assert.equal(ac.ldgRoll, 246);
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

// Drapeau ULM (fiche 7, 27/09) : réserve carburant de jour 15 min au lieu
// de 30 dans le devis navigation (arrêté du 17/02/2025, art. 4.1.4).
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
