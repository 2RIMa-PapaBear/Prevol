import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { accelererHorloge } from './aide-horloge.mjs';

accelererHorloge();

globalThis.document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    dispatchEvent() {},
    body: { classList: { contains: () => false } },
    documentElement: { classList: { contains: () => false } },
};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = { addEventListener() {} };
const horsLigne = async () => { throw new Error('hors ligne'); };
globalThis.fetch = horsLigne;

const { state, memoSet, parseWindLoose } = await import('../js/core.js');
const { pistesFermeesPour } = await import('../js/engine.js');
const { crosswindReason } = await import('../js/go-nogo.js');
const { pointInEnvelopeTolerant } = await import('../js/wb-core.js');
const { runwayWindComponents } = await import('../js/wind-components.js');
const { _importForTests: poserPistesSia } = await import('../js/sia-data.js');
const { getDeclaredForRunway } = await import('../js/takeoff-performance.js');
const { _sigmetNear } = await import('../js/sigmet.js');
const { obstaclesNearRoute, ZSECU_BAND_NM, computeFlightPlan, fuelImpossible, localFlightIsNight } = await import('../js/flight-planner.js');
const { recalculNuit } = await import('../js/planificateur-outils.js');
const { bandeauAgeNotam } = await import('../js/data-age.js');
const { chargerAzba, etatAzba } = await import('../js/azba-source.js');
const { rtbaNuitSeule } = await import('../js/rdp-etiquettes.js');
const { cheminFrontiere } = await import('../scripts/fetch-airspaces-be.mjs');
const { ttlRelais } = await import('../worker/index.js');

