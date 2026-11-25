import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DONNEES_COMPRESSEES } from '../js/json-compresse.js';

export { DONNEES_COMPRESSEES };

export const SCRIPT_COMPRESSION = 'js/json-compresse.js';

export const versCompresse = (rel) => `${rel}.gz`;

export function compresser(root, rel) {
    return zlib.gzipSync(fs.readFileSync(path.join(root, rel)), { level: 9 });
}
