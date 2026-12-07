#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mergeIntoRadioPoints, applySiaVrps, verifySiaLayer, loadSiaRadioLayer, applyBeLayer, verifyBeLayer } from './lib/sia-navaids.mjs';
import { paysBeLu } from '../js/territoire-be-lu.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'radio-points.json');
const SIA_LAYER = path.join(ROOT, 'data', 'sia-radio-layer.json');
const BE_LAYER = path.join(ROOT, 'data', 'be-radio-layer.json');
const TERRITOIRE = path.join(ROOT, 'data', 'territoire-be-lu.json');
const BASE = 'https://api.core.openaip.net/api';
const LIMIT = 200;
const DELAY_MS = 150;
const MAX_RETRIES = 4;
const SIA_ONLY = process.argv.includes('--sia-only');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const snap = loadSiaRadioLayer(SIA_LAYER);
if (!snap) {
    console.error('BASE SIA MANQUANTE : data/sia-radio-layer.json absent ou invalide.');
    console.error('Règle pilote : SIA en priorité, openAIP ne fait que compléter —');
    console.error('refus de générer un fichier sans sa base officielle.');
    console.error('Régénérer la base : node scripts/fetch-sia-airac.mjs --xml=<XML_SIA_date.xml>');
    process.exit(1);
}
const lireJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const beLayer = lireJson(BE_LAYER);
const territoire = lireJson(TERRITOIRE);
if (!beLayer || !territoire) {
    console.error('BASE BELGE MANQUANTE : data/be-radio-layer.json ou data/territoire-be-lu.json absent : openAIP n’est jamais utilisé en Belgique ni au Luxembourg.');
    process.exit(1);
}
console.log(`Base SIA chargée : ${snap.navaids.length} navaids + ${(snap.vrps || []).length} VRP officiels (AIRAC ${snap.airac})`);

async function getKey() {
    if (process.env.OPENAIP_API_KEY) return process.env.OPENAIP_API_KEY;
    try {
        const mod = await import(pathToFileURL(path.join(ROOT, 'js', 'config.local.js')).href);
        return mod.OPENAIP_API_KEY;
    } catch {
        throw new Error('Clé openAIP introuvable : OPENAIP_API_KEY (env) ou js/config.local.js');
    }
}
async function fetchAll(key, collection) {
    const items = [];
    let page = 1, totalPages = Infinity;
    while (page <= totalPages) {
        const url = `${BASE}/${collection}?page=${page}&limit=${LIMIT}`;
        let json = null;
        for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
            const res = await fetch(url, { headers: { 'x-openaip-api-key': key } });
            if (res.ok) { json = await res.json(); break; }
            if (res.status === 429 || res.status >= 500) {
                await sleep(1000 * attempt);
                continue;
            }
            throw new Error(`${collection} page ${page}: HTTP ${res.status} ${await res.text()}`);
        }
        if (!json) throw new Error(`${collection} page ${page}: épuisé après ${MAX_RETRIES} essais`);
        totalPages = json.totalPages ?? 1;
        items.push(...(json.items ?? []));
        process.stdout.write(`\r  ${collection}: ${items.length}/${json.totalCount ?? '?'}   `);
        page++;
        await sleep(DELAY_MS);
    }
    process.stdout.write('\n');
    return items;
}

