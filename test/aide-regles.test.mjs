import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lireRegles, compterAncre, seuilsManquants, controlerRegle, lireTitres, reglesNommees, controlerTestsNommes } from './aide-regles.mjs';

const RACINE = new URL('../', import.meta.url);
const lire = (fichier) => fs.readFileSync(new URL(fichier, RACINE), 'utf8');
const ligne = (ancre, seuil = '—') => `| R999 | Règle | ${seuil} | Réf. | js/a.js | ${ancre} |`;
const lireUne = (ancre, seuil) => lireRegles(ligne(ancre, seuil))[0];

test('lireRegles : titres et séparateurs sautés, six colonnes, « \\| » rendu en « | »', () => {
    const md = ['Texte', '| ID | Règle | Seuil | Référence | Fichier | Ancre |', '|---|---|---|---|---|---|', ligne('`a \\|\\| b`', '5 km'), ''].join('\r\n');
    assert.deepEqual(lireRegles(md), [{
        id: 'R999', regle: 'Règle', seuil: '5 km', ref: 'Réf.', fichier: 'js/a.js', ancres: [{ fichier: 'js/a.js', texte: 'a || b' }],
    }]);
});

test('lireRegles : une ligne mal formée lève une erreur qui la nomme', () => {
    assert.throws(() => lireRegles(ligne('`a | b`')), /R999 : 7 colonnes/);
    assert.throws(() => lireRegles('| R999 | Règle | — | Réf. | js/a.js |'), /R999 : 5 colonnes/);
    assert.throws(() => lireRegles(`${ligne('`a`')} reste`), /R999/);
    assert.throws(() => lireRegles(ligne('`a`').replace('R999', 'R99b')), /R99b/);
    assert.throws(() => lireRegles(ligne('`a` et `b`')), /R999 : colonne « Ancre » illisible/);
    assert.throws(() => lireRegles(ligne('a')), /R999 : colonne « Ancre » illisible/);
});

test('lireRegles : plusieurs ancres séparées par « + », dont une dans un autre fichier', () => {
    assert.deepEqual(lireUne('`a + 1` + `b`').ancres, [{ fichier: 'js/a.js', texte: 'a + 1' }, { fichier: 'js/a.js', texte: 'b' }]);
    const regle = lireUne('`if (x)` + `js/sigmet.js`:`X = 40`', '40 NM');
    assert.deepEqual(regle.ancres, [{ fichier: 'js/a.js', texte: 'if (x)' }, { fichier: 'js/sigmet.js', texte: 'X = 40' }]);
    const fichiers = { 'js/a.js': 'if (x) y();', 'js/sigmet.js': 'const X = 40;' };
    assert.deepEqual(controlerRegle(regle, f => fichiers[f]), []);
    const defauts = controlerRegle(regle, f => ({ ...fichiers, 'js/sigmet.js': 'const X = 400;' })[f]);
    assert.equal(defauts.length, 1);
    assert.match(defauts[0], /^js\/sigmet\.js ne contient plus « X = 40 » : règle R999/);
});

test('compterAncre : mot entier, valeur entière, hors des lignes en commentaire', () => {
    assert.equal(compterAncre('const RESERVE_MIN_DAY = 30;', 'RESERVE_MIN_DAY = 30'), 1);
    assert.equal(compterAncre('export const LOCAL_RESERVE_MIN_DAY = 30;', 'RESERVE_MIN_DAY = 30'), 0);
    assert.equal(compterAncre('x = 300;', 'x = 30'), 0);
    assert.equal(compterAncre('x = 30.5;', 'x = 30'), 0);
    assert.equal(compterAncre('x = 30 * 2;', 'x = 30'), 0);
    assert.equal(compterAncre('a < MAX / 2', 'a < MAX'), 0);
    assert.equal(compterAncre('y = 0.5 * x;', '5 * x'), 0);
    assert.equal(compterAncre('f = Math.max(1, v) * 0.9;', 'f = Math.max(1, v)'), 0);
    assert.equal(compterAncre('f = Math.max(1, v)\r\n    / 2;', 'f = Math.max(1, v)'), 0);
    assert.equal(compterAncre('x = t[0] - 5;', 'x = t[0]'), 0);
    assert.equal(compterAncre('f = Math.max(1, v);', 'f = Math.max(1, v)'), 1);
    assert.equal(compterAncre('for (;;) x = t[0].map(f);', 'for (;;)'), 1);
    assert.equal(compterAncre('for (;;) x = t[0].map(f);', 'x = t[0]'), 1);
    assert.equal(compterAncre('x = 30 // ft', 'x = 30'), 1);
    assert.equal(compterAncre('x = 20;\r\n    // x = 30;\r\n', 'x = 30;'), 0);
    assert.equal(compterAncre('x = 20; // x = 30', 'x = 30'), 0);
    assert.equal(compterAncre("u = 'https://a.fr/x'; x = 30;", 'x = 30'), 1);
    assert.equal(compterAncre('x = 30; x = 30;', 'x = 30'), 2);
});

