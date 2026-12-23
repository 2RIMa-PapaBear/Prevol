import test from 'node:test';
import assert from 'node:assert/strict';
import { notamTitle, notamPeriod, notamBody, buildPibRequest } from '../js/notam.js';

const N = {
    series: 'P', number: 3953, year: 25,
    qLine: { code23: 'OB' },
    startValidityFormat: '25 11 2025 14:01', endValidityFormat: '25 09 2026 19:00',
    itemD: '0600-1900',
    itemE: 'OBST ORIGINAL',
    multiLanguage: { itemE: 'OBST TRADUIT FR' },
};

test('notamTitle : série/numéro/année + code Q', () => {
    assert.equal(notamTitle(N), 'P 3953/25 · OB');
    assert.equal(notamTitle({ series: 'A', number: 123, year: 2026 }), 'A 123/26');
});

test('notamPeriod : validités formatées + horaires item D', () => {
    assert.equal(notamPeriod(N), '25 11 2025 14:01Z → 25 09 2026 19:00Z (0600-1900)');
    assert.equal(notamPeriod({ startValidityFormat: '01 12 2026 08:00Z', endValidityFormat: '02 12 2026 17:00 EST' }), '01 12 2026 08:00Z → 02 12 2026 17:00Z EST', 'heure UTC : un seul Z');
    assert.equal(notamPeriod({ startValidityFormat: '01 12 2026 08:00', endValidityFormat: 'PERM' }), '01 12 2026 08:00Z → PERM');
    assert.equal(notamPeriod({ startValidityFormat: 'x', endValidityFormat: 'y' }), 'x → y');
});

test('notamBody : traduction FR prioritaire, repli sur l original', () => {
    assert.equal(notamBody(N), 'OBST TRADUIT FR');
    assert.equal(notamBody({ itemE: 'ORIGINAL SEUL' }), 'ORIGINAL SEUL');
});

test('buildPibRequest : route nettoyée + paramètres par défaut', () => {
    const r = buildPibRequest(['lfrn', ' LFAT ', 'XX', 'K6RE']);
    assert.deepEqual(r.route, ['LFRN', 'LFAT', 'K6RE'], 'minuscules normalisées, invalide écarté');
    assert.equal(r.flLower, 0); assert.equal(r.flUpper, 999);
    assert.equal(r.widthNm, 15); assert.equal(r.radiusAdNm, 30);
    assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(r.validFrom));
});
import { memoSet } from '../js/core.js';
import { _isFreeWp } from '../js/notam.js';

test('buildPibRequest : repères libres (drapeau freeWp) écartés — SOFIA les rejette en HTTP 400', () => {
    memoSet('DINN', { name: 'DINN', lat: 47, lon: -2, freeWp: true });
    memoSet('RV-E', { name: 'RV-E EVRON', lat: 48, lon: -0.5, freeWp: true });
    const r = buildPibRequest(['LFRV', 'DINN', 'LFRC', 'RV-E']);
    assert.deepEqual(r.route, ['LFRV', 'LFRC'], 'seuls les terrains réels partent au PIB (slug OACI-forme compris)');
    assert.deepEqual(waypointLegs(r.route), []);
    assert.equal(_isFreeWp('DINN'), true);
    assert.equal(_isFreeWp('LFRV'), false, 'un terrain réel n\u2019est jamais un repère libre');
});
import { _freeWpNature, _excludedBreakdown, _excludedItems } from '../js/notam.js';

test('nature des repères exclus : VOR/NDB/point VFR typés, repère libre sinon', () => {
    memoSet('MENUY', { name: 'MENUY (VOR)', lat: 47, lon: -2, freeWp: true, frequencies: [{ freq: 114.5, type: 'VOR', primary: true }] });
    memoSet('PONT', { name: 'Pont de Saint-Nazaire', lat: 47.2, lon: -2.2, freeWp: true, frequencies: [{ freq: 0, type: 'VRP' }] });
    assert.equal(_freeWpNature('MENUY').fr, 'VOR');
    assert.equal(_freeWpNature('PONT').fr, 'point VFR');
    assert.equal(_freeWpNature('LIBRE'), null, 'repère libre sans fréquence typée');
    assert.equal(_excludedBreakdown(['MENUY', 'PONT'], true), '1 VOR, 1 point VFR');
    assert.equal(_excludedItems(['MENUY'], true)[0], 'VOR MENUY', 'suffixe « (VOR) » du nom retiré');
    assert.equal(_excludedItems(['LIBRE'], false)[0], 'free waypoint LIBRE', 'sans memo : repli code');
});
import { isVfrNotam } from '../js/notam.js';

