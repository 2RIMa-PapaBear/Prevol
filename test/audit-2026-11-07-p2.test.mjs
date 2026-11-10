import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const { computeFileTiles, tileReason } = await import('../js/flight-file.js');
const { tileLevel, prepSummary } = await import('../js/briefing-nav.js');
const { sanitizeRouteSnapshot, buildRouteSnapshot, loadRouteSnapshot, saveRouteSnapshot } = await import('../js/route-persist.js');
const { etiquettesAMasquer } = await import('../js/map-declutter.js');
const { decoupeWintem, plusLongueBande } = await import('../js/sigwx-dossier.js');
const { sigwxPageSpecs, fiftyCell } = await import('../js/navlog-pdf.js');
const { meanGroundSpeedKt } = await import('../js/flight-planner.js');
const { landingProfileLayout, takeoffProfileLayout } = await import('../js/takeoff-profile.js');

const BASE = {
    mode: 'nav', metarAgeMin: 30, tafState: 'loaded', arrWeather: true,
    notamCount: 5, notamTotal: 8, notamAgeMin: 10, vac: [],
    fuelRequired: 49.9, fuelOnBoard: 80, diversion: true,
    takeoffLevel: 'ok', landingLevel: 'ok', wbLevel: 'ok',
};
const tuile = (key, status, reason = '', titre = key) => ({
    dataset: { goto: key, status, reason },
    querySelector: () => ({ textContent: titre }),
});

describe('P2-1 · une seule source pour l’état de la préparation (audit 07/11, E-07)', () => {
    test('Audit 07/11, E-07 : le niveau d’une étape se lit sur data-status, pas sur la couleur affichée', () => {
        assert.equal(tileLevel(tuile('wb', 'ok')), 'ok');
        assert.equal(tileLevel(tuile('wb', 'danger')), 'bad');
        assert.equal(tileLevel(tuile('wb', 'warn')), 'warn');
    });
    test('Audit 07/11, E-07 : le rappel du verdict et le rail comptent les mêmes étapes', () => {
        const p = prepSummary([tuile('weather', 'ok'), tuile('fuel', 'warn', 'plan de navigation non calculé', 'Carburant'), tuile('wb', 'ok', '', 'Centrage')]);
        assert.equal(p.faits, 2);
        assert.equal(p.total, 3);
        assert.deepEqual(p.restes.map(r => r.titre), ['Carburant']);
        assert.equal(p.restes[0].raison, 'plan de navigation non calculé');
    });
    test('Audit 07/11, E-07 : 80 L pour 49,9 L requis → Carburant vert, aucune raison affichée', () => {
        const t = computeFileTiles(BASE);
        assert.equal(t.fuel.status, 'ok');
        assert.equal(tileReason('fuel', t, BASE, true), '');
    });
    test('Audit 07/11, E-07 : Carburant à vérifier → la vraie raison est donnée', () => {
        const inp = { ...BASE, fuelRequired: null };
        assert.equal(tileReason('fuel', computeFileTiles(inp), inp, true), 'plan de navigation non calculé');
        const court = { ...BASE, fuelOnBoard: 30 };
        assert.equal(tileReason('fuel', computeFileTiles(court), court, true), 'embarqué 30 L, requis 49.9 L');
        const local = { ...BASE, mode: 'local', fuelRequired: null };
        assert.equal(tileReason('fuel', computeFileTiles(local), local, true), 'durée du vol non renseignée');
    });
    test('Audit 07/11, E-07 : raisons des autres rubriques', () => {
        const inp = { ...BASE, notamCount: 0, wbLevel: null, takeoffLevel: null, vac: [{ icao: 'LFRV', hasVac: true, consulted: false }] };
        const t = computeFileTiles(inp);
        assert.equal(tileReason('notam', t, inp, true), 'dossier NOTAM non chargé');
        assert.equal(tileReason('wb', t, inp, true), 'non configuré');
        assert.equal(tileReason('perf', t, inp, true), 'décollage non calculé');
        assert.equal(tileReason('vac', t, inp, true), 'à consulter : LFRV');
    });
});

