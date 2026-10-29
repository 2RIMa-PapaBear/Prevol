import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const EN_DERNIER = ['index.html', 'sw.js'];

export function ordreUpload(files) {
    return [...files.filter(f => !EN_DERNIER.includes(f)), ...EN_DERNIER.filter(f => files.includes(f))];
}

export function fichiersIgnores(root) {
    try {
        const out = execSync('git ls-files --others --ignored --exclude-standard', { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
        return new Set(out.split('\n').filter(Boolean));
    } catch {
        return null;
    }
}

// Cycle AIRAC déclaré par un fichier de données (premier champ "airac").
export function airacDe(texte) {
    return /"airac"\s*:\s*"(\d{4}-\d{2}-\d{2})"/.exec(String(texte || ''))?.[1] || null;
}

// Fichiers data/*.json plus anciens (cycle AIRAC) que ceux de la branche de prod : le canal test ne doit
// pas repartir avec des données périmées quand la prod a été mise à jour (robot quotidien, bascule AIRAC).
export function donneesEnRetard(root, fichiers, ref = 'origin/Version-2.0') {
    const retard = [];
    for (const rel of fichiers) {
        if (!/^data\/[^/]+\.json$/.test(rel)) continue;
        let local, prod;
        try { local = airacDe(readFileSync(path.join(root, rel), 'utf8').slice(0, 4096)); } catch { continue; }
        try { prod = airacDe(execSync(`git show ${ref}:${rel}`, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).slice(0, 4096)); } catch { continue; }
        if (local && prod && local < prod) retard.push({ rel, local, prod });
    }
    return retard;
}
