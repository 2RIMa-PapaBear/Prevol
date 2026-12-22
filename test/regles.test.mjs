import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lireRegles, controlerRegle, lireTitres, reglesNommees, controlerTestsNommes } from './aide-regles.mjs';

// Chaque ligne de regles.md doit retrouver son ancre dans le code : une règle supprimée
// ou modifiée sans mise à jour du tableau fait échouer un test nommé par sa référence.
const RACINE = new URL('../', import.meta.url);
const sources = new Map();
function lire(fichier) {
    if (!sources.has(fichier)) sources.set(fichier, fs.readFileSync(new URL(fichier, RACINE), 'utf8'));
    return sources.get(fichier);
}
const regles = lireRegles(lire('regles.md'));
const ids = regles.map(r => r.id);

const SEUIL_NON_ANCRABLE = {
    R94: 'zone lue sur le diagramme de l\'AESA',
};

const SANS_TEST_NOMME = [
    'R01', 'R02', 'R03', 'R05', 'R06', 'R10', 'R12', 'R13', 'R15', 'R18', 'R19', 'R20', 'R21', 'R22',
    'R23', 'R24', 'R25', 'R27', 'R28', 'R29', 'R30', 'R31', 'R32', 'R36', 'R38', 'R40', 'R41', 'R42',
    'R43', 'R44', 'R45', 'R46', 'R49', 'R50', 'R56', 'R60', 'R71', 'R72', 'R74', 'R77', 'R78', 'R79',
    'R80', 'R81', 'R82', 'R83', 'R84', 'R85', 'R86', 'R88', 'R89', 'R96', 'R101', 'R103', 'R104', 'R105',
    'R107', 'R108', 'R115', 'R116', 'R117', 'R118', 'R120', 'R121', 'R123', 'R124', 'R126', 'R129', 'R130', 'R132',
    'R135', 'R139', 'R147', 'R149', 'R155', 'R156', 'R157',
];
const LISTE_FERMEE = { derniere: 178, longueur: 77 };

test('regles.md : tableau lu, identifiants uniques', () => {
    assert.ok(ids.length >= 40, `${ids.length} règles lues`);
    assert.equal(new Set(ids).size, ids.length);
});

for (const r of regles) {
    const seuil = r.seuil && r.seuil !== '—' ? ` (${r.seuil})` : '';
    test(`${r.id} — ${r.ref} : ${r.regle}${seuil}`, () => {
        const defauts = controlerRegle(r, lire, SEUIL_NON_ANCRABLE);
        assert.equal(defauts.length, 0, defauts.join('\n'));
    });
}

test('SEUIL_NON_ANCRABLE : chaque exception vise une règle du tableau et porte sa raison', () => {
    for (const [id, raison] of Object.entries(SEUIL_NON_ANCRABLE)) {
        assert.ok(ids.includes(id), `${id} : absente de regles.md, la retirer de SEUIL_NON_ANCRABLE`);
        assert.ok(raison.trim(), `${id} : raison à écrire`);
    }
});

test('Chaque règle a un test de calcul à son numéro, sauf celles de SANS_TEST_NOMME', () => {
    const fichiers = JSON.parse(lire('package.json')).scripts['test-files'].match(/test\/\S+\.mjs/g)
        .filter(f => !['test/regles.test.mjs', 'test/aide-regles.test.mjs'].includes(f));
    const defauts = controlerTestsNommes(ids, reglesNommees(fichiers.flatMap(f => lireTitres(lire(f)))), SANS_TEST_NOMME, LISTE_FERMEE);
    assert.equal(defauts.length, 0, defauts.join('\n'));
});
