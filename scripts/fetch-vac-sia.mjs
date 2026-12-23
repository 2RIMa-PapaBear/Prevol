#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { airacInForce } from '../js/sia-data.js';
import { urlCarteVac, editionVisee, estPdfComplet, bilanCartes, memeDessin, reporterMesures } from './lib/maj-vac.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'data', 'vac-sia');
const CIRCUITS = path.join(ROOT, 'data', 'vac-circuits.json');
const PARALLELE = 6;
const lire = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const empreinte = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16);
const force = process.argv.includes('--force');
const demandee = process.argv.find(a => a.startsWith('--airac='))?.slice(8) || null;
if (demandee && !/^\d{4}-\d{2}-\d{2}$/.test(demandee)) { console.error('Format attendu : --airac=AAAA-MM-JJ'); process.exit(1); }

const index = lire(path.join(DIR, 'index.json'));
const terrains = lire(path.join(ROOT, 'data', 'sia-airfields.json'));
const airac = editionVisee(airacInForce(), terrains.airac, demandee);
if (!force && index.airac >= airac) {
    console.log(`Cartes VAC à jour : AIRAC ${index.airac}.`);
    process.exit(0);
}

async function telecharger(code) {
    let statut = 'erreur';
    for (let essai = 0; essai < 3; essai++) {
        if (essai) await new Promise(r => setTimeout(r, 2000 * essai));
        try {
            const res = await fetch(urlCarteVac(airac, code), { signal: AbortSignal.timeout(60000) });
            statut = res.status;
            if (statut === 404) return { statut };
            if (statut !== 200) continue;
            const buf = Buffer.from(await res.arrayBuffer());
            if (estPdfComplet(buf)) return { statut, buf };
            statut = 'PDF incomplet';
        } catch (e) { statut = e.name; }
    }
    return { statut };
}

const codes = [...new Set([...index.icacos, ...terrains.items.map(t => t.code).filter(c => /^LF[A-Z0-9]{2}$/.test(c))])].sort();
console.log(`Cartes VAC : édition ${airac}, ${codes.length} terrains à demander au SIA…`);
const statuts = {}, cartes = {}, file = [...codes];
await Promise.all(Array.from({ length: PARALLELE }, async () => {
    while (file.length) {
        const code = file.shift();
        const { statut, buf } = await telecharger(code);
        statuts[code] = statut;
        if (buf) cartes[code] = buf;
    }
}));

const bilan = bilanCartes(index.icacos, statuts);
if (bilan.refus) {
    console.error(`Cartes VAC inchangées (AIRAC ${index.airac}) : ${bilan.refus}.`);
    process.exit(1);
}

const pdfjs = await import(pathToFileURL(path.join(ROOT, 'vendor/pdfjs-4.10.38.min.js')).href);
pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(ROOT, 'vendor/pdfjs-worker-4.10.38.min.js')).href;
const { lirePage } = await import(pathToFileURL(path.join(ROOT, 'js/vac-georef.js')).href);
async function dessin(buf, numero) {
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, fontExtraProperties: true, disableFontFace: true, verbosity: 0 }).promise;
    try { return numero <= pdf.numPages ? await lirePage(await pdf.getPage(numero), pdfjs.OPS) : { segs: [], courbes: [] }; }
    finally { await pdf.destroy(); }
}

const circuits = lire(CIRCUITS);
const modifiees = [], reportees = [], aRemesurer = [];
for (const code of bilan.recues) {
    const f = path.join(DIR, `${code}.pdf`);
    const avant = fs.existsSync(f) ? fs.readFileSync(f) : null;
    if (avant?.equals(cartes[code])) continue;
    modifiees.push(code);
    const item = circuits.items[code];
    if (!avant || !(item?.ajustementM || item?.calageSecours)) continue;
    const page = item.calage?.page || item.calageSecours?.page || 1;
    const memes = memeDessin(await dessin(avant, page), await dessin(cartes[code], page));
    if (memes && reporterMesures(item, empreinte(avant), empreinte(cartes[code]))) reportees.push(code);
    else aRemesurer.push(code);
}

for (const code of modifiees) fs.writeFileSync(path.join(DIR, `${code}.pdf`), cartes[code]);
for (const code of bilan.disparues) {
    fs.rmSync(path.join(DIR, `${code}.pdf`), { force: true });
    delete circuits.items[code]?.calage;
}
fs.writeFileSync(CIRCUITS, JSON.stringify(circuits, null, 2) + '\n');
fs.writeFileSync(path.join(DIR, 'index.json'), JSON.stringify({ generatedAt: new Date().toISOString(), airac, count: bilan.recues.length, icacos: bilan.recues }, null, 1));
const liste = (l) => `${l.length}${l.length ? ` : ${l.join(' ')}` : ''}`;
console.log(`Cartes modifiées : ${liste(modifiees)}`);
console.log(`Nouvelles : ${liste(bilan.nouvelles)} · retirées : ${liste(bilan.disparues)}`);
console.log(`Réglages manuels conservés (dessin identique) : ${liste(reportees)} · à remesurer : ${liste(aRemesurer)}`);
for (const s of ['georef-vac.mjs', 'fetch-freq-vac.mjs']) execFileSync(process.execPath, [path.join(ROOT, 'scripts', s)], { stdio: 'inherit' });