describe('P2-2 · persistance de la route (audit 07/11, E-03)', () => {
    test('Audit 07/11, E-03 : mode nav, départ, destination, points et escales posées / T&G survivent au rechargement', () => {
        const mem = new Map();
        const st = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
        const snap = buildRouteSnapshot(
            { dep: 'LFRV', dest: 'LFRV', wps: ['LFOO', { name: 'PT1', lat: 47.5, lon: -2.5 }], cruiseAltFt: 2500, tasKt: 100, burnLph: 18, night: false },
            { mode: 'nav', poses: ['LFOO'], touches: [] });
        saveRouteSnapshot(snap, st);
        const lu = loadRouteSnapshot(st);
        assert.equal(lu.mode, 'nav');
        assert.equal(lu.dep, 'LFRV');
        assert.equal(lu.dest, 'LFRV');
        assert.deepEqual(lu.wps, ['LFOO', { name: 'PT1', lat: 47.5, lon: -2.5 }]);
        assert.deepEqual(lu.poses, ['LFOO']);
    });
    test('Audit 07/11, E-03 : un enregistrement corrompu ou illisible est ignoré', () => {
        assert.equal(sanitizeRouteSnapshot(null), null);
        assert.equal(sanitizeRouteSnapshot({ mode: 'nav', dep: '<x>' }), null);
        const st = { getItem: () => '{pas du json', setItem() {} };
        assert.equal(loadRouteSnapshot(st), null);
        const st2 = { getItem: () => { throw new Error('bloqué'); }, setItem() { throw new Error('bloqué'); } };
        assert.equal(loadRouteSnapshot(st2), null);
        assert.doesNotThrow(() => saveRouteSnapshot({ mode: 'local', dep: 'LFRV' }, st2));
    });
    test('Audit 07/11, E-03 : sans destination, ni points ni escales', () => {
        const s = sanitizeRouteSnapshot({ mode: 'nav', dep: 'lfrv', dest: '', wps: ['LFOO'], poses: ['LFOO'] });
        assert.equal(s.dep, 'LFRV');
        assert.equal(s.dest, null);
        assert.deepEqual(s.wps, []);
        assert.deepEqual(s.poses, []);
    });
});

describe('P2-7 · dossier PDF (audit 07/11, A-07, A-08, C-18, C-19)', () => {
    test('Audit 07/11, A-07 : l’atterrissage utilise le même axe que le décollage, 0 → longueur de piste', () => {
        const r = { runwayLength: 3264, fiftyFt: 1640, rollFt: 700, level: 'ok' };
        const l = landingProfileLayout(r, 400);
        const t = takeoffProfileLayout({ runwayLength: 3264, fiftyFt: 1300, groundRoll: 700, level: 'ok' }, 400);
        assert.equal(Math.round(l.pxPerFt * 1e6), Math.round(t.pxPerFt * 1e6));
        assert.equal(l.rwyEndInFrame, true);
    });
    test('Audit 07/11, C-19 : décollage et atterrissage affichent le 50 ft corrigé et majoré, libellé « +15 % »', () => {
        const [lab, val] = fiftyCell(true, 392, 451, 15);
        assert.match(lab, /corr. \/ \+15 %/);
        assert.equal(val, '392 / 451 m');
    });
    test('Audit 07/11, C-18 : la vitesse sol est celle du temps de vol (moyenne pondérée des tronçons)', () => {
        assert.equal(meanGroundSpeedKt([{ distanceNm: 50, groundSpeed: 100 }]), 100);
        assert.equal(meanGroundSpeedKt([{ distanceNm: 50, groundSpeed: 100 }, { distanceNm: 50, groundSpeed: 50 }]), 67);
        assert.equal(meanGroundSpeedKt([{ distanceNm: 50, groundSpeed: null }]), null);
    });
    test('Audit 07/11, A-08 : WinTEM découpée en trois niveaux, une page par niveau', () => {
        const W = 100, H = 180;
        const plein = (x, y) => (y >= 5 && y < 95) || (y >= 120 && y < 170 && (x < 48 || x >= 52));
        const z = decoupeWintem(W, H, plein);
        assert.equal(z.length, 3);
        assert.deepEqual(z[0], { x: 0, y: 5, w: 100, h: 90 });
        assert.equal(z[1].x, 0);
        assert.equal(z[2].x, 52);
        const pages = sigwxPageSpecs([{ kind: 'wintem', title: 'WINTEM', img: 'x', w: 100, h: 180, panneaux: [{ data: 'a' }, { data: 'b' }, { data: 'c' }] }, { kind: 'temsi', title: 'TEMSI', img: 't', w: 2, h: 1 }]);
        assert.deepEqual(pages.map(p => p.title), ['WINTEM (1/3)', 'WINTEM (2/3)', 'WINTEM (3/3)', 'TEMSI']);
        assert.equal(pages[0].images.length, 1);
    });
    test('Audit 07/11, A-08 : image sans bande blanche → pas de découpe', () => {
        assert.equal(decoupeWintem(10, 10, () => true), null);
        assert.deepEqual(plusLongueBande([false, true, true, false, true]), [1, 3]);
    });
});

describe('P2-9 · collisions d’étiquettes (audit 07/11, A-06)', () => {
    test('Audit 07/11, A-06 : priorité zone > terrain > radio', () => {
        const items = [
            { id: 'radio', prio: 2, rect: { x: 10, y: 10, l: 60, h: 14 } },
            { id: 'terrain', prio: 1, rect: { x: 20, y: 12, l: 40, h: 20 } },
            { id: 'zone', prio: 0, rect: { x: 50, y: 25, l: 80, h: 20 } },
            { id: 'zone2', prio: 0, rect: { x: 55, y: 26, l: 80, h: 20 } },
            { id: 'loin', prio: 2, rect: { x: 300, y: 300, l: 60, h: 14 } },
        ];
        const m = etiquettesAMasquer(items);
        assert.ok(m.has('terrain'));
        assert.ok(m.has('radio'));
        assert.ok(!m.has('zone') && !m.has('zone2'), 'les zones ne sont jamais masquées');
        assert.ok(!m.has('loin'));
    });
});
