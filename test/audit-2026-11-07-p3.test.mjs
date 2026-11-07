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
