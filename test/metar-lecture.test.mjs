import test from 'node:test';
import assert from 'node:assert/strict';
import { lireMetar, lireTemps } from '../js/metar-lecture.js';
import { EN } from '../js/metar-lecture-en.js';

const sens = (msg) => Object.fromEntries(lireMetar(msg).groupes.map(g => [g.code, g.sens.replace(/\u00A0/g, ' ')]));
const bilan = (msg) => lireMetar(msg).bilan.map(l => l.replace(/\u00A0/g, ' '));

test('METAR collé : chaque groupe du message du guide est traduit', () => {
    const r = sens('LFPB 201330Z 24010G20KT 9999 FEW025 18/12 Q1015 NOSIG=');
    assert.equal(r['201330Z'], 'Observation du 20 à 13 h 30 UTC');
    assert.equal(r['24010G20KT'], 'Vent du 240° à 10 nœuds, rafales à 20 nœuds');
    assert.equal(r['9999'], 'Visibilité de 10 km ou plus');
    assert.equal(r.FEW025, 'Nuages peu nombreux (1 à 2 octas) à 2 500 ft');
    assert.equal(r['18/12'], 'Température 18 °C, point de rosée 12 °C');
    assert.equal(r.Q1015, 'QNH 1015 hPa');
});

test('METAR collé : le plafond vient de l\'observation, jamais de la tendance', () => {
    const msg = 'METAR LFRB 041530Z AUTO 30025G40KT 2500 -RA BKN008 OVC015 09/08 Q0988 TEMPO 1500 RA BKN004=';
    assert.deepEqual(bilan(msg), ["Plafond : 800 ft au-dessus de l'aérodrome", "Écart entre température et point de rosée : 1 °C, l'air est presque saturé"]);
    assert.deepEqual(bilan('LFRB 041530Z 30005KT 9999 SCT020 10/02 Q1020 BECMG OVC005'), ['Plafond : aucune couche fragmentée ou couverte signalée', 'Écart entre température et point de rosée : 8 °C']);
    assert.deepEqual(bilan('LFRB 041530Z 30005KT 9999 OVC/// 10/02 Q1020')[0], 'Plafond : signalé, hauteur non mesurée');
    assert.deepEqual(bilan('LFRB 041530Z 30005KT 9999 BKN008 OVC/// 10/02 Q1020')[0], "Plafond : 800 ft au-dessus de l'aérodrome");
    assert.deepEqual(bilan('LFRB 041530Z 30005KT 0100 FG VV/// 10/10 Q1020')[0], 'Plafond : signalé, hauteur non mesurée');
});

test('METAR collé : vent variable, calme, températures négatives, visibilité directionnelle, RVR', () => {
    const r = sens('LFMN 041530Z 24010KT 210V270 8000 2000NE R04L/P1500N R22/0600V1000U M01/M06 Q0994');
    assert.equal(r['24010KT 210V270'], 'Vent du 240° à 10 nœuds, direction variable entre 210° et 270°');
    assert.equal(r['8000'], 'Visibilité de 8 km');
    assert.equal(r['2000NE'], 'Visibilité réduite à 2 000 m vers le nord-est');
    assert.equal(r['R04L/P1500N'], 'Portée visuelle de piste 04L : supérieure à 1 500 m, stable');
    assert.equal(r['R22/0600V1000U'], 'Portée visuelle de piste 22 : entre 600 et 1 000 m, en hausse');
    assert.equal(r['M01/M06'], 'Température −1 °C, point de rosée −6 °C');
    assert.equal(r.Q0994, 'QNH 994 hPa');
    assert.equal(sens('LFMN 041530Z 00000KT CAVOK 10/05 Q1020')['00000KT'], 'Vent calme');
    assert.equal(sens('LFMN 041530Z VRB01KT CAVOK 10/05 Q1020').VRB01KT, 'Vent de direction variable à 1 nœud');
});

test('METAR collé : temps présent en français, le signe porte sur la précipitation', () => {
    const cas = {
        '-RA': 'Pluie faible', RA: 'Pluie modérée', '+SHRA': 'Averses de pluie fortes', '-RADZ': 'Pluie et bruine faibles',
        '+TSRA': 'Orage avec pluie forte', TS: 'Orage sans précipitation au sol', VCTS: 'Orage au voisinage du terrain, pas sur le terrain',
        VCSH: 'Averses au voisinage du terrain, pas sur le terrain', FZFG: 'Brouillard givrant', '-FZRA': 'Pluie faible qui gèle au contact',
        BCFG: 'Bancs de brouillard', MIFG: 'Brouillard mince, au ras du sol', BR: 'Brume', BLSN: 'Neige soulevée par le vent, à 2 m du sol ou plus',
        '+FC': 'Tornade ou trombe marine',
    };
    for (const [code, attendu] of Object.entries(cas)) assert.equal(lireTemps(code), attendu, code);
    for (const faux of ['', 'SH', 'XX', 'RAX', '+']) assert.equal(lireTemps(faux), null, faux);
});

