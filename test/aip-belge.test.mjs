// AIP belge (skeyes) : lecture des fréquences AD 2.18 et des espaces ENR 2.1, ENR 5.1, AD 2.17, priorité sur
// openAIP en Belgique (regles.md, « AIP belge prioritaire en Belgique »).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
globalThis.indexedDB = undefined;
const { grilleTableau, typeService, frequencesAd218, frequencesUlm, cycleAirac } = await import('../scripts/fetch-freq-be.mjs');
const { coord, arc, limitesLaterales, niveau, limitesVerticales, nomZone } = await import('../scripts/fetch-airspaces-be.mjs');
const { getAirportFreqs, _setSources } = await import('../js/freq-sia.js');
const { _aipBelgePrioritaire, _sansOpenAipBeLu, _expandFileItem } = await import('../js/airspaces.js');
const { paysBeLu, loadTerritoireBeLu, codeBeLu } = await import('../js/territoire-be-lu.js');
const { paysFrontiere, chargerFrontieres, cheminFrontiere } = await import('../scripts/fetch-airspaces-be.mjs');
const { balisesEnr41, pointsVfrAd2 } = await import('../scripts/fetch-radio-be.mjs');
const { typeSport } = await import('../scripts/fetch-airspaces-be.mjs');
const { applyBeLayer, verifyBeLayer } = await import('../scripts/lib/sia-navaids.mjs');
const territoire = await loadTerritoireBeLu();

test('cycle AIRAC : « valid from 26 NOV 2026 » → 2026-11-26', () => {
    assert.equal(cycleAirac('<p>AIRAC AMDT, valid from 26 NOV 2026</p>'), '2026-11-26');
    assert.equal(cycleAirac('<p>sans date</p>'), null);
});

test('grilleTableau : cellules fusionnées recopiées dans chaque case couverte', () => {
    const g = grilleTableau('<table><tbody><tr><td rowspan="2">TWR</td><td>Charleroi Tower</td></tr><tr><td>Charleroi Ground</td></tr></tbody></table>');
    assert.deepEqual(g, [['TWR', 'Charleroi Tower'], ['TWR', 'Charleroi Ground']]);
});

test('typeService : l\'indicatif passe avant la cellule de service fusionnée', () => {
    assert.equal(typeService('TWR', 'Charleroi Ground'), 'GND');
    assert.equal(typeService('TWR', 'Charleroi Tower'), 'TWR');
    assert.equal(typeService('APP', 'Brussels Approach'), 'APP');
    assert.equal(typeService('A/G', 'Büllingen Radio'), 'A/A');
    assert.equal(typeService('VDF', 'Charleroi Homer'), 'VDF');
    assert.equal(typeService('ATIS', 'Charleroi ATIS'), 'ATIS');
    assert.equal(typeService('Rescue', 'operations'), '', 'service sans type : non repris');
});

test('AD 2.18 [R140] : bande VHF seule, 121.500 écartée, format XXX.YYY, sans doublon', () => {
    const html = 'EBXX AD 2.18 <table><tbody>'
        + '<tr><td>TWR</td><td>Test Tower</td><td>121.305</td><td>H24</td><td>NIL</td></tr>'
        + '<tr><td>TWR</td><td>Test Tower</td><td>121.5 257.800</td><td>H24</td><td></td></tr>'
        + '<tr><td>TWR</td><td>Test Tower</td><td>121.305</td><td>H24</td><td></td></tr>'
        + '<tr><td>APP</td><td>Test Approach</td><td>133.13</td><td>NIL</td><td></td></tr>'
        + '</tbody></table> AD 2.19';
    assert.deepEqual(frequencesAd218(html).map(f => `${f.type} ${f.value}`), ['TWR 121.305', 'APP 133.130']);
    assert.equal(frequencesAd218(html)[0].rem, null, 'NIL → null');
    const bornes = 'EBXX AD 2.18 <table><tbody><tr><td>TWR</td><td>Test Tower</td><td>117.975 118.000 136.975 137.000</td><td>H24</td><td>NIL</td></tr></tbody></table> AD 2.19';
    assert.deepEqual(frequencesAd218(bornes).map(f => f.value), ['118.000', '136.975']);
});

