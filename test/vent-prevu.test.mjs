import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accelererHorloge } from './aide-horloge.mjs';

accelererHorloge();

const P = await import('../js/vent-prevu.js');
const { htmlVentPrevu } = await import('../js/vent-prevu-ui.js');
const { forecastWindReason, evaluateGoNoGo } = await import('../js/go-nogo.js');
const { DEFAULT_THRESHOLDS } = await import('../js/weather.js');
const { state, memoSet } = await import('../js/core.js');

const T = Date.parse('2026-12-22T11:20:00Z');
const MIN = 60e3;
const point = (min, v = {}) => ({ ms: T + min * MIN, dir: 290, kt: 8, gustKt: null, ...v });

test('demande : 6 h en UTC depuis l’heure ronde, en nœuds, adresse stable dans l’heure', () => {
    const url = P.urlVentPrevu(47.48222, -3.1, T);
    assert.match(url, /latitude=47\.482&longitude=-3\.100&/);
    assert.match(url, /wind_speed_unit=kn&timezone=UTC&start_minutely_15=2026-12-22T11:00&end_minutely_15=2026-12-22T18:00$/);
    assert.equal(P.urlVentPrevu(47.48222, -3.1, T + 30 * MIN), url);
    assert.equal(P.dansDomaineArome(47.5, -3), true);
    assert.equal(P.dansDomaineArome(28.4, -16.5), false);
    for (const [lat, lon] of [[37.5, 0], [55.4, 0], [47, -12], [47, 16]]) assert.equal(P.dansDomaineArome(lat, lon), true, `${lat} ${lon}`);
    for (const [lat, lon] of [[37.4, 0], [55.5, 0], [47, -12.1], [47, 16.1]]) assert.equal(P.dansDomaineArome(lat, lon), false, `${lat} ${lon}`);
    assert.equal(P.dansDomaineArome(null, null), false);
});

test('réponse : vent absent écarté, heure lue en UTC, unité vérifiée', () => {
    const d = {
        minutely_15_units: { wind_speed_10m: 'kn' },
        minutely_15: { time: ['2026-12-22T11:00', '2026-12-22T11:15', '2026-12-22T11:30'], wind_speed_10m: [16.3, 0.2, null], wind_direction_10m: [322, 100, 1], wind_gusts_10m: [25.1, 0.3, 30] },
    };
    assert.deepEqual(P.assemblerPrevision('lfeq', d), { icao: 'LFEQ', points: [
        { ms: Date.parse('2026-12-22T11:00:00Z'), dir: 322, kt: 16, gustKt: 25 },
        { ms: Date.parse('2026-12-22T11:15:00Z'), dir: null, kt: 0, gustKt: null },
    ] });
    assert.equal(P.assemblerPrevision('LFEQ', { ...d, minutely_15_units: { wind_speed_10m: 'km/h' } }), null);
    assert.equal(P.assemblerPrevision('LFEQ', null), null);
});

test('[R162] : points passés, au-delà de 6 h, ou terrain avec son propre METAR écartés', () => {
    const prev = { icao: 'LFEQ', points: [point(-20), point(-5), point(10), point(360), point(361)] };
    assert.deepEqual(P.pointsAVenir(prev, 'LFEQ', 'LFRV', T).map(p => (p.ms - T) / MIN), [-5, 10, 360]);
    assert.deepEqual(P.pointsAVenir(prev, 'LFEQ', 'LFEQ', T), []);
    assert.deepEqual(P.pointsAVenir(prev, 'LFED', 'LFRV', T), []);
    assert.deepEqual(P.pointsAVenir(null, 'LFEQ', 'LFRV', T), []);
});

