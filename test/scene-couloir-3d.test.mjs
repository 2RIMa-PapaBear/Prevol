import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { espaceRetenuCoupe, computeRouteAirspaces, espaceAuNiveauDeCroisiere } from '../js/airspace-profile.js';
import { hauteurScene } from '../js/scene-3d-commun.js';
import { altitudeOnProfile, chartStepFt, chartTopFt, clearanceColor } from '../js/route-elevation.js';
import { branchesCouloir, pointsEchantillonCouloir, construireCouloir, pointProche, assemblerDonneesCoupe, MAX_FACETTES, exagerationCouloir, EXAGERATION_MIN, EXAGERATION_MAX, RAPPORT_BANDE, azimutLateral, plafondCouloir, graduationsFt, pasAplombsNm } from '../js/scene-couloir-3d.js';

const KM_NM = 1.852;
const route = (n, lonFin = 2.5, lat = 45) => Array.from({ length: n }, (_, i) => ({ lat, lon: 2 + (lonFin - 2) * i / (n - 1), elevFt: 500, frac: i / (n - 1) }));
const carre = (lat, lon, demi) => ({
    type: 'Polygon',
    coordinates: [[[lon - demi, lat - demi], [lon + demi, lat - demi], [lon + demi, lat + demi], [lon - demi, lat + demi], [lon - demi, lat - demi]]],
});
const espace = (extra) => ({ name: 'TMA TEST', type: 'TMA', geometry: carre(45, 2.25, 0.1), lowerLimit: { value: 1500, unit: 1, ref: 'AMSL' }, upperLimit: { value: 65, unit: 6, ref: 'STD' }, ...extra });
const aire = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

describe('couloir 3D : espaceRetenuCoupe', () => {
    test('FIR exclue, zone SIA R retenue', () => {
        assert.equal(espaceRetenuCoupe({ name: 'PARIS FIR' }), false);
        assert.equal(espaceRetenuCoupe({ name: 'LF-R 45', _sia: true }), true);
    });
});

describe('couloir 3D : branches', () => {
    test('trois points tournants : deux branches', () => {
        const pts = route(11);
        const wps = [pts[0], pts[5], pts[10]];
        assert.equal(branchesCouloir(pts, wps).length, 2);
    });
    test('route de 1 NM : une branche, rectangle d\'aire > 0', () => {
        const pts = route(5, 2 + 1 / 60 / Math.cos(45 * Math.PI / 180));
        const b = branchesCouloir(pts, null);
        assert.equal(b.length, 1);
        assert.ok(aire(b[0].rectangle) > 0);
    });
});

describe('couloir 3D : relief', () => {
    test('300 NM, 8 branches : au plus 3 000 facettes', () => {
        const lonFin = 2 + 300 / 60 / Math.cos(45 * Math.PI / 180);
        const pts = route(301, lonFin);
        const wps = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => pts[Math.round(k * 300 / 8)]);
        const scene = construireCouloir({ profile: { points: pts }, waypoints: wps, cruiseFt: 4500, espaces: [], altitudes: null });
        assert.ok(scene.relief.facettes.length <= MAX_FACETTES, String(scene.relief.facettes.length));
        assert.ok(scene.relief.facettes.length > 1000);
    });
    test('altitudes null : relief plat, facettes présentes', () => {
        const scene = construireCouloir({ profile: { points: route(21) }, cruiseFt: 3000, espaces: [], altitudes: null });
        assert.equal(scene.reliefPlat, true);
        assert.ok(scene.relief.facettes.length > 0);
    });
    test('échantillons alignés : relief non plat, altitudes reprises', () => {
        const pts = route(21);
        const b = branchesCouloir(pts, null);
        const base = construireCouloir({ profile: { points: pts }, cruiseFt: 3000, espaces: [], altitudes: null });
        const n = pointsEchantillonCouloir(b, base.repere).length;
        const scene = construireCouloir({ profile: { points: pts }, cruiseFt: 3000, espaces: [], altitudes: new Array(n).fill(2000) });
        assert.equal(scene.reliefPlat, false);
        assert.ok(scene.relief.facettes.every(f => Math.abs(f.altMoyFt - 2000) < 1e-6));
    });
});

