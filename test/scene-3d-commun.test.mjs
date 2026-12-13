import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { repereLocal, hauteurScene, decouperConvexe, anneauxEspace, limitesEspaceFt, prisme, grilleRelief, trierFaces } from '../js/scene-3d-commun.js';
import { camera } from '../js/manche-a-air.js';

const aire = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

describe('scène 3D : repère local', () => {
    test('l\'origine donne [0, 0] et 1° de latitude vaut environ 111,2 km', () => {
        const r = repereLocal(45, 2);
        assert.deepEqual(r.versXY(45, 2), [0, 0]);
        const [, y] = r.versXY(46, 2);
        assert.ok(Math.abs(y - 111.2) < 0.5);
    });
    test('aller-retour lat/lon', () => {
        const r = repereLocal(45, 2);
        const [x, y] = r.versXY(45.3, 2.4);
        const p = r.versLatLon(x, y);
        assert.ok(Math.abs(p.lat - 45.3) < 1e-9 && Math.abs(p.lon - 2.4) < 1e-9);
    });
    test('hauteurScene : ft vers km avec exagération', () => {
        assert.ok(Math.abs(hauteurScene(1000, 5) - 1.524) < 1e-9);
    });
});

describe('scène 3D : découpage convexe', () => {
    const carre = (a, b) => [[a, a], [b, a], [b, b], [a, b]];
    test('carré 0–10 coupé par carré 5–15 : aire 25', () => {
        assert.ok(Math.abs(aire(decouperConvexe(carre(0, 10), carre(5, 15))) - 25) < 1e-9);
    });
    test('polygone hors fenêtre : vide', () => {
        assert.deepEqual(decouperConvexe(carre(0, 2), carre(5, 15)), []);
    });
});

describe('scène 3D : anneaux d\'un espace', () => {
    const r = repereLocal(45, 2);
    test('cercle de rayon {value: 9.26} km : 48 sommets à 9,26 km du centre', () => {
        const a = anneauxEspace({ geometry: { type: 'Point', coordinates: [2, 45] }, radius: { value: 9.26 } }, r);
        assert.equal(a.length, 1);
        assert.equal(a[0].length, 48);
        for (const [x, y] of a[0]) assert.ok(Math.abs(Math.hypot(x, y) - 9.26) < 0.1);
    });
    test('MultiPolygon de deux polygones : deux anneaux', () => {
        const poly = o => [[[o, 45], [o + 0.1, 45], [o + 0.1, 45.1], [o, 45.1], [o, 45]]];
        const a = anneauxEspace({ geometry: { type: 'MultiPolygon', coordinates: [poly(2), poly(3)] } }, r);
        assert.equal(a.length, 2);
        assert.equal(a[0].length, 4);
    });
    test('géométrie absente : aucun anneau', () => {
        assert.deepEqual(anneauxEspace({}, r), []);
    });
});

describe('scène 3D : limites d\'un espace', () => {
    test('plancher ASFC ajouté au sol, plafond en FL', () => {
        const as = { lowerLimit: { value: 1000, unit: 1, ref: 'ASFC' }, upperLimit: { value: 65, unit: 6 } };
        assert.deepEqual(limitesEspaceFt(as, 500), { bas: 1500, haut: 6500 });
    });
    test('plafond absent ou sous le plancher : null', () => {
        assert.equal(limitesEspaceFt({ lowerLimit: { value: 1000, unit: 1 } }, 0), null);
        assert.equal(limitesEspaceFt({ lowerLimit: { value: 65, unit: 6 }, upperLimit: { value: 3000, unit: 1 } }, 0), null);
    });
});

describe('scène 3D : prisme', () => {
    test('carré : 4 murs, dessus à hautZ, dessous', () => {
        const p = prisme([[0, 0], [1, 0], [1, 1], [0, 1]], 0, 2);
        assert.equal(p.faces.length, 6);
        assert.ok(p.dessus.every(s => s[2] === 2));
        assert.ok(p.dessous.every(s => s[2] === 0));
    });
    test('plancher qui suit le relief', () => {
        const p = prisme([[0, 0], [1, 0], [1, 1], [0, 1]], (x, y) => x + y, 5);
        assert.deepEqual(p.dessous.map(s => s[2]).sort(), [0, 1, 1, 2]);
    });
});

describe('scène 3D : grille de relief', () => {
    test('3 × 3 sommets : 9 sommets, 4 facettes, altitude moyenne en ft', () => {
        const g = grilleRelief(3, 3, [0, 0], [1, 0], [0, 1], Array(9).fill(0.3048));
        assert.equal(g.sommets.length, 9);
        assert.equal(g.facettes.length, 4);
        assert.ok(Math.abs(g.facettes[0].altMoyFt - 1000) < 1e-6);
        assert.deepEqual(g.sommets[5], [2, 1, 0.3048]);
    });
});

describe('scène 3D : tri des faces', () => {
    test('la face la plus loin sort en premier', () => {
        const cam = camera({ azimut: 0, elevation: 0, distance: 10, cible: [0, 0, 0] });
        const proche = { id: 'proche', points3D: [[0, -3, 0], [1, -3, 0], [0, -3, 1]] };
        const loin = { id: 'loin', points3D: [[0, 5, 0], [1, 5, 0], [0, 5, 1]] };
        const t = trierFaces([proche, loin], cam);
        assert.deepEqual(t.map(f => f.id), ['loin', 'proche']);
        assert.ok(t[0].profondeur > t[1].profondeur);
    });
});
