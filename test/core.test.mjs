import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { accelererHorloge } from './aide-horloge.mjs';
// Relances et espacement des requêtes : attentes écoulées en temps virtuel.
accelererHorloge();
import {
    parseVisiToMeters,
    parseWindGroupToKt,
    getCeiling,
    getFlightCategory,
    evaluateVmc,
    VMC_MINIMA,
    getWeatherIcon,
    findActiveValueAtHour
} from '../js/core.js';

describe('parseVisiToMeters', () => {
    test('retourne 10000 pour 9999', () => {
        assert.equal(parseVisiToMeters('9999'), 10000);
    });

    test('retourne 10000 pour CAVOK', () => {
        assert.equal(parseVisiToMeters('CAVOK'), 10000);
    });

    test('null/vide → null = INCONNUE (o4, audit 01/10 : plus de 10 km implicite)', () => {
        assert.equal(parseVisiToMeters(''), null);
        assert.equal(parseVisiToMeters('   '), null);
        assert.equal(parseVisiToMeters(null), null);
    });

    test('parse les mètres à 4 chiffres', () => {
        assert.equal(parseVisiToMeters('5000'), 5000);
        assert.equal(parseVisiToMeters('0500'), 500);
    });

    test('parse les miles-statute entiers', () => {
        assert.ok(Math.abs(parseVisiToMeters('1SM') - 1609) < 5);
        assert.ok(Math.abs(parseVisiToMeters('5SM') - 8047) < 5);
    });

    test('parse les miles fractionnaires', () => {
        assert.ok(Math.abs(parseVisiToMeters('1/2SM') - 805) < 5);
        assert.ok(Math.abs(parseVisiToMeters('1 1/4SM') - 2012) < 5);
    });

    test('parse les préfixes P/M (plus/moins que)', () => {
        assert.ok(Math.abs(parseVisiToMeters('P6SM') - 9656) < 5);
        assert.ok(Math.abs(parseVisiToMeters('M1/4SM') - 402) < 5);
    });
});

describe('getCeiling', () => {
    test('retourne 999 (illimité) pour CAVOK/NSC/SKC/NCD', () => {
        assert.equal(getCeiling('CAVOK'), 999);
        assert.equal(getCeiling('NSC'), 999);
        assert.equal(getCeiling('SKC'), 999);
        assert.equal(getCeiling('NCD'), 999);
    });

    test('retourne 999 pour null/vide', () => {
        assert.equal(getCeiling(''), 999);
        assert.equal(getCeiling(null), 999);
    });

    test('retourne 0 pour ciel invisible VV///', () => {
        assert.equal(getCeiling('VV///'), 0);
    });

    test('retourne le plafond le plus bas (centaines de ft)', () => {
        assert.equal(getCeiling('BKN010'), 10);
        assert.equal(getCeiling('OVC005'), 5);
    });

    test('ignore FEW et SCT (ne sont pas un plafond)', () => {
        assert.equal(getCeiling('FEW030 SCT100'), 999);
    });

    test('prend le plus bas entre plusieurs plafonds', () => {
        assert.equal(getCeiling('BKN020 OVC010'), 10);
    });

    test('gère VV (vertical visibility) comme plafond', () => {
        assert.equal(getCeiling('VV008'), 8);
    });

    test('gère le format parsé "BKN 1000ft"', () => {
        assert.equal(getCeiling('BKN 1000ft'), 10);
        assert.equal(getCeiling('OVC 500ft'), 5);
    });
});

