// Garde-fou des classes CSS mortes (scripts/css-classes.mjs) : aucune classe de css/*.css ne doit rester sans
// trace dans le code qui pose les classes. En cas d'échec : `node scripts/css-classes.mjs --appliquer` retire
// leurs règles, ou bien la classe est fabriquée d'une façon que l'outil ne voit pas et son nom doit apparaître.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lireSources, classesMortes, classeVivante, retirerMortes } from '../scripts/css-classes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('Classes CSS mortes', () => {
    const sources = lireSources();
    for (const f of fs.readdirSync(path.join(ROOT, 'css')).filter(f => f.endsWith('.css'))) {
        test(`css/${f} : aucune classe morte`, () => {
            const css = fs.readFileSync(path.join(ROOT, 'css', f), 'utf8');
            assert.deepEqual(classesMortes(css, sources), []);
        });
    }
});

describe('Détection prudente', () => {
    test('une classe fabriquée par préfixe ou suffixe reste vivante', () => {
        assert.ok(classeVivante('lvl-haut', 'el.className = `lvl-${n}`;'));
        assert.ok(classeVivante('rz-bleu', "cls = 'rz-' + c;"));
        assert.ok(classeVivante('carte-actif', 'cls = `${base}-actif`;'));
        assert.ok(!classeVivante('carte-actif', 'aucune trace ici'));
    });
});

describe('Retrait chirurgical', () => {
    test('seuls les sélecteurs qui exigent une classe morte partent', () => {
        const css = '.a, .mort, .b { color: red; }\n.mort .x { top: 0; }\n.c:not(.mort) { left: 0; }\n';
        const r = retirerMortes(css, ['mort']);
        assert.equal(r.css, '.a, .b { color: red; }\n.c:not(.mort) { left: 0; }\n');
        assert.equal(r.selecteurs, 2);
        assert.equal(r.regles, 1);
    });
    test('un @media vidé disparaît', () => {
        const r = retirerMortes('.a { top: 0; }\n@media (max-width: 600px) {\n    .mort { top: 1px; }\n}\n', ['mort']);
        assert.equal(r.css.trim(), '.a { top: 0; }');
    });
});
