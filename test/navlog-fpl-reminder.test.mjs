// Bande « Plan de vol ATS » de la page 1 du log de nav (correctif 06/10) :
// rien ne rappelait le dépôt (≤ 60 min vol contrôlé, ≥ 30 min frontalier —
// §3.3.1 des règles de l'air) ni la CLÔTURE obligatoire par compte rendu
// d'arrivée (§3.3.5). Deux lignes 7 pt SANS cadre (le couloir libre entre
// blocs et Notes ne fait que ~19 pt — un cadre y entamait le titre, juge
// visuel 06/10). Vérifié par traçage des textes 7 pt de la page 1 :
// présence FR + EN, position dans le couloir libre et tenue en largeur. `npm test`.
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

// Capture les textes 7 pt de la PAGE 1 (la bande est le seul 7 pt du log :
// corps 9 partout, en-têtes 8, METAR courier 7,5 — doc d'en-tête du module).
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

// Le couloir libre page 1 : blocs transpondeur/fréquences jusqu'à y=148,8,
// titre « Notes : » à 175,4 — la bande (152,5→170,7) doit vivre entre les deux.
const ZONE_TOP = 150, ZONE_BOTTOM = 173;
const INNER_RIGHT = 402.7 - 3;   // bord droit de la bande moins le padding

describe('bande plan de vol ATS (page 1 du log de nav)', () => {
    test('FR : dépôt 60/30 min + clôture obligatoire, dans le couloir libre, sans déborder', () => {
        const hits = traceFplTexts(sample);
        const lead1 = hits.find(h => h.t === 'Plan de vol ATS : ');
        const lead2 = hits.find(h => h.t === 'Clôture obligatoire : ');
        assert.ok(lead1 && lead1.bold, 'lead-in « Plan de vol ATS : » en gras');
        assert.ok(lead2 && lead2.bold, 'lead-in « Clôture obligatoire : » en gras');
        // FRA.4001(d) : ≥ 60 min si frontière ou vol CONTRÔLÉ, ≥ 30 min pour
        // un vol VFR INTÉRIEUR — l'inverse avait été écrit avant relecture du
        // document SERA/FR v2.3 (SERA.4001 d) 3) + FRA.4001 d)). NB : le « ≥ »
        // n'existe pas en WinAnsi/jsPDF (glyphe corrompu) — mots simples.
        const dep = hits.find(h => h.t.includes('60 min'));
        assert.ok(dep.t.includes('frontière ou vol contrôlé'), '60 min lié à frontière/vol contrôlé');
        assert.ok(dep.t.includes('30 min') && dep.t.includes('VFR intérieur'), '30 min lié au VFR intérieur');
        for (const h of hits) {
            assert.ok(h.y > ZONE_TOP && h.y < ZONE_BOTTOM, `ligne « ${h.t} » à y=${h.y} hors couloir libre`);
        }
        // Chaque ligne = lead-in gras + 1,5 pt + texte courant : bout ≤ bord utile.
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
});
