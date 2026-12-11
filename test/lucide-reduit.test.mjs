import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { contenuLucideReduit, nomsUtilises } from '../scripts/icones-lucide.mjs';

test('vendor/lucide-reduit.js est à jour (npm run precache)', () => {
    const fichier = fs.readFileSync('vendor/lucide-reduit.js', 'utf8').replace(/\r/g, '');
    assert.equal(fichier, contenuLucideReduit().replace(/\r/g, ''));
});

test('index.html charge le jeu réduit, pas Lucide complet', () => {
    const idx = fs.readFileSync('index.html', 'utf8');
    assert.match(idx, /vendor\/lucide-reduit\.js\?v=/);
    assert.doesNotMatch(idx, /vendor\/lucide\.min\.js/);
});

test('le jeu réduit contient les icônes de index.html', () => {
    const noms = new Set(nomsUtilises());
    const idx = fs.readFileSync('index.html', 'utf8');
    for (const m of idx.matchAll(/data-lucide="([a-z0-9-]+)"/g)) assert.ok(noms.has(m[1]), m[1]);
});
