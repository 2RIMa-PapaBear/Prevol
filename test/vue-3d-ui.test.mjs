import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { camera, projeter } from '../js/manche-a-air.js';
import { etatVue, appliquerGeste, elementsDessin, volumesEcran, etiquettesVolumes, rgbDeHex, fracSurvol, cibleScene, rayonDeScene, selectionApresAppui, cadrageInitial, coinsBoite, retenirEtiquettes, prioriteVolume, vueDepart, hauteurCanvas, styleVolume, teinteHypsometrique, rapportCoupe, eclaircirReperes, etatApresRedimension, survolApresAppui, legendeRelief,
    ajusterCadre, pointsTextesCadre, mesureParDefaut, boiteGlyphe, glyphe3d, tientDans, faceTexteVisible, placerTexte, prioriteTexte, textesEcran,
    policeTexte, couleurTexte, faceCachee, polygonesSeRecouvrent } from '../js/vue-3d-ui.js';
import { RDP_COLOR } from '../js/espaces-decodage.js';
import { construireCoupe } from '../js/scene-coupe-3d.js';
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
    trajectoire: { axe: [[[-1, 0, 1], [1, 0, 1]]], couleurs: ['#4ADE80'] },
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
        const total = s.relief.facettes.length + s.volumes.reduce((n, v) => n + v.faces.length, 0) + 1;
        assert.equal(els.filter(e => e.ligne).length, 1);
        assert.equal(els.length, total);
        for (let i = 1; i < els.length; i++) assert.ok(els[i - 1].profondeur >= els[i].profondeur);
    });
    test('faces derrière la caméra écartées', () => {
        const s = sceneTest();
        s.volumes.push({ id: 'z', nom: 'Z', couleur: '#0570C3', faces: [carre(0, 0, 500)] });
        assert.equal(elementsDessin(s, cam(), {}).filter(e => e.id === 'z').length, 0);
    });
    test('volumes : alpha 0,25 et arêtes 0,8', () => {
        const v = elementsDessin(sceneTest(), cam(), {}).find(e => e.type === 'espace');
        assert.equal(v.alpha, 0.25);
        assert.equal(v.trait.alpha, 0.8);
    });
    test('volume mis en avant à 0,45, les autres à 0,1', () => {
        const els = elementsDessin(sceneTest(), cam(), { mis: 'a' }).filter(e => e.type === 'espace');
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
        assert.deepEqual(etiquettesVolumes(s, cam(), 'coupe', 'a'), [], 'coupe : noms et limites écrits sur la face avant');
        assert.deepEqual(etiquettesVolumes(s, cam(), 'coupe', null), []);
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
        assert.equal(rayonDeScene({ rayonScene: 12 }, 'coupe'), 12);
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
    [[600, 440, 'terrain'], [320, 260, 'terrain'], [900, 300, 'coupe']].forEach(([l, h, type]) => {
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
        const { etat } = cadrageInitial({}, 'coupe', 400, 300);
        assert.ok(Number.isFinite(etat.distance) && etat.distance > 0);
    });
});


