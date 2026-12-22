import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ZONES_GIVRAGE_CARBU, evaluateCarbIcing, carbIcingReason } from '../js/carb-icing.js';

// Points lus sur le diagramme AESA repris par la FFA (docs/2022-12-RP Temps d'hiver.pdf).
describe('carb-icing — zones du diagramme AESA / FFA (T, point de rosée)', () => {
    const niveau = (t, td) => evaluateCarbIcing(t, td).level;

    test('zone bleue, SÉVÈRE QUELLE QUE SOIT LA PUISSANCE : de 0 à 16 °C environ, écart jusqu\'à 7,5 °C', () => {
        for (const [t, td] of [[0, 0], [4, 2], [5, 0], [10, 5], [10, 3], [12, 8], [14, 10], [15, 10], [15, 15]])
            assert.equal(niveau(t, td), 'serious', `${t}/${td}`);
    });

    test('zone verte, MODÉRÉ EN CROISIÈRE ET SÉVÈRE EN DESCENTE : autour de la zone bleue, jusqu\'à 26 °C', () => {
        for (const [t, td] of [[-2, -2], [3, -1], [10, 1], [16, 16], [16, 10], [18, 12], [20, 8], [24, 14], [25, 18]])
            assert.equal(niveau(t, td), 'moderate', `${t}/${td}`);
    });

    test('zone jaune, SÉVÈRE EN DESCENTE : jusqu\'à 32 °C', () => {
        for (const [t, td] of [[-5, -5], [0, -4], [10, -1], [20, 5], [24, 8], [28, 15], [30, 20], [26, 26]])
            assert.equal(niveau(t, td), 'descent', `${t}/${td}`);
    });

    test('zone orange, LÉGER : de −13 à 37 °C', () => {
        for (const [t, td] of [[-12, -13], [-6, -9], [0, -8], [10, -4], [20, 1], [30, 10], [30, 28], [34, 22], [36, 20]])
            assert.equal(niveau(t, td), 'light', `${t}/${td}`);
    });

    test('hors zone, FAIBLE OU NUL : air très froid, air sec ou très chaud', () => {
        for (const [t, td] of [[-16, -16], [-14, -16], [-5, -12], [10, -10], [20, -1], [30, 5], [32, 31], [38, 20]])
            assert.equal(niveau(t, td), 'none', `${t}/${td}`);
    });

    test('zones emboîtées : chaque zone tient dans la moins sévère suivante', () => {
        assert.deepEqual(ZONES_GIVRAGE_CARBU.map(z => z.level), ['serious', 'moderate', 'descent', 'light']);
        const bornes = (bords, t) => {
            const i = Math.max(1, bords.findIndex(b => b[0] >= t));
            const [t0, bas0, haut0] = bords[i - 1], [t1, bas1, haut1] = bords[i];
            const k = (t - t0) / (t1 - t0);
            return [bas0 + k * (bas1 - bas0), haut0 + k * (haut1 - haut0)];
        };
        for (let i = 0; i < ZONES_GIVRAGE_CARBU.length - 1; i++) {
            const dedans = ZONES_GIVRAGE_CARBU[i], dehors = ZONES_GIVRAGE_CARBU[i + 1];
            for (const [t, bas, haut] of dedans.bords) {
                assert.ok(bas <= haut && haut <= t, `${dedans.level} à ${t} °C : bornes dans l'ordre, sous la saturation`);
                const [basDehors, hautDehors] = bornes(dehors.bords, t);
                assert.ok(bas >= basDehors && haut <= hautDehors + 1e-9, `${dedans.level} à ${t} °C dans ${dehors.level}`);
            }
        }
    });

    test('structure du résultat : niveau et écart arrondi au 1/10, sans température de carburateur estimée', () => {
        assert.deepEqual(evaluateCarbIcing(10, 7.25), { level: 'serious', spread: 2.8 });
        assert.equal(evaluateCarbIcing(10, 0).spread, 10);
    });

    test('entrées invalides ou point de rosée au-dessus de la température → null', () => {
        assert.equal(evaluateCarbIcing(null, 5), null);
        assert.equal(evaluateCarbIcing(10, null), null);
        assert.equal(evaluateCarbIcing(NaN, 5), null);
        assert.equal(evaluateCarbIcing(10, '5'), null);
        assert.equal(evaluateCarbIcing(undefined, undefined), null);
        assert.equal(evaluateCarbIcing(10, 11), null);
    });
});

describe('carb-icing — raison du verdict GO/NO-GO', () => {

    test('zone sévère à toutes puissances → PRUDENCE avec T et écart', () => {
        const r = carbIcingReason(10, 7, true);
        assert.equal(r.level, 'caution');
        assert.equal(r.icon, 'snowflake');
        assert.match(r.text, /Givrage carburateur sévère à toutes puissances \(T 10 °C, écart 3 °C\)/);
        assert.match(carbIcingReason(10, 7, false).text, /^Serious carburettor icing at any power \(OAT 10 °C, spread 3 °C\)/);
    });

    test('AESA, « Piston Engine Icing » [R94] : zones verte, jaune, orange, hors zone ou entrées invalides → pas de raison', () => {
        assert.equal(carbIcingReason(10, 2.4, true)?.level, 'caution', 'bord bas de la zone bleue');
        assert.equal(carbIcingReason(10, 2.3, true), null);
        assert.equal(carbIcingReason(16, 12.5, true)?.level, 'caution', 'bord droit de la zone bleue');
        assert.equal(carbIcingReason(16.1, 12.5, true), null);
        assert.equal(carbIcingReason(18, 12, true), null, 'modéré en croisière, sévère en descente');
        assert.equal(carbIcingReason(20, 5, true), null, 'sévère en descente');
        assert.equal(carbIcingReason(30, 10, true), null, 'léger');
        assert.equal(carbIcingReason(10, -10, true), null, 'nul');
        assert.equal(carbIcingReason(null, 5, true), null);
    });
});
