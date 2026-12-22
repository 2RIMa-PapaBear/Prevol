import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { accelererHorloge } from './aide-horloge.mjs';

accelererHorloge();

const elements = {};
globalThis.document = {
    getElementById: (id) => elements[id] ?? null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    dispatchEvent() {},
    body: { classList: { contains: () => false } },
    documentElement: { classList: { contains: () => false } },
};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = { addEventListener() {} };

const { state, memoSet, I18N } = await import('../js/core.js');
const { analyserMETAR, analyserTAF } = await import('../js/engine.js');
const { parseVisiToMeters } = await import('../js/metar.js');
const { metarVisiCeiling, metarCategorie } = await import('../js/vfr-minima.js');
const { evaluateGoNoGo, currentVmcLevel, performancesNonVerifiees, icingReasons, refreshFreezingLevel } = await import('../js/go-nogo.js');
const { evaluateIcingRisk, isothermeNecessaire } = await import('../js/freezing-level.js');
const { pastilleGivrage } = await import('../js/widgets.js');
const { enrichAirport, forgetAirport } = await import('../js/terrains.js');
const { metarAncien, ageMetarHtml, categorieAffichee, plafondAffiche, recommendedAlternate, showAlternates, degagementPdf } = await import('../js/alternates.js');
const { dataAgeUpdate, getLastMetarObsMs } = await import('../js/data-age.js');

const MIN = 60000;
const groupeHeure = (ms) => {
    const d = new Date(ms);
    return [d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()].map(x => String(x).padStart(2, '0')).join('') + 'Z';
};
const metar = (code, ageMin, corps = '24008KT 9999 FEW040 15/05 Q1015', nowMs = Date.now()) => `METAR ${code} ${groupeHeure(nowMs - ageMin * MIN)} ${corps}`;

memoSet('LFRV', { name: 'Vannes', lat: 47.7233, lon: -2.7186, elevation: 440 });
const PISTE = { runways: ['06 (060°)/24 (240°)'], longestRunway: 5000, runwayLengths: { '06': 5000, '24': 5000 } };
enrichAirport('LFRV', { name: 'Vannes', lat: 47.7233, lon: -2.7186, elevation: 440, ...PISTE });
const juger = (corps, extra = {}) => {
    Object.assign(state, {
        lang: 'fr', requestedIcao: 'LFRV', warningMessage: '', manualTargetHour: null, planDepartHour: null,
        _freezingLevel: null, _freezingDewC: null, _freezingUnavailable: false, _sigmets: [], _sigmetsUnavailable: false,
        _pressureTrend: null, _ventMesure: null, _ventPrevu: null,
        _airspaceCtx: { controlled: false, unknown: false, zonesRdp: [], isNight: false },
        lastParsed: analyserMETAR(metar('LFRV', 10, corps)),
    }, extra);
    return evaluateGoNoGo();
};
const textes = (r) => r.reasons.map(x => x.text).join('\n');

describe('SERA.2010 b) : vent absent du METAR [R163]', () => {
    test('/////KT : PRUDENCE et raison affichée, là où le même METAR avec vent donne GO', () => {
        const avec = juger('AUTO 24008KT 9999 NCD 15/02 Q1015');
        assert.equal(avec.verdict, 'GO', textes(avec));
        const sans = juger('AUTO /////KT 9999 NCD 15/02 Q1015');
        assert.equal(sans.verdict, 'CAUTION');
        assert.match(textes(sans), /Vent absent du METAR/);
    });
    test('vent calme : transmis, donc aucune raison', () => {
        assert.equal(juger('AUTO 00000KT 9999 NCD 15/02 Q1015').verdict, 'GO');
    });
    test('un NO-GO reste un NO-GO ; la raison existe en anglais', () => {
        const r = juger('AUTO /////KT 0800 FG OVC002 15/14 Q1015', { lang: 'en' });
        assert.equal(r.verdict, 'NO-GO');
        assert.match(textes(r), /Wind missing from the METAR/);
    });
});