test('isVfrNotam : IFR pur écarté, V et IV conservés, absent toléré', () => {
    assert.equal(isVfrNotam({ qLine: { traffic: 'V' } }), true);
    assert.equal(isVfrNotam({ qLine: { traffic: 'IV' } }), true);
    assert.equal(isVfrNotam({ qLine: { traffic: 'I' } }), false, 'NOTAM IFR pur : exclu');
    assert.equal(isVfrNotam({ qLine: {} }), true, 'sans info traffic : conservé (prudence)');
    assert.equal(isVfrNotam({}), true);
});

test('buildPibRequest : traffic V envoyé au serveur + FL du plan', () => {
    const r = buildPibRequest(['LFRV', 'LFRC'], { flUpper: 45 });
    assert.equal(r.traffic, 'V');
    assert.equal(r.flUpper, 45);
    assert.equal(buildPibRequest(['LFRV']).flUpper, 999);
});
import { flattenFirList, waypointLegs } from '../js/notam.js';

test('flattenFirList : catégories FIR imbriquées → liste plate', () => {
    const fir = [{ sortedNotamsByImpactedAerodromes: [
        { code: 'EGTT', sortedNotamsByPurpose: [
            { purpose: 'NBO', notam: [{ series: 'U', number: 1, qLine: { traffic: 'V' } }] },
            { purpose: 'BO', notam: [{ series: 'U', number: 2, qLine: { traffic: 'V' } }] },
        ] },
        { code: 'LFRR', sortedNotamsByPurpose: [{ purpose: 'NBO', notam: [{ series: 'A', number: 3, qLine: { traffic: 'V' } }] }] },
    ] }];
    const flat = flattenFirList(fir);
    assert.equal(flat.length, 3);
    assert.deepEqual(flat.map(n => n.number), [1, 2, 3]);
    assert.deepEqual(flattenFirList([]), []);
    assert.deepEqual(flattenFirList(null), []);
});

test('waypointLegs : tronçons partant de chaque point intermédiaire', () => {
    assert.deepEqual(waypointLegs(['LFRV', 'LFRP', 'LFEB', 'LFRW', 'LFOM', 'LFRC']),
        [['LFRP', 'LFEB'], ['LFEB', 'LFRW'], ['LFRW', 'LFOM'], ['LFOM', 'LFRC']]);
    assert.deepEqual(waypointLegs(['LFRV', 'LFRC']), [], 'A→B direct : pas de point de passage');
    assert.deepEqual(waypointLegs([]), []);
});

test('notamPeriod : repli sur dates ISO brutes (NOTAM FIR sans champs formatés)', () => {
    const p = notamPeriod({ startValidity: '2026-09-10T10:11:00Z', endValidity: '2026-09-12T10:11:00Z' });
    assert.ok(/10\/09 10:11Z → 12\/09 10:11Z/.test(p), p);
});
import { decToSofiaDms, collectFlatLocal } from '../js/notam.js';

test('decToSofiaDms : décimal → « 4739N » / « 00243W »', () => {
    assert.deepEqual(decToSofiaDms(47.66, -2.72), { lat: '4740N', long: '00243W' });
    assert.deepEqual(decToSofiaDms(48.0, 2.0), { lat: '4800N', long: '00200E' });
    assert.deepEqual(decToSofiaDms(-0.99, 179.99), { lat: '0059S', long: '17959E' });
    assert.equal(decToSofiaDms(47.999999, 0).lat, '4800N');
});

test('collectFlatLocal : zone 30 NM + FIR + Autres, annotés', () => {
    const pib = { listnotams: {
        ADSur: { obstacles: [{ id: 1, qLine: { traffic: 'V' } }, { id: 2, qLine: { traffic: 'I' } }] },
        FIR: {},
        Other: { autres_info: [{ id: 3, qLine: { traffic: 'V' } }] },
    } };
    const flat = collectFlatLocal(pib, ['LFRV'], 30);
    assert.equal(flat.length, 2, 'le NOTAM IFR pur est écarté');
    assert.ok(flat[0]._grp.startsWith('Zone 30 NM'));
    assert.ok(collectFlatLocal(pib, ['LFRV'])[0]._grp.startsWith('Zone 20 NM'),
        'défaut 20 NM sans rayon explicite');
    assert.ok(flat[1]._grp.startsWith('Autres'));
});

