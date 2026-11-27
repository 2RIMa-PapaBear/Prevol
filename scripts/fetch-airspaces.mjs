#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FICHIER_CELLULES_VIDES, encoderVides, decoderVides } from '../js/cellules-vides.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'data', 'airspaces');
const CELLS_DIR = path.join(DIR, 'cells');
const CRAWL_STATE = path.join(DIR, '.crawl.json');
const VIDES_FILE = path.join(ROOT, FICHIER_CELLULES_VIDES);
const VIDES = (() => {
    try { return decoderVides(JSON.parse(fs.readFileSync(VIDES_FILE, 'utf8'))); } catch { return new Set(); }
})();
function saveState(state) {
    fs.writeFileSync(VIDES_FILE, JSON.stringify(encoderVides(VIDES)) + '\n');
    fs.writeFileSync(CRAWL_STATE, JSON.stringify(state));
}
const BASE = 'https://api.core.openaip.net/api/airspaces';
const LIMIT = 200;
const MAX_BASE_FT = 19500;
const DELAY_MS = 2500;

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));
const BUDGET_MIN = Number(args['budget-minutes'] || 0) || 0;
const DEADLINE = BUDGET_MIN ? Date.now() + BUDGET_MIN * 60000 : Infinity;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function getKey() {
    if (process.env.OPENAIP_API_KEY) return process.env.OPENAIP_API_KEY;
    try {
        const mod = await import(pathToFileURL(path.join(ROOT, 'js', 'config.local.js')).href);
        return mod.OPENAIP_API_KEY;
    } catch {
        throw new Error('Clé openAIP introuvable : OPENAIP_API_KEY (env) ou js/config.local.js');
    }
}
const TYPE_MAP = {
    0: 'OTHER', 1: 'RESTRICTED', 2: 'DANGER', 3: 'PROHIBITED', 4: 'CTR', 5: 'TMZ',
    6: 'RMZ', 7: 'TMA', 8: 'TMA', 9: 'TMA', 10: 'OTHER', 11: 'OTHER', 12: 'OTHER',
    13: 'ATZ', 14: 'ATZ', 15: 'GLIDER', 16: 'DANGER', 17: 'PROHIBITED',
    18: 'RESTRICTED', 19: 'RESTRICTED', 20: 'RESTRICTED', 21: 'RESTRICTED',
    22: 'RESTRICTED', 23: 'ATZ', 24: 'ATZ', 25: 'RESTRICTED', 26: 'CTA',
    27: 'OTHER', 28: 'DROP', 29: 'RESTRICTED',
    30: 'OTHER', 31: 'OTHER', 32: 'OTHER', 33: 'SIV', 34: 'CTA', 35: 'OTHER',
    36: 'CTR',
};
function decodeKind(as) {
    if (typeof as.type === 'number' && TYPE_MAP[as.type]) return TYPE_MAP[as.type];
    const t = String(as.type || '').toUpperCase();
    if (t === 'CTR' || t === 'D') return 'CTR';
    if (t === 'TMA') return 'TMA';
    if (t === 'CTA') return 'CTA';
    if (t === 'ATZ') return 'ATZ';
    if (t === 'RMZ') return 'RMZ';
    if (t === 'TMZ') return 'TMZ';
    if (t.includes('RESTRICTED') || t === 'R') return 'RESTRICTED';
    if (t.includes('DANGER') || t === 'Q') return 'DANGER';
    if (t.includes('PROHIBITED') || t === 'P') return 'PROHIBITED';
    if (t.includes('GLIDER') || t.includes('GLIDING')) return 'GLIDER';
    const name = String(as.name || as.designator || '').toUpperCase();
    if (/\bCTR\b/.test(name)) return 'CTR';
    if (/\bTMA\b/.test(name)) return 'TMA';
    if (/\bATZ\b/.test(name)) return 'ATZ';
    if (/\bRMZ\b/.test(name)) return 'RMZ';
    if (/\bTMZ\b/.test(name)) return 'TMZ';
    if (/RESTRICT|REGUL|RTBA|R\d{2,}/.test(name)) return 'RESTRICTED';
    if (/DANGER/.test(name)) return 'DANGER';
    if (/PROHIB/.test(name)) return 'PROHIBITED';
    if (/PARACHUTE|\bPA\b|\(PA\)/.test(name)) return 'DROP';
    if (/ACRO|VOLTIGE|AEROBAT/.test(name)) return 'ACRO';
    if (/GLIDER|PLANEUR|VOL.A.VOILE/.test(name)) return 'GLIDER';
    return 'OTHER';
}
const ADMIN_RE = /\bFIR\b|\bUIR\b|\bLTA\b/;
function limitToFt(lim) {
    if (!lim || !Number.isFinite(lim.value)) return null;
    if (lim.unit === 6) return lim.value * 100;
    if (lim.unit === 0) return Math.round(lim.value * 3.28084);
    return Math.round(lim.value);
}
const LAND_MASK = [
    [-58, -125, 72, -52],
    [15, -95, 33, -60],
    [-56, -82, 13, -34],
    [-48, 167, -33, 179],
    [34, -10, 72, 42],
    [71, 25, 78, 60],
    [12, -18, 38, 52],
    [-36, 8, 12, 52],
    [-11, 90, 60, 128],
    [-9, 92, -1, 120],
    [47, 127, 54, 143],
    [63, 165, 72, 180],
    [-48, 110, 0, 155],
    [47, -8, 61, -1],
    [-55, -75, -63, -57],
    [60, -50, 84, -20],
    [-80, -180, -62, -160],
    [-85, -10, -70, 60],
    [63, 10, 71, 30],
    [70, 42, 73, 75],
    [24, 44, 42, 63],
];
function tilesWorld() {
    const tiles = [];
    for (let lat = -85; lat < 85; lat += 5) {
        for (let lon = -180; lon < 180; lon += 5) {
            const inLand = LAND_MASK.some(([a, b, c, d]) =>
                lat + 5 > a && lat < c && lon + 5 > b && lon < d);
            if (inLand) tiles.push([lat, lon, lat + 5, lon + 5]);
        }
    }
    const d = (t) => Math.abs(t[0] + 2.5 - 47) + Math.abs(((t[1] + 2.5 - 2 + 540) % 360) - 180) * 0.5;
    tiles.sort((a, b) => d(a) - d(b));
    return tiles;
}