describe('Givrage cellule sans isotherme 0 °C [R164]', () => {
    test('T, Td et nuages jugés sans isotherme, sans isotherme inventé dans le message', () => {
        state.lang = 'fr';
        assert.deepEqual(evaluateIcingRisk(null, 'BKN010', 0, -1), { level: 'danger', message: 'GIVRAGE PROBABLE — T 0°C, Td -1°C' });
        assert.deepEqual(evaluateIcingRisk(null, 'BKN010', -10, null), { level: 'caution', message: 'Risque de givrage — T -10°C' });
    });
    test('rien à signaler sans isotherme : null, jamais « ok »', () => {
        for (const [n, t, td] of [['BKN010', 10, 2], ['CAVOK', 15, 2], ['SKC', -10, null], ['BKN010', null, null]]) {
            assert.equal(evaluateIcingRisk(null, n, t, td), null, `${n} ${t}/${td}`);
        }
    });
    test('verdict : BKN030, 0/-1 °C donne NO-GO même sans isotherme', () => {
        const r = juger('24008KT 9999 BKN030 00/M01 Q1015');
        assert.equal(r.verdict, 'NO-GO');
        assert.match(textes(r), /GIVRAGE PROBABLE/);
    });
});

describe('Pastille de givrage cellule [R166]', () => {
    test('sans résultat : « -- », jamais « Aucun risque »', () => {
        for (const lang of ['fr', 'en']) {
            state.lang = lang;
            assert.match(pastilleGivrage(null), />--</);
            assert.ok(!pastilleGivrage(null).includes(I18N[lang].lblIcingOk));
            assert.ok(pastilleGivrage({ level: 'ok' }).includes(I18N[lang].lblIcingOk));
        }
    });
    test('risque : couleur du niveau, message échappé', () => {
        assert.match(pastilleGivrage({ level: 'danger', message: '<b>' }), /icing-danger.*&lt;b&gt;/);
        assert.match(pastilleGivrage({ level: 'caution', message: 'x' }), /icing-caution/);
    });
});

describe('Givrage sous des nuages de base non mesurée [R173]', () => {
    test('T et Td : mêmes niveaux qu’avec un plafond mesuré', () => {
        state.lang = 'fr';
        for (const n of ['BKN///', 'OVC///']) {
            for (const [t, td, niveau] of [[0, -4, 'danger'], [2, -1, 'danger'], [-10, null, 'caution']]) {
                assert.equal(evaluateIcingRisk(null, n, t, td)?.level, niveau, `${n} ${t}/${td}`);
                assert.equal(evaluateIcingRisk(null, 'BKN010', t, td)?.level, niveau, `BKN010 ${t}/${td}`);
            }
        }
    });
    test('isotherme à 10 000 ft ou plus bas : PRUDENCE ; au-dessus, pas de risque', () => {
        assert.deepEqual(evaluateIcingRisk(3000, 'BKN///', 8, 6), { level: 'caution', message: 'Givrage en nuage possible — base des nuages non mesurée, isotherme 0°C à 3000 ft' });
        assert.equal(evaluateIcingRisk(10000, 'OVC///', null, null).level, 'caution');
        assert.deepEqual(evaluateIcingRisk(10001, 'OVC///', 20, 10), { level: 'ok', message: 'Isotherme 0°C à 10001 ft — air négatif hors altitudes VFR usuelles' });
        state.lang = 'en';
        assert.match(evaluateIcingRisk(3000, 'BKN///', 8, 6).message, /^In-cloud icing possible — cloud base not measured/);
        state.lang = 'fr';
    });
    test('couche non mesurée au-dessus d’une couche basse : comptée ; FEW et SCT ne comptent pas', () => {
        assert.equal(evaluateIcingRisk(5000, 'BKN010 OVC///', 12, 8).level, 'caution');
        assert.equal(evaluateIcingRisk(5000, 'BKN 1000ft | OVC///', 12, 8).level, 'caution');
        assert.equal(evaluateIcingRisk(5000, 'BKN 1000ft | OVC 3000ft', 12, 8).level, 'ok');
        for (const n of ['FEW///', 'SCT///', 'NSC']) assert.equal(evaluateIcingRisk(3000, n, 8, 6).level, 'ok', n);
    });
    test('verdict d’un METAR analysé, et isotherme indisponible', () => {
        const lu = (corps, extra) => textes(juger(corps, extra));
        assert.equal(juger('AUTO 24008KT 9999 BKN/// 00/M03 Q1015').verdict, 'NO-GO');
        assert.match(lu('AUTO 24008KT 9999 BKN/// 08/M03 Q1015', { _freezingLevel: 3000 }), /Givrage en nuage possible/);
        assert.match(lu('AUTO 24008KT 9999 BKN/// 08/M03 Q1015', { _freezingUnavailable: true }), /Isotherme 0 °C indisponible/);
        assert.doesNotMatch(lu('AUTO 24008KT 9999 BKN/// 18/02 Q1015', { _freezingUnavailable: true }), /Isotherme/);
    });
});

