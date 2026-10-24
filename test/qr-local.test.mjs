/* ================================================================
 * TESTS UNITAIRES — QR de partage ENCODEUR LOCAL (M6, audit 23/10)
 *
 * Avant : buildQrImageUrl envoyait l'URL de partage — qui encode
 * désormais le PLAN DE VOL complet — à api.qrserver.com (fuite du plan
 * chez un tiers + QR mort hors ligne). S9 des audits précédents
 * réclamait un encodeur local.
 *
 * Maintenant : vendor/qrcode.min.js (qrcode-generator 1.4.4, MIT)
 * → buildQrDataUrl renvoie un data-URL GIF généré sur l'appareil.
 * ================================================================ */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';

const doc = new EventTarget();
doc.getElementById = () => null;
globalThis.document = doc;
globalThis.window = new EventTarget();
globalThis.localStorage = {
    getItem: () => null, setItem: () => {}, removeItem: () => {},
};

// La lib vendor est un script global (var qrcode = …) : chargée via vm.
const src = fs.readFileSync(new URL('../vendor/qrcode.min.js', import.meta.url), 'utf8');
globalThis.qrcode = vm.runInNewContext(src + '; qrcode;', {});

// Absorption des timers pendant l'import dynamique (la chaîne
// flight-planner-ui s'arme au niveau module dès que window existe).
// NB ordre : regional-map AVANT permalink — regional-map appelle
// registerFreeWpResolver (flight-planner-ui:1743) au niveau module ; si le
// graphe de permalink évalue regional-map pendant l'évaluation INCOMPLÈTE
// de flight-planner-ui, TDZ sur _resolveFreeWpToken (cycle latent préexistant,
// relevé à corriger un jour — l'ordre d'entrée du navigateur ne le déclenche pas).
const _realSetTimeout = globalThis.setTimeout;
const _realSetInterval = globalThis.setInterval;
let permalink;
globalThis.setTimeout = () => 0;
globalThis.setInterval = () => 0;
try {
    await import('../js/regional-map.js');
    permalink = await import('../js/permalink.js');
} finally {
    globalThis.setTimeout = _realSetTimeout;
    globalThis.setInterval = _realSetInterval;
}

describe('M6 — buildQrDataUrl : encodeur QR local (S9 tenu)', () => {
    test('renvoie un data-URL GIF généré sur place, sans réseau', () => {
        const url = 'https://exemple.fr/?icao=LFRV&mode=nav&wp=LFOT';
        const data = permalink.buildQrDataUrl(url, 220);
        assert.ok(data && data.startsWith('data:image/gif;base64,'), `préfixe inattendu : ${String(data).slice(0, 40)}`);
        assert.ok(data.length > 500, 'image suspectement petite');
    });

    test('plan complet encodé (URL longue) : version auto, toujours générée', () => {
        const long = 'https://exemple.fr/?icao=LFRV&mode=nav&dest=LFOT&wp=ZZ01&wp=ZZ02&wp=ZZ03&wp=ZZ04&wp=ZZ05&alt=5500&tas=105';
        const data = permalink.buildQrDataUrl(long, 220);
        assert.ok(data && data.startsWith('data:image/gif;base64,'));
    });

    test('lib absente → null (le modal affiche son repli, pas d\'image cassée)', () => {
        const had = globalThis.qrcode;
        delete globalThis.qrcode;
        assert.equal(permalink.buildQrDataUrl('https://exemple.fr/', 220), null);
        globalThis.qrcode = had;
    });

    test('hygiène : plus AUCUNE trace de qrserver dans le module', () => {
        const s = fs.readFileSync(new URL('../js/permalink.js', import.meta.url), 'utf8');
        assert.ok(!/qrserver/i.test(s), 'api.qrserver.com encore référencée dans permalink.js');
    });

    test('la lib vendor est bien au dépôt (20 Ko, chargée par index.html)', () => {
        assert.ok(src.length > 10000, 'vendor/qrcode.min.js manquant ou tronqué');
        const idx = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
        assert.ok(/vendor\/qrcode\.min\.js/.test(idx), 'script vendor non chargé par index.html');
    });
});