test('terrain ULM : fréquence lue dans « Basic Information »', () => {
    const f = frequencesUlm('<p>Basic Information ”Büllingen Radio” - 118.98 (8.33 KHZ CH) - INFO only, no ATC</p>');
    assert.deepEqual(f.map(x => `${x.type} ${x.name} ${x.value}`), ['A/A Büllingen Radio 118.980']);
});

test('R140 : getAirportFreqs, terrain belge ou luxembourgeois, AIP belge seule ; sans publication, aucune fréquence', () => {
    _setSources({ airports: {} }, { airports: {}, services: {} }, null, null, {
        airac: '2026-11-26',
        airports: { EBCI: [
            { type: 'APP', name: 'Charleroi Approach', value: '133.130' },
            { type: 'TWR', name: 'Charleroi Tower', value: '121.305' },
            { type: 'VDF', name: 'Charleroi Homer', value: '133.130' },
        ] },
    });
    const ci = getAirportFreqs('EBCI', [{ freq: 999, name: 'OPENAIP', type: 'TWR' }]);
    assert.equal(ci.source, 'aip-be');
    assert.deepEqual(ci.freqs.map(f => `${f.type} ${f.freq}`), ['APP 133.13', 'TWR 121.305'], 'radiogoniomètre écarté');
    assert.equal(ci.freqs.every(f => f.primary), true);
    assert.deepEqual(getAirportFreqs('EBMB', [{ freq: 123.5, name: 'X', type: 'A/A' }]), { source: 'aip-be', recoupe: null, freqs: [] });
    assert.deepEqual(getAirportFreqs('ELNT', [{ freq: 123.5, name: 'X', type: 'A/A' }]).freqs, []);
    _setSources(null, null, null);
});

test('coordonnées, niveaux et noms de l\'AIP belge', () => {
    assert.deepEqual(coord('505311N 0042013E'), [4.33694, 50.88639]);
    assert.deepEqual(niveau('FL 0 95'), [95, 6], 'espace parasite de l\'AIP');
    assert.deepEqual(niveau('2 500 FT AMSL'), [2500, 1]);
    assert.deepEqual(niveau('1 500 FT AGL'), [1500, 1, 1]);
    assert.deepEqual(niveau('GND'), [0, 1]);
    assert.deepEqual(niveau('UNL'), [999, 6]);
    assert.deepEqual(limitesVerticales('FL 195 / 4 500 FT AMSL'), { up: [195, 6], lo: [4500, 1] });
    assert.equal(nomZone('LIÈGE TMA ONE (1)'), 'LIEGE TMA 1');
    assert.equal(nomZone('BRUSSELS CTA EAST FOUR A'), 'BRUSSELS CTA EAST 4A');
    assert.equal(nomZone('EBR04 - ELSENBORN 01'), 'EB-R04 ELSENBORN 01');
    assert.equal(nomZone('EBR04 ELSENBORN 01'), 'EB-R04 ELSENBORN 01');
    assert.equal(nomZone('EBR05A HELCHTEREN'), 'EB-R05A HELCHTEREN');
    for (const [brut, nom] of [['TSA27A LEGLISE', 'TSA27A - LEGLISE'], ['TSA27A - LEGLISE', 'TSA27A - LEGLISE'], ['TRA NA TRA NORTH ALPHA', 'TRA NA - TRA NORTH ALPHA'],
        ['TRA/TSA N1 BRUSSELS AREA', 'TRA/TSA N1 - BRUSSELS AREA'], ['CBA1LZ CROSS BORDER AREA LOW FBZ', 'CBA1LZ - CROSS BORDER AREA LOW FBZ']]) assert.equal(nomZone(brut), nom);
});