describe('coupe sur le tracé', () => {
    const routeVers = (lat1, lon1, n = 21) => Array.from({ length: n }, (_, i) => ({ lat: 48 + (lat1 - 48) * i / (n - 1), lon: 2 + (lon1 - 2) * i / (n - 1), elevFt: 400, frac: i / (n - 1) }));
    const camDe = (scene, l, h) => {
        const { etat, cible, focale } = cadrageInitial(scene, 'coupe', l, h);
        return { etat, c: camera({ azimut: etat.azimut, elevation: etat.elevation, distance: etat.distance, cible, focale, cx: l / 2, cy: h / 2 }) };
    };
    const zone = (fa, fb, lo, up) => ({ name: 'TMA TEST', lo, up, ranges: [[fa, fb]], segs: [{ fa, fb, lo, up, cls: 'D', zone: 'TMA TEST' }] });
    test('vue initiale : trois quarts au-dessus, terrain inchangé', () => {
        assert.deepEqual(vueDepart({ azimutVue: 123 }, 'coupe'), { azimut: 123, elevation: 40 });
        assert.deepEqual(vueDepart({ azimutVue: 123 }, 'terrain'), { azimut: 200, elevation: 30 });
        assert.deepEqual(vueDepart({}, 'coupe'), { azimut: 200, elevation: 30 });
    });
    [[48, 3.5], [46.5, 2], [47, 0.6], [49.2, 3.1]].forEach(([lat, lon]) => {
        test(`cadrage vers ${lat},${lon} : départ à gauche, tout le rideau dans le canvas`, () => {
            const scene = construireCoupe({ profile: { points: routeVers(lat, lon) }, cruiseFt: 3000, depart: 'LFPN', arrivee: 'LFOP', zones: [zone(0.3, 0.6, 1500, 6500)] });
            const l = 900, h = hauteurCanvas(900, 'coupe', scene);
            const { etat, c } = camDe(scene, l, h);
            assert.equal(etat.elevation, 40);
            const [dep, arr] = scene.textes.filter(t => t.style === 'nom').map(t => ({ texte: t.texte, x: projeter(t.ancre, c).x }));
            assert.equal(dep.texte, 'LFPN');
            assert.ok(dep.x < arr.x);
            const xs = [];
            [...scene.relief.sommets, ...scene.cadre, ...scene.volumes[0].faces.flat()].forEach(p => {
                const q = projeter(p, c);
                assert.ok(q.devant && q.x >= 0 && q.x <= l && q.y >= 0 && q.y <= h);
                xs.push(q.x);
            });
            assert.ok(Math.max(...xs) - Math.min(...xs) > l * 0.6, 'le rideau occupe la largeur');
        });
    });
    test('hauteur du canvas : ajustée au rideau, bornée ; terrain inchangé', () => {
        const scene = construireCoupe({ profile: { points: routeVers(47.4, 4) }, cruiseFt: 3000, plafondFt: 4500 });
        const h = hauteurCanvas(900, 'coupe', scene);
        assert.ok(h >= 200 && h <= 560, String(h));
        assert.equal(h, Math.round(Math.min(560, Math.max(200, (900 - 64) * rapportCoupe(scene) + 44))));
        assert.equal(rapportCoupe({}), null);
        assert.equal(hauteurCanvas(800, 'coupe', {}), 400);
        assert.equal(hauteurCanvas(600, 'terrain'), 440);
        assert.equal(hauteurCanvas(300, 'terrain'), 260);
    });
    test('plan du sol en premier, grille de la 2D et axe au départ, verticales des points tournants en pointillé', () => {
        const pts = routeVers(48, 3.5);
        const wps = [{ icao: 'LFPN', lat: 48, lon: 2 }, { name: 'MILIEU', lat: 48, lon: 2.75 }, { icao: 'LFOP', lat: 48, lon: 3.5 }];
        const scene = construireCoupe({ profile: { points: pts }, waypoints: wps, cruiseFt: 3000, plafondFt: 4000 });
        const { c } = camDe(scene, 900, 400);
        const els = elementsDessin(scene, c, { type: 'coupe', grille: 'rgb(9,9,9)' });
        assert.equal(els[0].type, 'sol');
        assert.ok(els.some(e => e.type === 'mat'));
        const grille = els.filter(e => e.type === 'grille');
        assert.equal(grille.length, scene.reperes.grille.reduce((n, g) => n + g.segments.length, 0));
        assert.ok(grille.every(e => e.trait.couleur === 'rgb(9,9,9)'));
        assert.deepEqual(els.filter(e => e.type === 'verticale').map(e => e.trait.pointille), [true]);
        assert.ok(els.some(e => e.type === 'ruban' && e.trait.largeur >= 3));
        assert.equal(els.filter(e => ['ombre', 'graduation', 'aplomb'].includes(e.type)).length, 0);
        assert.equal(elementsDessin(scene, c, {}).filter(e => ['sol', 'grille', 'mat', 'verticale'].includes(e.type)).length, 0);
    });
    test('relief plein : faces tournées vers l\'arrière de la caméra écartées, devant ou derrière selon le côté vu', () => {
        const scene = construireCoupe({ profile: { points: routeVers(48, 3.5) }, cruiseFt: 3000, plafondFt: 4000 });
        const { etat, c } = camDe(scene, 900, 400);
        const types = cam2 => elementsDessin(scene, cam2, { type: 'coupe' }).filter(e => e.type === 'relief').length;
        const n = scene.relief.facettes.length;
        const nAvant = scene.relief.facettes.filter(f => f.face === 'avant').length;
        assert.equal(types(c), n - nAvant - 1, 'de face : faces arrière et un bout cachés');
        const dos = camera({ ...etat, azimut: etat.azimut + 180, cible: c.cible, focale: c.focale, cx: c.cx, cy: c.cy });
        assert.ok(scene.relief.facettes.filter(f => f.face === 'avant').every(f => faceCachee(f, dos)));
        assert.ok(scene.relief.facettes.filter(f => f.face === 'arriere').every(f => !faceCachee(f, dos)));
        assert.equal(faceCachee({ coins: carre(0, 0, 0) }, c), false, 'facettes sans normale (vue du terrain) jamais écartées');
    });
    test('panneaux : remplissage léger sans arêtes internes, contour en lignes, pointillé au plafond 2D', () => {
        const scene = construireCoupe({ profile: { points: routeVers(48, 3.5) }, cruiseFt: 3000, plafondFt: 4000, zones: [zone(0.3, 0.6, 1500, 9500)] });
        const { c } = camDe(scene, 900, 400);
        const els = elementsDessin(scene, c, { type: 'coupe' });
        const faces = els.filter(e => e.type === 'espace');
        const aretes = els.filter(e => e.type === 'arete');
        assert.ok(faces.length > 0 && faces.every(f => f.trait === null && f.alpha < 0.1));
        assert.ok(aretes.length > 0 && aretes.every(a => a.ligne && a.id === 0));
        assert.ok(aretes.some(a => a.trait.pointille) && aretes.some(a => !a.trait.pointille));
        assert.equal(volumesEcran(els).length, 1);
        const alphas = new Set(aretes.map(a => a.trait.alpha));
        assert.ok([...alphas].some(x => alphas.has(x / 2)), 'contour de la face arrière atténué');
        assert.deepEqual(etiquettesVolumes(scene, c, 'coupe', 0), []);
    });
    test('nuages du rideau en bandes grises, relief inconnu en gris neutre', () => {
        const niveaux = [{ altFt: 2500, cover: 80 }];
        const scene = construireCoupe({ profile: { points: routeVers(48, 3.5), noTerrain: true }, cruiseFt: 3000, plafondFt: 4000, nuages: { samples: [{ frac: 0.5, levels: niveaux }] } });
        const { c } = camDe(scene, 900, 400);
        const els = elementsDessin(scene, c, { type: 'coupe', nuage: 'rgb(1,2,3)', paliers: [[0, [0, 200, 0]], [9000, [200, 0, 0]]] });
        const dalles = els.filter(e => e.type === 'dalle');
        assert.ok(dalles.length > 0 && dalles.every(d => d.couleur === 'rgb(1,2,3)' && d.trait === null));
        const connu = construireCoupe({ profile: { points: routeVers(48, 3.5) }, cruiseFt: 3000, plafondFt: 4000 });
        const relief = sc => elementsDessin(sc, c, { type: 'coupe', paliers: [[0, [0, 200, 0]], [9000, [200, 0, 0]]] }).find(e => e.type === 'relief').couleur;
        assert.notEqual(relief(scene), relief(connu));
    });
    test('légende : relief inconnu signalé, relief hors ligne du terrain conservé', () => {
        assert.equal(legendeRelief({ noTerrain: true }), 'relief3dInconnu');
        assert.equal(legendeRelief({ reliefPlat: true }), 'relief3dIndispo');
        assert.equal(legendeRelief({}), null);
    });
    test('volumes du rideau en contours : remplissage très léger, R/D/P en rouge marqué', () => {
        const tma = styleVolume({ couleur: '#0570C3' }, 0, null, true);
        assert.ok(tma.alpha >= 0.06 && tma.alpha <= 0.08);
        assert.equal(tma.couleur, 'rgb(5,112,195)');
        const r = styleVolume({ couleur: '#0570C3', rdp: true }, 1, null, true);
        assert.equal(r.couleur, `rgb(${rgbDeHex(RDP_COLOR).join(',')})`);
        assert.ok(r.trait.largeur > tma.trait.largeur);
        assert.equal(r.trait.alpha, 1);
        const mis = styleVolume({ couleur: '#0570C3' }, 0, 0, true);
        const autre = styleVolume({ couleur: '#0570C3' }, 1, 0, true);
        assert.ok(mis.alpha > tma.alpha && autre.alpha < tma.alpha && mis.trait.largeur > autre.trait.largeur);
        assert.deepEqual(styleVolume({ couleur: '#0570C3' }, 0, null, false).alpha, 0.25);
    });
    test('teinte hypsométrique : paliers du thème, interpolée, bornée', () => {
        const p = [[0, [0, 100, 0]], [1000, [100, 100, 0]], [3000, [200, 0, 0]]];
        assert.deepEqual(teinteHypsometrique(-50, p), [0, 100, 0]);
        assert.deepEqual(teinteHypsometrique(500, p), [50, 100, 0]);
        assert.deepEqual(teinteHypsometrique(2000, p), [150, 50, 0]);
        assert.deepEqual(teinteHypsometrique(9000, p), [200, 0, 0]);
        assert.equal(teinteHypsometrique(500).length, 3);
    });
    test('relief du rideau teinté par l\'altitude, opaque', () => {
        const p = [[0, [0, 200, 0]], [9000, [200, 0, 0]]];
        const rel = elementsDessin(sceneTest(), cam(), { type: 'coupe', paliers: p }).filter(e => e.type === 'relief');
        assert.equal(rel.length, 2);
        assert.notEqual(rel[0].couleur, rel[1].couleur);
        rel.forEach(e => assert.equal(e.alpha, 1));
    });
    test('graduations éclaircies : jamais deux libellés qui se chevauchent, 0 ft gardé, pas régulier', () => {
        const serres = Array.from({ length: 9 }, (_, i) => ({ texte: `${i * 500} ft`, x: 10, y: 300 - i * 9 }));
        const gardes = eclaircirReperes(serres);
        assert.equal(gardes[0].texte, '0 ft');
        assert.ok(gardes.length < serres.length && gardes.length > 1);
        for (let i = 1; i < gardes.length; i++) assert.ok(gardes[i - 1].y - gardes[i].y >= 16);
        const pas = serres.indexOf(gardes[1]);
        gardes.forEach((g, i) => assert.equal(serres.indexOf(g), i * pas));
        const espaces = Array.from({ length: 5 }, (_, i) => ({ texte: `${i * 1000} ft`, x: 10, y: 300 - i * 40 }));
        assert.deepEqual(eclaircirReperes(espaces), espaces);
        assert.deepEqual(eclaircirReperes([]), []);
    });
    test('redimensionnement : rotation et zoom de l\'utilisateur conservés', () => {
        const cadre = { etat: { azimut: 90, elevation: 40, distance: 200, distanceBase: 200 } };
        assert.equal(etatApresRedimension(null, cadre), cadre.etat);
        const tourne = { azimut: 140, elevation: 45, distance: 50, distanceBase: 100 };
        assert.deepEqual(etatApresRedimension(tourne, cadre), { azimut: 140, elevation: 45, distance: 100, distanceBase: 200 });
    });
    test('appui sans glisser sur le rideau : bulle de survol ; jamais à la souris ni sur le terrain', () => {
        assert.equal(survolApresAppui('coupe', 'touch', false), true);
        assert.equal(survolApresAppui('coupe', 'pen', false), true);
        assert.equal(survolApresAppui('coupe', 'touch', true), false);
        assert.equal(survolApresAppui('coupe', 'mouse', false), false);
        assert.equal(survolApresAppui('terrain', 'touch', false), false);
    });
});

