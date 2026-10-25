const ROUTE_ALTS_LS = 'mt-route-alts';

export function routeKey(route) {
    return Array.isArray(route) ? route.map(c => String(c).toUpperCase()).join('>') : '';
}

function _readStore() {
    try {
        const raw = localStorage.getItem(ROUTE_ALTS_LS);
        if (!raw) return null;
        const s = JSON.parse(raw);
        return (s && typeof s.key === 'string' && Array.isArray(s.alts)) ? s : null;
    } catch { return null; }
}

function _writeStore(store) {
    try { localStorage.setItem(ROUTE_ALTS_LS, JSON.stringify(store)); } catch { }
}

export function legAltitudesFor(route) {
    if (!Array.isArray(route) || route.length < 2) return null;
    const key = routeKey(route);
    const store = _readStore();
    if (!store || store.key !== key) return null;
    const n = route.length - 1;
    const alts = [];
    for (let i = 0; i < n; i++) {
        const v = store.alts[i];
        alts.push(Number.isFinite(v) && v > 0 ? Math.round(v) : null);
    }
    return { key, alts };
}

export function setLegAltitude(route, idx, altFt) {
    if (!Array.isArray(route) || route.length < 2) return;
    if (!Number.isInteger(idx) || idx < 0 || idx > route.length - 2) return;
    const key = routeKey(route);
    const store = _readStore();
    const alts = (store && store.key === key) ? store.alts.slice() : new Array(route.length - 1).fill(null);
    alts[idx] = Number.isFinite(altFt) && altFt > 0 ? Math.round(altFt) : null;
    _writeStore({ key, alts });
}

export function effectiveLegAltitudes(route, defaultAltFt) {
    const n = Array.isArray(route) ? route.length - 1 : 0;
    if (n < 1) return null;
    const def = Number.isFinite(defaultAltFt) && defaultAltFt > 0 ? Math.round(defaultAltFt) : 2500;
    const store = legAltitudesFor(route);
    const out = [];
    for (let i = 0; i < n; i++) {
        const v = store?.alts[i];
        out.push(Number.isFinite(v) && v > 0 ? v : def);
    }
    return out;
}