test('controlerRegle : ancre trouvée deux fois signalée', () => {
    const defauts = controlerRegle(lireUne('`X = 40`'), () => 'X = 40;\nX = 40;');
    assert.equal(defauts.length, 1);
    assert.match(defauts[0], /2 fois « X = 40 ».*R999/);
});

test('seuilsManquants : équivalences admises', () => {
    for (const [seuil, texte] of [
        ['1 500', '1500'], ['1\u00a0500', '1500'], ['1\u2009500', '1500'], ['1\u202f500', '1500'], ['12,5', '12.5'],
        ['8 km', '8000'], ['8 km', 'KM = 8'], ['2 h', '120'], ['2 h', '2 * 3600e3'],
        ['20 %', '1.20'], ['20 %', '0.20'], ['20 %', '20'], ['FL100', '10000'], ['FL100', '100'],
        ['\u221210 °C', 'T = -10'], ['-10 °C', 'T = -10'], ['\u22120,5 %', '1 - 0.5 * hw / 100'], ['30 min', 'lever - 30'],
        ['×1,05', 'Math.pow(1.05, pente)'], ['0600', '+b <= 600'], ['H24', '/\\bH24\\b/.test(h)'], ['SHA-256', "digest('SHA-256', x)"],
        ['—', 'x'], ['Selon le manuel', 'x'],
    ]) assert.deepEqual(seuilsManquants(seuil, [texte]), [], `${seuil} dans ${texte}`);
});

test('seuilsManquants : tout autre rapprochement est refusé', () => {
    for (const [seuil, texte] of [
        ['10 s', '10000'], ['24 h', '86400'], ['12', '120'], ['8', '1800'], ['500', '1500'], ['12,5', '125'], ['12,5', '12'], ['5', '0.5'],
        ['8 m', '8000'], ['3 hPa/h', '180'], ['20 %', '120'], ['100 %', 'x / 2'], ['FL100', '1000'],
        ['\u221210 °C', 'T = 10'], ['10 °C', 'T = -10'], ['30 min', 'ss30'], ['500 ft', "'unctrl_below500'"], ['H24', 'H240'], ['SHA-256', "'SHA-1'"],
    ]) assert.equal(seuilsManquants(seuil, [texte]).length, 1, `${seuil} dans ${texte}`);
});

test('seuilsManquants : chaque nombre du seuil a le sien dans les ancres', () => {
    assert.deepEqual(seuilsManquants('60 min (1 h par défaut)', ['MARGE = 60', 'DUREE = 60']), []);
    assert.deepEqual(seuilsManquants('60 min (1 h par défaut)', ['MARGE = 60']), ['1 h']);
    assert.deepEqual(seuilsManquants('×1,20, ×1,30, ×1,30', ['{ dry: 1.20, wet: 1.20, contaminated: 1.30 }']), ['1,30']);
    assert.deepEqual(seuilsManquants('FL 115, 11 500 ft', ['>= 125', 'PLANCHER_FT = 11500']), ['FL 115']);
});

test('controlerRegle : exception utile admise, exception inutile ou sans raison signalée', () => {
    const lireA = () => 'X = 40;';
    const nonAncrable = lireUne('`X = 40`', '7 NM'), ancree = lireUne('`X = 40`', '40 NM');
    assert.deepEqual(controlerRegle(nonAncrable, lireA, { R999: 'lue sur un diagramme' }), []);
    assert.match(controlerRegle(nonAncrable, lireA)[0], /^R999 .*seuil « 7 » absent/);
    assert.equal(controlerRegle(nonAncrable, lireA, { R999: '' }).length, 1);
    assert.match(controlerRegle(ancree, lireA, { R999: 'lue sur un diagramme' })[0], /^R999 : exception inutile/);
});

test('reglesNommees : numéros entre crochets dans les titres des tests actifs', () => {
    const titres = lireTitres([
        "test('SERA.5005 [R01] : a', () => {});", '    it("b [R02] [R03]", f);', "// test('c [R04]', f);", "test.skip('d [R05]', f);",
        "assert.ok(/x/.test('e [R06]'));", "describe('zone R45S2, R07 : f', f);",
    ].join('\n'));
    assert.deepEqual(titres, ['SERA.5005 [R01] : a', 'b [R02] [R03]', 'zone R45S2, R07 : f']);
    assert.deepEqual([...reglesNommees(titres)], ['R01', 'R02', 'R03']);
});

