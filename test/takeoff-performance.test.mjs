import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { correctedTakeoffDistance, correctedLandingDistance, surfaceFactorFor, runwayLevel, _calcRunwaySlopePct, _rwyEndHeading, stopoverIcaos } from '../js/takeoff-performance.js';
import { _importForTests as _siaForTests } from '../js/sia-data.js';
const _ls = new Map();
globalThis.localStorage = {
    getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
    setItem: (k, v) => _ls.set(k, String(v)),
    removeItem: (k) => _ls.delete(k),
};

describe('correctedTakeoffDistance — MÉTHODE RÉFÉRENCE', () => {
    test('niveau mer ISA (Zp=0, T=ISA) : facteurs ×1,00 partout', () => {
        const c = correctedTakeoffDistance(0, 15, {});
        assert.equal(c.paFactor, 1);
        assert.equal(c.tempFactor, 1);
        assert.equal(c.surfaceFactor, 1);
        assert.equal(c.groundRoll, 935);
        assert.equal(c.fiftyFt, 2083);
    });

    test('Zp 2000 ft ISA : ×1,15² (facteur référence par 1000 ft Zp)', () => {
        const c = correctedTakeoffDistance(2000, 15 - 1.98 * 2, {});
        assert.ok(Math.abs(c.paFactor - 1.3225) < 0.01, `paFactor ${c.paFactor}`);
        assert.equal(c.tempFactor, 1);
        assert.ok(Math.abs(c.fiftyFt - 2083 * 1.3225) <= 1, `fiftyFt ${c.fiftyFt} ≈ 2755`);
    });

    test('T° +20 °C au-dessus d\'ISA : ×1,10² (par tranches de 10 °C)', () => {
        const c = correctedTakeoffDistance(0, 35, {});
        assert.ok(Math.abs(c.tempFactor - 1.21) < 0.001, `tempFactor ${c.tempFactor}`);
        assert.equal(c.paFactor, 1);
    });

    test('Zp + T° se MULTIPLIENT (2 000 ft Zp + 20 °C au-dessus ISA)', () => {
        const isa2000 = 15 - 1.98 * 2;
        const c = correctedTakeoffDistance(2000, isa2000 + 20, {});
        const attendu = 1.3225 * 1.21;
        assert.ok(Math.abs(c.factor - attendu) < 0.01, `factor ${c.factor} ≈ ${attendu}`);
        assert.equal(c.fiftyFt, Math.round(2083 * attendu));
    });

    test('REVÊTEMENT référence : herbe sèche ×1,20, mouillée ×1,30', () => {
        assert.equal(correctedTakeoffDistance(0, 15, { surfaceCode: 'GRE' }).surfaceFactor, 1.20);
        assert.equal(correctedTakeoffDistance(0, 15, { surfaceCode: 'GRE', wet: true }).surfaceFactor, 1.30);
        assert.equal(correctedTakeoffDistance(0, 15, { surfaceCode: 'GRE', contaminated: true }).surfaceFactor, 1.30,
            'M7 : contaminée jamais moins pénalisante que mouillée');
    });

    test('REVÊTEMENT référence : piste dure mouillée ×1,00 au décollage', () => {
        assert.equal(correctedTakeoffDistance(0, 15, { surfaceCode: 'ASP', wet: true }).surfaceFactor, 1.00);
        assert.equal(correctedTakeoffDistance(0, 15, { surfaceCode: 'ASP', contaminated: true }).surfaceFactor, 1.25);
        assert.equal(correctedTakeoffDistance(0, 15, { surfaceCode: 'ASP' }).surfaceFactor, 1.00);
    });

    test('le revêtement s\'applique à la DISTANCE TOTALE (pas au roulement seul)', () => {
        const sec = correctedTakeoffDistance(0, 15, { surfaceCode: 'GRE' });
        const mouille = correctedTakeoffDistance(0, 15, { surfaceCode: 'GRE', wet: true });
        const ratioRoll = mouille.groundRoll / sec.groundRoll;
        const ratio50 = mouille.fiftyFt / sec.fiftyFt;
        assert.ok(Math.abs(ratioRoll - 1.30 / 1.20) < 0.01, `ratio roulement ${ratioRoll}`);
        assert.ok(Math.abs(ratio50 - 1.30 / 1.20) < 0.01, `ratio 50ft ${ratio50}`);
    });
});

