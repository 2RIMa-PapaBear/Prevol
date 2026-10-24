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
export async function sampleElevationsTerrarium(points) {
    const ok = (points || []).filter(p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon));
    if (!ok.length) return null;
    let z = BASE_ZOOM, tx0, tx1, ty0, ty1;
    for (;;) {
        const xs = ok.map(p => _lonToTileX(p.lon, z));
        const ys = ok.map(p => _latToTileY(p.lat, z));
        tx0 = Math.floor(Math.min(...xs)); tx1 = Math.floor(Math.max(...xs));
        ty0 = Math.floor(Math.min(...ys)); ty1 = Math.floor(Math.max(...ys));
        if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) <= MAX_TILES || z <= 6) break;
        z--;
    }

    const w = (tx1 - tx0 + 1) * TILE, h = (ty1 - ty0 + 1) * TILE;
    const canvas = typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(w, h)
        : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const jobs = [];
    for (let tx = tx0; tx <= tx1; tx++) {
        for (let ty = ty0; ty <= ty1; ty++) {
            jobs.push((async () => {
                const key = `${z}/${tx}/${ty}`;
                let bmp = _tileCache.get(key);
                if (!bmp) {
                    const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${key}.png`,
                        { signal: AbortSignal.timeout(10000) });
                    if (!res.ok) throw new Error(`tuile ${key} HTTP ${res.status}`);
                    bmp = await createImageBitmap(await res.blob());
                    if (_tileCache.size > 120) _tileCache.clear();
                    _tileCache.set(key, bmp);
                }
                ctx.drawImage(bmp, (tx - tx0) * TILE, (ty - ty0) * TILE);
            })());
        }
    }
    await Promise.all(jobs);
    const data = ctx.getImageData(0, 0, w, h).data;
    const px = (gx, gy) => {
        const x = Math.min(w - 1, Math.max(0, gx - tx0 * TILE));
        const y = Math.min(h - 1, Math.max(0, gy - ty0 * TILE));
        const i = (Math.round(y) * w + Math.round(x)) * 4;
        return _decodeTerrarium(data[i], data[i + 1], data[i + 2]);
    };
    const bilinear = (gx, gy) => {
        const x0 = Math.floor(gx - tx0 * TILE), y0 = Math.floor(gy - ty0 * TILE);
        const fx = gx - tx0 * TILE - x0, fy = gy - ty0 * TILE - y0;
        const v00 = px(tx0 * TILE + x0, ty0 * TILE + y0);
        const v10 = px(tx0 * TILE + x0 + 1, ty0 * TILE + y0);
        const v01 = px(tx0 * TILE + x0, ty0 * TILE + y0 + 1);
        const v11 = px(tx0 * TILE + x0 + 1, ty0 * TILE + y0 + 1);
        return v00 * (1 - fx) * (1 - fy) + v10 * fx * (1 - fy) + v01 * (1 - fx) * fy + v11 * fx * fy;
    };

    return ok.map(p => Math.round(bilinear(_lonToTileX(p.lon, z) * TILE, _latToTileY(p.lat, z) * TILE)));
}
