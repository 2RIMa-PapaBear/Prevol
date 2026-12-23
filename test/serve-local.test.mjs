import test from 'node:test';
import { ok, equal } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { cheminInterdit, cspDev, hoteAutorise, ORIGINES_DEV, server } from '../scripts/serve-local.mjs';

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

test('serve-local : autres écritures Windows d\'un fichier sensible et dossiers privés refusés (audit du 23/12/2026)', () => {
    for (const rel of ['deploy.config.json::$DATA', 'deploy.config.json:$DATA', 'DEPLOY~1.JSO', 'deploy.config.json.', 'deploy.config.json ',
        'Deploy.Config.JSON', 'Node_Modules/x.js', 'sauvegardes-sync/base.sql', 'SAUVEGARDES-SYNC/base.sql', 'sauvegardes-sync./base.sql',
        'docs/manuel.pdf', 'telechargement AIRAC/export.xml', 'js/core.js::$DATA']) {
        ok(cheminInterdit(rel), `${rel} doit être refusé`);
    }
});

test('serve-local : seuls les noms du poste sont acceptés comme hôte', () => {
    for (const h of ['localhost:8690', '127.0.0.1:3000', '127.0.0.1', '[::1]:8690', 'prevol.localhost:8690', 'LOCALHOST:8690']) ok(hoteAutorise(h), h);
    for (const h of [undefined, '', 'attaquant.example', 'attaquant.example:8690', 'localhost.attaquant.example', '127.0.0.1.attaquant.example',
        'localhost:8690@attaquant.example', 'faux-localhost']) ok(!hoteAutorise(h), String(h));
});

test('serve-local : réponses du vrai serveur', async (t) => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    t.after(() => { server.close(); server.closeAllConnections(); });
    const { port } = server.address();
    const code = (path, host = `localhost:${port}`) => new Promise((r, ko) => http.get({ host: '127.0.0.1', port, path, headers: { Host: host } }, (x) => { x.resume(); r(x.statusCode); }).on('error', ko));
    equal(await code('/js/core.js'), 200);
    equal(await code('/js/core.js', 'prevol.localhost'), 200);
    equal(await code('/js/core.js', 'attaquant.example'), 403);
    equal(await code('/package.json::$DATA'), 403);
    equal(await code('/package.json%3a%3a$DATA'), 403);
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
