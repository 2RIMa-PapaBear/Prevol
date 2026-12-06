// Passage de frontière d'une nav : un vol qui franchit une frontière exige un plan de vol (SERA.4001 b) 6)),
// déposé au moins 60 min avant le départ (AIP France ENR 1.10, FRA.4001 d)). Deux indices, sans DOM :
// - la route coupe une frontière publiée par le SIA (data/frontieres.json, scripts/fetch-frontieres.mjs) ;
// - deux terrains de la nav ne sont pas dans le même pays (préfixe OACI), ce qui couvre les vols par la mer.
// Chaque posé termine un plan de vol : l'analyse est faite par tronçon, du décollage à l'atterrissage complet.

// SERA.4001 b) 6) : délai de dépôt d'un plan de vol pour un vol qui franchit une frontière.
export const DELAI_DEPOT_FRONTIERE_MIN = 60;

// Préfixe OACI → pays (ISO). Un préfixe absent n'est jamais deviné : le terrain reste sans pays.
export const PAYS_OACI = {
    LF: 'FR', EB: 'BE', EL: 'LU', ED: 'DE', ET: 'DE', LS: 'CH', LI: 'IT', LE: 'ES', LN: 'MC',
    EG: 'GB', EH: 'NL', LO: 'AT', LK: 'CZ', EK: 'DK', EI: 'IE', EP: 'PL', LP: 'PT', LX: 'GI',
};
// FIR d'entrée quand le pays n'en a qu'une le long de nos frontières : sert à la case EET/ du plan de vol. Les
// pays à plusieurs FIR (Allemagne, Italie, Espagne, France) sont laissés au pilote.
export const FIR_PAYS = { BE: 'EBBU', LU: 'EBBU', CH: 'LSAS', NL: 'EHAA' };

export function paysTerrain(code) {
    const c = String(code || '').toUpperCase().replace(/#\d+$/, '');
    if (!/^[A-Z]{4}$/.test(c)) return null;
    return PAYS_OACI[c.slice(0, 2)] || null;
}

let _data = null;
let _promesse = null;
export function loadFrontieres(fetchFn = null) {
    if (_data) return Promise.resolve(_data);
    _promesse ??= (async () => {
        try {
            if (typeof document === 'undefined' && !fetchFn) {
                const { default: fs } = await import('node:fs');
                _data = JSON.parse(fs.readFileSync(new URL('../data/frontieres.json', import.meta.url), 'utf8'));
            } else {
                const r = await (fetchFn || fetch)('data/frontieres.json');
                _data = r.ok ? await r.json() : null;
            }
        } catch { _data = null; }
        return _data;
    })().then(d => { if (!d) _promesse = null; return d; });
    return _promesse;
}
export function _importForTests(data) { _data = data; _promesse = Promise.resolve(data); }

function _boite(c) {
    let s = 90, n = -90, o = 180, e = -180;
    for (const [la, lo] of c) { s = Math.min(s, la); n = Math.max(n, la); o = Math.min(o, lo); e = Math.max(e, lo); }
    return { s, n, o, e };
}
const _boites = new WeakMap();
const _boiteDe = (item) => { let b = _boites.get(item); if (!b) { b = _boite(item.c); _boites.set(item, b); } return b; };

// Intersection des segments [a,b] (route) et [c,d] (frontière), en plan local (longitude réduite par cos φ) :
// renvoie la fraction t le long de [a,b], ou null.
function _coupe(a, b, c, d, k) {
    const ax = a[1] * k, ay = a[0], bx = b[1] * k, by = b[0];
    const cx = c[1] * k, cy = c[0], dx = d[1] * k, dy = d[0];
    const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-14) return null;
    const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
    const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}
const _nm = (la1, lo1, la2, lo2) => Math.hypot((la2 - la1) * 60, (lo2 - lo1) * 60 * Math.cos((la1 + la2) / 2 * Math.PI / 180));

// Passages de frontière d'une suite de points [{lat, lon}] : [{leg, t, lat, lon, n, pays}], dans l'ordre du vol.
// Une frontière sinueuse coupée plusieurs fois à moins de 1 NM ne compte qu'une fois.
export function passagesFrontieres(points, data) {
    const items = data?.items || [];
    const out = [];
    for (let i = 0; i + 1 < points.length; i++) {
        const a = [points[i].lat, points[i].lon], b = [points[i + 1].lat, points[i + 1].lon];
        if (![...a, ...b].every(Number.isFinite)) continue;
        const k = Math.cos((a[0] + b[0]) / 2 * Math.PI / 180);
        const s = Math.min(a[0], b[0]), n = Math.max(a[0], b[0]), o = Math.min(a[1], b[1]), e = Math.max(a[1], b[1]);
        const duTroncon = [];
        for (const item of items) {
            const bx = _boiteDe(item);
            if (bx.n < s || bx.s > n || bx.e < o || bx.o > e) continue;
            for (let j = 0; j + 1 < item.c.length; j++) {
                const t = _coupe(a, b, item.c[j], item.c[j + 1], k);
                if (t == null) continue;
                duTroncon.push({ leg: i, t, lat: a[0] + (b[0] - a[0]) * t, lon: a[1] + (b[1] - a[1]) * t, n: item.n, pays: item.pays });
            }
        }
        duTroncon.sort((x, y) => x.t - y.t);
        for (const p of duTroncon) {
            const prec = out[out.length - 1];
            if (prec && prec.leg === p.leg && prec.n === p.n && _nm(prec.lat, prec.lon, p.lat, p.lon) < 1) continue;
            out.push(p);
        }
    }
    return out;
}

