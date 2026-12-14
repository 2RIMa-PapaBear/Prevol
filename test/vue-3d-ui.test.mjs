import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { camera, projeter } from '../js/manche-a-air.js';
import { echelleTexte, elementsDessin, rgbDeHex, fracSurvol, cadrageInitial, retenirEtiquettes, prioriteVolume, vueDepart, hauteurCanvas, styleVolume, teinteHypsometrique, rapportCoupe, eclaircirReperes, etatApresRedimension, survolApresAppui, legendeRelief,
    ajusterCadre, pointsTextesCadre, mesureParDefaut, boiteGlyphe, glyphe3d, tientDans, faceTexteVisible, placerTexte, prioriteTexte, textesEcran,
    policeTexte, couleurTexte, faceCachee, polygonesSeRecouvrent,
    intentionGeste, aBouge, estDoubleAppui, appliquerRotation, appliquerInclinaison, appliquerTorsion, appliquerZoom, appliquerDeplacement, limitesDeplacement, borneCible, geste2Doigts, appliquerGeste2Doigts,
    profondeurSol, elargirPolygone, etatPremierCadrage, glisseApresLacher, facteurMolette } from '../js/vue-3d-ui.js';
import { RDP_COLOR } from '../js/espaces-decodage.js';
import { construireCoupe } from '../js/scene-coupe-3d.js';
import { COULEUR_CB } from '../js/nuages-formes.js';

const carre = (x, y, z, d = 1) => [[x - d, y - d, z], [x + d, y - d, z], [x + d, y + d, z], [x - d, y + d, z]];
const sceneTest = () => ({
    exag: 3,
    relief: {
        sommets: [[-5, -5, 0], [5, 5, 2]],
        facettes: [{ coins: carre(0, 0, 0, 4), altMoyFt: 1000 }, { coins: carre(2, 2, 0.5, 1), altMoyFt: 9000 }],
    },
    volumes: [
        { id: 'a', nom: 'TMA A', couleur: '#0570C3', faces: [carre(0, 0, 1), carre(0, 0, 2)], aretes: [] },
        { id: 'b', nom: 'CTR B', couleur: '#DC2626', faces: [carre(3, 3, 1)], aretes: [] },
    ],
    nuages: [],
    trajectoire: { axe: [[[-1, 0, 1], [1, 0, 1]]], couleurs: ['#4ADE80'] },
    survol: { profilPoints: [{ frac: 0 }, { frac: 0.5 }, { frac: 1 }] },
});
const cam = () => camera({ azimut: 200, elevation: 30, distance: 26, cible: [0, 0, 0.5], focale: 300, cx: 160, cy: 120 });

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
    test('volumes : remplissage très léger sans trait, contour porté par les arêtes', () => {
        const s = sceneTest();
        s.volumes[0].aretes = [{ points: [[-1, 0, 1], [1, 0, 1]], pointille: false, arriere: false }];
        const els = elementsDessin(s, cam(), {});
        const v = els.find(e => e.type === 'espace');
        assert.equal(v.alpha, 0.07);
        assert.equal(v.trait, null);
        assert.equal(els.find(e => e.type === 'arete').trait.alpha, 0.85);
    });
    test('relief plein, points projetés finis', () => {
        const els = elementsDessin(sceneTest(), cam(), {});
        els.filter(e => e.type === 'relief').forEach(e => assert.equal(e.alpha, 1));
        els.forEach(e => e.points.forEach(([x, y]) => assert.ok(Number.isFinite(x) && Number.isFinite(y))));
    });
    test('ruban coloré par la marge, scène sans trajectoire ni nuage acceptée', () => {
        const els = elementsDessin(sceneTest(), cam(), {});
        assert.match(els.find(e => e.type === 'ruban').couleur, /^rgb\(74,222,128\)$/);
        const s = sceneTest();
        delete s.trajectoire;
        delete s.nuages;
        assert.ok(elementsDessin(s, cam(), {}).length > 0);
    });
});

describe('survol', () => {
    test('fracSurvol : milieu du segment, indice borné', () => {
        const s = sceneTest();
        assert.equal(fracSurvol(s, 0), 0.25);
        assert.equal(fracSurvol(s, 1), 0.75);
        assert.equal(fracSurvol(s, 99), 0.75);
        assert.equal(fracSurvol({ survol: { profilPoints: [] } }, 0), null);
    });
});

describe('utilitaires', () => {
    test('rgbDeHex', () => {
        assert.deepEqual(rgbDeHex('#0570C3'), [5, 112, 195]);
        assert.deepEqual(rgbDeHex('#fff'), [255, 255, 255]);
        assert.deepEqual(rgbDeHex('rouge'), [148, 163, 184]);
    });
});

describe('étiquettes sans recouvrement', () => {
    const e = (id, x0, priorite, surface) => ({ id, priorite, surface, boite: { x0, y0: 0, x1: x0 + 10, y1: 10 } });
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
    test('classement des volumes par nom', () => {
        assert.equal(prioriteVolume({ nom: 'CTR PARIS' }), 0);
        assert.equal(prioriteVolume({ nom: 'TMA ORLY 1' }), 1);
        assert.equal(prioriteVolume({ nom: 'LF-R 45', rdp: true }), 2);
        assert.equal(prioriteVolume({ nom: 'SIV PARIS' }), 3);
        assert.equal(prioriteVolume({ nom: 'LTA' }), 4);
    });
});

