/* ================================================================
 * TESTS UNITAIRES — Réserve carburant de NUIT automatique (B1)
 * Exécution : node --test test/flight-night-reserve.test.mjs
 *
 * Avant le correctif (audit 23/10, fiche B1 — BLOQUANT) : la nuit du
 * planificateur était une case à cocher manuelle (décochée par défaut) et
 * le devis de vol LOCAL n'avait même pas de case — tout vol finissant
 * après le crépuscule civil était calculé « jour » : réserve finale
 * 30 min au lieu de 45 (−33 %), marge de franchissement 1000 ft au lieu
 * de 1500 (arrêté 24/07/1991 §5.6.3/§5.6.4 nuit, NCO.OP.125).
 *
 * Le correctif : localFlightIsNight (départ ou fin estimée en nuit aéro
 * au terrain) + flightIsNight (engine.js, départ OU arrivée) alimentent
 * computeLocalFuelDevis(…, isNight) et le deux-passes du plan navigation
 * (ce test verrouille les parties pures ; le deux-passes UI est couvert
 * par les mêmes primitives).
 *
 * SunCalc est STUBBÉ (même motif que flight-window.test.mjs) : dates
 * fixes au solstice d'été, zéro dépendance à l'astronomie ni au réseau.
 * ================================================================ */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const doc = new EventTarget();
doc.getElementById = () => null;
globalThis.document = doc;
globalThis.window = new EventTarget();
const _ls = new Map();
globalThis.localStorage = {
    getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
    setItem: (k, v) => _ls.set(k, String(v)),
    removeItem: (k) => _ls.delete(k),
};

// Absorption des timers pendant l'import dynamique (motif fiche 19).
const _realSetTimeout = globalThis.setTimeout;
const _realSetInterval = globalThis.setInterval;
let fp, engine;
globalThis.setTimeout = () => 0;
globalThis.setInterval = () => 0;
try {
    fp = await import('../js/flight-planner.js');
    engine = await import('../js/engine.js');
} finally {
    globalThis.setTimeout = _realSetTimeout;
    globalThis.setInterval = _realSetInterval;
}

// Solstice d'été à 47°N (mêmes valeurs que flight-window.test.mjs) :
// aube civile 03:14Z, fin de crépuscule civil 22:16Z.
const T = (h, m) => new Date(Date.UTC(2026, 5, 21, h, m, 0));
const TIMES = { dawn: T(3, 14), sunrise: T(4, 0), sunset: T(21, 30), dusk: T(22, 16) };
globalThis.SunCalc = { getTimes: () => ({ ...TIMES }) };

// La base mondiale des terrains ne se charge pas sous Node : le memo fournit
// les coordonnées de LFRV à localFlightIsNight (même voie que l'app embarquée).
const { memoSet } = await import('../js/core.js');
memoSet('LFRV', { icao: 'LFRV', lat: 47.72, lon: -2.75 });

describe('B1 — réserves réglementaires jour/nuit (ancres)', () => {
    test('localReserveMin : 30 jour / 45 nuit / 15 ULM jour / 45 ULM nuit', () => {
        assert.equal(fp.localReserveMin({}, false), 30);
        assert.equal(fp.localReserveMin({}, true), 45);
        assert.equal(fp.localReserveMin({ isULM: true }, false), 15);
        assert.equal(fp.localReserveMin({ isULM: true }, true), 45);
        assert.equal(fp.regulatoryReserveMin({ isNight: true }), 45);
    });
});

describe('B1 — computeLocalFuelDevis(tripMin, ac, isNight)', () => {
    const ac = { fuelBurnLph: 25, unusableFuelL: 6 };
    test('jour (et rétrocompatibilité sans 3ᵉ argument) : réserve 30 min', () => {
        const d = fp.computeLocalFuelDevis(60, ac, false);
        assert.equal(d.reserveBaseMin, 30);
        assert.equal(d.reserveL, 12.5);
        assert.equal(d.totalL, 47.7);   // 25 + 4.2 + 12.5 + 6
        const d2 = fp.computeLocalFuelDevis(60, ac);
        assert.equal(d2.reserveBaseMin, 30);
    });
    test('nuit : réserve finale 45 min — l\'écart B1 comblé (+6,3 L ici)', () => {
        const n = fp.computeLocalFuelDevis(60, ac, true);
        assert.equal(n.reserveBaseMin, 45);
        assert.equal(n.reserveMin, 45);
        assert.equal(n.reserveL, 18.8); // 45/60 × 25
        assert.equal(n.totalL, 54.0);   // 25 + 4.2 + 18.8 + 6
        assert.ok(n.totalL > fp.computeLocalFuelDevis(60, ac, false).totalL);
    });
});

describe('B1 — localFlightIsNight(icao, tripMin, nowMs)', () => {
    test('vol de jour entier → false', () => {
        assert.equal(fp.localFlightIsNight('LFRV', 60, T(12, 0)), false);
    });
    test('décollage 21:30Z + 60 min : l\'arrivée 22:30 dépasse le crépuscule 22:16 → true', () => {
        assert.equal(fp.localFlightIsNight('LFRV', 60, T(21, 30)), true);
    });
    test('départ de nuit (23:00Z) → true ; avant l\'aube (02:00Z) → true', () => {
        assert.equal(fp.localFlightIsNight('LFRV', 30, T(23, 0)), true);
        assert.equal(fp.localFlightIsNight('LFRV', 30, T(2, 0)), true);
    });
    test('terrain inconnu → false (devis jour, bannière crépuscules garde-fou)', () => {
        assert.equal(fp.localFlightIsNight('ZZZZ', 60, T(21, 30)), false);
    });
});

describe('B1 — engine.flightIsNight(dep, dest, depMs, durMin)', () => {
    const dep = { lat: 47.2, lon: -1.6 };
    const dest = { lat: 48.7, lon: 2.4 };
    test('départ et arrivée de jour → false', () => {
        assert.equal(engine.flightIsNight(dep, dest, T(12, 0), 60), false);
    });
    test('arrivée estimée après le crépuscule → true (le cas B1 : 21:00 + 90 min = 22:30)', () => {
        assert.equal(engine.flightIsNight(dep, dest, T(21, 0), 90), true);
    });
    test('départ de nuit → true même si l\'arrivée est de jour (aube)', () => {
        assert.equal(engine.flightIsNight(dep, dest, T(2, 30), 120), true);
    });
    test('SunCalc indisponible → null (la saisie manuelle reprend la main)', () => {
        const had = globalThis.SunCalc;
        delete globalThis.SunCalc;
        assert.equal(engine.flightIsNight(dep, dest, T(21, 0), 90), null);
        globalThis.SunCalc = had;
    });
    test('ancre isAeroNight sur les mêmes bornes stubbées', () => {
        assert.equal(engine.isAeroNight(47.2, -1.6, T(12, 0)), false);
        assert.equal(engine.isAeroNight(47.2, -1.6, T(23, 0)), true);
    });
});