describe('getFlightCategory (VMC/IMC — SERA.5005, fiche n°3 audit 27/09)', () => {
    const G = { controlled: false };
    const D = { controlled: true };

    test('SERA.5005 a), tableau S5-1 : FICHE n°3 cas ① : classe G jour, visi 3000 m à ≤ 140 kt → VMC (plus de faux No-Go)', () => {
        const o = getFlightCategory(3000, 15, G);
        assert.equal(o.cat, 'VMC');
        assert.equal(o.class, 'cat-vmc');
        assert.deepEqual(o.verdict, { vmc: 'VMC', level: 'ok', key: 'unctrl_ok' });
    });

    test('SERA.5010 : FICHE n°3 cas ② : TMA classe D, plafond 1200 ft → MARGINAL (VFR spécial), pas un banal « MVFR »', () => {
        const o = getFlightCategory(9999, 12, D);
        assert.equal(o.cat, 'MARGINAL');
        assert.equal(o.verdict.key, 'sp_needed');
        assert.equal(o.verdict.level, 'caution');
    });

    test('SERA.5005 b) : contrôlé : visi ≥ 5 km et base ≥ 2500 ft (clearance D) → VMC plein', () => {
        assert.deepEqual(getFlightCategory(5000, 25, D).verdict, { vmc: 'VMC', level: 'ok', key: 'ctrl_ok' });
    });

    test('SERA.5005 b) : contrôlé : plafond 1500–2500 ft → MARGINAL (marge sous couche < 1000 ft)', () => {
        assert.equal(getFlightCategory(9999, 20, D).verdict.key, 'ctrl_clearance');
        assert.equal(getFlightCategory(9999, 15, D).cat, 'MARGINAL');
        assert.equal(getFlightCategory(9999, 24, D).verdict.key, 'ctrl_clearance');
        assert.equal(getFlightCategory(9999, 25, D).verdict.key, 'ctrl_ok');
    });

    test('SERA.5010 : contrôlé : visi 1500–5000 m → MARGINAL (VFR spécial jour), IMC la nuit', () => {
        const jour = getFlightCategory(3000, 50, D);
        assert.equal(jour.cat, 'MARGINAL');
        assert.equal(jour.verdict.key, 'sp_needed');
        const nuit = getFlightCategory(3000, 50, { controlled: true, isNight: true });
        assert.equal(nuit.cat, 'IMC');
        assert.equal(nuit.verdict.key, 'sp_night');
    });

    test('SERA.5010 : IMC : sous les minima même en VFR spécial', () => {
        assert.equal(getFlightCategory(9999, 4, D).cat, 'IMC');
        assert.equal(getFlightCategory(1200, 50, G).cat, 'IMC');
        assert.equal(getFlightCategory(1200, 3, G).cat, 'IMC');
    });

    test('G NUIT : la dérogation 1500 m est jour seulement — 5 km requis (SERA.5005(b)(2))', () => {
        assert.equal(getFlightCategory(3000, 50, { controlled: false, isNight: true }).cat, 'IMC');
        assert.equal(getFlightCategory(5000, 50, { controlled: false, isNight: true }).cat, 'VMC');
    });

    test('SERA.5005 f) : audit 07/11, R-18 : G, base sous 500 ft → IMC ; à 500 ft → prudence (SERA.3105)', () => {
        assert.equal(getFlightCategory(9999, 4, G).cat, 'IMC');
        assert.equal(getFlightCategory(9999, 4, G).verdict.key, 'unctrl_below500');
        assert.equal(getFlightCategory(2000, 3, G).cat, 'IMC', '2000 BR OVC003 : tuile IMC, comme le bandeau NO-GO');
        assert.equal(getFlightCategory(9999, 5, G).verdict.key, 'unctrl_lowceil');
        assert.equal(getFlightCategory(9999, 6, G).cat, 'VMC');
        assert.equal(getFlightCategory(6000, 3, { controlled: false, isNight: true }).cat, 'IMC', 'nuit : plafond ≥ 1500 ft partout (SERA.5005 c) 3) i))');
        assert.equal(getFlightCategory(4000, 3, { controlled: false, isNight: true }).cat, 'IMC');
    });

    test('visi ABSENTE (null) : seul le plafond juge — jamais de 10 km implicite', () => {
        assert.equal(getFlightCategory(null, 3, D).cat, 'IMC');
        assert.equal(getFlightCategory(null, 40, D).cat, 'VMC');
        assert.equal(getFlightCategory(null, 20, D).cat, 'MARGINAL');
    });

    test('SANS contexte (ctx null) : pire-cas contrôlé — jamais de VMC optimiste en attente', () => {
        assert.equal(getFlightCategory(3000, 999, null).cat, 'MARGINAL');
        assert.equal(getFlightCategory(10000, 999, null).cat, 'VMC');
        assert.equal(getFlightCategory(10000, 2, null).cat, 'IMC');
    });
});

