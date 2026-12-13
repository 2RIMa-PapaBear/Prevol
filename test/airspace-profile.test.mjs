import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    limitToFt, routeBbox, pointInAirspace, crossedRanges,
    serviceDisplayName, serviceFreq, computeRouteAirspaces, horLabel,
    espaceAuNiveauDeCroisiere, preparerNiveauCroisiere,
} from '../js/airspace-profile.js';
const SQ = (lonMin, lonMax, latMin = 47, latMax = 48) => ({
    type: 'Polygon',
    coordinates: [[[lonMin, latMin], [lonMax, latMin], [lonMax, latMax], [lonMin, latMax], [lonMin, latMin]]],
});
const ROUTE = Array.from({ length: 31 }, (_, i) => {
    const frac = i / 30;
    return { frac, lat: 47.5, lon: 3 * frac };
});

const zone = (name, freq, lo, up, geometry, freqName) => ({
    name,
    lowerLimit: { value: lo, unit: 1 },
    upperLimit: { value: up, unit: 1 },
    frequencies: freq ? [{ value: freq, name: freqName ?? name + ' INFORMATION' }] : [],
    geometry,
});
test('limitToFt : FL, ft, mètres, absent', () => {
    assert.equal(limitToFt({ value: 65, unit: 6 }), 6500);
    assert.equal(limitToFt({ value: 2500, unit: 1 }), 2500);
    assert.equal(limitToFt({ value: 1000, unit: 0 }), 3281);
    assert.equal(limitToFt(null), null);
    assert.equal(limitToFt({ value: 'x', unit: 1 }), null);
});

test('routeBbox : marges et cas vide', () => {
    assert.deepEqual(routeBbox([{ lat: 47, lon: 1 }, { lat: 48, lon: 2 }]),
        [46.6, 0.6, 48.4, 2.4]);
    assert.equal(routeBbox([]), null);
});

test('pointInAirspace : Polygon, MultiPolygon, Point+rayon, LineString', () => {
    assert.equal(pointInAirspace(47.5, 1.5, SQ(1, 2)), true);
    assert.equal(pointInAirspace(46.5, 1.5, SQ(1, 2)), false);
    assert.equal(pointInAirspace(47.5, 1.5, { type: 'MultiPolygon', coordinates: [[SQ(0, 0.5).coordinates[0]], [SQ(1, 2).coordinates[0]]] }), true);
    assert.equal(pointInAirspace(47.5, 1.5, { type: 'Point', coordinates: [1.5, 47.5] }, 5), true);
    assert.equal(pointInAirspace(47.5, 1.5, { type: 'Point', coordinates: [3, 47.5] }, 5), false);
    assert.equal(pointInAirspace(47.5, 1.5, { type: 'LineString', coordinates: [[1, 47], [2, 48]] }), false);
});

test('crossedRanges : tronçon du carré traversé, coin effleuré écarté', () => {
    const r = crossedRanges(ROUTE, SQ(1, 2));
    assert.equal(r.length, 1);
    assert.ok(Math.abs(r[0][0] - 1 / 3) < 0.05 && Math.abs(r[0][1] - 2 / 3) < 0.05, JSON.stringify(r));
    const DENSE = Array.from({ length: 301 }, (_, i) => ({ frac: i / 300, lat: 47.5, lon: 3 * i / 300 }));
    assert.deepEqual(crossedRanges(DENSE, SQ(1.0, 1.02)), []);
});

test('serviceDisplayName / serviceFreq : INFORMATION → INFO, majuscules', () => {
    assert.equal(serviceDisplayName(zone('SIV SEINE 6', '127.815', 0, 6500, null, 'SEINE INFORMATION')), 'SEINE INFO');
    assert.equal(serviceDisplayName(zone('LE BOURGET', null, 0, 4500, null)), 'LE BOURGET');
    assert.equal(serviceFreq(zone('X', '127.815', 0, 1, null)), '127.815');
    assert.equal(serviceFreq(zone('X', null, 0, 1, null)), null);
});

