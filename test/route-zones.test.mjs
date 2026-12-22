import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeRouteAirspaces } from '../js/airspace-profile.js';
import {
    zoneKind, zoneAction, verticalRelation, buildRouteZoneList, legFractions, altitudeProfile, PLANCHER_PROCHE_FT,
    zonePPermanente, routeTraverseAnneau,
} from '../js/route-zones.js';

const SQ = (lonMin, lonMax, latMin = 47, latMax = 48) => ({
    type: 'Polygon',
    coordinates: [[[lonMin, latMin], [lonMax, latMin], [lonMax, latMax], [lonMin, latMax], [lonMin, latMin]]],
});
const ROUTE = Array.from({ length: 61 }, (_, i) => ({ frac: i / 60, lat: 47.5, lon: 3 * i / 60, elevFt: 0 }));
const zone = (name, lo, up, geometry, extra = {}) => ({
    _sia: true, name, lowerLimit: { value: lo, unit: 1 }, upperLimit: { value: up, unit: 1 },
    frequencies: [], geometry, ...extra,
});

test('zoneKind : types reconnus au nom', () => {
    assert.equal(zoneKind('CTR DEAUVILLE'), 'CTR');
    assert.equal(zoneKind('TMA PARIS 2'), 'TMA');
    assert.equal(zoneKind('SIV PARIS SUD'), 'SIV');
    assert.equal(zoneKind('R 205 /2'), 'R');
    assert.equal(zoneKind('LF-R35A TOUSSUS'), 'R');
    assert.equal(zoneKind('P 23'), 'P');
    assert.equal(zoneKind('D 227 C'), 'D');
    assert.equal(zoneKind('RMZ LA MOLE'), 'RMZ');
    assert.equal(zoneKind('TRANSIT VV AXE 1'), 'AUTRE');
});

test('SERA.6001 [R65] : zoneAction : selon type et classe', () => {
    assert.equal(zoneAction('CTR', 'D'), 'clairance', 'SERA.6001 : classe D, clairance ATC');
    assert.equal(zoneAction('CTR', null), 'clairance', 'CTR sans classe connue : clairance par prudence');
    assert.equal(zoneAction('TMA', 'A'), 'interdit');
    assert.equal(zoneAction('TMA', 'B'), 'clairance');
    assert.equal(zoneAction('TMA', 'E'), 'conseille');
    assert.equal(zoneAction('TMA', 'C'), 'clairance');
    assert.equal(zoneAction('SIV', null), 'conseille');
    assert.equal(zoneAction('P', null), 'interdit');
    assert.equal(zoneAction('R', null), 'activite');
    assert.equal(zoneAction('D', null), 'activite');
    assert.equal(zoneAction('TMZ', null), 'transpondeur');
    assert.equal(zoneAction('RMZ', null), 'contact');
    assert.equal(zoneAction('AUTRE', null), 'info');
});

test('verticalRelation : traverse, dessous, dessus', () => {
    const alt = { min: 1500, max: 1500 };
    assert.deepEqual(verticalRelation(0, 2500, alt), { rel: 'traverse', margeFt: null });
    assert.deepEqual(verticalRelation(1500, 2500, alt), { rel: 'traverse', margeFt: null }, 'plancher compris dans la zone');
    assert.deepEqual(verticalRelation(2500, 3500, alt), { rel: 'dessous', margeFt: 1000 });
    assert.deepEqual(verticalRelation(0, 900, alt), { rel: 'dessus', margeFt: 600 });
    assert.equal(verticalRelation(1500, 2500, null).rel, 'traverse', 'sans altitude : traverse');
});

test('computeRouteAirspaces : plancher et classe portés par segment', () => {
    const g = computeRouteAirspaces(ROUTE, [zone('TMA TEST 1', 1500, 4500, SQ(1, 2), { icaoClass: 'D' })], { cruiseAltFt: 2000 });
    assert.equal(g[0].segs[0].lo, 1500);
    assert.equal(g[0].segs[0].cls, 'D');
});

test('buildRouteZoneList : ordre du vol, consignes, zones passées comptées à part', () => {
    const items = [
        zone('CTR ARRIVEE', 0, 2500, SQ(2.6, 3.2), { icaoClass: 'D' }),
        zone('TMA HAUTE', 1500, 6500, SQ(0.5, 1.5), { icaoClass: 'D' }),
        zone('TMA LOIN', 2500, 6500, SQ(1.6, 1.9), { icaoClass: 'D' }),
        zone('D 12', 0, 900, SQ(1.0, 1.4)),
        zone('SIV TEST', 0, 11500, SQ(-1, 4), { frequencies: [{ value: '125.700', name: 'TEST INFORMATION' }] }),
    ];
    const groups = computeRouteAirspaces(ROUTE, items, { cruiseAltFt: 1500 });
    const legs = legFractions([{ from: 'AAAA', to: 'BBBB', nm: 120, altFt: 1500 }]);
    const r = buildRouteZoneList(groups, {
        totalNm: 120, legs,
        altAt: () => 1500,
        freqOf: (s, kind) => (kind === 'CTR' ? '118.300' : null),
    });
    const noms = r.items.map(z => z.zone);
    assert.deepEqual(noms, ['SIV TEST', 'TMA HAUTE', 'TMA LOIN', 'CTR ARRIVEE'], 'triées par entrée sur le tracé');
    const ctr = r.items.find(z => z.zone === 'CTR ARRIVEE');
    assert.equal(ctr.action, 'clairance');
    assert.equal(ctr.rel, 'traverse');
    assert.equal(ctr.freq, '118.300', 'fréquence fournie par freqOf');
    assert.equal(r.items.find(z => z.zone === 'SIV TEST').freq, '125.700');
    const tma = r.items.find(z => z.zone === 'TMA HAUTE');
    assert.equal(tma.rel, 'traverse', 'plancher à l’altitude de croisière : dans la zone');
    assert.equal(tma.action, 'clairance');
    assert.equal(r.items.find(z => z.zone === 'TMA LOIN').margeFt, PLANCHER_PROCHE_FT);
    assert.deepEqual(r.passees.map(z => z.zone), ['D 12'], 'zone sous la route : seulement comptée');
    assert.deepEqual(r.resume, { contacts: 0, clairances: 2, interdits: 0, planchers: 1, activites: 0, passees: 1 });
    assert.equal(r.branches[0].items.length, 4);
});