describe('evaluateVmc (table SERA.5005 pure — source unique)', () => {
    test('les constantes minima ne bougent pas (vfr-minima délègue)', () => {
        assert.equal(VMC_MINIMA.CTRL_VISI_M, 5000);
        assert.equal(VMC_MINIMA.CTRL_VISI_M_HIGH, 8000);
        assert.equal(VMC_MINIMA.HIGH_VISI_ALT_FT, 10000);
        assert.equal(VMC_MINIMA.CTRL_CLEARANCE_FT, 2500);
        assert.equal(VMC_MINIMA.SP_VISI_M, 1500);
        assert.equal(VMC_MINIMA.SP_CEIL_FT, 600);
        assert.equal(VMC_MINIMA.UNCTRL_VISI_M, 1500);
        assert.equal(VMC_MINIMA.UNCTRL_CEIL_FT, 500);
    });

    test('CAVOK en contrôlé → VMC (plafond illimité)', () => {
        assert.deepEqual(
            evaluateVmc({ controlled: true, visiM: 10000, ceilingFt: 99999 }),
            { vmc: 'VMC', level: 'ok', key: 'ctrl_ok' });
    });
});

describe('FL100 → visi de table 8 km (Tableau 3-1 §3.9, arrêté 3/3/2006 = SERA Appendice 1 ; correctif 06/10)', () => {
    test('contrôlé : 6 km VMC sous FL100, IMC au FL105 — pas de VFR spécial là-haut', () => {
        assert.equal(getFlightCategory(6000, 50, { controlled: true }).cat, 'VMC');
        const fl105 = getFlightCategory(6000, 50, { controlled: true, altFt: 10500 });
        assert.equal(fl105.cat, 'IMC');
        assert.equal(fl105.verdict.key, 'ctrl_below');
        assert.equal(getFlightCategory(9999, 50, { controlled: true, altFt: 10500 }).cat, 'VMC');
    });

    test('borne exacte : 8 km dès 10 000 ft (FL100 inclus)', () => {
        assert.equal(getFlightCategory(6000, 50, { controlled: true, altFt: 9999 }).cat, 'VMC');
        assert.equal(getFlightCategory(6000, 50, { controlled: true, altFt: 10000 }).cat, 'IMC');
    });

    test('classe G : la réduction 1500 m (jour) ne tient plus au FL105 — 8 km requis', () => {
        assert.equal(getFlightCategory(3000, 50, { controlled: false }).cat, 'VMC');
        assert.equal(getFlightCategory(3000, 50, { controlled: false, altFt: 10500 }).cat, 'IMC');
        assert.equal(getFlightCategory(8000, 50, { controlled: false, altFt: 10500 }).cat, 'VMC');
        assert.equal(getFlightCategory(5000, 50, { controlled: false, isNight: true }).cat, 'VMC');
        assert.equal(getFlightCategory(5000, 50, { controlled: false, isNight: true, altFt: 10500 }).cat, 'IMC');
    });

    test('SANS classe (couloir de route, pire-cas) : altFt seul fait passer le verdict à 8 km', () => {
        assert.equal(getFlightCategory(6000, 999, { altFt: 10500 }).cat, 'IMC');
        assert.equal(getFlightCategory(8000, 999, { altFt: 10500 }).cat, 'VMC');
        assert.equal(getFlightCategory(6000, 999, null).cat, 'VMC');
    });
});