describe('Tuile Météo du dossier et plafond non mesuré [R174]', () => {
    test('même lecture que le verdict', () => {
        for (const [ciel, niveau, verdict] of [['BKN///', 'plafond_inconnu', 'CAUTION'], ['OVC///', 'plafond_inconnu', 'CAUTION'], ['NSC', 'ok', 'GO'], ['BKN040', 'ok', 'GO'], ['BKN010 OVC///', 'ok', 'GO'], ['//////', 'unverified', 'NO-GO'], ['OVC003', 'danger', 'NO-GO']]) {
            assert.equal(juger(`AUTO 24008KT 9999 ${ciel} 15/02 Q1015`).verdict, verdict, ciel);
            assert.equal(currentVmcLevel(), niveau, ciel);
        }
    });
});

describe('Isotherme 0 °C non chargé [R165]', () => {
    const ISO = /Isotherme 0 °C indisponible/;
    test('PRUDENCE par temps froid sous un plafond, rien pendant le chargement', () => {
        const froid = '24008KT 9999 BKN030 06/M03 Q1015';
        assert.equal(juger(froid).verdict, 'GO');
        const r = juger(froid, { _freezingUnavailable: true });
        assert.equal(r.verdict, 'CAUTION');
        assert.match(textes(r), ISO);
    });
    test('rien par temps doux, ni sans plafond', () => {
        assert.equal(juger('24008KT 9999 BKN030 18/02 Q1015', { _freezingUnavailable: true }).verdict, 'GO');
        assert.equal(juger('24008KT CAVOK 06/M03 Q1015', { _freezingUnavailable: true }).verdict, 'GO');
    });
    test('un givrage déjà probable n’est pas doublé ; un risque modéré l’est', () => {
        assert.doesNotMatch(textes(juger('24008KT 9999 BKN030 00/M01 Q1015', { _freezingUnavailable: true })), ISO);
        assert.match(textes(juger('24008KT 9999 BKN030 M05/M06 Q1015', { _freezingUnavailable: true })), ISO);
    });
    test('seuil de température, et température inconnue', () => {
        assert.equal(isothermeNecessaire(['BKN030'], 10), true);
        assert.equal(isothermeNecessaire(['BKN030'], 11), false);
        assert.equal(isothermeNecessaire(['BKN030'], null), true);
        assert.equal(isothermeNecessaire(['', 'CAVOK'], null), false);
    });
    test('TAF : température jamais transmise, plafond d’un TEMPO pris à l’heure visée seulement', () => {
        Object.assign(state, { _freezingLevel: null, _freezingDewC: null, _freezingUnavailable: true });
        const taf = { base: { nuage: [{ start: 0, end: 24, val: 'FEW040' }], temp: [] }, tempo: [{ start: 12, end: 15, nuage: 'BKN020' }] };
        assert.match(icingReasons(taf, 13)[0].text, ISO);
        assert.deepEqual(icingReasons(taf, 16), []);
    });
    test('drapeau posé après la réponse, levé au retour des données', async () => {
        const fetchAvant = globalThis.fetch;
        const alerte = mock.method(console, 'warn', () => {});
        state.lastParsed = null;
        state._freezingLevel = null;
        state._freezingUnavailable = false;
        try {
            globalThis.fetch = async () => new Response('', { status: 503 });
            const attente = refreshFreezingLevel('LFRV');
            assert.equal(state._freezingUnavailable, false);
            await attente;
            assert.equal(state._freezingUnavailable, true);
            globalThis.fetch = async () => new Response(JSON.stringify({ current: { freezing_level_height: 1000, dew_point_2m: 3 } }), { headers: { 'content-type': 'application/json' } });
            await refreshFreezingLevel('LFRV');
            assert.equal(state._freezingUnavailable, false);
            assert.equal(state._freezingLevel, 3281);
            enrichAirport('ZZZ9', { lat: 46.5, lon: 1.5, name: 'Sans météo propre' });
            await refreshFreezingLevel('ZZZ9');
            assert.equal(state._freezingUnavailable, false, 'coordonnées prises dans la base des terrains');
        } finally {
            forgetAirport('ZZZ9');
            globalThis.fetch = fetchAvant;
            alerte.mock.restore();
        }
    });
});

