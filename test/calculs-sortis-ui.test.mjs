// Calculs sortis des modules d'interface (audit séparation calcul / affichage, 24/11) :
// chrono GPS (gps.js → gps-vols.js), carburant de la 2ᵉ étape (flight-planner-ui.js → flight-planner.js),
// formulaire de centrage (fleet-ui.js → wb-core.js), bulle METAR de la carte (regional-map.js → vfr-minima.js).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const _store = new Map();
globalThis.localStorage = {
    getItem: (k) => (_store.has(k) ? _store.get(k) : null),
    setItem: (k, v) => _store.set(k, String(v)),
    removeItem: (k) => _store.delete(k),
    clear: () => _store.clear(),
};

const { suivreChrono, capEtVitesse, CHRONO_STOP_MS, CHRONO_TROU_MS, DERIVE_MAX_MS } = await import('../js/gps-vols.js');
const { leg2Bilan } = await import('../js/flight-planner.js');
const { saisieWbVide, saisieDepuisWb, wbDepuisSaisie, nombreSaisi, massToKg, armToMm } = await import('../js/wb-core.js');
const { metarPopupDonnees } = await import('../js/vfr-minima.js');
const { distanceNm } = await import('../js/geo.js');

describe('Chrono GPS du temps de vol', () => {
    const SEUIL = 20;
    const rapide = (t, acc = 10) => ({ t, spd: 25, acc });
    const lent = (t) => ({ t, spd: 2, acc: 10 });
    const enchainer = (fixes, etat = {}) => {
        const evts = [];
        for (const f of fixes) { etat = suivreChrono(etat, f, SEUIL); if (etat.evt) evts.push(etat.evt); }
        return { etat, evts };
    };

    test('décollage au 3ᵉ fix rapide et précis, daté de ce fix', () => {
        const { etat, evts } = enchainer([rapide(0), rapide(1000), rapide(2000)]);
        assert.deepEqual(evts, [{ type: 'decollage', t: 2000 }]);
        assert.equal(etat.startT, 2000);
    });
    test('deux fixes rapides ne suffisent pas', () => {
        const { etat, evts } = enchainer([rapide(0), rapide(1000)]);
        assert.deepEqual(evts, []);
        assert.equal(etat.startT, null);
    });
    test('un fix moins précis que 50 m remet le compte à zéro', () => {
        const { evts } = enchainer([rapide(0), rapide(1000, 60), rapide(2000), rapide(3000)]);
        assert.deepEqual(evts, []);
        const suite = enchainer([rapide(0), rapide(1000, 60), rapide(2000), rapide(3000), rapide(4000)]);
        assert.deepEqual(suite.evts, [{ type: 'decollage', t: 4000 }]);
    });
    test('vitesse inconnue : pas de décollage', () => {
        const { evts } = enchainer([0, 1000, 2000].map(t => ({ t, spd: null, acc: 10 })));
        assert.deepEqual(evts, []);
    });
    test('atterrissage après 60 s sous le seuil, daté du premier fix lent', () => {
        const enVol = { up: 3, belowT: null, startT: 1000 };
        const a = enchainer([lent(10000), lent(10000 + CHRONO_STOP_MS - 1000)], enVol);
        assert.deepEqual(a.evts, [], '59 s : pas encore posé');
        const b = enchainer([lent(10000), lent(10000 + CHRONO_STOP_MS)], enVol);
        assert.deepEqual(b.evts, [{ type: 'atterrissage', t: 10000 }]);
        assert.equal(b.etat.startT, null);
    });
    test('un passage rapide relance l\'attente de l\'atterrissage', () => {
        const enVol = { up: 3, belowT: null, startT: 1000 };
        const { evts, etat } = enchainer([lent(10000), rapide(40000), lent(50000), lent(50000 + CHRONO_STOP_MS - 1000)], enVol);
        assert.deepEqual(evts, []);
        assert.equal(etat.belowT, 50000);
    });
    // Fixes inexploitables en vol (précision > 50 m, vitesse inconnue) : pas de faux atterrissage.
    const enCroisiere = { up: 3, belowT: null, startT: 1000, lastT: 1000 };
    const serie = (t0, n, f) => Array.from({ length: n }, (_, i) => f(t0 + i * 1000));
    test('fixes rapides mais imprécis pendant 2 min en vol : aucun atterrissage', () => {
        const { etat, evts } = enchainer(serie(2000, 120, t => rapide(t, 80)), enCroisiere);
        assert.deepEqual(evts, []);
        assert.equal(etat.startT, 1000);
        assert.equal(etat.belowT, null);
    });
    test('vitesse inconnue pendant 2 min en vol : aucun atterrissage', () => {
        const { etat, evts } = enchainer(serie(2000, 120, t => ({ t, spd: null, acc: 10 })), enCroisiere);
        assert.deepEqual(evts, []);
        assert.equal(etat.startT, 1000);
    });
    test("fixes lents mais imprécis en vol : l'attente de l'atterrissage ne démarre pas", () => {
        const { etat, evts } = enchainer(serie(2000, 120, t => ({ t, spd: 2, acc: 80 })), enCroisiere);
        assert.deepEqual(evts, []);
        assert.equal(etat.belowT, null);
    });
    test("un fix rapide, même imprécis, annule l'attente de l'atterrissage", () => {
        const { etat, evts } = enchainer([lent(10000), rapide(20000, 80), lent(30000), lent(30000 + CHRONO_STOP_MS - 1000)], enCroisiere);
        assert.deepEqual(evts, []);
        assert.equal(etat.belowT, 30000);
    });
    test("posé constaté par un fix précis, puis fixes sans vitesse : atterrissage daté du premier fix lent", () => {
        const { evts } = enchainer([lent(10000), ...serie(11000, 60, t => ({ t, spd: null, acc: 10 }))], enCroisiere);
        assert.deepEqual(evts, [{ type: 'atterrissage', t: 10000 }]);
    });
    // Coupure du suivi (écran éteint, appli en arrière-plan) : aucune heure inventée (prompt 20).
    const MIN = 60000;
    const vol = (t0) => [rapide(t0), rapide(t0 + 1000), rapide(t0 + 2000)];
    test('vol suivi sans coupure : heures inchangées', () => {
        const { evts } = enchainer([...vol(0), rapide(60000), rapide(120000), lent(180000), lent(180000 + CHRONO_STOP_MS)]);
        assert.deepEqual(evts, [{ type: 'decollage', t: 2000 }, { type: 'atterrissage', t: 180000 }]);
    });
    test("atterrissage pendant une coupure de 7 min : pas d'heure, bornes de la coupure", () => {
        const { etat, evts } = enchainer([...vol(0), rapide(60000), lent(60000 + 7 * MIN), lent(60000 + 7 * MIN + CHRONO_STOP_MS)]);
        assert.deepEqual(evts, [{ type: 'decollage', t: 2000 }, { type: 'atterrissage', t: null, entre: [60000, 60000 + 7 * MIN] }]);
        assert.equal(etat.startT, null);
    });
    test("ralenti avant la coupure : l'atterrissage garde l'heure du premier fix lent", () => {
        const { evts } = enchainer([...vol(0), lent(60000), lent(60000 + 5 * MIN)]);
        assert.deepEqual(evts[1], { type: 'atterrissage', t: 60000 });
    });
    test("décollage pendant une coupure : pas d'heure, bornes de la coupure", () => {
        const { etat, evts } = enchainer([lent(0), ...vol(10 * MIN)]);
        assert.deepEqual(evts, [{ type: 'decollage', t: null, entre: [0, 10 * MIN + 2000] }]);
        assert.equal(etat.startT, 10 * MIN + 2000, 'le temps de vol reste compté depuis la reprise');
    });
    test("coupure au sol suivie d'un roulage suivi : décollage daté normalement", () => {
        const { evts } = enchainer([lent(0), lent(10 * MIN), ...vol(11 * MIN)]);
        assert.deepEqual(evts, [{ type: 'decollage', t: 11 * MIN + 2000 }]);
    });
    test('coupure de 5 min en croisière : aucun événement', () => {
        const { etat, evts } = enchainer([...vol(0), rapide(60000), rapide(60000 + 5 * MIN), rapide(60000 + 5 * MIN + 1000)]);
        assert.deepEqual(evts, [{ type: 'decollage', t: 2000 }]);
        assert.equal(etat.trouDebut, null);
    });
    test('trou de 90 s, sous le seuil de coupure : comportement habituel', () => {
        assert.ok(90000 < CHRONO_TROU_MS);
        const { evts } = enchainer([...vol(0), rapide(60000), lent(150000), lent(150000 + CHRONO_STOP_MS)]);
        assert.deepEqual(evts[1], { type: 'atterrissage', t: 150000 });
    });
    test('fixes imprécis à la reprise : on attend un fix précis', () => {
        const flou = (t) => ({ t, spd: 2, acc: 200 });
        const { etat, evts } = enchainer([...vol(0), rapide(60000), flou(60000 + 7 * MIN), flou(60000 + 9 * MIN)]);
        assert.equal(evts.length, 1);
        assert.notEqual(etat.startT, null);
        const suite = enchainer([lent(60000 + 10 * MIN)], etat);
        assert.deepEqual(suite.evts, [{ type: 'atterrissage', t: null, entre: [60000, 60000 + 10 * MIN] }]);
    });
    test("événement sans heure : gps.js ne le propose pas au log, le dossier l'ignore", () => {
        const gps = fs.readFileSync(new URL('../js/gps.js', import.meta.url), 'utf8');
        assert.match(gps, /if \(ch\.evt && ch\.evt\.t == null\) _signalerTrou\(ch\.evt\);\s*else if/);
        const dossier = fs.readFileSync(new URL('../js/dossier-vol.js', import.meta.url), 'utf8');
        assert.match(dossier, /export function surAtterrissage\(t, fix\) \{\s*\/\/[^\n]*\n\s*if \(!Number\.isFinite\(t\)\) return/);
    });
});

describe('Route et vitesse sol d\'un fix GPS', () => {
    const kin = { hdg: 123, spdMs: 40 };
    test('le GPS prime sur la dérivation', () => {
        assert.deepEqual(capEtVitesse({ heading: 90, speed: 30 }, kin, 1000), { hdg: 90, ok: true, spd: 30 });
    });
    test('sans route ni vitesse GPS : dérivées du fix précédent', () => {
        assert.deepEqual(capEtVitesse({}, kin, 1000), { hdg: 123, ok: true, spd: 40 });
    });
    test('sans dérivation : la route précédente reste valable un temps', () => {
        assert.deepEqual(capEtVitesse({}, null, DERIVE_MAX_MS, { hdg: 45, ok: true }), { hdg: 45, ok: true, spd: null });
        assert.deepEqual(capEtVitesse({}, null, DERIVE_MAX_MS + 1, { hdg: 45, ok: true }), { hdg: 45, ok: false, spd: null });
        assert.equal(capEtVitesse({}, null, null, { hdg: 45, ok: true }).ok, false);
    });
});

describe('Carburant de la 2ᵉ étape', () => {
    const dest1 = { lat: 48, lon: 2 };
    const terrain = { lat: 48.5, lon: 2.5, name: 'Terrain B' };
    const base = { dest1, tasKt: 100, burnLph: 30, totalL1: 40 };

    test('NCO.OP.125 : vers un terrain, réserve finale de 30 min de jour, 45 min de nuit', () => {
        const jour = leg2Bilan({ ...base, saisie: { icao: 'lfbb' }, terrain });
        assert.equal(jour.icao, 'LFBB');
        assert.equal(jour.info.name, 'Terrain B');
        assert.ok(Math.abs(jour.info.distNm - distanceNm(48, 2, 48.5, 2.5)) < 1e-9);
        assert.equal(jour.leg2.isLocal, false);
        assert.equal(jour.leg2.reserveMin, 30);
        assert.equal(leg2Bilan({ ...base, saisie: { icao: 'LFBB' }, terrain, isNight: true }).leg2.reserveMin, 45);
    });
    test('Arrêté OPS-ULM art. 4.1.4 : réserve ULM de 15 min de jour vers un terrain', () => {
        const b = leg2Bilan({ ...base, saisie: { icao: 'LFBB' }, terrain, ac: { isULM: true } });
        assert.equal(b.leg2.reserveMin, 15);
    });
    test('Arrêté du 24/07/1991 § 5.6.4 : sans terrain, vol local avec sa réserve', () => {
        const b = leg2Bilan({ ...base, saisie: { min: '60' } });
        assert.equal(b.info, null);
        assert.equal(b.localMin, 60);
        assert.equal(b.leg2.isLocal, true);
        assert.equal(b.leg2.reserveMin, 30);
        assert.equal(b.leg2.totalL, 52.5);
        assert.equal(b.req2legs, 92.5);
    });
    test('réserve personnelle ajoutée, limitée à 60 min ; durée locale limitée à 600 min', () => {
        assert.equal(leg2Bilan({ ...base, saisie: { min: '60' }, ac: { reserveExtraMin: 10 } }).leg2.reserveMin, 40);
        assert.equal(leg2Bilan({ ...base, saisie: { min: '60' }, ac: { reserveExtraMin: 90 } }).leg2.reserveMin, 90);
        assert.equal(leg2Bilan({ ...base, saisie: { min: '900' } }).localMin, 600);
        assert.equal(leg2Bilan({ ...base, saisie: { min: 'abc' } }).localMin, 0);
    });
    test('carburant embarqué plafonné à la capacité, manque calculé', () => {
        const b = leg2Bilan({ ...base, saisie: { min: '60' }, fuelL: 80, capaciteL: 150 });
        assert.equal(b.onBoard, 80);
        assert.equal(b.manque, 12.5);
        const plein = leg2Bilan({ ...base, saisie: { min: '60' }, fuelL: 200, capaciteL: 150 });
        assert.equal(plein.onBoardRaw, 200);
        assert.equal(plein.onBoard, 150);
        assert.equal(plein.manque, -57.5);
        assert.equal(leg2Bilan({ ...base, saisie: { min: '60' }, fuelL: 0 }).manque, null);
    });
    test('code OACI valide mais terrain inconnu : signalé, aucune étape calculée', () => {
        const b = leg2Bilan({ ...base, saisie: { icao: 'LFZZ' } });
        assert.equal(b.icaoInconnu, true);
        assert.equal(b.icao, 'LFZZ');
        assert.equal(b.leg2, null);
        assert.equal(leg2Bilan({ ...base, saisie: { icao: 'XX' } }).icao, '');
    });
});

describe('Formulaire de centrage', () => {
    const wb = {
        units: { mass: 'kg', arm: 'mm' },
        emptyMassKg: 600, emptyArmMm: 900, mtowKg: 1000, minPilotKg: null, fuelDensity: 0.72,
        envelope: [[600, 850], [1000, 850], [1000, 1000]],
        stations: [
            { name: 'Pilote', fuel: false, armMm: 950, maxKg: 130 },
            { name: 'Essence', fuel: true, armMm: 1000, maxKg: null, capacityL: 100 },
        ],
    };
    test('aller-retour données avion → saisie → données avion sans perte', () => {
        assert.deepEqual(wbDepuisSaisie(saisieDepuisWb(wb)), wb);
    });
    test('virgule décimale et unités lbs / in converties en kg / mm', () => {
        const d = saisieDepuisWb(wb);
        d.units = { mass: 'lbs', arm: 'in' };
        d.emptyMass = '1320,5'; d.emptyArm = '35,4';
        d.envelope = [[1300, 33], [2200, 33], [2200, 39]];
        const r = wbDepuisSaisie(d);
        assert.equal(r.emptyMassKg, massToKg(1320.5, 'lbs'));
        assert.equal(r.emptyArmMm, armToMm(35.4, 'in'));
        assert.equal(nombreSaisi('3,5'), 3.5);
    });
    test('densité hors 0,5-1,2 ramenée à 0,72', () => {
        const d = saisieDepuisWb(wb);
        d.density = '2';
        assert.equal(wbDepuisSaisie(d).fuelDensity, 0.72);
        d.density = '0,8';
        assert.equal(wbDepuisSaisie(d).fuelDensity, 0.8);
    });
    test('saisie refusée : masse à vide nulle ou enveloppe de moins de 3 points', () => {
        const d = saisieDepuisWb(wb);
        assert.equal(wbDepuisSaisie({ ...d, emptyMass: '0' }), null);
        assert.equal(wbDepuisSaisie({ ...d, envelope: d.envelope.slice(0, 2) }), null);
        assert.equal(wbDepuisSaisie(null), null);
        assert.equal(wbDepuisSaisie(saisieWbVide()), null);
    });
});

describe('Bulle METAR de la carte', () => {
    test('Audit 07/11, R-19 : VV/// donne un plafond à 0 ft, comme le GO/NO-GO', () => {
        const d = metarPopupDonnees('LFRN 241030Z 24012G25KT 0800 FG VV/// 08/08 Q1013');
        assert.equal(d.ceiling, '0 ft (VV///)');
        assert.equal(d.visi, '800 m');
        assert.equal(d.wind, '240° 12 kt (G 25)');
    });
    test('le plafond retient le VV s\'il est plus bas qu\'un BKN', () => {
        assert.equal(metarPopupDonnees('LFRN 241030Z 24012KT 3000 BR BKN010 VV002 08/07 Q1013').ceiling, '200 ft');
    });
    test('une couche BKN suivie de CB compte dans le plafond', () => {
        const d = metarPopupDonnees('LFRN 241030Z 18010KT 9999 BKN015CB 15/M02 Q0998');
        assert.equal(d.ceiling, '1500 ft');
        assert.equal(d.dew, '-02°C');
        assert.equal(d.visi, '≥ 10 km');
    });
    test('CAVOK et NSC : pas de plafond', () => {
        const c = metarPopupDonnees('LFRN 241030Z VRB03KT CAVOK 12/05 Q1021');
        assert.equal(c.visi, 'CAVOK');
        assert.equal(c.ceiling, null);
        assert.equal(c.wind, 'VRB 3 kt');
        assert.equal(metarPopupDonnees('LFRN 241030Z 18010KT 9999 NSC 15/10 Q1015').ceiling, null);
        assert.equal(c.plafondInconnu, false);
    });
    test('plafond non mesuré distingué d\'un ciel sans plafond', () => {
        for (const ciel of ['//////', 'BKN///']) {
            const d = metarPopupDonnees(`LFRN 241030Z AUTO 18010KT 9999 ${ciel} 15/10 Q1015`);
            assert.equal(d.ceiling, null, ciel);
            assert.equal(d.plafondInconnu, true, ciel);
        }
    });
    test('la tendance ne remplace ni la visibilité ni les nuages observés', () => {
        const b = metarPopupDonnees('LFRN 241030Z AUTO 18010KT 0800 FG ////// 02/02 Q1025 BECMG CAVOK');
        assert.equal(b.visi, '800 m');
        assert.equal(b.plafondInconnu, true);
    });
    test('visibilité en km arrondie, QNH en hPa', () => {
        const d = metarPopupDonnees('LFRN 241030Z 18010KT 4500 BR SCT020 15/10 Q1015');
        assert.equal(d.visi, '4.5 km');
        assert.equal(d.ceiling, null);
        assert.equal(d.qnh, '1015 hPa');
        assert.equal(metarPopupDonnees(''), null);
    });
});

describe('Centrage : masse affichée dans l\'unité de l\'avion', () => {
    test('avion en livres : 80 kg enregistrés s\'affichent 176,4 lbs et se relisent 80 kg', async () => {
        const { saisieMasse } = await import('../js/wb-core.js');
        assert.equal(saisieMasse(80, 'lbs'), 176.4);
        assert.ok(Math.abs(massToKg(saisieMasse(80, 'lbs'), 'lbs') - 80) < 0.05, 'aller-retour sans perte');
        assert.equal(saisieMasse(80, 'kg'), 80);
        assert.equal(saisieMasse(undefined, 'lbs'), '');
    });
});
