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

// Positions des codes de `petite` dans `grande`, dans l'ordre (sous-suite), ou null.
function _sousSuite(petite, grande) {
    const pos = [];
    let j = 0;
    for (const c of petite) {
        while (j < grande.length && grande[j] !== c) j++;
        if (j >= grande.length) return null;
        pos.push(j++);
    }
    return pos;
}

// Altitudes d'une route voisine reportées sur la nouvelle : même départ et même arrivée, un ou
// plusieurs points ajoutés (la branche coupée garde son altitude des deux côtés) ou retirés (les
// branches réunies prennent la plus basse). Autre changement : rien à reporter.
export function reportAltitudes(ancienne, alts, nouvelle) {
    if (ancienne.length < 2 || nouvelle.length < 2) return null;
    if (ancienne[0] !== nouvelle[0] || ancienne[ancienne.length - 1] !== nouvelle[nouvelle.length - 1]) return null;
    const ajout = _sousSuite(ancienne, nouvelle);
    if (ajout) {
        const out = [];
        for (let j = 0; j < nouvelle.length - 1; j++) {
            let i = 0;
            while (i + 1 < ajout.length && ajout[i + 1] <= j) i++;
            out.push(alts[i] ?? null);
        }
        return out;
    }
    const retrait = _sousSuite(nouvelle, ancienne);
    if (retrait) {
        return retrait.slice(0, -1).map((a, j) => {
            const vals = alts.slice(a, retrait[j + 1]).filter(v => Number.isFinite(v) && v > 0);
            return vals.length ? Math.min(...vals) : null;
        });
    }
    return null;
}

export function renommerCodeAltitudes(ancien, nouveau) {
    const store = _readStore();
    if (!store) return;
    const a = String(ancien).toUpperCase(), n = String(nouveau).toUpperCase();
    const segs = store.key.split('>');
    if (!segs.includes(a)) return;
    _writeStore({ key: segs.map(c => (c === a ? n : c)).join('>'), alts: store.alts });
}
export function renommerCodeRoute(etat, ancien, nouveau) {
    const a = String(ancien).toUpperCase();
    const rep = (c) => (String(c).toUpperCase() === a ? nouveau : c);
    // Escale d'un seul passage (« LFXX#2 ») : le rang est conservé.
    const repEscale = (c) => { const m = String(c).toUpperCase().match(/^(.*)#(\d+)$/); return m && m[1] === a ? `${nouveau}#${m[2]}` : rep(c); };
    if (Array.isArray(etat.route)) etat.route = etat.route.map(rep);
    etat.routePoses = (etat.routePoses || []).map(repEscale);
    etat.routeTouches = (etat.routeTouches || []).map(repEscale);
    if (String(etat.diversionIcao || '').toUpperCase() === a) etat.diversionIcao = nouveau;
}
export function legAltitudesFor(route) {
    if (!Array.isArray(route) || route.length < 2) return null;
    const key = routeKey(route);
    let store = _readStore();
    if (store && store.key !== key) {
        // Route modifiée (point ajouté ou retiré) : les altitudes suivent, et sont gardées sous la nouvelle clé.
        const alts = reportAltitudes(store.key.split('>'), store.alts, route.map(c => String(c).toUpperCase()));
        if (!alts) return null;
        store = { key, alts };
        _writeStore(store);
    }
    if (!store) return null;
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
    const store = legAltitudesFor(route);
    const alts = store ? store.alts.slice() : new Array(route.length - 1).fill(null);
    alts[idx] = Number.isFinite(altFt) && altFt > 0 ? Math.round(altFt) : null;
    _writeStore({ key, alts });
}

// Toutes les altitudes d'une route d'un coup (une par branche).
export function setLegAltitudes(route, alts) {
    if (!Array.isArray(route) || route.length < 2 || !Array.isArray(alts)) return;
    const n = route.length - 1;
    _writeStore({ key: routeKey(route), alts: Array.from({ length: n }, (_, i) => (Number.isFinite(alts[i]) && alts[i] > 0 ? Math.round(alts[i]) : null)) });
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
