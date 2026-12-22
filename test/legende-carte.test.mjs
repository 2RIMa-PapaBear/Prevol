import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleTerrain, couleurVisible, segmentDansCadre, traceDansCadre, clesVisibles, appliquerLegende } from '../js/legende-carte.js';
import { ITI_STYLES } from '../js/itineraires-vfr.js';

const pt = (x, y) => ({ x, y });

test('terrain : météo propre, sinon sans METAR ; terrain courant à part', () => {
    assert.equal(cleTerrain({ cat: 'VMC' }), 'VMC');
    assert.equal(cleTerrain({ cat: 'IMC', sub: { from: 'LFRV' } }), 'sans-metar');
    assert.equal(cleTerrain({ cat: 'NONE' }), 'sans-metar');
    assert.equal(cleTerrain({}), 'sans-metar');
    assert.equal(cleTerrain({ isCurrent: true, cat: 'VMC' }), 'courant');
});

test('anneau effacé à fort zoom : le gris sans METAR sort de la légende, la météo du cartouche y reste', () => {
    assert.equal(couleurVisible('sans-metar', { opacity: 0, fill: false }), false);
    assert.equal(couleurVisible('sans-metar', { opacity: 1, fill: false }), true);
    assert.equal(couleurVisible('sans-metar', { opacity: 0, fill: true }), true);
    assert.equal(couleurVisible('VMC', { opacity: 0, fill: false }), true);
});

test('segment : vu s’il traverse le cadre, même sans extrémité dedans', () => {
    assert.equal(segmentDansCadre(pt(-10, 50), pt(110, 50), 100, 100), true);
    assert.equal(segmentDansCadre(pt(20, 20), pt(30, 30), 100, 100), true);
    assert.equal(segmentDansCadre(pt(-10, 20), pt(20, -30), 100, 100), true);
    assert.equal(segmentDansCadre(pt(-10, 5), pt(20, -30), 100, 100), false);
    assert.equal(segmentDansCadre(pt(-5, 0), pt(-5, 100), 100, 100), false);
    assert.equal(segmentDansCadre(pt(110, 50), pt(200, 50), 100, 100), false);
});

test('tracé et point', () => {
    assert.equal(traceDansCadre([pt(50, 50)], 100, 100), true);
    assert.equal(traceDansCadre([pt(150, 50)], 100, 100), false);
    assert.equal(traceDansCadre([pt(-50, -50), pt(-10, 50), pt(50, 50)], 100, 100), true);
});

function carte(couches) {
    return {
        getSize: () => pt(100, 100),
        latLngToContainerPoint: (ll) => pt(ll[0], ll[1]),
        eachLayer: (f) => couches.forEach(f),
    };
}
const marqueur = (cle, x, y, options = {}) => ({ _legende: cle, options, getLatLng: () => [x, y] });
const ligne = (cle, ...points) => ({ _legende: cle, options: {}, getLatLngs: () => points });

test('légende : seulement les éléments dans la vue', () => {
    const cles = clesVisibles(carte([
        marqueur('VMC', 50, 50), marqueur('IMC', 500, 50), marqueur('sans-metar', 20, 20, { opacity: 0 }),
        ligne('recommande', [-20, 50], [120, 50]), ligne('specialise', [-20, -50], [-10, 50]),
        { options: {}, getLatLng: () => [50, 50] },
    ]));
    assert.deepEqual([...cles].sort(), ['VMC', 'recommande']);
});

test('rangée : entrées absentes masquées, rangée vide masquée entière', () => {
    const rangee = (...cles) => {
        const entrees = cles.map(leg => ({ dataset: { leg }, hidden: false }));
        return { entrees, hidden: false, querySelectorAll: () => entrees };
    };
    const a = rangee('VMC', 'IMC'), b = rangee('recommande');
    appliquerLegende([a, b], new Set(['IMC']));
    assert.deepEqual([a.hidden, ...a.entrees.map(e => e.hidden)], [false, true, false]);
    assert.equal(b.hidden, true);
    appliquerLegende([a, b], new Set(['recommande']));
    assert.deepEqual([a.hidden, b.hidden, b.entrees[0].hidden], [true, false, false]);
});

test('index.html : chaque entrée de la légende correspond à un élément marqué sur la carte', () => {
    const html = readFileSync('index.html', 'utf8');
    const cles = [...html.matchAll(/class="map-legend-item" data-leg="([^"]+)" hidden/g)].map(m => m[1]);
    assert.equal(cles.length, [...html.matchAll(/class="map-legend-item"/g)].length);
    const source = readFileSync('js/itineraires-vfr.js', 'utf8');
    const marquees = new Set(['VMC', 'MARGINAL', 'IMC', 'sans-metar', 'courant', ...Object.keys(ITI_STYLES)]);
    for (const c of ['sens-unique', 'report-obligatoire', 'report-demande']) if (source.includes(`'${c}'`)) marquees.add(c);
    assert.deepEqual(cles.filter(c => !marquees.has(c)), []);
    assert.equal(cles.length, marquees.size);
});