test('computeRouteAirspaces : nichage, fusion de secteurs, tri conteneur d\u2019abord', () => {
    const items = [
        zone('LTA FRANCE', null, 0, 99999, SQ(0, 3)),
        zone('HAUTE TMA', null, 25000, 99999, SQ(0, 3)),
        zone('SANS PLAFOND', null, 0, null, SQ(0, 3)),
        zone('PARIS OUEST', '129.625', 0, 19500, SQ(0.4, 2.6), 'PARIS OUEST INFORMATION'),
        zone('SEINE 6', '127.815', 0, 6500, SQ(0.6, 1.0), 'SEINE INFORMATION'),
        zone('SEINE 7', '127.815', 0, 8500, SQ(1.0, 1.5), 'SEINE INFORMATION'),
        zone('LE BOURGET', '123.835', 0, 4500, SQ(1.2, 1.35), 'LE BOURGET INFORMATION'),
    ];
    const groups = computeRouteAirspaces(ROUTE, items);
    assert.ok(groups, 'groupes attendus');
    const names = groups.map(g => g.name);
    assert.ok(names.includes('PARIS OUEST INFO'));
    assert.ok(names.includes('SEINE INFO'));
    assert.ok(names.includes('LE BOURGET INFO'));
    assert.ok(!names.some(n => n.includes('LTA') || n.includes('HAUTE') || n.includes('SANS')));
    assert.ok(names.indexOf('PARIS OUEST INFO') < names.indexOf('LE BOURGET INFO'));
    const seine = groups.find(g => g.name === 'SEINE INFO');
    assert.equal(seine.freq, '127.815');
    assert.equal(seine.up, 8500);
    assert.equal(seine.segs.length, 2);
    assert.equal(seine.ranges.length, 1);
    assert.equal(seine.segs[0].zone, 'SEINE 6');
    assert.equal(seine.segs[1].zone, 'SEINE 7');
    assert.equal(groups.find(g => g.name === 'PARIS OUEST INFO').up, 19500);
});

test('computeRouteAirspaces : deux plages distinctes non fusionnées', () => {
    const items = [zone('X', '118.1', 0, 5000, SQ(0.5, 0.8), 'X INFORMATION'), zone('X', '118.1', 0, 6000, SQ(1.8, 2.2), 'X INFORMATION')];
    const g = computeRouteAirspaces(ROUTE, items)[0];
    assert.equal(g.name, 'X INFO');
    assert.equal(g.up, 6000);
    assert.equal(g.ranges.length, 2);
    assert.equal(g.segs.length, 2);
});

test('computeRouteAirspaces : entrées invalides → null', () => {
    assert.equal(computeRouteAirspaces(null, []), null);
    assert.equal(computeRouteAirspaces(ROUTE, null), null);
    assert.equal(computeRouteAirspaces(ROUTE, []), null);
});
test('computeRouteAirspaces : organisme à fréquences différentes → UN groupe ; géométries doublées → UN segment (doublons PDF 20/09)', () => {
    const items = [
        zone('TMA LA ROCHELLE 1', '127.815', 1000, 5500, SQ(0.3, 0.5), 'LA ROCHELLE INFORMATION'),
        zone('TMA LA ROCHELLE 3', '127.215', 1000, 5500, SQ(0.5, 0.7), 'LA ROCHELLE INFORMATION'),
        zone('D 18 A3', null, 0, 3000, SQ(0.15, 0.35)),
        zone('D 18 A3', null, 0, 3000, SQ(0.18, 0.33)),
    ];
    const gs = computeRouteAirspaces(ROUTE, items);
    const tma = gs.filter(g => g.name === 'LA ROCHELLE INFO');
    assert.equal(tma.length, 1, `un seul groupe LA ROCHELLE INFO (reçu : ${tma.length})`);
    assert.ok(['127.815', '127.215'].includes(tma[0].freq), 'fréquence conservée (première non nulle)');
    assert.equal(tma[0].segs.length, 2, 'secteurs 1 et 3, un segment chacun');
    const dz = gs.filter(g => g.name === 'D 18 A3');
    assert.equal(dz.length, 1, `un seul groupe D 18 A3 (reçu : ${dz.length})`);
    assert.equal(dz[0].segs.length, 1, `géométries doublées fusionnées (${dz[0].segs.length} segments)`);
});
test('isRdpZone : graphies SIA et openAIP, négatifs contrôlés', async () => {
    const { isRdpZone } = await import('../js/airspace-profile.js');
    assert.ok(isRdpZone('R 147'));
    assert.ok(isRdpZone('R 149 E'));
    assert.ok(isRdpZone('D 18 A3'));
    assert.ok(isRdpZone('LF-P23 LOINTAIN'));
    assert.ok(isRdpZone('LF-D18A4 ATLANTIQUE BREST'));
    assert.ok(!isRdpZone('CTR RENNES'));
    assert.ok(!isRdpZone('TMA LA ROCHELLE 1'));
    assert.ok(!isRdpZone('SIV RENNES SUD A'));
    assert.ok(!isRdpZone('RMZ VANNES'));
    assert.ok(!isRdpZone(''));
});