describe('getWeatherIcon', () => {
    test('orage', () => {
        assert.equal(getWeatherIcon(null, 'orage TS'), 'cloud-lightning');
        assert.equal(getWeatherIcon(null, 'thunderstorm'), 'cloud-lightning');
    });

    test('neige/grêle', () => {
        assert.equal(getWeatherIcon(null, 'neige'), 'cloud-snow');
        assert.equal(getWeatherIcon(null, 'snow'), 'cloud-snow');
        assert.equal(getWeatherIcon(null, 'grêle hail'), 'cloud-snow');
    });

    test('pluie', () => {
        assert.equal(getWeatherIcon(null, 'pluie'), 'cloud-rain');
        assert.equal(getWeatherIcon(null, 'rain'), 'cloud-rain');
    });

    test('brouillard', () => {
        assert.equal(getWeatherIcon(null, 'brouillard'), 'cloud-fog');
        assert.equal(getWeatherIcon(null, 'fog'), 'cloud-fog');
    });

    test('nuages (sans phénomène)', () => {
        assert.equal(getWeatherIcon('VV001', ''), 'cloud-fog');
        assert.equal(getWeatherIcon('OVC010', ''), 'cloud');
        assert.equal(getWeatherIcon('BKN010', ''), 'cloudy');
        assert.equal(getWeatherIcon('SCT030', ''), 'cloud-sun');
        assert.equal(getWeatherIcon('FEW030', ''), 'sun');
    });

    test('défaut : soleil', () => {
        assert.equal(getWeatherIcon('', ''), 'sun');
    });
});

describe('findActiveValueAtHour', () => {
    const blocks = [
        { start: 0, end: 6, val: 'Nuit' },
        { start: 6, end: 12, val: 'Matin' },
        { start: 12, end: 18, val: 'Après-midi' },
    ];

    test('retourne la valeur du bloc contenant l\'heure cible', () => {
        assert.equal(findActiveValueAtHour(blocks, 8), 'Matin');
        assert.equal(findActiveValueAtHour(blocks, 15), 'Après-midi');
        assert.equal(findActiveValueAtHour(blocks, 3), 'Nuit');
    });

    test('retourne null si aucune correspondance', () => {
        assert.equal(findActiveValueAtHour(blocks, 20), null);
    });

    test('retourne null pour tableau vide ou null', () => {
        assert.equal(findActiveValueAtHour([], 5), null);
        assert.equal(findActiveValueAtHour(null, 5), null);
    });

    test('ignore les blocs sans valeur', () => {
        const withEmpty = [{ start: 0, end: 10, val: '' }, { start: 5, end: 15, val: 'OK' }];
        assert.equal(findActiveValueAtHour(withEmpty, 7), 'OK');
    });

    test('borne start incluse, borne end exclue', () => {
        assert.equal(findActiveValueAtHour(blocks, 6), 'Matin');
        assert.equal(findActiveValueAtHour(blocks, 12), 'Après-midi');
        assert.equal(findActiveValueAtHour(blocks, 18), null);
    });
});
import { fetchAvecRelais, RELAIS_MAX } from '../js/core.js';

