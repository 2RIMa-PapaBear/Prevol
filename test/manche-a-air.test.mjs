import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    bouffeeRafale,
    anneauxGonfles, profilManche, ventAnime, geometrieManche, camera, projeter, construireScene,
    NB_SEGMENTS, HAUTEUR_MAT, piedManche, ECART_PISTE, anneauxLisses, SOUS_ANNEAUX,
} from '../js/manche-a-air.js';
import { legendeManche } from '../js/manche-a-air-ui.js';

describe('manche à air : anneaux gonflés (5 kt par anneau)', () => {
    test('5, 10, 15, 20, 25 kt → 1 à 5 anneaux', () => {
        assert.deepEqual([5, 10, 15, 20, 25].map(anneauxGonfles), [1, 2, 3, 4, 5]);
    });
    test('au-delà de 25 kt, la manche reste à 5 anneaux', () => {
        assert.equal(anneauxGonfles(40), 5);
    });
    test('vent calme, nul ou illisible → 0 anneau', () => {
        assert.equal(anneauxGonfles(0), 0);
        assert.equal(anneauxGonfles(4), 0);
        assert.equal(anneauxGonfles(null), 0);
        assert.equal(anneauxGonfles('abc'), 0);
    });
});

describe('manche à air : profil', () => {
    test('25 kt : tous les tronçons gonflés et à l\'horizontale', () => {
        const p = profilManche(25);
        assert.equal(p.length, NB_SEGMENTS);
        assert.ok(p.every(s => s.gonflage === 1 && s.inclinaison === 0));
    });
    test('10 kt : deux tronçons à l\'horizontale, la queue retombe de plus en plus', () => {
        const p = profilManche(10);
        assert.deepEqual(p.slice(0, 2).map(s => s.inclinaison), [0, 0]);
        assert.ok(p[2].inclinaison > 0 && p[3].inclinaison > p[2].inclinaison);
    });
    test('vent calme : manche pendante, tous les tronçons dégonflés', () => {
        const p = profilManche(0);
        assert.ok(p.every(s => s.gonflage === 0));
        assert.ok(p[NB_SEGMENTS - 1].inclinaison >= 80);
    });
    test('plus de vent, jamais plus d\'affaissement', () => {
        for (let v = 0; v < 30; v++) {
            const a = profilManche(v), b = profilManche(v + 1);
            a.forEach((s, i) => assert.ok(b[i].inclinaison <= s.inclinaison));
        }
    });
});

describe('manche à air : géométrie 3D', () => {
    const queue = g => g.anneaux[g.anneaux.length - 1].centre;
    test('vent du 270° : la manche s\'étire vers l\'est, sous le vent', () => {
        const g = geometrieManche(25, 270, 0);
        const [x, y] = queue(g);
        assert.ok(x > 3 && Math.abs(y) < 0.5);
    });
    test('vent du 360° : la manche s\'étire vers le sud', () => {
        const [x, y] = queue(geometrieManche(25, 360, 0));
        assert.ok(y < -3 && Math.abs(x) < 0.5);
    });
    test('25 kt : la queue reste à la hauteur du mât', () => {
        const z = queue(geometrieManche(25, 270, 0))[2];
        assert.ok(Math.abs(z - HAUTEUR_MAT) < 0.3);
    });
    test('vent calme : la queue pend sous l\'entrée', () => {
        const z = queue(geometrieManche(0, 270, 0))[2];
        assert.ok(z < HAUTEUR_MAT - 2);
    });
    test('un anneau par tronçon, plus l\'entrée', () => {
        assert.equal(geometrieManche(12, 90).anneaux.length, NB_SEGMENTS + 1);
    });
});

describe('manche à air : vent animé', () => {
    test('vent sans rafale ni variation : direction proche du vent publié', () => {
        for (let t = 0; t < 30; t += 0.7) {
            const e = ventAnime({ dir: 240, speed: 10 }, t);
            assert.ok(Math.abs(e.direction - 240) <= 4.01);
            assert.ok(e.vitesse >= 9.5 && e.vitesse <= 10.5);
        }
    });
    test('rafales : la vitesse reste entre le vent moyen et la rafale', () => {
        let max = 0;
        for (let t = 0; t < 60; t += 0.1) {
            const e = ventAnime({ dir: 240, speed: 15, gust: 25 }, t);
            assert.ok(e.vitesse >= 15 * 0.96 && e.vitesse <= 25 * 1.04);
            max = Math.max(max, e.vitesse);
        }
        assert.ok(max > 22);
    });
    test('vent variable 200V280 : la direction reste dans le secteur', () => {
        for (let t = 0; t < 60; t += 0.5) {
            const d = ventAnime({ dir: 240, speed: 8, varFrom: 200, varTo: 280 }, t).direction;
            assert.ok(d >= 199.9 && d <= 280.1);
        }
    });
    test('secteur à cheval sur le nord 340V020 : direction dans le secteur', () => {
        for (let t = 0; t < 60; t += 0.5) {
            const d = ventAnime({ dir: 0, speed: 8, varFrom: 340, varTo: 20 }, t).direction;
            assert.ok(d >= 339.9 || d <= 20.1);
        }
    });
});

