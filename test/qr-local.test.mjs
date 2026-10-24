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
const src = fs.readFileSync(new URL('../vendor/qrcode.min.js', import.meta.url), 'utf8');
globalThis.qrcode = vm.runInNewContext(src + '; qrcode;', {});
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
