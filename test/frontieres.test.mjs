import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFrontieres, analyseFrontieres, passagesFrontieres, paysTerrain, limiteDepotMs, DELAI_DEPOT_FRONTIERE_MIN } from '../js/frontieres.js';
import { construirePlanDeVol, coordOaci, niveauOaci, indicatif, typeOaciProbable, autonomieMin } from '../js/plan-de-vol-oaci.js';
import { extraireFrontieres, simplifier } from '../scripts/fetch-frontieres.mjs';

const data = await loadFrontieres();

// Nav minimale au format de computeMultiLegFlightPlan.
function nav(points, { temps = null, poses = null, touches = null, alt = 2500, tas = 105, degagement = null } = {}) {
    const n = points.length - 1;
    return {
        waypoints: points.map(([icao, lat, lon]) => ({ icao, lat, lon })),
        legs: Array.from({ length: n }, (_, i) => ({ legTimeMin: temps?.[i] ?? 10, cruiseAltFt: alt, escale: { min: 0 } })),
        legPoses: poses || Array.from({ length: n }, (_, i) => i === n - 1),
        legTouches: touches || Array(n).fill(false),
        tasKt: tas, cruiseAltFt: alt, transitionAlt: { taFt: 5000 },
        fuel: { diversion: degagement ? { icao: degagement } : null },
    };
}
const LFQQ = ['LFQQ', 50.5617, 3.0894], EBOS = ['EBOS', 51.1989, 2.8622], LFAC = ['LFAC', 50.962, 1.955];
const LFPN = ['LFPN', 48.7519, 2.1061], LFLA = ['LFLA', 47.8503, 3.4969], EGKA = ['EGKA', 50.8356, -0.2972];
const LFSB = ['LFSB', 47.59, 7.5292], LFGA = ['LFGA', 48.1098, 7.3591];

test('Données : toutes les frontières terrestres de la France métropolitaine, issues du SIA', () => {
    const noms = data.items.map(i => i.n);
    for (const n of ['BELGIUM_FRANCE', 'FRANCE_LUXEMBOURG', 'FRANCE_GERMANY', 'FRANCE_SWITZERLAND', 'FRANCE_ITALY',
        'FRANCE_SPAIN_EAST', 'FRANCE_SPAIN_WEST', 'ANDORRA_FRANCE']) assert.ok(noms.includes(n), n);
    assert.match(data.airac, /^\d{4}-\d{2}-\d{2}$/);
    for (const i of data.items) assert.equal(i.pays.length, 2);
});

test('Extraction AIXM : seules les frontières d\'État connues sont gardées, coordonnées DMS converties', () => {
    const gbv = (la, lo) => `<Gbv><codeType>GRC</codeType><geoLat>${la}</geoLat><geoLong>${lo}</geoLong></Gbv>`;
    const xml = `<AIXM-Snapshot effective="2026-11-26T00:00:00">
        <Gbr><GbrUid><txtName>BELGIUM_FRANCE</txtName></GbrUid><codeType>ST</codeType>${gbv('503000.00N', '0030000.00E')}${gbv('510000.00N', '0023000.00W')}</Gbr>
        <Gbr><GbrUid><txtName>CL:FRANCE:CORSE</txtName></GbrUid>${gbv('420000.00N', '0090000.00E')}${gbv('430000.00N', '0090000.00E')}</Gbr>
    </AIXM-Snapshot>`;
    const r = extraireFrontieres(xml);
    assert.equal(r.airac, '2026-11-26');
    assert.deepEqual(r.items.map(i => i.n), ['BELGIUM_FRANCE']);
    assert.deepEqual(r.items[0].c, [[50.5, 3], [51, -2.5]]);
    // Un point à 5 m de la ligne disparaît, un point à 200 m reste.
    assert.equal(simplifier([[50, 3], [50.5, 3.00007], [51, 3]], 30).length, 2);
    assert.equal(simplifier([[50, 3], [50.5, 3.003], [51, 3]], 30).length, 3);
});

