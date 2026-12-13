import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { camera, projeter } from '../js/manche-a-air.js';
import { etatVue, appliquerGeste, elementsDessin, volumesEcran, etiquettesVolumes, rgbDeHex, fracSurvol, cibleScene, rayonDeScene, selectionApresAppui, cadrageInitial, coinsBoite, retenirEtiquettes, prioriteVolume } from '../js/vue-3d-ui.js';
import { volumeSousPointeur } from '../js/scene-terrain-3d.js';

const carre = (x, y, z, d = 1) => [[x - d, y - d, z], [x + d, y - d, z], [x + d, y + d, z], [x - d, y + d, z]];
const sceneTest = () => ({
    exag: 3,
    reliefPlat: false,
    relief: {
        sommets: [[-5, -5, 0], [5, 5, 2]],
        facettes: [{ coins: carre(0, 0, 0, 4), altMoyFt: 1000 }, { coins: carre(2, 2, 0.5, 1), altMoyFt: 9000 }],
    },
    volumes: [
        { id: 'a', nom: 'TMA A', texte: 'TMA A · D · 3500 ft–FL115', couleur: '#0570C3', faces: [carre(0, 0, 1), carre(0, 0, 2)], centre: [0, 0, 1.5] },
        { id: 'b', nom: 'CTR B', texte: 'CTR B · D', couleur: '#DC2626', faces: [carre(3, 3, 1)], centre: [3, 3, 1] },
    ],
    dalles: [],
    trajectoire: { ruban: [carre(0, 0, 1, 0.2)], ombre: [carre(0, 0, 0, 0.2)], couleurs: ['#4ADE80'] },
    survol: { profilPoints: [{ frac: 0 }, { frac: 0.5 }, { frac: 1 }] },
});
const cam = () => camera({ azimut: 200, elevation: 30, distance: 26, cible: [0, 0, 0.5], focale: 300, cx: 160, cy: 120 });

describe('etatVue', () => {
    test('départ azimut 200, élévation 30, distance proportionnelle au rayon', () => {
        const e = etatVue(10);
        assert.equal(e.azimut, 200);
        assert.equal(e.elevation, 30);
        assert.ok(e.distance > 10);
    });
    test('rayon invalide : distance finie', () => {
        assert.ok(Number.isFinite(etatVue(NaN).distance));
        assert.ok(etatVue(0).distance > 0);
    });
});

describe('appliquerGeste', () => {
    test('azimut -0,8 degré par pixel', () => {
        const e = appliquerGeste(etatVue(10), { dx: 10 });
        assert.equal(e.azimut, 200 - 8);
    });
    test('élévation bornée entre 10 et 80', () => {
        assert.equal(appliquerGeste(etatVue(10), { dy: 10000 }).elevation, 80);
        assert.equal(appliquerGeste(etatVue(10), { dy: -10000 }).elevation, 10);
    });
    test('distance bornée entre 0,3 et 3 fois la valeur initiale', () => {
        const d0 = etatVue(10);
        let e = d0;
        for (let i = 0; i < 40; i++) e = appliquerGeste(e, { zoom: 0.5 });
        assert.ok(Math.abs(e.distance - d0.distance * 0.3) < 1e-9);
        for (let i = 0; i < 40; i++) e = appliquerGeste(e, { zoom: 2 });
        assert.ok(Math.abs(e.distance - d0.distance * 3) < 1e-9);
    });
    test('geste nul : état inchangé, double-clic : retour à etatVue', () => {
        const d0 = etatVue(10);
        assert.deepEqual(appliquerGeste(d0, {}), d0);
        const tourne = appliquerGeste(d0, { dx: 50, dy: 20, zoom: 0.7 });
        assert.notDeepEqual(tourne, d0);
        assert.deepEqual(etatVue(10), d0);
    });
    test('ne modifie pas l\'état reçu', () => {
        const d0 = etatVue(10);
        const copie = { ...d0 };
        appliquerGeste(d0, { dx: 5, dy: 5, zoom: 2 });
        assert.deepEqual(d0, copie);
    });
});

