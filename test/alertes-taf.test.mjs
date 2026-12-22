import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const _ls = new Map();
globalThis.localStorage = {
    getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
    setItem: (k, v) => _ls.set(k, String(v)),
    removeItem: (k) => _ls.delete(k),
};

const { analyserTAF } = await import('../js/engine.js');
const { state } = await import('../js/core.js');
const { analyzeForecastAlerts, analyzeWeatherAlerts, saveThresholds, DEFAULT_THRESHOLDS } = await import('../js/weather.js');

const TAF = 'TAF LFRS 121100Z 1212/1312 24012KT 9999 BKN030'
    + ' BECMG 1215/1217 24025G38KT 6000 -RA BKN012'
    + ' TEMPO 1218/1222 3000 TSRA BKN008CB'
    + ' PROB30 TEMPO 1302/1306 0800 FZFG VV002';

const resume = (alertes) => alertes.map(a => `${a.category}:${a.level}:${a.value}`).sort();
const de = (alertes, categorie) => alertes.filter(a => a.category === categorie);
const phenomenes = (alertes) => de(alertes, 'phenomenon').map(a => a.value).sort();

let langue;
before(() => { langue = state.lang; });
after(() => { state.lang = langue; _ls.clear(); });
beforeEach(() => { state.lang = 'fr'; _ls.clear(); });