test('computeRouteAirspaces : filtre altitude du vol (croisière 3500 ft, tolérance 1000 — CTR/TMA)', () => {
    const items = [
        zone('CTR RENNES', '120.500', 0, 1500, SQ(0.5, 1.5), 'RENNES TWR'),
        zone('SIV RENNES SUD A', '134.000', 0, 11500, SQ(0.5, 1.5), 'RENNES INFORMATION'),
        zone('TMA HAUTE', '125.000', 5500, 11500, SQ(0.5, 1.5), 'HAUTE INFORMATION'),
        zone('TMA STRADDLE', '126.000', 2500, 4500, SQ(0.5, 1.5), 'STRADDLE INFORMATION'),
        zone('CTR LIMITE', '118.100', 0, 3200, SQ(0.5, 1.5), 'LIMITE TWR'),
        zone('TMA RASANTE', '118.200', 3700, 9000, SQ(0.5, 1.5), 'RASANTE INFORMATION'),
    ];
    const names = computeRouteAirspaces(ROUTE, items, { cruiseAltFt: 3500 }).map(g => g.name);
    assert.ok(names.includes('RENNES INFO'));
    assert.ok(names.includes('STRADDLE INFO'));
    assert.ok(names.includes('LIMITE TWR'), 'plafond à moins de 500 ft sous la croisière : conservé');
    assert.ok(names.includes('RASANTE INFO'), 'plancher à moins de 500 ft au-dessus : conservé');
    assert.ok(!names.includes('RENNES TWR'), 'CTR sous le vol ne doit pas apparaître');
    assert.ok(!names.some(n => n.includes('HAUTE')), 'zone au-dessus du vol ne doit pas apparaître');
    const rdp = [
        zone('R 147', null, 800, 1500, SQ(0.5, 1.5)),
        zone('R 162', null, 1000, 2000, SQ(0.5, 1.5)),
        zone('D 18 A3', null, 0, 3000, SQ(0.5, 1.5)),
        zone('LF-P23 LOINTAIN', null, 0, 1500, SQ(0.5, 1.5)),
        zone('CTR COMPARABLE', '118.3', 0, 2000, SQ(0.5, 1.5), 'COMPARABLE TWR'),
    ];
    const rdpNames = computeRouteAirspaces(ROUTE, rdp, { cruiseAltFt: 3500 }).map(g => g.name);
    assert.ok(rdpNames.includes('R 147'), 'R 147 survolée doit apparaître');
    assert.ok(rdpNames.includes('R 162'), 'R 162 survolée doit apparaître');
    assert.ok(rdpNames.includes('D 18 A3'), 'D survolée doit apparaître');
    assert.ok(rdpNames.includes('LF-P23 LOINTAIN'), 'P survolée doit apparaître (graphie LF-)');
    assert.ok(!rdpNames.includes('COMPARABLE TWR'), 'CTR de plafond équivalent reste filtrée');
    const all = computeRouteAirspaces(ROUTE, items).map(g => g.name);
    assert.equal(all.length, 6);
    assert.ok(all.includes('RENNES TWR'), 'sans altitude, la CTR est conservée');
    assert.ok(all.includes('HAUTE INFO'), 'sans altitude, la TMA plancher 5500 ft est conservée (cap FL195)');
    const zero = computeRouteAirspaces(ROUTE, items, { cruiseAltFt: 0 }).map(g => g.name);
    assert.equal(zero.length, 6);
});
test('computeRouteAirspaces : TMA plancher FL065 survolée au FL085 → visible ; plancher au-delà du FL195 → ignoré', () => {
    const items = [
        zone('TMA SECTEUR HAUT', '132.500', 6500, 19500, SQ(0.5, 1.5), 'SECTEUR HAUT INFORMATION'),
        zone('CTA AU-DELA', null, 24500, 66000, SQ(0.5, 1.5)),
    ];
    const at85 = computeRouteAirspaces(ROUTE, items, { cruiseAltFt: 8500 }).map(g => g.name);
    assert.ok(at85.includes('SECTEUR HAUT INFO'), 'TMA plancher FL065, croisière FL085 : doit apparaître');
    assert.ok(!at85.includes('CTA AU-DELA'), 'plancher au-dessus du FL195 : ignoré');
    const noAlt = computeRouteAirspaces(ROUTE, items).map(g => g.name);
    assert.equal(noAlt.length, 1, 'sans altitude : TMA conservée, CTA FL245 ignorée');
});

