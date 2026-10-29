
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function bumpVersions(root) {
    const idxPath = path.join(root, 'index.html');
    const swPath = path.join(root, 'sw.js');
    const idx = fs.readFileSync(idxPath, 'utf8');
    const sw = fs.readFileSync(swPath, 'utf8');

    const mHtml = idx.match(/\?v=(\d+)\.(\d+)/);
    if (!mHtml) throw new Error('aucune version ?v= trouvée dans index.html');
    const vHtml = `${mHtml[1]}.${Number(mHtml[2]) + 1}`;

    const mSw = sw.match(/CACHE = '(mt-shell-v)(\d+)'/);
    if (!mSw) throw new Error("constante CACHE 'mt-shell-vN' introuvable dans sw.js");
    const vShell = `${mSw[1]}${Number(mSw[2]) + 1}`;

    const newIdx = idx.replace(/\?v=(\d+)\.(\d+)/g, `?v=${vHtml}`);
    // Les entrées ?v= de la liste PRECACHE suivent la version de index.html.
    const newSw = sw.replace(/CACHE = '(mt-shell-v)(\d+)'/, `CACHE = '${vShell}'`)
        .replace(/\?v=(\d+)\.(\d+)/g, `?v=${vHtml}`);

    return {
        vHtml, vShell,
        write: () => {
            fs.writeFileSync(idxPath, newIdx);
            fs.writeFileSync(swPath, newSw);
        },
    };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const r = bumpVersions(ROOT);
    r.write();
    console.log(`Bump appliqué : index.html ?v=${r.vHtml} · sw.js CACHE='${r.vShell}'`);
}
