import { test } from 'node:test';
import { ok, equal } from 'node:assert/strict';
globalThis.indexedDB = undefined;
const { vacUrl, hasVac, fetchVac } = await import('../js/vac-viewer.js');

test('vacUrl : fichier local data/vac-sia/<ICAO>.pdf (index absent → sans ?v=)', async () => {
    equal(await vacUrl('LFRV'), 'data/vac-sia/LFRV.pdf');
    equal(await vacUrl('lfrs'), 'data/vac-sia/LFRS.pdf', 'OACI normalisé');
});

test('hasVac / fetchVac : sans index disponible → false/null (repli portail)', async () => {
    equal(await hasVac('LFRV'), false);
    equal(await fetchVac('LFRV'), null);
});

test('pdf.js : tout getDocument de l\'app désactive l\'eval des polices (CVE-2024-4367, S9 audit 25/10)', async () => {
    const fs = await import('node:fs');
    const dir = new URL('../js/', import.meta.url);
    const appels = [];
    for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.js')) continue;
        for (const m of fs.readFileSync(new URL(f, dir), 'utf8').matchAll(/getDocument\(\{[^}]*\}/g)) appels.push([f, m[0]]);
    }
    if (!appels.length) throw new Error('aucun appel getDocument trouvé — ancre périmée');
    for (const [f, a] of appels) if (!/isEvalSupported:\s*false/.test(a)) throw new Error(`${f} : ${a}`);
});
