import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { modulesPasserelle, pagePasserelle, fichiersPasserelle, ENTREE, SW_SORTIE } from '../scripts/passerelle-free.mjs';
import { dansPerimetre } from '../scripts/construire-site.mjs';
import { PAGES, adresse } from '../scripts/seo-pages.mjs';
import { boutonsBandeau } from '../js/demenagement-ui.js';
import { I18N } from '../js/core.js';

const lire = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('bandeau : « Plus tard » dans l’appli, « Continuer sans mes données » sur la passerelle', () => {
    for (const lang of ['fr', 'en']) {
        const t = I18N[lang];
        assert.ok(t.demSansDonnees, lang);
        assert.deepEqual(boutonsBandeau(t).map(o => [o.action, o.libelle]), [['emporter', t.demBouton], ['fermer', t.demPlusTard]]);
        assert.deepEqual(boutonsBandeau(t, true).map(o => [o.action, o.libelle]), [['emporter', t.demBouton], ['continuer', t.demSansDonnees]]);
        assert.equal(boutonsBandeau(t, true)[0].principal, true);
    }
});

test('passerelle : modules du transfert seulement, tous présents, sans l’appli', () => {
    const modules = modulesPasserelle();
    for (const m of [ENTREE, 'js/demenagement-ui.js', 'js/demenagement.js', 'js/core.js']) assert.ok(modules.includes(m), m);
    for (const m of modules) {
        assert.ok(fs.existsSync(new URL('../' + m, import.meta.url)), m);
        assert.doesNotMatch(m, /^\.\.|config\.local|app\.js$/, m);
    }
    assert.match(lire(ENTREE), /passerelle: true/);
});

test('passerelle : recherche des imports relatifs, sans doublon ni boucle', () => {
    const src = { 'a/x.js': "import { y } from './y.js';\nimport z from '../b/z.js';", 'a/y.js': "import { x } from './x.js';", 'b/z.js': "import fs from 'node:fs';" };
    assert.deepEqual(modulesPasserelle('a/x.js', (f) => src[f]), ['a/x.js', 'a/y.js', 'b/z.js']);
});

test('passerelle : chaque page renvoie vers sa nouvelle adresse, sans noindex pour que Google suive la redirection, sans script en ligne', () => {
    const html = pagePasserelle('guide-taf.html', 'abc123');
    assert.match(html, /<link rel="canonical" href="https:\/\/prevol-vfr\.fr\/guide-taf">/);
    assert.doesNotMatch(html, /noindex/);
    assert.match(html, /<a href="https:\/\/prevol-vfr\.fr\/guide-taf">/);
    assert.match(html, new RegExp(`<script type="module" src="${ENTREE}\\?v=abc123"></script>`));
    assert.match(html, /script-src 'self';/);
    assert.equal((html.match(/<script/g) || []).length, 1);
    assert.match(pagePasserelle('index.html', 'v'), /href="https:\/\/prevol-vfr\.fr\/"/);
});

