// Passage de frontière d'une nav : un vol qui franchit une frontière exige un plan de vol (SERA.4001 b) 5)),
// déposé au moins 60 min avant le départ (SERA.4001 d) 3), AIP France ENR 1.10). Deux indices, sans DOM :
// - la route coupe une frontière publiée par le SIA (data/frontieres.json, scripts/fetch-frontieres.mjs) ;
// - deux terrains de la nav ne sont pas dans le même pays (préfixe OACI), ce qui couvre les vols par la mer.
// Chaque posé termine un plan de vol : l'analyse est faite par tronçon, du décollage à l'atterrissage complet.
import { distanceSegment } from './geo.js';
import { avecCtr } from './ctr.js';
import { situationTrajet, DANS_ABORDS, HORS_ABORDS } from './marge-nuit.js';
import { getAirportByICAO } from './terrains.js';
import { escaleCode, TAXI_MIN_DEP, INTEGRATION_MIN } from './route-outils.js';

// SERA.4001 d) 3) : délai général, plan de vol déposé au moins 60 minutes avant le départ ; vaut pour un vol qui
// franchit une frontière et pour tout vol dont le délai plus court de FRA.4001 d) n'est pas établi.
export const DELAI_DEPOT_FRONTIERE_MIN = 60;
// SERA.4001 b) 6) : plan de vol pour tout vol de nuit qui quitte les abords d'un aérodrome ; FRA.4001 d) : déposé
// au moins 30 minutes avant le départ pour un vol VFR intérieur, en France seulement.
export const DELAI_DEPOT_NUIT_MIN = 30;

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

export const estPointLibre = (code) => !!getAirportByICAO(escaleCode(code))?.freeWp;

function _donnee(fichier) {
    let data = null, promesse = null;
    const lire = async (fetchFn) => {
        try {
            if (typeof document === 'undefined' && !fetchFn) {
                const { default: fs } = await import('node:fs');
                return JSON.parse(fs.readFileSync(new URL(`../${fichier}`, import.meta.url), 'utf8'));
            }
            const r = await (fetchFn || fetch)(fichier);
            return r.ok ? await r.json() : null;
        } catch { return null; }
    };
    return {
        lue: () => data,
        charger(fetchFn = null) {
            if (data) return Promise.resolve(data);
            promesse ??= lire(fetchFn).then(d => { data = d; if (!d) promesse = null; return d; });
            return promesse;
        },
        poser(d) { data = d; promesse = Promise.resolve(d); },
    };
}
const _frontieres = _donnee('data/frontieres.json'), _limitesFir = _donnee('data/fir-limites.json');
export const loadLimitesFir = (fetchFn = null) => _limitesFir.charger(fetchFn);
export const loadFrontieres = (fetchFn = null) => Promise.all([_frontieres.charger(fetchFn), loadLimitesFir(fetchFn)]).then(([d]) => d);
export const _importForTests = (data) => _frontieres.poser(data);
export const _importLimitesFirForTests = (data) => _limitesFir.poser(data);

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

export const CTR_ILES_ANGLO_NORMANDES = {
    n: 'CTR ILES ANGLO NORMANDES française',
    c: [[50, -2], [49.8308, -3], [49.0333, -3], [49.0333, -2.5556], [49.0333, -2.1111], [49.0333, -1.6667], [49.5, -2], [50, -2]],
};

export const ZONE_MONACO = {
    n: 'R 106',
    c: [[43.7511, 7.4361], [43.7314, 7.4056], [43.7247, 7.4186], [43.7181, 7.4208], [43.7333, 7.4556], [43.7422, 7.4528], [43.7511, 7.4361]],
};

const _limitesExterieures = (limitesFir) => (limitesFir?.lignes ?? []).filter(l => l.g === 1);
export function sortDeFrance(points, limitesFir) {
    const exterieures = _limitesExterieures(limitesFir);
    return !exterieures.length || passagesFrontieres(points, { items: [...exterieures, CTR_ILES_ANGLO_NORMANDES, ZONE_MONACO] }).length > 0;
}

export const limiteProche = (points, frontieres, limitesFir, rayonKm) => frontiereProche(points, {
    items: [...(frontieres?.items ?? []), ..._limitesExterieures(limitesFir), CTR_ILES_ANGLO_NORMANDES, ZONE_MONACO],
}, rayonKm);