describe('fetchAvecRelais — sérialisation relai', () => {
    const _realFetch = globalThis.fetch;
    test('dédup : 3 appels simultanés de la même URL → 1 seul fetch réseau', async () => {
        let calls = 0;
        globalThis.fetch = async () => {
            calls++;
            await new Promise(r => setTimeout(r, 40));
            return { ok: true, status: 200, text: async () => 'METAR LFPZ' };
        };
        try {
            const u = 'https://aviationweather.gov/api/data/metar?ids=LFPZ&format=raw';
            const res = await Promise.all([fetchAvecRelais(u), fetchAvecRelais(u), fetchAvecRelais(u)]);
            assert.deepEqual(res, ['METAR LFPZ', 'METAR LFPZ', 'METAR LFPZ']);
            assert.equal(calls, 1);
        } finally { globalThis.fetch = _realFetch; }
    });

    test('parallélisme borné : 10 URL différentes → au plus RELAIS_MAX fetch simultanés', async () => {
        let active = 0, maxActive = 0;
        globalThis.fetch = async () => {
            active++; maxActive = Math.max(maxActive, active);
            await new Promise(r => setTimeout(r, 30));
            active--;
            return { ok: true, status: 200, text: async () => 'OK' };
        };
        try {
            const urls = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map(c =>
                `https://aviationweather.gov/api/data/metar?ids=LF${c}&format=raw`);
            const res = await Promise.all(urls.map(u => fetchAvecRelais(u)));
            assert.equal(res.length, 10);
            assert.ok(res.every(r => r === 'OK'));
            assert.equal(maxActive, RELAIS_MAX, 'les requêtes partent en parallèle, dans la limite');
        } finally { globalThis.fetch = _realFetch; }
    });

    test('priorité : une requête prioritaire passe devant celles en attente', async () => {
        const ordre = [];
        globalThis.fetch = async (u) => {
            ordre.push(decodeURIComponent(String(u)).match(/ids=(\w+)/)?.[1]);
            await new Promise(r => setTimeout(r, 20));
            return { ok: true, status: 200, text: async () => 'OK' };
        };
        try {
            const lentes = Array.from({ length: RELAIS_MAX + 3 }, (_, i) => fetchAvecRelais(`https://aviationweather.gov/api/data/metar?ids=LFQ${i}&format=raw`));
            const prio = fetchAvecRelais('https://aviationweather.gov/api/data/metar?ids=PRIO&format=raw', 'text', null, { prioritaire: true });
            await Promise.all([...lentes, prio]);
            assert.equal(ordre.indexOf('PRIO'), RELAIS_MAX, 'premier servi dès qu’un créneau se libère');
        } finally { globalThis.fetch = _realFetch; }
    });

    test('la file survit à un échec : la requête suivante passe quand même', async () => {
        const { config } = await import('../js/config.js');
        const savedProxy = config.PROXY_URL;
        config.PROXY_URL = 'https://relais.test/exec';
        globalThis.fetch = async (u, opts) => {
            if (opts && opts.method === 'HEAD') return {};
            if (String(u).includes('LFZZ')) throw new TypeError('Failed to fetch');
            return { ok: true, status: 200, text: async () => 'OK-APRES' };
        };
        try {
            const u1 = 'https://aviationweather.gov/api/data/metar?ids=LFZZ&format=raw';
            const u2 = 'https://aviationweather.gov/api/data/metar?ids=LFYY&format=raw';
            await assert.rejects(fetchAvecRelais(u1), /relais météo inaccessible/i);
            assert.equal(await fetchAvecRelais(u2), 'OK-APRES');
        } finally { config.PROXY_URL = savedProxy; globalThis.fetch = _realFetch; }
    });

    test('mode DIRECT (miroir Pages, sans relais) : succès, json vide, erreur réseau habillée', async () => {
        const { config } = await import('../js/config.js');
        const savedProxy = config.PROXY_URL;
        const savedKey = config.CORS_PROXY_KEY;
        config.PROXY_URL = '';
        config.CORS_PROXY_KEY = '';
        try {
            globalThis.fetch = async (u) => ({ ok: true, status: 200, text: async () => 'METAR LFRV' });
            assert.equal(await fetchAvecRelais('https://aviationweather.gov/api/data/metar?ids=LFRV&format=raw'), 'METAR LFRV');
            globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '' });
            assert.deepEqual(await fetchAvecRelais('https://aviationweather.gov/api/data/pirep?bbox=1,2,3,4&format=json', 'json'), []);
            globalThis.fetch = async (u) => { if (String(u).includes('LFZZ')) throw new TypeError('Failed to fetch'); return { ok: true, status: 200, text: async () => 'OK-DIRECT' }; };
            await assert.rejects(fetchAvecRelais('https://aviationweather.gov/api/data/metar?ids=LFZZ&format=raw'), /Service météo inaccessible|Weather service unreachable/i);
            assert.equal(await fetchAvecRelais('https://aviationweather.gov/api/data/metar?ids=LFYY&format=raw'), 'OK-DIRECT');
        } finally { config.PROXY_URL = savedProxy; config.CORS_PROXY_KEY = savedKey; globalThis.fetch = _realFetch; }
    });

    test('mode DIRECT + corsproxy : CORS coupé au direct → le proxy avec clé prend le relais', async () => {
        const { config } = await import('../js/config.js');
        const savedProxy = config.PROXY_URL;
        const savedKey = config.CORS_PROXY_KEY;
        config.PROXY_URL = '';
        config.CORS_PROXY_KEY = 'TESTKEY';
        try {
            const vus = [];
            globalThis.fetch = async (u) => {
                vus.push(String(u));
                if (String(u).startsWith('https://corsproxy.io/')) {
                    return { ok: true, status: 200, text: async () => 'METAR-VIA-PROXY' };
                }
                throw new TypeError('Failed to fetch');
            };
            assert.equal(await fetchAvecRelais('https://aviationweather.gov/api/data/metar?ids=LFRV&format=raw'), 'METAR-VIA-PROXY');
            assert.ok(vus.length === 2, 'direct tenté puis proxy');
            assert.ok(vus[1].includes('key=TESTKEY') && vus[1].includes(encodeURIComponent('https://aviationweather.gov')), 'clé + URL cible encodée');
            globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
            await assert.rejects(fetchAvecRelais('https://aviationweather.gov/api/data/metar?ids=LFZZ&format=raw'), /Service météo inaccessible|Weather service unreachable/i);
        } finally { config.PROXY_URL = savedProxy; config.CORS_PROXY_KEY = savedKey; globalThis.fetch = _realFetch; }
    });
});

