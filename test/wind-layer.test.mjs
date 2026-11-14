import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { accelererHorloge } from './aide-horloge.mjs';
// Relances et espacement des requêtes : attentes écoulées en temps virtuel.
accelererHorloge();
import { buildWindGrid, windLayerAltFt, fetchWindGrid } from '../js/wind-layer.js';

describe('buildWindGrid (grille flèches de vent — pas adaptatif)', () => {
    test('COUVERTURE TOTALE de la vue : dernier point = coin NE', () => {
        const pts = buildWindGrid(46.8, -5.5, 48.9, -1.2);
        const last = pts[pts.length - 1];
        assert.ok(Math.abs(last.lat - 48.9) < 0.15, `dernier lat ${last.lat} ≈ 48,9`);
        assert.ok(Math.abs(last.lon - (-1.2)) < 0.15, `dernier lon ${last.lon} ≈ -1,2`);
        assert.ok(pts.length >= 40 && pts.length <= 96, `nb : ${pts.length}`);
    });

    test('vue France entière : couvre aussi, ~28-49 flèches', () => {
        const pts = buildWindGrid(42.5, -5.5, 51.2, 8.5);
        const last = pts[pts.length - 1];
        assert.ok(Math.abs(last.lat - 51.2) < 1.5 && Math.abs(last.lon - 8.5) < 1.5, `NE : ${JSON.stringify(last)}`);
        assert.ok(pts.length <= 96);
    });

    test('zoom serré : grille fine', () => {
        const pts = buildWindGrid(47.5, -3.0, 47.9, -2.4);
        assert.ok(pts.length >= 40, `${pts.length} flèches en zoom serré`);
    });

    test('garde-fou : plafonnée à maxPoints', () => {
        assert.ok(buildWindGrid(40, -10, 55, 15).length <= 96);
    });

    test('windLayerAltFt : repli 2000 ft sans plan ni saisie', () => {
        assert.equal(windLayerAltFt(), 2000);
    });

    test('fetchWindGrid : UNE requête multi-points → flèches exploitables (réseau simulé, D2 audit 25/10)', async () => {
        const { _clearCache } = await import('../js/winds-aloft.js');
        _clearCache();
        const h = (k) => new Date(Math.floor(Date.now() / 3600e3) * 3600e3 + k * 3600e3).toISOString().slice(0, 13) + ':00';
        const LOC = (kmh, dir) => ({ hourly: {
            time: [h(-1), h(0), h(1)],
            windspeed_1000hPa: [kmh, kmh, kmh], winddirection_1000hPa: [dir, dir, dir],
            windspeed_925hPa: [kmh * 1.5, kmh * 1.5, kmh * 1.5], winddirection_925hPa: [dir, dir, dir],
            windspeed_850hPa: [kmh * 2, kmh * 2, kmh * 2], winddirection_850hPa: [dir, dir, dir],
        } });
        const pts = buildWindGrid(47.4, -3.2, 48.0, -2.4);
        const orig = globalThis.fetch;
        let appels = 0;
        globalThis.fetch = async () => { appels++; return { ok: true, status: 200, json: async () => pts.map((_, i) => LOC(20 + i, 250)) }; };
        try {
            const r = await fetchWindGrid(pts, 2000);
            assert.equal(appels, 1, 'une seule requête HTTP');
            assert.ok(Array.isArray(r) && r.length >= 4, `${r?.length} flèches`);
            for (const w of r.slice(0, 3)) {
                assert.ok(Number.isFinite(w.speedKt) && w.speedKt > 0 && w.speedKt < 250, `speed ${w.speedKt}`);
                assert.equal(w.dir, 250);
            }
        } finally { globalThis.fetch = orig; }
    });

    test('fetchWindGrid : panne réseau → null, sans exception', async () => {
        const { _clearCache } = await import('../js/winds-aloft.js');
        _clearCache();
        const orig = globalThis.fetch, warn = console.warn;
        globalThis.fetch = async () => { throw new Error('réseau coupé'); };
        console.warn = () => {};
        try {
            assert.equal(await fetchWindGrid(buildWindGrid(43.1, 5.1, 43.7, 5.9), 2000), null, 'grille hors cache');
        } finally { globalThis.fetch = orig; console.warn = warn; }
    });

    test('fetchWindGrid : entrées invalides → null', async () => {
        assert.equal(await fetchWindGrid([], 2000), null);
        assert.equal(await fetchWindGrid(null, 2000), null);
    });
});
