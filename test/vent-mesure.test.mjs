import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accelererHorloge } from './aide-horloge.mjs';

accelererHorloge();

const { lireObservation, ventMesure } = await import('../worker/vent-mesure.mjs');
const { oublierJeton } = await import('../worker/meteofrance.mjs');
const { STATIONS_VENT } = await import('../worker/stations-vent.mjs');
const { default: worker } = await import('../worker/index.js');
const V = await import('../js/vent-mesure.js');
const { htmlVent } = await import('../js/vent-mesure-ui.js');
const { measuredWindReason, evaluateGoNoGo } = await import('../js/go-nogo.js');
const { DEFAULT_THRESHOLDS } = await import('../js/weather.js');
const { state, I18N, memoSet } = await import('../js/core.js');
const S = await import('../scripts/fetch-stations-vent.mjs');

const QUIBERON = '56186003';
const T = Date.parse('2026-12-22T10:12:00Z');
const OBS = { geo_id_insee: QUIBERON, validity_time: '2026-12-22T10:06:00Z', dd: 300, ff: 5, raf10: 9 };
const VENT = { icao: 'LFEQ', nom: 'QUIBERON-AERODROME', km: 0.3, dAltM: -3, obsMs: T - 6 * 60e3, dir: 300, kt: 10, gustKt: 17 };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });

function installer(observation, jetons = () => json({ access_token: 'j1', expires_in: 3600 })) {
    const store = new Map(), appels = [];
    const avant = globalThis.fetch;
    globalThis.caches = { default: {
        match: async (r) => store.get(r.url)?.clone(),
        put: async (r, x) => { store.set(r.url, x); },
    } };
    globalThis.fetch = async (u, init = {}) => {
        appels.push({ url: String(u), init });
        return String(u).endsWith('/token') ? jetons() : observation(appels);
    };
    oublierJeton();
    return { store, appels, ctx: { waitUntil: p => p }, env: { METEOFRANCE_APPLICATION_ID: 'secret\n' }, fin: () => { globalThis.fetch = avant; delete globalThis.caches; } };
}

test('relais : m/s convertis en nœuds, mesure la plus récente, GeoJSON accepté', () => {
    assert.deepEqual(lireObservation([{ ...OBS, validity_time: '2026-12-22T10:00:00Z', ff: 1 }, OBS]), { obs: '2026-12-22T10:06:00.000Z', dir: 300, kt: 10, gustKt: 17 });
    assert.equal(lireObservation([{ type: 'Feature', properties: OBS }]).kt, 10);
    assert.equal(lireObservation({ features: [{ properties: OBS }] }).kt, 10);
});

test('relais : vent absent = inconnu, jamais calme', () => {
    assert.equal(lireObservation([{ ...OBS, ff: null }]), null);
    assert.equal(lireObservation([{ ...OBS, validity_time: null }]), null);
    assert.equal(lireObservation([]), null);
    assert.equal(lireObservation([{ ...OBS, dd: null, raf10: null }]).dir, null);
    assert.equal(lireObservation([{ ...OBS, raf10: null }]).gustKt, null);
    assert.deepEqual([lireObservation([{ ...OBS, ff: 0, dd: 0 }]).kt, lireObservation([{ ...OBS, ff: 0, dd: 0 }]).dir], [0, null]);
});

test('relais : jeton demandé une fois, réponse gardée en cache, secret jamais renvoyé', async () => {
    const x = installer(() => json([OBS]));
    try {
        const a = await ventMesure(QUIBERON, x.env, x.ctx);
        assert.deepEqual(a, { status: 200, corps: { station: QUIBERON, obs: '2026-12-22T10:06:00.000Z', dir: 300, kt: 10, gustKt: 17 } });
        await ventMesure(QUIBERON, x.env, x.ctx);
        assert.equal(x.appels.length, 2);
        assert.equal(x.appels[0].init.headers.Authorization, 'Basic secret');
        assert.equal(x.appels[1].init.headers.Authorization, 'Bearer j1');
        assert.ok(!JSON.stringify(a).includes('secret'));
    } finally { x.fin(); }
});

test('relais : jeton expiré renouvelé une seule fois', async () => {
    let n = 0;
    const x = installer(() => (++n === 1 ? json({}, 401) : json([OBS])));
    try {
        assert.equal((await ventMesure(QUIBERON, x.env, x.ctx)).status, 200);
        assert.equal(x.appels.filter(a => a.url.endsWith('/token')).length, 2);
    } finally { x.fin(); }
    const y = installer(() => json({}, 401));
    try {
        assert.equal((await ventMesure(QUIBERON, y.env, y.ctx)).status, 502);
        assert.equal(y.appels.length, 4);
    } finally { y.fin(); }
});

test('relais : quota dépassé ou panne = erreur gardée, sans nouvel appel aussitôt', async () => {
    const x = installer(() => json({}, 429));
    try {
        assert.equal((await ventMesure(QUIBERON, x.env, x.ctx)).status, 502);
        const n = x.appels.length;
        assert.equal((await ventMesure(QUIBERON, x.env, x.ctx)).status, 502);
        assert.equal(x.appels.length, n);
        assert.match([...x.store.values()][0].headers.get('Cache-Control'), /max-age=60$/);
    } finally { x.fin(); }
});

