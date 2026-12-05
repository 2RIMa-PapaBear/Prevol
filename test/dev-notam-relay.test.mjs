import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { relais } from '../scripts/dev-notam-relay.mjs';

// Le relais local doit répondre comme le Worker : même validation, même contrôle d'origine,
// sans jamais appeler SOFIA quand la requête est refusée.
const poster = (corps, origine = 'http://127.0.0.1:3000') => new Request('http://127.0.0.1:8787/notam', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origine }, body: JSON.stringify(corps),
});

describe('Relais NOTAM local : même contrat que le Worker', () => {
    test('route trop longue : 400, comme le Worker, sans appel réseau', async () => {
        const avant = globalThis.fetch;
        let appels = 0;
        globalThis.fetch = async () => { appels++; throw new Error('réseau interdit'); };
        try {
            const route = Array.from({ length: 40 }, (_, i) => `LF${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`);
            const r = await relais(poster({ route }));
            assert.equal(r.status, 400);
            assert.match((await r.json()).error, /route trop longue/);
            assert.equal(appels, 0);
        } finally { globalThis.fetch = avant; }
    });
    test('origine étrangère : 403, comme le Worker', async () => {
        const r = await relais(poster({ route: ['LFRN'] }, 'https://exemple.com'));
        assert.equal(r.status, 403);
    });
});
