import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { contenuProches } from '../scripts/precache-list.mjs';
import { DONNEES_COMPRESSEES } from '../js/json-compresse.js';

const COMPLET = JSON.parse(fs.readFileSync(new URL('../data/airports.json', import.meta.url), 'utf8'));
const PROCHES = fs.readFileSync(new URL('../data/airports-proches.json', import.meta.url), 'utf8').replace(/\r/g, '');
let n = 0;
const neuf = () => import(`../js/terrains.js?essai=${++n}`);

async function avecReseau({ proches = true, complet = true }, fn) {
    const appels = [];
    const avant = globalThis.fetch, warn = console.warn;
    console.warn = () => {};
    globalThis.fetch = async (url) => {
        const u = String(url);
        const estProches = u.includes('airports-proches');
        if (!u.includes('.gz')) appels.push(estProches ? 'proches' : 'complet');
        if (u.includes('.gz') || !(estProches ? proches : complet)) return { ok: false, status: 503 };
        return { ok: true, json: async () => (estProches ? JSON.parse(PROCHES) : structuredClone(COMPLET)) };
    };
    try { await fn(appels); } finally { globalThis.fetch = avant; console.warn = warn; }
}

test('data/airports-proches.json suit data/airports.json (sinon `npm run precache`)', () => {
    assert.equal(PROCHES, contenuProches());
    assert.ok(DONNEES_COMPRESSEES.includes('data/airports-proches.json'));
});

test('tous les terrains LF de métropole sont dans le premier fichier', () => {
    const codes = new Set(JSON.parse(PROCHES).map(a => a.icao));
    const absents = COMPLET.filter(a => /^LF/.test(a.icao) && a.lon > -10 && !codes.has(a.icao));
    assert.deepEqual(absents, []);
});

test('départ en France : seul le petit fichier est attendu', () => avecReseau({}, async (appels) => {
    const t = await neuf();
    assert.equal(await t.chargerBaseTerrains(['LFRV', null, 'LFBD']), true);
    assert.deepEqual(appels, ['proches']);
    assert.equal(t.basePartielle(), true);
    assert.equal(t.getAirportByICAO('KJFK'), null);
    assert.equal(t.baseCouvre(['KJFK']), false);
}));

test('terrain lointain : la base complète est attendue avant de conclure', () => avecReseau({}, async () => {
    const t = await neuf();
    await t.chargerBaseTerrains(['LFRV']);
    assert.equal(await t.assurerBase(['LFRV', 'KJFK']), true);
    assert.ok(t.getAirportByICAO('KJFK'));
    assert.equal(t.basePartielle(), false);
    assert.equal(t.tousLesTerrains().length, COMPLET.length);
}));

test('démarrage sur un terrain lointain, ou sans liste de points : base complète d\'emblée', () => avecReseau({}, async (appels) => {
    const a = await neuf();
    await a.chargerBaseTerrains(['KJFK']);
    assert.ok(a.getAirportByICAO('KJFK'));
    appels.length = 0;
    const b = await neuf();
    await b.chargerBaseTerrains();
    assert.deepEqual(appels, ['complet']);
}));

test('bord de la zone : un point à moins de 3° de la limite n\'est pas couvert', () => avecReseau({}, async () => {
    const t = await neuf();
    await t.chargerBaseTerrains(['LFRV']);
    assert.equal(t.baseCouvrePoint(47, 2), true);
    assert.equal(t.baseCouvrePoint(38.5, 2), false);
    assert.equal(t.baseCouvrePoint(undefined, 2), false);
    assert.equal(t.baseCouvreZone(47, 1, 49, 3), true);
    assert.equal(t.baseCouvreZone(47, 12, 49, 16), false);
    assert.equal(t.baseCouvre([{ lat: 47, lon: 2 }, { lat: 60, lon: 2 }]), false);
}));

test('passage à la base complète : points libres et oublis gardés, la base l\'emporte pour les terrains publiés', () => avecReseau({}, async () => {
    const t = await neuf();
    await t.chargerBaseTerrains(['LFRV']);
    t.enrichAirport('LFRV', { name: 'AUTRE NOM' });
    t.enrichAirport('GMMX', { name: 'AUTRE NOM' });
    t.enrichAirport('ZZZ9', { lat: 47, lon: 2, name: 'Hors base' });
    t.enrichAirport('KJFK', { lat: 47, lon: 2, name: 'Repère', freeWp: true });
    t.enrichAirport('OUBLI', { lat: 47, lon: 2, freeWp: true });
    t.forgetAirport('OUBLI');
    await t.chargerBaseComplete();
    const nom = (c) => COMPLET.find(a => a.icao === c).name;
    assert.equal(t.getAirportByICAO('LFRV').name, nom('LFRV'));
    assert.equal(t.getAirportByICAO('GMMX').name, nom('GMMX'));
    assert.equal(t.getAirportByICAO('ZZZ9').name, 'Hors base');
    assert.ok(t.getAirportByICAO('LFRV').runways.length);
    assert.equal(t.getAirportByICAO('KJFK').name, 'Repère');
    assert.equal(t.getAirportByICAO('KJFK').runways, undefined);
    assert.equal(t.getAirportByICAO('OUBLI'), null);
}));

test('petit fichier absent : la base complète prend le relais', () => avecReseau({ proches: false }, async () => {
    const t = await neuf();
    assert.equal(await t.chargerBaseTerrains(['LFRV']), true);
    assert.equal(t.basePartielle(), false);
}));

test('base complète en échec : les terrains proches restent utilisables, un nouvel essai est possible', () => avecReseau({ complet: false }, async (appels) => {
    const t = await neuf();
    await t.chargerBaseTerrains(['LFRV']);
    assert.equal(await t.chargerBaseComplete(), false);
    assert.ok(t.getAirportByICAO('LFRV'));
    assert.equal(t.basePartielle(), true);
    await t.chargerBaseComplete();
    assert.equal(appels.filter(x => x === 'complet').length, 2);
}));

test('aucun réseau : échec signalé', () => avecReseau({ proches: false, complet: false }, async () => {
    const t = await neuf();
    assert.equal(await t.chargerBaseTerrains(['LFRV']), false);
}));
