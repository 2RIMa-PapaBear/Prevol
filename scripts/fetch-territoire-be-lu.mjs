import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { coord } from './fetch-airspaces-be.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'territoire-be-lu.json');
const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));
const DOSSIER = args.gisco || path.join(ROOT, 'telechargement AIRAC', 'gisco');

export const MER_FIR_BRUXELLES = ['510521N 0023244E', '510700N 0020000E', '513000N 0020000E', '512223N 0032147E'];

const r5 = (v) => Math.round(v * 1e5) / 1e5;

export function anneauxGisco(geojson) {
    const out = [];
    for (const f of geojson.features || []) {
        const g = f.geometry;
        const polys = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
        for (const p of polys) if (Array.isArray(p[0]) && p[0].length >= 4) out.push(p[0].map(([lo, la]) => [r5(lo), r5(la)]));
    }
    return out;
}

function main() {
    const items = [];
    const sources = [];
    for (const pays of ['BE', 'LU']) {
        const f = path.join(DOSSIER, `${pays}.geojson`);
        if (!fs.existsSync(f)) throw new Error(`Contour GISCO absent : ${f}`);
        const anneaux = anneauxGisco(JSON.parse(fs.readFileSync(f, 'utf8')));
        if (!anneaux.length) throw new Error(`Contour GISCO vide : ${f}`);
        for (const c of anneaux) items.push({ pays, c });
        sources.push(`${pays} ${anneaux.length} anneau(x)`);
    }
    const mer = MER_FIR_BRUXELLES.map(coord);
    mer.push(mer[0]);
    items.push({ pays: 'BE', mer: 1, c: mer });
    const sortie = {
        source: 'Eurostat GISCO, pays 1:1 000 000 (2024) ; partie maritime de la FIR de Bruxelles : AIP Belgique ENR 2.1',
        items,
    };
    fs.writeFileSync(OUT, JSON.stringify(sortie) + '\n');
    console.log(`${items.length} contours (${sources.join(', ')}, mer de la FIR) → ${path.relative(ROOT, OUT)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