describe('couloir 3D : volumes', () => {
    const profile = { points: route(21) };
    test('espace carré sur la route : un volume, dessus à FL065, rien à plus de 5 NM de l\'axe', () => {
        const scene = construireCouloir({ profile, cruiseFt: 3000, espaces: [espace()], altitudes: null, plafondFt: 8000 });
        assert.equal(scene.volumes.length, 1);
        const zHaut = hauteurScene(6500, scene.exag);
        const sommets = scene.volumes[0].faces.flat();
        assert.ok(sommets.some(p => Math.abs(p[2] - zHaut) < 1e-9));
        const yAxe = scene.repere.versXY(45, 2)[1];
        assert.ok(sommets.every(p => Math.abs(p[1] - yAxe) <= 5 * KM_NM + 0.01));
    });
    test('TMA jusqu\'au FL195 : écrêtée au plafond affiché par la coupe 2D', () => {
        const scene = construireCouloir({ profile, cruiseFt: 3000, espaces: [espace({ upperLimit: { value: 195, unit: 6, ref: 'STD' } })], altitudes: null, plafondFt: 4500 });
        const zMax = Math.max(...scene.volumes[0].faces.flat().map(p => p[2]));
        assert.ok(Math.abs(zMax - hauteurScene(4500, scene.exag)) < 1e-9);
        assert.equal(scene.plafondFt, 4500);
        assert.ok(Math.abs(Math.max(...scene.mur.coins.map(p => p[2])) - hauteurScene(4500, scene.exag)) < 1e-9);
    });
    test('espace dont le plancher dépasse le plafond affiché : absent', () => {
        const scene = construireCouloir({ profile, cruiseFt: 3000, espaces: [espace({ name: 'TMA HAUTE', lowerLimit: { value: 5000, unit: 1, ref: 'AMSL' } })], altitudes: null, plafondFt: 4500 });
        assert.equal(scene.volumes.length, 0);
    });
    test('cercle réel (Point + radius {value} km) : volume et survol', () => {
        const as = espace({ name: 'CTR ROND', geometry: { type: 'Point', coordinates: [2.25, 45] }, radius: { value: 8 } });
        const scene = construireCouloir({ profile, cruiseFt: 4000, espaces: [as], altitudes: null });
        assert.equal(scene.volumes.length, 1);
        assert.deepEqual(pointProche(scene, 0.5).zones, ['CTR ROND']);
        assert.deepEqual(pointProche(scene, 0.05).zones, []);
    });
    test('espace à 10 NM de la route : aucun volume', () => {
        const lat = 45 + 10 / 60;
        const scene = construireCouloir({ profile, cruiseFt: 3000, espaces: [espace({ geometry: carre(lat, 2.25, 0.01) })], altitudes: null });
        assert.equal(scene.volumes.length, 0);
    });
    test('filtre d\'altitude de la coupe 2D : plancher très au-dessus de la croisière absent, zone R présente', () => {
        const haut = espace({ name: 'CTA HAUT', lowerLimit: { value: 195, unit: 6, ref: 'STD' }, upperLimit: { value: 460, unit: 6, ref: 'STD' } });
        const zoneR = espace({ name: 'LF-R 45', _sia: true, lowerLimit: { value: 195, unit: 6, ref: 'STD' }, upperLimit: { value: 460, unit: 6, ref: 'STD' } });
        const bas = espace({ name: 'TMA BASSE' });
        const scene = construireCouloir({ profile, cruiseFt: 3000, espaces: [haut, zoneR, bas], altitudes: null, plafondFt: 50000 });
        assert.deepEqual(scene.volumes.map(v => v.nom).sort(), ['LF-R 45', 'TMA BASSE']);
    });
    test('sans croisière : aucun filtre d\'altitude', () => {
        const haut = espace({ name: 'TMA HAUTE', lowerLimit: { value: 125, unit: 6, ref: 'STD' }, upperLimit: { value: 195, unit: 6, ref: 'STD' } });
        const scene = construireCouloir({ profile, cruiseFt: 0, espaces: [haut], altitudes: null, plafondFt: 25000 });
        assert.equal(scene.volumes.length, 1);
    });
    test('espace sans plafond : jamais dessiné', () => {
        const scene = construireCouloir({ profile, cruiseFt: 3000, espaces: [espace({ upperLimit: undefined })], altitudes: null });
        assert.equal(scene.volumes.length, 0);
    });
    test('plancher SFC sous un relief à 2 000 ft : jamais dessiné sous le terrain', () => {
        const pts = route(21);
        const b = branchesCouloir(pts, null);
        const base = construireCouloir({ profile: { points: pts }, cruiseFt: 5000, espaces: [], altitudes: null });
        const n = pointsEchantillonCouloir(b, base.repere).length;
        const as = espace({ lowerLimit: { value: 0, unit: 1, ref: 'AMSL' } });
        const scene = construireCouloir({ profile: { points: pts }, cruiseFt: 5000, espaces: [as], altitudes: new Array(n).fill(2000) });
        assert.equal(scene.volumes.length, 1);
        const zMin = Math.min(...scene.volumes[0].faces.flat().map(p => p[2]));
        assert.ok(zMin >= hauteurScene(2000, scene.exag) - 1e-9);
    });
    test('plancher ASFC : ajouté à l\'altitude du terrain', () => {
        const pts = route(21);
        const b = branchesCouloir(pts, null);
        const base = construireCouloir({ profile: { points: pts }, cruiseFt: 5000, espaces: [], altitudes: null });
        const n = pointsEchantillonCouloir(b, base.repere).length;
        const as = espace({ lowerLimit: { value: 1000, unit: 1, ref: 'ASFC' } });
        const scene = construireCouloir({ profile: { points: pts }, cruiseFt: 5000, espaces: [as], altitudes: new Array(n).fill(2000) });
        const zMin = Math.min(...scene.volumes[0].faces.flat().map(p => p[2]));
        assert.ok(Math.abs(zMin - hauteurScene(3000, scene.exag)) < 1e-9);
    });
});