test('relais /vent : station hors liste refusée, secret absent signalé, origine inconnue refusée', async () => {
    const x = installer(() => json([OBS]));
    const appel = (station, env, origin = 'https://prevol-vfr.fr') => worker.fetch(new Request(`https://r.test/vent?station=${station}`, { headers: { Origin: origin } }), env, x.ctx);
    try {
        assert.equal((await appel('99999999', x.env)).status, 400);
        assert.equal((await appel(QUIBERON, {})).status, 503);
        assert.equal((await appel(QUIBERON, x.env, 'https://ailleurs.example')).status, 403);
        assert.equal(x.appels.length, 0);
        assert.equal((await appel(QUIBERON, x.env)).status, 200);
    } finally { x.fin(); }
});

test('Décision pilote 22/12/2026 [R161] : mesure utilisable : terrain demandé, sans METAR propre, 30 min au plus ; 5 km, 10 km et 100 m', () => {
    const titre = (km, dAltM) => V.titreVent({ km, dAltM }, I18N.fr, 'fr');
    assert.equal(titre(5, 100), 'Vent mesuré à 5 km');
    assert.equal(titre(5, 101), 'Vent aux environs, à 5 km');
    assert.equal(titre(5.1, 0), 'Vent aux environs, à 5,1 km');
    assert.deepEqual([S.RAYON_KM, S.ECART_ALTITUDE_MAX_M], [10, 100]);
    assert.equal(V.ventUtilisable(VENT, 'LFEQ', 'LFRV', T), true);
    assert.equal(V.ventUtilisable(VENT, 'LFEQ', 'LFEQ', T), false);
    assert.equal(V.ventUtilisable(VENT, 'LFED', 'LFRV', T), false);
    assert.equal(V.ventUtilisable(null, 'LFEQ', 'LFRV', T), false);
    assert.equal(V.ventUtilisable(VENT, 'LFEQ', 'LFRV', VENT.obsMs + 30 * 60e3), true);
    assert.equal(V.ventUtilisable(VENT, 'LFEQ', 'LFRV', VENT.obsMs + 30 * 60e3 + 1), false);
    assert.equal(V.ventUtilisable(VENT, 'LFEQ', 'LFRV', VENT.obsMs - 6 * 60e3), false);
});

test('assemblage de la mesure : réponse incomplète écartée, rafale égale au vent non affichée', () => {
    const st = { id: QUIBERON, nom: 'Q', km: 0.3, dAltM: -3 };
    const r = { obs: '2026-12-22T10:06:00.000Z', dir: 300, kt: 10, gustKt: 17 };
    assert.equal(V.assemblerVent('lfeq', st, r).icao, 'LFEQ');
    assert.equal(V.assemblerVent('LFEQ', st, { ...r, gustKt: 10 }).gustKt, null);
    assert.equal(V.assemblerVent('LFEQ', st, { ...r, kt: null }), null);
    assert.equal(V.assemblerVent('LFEQ', st, { error: 'x' }), null);
    assert.equal(V.assemblerVent('LFEQ', undefined, r), null);
});

test('vent écrit comme un METAR pour le calcul du traversier', () => {
    assert.equal(V.ventEnMetar(VENT), '30010G17KT');
    assert.equal(V.ventEnMetar({ dir: 0, kt: 5, gustKt: null }), '36005KT');
    assert.equal(V.ventEnMetar({ dir: null, kt: 5, gustKt: null }), 'VRB05KT');
    assert.equal(V.ventEnMetar({ dir: null, kt: 0, gustKt: null }), '00000KT');
});

test('libellés : au terrain, à x km, aux environs', () => {
    const fr = I18N.fr, en = I18N.en;
    assert.equal(V.titreVent({ km: 0.3, dAltM: 0 }, fr, 'fr'), 'Vent mesuré sur le terrain (station à 0,3 km)');
    assert.equal(V.titreVent({ km: 0.3, dAltM: 0 }, en, 'en'), 'Wind measured at the airfield (station 0.3 km away)');
    assert.equal(V.titreVent({ km: 3.4, dAltM: 0 }, fr, 'fr'), 'Vent mesuré à 3,4 km');
    assert.equal(V.titreVent({ km: 3.4, dAltM: 150 }, fr, 'fr'), 'Vent aux environs, à 3,4 km');
    assert.equal(V.titreVent({ km: 7.1, dAltM: 0 }, en, 'en'), 'Wind in the area, 7.1 km away');
    assert.equal(V.valeurVent(VENT, fr), '300° · 10 kt, rafales 17 kt');
    assert.equal(V.valeurVent({ dir: null, kt: 0, gustKt: null }, fr), 'calme');
    assert.equal(V.heureUtc(VENT.obsMs), '10:06 Z');
    const html = htmlVent({ ...VENT, nom: '<b>X' }, 'fr', T);
    assert.match(html, /10:06 Z, il y a 6 min · Météo-France/);
    assert.ok(!html.includes('<b>X'));
});

