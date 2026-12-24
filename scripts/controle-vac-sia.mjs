#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { airacInForce } from '../js/sia-data.js';
import { codesADemander, telechargerCartes } from './lib/maj-vac.mjs';
import { comparerCartes, rapportCartes } from './lib/controle-vac.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'data', 'vac-sia');
const PARALLELE = 3;
const lire = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const sortie = process.argv.find(a => a.startsWith('--sortie='))?.slice(9);

const index = lire(path.join(DIR, 'index.json'));
const codes = codesADemander(index.icacos, lire(path.join(ROOT, 'data', 'sia-airfields.json')).items);
const connues = new Set(index.icacos), modifiees = [];
const statuts = await telechargerCartes(index.airac, codes, {
    parallele: PARALLELE,
    surCarte: (code, buf) => {
        const f = path.join(DIR, `${code}.pdf`);
        if (connues.has(code) && !(fs.existsSync(f) && fs.readFileSync(f).equals(buf))) modifiees.push(code);
    },
});

const resultat = comparerCartes({ index, statuts, modifiees, enVigueur: airacInForce() });
const rapport = rapportCartes(resultat, new Date().toISOString().slice(0, 10));
console.log(rapport);
if (sortie) fs.writeFileSync(sortie, rapport);
process.exitCode = resultat.code;
