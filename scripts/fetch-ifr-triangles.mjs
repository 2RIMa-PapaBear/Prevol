#!/usr/bin/env node
// GEN 1.7 § 16.9.2.1 : les aérodromes ayant des activités IFR hors espace contrôlé sont signalés par un symbole
// placé dans l'axe de la piste utilisée pour les approches aux instruments (légende SCAN OACI 2026,
// « AD avec activités IFR (hors espace aérien contrôlé) »). Un seul triangle, du côté qui évite le survol
// d'une agglomération (choix du pilote, carte OACI 1/500 000).
// Usage : node scripts/fetch-ifr-triangles.mjs [--xml=XML_SIA_date.xml] [--zip=eaip_date.zip | --eaip=<dossier des fiches FR-AD-2.*.html> --airac=AAAA-MM-JJ]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expandItem } from '../js/agglomerations.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'ifr-hors-controle.json');
const TAR = process.platform === 'win32' ? 'C:\\Windows\\System32\\tar.exe' : 'tar';
export const LONGUEUR_NM = 6;
export const BASE_NM = 1.2;
const M_PAR_NM = 1852;
const CLASSES_CONTROLEES = new Set(['A', 'B', 'C', 'D', 'E']);
export const CHOIX_PILOTE = { LFMQ: '12', LFEC: '23', LFEY: '14', LFHP: '33' };

const txt = (body, tag) => (body.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [])[1]?.trim() ?? null;

function dernier(re) {
    const dir = path.join(ROOT, 'telechargement AIRAC');
    const f = fs.readdirSync(dir).filter(n => re.test(n))
        .map(n => ({ f: path.join(dir, n), t: fs.statSync(path.join(dir, n)).mtimeMs }))
        .sort((a, b) => b.t - a.t)[0];
    return f?.f || null;
}

export function lireAerodromesIfr(xml) {
    const ads = [];
    for (const m of xml.matchAll(/<Ad pk="[^"]*" lk="\[LF\]\[([A-Z0-9]{2})\]">([\s\S]*?)<\/Ad>/g)) {
        if (txt(m[2], 'TfcIfr') !== 'oui') continue;
        ads.push({ icao: `LF${m[1]}`, nom: txt(m[2], 'AdNomCarto'), lat: Number(txt(m[2], 'ArpLat')), lon: Number(txt(m[2], 'ArpLong')) });
    }
    return ads;
}

export function lirePistes(xml) {
    const pistes = new Map();
    for (const m of xml.matchAll(/<Rwy pk="[^"]*" lk="\[LF\]\[([A-Z0-9]{2})\]\[([^\]]+)\]">([\s\S]*?)(?=<Rwy pk=|<\/RwyS>)/g)) {
        const b = m[3];
        const [d1, d2] = m[2].split('/');
        const t1 = { qfu: d1, lat: Number(txt(b, 'LatThr1')), lon: Number(txt(b, 'LongThr1')) };
        const t2 = { qfu: d2, lat: Number(txt(b, 'LatThr2')), lon: Number(txt(b, 'LongThr2')) };
        if (![t1.lat, t1.lon, t2.lat, t2.lon].every(v => Number.isFinite(v) && v !== 0)) continue;
        const icao = `LF${m[1]}`;
        if (!pistes.has(icao)) pistes.set(icao, []);
        pistes.get(icao).push({ principale: txt(b, 'Principale') === 'oui', seuils: [t1, t2] });
    }
    return pistes;
}

export function lireQfuIac(listeZip) {
    const qfu = new Map();
    for (const l of listeZip) {
        const m = l.match(/^FRANCE\/AIRAC-[\d-]+\/html\/eAIP\/Cartes\/(LF[A-Z0-9]{2})\/AD_2_\1_IAC_RWY(\d{2}[LRC]?)_/);
        if (!m) continue;
        if (!qfu.has(m[1])) qfu.set(m[1], new Set());
        qfu.get(m[1]).add(m[2]);
    }
    return qfu;
}

function anneaux(g) {
    if (!g) return [];
    if (g.t === 1) return [g.c[0]];
    if (g.t === 2) return g.c.map(p => p[0]);
    return [];
}

function dansAnneau(x, y, r) {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i], [xj, yj] = r[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
}

export function espacesControlesAuSol(lat, lon, items) {
    return items.filter(it => CLASSES_CONTROLEES.has(it.cl) && Array.isArray(it.lo) && it.lo[0] === 0
        && anneaux(it.g).some(r => dansAnneau(lon, lat, r))).map(it => it.n);
}

function projecteur(lat0, lon0) {
    const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110574;
    return {
        xy: (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky],
        ll: (x, y) => [lat0 + y / ky, lon0 + x / kx],
    };
}

export function relevementDeg(a, b) {
    const p = projecteur(a.lat, a.lon);
    const [x, y] = p.xy(b.lat, b.lon);
    return (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
}

export function triangleIfr(sommet, relevement, longueurNm = LONGUEUR_NM, baseNm = BASE_NM) {
    const p = projecteur(sommet.lat, sommet.lon);
    const a = relevement * Math.PI / 180;
    const L = longueurNm * M_PAR_NM, h = baseNm * M_PAR_NM / 2;
    const cx = L * Math.sin(a), cy = L * Math.cos(a);
    const nx = Math.cos(a) * h, ny = -Math.sin(a) * h;
    return [[sommet.lat, sommet.lon], p.ll(cx + nx, cy + ny), p.ll(cx - nx, cy - ny)];
}

export function surfaceBatieKm2(tri, agglos, pasM = 100) {
    const p = projecteur(tri[0][0], tri[0][1]);
    const pts = tri.map(([la, lo]) => p.xy(la, lo));
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    const proches = agglos.map(a => ({ ...a, xy: a.rings.map(r => r.map(([la, lo]) => p.xy(la, lo))) }));
    let n = 0;
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += pasM) {
        for (let y = Math.min(...ys); y <= Math.max(...ys); y += pasM) {
            if (!dansAnneau(x, y, pts)) continue;
            if (proches.some(a => {
                let dedans = false;
                for (const r of a.xy) if (dansAnneau(x, y, r)) dedans = !dedans;
                return dedans;
            })) n++;
        }
    }
    return n * pasM * pasM / 1e6;
}

