// ============================================================================
// ESCAPEHTML-IMPORTS — non-régression « Partager ne fonctionne plus » (08/10).
//
// Le bouton Partager (openShareModal, js/permalink.js) plantait en prod d'un
// « ReferenceError: escapeHtml is not defined » : la déduplication de l'audit
// 26-27/09 avait supprimé l'escapeHtml LOCAL du module sans ajouter l'import
// depuis core.js. L'erreur ne se voyait pas dans la suite : elle ne survient
// qu'au CLIC, dans le navigateur (qa-theme vérifiait la présence du bouton,
// jamais son exécution).
//
// Ce test STATIQUE verrouille toute la classe du bug : tout module js/*.js
// qui APPELLE escapeHtml doit l'IMPORTER explicitement (elle n'est définie
// et exportée que par core.js).
// ============================================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JS_DIR = path.join(ROOT, 'js');

test("escapeHtml : tout module js/ qui l'appelle l'importe depuis core.js", () => {
    const fichiers = fs.readdirSync(JS_DIR).filter(f => f.endsWith('.js'));
    assert.ok(fichiers.length > 0, 'répertoire js/ illisible');
    const coupables = [];
    for (const f of fichiers) {
        const src = fs.readFileSync(path.join(JS_DIR, f), 'utf8');
        const appelle = /\bescapeHtml\s*\(/.test(src) && !/function escapeHtml/.test(src);
        if (!appelle) continue;
        const importe = /import\s*\{[^}]*\bescapeHtml\b[^}]*\}\s*from\s*['"]\.\/core\.js['"]/.test(src);
        if (!importe) coupables.push(f);
    }
    assert.deepEqual(coupables, [],
        `escapeHtml appelé sans import : ${coupables.join(', ')} — ajouter escapeHtml à l'import depuis ./core.js (piège audit 26-27/09, cf. permalink.js 08/10)`);
});