test('controlerTestsNommes : règle sans test signalée, liste des exceptions tenue à jour', () => {
    const controler = (ids, sansTest) => controlerTestsNommes(ids, new Set(['R01']), sansTest, { derniere: 50, longueur: sansTest.length });
    assert.deepEqual(controler(['R01', 'R02'], ['R02']), []);
    assert.deepEqual(controler(['R01', 'R02'], []), ['R02 : ajouter un test de calcul dont le titre porte [R02]']);
    assert.match(controler(['R01'], ['R01']).join(), /^R01 : un test la nomme/);
    assert.match(controler(['R01'], ['R03']).join(), /^R03 : absente de regles\.md/);
    assert.match(controler(['R02'], ['R02']).join(), /^R01 : absente de regles\.md/);
});

test('controlerTestsNommes : SANS_TEST_NOMME refuse une règle nouvelle et ne peut que se réduire', () => {
    const controler = (nommees, sansTest, longueur) => controlerTestsNommes(['R68', 'R178', 'R191'], new Set(nommees), sansTest, { derniere: 178, longueur });
    assert.deepEqual(controler(['R68', 'R191'], ['R178'], 1), []);
    for (const [nommees, sansTest, longueur, attendu] of [
        [['R68'], ['R178', 'R191'], 2, /^R191 : règle nouvelle, écrire son test de calcul/],
        [['R191'], ['R68', 'R178'], 1, /^SANS_TEST_NOMME : longueur 2 au lieu de 1/],
        [['R68', 'R178', 'R191'], [], 1, /^SANS_TEST_NOMME : longueur 0 au lieu de 1/],
    ]) {
        const defauts = controler(nommees, sansTest, longueur);
        assert.equal(defauts.length, 1, defauts.join('\n'));
        assert.match(defauts[0], attendu);
    }
});

const regles = new Map(lireRegles(lire('regles.md')).map(r => [r.id, r]));

for (const [id, fichier, avant, apres] of [
    ['R153', 'js/weather.js', "c.includes('GR') || c.includes('GS') || c.includes('PL')", "c.includes('GR') || c.includes('GS')"],
    ['R65', 'js/route-zones.js', "cls === 'B' || cls === 'C' || cls === 'D'", "cls === 'B'"],
    ['R07', 'js/core.js', '(isNight || haut)', '(isNight)'],
    ['R158', 'js/sigmet.js', 'SIGMET_MARGE_VERTICALE_FT = 2000', 'SIGMET_MARGE_VERTICALE_FT = 0'],
    ['R125', 'js/azba-source.js', '12 * 3600 * 1000', '120 * 3600 * 1000'],
    ['R04', 'js/core.js', 'SP_VISI_M: 1500', 'SP_VISI_M: 500'],
    ['R63', 'js/takeoff-performance.js', '1 - 0.5 * hw / 100)', '1 - 0.5 * hw / 100) * 0.9'],
    ['R36', 'js/density-altitude.js', 'elevationFt + 27.3', 'elevationFt - 27.3'],
    ['R160', 'js/fronts.js', '24 * 3600 * 1000', '240 * 3600 * 1000'],
    ['R161', 'scripts/fetch-stations-vent.mjs', 'ECART_ALTITUDE_MAX_M = 100', 'ECART_ALTITUDE_MAX_M = 500'],
    ['R161', 'scripts/fetch-stations-vent.mjs', 'RAYON_PROCHE_KM = 5', 'RAYON_PROCHE_KM = 8'],
]) {
    test(`${id} : « ${avant} » devenu « ${apres} » dans ${fichier} est signalé`, () => {
        const source = lire(fichier), regle = regles.get(id);
        assert.ok(source.includes(avant));
        assert.deepEqual(controlerRegle(regle, lire), []);
        const defauts = controlerRegle(regle, f => (f === fichier ? source.replaceAll(avant, () => apres) : lire(f)));
        assert.ok(defauts.length > 0 && defauts.every(d => d.includes(id)), defauts.join('\n'));
    });
}

test('Seuil changé dans regles.md seulement : signalé', () => {
    for (const [id, avant, apres] of [['R125', '12 h', '24 h'], ['R158', '2 000 ft', '3 000 ft'], ['R04', '1 500 m', '800 m'], ['R127', '-10', '10']]) {
        const regle = regles.get(id);
        assert.ok(regle.seuil.includes(avant), id);
        const defauts = controlerRegle({ ...regle, seuil: regle.seuil.replace(avant, apres) }, lire);
        assert.equal(defauts.length, 1, id);
        assert.match(defauts[0], new RegExp(`^${id} `));
    }
});
