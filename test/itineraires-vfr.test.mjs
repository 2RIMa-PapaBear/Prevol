import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    coordonnees, pointDepuisRadial, estConditionnel, bulletsMediterranee, texteMediterranee,
    analyserMediterranee, lireFixesAixm, accrocherAuxVrp,
} from '../scripts/lib/itineraires-vfr.mjs';
import { trianglesVac, symboleTriangles, genreTrait, apparierSymboles } from '../scripts/lib/statut-vac.mjs';
import { CARTE_SURVOL_MED } from '../scripts/fetch-itineraires-vfr.mjs';
import { statutsPoints, sansTriangle, clePoint, fichePoint, createItinerairesVfrLayer, styleSegment, taillePoliceTroncon, premierePlaceLibre, polygonesSeCoupent, PLACES_NOM_POINT, etiquettesLibres } from '../js/itineraires-vfr.js';

const HTML_MED = '<p>MEDITERRANEE OCCIDENTALE : ITINERAIRES ET PROCEDURES DE SURVOL EN VFR</p>'
    + '<p>2.1</p><p>Itinéraires permanents</p><p>2.1</p><p>Permanent routes</p>'
    + '<p>• VOR STP - point LERMA - point MERLU - point NW AJACCIO.</p>'
    + '<p>• VOR STP - LERMA point - MERLU point - NW AJACCIO point.</p>'
    + '<p>• MONACO - point E NICE - point HN – point NW AJACCIO (itinéraire réservé aux hélicoptères).</p>'
    + '<p>• MONACO - E NICE point - HN point - NW point AJACCIO (reserved for helicopters).</p>'
    + '<p>• AJACCIO - point S AJACCIO - point POULP en direction d\'ALGHERO.</p>'
    + '<p>• AJACCIO - S AJACCIO point - POULP point to ALGHERO.</p>'
    + '<p>2.2.1</p><p>Entre le continent et la Corse</p>'
    + '<p>Ces itinéraires bidirectionnels sont utilisables uniquement :</p><p>These bidirectional routes are only available :</p>'
    + '<p>- de jour ;</p><p>- by day ;</p><p>- si les zones LF-D 54 A et/ou C sont inactives ;</p><p>- if areas D54A and/or C are not active ;</p>'
    + '<p>• VOR STP - point DA - point NW AJACCIO.</p><p>• VOR STP - DA point - NW AJACCIO point.</p>'
    + '<p>2.2.2</p><p>Entre l’Italie et la Corse</p>'
    + '<p>Ces itinéraires bidirectionnels sont liés à la configuration du dispositif ARR/DEP de Bastia.</p>'
    + '<p>• MB – MIRSA,</p><p>• MB – MIRSA,</p><p>• BTA – DOBIM.</p><p>• BTA – DOBIM.</p>'
    + '<p>2.3</p><p>Raccordement des itinéraires</p><p>- STP VOR-DME - AD La Môle</p>'
    + '<p>3</p><p>PROCEDURES</p><p>Le dépôt d’un plan de vol est obligatoire.</p>';

const CTX_MED = {
    navaids: [{ ident: 'STP', lat: 43.2194, lon: 6.6017 }, { ident: 'BTA', lat: 42.5747, lon: 9.4769 }, { ident: 'STP', lat: 50, lon: 2 }],
    aerodromes: [{ icao: 'LFKJ', name: 'Ajaccio', lat: 41.9239, lon: 8.8025 }],
    vrps: [
        { name: 'KJ-NW', lat: 42.08, lon: 8.6, desc: 'NW Ajaccio - En mer' },
        { name: 'KJ-S', lat: 41.8, lon: 8.75, desc: null },
        { name: 'MN-E', lat: 43.66, lon: 7.25, desc: 'E Nice' },
        { name: 'MM-HN', lat: 43.24111, lon: 8.38306, desc: 'SIV NICE / SIV BASTIA' },
        { name: 'MM-MB', lat: 42.9275, lon: 8.94167, desc: null },
        { name: 'MM-DA', lat: 43.05861, lon: 7.1275, desc: null },
        { name: 'XX-DA', lat: 47, lon: 2, desc: null },
    ],
    fixes: {
        LERMA: { lat: 43.166, lon: 7.073 }, MERLU: { lat: 43.08, lon: 7.793 }, POULP: { lat: 41.333, lon: 8.57 },
        MIRSA: { lat: 42.823, lon: 9.75 }, DOBIM: { lat: 42.954, lon: 9.75 },
    },
    statuts: CARTE_SURVOL_MED.statuts,
};

