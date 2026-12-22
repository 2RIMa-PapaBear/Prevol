import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Element } from './aide-dom.mjs';

const ecouteursFenetre = [];
globalThis.window = { addEventListener: (nom, f) => { if (nom === 'lang-changed') ecouteursFenetre.push(f); } };
globalThis.MutationObserver = class { observe() {} };
globalThis.document = {
    hidden: false,
    head: new Element('head'),
    body: new Element('body'),
    createElement: (nom) => new Element(nom),
    getElementById: () => null,
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
};

const { state } = await import('../js/core.js');
const { poserTraduit, suivreLangue, traduireTextes } = await import('../js/textes-langue.js');

const passerEn = (langue) => { state.lang = langue; for (const f of [...ecouteursFenetre]) f(); };
const fragment = (html) => { const el = new Element('div'); el.innerHTML = html; return el; };
const releve = (el) => {
    const liste = ['title', 'aria-label', 'placeholder'].map(a => el.getAttribute?.(a)).filter(Boolean);
    for (const n of el.childNodes || []) liste.push(...(n.nodeType === 3 ? [n.nodeValue.trim()].filter(Boolean) : releve(n)));
    return liste;
};

test('traduireTextes : textes et infobulles changés sur place, valeurs de l’exécution gardées', () => {
    const html = (fr) => `<button title="${fr ? 'Vols enregistrés' : 'Recorded flights'}"><i></i><span>${fr ? 'Vols' : 'Flights'}</span><span class="nb"></span></button>`;
    const el = fragment(html(true));
    const bouton = el.querySelector('button');
    el.querySelector('.nb').textContent = '3';
    traduireTextes(el, fragment(html(true)), fragment(html(false)));
    assert.deepEqual(releve(el), ['Recorded flights', 'Flights', '3']);
    assert.equal(el.querySelector('button'), bouton);
});

test('traduireTextes : un texte remplacé à l’exécution n’est pas écrasé', () => {
    const html = (fr) => `<span>${fr ? 'Hors ligne' : 'Offline'}</span>`;
    const el = fragment(html(true));
    el.querySelector('span').textContent = '42 %';
    traduireTextes(el, fragment(html(true)), fragment(html(false)));
    assert.deepEqual(releve(el), ['42 %']);
});

test('traduireTextes : un même mot en texte et en infobulle garde ses deux traductions', () => {
    const html = (fr) => `<b title="${fr ? 'Terrain' : 'Airfield weather'}">${fr ? 'Terrain' : 'Airfield $& 1'}</b>`;
    const el = fragment(html(true));
    traduireTextes(el, fragment(html(true)), fragment(html(false)));
    assert.deepEqual(releve(el), ['Airfield weather', 'Airfield $& 1']);
});

test('poserTraduit : suit la langue à l’aller et au retour, et oublie un élément retiré', () => {
    passerEn('fr');
    const el = new Element('div'), retire = new Element('div');
    const html = (fr) => `<span>${fr ? 'Carte' : 'Map'}</span>`;
    poserTraduit(el, html);
    poserTraduit(retire, html);
    retire.isConnected = false;
    passerEn('en');
    assert.deepEqual(releve(el), ['Map']);
    assert.deepEqual(releve(retire), ['Carte']);
    passerEn('fr');
    assert.deepEqual(releve(el), ['Carte']);
});

test('suivreLangue : un gabarit qui dépend de l’état traduit le texte de cet état', () => {
    passerEn('fr');
    let enCours = false;
    const html = (fr) => `<button title="${enCours ? (fr ? 'Arrêter' : 'Stop') : (fr ? 'Garder' : 'Keep')}"></button>`;
    const el = fragment(html(true));
    suivreLangue(el, html);
    enCours = true;
    el.querySelector('button').title = 'Arrêter';
    passerEn('en');
    assert.deepEqual(releve(el), ['Stop']);
});

const carte = { getPane: () => ({}), removeLayer() {}, on() {}, off() {} };
const BOUTONS = {
    'TEMSI': async (b) => (await import('../js/temsi.js')).mountTemsiButton(b),
    'fronts': async (b) => (await import('../js/fronts.js')).mountFrontsButton(b),
    'rayon': async (b) => (await import('../js/rayon-local-ui.js')).mountRayonLocalButton(b),
    'hors ligne': async (b) => (await import('../js/carte-hors-ligne-ui.js')).mountCarteHorsLigneButton(b),
    'circuit VAC': async (b) => (await import('../js/vac-circuits.js')).mountCircuitVacButton(b, { getMap: () => carte, getIcao: () => null, getAirportLatLon: () => null }),
    'SIGMET': async (b) => (await import('../js/carte-regionale-outils.js')).createSigmetController(carte).mountControls(b),
    'radar': async (b) => (await import('../js/radar-layer.js')).createPrecipController(carte).mountControls(b),
};
for (const [nom, monter] of Object.entries(BOUTONS)) {
    test(`barre de la carte : le bouton ${nom} change de langue comme s’il venait d’être créé`, async () => {
        const monte = async (langue) => { passerEn(langue); const barre = new Element('div'); await monter(barre); return barre; };
        const francais = await monte('fr'), textesFr = releve(francais);
        const textesEn = releve(await monte('en'));
        assert.ok(textesFr.length);
        assert.notDeepEqual(textesFr, textesEn);
        assert.deepEqual(releve(francais), textesEn);
        passerEn('fr');
        assert.deepEqual(releve(francais), textesFr);
    });
}