test('limites latérales : arcs (« centred on », « centred at », « then a clockwise arc … - Q »), cercle', () => {
    const anvers = limitesLaterales('511606N 0041600E - 511606N 0043737E - 511005N 0044746E - 510432N 0041845E - an arc of circle, 8 NM radius, centred at 511107N 0042600E and traced clockwise to 511606N 0041600E.');
    assert.ok(anvers && anvers.anneau.length > 10, 'arc tracé, pas son centre pris pour un sommet');
    assert.equal(anvers.anneau.some(([x, y]) => x === 4.43333 && y === 51.18528), false);
    const r17 = limitesLaterales('510907N 0024349E - 511015N 0023959E then a clockwise arc radius 2.5 NM centered on 510919N 0024340E - 511055N 0024645E - 511008N 0024631E - 510907N 0024349E.');
    assert.ok(r17 && r17.anneau.length > 8);
    const c = limitesLaterales('A circle, 3 NM radius, centred on 505311N 0042013E');
    assert.equal(c.anneau.length, 73);
    assert.equal(limitesLaterales('505311N 0042013E - an arc of circle with an unknown wording - 505000N 0042000E'), null,
        'tournure inconnue : zone refusée plutôt que fausse');
    const fr = limitesLaterales('511245N 0035029E along border BELGIUM_NETHERLANDS - 512220N 0042538E - 512000N 0040000E');
    assert.deepEqual(fr.frontieres, [{ apres: 0, nom: 'BELGIUM-NETHERLANDS' }]);
});

test('arc : sens horaire et antihoraire autour du centre', () => {
    const centre = [4, 50], debut = [4, 50.1], fin = [4.155, 50];
    const h = arc(debut, centre, 6, fin, true), ah = arc(debut, centre, 6, fin, false);
    assert.ok(h.length < ah.length, 'quart de tour en sens horaire, trois quarts dans l\'autre sens');
    assert.ok(h.every(([x]) => x > 4), 'sens horaire : côté est');
});