test('horLabel : codes SIA documentés traduits, valeur brute sinon', () => {
    assert.equal(horLabel('H24'), 'H24 — jour et nuit');
    assert.equal(horLabel('hj'), 'HJ — jour (lever→coucher du soleil)');
    assert.equal(horLabel('NOTAM', false), 'Activation by NOTAM');
    assert.equal(horLabel('TS'), 'TS', 'code non documenté → affiché brut');
    assert.equal(horLabel(''), '');
    assert.equal(horLabel(null), '');
});

test('computeRouteAirspaces : code horaire d\u2019activation porté au segment', () => {
    const pts = [
        { frac: 0, lat: 47.5, lon: 1.4 },
        { frac: 0.5, lat: 47.5, lon: 1.5 },
        { frac: 1, lat: 47.5, lon: 1.6 },
    ];
    const zone = {
        _sia: true, name: 'R 114 B', type: 15, activity: 'Tir', hor: 'NOTAM',
        lowerLimit: { value: 0, unit: 1 }, upperLimit: { value: 145, unit: 6 },
        geometry: { type: 'Polygon', coordinates: [[[1.3, 47.4], [1.7, 47.4], [1.7, 47.6], [1.3, 47.6], [1.3, 47.4]]] },
    };
    const g = computeRouteAirspaces(pts, [zone], { cruiseAltFt: 3000 });
    assert.ok(g, 'zone traversée');
    assert.equal(g[0].segs.length, 1);
    assert.equal(g[0].segs[0].hor, 'NOTAM');
    assert.equal(g[0].segs[0].act, 'Tir');
});

test('A8 (audit 27/09) : R/D/P à plancher élevé toujours retenues', () => {
    const rdp = { ...zone('R 999 A', null, 20000, 24000, SQ(1, 2)) };
    const tma = zone('TMA TEST', null, 20000, 24000, SQ(1, 2));
    const res = computeRouteAirspaces(ROUTE, [rdp, tma], { cruiseAltFt: 21000 });
    assert.ok(res.some(g => /R 999/.test(g.name)), 'R/D/P retenue malgré le plancher élevé');
    assert.ok(!res.some(g => /TMA TEST/.test(g.name)), 'TMA témoin filtrée');
    const res2 = computeRouteAirspaces(ROUTE, [rdp], { cruiseAltFt: 3500 });
    assert.ok(res2.some(g => /R 999/.test(g.name)), 'R/D/P retenue hors tranche croisière');
});
test('computeRouteAirspaces : fréquence portée par SEGMENT, pas par groupe', () => {
    const items = [
        zone('SIV RENNES NORD', '126.950', 1000, 5000, SQ(1.0, 1.5), 'RENNES INFO'),
        zone('SIV RENNES SUD A', '134.000', 1000, 5000, SQ(1.6, 2.1), 'RENNES INFO'),
    ];
    const groups = computeRouteAirspaces(ROUTE, items);
    assert.equal(groups.length, 1, 'un seul organisme RENNES INFO');
    const g = groups[0];
    assert.equal(g.freq, '126.950', 'le groupe garde un repère (première fréquence)');
    const nord = g.segs.find(s => /NORD/.test(s.zone));
    const sud = g.segs.find(s => /SUD/.test(s.zone));
    assert.ok(nord && sud, 'les deux secteurs sont présents');
    assert.equal(nord.freq, '126.950');
    assert.equal(sud.freq, '134.000', 'le SUD porte SA fréquence, pas celle du NORD');
    assert.ok(sud.fa > nord.fb, 'secteurs disjoints le long de la route');
});

test('computeRouteAirspaces : le texte d\'horaire publié (horTxt) suit chaque segment jusqu\'au profil', () => {
    const z = { ...zone('X', '118.100', 0, 5000, SQ(0.5, 0.8), 'X INFORMATION'), hor: 'HX', horTxt: 'LUN-VEN 0700-1700' };
    const groups = computeRouteAirspaces(ROUTE, [z]);
    assert.equal(groups[0].segs[0].horTxt, 'LUN-VEN 0700-1700');
});