describe('Dégagements : âge du METAR (R167)', () => {
    const dest = { lat: 48.069, lon: -1.734 };
    const ligne = (code, lat, lon, ageMin) => ({ code, name: code, lat, lon, raw: metar(code, ageMin), cat: { cat: 'VMC' }, ldg: { level: 'ok' } });
    const sia = () => ({ horAtsCode: null, prive: false });

    test('SERA.2010 b) [R167] : ancien à 116 min, ou sans heure lisible', () => {
        assert.equal(metarAncien(metar('LFSS', 115)), false);
        assert.equal(metarAncien(metar('LFSS', 117)), true);
        assert.equal(metarAncien('METAR LFSS 24008KT CAVOK'), true);
        assert.equal(metarAncien(undefined), true);
    });
    test('jamais recommandé, même mieux placé ; aucun recommandé si tous sont anciens', () => {
        assert.equal(recommendedAlternate([ligne('LFSS', 47.79, -1.56, 20), ligne('LFEQ', 47.481, -3.102, 20)], dest, sia), 'LFSS');
        assert.equal(recommendedAlternate([ligne('LFSS', 47.79, -1.56, 180), ligne('LFEQ', 47.481, -3.102, 20)], dest, sia), 'LFEQ');
        assert.equal(recommendedAlternate([ligne('LFSS', 47.79, -1.56, 180)], dest, sia), null);
    });
    test('âge écrit sur chaque ligne, colorié selon son niveau', () => {
        const now = Date.UTC(2026, 11, 22, 12, 0);
        assert.match(ageMetarHtml(now - 35 * MIN, now), /alt-age fresh.*METAR 35 min/);
        assert.match(ageMetarHtml(now - 190 * MIN, now), /alt-age old.*METAR 3 h 10/);
        assert.match(ageMetarHtml(null, now), /alt-age old.*METAR —/);
    });
    test('catégorie : ANCIEN distinct d’INCPL, LIMITE en français seulement', () => {
        const libelle = (cat, ageMin, fr = true) => categorieAffichee({ raw: metar('LFSS', ageMin), cat: { cat } }, fr).libelle;
        assert.equal(libelle('VMC', 180), 'ANCIEN');
        assert.equal(libelle('VMC', 180, false), 'OLD');
        assert.equal(libelle('NONE', 20), 'INCPL');
        assert.equal(libelle('MARGINAL', 20), 'LIMITE');
        assert.equal(libelle('MARGINAL', 20, false), 'MARGINAL');
        assert.equal(categorieAffichee({ raw: metar('LFSS', 180), cat: { cat: 'VMC' } }).cat, 'NONE');
    });
    test('plafond : « — » s’il n’est pas mesuré, « ∞ » seulement quand le ciel est sans plafond', () => {
        const plafond = (corps) => plafondAffiche(metar('LFSS', 20, `24008KT ${corps} 15/05 Q1015`));
        for (const corps of ['9999', '9999 //////', '9999 BKN///', '9999 FEW020 OVC///', '0800 FG']) assert.equal(plafond(corps), '—', corps);
        for (const corps of ['CAVOK', '9999 NSC', '9999 NCD', '9999 FEW020 SCT040']) assert.equal(plafond(corps), '∞', corps);
        assert.equal(plafond('9999 BKN012 OVC///'), '1200ft');
        assert.equal(plafond('0200 FG VV///'), '0ft');
        assert.equal(plafondAffiche(undefined), '—');
        assert.equal(plafondAffiche(metar('LFSS', 20, '24008KT 9999 ////// 15/05 Q1015 BECMG NSC')), '—', 'la tendance ne mesure rien');
    });
    test('PDF : ciel sans plafond « Illimité », plafond non mesuré « — », catégorie traduite', () => {
        const r = (corps, ageMin = 20, cat = 'VMC') => ({ raw: metar('LFSS', ageMin, `24008KT ${corps} 15/05 Q1015`), cat: { cat } });
        assert.deepEqual(degagementPdf(r('CAVOK')), { cat: 'VMC', ceilStr: 'Illimité' });
        assert.deepEqual(degagementPdf(r('9999 FEW020'), false), { cat: 'VMC', ceilStr: 'Unlimited' });
        assert.deepEqual(degagementPdf(r('9999 BKN///', 20, 'NONE')), { cat: 'INCPL', ceilStr: '—' });
        assert.deepEqual(degagementPdf(r('9999 BKN012')), { cat: 'VMC', ceilStr: '1200 ft' });
        assert.equal(degagementPdf(r('CAVOK', 180)).cat, 'ANCIEN');
        assert.equal(degagementPdf(r('CAVOK', 180), false).cat, 'OLD');
        assert.equal(degagementPdf(r('9999 BKN012', 20, 'MARGINAL')).cat, 'MARGINAL');
    });
    test('METAR ancien classé en dernier ; page restée ouverte : l’âge avance, puis la catégorie tombe', async () => {
        const fetchAvant = globalThis.fetch;
        const depart = Date.now();
        const reponse = (d) => new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json' } });
        globalThis.fetch = async (u) => {
            const url = decodeURIComponent(String(u));
            if (url.includes('stationinfo')) return reponse([{ icaoId: 'LFRH', site: 'Lorient', lat: 47.76, lon: -3.44 }, { icaoId: 'LFRN', site: 'Rennes', lat: 48.069, lon: -1.734 }]);
            if (url.includes('data/metar')) return reponse([{ icaoId: 'LFRH', rawOb: metar('LFRH', 300, '24008KT 9999 ////// 15/05 Q1015', depart) }, { icaoId: 'LFRN', rawOb: metar('LFRN', 100, undefined, depart) }]);
            return new Response('', { status: 404 });
        };
        const liste = { innerHTML: '', querySelectorAll: () => [] };
        elements['alternates-container'] = { style: {} };
        elements['alternates-list'] = liste;
        const spansAvant = document.querySelectorAll;
        document.querySelectorAll = () => [...liste.innerHTML.matchAll(/<span class="alt-age[^>]*data-obs="(\d*)">[^<]*<\/span>/g)]
            .map(([html, obs]) => ({ dataset: { obs }, set outerHTML(v) { liste.innerHTML = liste.innerHTML.replace(html, v); } }));
        let chaqueMinute = null, maintenant = depart;
        const minuterie = mock.method(globalThis, 'setInterval', (fn) => { chaqueMinute = fn; });
        const horloge = mock.method(Date, 'now', () => maintenant);
        state.lang = 'fr';
        try {
            await showAlternates('LFRV');
            assert.deepEqual([...liste.innerHTML.matchAll(/data-icao="(\w+)"/g)].map(m => m[1]), ['LFRN', 'LFRH']);
            assert.deepEqual([...liste.innerHTML.matchAll(/>(∞|—)<\/div>/g)].map(m => m[1]), ['∞', '—']);
            const age = () => Number(liste.innerHTML.match(/METAR 1 h (\d+)/)[1]);
            const debut = age();
            assert.match(liste.innerHTML, />VMC</);
            maintenant = depart + 5 * MIN;
            chaqueMinute();
            assert.equal(age(), debut + 5);
            assert.match(liste.innerHTML, />VMC</);
            maintenant = depart + 20 * MIN;
            chaqueMinute();
            assert.match(liste.innerHTML, />ANCIEN</);
            assert.doesNotMatch(liste.innerHTML, />VMC</);
        } finally {
            minuterie.mock.restore();
            horloge.mock.restore();
            globalThis.fetch = fetchAvant;
            document.querySelectorAll = spansAvant;
            delete elements['alternates-container'];
            delete elements['alternates-list'];
        }
    });
});

describe('Tuile Météo : âge du METAR du bon terrain [R168]', () => {
    test('METAR en A, puis TAF en B : B n’hérite pas de l’âge de A ; de retour en A, l’âge est gardé', () => {
        state.requestedIcao = 'LFRV';
        dataAgeUpdate(metar('LFRV', 30));
        const obs = getLastMetarObsMs();
        assert.ok(obs > 0);
        state.requestedIcao = 'LFRN';
        dataAgeUpdate(metar('LFRN', 60, '2212/2312 24008KT CAVOK'), { type: 'taf' });
        assert.equal(getLastMetarObsMs(), null);
        state.requestedIcao = 'LFRV';
        dataAgeUpdate(metar('LFRV', 60, '2212/2312 24008KT CAVOK'), { type: 'taf' });
        assert.equal(getLastMetarObsMs(), obs);
    });
    test('METAR d’une station voisine : son âge vaut pour le terrain demandé', () => {
        state.requestedIcao = 'LFEQ';
        dataAgeUpdate(metar('LFRV', 40));
        assert.ok(getLastMetarObsMs() > 0);
    });
    test('réseau coupé : l’âge du terrain affiché est gardé', () => {
        state.requestedIcao = 'LFRV';
        dataAgeUpdate(metar('LFRV', 30));
        const obs = getLastMetarObsMs();
        dataAgeUpdate(null, { offline: true });
        assert.equal(getLastMetarObsMs(), obs);
    });
});

describe('Densité-altitude très élevée et longueur de piste [R112]', () => {
    const CHAUD = '24008KT CAVOK 40/10 Q0995';
    const HAUT = { lat: 45.5, lon: 6.5, name: 'Terrain haut fictif', elevation: 6000 };
    const jugerPiste = (runways, longueurs = {}, extra = {}) => {
        enrichAirport('ZZHA', { ...HAUT, runways, ...longueurs });
        memoSet('ZZHA', { name: HAUT.name, lat: HAUT.lat, lon: HAUT.lon, elevation: HAUT.elevation });
        try { return juger(CHAUD, { requestedIcao: 'ZZHA', lastParsed: analyserMETAR(metar('ZZHA', 10, CHAUD)), ...extra }); } finally { forgetAirport('ZZHA'); }
    };
    test('piste inconnue : NO-GO, et la raison dit pourquoi, en français et en anglais', () => {
        const r = jugerPiste([]);
        assert.equal(r.verdict, 'NO-GO', textes(r));
        assert.match(textes(r), /Densité altitude ÉLEVÉE \(\d+ ft\).*, longueur de piste inconnue/);
        assert.match(textes(jugerPiste([], {}, { lang: 'en' })), /HIGH density altitude .*, runway length unknown/);
    });
    test('piste très longue : les distances jugent, la densité-altitude reste une prudence', () => {
        const r = jugerPiste(['06 (060°)/24 (240°)'], { longestRunway: 13000, runwayLengths: { '06': 13000, '24': 13000 } });
        const da = r.reasons.find(x => /Densité altitude/.test(x.text));
        assert.equal(da?.level, 'caution', textes(r));
        assert.doesNotMatch(da.text, /longueur de piste inconnue/);
    });
    test('Audit du 28/11/2026 : baisse du QNH de 3 hPa/h, NO-GO ; de 2 hPa/h, PRUDENCE', () => {
        const verdict = (trendHpaPerHour) => juger('AUTO 24008KT 9999 NCD 15/02 Q1015', { _pressureTrend: { trendHpaPerHour } }).verdict;
        assert.deepEqual([0, -2, -2.9, -3].map(verdict), ['GO', 'CAUTION', 'CAUTION', 'NO-GO']);
    });
    test('[R172] : densité-altitude basse et longueur inconnue, PRUDENCE et raison écrite, jamais GO', () => {
        const FRAIS = '24008KT 9999 NSC 15/02 Q1015';
        const jugerBas = (piste, lang = 'fr') => {
            enrichAirport('ZZHB', { ...HAUT, elevation: 200, runways: [], ...piste });
            try { return juger('', { lang, requestedIcao: 'ZZHB', lastParsed: analyserMETAR(metar('ZZHB', 10, FRAIS)) }); } finally { forgetAirport('ZZHB'); }
        };
        const r = jugerBas({});
        assert.equal(r.verdict, 'CAUTION');
        assert.match(textes(r), /^Longueur de piste inconnue — décollage non vérifié \(roulement estimé \d+ m\)$/);
        assert.match(textes(jugerBas({}, 'en')), /^Runway length unknown — takeoff not checked \(estimated roll \d+ m\)$/);
        const connue = jugerBas(PISTE);
        assert.equal(connue.verdict, 'GO', textes(connue));
    });
});

describe('visibilité en milles américains : les fractions sont lues juste', () => {
    test('SERA.5001 : brouillard sous un mille, jamais GO', () => {
        for (const v of ['1/4SM FG', 'M1/4SM FG', '1/2SM FG', '3/4SM BR']) assert.equal(juger(`24008KT ${v} CLR 15/05 A3001`).verdict, 'NO-GO', v);
        assert.equal(juger('24008KT 10SM CLR 15/05 A3001').verdict, 'GO');
    });
    test('METAR et TAF analysés : même distance que le message brut', () => {
        for (const [v, m] of [['1/4SM', 402], ['M1/4SM', 402], ['1/2SM', 805], ['3/4SM', 1207], ['1 1/2SM', 2414], ['3SM', 4828], ['P6SM', 9656], ['10SM', 16093]]) {
            assert.equal(parseVisiToMeters(v), m, v);
            assert.equal(parseVisiToMeters(analyserMETAR(metar('KZZZ', 10, `24008KT ${v} CLR 15/05 A3001`)).base.visi[0].val), m, `METAR ${v}`);
            assert.equal(parseVisiToMeters(analyserTAF(`TAF KZZZ 221100Z 2212/2312 24008KT ${v} SKC`).base.visi[0].val), m, `TAF ${v}`);
        }
    });
    test('un nombre dans les remarques n’est pas une visibilité', () => {
        assert.equal(metarVisiCeiling('KZZZ 221051Z 24010KT 1/2SM FG BKN020 12/12 A3001 RMK AO2 WSHFT 1715').visiM, 805);
        assert.equal(metarCategorie('KZZZ 221051Z 24010KT 10SM FEW020 12/10 A3001 RMK AO2 WSHFT 1015').cat, 'VMC');
        assert.equal(metarVisiCeiling('LFRN 221000Z 24010KT 9999 NSC 12/08 Q1015 RMK BKN010').ceilingFt, 1000, 'un plafond noté en remarque compte toujours');
    });
});

describe('Densité-altitude non vérifiée : jamais GO [R171]', () => {
    const DA = /Densité-altitude et décollage non vérifiés — (.+)/;
    test('METAR sans QNH, sans température, ou sans les deux : PRUDENCE et cause écrite', () => {
        for (const [corps, cause] of [
            ['24008KT 9999 NSC 15/02', 'QNH absent du METAR'],
            ['24008KT 9999 NSC Q1015', 'température absente du METAR'],
            ['24008KT 9999 NSC', 'QNH et température absents du METAR'],
        ]) {
            const r = juger(corps);
            assert.equal(r.verdict, 'CAUTION', corps);
            assert.equal(textes(r).match(DA)?.[1], cause, corps);
        }
    });
    test('METAR d’une station voisine : la station est nommée', () => {
        const r = juger('', { warningMessage: 'station voisine', lastParsed: analyserMETAR(metar('LFRH', 10, '24008KT 9999 NSC 15/02 Q1015')) });
        assert.equal(r.verdict, 'CAUTION');
        assert.equal(textes(r).match(DA)?.[1], 'QNH et température mesurés à LFRH, pas à LFRV');
    });
    test('TAF : PRUDENCE, avec renvoi au METAR', () => {
        const d = new Date();
        const j = (n) => String(new Date(d.getTime() + n * 86400000).getUTCDate()).padStart(2, '0');
        const r = juger('', { lastParsed: analyserTAF(`TAF LFRV ${j(0)}0000Z ${j(0)}00/${j(1)}06 24008KT 9999 NSC`) });
        assert.equal(r.verdict, 'CAUTION', textes(r));
        assert.match(textes(r), DA);
        assert.match(textes(r), /un TAF ne donne pas le QNH/);
    });
    test('METAR complet du terrain : aucune raison ; un NO-GO reste NO-GO', () => {
        assert.equal(juger('24008KT 9999 NSC 15/02 Q1015').verdict, 'GO');
        assert.equal(juger('24008KT 0400 FG NSC 15/14').verdict, 'NO-GO');
    });
    test('texte anglais', () => {
        const p = analyserMETAR(metar('LFRV', 10, '24008KT 9999 NSC 15/02'));
        assert.equal(performancesNonVerifiees(p, 'LFRV', false).text, 'Density altitude and takeoff not checked — QNH missing from the METAR');
    });
});

describe('Nuit du verdict : heure du vol, pas heure de préparation', () => {
    test('Règlement (UE) 923/2012 art. 2 [R109] : heure choisie sur le TAF, sinon départ prévu, sinon maintenant', () => {
        const Z = (h, m = 0) => Date.UTC(2026, 5, 21, h, m);
        const taf = { ...analyserTAF('TAF LFRV 211100Z 2112/2218 24008KT 9999 NSC'), startYear: 2026, startMonth: 6, startDay: 21 };
        let maintenant = Z(12);
        const horloge = mock.method(Date, 'now', () => maintenant);
        globalThis.SunCalc = { getTimes: () => ({ dawn: new Date(Z(4)), sunrise: new Date(Z(4, 30)), sunset: new Date(Z(21)), dusk: new Date(Z(21, 40)) }) };
        const nuit = (manualTargetHour, planDepartHour) => {
            const r = juger('', { lastParsed: taf, manualTargetHour, planDepartHour });
            return [r.verdict, /Nuit aéronautique/.test(textes(r))];
        };
        const DE_NUIT = ['NO-GO', true], DE_JOUR = ['CAUTION', false];
        try {
            assert.deepEqual(nuit(22, 15), DE_NUIT);
            assert.deepEqual(nuit(15, 22), DE_JOUR);
            assert.deepEqual(nuit(null, 22), DE_NUIT);
            assert.deepEqual(nuit(null, null), DE_JOUR);
            maintenant = Z(22);
            assert.deepEqual(nuit(null, null), DE_NUIT);
        } finally {
            horloge.mock.restore();
            delete globalThis.SunCalc;
            Object.assign(state, { lastParsed: null, manualTargetHour: null, planDepartHour: null });
        }
    });
});
