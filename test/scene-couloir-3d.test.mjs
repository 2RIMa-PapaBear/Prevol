import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { espaceRetenuCoupe } from '../js/airspace-profile.js';
import { hauteurScene } from '../js/scene-3d-commun.js';
import { altitudeOnProfile } from '../js/route-elevation.js';
import { branchesCouloir, pointsEchantillonCouloir, construireCouloir, pointProche, assemblerDonneesCoupe, MAX_FACETTES } from '../js/scene-couloir-3d.js';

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
        const scene = construireCouloir({ profile, cruiseFt: 3000, espaces: [espace()], altitudes: null });
        assert.equal(scene.volumes.length, 1);
        const zHaut = hauteurScene(6500, 5);
        const sommets = scene.volumes[0].faces.flat();
        assert.ok(sommets.some(p => Math.abs(p[2] - zHaut) < 1e-9));
        const yAxe = scene.repere.versXY(45, 2)[1];
        assert.ok(sommets.every(p => Math.abs(p[1] - yAxe) <= 5 * KM_NM + 0.01));
    });
    test('TMA jusqu\'au FL195 : dessus non écrêté', () => {
        const scene = construireCouloir({ profile, cruiseFt: 3000, espaces: [espace({ upperLimit: { value: 195, unit: 6, ref: 'STD' } })], altitudes: null });
        const zHaut = hauteurScene(19500, 5);
        assert.ok(scene.volumes[0].faces.flat().some(p => Math.abs(p[2] - zHaut) < 1e-9));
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
        const scene = construireCouloir({ profile, cruiseFt: 3000, espaces: [haut, zoneR, bas], altitudes: null });
        assert.deepEqual(scene.volumes.map(v => v.nom).sort(), ['LF-R 45', 'TMA BASSE']);
    });
    test('sans croisière : aucun filtre d\'altitude', () => {
        const haut = espace({ name: 'TMA HAUTE', lowerLimit: { value: 125, unit: 6, ref: 'STD' }, upperLimit: { value: 195, unit: 6, ref: 'STD' } });
        const scene = construireCouloir({ profile, cruiseFt: 0, espaces: [haut], altitudes: null });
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
        assert.ok(zMin >= hauteurScene(2000, 5) - 1e-9);
    });
    test('plancher ASFC : ajouté à l\'altitude du terrain', () => {
        const pts = route(21);
        const b = branchesCouloir(pts, null);
        const base = construireCouloir({ profile: { points: pts }, cruiseFt: 5000, espaces: [], altitudes: null });
        const n = pointsEchantillonCouloir(b, base.repere).length;
        const as = espace({ lowerLimit: { value: 1000, unit: 1, ref: 'ASFC' } });
        const scene = construireCouloir({ profile: { points: pts }, cruiseFt: 5000, espaces: [as], altitudes: new Array(n).fill(2000) });
        const zMin = Math.min(...scene.volumes[0].faces.flat().map(p => p[2]));
        assert.ok(Math.abs(zMin - hauteurScene(3000, 5)) < 1e-9);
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
    test('trajectoire : une couleur par segment', () => {
        const scene = construireCouloir({ profile, cruiseFt: 3000, espaces: [], altitudes: null });
        assert.equal(scene.trajectoire.ruban.length, 20);
        assert.equal(scene.trajectoire.couleurs.length, 20);
        assert.equal(scene.trajectoire.couleurs[10], '#4ADE80');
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
        const e = assemblerDonneesCoupe({ profile, legProfilePts: [[0, 3000], [1, 3000]], cruiseFt: 3000 });
        assert.deepEqual(e.legProfilePts, [[0, 3000], [1, 3000]]);
        assert.equal(e.cruiseFt, 3000);
    });
    test('les données alimentent construireCouloir', () => {
        const d = assemblerDonneesCoupe({ profile: { points: route(5) }, cruiseFt: 3000, clearanceRegFt: 1000, clearanceLegalFt: 0 });
        const s = construireCouloir({ ...d, espaces: [], altitudes: null });
        assert.equal(s.reliefPlat, true);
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
