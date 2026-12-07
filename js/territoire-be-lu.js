let _data = null;
let _promesse = null;

export function loadTerritoireBeLu(fetchFn = null) {
    if (_data) return Promise.resolve(_data);
    _promesse ??= (async () => {
        try {
            if (typeof document === 'undefined' && !fetchFn) {
                const { default: fs } = await import('node:fs');
                _data = JSON.parse(fs.readFileSync(new URL('../data/territoire-be-lu.json', import.meta.url), 'utf8'));
            } else {
                const r = await (fetchFn || fetch)('data/territoire-be-lu.json');
                _data = r.ok ? await r.json() : null;
            }
        } catch { _data = null; }
        return _data;
    })().then(d => { if (!d) _promesse = null; return d; });
    return _promesse;
}
export function territoireBeLu() { return _data; }
export function _importForTests(data) { _data = data; _promesse = Promise.resolve(data); }

const _boites = new WeakMap();
function _boite(item) {
    let b = _boites.get(item);
    if (!b) {
        b = [180, 90, -180, -90];
        for (const [lo, la] of item.c) {
            if (lo < b[0]) b[0] = lo; if (la < b[1]) b[1] = la;
            if (lo > b[2]) b[2] = lo; if (la > b[3]) b[3] = la;
        }
        _boites.set(item, b);
    }
    return b;
}
function _dans(lon, lat, ring) {
    let dedans = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) dedans = !dedans;
    }
    return dedans;
}

export function paysBeLu(lat, lon, data = _data) {
    if (!data?.items || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    for (const item of data.items) {
        const b = _boite(item);
        if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue;
        if (_dans(lon, lat, item.c)) return item.pays;
    }
    return null;
}
export const dansBeLu = (lat, lon, data = _data) => paysBeLu(lat, lon, data) !== null;

export const codeBeLu = (icao) => /^E[BL][A-Z]{2}$/.test(String(icao || '').toUpperCase());