test('buildRouteZoneList : montée au départ, la zone basse près du terrain est traversée', () => {
    const items = [zone('D 5', 0, 900, SQ(0, 0.2))];
    const groups = computeRouteAirspaces(ROUTE, items, { cruiseAltFt: 3500 });
    const legs = legFractions([{ nm: 120, altFt: 3500 }]);
    const altAt = altitudeProfile(legs, { totalNm: 120, sols: [{ frac: 0, elevFt: 300 }, { frac: 1, elevFt: 300 }] });
    const r = buildRouteZoneList(groups, { totalNm: 120, legs, altAt });
    assert.equal(r.items.length, 1);
    assert.equal(r.items[0].rel, 'traverse');
    assert.equal(r.items[0].action, 'activite');
});

test('buildRouteZoneList : zones regroupées par branche', () => {
    const items = [
        zone('CTR A', 0, 2500, SQ(0, 0.3), { icaoClass: 'D' }),
        zone('CTR B', 0, 2500, SQ(2.7, 3.1), { icaoClass: 'D' }),
    ];
    const groups = computeRouteAirspaces(ROUTE, items, { cruiseAltFt: 2000 });
    const legs = legFractions([{ from: 'A', to: 'M', nm: 60, altFt: 2000 }, { from: 'M', to: 'B', nm: 60, altFt: 2000 }]);
    const r = buildRouteZoneList(groups, { totalNm: 120, legs, altAt: () => 2000 });
    assert.deepEqual(r.branches.map(b => b.items.map(z => z.zone)), [['CTR A'], ['CTR B']]);
});

test('altitudeProfile : palier par branche, rampes autour des posés', () => {
    const legs = legFractions([{ nm: 50, altFt: 3000 }, { nm: 50, altFt: 5000 }]);
    const alt = altitudeProfile(legs, { totalNm: 100, sols: [{ frac: 0, elevFt: 0 }, { frac: 0.5, elevFt: 0 }, { frac: 1, elevFt: 0 }] });
    assert.equal(alt(0), 0);
    assert.equal(alt(0.05), 1500);
    assert.equal(alt(0.25), 3000);
    assert.equal(alt(0.5), 0, 'posé intermédiaire');
    assert.equal(alt(0.75), 5000);
});

test('buildRouteZoneList : entrées vides', () => {
    const r = buildRouteZoneList(null);
    assert.deepEqual(r.items, []);
    assert.equal(r.branches, null);
    assert.equal(legFractions([{ nm: 0 }]), null);
});

test('AIP France ENR 5.1 [R95] : une zone P « H24 » ou sans horaire est permanente, une zone P « NOTAM » non', () => {
    assert.equal(zonePPermanente('H24'), true);
    assert.equal(zonePPermanente(null), true);
    assert.equal(zonePPermanente(''), true);
    assert.equal(zonePPermanente('NOTAM'), false);
});

test('AIP France ENR 5.1 : zone P allumée seulement si la route la traverse', () => {
    const carre = [[47, 1], [47, 2], [48, 2], [48, 1], [47, 1]];
    // Tronçon qui coupe la zone sans point à l'intérieur
    assert.equal(routeTraverseAnneau([[47.5, 0], [47.5, 3]], carre), true);
    // Point tournant dans la zone
    assert.equal(routeTraverseAnneau([[46, 0], [47.5, 1.5], [46, 3]], carre), true);
    // Route qui passe à côté
    assert.equal(routeTraverseAnneau([[46.5, 0], [46.5, 3]], carre), false);
    assert.equal(routeTraverseAnneau(null, carre), false);
});

test('SERA.6001 : en croisière pile au plancher ou au plafond, la route est dans la zone', async () => {
    const { verticalRelation: vr } = await import('../js/route-zones.js');
    assert.equal(vr(1500, 4500, { min: 1500, max: 1500 }).rel, 'traverse', 'au plancher');
    assert.equal(vr(0, 1500, { min: 1500, max: 1500 }).rel, 'traverse', 'au plafond');
    assert.equal(vr(1600, 4500, { min: 1500, max: 1500 }).rel, 'dessous');
    assert.equal(vr(0, 1400, { min: 1500, max: 1500 }).rel, 'dessus');
});