const MIN = 60000, H = 3600000;
const T = Date.parse('2026-12-22T10:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const LFRV = { name: 'Vannes', lat: 47.7233, lon: -2.7186, elevation: 440 };
memoSet('LFRV', LFRV);

test('Manuel de vol [R39] : centrage au bord de l’enveloppe admis à 0,5 kg et 1 mm près, refusé au-delà', () => {
    const enveloppe = [[500, 400], [600, 400], [600, 500], [500, 500]];
    assert.equal(pointInEnvelopeTolerant(enveloppe, 600.4, 450), true);
    assert.equal(pointInEnvelopeTolerant(enveloppe, 600.6, 450), false);
    assert.equal(pointInEnvelopeTolerant(enveloppe, 550, 500.9), true);
    assert.equal(pointInEnvelopeTolerant(enveloppe, 550, 501.1), false);
});

test('Audit 07/11, R-03 [R53] : secteur de vent contenant le travers de la piste, traversier compté à 100 %', () => {
    assert.equal(runwayWindComponents(parseWindLoose('13012KT 085V175'), 80).crosswindKt, 12);
});

test('Audit 07/11, C-17 [R61] : NOTAM des 6 prochaines heures qui réduit la LDA, plus petite valeur retenue', () => {
    const avant = { p: state.planDepartHour, n: state._lastNavPlan };
    const notam = (lda, dansH, number) => ({
        itemA: 'LFZZ', series: 'A', number, year: 2026, itemE: `RWY 10 LDA ${lda}M`,
        startValidity: iso(T + dansH * H), endValidity: iso(T + 48 * H),
    });
    const lire = (...notams) => getDeclaredForRunway('LFZZ', '10', { nowMs: T, notams });
    state.planDepartHour = null; state._lastNavPlan = null;
    poserPistesSia({ LFZZ: [{ d: '10/28', len: 800, t1: { id: '10', dd: { tora: 800, toda: 800, asda: 800, lda: 700 } }, t2: { id: '28' } }] }, []);
    try {
        assert.equal(lire(notam(600, 5, 1)).lda, 600);
        assert.equal(lire(notam(600, 7, 1)).lda, 700);
        assert.equal(lire(notam(600, 5, 1), notam(500, 5, 2)).lda, 500);
        assert.equal(lire(notam(500, 5, 2), notam(600, 5, 1)).lda, 500);
        const allongee = lire(notam(900, 5, 3));
        assert.equal(allongee.lda, 700);
        assert.equal(allongee.notam.lda, undefined);
    } finally { state.planDepartHour = avant.p; state._lastNavPlan = avant.n; poserPistesSia({}, []); }
});

test('Audit 07/11, R-11 [R66] : SIGMET traversé par un tronçon ou à 40 NM au plus de lui, même loin des terrains', () => {
    const route = [{ lat: 46, lon: -3 }, { lat: 46, lon: 3 }];
    const zone = (sud, nord) => ({ coords: [{ lat: sud, lon: -1 }, { lat: nord, lon: -1 }, { lat: nord, lon: 1 }, { lat: sud, lon: 1 }] });
    assert.equal(_sigmetNear(zone(44, 48), route), true);
    assert.equal(_sigmetNear(zone(46 + 38 / 60, 48), route), true);
    assert.equal(_sigmetNear(zone(46 + 44 / 60, 48), route), false);
    assert.equal(_sigmetNear(zone(48, 52), route), false);
});

test('Décision pilote 07/11 (R68) : obstacle compté dans la Z sécu jusqu’à 5 NM de la route', () => {
    const route = Array.from({ length: 11 }, (_, i) => ({ lat: 47, lon: -3 + i * 0.05 }));
    const compter = (nm) => obstaclesNearRoute(route, [{ lat: 47 + nm / 60, lon: -2.75, elevFt: 900 }], ZSECU_BAND_NM)?.length ?? 0;
    assert.equal(compter(4.9), 1);
    assert.equal(compter(5.5), 0);
});

test('NCO.OP.125 [R70] : nuit détectée, la nav est recalculée de nuit, sauf choix du pilote', () => {
    assert.equal(recalculNuit({ choix: null, detectee: true, enCours: false }), true);
    assert.equal(recalculNuit({ choix: { night: false }, detectee: true, enCours: false }), false);
    assert.equal(recalculNuit({ choix: null, detectee: true, enCours: true }), false);
});

test('Audit 07/11, C-08 [R75] : vent de face plus fort que la TAS, ni vitesse sol ni carburant', async () => {
    const heure0 = Math.floor(Date.now() / H) * H;
    const time = Array.from({ length: 32 }, (_, i) => iso(heure0 + (i - 1) * H).slice(0, 16));
    const warnAvant = console.warn;
    console.warn = () => {};
    window.geomag = { field: () => ({ declination: 1 }) };
    globalThis.fetch = async (u) => {
        if (!String(u).startsWith('https://api.open-meteo.com/v1/forecast')) return horsLigne();
        return new Response(JSON.stringify({ hourly: { time, windspeed_1000hPa: time.map(() => 111.12), winddirection_1000hPa: time.map(() => 0) } }));
    };
    memoSet('ZZVA', { lat: 47, lon: 0 });
    memoSet('ZZVB', { lat: 48, lon: 0 });
    try {
        const plan = await computeFlightPlan('ZZVA', 'ZZVB', { cruiseAltFt: 3000, tasKt: 50, fuelBurnLph: 20 });
        assert.deepEqual([plan.wind.speedKt, plan.trueCourse], [60, 0]);
        assert.equal(plan.groundSpeed, null);
        assert.deepEqual([plan.fuel.impossible, plan.fuel.tripFuelL, plan.fuel.totalL], [true, null, null]);
    } finally { globalThis.fetch = horsLigne; console.warn = warnAvant; delete window.geomag; }
    assert.deepEqual(fuelImpossible({ tripFuelL: 10, totalL: 20, reserveL: 5 }), { tripFuelL: null, totalL: null, reserveL: 5, impossible: true });
});

test('SERA.2010 b) [R87] : NOTAM de fermeture de piste pris en compte dans les 6 prochaines heures', () => {
    const avant = { f: state._notamsFlat, t: state._notamsTerrain };
    const fermees = (dansH) => {
        state._notamsFlat = [{ itemA: 'LFRV', itemE: 'RWY 04/22 CLSD', startValidity: iso(T + dansH * H), endValidity: iso(T + 48 * H) }];
        return [...pistesFermeesPour('LFRV', T)];
    };
    state._notamsTerrain = null;
    try {
        assert.deepEqual(fermees(5), ['04', '22']);
        assert.deepEqual(fermees(7), []);
    } finally { state._notamsFlat = avant.f; state._notamsTerrain = avant.t; }
});

test('SERA.2010 b) [R100] : dossier NOTAM à actualiser après 30 min, périmé à 2 h', () => {
    assert.deepEqual([30, 31, 119, 120].map((min) => bandeauAgeNotam(T - min * MIN, T, 'fr')?.level ?? null), [null, 'aging', 'aging', 'old']);
});

test('Annexe 3 OACI, tableau A6-1 [R106] : SIGMET délimité par une ligne, tout le côté désigné et 40 NM autour', () => {
    const proche = (limite, route) => _sigmetNear({ raw: `LFFF SIGMET 1 SEV TURB FCST ${limite} FL020/100` }, route);
    const auNiveau = (lat) => [{ lat, lon: 0 }, { lat, lon: 1 }];
    assert.equal(proche('N OF N4600', auNiveau(47)), true);
    assert.equal(proche('N OF N4600', auNiveau(46 - 39 / 60)), true);
    assert.equal(proche('N OF N4600', auNiveau(46 - 41 / 60)), false);
    const ligne = 'N OF LINE N4600 W00200 - N4600 E00400';
    assert.equal(proche(ligne, auNiveau(47)), true);
    assert.equal(proche(ligne, auNiveau(45.5)), true);
    assert.equal(proche(ligne, auNiveau(45)), false);
    const surMeridien = (lon) => [{ lat: 46, lon }, { lat: 46.5, lon }];
    assert.equal(proche('W OF E00300', surMeridien(2.5)), true);
    assert.equal(proche('W OF E00300', surMeridien(3.7)), true);
    assert.equal(proche('W OF E00300', surMeridien(4.4)), false);
});

test('NCO.OP.125 [R110] : vol local dont la réserve de 30 min finit dans la nuit, jugé de nuit', () => {
    const z = (hhmm) => new Date(`2026-06-21T${hhmm}:00Z`);
    globalThis.SunCalc = { getTimes: () => ({ dawn: z('05:00'), sunrise: z('05:30'), sunset: z('21:30'), dusk: z('22:00') }) };
    const depart = z('21:00').getTime();
    try {
        assert.equal(localFlightIsNight('LFRV', 40, depart), true);
        assert.equal(localFlightIsNight('LFRV', 40, depart, 0), false);
        assert.equal(localFlightIsNight('LFRV', 30, depart), true);
        assert.equal(localFlightIsNight('LFRV', 29, depart), false);
    } finally { delete globalThis.SunCalc; }
});

test('Audit du 28/11/2026 [R111] : vent traversier jugé sur la piste choisie par le pilote', () => {
    const pistes = ['04/22', '13/31'];
    assert.equal(crosswindReason(['22015KT'], pistes, 0, null, true), null);
    const r = crosswindReason(['22015KT'], pistes, 0, null, true, null, '13-31');
    assert.deepEqual([r.level, r.crosswindKt], ['danger', 15]);
    assert.match(r.runway, /^(13|31)$/);
});

test('Audit 06/12, P2-12 [R125] : relevé AZBA de plus de 12 h, activité RTBA inconnue', async () => {
    assert.equal(await chargerAzba({ fetchImpl: async () => new Response(JSON.stringify({ fetchedAt: iso(T), notams: [] })) }), true);
    assert.equal(etatAzba(T + 11 * H + 59 * MIN), 'ok');
    assert.equal(etatAzba(T + 12 * H + MIN), 'ancien');
});

test('Audit 06/12, P2-19 [R133] : données lues en ligne relues hors ligne, 150 fichiers gardés', async () => {
    const depots = new Map([['mt-data-v1', new Map(Array.from({ length: 151 }, (_, i) => [`https://ex.test/data/${i}.json`, i]))]]);
    const ouvrir = (nom) => {
        if (!depots.has(nom)) depots.set(nom, new Map());
        const d = depots.get(nom);
        return { put: async (k, r) => { d.set(k, r); }, match: async (k) => d.get(k), keys: async () => [...d.keys()], delete: async (k) => d.delete(k) };
    };
    const ecoutes = {};
    let enLigne = true;
    vm.runInNewContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), {
        console: { warn() {} }, URL, Response: { error: () => null },
        fetch: async () => {
            if (!enLigne) throw new TypeError('hors ligne');
            return { ok: true, contenu: 'réseau', clone: () => ({ ok: true, contenu: 'copie' }) };
        },
        caches: { open: async (nom) => ouvrir(nom), keys: async () => [...depots.keys()], delete: async (nom) => depots.delete(nom) },
        self: {
            location: { origin: 'https://ex.test' }, clients: { claim: async () => {} }, skipWaiting() {},
            addEventListener: (type, f) => { ecoutes[type] = f; },
        },
    });
    let fini;
    ecoutes.activate({ waitUntil: (p) => { fini = p; } });
    await fini;
    const donnees = depots.get('mt-data-v1');
    assert.deepEqual([donnees.size, donnees.has('https://ex.test/data/0.json'), donnees.has('https://ex.test/data/1.json')], [150, false, true]);
    const lire = async () => {
        let reponse;
        ecoutes.fetch({ request: { url: 'https://ex.test/data/x.json', method: 'GET', mode: 'cors' }, respondWith: (p) => { reponse = p; } });
        return (await reponse).contenu;
    };
    assert.equal(await lire(), 'réseau');
    enLigne = false;
    assert.equal(await lire(), 'copie');
});

