import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { _distToRouteNm, vitesseSolBranche, panneauRoute, PANNEAU_ROUTE } from '../js/route-weather.js';
import { graduationsTemps, placesChevron, graduationsMinutes, branchesRepassees, rayonCercles, segmentHorsCercles, contourCercle } from '../js/geo.js';

const NM_PER_DEG_LAT = 60;
const cosDeg = d => Math.cos(d * Math.PI / 180);
const ROUTE_NS = [[47, -3, 'CCCC'], [49, -3, 'DDDD']];
const ROUTE_EW_1DEG = [[47, -1.5, 'AAAA'], [47, -0.5, 'BBBB']];
const ROUTE_EW_SHORT = [[47, -1, 'AAAA'], [47, -3, 'BBBB']];
const ROUTE_2LEGS = [[47, -1, 'AAAA'], [47, -3, 'EEEE'], [49, -3, 'DDDD']];

test('tracé du plan de vol : au-dessus des itinéraires VFR (400), sous les repères (600), sans gêner les clics', () => {
    const panneaux = { rotatePane: { style: {} } }, crees = [];
    const carte = {
        getPane: (nom) => panneaux[nom],
        createPane: (nom, parent) => { crees.push([nom, parent]); return panneaux[nom] = { style: {} }; },
    };
    assert.equal(panneauRoute(carte), PANNEAU_ROUTE);
    assert.equal(panneauRoute(carte), PANNEAU_ROUTE);
    assert.deepEqual(crees, [[PANNEAU_ROUTE, panneaux.rotatePane]]);
    const { zIndex, pointerEvents } = panneaux[PANNEAU_ROUTE].style;
    assert.ok(zIndex > 400 && zIndex < 600, `z-index ${zIndex}`);
    assert.equal(pointerEvents, 'none');
    const source = fs.readFileSync(new URL('../js/route-weather.js', import.meta.url), 'utf8');
    assert.equal(source.match(/pane: panneauRoute\(map\)/g)?.length, 3, 'route, graduations et dégagement');
});

test('couloir isotrope : 36 NM vrais vers l\'est et vers le nord → même distance', () => {
    const lonOff = 36 / (NM_PER_DEG_LAT * cosDeg(48));
    const dEast = _distToRouteNm(48, -3 + lonOff, ROUTE_NS);
    const dNorth = _distToRouteNm(47.6, -1, ROUTE_EW_1DEG);
    assert.ok(Math.abs(dEast - dNorth) < 0.3, `dEast=${dEast.toFixed(2)} dNorth=${dNorth.toFixed(2)}`);
    for (const d of [dEast, dNorth]) {
        assert.ok(d > 35 && d < 37, `distance attendue dans [35, 37], obtenue ${d.toFixed(2)}`);
    }
});

test('régression du METAR masqué : station 44 NM à l\'est désormais incluse', () => {
    const lonOff = 44 / (NM_PER_DEG_LAT * cosDeg(48));
    const d = _distToRouteNm(48, -3 + lonOff, ROUTE_NS);
    assert.ok(d < 48, `44 NM doit être dans le couloir 48 NM, obtenu ${d.toFixed(2)}`);
    assert.ok(d > 43 && d < 45, `distance attendue ~44, obtenue ${d.toFixed(2)}`);
});

test('écart latéral exact sur un méridien : 0,2° de longitude = 8,03 NM à 48°N', () => {
    const d = _distToRouteNm(48, -3.2, ROUTE_NS);
    const expected = NM_PER_DEG_LAT * cosDeg(48) * 0.2;
    assert.ok(Math.abs(d - expected) < 0.15, `attendu ${expected.toFixed(2)}, obtenu ${d.toFixed(2)}`);
});

test('au-delà des extrémités : distance orthodromique à l\'aérodrome le plus proche', () => {
    const halfDegLonNm = NM_PER_DEG_LAT * cosDeg(47) * 0.5;
    const dBeyondB = _distToRouteNm(47, -3.5, ROUTE_EW_SHORT);
    assert.ok(Math.abs(dBeyondB - halfDegLonNm) < 0.2, `au-delà de B : attendu ${halfDegLonNm.toFixed(2)}, obtenu ${dBeyondB.toFixed(2)}`);
    const dBeforeA = _distToRouteNm(47, -0.5, ROUTE_EW_SHORT);
    assert.ok(Math.abs(dBeforeA - halfDegLonNm) < 0.2, `derrière A : attendu ${halfDegLonNm.toFixed(2)}, obtenu ${dBeforeA.toFixed(2)}`);
});