describe('couloir 3D : nuages, trajectoire, survol', () => {
    const profile = { points: route(21) };
    const niveaux = [{ altFt: 2500, cover: 80 }, { altFt: 5000, cover: 90 }];
    test('dalles à la base du premier niveau couvert ; aucun échantillon, aucune dalle', () => {
        const avec = construireCouloir({ profile, cruiseFt: 3000, espaces: [], nuages: { samples: [{ frac: 0.2, levels: niveaux }, { frac: 0.8, levels: niveaux }] }, altitudes: null });
        assert.equal(avec.dalles.length, 2);
        assert.equal(avec.dalles[0].baseFt, 2500);
        const sans = construireCouloir({ profile, cruiseFt: 3000, espaces: [], nuages: { samples: [] }, altitudes: null });
        assert.equal(sans.dalles.length, 0);
    });
    test('trajectoire : un segment et une couleur de marge par tronçon', () => {
        const scene = construireCouloir({ profile, cruiseFt: 3000, espaces: [], altitudes: null });
        assert.equal(scene.trajectoire.axe.length, 20);
        assert.equal(scene.trajectoire.couleurs.length, 20);
        assert.equal(scene.trajectoire.couleurs[10], '#4ADE80');
        assert.ok(Math.abs(scene.trajectoire.axe[10][0][2] - hauteurScene(3000, scene.exag)) < 1e-9);
    });
    test('aplombs : à pas régulier, du vol jusqu\'au sol, couleur de la marge', () => {
        const leg = [[0, 500], [0.2, 1200], [0.8, 1200], [1, 500]];
        const scene = construireCouloir({ profile, legProfilePts: leg, cruiseFt: 1200, espaces: [], altitudes: null, clearanceRegFt: 1000 });
        const ap = scene.trajectoire.aplombs;
        assert.ok(ap.length >= 5);
        const ecarts = ap.slice(1).map((a, i) => a.frac - ap[i].frac);
        ecarts.forEach(e => assert.ok(Math.abs(e - ecarts[0]) < 1e-9));
        ap.forEach(a => {
            assert.equal(a.haut[0], a.bas[0]);
            assert.equal(a.haut[1], a.bas[1]);
            assert.ok(Math.abs(a.bas[2] - hauteurScene(500, scene.exag)) < 1e-9);
            assert.ok(a.haut[2] > a.bas[2]);
        });
        const milieu = ap.find(a => a.frac > 0.3 && a.frac < 0.7);
        assert.equal(milieu.couleur, '#FBBF24');
    });
    test('pas des aplombs : une douzaine de traits quelle que soit la longueur', () => {
        assert.equal(pasAplombsNm(10), 1);
        assert.equal(pasAplombsNm(60), 5);
        assert.equal(pasAplombsNm(100), 10);
        assert.equal(pasAplombsNm(300), 50);
        assert.equal(pasAplombsNm(0), 1);
    });
    test('pointProche : altitude identique à la coupe 2D et zones traversées', () => {
        const leg = [[0, 500], [0.2, 4000], [0.8, 4000], [1, 500]];
        const scene = construireCouloir({ profile, legProfilePts: leg, cruiseFt: 4000, espaces: [espace()], altitudes: null });
        const p = pointProche(scene, 0.5);
        assert.equal(p.altFt, altitudeOnProfile(leg, 0.5));
        assert.equal(p.solFt, 500);
        assert.equal(p.margeFt, 3500);
        assert.deepEqual(p.zones, ['TMA TEST']);
        assert.deepEqual(pointProche(scene, 0.05).zones, []);
    });
});

