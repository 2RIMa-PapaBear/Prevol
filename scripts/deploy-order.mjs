import { execSync } from 'node:child_process';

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
