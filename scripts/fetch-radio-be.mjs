#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { paquetBelge, cycleAirac, grilleTableau } from './fetch-freq-be.mjs';
import { coord } from './fetch-airspaces-be.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'be-radio-layer.json');
const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));

const GENRES = [
    [/\bVORTAC\b/, 'vor-tacan'],
    [/\b D?VOR\s*\/\s*DME\b/, 'vor-dme'],
    [/\bD?VOR\b/, 'vor'],
    [/\bTACAN\b/, 'tacan'],
    [/\bDME\b/, 'dme'],
    [/\bNDB\b/, 'ndb'],
];

export function balisesEnr41(html) {
    const tableau = html.match(/<table[\s\S]*?<\/table>/i)?.[0];
    if (!tableau) return [];
    const out = [];
    for (const ligne of grilleTableau(tableau)) {
        if (!ligne || ligne.length < 5) continue;
        const station = ` ${String(ligne[0] || '').replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim()}`;
        const k = GENRES.find(([re]) => re.test(station))?.[1];
        const ident = String(ligne[1] || '').trim();
        const p = coord(ligne[4]);
        if (!k || !/^[A-Z]{2,3}$/.test(ident) || !p) continue;
        const nom = station.replace(/\b(?:D?VOR|VORTAC|DME|TACAN|NDB)\b|\//g, ' ').replace(/\s+/g, ' ').trim()
            .normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase() || null;
        const fm = String(ligne[2] || '').match(/(\d{3}\.\d+)\s*MHZ/i) || String(ligne[2] || '').match(/(\d{3,4}(?:\.\d+)?)\s*KHZ/i);
        const f = fm ? +fm[1] : null;
        const u = fm ? (/KHZ/i.test(fm[0]) ? 1 : 2) : null;
        const portee = String(ligne[6] || '').match(/DOC[^:]*:\s*(\d+)\s*NM/i);
        out.push({ k, ident, lat: p[1], lon: p[0], f, u, n: nom, r: portee ? +portee[1] : null });
    }
    return out;
}

const texteHtml = (h) => String(h).replace(/<[^>]*>/g, ' ').replace(/&#160;|&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const r5 = (v) => Math.round(v * 1e5) / 1e5;
export function pointsVfrAd2(html, code) {
    const pays = /^EL/.test(code) ? 'LU' : 'BE';
    const out = [];
    const ajouter = (nom, p, repere) => {
        if (!p || !/^[A-Z][A-Z0-9]{0,5}$/.test(nom) || out.some(v => v[0] === nom)) return;
        out.push([nom, r5(p[1]), r5(p[0]), pays, repere ? `${code} · ${repere}` : code]);
    };
    for (const [t] of String(html).matchAll(/<table[\s\S]*?<\/table>/gi)) {
        if (!/landmark/i.test(texteHtml(t.match(/<thead[\s\S]*?<\/thead>/i)?.[0] || ''))) continue;
        for (const ligne of grilleTableau(t)) {
            const i = ligne.findIndex(c => coord(c));
            if (i < 1) continue;
            const reperes = [...new Set(ligne.slice(1, i).map(c => String(c).trim()).filter(c => c && !/bDMEb/.test(c)))];
            ajouter(String(ligne[0]).trim().toUpperCase(), coord(ligne[i]), reperes.join(' · '));
        }
    }
    const texte = texteHtml(html);
    for (const m of texte.matchAll(/reporting points?\s+([A-Z][A-Z0-9]{2,5})\s*\((?:[^()]{0,60}?,\s*)?(\d{6}(?:\.\d+)?\s*N\s*\d{7}(?:\.\d+)?\s*E)\)(?:\s+or\s+([A-Z][A-Z0-9]{2,5})\s*\((?:[^()]{0,60}?,\s*)?(\d{6}(?:\.\d+)?\s*N\s*\d{7}(?:\.\d+)?\s*E)\))?/g)) {
        ajouter(m[1], coord(m[2]), null);
        if (m[3]) ajouter(m[3], coord(m[4]), null);
    }
    return out;
}

function main() {
    const racine = paquetBelge(args.paquet);
    const html = fs.readFileSync(path.join(racine, 'eAIP_Main', 'html', 'eAIP', 'EB-ENR-4.1-en-GB.html'), 'utf8');
    const navaids = balisesEnr41(html);
    const dir = path.join(racine, 'eAIP_Main', 'html', 'eAIP');
    const vrps = [];
    for (const f of fs.readdirSync(dir).filter(f => /^EB-AD-2\.E[BL][A-Z]{2}-en-GB\.html$/.test(f)).sort()) {
        vrps.push(...pointsVfrAd2(fs.readFileSync(path.join(dir, f), 'utf8'), f.slice(8, 12)));
    }
    const sortie = { generatedAt: new Date().toISOString(), airac: cycleAirac(html), source: `AIP Belgique (skeyes) ENR 4.1, AD 2.22, ${path.basename(racine)}`, navaids, vrps };
    fs.writeFileSync(OUT, JSON.stringify(sortie) + '\n');
    console.log(`${navaids.length} balises radio belges et luxembourgeoises · AIRAC ${sortie.airac} → ${path.relative(ROOT, OUT)}`);
    console.log(navaids.map(n => `${n.ident} ${n.k}${n.f ? ` ${n.f}` : ''}`).join(', '));
    const parTerrain = {};
    for (const v of vrps) parTerrain[v[4].slice(0, 4)] = (parTerrain[v[4].slice(0, 4)] || 0) + 1;
    console.log(`${vrps.length} points de report VFR (AD 2.22)`, parTerrain);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
