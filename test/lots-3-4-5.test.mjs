// Non-régression des lots 2 à 5 de l'inspection du 12/11/2026 : relais restreint, service worker,
// plan calculé à l'heure de départ, version de la base d'aérodromes.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const lire = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

describe('Relais Cloudflare : cibles et origines', async () => {
    const worker = await import('../worker/index.js');
    const { cibleAutorisee, origineAutorisee } = worker;
    const u = (s) => new URL(s);

    test('cibleAutorisee : seuls les chemins utiles à l\'appli passent', () => {
        assert.equal(cibleAutorisee(u('https://aviationweather.gov/api/data/metar?ids=LFRN&format=raw')), 'meteo');
        assert.equal(cibleAutorisee(u('https://aviationweather.gov/api/data/stationinfo?bbox=1,2,3,4')), 'meteo');
        assert.equal(cibleAutorisee(u('https://nominatim.openstreetmap.org/search?q=Rennes&format=json')), 'lieu');
        assert.equal(cibleAutorisee(u('https://www.sia.aviation-civile.gouv.fr/media/dvd/eAIP_27_NOV_2026/FRANCE/AIRAC-2026-11-27/html/eAIP/Cartes/LFRN/AD_2_LFRN_APP01.pdf')), 'sia');
    });

    test('cibleAutorisee : autre chemin, autre hôte ou http refusés', () => {
        for (const s of [
            'https://aviationweather.gov/',
            'https://aviationweather.gov/gfa/plot.png',
            'https://aviationweather.gov/api/data/../../admin',
            'https://nominatim.openstreetmap.org/details?osmid=1',
            'https://www.sia.aviation-civile.gouv.fr/index.html',
            'http://aviationweather.gov/api/data/metar?ids=LFRN',
            'https://aviationweather.gov.evil.example/api/data/metar',
            'https://evil.example/api/data/metar',
        ]) assert.equal(cibleAutorisee(u(s)), null, s);
    });

    const req = (origin) => ({ headers: { get: (h) => (h === 'origin' ? origin : null) } });
    test('origineAutorisee : la prod, le canal test et le poste local, rien d\'autre', () => {
        assert.equal(origineAutorisee(req('https://papabear56.pages-perso.free.fr')), true);
        assert.equal(origineAutorisee(req('http://papabear56.free.fr')), true);
        assert.equal(origineAutorisee(req('http://127.0.0.1:8690')), true);
        assert.equal(origineAutorisee(req('http://localhost:8691')), true);
        assert.equal(origineAutorisee(req('http://prevol.localhost:8691')), true);
        assert.equal(origineAutorisee(req(null)), true);
        assert.equal(origineAutorisee(req('https://evil.example')), false);
        assert.equal(origineAutorisee(req('https://papabear56.free.fr.evil.example')), false);
        assert.equal(origineAutorisee(req('https://localhost.evil.example')), false);
        assert.equal(origineAutorisee(req('https://prevol-vfr.fr')), true);
        assert.equal(origineAutorisee(req('https://www.prevol-vfr.fr')), true);
        assert.equal(origineAutorisee(req('https://test.prevol-vfr.fr')), true);
        assert.equal(origineAutorisee(req('https://prevol-vfr.pages.dev')), true);
        assert.equal(origineAutorisee(req('https://test.prevol-vfr.pages.dev')), true);
        assert.equal(origineAutorisee(req('http://prevol-vfr.fr')), false);
        assert.equal(origineAutorisee(req('https://prevol-vfr.fr.evil.example')), false);
        assert.equal(origineAutorisee(req('https://evilprevol-vfr.fr')), false);
        assert.equal(origineAutorisee(req('https://autre.pages.dev')), false);
        assert.equal(origineAutorisee(req('https://a.b.prevol-vfr.pages.dev')), false);
        assert.equal(origineAutorisee(req('https://evil-localhost.example')), false);
    });

    test('route ?url= : un autre site reçoit 403 avant tout appel amont', async () => {
        const fetchAvant = globalThis.fetch;
        let amont = 0;
        globalThis.fetch = async () => { amont++; throw new Error('ne doit pas partir'); };
        try {
            const r = await worker.default.fetch(new Request(
                'https://relais.test/?url=' + encodeURIComponent('https://aviationweather.gov/api/data/metar?ids=LFRN'),
                { headers: { origin: 'https://evil.example' } }), {}, {});
            assert.equal(r.status, 403);
            const r2 = await worker.default.fetch(new Request(
                'https://relais.test/?url=' + encodeURIComponent('https://aviationweather.gov/gfa/plot.png'),
                { headers: { origin: 'http://papabear56.free.fr' } }), {}, {});
            assert.equal(r2.status, 403);
            assert.equal(amont, 0);
        } finally { globalThis.fetch = fetchAvant; }
    });
});

