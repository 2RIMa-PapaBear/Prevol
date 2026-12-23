import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { urlDonneesLourdes, HOTE_DONNEES } from '../js/data-base.js';
import { chargerJson } from '../js/json-compresse.js';
import { dansPerimetre, enTetes, liensPropres, page404, patchsCanalTest, controlerLimites, PERIMETRE_PAGES, LIMITE_OCTETS } from '../scripts/construire-site.mjs';
import { signerV4, lireListe, typeContenu, cacheControl, creerR2, clientFtpR2, lireConfigR2 } from '../scripts/r2-s3.mjs';
import { envoyerDossier, ordreEnvoi } from '../scripts/envoi-vac-r2.mjs';
import { urlsInterdites } from '../scripts/fichiers-interdits.mjs';
import { doitDemenager, cibleNouvelle, clesAEmporter, paquetValide, resume, estAncienneOrigine, CLE_DEMENAGE, DEMENAGEMENT_OUVERT, urlSynchro } from '../js/demenagement.js';
import { adresse, PAGES, SITE } from '../scripts/seo-pages.mjs';

const lieu = (url) => new URL(url);

test('données lourdes : R2 sur les adresses Cloudflare et le canal test Free, chemin inchangé ailleurs', () => {
    const c = 'data/vac-sia/LFRN.pdf';
    for (const u of ['https://prevol-vfr.fr/', 'https://www.prevol-vfr.fr/', 'https://test.prevol-vfr.fr/', 'https://prevol-vfr.pages.dev/', 'https://test.prevol-vfr.pages.dev/x']) {
        assert.equal(urlDonneesLourdes(c, lieu(u)), `${HOTE_DONNEES}/${c}`, u);
        assert.equal(urlDonneesLourdes('/' + c, lieu(u)), `${HOTE_DONNEES}/${c}`, u);
    }
    assert.equal(urlDonneesLourdes(c, lieu('https://papabear56.pages-perso.free.fr/')), c);
    assert.equal(urlDonneesLourdes(c, lieu('https://papabear56.pages-perso.free.fr/test/')), `${HOTE_DONNEES}/${c}`);
    assert.equal(urlDonneesLourdes('/' + c, lieu('http://papabear56.free.fr/test/index.html')), `${HOTE_DONNEES}/${c}`);
    assert.equal(urlDonneesLourdes(c, lieu('http://127.0.0.1:8690/')), c);
    assert.equal(urlDonneesLourdes(c, lieu('https://prevol-vfr.fr.evil.example/')), c);
    assert.equal(urlDonneesLourdes(c, lieu('https://a.b.prevol-vfr.pages.dev/')), c);
    assert.equal(urlDonneesLourdes(c, null), c);
});

test('copies compressées : cherchées aussi sur data.prevol-vfr.fr', async () => {
    const demandes = [];
    const doFetch = async (url) => { demandes.push(url); return { ok: false, status: 404 }; };
    await chargerJson(`${HOTE_DONNEES}/data/airspaces/cells/renvois.json?t=1`, {}, doFetch).catch(() => {});
    assert.equal(demandes[0], `${HOTE_DONNEES}/data/airspaces/cells/renvois.json.gz?t=1`);
    demandes.length = 0;
    await chargerJson(`${HOTE_DONNEES}/data/vac-sia/index.json`, {}, doFetch).catch(() => {});
    assert.deepEqual(demandes, [`${HOTE_DONNEES}/data/vac-sia/index.json`]);
});

test('service worker : PDF VAC et index de data.prevol-vfr.fr gardés hors ligne, autres hôtes non', () => {
    const src = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8') + '\n;globalThis.__t = { isVacPdf, isDonnees, isTile };';
    const ctx = {
        URL, console, Response: { error: () => null }, caches: { open: async () => ({}), keys: async () => [] },
        self: { location: { origin: 'https://prevol-vfr.fr' }, addEventListener() {}, clients: {}, skipWaiting() {} },
    };
    vm.runInNewContext(src, ctx);
    const { isVacPdf, isDonnees, isTile } = ctx.__t;
    assert.equal(isVacPdf(new URL(`${HOTE_DONNEES}/data/vac-sia/LFRN.pdf?v=2613`)), true);
    assert.equal(isVacPdf(new URL('https://prevol-vfr.fr/data/vac-sia/LFRN.pdf')), true);
    assert.equal(isVacPdf(new URL('https://evil.example/data/vac-sia/LFRN.pdf')), false);
    assert.equal(isVacPdf(new URL('http://data.prevol-vfr.fr/data/vac-sia/LFRN.pdf')), false);
    assert.equal(isDonnees(new URL(`${HOTE_DONNEES}/data/vac-sia/index.json`)), true);
    assert.equal(isDonnees(new URL('https://evil.example/data/x.json')), false);
    assert.equal(isTile(new URL(`${HOTE_DONNEES}/data/airspaces/cells/47_-2.json?t=1`)), true);
});

