const TILE = 256;
const MAX_TILES = 40;
const BASE_ZOOM = 11;
export function _lonToTileX(lon, z) {
    return (lon + 180) / 360 * 2 ** z;
}
export function _latToTileY(lat, z) {
    const r = (Math.PI / 180) * Math.max(-85.051129, Math.min(85.051129, lat));
    return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z;
}
export function _decodeTerrarium(r, g, b) {
    return (r * 256 + g + b / 256) - 32768;
}

const _paeth = (a, b, c) => {
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : (pb <= pc ? b : c);
};
async function _inflate(octets) {
    const flux = new Blob([octets]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(flux).arrayBuffer());
}
export async function decoderPng(tampon) {
    const o = new Uint8Array(tampon);
    const sig = [137, 80, 78, 71, 13, 10, 26, 10];
    if (o.length < 8 || sig.some((v, i) => o[i] !== v)) throw new Error('PNG invalide');
    const dv = new DataView(o.buffer, o.byteOffset, o.byteLength);
    let w = 0, h = 0, prof = 0, type = 0, entrelace = 0, palette = null;
    const idat = [];
    for (let p = 8; p + 8 <= o.length;) {
        const lg = dv.getUint32(p), nom = String.fromCharCode(o[p + 4], o[p + 5], o[p + 6], o[p + 7]);
        const d = o.subarray(p + 8, p + 8 + lg);
        if (nom === 'IHDR') { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); prof = d[8]; type = d[9]; entrelace = d[12]; }
        else if (nom === 'PLTE') palette = d;
        else if (nom === 'IDAT') idat.push(d);
        else if (nom === 'IEND') break;
        p += 12 + lg;
    }
    const canaux = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
    if (prof !== 8 || !canaux || entrelace || !w || !h || (type === 3 && !palette)) throw new Error('PNG non pris en charge');
    const total = idat.reduce((s, d) => s + d.length, 0);
    const z = new Uint8Array(total);
    let k = 0;
    for (const d of idat) { z.set(d, k); k += d.length; }
    const brut = await _inflate(z);
    const ligne = w * canaux;
    if (brut.length < h * (ligne + 1)) throw new Error('PNG tronqué');
    const px = new Uint8Array(h * ligne);
    for (let y = 0; y < h; y++) {
        const f = brut[y * (ligne + 1)], src = y * (ligne + 1) + 1, dst = y * ligne;
        for (let x = 0; x < ligne; x++) {
            const a = x >= canaux ? px[dst + x - canaux] : 0;
            const b = y ? px[dst - ligne + x] : 0;
            const c = y && x >= canaux ? px[dst - ligne + x - canaux] : 0;
            const v = brut[src + x];
            px[dst + x] = (f === 0 ? v : f === 1 ? v + a : f === 2 ? v + b : f === 3 ? v + ((a + b) >> 1) : v + _paeth(a, b, c)) & 255;
        }
    }
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
        if (type === 3) { const j = px[i] * 3; rgba[i * 4] = palette[j]; rgba[i * 4 + 1] = palette[j + 1]; rgba[i * 4 + 2] = palette[j + 2]; }
        else if (canaux >= 3) { rgba[i * 4] = px[i * canaux]; rgba[i * 4 + 1] = px[i * canaux + 1]; rgba[i * 4 + 2] = px[i * canaux + 2]; }
        else { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = px[i * canaux]; }
        rgba[i * 4 + 3] = 255;
    }
    return { largeur: w, hauteur: h, rgba };
}
async function _pixelsParCanvas(blob) {
    const bmp = await createImageBitmap(blob);
    const canvas = typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(TILE, TILE)
        : Object.assign(document.createElement('canvas'), { width: TILE, height: TILE });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    return ctx.getImageData(0, 0, TILE, TILE).data;
}
async function _pixelsTuile(blob) {
    try {
        const png = await decoderPng(await blob.arrayBuffer());
        if (png.largeur === TILE && png.hauteur === TILE) return png.rgba;
    } catch {  }
    return _pixelsParCanvas(blob);
}

const _tileCache = new Map();
// Seules les tuiles touchées par les points sont lues (et non tout le rectangle de la route) : une longue
// route en diagonale garde un zoom fin. Chaque point prend le plus haut des quatre pixels qui l'entourent,
// jamais une moyenne : l'interpolation arrondissait les sommets, dans le sens défavorable (audit du 06/12/2026).
export function zoomPourTuiles(points, maxTuiles = MAX_TILES, zMax = BASE_ZOOM, zMin = 6) {
    for (let z = zMax; ; z--) {
        const set = new Set();
        for (const p of points) {
            const gx = _lonToTileX(p.lon, z) * TILE, gy = _latToTileY(p.lat, z) * TILE;
            for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
                set.add(`${Math.floor((Math.floor(gx) + dx) / TILE)}/${Math.floor((Math.floor(gy) + dy) / TILE)}`);
            }
        }
        if (set.size <= maxTuiles || z <= zMin) return { z, tuiles: [...set] };
    }
}
export function maxQuatrePixels(lire, gx, gy) {
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    return Math.max(lire(x0, y0), lire(x0 + 1, y0), lire(x0, y0 + 1), lire(x0 + 1, y0 + 1));
}
export async function sampleElevationsTerrarium(points) {
    const ok = (points || []).filter(p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon));
    if (!ok.length) return null;
    const { z, tuiles } = zoomPourTuiles(ok);
    const pixels = new Map();
    await Promise.all(tuiles.map(async (cle) => {
        const key = `${z}/${cle}`;
        let data = _tileCache.get(key);
        if (!data) {
            const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${key}.png`,
                { signal: AbortSignal.timeout(10000) });
            if (!res.ok) throw new Error(`tuile ${key} HTTP ${res.status}`);
            data = await _pixelsTuile(await res.blob());
            if (_tileCache.size > 120) _tileCache.clear();
            _tileCache.set(key, data);
        }
        pixels.set(cle, data);
    }));
    const lire = (gx, gy) => {
        const tx = Math.floor(gx / TILE), ty = Math.floor(gy / TILE);
        const data = pixels.get(`${tx}/${ty}`);
        if (!data) return -Infinity;
        const i = ((gy - ty * TILE) * TILE + (gx - tx * TILE)) * 4;
        // SERA.5005 f) 2) : hauteur au-dessus du sol ou de l'eau, un fond marin compte donc pour 0.
        return Math.max(0, _decodeTerrarium(data[i], data[i + 1], data[i + 2]));
    };
    return ok.map(p => Math.round(maxQuatrePixels(lire, _lonToTileX(p.lon, z) * TILE, _latToTileY(p.lat, z) * TILE)));
}