describe('couloir 3D : lecture comme la coupe 2D', () => {
    test('azimut : départ à gauche, arrivée à droite, quel que soit le cap', () => {
        const droite = az => [Math.cos(az * Math.PI / 180), -Math.sin(az * Math.PI / 180)];
        [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-3, 2]].forEach(([dx, dy]) => {
            const d = droite(azimutLateral([0, 0], [dx, dy]));
            const l = Math.hypot(dx, dy);
            assert.ok(Math.abs(d[0] - dx / l) < 1e-9 && Math.abs(d[1] - dy / l) < 1e-9, `${dx},${dy}`);
        });
        assert.equal(azimutLateral([0, 0], [1, 0]), 0);
        assert.equal(azimutLateral([0, 0], [0, 1]), 270);
    });
    test('plafond : celui de la coupe 2D s\'il est transmis, sinon même calcul que la 2D sans nuages', () => {
        assert.equal(plafondCouloir({ plafondFt: 6200 }), 6200);
        const pts = [{ elevFt: 800 }, { elevFt: 1500 }];
        assert.equal(plafondCouloir({ plafondFt: null, profilPoints: pts, cruiseFt: 3000, legPts: [[0, 800], [0.5, 4500], [1, 800]] }), chartTopFt(4500));
        assert.equal(plafondCouloir({ profilPoints: pts, cruiseFt: 0 }), chartTopFt(1500));
    });
    test('graduations : mêmes valeurs et même pas que la coupe 2D', () => {
        const pas = chartStepFt(5000);
        assert.deepEqual(graduationsFt(5000), Array.from({ length: Math.floor(5000 / pas) + 1 }, (_, i) => i * pas));
        assert.deepEqual(graduationsFt(4000), [0, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000]);
        assert.deepEqual(graduationsFt(9000).slice(0, 3), [0, 1500, 3000]);
        assert.deepEqual(graduationsFt(NaN), []);
    });
    test('mur du fond : derrière la route vue de la vue initiale, graduations du sol au plafond', () => {
        const scene = construireCouloir({ profile: { points: route(21) }, cruiseFt: 3000, altitudes: null, plafondFt: 4000 });
        assert.equal(scene.azimutVue, 0);
        const yAxe = scene.repere.versXY(45, 2)[1];
        scene.mur.coins.forEach(p => assert.ok(p[1] >= yAxe + 5 * KM_NM - 0.01));
        assert.deepEqual(scene.mur.graduations.map(g => g.ft), graduationsFt(4000));
        scene.mur.graduations.forEach(g => assert.ok(g.a[0] < g.b[0]));
    });
    test('codes OACI posés au sol aux deux bouts, départ à l\'ouest pour une route vers l\'est', () => {
        const scene = construireCouloir({ profile: { points: route(21) }, cruiseFt: 3000, altitudes: null, depart: 'lfpn', arrivee: 'LFOP' });
        assert.deepEqual(scene.extremites.map(e => e.icao), ['LFPN', 'LFOP']);
        assert.ok(scene.extremites[0].p[0] < scene.extremites[1].p[0]);
        assert.ok(Math.abs(scene.extremites[0].p[2] - hauteurScene(500, scene.exag)) < 1e-9);
        assert.deepEqual(construireCouloir({ profile: { points: route(5) }, cruiseFt: 3000 }).extremites, []);
    });
});

