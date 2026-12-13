import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { repereLocal } from '../js/scene-3d-commun.js';
import { pointsGrilleTerrain, construireTerrain, volumeSousPointeur, PLAFOND_AFFICHAGE_FT, GRILLE_TERRAIN } from '../js/scene-terrain-3d.js';

const LAT = 45, LON = 2;
const carre = (demi) => ({
    type: 'Polygon',
    coordinates: [[[LON - demi, LAT - demi], [LON + demi, LAT - demi], [LON + demi, LAT + demi], [LON - demi, LAT + demi], [LON - demi, LAT - demi]]],
});
const espace = (extra) => ({ name: 'TMA TEST', type: 'TMA', geometry: carre(0.1), lowerLimit: { value: 3500, unit: 1, ref: 'AMSL' }, upperLimit: { value: 195, unit: 6, ref: 'STD' }, ...extra });

describe('terrain 3D : grille', () => {
    test('1 600 points, coins à 20 NM en est et en nord', () => {
        const pts = pointsGrilleTerrain(LAT, LON);
        assert.equal(pts.length, GRILLE_TERRAIN * GRILLE_TERRAIN);
        const rep = repereLocal(LAT, LON);
        const [x, y] = rep.versXY(pts[pts.length - 1].lat, pts[pts.length - 1].lon);
        assert.ok(Math.abs(x / 1.852 - 20) < 0.1);
        assert.ok(Math.abs(y / 1.852 - 20) < 0.1);
    });
});

describe('terrain 3D : volumes', () => {
    test('TMA 3500 ft - FL195 : coupée à 11 500 ft, plafond réel gardé', () => {
        const s = construireTerrain({ lat: LAT, lon: LON, elevFt: 300, espaces: [espace()] });
        assert.equal(s.volumes.length, 1);
        assert.equal(s.volumes[0].haut, PLAFOND_AFFICHAGE_FT);
        assert.equal(s.volumes[0].hautReel, 19500);
        assert.ok(s.volumes[0].texte.includes('FL195'));
        assert.equal(s.reliefPlat, true);
    });
    test('plancher FL125 : aucun volume', () => {
        const s = construireTerrain({ lat: LAT, lon: LON, elevFt: 300, espaces: [espace({ lowerLimit: { value: 125, unit: 6, ref: 'STD' } })] });
        assert.equal(s.volumes.length, 0);
    });
    test('limite indécodable : aucun volume', () => {
        const s = construireTerrain({ lat: LAT, lon: LON, elevFt: 300, espaces: [espace({ lowerLimit: null })] });
        assert.equal(s.volumes.length, 0);
    });
    test('CTR SFC - 2000 ft : le dessous suit le relief', () => {
        const alt = Array.from({ length: GRILLE_TERRAIN * GRILLE_TERRAIN }, (_, k) => 1000 + (k % GRILLE_TERRAIN) * 20);
        const ctr = espace({ name: 'CTR TEST', type: 'CTR', lowerLimit: { value: 0, unit: 1, ref: 'SFC' }, upperLimit: { value: 2000, unit: 1, ref: 'AMSL' } });
        const s = construireTerrain({ lat: LAT, lon: LON, elevFt: 1000, espaces: [ctr], altitudes: alt });
        assert.equal(s.reliefPlat, false);
        const dessous = s.volumes[0].faces[s.volumes[0].faces.length - 1];
        const zs = dessous.map(p => p[2]);
        assert.ok(Math.max(...zs) > Math.min(...zs));
        const sommet = s.relief.sommets.reduce((m, p) => Math.min(m, p[2]), Infinity);
        assert.ok(Math.min(...zs) >= sommet - 1e-9);
    });
});

describe('terrain 3D : pistes', () => {
    test('seuils vides : aucune piste', () => {
        assert.equal(construireTerrain({ lat: LAT, lon: LON, elevFt: 0, seuils: [] }).pistes.length, 0);
    });
    test('deux seuils opposés : une piste', () => {
        const seuils = [{ lat: 45, lon: 1.99, lat2: 45, lon2: 2.01, desig: '09', desig2: '27' }];
        assert.equal(construireTerrain({ lat: LAT, lon: LON, elevFt: 0, seuils }).pistes.length, 1);
    });
});

describe('terrain 3D : survol', () => {
    test('deux volumes superposés : le plus proche gagne', () => {
        const carreEcran = [[0, 0], [10, 0], [10, 10], [0, 10]];
        const ecran = [
            { id: 'loin', faces: [{ polygone: carreEcran, profondeur: 9 }] },
            { id: 'près', faces: [{ polygone: carreEcran, profondeur: 2 }] },
        ];
        assert.equal(volumeSousPointeur(5, 5, ecran), 'près');
        assert.equal(volumeSousPointeur(50, 5, ecran), null);
    });
});