// Axes de voltige du SIA (Vol 6695…) : anneau de 3 points dont 2 distincts, d'aire nulle.
// Le ray-casting ne voit jamais un point à l'intérieur : on les traite comme un segment avec une marge latérale.
const AXE_VOLTIGE = { type: 'Polygon', coordinates: [[[1.5061, 43.8533], [1.52, 43.8333], [1.5061, 43.8533]]] };
test('axe de voltige d\'aire nulle : un point sur l\'axe ou à moins d\'1 NM est dans la zone', () => {
    const mLat = (43.8533 + 43.8333) / 2, mLon = (1.5061 + 1.52) / 2;
    assert.equal(pointInAirspace(mLat, mLon, AXE_VOLTIGE), true);
    assert.equal(pointInAirspace(mLat + 0.005, mLon + 0.005, AXE_VOLTIGE), true);
});
test('axe de voltige d\'aire nulle : un point à 5 NM de l\'axe reste dehors', () => {
    assert.equal(pointInAirspace(43.93, 1.51, AXE_VOLTIGE), false);
});

describe('Polygone à trou : le trou est hors de l\'espace', () => {
    const ext = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
    const trou = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]];
    test('un point dans le trou n\'est pas dans l\'espace', () => {
        assert.equal(pointInAirspace(5, 5, { type: 'Polygon', coordinates: [ext, trou] }), false);
        assert.equal(pointInAirspace(5, 5, { type: 'MultiPolygon', coordinates: [[ext, trou]] }), false);
    });
    test('un point entre l\'extérieur et le trou reste dans l\'espace', () => {
        assert.equal(pointInAirspace(2, 2, { type: 'Polygon', coordinates: [ext, trou] }), true);
        assert.equal(pointInAirspace(2, 2, { type: 'MultiPolygon', coordinates: [[ext, trou]] }), true);
    });
});

describe('espaceAuNiveauDeCroisiere : filtre d\'altitude de la coupe', () => {
    test('espace traversé sous le niveau planifié : écarté', () => {
        const bas = zone('TMA BASSE', null, 0, 2000, SQ(1.4, 1.6));
        assert.equal(espaceAuNiveauDeCroisiere(bas, ROUTE, 4500), false);
        assert.equal(computeRouteAirspaces(ROUTE, [bas], { cruiseAltFt: 4500 }), null);
    });
    test('même espace traversé pendant la montée initiale : retenu', () => {
        const montee = zone('TMA MONTEE', null, 0, 2000, SQ(0.02, 0.1));
        assert.equal(espaceAuNiveauDeCroisiere(montee, ROUTE, 4500), true);
    });
    test('espace non traversé par la route : retenu (le couloir l\'a déjà découpé)', () => {
        assert.equal(espaceAuNiveauDeCroisiere(zone('LOIN', null, 0, 2000, SQ(5, 6)), ROUTE, 4500), true);
    });
    test('plancher au-dessus de la croisière + 1 000 ft : écarté ; zone R : toujours retenue', () => {
        assert.equal(espaceAuNiveauDeCroisiere(zone('TMA HAUTE', null, 6000, 9000, SQ(1.4, 1.6)), ROUTE, 4500), false);
        assert.equal(espaceAuNiveauDeCroisiere(zone('LF-R 12', null, 6000, 9000, SQ(1.4, 1.6)), ROUTE, 4500), true);
    });
    test('sans croisière : aucun filtre', () => {
        assert.equal(espaceAuNiveauDeCroisiere(zone('TMA BASSE', null, 0, 2000, SQ(1.4, 1.6)), ROUTE, 0), true);
        assert.equal(preparerNiveauCroisiere(ROUTE, 0), null);
    });
    test('préparation calculée une fois : même verdict que sans préparation', () => {
        const pre = preparerNiveauCroisiere(ROUTE, 4500);
        for (const as of [zone('A', null, 0, 2000, SQ(1.4, 1.6)), zone('B', null, 0, 2000, SQ(0.02, 0.1)), zone('C', null, 6000, 9000, SQ(1.4, 1.6))]) {
            assert.equal(espaceAuNiveauDeCroisiere(as, ROUTE, 4500, pre), espaceAuNiveauDeCroisiere(as, ROUTE, 4500));
        }
    });
});
