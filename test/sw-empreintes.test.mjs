import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { poserEmpreintes, empreinte } from '../scripts/empreintes-sw.mjs';

const SRC = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const VERSION = SRC.match(/js\/app\.js\?v=([\w.]+)/)[1];
const CACHE = SRC.match(/CACHE = '([^']+)'/)[1];
const MODULE = 'js/go-nogo.js';
const nouveau = (f) => `nouveau ${f}`;
const page = (v) => `<!DOCTYPE html><script src="js/app.js?v=${v}"></script>`;

function monter(base, servir, src = poserEmpreintes(SRC, nouveau)) {
    const magasins = new Map();
    const handlers = {};
    const appels = [];
    let skip = 0;
    const cle = (r) => new URL(typeof r === 'string' ? r : r.url, base).href;
    const ouvrir = (nom) => {
        if (!magasins.has(nom)) magasins.set(nom, new Map());
        const m = magasins.get(nom);
        return {
            put: async (r, x) => { m.set(cle(r), await x.text()); },
            match: async (r) => (m.has(cle(r)) ? new Response(m.get(cle(r))) : undefined),
            keys: async () => [...m.keys()].map((url) => ({ url })),
            delete: async (r) => m.delete(cle(r)),
        };
    };
    vm.runInNewContext(src, {
        console: { warn() {} }, URL, Response, Uint8Array,
        Request: function (url) { return { url: new URL(url, base).href }; },
        setTimeout: (f, ms) => (ms >= 5000 ? 0 : setImmediate(f)), clearTimeout() {},
        fetch: async (r) => {
            const url = cle(r);
            appels.push(url);
            const corps = servir(url.slice(base.length).split('?')[0], appels.filter((a) => a === url).length);
            return corps == null ? new Response('', { status: 404 }) : new Response(corps);
        },
        caches: { open: async (n) => ouvrir(n), keys: async () => [...magasins.keys()], delete: async (n) => magasins.delete(n) },
        self: {
            crypto: webcrypto,
            location: { origin: new URL(base).origin, href: base + 'sw.js' },
            clients: { claim: async () => {} }, skipWaiting() { skip++; },
            addEventListener: (t, f) => { handlers[t] = f; },
        },
    });
    return {
        appels, skip: () => skip,
        cache: (f) => magasins.get(CACHE)?.get(base + f),
        installer: () => { let p; handlers.install({ waitUntil: (x) => { p = x; } }); return p; },
        demander: async (f, { mode = 'cors', method = 'GET', clientId = '', resultingClientId = '' } = {}) => {
            let p;
            handlers.fetch({ request: { url: base + f, mode, method }, clientId, resultingClientId, respondWith: (x) => { p = x; } });
            if (!p) return null;
            const texte = await (await p).text();
            for (let i = 0; i < 5; i++) await new Promise((ok) => setImmediate(ok));
            return texte;
        },
    };
}
const servirNouveau = (f) => (f === '' || f === 'index.html' ? page(VERSION) : nouveau(f));

