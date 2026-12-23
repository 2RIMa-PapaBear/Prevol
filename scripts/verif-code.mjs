import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cheminOutil } from './outil-verrouille.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTIL = path.join(RACINE, 'dev', 'verif-code');
const ESLINT = cheminOutil('verif-code', 'eslint', 'bin/eslint.js');
const DOSSIERS = ['js', 'dev', 'sw.js', 'passerelle', 'worker', 'functions', 'serveur', 'scripts'];

const { status } = spawnSync(process.execPath, [ESLINT, '-c', path.join(OUTIL, 'eslint.config.mjs'), ...DOSSIERS], { cwd: RACINE, stdio: 'inherit' });
if (status === 0) console.log('Contrôle du code : rien à signaler.');
process.exit(status ?? 1);
