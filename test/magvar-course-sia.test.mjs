import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
};
globalThis.window = { geomag: { field: () => ({ declination: 9.99 }) } };

const { memoSet } = await import('../js/core.js');
const sia = await import('../js/sia-data.js');
const { getDeclinationForIcao, preloadDeclination } = await import('../js/magvar.js');

describe('Déclinaison demandée avant l\'arrivée des données SIA', () => {
    test('le repli geomag n\'est pas gardé pour la session : la valeur officielle prend le relais au chargement', async () => {
        memoSet('LFRV', { lat: 47.72, lon: -2.72 });
        assert.equal(sia.siaAuxCharge(), false);
        await preloadDeclination('LFRV');
        assert.equal(getDeclinationForIcao('LFRV'), 9.99);

        await sia.loadSiaAux();
        assert.equal(sia.siaAuxCharge(), true);
        const officielle = sia.getOfficialDeclination('LFRV');
        assert.equal(typeof officielle, 'number');
        assert.notEqual(officielle, 9.99);
        assert.equal(getDeclinationForIcao('LFRV'), officielle);
    });

    test('app.js recalcule la page à l\'arrivée des données SIA si un briefing est déjà affiché', () => {
        const src = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
        assert.match(src, /const siaDejaCharge = siaAuxCharge\(\);\s*Promise\.all\(\[loadFreqSources\(\)\.catch\(\(\) => null\), loadSiaAux\(\)\.catch\(\(\) => null\)\]\)\.then\(\(\) => \{\s*if \(!siaDejaCharge && state\.lastRenderState\) \{\s*state\.lastRenderState = null;\s*state\.refreshCallback\?\.\(\);/);
    });
});
