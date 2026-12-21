import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    formatEtiquetteEtape, placementEtiquetteEtape, rangEtiquetteDroite, decalageEtiquette, partVisibleSegment, PART_VISIBLE_MIN, regrouperProches, monteeGroupe,
    directionNomTerrain, directionNomPoint, directionOpposee,
} from '../js/map-placement.js';
import { blocEtapeLignes } from '../js/route-weather.js';

describe('étiquettes d\'étape', () => {
    test('le format suit la place disponible', () => {
        assert.equal(formatEtiquetteEtape(300, 10), 'ligne', 'longue et dans l\'axe');
        assert.equal(formatEtiquetteEtape(10, -300), 'ligne', 'longue et dans l\'axe, nord-sud');
        assert.equal(formatEtiquetteEtape(250, 200), 'bloc', 'longue mais en biais');
        assert.equal(formatEtiquetteEtape(100, 0), 'bloc');
        assert.equal(formatEtiquetteEtape(40, 10), 'cap', 'branche très courte');
        assert.equal(formatEtiquetteEtape(0, 0), 'cap', 'points confondus');
    });

    test('est-ouest : une étiquette sur deux dessus puis dessous', () => {
        assert.equal(placementEtiquetteEtape(100, 0, 0, 90, 37).direction, 'top');
        assert.equal(placementEtiquetteEtape(100, 0, 1, 90, 37).direction, 'bottom');
        assert.equal(placementEtiquetteEtape(100, 0, 2, 90, 37).direction, 'top');
    });

    test('nord-sud : une étiquette sur deux à droite puis à gauche', () => {
        assert.equal(placementEtiquetteEtape(0, 100, 0, 90, 37).direction, 'right');
        assert.equal(placementEtiquetteEtape(0, 100, 1, 90, 37).direction, 'left');
    });

    test('l\'écart grandit avec la pente, pour que la route ne passe pas sous l\'étiquette', () => {
        assert.deepEqual(placementEtiquetteEtape(100, 0, 0, 90, 37).offset, [0, -6]);
        assert.deepEqual(placementEtiquetteEtape(100, 50, 1, 90, 37).offset, [0, 28.5]);
        assert.deepEqual(placementEtiquetteEtape(0, 0, 0, 90, 37).offset, [0, -6], 'points confondus : pas de division par zéro');
    });

    test('bloc compact : cap, distance, temps, altitude', () => {
        const leg = { magHeading: 7, distanceNm: 66.4, legTimeMin: 38 };
        assert.deepEqual(blocEtapeLignes(leg, 2500), { cap: '007°', dist: '66NM', temps: "38'", alt: '2500ft' });
        assert.equal(blocEtapeLignes({ legTimeMin: 82 }, null).temps, '1h22');
        assert.deepEqual(blocEtapeLignes(null, null), { cap: null, dist: null, temps: null, alt: null });
    });
});

describe('décalage dans le cadre de la carte', () => {
    const cadre = { l: 328, h: 300 };
    test('rien à faire si l\'étiquette est libre', () => {
        assert.deepEqual(decalageEtiquette({ x: 100, y: 100, l: 92, h: 37 }, cadre), { dx: 0, dy: 0 });
    });
    test('revient dans le cadre', () => {
        assert.deepEqual(decalageEtiquette({ x: 280, y: 100, l: 92, h: 37 }, cadre), { dx: -48, dy: 0 });
        assert.deepEqual(decalageEtiquette({ x: -10, y: 100, l: 92, h: 37 }, cadre), { dx: 14, dy: 0 });
    });
    test('sort des boutons de la carte', () => {
        const boutons = [{ x: 286, y: 10, l: 38, h: 185 }];
        assert.deepEqual(decalageEtiquette({ x: 230, y: 100, l: 92, h: 37 }, cadre, boutons), { dx: -40, dy: 0 });
    });
    test('un bouton à une autre hauteur ne gêne pas', () => {
        const boutons = [{ x: 286, y: 10, l: 38, h: 50 }];
        assert.deepEqual(decalageEtiquette({ x: 230, y: 100, l: 92, h: 37 }, cadre, boutons), { dx: 0, dy: 0 });
    });
    test('ne retombe pas sur un autre obstacle en s\'écartant du premier', () => {
        const noms = [{ x: 118, y: 177, l: 60, h: 24 }, { x: 211, y: 197, l: 68, h: 24 }];
        const rect = { x: 150, y: 196, l: 92, h: 37 };
        const { dx, dy } = decalageEtiquette(rect, { l: 329, h: 320 }, noms, 1);
        const r = { x: rect.x + dx, y: rect.y + dy, l: rect.l, h: rect.h };
        for (const o of noms) {
            assert.ok(r.x + r.l <= o.x || o.x + o.l <= r.x || r.y + r.h <= o.y || o.y + o.h <= r.y, 'plus de chevauchement');
        }
        assert.ok(dy >= 0, 'reste sous sa route');
    });
    test('une étiquette ne repasse pas de l\'autre côté de sa route', () => {
        const obstacle = [{ x: 90, y: 110, l: 120, h: 30 }];
        assert.ok(decalageEtiquette({ x: 100, y: 100, l: 92, h: 37 }, cadre, obstacle, -1).dy <= 0);
        assert.ok(decalageEtiquette({ x: 100, y: 100, l: 92, h: 37 }, cadre, obstacle, 1).dy >= 0);
    });
    test('sans place de son côté de la route, passe de l\'autre', () => {
        const dessous = [{ x: 0, y: 150, l: 328, h: 150 }];
        const { dy } = decalageEtiquette({ x: 100, y: 140, l: 92, h: 37 }, cadre, dessous, 1);
        assert.ok(dy < 0);
    });
    test('sans place libre, reste simplement dans le cadre', () => {
        const mur = [{ x: 0, y: 0, l: 328, h: 300 }];
        assert.deepEqual(decalageEtiquette({ x: 280, y: 100, l: 92, h: 37 }, cadre, mur), { dx: -48, dy: 0 });
    });
});

