#!/usr/bin/env node
// Fréquences des aérodromes de l'AIP belge (AD 2.18, skeyes) → data/freq-be.json, une fois par cycle AIRAC.
// Source : le paquet eAIP posé à la main dans « telechargement AIRAC/eAIP_Package/eAIP_Package_MM-AAAA/ »
// (skeyes refuse les téléchargements automatiques). Même format que data/freq-sia.json, lu par js/freq-sia.js.
// Mêmes règles qu'en France : seules les fréquences publiées, au format XXX.YYY, bande VHF aviation seulement
// (UHF militaires, 121.500 de détresse et radiobalises écartés).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));
const MOIS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

export function paquetBelge(arg) {
    if (arg) return path.resolve(arg);
    const base = path.join(ROOT, 'telechargement AIRAC', 'eAIP_Package');
    const cands = fs.existsSync(base) ? fs.readdirSync(base).filter(d => /^eAIP_Package_\d{2}-\d{4}$/.test(d))
        .sort((a, b) => (a.slice(-4) + a.slice(-7, -5)).localeCompare(b.slice(-4) + b.slice(-7, -5))) : [];
    if (!cands.length) throw new Error('Aucun paquet eAIP_Package_MM-AAAA dans « telechargement AIRAC/eAIP_Package/ » (ou --paquet=)');
    return path.join(base, cands[cands.length - 1]);
}
export function cycleAirac(html) {
    const m = html.match(/valid from (\d{2}) ([A-Z]{3}) (\d{4})/);
    return m ? `${m[3]}-${String(MOIS[m[2]]).padStart(2, '0')}-${m[1]}` : null;
}
const texte = (h) => h.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

// Tableau HTML → grille de textes, cellules fusionnées (rowspan, colspan) recopiées dans chaque case couverte.
export function grilleTableau(html) {
    const corps = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)?.[1] || html;
    const lignes = [...corps.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => m[1]);
    const grille = [];
    const report = [];
    lignes.forEach((tr, r) => {
        grille[r] ||= [];
        let c = 0;
        const cellules = [...tr.matchAll(/<t([dh])([^>]*)>([\s\S]*?)<\/t\1>/gi)];
        for (const [, , attrs, contenu] of cellules) {
            while (report[c] && report[c].reste > 0) { grille[r][c] = report[c].texte; report[c].reste--; c++; }
            const rs = +(attrs.match(/rowspan="(\d+)"/i)?.[1] || 1);
            const cs = +(attrs.match(/colspan="(\d+)"/i)?.[1] || 1);
            const t = texte(contenu);
            for (let k = 0; k < cs; k++) {
                grille[r][c + k] = t;
                report[c + k] = { texte: t, reste: rs - 1 };
            }
            c += cs;
        }
        while (report[c] && report[c].reste > 0) { grille[r][c] = report[c].texte; report[c].reste--; c++; }
    });
    return grille;
}

// Service → type utilisé par Prévol (js/freq-sia.js). L'indicatif d'appel passe d'abord : l'AIP belge range
// « Charleroi Ground » dans la cellule fusionnée du service « TWR ». « Homer » (radiogoniomètre) devient VDF,
// que js/freq-sia.js écarte comme les « Gonio » du SIA ; un service sans type reconnu (« Rescue »,
// « operations ») n'est pas repris.
export function typeService(designation, indicatif = '') {
    const ind = String(indicatif).toUpperCase(), srv = String(designation).toUpperCase();
    if (/\bHOMER\b/.test(ind) || /\bVDF\b/.test(srv)) return 'VDF';
    if (/\bATIS\b/.test(srv)) return 'ATIS';
    if (/\bGROUND\b/.test(ind)) return 'GND';
    if (/\bDELIVERY\b|\bCLEARANCE\b/.test(ind)) return 'DEL';
    if (/\bTOWER\b/.test(ind)) return 'TWR';
    if (/\bAPPROACH\b|\bRADAR\b|\bDEPARTURE\b|\bARRIVAL\b/.test(ind)) return 'APP';
    if (/\bRADIO\b/.test(ind)) return 'A/A';
    if (/\bINFORMATION\b|\bINFO\b/.test(ind) || /\bAFIS\b/.test(srv)) return 'AFIS';
    if (/\bTWR\b/.test(srv)) return 'TWR';
    if (/\bGND\b|\bSMC\b/.test(srv)) return 'GND';
    if (/\bAPP\b|\bTAR\b/.test(srv)) return 'APP';
    if (/\bFIS\b/.test(srv)) return 'FIS';
    if (/A\/A|\bA\/G\b/.test(srv)) return 'A/A';
    return '';
}
const valeur = (v) => {
    const f = parseFloat(v);
    return Number.isFinite(f) && f >= 118 && f <= 136.975 + 1e-6 && Math.abs(f - 121.5) > 1e-6 ? f.toFixed(3) : null;
};

