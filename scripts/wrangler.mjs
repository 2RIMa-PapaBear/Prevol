#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { cheminWrangler } from './outil-verrouille.mjs';

const { status } = spawnSync(process.execPath, [cheminWrangler(), ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(status ?? 1);