test('CSP : index.html autorise data.prevol-vfr.fr en connect-src', () => {
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(html.match(/connect-src [^;"]*/)[0], /https:\/\/data\.prevol-vfr\.fr(\s|$)/);
});

test('site Pages : même liste que la prod, sans PHP, .htaccess ni données lourdes', () => {
    const src = fs.readFileSync(new URL('../scripts/deploy-ftp.mjs', import.meta.url), 'utf8');
    const prod = [...src.match(/const ALLOWED = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
    const attendu = prod.filter(p => p !== '.htaccess' && p !== 'sync/').concat('demenagement.html').sort();
    assert.deepEqual([...PERIMETRE_PAGES].sort(), attendu);
    for (const f of ['index.html', 'js/app.js', 'data/airports.json', 'demenagement.html', 'assets/guides/a.png']) assert.equal(dansPerimetre(f), true, f);
    for (const f of ['sync/sync.php', '.htaccess', 'js/config.local.js', 'deploy.config.json', 'data/vac-sia/LFRN.pdf', 'data/vac-be/EBBE.pdf',
        'data/airspaces/cells/1_2.json', 'dev/console-debug.js', 'docs/x.md', 'scripts/deploy-ftp.mjs']) assert.equal(dansPerimetre(f), false, f);
});

test('site Pages : en-têtes, page 404 et limites', () => {
    assert.match(enTetes('prod'), /^\/sw\.js\n {2}Cache-Control: no-cache$/m);
    assert.doesNotMatch(enTetes('prod'), /X-Robots-Tag/);
    assert.match(enTetes('test'), /^ {2}X-Robots-Tag: noindex, nofollow$/m);
    for (const canal of ['prod', 'test']) {
        const partout = enTetes(canal).split('\n/sw.js')[0];
        assert.match(partout, /^\/\*\n/);
        assert.match(partout, /^ {2}Content-Security-Policy: frame-ancestors 'self'$/m, 'Audit 23/12, A-10 : aucun autre site n’encadre Prévol');
        assert.match(partout, /^ {2}X-Frame-Options: SAMEORIGIN$/m);
    }
    assert.match(page404(), /<meta name="robots" content="noindex">/);
    assert.deepEqual(controlerLimites(new Map([['a', 10]])), []);
    assert.equal(controlerLimites(new Map([['gros.pdf', LIMITE_OCTETS + 1]])).length, 1);
    assert.equal(controlerLimites(new Map(Array.from({ length: 20001 }, (_, i) => [`f${i}`, 1]))).length, 1);
});

test('Audit 23/12, C-18 : le navigateur garde la connexion chiffrée 30 jours, sur toutes les pages et pour ce seul domaine', () => {
    for (const canal of ['prod', 'test']) {
        const partout = enTetes(canal).split('\n/sw.js')[0];
        assert.equal(partout.match(/^ {2}Strict-Transport-Security: max-age=(\d+)$/m)?.[1], String(30 * 86400), canal);
    }
});

test('site Pages, canal test : versions, cache du SW et nom d’appli distincts de la prod', () => {
    const fichiers = {
        'index.html': '<script src="js/app.js?v=1.744"></script>',
        'sw.js': "const CACHE = 'mt-shell-v726';\nconst P = ['js/app.js?v=1.744'];",
        'manifest.webmanifest': JSON.stringify({ name: 'Prévol', short_name: 'Prévol' }),
    };
    const p = patchsCanalTest((f) => fichiers[f], 42);
    assert.equal(p.get('index.html'), '<script src="js/app.js?v=test.42"></script>');
    assert.equal(p.get('sw.js'), "const CACHE = 'mt-shell-vtest-42';\nconst P = ['js/app.js?v=test.42'];");
    assert.deepEqual(JSON.parse(p.get('manifest.webmanifest')), { name: 'Prévol — TEST', short_name: 'Prévol T' });
});

test('R2 : signature SigV4 conforme aux exemples de la documentation AWS', () => {
    const commun = { cle: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', date: new Date('2013-05-24T00:00:00Z') };
    const get = signerV4({ ...commun, methode: 'GET', url: 'https://examplebucket.s3.amazonaws.com/test.txt', entetes: { Range: 'bytes=0-9' } });
    assert.match(get.authorization, /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
    const liste = signerV4({ ...commun, methode: 'GET', url: 'https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J' });
    assert.match(liste.authorization, /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/);
});

test('R2 : types, cache, lecture de liste et configuration', () => {
    assert.equal(typeContenu('a.json'), 'application/json; charset=utf-8');
    assert.equal(typeContenu('a.json.gz'), 'application/gzip');
    assert.equal(typeContenu('a.pdf'), 'application/pdf');
    assert.equal(cacheControl('data/vac-sia/index.json'), 'no-cache');
    assert.equal(cacheControl('data/airspaces/cells/empreintes.json'), 'no-cache');
    assert.equal(cacheControl('data/airspaces/cells-vides.json'), 'no-cache');
    assert.equal(cacheControl('data/airspaces/cells/renvois.json.gz'), 'no-cache');
    assert.equal(cacheControl('data/airspaces/cells/1_2.json'), 'public, max-age=86400');
    assert.equal(cacheControl('data/vac-sia/LFRN.pdf'), 'public, max-age=86400');
    const xml = '<ListBucketResult><IsTruncated>true</IsTruncated><Contents><Key>a/b&amp;c.json</Key><Size>12</Size></Contents>'
        + '<NextContinuationToken>tok/1=</NextContinuationToken></ListBucketResult>';
    assert.deepEqual(lireListe(xml), { objets: [{ cle: 'a/b&c.json', taille: 12 }], suite: 'tok/1=' });
    assert.equal(lireListe('<IsTruncated>false</IsTruncated>').suite, null);
    const vide = fs.mkdtempSync(path.join(os.tmpdir(), 'r2cfg-'));
    assert.equal(lireConfigR2(vide, {}), null);
    assert.deepEqual(lireConfigR2(vide, { R2_ACCOUNT_ID: 'c', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's' }), { compte: 'c', cle: 'k', secret: 's', bucket: 'prevol-donnees' });
});

function faussesR2() {
    const objets = new Map();
    const appels = [];
    const fetchFn = async (url, init) => {
        const u = new URL(url);
        appels.push({ methode: init.method, url, entetes: init.headers });
        assert.match(init.headers.authorization, /^AWS4-HMAC-SHA256 Credential=k\//);
        assert.equal(init.headers.host, undefined);
        const cle = decodeURIComponent(u.pathname.replace(/^\/b\/?/, ''));
        if (cle === 'interdit.json') return new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 });
        if (init.method === 'PUT') { objets.set(cle, Buffer.from(init.body)); return new Response('', { status: 200 }); }
        if (init.method === 'DELETE') { objets.delete(cle); return new Response(null, { status: 204 }); }
        if (u.searchParams.get('list-type') === '2') {
            const tous = [...objets.keys()].filter(k => k.startsWith(u.searchParams.get('prefix'))).sort();
            const debut = Number(u.searchParams.get('continuation-token') ?? 0);
            const page = tous.slice(debut, debut + 2);
            const suite = debut + 2 < tous.length;
            return new Response(`<r><IsTruncated>${suite}</IsTruncated>${page.map(k => `<Contents><Key>${k}</Key><Size>${objets.get(k).length}</Size></Contents>`).join('')}`
                + (suite ? `<NextContinuationToken>${debut + 2}</NextContinuationToken>` : '') + '</r>');
        }
        return objets.has(cle) ? new Response(objets.get(cle)) : new Response('<Code>NoSuchKey</Code>', { status: 404 });
    };
    return { r2: creerR2({ compte: 'acc', cle: 'k', secret: 's', bucket: 'b' }, fetchFn), objets, appels };
}

test('R2 : client (envoi, lecture, liste paginée, effacement) et adaptateur FTP des cellules', async () => {
    const { r2, objets, appels } = faussesR2();
    await r2.envoyer('data/airspaces/cells/1_2.json', Buffer.from('{}'));
    assert.equal(appels[0].url, 'https://acc.r2.cloudflarestorage.com/b/data/airspaces/cells/1_2.json');
    assert.equal(appels[0].entetes['content-type'], 'application/json; charset=utf-8');
    assert.equal(appels[0].entetes['cache-control'], 'public, max-age=86400');
    assert.equal((await r2.lire('data/airspaces/cells/1_2.json')).toString(), '{}');
    assert.equal(await r2.lire('absent.json'), null);
    for (const k of ['data/airspaces/cells/-3_4.json', 'data/airspaces/cells/5_6.json', 'data/airspaces/cells-vides.json']) objets.set(k, Buffer.from('x'));
    assert.deepEqual((await r2.lister('data/airspaces/cells/')).map(o => o.cle), ['data/airspaces/cells/-3_4.json', 'data/airspaces/cells/1_2.json', 'data/airspaces/cells/5_6.json']);
    const ftp = clientFtpR2(r2);
    await ftp.ensureDir('data/airspaces/cells');
    objets.set('data/airspaces/cells/sous/x.json', Buffer.from('x'));
    assert.deepEqual((await ftp.list()).map(f => f.name).sort(), ['-3_4.json', '1_2.json', '5_6.json']);
    await ftp.remove('5_6.json');
    assert.equal(objets.has('data/airspaces/cells/5_6.json'), false);
    await ftp.cd('/');
    await ftp.ensureDir('data/airspaces');
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'r2-')), 'cells-vides.json');
    fs.writeFileSync(tmp, '{"v":1}');
    await ftp.uploadFrom(tmp, 'cells-vides.json');
    assert.equal(objets.get('data/airspaces/cells-vides.json').toString(), '{"v":1}');
    await assert.rejects(r2.envoyer('interdit.json', Buffer.from('')), /R2 envoi interdit\.json : HTTP 403 AccessDenied/);
});

test('R2 : cartes VAC envoyées une fois, index en dernier, rien si rien n’a changé', async () => {
    const { r2, objets } = faussesR2();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vac-'));
    const dossier = 'data/vac-sia';
    fs.mkdirSync(path.join(root, dossier), { recursive: true });
    for (const [n, c] of [['LFRN.pdf', 'a'], ['LFRD.pdf', 'b'], ['index.json', '{}']]) fs.writeFileSync(path.join(root, dossier, n), c);
    assert.deepEqual(ordreEnvoi(['index.json', 'LFRN.pdf', 'LFRD.pdf']), ['LFRD.pdf', 'LFRN.pdf', 'index.json']);
    const silence = () => {};
    assert.deepEqual(await envoyerDossier(r2, root, dossier, { journal: silence }), { envoyes: 3, erreurs: 0 });
    assert.ok(objets.has('data/vac-sia/empreintes.json'));
    assert.deepEqual(await envoyerDossier(r2, root, dossier, { journal: silence }), { envoyes: 0, erreurs: 0 });
    fs.writeFileSync(path.join(root, dossier, 'LFRN.pdf'), 'c');
    assert.deepEqual(await envoyerDossier(r2, root, dossier, { journal: silence }), { envoyes: 1, erreurs: 0 });
    assert.equal(objets.get('data/vac-sia/LFRN.pdf').toString(), 'c');
    objets.set('data/vac-sia/VIEUX.pdf', Buffer.from('v'));
    await envoyerDossier(r2, root, dossier, { journal: silence });
    assert.ok(objets.has('data/vac-sia/VIEUX.pdf'));
    await envoyerDossier(r2, root, dossier, { journal: silence, mirror: true });
    assert.equal(objets.has('data/vac-sia/VIEUX.pdf'), false);
});

test('R2 : une carte ratée bloque l’index et repart au passage suivant', async () => {
    const { r2, objets } = faussesR2();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vac-'));
    const dossier = 'data/vac-be';
    fs.mkdirSync(path.join(root, dossier), { recursive: true });
    for (const [n, c] of [['EBBE.pdf', 'a'], ['index.json', '{}']]) fs.writeFileSync(path.join(root, dossier, n), c);
    const envoyer = r2.envoyer;
    r2.envoyer = async (cle, corps) => { if (cle.endsWith('EBBE.pdf')) throw new Error('coupure'); return envoyer(cle, corps); };
    assert.deepEqual(await envoyerDossier(r2, root, dossier, { journal: () => {} }), { envoyes: 0, erreurs: 1 });
    assert.equal(objets.has('data/vac-be/index.json'), false);
    r2.envoyer = envoyer;
    assert.deepEqual(await envoyerDossier(r2, root, dossier, { journal: () => {} }), { envoyes: 2, erreurs: 0 });
});

test('fichiers interdits : contrôle de la racine seule sur Pages', () => {
    assert.deepEqual(urlsInterdites('https://prevol-vfr.pages.dev', ['']), ['https://prevol-vfr.pages.dev/js/config.local.js', 'https://prevol-vfr.pages.dev/deploy.config.json']);
});

test('déménagement : seulement sur l’ancienne adresse, hors canal test, une fois ouvert', () => {
    assert.equal(DEMENAGEMENT_OUVERT, true, 'ouvert depuis la bascule');
    assert.equal(doitDemenager(lieu('https://papabear56.pages-perso.free.fr/'), true), true);
    assert.equal(doitDemenager(lieu('http://papabear56.free.fr/index.html'), true), true);
    assert.equal(doitDemenager(lieu('https://papabear56.pages-perso.free.fr/'), false), false);
    assert.equal(doitDemenager(lieu('https://papabear56.pages-perso.free.fr/test/'), true), false);
    assert.equal(doitDemenager(lieu('https://prevol-vfr.fr/'), true), false);
    assert.equal(cibleNouvelle(lieu('https://papabear56.pages-perso.free.fr/guide-taf.html?a=1#b')), 'https://prevol-vfr.fr/guide-taf.html?a=1#b');
    assert.equal(estAncienneOrigine('https://papabear56.pages-perso.free.fr.evil.example'), false);
});

test('déménagement : clés emportées et paquet reçu vérifié', () => {
    assert.deepEqual(clesAEmporter([['favorites', '["LFRN"]'], ['test:favorites', '[]'], [CLE_DEMENAGE, 'x'], ['theme-mode', 'nuit'], ['n', null]]),
        { favorites: '["LFRN"]', 'theme-mode': 'nuit' });
    const bon = {
        v: 1, localStorage: { favorites: '[]' },
        bases: [{ nom: 'mt-gps-test', version: 1, stores: [{ nom: 'vols', keyPath: 'id', index: [], cles: [1, 2], valeurs: [{ id: 1 }, { id: 2 }] }] }],
    };
    assert.equal(paquetValide(bon), true);
    assert.deepEqual(resume(bon), { reglages: 1, enregistrements: 2 });
    const mauvais = [
        null, [], { ...bon, v: 2 }, { ...bon, localStorage: { a: 1 } },
        { ...bon, bases: [{ ...bon.bases[0], nom: 'metar-taf-cache' }] },
        { ...bon, bases: [{ ...bon.bases[0], version: 0 }] },
        { ...bon, bases: [{ ...bon.bases[0], stores: [{ nom: 'vols', cles: [1], valeurs: [] }] }] },
    ];
    for (const p of mauvais) assert.equal(paquetValide(p), false, JSON.stringify(p));
});

test('service worker : une page redirigée par Pages (index.html → /) est précachée sans la redirection', async () => {
    const src = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8') + '\n;globalThis.__t = { precacher };';
    const ranges = new Map();
    const ctx = {
        URL, console, Request, setTimeout, caches: { open: async () => ({}), keys: async () => [] },
        Response: class extends Response { static error() { return null; } },
        self: { location: { origin: 'https://prevol-vfr.fr' }, addEventListener() {}, clients: {}, skipWaiting() {} },
        fetch: async (req) => {
            const r = new Response('<!DOCTYPE html>coquille', { status: 200, headers: { 'Content-Type': 'text/html' } });
            Object.defineProperty(r, 'redirected', { value: req.url.endsWith('index.html') });
            return r;
        },
    };
    vm.runInNewContext(src, ctx);
    const cache = { put: async (u, r) => { ranges.set(u, r); } };
    await ctx.__t.precacher(cache, 'https://prevol-vfr.fr/index.html');
    await ctx.__t.precacher(cache, 'https://prevol-vfr.fr/js/app.js');
    const page = ranges.get('https://prevol-vfr.fr/index.html');
    assert.equal(page.redirected, false);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('Content-Type'), 'text/html');
    assert.equal(await page.text(), '<!DOCTYPE html>coquille');
    assert.equal(ranges.get('https://prevol-vfr.fr/js/app.js').redirected, false);
});

test('synchro : l’ancienne adresse écrit dans la base Cloudflare dès la bascule, le canal test garde la sienne', () => {
    assert.equal(urlSynchro(lieu('https://papabear56.pages-perso.free.fr/')), 'https://prevol-vfr.fr/sync/sync.php');
    assert.equal(urlSynchro(lieu('http://papabear56.free.fr/index.html')), 'https://prevol-vfr.fr/sync/sync.php');
    assert.equal(urlSynchro(lieu('https://papabear56.pages-perso.free.fr/test/')), 'sync/sync.php');
    assert.equal(urlSynchro(lieu('https://prevol-vfr.fr/')), 'sync/sync.php');
    assert.equal(urlSynchro(lieu('https://papabear56.pages-perso.free.fr/'), false), 'sync/sync.php');
    assert.equal(urlSynchro(null), 'sync/sync.php');
    const csp = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/connect-src ([^;]+)/)[1].split(/\s+/);
    assert.ok(csp.includes('https://prevol-vfr.fr'), 'CSP : la page de Free doit pouvoir joindre le serveur de synchro');
});

function versHttps(url, donnees) {
    const loc = new URL(url);
    let cible = null;
    const lieu = { protocol: loc.protocol, hostname: loc.hostname, pathname: loc.pathname, search: loc.search, hash: loc.hash, replace: (u) => { cible = u; } };
    vm.runInNewContext(fs.readFileSync(new URL('../js/vers-https.js', import.meta.url), 'utf8'),
        { location: lieu, window: { localStorage: { length: donnees } } });
    return cible;
}

test('ancienne adresse HTTP : vers prevol-vfr.fr, sauf pilote avec données (passerelle) et canal test', () => {
    assert.equal(versHttps('http://papabear56.free.fr/guide-taf.html?a=1#b', 0), 'https://prevol-vfr.fr/guide-taf.html?a=1#b');
    assert.equal(versHttps('http://www.papabear56.free.fr/', 0), 'https://prevol-vfr.fr/');
    assert.equal(versHttps('http://papabear56.free.fr/', 3), null);
    assert.equal(versHttps('http://papabear56.free.fr/test/', 3), 'https://papabear56.pages-perso.free.fr/test/');
    assert.equal(versHttps('https://papabear56.pages-perso.free.fr/', 0), null);
    assert.equal(versHttps('http://prevol-vfr.fr/', 0), null);
});

test('SEO : adresses canoniques sur prevol-vfr.fr, sans .html (Pages redirige /page.html vers /page)', () => {
    assert.equal(SITE, 'https://prevol-vfr.fr/');
    assert.equal(adresse('index.html'), 'https://prevol-vfr.fr/');
    assert.equal(adresse('guide-taf.html'), 'https://prevol-vfr.fr/guide-taf');
    for (const p of PAGES) {
        assert.doesNotMatch(p.loc, /\.html$|free\.fr/, p.file);
        const html = fs.readFileSync(new URL('../' + p.file, import.meta.url), 'utf8');
        assert.doesNotMatch(html.split(/<\/head>/i)[0], /papabear56\.(pages-perso\.)?free\.fr/, p.file);
    }
});

test('Pages : les liens internes visent l\'adresse propre, sans redirection', () => {
    assert.equal(liensPropres('<a href="guide-taf.html">'), '<a href="/guide-taf">');
    assert.equal(liensPropres('<a href="accueil.html#guides">'), '<a href="/accueil#guides">');
    assert.equal(liensPropres('<a href="index.html">'), '<a href="/">');
    assert.equal(liensPropres('<a href="index.html?icao=LFPB&amp;taf=0">'), '<a href="/?icao=LFPB&amp;taf=0">');
    assert.equal(liensPropres('<a href="googlede163c2d99f6240d.html">'), '<a href="googlede163c2d99f6240d.html">');
    assert.equal(liensPropres('<a href="https://ex.fr/x.html">'), '<a href="https://ex.fr/x.html">');
    for (const p of PAGES) {
        const html = liensPropres(fs.readFileSync(new URL('../' + p.file, import.meta.url), 'utf8'));
        const restes = [...html.matchAll(/href="([a-z0-9-]+)\.html/gi)].map(m => m[1] + '.html').filter(f => PAGES.some(q => q.file === f));
        assert.deepEqual(restes, [], p.file);
    }
});
