#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES } from './seo-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JOUR = 86400000;
const sortie = process.argv.find(a => a.startsWith('--sortie='))?.slice(9);
const aujourdhui = new Date(process.env.FRAICHEUR_DATE || Date.now());

const lireJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const nombre = (s) => Number(s.replace(/[\s  ,.]/g, ''));
const formater = (n) => n.toLocaleString('fr-FR').replace(/ /g, ' ');

const CHIFFRES = [
    {
        nom: 'terrains',
        motif: /(\d{1,3}(?:[\s  ,]\d{3})+)\s*\+?\s*(?:<\/(?:b|strong)>\s*)?(?:terrains|aéroports|airports|airfields|aerodromes)/gi,
        reel: () => lireJson('data/airports.json').length,
        attendu: (n) => Math.floor(n / 1000) * 1000,
        source: 'data/airports.json',
    },
    {
        nom: 'cartes VAC',
        motif: /(\d{2,4})\s*(?:<\/(?:b|strong)>\s*)?(?:cartes VAC|VAC charts)/gi,
        reel: () => lireJson('data/vac-sia/index.json').count,
        attendu: (n) => n,
        source: 'data/vac-sia/index.json',
    },
];

function derniereModif(file) {
    const d = execFileSync('git', ['log', '-1', '--format=%cs', '--invert-grep', '--grep=^\\[deploy\\]', '--', file],
        { cwd: ROOT, encoding: 'utf8' }).trim();
    return d ? new Date(`${d}T00:00:00Z`) : null;
}

const pagesAnciennes = [];
for (const p of PAGES) {
    const limite = p.changefreq === 'yearly' ? 365 : 183;
    const d = derniereModif(p.file);
    if (!d) continue;
    const age = Math.floor((aujourdhui - d) / JOUR);
    if (age > limite) pagesAnciennes.push({ file: p.file, date: d.toISOString().slice(0, 10), age, limite });
}

const chiffresPerimes = [];
for (const c of CHIFFRES) {
    const reel = c.reel();
    const attendu = c.attendu(reel);
    for (const p of PAGES) {
        const html = fs.readFileSync(path.join(ROOT, p.file), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
        const lignes = html.split('\n');
        lignes.forEach((ligne, i) => {
            for (const m of ligne.matchAll(c.motif)) {
                const affiche = nombre(m[1]);
                if (affiche !== attendu) {
                    chiffresPerimes.push({ file: p.file, ligne: i + 1, nom: c.nom, affiche, attendu, reel, source: c.source });
                }
            }
        });
    }
}

const lignes = [`# Contrôle de fraîcheur du site — ${aujourdhui.toISOString().slice(0, 10)}`, ''];
if (!pagesAnciennes.length && !chiffresPerimes.length) {
    lignes.push('Tout est à jour : aucune page trop ancienne, aucun chiffre de vitrine périmé.');
} else {
    if (chiffresPerimes.length) {
        lignes.push('## Chiffres périmés', '', '| Page | Ligne | Chiffre | Affiché | À afficher | Valeur réelle |', '|---|---|---|---|---|---|');
        for (const c of chiffresPerimes) {
            lignes.push(`| ${c.file} | ${c.ligne} | ${c.nom} | ${formater(c.affiche)} | ${formater(c.attendu)} | ${formater(c.reel)} (${c.source}) |`);
        }
        lignes.push('');
    }
    if (pagesAnciennes.length) {
        lignes.push('## Pages sans modification depuis longtemps', '', '| Page | Dernière modification | Âge | Limite |', '|---|---|---|---|');
        for (const p of pagesAnciennes) lignes.push(`| ${p.file} | ${p.date} | ${p.age} j | ${p.limite} j |`);
        lignes.push('');
    }
}
const rapport = lignes.join('\n') + '\n';
process.stdout.write(rapport);
if (sortie) fs.writeFileSync(sortie, rapport);
process.exit(pagesAnciennes.length || chiffresPerimes.length ? 1 : 0);
