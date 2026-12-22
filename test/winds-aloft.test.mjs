import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { accelererHorloge } from './aide-horloge.mjs';
// Relances et espacement des requêtes : attentes écoulées en temps virtuel.
accelererHorloge();
import { getWindAtAltitude, weightedMeanWind, fetchWindsAloftMulti, fetchWindsAloft, niveauxAutour, parModele, pointsACharger, _clearCache } from '../js/winds-aloft.js';

const W = (altFt, speedKt, dir) => ({ altFt, speedKt, dir });
const WINDS = [W(363, 8, 180), W(1775, 14, 190), W(4786, 24, 210)];

test('Audit 07/11, C-11 : interpolation vectorielle (u, v) entre surfaces AMSL', () => {
    const t = (3000 - 1775) / (4786 - 1775);
    const comp = (d, s) => [-Math.sin(d * Math.PI / 180) * s, -Math.cos(d * Math.PI / 180) * s];
    const [ua, va] = comp(190, 14), [ub, vb] = comp(210, 24);
    const u = ua + (ub - ua) * t, v = va + (vb - va) * t;
    const at = getWindAtAltitude(WINDS, 3000);
    assert.equal(at.speedKt, Math.round(Math.hypot(u, v)));
    assert.equal(at.dir, (Math.round(Math.atan2(-u, -v) * 180 / Math.PI) + 360) % 360);
    assert.equal(at.dir, 201);
    const w = WINDS.map(x => ({ ...x }));
    w.groundElevFt = 1500;
    assert.deepEqual(getWindAtAltitude(w, 3000), at);
});

test('getWindAtAltitude : bornes (sous la 1re surface, au-dessus de la dernière)', () => {
    assert.deepEqual(getWindAtAltitude(WINDS, 100), { speedKt: 8, dir: 180 });
    assert.deepEqual(getWindAtAltitude(WINDS, 20000), { speedKt: 24, dir: 210 });
});

test('getWindAtAltitude : interpolation circulaire 350°→010° passe par 000°', () => {
    const w = [W(363, 10, 350), W(1775, 10, 10)];
    const mid = getWindAtAltitude(w, (363 + 1775) / 2);
    assert.equal(mid.dir, 0);
});

test('getWindAtAltitude : entrées invalides', () => {
    assert.equal(getWindAtAltitude([], 3000), null);
    assert.equal(getWindAtAltitude(null, 3000), null);
});

describe('weightedMeanWind — moyenne vectorielle pondérée (fiche 20)', () => {
    test('vent unique : identité', () => {
        assert.deepEqual(
            weightedMeanWind([{ wind: { speedKt: 12, dir: 270 }, weight: 40 }]),
            { speedKt: 12, dir: 270 });
    });

    test('vents opposés égaux : vitesse nulle (pas de vent de travers fantôme)', () => {
        const w = weightedMeanWind([
            { wind: { speedKt: 10, dir: 270 }, weight: 50 },
            { wind: { speedKt: 10, dir: 90 }, weight: 50 },
        ]);
        assert.equal(w.speedKt, 0);
    });

    test('diagonale : ouest + nord = de nord-ouest', () => {
        const w = weightedMeanWind([
            { wind: { speedKt: 10, dir: 270 }, weight: 1 },
            { wind: { speedKt: 10, dir: 360 }, weight: 1 },
        ]);
        assert.equal(w.speedKt, 7);
        assert.equal(w.dir, 315);
    });

    test('pondération par la distance : 3/4 contre 1/4 de face', () => {
        const w = weightedMeanWind([
            { wind: { speedKt: 20, dir: 270 }, weight: 3 },
            { wind: { speedKt: 20, dir: 90 }, weight: 1 },
        ]);
        assert.equal(w.speedKt, 10);
        assert.equal(w.dir, 270);
    });

    test('tronçons sans vent ignorés ; aucun valable → null', () => {
        assert.equal(weightedMeanWind([{ wind: null, weight: 40 }, { wind: null, weight: 10 }]), null);
        assert.equal(weightedMeanWind([]), null);
        assert.deepEqual(
            weightedMeanWind([{ wind: null, weight: 99 }, { wind: { speedKt: 8, dir: 45 }, weight: 1 }]),
            { speedKt: 8, dir: 45 });
    });
});