export function frontiereProche(points, data, rayonKm) {
    const rayonNm = rayonKm / 1.852, dLat = rayonNm / 60;
    return (data?.items || []).some(item => {
        const bx = _boiteDe(item);
        return points.some(p => {
            const k = Math.cos(p.lat * Math.PI / 180), dLon = dLat / k;
            if (p.lat < bx.s - dLat || p.lat > bx.n + dLat || p.lon < bx.o - dLon || p.lon > bx.e + dLon) return false;
            const enNm = ([la, lo]) => [(lo - p.lon) * 60 * k, (la - p.lat) * 60];
            return item.c.some((fin, j) => j > 0 && distanceSegment([0, 0], enNm(item.c[j - 1]), enNm(fin)) <= rayonNm);
        });
    });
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
export function analyseFrontieres(plan0, data, { coordsOf = null, estTerrain = () => true, nuitDe = () => false, limitesFir = _limitesFir.lue(), ctrs = null } = {}) {
    const plan = navEnBranches(plan0);
    const wps = Array.isArray(plan?.waypoints) ? plan.waypoints : [];
    const legs = Array.isArray(plan?.legs) ? plan.legs : [];
    if (wps.length < 2) return null;
    const passages = passagesFrontieres(wps, data);
    const finTroncon = (i) => i === legs.length - 1 || (plan.legPoses?.[i] && !plan.legTouches?.[i]);
    const troncons = [];
    let deb = 0;
    for (let i = 0; i < legs.length; i++) {
        if (!finTroncon(i)) continue;
        troncons.push(_troncon(wps, legs, passages, deb, i + 1, estTerrain, nuitDe, !!data, limitesFir, ctrs));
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

function _minutesAvant(legs, rang) {
    const total = legs.slice(0, rang).reduce((s, l) => s + (l.legTimeMin ?? NaN) + (l.escale?.min || 0), 0);
    return Number.isFinite(total) ? total : null;
}

function _troncon(wps, legs, passages, deb, fin, estTerrain, nuitDe, frontieresLues, limitesFir, ctrs) {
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
    const points = wps.slice(deb, fin + 1);
    const terrains = points.map(w => w.icao);
    const pays = [...new Set(terrains.filter(c => estTerrain(c)).map(paysTerrain).filter(Boolean))];
    const dureeMin = connu ? Math.round(legs.slice(deb, fin).reduce((s, l, j) => s + l.legTimeMin + (deb + j < fin - 1 ? (l.escale?.min || 0) : 0), 0)) : null;
    const debutMin = _minutesAvant(legs, deb);
    const nuit = nuitDe({ dep, dest, debutMin, dureeMin });
    const [depart] = ctrs ? avecCtr([dep], ctrs) : [dep];
    const situation = situationTrajet(points, [depart]);
    const resteChezLui = !!ctrs && situationTrajet(points, [{ ...depart, ctr: { ...depart.ctr, toutes: depart.ctr.siennes } }]) === DANS_ABORDS;
    const quitteAbords = estPointLibre(dep.icao) || escaleCode(dep.icao) !== escaleCode(dest.icao) || situation === HORS_ABORDS;
    const motifs = [];
    if (pas.length > 0 || pays.length > 1) motifs.push('frontiere');
    if (nuit && quitteAbords) motifs.push('nuit');
    const interieurFrance = frontieresLues && !motifs.includes('frontiere') && [dep, dest].every(w => paysTerrain(w.icao) === 'FR') && !sortDeFrance(points, limitesFir);
    return {
        deb, fin, dep: dep.icao, dest: dest.icao, terrains, pays, passages: pas, debutMin, dureeMin, nuit, motifs,
        delaiMin: motifs.length === 0 ? null : interieurFrance ? DELAI_DEPOT_NUIT_MIN : DELAI_DEPOT_FRONTIERE_MIN,
        obligatoire: motifs.length > 0, abordsAVerifier: nuit && !quitteAbords && !resteChezLui,
    };
}

export const delaiDepotMin = (troncons) => Math.max(0, ...troncons.map(t => t.delaiMin ?? 0)) || null;

// Heure limite de dépôt (ms) d'un plan de vol partant à departMs.
export const limiteDepotMs = (departMs, delaiMin = DELAI_DEPOT_FRONTIERE_MIN) => departMs - delaiMin * 60000;

export const nuitDuTroncon = (plan, departMs, estDeNuit) => ({ dep, dest, debutMin, dureeMin }) => {
    if (plan.nightSource === 'manual' && plan.isNight) return true;
    if (debutMin == null || dureeMin == null) return !!(plan.nightAuto ?? plan.isNight);
    return estDeNuit(dep, dest, departMs + debutMin * 60000, TAXI_MIN_DEP + dureeMin + INTEGRATION_MIN, 0) === true;
};