test('collectFlatLocal : les NOTAM des terrains de la zone (dont le terrain lui-même) sont repris', () => {
    const pib = { listnotams: { ADSur: {}, FIR: {}, Other: {} },
        waypointDossiers: { LFRV: { aire_mouvement: [{ id: 5192, qLine: { traffic: 'IV' } }] }, LFRI: {} } };
    const flat = collectFlatLocal(pib, ['LFRV'], 20);
    assert.equal(flat.length, 1);
    assert.equal(flat[0].id, 5192);
    assert.equal(flat[0]._grp, 'LFRV');
});
import { airfieldsWithinNm } from '../js/notam.js';

const APS = [
    { icao: 'LFRV', lat: 47.66, lon: -2.72 },
    { icao: 'LFRN', lat: 47.75, lon: -2.07 },
    { icao: 'LFEB', lat: 48.05, lon: -2.63 },
    { icao: 'LFOT', lat: 47.80, lon: -4.42 },
];

test('airfieldsWithinNm : centre + voisins 30 NM, hors zone écarté, tri par distance', () => {
    const ring = airfieldsWithinNm(47.66, -2.72, 30, APS);
    assert.deepEqual(ring, ['LFRV', 'LFEB', 'LFRN'], 'centre en tête, LFOT écarté');
    assert.deepEqual(airfieldsWithinNm(47.66, -2.72, 30, []), []);
    const many = Array.from({ length: 20 }, (_, i) => ({ icao: 'LF' + String(i).padStart(2, '0'), lat: 47.7, lon: -2.7 + i * 0.01 }));
    assert.ok(airfieldsWithinNm(47.66, -2.72, 30, many, 5).length <= 5);
});
import { clampRadiusNm, NOTAM_RADIUS_DEFAULT } from '../js/notam.js';

test('clampRadiusNm : defaut 20, bornes 10-40', () => {
    assert.equal(NOTAM_RADIUS_DEFAULT, 20);
    assert.equal(clampRadiusNm('15'), 15);
    assert.equal(clampRadiusNm(7), 10);
    assert.equal(clampRadiusNm(99), 40);
    assert.equal(clampRadiusNm('abc'), 20);
    assert.equal(clampRadiusNm(null), 20);
});
import { _renderPib } from '../js/notam.js';

test('_renderPib : codes de route et noms de repères échappés au rendu HTML', () => {
    const html = _renderPib({ listnotams: {} },
        ['<img src=x onerror=alert(1)>', 'LFRV'],
        { excludedDetails: ['repère libre <script>alert(1)</script>'] });
    assert.ok(!html.includes('<img src=x'), 'code de départ rendu échappé');
    assert.ok(html.includes('&lt;img src=x'), 'code de départ sous forme d’entité');
    assert.ok(!html.includes('<script>'), 'nom de repère libre exclu échappé');
    assert.ok(html.includes('&lt;script&gt;'), 'exclusion sous forme d’entité');
    assert.ok(html.includes('LFRV'), 'code OACI ordinaire inchangé');
});

test('_renderPib : catégorie inconnue renvoyée par SOFIA échappée au rendu HTML', () => {
    const n = { id: 1, qLine: { traffic: 'V' }, itemE: 'TEST' };
    const html = _renderPib({ listnotams: { ADDep: { '<img src=x onerror=alert(1)>': [n] } } }, ['LFRN', 'LFRV']);
    assert.ok(!html.includes('<img src=x'), 'clé de catégorie échappée');
    assert.ok(html.includes('&lt;img src=x'));
});

import { normaliserPib } from '../js/notam.js';
import { pistesFermees } from '../js/runway-notam.js';
import { selectBestRunway } from '../js/engine.js';

test('Aller-retour (départ = arrivée) : les NOTAM « ADDepAdes » de SOFIA sont rangés sous le départ', () => {
    const n = { id: 5192, qLine: { traffic: 'IV' }, itemE: 'RWY 04/22 CLSD.' };
    const pib = normaliserPib({ listnotams: { ADDepAdes: { aire_mouvement: [n] }, FIR: {} } });
    assert.deepEqual(pib.listnotams.ADDep.aire_mouvement, [n]);
    assert.equal(pib.listnotams.ADDepAdes, undefined);
});