test('METAR collé : un groupe inconnu est annoncé comme tel, les remarques ne sont pas décodées', () => {
    const r = lireMetar('KJFK 041551Z 1 1/2SM ABC12 BKN030CB 12/08 A2992 RMK AO2 SLP132');
    const par = Object.fromEntries(r.groupes.map(g => [g.code, g]));
    assert.equal(par.ABC12.inconnu, true);
    assert.match(par['1 1/2SM'].sens, /2\u00A0414 m environ/);
    assert.match(par.BKN030CB.sens, /cumulonimbus/);
    assert.match(par.A2992.sens, /QNH 1013 hPa/);
    assert.equal(r.groupes.at(-1).code, 'RMK');
    assert.equal(lireMetar('LFPB 991399Z 24010KT').groupes[1].inconnu, true);
});

test('nuages convectifs sans quantité ni hauteur : ///TCU et //////CB sont lus', () => {
    assert.match(lireMetar('LFLY 211300Z AUTO VRB02KT 7000 -RA OVC025/// ///TCU 07/06 Q1011').groupes.find(g => g.code === '///TCU').sens, /^Cumulus bourgeonnants/);
    assert.match(lireMetar('LFLY 211300Z AUTO 9999 //////CB 07/06 Q1011').groupes.find(g => g.code === '//////CB').sens, /^Cumulonimbus/);
});

test('METAR collé : champ vide, TAF et texte quelconque sont refusés avec leur motif', () => {
    assert.equal(lireMetar('  ').motif, 'vide');
    assert.equal(lireMetar('TAF LFPB 201100Z 2012/2112 24010KT 9999').motif, 'taf');
    assert.equal(lireMetar('LFPB 201100Z 2012/2112 24010KT 9999').motif, 'taf');
    assert.equal(lireMetar('bonjour').motif, 'illisible');
});

test('METAR collé : vrais messages français, aucun groupe inconnu', () => {
    for (const msg of [
        'METAR LFRS 201400Z AUTO 22008KT 190V260 9999 NSC 14/08 Q1019 NOSIG=',
        'LFPG 201400Z 25012KT 4000 -DZ BR FEW003 BKN006 OVC012 10/09 Q1008 BECMG FM1500 TL1600 9999 NSW NSC',
        'LFBO 201400Z AUTO /////KT //// // ////// 14/// Q1019',
        'SPECI LFML 201412Z 32030G45KT CAVOK 12/M03 Q1005 WS ALL RWY',
        'LFLL 201400Z AUTO 18015KT 9999 -TSRA SCT030 BKN045 ///CB 18/15 Q1010 RERA TEMPO 3000 TSRA'.replace('///CB', '//////CB'),
    ]) assert.deepEqual(lireMetar(msg).groupes.filter(g => g.inconnu).map(g => g.code), [], msg);
});

test('METAR collé, en anglais : mêmes groupes, mêmes valeurs, aucun mot français', () => {
    const lire = (msg) => lireMetar(msg, EN);
    const r = Object.fromEntries(lire('LFMN 041530Z 24010G20KT 210V270 8000 2000NE R22/0600V1000U -RA BKN012CB M01/M06 Q0994 TEMPO 1500 +TSRA').groupes.map(g => [g.code, g.sens]));
    assert.equal(r['041530Z'], 'Observation on day 4 at 15:30 UTC');
    assert.equal(r['24010G20KT 210V270'], 'Wind from 240° at 10 knots, gusting 20 knots, direction varying between 210° and 270°');
    assert.equal(r['2000NE'], 'Visibility reduced to 2,000 m to the north-east');
    assert.equal(r['R22/0600V1000U'], 'Runway 22 visual range: between 600 and 1,000 m, rising');
    assert.equal(r['-RA'], 'Light rain');
    assert.equal(r.BKN012CB, 'Broken clouds (5 to 7 oktas) at 1,200 ft, cumulonimbus: thunderstorm clouds');
    assert.equal(r['M01/M06'], 'Temperature −1 °C, dew point −6 °C');
    assert.equal(r['+TSRA'], 'Thunderstorm with heavy rain');
    assert.deepEqual(lire('LFRB 041530Z 30025KT 2500 BKN008 09/08 Q0988 TEMPO BKN004').bilan, ['Ceiling: 800 ft above the aerodrome', 'Gap between temperature and dew point: 1 °C, the air is almost saturated']);
    for (const [code, attendu] of Object.entries({ VCSH: 'Showers in the vicinity, not at the aerodrome', FZFG: 'Freezing fog', '-FZRA': 'Light freezing rain', '+FC': 'Tornado or waterspout' })) assert.equal(lireTemps(code, EN), attendu, code);
    assert.equal(lireMetar('LFPB 201330Z 24010KT CAVOK 18/12 Q1015').groupes[2].sens.startsWith('Vent du 240°'), true);
});