describe('correctedLandingDistance — MÉTHODE RÉFÉRENCE', () => {
    test('niveau mer ISA : facteurs ×1,00', () => {
        const l = correctedLandingDistance(0, 15, 725, 1400, {});
        assert.equal(l.rollFt, 725);
        assert.equal(l.fiftyFt, 1400);
    });

    test('Zp 2000 ft ISA : ×1,05² (atterrissage moins sensible que décollage)', () => {
        const l = correctedLandingDistance(2000, 15 - 1.98 * 2, 725, 1400, {});
        assert.ok(Math.abs(l.paFactor - 1.1025) < 0.001, `paFactor ${l.paFactor}`);
    });

    test('T° +20 °C : ×1,05² ', () => {
        const l = correctedLandingDistance(0, 35, 725, 1400, {});
        assert.ok(Math.abs(l.tempFactor - 1.1025) < 0.001);
    });

    test('Décision pilote 07/11 : vent DE FACE 10 kt crédité à 50 % : −5 %', () => {
        const l = correctedLandingDistance(0, 15, 1000, 2000, { headwindKt: 10 });
        assert.equal(l.windFactor, 0.95);
        assert.equal(l.rollFt, 950);
    });

    test('Safety Sense 7 [R62] : vent ARRIÈRE 10 kt, Vapp inconnue (50 kt) : +8 % par kt, ×1,80', () => {
        const l = correctedLandingDistance(0, 15, 1000, 2000, { headwindKt: -10 });
        assert.ok(Math.abs(l.windFactor - 1.8) < 1e-9);
    });

    test('Safety Sense 7 : vent arrière égal à 10 % de la Vapp → +40 % (Vapp 65 kt, 6,5 kt)', () => {
        const l = correctedLandingDistance(0, 15, 1000, 2000, { headwindKt: -6.5, approachSpeedKt: 65 });
        assert.ok(Math.abs(l.windFactor - 1.4) < 1e-9);
    });

    test('Safety Sense 7 : Vapp hors bornes (20 kt, 200 kt) ignorée → 50 kt', () => {
        for (const v of [20, 200, null, 'abc']) {
            const l = correctedLandingDistance(0, 15, 1000, 2000, { headwindKt: -5, approachSpeedKt: v });
            assert.ok(Math.abs(l.windFactor - 1.4) < 1e-9, String(v));
        }
    });

    test('REVÊTEMENT atterrissage : dure mouillée ×1,15 (référence)', () => {
        const l = correctedLandingDistance(0, 15, 1000, 2000, { surfaceCode: 'ASP', wet: true });
        assert.equal(l.surfaceFactor, 1.15);
    });

    test('M7 : herbe mouillée ×1,35 à l\'atterrissage (Safety Sense 7), contaminée ≥ mouillée partout', () => {
        assert.equal(correctedLandingDistance(0, 15, 1000, 2000, { surfaceCode: 'GRE', wet: true }).surfaceFactor, 1.35);
        assert.equal(correctedLandingDistance(0, 15, 1000, 2000, { surfaceCode: 'GRE', contaminated: true }).surfaceFactor, 1.35);
        for (const phase of ['takeoff', 'landing']) {
            for (const soft of [true, false]) {
                assert.ok(surfaceFactorFor(phase, soft, { contaminated: true }) >= surfaceFactorFor(phase, soft, { wet: true }), `${phase} soft=${soft}`);
                assert.ok(surfaceFactorFor(phase, soft, { wet: true }) >= surfaceFactorFor(phase, soft, {}), `${phase} soft=${soft}`);
            }
        }
    });

    test('références absentes → null', () => {
        assert.equal(correctedLandingDistance(0, 15, null, 1400, {}), null);
        assert.equal(correctedLandingDistance(0, 15, 725, 0, {}), null);
    });
});
describe('runwayLevel (niveaux du verdict piste)', () => {
    test('brut > piste → danger (même sans marge)', () => {
        assert.equal(runwayLevel(1100, 1320, 1000), 'danger');
        assert.equal(runwayLevel(1001, 1201, 1000), 'danger');
    });
    test('brut tient, margined dépasse → limitative', () => {
        assert.equal(runwayLevel(900, 1080, 1000), 'limitative');
        assert.equal(runwayLevel(1000, 1200, 1000), 'limitative', 'brut exactement égal à la piste');
    });
    test('margined tient mais marge < seuil → caution', () => {
        assert.equal(runwayLevel(850, 1020, 1050, 20), 'caution');
        assert.equal(runwayLevel(840, 1008, 1200, 20), 'caution');
    });
    test('marge ≥ seuil → ok', () => {
        assert.equal(runwayLevel(700, 840, 1200, 20), 'ok');
    });
    test('les 4 niveaux forment un ordre croissant de sévérité', () => {
        assert.deepEqual(
            [1500, 1100, 950, 850].map(r => runwayLevel(900, 1080, r)),
            ['ok', 'caution', 'limitative', 'danger']);
    });
});
describe('_calcRunwaySlopePct (seuils SIA)', () => {
    test('LFRV 04 montante / 22 descendante (≈ ±0,2 %)', () => {
        _siaForTests({ LFRV: [{ d: '04/22', len: 1530, main: true, t1: { id: '04', altFt: 429 }, t2: { id: '22', altFt: 437 } }] });
        assert.equal(_calcRunwaySlopePct('LFRV', '04'), 0.2);
        assert.equal(_calcRunwaySlopePct('LFRV', '22'), -0.2);
        assert.equal(_calcRunwaySlopePct('LFRV', '04/22'), 0.2, 'paire donnée = sens t1→t2');
    });
    test('pente marquée : +50 ft sur 1000 ft = 5 %', () => {
        _siaForTests({ LFTST: [{ d: '18/36', len: 305, main: true, t1: { id: '18', altFt: 500 }, t2: { id: '36', altFt: 550 } }] });
        assert.equal(_calcRunwaySlopePct('LFTST', '18'), 5);
        assert.equal(_calcRunwaySlopePct('LFTST', '36'), -5);
    });
    test('sans données de seuils ou terrain inconnu → null', () => {
        _siaForTests({ LFNS: [{ d: '09/27', len: 800, main: true }] });
        assert.equal(_calcRunwaySlopePct('LFNS', '09'), null);
        assert.equal(_calcRunwaySlopePct('LZZZ', '04'), null);
        assert.equal(_calcRunwaySlopePct('', '04'), null);
        _siaForTests({});
    });
});
describe('Pente — signe différencié décollage/atterrissage (fiche 6)', () => {
    test('Fiche 6 (audit 27/09) [R35] : DÉCOLLAGE montante 2 % : ×1,05² (comportement inchangé)', () => {
        const c = correctedTakeoffDistance(0, 15, { slopePct: 2 });
        assert.ok(Math.abs(c.slopeFactor - 1.1025) < 0.001, `slopeFactor ${c.slopeFactor}`);
    });
    test('DÉCOLLAGE descendante 2 % : ×1,00 — plus de fausse pénalité', () => {
        const c = correctedTakeoffDistance(0, 15, { slopePct: -2 });
        assert.equal(c.slopeFactor, 1);
        assert.equal(c.fiftyFt, 2083);
    });
    test('DÉCOLLAGE pente négligeable |≤0,05 %| : ×1,00 des deux côtés', () => {
        assert.equal(correctedTakeoffDistance(0, 15, { slopePct: 0.04 }).slopeFactor, 1);
        assert.equal(correctedTakeoffDistance(0, 15, { slopePct: -0.04 }).slopeFactor, 1);
    });
    test('ATTERRISSAGE descendante 2 % : ×1,05² (roll out défavorable)', () => {
        const l = correctedLandingDistance(0, 15, 1000, 2000, { slopePct: -2 });
        assert.ok(Math.abs(l.slopeFactor - 1.1025) < 0.001, `slopeFactor ${l.slopeFactor}`);
    });
    test('ATTERRISSAGE montante 2 % : ×1,00 — plus de fausse pénalité', () => {
        const l = correctedLandingDistance(0, 15, 1000, 2000, { slopePct: 2 });
        assert.equal(l.slopeFactor, 1);
        assert.equal(l.fiftyFt, 2000);
    });
});
describe('Vent — décollage (fiche 14)', () => {
    test('vent ARRIÈRE 10 kt : ×1,50 (règle +10 % par 2 kt)', () => {
        const c = correctedTakeoffDistance(0, 15, { headwindKt: -10 });
        assert.equal(c.windFactor, 1.5);
        assert.equal(c.fiftyFt, Math.round(2083 * 1.5));
        assert.equal(c.groundRoll, Math.round(935 * 1.5));
    });
    test('Fiche 14 (audit 27/09) [R34] : vent ARRIÈRE 2 kt : ×1,10 — palier minimal de la règle', () => {
        const c = correctedTakeoffDistance(0, 15, { headwindKt: -2 });
        assert.ok(Math.abs(c.windFactor - 1.10) < 1e-9, `windFactor ${c.windFactor}`);
    });
    test('vent DE FACE 15 kt : ×1,00 — PAS de crédit, marge conservée', () => {
        const c = correctedTakeoffDistance(0, 15, { headwindKt: 15 });
        assert.equal(c.windFactor, 1);
        assert.equal(c.fiftyFt, 2083);
    });
    test('headwindKt absent ou null : ×1,00 (compatibilité appelants)', () => {
        assert.equal(correctedTakeoffDistance(0, 15, {}).windFactor, 1);
        assert.equal(correctedTakeoffDistance(0, 15, { headwindKt: null }).windFactor, 1);
    });
    test('vent arrière × pente montante se MULTIPLIENT (10 kt + 2 %)', () => {
        const c = correctedTakeoffDistance(0, 15, { headwindKt: -10, slopePct: 2 });
        const attendu = 1.5 * Math.pow(1.05, 2);
        assert.ok(Math.abs(c.fiftyFt - 2083 * attendu) <= 1, `fiftyFt ${c.fiftyFt}`);
    });
});
describe("Cap d'extrémité — _rwyEndHeading (fiche 14)", () => {
    const apt = { runways: ['08L 084°/26R 264°', '04/22', '18/36'] };
    test('cap explicite : 08L → 084, 26R → 264', () => {
        assert.equal(_rwyEndHeading(apt, '08L'), 84);
        assert.equal(_rwyEndHeading(apt, '26R'), 264);
    });
    test('cap implicite : numéro × 10 (04 → 040, 36 → 360)', () => {
        assert.equal(_rwyEndHeading(apt, '04'), 40);
        assert.equal(_rwyEndHeading(apt, '36'), 360);
    });
    test('extrémité inconnue / terrain vide / sans terrain → null', () => {
        assert.equal(_rwyEndHeading(apt, '05'), null);
        assert.equal(_rwyEndHeading({ runways: [] }, '04'), null);
        assert.equal(_rwyEndHeading(null, '04'), null);
    });
});
describe('stopoverIcaos — étapes posées pour le calcul d’atterrissage', () => {
    test('garde les intermédiaires posés, dans l’ordre de la route, sans départ ni arrivée', () => {
        assert.deepEqual(stopoverIcaos(['LFRV', 'LFRI', 'LFAJ', 'LFRS'], ['lfaj', 'LFRI']), ['LFRI', 'LFAJ']);
        assert.deepEqual(stopoverIcaos(['LFRV', 'LFRI', 'LFRS'], []), [], 'survol seul : aucune étape');
        assert.deepEqual(stopoverIcaos(['LFRV', 'LFRS'], ['LFRS']), [], 'route directe');
        assert.deepEqual(stopoverIcaos(['LFRV', 'LFRV', 'LFRS'], ['LFRV']), ['LFRV'], 'boucle : escale au départ comptée une fois');
        assert.deepEqual(stopoverIcaos(['LFRV', 'PT1', 'LFRS'], ['PT1']), [], 'point libre non OACI ignoré');
        assert.deepEqual(stopoverIcaos(null, ['LFRI']), []);
    });
});

