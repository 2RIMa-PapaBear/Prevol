import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    altitudeMiniObstacleFt, obstaclesPresSegment, grouperObstacles, evaluerObstacles, _resetObstaclesMemo,
} from '../js/obstacles-route.js';
import { evaluerSurvols, _resetAgglomerationsCache } from '../js/agglomerations.js';

// 0.001° de latitude ≈ 111 m
const obs = (lat, lon, elevFt, cat = 1, type = 'Pylône') => ({ cat, lat, lon, hFt: 300, elevFt, lgt: 0, name: '', type });
const A = { lat: 48.5, lon: 0.9 }, B = { lat: 48.5, lon: 1.1 };

describe('obstacles sous la route', () => {
    beforeEach(() => _resetObstaclesMemo());

    test('altitude mini = sommet + 500 ft arrondie à la centaine supérieure', () => {
        assert.equal(altitudeMiniObstacleFt(1210), 1800);
        assert.equal(altitudeMiniObstacleFt(1300), 1800);
        assert.equal(altitudeMiniObstacleFt(1210, 1000), 2300);
    });

    test('couloir de 600 m, hors bouts de segment, exclusion autour des aérodromes', () => {
        const liste = [obs(48.5045, 1.0, 1000), obs(48.507, 1.0, 1000), obs(48.5, 1.2, 1000), obs(48.5, 0.91, 1000)];
        const hits = obstaclesPresSegment(A, B, liste);
        assert.deepEqual(hits.map(h => h.o.lon), [0.91, 1.0]);
        assert.ok(hits[1].distM > 450 && hits[1].distM < 550);
        const sans = obstaclesPresSegment(A, B, liste, { exclusions: [A] });
        assert.deepEqual(sans.map(h => h.o.lon), [1.0]);
    });

    test('éoliennes proches regroupées en parc, autres obstacles séparés', () => {
        const liste = [
            obs(48.5, 1.000, 900, 0, 'Eolienne(s)'), obs(48.5, 1.006, 950, 0, 'Eolienne(s)'), obs(48.5, 1.012, 920, 0, 'Eolienne(s)'),
            obs(48.5, 1.005, 980), obs(48.5, 1.080, 900, 0, 'Eolienne(s)'),
        ];
        const g = grouperObstacles(obstaclesPresSegment(A, B, liste));
        assert.equal(g.length, 3);
        const parc = g.find(x => x.eolien && x.nombre === 3);
        assert.equal(parc.topFt, 950);
        assert.ok(g.some(x => !x.eolien && x.topFt === 980));
        assert.ok(g.some(x => x.eolien && x.nombre === 1));
    });

    test('évaluation par branche : conflit sous sommet + 500 ft', async () => {
        const liste = [obs(48.5, 1.0, 1400)];
        const r = await evaluerObstacles([{ from: A, to: B, altFt: 1800 }, { from: B, to: A, altFt: 2000 }], { load: async () => liste });
        assert.equal(r.legs[0].groupes[0].altMiniFt, 1900);
        assert.equal(r.legs[0].groupes[0].conflit, true);
        assert.equal(r.legs[1].groupes[0].conflit, false);
        assert.equal(r.conflits.length, 1);
    });
});

describe('agglomérations : obstacle le plus haut à 600 m', () => {
    beforeEach(() => _resetAgglomerationsCache());
    const d = 0.005;
    const ville = { id: 1, nom: 'Ville', largeurM: 800, km2: 1, bbox: [48.5 - d, 1 - d * 1.5, 48.5 + d, 1 + d * 1.5],
        rings: [[[48.5 - d, 1 - d * 1.5], [48.5 - d, 1 + d * 1.5], [48.5 + d, 1 + d * 1.5], [48.5 + d, 1 - d * 1.5]]] };
    const legs = [{ from: A, to: B, altFt: 2500 }];

    test('l’antenne impose sommet + 1 000 ft quand elle dépasse sol + hauteur', async () => {
        const r = await evaluerSurvols(legs, { load: async () => [ville], elevations: async p => p.map(() => 100), obstacles: async () => [obs(48.501, 1.0, 1650)] });
        const sv = r.legs[0].survols[0];
        assert.equal(sv.motif, 'obstacle');
        assert.equal(sv.altMiniFt, 2700);
        assert.equal(sv.conflit, true);
    });

    test('obstacle bas ou absent : le sol reste déterminant', async () => {
        const r = await evaluerSurvols(legs, { load: async () => [ville], elevations: async p => p.map(() => 100), obstacles: async () => [obs(48.501, 1.0, 500)] });
        const sv = r.legs[0].survols[0];
        assert.equal(sv.motif, 'sol');
        assert.equal(sv.altMiniFt, 2000);
        assert.equal(sv.conflit, false);
    });

    test('relief indisponible : l’obstacle donne une borne basse', async () => {
        const r = await evaluerSurvols(legs, { load: async () => [ville], elevations: async () => { throw new Error('x'); }, obstacles: async () => [obs(48.501, 1.0, 1650)] });
        const sv = r.legs[0].survols[0];
        assert.equal(sv.solFt, null);
        assert.equal(sv.altMiniFt, 2700);
        assert.equal(sv.conflit, true);
    });
});