test('route multi-tronçons : minimum sur les deux jambes', () => {
    const dNearLeg2 = _distToRouteNm(48, -3.2, ROUTE_2LEGS);
    assert.ok(Math.abs(dNearLeg2 - NM_PER_DEG_LAT * cosDeg(48) * 0.2) < 0.15,
        `attendu ~8,03, obtenu ${dNearLeg2.toFixed(2)}`);
    const dNearLeg1 = _distToRouteNm(47.1, -2, ROUTE_2LEGS);
    assert.ok(dNearLeg1 > 5.5 && dNearLeg1 < 6.5, `attendu ~6, obtenu ${dNearLeg1.toFixed(2)}`);
});
test('diversionSegment : tracé pointillé arrivée → dégagement', async () => {
    const { diversionSegment } = await import('../js/route-weather.js');
    const pts = [[47.6, -2.7, 'LFRV'], [46.7, -1.4, 'LFRI'], [47.1, -1.6, 'LFRS']];
    const coords = (c) => (c === 'LFRN' ? { lat: 48.07, lon: -1.73 } : null);
    const s = diversionSegment(pts, 'lfrn', coords);
    assert.deepEqual(s.from, [47.1, -1.6], 'part de la destination');
    assert.deepEqual(s.to, [48.07, -1.73]);
    assert.equal(s.icao, 'LFRN');
    assert.equal(s.destIcao, 'LFRS');
    assert.equal(diversionSegment(pts, null, coords), null, 'sans dégagement');
    assert.equal(diversionSegment(pts, 'LFRS', coords), null, 'dégagement = destination');
    assert.equal(diversionSegment(pts, 'LFZZ', coords), null, 'terrain sans coordonnées');
    assert.equal(diversionSegment([pts[0]], 'LFRN', coords), null, 'route incomplète');
});

test('graduations de route : une par minute à la vitesse sol, jamais sur le point d\'arrivée', () => {
    assert.deepEqual(graduationsTemps(7, 120), [2, 4, 6]);
    assert.deepEqual(graduationsTemps(6, 120), [2, 4]);
    assert.deepEqual(graduationsTemps(15, 120, 2), [4, 8, 12]);
});

test('graduations de route : vitesse inconnue ou nulle, aucun trait', () => {
    for (const v of [null, undefined, 0, -10, NaN, Infinity]) assert.deepEqual(graduationsTemps(50, v), []);
    assert.deepEqual(graduationsTemps(1.5, 120), []);
    assert.deepEqual(graduationsTemps(NaN, 120), []);
});

test('chevron de branche : à côté du trait, à écart fixe, à droite puis à gauche', () => {
    const [droite, gauche] = placesChevron([[0, 0], [300, 0]], 0, 20, 16, 7, [1, -1]);
    assert.deepEqual(droite, [100, 16]);
    assert.deepEqual(gauche, [100, -16]);
    for (const [, y] of placesChevron([[0, 0], [300, 0]], 0, 20, 16, 7)) assert.equal(Math.abs(y), 16);
});

test('chevron de branche : jamais sur un cercle ni près d\'un autre tronçon, rien si la place manque', () => {
    const virage = [[0, 0], [90, 0], [0, 40]];
    for (const [x, y] of placesChevron(virage, 0, 20, 16, 7)) {
        for (const c of virage) assert.ok(Math.hypot(x - c[0], y - c[1]) >= 27);
        assert.ok(y < 0 || x < 45, `trop près du tronçon suivant : ${x},${y}`);
    }
    assert.deepEqual(placesChevron([[0, 0], [30, 0]], 0, 20, 16, 7), []);
    assert.deepEqual(placesChevron([[5, 5], [5, 5]], 0, 20, 16, 7), []);
});

const DIMS = { ecart: 5, petit: 8, grand: 20, texte: 34, demiTexte: 9, marge: 3, pasPetit: 6, pasGrand: 8, pasTexte: 13 };
const parMinute = (n) => Array.from({ length: n - 1 }, (_, i) => (i + 1) / n);

test('minutes de route : petit trait à chaque minute, grand trait chiffré toutes les 2 minutes depuis le dernier point', () => {
    const { traits, textes } = graduationsMinutes([[0, 0], [300, 0]], 0, parMinute(10), 20, DIMS);
    assert.equal(traits.length, 9);
    assert.deepEqual(traits[0], [[30, -5], [30, -13]]);
    assert.deepEqual(traits[1], [[60, -5], [60, -25]]);
    assert.deepEqual(textes.map((t) => t.minute), [2, 4, 6, 8]);
    assert.deepEqual([textes[0].x, textes[0].y, textes[0].angle], [60, -34, 90]);
});

