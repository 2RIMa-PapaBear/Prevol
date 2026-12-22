import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { accelererHorloge } from './aide-horloge.mjs';
// Relances et espacement des requêtes : attentes écoulées en temps virtuel.
accelererHorloge();
import { windLayerAltFt, fetchWindGrid, suiteChargement } from '../js/wind-layer.js';
import { grilleVent } from '../js/barbules.js';

describe('couche de vent de la carte', () => {
    test('windLayerAltFt : repli 2000 ft sans plan ni saisie', () => {
        assert.equal(windLayerAltFt(), 2000);
    });

    test('fetchWindGrid : UNE requête multi-points → vents exploitables (réseau simulé, D2 audit 25/10)', async () => {
        const { _clearCache } = await import('../js/winds-aloft.js');
        _clearCache();
        const h = (k) => new Date(Math.floor(Date.now() / 3600e3) * 3600e3 + k * 3600e3).toISOString().slice(0, 13) + ':00';
        const LOC = (kmh, dir) => ({ hourly: {
            time: [h(-1), h(0), h(1)],
            windspeed_1000hPa: [kmh, kmh, kmh], winddirection_1000hPa: [dir, dir, dir],
            windspeed_925hPa: [kmh * 1.5, kmh * 1.5, kmh * 1.5], winddirection_925hPa: [dir, dir, dir],
            windspeed_850hPa: [kmh * 2, kmh * 2, kmh * 2], winddirection_850hPa: [dir, dir, dir],
        } });
        const pts = grilleVent({ sud: 47.4, ouest: -3.2, nord: 48.0, est: -2.4 }, 9);
        const orig = globalThis.fetch;
        let appels = 0, adresse = '';
        globalThis.fetch = async (u) => { appels++; adresse = String(u); return { ok: true, status: 200, json: async () => pts.map((_, i) => LOC(20 + i, 250)) }; };
        try {
            const r = await fetchWindGrid(pts, 2000);
            assert.equal(appels, 1, 'une seule requête HTTP');
            assert.match(adresse, /start_hour=/, 'requête allégée');
            assert.equal(adresse.match(/windspeed_/g).length, 4);
            assert.ok(Array.isArray(r) && r.length >= 4, `${r?.length} points`);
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
            assert.equal(await fetchWindGrid(grilleVent({ sud: 43.1, ouest: 5.1, nord: 43.7, est: 5.9 }, 9), 2000), null, 'grille hors cache');
        } finally { globalThis.fetch = orig; console.warn = warn; }
    });

    test('vent absent ou incomplet : annoncé, puis redemandé sans toucher à la carte', () => {
        assert.equal(suiteChargement(0, 110, 110, true), null);
        assert.deepEqual(suiteChargement(0, 36, 110, true), { attente: 30e3, message: 'Vent incomplet, nouvel essai dans 30 s' });
        assert.deepEqual(suiteChargement(0, 0, 110, false), { attente: 30e3, message: 'Wind unavailable, retrying in 30 s' });
        assert.deepEqual(suiteChargement(12400, 36, 110, true), { attente: 12400, message: 'Vent complété dans 13 s' });
    });

    test('fetchWindGrid : entrées invalides → null', async () => {
        assert.equal(await fetchWindGrid([], 2000), null);
        assert.equal(await fetchWindGrid(null, 2000), null);
    });
});