test('SERA.2010 b) : piste fermée par NOTAM jamais retenue au vent, sauf choix du pilote', () => {
    const notams = [
        { itemA: 'LFRV', qLine: { code23: 'MR', code45: 'LC' }, itemE: 'RWY 04/22 CLSD.',
            startValidity: '2026-11-09T07:00:00Z', endValidity: '2026-12-05T07:00:00Z' },
        { itemA: 'LFRV', qLine: { code23: 'MD', code45: 'CH' }, itemE: 'RWY 08/26 DECLARED DISTANCES MODIFIED : TODA 26 = 815M' },
    ];
    const t = Date.parse('2026-11-09T18:00:00Z');
    const f = pistesFermees(notams, 'LFRV', t, t + 6 * 3600000);
    assert.deepEqual([...f].sort(), ['04', '22']);
    assert.equal(pistesFermees(notams, 'LFRV', Date.parse('2026-12-06T00:00:00Z')).size, 0, 'NOTAM échu');
    assert.equal(pistesFermees(notams, 'LFRM', t).size, 0, 'autre terrain');
    const rw = ['04 (039°)/22 (219°)', '08 (082°)/26 (262°)'];
    assert.equal(selectBestRunway(rw, { dir: 40, speed: 12 }, null, 0).active.name, '04');
    const sel = selectBestRunway(rw, { dir: 40, speed: 12 }, null, 0, f);
    assert.equal(sel.active.name, '08');
    assert.equal(sel.list.find(r => r.id === '04-22').closed, true);
    assert.equal(selectBestRunway(rw, { dir: 40, speed: 12 }, '04-22', 0, f).active.name, '04', 'choix explicite du pilote');
});

test('SERA.2010 b) : « UNPAVED RWY 08/26 CLSD » ferme la piste en herbe 08L/26R, pas la piste en dur 08/26 (LFMZ)', () => {
    const pistes = [{ d: '08/26', surf: 'revêtue' }, { d: '08L/26R', surf: 'non revêtue' }];
    const mk = (itemE, fr = '') => ({ itemA: 'LFMZ', qLine: { code23: 'MR', code45: 'LC' }, itemE,
        multiLanguage: { itemE: fr }, startValidity: '2026-11-30T10:53:00Z', endValidity: '2027-02-28T16:30:00Z' });
    const t = Date.parse('2026-12-18T12:00:00Z');
    const f = (n, p = pistes) => [...pistesFermees([n], 'LFMZ', t, t + 6 * 3600000, p)].sort();
    assert.deepEqual(f(mk('UNPAVED RWY 08/26 CLSD.')), ['08L', '26R']);
    assert.deepEqual(f(mk('', 'PISTE NON REVETUE 08/26 FERMEE.')), ['08L', '26R'], 'texte français seul');
    assert.deepEqual(f(mk('PAVED RWY 08L/26R CLSD.')), ['08', '26'], 'piste en dur désignée sous le nom de l\'herbe');
    assert.deepEqual(f(mk('RWY 08/26 CLSD.')), ['08', '26'], 'sans revêtement, le numéro fait foi');
    assert.deepEqual(f(mk('UNPAVED RWY 08/26 CLSD.'), null), ['08', '26'], 'sans données SIA, le numéro fait foi');
    assert.deepEqual(f(mk('UNPAVED RWY 08/26 CLSD.'), [{ d: '08/26', surf: 'non revêtue' }, { d: '04/22', surf: 'revêtue' }]), ['08', '26'], 'LFRV : nom et revêtement concordent');
    const lfbe = [{ d: '09/27', surf: 'béton bitumineux' }, { d: '09R/27L', surf: 'non revêtue' }];
    assert.deepEqual(f({ ...mk('UNPAVED RWY 09R/27L CLSD'), itemA: 'LFMZ' }, lfbe), ['09R', '27L'], 'LFBE');
    const rw = ['08 (080°)/26 (260°)', '08L (080°)/26R (260°)'];
    const sel = selectBestRunway(rw, { dir: 80, speed: 10 }, null, 0, new Set(f(mk('UNPAVED RWY 08/26 CLSD.'))));
    assert.equal(sel.active.name, '08', 'la piste en dur reste retenue au vent');
});

