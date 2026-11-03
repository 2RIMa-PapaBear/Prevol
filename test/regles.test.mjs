import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Chaque ligne de docs/regles.md doit retrouver son ancre dans le code : une règle supprimée
// ou modifiée sans mise à jour du tableau fait échouer un test nommé par sa référence.
const RACINE = new URL('../', import.meta.url);
const lignes = fs.readFileSync(new URL('docs/regles.md', RACINE), 'utf8').split(/\r?\n/)
    .filter(l => /^\|\s*R\d+\s*\|/.test(l))
    .map(l => l.split('|').slice(1, -1).map(c => c.trim()))
    .map(([id, regle, seuil, ref, fichier, ancre]) => ({ id, regle, seuil, ref, fichier, ancre: ancre.replace(/^`|`$/g, '') }));

test('docs/regles.md : tableau lu, identifiants uniques', () => {
    assert.ok(lignes.length >= 40, `${lignes.length} règles lues`);
    const ids = lignes.map(r => r.id);
    assert.equal(new Set(ids).size, ids.length);
});

// L'ancre doit apparaître comme mot entier : « RESERVE_MIN_DAY = 30 » ne doit pas être trouvée
// dans « LOCAL_RESERVE_MIN_DAY = 30 ».
const IDENT = /[A-Za-z0-9_$]/;
function contientAncre(texte, ancre) {
    for (let i = texte.indexOf(ancre); i >= 0; i = texte.indexOf(ancre, i + 1)) {
        const avant = texte[i - 1] ?? '', apres = texte[i + ancre.length] ?? '';
        if ((IDENT.test(ancre[0]) && IDENT.test(avant)) || (IDENT.test(ancre.at(-1)) && IDENT.test(apres))) continue;
        return true;
    }
    return false;
}

test('contientAncre : mot entier seulement', () => {
    assert.equal(contientAncre('export const LOCAL_RESERVE_MIN_DAY = 30;', 'RESERVE_MIN_DAY = 30'), false);
    assert.equal(contientAncre('const RESERVE_MIN_DAY = 30;', 'RESERVE_MIN_DAY = 30'), true);
    assert.equal(contientAncre('x = 300;', 'x = 30'), false);
});

const sources = new Map();
for (const r of lignes) {
    const seuil = r.seuil && r.seuil !== '—' ? ` (${r.seuil})` : '';
    test(`${r.id} — ${r.ref} : ${r.regle}${seuil}`, () => {
        if (!sources.has(r.fichier)) sources.set(r.fichier, fs.readFileSync(new URL(r.fichier, RACINE), 'utf8'));
        assert.ok(contientAncre(sources.get(r.fichier), r.ancre),
            `${r.fichier} ne contient plus « ${r.ancre} » : règle ${r.id} (${r.ref}) supprimée ou modifiée. Mettre à jour docs/regles.md.`);
    });
}
