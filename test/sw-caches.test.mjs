import test from 'node:test';
import { deepEqual, rejects } from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

async function activer(src, existants) {
    const store = new Set(existants);
    const handlers = {};
    const ctx = {
        console: { warn() {} }, URL, Response: { error: () => null },
        caches: {
            keys: async () => [...store],
            delete: async (k) => store.delete(k),
            open: async () => ({ keys: async () => [] }),
        },
        self: {
            location: { origin: 'https://ex.test' },
            clients: { claim: async () => {} },
            skipWaiting: () => {},
            addEventListener: (t, f) => { handlers[t] = f; },
        },
    };
    vm.runInNewContext(src, ctx);
    let p;
    handlers.activate({ waitUntil: (x) => { p = x; } });
    await p;
    return [...store].sort();
}

test('SW prod : ne supprime QUE les anciens shells prod, jamais le shell /test/ (S7, audit 25/10)', async () => {
    const courant = SRC.match(/CACHE = '(mt-shell-v\d+)'/)[1];
    const reste = await activer(SRC, ['mt-shell-v1', courant, 'mt-shell-vtest-123', 'mt-tiles-v1', 'mt-pdf-v1']);
    deepEqual(reste, ['mt-pdf-v1', courant, 'mt-shell-vtest-123', 'mt-tiles-v1'].sort());
});

test('SW /test/ : ne supprime QUE les anciens shells test, jamais le shell prod', async () => {
    const src = SRC.replace(/CACHE = 'mt-shell-v\d+'/, "CACHE = 'mt-shell-vtest-999'");
    const reste = await activer(src, ['mt-shell-v7', 'mt-shell-vtest-123', 'mt-shell-vtest-999', 'mt-tiles-v1']);
    deepEqual(reste, ['mt-shell-v7', 'mt-shell-vtest-999', 'mt-tiles-v1']);
});

// Précache : sw.js exécuté dans node:vm, réseau simulé fichier par fichier. Les attentes entre deux essais
// sont ramenées à un tour de boucle (setTimeout du contexte), aucun test n'attend pour de vrai.
const PRECACHE = [...SRC.match(/const PRECACHE = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const CIBLE = PRECACHE.find((u) => u.startsWith('js/'));

function monter(reseau) {
    const caches = new Map();
    const handlers = {};
    const appels = new Map();
    let skip = 0;
    const ouvrir = (nom) => {
        if (!caches.has(nom)) caches.set(nom, new Map());
        const c = caches.get(nom);
        return { put: async (u, r) => { c.set(u, r); }, match: async (u) => c.get(u), keys: async () => [...c.keys()], delete: async (u) => c.delete(u) };
    };
    const ctx = {
        console: { warn() {} }, URL, Response: { error: () => null },
        setTimeout: (f) => setImmediate(f), clearTimeout() {},
        Request: class { constructor(u) { this.url = u; } },
        fetch: async (req) => {
            const n = (appels.get(req.url) || 0) + 1;
            appels.set(req.url, n);
            return reseau(req.url, n);
        },
        caches: { open: async (nom) => ouvrir(nom), keys: async () => [...caches.keys()], delete: async (k) => caches.delete(k) },
        self: {
            location: { origin: 'https://ex.test' },
            clients: { claim: async () => {} },
            skipWaiting: () => { skip++; },
            addEventListener: (t, f) => { handlers[t] = f; },
        },
    };
    vm.runInNewContext(SRC, ctx);
    const shell = () => caches.get(SRC.match(/CACHE = '([^']+)'/)[1]);
    return {
        appels, shell, skip: () => skip,
        installer: () => { let p; handlers.install({ waitUntil: (x) => { p = x; } }); return p; },
        etat: () => new Promise((ok) => handlers.message({ data: { type: 'etat-hors-ligne' }, ports: [{ postMessage: ok }], waitUntil() {} })),
    };
}
const reponse = (status = 200) => ({ ok: status >= 200 && status < 300, status });

test('précache : un fichier qui échoue une fois est repris au second essai, l’installation réussit', async () => {
    const sw = monter((u, n) => (u === CIBLE && n === 1 ? Promise.reject(new TypeError('réseau coupé')) : reponse()));
    await sw.installer();
    deepEqual(sw.appels.get(CIBLE), 2);
    deepEqual(PRECACHE.every((u) => sw.shell().has(u)), true);
    deepEqual(sw.skip(), 1);
});

test('précache : un fichier toujours en 404 fait échouer l’installation après 3 essais, l’ancienne version reste', async () => {
    const sw = monter((u) => (u === CIBLE ? reponse(404) : reponse()));
    await rejects(sw.installer(), /precache manquant/);
    deepEqual(sw.appels.get(CIBLE), 3);
    deepEqual(sw.skip(), 0, 'pas de skipWaiting : la nouvelle version ne prend pas la main');
});

test('état hors ligne : complet, fichier élagué puis retéléchargé, fichier introuvable sans réseau', async () => {
    let enLigne = true;
    const sw = monter(() => (enLigne ? reponse() : Promise.reject(new TypeError('hors ligne'))));
    await sw.installer();
    deepEqual((await sw.etat()).manquants, 0);
    sw.shell().delete(CIBLE);
    deepEqual((await sw.etat()).manquants, 0);
    deepEqual(sw.shell().has(CIBLE), true, 'le module élagué revient en cache');
    sw.shell().delete(CIBLE);
    enLigne = false;
    deepEqual((await sw.etat()).manquants, 1);
});

test('Audit 06/12, P2-19 : le cache des données (data/*.json) survit à l’activation d’une nouvelle version', async () => {
    const courant = SRC.match(/CACHE = '(mt-shell-v\d+)'/)[1];
    const reste = await activer(SRC, ['mt-shell-v1', courant, 'mt-data-v1']);
    deepEqual(reste, [courant, 'mt-data-v1'].sort());
});

// Audit du 06/12/2026 : le nom du cache des tuiles de la carte hors ligne est écrit dans sw.js et dans
// tuiles-couloir.js ; un changement d'un seul côté couperait la carte hors ligne sans erreur.
test('cache des tuiles hors ligne : même nom dans sw.js et tuiles-couloir.js', async () => {
    const { readFileSync } = await import('node:fs');
    const { CACHE_TUILES_ROUTE } = await import('../js/tuiles-couloir.js');
    const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
    const m = sw.match(/const ROUTE_TILES_CACHE = '([^']+)'/);
    deepEqual(m?.[1], CACHE_TUILES_ROUTE);
});