describe('manche à air : projection et scène', () => {
    const cam = camera({ azimut: 0, elevation: 20, distance: 10, cible: [0, 0, 1.5], focale: 260, cx: 130, cy: 75 });
    test('la cible se projette au centre', () => {
        const p = projeter([0, 0, 1.5], cam);
        assert.ok(Math.abs(p.x - 130) < 1e-9 && Math.abs(p.y - 75) < 1e-9);
    });
    test('vue vers le nord : l\'est est à droite, le haut est en haut', () => {
        assert.ok(projeter([1, 0, 1.5], cam).x > 130);
        assert.ok(projeter([0, 0, 3], cam).y < 75);
    });
    test('scène triée du plus loin au plus proche, toile rouge et blanche', () => {
        const s = construireScene(geometrieManche(15, 270, 0), cam, { capPiste: 90 });
        const p = s.elements.map(e => e.profondeur);
        assert.deepEqual(p, [...p].sort((a, b) => b - a));
        const segments = new Set(s.elements.filter(e => e.type === 'toile').map(e => e.segment));
        assert.equal(segments.size, NB_SEGMENTS);
        assert.ok(s.elements.some(e => e.type === 'mat'));
        assert.equal(s.piste.length, 4);
        assert.deepEqual(s.cardinaux.map(c => c.lettre), ['N', 'E', 'S', 'O']);
    });
    test('sans piste retenue, pas de piste au sol', () => {
        assert.equal(construireScene(geometrieManche(15, 270, 0), cam).piste, null);
    });
});

describe('manche à air : vue nord en haut, comme la rose des vents', () => {
    const cam = camera({ azimut: 0, elevation: 26, cible: [0, 0, 1.9], cx: 0, cy: 0 });
    const queue = dir => projeter(geometrieManche(25, dir, 0).anneaux[NB_SEGMENTS].centre, cam);
    const entree = dir => projeter(geometrieManche(25, dir, 0).anneaux[0].centre, cam);
    test('vent d\'ouest : la manche pointe à droite de l\'écran', () => {
        assert.ok(queue(270).x - entree(270).x > 40);
    });
    test('vent d\'est : la manche pointe à gauche de l\'écran', () => {
        assert.ok(entree(90).x - queue(90).x > 40);
    });
    test('vent du sud : la manche pointe vers le haut de l\'écran, au loin', () => {
        assert.ok(queue(180).y < entree(180).y && queue(180).profondeur > entree(180).profondeur);
    });
    test('vent du nord : la manche vient vers le spectateur', () => {
        assert.ok(queue(360).y > entree(360).y && queue(360).profondeur < entree(360).profondeur);
    });
    test('le N du sol est en haut de l\'écran, le S en bas', () => {
        const s = construireScene(geometrieManche(10, 270, 0), cam);
        const lettre = l => s.cardinaux.find(c => c.lettre === l);
        assert.ok(lettre('N').y < lettre('S').y && lettre('E').x > lettre('O').x);
    });
});

describe('manche à air : plantée à côté de la piste', () => {
    const distanceAxe = (pied, cap) => {
        const c = cap * Math.PI / 180;
        return Math.abs(pied[0] * Math.cos(c) - pied[1] * Math.sin(c));
    };
    test('sans piste, la manche est au centre', () => {
        assert.deepEqual(piedManche(null), [0, 0]);
    });
    test('quelle que soit la piste, le mât est hors de la piste, à ECART_PISTE de l\'axe', () => {
        for (const cap of [40, 90, 220, 260, 360]) {
            assert.ok(Math.abs(distanceAxe(piedManche(cap), cap) - ECART_PISTE) < 1e-9, `piste ${cap}`);
        }
    });
    test('piste 36 : le mât est à gauche du pilote à l\'atterrissage, donc à l\'ouest', () => {
        assert.ok(piedManche(360)[0] < -1);
    });
    test('la manche suit son mât déplacé', () => {
        const g = geometrieManche(25, 270, 0, [-1.2, 0.5]);
        assert.deepEqual(g.pied, [-1.2, 0.5]);
        assert.ok(Math.abs(g.anneaux[0].centre[1] - 0.5) < 1e-9);
    });
});