test('SERA.2010 b) : les pistes SIA absentes de la base complètent le choix au vent, sans attendre openAIP (LFOI)', async () => {
    const { completerPistesSia } = await import('../js/engine.js');
    const base = ['02 (022°)/20 (202°)', '13 (133°)/31 (313°)'];
    const sia = [
        { d: '13/31', brg: 132.3, surf: 'non revêtue', len: 560 },
        { d: '02/20', brg: 21.73, surf: 'revêtue', len: 1250 },
        { d: '02L/20R', brg: 21.7, surf: 'non revêtue', len: 900 },
    ];
    assert.deepEqual(completerPistesSia(base, sia), [...base, '02L (022°)/20R (202°)']);
    assert.deepEqual(completerPistesSia([...base, '02L (022°)/20R (202°)'], sia), [...base, '02L (022°)/20R (202°)'], 'déjà ajoutée par openAIP');
    assert.deepEqual(completerPistesSia([], sia), ['13 (132°)/31 (312°)', '02 (022°)/20 (202°)', '02L (022°)/20R (202°)'], 'terrain absent de la base');
    assert.equal(completerPistesSia(base, null), base, 'sans données SIA, rien n\'est ajouté');
    assert.deepEqual(completerPistesSia(base, [{ d: '08/26' }]), [...base, '08/26'], 'sans cap SIA, le numéro de piste fait foi');
    const longueur = (n) => ({ '02': 1250, '20': 1250, '13': 560, '31': 560, '02L': 900, '20R': 900 })[n] ?? null;
    const ctx = { fermees: new Set(['02', '20']), longueur, sia };
    const sel = selectBestRunway(base, { dir: 180, speed: 8 }, null, 0.3, ctx);
    assert.equal(sel.active.name, '20R');
    assert.equal(sel.list.find(r => r.id === '02-20').closed, true);
    assert.equal(selectBestRunway(base, { dir: 180, speed: 8 }, null, 0.3, { ...ctx, sia: null }).active.name, '13', 'liste incomplète : seule la 13 restait');
});

test('Info terrain : piste fermée par NOTAM signalée, en entier ou par seuil', async () => {
    const { fermeturePiste } = await import('../js/runway-notam.js');
    const notams = [{ itemA: 'LFRV', qLine: { code23: 'MR', code45: 'LC' }, itemE: 'RWY 04/22 CLSD.',
        series: 'E', number: 5200, year: 2026,
        startValidity: '2026-11-09T07:00:00Z', endValidity: '2026-12-05T07:00:00Z' }];
    const t = Date.parse('2026-11-09T18:00:00Z');
    const f = pistesFermees(notams, 'LFRV', t, t + 6 * 3600000);
    assert.deepEqual(fermeturePiste('04/22', f), { totale: true, seuils: ['04', '22'], refs: ['E5200/26'] });
    assert.equal(fermeturePiste('08/26', f), null, 'autre piste ouverte');
    assert.deepEqual(fermeturePiste('04/22', new Set(['22'])), { totale: false, seuils: ['22'], refs: [] });
    assert.deepEqual(fermeturePiste('17L/35R', new Set(['17L', '35R'])), { totale: true, seuils: ['17L', '35R'], refs: [] });
    assert.equal(fermeturePiste('17/35', new Set(['17L'])), null, 'piste parallèle distincte');
    assert.equal(fermeturePiste('04/22', new Set()), null);
    assert.equal(fermeturePiste('04/22', null), null);
    assert.equal(fermeturePiste('', f), null);
});

test('Info terrain et rose des vents : la fermeture cite le numéro du NOTAM (LFRV, E5740/26)', async () => {
    const { fermeturePiste, libelleNotamFermeture } = await import('../js/runway-notam.js');
    const { I18N } = await import('../js/core.js');
    const mk = (itemE, number) => ({ itemA: 'LFRV', qLine: { code23: 'MR', code45: 'LC' }, itemE, series: 'E', number, year: 2026,
        startValidity: '2026-12-14T13:10:00Z', endValidity: '2027-03-14T23:59:00Z' });
    const pistes = [{ d: '04/22', surf: 'revêtue' }, { d: '08/26', surf: 'non revêtue' }];
    const t = Date.parse('2026-12-19T12:00:00Z');
    const f = pistesFermees([mk('UNPAVED RWY 08/26 CLOSED.', 5740), mk('RWY 26 CLSD.', 5741), mk('UNPAVED RWY 08/26 CLOSED.', 5740)], 'LFRV', t, t + 6 * 3600000, pistes);
    assert.deepEqual(f.refs.get('08'), ['E5740/26']);
    assert.deepEqual(f.refs.get('26'), ['E5740/26', 'E5741/26']);
    assert.deepEqual(fermeturePiste('08/26', f), { totale: true, seuils: ['08', '26'], refs: ['E5740/26', 'E5741/26'] });
    assert.equal(fermeturePiste('04/22', f), null);
    assert.equal(libelleNotamFermeture(['E5740/26']), 'NOTAM E5740/26');
    assert.equal(libelleNotamFermeture([]), 'NOTAM', 'NOTAM sans numéro');
    assert.equal(I18N.fr.rwyFermee.replace('{notam}', libelleNotamFermeture(['E5740/26'])), 'Piste fermée (NOTAM E5740/26)');
    assert.equal(I18N.en.rwyFermeeSeuil.replace('{qfu}', '08').replace('{notam}', 'NOTAM'), 'RWY 08 closed (NOTAM)');
    const sel = selectBestRunway(['04 (039°)/22 (219°)', '08 (082°)/26 (262°)'], { dir: 80, speed: 10 }, null, 0, f);
    assert.deepEqual(sel.list.find(r => r.id === '08-26').closedRefs, ['E5740/26', 'E5741/26']);
    assert.deepEqual(sel.list.find(r => r.id === '04-22').closedRefs, []);
});

