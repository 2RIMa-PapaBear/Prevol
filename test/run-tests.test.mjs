import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lireBilan, fichiersTropLents, LIMITE_S, ARRET_S } from '../scripts/run-tests.mjs';

const lire = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('lanceur : compte rendu d\'un fichier lu ligne par ligne', () => {
    const sortie = '✔ un test (0.5ms)\nℹ tests 12\nℹ suites 2\nℹ pass 11\nℹ fail 1\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 84.09\n';
    assert.deepEqual(lireBilan(sortie), { tests: 12, pass: 11, fail: 1, cancelled: 0, skipped: 0, todo: 0 });
    assert.deepEqual(lireBilan(sortie.replace(/\n/g, '\r\n')), { tests: 12, pass: 11, fail: 1, cancelled: 0, skipped: 0, todo: 0 });
    assert.deepEqual(lireBilan(''), {}, 'fichier sans node:test : aucun compte rendu');
});

test('garde-fou de durée : un fichier de plus de 20 s fait échouer la suite, le plus lent d\'abord', () => {
    assert.equal(LIMITE_S, 20);
    assert.ok(ARRET_S > LIMITE_S, 'un fichier bloqué est arrêté après la limite, pas avant');
    const r = [{ fichier: 'a', s: 0.2 }, { fichier: 'b', s: 20.1 }, { fichier: 'c', s: 120.3 }, { fichier: 'd', s: 20 }];
    assert.deepEqual(fichiersTropLents(r).map(x => x.fichier), ['c', 'b']);
    assert.deepEqual(fichiersTropLents(r.slice(0, 1)), []);
});

// Le 14/11/2026, un seul fichier de test durait 120 s : il simulait une fenêtre, et js/notam.js posait
// au chargement une minuterie de 120 s qui retenait le processus.
test('js/notam.js : les minuteries posées au chargement ne retiennent pas le processus', () => {
    const src = lire('js/notam.js');
    assert.match(src, /const _finPoll = setTimeout\(\(\) => clearInterval\(_poll\), 120000\);/);
    assert.match(src, /_poll\?\.unref\?\.\(\);/);
    assert.match(src, /_finPoll\?\.unref\?\.\(\);/);
});

test('les deux fuseaux restent lancés : Europe/Paris (ou TZ) et UTC', () => {
    assert.match(lire('scripts/run-tests.mjs'), /\[\.\.\.new Set\(\[process\.env\.TZ \|\| 'Europe\/Paris', 'UTC'\]\)\]/);
});