async function fetchPage(key, bbox, page) {
    let netFails = 0;
    for (let attempt = 0; attempt < 8; attempt++) {
        if (Date.now() > DEADLINE) return 'budget';
        try {
            const url = `${BASE}?bbox=${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]}&limit=${LIMIT}&page=${page}`;
            const res = await fetch(url, { headers: { 'x-openaip-api-key': key } });
            if (res.status === 429) {
                console.log(`  429 (page ${page}) — pause 20 s`);
                await sleep(20000);
                continue;
            }
            if (res.status === 524 || res.status === 502 || res.status === 503) throw new Error('HTTP ' + res.status);
            if (!res.ok) {
                // Code et début de réponse : sans eux, une tuile qui échoue à chaque run reste inexpliquée.
                const corps = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
                console.log(`  page ${page} : HTTP ${res.status} ${corps}`);
                return null;
            }
            return (await res.json()).items || [];
        } catch (e) {
            if (++netFails >= 2) { console.log(`  page ${page} : ${e.message} ×${netFails} — abandonnée`); return null; }
            console.log(`  erreur page ${page} : ${e.message} — retente`);
            await sleep(8000);
        }
    }
    return null;
}

const R4 = (v) => Math.round(v * 1e4) / 1e4;
function compactItem(it) {
    const g = it.geometry;
    let geom = null;
    if (g?.type === 'Polygon') geom = { t: 1, c: g.coordinates.map(r => r.map(([lon, lat]) => [R4(lon), R4(lat)])) };
    else if (g?.type === 'MultiPolygon') geom = { t: 2, c: g.coordinates.map(p => p.map(r => r.map(([lon, lat]) => [R4(lon), R4(lat)]))) };
    else if (g?.type === 'Point') geom = { t: 0, c: [R4(g.coordinates[0]), R4(g.coordinates[1])] };
    else if (g?.type === 'LineString') geom = { t: 3, c: g.coordinates.map(([lon, lat]) => [R4(lon), R4(lat)]) };
    const lim = (l) => l && Number.isFinite(l.value) ? [l.value, l.unit ?? 1] : null;
    return {
        i: it._id, n: it.name || it.designator || '', ty: it.type ?? null,
        ic: it.icaoClass ?? null, lo: lim(it.lowerLimit), up: lim(it.upperLimit),
        f: Array.isArray(it.frequencies) && it.frequencies.length ? it.frequencies : null,
        r: it.radius && Number.isFinite(it.radius.value) ? [it.radius.value] : null,
        g: geom,
    };
}
function cellOf(it) {
    const g = it.geometry?.coordinates;
    const first = Array.isArray(g?.[0]?.[0]) ? g[0][0] : g;
    const lon = Number(first?.[0]), lat = Number(first?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return [Math.floor(lat), Math.floor(lon)];
}
async function collectBbox(key, bbox, byCell) {
    let page = 1;
    while (page < 40) {
        const items = await fetchPage(key, bbox, page);
        if (items === 'budget') return 'budget';
        if (items === null) return 'failed';
        for (const it of items) {
            const nm = String(it.name || it.designator || '').toUpperCase();
            if (ADMIN_RE.test(nm)) continue;
            if ((limitToFt(it.lowerLimit) ?? 0) > MAX_BASE_FT) continue;
            if (limitToFt(it.upperLimit) == null) continue;
            const cell = cellOf(it);
            if (!cell) continue;
            const k = cell.join('_');
            (byCell.get(k) ?? byCell.set(k, new Map()).get(k)).set(it._id, compactItem(it));
        }
        if (items.length < LIMIT) return 'ok';
        page++;
        await sleep(DELAY_MS);
    }
    return 'ok';
}
async function crawlTile(bbox, key, now) {
    const byCell = new Map();
    let st = await collectBbox(key, bbox, byCell);
    if (st === 'failed') {
        console.log(`  tuile ${bbox.join(',')} : repli en 4 quarts 2,5°`);
        const [la, lo, lb, lrb] = bbox;
        const mLat = (la + lb) / 2, mLon = (lo + lrb) / 2;
        let qOk = 0;
        for (const q of [[la, lo, mLat, mLon], [la, mLon, mLat, lrb], [mLat, lo, lb, mLon], [mLat, mLon, lb, lrb]]) {
            const qs = await collectBbox(key, q, byCell);
            if (qs === 'budget') return { ok: false, touched: 0, budget: true };
            if (qs === 'ok') qOk++;
        }
        st = qOk > 0 ? 'partial' : 'failed';
    }
    if (st === 'failed') { console.log(`  tuile ${bbox.join(',')} : échec (quarts inclus)`); return { ok: false, touched: 0, budget: false }; }
    let touched = 0;
    for (let lat = bbox[0]; lat < bbox[2]; lat++) {
        for (let lon = bbox[1]; lon < bbox[3]; lon++) {
            const k = `${lat}_${lon}`;
            const arr = byCell.has(k) ? [...byCell.get(k).values()] : [];
            const fichier = path.join(CELLS_DIR, `${k}.json`);
            if (arr.length) {
                VIDES.delete(k);
                fs.writeFileSync(fichier, JSON.stringify({ ts: now, n: arr.length, items: arr }));
            } else {
                // Cellule vide : une entrée dans l'index au lieu d'un fichier (quota de fichiers Free).
                VIDES.add(k);
                fs.rmSync(fichier, { force: true });
            }
            touched++;
        }
    }
    const nZones = [...byCell.values()].reduce((a, m) => a + m.size, 0);
    if (st === 'partial') {
        console.log(`  tuile ${bbox.join(',')} : PARTIELLE (${nZones} zones) — complétée au run suivant`);
        return { ok: false, touched, budget: false };
    }
    console.log(`  tuile ${bbox.join(',')} : ${nZones} zones → ${touched} cellules écrites`);
    return { ok: true, touched, budget: false };
}

async function main() {
    const key = await getKey();
    fs.mkdirSync(CELLS_DIR, { recursive: true });

    let state = { cursor: 0, updated: 0, pending: [] };
    try { state = { ...state, pending: [], ...JSON.parse(fs.readFileSync(CRAWL_STATE, 'utf8')) }; } catch {  }
    const tiles = tilesWorld();
    console.log(`Crawl mondial : ${tiles.length} tuiles 5° (masque continental), curseur ${state.cursor}, ${state.pending.length} tuile(s) à reprendre, budget ${BUDGET_MIN || '∞'} min`);

    const now = new Date().toISOString();
    // --tuile=45,5 : collecte cette seule tuile 5° (coin sud-ouest), par exemple pour combler un trou signalé.
    if (args.tuile) {
        const [la, lo] = args.tuile.split(',').map(Number);
        const ti = tiles.findIndex(t => t[0] === la && t[1] === lo);
        if (ti < 0) throw new Error(`Tuile ${args.tuile} inconnue (coin sud-ouest multiple de 5, sur terre)`);
        const r = await crawlTile(tiles[ti], key, now);
        if (r.ok) state.pending = (state.pending || []).filter(x => x !== ti);
        saveState(state);
        console.log(`Tuile ${args.tuile} (n° ${ti}) : ${r.ok ? 'complète' : 'INCOMPLÈTE'}, ${r.touched} cellules écrites.`);
        return;
    }
    let touched = 0;
    const pending = new Set((state.pending || []).filter(ti => Number.isInteger(ti) && ti >= 0 && ti < tiles.length));
    for (const ti of [...pending]) {
        if (Date.now() > DEADLINE) break;
        const r = await crawlTile(tiles[ti], key, now);
        touched += r.touched;
        if (r.ok) pending.delete(ti);
        if (r.budget) break;
    }

    for (let ti = state.cursor; ti < tiles.length; ti++) {
        const r = await crawlTile(tiles[ti], key, now);
        touched += r.touched;
        if (r.budget) { state.cursor = ti; break; }
        if (!r.ok) pending.add(ti);
        state.cursor = ti + 1;
        state.updated = touched;
        state.pending = [...pending];
        saveState(state);
        if (Date.now() > DEADLINE) { console.log('Budget épuisé — arrêt propre.'); break; }
        await sleep(DELAY_MS);
    }

    if (state.cursor >= tiles.length) state.cursor = 0;
    state.pending = [...pending];
    saveState(state);
    console.log(`OK : curseur ${state.cursor}/${tiles.length}, ${state.pending.length} tuile(s) en attente, ${touched} cellules écrites ce run.`);
}

main().catch(e => { console.error(e); process.exit(1); });