test('ENR 3.3.3 : seules les puces françaises sont retenues, rangées par partie', () => {
    const b = bulletsMediterranee(texteMediterranee(HTML_MED));
    assert.deepEqual(b.map(x => x.partie), ['permanent', 'permanent', 'permanent', 'continent-corse', 'italie-corse', 'italie-corse']);
    assert.ok(b.every(x => !/reserved|point to/.test(x.texte)));
    assert.match(b[3].condition, /de jour ; si les zones LF-D 54 A/);
    assert.doesNotMatch(b[3].condition, /by day|areas/);
});

test('ENR 3.3.3 : structure modifiée signalée plutôt que lue de travers', () => {
    assert.throws(() => bulletsMediterranee(texteMediterranee(HTML_MED.replace('2.2.2', '2.2.9'))), /structure/);
    assert.throws(() => texteMediterranee('<p>rien</p>'), /introuvable/);
});

test('ENR 3.3.3 : points résolus par VOR, point AIXM, point VFR du terrain ou code seul', () => {
    const { itineraires, ignores, reports } = analyserMediterranee(HTML_MED, CTX_MED);
    assert.deepEqual(ignores, []);
    assert.equal(itineraires.length, 6);
    const [stp, helico, ajaccio, corse, mirsa, dobim] = itineraires;
    assert.deepEqual(stp.branches[0].map(p => p[2]), ['STP', 'LERMA', 'MERLU', 'NW']);
    assert.equal(stp.branches[0][0][0], 43.2194, 'VOR STP de Méditerranée, pas l’homonyme');
    assert.deepEqual(stp.branches[0][3].slice(0, 2), [42.08, 8.6]);
    assert.equal(stp.cat, 'obligatoire-radio');
    assert.equal(stp.src, 'ENR 3.3.3');
    assert.match(stp.rem, /Plan de vol obligatoire/);
    assert.equal(stp.conditionnel, undefined);
    assert.equal(helico.helico, true);
    assert.match(helico.rem, /depuis MONACO/);
    assert.equal(helico.branches[0][1][3], null, 'libellé « SIV NICE / SIV BASTIA » écarté');
    assert.deepEqual(ajaccio.branches[0].map(p => p[2]), ['LFKJ', 'S', 'POULP']);
    assert.match(ajaccio.rem, /vers ALGHERO/);
    assert.equal(corse.conditionnel, true);
    assert.deepEqual(corse.branches[0][1].slice(0, 2), [43.05861, 7.1275], 'DA pris en Méditerranée');
    assert.deepEqual(mirsa.branches[0].map(p => p[2]), ['MB', 'MIRSA']);
    assert.deepEqual(dobim.branches[0].map(p => p[2]), ['BTA', 'DOBIM']);
    assert.equal(reports['43.08,7.793'], 'sur-demande');
    assert.equal(reports['43.166,7.073'], 'obligatoire');
    assert.equal(reports['42.08,8.6'], 'obligatoire');
    assert.equal(reports['43.2194,6.6017'], undefined, 'pas de statut pour un VOR');
});

test('ENR 3.3.3 : un point inconnu fait écarter l’itinéraire et le signale', () => {
    const { itineraires, ignores } = analyserMediterranee(HTML_MED, { ...CTX_MED, fixes: {} });
    assert.ok(itineraires.every(it => !it.branches[0].some(p => p[2] === 'LERMA')));
    assert.ok(ignores.some(t => /LERMA/.test(t)));
});

test('AIXM : coordonnées des points désignés en DMS compact ou en degrés décimaux', () => {
    const xml = '<Dpn><DpnUid mid="1"><codeId>LERMA</codeId><geoLat>430957.40N</geoLat><geoLong>0070422.70E</geoLong></DpnUid></Dpn>'
        + '<Dpn><DpnUid mid="2"><codeId>TORTU</codeId><geoLat>43.38833333N</geoLat><geoLong>008.95833333E</geoLong></DpnUid></Dpn>';
    const f = lireFixesAixm(xml, ['LERMA', 'TORTU', 'ABSENT']);
    assert.ok(Math.abs(f.LERMA.lat - (43 + 9 / 60 + 57.4 / 3600)) < 1e-9);
    assert.ok(Math.abs(f.LERMA.lon - (7 + 4 / 60 + 22.7 / 3600)) < 1e-9);
    assert.ok(Math.abs(f.TORTU.lat - 43.38833333) < 1e-9);
    assert.ok(Math.abs(f.TORTU.lon - 8.95833333) < 1e-9);
    assert.equal(f.ABSENT, undefined);
});