test('Audit 06/12, P2-5 [R136] : recherche de lieux gardée 24 h, quelle que soit la durée demandée', () => {
    assert.equal(ttlRelais(new URL('https://nominatim.openstreetmap.org/search?q=Vannes'), '30'), 86400);
});

test('AIP Belgique ENR 2.1 [R144] : frontière suivie à 600 m du tracé SIA, à 2 km du contour GISCO, sinon ligne droite', () => {
    const trace = [51, 51.1, 51.2, 51.3, 51.4].map((lat) => [4.5, lat]);
    const sia = { paire: 'BE-NL', sia: true, ferme: false, pts: trace };
    const gisco = { pays: 'BE', sia: false, ferme: true, pts: [...trace, [5.5, 51.4], [5.5, 51], [4.5, 51]] };
    const suivre = (ecart, ligne) => cheminFrontiere([4.5 + ecart, 51.05], [4.5 + ecart, 51.35], 'Belgian-Dutch', [ligne]);
    const suivie = [[4.5, 51.1], [4.5, 51.2], [4.5, 51.3]];
    assert.deepEqual(suivre(0.007, sia), suivie);
    assert.equal(suivre(0.009, sia), null);
    assert.deepEqual(suivre(-0.028, gisco), suivie);
    assert.equal(suivre(-0.032, gisco), null);
});

test('Légende SCAN OACI 2026 [R148] : RTBA de nuit seulement si le créneau d’après minuit finit à 0600 au plus tard', () => {
    assert.equal(rtbaNuitSeule('SS - 2359 and 0000 - 0600'), true);
    assert.equal(rtbaNuitSeule('SS - 2359 and 0000 - 0700'), false);
});
