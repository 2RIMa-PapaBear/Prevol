import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CheminEnregistre, dispositionNuages, rognerPolygone, cheminCumulus, cheminCouche } from '../js/nuages-formes.js';
import { indexerNuages, groupesCb } from '../js/cloud-section.js';

const niv = c => [{ hPa: 1000, altFt: 300, cover: c }, { hPa: 925, altFt: 2500, cover: c }, { hPa: 850, altFt: 4800, cover: 80 }, { hPa: 700, altFt: 10000, cover: 40 }];
const samples = [0, 0.25, 0.5, 0.75, 1].map((frac, i) => ({ frac, levels: niv(30 + i * 15), cape: i === 2 ? 1500 : 0, weatherCode: i === 2 ? 95 : 0 }));
const dispo = (s = samples) => {
    const plotW = 900, plotH = 300, x0 = 52;
    const yOf = ft => plotH * (1 - ft / 14000);
    return dispositionNuages({ index: indexerNuages(s), groupesCb: groupesCb(s), plotW, x0, xOf: f => x0 + f * plotW, yOf, padT: 0, plotH, creer: () => new CheminEnregistre() });
};

describe('formes de nuages partagées par la coupe 2D et la vue 3D', () => {
    test('dessin 2D inchangé : les instructions de tracé restent celles d\'avant l\'extraction', () => {
        const items = dispo();
        const empreinte = createHash('sha256').update(JSON.stringify(items.map(i => [i.p.ops, i.ombre.ops, i.ombreFoncee?.ops ?? null]))).digest('hex');
        assert.equal(empreinte, '55493c12c638e8ebe317be7370ea552ef9c33552af45ecd204243eb4899d6432');
        assert.deepEqual(items.map(i => i.type), ['masse', 'masse', 'masse', 'masse', 'cb']);
    });
    test('pas de couverture, pas de nuage ; une couverture donne des formes', () => {
        const vide = [0, 0.5, 1].map(frac => ({ frac, levels: [{ hPa: 925, altFt: 2500, cover: 0 }, { hPa: 850, altFt: 5000, cover: 5 }] }));
        assert.ok(dispo(vide).every(i => i.p.sous.length === 0));
        const plein = [0, 0.5, 1].map(frac => ({ frac, levels: [{ hPa: 925, altFt: 2500, cover: 100 }] }));
        assert.ok(dispo(plein).some(i => i.p.sous.length > 0));
    });
    test('couche et cumulus : sous-chemins fermés d\'au moins trois points', () => {
        const p = new CheminEnregistre(), o = new CheminEnregistre();
        cheminCouche(p, o, 10, 40, 100, 20, 3);
        cheminCumulus(p, o, 60, 40, 100, 20, 4);
        assert.ok(p.sous.length >= 2 && p.sous.every(s => s.length >= 3));
        assert.ok(o.sous.length >= 1);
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
