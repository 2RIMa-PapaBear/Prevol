import test from 'node:test';
import { equal, deepEqual, ok } from 'node:assert/strict';
const { creerSuiviPassages, calculerHea, encreVersAnnotation, lireHeure, ajouterMinutes, heureLocale, distNm, PDFJS_INK, pageDuLog } = await import('../js/pdf-saisie.js');

// Deux points du plan alignés nord-sud, à 20 NM l'un de l'autre.
const A = { champ: 'log.r0.hra', code: 'AAAA', lat: 47.0, lon: -2.0 };
const B = { champ: 'log.r1.hra', code: 'BBBB', lat: 47.0 + 20 / 60, lon: -2.0 };
const T0 = Date.UTC(2026, 10, 8, 10, 0);
// Trajet sud → nord, une position toutes les 30 s à 120 kt (1 NM toutes les 30 s).
function trajet(latDepart, n, lon = -2.0) {
    return Array.from({ length: n }, (_, k) => ({ lat: latDepart + k / 60, lon, t: T0 + k * 30000 }));
}

test('lireHeure / ajouterMinutes / heureLocale : formats acceptés et passage de minuit', () => {
    equal(lireHeure('10:42'), 642);
    equal(lireHeure('1042'), 642);
    equal(lireHeure('942'), 582);
    equal(lireHeure('10h42'), 642);
    equal(lireHeure('25:00'), null);
    equal(lireHeure('abc'), null);
    equal(ajouterMinutes('23:50', 25), '00:15');
    equal(ajouterMinutes('10:15', 56), '11:11');
    equal(ajouterMinutes('', 10), '');
    // Heure du fuseau de l'appareil (le test tourne en Europe/Paris puis en UTC).
    equal(heureLocale(new Date(2026, 0, 1, 7, 5).getTime()), '07:05');
    equal(heureLocale(new Date(2026, 6, 1, 23, 59).getTime()), '23:59');
});

test('suivi des passages : heure du point le plus proche, dans l’ordre du plan', () => {
    const s = creerSuiviPassages([A, B]);
    const evts = trajet(46.8, 50).flatMap(f => s.ajouter(f));
    deepEqual(evts.map(e => e.champ), ['log.r0.hra', 'log.r1.hra']);
    // A est survolé à la 12e position (46,8 + 12/60 = 47,0).
    equal(evts[0].t, T0 + 12 * 30000);
    equal(evts[1].t, T0 + 32 * 30000);
    ok(s.termine);
});

test('suivi des passages : un point jamais approché est sauté, sans heure inventée', () => {
    const s = creerSuiviPassages([A, B]);
    // Trajet décalé de 10 NM à l'est de A, puis qui rejoint B.
    const loin = trajet(46.8, 15, -2.0 + 10 / 60 / Math.cos(47 * Math.PI / 180));
    const versB = trajet(B.lat - 5 / 60, 12).map((f, k) => ({ ...f, t: T0 + (20 + k) * 30000 }));
    const evts = [...loin, ...versB].flatMap(f => s.ajouter(f));
    deepEqual(evts.map(e => e.champ), ['log.r1.hra']);
});

test('suivi des passages : reprise après rechargement à partir de l’index enregistré', () => {
    const s = creerSuiviPassages([A, B]);
    s.reprendre(1);
    const evts = trajet(46.8, 50).flatMap(f => s.ajouter(f));
    deepEqual(evts.map(e => e.champ), ['log.r1.hra']);
});

test('suivi des passages : position invalide ignorée', () => {
    const s = creerSuiviPassages([A]);
    deepEqual(s.ajouter({ lat: NaN, lon: 2, t: 0 }), []);
    deepEqual(s.ajouter(null), []);
    equal(s.index, 0);
});

const LIGNES = [
    { champHea: 'log.r0.hea', champHra: 'log.r0.hra', tavMin: 20 },
    { champHea: 'log.r1.hea', champHra: 'log.r1.hra', tavMin: 15 },
    { champHea: 'log.r2.hea', champHra: 'log.r2.hra', tavMin: 10 },
];

