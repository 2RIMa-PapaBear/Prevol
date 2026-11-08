import test from 'node:test';
import { equal, deepEqual, ok } from 'node:assert/strict';
const { creerSuiviPassages, proposerHea, encreVersAnnotation, lireHeure, ajouterMinutes, heureUtc, distNm, PDFJS_INK } = await import('../js/pdf-saisie.js');

// Deux points du plan alignés nord-sud, à 20 NM l'un de l'autre.
const A = { champ: 'log.r0.hra', code: 'AAAA', lat: 47.0, lon: -2.0 };
const B = { champ: 'log.r1.hra', code: 'BBBB', lat: 47.0 + 20 / 60, lon: -2.0 };
const T0 = Date.UTC(2026, 10, 8, 10, 0);
// Trajet sud → nord, une position toutes les 30 s à 120 kt (1 NM toutes les 30 s).
function trajet(latDepart, n, lon = -2.0) {
    return Array.from({ length: n }, (_, k) => ({ lat: latDepart + k / 60, lon, t: T0 + k * 30000 }));
}

test('lireHeure / ajouterMinutes / heureUtc : formats acceptés et passage de minuit', () => {
    equal(lireHeure('10:42'), 642);
    equal(lireHeure('1042'), 642);
    equal(lireHeure('942'), 582);
    equal(lireHeure('10h42'), 642);
    equal(lireHeure('25:00'), null);
    equal(lireHeure('abc'), null);
    equal(ajouterMinutes('23:50', 25), '00:15');
    equal(ajouterMinutes('10:15', 56), '11:11');
    equal(ajouterMinutes('', 10), '');
    equal(heureUtc(Date.UTC(2026, 0, 1, 7, 5)), '07:05');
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

test('HEA proposées : heure réelle précédente + temps de branche, chaîne coupée sans heure réelle', () => {
    const lignes = [
        { champHea: 'log.r0.hea', champHra: 'log.r0.hra', tavMin: 20 },
        { champHea: 'log.r1.hea', champHra: 'log.r1.hra', tavMin: 15 },
        { champHea: 'log.r2.hea', champHra: 'log.r2.hra', tavMin: 10 },
    ];
    deepEqual(proposerHea(lignes, { hrDep: '10:00' }), { 'log.r0.hea': '10:20' });
    deepEqual(proposerHea(lignes, { hrDep: '10:00', 'log.r0.hra': '10:23' }), { 'log.r0.hea': '10:20', 'log.r1.hea': '10:38' });
    deepEqual(proposerHea(lignes, {}), {});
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