export function candidats(pistesAd, qfuIac) {
    const avecIac = (pistesAd || []).flatMap(rw => rw.seuils.map((t, i) => ({ rw, seuil: t, oppose: rw.seuils[1 - i] })))
        .filter(c => qfuIac.has(c.seuil.qfu));
    const principaux = avecIac.filter(c => c.rw.principale);
    return principaux.length ? principaux : avecIac;
}

export function chargerAgglos(bb) {
    const dir = path.join(ROOT, 'data', 'agglomerations');
    const out = new Map();
    for (let la = Math.floor(bb[0]); la <= Math.floor(bb[2]); la++) {
        for (let lo = Math.floor(bb[1]); lo <= Math.floor(bb[3]); lo++) {
            const f = path.join(dir, `${la}_${lo}.json`);
            if (!fs.existsSync(f)) continue;
            for (const it of JSON.parse(fs.readFileSync(f, 'utf8')).items) {
                const a = expandItem(it);
                const [s, w, n, e] = a.bbox;
                if (n < bb[0] || s > bb[2] || e < bb[1] || w > bb[3]) continue;
                out.set(a.id, a);
            }
        }
    }
    return [...out.values()];
}

export function cartesDesFiches(dossier, airac) {
    const cartes = new Set();
    for (const f of fs.readdirSync(dossier).filter(n => /^FR-AD-2\.LF[A-Z0-9]{2}-fr-FR\.html$/.test(n))) {
        for (const m of fs.readFileSync(path.join(dossier, f), 'utf8').matchAll(/href="(Cartes\/[^"]+\.pdf)"/gi)) cartes.add(`FRANCE/AIRAC-${airac}/html/eAIP/${m[1]}`);
    }
    return [...cartes];
}

function main() {
    const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));
    const xmlF = args.xml || dernier(/^XML_SIA_.*\.xml$/i);
    const zipF = args.eaip ? null : args.zip || dernier(/^eaip_.*\.zip$/i);
    if (args.eaip && !args.airac) throw new Error('--airac=AAAA-MM-JJ attendu avec --eaip');
    if (!xmlF || !(zipF || args.eaip)) throw new Error('XML_SIA_*.xml et eaip_*.zip attendus dans « telechargement AIRAC »');
    const xml = fs.readFileSync(xmlF, 'latin1');
    const liste = args.eaip ? cartesDesFiches(args.eaip, args.airac) : execFileSync(TAR, ['-tf', zipF], { maxBuffer: 64 * 1024 * 1024 }).toString().split(/\r?\n/);
    const airac = liste.map(l => l.match(/^FRANCE\/AIRAC-(\d{4}-\d{2}-\d{2})\//)?.[1]).find(Boolean);
    const espaces = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'sia-airspaces.json'), 'utf8')).items;
    const pistes = lirePistes(xml);
    const iac = lireQfuIac(liste);
    const items = [], rapport = [];
    for (const ad of lireAerodromesIfr(xml)) {
        if (espacesControlesAuSol(ad.lat, ad.lon, espaces).length) continue;
        const cands = candidats(pistes.get(ad.icao), iac.get(ad.icao) || new Set());
        if (!cands.length) { rapport.push(`${ad.icao} ${ad.nom} : aucune carte IAC par piste`); continue; }
        const evalues = cands.map(c => {
            const brg = relevementDeg(c.seuil, c.oppose);
            const rel = (brg + 180) % 360;
            const tri = triangleIfr(c.seuil, rel);
            const lats = tri.map(q => q[0]), lons = tri.map(q => q[1]);
            const bati = surfaceBatieKm2(tri, chargerAgglos([Math.min(...lats), Math.min(...lons), Math.max(...lats), Math.max(...lons)]));
            return { qfu: c.seuil.qfu, seuil: c.seuil, rel, bati };
        }).sort((a, b) => a.bati - b.bati);
        const choix = evalues.find(e => e.qfu === CHOIX_PILOTE[ad.icao]) || evalues[0];
        const egalite = evalues.length > 1 && Math.abs(evalues[1].bati - choix.bati) < 0.05;
        items.push({ icao: ad.icao, qfu: choix.qfu, sommet: [+choix.seuil.lat.toFixed(6), +choix.seuil.lon.toFixed(6)], rel: +choix.rel.toFixed(1) });
        rapport.push(`${ad.icao} ${ad.nom} : QFU ${choix.qfu}`
            + (evalues.length > 1 ? `  (bâti ${evalues.map(e => `${e.qfu}=${e.bati.toFixed(2)} km²`).join(', ')})${CHOIX_PILOTE[ad.icao] ? '  choix pilote' : egalite ? '  ÉGALITÉ' : ''}` : '  (seule piste avec IAC)'));
    }
    fs.writeFileSync(OUT, JSON.stringify({ airac, source: `${path.basename(xmlF)} + ${zipF ? path.basename(zipF) : `eAIP ${args.airac}`}`, longueurNm: LONGUEUR_NM, baseNm: BASE_NM, items }) + '\n');
    console.log(rapport.join('\n'));
    console.log(`${items.length} triangles → ${path.relative(ROOT, OUT)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