describe('elementsDessin', () => {
    test('un élément par face visible, ordre du plus lointain au plus proche', () => {
        const s = sceneTest();
        const els = elementsDessin(s, cam(), {});
        const total = s.relief.facettes.length + s.volumes.reduce((n, v) => n + v.faces.length, 0) + 2;
        assert.equal(els.length, total);
        for (let i = 1; i < els.length; i++) assert.ok(els[i - 1].profondeur >= els[i].profondeur);
    });
    test('faces derrière la caméra écartées', () => {
        const s = sceneTest();
        s.volumes.push({ id: 'z', nom: 'Z', couleur: '#0570C3', faces: [carre(0, 0, 500)] });
        assert.equal(elementsDessin(s, cam(), {}).filter(e => e.id === 'z').length, 0);
    });
    test('volumes : alpha 0,25 et arêtes 0,8', () => {
        const v = elementsDessin(sceneTest(), cam(), {}).find(e => e.type === 'volume');
        assert.equal(v.alpha, 0.25);
        assert.equal(v.trait.alpha, 0.8);
    });
    test('volume mis en avant à 0,45, les autres à 0,1', () => {
        const els = elementsDessin(sceneTest(), cam(), { mis: 'a' }).filter(e => e.type === 'volume');
        assert.ok(els.filter(e => e.id === 'a').every(e => e.alpha === 0.45));
        assert.ok(els.filter(e => e.id === 'b').every(e => e.alpha === 0.1));
    });
    test('relief plein, points projetés finis', () => {
        const els = elementsDessin(sceneTest(), cam(), {});
        els.filter(e => e.type === 'relief').forEach(e => assert.equal(e.alpha, 1));
        els.forEach(e => e.points.forEach(([x, y]) => assert.ok(Number.isFinite(x) && Number.isFinite(y))));
    });
    test('ruban coloré par la marge, scène sans trajectoire ni dalle acceptée', () => {
        const els = elementsDessin(sceneTest(), cam(), {});
        assert.match(els.find(e => e.type === 'ruban').couleur, /^rgb\(74,222,128\)$/);
        const s = sceneTest();
        delete s.trajectoire;
        delete s.dalles;
        assert.ok(elementsDessin(s, cam(), {}).length > 0);
    });
});

describe('survol et étiquettes', () => {
    test('volumesEcran alimente volumeSousPointeur : le plus proche gagne', () => {
        const els = elementsDessin(sceneTest(), cam(), {});
        const ve = volumesEcran(els);
        assert.equal(ve.length, 2);
        const a = ve.find(v => v.id === 'a');
        const [x, y] = a.faces[0].polygone[0];
        const cx = a.faces[0].polygone.reduce((s, p) => s + p[0], 0) / a.faces[0].polygone.length;
        const cy = a.faces[0].polygone.reduce((s, p) => s + p[1], 0) / a.faces[0].polygone.length;
        assert.ok(Number.isFinite(x + y));
        assert.equal(volumeSousPointeur(cx, cy, ve), 'a');
        assert.equal(volumeSousPointeur(-9999, -9999, ve), null);
    });
    test('étiquettes : nom, texte complet seulement pour le volume survolé du terrain', () => {
        const s = sceneTest();
        assert.deepEqual(etiquettesVolumes(s, cam(), 'terrain', null).map(e => e.texte), ['TMA A', 'CTR B']);
        assert.deepEqual(etiquettesVolumes(s, cam(), 'terrain', 'a').map(e => e.texte), ['TMA A · D · 3500 ft–FL115', 'CTR B']);
        assert.deepEqual(etiquettesVolumes(s, cam(), 'couloir', 'a').map(e => e.texte), ['TMA A', 'CTR B']);
    });
    test('fracSurvol : milieu du segment, indice borné', () => {
        const s = sceneTest();
        assert.equal(fracSurvol(s, 0), 0.25);
        assert.equal(fracSurvol(s, 1), 0.75);
        assert.equal(fracSurvol(s, 99), 0.75);
        assert.equal(fracSurvol({ survol: { profilPoints: [] } }, 0), null);
    });
});

describe('pistes et sélection tactile', () => {
    test('pistes : dessinées après la facette qu\'elles couvrent, avant une crête devant elles', () => {
        const pas = 0.93;
        const camTerrain = (() => {
            const e = etatVue(37.04);
            return camera({ azimut: e.azimut, elevation: e.elevation, distance: e.distance, cible: [0, 0, 0], focale: 300, cx: 160, cy: 120 });
        })();
        const facette = (x, y, z) => ({ coins: [[x, y, z], [x + pas, y, z], [x + pas, y + pas, z], [x, y + pas, z]], altMoyFt: 500 });
        const sous = facette(-pas / 2, -pas / 2, 0);
        const crete = facette(2 * 0.342 * 3 - pas / 2, 2 * 0.94 * 3 - pas / 2, 0.8);
        const voisine = facette(-pas / 2 - pas, -pas / 2 - pas, 0);
        const s = {
            exag: 3,
            relief: { sommets: [], facettes: [voisine, sous, crete] },
            pistes: [[[-0.3, -0.1, 0.001], [0.3, -0.1, 0.001], [0.3, 0.1, 0.001], [-0.3, 0.1, 0.001]]],
            volumes: [],
        };
        const els = elementsDessin(s, camTerrain, {});
        const iPiste = els.findIndex(e => e.type === 'piste');
        const profSous = els.filter(e => e.type === 'relief');
        assert.equal(els.filter(e => e.type === 'piste').length, 1);
        assert.equal(els[iPiste].alpha, 1);
        const parProf = profSous.map(e => e.profondeur);
        const iSous = els.findIndex(e => e.type === 'relief' && Math.abs(e.profondeur - parProf.slice().sort((a, b) => a - b)[1]) < 1e-9);
        const ordre = els.map(e => e.type);
        const iCrete = els.findIndex(e => e.type === 'relief' && e.profondeur === Math.min(...parProf));
        assert.ok(iSous >= 0 && iSous < iPiste, 'la facette sous la piste est dessinée avant elle');
        assert.ok(iCrete > iPiste, 'la crête devant la piste est dessinée après elle: ' + ordre.join());
        assert.notEqual(elementsDessin(s, camTerrain, { claire: true }).find(e => e.type === 'piste').couleur, els[iPiste].couleur);
    });
    test('appui sans glissement : sélectionne, rebascule, ou vide', () => {
        assert.equal(selectionApresAppui(null, 'a', false), 'a');
        assert.equal(selectionApresAppui('a', 'b', false), 'b');
        assert.equal(selectionApresAppui('a', 'a', false), null);
        assert.equal(selectionApresAppui('a', null, false), null);
    });
    test('glissement : sélection conservée', () => {
        assert.equal(selectionApresAppui('a', 'b', true), 'a');
        assert.equal(selectionApresAppui(null, 'b', true), null);
    });
});

