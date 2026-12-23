import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEV = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dev');
const lireJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };

export function outilAJour(dossier, paquet) {
    const voulue = lireJson(path.join(dossier, 'package.json')).dependencies?.[paquet];
    return !!voulue && lireJson(path.join(dossier, 'node_modules', paquet, 'package.json')).version === voulue;
}

export function cheminOutil(nom, paquet, binaire) {
    const dossier = path.join(DEV, nom);
    if (!outilAJour(dossier, paquet)) {
        const { status } = spawnSync('npm ci --no-audit --no-fund --ignore-scripts', { cwd: dossier, stdio: 'inherit', shell: true });
        if (status !== 0) throw new Error(`Installation de ${paquet} impossible (dev/${nom})`);
    }
    return path.join(dossier, 'node_modules', paquet, binaire);
}

export const cheminWrangler = () => cheminOutil('wrangler', 'wrangler', 'bin/wrangler.js');