import { safetyMarginPct } from '../js/takeoff-performance.js';
import assertMarge from 'node:assert/strict';
test('[R33] : marge de sécurité de la fiche avion : pourcentage appliqué, borné à 0–50, 20 % par défaut', () => {
    assertMarge.equal(safetyMarginPct({ safetyMargin: 15 }), 15);
    assertMarge.equal(safetyMarginPct({ safetyMargin: '25' }), 25);
    assertMarge.equal(safetyMarginPct({ safetyMargin: 80 }), 50);
    assertMarge.equal(safetyMarginPct({ safetyMargin: -5 }), 0);
    assertMarge.equal(safetyMarginPct({}), 20);
    assertMarge.equal(safetyMarginPct(null), 20);
});

import { getActiveRunwayNameForIcao } from '../js/takeoff-performance.js';
import { enrichAirport } from '../js/ui-module.js';
import { state as _etat } from '../js/core.js';

test('R-01 audit 09/11 : la piste du verdict suit le vent du message courant, le choix du pilote reste prioritaire', () => {
    enrichAirport('LFZZ', { runways: ['07 (070°)/25 (250°)', '12 (120°)/30 (300°)'], lat: 48, lon: -3 });
    const avant = { a: _etat.activeRunwayName, f: _etat.forcedRunway };
    try {
        _etat.activeRunwayName = '07';
        _etat.forcedRunway = null;
        assert.equal(getActiveRunwayNameForIcao('LFZZ', { dir: 240, speed: 10, varFrom: 200, varTo: 290 }, 0), '25',
            'la piste de la rose (message précédent) ne fige plus le verdict');
        _etat.forcedRunway = '12-30';
        assert.equal(getActiveRunwayNameForIcao('LFZZ', { dir: 240, speed: 10 }, 0), '30', 'paire choisie par le pilote respectée');
        _etat.forcedRunway = null;
        assert.equal(getActiveRunwayNameForIcao('LFZZ', null, 0), '07', 'sans vent : repli sur la piste de la rose');
    } finally {
        _etat.activeRunwayName = avant.a;
        _etat.forcedRunway = avant.f;
    }
});

