import test from 'node:test';
import { ok } from 'node:assert/strict';
import { cheminInterdit } from '../scripts/serve-local.mjs';

test('serve-local : fichiers sensibles refusés (S6, audit 25/10)', () => {
    for (const rel of ['.git/config', String.raw`.git\HEAD`, 'deploy.config.json', 'deploy.state.json',
        'worker/.dev.vars', '.claude/launch.json', 'node_modules/x/index.js']) {
        ok(cheminInterdit(rel), `${rel} doit être refusé`);
    }
});

test('serve-local : fichiers de l\'app servis', () => {
    for (const rel of ['index.html', 'js/app.js', String.raw`js\core.js`, 'data/sup-sia.json', 'vendor/leaflet.min.js', 'css/style.css',
        'js/config.local.js']) {
        ok(!cheminInterdit(rel), `${rel} doit être servi`);
    }
});