describe('fetchAvecRelais — corps vide', () => {
    const _realFetch = globalThis.fetch;
    test('réponse 200 à corps vide en json → [] (pas de SyntaxError)', async () => {
        globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '' });
        try {
            const r = await fetchAvecRelais('https://aviationweather.gov/api/data/pirep?bbox=1,2,3,4&format=json', 'json');
            assert.deepEqual(r, []);
        } finally { globalThis.fetch = _realFetch; }
    });
});
test('parseMetarQnhOat : Qxxxx hPa, Axxxx inHg converti, M=négatif, absents → null', async () => {
    const { parseMetarQnhOat } = await import('../js/core.js');
    assert.deepEqual(parseMetarQnhOat('LFPB 260800Z 27010KT 9999 FEW040 22/12 Q1018'), { qnh: 1018, oat: 22 });
    assert.deepEqual(parseMetarQnhOat('AAAA 190830Z 28012KT 6000 RA BKN010 M05/M07 Q1002'), { qnh: 1002, oat: -5 });
    assert.deepEqual(
        parseMetarQnhOat('KLAX 261953Z 27012KT 10SM FEW250 22/12 A2992 RMK AO2 SLP132 T02210172'),
        { qnh: 1013, oat: 22 });
    assert.deepEqual(
        parseMetarQnhOat('CYUL 261400Z 30015G25KT 15SM -SN BKN008 OVC015 M05/M12 A3001 RMK SC3SC5 SLP201'),
        { qnh: 1016, oat: -5 });
    assert.deepEqual(
        parseMetarQnhOat('KDEN 261753Z 09008KT 10SM CLR A3040 RMK AO2 T01721017'),
        { qnh: 1029, oat: null });
    assert.deepEqual(parseMetarQnhOat('AAAA 190830Z 28012KT 6000 BKN010'), { qnh: null, oat: null });
    assert.deepEqual(parseMetarQnhOat(''), { qnh: null, oat: null });
});
test('escapeHtml : échappe les guillemets (usage attribut) et reste pur sous Node', async () => {
    const { escapeHtml } = await import('../js/core.js');
    assert.equal(escapeHtml('a"onmouseover="alert(1)'), 'a&quot;onmouseover=&quot;alert(1)');
    assert.equal(escapeHtml("l'oiseau <b>&</b>"), 'l&#39;oiseau &lt;b&gt;&amp;&lt;/b&gt;');
    assert.equal(escapeHtml(null), '');
    assert.equal(escapeHtml(42), '42');
});
describe('parseWindGroupToKt', () => {
    test('KT : pass-through sans conversion', () => {
        const w = parseWindGroupToKt('LFPG 270800Z 24008KT 9999 FEW030 Q1013');
        assert.equal(w.variable, false);
        assert.equal(w.dir, 240);
        assert.equal(w.speed, 8);
        assert.equal(w.gust, null);
    });

    test('KT avec rafales et variation de direction', () => {
        const w = parseWindGroupToKt('17015G25KT 150V200');
        assert.equal(w.speed, 15);
        assert.equal(w.gust, 25);
        assert.equal(w.varFrom, 150);
        assert.equal(w.varTo, 200);
    });

    test('MPS : 20004MPS → 8 kt (4 × 1.94384 = 7.78 arrondi)', () => {
        const w = parseWindGroupToKt('ULAA 270800Z 20004MPS 9999 SCT025 Q1013');
        assert.equal(w.dir, 200);
        assert.equal(w.speed, 8);
        assert.equal(w.gust, null);
    });

    test('MPS : 31012MPS → 23 kt, rafales 24MPS → 47 kt', () => {
        const w = parseWindGroupToKt('31012G24MPS');
        assert.equal(w.speed, 23);
        assert.equal(w.gust, 47);
    });

    test('KMH : 31012KMH → 6 kt (12 ÷ 1.852 = 6.48 arrondi)', () => {
        const w = parseWindGroupToKt('ZBAA 270800Z 31012KMH 9999 NSW Q1008');
        assert.equal(w.dir, 310);
        assert.equal(w.speed, 6);
    });

    test('VRB en MPS : direction null, vitesse convertie', () => {
        const w = parseWindGroupToKt('VRB03MPS');
        assert.equal(w.variable, true);
        assert.equal(w.dir, null);
        assert.equal(w.speed, 6);
    });

    test('variation de direction collée à un groupe MPS', () => {
        const w = parseWindGroupToKt('24008MPS 180V300');
        assert.equal(w.speed, 16);
        assert.equal(w.varFrom, 180);
        assert.equal(w.varTo, 300);
    });

    test('pas de groupe vent lisible → null (jamais de vent implicite)', () => {
        assert.equal(parseWindGroupToKt('CAVOK'), null);
        assert.equal(parseWindGroupToKt('/////KT'), null);
        assert.equal(parseWindGroupToKt(''), null);
        assert.equal(parseWindGroupToKt(null), null);
    });
});

