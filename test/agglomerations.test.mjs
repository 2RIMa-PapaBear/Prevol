import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    classeAgglo, hauteurMiniM, altitudeMiniFt, decodeAnneau, expandItem, cellKeysForBbox,
    survolsBranche, routeLegsOf, evaluerSurvols, loadAgglomerations, _resetAgglomerationsCache,
} from '../js/agglomerations.js';

// Carré d'environ 1,1 km de côté centré sur (48.5, 1.0)
const carre = (id, nom, largeurM, lat = 48.5, lon = 1.0, d = 0.005) => ({
    id, nom, largeurM, km2: 1, bbox: [lat - d, lon - d * 1.5, lat + d, lon + d * 1.5],
    rings: [[[lat - d, lon - d * 1.5], [lat - d, lon + d * 1.5], [lat + d, lon + d * 1.5], [lat + d, lon - d * 1.5]]],
});
const enc = (pts) => {
    const out = []; let plon = 0, plat = 0;
    for (const [lat, lon] of pts) {
        const x = Math.round(lon * 1e4), y = Math.round(lat * 1e4);
        out.push(x - plon, y - plat); plon = x; plat = y;
    }
    return out;
};

describe('survol des agglomérations', () => {
    beforeEach(() => _resetAgglomerationsCache());

    test('classes et hauteurs selon la largeur (seuils 1 200 / 3 600 m), multi/turbine', () => {
        assert.equal(classeAgglo(1199), 'petite');
        assert.equal(classeAgglo(1200), 'moyenne');
        assert.equal(classeAgglo(3600), 'moyenne');
        assert.equal(classeAgglo(3601), 'grande');
        assert.equal(hauteurMiniM(800), 500);
        assert.equal(hauteurMiniM(800, true), 1000);
        assert.equal(hauteurMiniM(2000), 1000);
        assert.equal(hauteurMiniM(2000, true), 1000);
        assert.equal(hauteurMiniM(5000), 1500);
    });

    test('altitude mini = sol + hauteur, arrondie à la centaine supérieure', () => {
        assert.equal(altitudeMiniFt(358, 1000), 3700);
        assert.equal(altitudeMiniFt(0, 500), 1700);
        assert.equal(altitudeMiniFt(554, 1500), 5500);
    });

    test('décodage des anneaux différentiels au 1e-4 et des cellules', () => {
        const pts = [[48.1234, 1.5], [48.13, 1.51], [48.12, 1.52]];
        assert.deepEqual(decodeAnneau(enc(pts)), pts);
        const it = expandItem([7, 'Dreux', 4088, 12.3, [48.7, 1.3, 48.8, 1.4], [enc(pts)]]);
        assert.equal(it.nom, 'Dreux');
        assert.deepEqual(it.rings[0], pts);
        assert.deepEqual(cellKeysForBbox(47.5, -0.5, 48.2, 1.1), ['47_-1', '47_0', '47_1', '48_-1', '48_0', '48_1']);
    });

    test('branche : survol dedans et à moins de 600 m, rien au-delà', () => {
        const ag = [carre(1, 'Dedans', 1100)];
        const traverse = survolsBranche({ lat: 48.5, lon: 0.9 }, { lat: 48.5, lon: 1.1 }, ag);
        assert.equal(traverse.length, 1);
        assert.equal(traverse[0].nom, 'Dedans');
        assert.equal(traverse[0].hauteurM, 500);
        assert.ok(traverse[0].points.length >= 1 && traverse[0].points.length <= 40);
        // bord nord à 48.505 ; 400 m au nord ≈ +0.0036°, 900 m ≈ +0.0081°
        assert.equal(survolsBranche({ lat: 48.5086, lon: 0.9 }, { lat: 48.5086, lon: 1.1 }, ag).length, 1);
        assert.equal(survolsBranche({ lat: 48.5131, lon: 0.9 }, { lat: 48.5131, lon: 1.1 }, ag).length, 0);
    });

    test('branche : exclusion de 3 704 m autour des aérodromes de la route, ordre de survol', () => {
        const ag = [carre(1, 'Près du terrain', 2000, 48.5, 1.0), carre(2, 'Plus loin', 2000, 48.5, 1.3)];
        const legs = { from: { lat: 48.5, lon: 1.01 }, to: { lat: 48.5, lon: 1.5 } };
        const sans = survolsBranche(legs.from, legs.to, ag);
        assert.deepEqual(sans.map(s => s.nom), ['Près du terrain', 'Plus loin']);
        const avec = survolsBranche(legs.from, legs.to, ag, { exclusions: [{ lat: 48.5, lon: 1.01 }] });
        assert.deepEqual(avec.map(s => s.nom), ['Plus loin']);
    });

    test('routeLegsOf : plan simple et multi-branches', () => {
        const simple = routeLegsOf({ from: { icao: 'A', lat: 1, lon: 2 }, to: { icao: 'B', lat: 3, lon: 4 }, cruiseAltFt: 2500 });
        assert.deepEqual(simple.map(l => l.altFt), [2500]);
        const multi = routeLegsOf({ cruiseAltFt: 2500, legs: [
            { from: { lat: 1, lon: 1 }, to: { lat: 2, lon: 2 }, cruiseAltFt: 3000 },
            { from: { lat: 2, lon: 2 }, to: { lat: 3, lon: 3 } },
        ] });
        assert.deepEqual(multi.map(l => l.altFt), [3000, 2500]);
        assert.deepEqual(routeLegsOf(null), []);
    });

    test('évaluation : sol max des points survolés, conflit si altitude de branche insuffisante', async () => {
        const ag = [carre(1, 'Ville', 4000)];
        const legs = [
            { from: { lat: 48.5, lon: 0.9 }, to: { lat: 48.5, lon: 1.1 }, altFt: 2500 },
            { from: { lat: 48.5, lon: 1.1 }, to: { lat: 48.5, lon: 0.9 }, altFt: 6000 },
        ];
        const r = await evaluerSurvols(legs, { load: async () => ag, elevations: async pts => pts.map((_, i) => 100 + i) });
        const sv = r.legs[0].survols[0];
        assert.equal(sv.hauteurM, 1500);
        assert.equal(sv.solFt, Math.round((100 + sv.points.length - 1) * 3.28084));
        assert.equal(sv.altMiniFt, altitudeMiniFt(sv.solFt, 1500));
        assert.equal(sv.conflit, true);
        assert.equal(r.legs[1].survols[0].conflit, false);
        assert.equal(r.conflits.length, 1);
        assert.equal(r.conflits[0].legIdx, 0);
    });

    test('évaluation : relief indisponible → pas de conflit affirmé, altitude mini inconnue', async () => {
        const r = await evaluerSurvols([{ from: { lat: 48.5, lon: 0.9 }, to: { lat: 48.5, lon: 1.1 }, altFt: 1000 }],
            { load: async () => [carre(1, 'Ville', 800)], elevations: async () => { throw new Error('hors ligne'); } });
        const sv = r.legs[0].survols[0];
        assert.equal(sv.solFt, null);
        assert.equal(sv.altMiniFt, null);
        assert.equal(sv.conflit, false);
    });

    test('chargement : seules les cellules de l’index sont lues, doublons à cheval fusionnés', async () => {
        const lus = [];
        const item = [5, 'À cheval', 1500, 2, [48.9, 0.9, 49.1, 1.1], [enc([[48.9, 0.9], [49.1, 0.9], [49.1, 1.1]])]];
        const files = {
            'data/agglomerations/index.json': { cells: { '48_0': 1, '48_1': 1, '49_1': 1 } },
            'data/agglomerations/48_0.json': { items: [item] },
            'data/agglomerations/48_1.json': { items: [item, [6, 'Autre', 900, 1, [48.5, 1.5, 48.6, 1.6], []]] },
            'data/agglomerations/49_1.json': { items: [item] },
        };
        const fetchFn = async (u) => { lus.push(u); return files[u] ? { ok: true, json: async () => files[u] } : { ok: false, status: 404 }; };
        const ags = await loadAgglomerations([48.2, 0.5, 49.5, 1.5], fetchFn);
        assert.deepEqual(ags.map(a => a.id).sort(), [5, 6]);
        assert.ok(!lus.includes('data/agglomerations/49_0.json'), 'cellule absente de l’index demandée');
        await loadAgglomerations([48.2, 0.5, 49.5, 1.5], fetchFn);
        assert.equal(lus.length, 4, 'cellules relues au lieu du cache');
    });
});
