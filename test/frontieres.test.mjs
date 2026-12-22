import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFrontieres, loadLimitesFir, analyseFrontieres, frontiereProche, limiteProche, ZONE_MONACO, passagesFrontieres, paysTerrain, limiteDepotMs, sortDeFrance, estPointLibre, DELAI_DEPOT_FRONTIERE_MIN, CTR_ILES_ANGLO_NORMANDES } from '../js/frontieres.js';
import { enrichAirport, forgetAirport } from '../js/terrains.js';
import { construirePlanDeVol, coordOaci, niveauOaci, indicatif, typeOaciProbable, autonomieMin } from '../js/plan-de-vol-oaci.js';
import { extraireFrontieres, simplifier } from '../scripts/fetch-frontieres.mjs';
import { nav, LFQQ, EBOS, LFPN, LFLA } from './aide-nav.mjs';

const data = await loadFrontieres();

const LFAC = ['LFAC', 50.962, 1.955], EGKA = ['EGKA', 50.8356, -0.2972];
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

test('SERA.4001 b) 5) [R141] : Lille → Ostende franchit la frontière franco-belge, plan de vol obligatoire', () => {
    const a = analyseFrontieres(nav([LFQQ, ['WP1', 50.9, 2.9], EBOS], { temps: [12, 11] }), data);
    assert.equal(a.obligatoire, true);
    const tr = a.troncons[0];
    assert.equal(tr.passages.length, 1);
    assert.equal(tr.passages[0].n, 'BELGIUM_FRANCE');
    assert.equal(tr.passages[0].vers, 'BE');
    assert.equal(tr.passages[0].fir, 'EBBU');
    assert.ok(tr.passages[0].minDepuisDecollage >= 6 && tr.passages[0].minDepuisDecollage <= 8);
    assert.deepEqual(tr.pays, ['FR', 'BE']);
    assert.equal(tr.delaiMin, 60);
});

test('SERA.4001 b) 5) : un vol intérieur (Toussus → Auxerre) n\'exige pas de plan de vol', () => {
    const a = analyseFrontieres(nav([LFPN, LFLA]), data);
    assert.equal(a.obligatoire, false);
    assert.equal(a.passages.length, 0);
});

test('SERA.4001 b) 5) : Calais → Shoreham par la mer, sans frontière tracée, reste obligatoire (deux pays)', () => {
    const a = analyseFrontieres(nav([LFAC, EGKA]), data);
    assert.equal(a.passages.length, 0);
    assert.equal(a.obligatoire, true);
    assert.deepEqual(a.troncons[0].pays, ['FR', 'GB']);
});