describe('manche à air : taille réglable (vue depuis le seuil)', () => {
    test('à taille 0,35, mât et manche sont réduits dans la même proportion', () => {
        const pleine = geometrieManche(25, 270, 0), petite = geometrieManche(25, 270, 0, [0, 0], 0.35);
        assert.ok(Math.abs(petite.mat - pleine.mat * 0.35) < 1e-9);
        const longueur = g => g.anneaux[NB_SEGMENTS].centre[0] - g.anneaux[0].centre[0];
        assert.ok(Math.abs(longueur(petite) - longueur(pleine) * 0.35) < 1e-9);
        assert.ok(Math.abs(petite.anneaux[0].rayon - pleine.anneaux[0].rayon * 0.35) < 1e-9);
    });
});

describe('manche à air : légende', () => {
    test('calme', () => {
        assert.equal(legendeManche({ speed: 0 }, true), 'Vent calme : manche pendante');
        assert.equal(legendeManche({ speed: 0 }, false), 'Calm wind: windsock hanging');
    });
    test('1 anneau au singulier, rafale en flèche', () => {
        assert.equal(legendeManche({ speed: 6 }, true), '1 anneau gonflé');
        assert.equal(legendeManche({ speed: 10, gust: 22 }, true), '2 → 4 anneaux gonflés en rafale');
        assert.equal(legendeManche({ speed: 10, gust: 22 }, false), '2 → 4 rings inflated in gusts');
    });
});

describe('manche : intensité de la bouffée', () => {
    test('0 au vent moyen, 1 à la rafale, bornée', () => {
        assert.equal(bouffeeRafale({ speed: 10, gust: 20 }, 10), 0);
        assert.equal(bouffeeRafale({ speed: 10, gust: 20 }, 15), 0.5);
        assert.equal(bouffeeRafale({ speed: 10, gust: 20 }, 25), 1);
        assert.equal(bouffeeRafale({ speed: 10, gust: 20 }, 5), 0);
    });
    test('sans rafale : toujours 0', () => {
        assert.equal(bouffeeRafale({ speed: 10 }, 14), 0);
        assert.equal(bouffeeRafale({ speed: 10, gust: 8 }, 14), 0);
    });
});

describe('manche à air lissée', () => {
    test('chaque tronçon est redécoupé, les anneaux d\'origine sont conservés', () => {
        const geo = geometrieManche(12, 250, 0.4);
        const l = anneauxLisses(geo.anneaux);
        assert.equal(l.length, NB_SEGMENTS * SOUS_ANNEAUX + 1);
        geo.anneaux.forEach((a, i) => a.centre.forEach((v, c) => assert.ok(Math.abs(l[i * SOUS_ANNEAUX].centre[c] - v) < 1e-9)));
        assert.deepEqual([...new Set(l.map(a => a.segment))], Array.from({ length: NB_SEGMENTS }, (_, i) => i));
    });
    test('la courbe passe en douceur : pas de cassure entre deux tronçons', () => {
        const l = anneauxLisses(geometrieManche(8, 250, 0).anneaux);
        const pas = l.slice(1).map((a, i) => a.centre.map((v, c) => v - l[i].centre[c]));
        const angle = (u, v) => Math.acos(Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v))));
        const plusGrand = Math.max(...pas.slice(1).map((p, i) => angle(pas[i], p)));
        assert.ok(plusGrand < 20 * Math.PI / 180, `cassure de ${(plusGrand * 180 / Math.PI).toFixed(1)}°`);
    });
    test('rayon et gonflage passent progressivement d\'un anneau au suivant', () => {
        const geo = geometrieManche(12, 250, 0);
        const l = anneauxLisses(geo.anneaux);
        const a = geo.anneaux[0], b = geo.anneaux[1];
        assert.ok(Math.abs(l[SOUS_ANNEAUX / 2].rayon - (a.rayon + b.rayon) / 2) < 1e-9);
        assert.ok(Math.abs(l[SOUS_ANNEAUX / 2].gonflage - (a.gonflage + b.gonflage) / 2) < 1e-9);
    });
});
