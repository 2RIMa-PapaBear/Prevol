import test from 'node:test';
import { deepEqual } from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

async function activer(src, existants) {
    const store = new Set(existants);
    const handlers = {};
    const ctx = {
        console: { warn() {} }, URL, Response: { error: () => null },
        caches: {
            keys: async () => [...store],
            delete: async (k) => store.delete(k),
            open: async () => ({ keys: async () => [] }),
        },
        self: {
            location: { origin: 'https://ex.test' },
            clients: { claim: async () => {} },
            skipWaiting: () => {},
            addEventListener: (t, f) => { handlers[t] = f; },
        },
    };
    vm.runInNewContext(src, ctx);
    let p;
    handlers.activate({ waitUntil: (x) => { p = x; } });
    await p;
    return [...store].sort();
}

test('SW prod : ne supprime QUE les anciens shells prod, jamais le shell /test/ (S7, audit 25/10)', async () => {
    const reste = await activer(SRC, ['mt-shell-v521', 'mt-shell-v522', 'mt-shell-vtest-123', 'mt-tiles-v1', 'mt-pdf-v1']);
    deepEqual(reste, ['mt-pdf-v1', 'mt-shell-v522', 'mt-shell-vtest-123', 'mt-tiles-v1']);
});

test('SW /test/ : ne supprime QUE les anciens shells test, jamais le shell prod', async () => {
    const src = SRC.replace(/CACHE = 'mt-shell-v\d+'/, "CACHE = 'mt-shell-vtest-999'");
    const reste = await activer(src, ['mt-shell-v522', 'mt-shell-vtest-123', 'mt-shell-vtest-999', 'mt-tiles-v1']);
    deepEqual(reste, ['mt-shell-v522', 'mt-shell-vtest-999', 'mt-tiles-v1']);
});