test('Recalage : un point calculé prend la position du point VFR SIA de même code, proche', () => {
    const its = [{ branches: [[
        [45.5, 5.9, 'NE', 'Col', '064°/23 NM CBY'],
        [45.6, 6.0, 'SB', 'Zone'],
        [45.7, 6.1, 'LFLB', 'AD Chambéry'],
        [45.8, 6.2, 'W', 'Loin'],
    ]] }];
    const vrps = [
        { name: 'LB-NE', lat: 45.51, lon: 5.91 },
        { name: 'LB-NA', lat: 45.6, lon: 6.0 },
        { name: 'LF-LB', lat: 45.7, lon: 6.1 },
        { name: 'LB-W', lat: 45.9, lon: 6.2 },
    ];
    assert.equal(accrocherAuxVrp(its, vrps), 1);
    const [a, b, c, d] = its[0].branches[0];
    assert.deepEqual(a, [45.51, 5.91, 'NE', 'Col'], 'radiale abandonnée');
    assert.deepEqual(b, [45.6, 6.0, 'SB', 'Zone'], 'code différent : inchangé');
    assert.deepEqual(c, [45.7, 6.1, 'LFLB', 'AD Chambéry']);
    assert.deepEqual(d, [45.8, 6.2, 'W', 'Loin'], '6 NM : trop loin');
});

const tri = (x, y, cote, extra) => Object.assign([[x, y - cote / 2], [x + cote / 2, y + cote / 2], [x - cote / 2, y + cote / 2]], extra);

test('VAC : seuls les petits triangles presque équilatéraux sont retenus', () => {
    const d = { formes: [
        tri(10, 10, 5.4, { peint: 'f', remplissage: 'rgb(44,46,53)' }),
        Object.assign([...tri(30, 30, 6, {}), [30, 27]], { peint: 'fs', remplissage: 'rgb(255,255,255)' }),
        tri(50, 50, 30, {}),
        tri(70, 70, 2, {}),
        Object.assign([[0, 0], [20, 0], [10, 3]], {}),
        [[0, 0], [5, 0], [5, 5], [0, 5]],
    ] };
    const t = trianglesVac(d);
    assert.equal(t.length, 2);
    assert.deepEqual([t[0].peint, t[0].couleur], ['f', 'rgb(44,46,53)']);
    assert.equal(t[1].peint, 'fs');
});

test('VAC : triangle rempli de sombre = obligatoire, blanc ou seulement tracé = sur demande', () => {
    assert.equal(symboleTriangles([{ peint: 'f', couleur: 'rgb(44,46,53)' }]), 'obligatoire');
    assert.equal(symboleTriangles([{ peint: 'fs', couleur: 'rgb(255,255,255)' }, { peint: 'f', couleur: 'rgb(29,29,27)' }]), 'obligatoire');
    assert.equal(symboleTriangles([{ peint: 'f', couleur: 'gray(0)' }]), 'obligatoire');
    assert.equal(symboleTriangles([{ peint: 'fs', couleur: 'rgb(255,255,255)' }]), 'sur-demande');
    assert.equal(symboleTriangles([{ peint: 's', couleur: 'rgb(44,46,53)' }]), 'sur-demande');
    assert.equal(symboleTriangles([{ peint: 'f', couleur: 'rgb(0,171,79)' }]), 'obligatoire');
    assert.equal(symboleTriangles([]), null);
});