test('inferUtcMonthOfDay : jour du message rattaché au mois UTC le plus proche (B8, audit 25/10)', async () => {
    const { inferUtcMonthOfDay, daysInUtcMonth } = await import('../js/core.js');
    const { deepEqual, equal } = await import('node:assert/strict');
    deepEqual(inferUtcMonthOfDay(31, Date.parse('2026-11-01T00:30:00Z')), { year: 2026, month: 10 }, 'TAF du 31/10 lu le 1er novembre');
    deepEqual(inferUtcMonthOfDay(1, Date.parse('2026-10-31T23:00:00Z')), { year: 2026, month: 11 }, 'TAF du 1er novembre émis la veille');
    deepEqual(inferUtcMonthOfDay(31, Date.parse('2027-01-01T01:00:00Z')), { year: 2026, month: 12 }, 'changement d\'année');
    deepEqual(inferUtcMonthOfDay(25, Date.parse('2026-10-25T12:00:00Z')), { year: 2026, month: 10 });
    deepEqual(inferUtcMonthOfDay(28, Date.parse('2026-03-01T06:00:00Z')), { year: 2026, month: 2 }, 'fin février lue le 1er mars');
    equal(daysInUtcMonth(2026, 10), 31);
    equal(daysInUtcMonth(2028, 2), 29);
});

