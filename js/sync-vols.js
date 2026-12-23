import { chiffrerOctets, dechiffrerOctets } from './sync-core.js';

export const TAILLE_VOL_MAX = 65536;
export const VOLS_PAR_ENVOI = 4;
export const PRECISION_MAX_M = 150;
const PAS_S = [1, 2, 5, 10, 20, 40, 80];
const VIRAGE_DEG = 15;
const ECART_ALT_M = 30;

const fini = (x) => typeof x === 'number' && Number.isFinite(x);
const ent = (x, k = 1) => fini(x) ? Math.round(x * k) : null;

export function alleger(pts, pasS) {
    const precis = pts.filter(p => !(p.acc > PRECISION_MAX_M));
    const src = precis.length >= 2 ? precis : pts;
    if (pasS <= 1 || src.length <= 2) return src.slice();
    const out = [src[0]];
    let ref = src[0];
    for (let i = 1; i < src.length - 1; i++) {
        const p = src[i];
        const dt = (p.t - ref.t) / 1000;
        const virage = fini(p.hdg) && fini(ref.hdg) && Math.abs(((p.hdg - ref.hdg + 540) % 360) - 180) >= VIRAGE_DEG;
        const palier = fini(p.alt) && fini(ref.alt) && Math.abs(p.alt - ref.alt) >= ECART_ALT_M;
        if (dt >= pasS || ((virage || palier) && dt >= 1)) { out.push(p); ref = p; }
    }
    out.push(src[src.length - 1]);
    return out;
}

export function compacter(vol, pts) {
    const t0 = pts.length ? pts[0].t : vol.id;
    const c = { f: 1, id: vol.id, deb: vol.startedAt ?? null, fin: vol.endedAt ?? null, dec: vol.flightStartT ?? null, t0, t: [], la: [], lo: [], al: [], sp: [], hd: [], ac: [] };
    let pt = t0, pla = 0, plo = 0;
    for (const p of pts) {
        const t = Math.round((p.t - pt) / 100); pt += t * 100;
        const la = Math.round(p.lat * 1e5), lo = Math.round(p.lon * 1e5);
        c.t.push(t); c.la.push(la - pla); c.lo.push(lo - plo); pla = la; plo = lo;
        c.al.push(ent(p.alt)); c.sp.push(ent(p.spd, 10)); c.hd.push(ent(p.hdg)); c.ac.push(ent(p.acc));
    }
    return c;
}

const suite = (l, n, vide = false) => Array.isArray(l) && l.length === n && l.every(x => fini(x) || (vide && x === null));
const lisible = (c) => c?.f === 1 && Array.isArray(c.t)
    && Number.isSafeInteger(c.id) && c.id > 0 && fini(c.t0) && (c.dec == null || fini(c.dec))
    && [c.deb, c.fin].every(x => x == null || typeof x === 'string')
    && [c.t, c.la, c.lo].every(l => suite(l, c.t.length))
    && [c.al, c.sp, c.hd, c.ac].every(l => suite(l, c.t.length, true));

export function decompacter(c) {
    if (!lisible(c)) throw new Error('vol illisible');
    const pts = [];
    let t = c.t0, la = 0, lo = 0;
    for (let i = 0; i < c.t.length; i++) {
        t += c.t[i] * 100; la += c.la[i]; lo += c.lo[i];
        pts.push({
            t, lat: la / 1e5, lon: lo / 1e5,
            alt: c.al[i] ?? null, spd: c.sp[i] != null ? c.sp[i] / 10 : null, hdg: c.hd[i] ?? null, acc: c.ac[i] ?? null,
        });
    }
    return { id: c.id, startedAt: c.deb, endedAt: c.fin, flightStartT: c.dec, pts, recu: true };
}

async function _flux(octets, Flux, format) {
    const s = new Blob([octets]).stream().pipeThrough(new Flux(format));
    return new Uint8Array(await new Response(s).arrayBuffer());
}
const gzipDispo = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

async function _octetsVol(vol, pasS) {
    const json = new TextEncoder().encode(JSON.stringify(compacter(vol, alleger(vol.pts, pasS))));
    const corps = gzipDispo() ? await _flux(json, CompressionStream, 'gzip') : json;
    const out = new Uint8Array(corps.length + 1);
    out[0] = gzipDispo() ? 1 : 0;
    out.set(corps, 1);
    return out;
}

export async function emballerVol(code, vol, tailleMax = TAILLE_VOL_MAX) {
    for (const pas of PAS_S) {
        const blob = await chiffrerOctets(code, await _octetsVol(vol, pas));
        if (blob.length <= tailleMax) return blob;
    }
    return null;
}

export async function deballerVol(code, blob) {
    const octets = await dechiffrerOctets(code, blob);
    const corps = octets.subarray(1);
    let json;
    if (octets[0] === 1) {
        if (!gzipDispo()) throw new Error('gzip indisponible');
        json = await _flux(corps, DecompressionStream, 'gzip');
    } else if (octets[0] === 0) json = corps;
    else throw new Error('format inconnu');
    return decompacter(JSON.parse(new TextDecoder().decode(json)));
}

export function planifierVols({ locaux, serveur, ignores = [] }) {
    const etats = new Map(serveur.map(s => [s.v, s.e]));
    const connus = new Set([...locaux.map(l => l.v), ...ignores]);
    const aEnvoyer = [], aEffacerIci = [];
    for (const l of locaux) {
        const e = etats.get(l.v);
        if (e === 1) aEffacerIci.push(l.id);
        else if (e === undefined && l.termine) aEnvoyer.push(l.id);
    }
    const aRecevoir = serveur.filter(s => s.e === 0 && !connus.has(s.v)).map(s => s.v);
    return { aEnvoyer, aRecevoir, aEffacerIci };
}