// Analyse d'une nav calculée (computeMultiLegFlightPlan) : un tronçon par plan de vol, coupé à chaque posé complet
// (un touch-and-go reste dans le même plan de vol). coordsOf(code) donne {lat, lon} du dégagement ; estTerrain(code)
// écarte les points tournants dont le code ressemble à un indicatif OACI sans être un aérodrome.
// Une nav directe (computeFlightPlan : from, to, legTimeMin) prend la forme d'une nav à une branche.
export function navEnBranches(plan) {
    if (Array.isArray(plan?.waypoints) || !plan?.from || !plan?.to) return plan;
    return {
        ...plan,
        waypoints: [plan.from, plan.to],
        legs: [{ legTimeMin: plan.legTimeMin, cruiseAltFt: plan.cruiseAltFt, escale: { min: 0 } }],
        legPoses: [true], legTouches: [false],
    };
}
export function analyseFrontieres(plan0, data, { coordsOf = null, estTerrain = () => true } = {}) {
    const plan = navEnBranches(plan0);
    const wps = Array.isArray(plan?.waypoints) ? plan.waypoints : [];
    const legs = Array.isArray(plan?.legs) ? plan.legs : [];
    if (wps.length < 2 || !data) return null;
    const passages = passagesFrontieres(wps, data);
    const finTroncon = (i) => i === legs.length - 1 || (plan.legPoses?.[i] && !plan.legTouches?.[i]);
    const troncons = [];
    let deb = 0;
    for (let i = 0; i < legs.length; i++) {
        if (!finTroncon(i)) continue;
        troncons.push(_troncon(wps, legs, passages, deb, i + 1, estTerrain));
        deb = i + 1;
    }
    let degagement = null;
    const div = plan.fuel?.diversion;
    const dest = wps[wps.length - 1];
    const pDiv = div?.icao && coordsOf ? coordsOf(div.icao) : null;
    if (pDiv && Number.isFinite(pDiv.lat)) {
        const pas = passagesFrontieres([dest, pDiv], data);
        const pays = paysTerrain(div.icao);
        const paysDest = paysTerrain(dest.icao);
        degagement = { icao: div.icao, pays, passages: pas, transfrontalier: pas.length > 0 || (!!pays && !!paysDest && pays !== paysDest) };
    }
    return { nav: plan, troncons, passages, degagement, obligatoire: troncons.some(t => t.obligatoire) };
}

function _troncon(wps, legs, passages, deb, fin, estTerrain) {
    const dep = wps[deb], dest = wps[fin];
    const pas = passages.filter(p => p.leg >= deb && p.leg < fin);
    const minAvantLeg = [];
    let cumul = 0, connu = true;
    for (let i = deb; i < fin; i++) {
        minAvantLeg[i] = connu ? cumul : null;
        const t = legs[i]?.legTimeMin;
        if (!Number.isFinite(t)) connu = false;
        else cumul += t + (i < fin - 1 ? (legs[i].escale?.min || 0) : 0);
    }
    // Pays survolé après chaque passage : celui de la paire qui n'est pas le pays courant.
    let courant = paysTerrain(dep.icao);
    for (const p of pas) {
        const vers = courant && p.pays.includes(courant) ? p.pays.find(x => x !== courant) : null;
        const lt = legs[p.leg]?.legTimeMin;
        p.vers = vers;
        p.fir = vers ? FIR_PAYS[vers] || null : null;
        p.minDepuisDecollage = minAvantLeg[p.leg] != null && Number.isFinite(lt) ? Math.round(minAvantLeg[p.leg] + p.t * lt) : null;
        courant = vers;
    }
    const terrains = wps.slice(deb, fin + 1).map(w => w.icao);
    const pays = [...new Set(terrains.filter(c => estTerrain(c)).map(paysTerrain).filter(Boolean))];
    const dureeMin = connu ? Math.round(legs.slice(deb, fin).reduce((s, l, j) => s + l.legTimeMin + (deb + j < fin - 1 ? (l.escale?.min || 0) : 0), 0)) : null;
    return {
        deb, fin, dep: dep.icao, dest: dest.icao, terrains, pays, passages: pas, dureeMin,
        obligatoire: pas.length > 0 || pays.length > 1,
    };
}

// Heure limite de dépôt (ms) d'un plan de vol transfrontalier partant à departMs.
export const limiteDepotMs = (departMs) => departMs - DELAI_DEPOT_FRONTIERE_MIN * 60000;
