import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    composantesVent, pistesPourVent, visibiliteMetres, plafondFt, decoderMetar, ventTexte, stationLaPlusProche, ageTexte,
    plafondNonMesure, nuagesTexte,
} from '../js/meteo-terrain-core.js';
import { chargerTerrains, genererPagesMeteo, nomLisible } from '../scripts/pages-meteo.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// METAR réel d'AviationWeather (format JSON), LFRN le 18/12/2026.
const METAR_LFRN = {
    icaoId: 'LFRN', obsTime: 1797609600, reportTime: '2026-12-18T16:00:00.000Z', temp: 9, dewp: 6, wdir: 210, wspd: 6,
    visib: '6+', altim: 997, rawOb: 'METAR LFRN 181600Z AUTO 21006KT CAVOK 09/06 Q0997', lat: 48.069, lon: -1.734, clouds: [],
};

test('composantesVent : vent du 310° à 15 kt sur une piste au 270° → 11 kt de face, 10 kt de droite', () => {
    assert.deepEqual(composantesVent(310, 15, 270), { face: 11, travers: 10, cote: 'droite' });
    assert.deepEqual(composantesVent(230, 15, 270), { face: 11, travers: 10, cote: 'gauche' });
    assert.equal(composantesVent(90, 10, 270).face, -10);
});

test('pistesPourVent : la piste la plus face au vent en tête, rafale prise en compte, rien par vent calme ou VRB', () => {
    const ext = [{ id: '10', axe: 100.8 }, { id: '28', axe: 280.8 }];
    const r = pistesPourVent(ext, { dir: 210, kt: 6, rafale: 20 });
    assert.equal(r[0].id, '28');
    assert.equal(r[0].travers, 19);
    assert.deepEqual(pistesPourVent(ext, { dir: null, kt: 3, vrb: true }), []);
    assert.deepEqual(pistesPourVent(ext, { dir: 0, kt: 0 }), []);
});

test('visibiliteMetres : milles terrestres d\'AviationWeather convertis, « 6+ » = 10 km ou plus', () => {
    assert.equal(visibiliteMetres('6+'), 10000);
    assert.equal(visibiliteMetres('10+'), 10000);
    assert.equal(visibiliteMetres(1.86), 3000);
    assert.equal(visibiliteMetres('1 1/2'), 2400);
    assert.equal(visibiliteMetres(null), null);
});

test('plafondFt : première couche BKN, OVC ou VV (OACI annexe 3)', () => {
    assert.equal(plafondFt([{ cover: 'FEW', base: 800 }, { cover: 'BKN', base: 1200 }]), 1200);
    assert.equal(plafondFt([{ cover: 'SCT', base: 2500 }]), null);
});

test('decoderMetar : METAR réel LFRN CAVOK', () => {
    const d = decoderMetar(METAR_LFRN);
    assert.equal(d.station, 'LFRN');
    assert.equal(d.cavok, true);
    assert.equal(d.visiM, 10000);
    assert.equal(d.qnh, 997);
    assert.equal(ventTexte(d.vent), 'du 210°, 6 kt');
    assert.equal(ageTexte(d.obs, d.obs + 29 * 60000), 'il y a 29 min');
});

test('plafond non mesuré : jamais présenté comme un ciel dégagé', () => {
    const inconnu = (ciel, clouds = []) => plafondNonMesure(`METAR LFRN 221000Z AUTO 24008KT 9999 ${ciel} 12/08 Q1015`, clouds);
    assert.equal(inconnu('//////'), true);
    assert.equal(inconnu(''), true);
    assert.equal(inconnu('OVC///', [{ cover: 'OVC', base: null }]), true);
    assert.equal(inconnu('BKN008 OVC///', [{ cover: 'BKN', base: 800 }, { cover: 'OVC', base: null }]), false);
    for (const ciel of ['NSC', 'NCD', 'FEW020', 'SCT040']) assert.equal(inconnu(ciel), false, ciel);
    assert.equal(plafondNonMesure('METAR LFRN 221000Z 24008KT 9999 ////// 12/08 Q1015 TEMPO BKN010', []), true);
    assert.equal(decoderMetar(METAR_LFRN).plafondInconnu, false);
});

test('CAVOK annoncé dans la tendance : l\'observation reste celle du brouillard', () => {
    const d = decoderMetar({ ...METAR_LFRN, visib: 0.5, rawOb: 'METAR LFRN 221000Z 00000KT 0800 FG VV001 02/02 Q1030 BECMG CAVOK', clouds: [{ cover: 'OVX', base: 100 }] });
    assert.equal(d.cavok, false);
    assert.equal(d.visiM, 800);
    assert.equal(d.plafondFt, 100);
    assert.equal(d.nuages, 'ciel invisible à 100 ft');
});

