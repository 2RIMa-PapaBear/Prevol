import test from 'node:test';
import { ok, equal } from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
globalThis.self = globalThis;
globalThis.window = globalThis;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = (0, eval)('typeof require === "function" ? require : null');
const _m = { exports: {} };
new Function('module', 'exports', 'require',
    fs.readFileSync(path.join(root, 'vendor', 'jspdf.umd.min.js'), 'utf8')
)(_m, _m.exports, require);
const { jsPDF } = _m.exports;
const { drawVacPages } = await import('../js/navlog-pdf.js');

const JPEG1 = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAQAAAAAAAAAAAAAAAAAAAAv/2gAMAwEAAhEDEQA/AKgA/9k=';

test('drawVacPages : pages A5 ajoutées, bande titre, image pleine zone', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a5' });
    const n0 = doc.getNumberOfPages();
    drawVacPages(doc, [
        { label: 'Départ LFRV', airac: '2026-09-03', pages: [{ data: JPEG1, w: 990, h: 1400 }, { data: JPEG1, w: 990, h: 1400 }] },
        { label: 'Dégagement LFEY', airac: '2026-09-03', pages: [{ data: JPEG1, w: 990, h: 1400 }] },
    ]);
    equal(doc.getNumberOfPages(), n0 + 3, '3 pages VAC (2 + 1)');
    const raw = Buffer.from(doc.output('arraybuffer')).toString('latin1');
    ok(raw.includes('VAC · Départ LFRV'), 'bande titre départ');
    ok(raw.includes('VAC · Dégagement LFEY'), 'bande titre dégagement');
    ok(raw.includes('2026-09-03'), 'AIRAC affiché');
    ok(raw.includes('page 2/2'), 'numérotation i/n');
    const places = [...raw.matchAll(/([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm\s*\/\w+ Do/g)]
        .map((m) => ({ w: +m[1], h: +m[2] }));
    equal(places.length, 3, '3 images posées');
    for (const p of places) {
        ok(p.w > 370 && p.h > 520, `image pleine page (${p.w.toFixed(0)}×${p.h.toFixed(0)} pt)`);
    }
});

test('drawVacPages : liste vide → aucune page', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a5' });
    const n0 = doc.getNumberOfPages();
    drawVacPages(doc, []);
    drawVacPages(doc, null);
    equal(doc.getNumberOfPages(), n0);
});
test('drawVacPages : dimensions dégénérées → repli pleine zone, PDF sans NaN', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a5' });
    const n0 = doc.getNumberOfPages();
    drawVacPages(doc, [
        { label: 'Départ LFRV', airac: '2026-09-03', pages: [
            { data: JPEG1, w: Infinity, h: Infinity },
            { data: JPEG1, w: 0, h: 1400 },
            { data: JPEG1, w: NaN, h: 1400 },
            { data: JPEG1, w: -990, h: 1400 },
            { data: JPEG1 },
        ] },
    ]);
    equal(doc.getNumberOfPages(), n0 + 5, '5 pages VAC posées malgré tout');
    const raw = Buffer.from(doc.output('arraybuffer')).toString('latin1');
    ok(!raw.includes('NaN'), 'aucun NaN dans le flux PDF');
    ok(!/"-[\d.]+ 0 0/.test(raw), 'aucune dimension négative');
    const places = [...raw.matchAll(/([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm\s*\/\w+ Do/g)]
        .map((m) => ({ w: +m[1], h: +m[2] }));
    equal(places.length, 5, '5 images posées');
    for (const p of places) {
        ok(Number.isFinite(p.w) && p.w > 370 && Number.isFinite(p.h) && p.h > 520,
            `repli pleine zone (${p.w.toFixed(0)}×${p.h.toFixed(0)} pt)`);
    }
});