test('SERA.4001 b) 6) : Lille → Ostende franchit la frontière franco-belge, plan de vol obligatoire', () => {
    const a = analyseFrontieres(nav([LFQQ, ['WP1', 50.9, 2.9], EBOS], { temps: [12, 11] }), data);
    assert.equal(a.obligatoire, true);
    const tr = a.troncons[0];
    assert.equal(tr.passages.length, 1);
    assert.equal(tr.passages[0].n, 'BELGIUM_FRANCE');
    assert.equal(tr.passages[0].vers, 'BE');
    assert.equal(tr.passages[0].fir, 'EBBU');
    assert.ok(tr.passages[0].minDepuisDecollage >= 6 && tr.passages[0].minDepuisDecollage <= 8);
    assert.deepEqual(tr.pays, ['FR', 'BE']);
});

test('SERA.4001 b) 6) : un vol intérieur (Toussus → Auxerre) n\'exige pas de plan de vol', () => {
    const a = analyseFrontieres(nav([LFPN, LFLA]), data);
    assert.equal(a.obligatoire, false);
    assert.equal(a.passages.length, 0);
});

test('SERA.4001 b) 6) : Calais → Shoreham par la mer, sans frontière tracée, reste obligatoire (deux pays)', () => {
    const a = analyseFrontieres(nav([LFAC, EGKA]), data);
    assert.equal(a.passages.length, 0);
    assert.equal(a.obligatoire, true);
    assert.deepEqual(a.troncons[0].pays, ['FR', 'GB']);
});

test('SERA.4001 b) 6) : un plan de vol par posé complet ; seul le tronçon qui passe la frontière est concerné', () => {
    // Toussus → Lille (posé) → Ostende : le premier tronçon est intérieur.
    const plan = nav([LFPN, LFQQ, EBOS], { poses: [true, true] });
    const a = analyseFrontieres(plan, data);
    assert.equal(a.troncons.length, 2);
    assert.equal(a.troncons[0].obligatoire, false);
    assert.equal(a.troncons[1].obligatoire, true);
    assert.equal(a.troncons[1].dep, 'LFQQ');
    // Un touch-and-go à Lille ne coupe pas le plan de vol : un seul tronçon, obligatoire.
    const tg = analyseFrontieres(nav([LFPN, LFQQ, EBOS], { poses: [true, true], touches: [true, false] }), data);
    assert.equal(tg.troncons.length, 1);
    assert.equal(tg.troncons[0].obligatoire, true);
});

test('SERA.4001 b) 6) : un point tournant au code d\'aérodrome étranger, qui n\'est pas un terrain, ne compte pas', () => {
    const a = analyseFrontieres(nav([LFPN, ['EBXX', 48.3, 2.8], LFLA]), data, { estTerrain: c => c !== 'EBXX' });
    assert.equal(a.obligatoire, false);
    assert.equal(paysTerrain('EBXX'), 'BE');
    assert.equal(paysTerrain('WP1'), null);
    assert.equal(paysTerrain('ZZZZ'), null);
});

test("SERA.4001 b) 6) : Colmar → Bâle-Mulhouse (côté français) reste intérieur ; un dégagement de l'autre côté d'une frontière est signalé", () => {
    const a = analyseFrontieres(nav([LFGA, LFSB]), data);
    assert.equal(a.obligatoire, false);
    const d = analyseFrontieres(nav([LFQQ, LFAC], { degagement: 'EBOS' }), data, { coordsOf: () => ({ lat: EBOS[1], lon: EBOS[2] }) });
    assert.equal(d.obligatoire, false);
    assert.equal(d.degagement.transfrontalier, true);
});

test('AIP France ENR 1.10 (FRA.4001 d)) : dépôt au moins 60 min avant le départ d\'un vol transfrontalier', () => {
    assert.equal(DELAI_DEPOT_FRONTIERE_MIN, 60);
    assert.equal(limiteDepotMs(Date.UTC(2026, 11, 7, 9, 30)), Date.UTC(2026, 11, 7, 8, 30));
});

test('Passages : une frontière sinueuse coupée plusieurs fois à moins de 1 NM ne compte qu\'une fois', () => {
    const zigzag = { items: [{ n: 'BELGIUM_FRANCE', pays: ['BE', 'FR'], c: [[50, 3], [50.001, 3.0005], [50, 3.001], [50.001, 3.0015], [50, 3.002]] }] };
    const p = passagesFrontieres([{ lat: 50.0005, lon: 2.99 }, { lat: 50.0005, lon: 3.01 }], zigzag);
    assert.equal(p.length, 1);
});

