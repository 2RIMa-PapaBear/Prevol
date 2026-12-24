import path from 'node:path';
import os from 'node:os';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cartesDesFiches, lireQfuIac, triangleIfr, relevementDeg, candidats, surfaceBatieKm2, CHOIX_PILOTE, LONGUEUR_NM, BASE_NM } from '../scripts/fetch-ifr-triangles.mjs';
import { triangleIfrPoints, IFR_LONGUEUR_NM, IFR_BASE_NM } from '../js/ifr-triangles.js';
import { roseVorGeometrie, ROSE_GRAD, ROSE_KINDS, ROSE_RAYON_NM } from '../js/rose-vor.js';
import { styleEspaceControle, espaceControleNonRepresente, _ltaHorsCarte, _expandFileItem, _decodeType } from '../js/airspaces.js';
import { radionavAnnotationHtml } from '../js/oaci-radionav.js';
import { distanceNm } from '../js/geo.js';

const ifr = JSON.parse(fs.readFileSync(new URL('../data/ifr-hors-controle.json', import.meta.url), 'utf8'));
const sia = JSON.parse(fs.readFileSync(new URL('../data/sia-airspaces.json', import.meta.url), 'utf8'));
const parIcao = new Map(ifr.items.map((it) => [it.icao, it]));

describe('GEN 1.7 § 16.9.2.1 : triangles IFR hors espace contrôlé', () => {
    test('GEN 1.7 § 16.9.2.1 : un seul triangle par terrain, pointe au seuil, dimensions de la carte papier', () => {
        assert.equal(new Set(ifr.items.map((i) => i.icao)).size, ifr.items.length);
        assert.equal(ifr.longueurNm, 6);
        assert.equal(ifr.baseNm, 1.2);
        assert.equal(IFR_LONGUEUR_NM, LONGUEUR_NM);
        assert.equal(IFR_BASE_NM, BASE_NM);
        assert.ok(ifr.items.length >= 50, `${ifr.items.length} terrains`);
        assert.match(ifr.airac, /^\d{4}-\d{2}-\d{2}$/);
    });

    test('GEN 1.7 § 16.9.2.1 : côté choisi pour éviter le survol des agglomérations (exemples du pilote)', () => {
        for (const [icao, qfu] of [['LFRV', '22'], ['LFRU', '22'], ['LFOU', '20'], ['LFRO', '29']]) {
            assert.equal(parIcao.get(icao)?.qfu, qfu, icao);
        }
        for (const [icao, qfu] of Object.entries(CHOIX_PILOTE)) assert.equal(parIcao.get(icao)?.qfu, qfu, icao);
    });

    test('GEN 1.7 § 16.9.2.1 [R145] : triangle dessiné à 6 NM du seuil, base de 1,2 NM', () => {
        const it = parIcao.get('LFRV');
        const [s, g, d] = triangleIfrPoints(it);
        assert.deepEqual(s, it.sommet);
        const milieu = { lat: (g[0] + d[0]) / 2, lon: (g[1] + d[1]) / 2 };
        assert.ok(Math.abs(distanceNm(s[0], s[1], milieu.lat, milieu.lon) - 6) < 0.05);
        assert.ok(Math.abs(distanceNm(g[0], g[1], d[0], d[1]) - 1.2) < 0.02);
    });

    test('GEN 1.7 § 16.9.2.1 : script — IAC lues dans le zip eAIP, piste principale préférée', () => {
        const q = lireQfuIac([
            'FRANCE/AIRAC-2026-11-26/html/eAIP/Cartes/LFRV/AD_2_LFRV_IAC_RWY22_01.pdf',
            'FRANCE/AIRAC-2026-11-26/html/eAIP/Cartes/LFRV/AD_2_LFRV_VAC_01.pdf',
        ]);
        assert.deepEqual([...q.get('LFRV')], ['22']);
        const rw = (principale, a, b) => ({ principale, seuils: [{ qfu: a }, { qfu: b }] });
        const c = candidats([rw(false, '04', '22'), rw(true, '09', '27')], new Set(['22', '27']));
        assert.deepEqual(c.map((x) => x.seuil.qfu), ['27']);
        const tri = triangleIfr({ lat: 47, lon: -2 }, relevementDeg({ lat: 47, lon: -2 }, { lat: 47.1, lon: -2 }));
        assert.ok(tri[1][0] > 47.09 && tri[2][0] > 47.09, 'triangle tourné vers le nord');
        assert.equal(surfaceBatieKm2(tri, []), 0);
    });
});