test('SERA.2010 b) : piste fermée désignée par son revêtement (« UNPAVED RWY CLSD », LFMD), résolue par les données SIA', () => {
    const pistes = [
        { d: '17/35', surf: 'revêtue' }, { d: '04/22', surf: 'revêtue' }, { d: '17L/35R', surf: 'non revêtue' },
    ];
    const mk = (itemE, fr = '') => ({ itemA: 'LFMD', qLine: { code23: 'MR', code45: 'LC' }, itemE,
        multiLanguage: { itemE: fr }, startValidity: '2026-11-13T12:23:00Z', endValidity: '2026-11-16T08:00:00Z' });
    const t = Date.parse('2026-11-15T10:00:00Z');
    const souple = pistesFermees([mk('UNPAVED RWY CLSD.', 'PISTE NON REVETUE FERMEE.')], 'LFMD', t, t + 6 * 3600000, pistes);
    assert.deepEqual([...souple].sort(), ['17L', '35R']);
    assert.deepEqual([...pistesFermees([mk('', 'PISTE NON REVETUE FERMEE.')], 'LFMD', t, null, pistes)].sort(), ['17L', '35R'], 'texte français seul');
    assert.deepEqual([...pistesFermees([mk('GRASS RWY CLSD.')], 'LFMD', t, null, [{ d: '08/26', surf: 'gazon' }])], ['08', '26'], 'piste en herbe');
    assert.deepEqual([...pistesFermees([mk('PAVED RWY CLSD.')], 'LFMD', t, null, pistes)].sort(), ['04', '17', '22', '35'], '« PAVED » ne vise pas la piste non revêtue');
    assert.equal(pistesFermees([mk('UNPAVED RWY CLSD.')], 'LFMD', t).size, 0, 'sans données SIA, rien n\'est supposé');
    assert.equal(pistesFermees([mk('TWY A CLSD.')], 'LFMD', t, null, pistes).size, 0, 'taxiway fermé : aucune piste');
    const rw = ['17 (173°)/35 (353°)', '17L (173°)/35R (353°)'];
    const sel = selectBestRunway(rw, { dir: 170, speed: 10 }, null, 0, souple);
    assert.equal(sel.active.name, '17');
    assert.equal(sel.list.find(r => r.id === '17L-35R').closed, true);
});

// Dossier de la route gardé sur l'appareil (prompt 19) : restauré pour la même route pendant la fenêtre de 36 h (R44).
test('Audit 27/10, N5 : dossier NOTAM gardé, restauré pour la même route pendant 36 h seulement', async () => {
    const { cleDossier, dossierRestaurable } = await import('../js/notam.js');
    const route = ['LFRN', 'VILLAINES', 'LFOT'];
    const cle = cleDossier(route, 20, 65);
    assert.equal(cle, 'R:LFRN>VILLAINES>LFOT:65');
    assert.equal(cleDossier([' lfrn', 'LFOT '], 20, 65), 'R:LFRN>LFOT:65');
    assert.notEqual(cleDossier(route, 20, 95), cle, 'autre plafond, autre dossier');
    const local = { _local: true, icaos: ['LFRN'], _lat: 48.07, _lon: -1.73 };
    assert.equal(cleDossier(local, 20, 65), 'L:LFRN:20:65');
    assert.notEqual(cleDossier(local, 30, 65), cleDossier(local, 20, 65), 'autre rayon, autre dossier');
    assert.equal(cleDossier([], 20, 65), null);

    const now = Date.UTC(2026, 10, 27, 18);
    const enr = (ageH, c = cle) => ({ v: 1, cle: c, ts: now - ageH * 3600e3, pib: { listnotams: {} } });
    assert.equal(dossierRestaurable(enr(3), cle, now), true, 'même route, 3 h : restauré');
    assert.equal(dossierRestaurable(enr(35.9), cle, now), true);
    assert.equal(dossierRestaurable(enr(37), cle, now), false, 'au-delà de la fenêtre de 36 h');
    assert.equal(dossierRestaurable(enr(1, 'R:LFRN>LFRD:65'), cle, now), false, 'autre route');
    assert.equal(dossierRestaurable(enr(-1), cle, now), false, 'horloge incohérente');
    assert.equal(dossierRestaurable({ ...enr(1), v: 0 }, cle, now), false, 'ancien format');
    assert.equal(dossierRestaurable({ ...enr(1), pib: null }, cle, now), false);
    assert.equal(dossierRestaurable(null, cle, now), false);
    assert.equal(dossierRestaurable(enr(1), null, now), false, 'pas de plan');
});