describe('cadrage initial', () => {
    test('scène vide : cadrage fini', () => {
        const { etat } = cadrageInitial({}, 400, 300);
        assert.ok(Number.isFinite(etat.distance) && etat.distance > 0);
        assert.equal(etat.cible.length, 3);
    });
});

describe('coupe sur le tracé', () => {
    const routeVers = (lat1, lon1, n = 21) => Array.from({ length: n }, (_, i) => ({ lat: 48 + (lat1 - 48) * i / (n - 1), lon: 2 + (lon1 - 2) * i / (n - 1), elevFt: 400, frac: i / (n - 1) }));
    const camDe = (scene, l, h) => {
        const { etat, cible, focale } = cadrageInitial(scene, l, h);
        return { etat, c: camera({ azimut: etat.azimut, elevation: etat.elevation, distance: etat.distance, cible, focale, cx: l / 2, cy: h / 2 }) };
    };
    const zone = (fa, fb, lo, up) => ({ name: 'TMA TEST', lo, up, ranges: [[fa, fb]], segs: [{ fa, fb, lo, up, cls: 'D', zone: 'TMA TEST' }] });
    test('vue initiale : trois quarts au-dessus', () => {
        assert.deepEqual(vueDepart({ azimutVue: 123 }), { azimut: 123, elevation: 40 });
        assert.deepEqual(vueDepart({}), { azimut: 0, elevation: 40 });
    });
    [[48, 3.5], [46.5, 2], [47, 0.6], [49.2, 3.1]].forEach(([lat, lon]) => {
        test(`cadrage vers ${lat},${lon} : départ à gauche, tout le rideau dans le canvas`, () => {
            const scene = construireCoupe({ profile: { points: routeVers(lat, lon) }, cruiseFt: 3000, depart: 'LFPN', arrivee: 'LFOP', zones: [zone(0.3, 0.6, 1500, 6500)] });
            const l = 900, h = hauteurCanvas(900, scene);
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
    test('hauteur du canvas : ajustée au rideau, bornée', () => {
        const scene = construireCoupe({ profile: { points: routeVers(47.4, 4) }, cruiseFt: 3000, plafondFt: 4500 });
        const h = hauteurCanvas(900, scene);
        assert.ok(h >= 200 && h <= 560, String(h));
        assert.equal(h, Math.round(Math.min(560, Math.max(200, (900 - 64) * rapportCoupe(scene) + 44))));
        assert.equal(rapportCoupe({}), null);
        assert.equal(hauteurCanvas(800, {}), 400);
    });
    test('plan du sol en premier, grille de la 2D et axe au départ, verticales des points tournants en pointillé', () => {
        const pts = routeVers(48, 3.5);
        const wps = [{ icao: 'LFPN', lat: 48, lon: 2 }, { name: 'MILIEU', lat: 48, lon: 2.75 }, { icao: 'LFOP', lat: 48, lon: 3.5 }];
        const scene = construireCoupe({ profile: { points: pts }, waypoints: wps, cruiseFt: 3000, plafondFt: 4000 });
        const { c } = camDe(scene, 900, 400);
        const els = elementsDessin(scene, c, { grille: 'rgb(9,9,9)' });
        assert.equal(els[0].type, 'sol');
        assert.ok(els.some(e => e.type === 'mat'));
        const grille = els.filter(e => e.type === 'grille');
        assert.equal(grille.length, scene.reperes.grille.reduce((n, g) => n + g.segments.length, 0));
        assert.ok(grille.every(e => e.trait.couleur === 'rgb(9,9,9)'));
        assert.deepEqual(els.filter(e => e.type === 'verticale').map(e => e.trait.pointille), [true]);
        assert.ok(els.some(e => e.type === 'ruban' && e.trait.largeur >= 3));
        assert.equal(els.filter(e => ['ombre', 'graduation', 'aplomb'].includes(e.type)).length, 0);
    });
    test('relief plein : faces tournées vers l\'arrière de la caméra écartées, devant ou derrière selon le côté vu', () => {
        const scene = construireCoupe({ profile: { points: routeVers(48, 3.5) }, cruiseFt: 3000, plafondFt: 4000 });
        const { etat, c } = camDe(scene, 900, 400);
        const types = cam2 => elementsDessin(scene, cam2, {}).filter(e => e.type === 'relief').length;
        const n = scene.relief.facettes.length;
        const nAvant = scene.relief.facettes.filter(f => f.face === 'avant').length;
        assert.equal(types(c), n - nAvant - 1, 'de face : faces arrière et un bout cachés');
        const dos = camera({ ...etat, azimut: etat.azimut + 180, cible: c.cible, focale: c.focale, cx: c.cx, cy: c.cy });
        assert.ok(scene.relief.facettes.filter(f => f.face === 'avant').every(f => faceCachee(f, dos)));
        assert.ok(scene.relief.facettes.filter(f => f.face === 'arriere').every(f => !faceCachee(f, dos)));
        assert.equal(faceCachee({ coins: carre(0, 0, 0) }, c), false, 'facettes sans normale jamais écartées');
    });
    test('panneaux : remplissage léger sans arêtes internes, contour en lignes, pointillé au plafond 2D', () => {
        const scene = construireCoupe({ profile: { points: routeVers(48, 3.5) }, cruiseFt: 3000, plafondFt: 4000, zones: [zone(0.3, 0.6, 1500, 9500)] });
        const { c } = camDe(scene, 900, 400);
        const els = elementsDessin(scene, c, {});
        const faces = els.filter(e => e.type === 'espace');
        const aretes = els.filter(e => e.type === 'arete');
        assert.ok(faces.length > 0 && faces.every(f => f.trait === null && f.alpha < 0.1));
        assert.ok(aretes.length > 0 && aretes.every(a => a.ligne && a.id === 0));
        assert.ok(aretes.some(a => a.trait.pointille) && aretes.some(a => !a.trait.pointille));
        const alphas = new Set(aretes.map(a => a.trait.alpha));
        assert.ok([...alphas].some(x => alphas.has(x / 2)), 'contour de la face arrière atténué');
    });
    test('nuages du rideau dessinés comme la 2D (plus de dalles grises), relief inconnu en gris neutre', () => {
        const niveaux = [{ hPa: 925, altFt: 2500, cover: 80 }];
        const scene = construireCoupe({ profile: { points: routeVers(48, 3.5), noTerrain: true }, cruiseFt: 3000, plafondFt: 4000, nuages: { samples: [0, 0.5, 1].map(frac => ({ frac, levels: niveaux })) } });
        const { c, etat } = camDe(scene, 900, 400);
        const els = elementsDessin(scene, c, { paliers: [[0, [0, 200, 0]], [9000, [200, 0, 0]]] });
        assert.equal(els.filter(e => e.type === 'dalle').length, 0);
        const nuages = els.filter(e => e.type === 'nuage');
        assert.ok(nuages.length > 0 && nuages.every(n => n.nuage && n.formes.sous.length && n.formes.sous.every(f => f.length >= 3 && f.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)))));
        const dos = camera({ azimut: etat.azimut + 180, elevation: etat.elevation, distance: etat.distance, cible: c.cible, focale: c.focale, cx: 450, cy: 200 });
        assert.equal(elementsDessin(scene, dos, {}).filter(e => e.type === 'nuage').length, 0, 'nuages cachés sur une branche vue de dos');
        const connu = construireCoupe({ profile: { points: routeVers(48, 3.5) }, cruiseFt: 3000, plafondFt: 4000 });
        const relief = sc => elementsDessin(sc, c, { paliers: [[0, [0, 200, 0]], [9000, [200, 0, 0]]] }).find(e => e.type === 'relief').couleur;
        assert.notEqual(relief(scene), relief(connu));
    });
    test('légende : relief inconnu signalé', () => {
        assert.equal(legendeRelief({ noTerrain: true }), 'relief3dInconnu');
        assert.equal(legendeRelief({}), null);
    });
    test('volumes du rideau en contours : remplissage très léger, R/D/P en rouge marqué', () => {
        const tma = styleVolume({ couleur: '#0570C3' });
        assert.ok(tma.alpha >= 0.06 && tma.alpha <= 0.08);
        assert.equal(tma.couleur, 'rgb(5,112,195)');
        const r = styleVolume({ couleur: '#0570C3', rdp: true });
        assert.equal(r.couleur, `rgb(${rgbDeHex(RDP_COLOR).join(',')})`);
        assert.ok(r.trait.largeur > tma.trait.largeur);
        assert.equal(r.trait.alpha, 1);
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
        const rel = elementsDessin(sceneTest(), cam(), { paliers: p }).filter(e => e.type === 'relief');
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
    test('redimensionnement : rotation, zoom et déplacement de l\'utilisateur conservés', () => {
        const cadre = { etat: { azimut: 90, elevation: 40, distance: 200, distanceBase: 200, cible: [10, 20, 1] } };
        assert.equal(etatApresRedimension(null, cadre), cadre.etat);
        const ancien = { azimut: 90, elevation: 40, distance: 100, distanceBase: 100, cible: [0, 0, 1] };
        const tourne = { azimut: 140, elevation: 45, distance: 50, distanceBase: 100, cible: [3, -2, 1] };
        assert.deepEqual(etatApresRedimension(tourne, cadre, ancien), { azimut: 140, elevation: 45, distance: 100, distanceBase: 200, cible: [13, 18, 1] });
    });
    test('appui sans glisser : bulle de survol au doigt ou au stylet, jamais à la souris', () => {
        assert.equal(survolApresAppui('touch', false), true);
        assert.equal(survolApresAppui('pen', false), true);
        assert.equal(survolApresAppui('touch', true), false);
        assert.equal(survolApresAppui('mouse', false), false);
    });
});

describe('textes de la 2D posés sur la coupe', () => {
    const routeVers = (lat1, lon1, n = 41, elevFt = 400) => Array.from({ length: n }, (_, i) => ({ lat: 48 + (lat1 - 48) * i / (n - 1), lon: 2 + (lon1 - 2) * i / (n - 1), elevFt, frac: i / (n - 1) }));
    const vueDe = (scene, l, h) => {
        const cad = cadrageInitial(scene, l, h);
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
            const l = 900, h = hauteurCanvas(l, scene);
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
        const l = 900, h = hauteurCanvas(l, scene);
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
        const l = 700, h = hauteurCanvas(l, scene);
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

describe('gestes de la vue 3D : déplacement, rotation, inclinaison', () => {
    const vue = { focale: 900, cx: 450, cy: 200 };
    const depart = () => ({ azimut: 200, elevation: 40, distance: 60, distanceBase: 60, cible: [5, -3, 1] });
    const camDe = e => camera({ azimut: e.azimut, elevation: e.elevation, distance: e.distance, cible: e.cible, focale: vue.focale, cx: vue.cx, cy: vue.cy });
    const ecranDe = (e, p) => projeter(p, camDe(e));
    const proche = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

    test('intention : doigt ou souris gauche = déplacer, clic droit ou Maj + gauche = pivoter, deux doigts = multi', () => {
        assert.equal(intentionGeste({ pointeurs: 1, type: 'touch' }), 'deplacer');
        assert.equal(intentionGeste({ pointeurs: 1, type: 'pen' }), 'deplacer');
        assert.equal(intentionGeste({ pointeurs: 1, type: 'mouse', bouton: 0 }), 'deplacer');
        assert.equal(intentionGeste({ pointeurs: 1, type: 'mouse', bouton: 2 }), 'pivoter');
        assert.equal(intentionGeste({ pointeurs: 1, type: 'mouse', bouton: 0, majuscule: true }), 'pivoter');
        assert.equal(intentionGeste({ pointeurs: 1, type: 'touch', bouton: 0, majuscule: true }), 'deplacer');
        assert.equal(intentionGeste({ pointeurs: 2, type: 'touch' }), 'multi');
    });
    test('un appui court n\'est pas un glissement, un trajet de plus de 3 px l\'est', () => {
        assert.equal(aBouge(100, 100, 101, 101), false);
        assert.equal(aBouge(100, 100, 100, 100), false);
        assert.equal(aBouge(100, 100, 104, 100), true);
        assert.equal(aBouge(100, 100, 100, 95), true);
    });
    test('double appui : deux appuis proches dans le temps et l\'espace', () => {
        assert.equal(estDoubleAppui({ t: 1000, x: 50, y: 50 }, { t: 1200, x: 60, y: 55 }), true);
        assert.equal(estDoubleAppui({ t: 1000, x: 50, y: 50 }, { t: 1500, x: 50, y: 50 }), false);
        assert.equal(estDoubleAppui({ t: 1000, x: 50, y: 50 }, { t: 1100, x: 200, y: 50 }), false);
        assert.equal(estDoubleAppui(null, { t: 1, x: 0, y: 0 }), false);
    });
    test('déplacement à droite de N px : le point de la scène au centre suit le doigt de N px vers la droite', () => {
        const e = depart();
        const centre = e.cible;
        const avant = ecranDe(e, centre);
        proche(avant.x, vue.cx);
        [40, 150].forEach(n => {
            const e2 = appliquerDeplacement(e, n, 0, vue);
            const apres = ecranDe(e2, centre);
            proche(apres.x - avant.x, n, 1e-6);
            proche(apres.y - avant.y, 0, 1e-6);
        });
    });
    test('déplacement vers le bas : la scène descend à l\'écran ; en diagonale, le point sous le doigt reste sous le doigt', () => {
        const e = depart();
        const centre = e.cible;
        const e2 = appliquerDeplacement(e, 0, 30, vue);
        proche(ecranDe(e2, centre).y - vue.cy, 30, 1e-6);
        const px = 300, py = 280;
        const sous = (() => {
            const cam = camDe(e);
            const dir = [0, 1, 2].map(i => vue.focale * cam.avant[i] + (px - vue.cx) * cam.droite[i] + (vue.cy - py) * cam.haut[i]);
            const s = (e.cible[2] - cam.position[2]) / dir[2];
            return [0, 1, 2].map(i => cam.position[i] + s * dir[i]);
        })();
        const e3 = appliquerDeplacement(e, 55, -20, vue, null, px, py);
        const q = ecranDe(e3, sous);
        proche(q.x, px + 55, 1e-6);
        proche(q.y, py - 20, 1e-6);
        assert.equal(e3.cible[2], e.cible[2]);
    });
    test('le déplacement ne change ni l\'azimut, ni l\'élévation, ni la distance et ne modifie pas l\'état reçu', () => {
        const e = depart(), copie = JSON.parse(JSON.stringify(e));
        const e2 = appliquerDeplacement(e, 20, 20, vue);
        assert.deepEqual({ ...e2, cible: 0 }, { ...e, cible: 0 });
        assert.deepEqual(e, copie);
    });
    test('déplacement borné : la cible ne sort jamais de la boîte de la scène élargie', () => {
        const lim = limitesDeplacement([[0, 0, 0], [100, 0, 0], [100, 10, 5], [0, 10, 5]]);
        assert.deepEqual(lim, { x0: -10, x1: 110, y0: -10, y1: 20 });
        let e = depart();
        for (let i = 0; i < 100; i++) e = appliquerDeplacement(e, -500, 0, vue, lim);
        assert.ok(e.cible[0] >= lim.x0 - 1e-9 && e.cible[0] <= lim.x1 + 1e-9 && e.cible[1] >= lim.y0 - 1e-9 && e.cible[1] <= lim.y1 + 1e-9);
        assert.deepEqual(borneCible([500, -500, 7], lim), [110, -10, 7]);
        assert.deepEqual(borneCible([1, 2, 3], null), [1, 2, 3]);
        assert.equal(limitesDeplacement([]), null);
    });
    test('rotation à la souris : glisser vers la droite emmène le côté proche de la scène vers la droite', () => {
        const e = depart();
        const proches = [e.cible[0] - Math.sin(200 * Math.PI / 180) * 20, e.cible[1] - Math.cos(200 * Math.PI / 180) * 20, e.cible[2]];
        const x0 = ecranDe(e, proches).x;
        const droite = appliquerRotation(e, 25, 0);
        assert.ok(ecranDe(droite, proches).x > x0, 'vers la droite');
        assert.ok(droite.azimut > e.azimut);
        const gauche = appliquerRotation(e, -25, 0);
        assert.ok(ecranDe(gauche, proches).x < x0, 'vers la gauche');
        assert.equal(droite.elevation, e.elevation);
    });
    test('inclinaison : glisser vers le bas relève la caméra (plus de dessus), vers le haut l\'abaisse, bornée de 10 à 80 degrés', () => {
        const e = depart();
        assert.ok(appliquerInclinaison(e, 30).elevation > e.elevation);
        assert.ok(appliquerInclinaison(e, -30).elevation < e.elevation);
        assert.equal(appliquerInclinaison(e, 100000).elevation, 80);
        assert.equal(appliquerInclinaison(e, -100000).elevation, 10);
        assert.ok(appliquerRotation(e, 0, 30).elevation > e.elevation);
        assert.equal(appliquerRotation(e, 0, -100000).elevation, 10);
        const sol = (el) => ecranDe({ ...e, elevation: el }, [e.cible[0] + Math.sin(200 * Math.PI / 180) * 10, e.cible[1] + Math.cos(200 * Math.PI / 180) * 10, e.cible[2]]).y;
        assert.ok(sol(60) < sol(20), 'le fond de la scène monte à l\'écran quand on voit plus le dessus');
    });
    test('torsion à deux doigts : horaire à l\'écran = sens horaire de la scène vue de dessus, le côté proche part à gauche', () => {
        const e = depart();
        const proches = [e.cible[0] - Math.sin(200 * Math.PI / 180) * 20, e.cible[1] - Math.cos(200 * Math.PI / 180) * 20, e.cible[2]];
        const horaire = appliquerTorsion(e, 15);
        assert.equal(horaire.azimut, e.azimut - 15);
        assert.ok(ecranDe(horaire, proches).x < ecranDe(e, proches).x);
        assert.equal(appliquerTorsion(e, NaN).azimut, e.azimut);
    });
    test('deux doigts : écartement = zoom avant, rotation du couple, glissement vertical commun = inclinaison', () => {
        const g = geste2Doigts([[100, 100], [200, 100]], [[50, 100], [250, 100]]);
        proche(g.zoom, 0.5);
        proche(g.angle, 0);
        proche(g.dy, 0);
        const r = geste2Doigts([[100, 100], [200, 100]], [[100, 100], [200, 117.6327]]);
        assert.ok(r.angle > 9 && r.angle < 11, String(r.angle));
        const v = geste2Doigts([[100, 100], [200, 100]], [[100, 130], [200, 130]]);
        proche(v.dy, 30);
        proche(v.zoom, 1);
        proche(v.angle, 0);
        const saut = geste2Doigts([[0, 0], [10, 0]], [[0, 0], [-10, 1]]);
        assert.ok(Math.abs(saut.angle) <= 180);
    });
    test('geste à deux doigts appliqué : zoom, torsion et inclinaison ensemble, distance bornée', () => {
        const e = depart();
        const avant = [[400, 200], [500, 200]];
        const e2 = appliquerGeste2Doigts(e, avant, [[350, 220], [550, 220]], vue);
        assert.ok(e2.distance < e.distance);
        assert.ok(e2.elevation > e.elevation);
        proche(e2.azimut, e.azimut);
        const tourne = appliquerGeste2Doigts(e, avant, [[400, 200], [500, 217.6327]], vue);
        assert.ok(tourne.azimut < e.azimut);
        let z = e;
        for (let i = 0; i < 60; i++) z = appliquerGeste2Doigts(z, avant, [[0, 200], [900, 200]], vue);
        assert.ok(Math.abs(z.distance - e.distanceBase * 0.3) < 1e-9);
    });
    test('zoom : le point sous le curseur reste sous le curseur, distance bornée de 0,3 à 3 fois la distance de départ', () => {
        const e = depart();
        const px = 600, py = 260;
        const cam = camDe(e);
        const dir = [0, 1, 2].map(i => vue.focale * cam.avant[i] + (px - vue.cx) * cam.droite[i] + (vue.cy - py) * cam.haut[i]);
        const s = (e.cible[2] - cam.position[2]) / dir[2];
        const sous = [0, 1, 2].map(i => cam.position[i] + s * dir[i]);
        const z = appliquerZoom(e, 0.7, vue, null, px, py);
        assert.ok(z.distance < e.distance);
        const q = ecranDe(z, sous);
        proche(q.x, px, 1e-6);
        proche(q.y, py, 1e-6);
        let a = e;
        for (let i = 0; i < 40; i++) a = appliquerZoom(a, 0.5);
        proche(a.distance, e.distanceBase * 0.3, 1e-9);
        for (let i = 0; i < 40; i++) a = appliquerZoom(a, 2);
        proche(a.distance, e.distanceBase * 3, 1e-9);
        assert.deepEqual(appliquerZoom(e, NaN), e);
    });
    test('double-clic : l\'état de départ reste intact après les gestes, on y revient tel quel', () => {
        const d = depart(), copie = JSON.parse(JSON.stringify(d));
        let e = d;
        e = appliquerDeplacement(e, 80, -30, vue);
        e = appliquerRotation(e, 40, 20);
        e = appliquerZoom(e, 0.6, vue, null, 300, 200);
        assert.notDeepEqual(e, d);
        assert.deepEqual(d, copie);
    });
});

describe('vue 3D : ordre de dessin des nuages sur une longue route', () => {
    const n = 55;
    const longue = Array.from({ length: n }, (_, i) => ({ lat: 45, lon: 2 + 1.27 * i / (n - 1), elevFt: 300 + 2400 * Math.max(0, 1 - Math.abs(i - 8) / 5), frac: i / (n - 1) }));
    const couche = { samples: [0, 0.25, 0.5, 0.75, 1].map(frac => ({ frac, levels: [{ hPa: 925, altFt: 2500, cover: 100 }] })) };
    const zone = { name: 'TMA TEST', lo: 1500, up: 4500, ranges: [[0.1, 0.9]], segs: [{ fa: 0.1, fb: 0.9, lo: 1500, up: 4500, cls: 'D', zone: 'TMA TEST' }] };
    const scene = construireCoupe({ profile: { points: longue }, cruiseFt: 2500, plafondFt: 6000, nuages: couche, zones: [zone] });
    const { etat, cible, focale } = cadrageInitial(scene, 900, 400);
    const c = camera({ azimut: etat.azimut, elevation: etat.elevation, distance: etat.distance, cible, focale, cx: 450, cy: 200 });
    const els = elementsDessin(scene, c, {});
    const rang = new Map(els.map((e, i) => [e, i]));
    const nuages = els.filter(e => e.type === 'nuage');
    const xy = scene.chemin.xy;
    const procheFrac = profondeurSol([...xy[0], 0], c) < profondeurSol([...xy[n - 1], 0], c) ? 0 : 1;
    const loin = f => Math.abs(f - procheFrac) > 0.5;

    test('un morceau de nuage par segment, sur toute la longueur', () => {
        assert.ok(nuages.length >= n - 2);
        assert.ok(nuages.some(e => loin(e.frac)) && nuages.some(e => !loin(e.frac)));
    });
    test('la ligne de vol passe toujours devant les nuages de son segment, aux deux bouts de la route', () => {
        nuages.forEach(e => {
            const ruban = els.find(r => r.type === 'ruban' && r.index === e.segment);
            assert.ok(rang.get(ruban) > rang.get(e), `segment ${e.segment}`);
        });
    });
    test('les bords avant des espaces passent devant les nuages qu\'ils traversent', () => {
        const dedans = (q, [x, y]) => {
            let signe = 0;
            for (let i = 0; i < q.length; i++) {
                const a = q[i], b = q[(i + 1) % q.length];
                const v = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
                if (Math.abs(v) < 1e-9) continue;
                if (signe && Math.sign(v) !== signe) return false;
                signe = Math.sign(v);
            }
            return true;
        };
        const avant = els.filter(e => e.type === 'arete' && !e.arriere);
        let paires = 0;
        nuages.forEach(e => avant.filter(a => a.points.every(p => dedans(e.cadre, p))).forEach(a => {
            paires++;
            assert.ok(rang.get(a) > rang.get(e), `segment ${e.segment}`);
        }));
        assert.ok(paires > 20, `${paires} bords vérifiés`);
    });
    test('le relief proche couvre les nuages lointains, le relief du segment couvre le bas de son nuage, le dessus du segment reste derrière', () => {
        const relief = els.filter(e => e.type === 'relief');
        nuages.filter(e => loin(e.frac)).forEach(e => {
            relief.filter(r => !loin(r.frac)).forEach(r => assert.ok(rang.get(r) > rang.get(e), `nuage ${e.frac} / relief ${r.frac}`));
        });
        nuages.forEach(e => {
            const memes = relief.filter(r => Math.abs(r.frac - e.frac) < 1e-9);
            const avant = memes.find(r => r.face === 'avant'), dessus = memes.find(r => r.face === 'dessus');
            if (avant) assert.ok(rang.get(avant) > rang.get(e), `avant ${e.segment}`);
            if (dessus) assert.ok(rang.get(dessus) < rang.get(e), `dessus ${e.segment}`);
        });
    });
    test('nuage dessiné dans le cadre de son segment, élargi d\'un pixel pour ne pas laisser de couture', () => {
        nuages.forEach(e => assert.ok(e.cadre.length >= 3 && e.cadre.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))));
        const carre = [[0, 0], [10, 0], [10, 10], [0, 10]];
        const attendu = [[-1, -1], [11, -1], [11, 11], [-1, 11]];
        [carre, [...carre].reverse()].forEach((q, k) => {
            const r = elargirPolygone(q, 1);
            (k ? [...attendu].reverse() : attendu).forEach((p, i) => assert.ok(Math.abs(r[i][0] - p[0]) < 1e-9 && Math.abs(r[i][1] - p[1]) < 1e-9, `${r[i]}`));
        });
        assert.deepEqual(elargirPolygone([[0, 0], [1, 1]], 1), [[0, 0], [1, 1]]);
    });
    test('profondeur de tri horizontale : la hauteur ne change pas l\'ordre des éléments de la face avant', () => {
        assert.equal(profondeurSol([3, 4, 0], c), profondeurSol([3, 4, 50], c));
        assert.ok(profondeurSol([...xy[n - 1 - procheFrac * (n - 1)], 0], c) > profondeurSol([...xy[procheFrac * (n - 1)], 0], c));
    });
});

describe('vue 3D : mention CB, reprise de la vue, gestes', () => {
    const route = Array.from({ length: 21 }, (_, i) => ({ lat: 48, lon: 2 + 0.5 * i / 20, elevFt: 400, frac: i / 20 }));
    const niveaux = [{ hPa: 925, altFt: 2500, cover: 90 }, { hPa: 850, altFt: 5000, cover: 90 }, { hPa: 700, altFt: 10000, cover: 90 }];
    const orage = { samples: [0, 0.25, 0.5, 0.75, 1].map((frac, i) => ({ frac, levels: niveaux, cape: i === 2 ? 1500 : 0, weatherCode: i === 2 ? 95 : 0 })) };
    const camDe = (scene, l, h, decalage = 0) => {
        const { etat, cible, focale, kmParPx } = cadrageInitial(scene, l, h);
        return { etat, k: kmParPx, c: camera({ azimut: etat.azimut + decalage, elevation: etat.elevation, distance: etat.distance, cible, focale, cx: l / 2, cy: h / 2 }) };
    };
    test('« CB possible » écrit en premier, dans la couleur de la 2D, caché vu de dos', () => {
        const scene = construireCoupe({ profile: { points: route }, cruiseFt: 3000, plafondFt: 8000, nuages: orage });
        const t = scene.textes.find(x => x.style === 'cb');
        assert.ok(t);
        assert.ok(prioriteTexte(t, scene) < prioriteTexte({ style: 'nom', role: 'depart' }, scene));
        assert.equal(couleurTexte(t, { text: 'T', muted: 'M' }, scene), COULEUR_CB);
        assert.equal(policeTexte('cb', 12), '700 12px "DM Mono", monospace');
        const face = camDe(scene, 900, 400);
        assert.ok(textesEcran(scene, face.c, face.k).some(e => e.t.style === 'cb'));
        const dos = camDe(scene, 900, 400, 180);
        assert.equal(textesEcran(scene, dos.c, dos.k).filter(e => e.t.style === 'cb').length, 0);
        assert.ok(pointsTextesCadre(scene, face.k).length > pointsTextesCadre({ ...scene, textes: scene.textes.filter(x => x.style !== 'cb') }, face.k).length, 'la mention entre dans le cadrage initial');
    });
    test('nuages arrivés pendant la vue 3D : la vue du pilote est gardée, recalée sur le nouveau cadre ; première ouverture cadrée', () => {
        const sans = construireCoupe({ profile: { points: route }, cruiseFt: 3000, plafondFt: 6000 });
        const avec = construireCoupe({ profile: { points: route }, cruiseFt: 3000, plafondFt: 9000, nuages: orage });
        const ancien = cadrageInitial(sans, 900, 400), nouveau = cadrageInitial(avec, 900, 400);
        const pilote = { ...ancien.etat, azimut: ancien.etat.azimut + 70, elevation: 62, distance: ancien.etat.distance * 0.5, cible: ancien.etat.cible.map((v, i) => v + [3, -2, 0][i]) };
        const e = etatPremierCadrage(nouveau, { etat: pilote, depart: ancien.etat });
        assert.equal(e.azimut, pilote.azimut);
        assert.equal(e.elevation, 62);
        assert.ok(Math.abs(e.distance - nouveau.etat.distanceBase * 0.5) < 1e-9);
        assert.equal(e.distanceBase, nouveau.etat.distanceBase);
        e.cible.forEach((v, i) => assert.ok(Math.abs(v - (nouveau.etat.cible[i] + [3, -2, 0][i])) < 1e-9));
        assert.deepEqual(etatPremierCadrage(nouveau, null), nouveau.etat);
        assert.deepEqual(etatPremierCadrage(nouveau, { etat: null, depart: null }), nouveau.etat);
    });
    test('textes réduits sur un écran étroit, comme la 2D (9 px) ; pleine taille sur un écran large', () => {
        assert.equal(echelleTexte(900), 1);
        assert.equal(echelleTexte(560), 1);
        assert.equal(echelleTexte(309), 0.75);
        assert.ok(echelleTexte(480) > 0.75 && echelleTexte(480) < 1);
        const scene = construireCoupe({ profile: { points: route }, cruiseFt: 3000, plafondFt: 8000 });
        const echelleEcran = (l, h) => {
            const { c, k } = camDe(scene, l, h);
            const e = textesEcran(scene, c, k)[0];
            const [, , cc, d] = e.matrice;
            return Math.hypot(cc, d);
        };
        assert.ok(Math.abs(echelleEcran(900, 400) - 1) < 0.15);
        assert.ok(Math.abs(echelleEcran(309, 200) - 0.75) < 0.12);
    });
    test('après un pincement, le doigt restant reprend le déplacement', () => {
        const multi = { x: 0, y: 0, bouge: true, multi: true, intention: 'deplacer' };
        assert.deepEqual(glisseApresLacher(multi, [[120, 80]]), { x: 120, y: 80, bouge: true, multi: false, intention: 'deplacer' });
        assert.equal(glisseApresLacher(multi, []), null);
        assert.equal(glisseApresLacher(multi, [[1, 1], [2, 2]]), multi);
        const simple = { x: 5, y: 5, bouge: false, multi: false, intention: 'pivoter' };
        assert.equal(glisseApresLacher(simple, [[5, 5]]), simple);
    });
    test('molette : un cran en lignes ou en pages zoome autant qu\'en pixels', () => {
        assert.equal(facteurMolette(100, 0), Math.exp(100 * 0.0015));
        assert.equal(facteurMolette(3, 1), facteurMolette(48, 0));
        assert.equal(facteurMolette(1, 2, 400), facteurMolette(400, 0));
        assert.ok(facteurMolette(-3, 1) < 1 && facteurMolette(3, 1) > 1);
        assert.equal(facteurMolette(NaN, 0), 1);
    });
    const vue = { focale: 900, cx: 450, cy: 200 };
    const camE = e => camera({ azimut: e.azimut, elevation: e.elevation, distance: e.distance, cible: e.cible, focale: vue.focale, cx: vue.cx, cy: vue.cy });
    const solSous = (e, px, py) => {
        const cam = camE(e);
        const dir = [0, 1, 2].map(i => vue.focale * cam.avant[i] + (px - vue.cx) * cam.droite[i] + (vue.cy - py) * cam.haut[i]);
        const s = (e.cible[2] - cam.position[2]) / dir[2];
        return [0, 1, 2].map(i => cam.position[i] + s * dir[i]);
    };
    test('torsion à deux doigts : la scène tourne autour du milieu des doigts, pas du centre de l\'écran', () => {
        const e = { azimut: 200, elevation: 40, distance: 60, distanceBase: 60, cible: [5, -3, 1] };
        const avant = [[560, 260], [680, 300]];
        const angle = 25 * Math.PI / 180;
        const m = [620, 280];
        const tourner = ([x, y]) => [m[0] + (x - m[0]) * Math.cos(angle) - (y - m[1]) * Math.sin(angle), m[1] + (x - m[0]) * Math.sin(angle) + (y - m[1]) * Math.cos(angle)];
        const apres = avant.map(tourner);
        const sous = solSous(e, m[0], m[1]);
        const e2 = appliquerGeste2Doigts(e, avant, apres, vue);
        assert.ok(Math.abs(e2.azimut - e.azimut) > 20);
        const q = projeter(sous, camE(e2));
        assert.ok(Math.abs(q.x - m[0]) < 1e-6 && Math.abs(q.y - m[1]) < 1e-6, `${q.x},${q.y}`);
    });
    test('déplacement avec le doigt au-dessus de l\'horizon (repli) : la scène suit le doigt, à droite et vers le bas', () => {
        const e = { azimut: 200, elevation: 10, distance: 60, distanceBase: 60, cible: [5, -3, 1] };
        const px = 450, py = 0;
        const cam = camE(e);
        const dirZ = vue.focale * cam.avant[2] + (vue.cy - py) * cam.haut[2];
        assert.ok(dirZ > -0.02 * vue.focale, 'rayon au-dessus de l\'horizon : branche de repli');
        const point = e.cible;
        const avant = projeter(point, cam);
        const droite = appliquerDeplacement(e, 40, 0, vue, null, px, py);
        const qd = projeter(point, camE(droite));
        assert.ok(Math.abs(qd.x - avant.x - 40) < 1e-6, `droite ${qd.x - avant.x}`);
        assert.ok(Math.abs(qd.y - avant.y) < 1e-6);
        const bas = appliquerDeplacement(e, 0, 30, vue, null, px, py);
        const qb = projeter(point, camE(bas));
        assert.ok(qb.y - avant.y > 10, `bas ${qb.y - avant.y}`);
        assert.ok(Math.abs(qb.x - avant.x) < 1e-6);
        const gauche = appliquerDeplacement(e, -40, 0, vue, null, px, py);
        assert.ok(projeter(point, camE(gauche)).x < avant.x);
    });
});