test('nuagesTexte : hauteur absente dite « non mesurée », jamais « null ft »', () => {
    assert.equal(nuagesTexte([{ cover: 'OVC', base: null }]), 'couvert, hauteur non mesurée');
    assert.equal(nuagesTexte([{ cover: 'OVC', base: null }], 'en'), 'overcast, height not measured');
    assert.equal(nuagesTexte([{ cover: 'BKN', base: 800 }]), 'fragmentés à 800 ft');
    assert.equal(nuagesTexte([{ cover: 'OVX', base: 100 }]), 'ciel invisible à 100 ft');
    assert.equal(nuagesTexte([{ cover: 'OVX', base: 100 }], 'en'), 'sky obscured at 100 ft');
});

test('stationLaPlusProche : choisit la station METAR la plus proche du terrain', () => {
    const r = stationLaPlusProche(48.0, -1.5, [{ ...METAR_LFRN }, { icaoId: 'LFRD', lat: 48.589, lon: -2.075, rawOb: 'METAR LFRD' }]);
    assert.equal(r.metar.icaoId, 'LFRN');
});

test('nomLisible : noms SIA en majuscules remis en forme', () => {
    assert.equal(nomLisible('RENNES ST JACQUES'), 'Rennes Saint Jacques');
    assert.equal(nomLisible('SAINT SULPICE DES LANDES'), 'Saint Sulpice des Landes');
});

test('pages météo : une page par terrain VFR français, canonique, liens voisins valides, sitemap complet', () => {
    const { terrains } = chargerTerrains(ROOT);
    assert.ok(terrains.length > 300, `${terrains.length} terrains`);
    const fichiers = genererPagesMeteo(ROOT);
    const codes = new Set(terrains.map(t => t.code));
    const lfrn = fichiers.get('meteo/LFRN.html');
    assert.match(lfrn, /<link rel="canonical" href="https:\/\/prevol-vfr\.fr\/meteo\/LFRN">/);
    assert.match(lfrn, /<td>10\/28<\/td>/);
    assert.match(lfrn, /<script type="module" src="\/js\/meteo-terrain-ui\.js"><\/script>/);
    for (const [rel, html] of fichiers) {
        if (!rel.endsWith('.html')) continue;
        for (const m of html.matchAll(/href="\/(?:en\/)?meteo\/([A-Z]{4})"/g)) assert.ok(codes.has(m[1]), `${rel} → ${m[1]}`);
        const titre = html.match(/<title>([^<]*)<\/title>/)[1];
        assert.ok(titre.length <= 75, `${rel} : titre de ${titre.length} caractères`);
    }
    const sitemap = fichiers.get('sitemap-meteo.xml');
    assert.equal((sitemap.match(/<loc>/g) || []).length, 2 * (terrains.length + 1));
});

test('index météo : case de recherche par code OACI ou nom, chaque terrain porte sa clé normalisée', () => {
    const index = genererPagesMeteo(ROOT).get('meteo/index.html');
    assert.match(index, /<input id="mt-recherche"[^>]*type="search"/);
    assert.match(index, /<li data-q="lfrn rennes saint jacques"><a href="\/meteo\/LFRN">/);
});

test('pages météo en anglais : même contenu, liens vers les pages anglaises, versions reliées dans les deux sens', () => {
    const fichiers = genererPagesMeteo(ROOT);
    const fr = fichiers.get('meteo/LFRN.html'), en = fichiers.get('en/meteo/LFRN.html');
    assert.match(en, /<html lang="en">/);
    for (const html of [fr, en]) {
        assert.match(html, /hreflang="fr" href="https:\/\/prevol-vfr\.fr\/meteo\/LFRN"/);
        assert.match(html, /hreflang="en" href="https:\/\/prevol-vfr\.fr\/en\/meteo\/LFRN"/);
    }
    const plan = (html) => [...html.matchAll(/<(h[123]|table|tr|li|p)\b/g)].map(m => m[1]).join(' ');
    assert.equal(plan(en), plan(fr));
    assert.match(en, /<a href="\/en\/guide-metar">/);
    assert.doesNotMatch(en, /href="\/(guide-|accueil|mentions)/);
    const surfaces = [...fichiers].filter(([f]) => f.startsWith('en/meteo/LF')).filter(([, h]) => /revêtue|béton|gazon|enrobé/.test(h)).map(([f]) => f);
    assert.deepEqual(surfaces, []);
    assert.equal(ventTexte({ dir: 210, kt: 6, rafale: 18 }, 'en'), 'from 210°, 6 kt, gusting 18 kt');
    assert.equal(ageTexte(0, 95 * 60000, 'en'), '1 h 35 ago');
});