const r5 = (v) => Math.round(v * 1e5) / 1e5;
function applyBaseSia(rp) {
    const st = mergeIntoRadioPoints(rp, snap, { effDate: snap.airac });
    applySiaVrps(rp, snap.vrps || [], { effDate: snap.airac });
    const be = applyBeLayer(rp, beLayer, territoire, paysBeLu);
    console.log(`AIP belge : ${be.ajoutes} balises et ${be.vrpsAjoutes} points de report ajoutés, ${be.retires} balises et ${be.vrpsRetires} points de report openAIP retirés (Belgique, Luxembourg)`);
    return st;
}
if (SIA_ONLY) {
    const rp = JSON.parse(fs.readFileSync(OUT, 'utf8'));
    const st = applyBaseSia(rp);
    const err = verifySiaLayer(rp, snap) || verifyBeLayer(rp, beLayer, territoire, paysBeLu);
    if (err) {
        console.error('INTÉGRITÉ SIA REFUSÉE : ' + err + ' — fichier NON modifié.');
        process.exit(1);
    }
    fs.writeFileSync(OUT, JSON.stringify(rp));
    console.log(`OK : base SIA ré-appliquée — ${st.matched} navaids rapprochés, ${st.added} ajoutés, `
        + `${rp.counts.vrpsSia} VRP officiels (AIRAC ${snap.airac}) → ${path.relative(ROOT, OUT)}`);
    process.exit(0);
}

const key = await getKey();
console.log('Récupération /navaids…');
const navaidsRaw = await fetchAll(key, 'navaids');
console.log('Récupération /reporting-points…');
const vrpsRaw = await fetchAll(key, 'reporting-points');
const navaids = [];
const byType = {};
for (const it of navaidsRaw) {
    const [lon, lat] = it.geometry?.coordinates ?? [];
    if (!isFinite(lat) || !isFinite(lon)) continue;
    const f = it.frequency?.value;
    const freq = f != null && isFinite(+f) ? +f : null;
    const unit = it.frequency?.unit ?? null;
    navaids.push([it.type ?? 0, it.identifier ?? '?', r5(lat), r5(lon), freq, unit]);
    const t = (byType[it.type ?? 0] ??= { n: 0, ndb: 0, vor: 0, ex: [] });
    t.n++;
    if (unit === 1 && freq >= 150 && freq <= 1100) t.ndb++;
    else if (unit === 2 && freq >= 108 && freq <= 118) t.vor++;
    if (t.ex.length < 3) t.ex.push(`${it.identifier}@${freq}${unit === 1 ? 'kHz' : 'MHz'}`);
}
const vrps = [];
const byCountry = {};
for (const it of vrpsRaw) {
    const [lon, lat] = it.geometry?.coordinates ?? [];
    if (!isFinite(lat) || !isFinite(lon)) continue;
    const name = (it.name ?? '').trim().slice(0, 24);
    if (!name) continue;
    vrps.push([name, r5(lat), r5(lon), it.country ?? '']);
    byCountry[it.country ?? ''] = (byCountry[it.country ?? ''] ?? 0) + 1;
}

const out = {
    generatedAt: new Date().toISOString(),
    counts: { navaids: navaids.length, vrps: vrps.length },
    navaids,
    vrps,
};
const st = applyBaseSia(out);
const integrite = verifySiaLayer(out, snap) || verifyBeLayer(out, beLayer, territoire, paysBeLu);
if (integrite) {
    console.error('INTÉGRITÉ SIA REFUSÉE : ' + integrite + ' — fichier NON régénéré '
        + '(l ancien data/radio-points.json est conservé).');
    process.exit(1);
}
console.log(`Base SIA appliquée : ${st.matched} navaids rapprochés, ${st.added} ajoutés, `
    + `${out.counts.vrpsSia} VRP officiels — openAIP ne complète que le reste du monde.`);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out));
const kb = (fs.statSync(OUT).size / 1024).toFixed(0);
console.log(`OK : ${OUT} (${kb} Ko) — ${out.navaids.length} navaids, ${out.vrps.length} points VFR`);
console.log('\nRépartition des types openAIP (classification par bande) :');
for (const t of Object.keys(byType).map(Number).sort((a, b) => a - b)) {
    const v = byType[t];
    console.log(`  type ${t} : ${String(v.n).padStart(5)} | NDB=${v.ndb} VOR=${v.vor} | ${v.ex.join(', ')}`);
}
const top = Object.entries(byCountry).sort((a, b) => b[1] - a[1]).slice(0, 8);
console.log('Points VFR par pays (top 8) :', top.map(([c, n]) => `${c}:${n}`).join(' '));