describe('Service worker : ouverture sur cache et nettoyage', () => {
    const SRC = lire('sw.js');
    const ORIGINE = 'https://ex.test';
    const CACHE = SRC.match(/CACHE = '([^']+)'/)[1];
    const rep = (corps) => ({ ok: true, status: 200, corps, clone() { return this; } });
    function monde(reseau) {
        const magasins = new Map();
        const cle = (r) => (typeof r === 'string' ? new URL(r, ORIGINE + '/').href : r.url);
        const ouvrir = (nom) => {
            if (!magasins.has(nom)) magasins.set(nom, new Map());
            const m = magasins.get(nom);
            return {
                match: async (r) => m.get(cle(r)) || undefined,
                put: async (r, x) => { m.set(cle(r), x); },
                keys: async () => [...m.keys()].map((url) => ({ url })),
                delete: async (r) => m.delete(cle(r)),
            };
        };
        const handlers = {};
        const appels = [];
        vm.runInNewContext(SRC, {
            console: { warn() {} }, URL, Promise, Set, Math, Error,
            Request: function (url, init) { return { url: new URL(url, ORIGINE + '/').href, ...init }; },
            Response: { error: () => ({ erreur: true }) },
            setTimeout: (f, ms, ...a) => setTimeout(f, Math.min(ms, 30), ...a),
            clearTimeout,
            fetch: (r, init) => { const x = typeof r === 'string' ? { url: r } : r; appels.push({ url: x.url, cache: x.cache || init?.cache }); return reseau(x); },
            caches: { open: async (n) => ouvrir(n), keys: async () => [...magasins.keys()], delete: async (k) => magasins.delete(k) },
            self: { location: { origin: ORIGINE }, clients: { claim: async () => {} }, skipWaiting() {}, addEventListener: (t, f) => { handlers[t] = f; } },
        });
        const demander = async (url, { mode = 'cors', clientId = '', resultingClientId = '' } = {}) => {
            let p = null;
            handlers.fetch({ request: { url, mode, method: 'GET' }, clientId, resultingClientId, respondWith: (x) => { p = x; } });
            return p ? await p : 'non intercepté';
        };
        return { ouvrir, handlers, appels, demander };
    }
    const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

    test('réseau muet : la page part du cache, et ses modules aussi sans attendre le réseau', async () => {
        const m = monde(() => new Promise(() => {}));
        await m.ouvrir(CACHE).put(ORIGINE + '/', rep('page cache'));
        await m.ouvrir(CACHE).put(ORIGINE + '/js/core.js', rep('module cache'));
        const page = await m.demander(ORIGINE + '/', { mode: 'navigate', resultingClientId: 'c1' });
        assert.equal(page.corps, 'page cache');
        const mod = await Promise.race([m.demander(ORIGINE + '/js/core.js', { clientId: 'c1' }), attendre(300).then(() => ({ corps: 'bloqué' }))]);
        assert.equal(mod.corps, 'module cache');
        const autre = await Promise.race([m.demander(ORIGINE + '/js/core.js', { clientId: 'autre' }), attendre(100).then(() => ({ corps: 'attend le réseau' }))]);
        assert.equal(autre.corps, 'attend le réseau');
    });

    test('hors ligne : un fichier absent du cache échoue, il ne reçoit pas la page d\'accueil', async () => {
        const m = monde(async () => { throw new Error('hors ligne'); });
        await m.ouvrir(CACHE).put(ORIGINE + '/', rep('page cache'));
        const page = await m.demander(ORIGINE + '/', { mode: 'navigate', resultingClientId: 'c2' });
        assert.equal(page.corps, 'page cache');
        const absent = await m.demander(ORIGINE + '/data/absent.json', { clientId: 'x' });
        assert.deepEqual(absent, { erreur: true });
    });

    test('activation : seules les tuiles les plus anciennes sont retirées', async () => {
        const m = monde(async () => rep('x'));
        const tuiles = m.ouvrir('mt-tiles-v1');
        for (let i = 0; i < 1503; i++) await tuiles.put(`${ORIGINE}/t/${i}`, rep(i));
        let p; m.handlers.activate({ waitUntil: (x) => { p = x; } }); await p;
        const cles = (await tuiles.keys()).map((k) => k.url.split('/').pop());
        assert.equal(cles.length, 1500);
        assert.equal(cles[0], '3');
        assert.equal(cles.at(-1), '1502');
    });

    test('installation : chaque fichier du précache est revalidé auprès du serveur', async () => {
        const m = monde(async () => rep('x'));
        let p; m.handlers.install({ waitUntil: (x) => { p = x; } }); await p;
        assert.ok(m.appels.length > 100);
        assert.ok(m.appels.every((a) => a.cache === 'no-cache'));
        assert.equal((await m.ouvrir(CACHE).match('js/app.js')).corps, 'x');
    });
});