describe('part visible d\'une branche', () => {
    const cadre = { l: 300, h: 300 };
    const part = (a, b, obstacles) => partVisibleSegment(a, b, cadre, obstacles);
    test('entièrement dans le cadre et sans obstacle', () => {
        assert.equal(part({ x: 10, y: 100 }, { x: 290, y: 100 }), 1);
    });
    test('à moitié hors du cadre', () => {
        const p = part({ x: 150, y: 100 }, { x: 450, y: 100 });
        assert.ok(p > 0.45 && p < 0.55);
        assert.ok(p <= PART_VISIBLE_MIN, 'l\'étiquette ne s\'affiche pas');
    });
    test('hors du cadre', () => {
        assert.equal(part({ x: 400, y: 100 }, { x: 500, y: 100 }), 0);
    });
    test('recouverte par des icônes', () => {
        const icones = [{ x: 100, y: 90, l: 150, h: 20 }];
        const p = part({ x: 100, y: 100 }, { x: 300, y: 100 }, icones);
        assert.ok(p <= PART_VISIBLE_MIN, 'trois quarts masqués : l\'étiquette ne s\'affiche pas');
    });
    test('une icône sur une longue branche ne suffit pas à masquer l\'étiquette', () => {
        const icone = [{ x: 140, y: 86, l: 28, h: 28 }];
        assert.ok(part({ x: 10, y: 100 }, { x: 290, y: 100 }, icone) > PART_VISIBLE_MIN);
    });
});

describe('regroupement des repères', () => {
    test('les repères proches forment un groupe, les autres restent seuls', () => {
        const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 200, y: 0 }, { x: 20, y: 0 }];
        assert.deepEqual(regrouperProches(pts, 30), [[0, 1, 3], [2]]);
    });
    test('chaque repère est dans un seul groupe, aucun n\'est perdu', () => {
        const pts = Array.from({ length: 30 }, (_, i) => ({ x: i * 11, y: i % 3 }));
        assert.deepEqual(regrouperProches(pts, 30).flat().sort((a, b) => a - b), pts.map((_, i) => i));
    });
    test('liste vide', () => {
        assert.deepEqual(regrouperProches([], 30), []);
    });
});

describe('montée d\'un groupe de repères', () => {
    test('prend l\'altitude mini la plus élevée', () => {
        const m = monteeGroupe([{ altMiniFt: 3400, legIdx: 0 }, { altMiniFt: 5300, legIdx: 0 }, { altMiniFt: 3500, legIdx: 0 }]);
        assert.equal(m.altFt, 5300);
        assert.equal(m.branches.length, 1, 'une seule montée pour une même branche');
    });
    test('monte toutes les branches du groupe', () => {
        const m = monteeGroupe([{ altMiniFt: 3400, legIdx: 0 }, { altMiniFt: 3700, legIdx: 1 }]);
        assert.equal(m.altFt, 3700);
        assert.deepEqual(m.branches.map(r => r.legIdx), [0, 1]);
    });
    test('ignore les repères sans altitude', () => {
        assert.equal(monteeGroupe([{ altMiniFt: null, legIdx: 0 }, undefined]), null);
        assert.equal(monteeGroupe([]), null);
    });
});

describe('noms de terrains', () => {
    test('départ ou arrivée : du côté opposé à la route', () => {
        assert.equal(directionNomTerrain(50, 5), 'left', 'route vers l\'est');
        assert.equal(directionNomTerrain(-50, 5), 'right', 'route vers l\'ouest');
        assert.equal(directionNomTerrain(5, 50), 'bottom', 'route vers le nord');
        assert.equal(directionNomTerrain(5, -50), 'top', 'route vers le sud');
    });
    test('point tournant sur une route droite : perpendiculaire à la route', () => {
        assert.equal(directionNomPoint([-50, 0], [50, 0]), 'top', 'est-ouest');
        assert.equal(directionNomPoint([0, -50], [0, 50]), 'right', 'nord-sud');
    });
    test('point tournant dans un virage : à l\'extérieur', () => {
        assert.equal(directionNomPoint([-50, 20], [50, 20]), 'bottom', 'voisins au nord');
        assert.equal(directionNomPoint([-50, -20], [50, -20]), 'top', 'voisins au sud');
        assert.equal(directionNomPoint([20, -50], [20, 50]), 'left', 'voisins à l\'est');
    });
    test('boucle : arrivée à l\'opposé du départ', () => {
        assert.equal(directionOpposee('left'), 'right');
        assert.equal(directionOpposee('top'), 'bottom');
    });
});

test('étiquette d\'étape : toujours à droite du vol, les minutes étant à gauche', () => {
    const cote = (dx, dy) => placementEtiquetteEtape(dx, dy, rangEtiquetteDroite(dx, dy), 90, 37).direction;
    assert.equal(cote(100, 0), 'bottom');
    assert.equal(cote(-100, 0), 'top');
    assert.equal(cote(0, -100), 'right');
    assert.equal(cote(0, 100), 'left');
});