describe('Masse au décollage et à l\'atterrissage (R97, R98, R99)', async () => {
    const { _massAndSlope } = await import('../js/takeoff-performance.js');
    const { writeWbLoads } = await import('../js/wb-core.js');
    // Avion créé dans l'éditeur de flotte : centrage complet, MTOW 1 000 kg, pas de masse de référence.
    const ac = {
        id: 'ac_perso',
        wb: {
            units: { mass: 'kg', arm: 'mm' }, emptyMassKg: 600, emptyArmMm: 300, mtowKg: 1000, refMassKg: null,
            fuelDensity: 0.72, envelope: [[0, 200], [2000, 200], [2000, 600], [0, 600]],
            stations: [
                { name: 'Pilote', armMm: 400, maxKg: null, fuel: false },
                { name: 'Carburant', armMm: 300, maxKg: null, fuel: true },
            ],
        },
    };
    const ratio = (pilote) => {
        writeWbLoads(ac.id, { masses: { Pilote: pilote }, fuelL: 0, burnL: 0 });
        return _massAndSlope(ac, null, null).massRatio;
    };

    test('[R99] : sans masse de référence, la MTOW sert de référence (1 100 kg pour 1 000 kg → rapport 1,10)', () => {
        assert.ok(Math.abs(ratio(500) - 1.10) < 1e-9);
    });
    test('R99 : la masse de référence du manuel reste prioritaire sur la MTOW', () => {
        const avecRef = { ...ac, wb: { ...ac.wb, refMassKg: 880 } };
        writeWbLoads(ac.id, { masses: { Pilote: 500 }, fuelL: 0, burnL: 0 });
        assert.ok(Math.abs(_massAndSlope(avecRef, null, null).massRatio - 1.25) < 1e-9);
    });
    test('[R97] : 10 % au-dessus de la référence → décollage ×1,20', () => {
        const c = correctedTakeoffDistance(0, 15, { massRatio: ratio(500) });
        assert.ok(Math.abs(c.massFactor - 1.20) < 1e-9, `massFactor ${c.massFactor}`);
    });
    test('R97 : sous la référence, aucun crédit pour un avion léger', () => {
        const c = correctedTakeoffDistance(0, 15, { massRatio: ratio(200) });
        assert.equal(c.massFactor, 1);
    });
    test('[R98] : 10 % au-dessus de la référence → atterrissage ×1,10', () => {
        const c = correctedLandingDistance(0, 15, 500, 1200, { massRatio: ratio(500) });
        assert.ok(Math.abs(c.massFactor - 1.10) < 1e-9, `massFactor ${c.massFactor}`);
        assert.equal(correctedLandingDistance(0, 15, 500, 1200, { massRatio: ratio(200) }).massFactor, 1, 'aucun crédit sous la référence');
    });
});

test('Vent de piste : _rwyEndHeading convertit le cap vrai openAIP en magnétique', () => {
    assert.equal(_rwyEndHeading({ runways: ['05 (060°)/23 (240°)'] }, '05', 10), 50);
    assert.equal(_rwyEndHeading({ runways: ['05 (005°)/23 (185°)'] }, '05', 10), 355);
    assert.equal(_rwyEndHeading({ runways: ['05/23'] }, '05', 10), 50, 'cap tiré du numéro : déjà magnétique');
});

describe('Audit 06/12, P3 : piste SIA trouvée par extrémité exacte', () => {
    test('« 06 » ne prend pas la piste « 16/34 » listée en premier', () => {
        _siaForTests({ LFTSX: [
            { d: '16/34', len: 1000, main: true, t1: { id: '16', altFt: 100 }, t2: { id: '34', altFt: 100 } },
            { d: '06/24', len: 1000, main: false, t1: { id: '06', altFt: 100 }, t2: { id: '24', altFt: 150 } },
        ] });
        assert.equal(_calcRunwaySlopePct('LFTSX', '06'), 1.5);
    });
});
