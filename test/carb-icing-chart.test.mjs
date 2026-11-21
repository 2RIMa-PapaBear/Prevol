import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { carbIcingChartSvg, pointDeRoseePourHumidite, COULEURS_ZONES_CARBU } from '../js/carb-icing-chart.js';
import { ZONES_GIVRAGE_CARBU, evaluateCarbIcing } from '../js/carb-icing.js';

// Diagramme AESA repris par la FFA (docs/2022-12-RP Temps d'hiver.pdf), dessiné dans la fenêtre Givrage.
describe('carb-icing-chart — diagramme T / point de rosée', () => {
    test('les quatre zones sont dessinées, de la moins sévère à la plus sévère, avec leur couleur', () => {
        const { svg } = carbIcingChartSvg({});
        const ordre = [...svg.matchAll(/data-zone="(\w+)" fill="(#[0-9A-F]{6})"/g)].map(m => [m[1], m[2]]);
        assert.deepEqual(ordre.map(o => o[0]), ['light', 'descent', 'moderate', 'serious']);
        for (const [lvl, coul] of ordre) assert.equal(coul, COULEURS_ZONES_CARBU[lvl]);
        assert.equal(ordre.length, ZONES_GIVRAGE_CARBU.length);
    });

    test('sans point de rosée, aucun point n\'est placé', () => {
        const r = carbIcingChartSvg({ t: 10, td: null });
        assert.equal(r.niveau, null);
        assert.doesNotMatch(r.svg, /cic-point"/);
    });

    test('le point porte la situation et le même niveau que le bandeau Givrage', () => {
        for (const [t, td] of [[10, 10], [5, 0], [20, 5], [30, 10], [-15, -20]]) {
            const r = carbIcingChartSvg({ t, td, lang: 'fr' });
            assert.equal(r.niveau, evaluateCarbIcing(t, td).level, `${t}/${td}`);
            assert.match(r.svg, new RegExp(`data-t="${t}" data-td="${td}"`));
            assert.equal(r.horsEchelle, false);
        }
    });

    test('le point est à la même échelle sur les deux axes : (10, 10) est sur la droite de saturation', () => {
        const { svg } = carbIcingChartSvg({ t: 10, td: 10 });
        const satur = svg.match(/class="cic-satur" x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/).slice(1).map(Number);
        const [cx, cy] = svg.match(/cic-point-disque" cx="([\d.]+)" cy="([\d.]+)"/).slice(1).map(Number);
        const pente = (satur[3] - satur[1]) / (satur[2] - satur[0]);
        assert.ok(Math.abs(satur[1] + pente * (cx - satur[0]) - cy) < 0.5);
    });

    test('un point hors de l\'échelle est placé sur le bord et signalé', () => {
        const r = carbIcingChartSvg({ t: 45, td: 10, lang: 'en' });
        assert.equal(r.horsEchelle, true);
        assert.match(r.svg, /off scale/);
    });

    test('lignes d\'humidité relative : 100 % sur la saturation, 50 % à 20 °C vers 9 °C de rosée', () => {
        assert.ok(Math.abs(pointDeRoseePourHumidite(15, 100) - 15) < 1e-9);
        assert.ok(Math.abs(pointDeRoseePourHumidite(20, 50) - 9.3) < 0.2);
    });
});
