import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTIL = path.join(RACINE, 'dev', 'verif-code');
const ESLINT = path.join(OUTIL, 'node_modules', 'eslint', 'bin', 'eslint.js');
const DOSSIERS = ['js', 'dev', 'sw.js', 'passerelle', 'worker', 'functions', 'serveur', 'scripts'];

if (!fs.existsSync(ESLINT)) {
    const pose = spawnSync('npm ci --no-audit --no-fund --ignore-scripts', { cwd: OUTIL, stdio: 'inherit', shell: true });
    if (pose.status !== 0) process.exit(pose.status ?? 1);
}
const { status } = spawnSync(process.execPath, [ESLINT, '-c', path.join(OUTIL, 'eslint.config.mjs'), ...DOSSIERS], { cwd: RACINE, stdio: 'inherit' });
if (status === 0) console.log('Contrôle du code : rien à signaler.');
process.exit(status ?? 1);
