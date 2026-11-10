import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { CARB_DROP_MIN_C, CARB_DROP_MAX_C, estimateCarbTempC, evaluateCarbIcing, carbIcingReason } from '../js/carb-icing.js';

describe('carb-icing — température carburateur estimée', () => {

    test('estimateCarbTempC : OAT − [20 ; 35] °C (chute vaporisation + détente)', () => {
        assert.equal(CARB_DROP_MIN_C, 20);
        assert.equal(CARB_DROP_MAX_C, 35);
        assert.deepEqual(estimateCarbTempC(10), { min: -25, max: -10 });
        assert.deepEqual(estimateCarbTempC(0), { min: -35, max: -20 });
        assert.deepEqual(estimateCarbTempC(30), { min: -5, max: 10 });
    });

    test('estimateCarbTempC : entrées non numériques → null', () => {
        assert.equal(estimateCarbTempC('10'), null);
        assert.equal(estimateCarbTempC(NaN), null);
        assert.equal(estimateCarbTempC(null), null);
        assert.equal(estimateCarbTempC(undefined), null);
    });
});

describe('carb-icing — zones de l\'abaque (T, écart S = T − Td)', () => {

    test('zone SÉVÈRE À TOUTES PUISSANCES : bornes exactes des trois branches', () => {
        assert.equal(evaluateCarbIcing(-15, -23).level, 'serious');
        assert.equal(evaluateCarbIcing(0, -8).level, 'serious');
        assert.equal(evaluateCarbIcing(5, 0).level, 'serious');
        assert.equal(evaluateCarbIcing(12, 9).level, 'serious');
    });

    test('zone SÉVÈRE EN DESCENTE : bornes exactes (T ≤ 20, S ≤ 12 ; T ≤ 25, S ≤ 4)', () => {
        assert.equal(evaluateCarbIcing(10, 0).level, 'descent');
        assert.equal(evaluateCarbIcing(20, 8).level, 'descent');
        assert.equal(evaluateCarbIcing(25, 21).level, 'descent');
        assert.equal(evaluateCarbIcing(0, -8.1).level, 'descent');
    });

    test('zone LÉGER / À SURVEILLER : marge autour des zones sévères', () => {
        assert.equal(evaluateCarbIcing(-15, -23.5).level, 'light');
        assert.equal(evaluateCarbIcing(28, 24).level, 'light');
        assert.equal(evaluateCarbIcing(30, 20).level, 'light');
    });

    test('zone FAIBLE OU NUL : air très froid, air sec ou très chaud', () => {
        assert.equal(evaluateCarbIcing(-16, -16).level, 'none');
        assert.equal(evaluateCarbIcing(10, -10).level, 'none');
        assert.equal(evaluateCarbIcing(31, 31).level, 'none');
    });

    test('structure du résultat : spread arrondi au 1/10, bornes T° carbu', () => {
        const r = evaluateCarbIcing(10, 7.25);
        assert.equal(r.level, 'serious', 'S = 2,75 ≤ 3 et 0 < 10 ≤ 12');
        assert.equal(r.spread, 2.8);
        assert.equal(r.carbMin, -25, '10 − 35');
        assert.equal(r.carbMax, -10, '10 − 20');
        assert.equal(evaluateCarbIcing(10, 0).spread, 10);
    });

    test('entrées invalides → null', () => {
        assert.equal(evaluateCarbIcing(null, 5), null);
        assert.equal(evaluateCarbIcing(10, null), null);
        assert.equal(evaluateCarbIcing(NaN, 5), null);
        assert.equal(evaluateCarbIcing(10, '5'), null);
        assert.equal(evaluateCarbIcing(undefined, undefined), null);
    });
});

describe('carb-icing — raison du verdict GO/NO-GO', () => {

    test('zone sévère à toutes puissances → PRUDENCE avec T et écart', () => {
        const r = carbIcingReason(10, 7, true);
        assert.equal(r.level, 'caution');
        assert.equal(r.icon, 'snowflake');
        assert.match(r.text, /Givrage carburateur sévère à toutes puissances \(T 10 °C, écart 3 °C ; borne prudente Prévol\)/);
        assert.match(carbIcingReason(10, 7, false).text, /^Serious carburettor icing at any power \(OAT 10 °C, spread 3 °C; Prévol conservative bound\)/);
    });

    test('zones descente, léger, nul ou entrées invalides → pas de raison', () => {
        assert.equal(carbIcingReason(10, 0, true), null, 'sévère en descente');
        assert.equal(carbIcingReason(30, 20, true), null, 'léger');
        assert.equal(carbIcingReason(10, -10, true), null, 'nul');
        assert.equal(carbIcingReason(null, 5, true), null);
    });
});