test('passerelle : les 12 pages publiques, le service worker de sortie et les modules, rien d’autre', () => {
    const fichiers = fichiersPasserelle();
    const noms = fichiers.map(f => f.distant);
    for (const p of PAGES) {
        const f = fichiers.find(x => x.distant === p.file);
        assert.ok(f, p.file);
        assert.ok(f.contenu.includes(`href="${adresse(p.file)}"`), p.file);
    }
    assert.equal(fichiers.find(f => f.distant === 'sw.js').contenu, lire(SW_SORTIE));
    assert.deepEqual(noms.slice(PAGES.length + 1), modulesPasserelle());
    for (const n of ['robots.txt', '.htaccess', 'googlede163c2d99f6240d.html', 'deploy.config.json', 'js/config.local.js', 'js/app.js']) assert.ok(!noms.includes(n), n);
    assert.ok(!noms.some(n => n.startsWith('sync/') || n.startsWith('test/') || n.startsWith('data/')));
    const version = fichiers[0].contenu.match(/\?v=([0-9a-f]{10})"/)[1];
    assert.ok(fichiers.slice(0, PAGES.length).every(f => f.contenu.includes(`?v=${version}"`)));
});

test('passerelle : jamais publiée sur Pages', () => {
    for (const f of [ENTREE, SW_SORTIE, 'scripts/passerelle-free.mjs']) assert.equal(dansPerimetre(f), false, f);
});

test('service worker de sortie : efface la coquille de l’appli, garde le canal test, se retire et recharge', async () => {
    const ecouteurs = {}, effaces = [], navigues = [];
    let retire = false, saute = false, attente = null;
    const contexte = {
        self: {
            addEventListener: (type, fn) => { ecouteurs[type] = fn; },
            skipWaiting: () => { saute = true; },
            registration: { unregister: async () => { retire = true; return true; } },
            clients: { matchAll: async (o) => (o?.type === 'window' ? [{ url: 'https://papabear56.pages-perso.free.fr/', navigate: async (u) => { navigues.push(u); } }] : []) },
        },
        caches: {
            keys: async () => ['mt-shell-v730', 'mt-shell-vtest-1765000000', 'mt-tiles-v1', 'mt-data-v1', 'mt-pdf-v1'],
            delete: async (c) => { effaces.push(c); return true; },
        },
    };
    vm.runInNewContext(lire(SW_SORTIE), contexte);
    ecouteurs.install({});
    assert.equal(saute, true);
    ecouteurs.activate({ waitUntil: (p) => { attente = p; } });
    await attente;
    assert.deepEqual(effaces, ['mt-shell-v730']);
    assert.equal(retire, true);
    assert.deepEqual(navigues, ['https://papabear56.pages-perso.free.fr/']);
    assert.equal(ecouteurs.fetch, undefined);
});

test('prod : plus aucun envoi FTP, Pages devient bloquant', () => {
    const src = lire('scripts/deploy-ftp.mjs');
    assert.doesNotMatch(src, /basic-ftp|uploadFrom|papabear56/);
    const wf = lire('.github/workflows/deploy-ftp.yml').replace(/\r\n/g, '\n');
    assert.doesNotMatch(wf, /secrets\.FTP_|basic-ftp/);
    const pages = wf.slice(wf.indexOf('\n  deploy-pages:'));
    assert.doesNotMatch(pages.slice(0, pages.indexOf('steps:')), /continue-on-error/);
    assert.match(wf, /^name: Deploy FTP Free\.fr$/m);
});

test('prod : contrôle du code avant tout, sans droit d’écriture ni secret', () => {
    const wf = lire('.github/workflows/deploy-ftp.yml').replace(/\r\n/g, '\n');
    const controle = wf.slice(wf.indexOf('\n  controle-code:'), wf.indexOf('\n  deploy:'));
    assert.match(controle, /run: npm run verif-code/);
    assert.match(controle, /persist-credentials: false/);
    assert.doesNotMatch(controle, /secrets\.|contents: write|continue-on-error/);
    assert.match(wf, /\n  deploy:\n    needs: controle-code\n/);
    assert.equal(JSON.parse(lire('package.json')).scripts['verif-code'], 'node scripts/verif-code.mjs');
    const { dependencies } = JSON.parse(lire('dev/verif-code/package.json'));
    const verrou = JSON.parse(lire('dev/verif-code/package-lock.json')).packages;
    for (const [nom, version] of Object.entries(dependencies)) assert.equal(verrou[`node_modules/${nom}`].version, version, nom);
    assert.match(lire('.gitignore'), /^!dev\/verif-code\/package-lock\.json\r?$/m);
});

test('R2 : le canal test sur Free a le droit de lire les données lourdes', () => {
    const origines = JSON.parse(lire('scripts/r2-cors.json')).rules[0].allowed.origins;
    for (const o of ['https://papabear56.pages-perso.free.fr', 'http://papabear56.free.fr', 'https://prevol-vfr.fr']) assert.ok(origines.includes(o), o);
});

test('cellules d’espaces : envoyées sur R2 seulement, plus jamais sur Free', () => {
    const src = lire('scripts/upload-cells.mjs');
    assert.doesNotMatch(src, /basic-ftp|FTP_HOST|deploy\.config\.json'\)|--cible/);
    assert.match(src, /clientFtpR2\(creerR2\(r2\)\)/);
    const wf = lire('.github/workflows/update-radio-points.yml').replace(/\r\n/g, '\n');
    assert.doesNotMatch(wf, /secrets\.FTP_|basic-ftp/);
    const debut = wf.indexOf('- name: Envoi R2 des cellules');
    assert.ok(debut > 0);
    const etape = wf.slice(debut, wf.indexOf('- name:', debut + 10));
    assert.match(etape, /::error::[^\n]*\n\s*exit 1/);
    assert.match(etape, /node scripts\/upload-cells\.mjs\n/);
    const scripts = JSON.parse(lire('package.json')).scripts;
    assert.equal(scripts.cells, 'node scripts/upload-cells.mjs');
    assert.equal(scripts['cells:r2'], undefined);
});
