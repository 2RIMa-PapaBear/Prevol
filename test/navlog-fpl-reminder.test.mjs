import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
globalThis.self = globalThis; globalThis.window = globalThis;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = (0, eval)('typeof require === "function" ? require : null');
const _m = { exports: {} };
new Function('module', 'exports', 'require', fs.readFileSync(path.join(root, 'vendor', 'jspdf.umd.min.js'), 'utf8'))(_m, _m.exports, require);
const { jsPDF } = _m.exports;
const { drawNavLogPdf } = await import('../js/navlog-pdf.js');
const sample = JSON.parse(fs.readFileSync(path.join(root, 'test', 'fixtures-navlog-sample.json'), 'utf8'));
function traceFplTexts(d) {
    const hits = [];
    const Patched = class extends jsPDF {
        constructor(opts) {
            super(opts);
            const dText = this.text.bind(this);
            this.text = (t, x, y, o) => {
                const font = this.internal.getFont();
                const size = this.internal.getFontSize();
                const page = this.internal.getCurrentPageInfo().pageNumber;
                if (page === 1 && font.fontName === 'helvetica' && size === 7) {
                    for (const ligne of (Array.isArray(t) ? t.map(String) : String(t).split('\n'))) {
                        if (ligne) hits.push({ t: ligne, x, y, bold: font.fontStyle === 'bold', w: this.getTextWidth(ligne) });
                    }
                }
                return dText(t, x, y, o);
            };
        }
    };
    drawNavLogPdf(Patched, d);
    return hits;
}
const ZONE_TOP = 150, ZONE_BOTTOM = 173;
const INNER_RIGHT = 402.7 - 3;

describe('bande plan de vol ATS (page 1 du log de nav)', () => {
    test('FR : dépôt 60/30 min + clôture obligatoire, dans le couloir libre, sans déborder', () => {
        const hits = traceFplTexts(sample);
        const lead1 = hits.find(h => h.t === 'Plan de vol ATS : ');
        const lead2 = hits.find(h => h.t === 'Clôture obligatoire : ');
        assert.ok(lead1 && lead1.bold, 'lead-in « Plan de vol ATS : » en gras');
        assert.ok(lead2 && lead2.bold, 'lead-in « Clôture obligatoire : » en gras');
        const dep = hits.find(h => h.t.includes('60 min'));
        // R137 (AIP France ENR 1.10, FRA.4001) : 60 min pour un vol qui franchit une frontière.
        assert.ok(dep.t.includes('60 min si le vol franchit une frontière'), '60 min lié au vol transfrontalier');
        assert.ok(dep.t.includes('30 min') && dep.t.includes('VFR intérieur'), '30 min lié au VFR intérieur');
        for (const h of hits) {
            assert.ok(h.y > ZONE_TOP && h.y < ZONE_BOTTOM, `ligne « ${h.t} » à y=${h.y} hors couloir libre`);
        }
        for (const l of [lead1, lead2]) {
            const rest = hits.find(h => !h.bold && Math.abs(h.y - l.y) < 0.01 && h.x > l.x);
            assert.ok(rest, `texte courant de « ${l.t} » sur la même ligne`);
            const end = rest.x + rest.w;
            assert.ok(end <= INNER_RIGHT, `« ${l.t}${rest.t} » finit à ${Math.round(end)} pt > ${INNER_RIGHT} pt (bord utile de la bande)`);
            console.log(`bande FPL : « ${l.t}${rest.t} » → ${Math.round(end)} / ${INNER_RIGHT} pt`);
        }
        assert.notEqual(lead1.y, lead2.y, 'deux lignes distinctes');
    });

    test('EN : mêmes rappels (« ATS flight plan » / « Mandatory closure »)', () => {
        const hits = traceFplTexts({ ...sample, isFr: false });
        const lead1 = hits.find(h => h.t === 'ATS flight plan: ');
        const lead2 = hits.find(h => h.t === 'Mandatory closure: ');
        assert.ok(lead1 && lead2, 'lead-ins EN présents');
        assert.ok(hits.some(h => h.t.includes('60 min')), 'délai de dépôt 60 min présent');
        assert.ok(hits.some(h => h.t.includes('30 min') && h.t.includes('domestic')), 'délai 30 min (VFR intérieur) présent');
        assert.ok(hits.some(h => h.t.includes('arrival report')), 'compte rendu d\u2019arrivée présent');
        for (const l of [lead1, lead2]) {
            const rest = hits.find(h => !h.bold && Math.abs(h.y - l.y) < 0.01 && h.x > l.x);
            const end = rest.x + rest.w;
            assert.ok(end <= INNER_RIGHT, `« ${l.t}${rest.t} » finit à ${Math.round(end)} pt > ${INNER_RIGHT} pt`);
        }
    });

    test('SERA.4001 b) 6) : vol transfrontalier, la première ligne devient « PLAN DE VOL OBLIGATOIRE » en rouge, sans déborder', () => {
        const hits = [];
        const Patched = class extends jsPDF {
            constructor(opts) {
                super(opts);
                const dText = this.text.bind(this);
                this.text = (t, x, y, o) => {
                    if (this.internal.getCurrentPageInfo().pageNumber === 1 && y > ZONE_TOP && y < ZONE_BOTTOM) {
                        hits.push({ t: String(t).replace(/[  ]/g, ' '), x, y, couleur: this.getTextColor(), w: this.getTextWidth(String(t)) });
                    }
                    return dText(t, x, y, o);
                };
            }
        };
        const suite = 'LFQQ → EBOS, frontière France–Belgique franchie 8 min après le décollage · dépôt au moins 60 min avant le départ';
        drawNavLogPdf(Patched, { ...sample, pdv: { lead: 'PLAN DE VOL OBLIGATOIRE : ', suite } });
        const lead = hits.find(h => h.t === 'PLAN DE VOL OBLIGATOIRE : ');
        assert.ok(lead, 'mention présente');
        // Rouge RED (220, 38, 38) de navlog-pdf.js, arrondi d'une unité par jsPDF.
        assert.match(lead.couleur.toLowerCase(), /^#dc2[56]2[56]$/, 'mention en rouge');
        const rest = hits.find(h => Math.abs(h.y - lead.y) < 0.01 && h.x > lead.x);
        assert.ok(rest.t.startsWith('LFQQ → EBOS'), 'frontière franchie indiquée');
        assert.ok(rest.x + rest.w <= INNER_RIGHT, `ligne finie à ${Math.round(rest.x + rest.w)} pt > ${INNER_RIGHT} pt`);
        assert.ok(!hits.some(h => h.t === 'Plan de vol ATS : '), 'rappel générique remplacé');
        assert.ok(hits.some(h => h.t === 'Clôture obligatoire : '), 'rappel de clôture conservé');
    });
});