test('HEA calculées : décollage + temps prévus, de proche en proche', () => {
    deepEqual(calculerHea(LIGNES, { hrDep: '10:00' }), { 'log.r0.hea': '10:20', 'log.r1.hea': '10:35', 'log.r2.hea': '10:45' });
    // Sans heure de décollage, rien n'est calculé.
    deepEqual(calculerHea(LIGNES, {}), {});
});

test('HEA calculées : décollage détecté par le GPS si l’heure de départ n’est pas saisie', () => {
    deepEqual(calculerHea(LIGNES, {}, { hrDep: '09:58' }), { 'log.r0.hea': '10:18', 'log.r1.hea': '10:33', 'log.r2.hea': '10:43' });
    // L'heure saisie prime sur la détection.
    equal(calculerHea(LIGNES, { hrDep: '10:00' }, { hrDep: '09:58' })['log.r0.hea'], '10:20');
});

test('HEA calculées : recalées sur chaque HRA remplie', () => {
    deepEqual(calculerHea(LIGNES, { hrDep: '10:00', 'log.r0.hra': '10:23' }),
        { 'log.r0.hea': '10:20', 'log.r1.hea': '10:38', 'log.r2.hea': '10:48' });
    deepEqual(calculerHea(LIGNES, { hrDep: '10:00', 'log.r0.hra': '10:23', 'log.r1.hra': '10:41' }),
        { 'log.r0.hea': '10:20', 'log.r1.hea': '10:38', 'log.r2.hea': '10:51' });
    // Une HRA proposée par le GPS mais non validée ne recale rien.
    equal(calculerHea(LIGNES, { hrDep: '10:00' }, { 'log.r0.hra': '10:23' })['log.r1.hea'], '10:35');
});

test('HEA calculées : une HEA tapée à la main prime et sert de base à la suite', () => {
    const r = calculerHea(LIGNES, { hrDep: '10:00', 'log.r0.hea': '10:25' });
    equal(r['log.r0.hea'], undefined);
    equal(r['log.r1.hea'], '10:40');
});

test('tracé au stylet → annotation Ink de pdf.js : points, segments et cadre englobant', () => {
    const a = encreVersAnnotation([[10, 20, 30, 40], [50, 60]], 2, { epaisseur: 2 });
    equal(a.annotationType, PDFJS_INK);
    equal(a.pageIndex, 2);
    // Le point isolé devient un trait minuscule (50, 60) → (50,01, 60,01) ; marge = épaisseur.
    [8, 18, 52.01, 62.01].forEach((v, i) => ok(Math.abs(a.rect[i] - v) < 1e-9, `rect[${i}]`));
    equal(a.paths.points.length, 2);
    // Segment droit : 4 NaN puis x, y par point.
    const l0 = a.paths.lines[0];
    equal(l0.length, 12);
    ok(Number.isNaN(l0[0]) && l0[4] === 10 && l0[5] === 20 && l0[10] === 30 && l0[11] === 40);
    equal(encreVersAnnotation([], 0), null);
});

test('distNm : 1° de latitude ≈ 60 NM', () => {
    ok(Math.abs(distNm({ lat: 46, lon: 0 }, { lat: 47, lon: 0 }) - 60) < 0.1);
});

test('pageDuLog : première page qui porte des champs à remplir, page 1 à défaut', async () => {
    const pdf = (pages) => ({
        numPages: pages.length,
        getPage: async (n) => ({ getAnnotations: async () => { if (!pages[n - 1]) throw new Error('illisible'); return pages[n - 1]; } }),
    });
    const champ = { fieldType: 'Tx', fieldName: 'pilote' };
    equal(await pageDuLog(pdf([[], [champ], [champ]])), 2);
    equal(await pageDuLog(pdf([[champ], []])), 1);
    equal(await pageDuLog(pdf([null, [{ subtype: 'Link' }], [champ]])), 3);
    equal(await pageDuLog(pdf([[], []])), 1);
});
