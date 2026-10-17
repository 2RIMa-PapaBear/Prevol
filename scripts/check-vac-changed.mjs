#!/usr/bin/env node
// ============================================================================
// CHECK VAC CHANGED — détecte les cartes VAC modifiées depuis le calage
//
//   node scripts/check-vac-changed.mjs           (rapport seul)
//   node scripts/check-vac-changed.mjs --update  (met à jour les hashes)
//   node scripts/check-vac-changed.mjs --stale   (marque stale:true dans le dataset)
//
// Chaque calage pilote porte overlay.vacHash (SHA-256 tronqué du PDF au
// moment du calage). À chaque AIRAC, fetch-vac-atlas.mjs remplace les
// PDFs modifiés — ce script compare les hashs et signale les terrains
// dont la carte a changé (le calage peut être décalé).
// ============================================================================
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATASET = resolve(ROOT, 'data/vac-circuits.json');
const VAC_DIR = resolve(ROOT, 'data/vac-sia');

const args = new Set(process.argv.slice(2));
const DO_UPDATE = args.has('--update');
const DO_STALE = args.has('--stale');

function hashPdf(icao) {
    try {
        const buf = readFileSync(resolve(VAC_DIR, `${icao}.pdf`));
        return createHash('sha256').update(buf).digest('hex').slice(0, 16);
    } catch { return null; }
}

const data = JSON.parse(readFileSync(DATASET, 'utf8'));
const calibre = Object.entries(data.items).filter(([, ad]) => ad?.overlay?.anchor === 'calage-pilote');

let changed = [], unchanged = 0, noHash = [], missing = [];

for (const [icao, ad] of calibre) {
    const current = hashPdf(icao);
    if (!current) { missing.push(icao); continue; }
    const stored = ad.overlay.vacHash;
    if (!stored) {
        noHash.push(icao);
        if (DO_UPDATE) {
            ad.overlay.vacHash = current;
            ad.overlay.vacAirac = data.airac || '';
        }
    } else if (stored !== current) {
        changed.push({ icao, old: stored, new: current, stale: !!ad.overlay.stale });
        if (DO_STALE) ad.overlay.stale = true;
    } else {
        unchanged++;
        if (DO_STALE) delete ad.overlay.stale;   // VAC revenue identique
    }
}

if (DO_UPDATE || DO_STALE) {
    writeFileSync(DATASET, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

console.log(`\n=== VAC CHANGÉES DEPUIS LE CALAGE ===`);
console.log(`Calés au total : ${calibre.length}`);
console.log(`Inchangées     : ${unchanged}`);
console.log(`MODIFIÉES      : ${changed.length}`);
if (changed.length) {
    console.log(`\n⚠ Terrains à RECALIER (VAC modifiée) :`);
    for (const c of changed) {
        console.log(`  ${c.icao}${c.stale ? ' (déjà marqué stale)' : ''}`);
    }
}
if (noHash.length) {
    console.log(`\nSans hash (première fois) : ${noHash.length}`);
    if (DO_UPDATE) console.log(`  → hashes ajoutés pour ${noHash.length} terrains`);
}
if (missing.length) console.log(`\nPDF introuvables : ${missing.join(', ')}`);
if (DO_STALE && changed.length) console.log(`\n→ ${changed.length} terrains marqués stale:true dans le dataset`);
