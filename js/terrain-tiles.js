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
        let bmp = _tileCache.get(key);
        if (!bmp) {
            const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${key}.png`,
                { signal: AbortSignal.timeout(10000) });
            if (!res.ok) throw new Error(`tuile ${key} HTTP ${res.status}`);
            bmp = await createImageBitmap(await res.blob());
            if (_tileCache.size > 120) _tileCache.clear();
            _tileCache.set(key, bmp);
        }
        const canvas = typeof OffscreenCanvas !== 'undefined'
            ? new OffscreenCanvas(TILE, TILE)
            : Object.assign(document.createElement('canvas'), { width: TILE, height: TILE });
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(bmp, 0, 0);
        pixels.set(cle, ctx.getImageData(0, 0, TILE, TILE).data);
    }));
    const lire = (gx, gy) => {
        const tx = Math.floor(gx / TILE), ty = Math.floor(gy / TILE);
        const data = pixels.get(`${tx}/${ty}`);
        if (!data) return -Infinity;
        const i = ((gy - ty * TILE) * TILE + (gx - tx * TILE)) * 4;
        return _decodeTerrarium(data[i], data[i + 1], data[i + 2]);
    };
    return ok.map(p => Math.round(maxQuatrePixels(lire, _lonToTileX(p.lon, z) * TILE, _latToTileY(p.lat, z) * TILE)));
}