test('normaliserPib : ADSur, ADDeg et Other en liste de blocs par terrain (forme SOFIA brute) ne perdent aucun NOTAM', async () => {
    const { normaliserPib: norm, collectFlat } = await import('../js/notam.js');
    const n = (id) => ({ id, qLine: { traffic: 'V' } });
    const pib = norm({ listnotams: {
        ADDep: { aire_mouvement: [n(1)] }, ADDes: {}, FIR: {},
        ADSur: [{ code: 'LFRV', name: 'VANNES', aire_mouvement: [n(2)], obstacles: [n(3)] },
                { code: 'LFRN', name: 'RENNES', aire_mouvement: [n(4), n(2)] }],
        ADDeg: [{ code: 'LFRD', name: 'DINARD', autres_info: [n(5)] }],
        Other: [],
    } });
    const ids = collectFlat(pib, ['LFRS', 'LFRN']).map(x => x.id).sort();
    assert.deepEqual(ids, [1, 2, 3, 4, 5]);
    assert.deepEqual(pib.listnotams.ADSur.aire_mouvement.map(x => x.id), [2, 4], 'blocs fusionnés par catégorie, sans doublon');
});

import { _search } from '../js/notam.js';

test('_search : la réponse d\'une recherche plus ancienne, arrivée en dernier, n\'écrase pas la plus récente', async () => {
    const fetchAvant = globalThis.fetch, docAvant = globalThis.document;
    globalThis.document = docAvant || { getElementById: () => null };
    let libererAncienne;
    const reponse = (msg) => ({ ok: false, status: 500, json: async () => ({ error: msg }) });
    let appel = 0;
    globalThis.fetch = () => (++appel === 1
        ? new Promise((r) => { libererAncienne = () => r(reponse('ANCIENNE')); })
        : Promise.resolve(reponse('RECENTE')));
    try {
        const body = { innerHTML: '' };
        const p1 = _search(body, ['LFRN', 'LFRV']);
        const p2 = _search(body, ['LFRN', 'LFBD']);
        await p2;
        libererAncienne();
        await p1;
        assert.match(body.innerHTML, /RECENTE/);
    } finally { globalThis.fetch = fetchAvant; globalThis.document = docAvant; }
});

test('_search : actualiser le dossier ne pose pas une seconde fois les écouteurs de la zone des résultats', async () => {
    const fetchAvant = globalThis.fetch, docAvant = globalThis.document;
    globalThis.document = {
        getElementById: () => null, dispatchEvent: () => true, querySelectorAll: () => [], querySelector: () => null,
        createElement: () => ({ style: {}, addEventListener() {} }),
    };
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ listnotams: {} }) });
    try {
        const ecouteurs = [];
        const body = {
            innerHTML: '', addEventListener: (type) => ecouteurs.push(type),
            appendChild() {}, querySelector: () => null, querySelectorAll: () => [],
        };
        await _search(body, ['LFRN', 'LFRV']);
        const apres1 = ecouteurs.length;
        assert.ok(apres1 > 0);
        await _search(body, ['LFRN', 'LFRV']);
        assert.equal(ecouteurs.length, apres1);
    } finally { globalThis.fetch = fetchAvant; globalThis.document = docAvant; }
});

test('SERA.2010 b) : « RWY 04 AND 22 CLSD » et « PISTES 04 ET 22 FERMÉES » ferment les deux seuils', () => {
    const t = Date.parse('2026-12-05T10:00:00Z');
    const mk = (itemE, q = { code23: 'MR', code45: 'XX' }) => ({ itemA: 'LFRV', qLine: q, itemE,
        startValidity: '2026-12-05T07:00:00Z', endValidity: '2026-12-05T18:00:00Z' });
    assert.deepEqual([...pistesFermees([mk('RWY 04 AND 22 CLSD.')], 'LFRV', t)].sort(), ['04', '22']);
    assert.deepEqual([...pistesFermees([mk('RWY 04 AND 22 CLSD.', { code23: 'MR', code45: 'LC' })], 'LFRV', t)].sort(), ['04', '22'], 'code MRLC');
    assert.deepEqual([...pistesFermees([mk('RWY 04/22 AND 08/26 CLSD.')], 'LFRV', t)].sort(), ['04', '08', '22', '26']);
    assert.deepEqual([...pistesFermees([mk('PISTES 04 ET 22 FERMÉES.')], 'LFRV', t)].sort(), ['04', '22']);
});

