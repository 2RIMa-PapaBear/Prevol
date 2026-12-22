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

describe('Profil d’élévation : tuiles lues sans canvas', () => {
    const crcTable = Array.from({ length: 256 }, (_, n) => {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        return c >>> 0;
    });
    const crc = (b) => { let c = 0xFFFFFFFF; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
    const bloc = (nom, d) => {
        const t = Buffer.concat([Buffer.from(nom, 'ascii'), d]);
        const lg = Buffer.alloc(4); lg.writeUInt32BE(d.length);
        const c = Buffer.alloc(4); c.writeUInt32BE(crc(t));
        return Buffer.concat([lg, t, c]);
    };
    async function pngTerrarium(altM) {
        const { deflateSync } = await import('node:zlib');
        const W = 256, ligne = W * 3, px = Buffer.alloc(W * ligne);
        for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
            const v = altM(x, y) + 32768, i = y * ligne + x * 3;
            px[i] = Math.floor(v / 256); px[i + 1] = Math.floor(v) % 256; px[i + 2] = 0;
        }
        const brut = Buffer.alloc(W * (ligne + 1));
        for (let y = 0; y < W; y++) {
            const f = y % 5, o = y * (ligne + 1);
            brut[o] = f;
            for (let x = 0; x < ligne; x++) {
                const a = x >= 3 ? px[y * ligne + x - 3] : 0, b = y ? px[(y - 1) * ligne + x] : 0, c = y && x >= 3 ? px[(y - 1) * ligne + x - 3] : 0;
                const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
                const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : (pb <= pc ? b : c)][f];
                brut[o + 1 + x] = (px[y * ligne + x] - pred) & 255;
            }
        }
        const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4); ihdr[8] = 8; ihdr[9] = 2;
        return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloc('IHDR', ihdr), bloc('IDAT', deflateSync(brut)), bloc('IEND', Buffer.alloc(0))]);
    }

    test('le PNG Terrarium est décodé octet par octet, les cinq filtres de ligne compris', async () => {
        const { decoderPng } = await import('../js/terrain-tiles.js');
        const png = await decoderPng(await pngTerrarium((x, y) => 300 + x * 7 + y * 3));
        for (const [x, y] of [[0, 0], [10, 1], [77, 2], [128, 3], [255, 4], [200, 255]]) {
            const i = (y * 256 + x) * 4;
            assert.equal(_decodeTerrarium(png.rgba[i], png.rgba[i + 1], png.rgba[i + 2]), 300 + x * 7 + y * 3);
        }
    });

    test('l’altitude ne passe pas par un canvas, dont la relecture est bruitée par les protections anti-pistage (pics de 256 m)', async () => {
        const { sampleElevationsTerrarium } = await import('../js/terrain-tiles.js');
        const tuile = await pngTerrarium(() => 412);
        const fetchAvant = globalThis.fetch;
        const bitmapAvant = globalThis.createImageBitmap;
        globalThis.fetch = async () => new Response(tuile);
        globalThis.createImageBitmap = () => { throw new Error('canvas utilisé'); };
        try {
            const alt = await sampleElevationsTerrarium([{ lat: 47.65, lon: -2.76 }, { lat: 47.66, lon: -2.75 }]);
            assert.deepEqual(alt, [412, 412]);
        } finally {
            globalThis.fetch = fetchAvant;
            globalThis.createImageBitmap = bitmapAvant;
        }
    });

    test('Relief lu sous 0 ft : compté 0, une donnée absente reste absente', async () => {
        const { sampleElevationsTerrarium } = await import('../js/terrain-tiles.js');
        const fetchAvant = globalThis.fetch;
        const lire = async (altM, lons) => {
            const tuile = altM == null ? null : await pngTerrarium(() => altM);
            globalThis.fetch = async () => new Response(tuile, { status: tuile ? 200 : 404 });
            return sampleElevationsTerrarium(lons.map(lon => ({ lat: 50, lon })));
        };
        try {
            assert.deepEqual(await lire(-42, [-0.1]), [0]);
            assert.deepEqual(await lire(-3, [-1.1]), [0]);
            assert.deepEqual(await lire(12, [-2.1]), [12]);
            await assert.rejects(lire(null, [-0.1, -3.1]), /HTTP 404/);
        } finally { globalThis.fetch = fetchAvant; }
    });
});
