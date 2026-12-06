import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { _decodeTerrarium, _lonToTileX, _latToTileY } from '../js/terrain-tiles.js';

describe('terrain-tiles : codage Terrarium', () => {
    test('formule (R×256 + G + B/256) − 32768 : altitudes de référence', () => {
        assert.equal(_decodeTerrarium(128, 0, 0), 0);
        assert.equal(_decodeTerrarium(129, 0, 0), 256);
        assert.ok(Math.abs(_decodeTerrarium(127, 255, 255) - (-256 + 255 + 255 / 256)) < 1e-9);
        assert.equal(_decodeTerrarium(146, 201, 0), 37577 - 32768);
    });
});

describe('terrain-tiles : Mercator slippy', () => {
    test('longitude → X : 0° au centre du monde (z=1 → X=1), ±180 aux bords', () => {
        assert.ok(Math.abs(_lonToTileX(0, 1) - 1) < 1e-9);
        assert.ok(Math.abs(_lonToTileX(-180, 1)) < 1e-9);
        assert.ok(Math.abs(_lonToTileX(180, 2) - 4) < 1e-9);
    });
    test('latitude → Y : monotone décroissante, clampée aux pôles web-Mercator', () => {
        assert.ok(_latToTileY(50, 8) < _latToTileY(40, 8), 'plus au nord → Y plus petit');
        const yPole = _latToTileY(999, 4);
        const yMax = _latToTileY(85.051129, 4);
        assert.ok(Math.abs(yPole - yMax) < 1e-6, 'clamp à ±85,051129°');
    });
    test('France (Vannes) : tuiles z=11 cohérentes avec la grille mondiale', () => {
        const x = _lonToTileX(-2.76, 11), y = _latToTileY(47.65, 11);
        assert.ok(x > 1005 && x < 1012, `X plausible (${x})`);
        assert.ok(y > 710 && y < 718, `Y plausible (${y})`);
    });
});

describe('Audit 06/12, P3 : relief Terrarium prudent', () => {
    test('le point prend le plus haut des quatre pixels voisins, pas une moyenne', async () => {
        const { maxQuatrePixels } = await import('../js/terrain-tiles.js');
        const grille = { '10/20': 100, '11/20': 900, '10/21': 200, '11/21': 300 };
        assert.equal(maxQuatrePixels((x, y) => grille[`${x}/${y}`], 10.1, 20.1), 900);
    });
    test('longue route en diagonale : seules les tuiles touchées comptent, le zoom reste fin', async () => {
        const { zoomPourTuiles } = await import('../js/terrain-tiles.js');
        const pts = Array.from({ length: 300 }, (_, i) => ({ lat: 43 + i * 0.02, lon: -1 + i * 0.025 }));
        const { z, tuiles } = zoomPourTuiles(pts);
        assert.ok(tuiles.length <= 40);
        assert.ok(z >= 8, `zoom ${z}`);
    });
});