test('SERA.2010 b) : un texte NOTAM français accentué dans itemE (« PISTE 04/22 FERMÉE ») est reconnu', () => {
    const t = Date.parse('2026-12-05T10:00:00Z');
    const n = { itemA: 'LFRV', qLine: { code23: 'MX', code45: 'XX' }, itemE: 'PISTE 04/22 FERMÉE.',
        startValidity: '2026-12-05T07:00:00Z', endValidity: '2026-12-05T18:00:00Z' };
    assert.deepEqual([...pistesFermees([n], 'LFRV', t)].sort(), ['04', '22']);
});

test('Audit 06/12, P2-17 [R131] : plafond de la requête NOTAM sur la branche la plus haute, pas sur l’altitude de base', async () => {
    const { planFlUpper } = await import('../js/notam.js');
    const { state } = await import('../js/core.js');
    const docAvant = globalThis.document, planAvant = state._lastNavPlan;
    globalThis.document = { getElementById: (id) => (id === 'fp-cruise-alt' ? { value: '2500' } : null) };
    try {
        state._lastNavPlan = null;
        assert.equal(planFlUpper(), 35, 'base 2 500 ft → FL25 + 10');
        state._lastNavPlan = { plan: { legs: [{ cruiseAltFt: 2500 }, { cruiseAltFt: 6500 }, { cruiseAltFt: 3500 }] } };
        assert.equal(planFlUpper(), 75, 'branche à 6 500 ft → FL65 + 10');
    } finally { globalThis.document = docAvant; state._lastNavPlan = planAvant; }
});

test('message d’erreur NOTAM : une panne du service SIA est dite clairement au pilote, en français et en anglais', async () => {
    const { messageErreurNotam } = await import('../js/notam.js');
    const { I18N } = await import('../js/core.js');
    assert.equal(messageErreurNotam('SOFIA HTTP 500', 502, 'fr'), I18N.fr.notamSofiaIndispo);
    assert.equal(messageErreurNotam('SOFIA HTTP 503', 502, 'en'), I18N.en.notamSofiaIndispo);
    assert.equal(messageErreurNotam(null, 502, 'fr'), I18N.fr.notamSofiaIndispo);
    assert.match(I18N.fr.notamSofiaIndispo, /indisponible/);
    assert.match(I18N.en.notamSofiaIndispo, /unavailable/);
    assert.match(I18N.fr.notamSofiaIndispo, /peut-être atteint sa limite.*00:00 UTC.*BRIA/);
    assert.match(I18N.en.notamSofiaIndispo, /may have reached its daily.*00:00 UTC.*BRIA/);
});

test('message d’erreur NOTAM : la limite du jour de SOFIA est expliquée au pilote, avec l’heure de reprise en UTC', async () => {
    const { messageErreurNotam } = await import('../js/notam.js');
    const { I18N } = await import('../js/core.js');
    const { ERREUR_QUOTA_SOFIA } = await import('../worker/index.js');
    assert.equal(messageErreurNotam(ERREUR_QUOTA_SOFIA, 502, 'fr'), I18N.fr.notamSofiaQuota);
    assert.equal(messageErreurNotam(ERREUR_QUOTA_SOFIA, 502, 'en'), I18N.en.notamSofiaQuota);
    assert.match(I18N.fr.notamSofiaQuota, /9 999.*00:00 UTC.*BRIA/);
    assert.match(I18N.en.notamSofiaQuota, /9,999.*00:00 UTC.*BRIA/);
    assert.equal(messageErreurNotam('SOFIA HTTP 400', 502, 'fr'), 'SOFIA HTTP 400', 'une autre erreur 400 reste telle quelle');
});

test('message d’erreur NOTAM : les autres erreurs restent telles quelles', async () => {
    const { messageErreurNotam } = await import('../js/notam.js');
    assert.equal(messageErreurNotam('budget SOFIA épuisé', 502, 'fr'), 'budget SOFIA épuisé');
    assert.equal(messageErreurNotam('SOFIA HTTP 404', 502, 'fr'), 'SOFIA HTTP 404');
    assert.equal(messageErreurNotam('trop de requetes NOTAM, reessayer dans une minute', 429, 'fr'), 'trop de requetes NOTAM, reessayer dans une minute');
    assert.equal(messageErreurNotam(null, 400, 'fr'), 'relais HTTP 400');
});
