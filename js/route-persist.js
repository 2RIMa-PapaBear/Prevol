const KEY = 'route-saisie';
const OACI = /^[A-Z][A-Z0-9]{3}$/;
const _code = (v) => String(v || '').trim().toUpperCase();
const _num = (v) => (Number.isFinite(v) ? v : null);

function _wp(w) {
    if (typeof w === 'string') {
        const c = _code(w);
        return /^[A-Z0-9][A-Z0-9-]{0,9}$/.test(c) ? c : null;
    }
    if (w && Number.isFinite(w.lat) && Number.isFinite(w.lon) && Math.abs(w.lat) <= 90 && Math.abs(w.lon) <= 180) {
        return { name: String(w.name || 'WPT').replace(/[<>"'`=&;]/g, '').slice(0, 24), lat: w.lat, lon: w.lon };
    }
    return null;
}

export function sanitizeRouteSnapshot(o) {
    if (!o || typeof o !== 'object') return null;
    const mode = o.mode === 'nav' ? 'nav' : 'local';
    const dep = _code(o.dep);
    if (!OACI.test(dep)) return null;
    const dest = OACI.test(_code(o.dest)) ? _code(o.dest) : null;
    const wps = Array.isArray(o.wps) ? o.wps.map(_wp).filter(Boolean).slice(0, 40) : [];
    const liste = (a) => (Array.isArray(a) ? [...new Set(a.map(_code).filter(c => /^[A-Z0-9][A-Z0-9-]{0,9}(#\d+)?$/.test(c)))] : []);
    return {
        mode, dep, dest,
        wps: dest ? wps : [],
        poses: dest ? liste(o.poses) : [],
        touches: dest ? liste(o.touches) : [],
        cruiseAltFt: _num(o.cruiseAltFt), tasKt: _num(o.tasKt), burnLph: _num(o.burnLph),
        night: o.night === true,
    };
}

export function buildRouteSnapshot(plan, { mode, poses, touches, dep } = {}) {
    return sanitizeRouteSnapshot({
        ...plan,
        dep: dep || plan?.dep,
        mode,
        poses: poses || [],
        touches: touches || [],
    });
}

export function loadRouteSnapshot(storage = globalThis.localStorage) {
    try {
        return sanitizeRouteSnapshot(JSON.parse(storage?.getItem(KEY) || 'null'));
    } catch {
        return null;
    }
}

export function saveRouteSnapshot(snap, storage = globalThis.localStorage) {
    try {
        if (snap) storage?.setItem(KEY, JSON.stringify(snap));
    } catch {  }
}