describe('fetchWindsAloftMulti — isobare/horaire (B1+M1, audit 27/09)', () => {
    const LOC = (s10, s11, s12, dir, underground1000 = false) => ({
        hourly: {
            time: ['2026-09-27T10:00', '2026-09-27T11:00', '2026-09-27T12:00'],
            windspeed_1000hPa: [underground1000 ? null : s10, underground1000 ? null : s11, underground1000 ? null : s12],
            winddirection_1000hPa: [dir, dir, dir],
            windspeed_950hPa: [s10, s11, s12],
            winddirection_950hPa: [dir, dir, dir],
            windspeed_700hPa: [s10 * 2, s11 * 2, s12 * 2],
            winddirection_700hPa: [dir, dir, dir],
        },
    });
    const T1030 = Date.UTC(2026, 8, 27, 10, 30);
    const T1130 = Date.UTC(2026, 8, 27, 11, 30);

    test('niveaux : deux au-dessous et deux au-dessus de l’altitude, sans sortir de la liste', () => {
        assert.deepEqual(niveauxAutour(2000), [1000, 950, 925, 900]);
        assert.deepEqual(niveauxAutour(500), [1000, 950, 925, 900]);
        assert.deepEqual(niveauxAutour(9500), [900, 850, 800, 700]);
        assert.deepEqual(niveauxAutour(15000), [900, 850, 800, 700]);
        assert.deepEqual(niveauxAutour(100), [1000, 950, 925, 900]);
    });

    test('carte du vent : quatre niveaux et deux heures, gardés à part du vent complet de la nav', async () => {
        _clearCache();
        const calls = [], orig = globalThis.fetch, P = [{ lat: 44.8, lon: 1.2 }], maintenant = Date.now();
        const heure = new Date(Math.floor(maintenant / 3600e3) * 3600e3).toISOString().slice(0, 13) + ':00';
        globalThis.fetch = async (url) => {
            calls.push(new URL(String(url)).searchParams);
            return { ok: true, status: 200, json: async () => ({ hourly: { time: [heure], windspeed_950hPa: [37.04], winddirection_950hPa: [250] } }) };
        };
        try {
            assert.equal(pointsACharger(P, 2000).length, 1);
            assert.equal((await fetchWindsAloftMulti(P, maintenant, { altFt: 2000 }))[0][0].speedKt, 20);
            assert.deepEqual(calls[0].get('hourly').match(/windspeed_\d+/g), ['windspeed_1000', 'windspeed_950', 'windspeed_925', 'windspeed_900']);
            assert.equal(calls[0].get('start_hour'), heure);
            assert.equal(Date.parse(calls[0].get('end_hour') + 'Z') - Date.parse(heure + 'Z'), 3600e3);
            assert.equal(calls[0].get('forecast_days'), null);
            assert.equal(pointsACharger(P, 2000).length, 0);
            assert.equal(pointsACharger(P, 9500).length, 1);
            await fetchWindsAloftMulti(P, maintenant);
            assert.equal(calls.length, 2, 'le vent complet ne réutilise pas les quatre niveaux');
            assert.equal(calls[1].get('forecast_days'), '2');
            assert.equal(calls[1].get('hourly').match(/windspeed_/g).length, 7);
        } finally { globalThis.fetch = orig; }
    });

    test('AROME dans sa zone, modèle habituel ailleurs : chaque point garde son vent', async () => {
        const VANNES = { lat: 47.72, lon: -2.72 }, REUNION = { lat: -20.89, lon: 55.51 }, NICE = { lat: 43.66, lon: 7.21 };
        assert.deepEqual(parModele([VANNES, REUNION, NICE]), [
            { modele: 'meteofrance_seamless', points: [VANNES, NICE] },
            { modele: null, points: [REUNION] },
        ]);
        assert.equal(parModele([VANNES]).length, 1);
        assert.equal(parModele([REUNION]).length, 1);
        _clearCache();
        const calls = [], orig = globalThis.fetch;
        globalThis.fetch = async (url) => {
            const q = new URL(String(url)).searchParams;
            calls.push(q);
            const arome = q.get('models') === 'meteofrance_seamless';
            if (!arome) return { ok: true, status: 200, json: async () => LOC(0, 92.6, 0, 100) };
            return { ok: true, status: 200, json: async () => [LOC(0, 18.52, 0, 330), LOC(0, 37.04, 0, 60)] };
        };
        try {
            const vent = (await fetchWindsAloftMulti([VANNES, REUNION, NICE], T1130)).map(w => w.find(x => x.altFt === 1775));
            assert.deepEqual(vent.map(w => [w.dir, w.speedKt]), [[330, 10], [100, 50], [60, 20]]);
            assert.deepEqual(calls.map(q => [q.get('latitude'), q.get('longitude'), q.get('models')]), [['47.72,43.66', '-2.72,7.21', 'meteofrance_seamless'], ['-20.89', '55.51', null]]);
            _clearCache();
            globalThis.fetch = async (url) => {
                if (String(url).includes('models=')) return { ok: true, status: 200, json: async () => LOC(0, 18.52, 0, 330) };
                throw new Error('panne');
            };
            const partiel = await fetchWindsAloftMulti([{ lat: 48.45, lon: -4.42 }, { lat: 16.27, lon: -61.52 }], T1130);
            assert.equal(partiel[0].find(x => x.altFt === 1775).speedKt, 10);
            assert.equal(partiel[1], null, 'une panne d’un côté ne prive pas l’autre de vent');
            _clearCache();
            globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => [{ hourly: { time: [] } }, LOC(0, 18.52, 0, 330)] });
            const troue = await fetchWindsAloftMulti([{ lat: 49.18, lon: -0.45 }, { lat: 50.56, lon: 3.09 }], T1130);
            assert.equal(troue[0], null);
            assert.equal(troue[1].find(x => x.altFt === 1775).speedKt, 10, 'un point sans données ne prive pas les autres de vent');
        } finally { globalThis.fetch = orig; }
    });

    test('une seule requête, URL isobare/horaire, réponse alignée, doublon, cache', async () => {
        _clearCache();
        const calls = [];
        const orig = globalThis.fetch;
        globalThis.fetch = async (url) => {
            calls.push(String(url));
            return { ok: true, status: 200, json: async () => [
                LOC(18.52, 37.04, 55.56, 270),
                LOC(0, 18.52, 37.04, 90),
            ] };
        };
        try {
            const A = { lat: 48.45, lon: -4.42 };
            const B = { lat: 48.85, lon: 2.35 };
            const out = await fetchWindsAloftMulti([A, B, A], T1130);

            assert.equal(calls.length, 1, 'une seule requête HTTP');
            assert.ok(calls[0].includes('hourly=windspeed_1000hPa'), 'variables isobariques (B1)');
            assert.ok(calls[0].includes('timezone=UTC'));
            assert.ok(!calls[0].includes('current='), 'plus de current= (null silencieux ≥1000 m)');
            assert.ok(calls[0].includes('latitude=48.45,48.85'), 'points regroupés en une URL multi-points');
            assert.equal(out.length, 3);
            const b950 = out[0].find(w => w.altFt === 1775);
            assert.equal(b950.speedKt, 20);
            assert.equal(b950.dir, 270);
            assert.strictEqual(out[0], out[2], 'le doublon partage le même objet décodé');
            await fetchWindsAloftMulti([A, B, A], T1130);
            assert.equal(calls.length, 1, 'cache session sans nouvelle requête');
        } finally {
            globalThis.fetch = orig;
        }
    });

    test('M1 : deux créneaux horaires, deux lectures différentes (une seule réponse)', async () => {
        _clearCache();
        const calls = [];
        const orig = globalThis.fetch;
        globalThis.fetch = async (url) => {
            calls.push(String(url));
            return { ok: true, status: 200, json: async () => LOC(18.52, 37.04, 55.56, 180) };
        };
        try {
            const P = { lat: 47.25, lon: -1.55 };
            const h1030 = await fetchWindsAloft(P.lat, P.lon, T1030);
            const h1130 = await fetchWindsAloft(P.lat, P.lon, T1130);
            assert.equal(calls.length, 1);
            assert.equal(h1030.find(w => w.altFt === 1775).speedKt, 10);
            assert.equal(h1130.find(w => w.altFt === 1775).speedKt, 20);
        } finally {
            globalThis.fetch = orig;
        }
    });

    test('surface isobare sous le sol (plateau) : null filtré, interpolation entre surfaces valides', async () => {
        _clearCache();
        const orig = globalThis.fetch;
        globalThis.fetch = async () =>
            ({ ok: true, status: 200, json: async () => LOC(18.52, 37.04, 55.56, 270, true) });
        try {
            const winds = await fetchWindsAloft(45.9, 7.0, T1130);
            assert.ok(Array.isArray(winds));
            assert.ok(!winds.some(w => w.altFt === 363), '1000 hPa sous le sol → absent');
            assert.equal(winds[0].altFt, 1775);
        } finally {
            globalThis.fetch = orig;
        }
    });

    test('réponse objet (un seul point) normalisée en tableau', async () => {
        _clearCache();
        const orig = globalThis.fetch;
        globalThis.fetch = async () =>
            ({ ok: true, status: 200, json: async () => LOC(18.52, 37.04, 55.56, 180) });
        try {
            const winds = await fetchWindsAloft(50.03, 3.21, T1130);
            assert.ok(Array.isArray(winds));
            assert.equal(winds.find(w => w.altFt === 1775).speedKt, 20);
        } finally {
            globalThis.fetch = orig;
        }
    });

    test('heure hors de la prévision : au-delà de 90 min de la plus proche, pas de vent (prévision périmée, arrivée hors fenêtre)', async () => {
        _clearCache();
        const orig = globalThis.fetch;
        globalThis.fetch = async () =>
            ({ ok: true, status: 200, json: async () => LOC(18.52, 37.04, 55.56, 180) });
        const min = 60000;
        const T10 = Date.UTC(2026, 8, 27, 10), T12 = Date.UTC(2026, 8, 27, 12);
        try {
            const P = { lat: 43.6, lon: 1.37 };
            // Cache vidé à chaque appel : il regroupe les heures demandées par tranche d'une heure.
            const vent = (t) => { _clearCache(); return fetchWindsAloft(P.lat, P.lon, t); };
            assert.equal((await vent(T12 + 90 * min)).find(w => w.altFt === 1775).speedKt, 30, '90 min après la dernière heure : encore accepté');
            assert.equal(await vent(T12 + 91 * min), null);
            assert.equal(await vent(T12 + 3 * 86400000), null, '3 jours plus tard : pas le vent de la dernière heure');
            assert.equal((await vent(T10 - 90 * min)).find(w => w.altFt === 1775).speedKt, 10, '90 min avant la première heure : encore accepté');
            assert.equal(await vent(T10 - 91 * min), null);
        } finally {
            globalThis.fetch = orig;
        }
    });

    test('échec réseau : null par point, sans exception levée', async () => {
        _clearCache();
        const orig = globalThis.fetch;
        globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
        try {
            const out = await fetchWindsAloftMulti([{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }], T1130);
            assert.deepEqual(out, [null, null]);
            assert.equal(await fetchWindsAloft(5, 6, T1130), null);
        } finally {
            globalThis.fetch = orig;
        }
    });
});

test('Audit 07/11, C-11 : vents opposés de même force → calme au milieu, pas un vent de travers fictif', () => {
    const mid = getWindAtAltitude([W(1000, 10, 90), W(3000, 10, 270)], 2000);
    assert.equal(mid.speedKt, 0);
});