// Lignes du tableau AD 2.18 d'une fiche → fréquences, dans l'ordre de l'AIP, sans doublon (même type, même valeur).
export function frequencesAd218(html) {
    const i = html.indexOf('AD 2.18');
    const j = html.indexOf('AD 2.19', i);
    if (i < 0) return [];
    const section = html.slice(i, j > i ? j : undefined);
    const table = section.match(/<table[\s\S]*?<\/table>/i)?.[0];
    if (!table) return [];
    const out = [];
    for (const [service = '', indicatif = '', freq = '', hor = '', rem = ''] of grilleTableau(table)) {
        if (/^(NIL|)$/i.test(freq.trim())) continue;
        for (const brut of freq.match(/\d{3}\.\d{1,3}/g) || []) {
            const value = valeur(brut);
            if (!value) continue;
            const type = typeService(service, indicatif);
            if (!type) continue;
            if (out.some(f => f.type === type && f.value === value)) continue;
            out.push({
                type, name: indicatif || service, value,
                hor: hor && !/^NIL$/i.test(hor) ? hor : null,
                rem: rem && !/^NIL$/i.test(rem) ? rem : null,
            });
        }
    }
    return out;
}

// Terrains ULM : pas de tableau AD 2.18, la fréquence est dans « Basic Information » (« ”Büllingen Radio” -
// 118.980 (8.33 KHZ CH) - INFO only, no ATC »).
export function frequencesUlm(html) {
    const s = texte(html);
    const out = [];
    for (const m of s.matchAll(/Basic Information\s*[”“"']?([^”“"']{2,40}?\bRadio)[”“"']?\s*-\s*(\d{3}\.\d{1,3})/gi)) {
        const value = valeur(m[2]);
        if (value && !out.some(f => f.value === value)) out.push({ type: 'A/A', name: m[1].trim(), value, hor: null, rem: 'INFO only, no ATC' });
    }
    return out;
}

function main() {
    const racine = paquetBelge(args.paquet);
    const dir = path.join(racine, 'eAIP_Main', 'html', 'eAIP');
    const fiches = fs.readdirSync(dir).filter(f => /^EB-AD-2\.E[BL][A-Z]{2}-en-GB\.html$/.test(f)).sort();
    const airports = {};
    let airac = null, total = 0;
    for (const f of fiches) {
        const html = fs.readFileSync(path.join(dir, f), 'utf8');
        airac ||= cycleAirac(html);
        const code = f.match(/EB-AD-2\.(E[BL][A-Z]{2})/)[1];
        const ad218 = frequencesAd218(html);
        const freqs = ad218.length ? ad218 : frequencesUlm(html);
        if (freqs.length) { airports[code] = freqs; total += freqs.length; }
    }
    if (!airac) throw new Error('Cycle AIRAC introuvable dans les fiches AD 2');
    const sortie = {
        generatedAt: new Date().toISOString(),
        airac,
        source: `AIP Belgique (skeyes) AD 2.18, ${path.basename(racine)}`,
        counts: { airports: Object.keys(airports).length, frequencies: total, fiches: fiches.length },
        airports,
    };
    fs.writeFileSync(path.join(ROOT, 'data', 'freq-be.json'), JSON.stringify(sortie, null, 1) + '\n');
    console.log(`${sortie.counts.airports} terrains belges / ${fiches.length} fiches · ${total} fréquences · AIRAC ${airac} → data/freq-be.json`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
