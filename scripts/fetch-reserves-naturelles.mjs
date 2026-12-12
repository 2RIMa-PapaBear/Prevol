import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _simplifier } from './fetch-parcs-nationaux.mjs';

// Contours des réserves naturelles nationales (INPN via l'API Carto de l'IGN, module Nature) rattachés aux parcs et
// réserves (PRN) de l'export SIA, qui ne publie qu'un point pour la plupart (légende SCAN OACI 2026 : contour pointé).
// Rattachement par le nom usuel du SIA, puis contrôle : le point SIA doit être dans le contour ou à moins de
// DISTANCE_MAX_M ; les périmètres de protection sont écartés.
// Usage : node scripts/fetch-reserves-naturelles.mjs [--src=fichier.geojson]
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'reserves-naturelles.json');
const API = 'https://apicarto.ign.fr/api/nature/rnn';
export const DISTANCE_MAX_M = 3000;
const TOL_M = 40;

export const normaliser = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .replace(/\([^)]*\)/g, ' ').replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\b(RESERVE|NATURELLE|NATIONALE|DE|DU|DES|LA|LE|LES|L|D|ET|ILE|ILES)\b/g, ' ').replace(/\s+/g, ' ').trim();

const _memeNom = (a, b) => a === b || (a.length > 4 && b.length > 4 && (a.includes(b) || b.includes(a)));

function _distanceM([lat, lon], anneau) {
    const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110574;
    let dedans = false, d = Infinity;
    for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
        const [la1, lo1] = anneau[i], [la2, lo2] = anneau[j];
        if ((la1 > lat) !== (la2 > lat) && lon < (lo2 - lo1) * (lat - la1) / (la2 - la1) + lo1) dedans = !dedans;
        const ax = (lo1 - lon) * kx, ay = (la1 - lat) * ky, bx = (lo2 - lon) * kx, by = (la2 - lat) * ky;
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
        d = Math.min(d, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return dedans ? 0 : d;
}

function _anneaux(f) {
    const g = f.geometry;
    const polys = g?.type === 'MultiPolygon' ? g.coordinates : g?.type === 'Polygon' ? [g.coordinates] : [];
    return polys.map((poly) => _simplifier(poly[0], TOL_M).map(([lon, lat]) => [Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5]))
        .filter((r) => r.length >= 4);
}

export function construireReserves(geojson, prn, airac = null) {
    const reserves = (geojson?.features || [])
        .filter((f) => !/p[ée]rim[eè]tre de protection/i.test(f.properties?.nom_site || f.properties?.nom || ''))
        .map((f) => ({ f, nom: f.properties.nom_site || f.properties.nom, cle: normaliser(f.properties.nom_site || f.properties.nom), anneaux: _anneaux(f) }));
    const items = [], absents = [];
    for (const p of prn) {
        if (p.c || !p.p || !p.nu || /^PARC NATIONAL/i.test(p.nu)) continue;
        const cle = normaliser(p.nu);
        const proches = reserves.filter((r) => _memeNom(cle, r.cle) && r.anneaux.some((a) => _distanceM(p.p, a) <= DISTANCE_MAX_M));
        const exacts = proches.filter((r) => r.cle === cle);
        const base = exacts.length ? exacts : proches;
        const retenues = reserves.filter((r) => base.some((q) => q === r || q.cle === r.cle));
        if (!retenues.length) { absents.push(`${p.n} ${p.nu}`); continue; }
        items.push({
            n: p.n, nom: retenues.map((r) => r.nom).join(' / '),
            id: retenues.map((r) => r.f.properties.id_mnhn).filter(Boolean).join(','),
            anneaux: retenues.flatMap((r) => r.anneaux),
        });
    }
    return { data: { generatedAt: new Date().toISOString(), airac, source: 'INPN via API Carto IGN (module Nature), réserves naturelles nationales', items }, absents };
}

async function _toutCharger() {
    const features = [];
    for (let debut = 0; ; debut += 500) {
        const r = await (await fetch(`${API}?_limit=500&_start=${debut}`, { signal: AbortSignal.timeout(180000) })).json();
        features.push(...(r.features || []));
        if ((r.features || []).length < 500) break;
    }
    return { type: 'FeatureCollection', features };
}

export async function majReserves({ src = null } = {}) {
    const geojson = src ? JSON.parse(fs.readFileSync(src, 'utf8')) : await _toutCharger();
    if (!geojson.features.length) throw new Error('API Carto : aucune réserve naturelle nationale reçue');
    const survols = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'survol-reglemente.json'), 'utf8'));
    const { data, absents } = construireReserves(geojson, survols.prn, survols.airac ?? null);
    fs.writeFileSync(OUT, JSON.stringify(data) + '\n');
    const pts = data.items.reduce((t, i) => t + i.anneaux.reduce((u, r) => u + r.length, 0), 0);
    console.log(`${data.items.length} réserves rattachées, ${pts} sommets → data/reserves-naturelles.json (${Math.round(fs.statSync(OUT).size / 1024)} ko)`);
    if (absents.length) console.log(`Sans contour (point SIA conservé) : ${absents.join(' · ')}`);
    return data;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const src = process.argv.find((a) => a.startsWith('--src='));
    await majReserves({ src: src ? src.slice(6) : null });
}
