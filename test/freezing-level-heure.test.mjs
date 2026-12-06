import { test } from 'node:test';
import assert from 'node:assert/strict';
import { valeurHoraireProche } from '../js/freezing-level.js';

test('Audit 06/12, P3 : isotherme 0 °C pris à l\'heure du vol, jamais au-delà de 90 min', () => {
    const hourly = {
        time: ['2026-12-07T08:00', '2026-12-07T09:00', '2026-12-07T10:00'],
        freezing_level_height: [800, 900, 1200],
    };
    assert.equal(valeurHoraireProche(hourly, Date.UTC(2026, 11, 7, 9, 20), 'freezing_level_height'), 900);
    assert.equal(valeurHoraireProche(hourly, Date.UTC(2026, 11, 7, 10, 40), 'freezing_level_height'), 1200);
    assert.equal(valeurHoraireProche(hourly, Date.UTC(2026, 11, 7, 14), 'freezing_level_height'), null);
});