describe('Plan de vol : calcul à l\'heure de départ', async () => {
    const core = await import('../js/core.js');
    const { fenetreVol } = await import('../js/notam-hazards.js');

    test('fenetreVol : l\'heure du champ Départ donne l\'heure de départ, sinon maintenant', () => {
        const now = Date.UTC(2026, 10, 13, 9, 0);
        assert.equal(fenetreVol(now, null).fromMs, now);
        assert.equal(fenetreVol(now, 14.5).fromMs, Date.UTC(2026, 10, 13, 14, 30));
        assert.equal(fenetreVol(now, 6).fromMs, Date.UTC(2026, 10, 14, 6, 0));
    });

    test('computeFlightPlan : le vent retenu est celui de l\'heure de départ, pas celui de maintenant', async () => {
        core.memoSet('LFRN', { lat: 48.07, lon: -1.73 });
        core.memoSet('LFRS', { lat: 47.15, lon: -1.61 });
        const j0 = Math.floor(Date.now() / 86400000) * 86400000;
        const fetchAvant = globalThis.fetch, warnAvant = console.warn;
        console.warn = () => {};
        // Vent factice : sa force en nœuds vaut le rang de l'heure depuis 00 h UTC aujourd'hui.
        globalThis.fetch = async (url) => {
            const s = String(url);
            if (!s.includes('api.open-meteo.com/v1/forecast') || !s.includes('windspeed')) throw new Error('hors test');
            const n = s.match(/latitude=([^&]+)/)[1].split(',').length;
            const hourly = { time: [] };
            const force = [], dir = [];
            for (let h = 0; h < 48; h++) { hourly.time.push(new Date(j0 + h * 3600000).toISOString().slice(0, 16)); force.push(h * 1.852); dir.push(270); }
            for (const p of [1000, 975, 950, 925, 900, 850, 800, 700]) { hourly[`windspeed_${p}hPa`] = force; hourly[`winddirection_${p}hPa`] = dir; }
            return { ok: true, status: 200, json: async () => (n > 1 ? Array(n).fill({ hourly }) : { hourly }) };
        };
        try {
            const { computeFlightPlan } = await import('../js/flight-planner.js');
            const plan = await computeFlightPlan('LFRN', 'LFRS', { cruiseAltFt: 3000, tasKt: 100, fuelBurnLph: 30, departMs: j0 + 30 * 3600000 });
            assert.equal(plan.wind.speedKt, 30);
            assert.equal(plan.ventIndisponible, false);
        } finally { globalThis.fetch = fetchAvant; console.warn = warnAvant; }
    });

    test('vent prévu indisponible (heure hors prévision, réseau) : calcul sans vent signalé ; un calme réel ne l\'est pas', async () => {
        core.memoSet('LFRN', { lat: 48.07, lon: -1.73 });
        core.memoSet('LFRS', { lat: 47.15, lon: -1.61 });
        core.memoSet('LFBD', { lat: 44.83, lon: -0.72 });
        core.memoSet('LFBH', { lat: 46.18, lon: -1.20 });
        const j0 = Math.floor(Date.now() / 86400000) * 86400000;
        const fetchAvant = globalThis.fetch, warnAvant = console.warn;
        console.warn = () => {};
        globalThis.fetch = async (url) => {
            const s = String(url);
            if (!s.includes('api.open-meteo.com/v1/forecast') || !s.includes('windspeed')) throw new Error('hors test');
            const n = s.match(/latitude=([^&]+)/)[1].split(',').length;
            const hourly = { time: [] };
            for (let h = 0; h < 48; h++) hourly.time.push(new Date(j0 + h * 3600000).toISOString().slice(0, 16));
            for (const p of [1000, 975, 950, 925, 900, 850, 800, 700]) { hourly[`windspeed_${p}hPa`] = Array(48).fill(0); hourly[`winddirection_${p}hPa`] = Array(48).fill(0); }
            return { ok: true, status: 200, json: async () => (n > 1 ? Array(n).fill({ hourly }) : { hourly }) };
        };
        try {
            const { computeFlightPlan, computeMultiLegFlightPlan } = await import('../js/flight-planner.js');
            const params = { cruiseAltFt: 3000, tasKt: 100, fuelBurnLph: 30 };
            const calme = await computeFlightPlan('LFBD', 'LFBH', { ...params, departMs: j0 + 10 * 3600000 });
            assert.equal(calme.wind.speedKt, 0);
            assert.equal(calme.ventIndisponible, false, 'calme réel : pas d\'alerte');
            const loin = await computeFlightPlan('LFBD', 'LFBH', { ...params, departMs: j0 + 5 * 86400000 });
            assert.equal(loin.wind, null);
            assert.equal(loin.ventIndisponible, true);
            assert.equal(loin.groundSpeed, 100, 'calcul sans vent : vitesse sol = vitesse propre');
            const multi = await computeMultiLegFlightPlan(['LFRN', 'LFBH', 'LFBD'], { ...params, departMs: j0 + 5 * 86400000 });
            assert.equal(multi.ventIndisponible, true);
        } finally { globalThis.fetch = fetchAvant; console.warn = warnAvant; }
    });
});