test('Plan de vol OACI : formats des cases 7, 9, 15 et 19', () => {
    assert.equal(indicatif('F-GABC'), 'FGABC');
    assert.equal(typeOaciProbable('DR400-120'), 'DR40');
    assert.equal(typeOaciProbable('Robin DR401'), 'DR40');
    assert.equal(typeOaciProbable('WT9 Dynamic'), null);
    assert.equal(coordOaci(50.5, 2.25), '5030N00215E');
    assert.equal(coordOaci(43.33, -1.79), '4320N00147W');
    assert.equal(coordOaci(49.9999, 3), '5000N00300E');
    assert.equal(niveauOaci(2500), 'A025');
    assert.equal(niveauOaci(6500, 5000), 'F065');
    assert.equal(autonomieMin(100, 25, 4), 230);
    assert.equal(autonomieMin(null, 25), null);
});

test('Plan de vol OACI Lille → Ostende : message pré-rempli, EET/ de la FIR de Bruxelles, cases inconnues signalées', () => {
    const plan = nav([LFQQ, ['WP1', 50.9, 2.9], EBOS], { temps: [12, 11], degagement: 'LFAC' });
    const tr = analyseFrontieres(plan, data).troncons[0];
    const r = construirePlanDeVol({
        troncon: tr, plan, eobtMs: Date.UTC(2026, 11, 7, 9, 30), dernier: true,
        avion: { registration: 'F-GABC', type: 'DR400-120' }, saisie: { endurance: '0400', pob: '2' },
    });
    assert.equal(r.message, [
        '(FPL-FGABC-VG',
        '-DR40/L-…',
        '-LFQQ0930',
        '-N0105A025 DCT 5054N00254E',
        '-EBOS0023 LFAC',
        '-DOF/261207 EET/EBBU0007)',
    ].join('\n'));
    assert.deepEqual(r.manquants, ['10']);
    assert.equal(r.cases[19], 'E/0400 P/002');
    assert.equal(r.firInconnue, false);
});

test('Plan de vol OACI : terrain sans indicatif OACI en ZZZZ avec DEP/, heure et immatriculation absentes à compléter', () => {
    const plan = nav([['LF5921', 50.7, 3.1], EBOS]);
    const tr = analyseFrontieres(plan, data).troncons[0];
    const r = construirePlanDeVol({ troncon: tr, plan, coordsOf: () => ({ lat: 50.7, lon: 3.1 }), nomDe: () => 'Terrain test' });
    assert.match(r.message, /-ZZZZ…\n/);
    assert.match(r.cases[18], /^DEP\/5042N00306E TERRAIN TEST/);
    for (const c of ['7', '9', '10', '13']) assert.ok(r.manquants.includes(c), c);
});

test('Plan de vol OACI : FIR d\'entrée inconnue (Allemagne) laissée au pilote', () => {
    const plan = nav([['LFST', 48.538, 7.628], ['EDTL', 48.3693, 7.8277]]);
    const tr = analyseFrontieres(plan, data).troncons[0];
    assert.equal(tr.obligatoire, true);
    const r = construirePlanDeVol({ troncon: tr, plan, eobtMs: Date.UTC(2026, 11, 7, 9, 30) });
    assert.equal(r.firInconnue, true);
    assert.doesNotMatch(r.cases[18], /EET\//);
});

test('SERA.4001 b) 6) : une nav directe sans point tournant (computeFlightPlan) est analysée comme une branche', () => {
    const direct = { from: { icao: 'LFQQ', lat: LFQQ[1], lon: LFQQ[2] }, to: { icao: 'EBOS', lat: EBOS[1], lon: EBOS[2] },
        legTimeMin: 25, cruiseAltFt: 2500, tasKt: 105, transitionAlt: { taFt: 5000 }, fuel: {} };
    const a = analyseFrontieres(direct, data);
    assert.equal(a.obligatoire, true);
    assert.equal(a.troncons.length, 1);
    const r = construirePlanDeVol({ troncon: a.troncons[0], plan: a.nav, eobtMs: Date.UTC(2026, 11, 7, 9, 30) });
    assert.match(r.message, /-N0105A025 DCT\n-EBOS0025\n/);
});
