import test from 'node:test';
import { ok, equal, match, doesNotMatch } from 'node:assert/strict';
globalThis.self = globalThis;
globalThis.window = globalThis;
const jspdfMod = await import('../vendor/jspdf.umd.min.js');
const jsPDF = jspdfMod.default?.jsPDF || globalThis.jspdf?.jsPDF;
const { drawNavLogPdf, drawFileCover, drawVacPages } = await import('../js/navlog-pdf.js');

// Document qui note chaque texte écrit, avec sa largeur dans la police du moment.
function enregistreur(doc) {
    const textes = [];
    const orig = doc.text.bind(doc);
    doc.text = (t, x, y, opt = {}) => {
        for (const s of (Array.isArray(t) ? t : [t])) {
            textes.push({ s: String(s), x, y, align: opt.align, w: doc.getTextWidth(String(s)), page: doc.getCurrentPageInfo().pageNumber });
        }
        return orig(t, x, y, opt);
    };
    return textes;
}
const bornes = (e) => e.align === 'center' ? [e.x - e.w / 2, e.x + e.w / 2] : e.align === 'right' ? [e.x - e.w, e.x] : [e.x, e.x + e.w];
const LONGUE = ['LFRN', 'LFRD', 'LFRZ', 'LFRS', 'LFFI', 'LFBH', 'LFBD', 'LFDH', 'LFCW', 'LFCI', 'LFMK', 'LFTW', 'LFMT', 'LFNH'];

const couverture = (isFr) => ({
    isFr, generatedLabel: 'x', aircraftLabel: 'F-ABCD', rows: [],
    routeLabel: LONGUE.join(' → ') + ' (dégagement LFRI)',
    vac: [{ icao: 'LFRN', ts: Date.UTC(2026, 11, 5, 14, 30), jointe: true }], vacAirac: '2026-11-27',
});

test('couverture du dossier en anglais : « VAC charts », pas « Cartes VAC »', () => {
    const doc = new jsPDF({ unit: 'pt', format: [419.53, 595.32] });
    const t = enregistreur(doc);
    drawFileCover(doc, couverture(false));
    ok(t.some(e => e.s === 'VAC charts'), t.map(e => e.s).join(' | '));
    ok(!t.some(e => e.s === 'Cartes VAC'));
});

test('pages VAC en anglais : pied de page en anglais', () => {
    const doc = new jsPDF({ unit: 'pt', format: [419.53, 595.32] });
    const t = enregistreur(doc);
    drawVacPages(doc, [{ label: 'LFRN', airac: '2026-11-27', pages: [{ data: 'x', w: 100, h: 140 }] }], false);
    const pied = t.find(e => /SIA/.test(e.s));
    ok(pied);
    doesNotMatch(pied.s, /carte|Document d/);
});

test('heure de consultation VAC : JJ/MM HH:MMZ, quelle que soit la langue du navigateur', () => {
    const doc = new jsPDF({ unit: 'pt', format: [419.53, 595.32] });
    const t = enregistreur(doc);
    const avant = Date.prototype.toLocaleString;
    Date.prototype.toLocaleString = function (_l, o) { return avant.call(this, 'en-US', o); };
    try { drawFileCover(doc, couverture(true)); } finally { Date.prototype.toLocaleString = avant; }
    const ligne = t.find(e => /consultée le/.test(e.s));
    match(ligne.s, /consultée le 05\/12 14:30Z/);
});

test('couverture : un long titre de route reste dans les marges de la page', () => {
    const doc = new jsPDF({ unit: 'pt', format: [419.53, 595.32] });
    const t = enregistreur(doc);
    drawFileCover(doc, couverture(true));
    const titre = t.filter(e => /LFRN/.test(e.s) && /LFRD/.test(e.s));
    ok(titre.length);
    for (const e of titre) {
        const [g, d] = bornes(e);
        ok(g >= 28 - 0.5 && d <= 419.53 - 28 + 0.5, `« ${e.s} » de ${g.toFixed(0)} à ${d.toFixed(0)}`);
    }
});

const log = () => {
    const legs = [], rows = [];
    for (let i = 0; i < LONGUE.length - 1; i++) {
        legs.push({ from: LONGUE[i], to: LONGUE[i + 1], dist: 10, hdg: 90, eteLabel: '0:06', fuelL: 2, freq: '123.500' });
        rows.push({ from: LONGUE[i], to: LONGUE[i + 1], distRemain: 100, dist: 10, zSecu: 1200, zRet: 3500, rm: '090', cm: '095', tsv: 6, tav: 6 });
    }
    return {
        isFr: true, fromIcao: LONGUE[0], toIcao: LONGUE.at(-1), rows,
        calc: {
            isFr: true, isMultiLeg: true, legs, distanceNm: 130, timeLabel: '1:18', fuel: { tripL: 26 },
            fromIcao: LONGUE[0], toIcao: LONGUE.at(-1), routeTitle: LONGUE.join(' - '), waypoints: LONGUE.slice(1, -1).join(' · '),
        },
    };
};
function logEnregistre() {
    let textes;
    function Ctor(opts) { const doc = new jsPDF(opts); textes = enregistreur(doc); return doc; }
    drawNavLogPdf(Ctor, log());
    return textes;
}

test('log de nav : le titre de route reste dans le cadre (16 à 403 pt)', () => {
    const titre = logEnregistre().filter(e => / - LF[A-Z]{2} - /.test(e.s));
    ok(titre.length);
    for (const e of titre) {
        const [g, d] = bornes(e);
        ok(g >= 15 && d <= 403.6, `« ${e.s} » de ${g.toFixed(0)} à ${d.toFixed(0)}`);
    }
});

test('log de nav : tous les waypoints figurent en tête, aucun n\'est coupé par « … »', () => {
    const t = logEnregistre();
    const cases = t.filter(e => e.s.includes(' · ') && /LFRD/.test(e.s) || /^(LF[A-Z]{2})( · LF[A-Z]{2})*$/.test(e.s.trim()));
    const texte = cases.map(e => e.s).join(' · ');
    for (const code of LONGUE.slice(1, -1)) ok(texte.includes(code), `${code} absent de « ${texte} »`);
    ok(!cases.some(e => e.s.includes('…')));
});