describe('Base d\'aérodromes et file Open-Meteo', async () => {
    test('AIRPORTS_DB_VERSION suit le contenu de data/airports.json (sinon `npm run precache`)', async () => {
        const { airportsVersion } = await import('../scripts/precache-list.mjs');
        const { AIRPORTS_DB_VERSION } = await import('../js/db.js');
        assert.equal(AIRPORTS_DB_VERSION, airportsVersion());
        assert.match(AIRPORTS_DB_VERSION, /^\d/);
    });

    test('file Open-Meteo : chaque requête a un délai maximal, une requête muette ne bloque pas les suivantes', () => {
        const src = lire('js/core.js');
        assert.match(src, /fetch\(url, \{ signal: AbortSignal\.timeout\(_OM_TIMEOUT\) \}\)/);
    });

    test('capture du graphique TAF : pas de seconde copie d\'app.js', () => {
        assert.doesNotMatch(lire('js/taf-chart-capture.js'), /import\(['"]\.\/app\.js['"]\)/);
    });
});

describe('Fenêtre des NOTAM à l\'heure choisie sur le graphique TAF', () => {
    test('heure du curseur comptée depuis le jour de début du TAF, pas depuis aujourd\'hui', async () => {
        const { fenetreVolCible } = await import('../js/notam-hazards.js');
        const now = Date.UTC(2026, 11, 5, 8, 0);
        const taf = { isMetar: false, startYear: 2026, startMonth: 12, startDay: 4 };
        // TAF commencé le 4 ; curseur à 30 h = le 5 à 06Z.
        assert.equal(fenetreVolCible(now, null, taf, 30, 60).fromMs, Date.UTC(2026, 11, 5, 6, 0));
        // L'heure du champ Départ reste prioritaire.
        assert.equal(fenetreVolCible(now, 14, taf, 30, 60).fromMs, Date.UTC(2026, 11, 5, 14, 0));
        // Ni départ ni curseur : maintenant.
        assert.equal(fenetreVolCible(now, null, taf, null, 60).fromMs, now);
    });
});

describe('Capture du graphique TAF pour le PDF', () => {
    test('après la capture, devicePixelRatio suit de nouveau l\'écran (pas de valeur figée)', async () => {
        const { state } = await import('../js/core.js');
        const { captureTafChart } = await import('../js/taf-chart-capture.js');
        let dprEcran = 1;
        // Attribut « remplaçable » du navigateur : l'affectation crée une propriété propre qui masque l'écran.
        const proto = {
            get devicePixelRatio() { return dprEcran; },
            set devicePixelRatio(v) { Object.defineProperty(this, 'devicePixelRatio', { value: v, writable: true, configurable: true, enumerable: true }); },
        };
        const avant = { window: globalThis.window, document: globalThis.document, raf: globalThis.requestAnimationFrame, cb: state.refreshCallback };
        globalThis.window = Object.create(proto);
        const el = { value: '', classList: { contains: () => false, add() {}, remove() {} } };
        const canvas = { width: 760, height: 300, toDataURL: () => 'data:image/jpeg;base64,' + 'A'.repeat(300) };
        globalThis.document = { documentElement: el, getElementById: (id) => id === 'tafCanvas' ? canvas : el };
        globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
        state.refreshCallback = () => {};
        try {
            assert.ok(await captureTafChart('TAF LFRN 051100Z 0512/0612 24010KT 9999 SCT030'));
            dprEcran = 1.5; // fenêtre déplacée sur un autre écran ou zoom du navigateur
            assert.equal(globalThis.window.devicePixelRatio, 1.5);
        } finally {
            globalThis.window = avant.window; globalThis.document = avant.document;
            globalThis.requestAnimationFrame = avant.raf; state.refreshCallback = avant.cb;
        }
    });
});