test('R161 : la mesure ajoute au plus une PRUDENCE', () => {
    const pistes = ['11 (110°)/29 (290°)'];
    const raison = (v) => measuredWindReason({ ...VENT, ...v }, pistes, 0, null, DEFAULT_THRESHOLDS, true);
    assert.equal(raison({}), null);
    const fort = raison({ dir: 200, kt: 30, gustKt: 45 });
    assert.equal(fort.level, 'caution');
    assert.match(fort.text, /0,3 km.*traversier 45 kt sur (11|29), rafales 45 kt, vent moyen 30 kt/);
    assert.match(raison({ dir: 290, kt: 10, gustKt: 22 }).text, /: rafales 22 kt —/);
    assert.match(measuredWindReason({ ...VENT, kt: 16 }, null, 0, null, DEFAULT_THRESHOLDS, false).text, /mean wind 16 kt/);
});

test('R161 : verdict jamais amélioré ni rendu NO-GO par la mesure', () => {
    const avant = { ...state };
    const documentAvant = globalThis.document;
    globalThis.document = { documentElement: { classList: { contains: () => false } }, getElementById: () => null };
    const groupe = (val) => [{ start: 0, end: 24, val }];
    try {
        memoSet('LFEQ', { name: 'Quiberon', lat: 47.4822, lon: -3.1 });
        const juger = (visi, vent) => {
            Object.assign(state, {
                lang: 'fr', requestedIcao: 'LFEQ', warningMessage: 'LFRV', manualTargetHour: null, _ventMesure: vent, _sigmets: null,
                lastParsed: { isMetar: true, code: 'LFRV', base: { visi: groupe(visi), nuage: groupe('FEW030'), vent: groupe('31005KT'), temp: [], qnh: [] }, tempo: [] },
            });
            return evaluateGoNoGo();
        };
        const obsMs = Date.now() - 60e3;
        const rang = { GO: 0, CAUTION: 1, 'NO-GO': 2 };
        const calme = { ...VENT, obsMs, kt: 2, gustKt: null }, tempete = { ...VENT, obsMs, kt: 40, gustKt: 60 };
        for (const visi of ['9999', '0800']) {
            const sans = juger(visi, null).verdict;
            assert.equal(juger(visi, calme).verdict, sans);
            const avec = juger(visi, tempete);
            assert.equal(rang[avec.verdict], Math.max(rang[sans], 1));
            assert.ok(avec.reasons.some(r => /^Vent mesuré/.test(r.text) && r.level === 'caution'));
        }
    } finally {
        Object.assign(state, avant);
        if (documentAvant === undefined) delete globalThis.document; else globalThis.document = documentAvant;
    }
});

test('liste des stations : règles de distance et d’altitude', () => {
    const st = (km, altM) => ({ id: String(km), nom: 'S', lat: 47 + km / 111.195, lon: 0, altM });
    const terrain = { lat: 47, lon: 0, elevFt: 328 };
    assert.equal(S.stationDuTerrain(terrain, [st(8, 120), st(3, 400)]).id, '3');
    assert.equal(S.stationDuTerrain(terrain, [st(6, 250), st(8, 120)]).id, '8');
    assert.equal(S.stationDuTerrain(terrain, [st(11, 100)]), null);
    assert.equal(S.stationDuTerrain({ ...terrain, elevFt: null }, [st(8, 120)]), null);
    assert.equal(S.stationDuTerrain({ ...terrain, elevFt: null }, [st(3, 120)]).dAltM, null);
    assert.ok(Math.abs(S.distanceKm(47, 0, 48, 0) - 111.2) < 0.1);
});

test('liste des stations : seules celles qui mesurent le vent récemment', () => {
    const csv = 'NUM_POSTE;NOM_USUEL;LAT;LON;ALTI;AAAAMMJJ;FFM\r\n1014002;A;46;5;300;20261220;2.1\r\n01014003;B;46;5;300;20261220;\r\n01014004;C;46;5;300;20261101;3\r\n';
    assert.deepEqual(S.stationsAvecVent(S.lireCsv(csv, ';'), '20261212').map(s => s.id), ['01014002']);
    assert.deepEqual([...S.stationsSixMinutes([{ id: '1014002', is_minutely: 'true' }, { id: '2', is_minutely: 'false' }])], ['01014002']);
});

test('data/stations-vent.json et la liste du relais vont ensemble', () => {
    const { terrains, count } = JSON.parse(readFileSync(new URL('../data/stations-vent.json', import.meta.url), 'utf8'));
    const liste = Object.values(terrains);
    assert.equal(liste.length, count);
    assert.ok(count > 200);
    assert.deepEqual([...new Set(liste.map(s => s.id))].sort(), [...STATIONS_VENT]);
    for (const s of liste) {
        assert.match(s.id, /^\d{8}$/);
        assert.ok(s.km <= 5 || (s.km <= 10 && s.dAltM != null && Math.abs(s.dAltM) <= 100), s.nom);
    }
});
