import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    altitudeMiniObstacleFt, obstaclesPresSegment, grouperObstacles, evaluerObstacles, _resetObstaclesMemo, MARGE_OBSTACLE_AGGLO_FT,
} from '../js/obstacles-route.js';
import { evaluerSurvols, _resetAgglomerationsCache } from '../js/agglomerations.js';
import { evaluerObstaclesPlan, etiquetteObstacleHtml, renderObstacleSection } from '../js/obstacles-route-ui.js';
import { P, ROUTE, planNuit } from './aide-nuit.mjs';
import { Element } from './aide-dom.mjs';

// 0.001° de latitude ≈ 111 m
const obs = (lat, lon, elevFt, cat = 1, type = 'Pylône') => ({ cat, lat, lon, hFt: 300, elevFt, lgt: 0, name: '', type });
const A = { lat: 48.5, lon: 0.9 }, B = { lat: 48.5, lon: 1.1 };

describe('obstacles sous la route', () => {
    beforeEach(() => _resetObstaclesMemo());

    test('SERA.5005 f) [R187] : altitude mini = sommet + 500 ft, + 1 000 ft en agglomération, arrondie à la centaine supérieure', () => {
        assert.equal(altitudeMiniObstacleFt(1234), 1800);
        assert.equal(altitudeMiniObstacleFt(1234, MARGE_OBSTACLE_AGGLO_FT), 2300);
        assert.equal(altitudeMiniObstacleFt(1210), 1800);
        assert.equal(altitudeMiniObstacleFt(1300), 1800);
        assert.equal(altitudeMiniObstacleFt(1301), 1900);
        assert.equal(altitudeMiniObstacleFt(1300, MARGE_OBSTACLE_AGGLO_FT), 2300);
        assert.equal(altitudeMiniObstacleFt(1301, MARGE_OBSTACLE_AGGLO_FT), 2400);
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

describe('obstacles sous la route, de jour et de nuit', () => {
    beforeEach(() => _resetObstaclesMemo());
    const MONTAGNE = { bande: [...ROUTE, { ...P(20, 3), elevFt: 3500 }] };
    const obstacle = (x, topFt) => { const { lat, lon } = P(x, 0); return obs(lat, lon, topFt); };
    const nuit = (altFt, options) => ({ ...planNuit(altFt, options), isNight: true });
    const jour = (altFt) => ({ ...nuit(altFt), isNight: false, nuit: null, clearanceRegFt: 1000 });
    const evaluer = async (plan, ...obstacles) => (await evaluerObstaclesPlan(plan, async () => obstacles)).legs
        .flatMap(l => l.groupes.map(g => [l.margeFt, g.altMiniFt, g.conflit]));
    const lisible = (html) => { const boite = new Element('div'); boite.innerHTML = html; return boite.textContent.replace(/\s+/g, ' ').replace(/&nbsp;/g, ' '); };

    test('FRA.5005 c) 5) [R187] : de nuit en plaine, sommet + 1 500 ft', async () => {
        assert.deepEqual(await evaluer(nuit(2500), obstacle(20, 1500)), [[1500, 3000, true]]);
        assert.deepEqual(await evaluer(nuit(3000), obstacle(20, 1500)), [[1500, 3000, false]]);
    });

    test('FRA.5005 c) 5) [R187] : de nuit en zone montagneuse, sommet + 2 000 ft', async () => {
        assert.deepEqual(await evaluer(nuit(5700, MONTAGNE), obstacle(20, 4000)), [[2000, 6000, true]]);
        assert.deepEqual(await evaluer(nuit(6000, MONTAGNE), obstacle(20, 4000)), [[2000, 6000, false]]);
    });

    test('SERA.5005 f) 2) [R187] : de jour, sommet + 500 ft ; la même route passée de nuit est recalculée', async () => {
        assert.deepEqual(await evaluer(jour(2500), obstacle(20, 1500)), [[500, 2000, false]]);
        assert.deepEqual(await evaluer(nuit(2500), obstacle(20, 1500)), [[1500, 3000, true]]);
    });

    const branches = (finsBranches, options) => {
        const [a, b, c] = [0, 10, 40].map(x => ({ icao: `W${x}`, ...P(x, 0) }));
        const plan = nuit(5700, options);
        return { ...plan, waypoints: [a, b, c], legs: [{ from: a, to: b, cruiseAltFt: 3000 }, { from: b, to: c, cruiseAltFt: 5700 }],
            elevationProfile: { ...plan.elevationProfile, finsBranches } };
    };

    test('FRA.5005 c) 5) [R187] : de nuit, chaque branche a sa marge ; branches non repérées, la plus sévère', async () => {
        const deux = [obstacle(7, 1200), obstacle(20, 4000)];
        assert.deepEqual(await evaluer(branches([0.25, 1], MONTAGNE), ...deux), [[1500, 2700, false], [2000, 6000, true]]);
        assert.deepEqual((await evaluer(branches(undefined, MONTAGNE), ...deux)).map(([marge]) => marge), [2000, 2000]);
    });

    test('FRA.5005 c) 5) [R187] : étiquette de la carte, marge et référence de nuit ou de jour, FR et EN', async () => {
        for (const [plan, top, fr, en] of [
            [nuit(2500), 1500, '1 500 ft au-dessus du sommet (FRA.5005 c) 5)), ou contourner à plus de 8 km.', '1 500 ft above the top (FRA.5005 c) 5)), or route around by more than 8 km.'],
            [nuit(5700, MONTAGNE), 4000, '2 000 ft au-dessus du sommet (FRA.5005 c) 5)), ou contourner à plus de 8 km.', '2 000 ft above the top (FRA.5005 c) 5)), or route around by more than 8 km.'],
            [jour(1900), 1500, '500 ft au-dessus du sommet (SERA.5005 f) 2)), ou contourner.', '500 ft above the top (SERA.5005 f) 2)), or route around.'],
        ]) {
            const { conflits: [g] } = await evaluerObstaclesPlan(plan, async () => [obstacle(20, top)]);
            const [texteFr, texteEn] = [true, false].map(isFr => lisible(etiquetteObstacleHtml(g, g.leg, isFr)));
            assert.ok(texteFr.includes(fr), texteFr);
            assert.ok(texteEn.includes(en), texteEn);
            assert.ok(texteFr.includes(`Monter à ${g.altMiniFt.toLocaleString('fr-FR').replace(/\s/g, ' ')} ft`), texteFr);
        }
    });

    test('FRA.5005 c) 5) [R187] : bloc du planificateur, marge réelle dans l\'alerte et altitude proposée par « Monter »', async () => {
        const afficher = async (plan, isFr, ...obstacles) => {
            _resetObstaclesMemo();
            await evaluerObstaclesPlan(plan, async () => obstacles);
            const boite = new Element('div');
            await renderObstacleSection(boite, plan, isFr);
            const montees = [...boite.descendants()].map(e => e.attributs['data-climb']).filter(Boolean);
            return { texte: boite.textContent.replace(/\s+/g, ' '), montees };
        };
        const plaine = await afficher(nuit(2500), true, obstacle(20, 1500));
        assert.match(plaine.texte, /1 obstacle à moins de 1 500 ft sous la croisière — montez ou contournez à plus de 8 km\./);
        assert.deepEqual(plaine.montees, ['0:3000']);
        const deux = await afficher(branches([0.25, 1], MONTAGNE), true, obstacle(7, 2000), obstacle(20, 4000));
        assert.match(deux.texte, /2 obstacles à moins de 1 500 ou 2 000 ft sous la croisière/);
        assert.deepEqual(deux.montees, ['0:3500', '1:6000']);
        const anglais = await afficher(branches([0.25, 1], MONTAGNE), false, obstacle(7, 2000), obstacle(20, 4000));
        assert.match(anglais.texte, /2 obstacles less than 1 500 or 2 000 ft below cruise — climb or route around by more than 8 km\./);
        const deJour = await afficher(jour(1900), true, obstacle(20, 1500));
        assert.match(deJour.texte, /1 obstacle à moins de 500 ft sous la croisière — montez ou contournez\./);
        assert.deepEqual(deJour.montees, ['0:2000']);
        assert.match((await afficher(jour(2500), true, obstacle(20, 1500))).texte, /1 survolé\(s\) avec la marge/);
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