test('SERA.4001 b) 5) : un plan de vol par posé complet ; seul le tronçon qui passe la frontière est concerné', () => {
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

test('SERA.4001 b) 5) : un point tournant au code d\'aérodrome étranger, qui n\'est pas un terrain, ne compte pas', () => {
    const a = analyseFrontieres(nav([LFPN, ['EBXX', 48.3, 2.8], LFLA]), data, { estTerrain: c => c !== 'EBXX' });
    assert.equal(a.obligatoire, false);
    assert.equal(paysTerrain('EBXX'), 'BE');
    assert.equal(paysTerrain('WP1'), null);
    assert.equal(paysTerrain('ZZZZ'), null);
});

test("SERA.4001 b) 5) : Colmar → Bâle-Mulhouse (côté français) reste intérieur ; un dégagement de l'autre côté d'une frontière est signalé", () => {
    const a = analyseFrontieres(nav([LFGA, LFSB]), data);
    assert.equal(a.obligatoire, false);
    const d = analyseFrontieres(nav([LFQQ, LFAC], { degagement: 'EBOS' }), data, { coordsOf: () => ({ lat: EBOS[1], lon: EBOS[2] }) });
    assert.equal(d.obligatoire, false);
    assert.equal(d.degagement.transfrontalier, true);
});

test('SERA.4001 d) 3) : dépôt au moins 60 min avant le départ d\'un vol transfrontalier (AIP France ENR 1.10)', () => {
    assert.equal(DELAI_DEPOT_FRONTIERE_MIN, 60);
    assert.equal(limiteDepotMs(Date.UTC(2026, 11, 7, 9, 30)), Date.UTC(2026, 11, 7, 8, 30));
});

test('Passages : une frontière sinueuse coupée plusieurs fois à moins de 1 NM ne compte qu\'une fois', () => {
    const zigzag = { items: [{ n: 'BELGIUM_FRANCE', pays: ['BE', 'FR'], c: [[50, 3], [50.001, 3.0005], [50, 3.001], [50.001, 3.0015], [50, 3.002]] }] };
    const p = passagesFrontieres([{ lat: 50.0005, lon: 2.99 }, { lat: 50.0005, lon: 3.01 }], zigzag);
    assert.equal(p.length, 1);
});

test('FRA.5005 c) 5) : frontière proche à 8 km ou moins d\'un point de la route, entre deux sommets de la ligne compris', () => {
    const [lat, lon] = data.items[0].c[0];
    assert.equal(frontiereProche([{ lat: lat + 0.05, lon }], data, 8), true);
    assert.equal(frontiereProche([{ lat: LFPN[1], lon: LFPN[2] }], data, 8), false);
    const ligne = { items: [{ n: 'BELGIUM_FRANCE', pays: ['BE', 'FR'], c: [[47, 0], [47, 1]] }] };
    const pres = (la, lo) => frontiereProche([{ lat: 45, lon: 0.5 }, { lat: la, lon: lo }], ligne, 8);
    assert.deepEqual([pres(47.0719, 0.5), pres(47.0721, 0.5)], [true, false]);
    assert.deepEqual([pres(47, 1.105), pres(47, 1.106)], [true, false]);
    assert.equal(frontiereProche([], ligne, 8), false);
});

const LFRT = ['LFRT', 48.5375, -2.8567], LFRC = ['LFRC', 49.6508, -1.4753], LFAT = ['LFAT', 50.5147, 1.6275], DOUVRES = ['DOUVRES', 51.13, 1.25];
const PAR_LA_MER = [[LFRT, LFRC], [LFAT, DOUVRES, LFAT]];
const INTERIEURES = [
    [['LFRN', 48.0719, -1.7322], ['LFRB', 48.4472, -4.4217]], [['LFMN', 43.6653, 7.215], ['LFKC', 42.5244, 8.7931]],
    [['LFTH', 43.0972, 6.1461], ['LFKJ', 41.9239, 8.8025]], [LFAT, LFRC], [['LFBZ', 43.4683, -1.5311], ['LFBD', 44.8286, -0.7153]], [LFGA, LFSB],
];
const nomRoute = (route) => route.map(p => p[0]).join('–');

test('FRA.5005 c) 5) [R183] : sortie de France par la mer reconnue par la limite de FIR ou la CTR des îles anglo-normandes ; donnée non lue = sortie', async () => {
    const limites = await loadLimitesFir(), points = (route) => nav(route).waypoints;
    for (const route of PAR_LA_MER) {
        assert.equal(sortDeFrance(points(route), limites), true, nomRoute(route));
        assert.deepEqual(passagesFrontieres(points(route), data), [], nomRoute(route));
    }
    for (const route of INTERIEURES) assert.equal(sortDeFrance(points(route), limites), false, nomRoute(route));
    for (const nonLue of [null, undefined, {}, { lignes: [] }, { lignes: limites.lignes.filter(l => l.g !== 1) }]) assert.equal(sortDeFrance(points(INTERIEURES[0]), nonLue), true);
});

test('FRA.5005 c) 5) [R183] : Monaco, limite de FIR ou CTR des îles anglo-normandes à 8 km ou moins = proche ; Nice, Lyon et la pleine mer, non', async () => {
    const limites = await loadLimitesFir(), proche = (lat, lon) => limiteProche([{ lat, lon }], data, limites, 8);
    for (const [lat, lon] of [[43.74, 7.42], [43.7, 7.36], [41.36, 9.18], [51.05, 1.75], [49.27, -1.8]]) assert.equal(proche(lat, lon), true, `${lat} ${lon}`);
    for (const [lat, lon] of [[43.7, 7.26], [45.7, 4.9], [48.4, -5.1], [43, 6.8]]) assert.equal(proche(lat, lon), false, `${lat} ${lon}`);
    assert.equal(sortDeFrance([{ lat: 43.735, lon: 7.35 }, { lat: 43.735, lon: 7.43 }], limites), true);
});

test('Contour de la zone R 106 de Monaco : identique aux données du SIA', () => {
    const { items } = JSON.parse(readFileSync(new URL('../data/sia-airspaces.json', import.meta.url), 'utf8'));
    const zone = items.filter(z => z.n === ZONE_MONACO.n);
    assert.equal(zone.length, 1);
    assert.deepEqual(ZONE_MONACO.c, zone[0].g.c[0].map(([lon, lat]) => [lat, lon]));
});

test('Contour de la CTR des îles anglo-normandes : identique aux données du SIA', () => {
    const { items } = JSON.parse(readFileSync(new URL('../data/sia-airspaces.json', import.meta.url), 'utf8'));
    const ctr = items.filter(z => z.n === CTR_ILES_ANGLO_NORMANDES.n);
    assert.equal(ctr.length, 1);
    assert.deepEqual(CTR_ILES_ANGLO_NORMANDES.c, ctr[0].g.c[0].map(([lon, lat]) => [lat, lon]));
});

test('SERA.4001 d) 3) [R185] : de nuit, sortie de France par la mer, dépôt 60 min avant ; vol intérieur, 30 min ; de jour, aucun motif nouveau', () => {
    const troncon = (route, nuit, options) => analyseFrontieres(nav(route), data, { nuitDe: () => nuit, ...options }).troncons[0];
    for (const [routes, delai] of [[PAR_LA_MER, 60], [INTERIEURES, 30]]) {
        for (const route of routes) {
            const nuit = troncon(route, true), jour = troncon(route, false);
            assert.deepEqual([nuit.motifs, nuit.delaiMin], [['nuit'], delai], nomRoute(route));
            assert.deepEqual([jour.motifs, jour.delaiMin, jour.obligatoire], [[], null, false], nomRoute(route));
        }
    }
    assert.equal(troncon([LFPN, LFLA], true, { limitesFir: null }).delaiMin, 60);
    assert.deepEqual(troncon([LFPN, LFLA], false, { limitesFir: null }).motifs, []);
});

test('Frontières et limites de FIR : une lecture en échec est relancée, une lecture réussie est gardée', async () => {
    const neuf = await import('../js/frontieres.js?relance');
    const demandes = [];
    const serveur = (ok) => async (url) => { demandes.push(url); return { ok, json: async () => ({ url }) }; };
    assert.equal(await neuf.loadLimitesFir(serveur(false)), null);
    assert.equal(await neuf.loadLimitesFir(async () => { throw new Error('hors ligne'); }), null);
    assert.deepEqual(await neuf.loadFrontieres(serveur(true)), { url: 'data/frontieres.json' });
    assert.deepEqual(await neuf.loadLimitesFir(serveur(false)), { url: 'data/fir-limites.json' });
    assert.deepEqual(demandes, ['data/fir-limites.json', 'data/frontieres.json', 'data/fir-limites.json']);
});

test('SERA.4001 b) 6) [R185] : boucle de nuit à moins de 12 km, abords à vérifier sans plan de vol imposé ; depuis un point libre, plan de vol obligatoire', () => {
    const [, lat, lon] = LFQQ;
    const boucle = (code, km, nuit = true) => {
        const { motifs, delaiMin, obligatoire, abordsAVerifier } = analyseFrontieres(
            nav([[code, lat, lon], ['WP1', lat - km / 111.12, lon], [code, lat, lon]]), data, { nuitDe: () => nuit }).troncons[0];
        return [motifs, delaiMin, obligatoire, abordsAVerifier];
    };
    enrichAirport('PTLIBRE', { lat, lon, name: 'Point libre', freeWp: true });
    try {
        assert.deepEqual(boucle('LFQQ', 11.5), [[], null, false, true]);
        assert.deepEqual(boucle('LFQQ', 11.5, false), [[], null, false, false]);
        assert.deepEqual(boucle('LFPN', 13), [['nuit'], 30, true, false]);
        assert.deepEqual(boucle('PTLIBRE', 5), [['nuit'], 60, true, false]);
        assert.deepEqual(boucle('PTLIBRE', 5, false), [[], null, false, false]);
        assert.deepEqual(['PTLIBRE', 'ptlibre#2', 'LFQQ', '', null].map(estPointLibre), [true, true, false, false, false]);
    } finally { forgetAirport('PTLIBRE'); }
});

test('SERA.4001 b) 6) [R185] : boucle de nuit à moins de 12 km qui sort de la CTR, plan de vol obligatoire si elle est H24, à vérifier sinon ; dans la CTR ou sans CTR, rien', () => {
    const [, lat, lon] = LFQQ, bord = 0.05;
    const ctr = (h24) => ({ h24, auSol: true, sud: lat - bord, nord: lat + bord, ouest: lon - bord, est: lon + bord,
        anneaux: [[[lon - bord, lat - bord], [lon + bord, lat - bord], [lon + bord, lat + bord], [lon - bord, lat + bord], [lon - bord, lat - bord]]] });
    const boucle = (km, ctrs) => {
        const { motifs, abordsAVerifier } = analyseFrontieres(
            nav([['LFQQ', lat, lon], ['WP1', lat - km / 111.12, lon], ['LFQQ', lat, lon]]), data, { nuitDe: () => true, ctrs }).troncons[0];
        return [motifs, abordsAVerifier];
    };
    assert.deepEqual(boucle(8, [ctr(true)]), [['nuit'], false]);
    assert.deepEqual(boucle(8, [ctr(false)]), [[], true]);
    const voisine = { ...ctr(true), sud: lat - 0.2, nord: lat - bord, anneaux: [[[lon - bord, lat - 0.2], [lon + bord, lat - 0.2], [lon + bord, lat - bord], [lon - bord, lat - bord], [lon - bord, lat - 0.2]]] };
    assert.deepEqual(boucle(8, [ctr(true), voisine]), [[], true]);
    assert.deepEqual(boucle(4, [ctr(true), voisine]), [[], false]);
    assert.deepEqual(boucle(4, [ctr(true)]), [[], false]);
    assert.deepEqual(boucle(8, []), [[], false]);
    assert.deepEqual(boucle(8, null), [[], true]);
    assert.deepEqual(boucle(13, []), [['nuit'], false]);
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

test('SERA.4001 b) 5) : une nav directe sans point tournant (computeFlightPlan) est analysée comme une branche', () => {
    const direct = { from: { icao: 'LFQQ', lat: LFQQ[1], lon: LFQQ[2] }, to: { icao: 'EBOS', lat: EBOS[1], lon: EBOS[2] },
        legTimeMin: 25, cruiseAltFt: 2500, tasKt: 105, transitionAlt: { taFt: 5000 }, fuel: {} };
    const a = analyseFrontieres(direct, data);
    assert.equal(a.obligatoire, true);
    assert.equal(a.troncons.length, 1);
    const r = construirePlanDeVol({ troncon: a.troncons[0], plan: a.nav, eobtMs: Date.UTC(2026, 11, 7, 9, 30) });
    assert.match(r.message, /-N0105A025 DCT\n-EBOS0025\n/);
});