describe('Légende SCAN OACI 2026 : moyens de radionavigation', () => {
    test('Légende SCAN OACI 2026 : rose compas sur VOR, VOR-DME et VOR-TACAN, graduations de 30° plus longues', () => {
        assert.deepEqual(ROSE_KINDS, ['vor', 'vor-dme', 'vor-tacan']);
        assert.ok(ROSE_GRAD.long30 > ROSE_GRAD.long);
        const g = roseVorGeometrie(48.79, 0.53, 0);
        assert.equal(g.graduations.length, 32, '36 graduations moins les 4 cardinaux');
        const long = (seg) => distanceNm(seg[0][0], seg[0][1], seg[1][0], seg[1][1]);
        assert.ok(long(g.graduations[2]) > long(g.graduations[0]), '30° plus long que 10°');
        assert.ok(Math.abs(distanceNm(48.79, 0.53, ...g.nord.pointe[0]) - ROSE_RAYON_NM) < 0.01);
        assert.equal(roseVorGeometrie(48.79, 0.53, null), null, 'sans déclinaison, pas de rose');
    });

    test('Légende SCAN OACI 2026 : rose alignée sur le nord magnétique', () => {
        const g = roseVorGeometrie(48.79, 0.53, 10);
        const [la, lo] = g.nord.pointe[0];
        assert.ok(lo > 0.53 && la > 48.79, 'déclinaison est : nord magnétique à droite du nord vrai');
    });

    test('Légende SCAN OACI 2026 : « (D) » devant le TACAN', () => {
        assert.ok(radionavAnnotationHtml('tacan', { ident: 'LDV', freq: 115.15 }).includes('(D) LDV (115.150)'));
    });
});

describe('Légende SCAN OACI 2026 : espaces contrôlés', () => {
    test('Légende SCAN OACI 2026 : TMA selon la classe, CTR B C D crénelée', () => {
        assert.equal(styleEspaceControle('TMA', 'A').line, '#E30817');
        assert.equal(styleEspaceControle('TMA', 'D').line, '#03318B');
        assert.equal(styleEspaceControle('TMA', 'E').bandW, 2 * styleEspaceControle('TMA', 'D').bandW);
        assert.ok(styleEspaceControle('CTR', 'D').dashArray);
        assert.equal(styleEspaceControle('CTR', 'E').bande, undefined, 'cas absent de la légende : dessin inchangé');
        assert.equal(styleEspaceControle('TMA', '').bande, undefined);
    });

    test('Légende SCAN OACI 2026 [R146] : TMA et CTA de plancher ≥ FL 115 ou ≥ 3000 ft ASFC non représentées', () => {
        assert.equal(espaceControleNonRepresente('TMA', { value: 115, unit: 6 }), true);
        assert.equal(espaceControleNonRepresente('TMA', { value: 114, unit: 6 }), false);
        assert.equal(espaceControleNonRepresente('TMA', { value: 105, unit: 6 }), false);
        assert.equal(espaceControleNonRepresente('CTA', { value: 3500, unit: 1, ref: 'ASFC' }), false, '3500 ASFC sous le FL 115 en plaine : représentée');
        assert.equal(espaceControleNonRepresente('CTA', { value: 11499, unit: 1, ref: 'ASFC' }), false);
        assert.equal(espaceControleNonRepresente('CTA', { value: 11500, unit: 1, ref: 'ASFC' }), true);
        assert.equal(espaceControleNonRepresente('TMA', { value: 3000, unit: 1 }), false, '3000 ft AMSL représentée');
        for (const k of ['RESTRICTED', 'DANGER', 'PROHIBITED', 'CTR', 'SIV', 'LTA']) {
            assert.equal(espaceControleNonRepresente(k, { value: 195, unit: 6 }), false, k);
        }
    });

    test('Légende SCAN OACI 2026 : seules les LTA de classe E des Alpes et des Pyrénées sont représentées', () => {
        const lta = sia.items.filter((c) => c.ty === 37);
        assert.equal(lta.length, 10);
        assert.ok(lta.every((c) => c.cl === 'E' && /LTA FRANCE \d+ (Alpes|Pyrenees)/.test(c.n)));
        const as = _expandFileItem(lta[0]);
        as._sia = true;
        assert.equal(_decodeType(as), 'LTA');
        assert.equal(_ltaHorsCarte(as), false);
        assert.equal(_ltaHorsCarte({ name: 'LTA FRANCE 1', type: 5 }), true);
    });
});

test('triangles IFR : les cartes IAC se lisent aussi dans les fiches AD 2 en ligne, sans le zip eAIP', () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'fiches-ad2-'));
    try {
        fs.writeFileSync(path.join(dossier, 'FR-AD-2.LFMQ-fr-FR.html'), '<a href="Cartes/LFMQ/AD_2_LFMQ_IAC_RWY12_VPT.pdf">a</a><a href="Cartes/LFMQ/AD_2_LFMQ_IAC_RWY30_RNP.pdf">b</a>');
        fs.writeFileSync(path.join(dossier, 'FR-menu-fr-FR.html'), '<a href="Cartes/LFXX/AD_2_LFXX_IAC_RWY01_RNP.pdf">c</a>');
        const cartes = cartesDesFiches(dossier, '2026-12-24');
        assert.equal(cartes[0], 'FRANCE/AIRAC-2026-12-24/html/eAIP/Cartes/LFMQ/AD_2_LFMQ_IAC_RWY12_VPT.pdf');
        const qfu = lireQfuIac(cartes);
        assert.deepEqual([...qfu.keys()], ['LFMQ']);
        assert.deepEqual([...qfu.get('LFMQ')].sort(), ['12', '30']);
    } finally {
        fs.rmSync(dossier, { recursive: true, force: true });
    }
});