test('Affichage : l’AIP texte prime sur le symbole lu, VOR et aérodromes sans triangle', () => {
    const donnees = {
        reports: { '45.1,5.1': { s: 'sur-demande', src: 'VAC LFLS' }, '45.2,5.2': { s: 'obligatoire', src: 'VAC LFLS' } },
        itineraires: [{ reportObligatoire: ['A'], branches: [[[45.1, 5.1, 'A', 'x'], [45.2, 5.2, 'B', 'y'], [45.3, 5.3, 'C', 'z']]] }],
    };
    const s = statutsPoints(donnees);
    assert.deepEqual(s.get(clePoint(45.1, 5.1)), { s: 'obligatoire', src: 'AIP ENR 3.3.1' });
    assert.equal(s.get(clePoint(45.2, 5.2)).src, 'VAC LFLS');
    assert.equal(s.get(clePoint(45.3, 5.3)), undefined);
    assert.equal(sansTriangle([43, 6, 'STP', 'VOR STP']), true);
    assert.equal(sansTriangle([43, 6, 'LFMD', 'AD Cannes']), true);
    assert.equal(sansTriangle([43, 6, 'XC', null]), false);
    assert.match(fichePoint([45.3, 5.3, 'C', 'z'], { zone: 'Z' }, true, null), /statut non publié/);
    assert.match(fichePoint([45.2, 5.2, 'B', 'y'], { zone: 'Z' }, true, { s: 'sur-demande', src: 'VAC LFLS' }), /sur demande[\s\S]*VAC LFLS/);
});

test('ENR 3.3.1 : coordonnées DMS, radiale magnétique et conditions saisonnières', () => {
    const c = coordonnees('44° 48’ 00” N, 001° 14’ 30” W');
    assert.equal(c.length, 1);
    assert.ok(Math.abs(c[0].lat - 44.8) < 1e-9 && Math.abs(c[0].lon + (1 + 14.5 / 60)) < 1e-9);
    const p = pointDepuisRadial(45, 5, 90, 60, 2);
    assert.ok(p.lat < 45 && p.lon > 6.3, 'radiale 090° magnétique, déclinaison est 2° : route vraie 092°');
    assert.equal(estConditionnel(['Utilisable du 15 juin au 15 septembre']), true);
    assert.equal(estConditionnel(['cause activité IFR']), false);
});

test('Données : itinéraires Continent – Corse présents, chaque statut se rapporte à un point tracé', () => {
    const d = JSON.parse(fs.readFileSync(new URL('../data/itineraires-vfr.json', import.meta.url), 'utf8'));
    assert.match(d.airac, /^\d{4}-\d{2}-\d{2}$/);
    const med = d.itineraires.filter(it => it.src === 'ENR 3.3.3');
    assert.ok(med.some(it => !it.conditionnel && it.branches[0][0][2] === 'STP' && it.branches[0].at(-1)[3]?.startsWith('NW Ajaccio')));
    assert.ok(med.some(it => it.conditionnel && it.branches[0].some(p => p[2] === 'DA')));
    const points = new Set(d.itineraires.flatMap(it => it.branches.flat().map(p => `${p[0]},${p[1]}`)));
    for (const [k, r] of Object.entries(d.reports)) {
        assert.ok(points.has(k), `statut sans point : ${k}`);
        assert.ok(['obligatoire', 'sur-demande'].includes(r.s) && r.src, k);
    }
    const merlu = d.itineraires.flatMap(it => it.branches.flat()).find(p => p[2] === 'MERLU');
    assert.equal(d.reports[`${merlu[0]},${merlu[1]}`].s, 'sur-demande');
});

test('Carte : une fiche ouverte hors de la couche (zone aérienne superposée) ne fait pas planter l’ouverture', () => {
    const ecoutes = {};
    const groupe = {
        addTo() { return this; },
        clearLayers() {},
        hasLayer(l) { if (l === undefined) throw new TypeError("Cannot use 'in' operator to search for '_leaflet_id' in undefined"); return false; },
    };
    const ancienL = globalThis.L;
    globalThis.L = { layerGroup: () => groupe };
    try {
        const map = {
            on(noms, f) { for (const n of noms.split(' ')) (ecoutes[n] ??= []).push(f); },
            getZoom: () => 5,
        };
        createItinerairesVfrLayer(map);
        assert.doesNotThrow(() => { for (const f of ecoutes.popupopen) f({ popup: {} }); });
        assert.doesNotThrow(() => { for (const f of ecoutes.popupclose) f({ popup: {} }); });
    } finally {
        globalThis.L = ancienL;
    }
});

