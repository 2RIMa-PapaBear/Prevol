#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'sup-sia.json');
const AIRPORTS = path.join(ROOT, 'data', 'airports.json');
const PAGE = 'https://www.sia.aviation-civile.gouv.fr/documents/supaip/aip/id/6';
const UA = 'metar-taf-visualiseur/1.0 (robot hebdo, préparation VFR)';

// Géographie des Sup : coordonnées des zones lues dans le PDF (pdftotext) + aérodromes de la ligne « Lieu ».
const SEC = String.raw`(?:''|’’|"|”|″|['’′]{1,2})?`;
const LAT = String.raw`(\d{2})\s?°\s?(\d{2})\s?['’′]\s?(\d{2}(?:[.,]\d+)?)\s?${SEC}\s?([NS])`;
const LON = String.raw`(\d{3})\s?°\s?(\d{2})\s?['’′]\s?(\d{2}(?:[.,]\d+)?)\s?${SEC}\s?([EW])`;
const RE_PAIRE = new RegExp(LAT + String.raw`[\s,;–-]*` + LON, 'g');
const RE_LAT_SEULE = new RegExp(String.raw`(?<!\d)` + LAT.replace('([NS])', '([NS])?'), 'g');
const RE_LON_SEULE = new RegExp(String.raw`(?:([NS])\s?,\s?)?` + LON, 'g');
// À incrémenter quand parseSupGeo s'améliore : les PDF déjà lus sont alors relus une fois.
const GEO_VERSION = 2;
const FIR = new Set(['LFFF', 'LFEE', 'LFRR', 'LFBB', 'LFMM']);
const dec = (d, m, s, h) => (+d + m / 60 + parseFloat(s.replace(',', '.')) / 3600) * (h === 'S' || h === 'W' ? -1 : 1);
const enMetropole = ([lat, lon]) => lat > 41 && lat < 51.6 && lon > -5.8 && lon < 10;
export function parseSupGeo(text, airportsByIcao = new Map()) {
    const pts = [];
    const ajoute = (p) => { if (enMetropole(p)) pts.push(p.map(v => Math.round(v * 1000) / 1000)); };
    const lignes = String(text || '').split(/\r?\n/);
    for (let i = 0; i < lignes.length; i++) {
        const l = lignes[i];
        const paires = [...l.matchAll(RE_PAIRE)];
        paires.forEach(m => ajoute([dec(m[1], m[2], m[3], m[4]), dec(m[5], m[6], m[7], m[8])]));
        const reste = paires.reduce((s, m) => s.replace(m[0], ' '), l);
        const lats = [...reste.matchAll(RE_LAT_SEULE)];
        if (!lats.length) continue;
        // Mise en page en colonnes : latitudes sur une ligne, longitudes (parfois précédées de « N, ») sur les deux
        // suivantes ; chaque latitude prend la longitude la plus proche en colonne.
        const lons = lignes.slice(i + 1).filter(x => x.trim()).slice(0, 2)
            .flatMap(x => [...x.matchAll(RE_LON_SEULE)].map(m => ({ m, x: m.index + m[0].indexOf('°') })));
        for (const la of lats) {
            const x = la.index + la[0].indexOf('°');
            const lo = lons.reduce((best, c) => (Math.abs(c.x - x) < Math.abs((best?.x ?? Infinity) - x) ? c : best), null);
            if (!lo || Math.abs(lo.x - x) > 20) continue;
            const h = la[4] || lo.m[1] || 'N';
            ajoute([dec(la[1], la[2], la[3], h), dec(lo.m[2], lo.m[3], lo.m[4], lo.m[5])]);
        }
    }
    const lieu = (String(text || '').match(/^\s*Lieux?\s?:.*$/m) || [''])[0];
    const ad = [...new Set((lieu.match(/\bLF[A-Z]{2}\b/g) || []).filter(c => !FIR.has(c)))];
    for (const c of ad) {
        const a = airportsByIcao.get(c);
        if (a && Number.isFinite(a.lat) && Number.isFinite(a.lon)) ajoute([a.lat, a.lon]);
    }
    const vus = new Set();
    return { pts: pts.filter(p => { const k = p.join(); return vus.has(k) ? false : vus.add(k); }), ad };
}
function pdftotextDisponible() {
    // xpdf sort de « -v » avec un code non nul : seul l'échec du lancement (ENOENT) compte.
    return !spawnSync('pdftotext', ['-v'], { stdio: 'ignore' }).error;
}
async function texteDuPdf(url) {
    const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const tmp = path.join(os.tmpdir(), `sup-${process.pid}-${Date.now()}.pdf`);
    fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
    try {
        return execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', tmp, '-'], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
    } finally { fs.rmSync(tmp, { force: true }); }
}
async function ajouterGeo(items) {
    let precedents = new Map();
    try {
        const old = JSON.parse(fs.readFileSync(OUT, 'utf8'));
        precedents = new Map((old.items || []).filter(i => Array.isArray(i.pts) && i.geoV === GEO_VERSION).map(i => [i.docId, i]));
    } catch { }
    const aFaire = items.filter(i => !precedents.has(i.docId));
    for (const it of items) {
        const p = precedents.get(it.docId);
        if (p) { it.pts = p.pts; it.ad = p.ad || []; it.geoV = GEO_VERSION; }
    }
    if (!aFaire.length) return { nouveaux: 0, echecs: 0 };
    if (!pdftotextDisponible()) {
        const msg = `pdftotext introuvable (paquet poppler-utils) : ${aFaire.length} Sup sans géographie`;
        if (process.env.CI) throw new Error(msg);
        console.warn('ATTENTION :', msg);
        return { nouveaux: 0, echecs: aFaire.length };
    }
    let airportsByIcao = new Map();
    try {
        const A = JSON.parse(fs.readFileSync(AIRPORTS, 'utf8'));
        airportsByIcao = new Map((Array.isArray(A) ? A : (A.airports || Object.values(A))).map(a => [a.icao, a]));
    } catch { }
    let echecs = 0;
    for (const it of aFaire) {
        try {
            const g = parseSupGeo(await texteDuPdf(it.url), airportsByIcao);
            it.pts = g.pts; it.ad = g.ad; it.geoV = GEO_VERSION;
        } catch (e) {
            echecs++;
            console.warn(`  ${it.num} : PDF illisible (${e.message}) — rapprochement par l'objet seulement`);
        }
    }
    return { nouveaux: aFaire.length - echecs, echecs };
}
export function parseSupRows(html) {
    const items = [];
    const rows = html.match(/<tr class="tr_ligne_document[^"]*">[\s\S]*?<\/tr>/g) || [];
    for (const row of rows) {
        const url = (row.match(/href="([^"]*documents\/download\/f\/d\/(\d+)\/?)"/) || [])[1];
        if (!url) continue;
        const docId = (row.match(/documents\/download\/f\/d\/(\d+)/) || [])[1];
        const decode = (x) => x
            .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"')
            .replace(/&#39;|&rsquo;/g, "'").replace(/&eacute;/g, 'é').replace(/&egrave;/g, 'è')
            .replace(/&ecirc;/g, 'ê').replace(/&agrave;/g, 'à').replace(/&ccedil;/g, 'ç')
            .replace(/&laquo;/g, '«').replace(/&raquo;/g, '»')
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
            .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
            .replace(/&amp;/g, '&');
        let txt = decode(row)
            .replace(/<img[^>]*>/g, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const num = (txt.match(/\b(\d{2,4})\/(\d{4})\b/) || [])[0] || '';
        if (!num) continue;
        const validite = txt.match(/Valide du (\d{4}-\d{2}-\d{2})(?:\D{0,10}au (\d{4}-\d{2}-\d{2}))?/) || [];
        const start = validite[1] || null;
        const end = validite[2] || null;
        const subject = (txt.replace(num, '').split(/Valide du /)[0] || '').replace(/^[\s:–-]+/, '').trim();
        const vfr = /name="VFR"[^>]*checked/.test(row);
        const ifr = /name="IFR"[^>]*checked/.test(row);
        const airac = /name="AIRAC"[^>]*checked/.test(row);
        items.push({ num, subject, start, end, ifr, vfr, airac, url, docId });
    }
    items.sort((a, b) => {
        const [na, ya] = a.num.split('/').map(Number);
        const [nb, yb] = b.num.split('/').map(Number);
        return (yb - ya) || (nb - na);
    });
    return items;
}

async function main() {
    console.log('Récupération de la page SUP AIP MÉTROPOLE…');
    const res = await fetch(PAGE, {
        headers: { 'user-agent': UA },
        signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const html = await res.text();
    const items = parseSupRows(html);
    if (items.length < 20) {
        throw new Error(`page inattendue : ${items.length} Sup seulement (format changé ?)`);
    }
    const geo = await ajouterGeo(items);
    const out = { generatedAt: new Date().toISOString(), count: items.length, items };
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(out));
    const vfr = items.filter(i => i.vfr).length;
    const situees = items.filter(i => i.pts?.length).length;
    console.log(`OK : ${OUT} — ${items.length} Sup en vigueur (dont ${vfr} VFR, ${items.length - vfr} IFR seules)`);
    console.log(`Géographie : ${situees}/${items.length} Sup situées (${geo.nouveaux} PDF lus ce jour, ${geo.echecs} échecs)`);
}
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error('ÉCHEC :', e.message); process.exit(1); });
