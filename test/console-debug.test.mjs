import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { creerJournal, formaterArgs, cleReseau, texteJournal, verdictAirac, NIVEAUX, CATEGORIES } from '../dev/console-debug.js';

const lire = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

describe('Console de debug : jamais en prod', () => {
    test('le dossier dev/ n\'est dans aucune liste de déploiement (prod et canal test)', () => {
        for (const script of ['scripts/deploy-ftp.mjs', 'scripts/deploy-test.mjs', 'scripts/construire-site.mjs']) {
            const src = lire(script);
            const liste = src.slice(src.indexOf('const ALLOWED = ['), src.indexOf('];', src.indexOf('const ALLOWED = [')));
            assert.ok(liste.length > 50, `${script} : liste blanche lue`);
            assert.doesNotMatch(liste, /['"]dev\b/, `${script} envoie dev/`);
            // Liste blanche : seuls ces préfixes partent. Aucun ne peut contenir dev/.
            for (const m of liste.matchAll(/'([^']+)'/g)) assert.ok(!'dev/console-debug.js'.startsWith(m[1]), `${script} : « ${m[1]} » couvre dev/`);
        }
    });

    test('le service worker ne la précache pas', () => {
        assert.doesNotMatch(lire('sw.js'), /dev\/|console-debug/);
    });

    test('app.js ne la charge que sur localhost, 127.0.0.1 ou [::1]', () => {
        const src = lire('js/app.js');
        assert.match(src, /if \(typeof location !== 'undefined' && \/\^\(localhost\|127\\\.0\\\.0\\\.1\|\\\[::1\\\]\)\$\/\.test\(location\.hostname\)\) \{\s*import\('\.\.\/dev\/console-debug\.js'\)\.catch\(\(\) => \{\}\);\s*\}/);
        // Le garde est exact : « prevol.localhost » (prod simulée) et un vrai domaine ne passent pas.
        const garde = /^(localhost|127\.0\.0\.1|\[::1\])$/;
        for (const h of ['localhost', '127.0.0.1', '[::1]']) assert.ok(garde.test(h), h);
        for (const h of ['prevol.localhost', 'papabear56.pages-perso.free.fr', 'localhost.evil.com', '127.0.0.10']) assert.ok(!garde.test(h), h);
    });

    test('aucun autre fichier de prod ne la cite, et il ne reste pas d\'outil de debug dans js/ ni css/', () => {
        for (const dossier of ['js', 'css']) {
            for (const f of fs.readdirSync(new URL(`../${dossier}/`, import.meta.url))) {
                if (!/\.(js|css)$/.test(f)) continue;
                const src = lire(`${dossier}/${f}`);
                if (!(dossier === 'js' && f === 'app.js')) assert.doesNotMatch(src, /console-debug|dbg-/, `${dossier}/${f}`);
                assert.doesNotMatch(src, /debug-zoom-badge|DEBUG_ZOOM|DEBUG_TOOLS/, `${dossier}/${f} : outil de debug à regrouper dans dev/`);
            }
        }
        // « workers.dev/ » (adresse du relais) n'est pas le dossier dev/ : un point devant est exclu.
        assert.doesNotMatch(lire('index.html'), /console-debug|(?<![\w.])dev\//);
    });
});

describe('Console de debug : journal', () => {
    test('niveaux et catégories proposés', () => {
        assert.deepEqual(NIVEAUX, ['erreur', 'alerte', 'info']);
        assert.deepEqual(CATEGORIES, ['JS', 'Console', 'Réseau', 'Sécurité', 'Pilote', 'Données', 'Perf']);
    });

    test('un message répété ne crée pas de ligne : compteur, heure et position mis à jour', () => {
        let t = 1000;
        const j = creerJournal({ horloge: () => t });
        j.ajouter('alerte', 'Réseau', 'HTTP 404 : data/x.json');
        t = 2000; j.ajouter('erreur', 'JS', 'boum');
        t = 3000; j.ajouter('alerte', 'Réseau', 'HTTP 404 :   data/x.json', 'détail');
        assert.deepEqual(j.lignes().map(l => [l.cat, l.msg, l.n, l.t]), [['JS', 'boum', 1, 2000], ['Réseau', 'HTTP 404 : data/x.json', 2, 3000]]);
        assert.equal(j.lignes()[1].detail, 'détail');
        // Même texte mais autre niveau ou autre catégorie : ligne à part.
        j.ajouter('erreur', 'Réseau', 'HTTP 404 : data/x.json');
        j.ajouter('alerte', 'Console', 'HTTP 404 : data/x.json');
        assert.equal(j.lignes().length, 4);
        assert.deepEqual(j.compter(), { erreur: 2, alerte: 2, info: 0 });
    });

    test('journal borné : les plus anciennes lignes partent ; niveau inconnu rangé en info', () => {
        const j = creerJournal({ max: 3 });
        for (let i = 1; i <= 5; i++) j.ajouter('info', 'Perf', `ligne ${i}`);
        assert.deepEqual(j.lignes().map(l => l.msg), ['ligne 3', 'ligne 4', 'ligne 5']);
        assert.equal(j.ajouter('grave', 'JS', '').niveau, 'info');
        assert.equal(j.lignes().at(-1).msg, '(message vide)');
        j.vider();
        assert.deepEqual(j.lignes(), []);
    });

    test('filtre par niveau, catégorie et texte (message, détail ou catégorie)', () => {
        const j = creerJournal();
        j.ajouter('erreur', 'JS', 'TypeError: x is undefined', 'at poser (elevation-chart.js:516)');
        j.ajouter('alerte', 'Pilote', '7 survols sous la hauteur mini');
        j.ajouter('info', 'Données', '9 bases au cycle AIRAC en vigueur');
        assert.deepEqual(j.filtrer({ niveaux: ['erreur', 'alerte'] }).map(l => l.cat), ['JS', 'Pilote']);
        assert.deepEqual(j.filtrer({ cat: 'Données' }).map(l => l.niveau), ['info']);
        assert.deepEqual(j.filtrer({ texte: 'ELEVATION' }).map(l => l.cat), ['JS'], 'cherché dans le détail, sans casse');
        assert.deepEqual(j.filtrer({ texte: 'pilote' }).map(l => l.cat), ['Pilote']);
        assert.equal(j.filtrer().length, 3);
    });

    test('abonnés prévenus à chaque ajout ; un abonné fautif ne casse rien', () => {
        const j = creerJournal();
        let n = 0;
        j.abonner(() => { throw new Error('abonné fautif'); });
        const arreter = j.abonner(() => { n++; });
        j.ajouter('info', 'Perf', 'a'); j.vider();
        arreter();
        j.ajouter('info', 'Perf', 'b');
        assert.equal(n, 2);
    });
});

describe('Console de debug : mise en forme', () => {
    test('arguments de console : erreur avec sa pile, objet en JSON, habillage %c retiré', () => {
        const e = new TypeError('x is undefined');
        const r = formaterArgs(['Open-Meteo fetch error:', e, { code: 3 }]);
        assert.equal(r.msg, 'Open-Meteo fetch error: TypeError: x is undefined {"code":3}');
        assert.ok(r.detail.includes('TypeError: x is undefined'));
        assert.equal(formaterArgs(['%c✈ météo VFR %cv2.0', 'font-weight:700', 'color:red']).msg, '✈ météo VFR v2.0 font-weight:700 color:red');
        assert.deepEqual(formaterArgs([]), { msg: '', detail: '' });
    });

    test('adresse d\'une requête : paramètres retirés, tuiles regroupées, cible du relais montrée', () => {
        const base = 'http://localhost:8691/';
        assert.equal(cleReseau('data/freq-vac.json?t=1794650000000', base), '/data/freq-vac.json');
        assert.equal(cleReseau('https://data.geopf.fr/wmts/tuiles/11/1012/715.png', base), 'data.geopf.fr/wmts/tuiles/{z}/{x}/{y}.png');
        assert.equal(cleReseau('https://data.geopf.fr/wmts/tuiles/11/1013/716.png', base), 'data.geopf.fr/wmts/tuiles/{z}/{x}/{y}.png');
        assert.equal(cleReseau('https://relais.test/?url=' + encodeURIComponent('https://aviationweather.gov/api/data/metar?ids=LFRV&format=raw') + '&ttl=300', base),
            'relais → aviationweather.gov/api/data/metar');
    });

    test('cycle AIRAC d\'une base : périmé en alerte, à jour sans ligne, absent en info', () => {
        assert.deepEqual(verdictAirac('data/freq-sia.json', '2026-10-01', '2026-10-29'),
            { niveau: 'alerte', msg: 'data/freq-sia.json : cycle AIRAC 2026-10-01 périmé (en vigueur : 2026-10-29)' });
        assert.equal(verdictAirac('data/freq-sia.json', '2026-10-29', '2026-10-29').niveau, 'ok');
        assert.equal(verdictAirac('data/freq-sia.json', '2026-11-26', '2026-10-29').niveau, 'ok', 'en avance');
        assert.equal(verdictAirac('data/x.json', undefined, '2026-10-29').niveau, 'info');
    });

    test('copie du journal : une ligne par message, compteur et détail indentés', () => {
        const j = creerJournal({ horloge: () => new Date(2026, 10, 14, 9, 5, 7).getTime() });
        j.ajouter('erreur', 'JS', 'boum', 'ligne 1\nligne 2');
        j.ajouter('info', 'Perf', 'lent'); j.ajouter('info', 'Perf', 'lent');
        assert.equal(texteJournal(j.lignes()), '09:05:07 [ERREUR] JS : boum\n    ligne 1\n    ligne 2\n09:05:07 [INFO] Perf : lent (×2)');
    });
});
