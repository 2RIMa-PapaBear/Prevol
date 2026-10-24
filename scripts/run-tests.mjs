#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const files = String(pkg.scripts['test-files']).replace(/^.*?node --test /, '').split(/\s+/).filter(Boolean);

let fails = 0;
for (const tz of [process.env.TZ || 'Europe/Paris', 'UTC']) {
    console.log(`\n=== npm test — TZ=${tz} (${files.length} fichiers) ===`);
    const r = spawnSync(process.execPath, ['--test', ...files], {
        cwd: ROOT, stdio: 'inherit', env: { ...process.env, TZ: tz },
    });
    if (r.status !== 0) { fails++; console.error(`✗ ÉCHEC en TZ=${tz}`); }
}
process.exit(fails ? 1 : 0);
