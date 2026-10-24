import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateIcingRisk } from '../js/freezing-level.js';

describe('freezing-level — entrées invalides et rétro-compatibilité', () => {

    test('entrées invalides → null (isotherme absente ou nuageStr vide)', () => {
        assert.equal(evaluateIcingRisk(null, 'BKN010'), null);
        assert.equal(evaluateIcingRisk(NaN, 'BKN010'), null);
        assert.equal(evaluateIcingRisk(3000, ''), null);
        assert.equal(evaluateIcingRisk(3000, null), null);
    });

    test('sans données thermo NI plafond exploitable → null (comportement historique)', () => {
        assert.equal(evaluateIcingRisk(5000, 'SKC'), null);
        assert.equal(evaluateIcingRisk(5000, 'CAVOK'), null);
    });
});

describe('freezing-level — analyse thermodynamique T / Td', () => {

    test('conversion m → ft : 2500 m × 3,28084 = 8202,10 → libellé « 8202 ft »', () => {
        const r = evaluateIcingRisk(8202, 'SKC', 10, null);
        assert.equal(r.level, 'ok');
        assert.equal(r.message, 'Isotherme 0°C à 8202 ft — pas de risque détecté');
    });

    test('zone critique −2..+2 °C : danger en nuage, danger saturé, caution sinon', () => {
        const d = evaluateIcingRisk(3000, 'BKN010', 0, null);
        assert.equal(d.level, 'danger');
        assert.equal(d.message, 'GIVRAGE PROBABLE — T 0°C');
        const s = evaluateIcingRisk(3000, 'SKC', 1, -1);
        assert.equal(s.level, 'danger');
        assert.equal(s.message, 'GIVRAGE PROBABLE — T 1°C, Td -1°C');
        const c = evaluateIcingRisk(3000, 'SKC', 1, -4);
        assert.equal(c.level, 'caution');
        assert.equal(c.message, 'Risque de givrage — T 1°C, Td -4°C');
    });

    test('air très sec (spread > 5 °C) : ok même dans la zone critique', () => {
        const r = evaluateIcingRisk(3000, 'BKN010', 0, -8);
        assert.equal(r.level, 'ok');
        assert.equal(r.message, 'Isotherme 0°C à 3000 ft — plafond sous l\'isotherme');
    });

    test('zone modérée −15..−2 °C : caution en nuage, ok sinon ; hors zone → ok', () => {
        const n = evaluateIcingRisk(3000, 'BKN010', -10, null);
        assert.equal(n.level, 'caution');
        assert.equal(n.message, 'Risque de givrage — T -10°C');
        assert.equal(evaluateIcingRisk(3000, 'SKC', -10, null).level, 'ok');
        assert.equal(evaluateIcingRisk(3000, 'BKN010', -20, null).level, 'ok');
        assert.equal(evaluateIcingRisk(3000, 'BKN020', 10, null).level, 'ok');
    });
});

describe('freezing-level — approche plafond vs isotherme 0°C', () => {

    test('plafond au-dessus de l\'isotherme : marge < 2000 ft → danger, 2000 → caution', () => {
        const d = evaluateIcingRisk(800, 'BKN010', null, null);
        assert.equal(d.level, 'danger');
        assert.equal(d.message, 'GIVRAGE PROBABLE — plafond 1000 ft au-dessus de l\'isotherme 0°C (800 ft)');
        const c = evaluateIcingRisk(1000, 'BKN030', null, null);
        assert.equal(c.level, 'caution');
        assert.equal(c.message, 'Risque de givrage en nuage — Isotherme 0°C à 1000 ft');
    });

    test('plafond sous l\'isotherme : vol possible en air positif → ok', () => {
        const r = evaluateIcingRisk(5000, 'BKN010', null, null);
        assert.equal(r.level, 'ok');
        assert.equal(r.message, 'Isotherme 0°C à 5000 ft — plafond sous l\'isotherme');
    });

    test('fusion des approches : thermo danger prioritaire, thermo caution rehaussée', () => {
        const t = evaluateIcingRisk(800, 'BKN010', 0, 0);
        assert.equal(t.level, 'danger');
        assert.equal(t.message, 'GIVRAGE PROBABLE — T 0°C, Td 0°C');
        const m = evaluateIcingRisk(800, 'BKN010', -10, null);
        assert.equal(m.level, 'danger');
        assert.equal(m.message, 'GIVRAGE PROBABLE — plafond 1000 ft au-dessus de l\'isotherme 0°C (800 ft)');
    });
});

describe('freezing-level — isotherme HAUTE : hors altitudes VFR usuelles (pilote 30/09)', () => {

    test('isotherme 12000 ft + plafond au-dessus : PLUS de NO-GO givrage cellule', () => {
        const r = evaluateIcingRisk(12000, 'BKN120', null, null);
        assert.equal(r.level, 'ok');
        assert.equal(r.message, 'Isotherme 0°C à 12000 ft — air négatif hors altitudes VFR usuelles');
        const c = evaluateIcingRisk(12000, 'BKN150', null, null);
        assert.equal(c.level, 'ok');
        assert.equal(c.message, 'Isotherme 0°C à 12000 ft — air négatif hors altitudes VFR usuelles');
    });

    test('isotherme 10000 ft : dernier palier évalué (limite incluse), 10500 épargné', () => {
        const d = evaluateIcingRisk(10000, 'BKN110', null, null);
        assert.equal(d.level, 'danger');
        const o = evaluateIcingRisk(10500, 'BKN115', null, null);
        assert.equal(o.level, 'ok');
    });

    test('isotherme haute + T/Td au sol critiques : givrage CARBURATION conservé', () => {
        const r = evaluateIcingRisk(12000, 'BKN020', 0, 0);
        assert.equal(r.level, 'danger');
        assert.equal(r.message, 'GIVRAGE PROBABLE — T 0°C, Td 0°C');
        const ok = evaluateIcingRisk(12000, 'BKN020', 10, null);
        assert.equal(ok.level, 'ok');
        assert.equal(ok.message, 'Isotherme 0°C à 12000 ft — plafond sous l\'isotherme');
    });
});