import { bboxAwc } from '../js/core.js';
test('bboxAwc : coordonnées arrondies au millième (aviationweather répond 400 aux flottants bruts)', () => {
    // LFRV : -2.727 + 1.5 vaut -1.2269999999999999 en flottant
    assert.equal(bboxAwc(47.722 - 1.5, -2.727 - 1.5, 47.722 + 1.5, -2.727 + 1.5), '46.222,-4.227,49.222,-1.227');
    assert.equal(bboxAwc(45, -1, 46.5, 0), '45.000,-1.000,46.500,0.000');
    for (const v of bboxAwc(0.1 + 0.2, -0.1 - 0.2, 1 / 3, -2 / 3).split(',')) assert.match(v, /^-?\d+\.\d{3}$/);
});

test('fetchAvecRelais : une route du relais lui-même (SIGMET, ttl 240 s) est servie depuis le cache local pendant le ttl', async () => {
    const { config } = await import('../js/config.js');
    const savedProxy = config.PROXY_URL;
    const fetchAvant = globalThis.fetch;
    config.PROXY_URL = 'https://relais.test/';
    let appels = 0;
    globalThis.fetch = async () => { appels++; return { ok: true, status: 200, text: async () => '<root/>' }; };
    try {
        const u = 'https://relais.test/sigmet?codes=LFRR';
        assert.equal(await fetchAvecRelais(u, 'text', 240), '<root/>');
        assert.equal(await fetchAvecRelais(u, 'text', 240), '<root/>');
        assert.equal(appels, 1);
    } finally { config.PROXY_URL = savedProxy; globalThis.fetch = fetchAvant; }
});

describe('Audit 06/12, P2-14 : repli Open-Meteo sur le dernier relevé', async () => {
    const { repliOpenMeteoUtilisable, OM_REPLI_MAX_MS } = await import('../js/core.js');
    test('Audit 06/12, P2-14 [R128] : relevé de moins de 3 h : utilisable ; plus vieux, sans date ou vide : jamais', () => {
        const now = Date.parse('2026-12-06T12:00:00Z');
        assert.equal(OM_REPLI_MAX_MS, 3 * 3600 * 1000);
        assert.equal(repliOpenMeteoUtilisable({ data: { hourly: {} }, ts: now - 2 * 3600e3 }, now), true);
        assert.equal(repliOpenMeteoUtilisable({ data: { hourly: {} }, ts: now - 4 * 3600e3 }, now), false);
        assert.equal(repliOpenMeteoUtilisable({ data: { hourly: {} } }, now), false);
        assert.equal(repliOpenMeteoUtilisable(null, now), false);
    });
});

test('Audit 06/12, P3 : température lue sans rosée (12///) et en fin de message (M02/M05=)', async () => {
    const { parseMetarQnhOat } = await import('../js/core.js');
    assert.equal(parseMetarQnhOat('METAR LFRN 061200Z 27010KT 9999 12/// Q1013').oat, 12);
    assert.equal(parseMetarQnhOat('METAR LFRN 061200Z 27010KT 9999 M02/M05=').oat, -2);
    assert.equal(parseMetarQnhOat('METAR LFRN 061200Z 27010KT 9999 15/10 Q1015').oat, 15);
});
