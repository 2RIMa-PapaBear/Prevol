#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'data', 'agglomerations');
const CACHE = path.join(os.tmpdir(), 'prevol-agglomerations-cache');
const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));
const REFRESH = 'refresh' in args;

const CLC_URL = 'https://image.discomap.eea.europa.eu/arcgis/rest/services/Corine/CLC2018_WM/MapServer/0/query';
const OVERPASS_URLS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
];
const overpassQuery = (s, w, n, e) => `[out:json][timeout:180];node[place~"^(city|town|village)$"][name](${s},${w},${n},${e});out;`;
const OSM_PAS_DEG = 2;
const COMMUNES_URL = 'https://geo.api.gouv.fr/communes?fields=nom,code,centre,population&format=json';
const USER_AGENT = 'Prevol-fetch-agglomerations/1.0 (papabear56.free.fr)';
const BBOX_FR = [-5.6, 41.2, 9.8, 51.2];
const PAGE = 1000;
const SIMPLIF_DEG = 0.0004;
const COUPURE_M = 200;
const SURFACE_MIN_KM2 = 0.5;
const MARGE_LARGEUR_M = 200;
const NOM_MAX_M = 5000;
const CELL_DEG = 1;
const Q = 1e4;

fs.mkdirSync(CACHE, { recursive: true });
async function cached(name, fetcher) {
    const f = path.join(CACHE, name);
    if (!REFRESH && fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
    const data = await fetcher();
    fs.writeFileSync(f, JSON.stringify(data));
    return data;
}
async function getJson(url, tries = 4) {
    for (let i = 1; ; i++) {
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return await res.json();
        } catch (e) {
            if (i >= tries) throw e;
            console.log(`  nouvel essai (${e.message})…`);
            await new Promise(r => setTimeout(r, 3000 * i));
        }
    }
}

function clcPage(offset) {
    const p = new URLSearchParams({
        where: "Code_18 IN ('111','112')",
        geometry: BBOX_FR.join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326',
        spatialRel: 'esriSpatialRelIntersects', outFields: 'Code_18,Area_Ha',
        orderByFields: 'OBJECTID', resultOffset: String(offset), resultRecordCount: String(PAGE),
        maxAllowableOffset: String(SIMPLIF_DEG), geometryPrecision: '5', f: 'geojson',
    });
    return getJson(`${CLC_URL}?${p}`);
}

console.log('Corine Land Cover 2018 — tissu urbain continu (111) et discontinu (112)…');
const zones = [];
for (let offset = 0; ; offset += PAGE) {
    const page = await cached(`clc-${offset}.json`, () => clcPage(offset));
    for (const f of page.features || []) {
        const g = f.geometry;
        if (!g) continue;
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
        const rings = polys.map(p => p[0]).filter(r => r && r.length >= 4);
        if (rings.length) zones.push({ code: f.properties.Code_18, km2: f.properties.Area_Ha / 100, rings });
    }
    process.stdout.write(`\r  ${zones.length} zones`);
    if ((page.features || []).length < PAGE) break;
}
console.log();

