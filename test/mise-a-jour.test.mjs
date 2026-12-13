import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { estEchecChargementModule, chargerModule } from '../js/bandeaux.js';

const lire = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

describe('Mise à jour de l\'appli : pas de version mélangée sans prévenir', () => {
    test('aucun import() de module de js/ dont l\'échec est passé sous silence', () => {
        const fautifs = [];
        for (const f of fs.readdirSync(new URL('../js/', import.meta.url)).filter(n => n.endsWith('.js'))) {
            lire('js/' + f).split('\n').forEach((ligne, i) => {
                if (/(?<![\w.])import\('\.\/[^']+'\)[^;]*\.catch\(\(\) => \{\s*\}\)/.test(ligne)) fautifs.push(`js/${f}:${i + 1}`);
            });
        }
        assert.deepEqual(fautifs, [], 'passer par chargerModule() (js/core.js)');
    });

    test('échecs de chargement reconnus, quel que soit le navigateur', () => {
        const err = (name, message) => Object.assign(new Error(message), { name });
        assert.ok(estEchecChargementModule(err('TypeError', 'Failed to fetch dynamically imported module: https://x/js/go-nogo.js')));
        assert.ok(estEchecChargementModule(err('TypeError', 'Importing a module script failed.')));
        assert.ok(estEchecChargementModule(err('TypeError', 'error loading dynamically imported module')));
        assert.ok(estEchecChargementModule(err('SyntaxError', "The requested module './core.js' does not provide an export named 'heureTafCourante'")));
        assert.equal(estEchecChargementModule(err('TypeError', "Cannot read properties of undefined (reading 'x')")), false);
        assert.equal(estEchecChargementModule(null), false);
    });

    test('chargerModule : le module est rendu, un échec est relancé à l\'appelant', async () => {
        assert.equal(typeof (await chargerModule('./magvar.js')).getDeclinationForIcao, 'function');
        await assert.rejects(chargerModule('./module-absent.js'));
    });

    test('app.js cherche une mise à jour au retour au premier plan et signale le remplacement du service worker', () => {
        const app = lire('js/app.js');
        assert.match(app, /addEventListener\('controllerchange'/);
        assert.match(app, /reg\.update\(\)/);
        assert.match(app, /addEventListener\('unhandledrejection'/);
    });

    test('canal test : les ?v= du précache de sw.js suivent ceux de index.html', () => {
        const src = lire('scripts/deploy-test.mjs');
        const bloc = src.slice(src.indexOf('const swPatched'), src.indexOf("patched.set('sw.js'"));
        assert.match(bloc, /\.replace\(\/\\\?v=\(\\d\+\)\\\.\(\\d\+\)\/g, `\?v=test\.\$\{TS\}`\)/);
        const sw = lire('sw.js');
        const idx = lire('index.html');
        const vIdx = new Set([...idx.matchAll(/\?v=([\d.]+)/g)].map(m => m[1]));
        const vSw = new Set([...sw.matchAll(/\?v=([\d.]+)/g)].map(m => m[1]));
        assert.deepEqual([...vSw], [...vIdx], 'sw.js et index.html portent la même version ?v=');
    });
});

test('core.js ne crée aucun élément de la page : les bandeaux sont dans bandeaux.js', async () => {
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(new URL('../js/core.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\bdocument\.|\bnavigator\.|\blocation\.reload/);
});
