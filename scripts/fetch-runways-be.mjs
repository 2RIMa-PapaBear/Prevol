#!/usr/bin/env node
// Pistes des aérodromes de l'AIP belge (AD 2.12, skeyes ; Luxembourg compris) → data/be-runways.json, une fois
// par cycle AIRAC, après la pose du paquet eAIP (voir scripts/fetch-freq-be.mjs). Même format que
// data/sia-runways.json, lu par js/runways-be.js : désignation, cap vrai, longueur × largeur, revêtement, et
// coordonnées des seuils quand l'AIP les publie. Sans coordonnées, les seuils restent absents : l'appli ne
// dessine pas une piste dont elle ne connaît pas la position, sauf relevé sur photo satellite (RELEVES_SATELLITE).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { paquetBelge, cycleAirac, grilleTableau } from './fetch-freq-be.mjs';
import { coord } from './fetch-airspaces-be.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));

const DESIG = /^(\d{2})([LRC]?)$/;

// Seuils que l'AIP ne publie pas, relevés sur photo satellite (Esri World Imagery, zoom 17, 0,77 m par pixel) à la
// demande du pilote (06/12/2026) : centre des barres blanches de seuil peintes sur l'herbe, chacune de la largeur
// d'une piste. Contrôle avec l'AD 2.12 : longueurs relevées 598 à 599 m (AIP 600) et 797 m (AIP 799), caps vrais
// 055° (AIP 055°) et 139,8° (AIP 139°). Pistes marquées « releve: 'satellite' » : l'appli le signale.
export const RELEVES_SATELLITE = {
    EBSH: {
        '05L': [50.036022, 5.401258], '23R': [50.039095, 5.408121],
        '05R': [50.035560, 5.401744], '23L': [50.038663, 5.408607],
        '14L': [50.039419, 5.401446], '32R': [50.033947, 5.408651],
        '14R': [50.039062, 5.400787], '32L': [50.033582, 5.407982],
    },
};
// Complète les seuils absents de l'AIP par ceux du relevé ; une piste dont l'AIP publie les seuils est laissée.
export function appliquerReleves(code, pistes) {
    const r = RELEVES_SATELLITE[code];
    if (!r) return pistes;
    for (const p of pistes) {
        if (p.t1?.lat != null || !r[p.t1?.id] || !r[p.t2?.id]) continue;
        for (const t of [p.t1, p.t2]) [t.lat, t.lon] = r[t.id];
        p.releve = 'satellite';
    }
    return pistes;
}
// QFU opposé : 05L → 23R, 14 → 32.
export function oppose(d) {
    const m = String(d).match(DESIG);
    if (!m) return null;
    const n = (+m[1] + 18 - 1) % 36 + 1;
    return String(n).padStart(2, '0') + ({ L: 'R', R: 'L', C: 'C', '': '' })[m[2]];
}
// « GRASS », « CONC / ASPH », « ASPH » : même vocabulaire que data/sia-runways.json.
export function revetement(t) {
    const s = String(t || '').toUpperCase();
    if (/\b(ASPH|CONC|BIT|ASPHALT|CONCRETE|PEM)\b/.test(s)) return 'revêtue';
    if (/\b(GRASS|TURF|GRAVEL|SAND|EARTH|DIRT)\b/.test(s)) return 'non revêtue';
    return null;
}

// Tableau AD 2.12 : par piste, trois lignes (cellules fusionnées) ; la colonne 5 porte successivement les
// coordonnées du seuil, celles de l'extrémité de piste et l'ondulation du géoïde.
export function pistesAd212(html, code) {
    const i = html.indexOf('AD 2.12'), j = html.indexOf('AD 2.13', i);
    if (i < 0) return [];
    const bloc = html.slice(i, j > i ? j : undefined);
    const tableau = bloc.match(/<table[\s\S]*?<\/table>/i)?.[0];
    if (!tableau) return [];
    const qfu = new Map();
    for (const ligne of grilleTableau(tableau)) {
        const d = String(ligne?.[0] || '').trim();
        if (!DESIG.test(d)) continue;
        const q = qfu.get(d) || { id: d, brg: null, len: null, wid: null, surf: null, col5: [], col6: ligne[5] || '' };
        q.brg ??= (m => (m ? +m[1] : null))(String(ligne[1] || '').match(/(\d{3}(?:\.\d+)?)\s*°/));
        const dim = String(ligne[2] || '').replace(/(\d)\s+(\d{3})\b/g, '$1$2').match(/(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)/i);
        if (dim) { q.len ??= +dim[1]; q.wid ??= +dim[2]; }
        q.surf ??= revetement(ligne[3]);
        q.col5.push(String(ligne[4] || ''));
        qfu.set(d, q);
    }
    const pistes = [];
    const vus = new Set();
    for (const [d, q] of qfu) {
        if (vus.has(d)) continue;
        const o = qfu.get(oppose(d));
        vus.add(d);
        if (o) vus.add(o.id);
        const seuil = (x) => {
            const c = coord(x.col5[0] || '');
            const alt = String(x.col6).match(/THR\s*([\d.]+)\s*FT/i);
            return { id: x.id, lat: c ? c[1] : null, lon: c ? c[0] : null, altFt: alt ? Math.round(+alt[1]) : null };
        };
        pistes.push({
            d: o ? `${d}/${o.id}` : d,
            len: q.len ?? o?.len ?? null,
            wid: q.wid ?? o?.wid ?? null,
            surf: q.surf ?? o?.surf ?? null,
            main: false,
            brg: q.brg,
            t1: seuil(q),
            t2: o ? seuil(o) : null,
        });
    }
    // Piste principale : la plus longue (revêtue d'abord), comme le SIA.
    const tri = [...pistes].sort((a, b) => (b.surf === 'revêtue') - (a.surf === 'revêtue') || (b.len || 0) - (a.len || 0));
    if (tri[0]) tri[0].main = true;
    return pistes;
}

function main() {
    const racine = paquetBelge(args.paquet);
    const dir = path.join(racine, 'eAIP_Main', 'html', 'eAIP');
    const fiches = fs.readdirSync(dir).filter(f => /^EB-AD-2\.E[BL][A-Z]{2}-en-GB\.html$/.test(f)).sort();
    const items = {};
    let airac = null, avecSeuils = 0;
    for (const f of fiches) {
        const html = fs.readFileSync(path.join(dir, f), 'utf8');
        airac ||= cycleAirac(html);
        const code = f.slice(8, 12);
        const pistes = appliquerReleves(code, pistesAd212(html, code));
        if (!pistes.length) continue;
        items[code] = pistes;
        if (pistes.some(p => p.t1?.lat != null && p.t2?.lat != null)) avecSeuils++;
    }
    if (!airac) throw new Error('Cycle AIRAC introuvable dans les fiches AD 2');
    const sortie = { generatedAt: new Date().toISOString(), airac, source: `AIP Belgique (skeyes) AD 2.12, ${path.basename(racine)}`, count: Object.keys(items).length, items };
    fs.writeFileSync(path.join(ROOT, 'data', 'be-runways.json'), JSON.stringify(sortie) + '\n');
    console.log(`${sortie.count} terrains / ${fiches.length} fiches · ${avecSeuils} avec seuils · AIRAC ${airac} → data/be-runways.json`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
