import test from 'node:test';
import { ok, equal } from 'node:assert/strict';
globalThis.self = globalThis;
globalThis.window = globalThis;
const jspdfMod = await import('../vendor/jspdf.umd.min.js');
const jsPDF = jspdfMod.default?.jsPDF || globalThis.jspdf?.jsPDF;
const { drawNavLogPdf } = await import('../js/navlog-pdf.js');

const mk = (n) => {
    const legs = [], rows = [];
    for (let i = 0; i < n; i++) {
        legs.push({ from: `LFA${i}`, to: `LFB${i}`, dist: 10 + i, hdg: 90 + i, eteLabel: '0:12', fuelL: 2 + i, freq: '123.500' });
        rows.push({
            from: `LFA${i}`, to: `LFB${i}`, distRemain: 100, dist: 10 + i,
            zSecu: 1200, zRet: 3500, rm: '090', cm: '095', tsv: 12, tav: 13,
        });
    }
    return {
        isFr: true, fromIcao: 'LFRV', toIcao: 'LFRC', rows,
        calc: { isFr: true, isMultiLeg: true, legs, distanceNm: 160, timeLabel: '2:00', fuel: { tripL: 25 } },
    };
};
const store = [];
function RecordingCtor(opts) {
    const doc = new jsPDF(opts);
    const origText = doc.text.bind(doc);
    doc.text = (text, x, y, opt) => { store.push({ s: String(text), y, page: doc.getCurrentPageInfo().pageNumber }); return origText(text, x, y, opt); };
    return doc;
}
equal(drawNavLogPdf(jsPDF, mk(7)).getNumberOfPages(), 2, '7 tronçons = 2 pages');
equal(drawNavLogPdf(jsPDF, mk(10)).getNumberOfPages(), 3, '10 tronçons = 3 pages (le détail tient sur la page Calcul)');
store.length = 0;
drawNavLogPdf(RecordingCtor, mk(14));
const byPage = (n) => store.filter(t => t.page === n).map(t => t.s).join(' | ');
equal(store.map(t => t.page).pop(), 3, '14 tronçons = 3 pages');
ok(/VFR FLIGHT LOG \(SUITE\)/i.test(byPage(2)), 'page 2 : bandeau « VFR Flight Log (suite) »');
ok(byPage(2).includes('LFA13-LFB13'), 'page 2 : les 5 tronçons au-delà de 9 présents');
ok(/Check Croisière/.test(byPage(2)) && /Check Point Tournant/.test(byPage(2)) && /Check Vent Arrière/.test(byPage(2)), 'page 2 : les 3 cadres Check conservés');
ok(/LFA13 ?- ?LFB13/.test(byPage(3)), 'page 3 : le détail des 14 tronçons tient ENTIER sur la page Calcul');
ok(/TOTAL/.test(byPage(3)), 'page 3 : ligne TOTAL (pas de renvoi)');
ok(!/page suivante/.test(byPage(3)), 'page 3 : pas de mention « page suivante » (tout tient)');
store.length = 0;
drawNavLogPdf(RecordingCtor, mk(20));
const calcTxt = byPage(3);
ok(/page suivante/.test(calcTxt), 'page 3 (20 tronçons) : Calcul rempli puis mention suite');
const onCalc = calcTxt.match(/LFA\d+ ?- ?LFB/g) || [];
ok(onCalc.length >= 12, `page 3 : au moins 12 tronçons affichés avant coupure (${onCalc.length})`);
ok(/DÉTAIL DES WAYPOINTS \(SUITE\)/i.test(byPage(4)), 'page 4 : suite du détail');
ok(/LFA19 ?- ?LFB19/.test(byPage(4)), 'page 4 : dernier tronçon présent');
ok(/TOTAL/.test(byPage(4)), 'page 4 : ligne TOTAL');
const lastRow = store.filter(t => t.page === 3 && /^LFA\d+ ?- ?LFB/.test(t.s)).pop();
ok(lastRow && lastRow.y <= 555, `dernière ligne du tableau Calcul à y=${lastRow?.y} ≤ 555 (au-dessus de la note)`);
const TRONCON = /^LFA(\d+)-LFB\1$/;
const detail = (calc) => {
    const d = mk(12);
    store.length = 0;
    drawNavLogPdf(RecordingCtor, { ...d, calc: { ...d.calc, ...calc } });
    return [3, 4].map(n => store.filter(t => t.page === n && TRONCON.test(t.s)));
};
const MARGE = { maxFt: 4000, minClearanceFt: 300, level: 'danger', rayonKm: 8, belowTerrain: false };
const [jourP3, jourP4] = detail({ clearance: { ...MARGE, rayonKm: null } });
equal(jourP3.length, 12, 'de jour, avec un bandeau : les 12 tronçons sur la page Calcul');
equal(jourP4.length, 0, 'de jour : pas de suite');
const [nuitP3, nuitP4] = detail({
    isNight: true, clearance: MARGE, volsMilitaires: 'Vols militaires à basse altitude : croisière prévue sous 1500 ft ASFC (branches 1, 2), hauteur mini env. 1300 ft, un jour ouvré entre LS-30 et CS+30.',
    nuit: [
        { niveau: 'danger', texte: 'Sous la hauteur minimale de nuit : 2 000 ft exigés au-dessus du point le plus haut à 8 km, zone montagneuse (FRA.5005 c) 5)). Augmentez l\'altitude.' },
        { niveau: 'caution', texte: 'Obstacles non connus hors de France : hauteur de nuit vérifiée sur le relief seul' },
        ...Array.from({ length: 8 }, (_, i) => ({ niveau: 'info', texte: `En descente, restez à 5 ${i}00 ft ou plus jusqu'à 12 km de LFB${i}.` })),
    ],
});
ok(nuitP3.length >= 1 && nuitP3.length < 10, `de nuit, page chargée : ${nuitP3.length} tronçons sur la page Calcul`);
ok(nuitP3.at(-1).y <= 555, `de nuit, page chargée : dernier tronçon à y=${nuitP3.at(-1).y}, au-dessus de la note`);
equal([...nuitP3, ...nuitP4].map(t => t.s).join(' '), jourP3.map(t => t.s).join(' '), 'de nuit, page chargée : les tronçons restants sont tous sur la page de suite');
const verifierRenvois = (cas, attendus) => {
    const renvois = store.filter(t => /page suivante/.test(t.s));
    equal(renvois.length, attendus, `${cas} : ${attendus} mention(s) « page suivante »`);
    for (const { page, y } of renvois) {
        const dernier = store.filter(t => t.page === page && TRONCON.test(t.s)).at(-1).y;
        ok(y > dernier + 9 && y <= 555, `${cas}, page ${page} : mention à y=${y}, une ligne sous le dernier tronçon (${dernier}) et au-dessus de la note`);
    }
};
verifierRenvois('de nuit, page chargée', 1);
for (const [n, attendus] of [[20, 1], [80, 2]]) {
    store.length = 0;
    drawNavLogPdf(RecordingCtor, mk(n));
    verifierRenvois(`de jour, ${n} tronçons`, attendus);
}
equal(drawNavLogPdf(jsPDF, mk(28)).getNumberOfPages(), 5, '28 tronçons = 5 pages');
equal(drawNavLogPdf(jsPDF, mk(80)).getNumberOfPages(), 8, '80 tronçons = 8 pages');