describe('textes de la 2D posés sur la coupe', () => {
    const routeVers = (lat1, lon1, n = 41, elevFt = 400) => Array.from({ length: n }, (_, i) => ({ lat: 48 + (lat1 - 48) * i / (n - 1), lon: 2 + (lon1 - 2) * i / (n - 1), elevFt, frac: i / (n - 1) }));
    const vueDe = (scene, l, h) => {
        const cad = cadrageInitial(scene, 'coupe', l, h);
        return { ...cad, c: camera({ azimut: cad.etat.azimut, elevation: cad.etat.elevation, distance: cad.etat.distance, cible: cad.cible, focale: cad.focale, cx: l / 2, cy: h / 2 }) };
    };
    const texte = (extra = {}) => ({ texte: 'TMA', ancre: [1, 2, 3], axe: [0.6, 0.8], normale: [0.8, -0.6], aligne: 'center', vertical: 'milieu', decalage: [0, 0], ...extra });
    test('glyphe : point (x, y) du texte sur le plan vertical de la branche, x le long de la branche, y vers le bas', () => {
        const t = texte();
        const p = glyphe3d(t, 0.5, 10, 4);
        assert.ok(Math.abs((p[0] - 1) * t.normale[0] + (p[1] - 2) * t.normale[1]) < 1e-12, 'dans le plan de la branche');
        assert.ok(Math.abs(p[0] - (1 + 10 * 0.5 * 0.6)) < 1e-12 && Math.abs(p[1] - (2 + 10 * 0.5 * 0.8)) < 1e-12);
        assert.ok(Math.abs(p[2] - (3 - 4 * 0.5)) < 1e-12);
        assert.deepEqual(boiteGlyphe(texte({ aligne: 'right', vertical: 'haut', decalage: [-6, 4] }), 40, 15), { x0: -46, y0: 4, x1: -6, y1: 19 });
        assert.deepEqual(boiteGlyphe(texte({ aligne: 'left', vertical: 'bas' }), 40, 15), { x0: 0, y0: -15, x1: 40, y1: 0 });
    });
    test('transformation affine : le texte suit la perspective du plan, centre et axes projetés', () => {
        const scene = construireCoupe({ profile: { points: routeVers(48, 3.5) }, cruiseFt: 3000, depart: 'LFPN', arrivee: 'LFOP' });
        const { c, kmParPx } = vueDe(scene, 900, 450);
        const t = scene.textes.find(x => x.style === 'graduation' && x.ft > 0);
        const w = 50;
        const pl = placerTexte(t, c, kmParPx, w);
        assert.ok(pl);
        const [a, b, cc, d, e, f] = pl.matrice;
        const ecran = (gx, gy) => [a * gx + cc * gy + e, b * gx + d * gy + f];
        const vrai = (gx, gy) => { const q = projeter(glyphe3d(t, kmParPx, gx, gy), c); return [q.x, q.y]; };
        const [cx, cy] = pl.centre;
        const centre = ecran(cx, cy), attendu = vrai(cx, cy);
        assert.ok(Math.hypot(centre[0] - attendu[0], centre[1] - attendu[1]) < 1e-6);
        const bx = boiteGlyphe(t, w);
        [[bx.x0, bx.y0], [bx.x1, bx.y1]].forEach(([gx, gy]) => {
            const [x1, y1] = ecran(gx, gy), [x2, y2] = vrai(gx, gy);
            assert.ok(Math.hypot(x1 - x2, y1 - y2) < 1.5, 'approximation affine invisible sur un libellé');
        });
        const milieu = scene.textes.find(x => x.style === 'nm');
        const m = placerTexte(milieu, c, kmParPx, 40).matrice;
        assert.ok(Math.abs(Math.hypot(m[2], m[3]) - 1) < 0.12, `taille de base --fs-legende à la vue initiale : ${Math.hypot(m[2], m[3])}`);
    });
    test('texte vu de dos ou par la tranche : écarté', () => {
        const scene = construireCoupe({ profile: { points: routeVers(48, 3.5) }, cruiseFt: 3000, depart: 'LFPN', arrivee: 'LFOP' });
        const { c, kmParPx, etat } = vueDe(scene, 900, 450);
        assert.ok(textesEcran(scene, c, kmParPx).length > 0);
        const dos = camera({ ...etat, azimut: etat.azimut + 180, cible: c.cible, focale: c.focale, cx: c.cx, cy: c.cy });
        assert.deepEqual(textesEcran(scene, dos, kmParPx), []);
        const tranche = camera({ ...etat, azimut: etat.azimut - 30 + 90, cible: c.cible, focale: c.focale, cx: c.cx, cy: c.cy });
        const t = scene.textes[0];
        assert.equal(faceTexteVisible(t, tranche), false);
        assert.equal(placerTexte(t, tranche, kmParPx, 40), null);
        assert.equal(textesEcran(scene, c, 0).length, 0);
    });
    test('cadrage : la coupe et ses textes remplissent le canvas, libellés de graduation dans le canvas', () => {
        [[48, 3.5], [47, 2.8], [48.3, 4.5]].forEach(([lat, lon]) => {
            const scene = construireCoupe({ profile: { points: routeVers(lat, lon) }, cruiseFt: 3000, plafondFt: 4500, depart: 'LFPN', arrivee: 'LFOP' });
            const l = 900, h = hauteurCanvas(l, 'coupe', scene);
            const { c, kmParPx } = vueDe(scene, l, h);
            const pts = [...scene.cadre, ...pointsTextesCadre(scene, kmParPx)].map(p => projeter(p, c));
            const xs = pts.map(q => q.x), ys = pts.map(q => q.y);
            assert.ok(Math.min(...xs) >= 0 && Math.max(...xs) <= l && Math.min(...ys) >= 0 && Math.max(...ys) <= h);
            const remplL = (Math.max(...xs) - Math.min(...xs)) / l, remplH = (Math.max(...ys) - Math.min(...ys)) / h;
            assert.ok(Math.max(remplL, remplH) > 0.97, `${remplL} ${remplH}`);
            assert.ok(Math.min(remplL, remplH) > 0.75, `hauteur ajustée : ${remplL} ${remplH}`);
            const grad = textesEcran(scene, c, kmParPx).filter(e => e.t.style === 'graduation');
            assert.ok(grad.length >= 2);
            grad.forEach(e => e.coins.forEach(([x, y]) => assert.ok(x >= 0 && x <= l && y >= 0 && y <= h, `${e.t.texte} ${x},${y}`)));
        });
    });
    test('ajusterCadre : points centrés dans la zone utile, liste vide acceptée', () => {
        const pts = [[0, 0, 0], [10, 0, 0], [10, 0, 3], [0, 0, 3]];
        const r = ajusterCadre(pts, { azimut: 0, elevation: 20 }, 600, 300, 10);
        assert.ok(r.etendue.x0 >= 10 - 1e-6 && r.etendue.x1 <= 590 + 1e-6 && r.etendue.y0 >= 10 - 1e-6 && r.etendue.y1 <= 290 + 1e-6);
        assert.ok(Math.abs((r.etendue.x0 + r.etendue.x1) / 2 - 300) < 2 && Math.abs((r.etendue.y0 + r.etendue.y1) / 2 - 150) < 2);
        assert.equal(ajusterCadre([], { azimut: 0, elevation: 20 }, 600, 300).distance, 1);
    });
    test('« 0 ft » ne chevauche jamais le code du départ ; départ et arrivée toujours écrits', () => {
        const scene = construireCoupe({ profile: { points: routeVers(48, 3.5) }, cruiseFt: 3000, plafondFt: 4500, depart: 'LFPN', arrivee: 'LFOP' });
        const l = 900, h = hauteurCanvas(l, 'coupe', scene);
        const { c, kmParPx } = vueDe(scene, l, h);
        const tous = scene.textes.map(t => ({ t, pl: placerTexte(t, c, kmParPx, mesureParDefaut(t)) })).filter(x => x.pl);
        const zero = tous.find(x => x.t.texte === '0 ft'), dep = tous.find(x => x.t.texte === 'LFPN');
        assert.ok(zero && dep);
        assert.equal(polygonesSeRecouvrent(zero.pl.coins, dep.pl.coins), false);
        const ecrits = textesEcran(scene, c, kmParPx).map(e => e.t.texte);
        assert.ok(ecrits.includes('LFPN') && ecrits.includes('LFOP') && ecrits.includes('0 ft'));
    });
    test('noms des points éclaircis comme la 2D : départ, arrivée, puis points les plus espacés, sans chevauchement', () => {
        const pts = routeVers(48, 3.5, 81);
        const fr = [0.3, 0.32, 0.34, 0.6];
        const wps = [{ icao: 'LFPN', lat: 48, lon: 2 }, ...fr.map((f, i) => ({ name: `POINT${i}`, lat: 48, lon: 2 + 1.5 * f })), { icao: 'LFOP', lat: 48, lon: 3.5 }];
        const scene = construireCoupe({ profile: { points: pts }, waypoints: wps, cruiseFt: 3000, plafondFt: 4500, depart: 'LFPN', arrivee: 'LFOP' });
        const l = 700, h = hauteurCanvas(l, 'coupe', scene);
        const { c, kmParPx } = vueDe(scene, l, h);
        const ecrits = textesEcran(scene, c, kmParPx);
        const noms = ecrits.filter(e => e.t.style === 'nom').map(e => e.t.texte);
        assert.ok(noms.includes('LFPN') && noms.includes('LFOP') && noms.includes('POINT3'));
        assert.ok(!noms.includes('POINT1') || (!noms.includes('POINT0') && !noms.includes('POINT2')));
        assert.ok(noms.length < 6, noms.join());
        for (let i = 0; i < ecrits.length; i++) for (let j = i + 1; j < ecrits.length; j++) {
            assert.equal(polygonesSeRecouvrent(ecrits[i].coins, ecrits[j].coins), false, `${ecrits[i].t.texte} / ${ecrits[j].t.texte}`);
        }
    });
    test('espaces : nom et limites écrits seulement s\'ils tiennent dans le rectangle', () => {
        const t = texte({ vertical: 'haut', decalage: [0, 3], cadreKm: { gauche: 5, droite: 5, haut: 0, bas: 2 } });
        assert.equal(tientDans(t, boiteGlyphe(t, 40), 0.1), true);
        assert.equal(tientDans(t, boiteGlyphe(t, 120), 0.1), false, 'trop large');
        assert.equal(tientDans(t, boiteGlyphe(t, 40), 0.2), false, 'pas assez haut');
        assert.equal(tientDans(texte(), boiteGlyphe(texte(), 999), 9), true);
    });
    test('priorités, couleurs et police des textes', () => {
        const scene = { volumes: [{ id: 0, nom: 'CTR X', couleur: '#0570C3' }, { id: 1, nom: 'LF-R 1', rdp: true, couleur: '#0570C3' }] };
        const p = st => prioriteTexte({ style: st }, scene);
        assert.ok(prioriteTexte({ style: 'nom', role: 'depart' }) < p('graduation'));
        assert.ok(p('graduation') < prioriteTexte({ style: 'nom', role: 'tournant' }));
        assert.ok(prioriteTexte({ style: 'zone', id: 0 }, scene) < prioriteTexte({ style: 'zone', id: 1 }, scene));
        assert.ok(p('altitude') < p('nm') && p('nm') < p('nuage'));
        const T = { text: 'T', muted: 'M', bg: 'B' };
        assert.equal(couleurTexte({ style: 'zone', id: 0 }, T, scene), 'rgb(5,112,195)');
        assert.equal(couleurTexte({ style: 'zone', id: 1 }, T, scene), `rgb(${rgbDeHex(RDP_COLOR).join(',')})`);
        assert.equal(couleurTexte({ style: 'zone', id: 0 }, T, scene, 0), 'T');
        assert.equal(couleurTexte({ style: 'limites', id: 0 }, T, scene), 'M');
        assert.equal(couleurTexte({ style: 'nom' }, T, scene), 'T');
        assert.equal(couleurTexte({ style: 'nuage', couleur: '#dc2626' }, T, scene), '#dc2626');
        assert.equal(policeTexte('nom', 12), '700 12px "DM Mono", monospace');
        assert.equal(policeTexte('graduation'), '500 12px "DM Mono", monospace');
    });
    test('recouvrement de textes inclinés : quadrilatères, pas leurs boîtes englobantes', () => {
        const q = (x, y) => [[x, y], [x + 40, y - 20], [x + 47, y - 6], [x + 7, y + 14]];
        assert.equal(polygonesSeRecouvrent(q(0, 0), q(14, 28)), false);
        assert.equal(polygonesSeRecouvrent(q(0, 0), q(10, 0)), true);
    });
});