test('GEN 2.3-5 : sur une VAC, trait plein = obligatoire avec radio, tirets = obligatoire sans radio, pointillés = recommandé', () => {
    const sombre = 'rgb(44,46,53)';
    assert.equal(genreTrait({ couleur: sombre, epaisseur: 1.41, motif: null }), 'plein');
    assert.equal(genreTrait({ couleur: sombre, epaisseur: 1.41, motif: [5.95, 2.99] }), 'tirets');
    assert.equal(genreTrait({ couleur: sombre, epaisseur: 1.41, motif: [2.99, 2.99] }), 'tirets');
    assert.equal(genreTrait({ couleur: sombre, epaisseur: 2.26, motif: [0.03, 4.51] }), 'points');
    assert.equal(genreTrait({ couleur: sombre, epaisseur: 1.41, motif: [7.96, 2.99, 1.41, 2.99] }), 'specialise');
    assert.equal(genreTrait({ couleur: sombre, epaisseur: 1.69, motif: [2.82, 2.82, 8.46, 2.82] }), null, 'limite de RMZ');
    assert.equal(genreTrait({ couleur: 'rgb(0,115,192)', epaisseur: 0.99, motif: [5.95, 2.99] }), null, 'limite d’espace bleue');
    assert.equal(styleSegment('recommande').bout, 'round');
    assert.equal(styleSegment('obligatoire-radio').tirets, null);
});

test('VAC : un point se rattache au triangle dont il est le plus proche, sans prendre celui d’un voisin', () => {
    const T = [{ x: 100, y: 100 }, { x: 140, y: 100 }];
    const r = apparierSymboles(T, new Map([['a', [108.5, 100]], ['b', [131, 100]], ['c', [139, 101]]]));
    assert.equal(r.get('a').x, 100, 'triangle à 8,5 pt, sans autre point plus près');
    assert.equal(r.get('c').x, 140);
    assert.equal(r.has('b'), false, 'le triangle de c est plus proche de c');
});

test('Données : Landivisiau, NL et SL reliés au terrain en pointillés de la VAC, donc recommandés', () => {
    const d = JSON.parse(fs.readFileSync(new URL('../data/itineraires-vfr.json', import.meta.url)));
    const it = d.itineraires.find(i => i.src === 'VAC LFRJ');
    const noms = it.branches.map(b => b.map(p => p[2]).sort().join('-'));
    assert.ok(noms.includes('LFRJ-NL') && noms.includes('LFRJ-SL'), noms.join(' '));
    assert.equal(it.cat, 'recommande');
    const bu = d.itineraires.find(i => i.src === 'VAC LFBU');
    assert.ok(!bu.branches.some(b => b.map(p => p[2]).sort().join('-') === 'NE-NW'), 'la limite de la RMZ d’Angoulême n’est pas un cheminement');
});

test('altitudes d\'un tronçon : police réduite quand le texte dépasse le tronçon, jamais sous 6 px', () => {
    assert.equal(taillePoliceTroncon(100, 300), 11);
    assert.equal(taillePoliceTroncon(100, 60), 6);
    assert.equal(taillePoliceTroncon(100, 80), 8);
    assert.equal(taillePoliceTroncon(100, 10), 6);
    assert.equal(taillePoliceTroncon(0, 50), 11);
});

test('noms des points de report : première place qui ne touche aucune annotation', () => {
    const r = (left, top, w = 10, h = 5) => [[left, top], [left + w, top], [left + w, top + h], [left, top + h]];
    const annotation = r(0, 0, 20, 10);
    assert.equal(premierePlaceLibre([r(5, 5)], [annotation]), -1);
    assert.equal(premierePlaceLibre([r(5, 5), r(40, 0)], [annotation]), 1);
    assert.equal(PLACES_NOM_POINT[0].direction, 'right');
});

test('annotations des itinéraires : un texte incliné ne gêne que ce qu\'il couvre vraiment', () => {
    const incline = [[0, 0], [100, 100], [95, 105], [-5, 5]];
    assert.equal(polygonesSeCoupent(incline, [[70, 0], [100, 0], [100, 20], [70, 20]]), false, 'coin vide du cadre droit');
    assert.equal(polygonesSeCoupent(incline, [[45, 45], [55, 45], [55, 55], [45, 55]]), true);
});

test('étiquettes masquées : réaffichées seulement si leur place est libre, dans l\'ordre de priorité', () => {
    const r = (left, top, w = 10, h = 5) => [[left, top], [left + w, top], [left + w, top + h], [left, top + h]];
    const occupees = [r(0, 0)];
    assert.deepEqual(etiquettesLibres([r(5, 2), r(30, 0), r(35, 2), r(60, 0)], occupees), [1, 3]);
    assert.deepEqual(etiquettesLibres([r(11, 0)], [r(0, 0)]), [], 'marge de 2 px comme le dégroupage');
});