async function overpass(query) {
    for (let tour = 1; tour <= 4; tour++) {
        for (const url of OVERPASS_URLS) {
            try {
                const res = await fetch(url, {
                    method: 'POST',
                    headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: 'data=' + encodeURIComponent(query),
                    signal: AbortSignal.timeout(240000),
                });
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const data = await res.json();
                if (data.remark && /error|timed out/i.test(data.remark)) throw new Error(data.remark.slice(0, 80));
                return data;
            } catch (e) {
                console.log(`\n  ${new URL(url).host} : ${e.message}`);
            }
        }
        await new Promise(r => setTimeout(r, 30000 * tour));
    }
    throw new Error('aucun serveur Overpass disponible — relancez plus tard (les carrés déjà reçus restent en cache)');
}
console.log(`Villes et villages OpenStreetMap (Overpass, carrés de ${OSM_PAS_DEG}°)…`);
const RANG = { city: 3, town: 2, village: 1 };
const lieux = [];
for (let s = Math.floor(BBOX_FR[1]); s < BBOX_FR[3]; s += OSM_PAS_DEG)
    for (let w = Math.floor(BBOX_FR[0]); w < BBOX_FR[2]; w += OSM_PAS_DEG) {
        const page = await cached(`osm-${s}_${w}.json`, () => overpass(overpassQuery(s, w, s + OSM_PAS_DEG, w + OSM_PAS_DEG)));
        for (const e of page.elements || []) {
            if (!e.tags?.name || !RANG[e.tags.place]) continue;
            lieux.push({ nom: e.tags.name, rang: RANG[e.tags.place], pop: parseInt(String(e.tags.population || '').replace(/\D/g, ''), 10) || 0, lon: e.lon, lat: e.lat });
        }
        process.stdout.write(`\r  ${lieux.length} lieux`);
    }
console.log();

console.log('Communes françaises (geo.api.gouv.fr) — pour écarter les agglomérations étrangères…');
const communes = (await cached('communes.json', () => getJson(COMMUNES_URL)))
    .filter(c => c.centre?.coordinates)
    .map(c => ({ lon: c.centre.coordinates[0], lat: c.centre.coordinates[1] }));
console.log(`  ${communes.length} communes`);

