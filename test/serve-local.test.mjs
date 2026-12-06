import test from 'node:test';
import { ok, equal } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cheminInterdit, cspDev, ORIGINES_DEV } from '../scripts/serve-local.mjs';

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

test('CSP : les origines de développement ne sont autorisées que par le serveur local', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const prod = html.match(/connect-src [^;"]*/)[0];
    const dev = cspDev(html).match(/connect-src [^;"]*/)[0];
    for (const o of ORIGINES_DEV) {
        ok(!prod.includes(o), `${o} ne doit pas être dans la CSP de prod`);
        ok(dev.includes(o), `${o} doit être ajoutée en local`);
    }
    equal(cspDev(cspDev(html)), cspDev(html));
});