describe('coupe 3D : assemblerDonneesCoupe', () => {
    test('sans profil : null', () => {
        assert.equal(assemblerDonneesCoupe(null), null);
        assert.equal(assemblerDonneesCoupe({ profile: { points: [] } }), null);
    });
    test('état de la coupe repris tel quel, valeurs par défaut sûres', () => {
        const profile = { points: route(5) };
        const d = assemblerDonneesCoupe({ profile, waypoints: null, legProfilePts: [], cruiseFt: NaN, nuages: undefined, clearanceRegFt: 1000, clearanceLegalFt: 0 });
        assert.equal(d.profile, profile);
        assert.equal(d.legProfilePts, null);
        assert.equal(d.cruiseFt, 0);
        assert.equal(d.nuages, null);
        assert.equal(d.clearanceRegFt, 1000);
        assert.equal(d.plafondFt, null);
        assert.equal(d.depart, '');
        const e = assemblerDonneesCoupe({ profile, legProfilePts: [[0, 3000], [1, 3000]], cruiseFt: 3000, plafondFt: 5500, depart: 'LFPN', arrivee: 'LFOP' });
        assert.deepEqual(e.legProfilePts, [[0, 3000], [1, 3000]]);
        assert.equal(e.cruiseFt, 3000);
        assert.equal(e.plafondFt, 5500);
        assert.equal(e.depart, 'LFPN');
        assert.equal(e.arrivee, 'LFOP');
    });
    test('les données alimentent construireCouloir', () => {
        const d = assemblerDonneesCoupe({ profile: { points: route(5) }, cruiseFt: 3000, clearanceRegFt: 1000, clearanceLegalFt: 0 });
        const s = construireCouloir({ ...d, espaces: [], altitudes: null });
        assert.equal(s.reliefPlat, true);
        const p = construireCouloir({ ...assemblerDonneesCoupe({ profile: { points: route(5) }, cruiseFt: 3000, plafondFt: 7000 }), espaces: [] });
        assert.equal(p.plafondFt, 7000);
        assert.ok(s.relief.facettes.length > 0);
    });
});

describe('coupe 3D : survol identique à la bulle 2D', () => {
    const pts = [
        { lat: 45, lon: 2, elevFt: 100, frac: 0 },
        { lat: 45, lon: 2.25, elevFt: 900, frac: 0.5 },
        { lat: 45, lon: 2.5, elevFt: 300, frac: 1 },
    ];
    const sol2d = frac => pts.reduce((m, p) => Math.abs(p.frac - frac) < Math.abs(m.frac - frac) ? p : m, pts[0]).elevFt;
    test('sol : point de profil le plus proche, sans interpolation', () => {
        const s = construireCouloir({ profile: { points: pts }, cruiseFt: 3000 });
        for (const f of [0.1, 0.3, 0.45, 0.6, 0.9]) assert.equal(pointProche(s, f).solFt, sol2d(f));
    });
    test('sans trajectoire dessinée : altitude du segment de jambe, comme la 2D', () => {
        const legSegs = [{ f0: 0, f1: 0.4, altFt: 2500 }, { f0: 0.4, f1: 1, altFt: 4500 }];
        const s = construireCouloir({ profile: { points: pts }, cruiseFt: 3000, legSegs });
        assert.equal(pointProche(s, 0.2).altFt, 2500);
        assert.equal(pointProche(s, 0.7).altFt, 4500);
        assert.equal(pointProche(s, 0.7).margeFt, 4500 - sol2d(0.7));
    });
    test('sans jambe ni trajectoire : altitude de croisière', () => {
        const s = construireCouloir({ profile: { points: pts }, cruiseFt: 3000 });
        assert.equal(pointProche(s, 0.3).altFt, 3000);
    });
    test('trajectoire fournie : interpolée comme la 2D', () => {
        const s = construireCouloir({ profile: { points: pts }, cruiseFt: 3000, legProfilePts: [[0, 2000], [1, 4000]] });
        assert.equal(pointProche(s, 0.5).altFt, 3000);
    });
});

describe('couloir 3D : nav à plusieurs branches', () => {
    const profile = { points: route(21) };
    const tma = espace({ name: 'TMA 4500', lowerLimit: { value: 4500, unit: 1, ref: 'AMSL' } });
    test('croisière 2 500 ft, une branche à 6 500 ft : TMA plancher 4 500 ft présente en 3D comme en 2D', () => {
        const d = assemblerDonneesCoupe({ profile, cruiseFt: 2500, altitudeEspacesFt: 6500, plafondFt: 8000 });
        assert.equal(d.altitudeEspacesFt, 6500);
        const scene = construireCouloir({ ...d, espaces: [tma], altitudes: null });
        assert.deepEqual(scene.volumes.map(v => v.nom), ['TMA 4500']);
        assert.ok(computeRouteAirspaces(profile.points, [tma], { cruiseAltFt: 6500 }));
    });
    test('croisière 2 500 ft sans branche plus haute : TMA écartée en 3D comme en 2D', () => {
        const scene = construireCouloir({ ...assemblerDonneesCoupe({ profile, cruiseFt: 2500, plafondFt: 8000 }), espaces: [tma], altitudes: null });
        assert.equal(scene.volumes.length, 0);
        assert.equal(computeRouteAirspaces(profile.points, [tma], { cruiseAltFt: 2500 }), null);
    });
});

