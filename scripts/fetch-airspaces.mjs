#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FICHIER_CELLULES_VIDES, encoderVides, decoderVides } from '../js/cellules-vides.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'data', 'airspaces');
const CELLS_DIR = path.join(DIR, 'cells');
// Ancien état du crawl par bbox : obsolète depuis le passage aux exports par pays.
const CRAWL_STATE = path.join(DIR, '.crawl.json');
const VIDES_FILE = path.join(ROOT, FICHIER_CELLULES_VIDES);
const VIDES = (() => {
    try { return decoderVides(JSON.parse(fs.readFileSync(VIDES_FILE, 'utf8'))); } catch { return new Set(); }
})();
// openAIP a coupé les requêtes par zone (bbox, pos/dist) de son API : les espaces viennent
// désormais de ses exports par pays, publics et régénérés chaque nuit.
const EXPORTS = 'https://s3.openaip.net/openaip-system-exports';
const MAX_BASE_FT = 19500;
const DELAY_MS = 1000;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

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

// Le dépôt bride les rafales (429) : relances espacées. Un fichier qui ne vient pas arrête tout,
// sans rien écrire, pour ne jamais marquer vides des cellules faute de données.
async function telecharger(url, enTexte = false) {
    for (let essai = 1; essai <= 6; essai++) {
        try {
            const res = await fetch(url);
            if (res.status === 429 || res.status >= 500) throw new Error('HTTP ' + res.status);
            if (!res.ok) {
                const corps = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
                throw Object.assign(new Error(`HTTP ${res.status} ${corps}`), { definitif: true });
            }
            return enTexte ? await res.text() : await res.json();
        } catch (e) {
            if (e.definitif || essai === 6) throw new Error(`${url} : ${e.message}`);
            console.log(`  ${url.split('/').pop()} : ${e.message} — nouvel essai dans ${20 * essai} s`);
            await sleep(20000 * essai);
        }
    }
}
async function paysExportes() {
    const pays = [];
    let jeton = '';
    do {
        const xml = await telecharger(`${EXPORTS}?list-type=2&max-keys=1000${jeton ? '&continuation-token=' + encodeURIComponent(jeton) : ''}`, true);
        for (const m of xml.matchAll(/<Key>([a-z]{2})_asp\.json<\/Key>/g)) pays.push(m[1]);
        jeton = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1] || '';
    } while (jeton);
    if (!pays.length) throw new Error("Aucun export d'espaces aériens (xx_asp.json) dans le dépôt openAIP");
    return pays.sort();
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
function classer(it, byCell) {
    const nm = String(it.name || it.designator || '').toUpperCase();
    if (ADMIN_RE.test(nm)) return false;
    if ((limitToFt(it.lowerLimit) ?? 0) > MAX_BASE_FT) return false;
    if (limitToFt(it.upperLimit) == null) return false;
    const cell = cellOf(it);
    if (!cell) return false;
    const k = cell.join('_');
    (byCell.get(k) ?? byCell.set(k, new Map()).get(k)).set(it._id, compactItem(it));
    return true;
}

async function main() {
    fs.mkdirSync(CELLS_DIR, { recursive: true });
    const now = new Date().toISOString();
    const pays = await paysExportes();
    console.log(`Exports openAIP : ${pays.length} pays`);

    // Tout est téléchargé avant d'écrire : une cellule n'est réécrite qu'avec toutes ses sources.
    const byCell = new Map();
    for (const cc of pays) {
        const items = await telecharger(`${EXPORTS}/${cc}_asp.json`);
        if (!Array.isArray(items)) throw new Error(`${cc}_asp.json : tableau attendu`);
        let n = 0;
        for (const it of items) if (classer(it, byCell)) n++;
        console.log(`  ${cc} : ${items.length} espaces, ${n} retenus`);
        await sleep(DELAY_MS);
    }

    // Cellules des terres sans zone : une entrée dans l'index au lieu d'un fichier (quota de fichiers Free).
    const terres = new Set();
    for (const [la, lo, lb, lrb] of tilesWorld())
        for (let lat = la; lat < lb; lat++) for (let lon = lo; lon < lrb; lon++) terres.add(`${lat}_${lon}`);
    let pleines = 0, vides = 0;
    for (const k of new Set([...terres, ...byCell.keys()])) {
        const arr = byCell.has(k) ? [...byCell.get(k).values()] : [];
        const fichier = path.join(CELLS_DIR, `${k}.json`);
        if (arr.length) {
            VIDES.delete(k);
            fs.writeFileSync(fichier, JSON.stringify({ ts: now, n: arr.length, items: arr }));
            pleines++;
        } else {
            VIDES.add(k);
            fs.rmSync(fichier, { force: true });
            vides++;
        }
    }
    fs.writeFileSync(VIDES_FILE, JSON.stringify(encoderVides(VIDES)) + '\n');
    fs.rmSync(CRAWL_STATE, { force: true });
    const nZones = [...byCell.values()].reduce((a, m) => a + m.size, 0);
    console.log(`OK : ${nZones} zones → ${pleines} cellules écrites, ${vides} cellules vides.`);
}

main().catch(e => { console.error(e); process.exit(1); });
