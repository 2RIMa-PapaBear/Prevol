import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
let STUB_DATA = [];
globalThis.fetch = async () => ({
    status: 200,
    ok: true,
    text: async () => JSON.stringify(STUB_DATA),
});

const { fetchPressureTrend, evaluatePressureTrend } = await import('../js/pressure-trend.js');
const _BASE = Math.floor(Date.now() / 900e3) * 900e3;
const M = (hoursAgo, qnh) => {
    const d = new Date(_BASE - hoursAgo * 3600e3);
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return {
        rawOb: `LFLY ${dd}${hh}${mm}Z 24008KT CAVOK 10/05 ${qnh}`,
        observeTime: d.toISOString(),
    };
};
const RAW = (hoursAgo, rawOb) => {
    const d = new Date(_BASE - hoursAgo * 3600e3);
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    return { rawOb: rawOb(dd, hh), observeTime: d.toISOString() };
};

describe('pressure-trend — parsing des séries QNH (transport stubbé)', () => {

    test('baisse 1015 → 1009 en 2 h : pente −3 hPa/h exactement (borne danger)', async () => {
        STUB_DATA = [M(4, 'Q1015'), M(3, 'Q1012'), M(2, 'Q1009')];
        const t = await fetchPressureTrend('LFLY');
        assert.equal(t.deltaHpa, -6);
        assert.equal(t.hoursSpan, 2);
        assert.equal(t.trendHpaPerHour, -3);
        assert.equal(t.currentQnh, 1009, 'QNH le plus récent');
        assert.equal(t.oldestQnh, 1015, 'QNH le plus ancien');
    });

    test('QNH en inHg (A2992) converti : 29,92 × 33,8639 = 1013,21 → 1013 hPa', async () => {
        STUB_DATA = [
            RAW(4, (dd, hh) => `KLAX ${dd}${hh}Z 24008KT FEW030 18/07 A2992`),
            M(2, 'Q1007'),
        ];
        const t = await fetchPressureTrend('KLAX');
        assert.equal(t.oldestQnh, 1013);
        assert.equal(t.deltaHpa, -6);
        assert.equal(t.trendHpaPerHour, -3);
    });

    test('séries inexploitables → null (vide, unique, sans QNH, recul < 0,5 h)', async () => {
        assert.equal(await fetchPressureTrend(''), null);
        STUB_DATA = [M(2, 'Q1015')];
        assert.equal(await fetchPressureTrend('LFLY'), null);
        STUB_DATA = [RAW(4, (dd, hh) => `LFLY ${dd}${hh}Z 24008KT CAVOK 10/05`), RAW(2, (dd, hh) => `LFLY ${dd}${hh}Z 24008KT CAVOK 10/05`)];
        assert.equal(await fetchPressureTrend('LFLY'), null);
        STUB_DATA = [
            M(2, 'Q1010'),
            RAW(1.75, (dd, hh) => `LFLY ${dd}${hh}15Z 24008KT CAVOK 10/05 Q1010`),
        ];
        assert.equal(await fetchPressureTrend('LFLY'), null);
    });
});

describe('pressure-trend — evaluatePressureTrend (niveaux et messages)', () => {

    test('hausse (> 0,5 hPa/h) : toujours ok, icône trending-up', () => {
        const h = evaluatePressureTrend({ trendHpaPerHour: 3 });
        assert.equal(h.level, 'ok');
        assert.equal(h.icon, 'trending-up');
        assert.equal(h.message, 'Pression en hausse (3.0 hPa/h) — temps stable');
        assert.equal(evaluatePressureTrend({ trendHpaPerHour: 2 }).level, 'ok');
        assert.equal(evaluatePressureTrend({ trendHpaPerHour: 0.51 }).icon, 'trending-up');
    });

    test('baisse : seuils exacts −3 danger, −2 baisse, −1 légère baisse', () => {
        const d = evaluatePressureTrend({ trendHpaPerHour: -3 });
        assert.equal(d.level, 'danger');
        assert.equal(d.icon, 'trending-down');
        assert.equal(d.message, 'Pression en forte baisse (-3.0 hPa/h) — dégradation imminente');
        const c2 = evaluatePressureTrend({ trendHpaPerHour: -2.5 });
        assert.equal(c2.level, 'caution');
        assert.equal(c2.message, 'Pression en baisse (-2.5 hPa/h) — dégradation probable');
        assert.equal(evaluatePressureTrend({ trendHpaPerHour: -2 }).message,
            'Pression en baisse (-2.0 hPa/h) — dégradation probable');
        const c1 = evaluatePressureTrend({ trendHpaPerHour: -1 });
        assert.equal(c1.level, 'caution');
        assert.equal(c1.message, 'Pression en légère baisse (-1.0 hPa/h) — à surveiller');
        assert.equal(evaluatePressureTrend({ trendHpaPerHour: -0.99 }).level, 'ok');
    });

    test('stable : |pente| < 1 → ok, icône minus (0,5 exclu de la hausse)', () => {
        const z = evaluatePressureTrend({ trendHpaPerHour: 0 });
        assert.equal(z.level, 'ok');
        assert.equal(z.icon, 'minus');
        assert.equal(z.message, 'Pression stable (0.0 hPa/h)');
        assert.equal(evaluatePressureTrend({ trendHpaPerHour: 0.5 }).icon, 'minus');
    });

    test('série stable de bout en bout (1013 → 1013 sur 2 h) : message « stable »', async () => {
        STUB_DATA = [M('1200', 'Q1013'), M('1400', 'Q1013')];
        const t = await fetchPressureTrend('LFLY');
        assert.equal(t.trendHpaPerHour, 0, 'delta 0 sur 2 h');
        const e = evaluatePressureTrend(t);
        assert.equal(e.level, 'ok');
        assert.equal(e.icon, 'minus');
        assert.ok(e.message.includes('Pression stable (0.0 hPa/h)'));
    });

    test('entrées invalides → null', () => {
        assert.equal(evaluatePressureTrend(null), null);
        assert.equal(evaluatePressureTrend(undefined), null);
        assert.equal(evaluatePressureTrend({}), null, 'trendHpaPerHour absent');
        assert.equal(evaluatePressureTrend({ trendHpaPerHour: null }), null);
    });

    test('comportement NaN : non filtré, toutes comparaisons fausses → « stable »', () => {
        const r = evaluatePressureTrend({ trendHpaPerHour: NaN });
        assert.notEqual(r, null);
        assert.equal(r.level, 'ok');
        assert.equal(r.icon, 'minus');
    });
});

describe('Audit 06/12, P3 : tendance QNH robuste à l\'arrondi', () => {
    test('deux relevés à 30 min (1013 puis 1012) : pas de tendance', async () => {
        STUB_DATA = [M(2.5, 'Q1013'), M(2, 'Q1012')];
        assert.equal(await fetchPressureTrend('LFLY'), null);
    });
    test('pente des moindres carrés sur tous les relevés', async () => {
        STUB_DATA = [M(4, 'Q1013'), M(3, 'Q1013'), M(2.5, 'Q1012'), M(2, 'Q1012')];
        const t = await fetchPressureTrend('LFLY');
        assert.ok(t.trendHpaPerHour > -1 && t.trendHpaPerHour < 0, String(t.trendHpaPerHour));
    });
});
