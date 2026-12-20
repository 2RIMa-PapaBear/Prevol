import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CheminEnregistre, dispositionNuages, rognerPolygone, cheminBoulee, cerclesBoulee } from '../js/nuages-formes.js';
import { indexerNuages, groupesCb } from '../js/cloud-section.js';

const niv = c => [{ hPa: 1000, altFt: 300, cover: c }, { hPa: 925, altFt: 2500, cover: c }, { hPa: 850, altFt: 4800, cover: 80 }, { hPa: 700, altFt: 10000, cover: 40 }];
const samples = [0, 0.25, 0.5, 0.75, 1].map((frac, i) => ({ frac, levels: niv(30 + i * 15), cape: i === 2 ? 1500 : 0, weatherCode: i === 2 ? 95 : 0 }));
const dispo = (s = samples) => {
    const plotW = 900, plotH = 300, x0 = 52;
    const yOf = ft => plotH * (1 - ft / 14000);
    return dispositionNuages({ index: indexerNuages(s), groupesCb: groupesCb(s), plotW, x0, xOf: f => x0 + f * plotW, yOf, padT: 0, plotH, creer: () => new CheminEnregistre() });
};

describe('formes de nuages partagées par la coupe 2D et la vue 3D', () => {
    test('dessin 2D figé : boules de nuage façon Windy, toute retouche des formes change cette empreinte', () => {
        const items = dispo();
        const empreinte = createHash('sha256').update(JSON.stringify(items.map(i => [i.p.ops, i.ombre.ops, i.ombreFoncee?.ops ?? null]))).digest('hex');
        assert.equal(empreinte, '39ed5f28807f1c6574f509cb149b0f1bb67d728db7e0ab1a5882610caabd5a95');
        assert.deepEqual(items.map(i => i.type), ['masse', 'masse', 'masse', 'masse', 'cb']);
    });
    test('pas de couverture, pas de nuage ; une couverture donne des formes', () => {
        const vide = [0, 0.5, 1].map(frac => ({ frac, levels: [{ hPa: 925, altFt: 2500, cover: 0 }, { hPa: 850, altFt: 5000, cover: 5 }] }));
        assert.ok(dispo(vide).every(i => i.p.sous.length === 0));
        const plein = [0, 0.5, 1].map(frac => ({ frac, levels: [{ hPa: 925, altFt: 2500, cover: 100 }] }));
        assert.ok(dispo(plein).some(i => i.p.sous.length > 0));
    });
    test('boule de nuage : posée sur sa base, à la hauteur demandée ; la tour monte plus haut', () => {
        const p = new CheminEnregistre();
        cheminBoulee(p, 10, 40, 100, 25);
        assert.equal(p.sous.length, 4);
        assert.ok(p.sous.every(s => s.length >= 3));
        const ys = p.sous.flat().map(([, y]) => y);
        assert.ok(Math.abs(Math.max(...ys) - 100) < 0.5);
        assert.ok(Math.abs(Math.min(...ys) - 75) < 0.5);
        const b = cerclesBoulee(0, 0, 40), t = cerclesBoulee(0, 0, 40, true);
        assert.ok(t.hauteur > b.hauteur * 1.5 && t.cercles.length > b.cercles.length);
    });
    test('rognage au cadre du graphique : rien ne dépasse', () => {
        const poly = [[-10, 50], [50, -20], [120, 50], [50, 130]];
        const r = rognerPolygone(poly, 0, 0, 100, 100);
        assert.ok(r.length >= 3);
        r.forEach(([x, y]) => assert.ok(x >= -1e-9 && x <= 100 + 1e-9 && y >= -1e-9 && y <= 100 + 1e-9));
        assert.deepEqual(rognerPolygone([[200, 200], [300, 200], [300, 300]], 0, 0, 100, 100), []);
        assert.deepEqual(rognerPolygone([[10, 10], [20, 10], [20, 20]], 0, 0, 100, 100).length, 3);
    });
});