test('affichage : maximum de chaque heure, six heures au plus', () => {
    const h = P.parHeure([point(-5, { kt: 9, gustKt: 15 }), point(10, { dir: 320, kt: 12 }), point(25, { kt: 10, gustKt: 21 }), point(35, { kt: 7, gustKt: 14 }), point(40)]);
    assert.deepEqual(h, [
        { ms: Date.parse('2026-12-22T11:00:00Z'), dir: 320, kt: 12, gustKt: 21 },
        { ms: Date.parse('2026-12-22T12:00:00Z'), dir: 290, kt: 8, gustKt: null },
    ]);
    assert.equal(P.parHeure([0, 60, 120, 180, 240, 300, 360].map(m => point(m))).length, 6);
    const html = htmlVentPrevu([point(-5, { kt: 12, gustKt: 21 }), point(40, { dir: 0.2 }), point(100, { dir: null, kt: 0 })], 'fr');
    assert.match(html, /11:00 Z<\/span><span class="vent-prevu-valeur">290° · 12 kt<\/span><span class="vent-prevu-rafale">raf\. 21 kt/);
    assert.match(html, /360° · 8 kt/);
    assert.match(html, />calme</);
    assert.match(html, /prévision et non observation/);
    assert.match(htmlVentPrevu([point(0)], 'en'), /not an observation/);
});

test('R162 : raison PRUDENCE avec la période et le plus fort', () => {
    const pistes = ['11 (110°)/29 (290°)'];
    const raison = (pts, fr = true) => forecastWindReason(pts, pistes, 0, null, DEFAULT_THRESHOLDS, fr);
    assert.equal(raison([point(0)]), null);
    assert.equal(raison([]), null);
    const r = raison([point(10), point(25, { gustKt: 24 }), point(40, { dir: 200, kt: 18, gustKt: 27 }), point(55)]);
    assert.equal(r.level, 'caution');
    assert.match(r.text, /^Vent prévu entre 11:45 Z et 12:00 Z, au plus fort : traversier 27 kt sur (11|29), rafales 27 kt, vent moyen 18 kt/);
    assert.match(raison([point(10, { gustKt: 24 })], false).text, /^Forecast wind around 11:30 Z, at its strongest: gusts 24 kt/);
});

test('R162 : verdict jamais amélioré ni rendu NO-GO par la prévision', () => {
    const avant = { ...state };
    const documentAvant = globalThis.document;
    globalThis.document = { documentElement: { classList: { contains: () => false } }, getElementById: () => null };
    const groupe = (val) => [{ start: 0, end: 24, val }];
    try {
        memoSet('LFEQ', { name: 'Quiberon', lat: 47.4822, lon: -3.1 });
        const juger = (visi, vent) => {
            Object.assign(state, {
                lang: 'fr', requestedIcao: 'LFEQ', warningMessage: 'LFRV', manualTargetHour: null, _ventMesure: null, _sigmets: null,
                _ventPrevu: vent && { icao: 'LFEQ', points: [{ ms: Date.now() + 5 * MIN, dir: 200, ...vent }] },
                lastParsed: { isMetar: true, code: 'LFRV', base: { visi: groupe(visi), nuage: groupe('FEW030'), vent: groupe('31005KT'), temp: [], qnh: [] }, tempo: [] },
            });
            return evaluateGoNoGo();
        };
        const rang = { GO: 0, CAUTION: 1, 'NO-GO': 2 };
        for (const visi of ['9999', '0800']) {
            const sans = juger(visi, null).verdict;
            assert.equal(juger(visi, { kt: 2, gustKt: null }).verdict, sans);
            const avec = juger(visi, { kt: 40, gustKt: 60 });
            assert.equal(rang[avec.verdict], Math.max(rang[sans], 1));
            assert.ok(avec.reasons.some(r => /^Vent prévu/.test(r.text) && r.level === 'caution'));
        }
    } finally {
        Object.assign(state, avant);
        if (documentAvant === undefined) delete globalThis.document; else globalThis.document = documentAvant;
    }
});

test('page : le vent prévu est entre la ligne Givrage et le message METAR, et suit l’affichage du briefing', async () => {
    const { readFileSync } = await import('node:fs');
    const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.match(lire('index.html'), /id="widget-icing"[^>]*><\/div>\s*<\/div>\s*<section id="vent-prevu"[^>]*hidden><\/section>\s*<div class="editor-container">/);
    assert.match(lire('css/style.css'), /\.metar-dashboard:not\(\.visible\) ~ #vent-prevu \{ display: none; \}/);
});
