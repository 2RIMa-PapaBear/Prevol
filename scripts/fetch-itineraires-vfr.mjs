#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyserEnr331, analyserMediterranee, lireFixesAixm, accrocherAuxVrp } from './lib/itineraires-vfr.mjs';
import { lireStatutsVac } from './lib/statut-vac.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'itineraires-vfr.json');
const TAR = process.platform === 'win32' ? 'C:\\Windows\\System32\\tar.exe' : 'tar';

export const CORRECTIONS = {
    'TMA CHAMBERY (référence VOR DME CBY)': { depuis: { WV: 'WC' } },
    'CTR NICE - CTR CANNES': { joindre: true },
    'LA MOLE / ST TROPEZ': { partager: true },
    'TMA NICE': { partager: true },
};

const O = 'obligatoire', D = 'sur-demande';
export const CARTE_SURVOL_MED = {
    src: 'AIP ENR 1.2-15, carte des itinéraires de survol en VFR de la Méditerranée occidentale',
    statuts: {
        LERMA: O, OMARD: D, MERLU: D, DA: D, DC: D, GURPA: O, LONSU: O, XC: O, HN: O, MB: D, TORTU: O,
        'WC CALVI': O, 'NW CALVI': O, IR: O, 'NW BASTIA': O, 'NW AJACCIO': O, 'S AJACCIO': O,
        POULP: O, NEGAT: O, DOKAR: O, MOULE: O, MIRSA: O, DOBIM: O,
    },
};
const FIXES_MED = ['LERMA', 'MERLU', 'LONSU', 'GURPA', 'OMARD', 'POULP', 'NEGAT', 'DOKAR', 'MOULE', 'TORTU', 'MIRSA', 'DOBIM'];

function dernier(re) {
    const dir = path.join(ROOT, 'telechargement AIRAC');
    const f = fs.readdirSync(dir).filter(n => re.test(n))
        .map(n => ({ f: path.join(dir, n), t: fs.statSync(path.join(dir, n)).mtimeMs }))
        .sort((a, b) => b.t - a.t)[0];
    return f?.f || null;
}

function dernierZip() {
    const dir = path.join(ROOT, 'telechargement AIRAC');
    const zips = fs.readdirSync(dir).filter(f => /^eaip_.*\.zip$/i.test(f))
        .map(f => ({ f: path.join(dir, f), t: fs.statSync(path.join(dir, f)).mtimeMs }))
        .sort((a, b) => b.t - a.t);
    if (!zips.length) throw new Error('aucun eaip_*.zip dans « telechargement AIRAC »');
    return zips[0].f;
}

function lireDepuisZip(zip) {
    const liste = execFileSync(TAR, ['-tf', zip], { maxBuffer: 64 * 1024 * 1024 }).toString().split(/\r?\n/);
    const entree = liste.find(l => /^FRANCE\/AIRAC-\d{4}-\d{2}-\d{2}\/html\/eAIP\/FR-ENR-3\.3-fr-FR\.html$/.test(l));
    if (!entree) throw new Error('FR-ENR-3.3-fr-FR.html introuvable dans le zip');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'enr33-'));
    try {
        execFileSync(TAR, ['-xf', zip, '-C', tmp, entree]);
        return { html: fs.readFileSync(path.join(tmp, entree), 'utf8'), airac: entree.match(/AIRAC-(\d{4}-\d{2}-\d{2})/)[1] };
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

function geomag() {
    const ctx = { window: {}, self: {}, console };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'vendor', 'geomag.js'), 'utf8'), ctx);
    const g = ctx.window.geomag || ctx.geomag || ctx.self.geomag;
    return (lat, lon) => g.field(lat, lon, 0).declination;
}

async function main() {
    const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));
    let html, airac;
    if (args.html) {
        html = fs.readFileSync(args.html, 'utf8');
        airac = args.airac || (args.html.match(/AIRAC-(\d{4}-\d{2}-\d{2})/) || [])[1] || 'inconnue';
    } else {
        const zip = args.zip || dernierZip();
        console.log(`Lecture de l'ENR 3.3 dans ${path.basename(zip)}`);
        ({ html, airac } = lireDepuisZip(zip));
    }
    const lire = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
    const rp = lire('radio-points.json');
    const navaids = rp.navaids.map(n => ({ ident: n[1], lat: n[2], lon: n[3] }));
    const vrps = rp.vrps.filter(v => v[3] === 'FR').map(([name, lat, lon, , desc]) => ({ name, lat, lon, desc: String(desc || '').replace(/^VRP-/i, '').trim() || null }));
    const aerodromes = lire('airports.json');
    const aixm = args.aixm || dernier(/^AIXM4\.5_all_FR_OM_.*\.xml$/i);
    if (!aixm) throw new Error('aucun export AIXM4.5_all_FR_OM_*.xml dans « telechargement AIRAC »');
    const fixes = lireFixesAixm(fs.readFileSync(aixm, 'utf8'), FIXES_MED);
    const enr331 = analyserEnr331(html, { navaids, aerodromes, declinaison: geomag(), corrections: CORRECTIONS });
    const accroches = accrocherAuxVrp(enr331.itineraires, vrps);
    const med = analyserMediterranee(html, { navaids, aerodromes, vrps, fixes, statuts: CARTE_SURVOL_MED.statuts });
    const itineraires = [...enr331.itineraires, ...med.itineraires];
    const ignores = [...enr331.ignores, ...med.ignores];
    const reports = Object.fromEntries(Object.entries(med.reports).map(([k, s]) => [k, { s, src: CARTE_SURVOL_MED.src }]));
    const points = new Map();
    for (const it of itineraires) for (const b of it.branches) for (const p of b) {
        if (!/^(LF|LS)[A-Z]{2}$/.test(p[2] || '') && !reports[`${p[0]},${p[1]}`]) points.set(`${p[0]},${p[1]}`, { lat: p[0], lon: p[1] });
    }
    if (!args['sans-vac']) {
        const terrains = Object.fromEntries(lire('sia-airfields.json').items.map(a => [a.code, a]));
        process.stdout.write(`Lecture des symboles sur les cartes VAC (${points.size} points)…`);
        const vac = await lireStatutsVac(ROOT, [...points.values()], { terrains, vrps, journal: () => process.stdout.write('.') });
        process.stdout.write('\n');
        Object.assign(reports, vac);
    }
    fs.writeFileSync(OUT, JSON.stringify({
        generatedAt: new Date().toISOString(),
        airac,
        source: 'SIA eAIP France ENR 3.3.1 (itinéraires de transit VFR de jour) et ENR 3.3.3 (survol de la Méditerranée occidentale)',
        itineraires,
        reports,
    }, null, 1));
    const lus = Object.values(reports);
    console.log(`${accroches} points recalés sur les points VFR du SIA ; statut lu pour ${lus.length} points (${lus.filter(r => r.s === 'obligatoire').length} obligatoires, ${lus.filter(r => r.s === 'sur-demande').length} sur demande)`);
    const n = itineraires.reduce((s, i) => s + i.branches.reduce((t, b) => t + b.length, 0), 0);
    console.log(`AIRAC ${airac} : ${itineraires.length} itinéraires, ${n} points → data/itineraires-vfr.json`);
    if (ignores.length) {
        console.log(`${ignores.length} textes sans position (non tracés) :`);
        for (const t of ignores) console.log(`  - ${t.slice(0, 140)}`);
    }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error(e); process.exit(1); });
