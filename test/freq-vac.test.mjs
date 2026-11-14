import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { frequencesEntete, lignesEntete, LECTURES_A_LA_MAIN } from '../scripts/lib/vac-freq.mjs';

const lire = (f) => JSON.parse(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'));
const valeurs = (lignes) => frequencesEntete(lignes).map(f => `${f.type} ${f.value}`);

describe('En-tête d\'une carte VAC : fréquences lues', () => {
    test('terrain en auto-information : « A/A : 123.500 », aussi écrit « 123.5 »', () => {
        assert.deepEqual(frequencesEntete(['APP  : NIL', 'TWR : NIL', 'A/A : 123.500']), [{ type: 'A/A', name: '', value: '123.500', rem: '' }]);
        assert.deepEqual(valeurs(['APP  : NIL', 'TWR : NIL', 'A/A   : 123.5']), ['A/A 123.500']);
        assert.deepEqual(frequencesEntete(['APP : NIL', 'TWR : NIL', 'A/A : 119.510 (FR seulement /only)']),
            [{ type: 'A/A', name: '', value: '119.510', rem: 'FR seulement/only' }]);
        assert.deepEqual(valeurs(['APP : NIL', 'TWR : NIL', 'A/A (122.005) FR seulement/only']), ['A/A 122.005'], 'sans deux-points');
    });

    test('AFIS avec repli en auto-information : les deux lignes, la remarque « Absence ATS » gardée', () => {
        assert.deepEqual(frequencesEntete(['AFIS : 122.605 (voir/see TXT 01)', 'Absence ATS : A/A (122.605)  FR seulement/only.']), [
            { type: 'AFIS', name: '', value: '122.605', rem: 'voir/see TXT 01' },
            { type: 'A/A', name: '', value: '122.605', rem: 'Absence ATS · FR seulement/only' },
        ]);
        assert.deepEqual(valeurs(['AFIS : 123.005.', 'Absence AFIS A/A (123.005) FR seulement /only.  STAP : hors /out HOR ATS : 123.005 (voir / see TXT)']),
            ['AFIS 123.005', 'A/A 123.005'], 'point de fin de phrase et étiquette sans deux-points');
    });

    test('plusieurs services sur une ligne, point final collé à la fréquence', () => {
        assert.deepEqual(valeurs(['ATIS/V : 125.030       01 60 17 97 94', 'TWR : 118.605', 'GND (SOL) : 122.130. Absence ATS : A/A (118.605) FR seulement /only']),
            ['ATIS 125.030', 'TWR 118.605', 'GND 122.130', 'A/A 118.605']);
        assert.deepEqual(valeurs(['TWR : 118.655 - 119.400 (s)  GND (SOL) : 121.655 - 119.400 (s)']),
            ['TWR 118.655', 'TWR 119.400', 'GND 121.655', 'GND 119.400']);
        assert.deepEqual(valeurs(['ATIS 119.330     03 20 16 19 54  GND (SOL) : 121.855']), ['ATIS 119.330', 'GND 121.855'], 'le téléphone de l\'ATIS n\'est pas une fréquence');
        assert.deepEqual(valeurs(['FIS : GENEVE Information 126.350 - ATIS : GENEVE 135.580']), ['FIS 126.350', 'ATIS 135.580']);
    });

    test('organisme nommé et ligne de suite : le nom suit la fréquence, la ligne prolonge le service', () => {
        assert.deepEqual(frequencesEntete(['APP : ORANGE Approche/Approach 118.925', '          PROVENCE Approche/Approach 132.300', 'TWR : NIL', 'A/A : (128.950) ORANGE TWR']), [
            { type: 'APP', name: 'ORANGE Approche/Approach', value: '118.925', rem: '' },
            { type: 'APP', name: 'PROVENCE Approche/Approach', value: '132.300', rem: '' },
            { type: 'A/A', name: '', value: '128.950', rem: '' },
        ]);
        const cdg = frequencesEntete(['APP : DE GAULLE Approche /Approach (H) 121.155 - 125.830 - 126.580(s)', '          119.855 - 126.430(L)']);
        assert.deepEqual(cdg.map(f => f.value), ['121.155', '125.830', '126.580', '119.855', '126.430']);
        assert.ok(cdg.every(f => f.type === 'APP' && f.name === 'DE GAULLE Approche /Approach'));
        assert.equal(frequencesEntete(['APP : GENEVE Arrivées/Arrivals (au-dessus de/above 1000 ASFC/3500 (1)) : 136.255'])[0].name, 'GENEVE Arrivées/Arrivals');
    });

    test('hors bande VHF des communications : ILS et VOR ne sont pas des fréquences radio du terrain', () => {
        assert.deepEqual(valeurs(['TWR : 118.305  ILS/DME RWY 23 BD 110.3', 'A/A : 123.500  VOR 115.15']), ['TWR 118.305', 'A/A 123.500']);
        assert.deepEqual(frequencesEntete(['APP : NIL', 'TWR : NIL']), []);
        assert.deepEqual(frequencesEntete([]), []);
    });

    test('bloc d\'en-tête : colonne de gauche, de la première étiquette au premier grand blanc', () => {
        const t = (s, x, y) => ({ s, x, y, h: 8, rot: 0 });
        const textes = [
            t('ALT AD : 322 (12 hPa)', 278, 56), t('LFTQ', 366, 56),
            t('APP  : NIL', 51, 95), t('TWR : NIL', 51, 104), t('A/A : 123.500', 51, 113),
            t('A/A : 118.000', 51, 140), // autre terrain dessiné sur la carte, après le blanc
            { s: 'TWR : 130.000', x: 51, y: 122, h: 8, rot: 90 }, // texte tourné : hors en-tête
        ];
        assert.deepEqual(lignesEntete(textes, 595), ['APP  : NIL', 'TWR : NIL', 'A/A : 123.500']);
    });
});

describe('data/freq-vac.json : fréquences des cartes VAC du cycle', () => {
    const base = lire('data/freq-vac.json');
    const index = lire('data/vac-sia/index.json');

    test('même cycle AIRAC et mêmes cartes que data/vac-sia (npm run vac-freq)', () => {
        assert.equal(base.airac, index.airac);
        assert.deepEqual(Object.keys(base.vac).sort(), [...index.icacos].sort());
        // Chaque empreinte est celle du PDF présent : une carte remplacée sans relancer le script fait échouer ici.
        for (const [code, hash] of Object.entries(base.vac)) {
            const buf = fs.readFileSync(new URL(`../data/vac-sia/${code}.pdf`, import.meta.url));
            assert.equal(createHash('sha256').update(buf).digest('hex').slice(0, 16), hash, `${code} : carte changée, relancer npm run vac-freq`);
        }
    });

    test('toutes les cartes ont livré une fréquence ; valeurs dans la bande VHF, au pas de 5 kHz', () => {
        const sans = Object.keys(base.vac).filter(c => !base.airports[c]?.length);
        assert.deepEqual(sans, [], 'carte sans fréquence lue : compléter LECTURES_A_LA_MAIN');
        for (const [code, liste] of Object.entries(base.airports)) {
            for (const f of liste) {
                assert.match(f.value, /^1[1-3]\d\.\d{2}[05]$/, `${code} ${f.type} ${f.value}`);
                assert.ok(+f.value >= 117.975 && +f.value <= 137, `${code} ${f.value}`);
            }
        }
        for (const [code, m] of Object.entries(LECTURES_A_LA_MAIN)) assert.equal(base.vac[code], m.vac, `${code} : lecture à la main périmée`);
    });

    test('terrains en auto-information lus sur leur carte : 123.500 quand c\'est écrit, autre chose sinon', () => {
        const aa = (c) => base.airports[c].filter(f => f.type === 'A/A').map(f => f.value);
        assert.deepEqual(aa('LFTQ'), ['123.500']);
        assert.deepEqual(aa('LFAL'), ['123.500']);
        assert.deepEqual(aa('LFQH'), ['123.500'], 'lecture à la main');
        // Terrains sans entrée radio dans l'export SIA, dont la fréquence n'est PAS la fréquence commune.
        assert.deepEqual(aa('LFJE'), ['130.000']);
        assert.deepEqual(aa('LFNN'), ['119.505']);
        assert.deepEqual(aa('LFBJ'), ['119.510']);
    });
});

describe('Recoupement AIP ↔ cartes VAC', () => {
    const vac = lire('data/freq-vac.json').airports;
    const xml = lire('data/freq-aa-sia.json').airports;
    const eaip = lire('data/freq-sia.json').airports;
    const n3 = (v) => Number(v).toFixed(3);

    test('export SIA : chaque fréquence AFIS ou A/A d\'un terrain figure sur sa carte VAC', () => {
        const absentes = [];
        for (const [code, liste] of Object.entries(xml)) {
            if (!vac[code]) continue;
            const carte = new Set(vac[code].map(f => f.value));
            for (const f of liste) if (!carte.has(n3(f.value))) absentes.push(`${code} ${f.type} ${f.name} ${f.value}`);
        }
        // Seule exception connue : l'export donne une fréquence A/A à Orly, que sa carte VAC ne porte pas
        // (terrain contrôlé H24). Une nouvelle ligne ici est un écart à examiner, pas à ajouter d'office.
        assert.deepEqual(absentes, ['LFPO A/A ORLY 131.510']);
    });

    test('fréquence du terrain (TWR, AFIS, A/A) : AIP et carte VAC en ont toujours une en commun', () => {
        const ecarts = [];
        for (const code of Object.keys(vac)) {
            const duTerrain = (l, val) => new Set(l.filter(f => /^(TWR|AFIS|A\/A)$/.test(f.type)).map(val));
            const aip = duTerrain([...(eaip[code] || []), ...(xml[code] || [])], f => n3(f.value));
            const carte = duTerrain(vac[code].filter(f => !f.name), f => f.value);
            if (aip.size && carte.size && ![...aip].some(v => carte.has(v))) ecarts.push(`${code} AIP[${[...aip]}] VAC[${[...carte]}]`);
        }
        assert.deepEqual(ecarts, []);
    });

    // Avant le 14/11/2026, le lien « [NT][TP][AFIS MAUPITI Information][118.300] » était lu sans son territoire :
    // la fréquence de Maupiti (NTTP, Polynésie) était affichée à Puimoisson (LFTP), et 30 autres de même.
    test('aucune fréquence d\'outre-mer attribuée à un terrain de métropole', () => {
        const noms = (c) => (xml[c] || []).map(f => f.name).join(' ');
        for (const [code, intrus] of [['LFTP', 'MAUPITI'], ['LFOS', 'SAUL'], ['LFMN', 'HIVA OA'], ['LFTH', 'HUAHINE'], ['LFEP', 'PIERREFONDS'], ['LFFJ', 'SAINT BARTH'], ['LFGC', 'TIKEHAU'], ['LFOM', 'SAINT LAURENT']]) {
            assert.ok(!noms(code).includes(intrus), `${code} porte encore « ${intrus} »`);
        }
        assert.match(fs.readFileSync(new URL('../scripts/fetch-sia-airac.mjs', import.meta.url), 'utf8'),
            /const icao = e\.terr \? adLkToIcao\.get\(`\[\$\{e\.terr\}\]\[\$\{e\.ad\}\]`\) : null;/);
    });
});
