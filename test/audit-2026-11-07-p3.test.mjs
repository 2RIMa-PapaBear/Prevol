import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const { evaluateVmc, getFlightCategory, I18N } = await import('../js/core.js');

describe('P3-A · règles et libellés météo (audit 07/11)', () => {
    test('SERA.5001 : audit 07/11, R-14 : hors espace contrôlé, 5 km au-dessus de 3 000 ft AMSL', () => {
        assert.equal(evaluateVmc({ controlled: false, visiM: 3000, ceilingFt: 99999, altFt: 2500 }).vmc, 'VMC');
        assert.equal(evaluateVmc({ controlled: false, visiM: 3000, ceilingFt: 99999, altFt: 3500 }).vmc, 'IMC');
        assert.equal(evaluateVmc({ controlled: false, visiM: 5000, ceilingFt: 99999, altFt: 3500 }).vmc, 'VMC');
    });
    test('SERA.5001 : audit 07/11, R-14 : ou 1 000 ft au-dessus du sol si c’est plus haut', () => {
        assert.equal(evaluateVmc({ controlled: false, visiM: 3000, ceilingFt: 99999, altFt: 3500, groundFt: 2800 }).vmc, 'VMC');
        assert.equal(evaluateVmc({ controlled: false, visiM: 3000, ceilingFt: 99999, altFt: 4000, groundFt: 2800 }).vmc, 'IMC');
    });
    test('SERA.5005 f) : audit 07/11, R-18 : 2000 BR OVC003 en classe G → tuile IMC', () => {
        assert.equal(getFlightCategory(2000, 3, { controlled: false }).cat, 'IMC');
    });
    test('Audit 07/11, R-17 : « Cumulus bourgeonnants (TCU) »', () => {
        assert.equal(I18N.fr.alertToweringCu, 'Cumulus bourgeonnants (TCU)');
    });
    test('Audit 07/11, R-20 : NCD → « Aucun nuage détecté (AUTO) », pas « Plafond illimité »', () => {
        assert.equal(I18N.fr.lblCeilingNcd, 'Aucun nuage détecté (AUTO)');
        assert.ok(I18N.en.lblCeilingNcd);
    });
});

describe('P3-B · calculs (audit 07/11)', () => {
    test('Audit 07/11, C-09 : la capacité du réservoir est en litres (capacityL), les anciennes fiches sont reprises', async () => {
        const { fuelCapacityOf } = await import('../js/aircraft-fleet.js');
        assert.equal(fuelCapacityOf({ wb: { stations: [{ name: 'Carburant', fuel: true, capacityL: 126 }] } }), 126);
        assert.equal(fuelCapacityOf({ wb: { stations: [{ name: 'Carburant', fuel: true, maxKg: 119 }] } }), 119, 'fiche enregistrée avant le renommage');
    });
});

describe('P3-B · calculs, suite (audit 07/11)', () => {
    test('Audit 07/11, C-13 : surconsommation de montée seulement si la fiche a vario et conso de montée', async () => {
        const { climbExtraFuelL } = await import('../js/flight-planner.js');
        assert.equal(climbExtraFuelL({ cruiseAltFt: 3500, depElevFt: 500, climbFpm: 600, climbBurnLph: 30, fuelBurnLph: 18 }), 1);
        assert.equal(climbExtraFuelL({ cruiseAltFt: 3500, depElevFt: 500, fuelBurnLph: 18 }), 0);
    });
    test('Audit 07/11, C-12 : carburant au litre supérieur (0,1 L), temps à la minute supérieure', async () => {
        const { ceil1, ceilMin, computeFuel } = await import('../js/flight-planner.js');
        assert.equal(ceil1(11.51), 11.6);
        assert.equal(ceil1(11.5), 11.5);
        assert.equal(ceilMin(18.01), 19);
        const f = computeFuel(30, 25, 30, 15);
        assert.equal(f.totalL, ceil1((30 + 30 + 15) / 60 * 25));
    });
    test('Audit 07/11, C-12 : distances nécessaires au plafond, disponibles au plancher', async () => {
        const { ftToMNeed, ftToMAvail } = await import('../js/takeoff-performance.js');
        assert.equal(ftToMNeed(1000), 305);
        assert.equal(ftToMAvail(1000), 304);
    });
    test('Audit 07/11, C-10 : déclinaison du tronçon = moyenne départ / arrivée', async () => {
        const { legDeclination } = await import('../js/flight-planner.js');
        assert.equal(legDeclination(-1, -3), -2);
        assert.equal(legDeclination(null, 2), 2);
    });
});