test('minutes de route : toujours à gauche du vol, chiffres droits quand la carte est tournée dans le sens du vol', () => {
    const premier = (b) => graduationsMinutes([[0, 0], b], 0, parMinute(10), 20, DIMS).textes[0];
    const proche = (t, x, y, angle) => assert.ok(Math.abs(t.x - x) < 1e-9 && Math.abs(t.y - y) < 1e-9 && Math.abs(t.angle - angle) < 1e-9, JSON.stringify(t));
    proche(premier([-300, 0]), -60, 34, -90);
    proche(premier([0, -300]), -34, -60, 0);
    proche(premier([0, 300]), 34, 60, 180);
});

test('branche repassée en sens inverse : reconnue pour écarter le chevron', () => {
    assert.equal(branchesRepassees([[0, 0], [300, 0], [0, 0]], 0), true);
    assert.equal(branchesRepassees([[0, 0], [300, 0], [300, 200]], 0), false);
});

test('minutes de route : allégées quand la place manque, absentes des cercles', () => {
    const serre = (pas) => graduationsMinutes([[0, 0], [100 * pas, 0]], 0, parMinute(100), 20, DIMS);
    assert.ok(serre(5).textes.length > 0 && serre(5).textes.every((t) => t.minute % 4 === 0), 'chiffres un grand trait sur deux');
    assert.ok(serre(5).traits.every(([u, v]) => u[1] - v[1] === 20), 'plus que les grands traits');
    assert.deepEqual(serre(3), { traits: [], textes: [] });
    for (const [u] of serre(10).traits) assert.ok(Math.hypot(u[0], u[1]) >= 23 && Math.hypot(u[0] - 1000, u[1]) >= 23);
    assert.deepEqual(graduationsMinutes([[5, 5], [5, 5]], 0, [0.5], 20, DIMS), { traits: [], textes: [] });
});

test('vitesse sol d\'une branche : celle du plan, seulement si le plan correspond à la route tracée', () => {
    const etapes = { legs: [{ from: { icao: 'LFRV' }, to: { icao: 'LFSS' }, groundSpeed: 126 }, { from: { icao: 'LFSS' }, to: { icao: 'LFRM' }, groundSpeed: null }] };
    assert.equal(vitesseSolBranche(etapes, 0, 'LFRV', 'LFSS'), 126);
    assert.equal(vitesseSolBranche(etapes, 0, 'LFRV', 'LFRM'), null);
    assert.equal(vitesseSolBranche(etapes, 1, 'LFSS', 'LFRM'), null);
    assert.equal(vitesseSolBranche({ from: { icao: 'LFRV' }, to: { icao: 'LFRM' }, groundSpeed: 110 }, 0, 'lfrv', 'LFRM'), 110);
    assert.equal(vitesseSolBranche(null, 0, 'LFRV', 'LFRM'), null);
});

test('cercles de route : le trait s\'arrête au bord du cercle de départ et d\'arrivée', () => {
    assert.deepEqual(segmentHorsCercles([0, 0], [100, 0], [[0, 0], [100, 0]], 20), [[[20, 0], [80, 0]]]);
});

test('cercles de route : un cercle traversé au milieu coupe le trait en deux', () => {
    assert.deepEqual(segmentHorsCercles([0, 0], [100, 0], [[50, 0]], 10), [[[0, 0], [40, 0]], [[60, 0], [100, 0]]]);
    assert.deepEqual(segmentHorsCercles([0, 0], [100, 0], [[50, 10]], 10), [[[0, 0], [100, 0]]]);
});

test('cercles de route : cercles qui se touchent ou points confondus, aucun trait', () => {
    assert.deepEqual(segmentHorsCercles([0, 0], [30, 0], [[0, 0], [30, 0]], 20), []);
    assert.deepEqual(segmentHorsCercles([5, 5], [5, 5], [[5, 5]], 20), []);
});

test('cercles de route : rayon réduit quand deux points sont proches, borné, points confondus ignorés', () => {
    assert.equal(rayonCercles([[0, 0], [200, 0]], 22, 7), 22);
    assert.equal(rayonCercles([[0, 0], [30, 0], [200, 0]], 22, 7), 12);
    assert.equal(rayonCercles([[0, 0], [5, 0]], 22, 7), 7);
    assert.equal(rayonCercles([[0, 0], [0, 0]], 22, 7), 22);
});

test('cercles de route : contour fermé, à distance constante du centre', () => {
    const c = contourCercle([10, 20], 5);
    assert.deepEqual(c[0], c.at(-1));
    for (const [x, y] of c) assert.ok(Math.abs(Math.hypot(x - 10, y - 20) - 5) < 1e-9);
});
