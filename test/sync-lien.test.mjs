import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Element } from './aide-dom.mjs';
import { nouveauCode } from '../js/sync-core.js';
import { I18N } from '../js/core.js';

const poser = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
let corps, stock, requetes;
poser('window', globalThis);
poser('location', { origin: 'https://ex.test', pathname: '/', search: '', hash: '', href: 'https://ex.test/' });
poser('history', { replaceState: () => { location.hash = ''; } });
poser('fetch', async () => { requetes++; return new Response('{}', { status: 404 }); });
poser('document', {
    createElement: (n) => new Element(n), addEventListener() { }, removeEventListener() { },
    getElementById: (id) => corps.querySelector('#' + id),
    get body() { return corps; },
});
const { initSynchro, ouvrirSynchro } = await import('../js/sync-ui.js');
const contenu = () => corps.querySelector('#sync-contenu');

beforeEach(() => {
    corps = new Element('body');
    stock = new Map(); requetes = 0;
    poser('localStorage', { getItem: (k) => stock.get(k) ?? null, setItem: (k, v) => stock.set(k, v), removeItem: (k) => stock.delete(k), get length() { return stock.size; }, key: () => null });
    location.hash = '';
});

test('code reçu par un lien : le pilote est prévenu avant de l’utiliser, rien n’est activé', () => {
    const code = nouveauCode();
    location.hash = '#sync=' + code;
    initSynchro();
    assert.equal(contenu().querySelector('#sync-saisie').attributs.value, code);
    assert.ok(contenu().textContent.includes(I18N.fr.syncLienRecu));
    assert.equal(stock.size, 0);
    assert.equal(requetes, 0);
    assert.equal(location.hash, '', 'le code ne reste pas dans la barre d’adresse');
});

test('fenêtre ouverte par le menu : pas d’avertissement, même après un lien', () => {
    location.hash = '#sync=' + nouveauCode();
    initSynchro();
    ouvrirSynchro();
    assert.ok(contenu().querySelector('#sync-saisie'));
    assert.ok(!contenu().textContent.includes(I18N.fr.syncLienRecu));
});

test('appareil déjà synchronisé : un lien n’ouvre rien et ne change pas le code', () => {
    const mien = nouveauCode();
    stock.set('sync-code', mien);
    const plusTard = globalThis.setTimeout;
    globalThis.setTimeout = () => 0;
    try {
        location.hash = '#sync=' + nouveauCode();
        initSynchro();
    } finally { globalThis.setTimeout = plusTard; }
    assert.equal(contenu(), null);
    assert.equal(stock.get('sync-code'), mien);
});

test('avertissement du code reçu par lien, en français et en anglais', () => {
    for (const l of ['fr', 'en']) assert.ok(I18N[l].syncLienRecu, l);
});
