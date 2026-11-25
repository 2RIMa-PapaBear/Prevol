import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const DONNEES_COMPRESSEES = [
    'data/airports.json',
    'data/sia-airspaces.json',
    'data/obstacles.json',
    'data/radio-points.json',
];

export const SCRIPT_COMPRESSION = 'scripts/donnees-compressees.mjs';

export const versCompresse = (rel) => `${rel}.gz`;

export function compresser(root, rel) {
    return zlib.gzipSync(fs.readFileSync(path.join(root, rel)), { level: 9 });
}
