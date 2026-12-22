import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Element, lucideFactice } from './aide-dom.mjs';

const evenements = [], ecouteurs = {};
globalThis.document = {
    hidden: false,
    addEventListener: (nom, f) => { ecouteurs[nom] = f; },
    removeEventListener: (nom) => { delete ecouteurs[nom]; },
    dispatchEvent: (e) => evenements.push(e.detail),
};
globalThis.L = { tileLayer: () => ({ addTo() { return this; } }) };
const carte = { getPane: () => ({}), removeLayer() {} };

const T0 = Date.parse('2026-12-22T11:25:00Z');
mock.timers.enable({ apis: ['Date', 'setInterval'], now: T0 });
const { createPrecipController, imageApresRelecture, radarPerime } = await import('../js/radar-layer.js');
const { state } = await import('../js/core.js');

const s = (hhmm) => Date.parse(`2026-12-22T${hhmm}:00Z`) / 1000;
const obs = (...h) => h.map(x => ({ time: s(x), forecast: false }));
const prev = (...h) => h.map(x => ({ time: s(x), forecast: true }));
const laisserFinir = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); };

test('relecture : la dernière image observée reste la dernière, une image choisie garde son heure', () => {
    const avant = [...obs('11:00', '11:10', '11:20'), ...prev('11:30', '11:40')];
    const apres = [...obs('11:10', '11:20', '11:30'), ...prev('11:40', '11:50')];
    assert.equal(imageApresRelecture([], avant, 0), 2);
    assert.equal(imageApresRelecture(avant, apres, 2), 2);
    assert.equal(imageApresRelecture(avant, apres, 1), 0);
    assert.equal(imageApresRelecture(avant, apres, 4), 3);
    assert.equal(imageApresRelecture(avant, apres, 0), 2);
});

test('radar signalé pas à jour au-delà de 30 min, sans compter les images prévues', () => {
    const images = [...obs('11:10', '11:20'), ...prev('12:20')];
    assert.equal(radarPerime(images, s('11:50') * 1000), false);
    assert.equal(radarPerime(images, s('11:50') * 1000 + 1), true);
    assert.equal(radarPerime([], T0), false);
});

test('radar affiché : liste relue toutes les 10 min, gardée si la source ne répond plus', async () => {
    let lectures = 0, enPanne = false;
    globalThis.fetch = async () => {
        lectures++;
        if (enPanne) return new Response('', { status: 503 });
        const derniere = Math.floor(Date.now() / 600e3) * 600;
        return new Response(JSON.stringify({ host: 'https://r.test', radar: { past: [{ time: derniere - 600, path: '/a' }, { time: derniere, path: '/b' }], nowcast: [] } }));
    };
    const heure = () => new Date(evenements.at(-1).ms).toISOString().slice(11, 16);
    const c = createPrecipController(carte);
    await c.toggleRadar(true);
    assert.deepEqual([heure(), lectures], ['11:20', 1]);
    mock.timers.tick(9 * 60e3);
    await laisserFinir();
    assert.equal(lectures, 1);
    mock.timers.tick(60e3);
    await laisserFinir();
    assert.deepEqual([heure(), lectures], ['11:30', 2]);

    document.hidden = true;
    mock.timers.tick(2 * 3600e3);
    await laisserFinir();
    assert.equal(lectures, 2);
    document.hidden = false;
    ecouteurs.visibilitychange();
    await laisserFinir();
    assert.deepEqual([heure(), lectures], ['13:30', 3]);

    enPanne = true;
    mock.timers.tick(10 * 60e3);
    await laisserFinir();
    assert.equal(heure(), '13:30');

    await c.toggleRadar(false);
    assert.equal(evenements.at(-1), null);
    const apresArret = lectures;
    mock.timers.tick(3600e3);
    await laisserFinir();
    assert.equal(lectures, apresArret);
    c.destroy();
    assert.equal(ecouteurs.visibilitychange, undefined);
});

test('bouton lecture du radar : passe en pause pendant l’animation, dans les deux langues, et revient à lecture', async () => {
    const surLangue = [];
    globalThis.window = { lucide: lucideFactice, addEventListener: (nom, f) => { if (nom === 'lang-changed') surLangue.push(f); } };
    document.createElement = (nom) => new Element(nom);
    globalThis.fetch = async () => {
        const derniere = Math.floor(Date.now() / 600e3) * 600;
        return new Response(JSON.stringify({ host: 'https://r.test', radar: { past: [{ time: derniere - 600, path: '/a' }, { time: derniere, path: '/b' }], nowcast: [] } }));
    };
    state.lang = 'fr';
    const barre = new Element('div'), reglages = new Element('div');
    const c = createPrecipController(carte);
    c.mountControls(barre, reglages);
    const bouton = reglages.querySelector('.precip-play-btn');
    const vu = () => [bouton.getAttribute('aria-label'), bouton.children.length, bouton.children[0].getAttribute('data-lucide'), bouton.children[0].nom];
    const passerEn = (langue) => { state.lang = langue; surLangue.forEach(f => f()); };
    await barre.querySelector('.precip-toggle-radar').ecouteurs.click();
    assert.deepEqual(vu(), ['Lecture', 1, 'play', 'svg']);
    await bouton.ecouteurs.click();
    assert.deepEqual(vu(), ['Pause', 1, 'pause', 'svg']);
    passerEn('en');
    assert.deepEqual(vu(), ['Pause', 1, 'pause', 'svg']);
    await bouton.ecouteurs.click();
    assert.deepEqual(vu(), ['Play', 1, 'play', 'svg']);
    passerEn('fr');
    assert.deepEqual(vu(), ['Lecture', 1, 'play', 'svg']);
    c.destroy();
    delete globalThis.window;
});