describe('Alertes météo du TAF (analyzeForecastAlerts)', () => {
    test('TAF absent ou heure absente : aucune alerte', () => {
        assert.deepEqual(analyzeForecastAlerts(null, 14), []);
        assert.deepEqual(analyzeForecastAlerts(analyserTAF(TAF), null), []);
    });

    test('Base seule, sous les seuils : aucune alerte', () => {
        assert.deepEqual(analyzeForecastAlerts(analyserTAF(TAF), 13), []);
    });

    test('R11 : BECMG en cours, l\'ancienne et la nouvelle valeur comptent, la plus pénalisante est retenue', () => {
        const a = analyzeForecastAlerts(analyserTAF(TAF), 16);
        assert.equal(de(a, 'ceiling')[0]?.value, 1200, 'BKN012 du BECMG, pas le BKN030 de la base');
        assert.equal(de(a, 'wind')[0]?.level, 'danger');
        assert.equal(de(a, 'gusts')[0]?.value, 38);
    });

    test('R11 : TEMPO actif à l\'heure visée, le plus pénalisant est retenu', () => {
        const a = analyzeForecastAlerts(analyserTAF(TAF), 20);
        assert.equal(de(a, 'visibility')[0]?.value, 3000);
        assert.equal(de(a, 'ceiling')[0]?.value, 800);
        assert.deepEqual(phenomenes(a), ['CB', 'TS']);
        assert.equal(de(a, 'phenomenon').find(x => x.value === 'TS').level, 'danger');
    });

    test('R11 : un TEMPO ne compte pas en dehors de sa période', () => {
        const a = analyzeForecastAlerts(analyserTAF(TAF), 23);
        assert.deepEqual(phenomenes(a), []);
        assert.equal(de(a, 'ceiling')[0]?.value, 1200, 'retour au BECMG après le TEMPO');
    });

    test('R11 : PROB30 TEMPO compté comme un TEMPO (brouillard givrant, VV002)', () => {
        const a = analyzeForecastAlerts(analyserTAF(TAF), 27);
        assert.equal(de(a, 'visibility')[0]?.level, 'danger');
        assert.equal(de(a, 'visibility')[0]?.value, 800);
        assert.equal(de(a, 'ceiling')[0]?.level, 'danger');
        assert.equal(de(a, 'ceiling')[0]?.value, 200);
        assert.deepEqual(phenomenes(a), ['FZ']);
    });

    test('CAVOK et NSC ne donnent jamais de plafond', () => {
        for (const ciel of ['CAVOK', '9999 NSC']) {
            const t = analyserTAF(`TAF LFRS 121100Z 1212/1312 24005KT ${ciel}`);
            assert.deepEqual(de(analyzeForecastAlerts(t, 14), 'ceiling'), [], ciel);
        }
    });

    for (const lang of ['fr', 'en']) {
        test(`Orage, grêle et givrage reconnus dans le TAF décodé en ${lang === 'fr' ? 'français' : 'anglais'}`, () => {
            state.lang = lang;
            const cas = {
                TSRA: ['TS'], '+TSRAGR': ['GR', 'TS'], SHGR: ['GR'], SHGS: ['GR'], GS: ['GR'],
                FZRA: ['FZ'], FZDZ: ['FZ'], VCTS: ['TS'], TSGS: ['GR', 'TS'], '-SHRA': [], SNRA: [],
                PL: ['GR'], '-PL': ['GR'], FZRAPL: ['FZ', 'GR'],
            };
            for (const [wx, attendu] of Object.entries(cas)) {
                const t = analyserTAF(`TAF LFRS 121100Z 1212/1312 24010KT 9999 SCT030 TEMPO 1214/1218 4000 ${wx} BKN020`);
                assert.deepEqual(phenomenes(analyzeForecastAlerts(t, 15)), attendu, `${lang} ${wx}`);
            }
        });
    }

    test('[R153] : granules de glace dans le METAR, alerte « Grêle » en danger, en français et en anglais', () => {
        for (const lang of ['fr', 'en']) {
            state.lang = lang;
            for (const wx of ['PL', '-PL', '+PL', 'FZRAPL', 'SHPL']) {
                const a = de(analyzeWeatherAlerts(`LFRS 121400Z 24010KT 6000 ${wx} BKN020 01/M01 Q1015`), 'phenomenon').filter(x => x.value === 'GR');
                assert.equal(a.length, 1, `${lang} ${wx}`);
                assert.equal(a[0].level, 'danger', `${lang} ${wx}`);
            }
        }
    });

    test('R153 : granules de glace en remarque seulement, pas d\'alerte du METAR', () => {
        const a = de(analyzeWeatherAlerts('LFRS 121400Z 24010KT 9999 BKN020 05/01 Q1015 RMK PL'), 'phenomenon');
        assert.deepEqual(a, []);
    });

    test('Mêmes conditions dans un METAR et dans un TAF : mêmes alertes', () => {
        for (const wx of ['TSRA', 'PL']) {
            const metar = analyzeWeatherAlerts(`LFRS 121400Z 24025G38KT 3000 ${wx} BKN008CB 15/12 Q1015`);
            const taf = analyzeForecastAlerts(analyserTAF(`TAF LFRS 121100Z 1212/1312 24025G38KT 3000 ${wx} BKN008CB`), 14);
            assert.deepEqual(resume(taf), resume(metar), wx);
        }
    });

    test('Seuils réglés par le pilote : appliqués au TAF', () => {
        saveThresholds({ ...DEFAULT_THRESHOLDS, ceiling: { warning: 4000, danger: 3500, enabled: true } });
        const a = analyzeForecastAlerts(analyserTAF(TAF), 13);
        assert.equal(de(a, 'ceiling')[0]?.level, 'danger', 'BKN030 sous le seuil danger de 3 500 ft');
    });

    test('Catégorie désactivée par le pilote : plus d\'alerte de cette catégorie', () => {
        saveThresholds({ ...DEFAULT_THRESHOLDS, wind: { ...DEFAULT_THRESHOLDS.wind, enabled: false }, gusts: { ...DEFAULT_THRESHOLDS.gusts, enabled: false } });
        const a = analyzeForecastAlerts(analyserTAF(TAF), 16);
        assert.deepEqual(de(a, 'wind'), []);
        assert.deepEqual(de(a, 'gusts'), []);
        assert.equal(de(a, 'ceiling')[0]?.value, 1200, 'les autres catégories restent actives');
    });
});