describe('couloir 3D : relief inconnu', () => {
    const profile = { points: route(21), noTerrain: true };
    test('trajectoire de couleur neutre, aucun trait d\'aplomb sur un sol supposé', () => {
        const leg = [[0, 500], [0.2, 1200], [0.8, 1200], [1, 500]];
        const scene = construireCouloir({ profile, legProfilePts: leg, cruiseFt: 1200, espaces: [], altitudes: null });
        assert.equal(scene.noTerrain, true);
        assert.ok(scene.trajectoire.couleurs.every(c => c === clearanceColor(NaN)));
        assert.equal(scene.trajectoire.aplombs.length, 0);
    });
    test('survol : marge inconnue', () => {
        const scene = construireCouloir({ ...assemblerDonneesCoupe({ profile, cruiseFt: 3000 }), espaces: [], altitudes: null });
        const p = pointProche(scene, 0.5);
        assert.equal(p.noTerrain, true);
        assert.ok(Number.isNaN(p.margeFt));
        assert.equal(p.altFt, 3000);
    });
    test('relief connu : marge calculée', () => {
        const scene = construireCouloir({ profile: { points: route(21) }, cruiseFt: 3000, espaces: [], altitudes: null });
        assert.equal(pointProche(scene, 0.5).noTerrain, false);
        assert.equal(pointProche(scene, 0.5).margeFt, 2500);
    });
});

describe('couloir 3D : filtre d\'altitude après découpe', () => {
    test('un espace hors du couloir n\'est jamais soumis au filtre ; préparation partagée', () => {
        const appels = [];
        const espion = (as, pts, alt, pre) => { appels.push({ nom: as.name, pre }); return espaceAuNiveauDeCroisiere(as, pts, alt, pre); };
        const loin = espace({ name: 'TMA LOIN', geometry: carre(46, 2.25, 0.1) });
        const dedans = espace({ name: 'TMA DEDANS' });
        const aussi = espace({ name: 'TMA AUSSI', geometry: carre(45, 2.1, 0.05) });
        construireCouloir({ profile: { points: route(21) }, cruiseFt: 3000, espaces: [loin, dedans, aussi], altitudes: null, plafondFt: 8000, filtreNiveau: espion });
        assert.deepEqual(appels.map(a => a.nom), ['TMA DEDANS', 'TMA AUSSI']);
        assert.ok(appels[0].pre);
        assert.equal(appels[0].pre, appels[1].pre);
    });
});

describe('couloir 3D : exagération automatique', () => {
    const hauteurEcran = (L, P, H, e) => hauteurScene(H, e) * Math.cos(20 * Math.PI / 180) + P * Math.sin(20 * Math.PI / 180);
    test('bande à environ 30 % de sa longueur à l\'écran', () => {
        const e = exagerationCouloir({ longueurKm: 200, profondeurKm: 18.52, hauteurFt: 5000 });
        assert.ok(e > EXAGERATION_MIN && e < EXAGERATION_MAX, String(e));
        assert.ok(Math.abs(hauteurEcran(200, 18.52, 5000, e) / 200 - RAPPORT_BANDE) < 0.01);
    });
    test('bornes ×5 et ×60', () => {
        assert.equal(exagerationCouloir({ longueurKm: 10, hauteurFt: 20000 }), EXAGERATION_MIN);
        assert.equal(exagerationCouloir({ longueurKm: 2000, hauteurFt: 1000 }), EXAGERATION_MAX);
        assert.equal(exagerationCouloir({ longueurKm: 0, hauteurFt: 1000 }), EXAGERATION_MIN);
        assert.equal(exagerationCouloir({ longueurKm: 100, hauteurFt: NaN }), EXAGERATION_MIN);
    });
    test('nav de 130 NM : relief exagéré au-delà de ×5, appliqué à toute la scène', () => {
        const lonFin = 2 + 130 / 60 / Math.cos(45 * Math.PI / 180);
        const scene = construireCouloir({ profile: { points: route(131, lonFin) }, cruiseFt: 3000, espaces: [], altitudes: null, plafondFt: 4500 });
        assert.ok(scene.exag > EXAGERATION_MIN, String(scene.exag));
        assert.ok(Math.abs(Math.max(...scene.mur.coins.map(p => p[2])) - hauteurScene(4500, scene.exag)) < 1e-9);
        assert.ok(Math.abs(scene.trajectoire.axe[50][0][2] - hauteurScene(3000, scene.exag)) < 1e-9);
    });
});