const M_LAT = 110540;
const mLon = lat => 111320 * Math.cos(lat * Math.PI / 180);
for (const z of zones) {
    let s = 90, w = 180, n = -90, e = -180;
    for (const r of z.rings) for (const [lon, lat] of r) { s = Math.min(s, lat); n = Math.max(n, lat); w = Math.min(w, lon); e = Math.max(e, lon); }
    z.bb = [s, w, n, e];
}
function distPtSegM(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function ringsProchesM(ra, rb, maxM) {
    const lat0 = ra[0][1], kx = mLon(lat0);
    const P = r => r.map(([lon, lat]) => [lon * kx, lat * M_LAT]);
    const a = P(ra), b = P(rb);
    for (const [u, v] of [[a, b], [b, a]]) {
        for (const [px, py] of u) {
            for (let i = 0; i < v.length - 1; i++) {
                if (distPtSegM(px, py, v[i][0], v[i][1], v[i + 1][0], v[i + 1][1]) <= maxM) return true;
            }
        }
    }
    return false;
}
function dansAnneau(lon, lat, r) {
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i], [xj, yj] = r[j];
        if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

console.log(`Regroupement des zones à moins de ${COUPURE_M} m…`);
const parent = zones.map((_, i) => i);
const racine = i => (parent[i] === i ? i : (parent[i] = racine(parent[i])));
const CELL = 0.02, grid = new Map();
const margeLat = COUPURE_M / M_LAT;
zones.forEach((z, i) => {
    const margeLon = COUPURE_M / mLon(z.bb[0]);
    for (let a = Math.floor((z.bb[0] - margeLat) / CELL); a <= Math.floor((z.bb[2] + margeLat) / CELL); a++)
        for (let b = Math.floor((z.bb[1] - margeLon) / CELL); b <= Math.floor((z.bb[3] + margeLon) / CELL); b++) {
            const k = a + ',' + b;
            if (!grid.has(k)) grid.set(k, []);
            grid.get(k).push(i);
        }
});
const vus = new Set();
for (const ids of grid.values()) {
    for (let x = 0; x < ids.length; x++) for (let y = x + 1; y < ids.length; y++) {
        const i = ids[x], j = ids[y];
        const key = i < j ? i * 100000 + j : j * 100000 + i;
        if (vus.has(key)) continue;
        vus.add(key);
        if (racine(i) === racine(j)) continue;
        const A = zones[i].bb, B = zones[j].bb, mLo = COUPURE_M / mLon(A[0]);
        if (A[0] - margeLat > B[2] || B[0] - margeLat > A[2] || A[1] - mLo > B[3] || B[1] - mLo > A[3]) continue;
        if (zones[i].rings.some(ra => zones[j].rings.some(rb => ringsProchesM(ra, rb, COUPURE_M)))) parent[racine(i)] = racine(j);
    }
}
const groupes = new Map();
zones.forEach((z, i) => {
    const r = racine(i);
    if (!groupes.has(r)) groupes.set(r, []);
    groupes.get(r).push(z);
});
let agglos = [...groupes.values()].map(membres => {
    const km2 = membres.reduce((s, z) => s + z.km2, 0);
    const rings = membres.flatMap(z => z.rings);
    const bb = membres.reduce((b, z) => [Math.min(b[0], z.bb[0]), Math.min(b[1], z.bb[1]), Math.max(b[2], z.bb[2]), Math.max(b[3], z.bb[3])], [90, 180, -90, -180]);
    return { km2, largeurM: 2 * Math.sqrt(km2 / Math.PI) * 1000 + MARGE_LARGEUR_M, rings, bb };
}).filter(a => a.km2 >= SURFACE_MIN_KM2);
console.log(`  ${groupes.size} groupes, ${agglos.length} d'au moins ${SURFACE_MIN_KM2} km² (largeur + ${MARGE_LARGEUR_M} m de marge)`);

console.log('Nommage par le lieu OSM le plus important (ville > bourg > village, puis population)…');
const LIEU_CELL = 0.05, lieuxGrid = new Map();
for (const l of lieux) {
    const k = Math.floor(l.lat / LIEU_CELL) + ',' + Math.floor(l.lon / LIEU_CELL);
    if (!lieuxGrid.has(k)) lieuxGrid.set(k, []);
    lieuxGrid.get(k).push(l);
}
function lieuxDans(s, w, n, e) {
    const out = [];
    for (let a = Math.floor(s / LIEU_CELL); a <= Math.floor(n / LIEU_CELL); a++)
        for (let b = Math.floor(w / LIEU_CELL); b <= Math.floor(e / LIEU_CELL); b++)
            for (const l of lieuxGrid.get(a + ',' + b) || []) if (l.lat >= s && l.lat <= n && l.lon >= w && l.lon <= e) out.push(l);
    return out;
}
const communesGrid = new Map();
for (const c of communes) {
    const k = Math.floor(c.lat / LIEU_CELL) + ',' + Math.floor(c.lon / LIEU_CELL);
    if (!communesGrid.has(k)) communesGrid.set(k, []);
    communesGrid.get(k).push(c);
}
function enFrance(a) {
    const cLat = (a.bb[0] + a.bb[2]) / 2, cLon = (a.bb[1] + a.bb[3]) / 2, kx = mLon(cLat);
    const s = Math.min(a.bb[0], cLat - NOM_MAX_M / M_LAT), n = Math.max(a.bb[2], cLat + NOM_MAX_M / M_LAT);
    const w = Math.min(a.bb[1], cLon - NOM_MAX_M / kx), e = Math.max(a.bb[3], cLon + NOM_MAX_M / kx);
    for (let x = Math.floor(s / LIEU_CELL); x <= Math.floor(n / LIEU_CELL); x++)
        for (let y = Math.floor(w / LIEU_CELL); y <= Math.floor(e / LIEU_CELL); y++)
            for (const c of communesGrid.get(x + ',' + y) || []) {
                if (Math.hypot((c.lon - cLon) * kx, (c.lat - cLat) * M_LAT) <= NOM_MAX_M) return true;
                if (c.lat >= a.bb[0] && c.lat <= a.bb[2] && c.lon >= a.bb[1] && c.lon <= a.bb[3] && a.rings.some(r => dansAnneau(c.lon, c.lat, r))) return true;
            }
    return false;
}
let sansNom = 0;
for (const a of agglos) {
    if (!enFrance(a)) { sansNom++; a.hors = true; continue; }
    const dedans = lieuxDans(...a.bb).filter(l => a.rings.some(r => dansAnneau(l.lon, l.lat, r)));
    let choix = dedans.sort((x, y) => y.rang - x.rang || y.pop - x.pop)[0];
    if (!choix) {
        const cLat = (a.bb[0] + a.bb[2]) / 2, cLon = (a.bb[1] + a.bb[3]) / 2, kx = mLon(cLat);
        const dLat = NOM_MAX_M / M_LAT, dLon = NOM_MAX_M / kx;
        let bestD = NOM_MAX_M;
        for (const l of lieuxDans(cLat - dLat, cLon - dLon, cLat + dLat, cLon + dLon)) {
            const d = Math.hypot((l.lon - cLon) * kx, (l.lat - cLat) * M_LAT);
            if (d < bestD) { bestD = d; choix = l; }
        }
    }
    if (!choix) { sansNom++; a.hors = true; continue; }
    a.nom = choix.nom;
}
agglos = agglos.filter(a => !a.hors).sort((x, y) => y.km2 - x.km2);
console.log(`  ${agglos.length} agglomérations nommées (${sansNom} hors France écartées)`);

const encodeAnneau = r => {
    const out = []; let px = 0, py = 0;
    for (const [lon, lat] of r) {
        const x = Math.round(lon * Q), y = Math.round(lat * Q);
        if (out.length && x === px && y === py) continue;
        out.push(x - px, y - py); px = x; py = y;
    }
    return out;
};
const r4 = v => Math.round(v * Q) / Q;
const cellules = new Map();
agglos.forEach((a, id) => {
    const item = [id, a.nom, Math.round(a.largeurM), Math.round(a.km2 * 100) / 100, a.bb.map(r4), a.rings.map(encodeAnneau)];
    for (let la = Math.floor(a.bb[0] / CELL_DEG); la <= Math.floor(a.bb[2] / CELL_DEG); la++)
        for (let lo = Math.floor(a.bb[1] / CELL_DEG); lo <= Math.floor(a.bb[3] / CELL_DEG); lo++) {
            const k = `${la * CELL_DEG}_${lo * CELL_DEG}`;
            if (!cellules.has(k)) cellules.set(k, []);
            cellules.get(k).push(item);
        }
});
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });
let total = 0, plusGrosse = 0;
for (const [k, items] of cellules) {
    const f = path.join(OUT_DIR, `${k}.json`);
    fs.writeFileSync(f, JSON.stringify({ n: items.length, items }));
    const sz = fs.statSync(f).size;
    total += sz; plusGrosse = Math.max(plusGrosse, sz);
}
fs.writeFileSync(path.join(OUT_DIR, 'index.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    source: 'Corine Land Cover 2018 (classes 111-112) — © Union européenne, Copernicus Land Monitoring Service, AEE ; noms : © contributeurs OpenStreetMap (ODbL)',
    params: { coupureM: COUPURE_M, surfaceMinKm2: SURFACE_MIN_KM2, margeLargeurM: MARGE_LARGEUR_M, simplifDeg: SIMPLIF_DEG, quantif: Q, cellDeg: CELL_DEG },
    format: 'cellule <lat>_<lon>.json (coin sud-ouest, pas cellDeg) : items[] = [id, nom, largeurM (marge incluse), km2, [s, w, n, e], anneaux[] : [lon*1e4, lat*1e4, dlon, dlat, …]] ; une agglomération à cheval figure dans chaque cellule touchée (même id)',
    count: agglos.length,
    cells: Object.fromEntries([...cellules].map(([k, v]) => [k, v.length]).sort()),
}));
console.log(`Écrit : ${path.relative(ROOT, OUT_DIR)}/ — ${cellules.size} cellules, ${(total / 1024).toFixed(0)} Ko au total, la plus grosse ${(plusGrosse / 1024).toFixed(0)} Ko`);
