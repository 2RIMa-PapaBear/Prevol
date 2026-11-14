#!/usr/bin/env node
// Fréquences de l'en-tête des cartes VAC (data/vac-sia) → data/freq-vac.json, une fois par cycle AIRAC.
// Lancé en fin de fetch-vac-atlas.mjs, ou seul : npm run vac-freq [-- LFTQ LFRV …] (sans écriture si des
// terrains sont nommés : simple lecture de contrôle).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lignesEntete, frequencesEntete, LECTURES_A_LA_MAIN } from './lib/vac-freq.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pdfjs = await import(pathToFileURL(path.join(ROOT, 'vendor/pdfjs-4.10.38.min.js')).href);
pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(ROOT, 'vendor/pdfjs-worker-4.10.38.min.js')).href;
const { lirePage } = await import(pathToFileURL(path.join(ROOT, 'js/vac-georef.js')).href);

export const empreinte = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16);

// Lignes d'en-tête et fréquences d'une carte VAC (tampon du PDF).
export async function lireVac(buf) {
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, fontExtraProperties: true, disableFontFace: true, verbosity: 0 }).promise;
    try {
        const d = await lirePage(await pdf.getPage(1), pdfjs.OPS);
        const lignes = lignesEntete(d.textes, d.H);
        return { lignes, freqs: frequencesEntete(lignes) };
    } finally { await pdf.destroy(); }
}

async function main() {
    const DIR = path.join(ROOT, 'data', 'vac-sia');
    const demandes = process.argv.slice(2).map(s => s.toUpperCase());
    const codes = demandes.length ? demandes
        : fs.readdirSync(DIR).filter(f => /^[A-Z0-9]{4}\.pdf$/.test(f)).map(f => f.slice(0, 4)).sort();
    const airac = (() => { try { return JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8')).airac || ''; } catch { return ''; } })();
    const airports = {}, vac = {}, sansFreq = [], echecs = [];
    for (const code of codes) {
        try {
            const buf = fs.readFileSync(path.join(DIR, `${code}.pdf`));
            let { lignes, freqs } = await lireVac(buf);
            vac[code] = empreinte(buf);
            const main = LECTURES_A_LA_MAIN[code];
            if (!freqs.length && main) {
                if (main.vac === vac[code]) freqs = main.freqs;
                else console.error(`⚠ ${code} : carte rééditée, la lecture à la main de scripts/lib/vac-freq.mjs est à refaire.`);
            }
            if (freqs.length) airports[code] = freqs; else sansFreq.push(code);
            if (demandes.length) { console.log(`${code}\n  ${lignes.join('\n  ')}`); console.log(freqs); }
        } catch (e) { echecs.push(`${code} (${String(e.message || e).slice(0, 60)})`); }
    }
    if (echecs.length) console.error(`⚠ cartes illisibles : ${echecs.join(', ')}`);
    if (demandes.length) return;
    const count = Object.values(airports).reduce((a, l) => a + l.length, 0);
    // `vac` : empreinte du PDF lu pour chaque terrain, vérifiée par test/freq-vac.test.mjs.
    fs.writeFileSync(path.join(ROOT, 'data', 'freq-vac.json'), JSON.stringify({ generatedAt: new Date().toISOString(), airac, count, airports, vac }));
    console.log(`fréquences des cartes VAC : ${count} fréq / ${Object.keys(airports).length} terrains → data/freq-vac.json (AIRAC ${airac})`);
    if (sansFreq.length) console.log(`  cartes sans fréquence en en-tête (${sansFreq.length}) : ${sansFreq.join(' ')}`);
    if (echecs.length) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