describe('Mise à jour : fichiers d’une seule version [R175]', () => {
    for (const base of ['https://ex.test/', 'https://ex.test/test/']) {
        test(`tous les fichiers à jour : installation réussie (${base})`, async () => {
            const sw = monter(base, servirNouveau);
            await sw.installer();
            assert.equal(sw.skip(), 1);
            assert.equal(sw.cache(MODULE), nouveau(MODULE));
        });
        test(`un ancien module servi : la nouvelle version n’est pas installée (${base})`, async () => {
            const sw = monter(base, (f) => (f === MODULE ? 'ancien' : servirNouveau(f)));
            await assert.rejects(sw.installer(), /go-nogo\.js \(autre version\)/);
            assert.equal(sw.skip(), 0);
            assert.equal(sw.cache(MODULE), undefined);
        });
    }
    test('ancien module au premier essai, bon au second : installation réussie', async () => {
        const sw = monter('https://ex.test/', (f, n) => (f === MODULE && n === 1 ? 'ancien' : servirNouveau(f)));
        await sw.installer();
        assert.equal(sw.cache(MODULE), nouveau(MODULE));
    });
    test('ancienne page d’accueil servie : la nouvelle version n’est pas installée', async () => {
        const sw = monter('https://ex.test/', (f) => (f === 'index.html' ? page('0.1') : servirNouveau(f)));
        await assert.rejects(sw.installer(), /index\.html \(autre version\)/);
    });
    test('en cours de route, un fichier d’une autre version est rendu mais pas gardé', async () => {
        let autre = false;
        const sw = monter('https://ex.test/', (f) => (autre ? (f === '' ? page('9.99') : `autre ${f}`) : servirNouveau(f)));
        await sw.installer();
        autre = true;
        assert.equal(await sw.demander('', { mode: 'navigate', resultingClientId: 'a' }), page('9.99'));
        assert.equal(await sw.demander(MODULE, { clientId: 'a' }), `autre ${MODULE}`);
        assert.equal(await sw.demander('js/app.js?v=9.99', { clientId: 'a' }), 'autre js/app.js');
        assert.equal(sw.cache(''), page(VERSION));
        assert.equal(sw.cache(MODULE), nouveau(MODULE));
        assert.equal(sw.cache('js/app.js?v=9.99'), undefined);
    });
    test('page de la version installée : ses modules viennent du cache, le reste du réseau', async () => {
        let ancien = false;
        const sw = monter('https://ex.test/', (f) => (ancien && f === MODULE ? 'ancien' : f.startsWith('sync/') ? 'synchro' : servirNouveau(f)));
        await sw.installer();
        ancien = true;
        await sw.demander('', { mode: 'navigate', resultingClientId: 'a' });
        assert.equal(await sw.demander(MODULE, { clientId: 'a' }), nouveau(MODULE));
        const avant = sw.appels.length;
        assert.equal(await sw.demander('sync/sync.php', { clientId: 'a' }), 'synchro');
        assert.equal(await sw.demander('sync/sync.php', { clientId: 'a' }), 'synchro');
        assert.equal(sw.appels.length, avant + 2);
    });
    for (const [nom, src] of [['prod', undefined], ['serveur local', SRC]]) {
        test(`synchronisation : jamais gardée en cache, hors ligne comme sur une page partie du cache (${nom})`, async () => {
            let rev = 1, coupe = false;
            const sw = monter('https://ex.test/', (f) => {
                if (coupe) throw new TypeError('réseau coupé');
                return f.startsWith('sync/') ? `rev ${rev}` : servirNouveau(f);
            }, src);
            await sw.installer();
            coupe = true;
            await sw.demander('', { mode: 'navigate', resultingClientId: 'cache' });
            coupe = false;
            for (const clientId of ['cache', 'autre']) {
                assert.equal(await sw.demander('sync/sync.php?id=a', { clientId }), `rev ${rev}`);
                rev++;
                assert.equal(await sw.demander('sync/sync.php?id=a', { clientId }), `rev ${rev}`);
                for (const method of ['POST', 'DELETE']) assert.equal(await sw.demander('sync/sync.php?id=a', { clientId, method }), null, 'envoi laissé au navigateur');
            }
            assert.equal(sw.cache('sync/sync.php?id=a'), undefined);
            coupe = true;
            assert.equal(await sw.demander('sync/sync.php?id=a', { clientId: 'autre' }), '');
        });
    }
    test('sans empreintes (serveur local), rien n’est contrôlé ni pris du cache d’office', async () => {
        assert.match(SRC, /const EMPREINTES = \{\};/);
        let corps = 'un';
        const sw = monter('https://ex.test/', () => corps, SRC);
        await sw.installer();
        await sw.demander('', { mode: 'navigate', resultingClientId: 'a' });
        corps = 'deux';
        assert.equal(await sw.demander(MODULE, { clientId: 'a' }), 'deux');
        assert.equal(sw.cache(MODULE), 'deux');
    });
});

describe('Empreintes posées au déploiement', () => {
    test('chaque fichier js, css et vendor du précache a la sienne', () => {
        const table = JSON.parse(poserEmpreintes(SRC, nouveau).match(/const EMPREINTES = (\{[^}]*\});/)[1]);
        const attendus = [...SRC.match(/const PRECACHE = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => /^(js|css|vendor)\//.test(f) && !f.includes('?'));
        assert.deepEqual(Object.keys(table), attendus);
        assert.equal(table[MODULE], empreinte(nouveau(MODULE)));
    });
    test('la prod et le canal test les posent ; un sw.js sans la constante arrête le déploiement', () => {
        for (const f of ['construire-site', 'deploy-test']) assert.match(fs.readFileSync(new URL(`../scripts/${f}.mjs`, import.meta.url), 'utf8'), /poserEmpreintes\(/);
        assert.throws(() => poserEmpreintes('const PRECACHE = [];', nouveau), /EMPREINTES introuvable/);
    });
});
