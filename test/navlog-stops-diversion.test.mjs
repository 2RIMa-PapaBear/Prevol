import test from 'node:test';
import { ok, equal } from 'node:assert/strict';
globalThis.self = globalThis;
globalThis.window = globalThis;
const jspdfMod = await import('../vendor/jspdf.umd.min.js');
const jsPDF = jspdfMod.default?.jsPDF || globalThis.jspdf?.jsPDF;
const { drawNavLogPdf, legPdfLabel } = await import('../js/navlog-pdf.js');

const store = [];
function RecordingCtor(opts) {
    const doc = new jsPDF(opts);
    const origText = doc.text.bind(doc);
    doc.text = (text, x, y, opt) => { store.push({ s: String(text), page: doc.getCurrentPageInfo().pageNumber }); return origText(text, x, y, opt); };
    return doc;
}
const LDG = (icao) => ({
    icao, da: 200, rollM: 185, fiftyM: 527, runwayLengthM: 1550, marginM: 1023, level: 'ok', message: '',
    headwindKt: 13, crosswindKt: 4, crosswindSide: 'D', rwy: '28', forecast: true, refLabel: '200/420',
});
const D = {
    isFr: true,
    rows: [
        { from: 'LFRV', to: 'LFRI', pose: true, distRemain: 111, dist: 82, zSecu: 1500, zRet: 2500, rm: '138', cm: '140', tsv: 41, tav: 41 },
        { from: 'LFRI', to: 'LFRS', distRemain: 29, dist: 29, zSecu: 1500, zRet: 2500, rm: '331', cm: '333', tsv: 19, tav: 19 },
        { from: 'LFRS', to: 'LFRE', diversion: true, distRemain: 31, dist: 31, zSecu: '', zRet: '', rm: '285', cm: '287', tsv: 19, tav: 27 },
    ],
    calc: {
        isFr: true, isMultiLeg: true, distanceNm: 111, timeLabel: '1h00', fuel: { tripL: 25.3 },
        legs: [
            { from: 'LFRV', to: 'LFRI', pose: true, dist: 82, hdg: 140, eteLabel: '41 min', fuelL: 17.3, freq: '' },
            { from: 'LFRI', to: 'LFRS', dist: 29, hdg: 333, eteLabel: '19 min', fuelL: 8, freq: '' },
            { from: 'LFRS', to: 'LFRE', diversion: true, dist: 31, hdg: 287, eteLabel: '27 min', fuelL: 11.2, freq: '' },
        ],
    },
    perf: {
        isFr: true, fromIcao: 'LFRV', toIcao: 'LFRS', runway: '26', takeoff: null, profile: null, alternates: null,
        landing: LDG('LFRS'),
        stopLandings: [{ icao: 'LFRI', landing: LDG('LFRI') }, { icao: 'LFZZ', landing: null }],
    },
};

test('legPdfLabel : étape posée et dégagement balisés', () => {
    equal(legPdfLabel({ from: 'LFRV', to: 'LFRI', pose: true }), 'LFRV-LFRI (posé)');
    equal(legPdfLabel({ from: 'LFRS', to: 'LFRE', diversion: true }), 'LFRS-LFRE (dég.)');
    equal(legPdfLabel({ from: 'LFRI', to: 'LFRS' }), 'LFRI-LFRS');
    equal(legPdfLabel({ from: 'LFRV', to: 'LFRM', pose: true, touch: true }), 'LFRV-LFRM (T&G)');
    equal(legPdfLabel({ from: 'LFRS', to: 'LFRE', diversion: true }, false), 'LFRS-LFRE (alt.)');
});

test('PDF log de nav : étapes posées, ligne de dégagement et atterrissages aux étapes', () => {
    store.length = 0;
    const doc = drawNavLogPdf(RecordingCtor, D);
    const page = (n) => store.filter(t => t.page === n).map(t => t.s).join(' | ');
    ok(page(1).includes('LFRV-LFRI (posé)'), 'log : étape posée balisée');
    ok(page(1).includes('LFRS-LFRE (dég.)'), 'log : ligne de dégagement');
    ok(/LFRV-LFRI \(posé\)/.test(page(2)) && /LFRS-LFRE \(dég\.\)/.test(page(2)), 'détail des waypoints : posé + dégagement');
    ok(/Détail des waypoints \(2\)/i.test(page(2)), 'le dégagement ne compte pas comme tronçon');
    ok(/ATTERRISSAGE — LFRS/i.test(page(3)), 'page perf : atterrissage destination');
    equal(doc.getNumberOfPages(), 4, 'une page « Atterrissages aux étapes » ajoutée');
    ok(/Atterrissages aux étapes/i.test(page(4)), 'bandeau de la page étapes');
    ok(/ATTERRISSAGE ÉTAPE — LFRI · RWY 28/i.test(page(4)), 'atterrissage calculé à l’étape');
    ok(/Aucun METAR pour LFZZ/.test(page(4)), 'étape sans METAR signalée');
});

test('PDF sans étape : pas de page supplémentaire', () => {
    const d = { ...D, perf: { ...D.perf, stopLandings: [] } };
    equal(drawNavLogPdf(jsPDF, d).getNumberOfPages(), 3);
});