describe('utilitaires', () => {
    test('rgbDeHex', () => {
        assert.deepEqual(rgbDeHex('#0570C3'), [5, 112, 195]);
        assert.deepEqual(rgbDeHex('#fff'), [255, 255, 255]);
        assert.deepEqual(rgbDeHex('rouge'), [148, 163, 184]);
    });
    test('cibleScene et rayonDeScene', () => {
        assert.deepEqual(cibleScene({ relief: { sommets: [] } }), [0, 0, 0]);
        const c = cibleScene(sceneTest());
        assert.equal(c[0], 0);
        assert.equal(c[2], 2);
        assert.ok(Math.abs(rayonDeScene({}, 'terrain') - 37.04) < 1e-9);
        assert.equal(rayonDeScene({ rayonScene: 12 }, 'couloir'), 12);
        assert.equal(rayonDeScene({}, 'couloir'), 1);
    });
});

describe('étiquettes sans recouvrement', () => {
    const e = (id, x0, priorite, surface, mis = false) => ({ id, priorite, surface, mis, boite: { x0, y0: 0, x1: x0 + 10, y1: 10 } });
    test('une étiquette qui en recouvre une déjà placée est omise', () => {
        const gardees = retenirEtiquettes([e('a', 0, 4, 10), e('b', 5, 4, 5), e('c', 30, 4, 1)]);
        assert.deepEqual(gardees.map(g => g.id), ['a', 'c']);
    });
    test('priorité CTR > TMA > R/D/P > SIV > autres, puis surface décroissante', () => {
        const gardees = retenirEtiquettes([e('autre', 0, 4, 99), e('siv', 0, 3, 50), e('rdp', 0, 2, 1), e('tma', 0, 1, 1), e('ctr', 0, 0, 1)]);
        assert.deepEqual(gardees.map(g => g.id), ['ctr']);
        const g2 = retenirEtiquettes([e('petit', 0, 1, 1), e('grand', 4, 1, 100)]);
        assert.deepEqual(g2.map(g => g.id), ['grand']);
    });
    test('l\'étiquette sélectionnée est toujours conservée et placée en premier', () => {
        const gardees = retenirEtiquettes([e('ctr', 0, 0, 100), e('sel', 5, 4, 1, true)]);
        assert.deepEqual(gardees.map(g => g.id), ['sel']);
    });
    test('classement des volumes par nom', () => {
        assert.equal(prioriteVolume({ nom: 'CTR PARIS' }), 0);
        assert.equal(prioriteVolume({ nom: 'TMA ORLY 1' }), 1);
        assert.equal(prioriteVolume({ nom: 'LF-R 45', rdp: true }), 2);
        assert.equal(prioriteVolume({ nom: 'SIV PARIS' }), 3);
        assert.equal(prioriteVolume({ nom: 'LTA' }), 4);
    });
});

describe('cadrage initial', () => {
    const grande = () => {
        const r = 37;
        const sommets = [[-r, -r, 0], [r, -r, 0], [r, r, 0], [-r, r, 0], [0, 0, 2]];
        return { relief: { sommets, facettes: [] }, volumes: [{ id: 'v', nom: 'TMA', couleur: '#fff', faces: [carre(10, 10, 5, 8)] }] };
    };
    [[600, 440, 'terrain'], [320, 260, 'terrain'], [900, 300, 'couloir']].forEach(([l, h, type]) => {
        test(`les 8 coins de la scène tiennent dans le canvas ${l}x${h} (${type})`, () => {
            const scene = grande();
            const { etat, cible, focale } = cadrageInitial(scene, type, l, h);
            const cam = camera({ azimut: etat.azimut, elevation: etat.elevation, distance: etat.distance, cible, focale, cx: l / 2, cy: h / 2 });
            const b = { x0: -37, x1: 37, y0: -37, y1: 37, z0: 0, z1: 5 };
            coinsBoite(b).forEach(c => {
                const q = projeter(c, cam);
                assert.ok(q.devant && q.x >= 0 && q.x <= l && q.y >= 0 && q.y <= h, `coin ${c} -> ${q.x},${q.y}`);
            });
            assert.equal(etat.distanceBase, etat.distance);
        });
    });
    test('scène vide : cadrage fini', () => {
        const { etat } = cadrageInitial({}, 'couloir', 400, 300);
        assert.ok(Number.isFinite(etat.distance) && etat.distance > 0);
    });
});