test('AIP Belgique ENR 2.1 [R138] : l\'AIP belge écarte ses doubles openAIP, garde les voisins et les zones non reprises', () => {
    const carre = (x, y, d = 0.1) => ({ t: 1, c: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
    const be = (n, ty, g) => Object.assign(_expandFileItem({ i: n, n, ty, lo: [0, 1], up: [2500, 1], g }), { _sia: true, _be: true });
    const oa = (n, ty, g) => _expandFileItem({ i: n, n, ty, lo: [0, 1], up: [2500, 1], g });
    const items = [
        be('ANTWERPEN CTR', 4, carre(4.3, 51.1)),
        be('EB-R41A LAGLAND-ARLON', 15, carre(5.6, 49.65)),
        be('LUXEMBOURG TMA 1B', 5, carre(5.8, 49.8)),
        oa('ANTWERP CTR', 4, carre(4.31, 51.11)),
        oa('EB-R41 LAGLAND ARLON', 1, carre(5.61, 49.66)),
        oa('LUXEMBOURG TMA 4', 7, carre(6.1, 49.5)),
        oa('MAASTRICHT CTR', 4, carre(5.7, 50.9)),
        oa('TSA27A LEGLISE', 1, carre(5.6, 49.65)),
        oa('HTA12B SINT-TRUIDEN HELICOPTER TRAINING AREA', 1, carre(4.31, 51.11)),
    ];
    const noms = _aipBelgePrioritaire(items).filter(z => !z._be).map(z => z.name);
    assert.deepEqual(noms, ['LUXEMBOURG TMA 4', 'MAASTRICHT CTR', 'TSA27A LEGLISE', 'HTA12B SINT-TRUIDEN HELICOPTER TRAINING AREA']);
    assert.equal(_aipBelgePrioritaire(items.filter(z => !z._be)).length, 6, 'sans données belges, rien n\'est écarté');
});

test('données : data/be-airspaces.json au cycle de data/freq-be.json, identifiants uniques, contours fermés', () => {
    const z = JSON.parse(fs.readFileSync(new URL('../data/be-airspaces.json', import.meta.url), 'utf8'));
    const f = JSON.parse(fs.readFileSync(new URL('../data/freq-be.json', import.meta.url), 'utf8'));
    assert.match(z.airac, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(z.airac, f.airac, 'mêmes cycle et paquet pour zones et fréquences');
    const ids = z.items.map(i => i.i);
    assert.equal(new Set(ids).size, ids.length);
    for (const it of z.items) {
        const r = it.g.c[0];
        assert.deepEqual(r[0], r[r.length - 1], `${it.n} : contour fermé`);
        assert.ok(it.up && it.lo, `${it.n} : limites verticales`);
    }
    for (const fs_ of Object.values(f.airports).flat()) assert.match(fs_.value, /^1[1-3]\d\.\d{3}$/, 'format XXX.YYY');
});

const { pistesAd212, oppose, revetement } = await import('../scripts/fetch-runways-be.mjs');
const { _importForTests: _pistesBe, getBeRunways, beThresholds, bePistesSansPosition } = await import('../js/runways-be.js');

test('pistes AD 2.12 : QFU opposé et revêtement', () => {
    assert.equal(oppose('05L'), '23R');
    assert.equal(oppose('14'), '32');
    assert.equal(oppose('36'), '18');
    assert.equal(revetement('5 700 KG GRASS'), 'non revêtue');
    assert.equal(revetement('PCN 34 CONC / ASPH'), 'revêtue');
});

test('pistes AD 2.12 : trois lignes par QFU, seuils lus quand l\'AIP les publie, absents sinon', () => {
    const ligne = (d, brg, dims, surf, thr, fin, elev) =>
        `<tr><td rowspan="3">${d}</td><td rowspan="3">${brg}</td><td rowspan="3">${dims}</td><td rowspan="3">${surf}</td><td>${thr}</td><td rowspan="3">${elev}</td></tr><tr><td>${fin}</td></tr><tr><td>146 FT</td></tr>`;
    const html = `<h4>AD 2.12</h4><table><tbody>${ligne('08', '076.51°', '3 200 x 45', 'CONC', '511149.85N 0025124.68E', '511211.69N 0025349.97E', 'THR 7.0 FT')
        + ligne('26', '256.51°', '3 200 x 45', 'CONC', '511208.57N 0025329.18E', '511147.57N 0025109.54E', 'THR 4.4 FT')}</tbody></table><h4>AD 2.13</h4>`;
    const [p] = pistesAd212(html, 'EBOS');
    assert.equal(p.d, '08/26');
    assert.equal(p.len, 3200);
    assert.equal(p.wid, 45);
    assert.equal(p.surf, 'revêtue');
    assert.equal(p.main, true);
    assert.ok(Math.abs(p.t1.lat - 51.19718) < 1e-4 && Math.abs(p.t2.lon - 2.89144) < 1e-4);
    assert.equal(p.t1.altFt, 7);
    const herbe = pistesAd212(`<h4>AD 2.12</h4><table><tbody>${ligne('05L', '055°', '600 x 42', 'GRASS', '', '', '')}${ligne('23R', '235°', '600 x 42', 'GRASS', '', '', '')}</tbody></table>`, 'EBSH');
    assert.equal(herbe[0].d, '05L/23R');
    assert.equal(herbe[0].t1.lat, null, 'pas de seuil inventé');
});

test('pistes belges : seuils ni publiés ni relevés → aucune piste dessinée ; EBOS garde ses seuils', () => {
    _pistesBe({ EBXX: [{ d: '05/23', len: 600, t1: { id: '05', lat: null, lon: null }, t2: { id: '23', lat: null, lon: null } }] });
    assert.deepEqual(beThresholds('EBXX'), []);
    assert.equal(bePistesSansPosition('EBXX'), true);
    const d = JSON.parse(fs.readFileSync(new URL('../data/be-runways.json', import.meta.url), 'utf8'));
    _pistesBe(d.items);
    assert.equal(beThresholds('EBOS').length, 1);
    assert.equal(bePistesSansPosition('EBOS'), false);
    assert.equal(getBeRunways('EBOS')[0].releve, undefined, 'seuils publiés par l\'AIP : pas de relevé');
    assert.equal(getBeRunways('LFRV'), null, 'terrain français : pas de données belges');
    assert.ok(beThresholds('ELLX').length, 'Luxembourg compris');
});

test('EBSH : seuils relevés sur photo satellite, cohérents avec l\'AD 2.12 (longueur, cap vrai) et signalés', async () => {
    const { RELEVES_SATELLITE } = await import('../scripts/fetch-runways-be.mjs');
    const d = JSON.parse(fs.readFileSync(new URL('../data/be-runways.json', import.meta.url), 'utf8'));
    _pistesBe(d.items);
    const rad = Math.PI / 180;
    assert.equal(getBeRunways('EBSH').length, 4);
    for (const p of getBeRunways('EBSH')) {
        assert.equal(p.releve, 'satellite', `${p.d} signalée comme relevée`);
        assert.deepEqual([p.t1.lat, p.t1.lon], RELEVES_SATELLITE.EBSH[p.t1.id]);
        const dN = (p.t2.lat - p.t1.lat) * 111195, dE = (p.t2.lon - p.t1.lon) * 111195 * Math.cos(p.t1.lat * rad);
        assert.ok(Math.abs(Math.hypot(dN, dE) - p.len) < 15, `${p.d} : longueur ${Math.round(Math.hypot(dN, dE))} m, AIP ${p.len} m`);
        const cap = (Math.atan2(dE, dN) / rad + 360) % 360;
        assert.ok(Math.abs(cap - p.brg) < 2, `${p.d} : cap ${cap.toFixed(1)}°, AIP ${p.brg}°`);
    }
    assert.equal(beThresholds('EBSH').length, 4);
    assert.equal(bePistesSansPosition('EBSH'), false);
});

test('R142 : contour Belgique-Luxembourg (GISCO et mer de la FIR de Bruxelles)', () => {
    assert.ok(territoire?.items?.length >= 3);
    assert.equal(paysBeLu(50.85, 4.35, territoire), 'BE', 'Bruxelles');
    assert.equal(paysBeLu(51.22, 4.40, territoire), 'BE', 'Anvers');
    assert.equal(paysBeLu(49.61, 6.13, territoire), 'LU', 'Luxembourg');
    assert.equal(paysBeLu(51.30, 2.60, territoire), 'BE', 'mer du Nord, FIR de Bruxelles');
    assert.equal(paysBeLu(50.85, 5.69, territoire), null, 'Maastricht');
    assert.equal(paysBeLu(50.63, 3.06, territoire), null, 'Lille');
    assert.equal(paysBeLu(50.77, 6.08, territoire), null, 'Aix-la-Chapelle');
    assert.equal(codeBeLu('EBCI'), true);
    assert.equal(codeBeLu('ellx'), true);
    assert.equal(codeBeLu('LFQQ'), false);
});

test('[R142] : aucun espace openAIP en Belgique ni au Luxembourg, voisins gardés', () => {
    const carre = (x, y, d = 0.1) => ({ t: 1, c: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
    const be = (n, ty, g) => Object.assign(_expandFileItem({ i: n, n, ty, lo: [0, 1], up: [2500, 1], g }), { _sia: true, _be: true });
    const oa = (n, ty, g) => _expandFileItem({ i: n, n, ty, lo: [0, 1], up: [2500, 1], g });
    const items = [
        be('TSA27A - LEGLISE', 15, carre(5.6, 49.8)),
        oa('TSA27A LEGLISE', 1, carre(5.6, 49.8)),
        oa('SPA PJE', 28, carre(5.85, 50.48)),
        oa('LUXEMBOURG TMA 1+5', 7, { t: 1, c: [[[5.73, 49.3], [6.5, 49.3], [6.5, 49.55], [5.73, 49.55], [5.73, 49.3]]] }),
        oa('MAASTRICHT CTR', 4, carre(5.7, 50.85)),
        oa('CTR LILLE', 4, carre(3.0, 50.55)),
        oa('EHTSA 23 MARGRATEN (NOTAM)', 9, carre(5.8, 50.8)),
    ];
    const noms = _sansOpenAipBeLu(items, territoire).map(z => z.name);
    assert.deepEqual(noms, ['TSA27A - LEGLISE', 'MAASTRICHT CTR', 'CTR LILLE', 'EHTSA 23 MARGRATEN (NOTAM)']);
    assert.deepEqual(_sansOpenAipBeLu(items, null).map(z => z.name), ['TSA27A - LEGLISE'], 'sans contour, aucun espace openAIP');
});

test('R144 : frontières des espaces belges suivies sur le SIA ou GISCO, jamais openAIP', () => {
    assert.equal(paysFrontiere('Belgian-Dutch'), 'BE-NL');
    assert.equal(paysFrontiere('BELGIUM_GERMANY'), 'BE-DE');
    assert.equal(paysFrontiere('French-Luxembourg'), 'FR-LU');
    const lignes = chargerFrontieres();
    assert.ok(lignes.some(l => l.sia && l.paire === 'BE-FR'));
    assert.ok(lignes.some(l => !l.sia && l.pays === 'BE'));
    const fr = cheminFrontiere(coord('493247N 0054907E'), coord('494738N 0054729E'), 'Belgian-Luxembourg', lignes);
    assert.ok(Array.isArray(fr) && fr.length > 3, 'frontière belgo-luxembourgeoise suivie');
    assert.equal(cheminFrontiere(coord('505311N 0042013E'), coord('505000N 0043000E'), 'Belgian-Dutch', lignes), null, 'points loin de la frontière');
    const src = fs.readFileSync(new URL('../scripts/fetch-airspaces-be.mjs', import.meta.url), 'utf8');
    assert.equal(/airspaces[\/'", ]+cells/.test(src), false, 'plus de lecture des cellules openAIP');
});

test('R138 : data/be-airspaces.json reprend les zones militaires de l\'ENR 5.2', () => {
    const z = JSON.parse(fs.readFileSync(new URL('../data/be-airspaces.json', import.meta.url), 'utf8'));
    const noms = z.items.map(i => i.n);
    for (const n of ['TSA27A - LEGLISE', 'TRA/TSA S5 - NEUFCHATEAU AREA', 'LFA06 - ARDENNES 06', 'HTA12B - SINT-TRUIDEN HELICOPTER TRAINING AREA']) {
        assert.ok(noms.includes(n), n);
    }
    assert.ok(noms.some(n => /^ELTSA/.test(n)), 'TSA luxembourgeoises');
    assert.match(z.source, /ENR 5\.2/);
    for (const n of ['ZUTENDAAL', 'SPA', 'USELDANGE GLIDER SECTOR NORTH', 'LOW FLYING AREA GOLF 5 EAST', 'SINT-TRUIDEN ATZ', 'NAMUR ATZ', 'KLEINE-BROGEL CTR 2', 'LUXEMBOURG TMA 2A', 'BEAUVECHAIN CLIMB-OUT SECTOR 1']) {
        assert.ok(noms.includes(n), n);
    }
    assert.ok(!noms.includes('LUXEMBOURG TMA 3'), 'TMA 3 de Luxembourg : celle du SIA');
    assert.equal(z.items.find(i => i.n === 'SINT-TRUIDEN ATZ').ty, 6);
});

test('R138 : nature des sites sportifs de l\'ENR 5.5', () => {
    assert.equal(typeSport('Parachuting'), 1);
    assert.equal(typeSport('Glider activity. Glider towing.'), 14);
    assert.equal(typeSport('Training area for free manned balloons.'), 2);
});

test('R143 : points de report VFR des AD 2.22 (tableau et texte)', () => {
    const tete = '<table><thead><tr><th>Name</th><th>Associated landmark</th><th>Position</th></tr></thead><tbody>';
    const html = tete + '<tr><td>NW</td><td>railway station of Obaix-Buzet</td><td>503210N 0042148E</td></tr></tbody></table>'
        + '<p>report 5 NM inbound reporting point DADDI (505121.74N 0030522.97E) or TURBI (505343.72N 0031035.61E) at 1 500 FT</p>'
        + '<p>Due to traffic at LFAK (510200N 0023300E)</p>';
    assert.deepEqual(pointsVfrAd2(html, 'EBCI'), [
        ['NW', 50.53611, 4.36333, 'BE', 'EBCI · railway station of Obaix-Buzet'],
        ['DADDI', 50.85604, 3.08971, 'BE', 'EBCI'],
        ['TURBI', 50.89548, 3.17656, 'BE', 'EBCI'],
    ]);
    assert.equal(pointsVfrAd2(tete + '<tr><td>ALPHA</td><td>Church</td><td>494138N 0060407E</td></tr></tbody></table>', 'ELLX')[0][3], 'LU');
    const couche = JSON.parse(fs.readFileSync(new URL('../data/be-radio-layer.json', import.meta.url), 'utf8'));
    for (const n of ['ALBER', 'LONDI', 'ROMEO', 'MERSA']) assert.ok(couche.vrps.some(v => v[0] === n), n);
});

test('[R143] : balises de l\'ENR 4.1 et points radio sans openAIP en Belgique ni au Luxembourg', () => {
    const html = '<table><tbody><tr><td>Brussels DVOR / DME (2°E/2025)</td><td>BUB</td><td>114.600 MHZ ( CH 93X)</td><td>H24</td><td>505408N 0043217E</td><td>200 FT AMSL</td><td>DOC : 100 NM - FL 500</td></tr>'
        + '<tr><td>Liège DME</td><td>LIE</td><td>CH 85Y</td><td>H24</td><td>504203N 0053258E</td><td>700 FT</td><td>DOC : 40 NM - FL 250</td></tr></tbody></table>';
    const b = balisesEnr41(html);
    assert.deepEqual(b.map(x => [x.k, x.ident, x.f, x.n, x.r]), [['vor-dme', 'BUB', 114.6, 'BRUSSELS', 100], ['dme', 'LIE', null, 'LIEGE', 40]]);
    const rp = {
        navaids: [[1, 'ONO', 50.5, 4.5, 110, 2], [1, 'EHV', 51.448, 5.375, 117.2, 2], ['vor-dme', 'CMB', 50.228, 3.15, 112.6, 2, null]],
        vrps: [['ALBER', 51.238, 4.5, 'BE'], ['X', 49.6, 6.1, ''], ['VRP FR', 50.5, 3.0, 'FR'], ['NL1', 51.5, 5.5, 'NL']],
    };
    const vrps = [['NW', 50.53611, 4.36333, 'BE', 'EBCI · gare']];
    applyBeLayer(rp, { airac: '2026-11-26', navaids: b, vrps }, territoire, paysBeLu);
    assert.deepEqual(rp.navaids.map(n => n[1]), ['EHV', 'CMB', 'BUB', 'LIE']);
    assert.deepEqual(rp.vrps.map(v => v[0]), ['VRP FR', 'NL1', 'NW']);
    assert.equal(verifyBeLayer(rp, { navaids: b, vrps }, territoire, paysBeLu), null);
    assert.match(verifyBeLayer(rp, { navaids: b, vrps: [] }, territoire, paysBeLu), /openAIP/, 'point belge absent de la couche de l\'AIP');
    assert.match(verifyBeLayer({ navaids: [[1, 'ONO', 50.5, 4.5]], vrps: [] }, { navaids: [] }, territoire, paysBeLu), /openAIP/);
    const fichier = JSON.parse(fs.readFileSync(new URL('../data/radio-points.json', import.meta.url), 'utf8'));
    const couche = JSON.parse(fs.readFileSync(new URL('../data/be-radio-layer.json', import.meta.url), 'utf8'));
    assert.equal(verifyBeLayer(fichier, couche, territoire, paysBeLu), null, 'data/radio-points.json');
});
