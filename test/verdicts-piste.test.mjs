import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

const _ls = new Map();
globalThis.localStorage = {
    getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
    setItem: (k, v) => _ls.set(k, String(v)),
    removeItem: (k) => _ls.delete(k),
};

const tp = await import('../js/takeoff-performance.js');
const { enrichAirport, forgetAirport } = await import('../js/terrains.js');
const { getActiveAircraft } = await import('../js/aircraft-fleet.js');
const { state } = await import('../js/core.js');
const { selectBestRunway } = await import('../js/engine.js');

const FT_TO_M = 0.3048;
const crees = [];
let numero = 0;

function terrain(longueurFt, pistes = ['09 (090°)/27 (270°)']) {
    const code = `XQ${String.fromCharCode(65 + Math.floor(numero / 26))}${String.fromCharCode(65 + (numero % 26))}`;
    numero++;
    const longueurs = longueurFt == null ? {} : { runwayLengths: { '09': longueurFt, '27': longueurFt }, longestRunway: longueurFt };
    enrichAirport(code, { lat: 48, lon: -3, runways: pistes, surface: 'ASP', ...longueurs });
    crees.push(code);
    return code;
}

function metar(code, temps = '00000KT 9999 FEW040') {
    return { raw: `${code} 121000Z ${temps} 15/10 Q1013`, qnh: 1013, oat: 15, elevationFt: 0 };
}

const reference = () => tp.evaluateLandingFromRaw(terrain(30000), metar('XQZZ'));

let langue;
before(() => { langue = state.lang; state.lang = 'fr'; });
after(() => { state.lang = langue; for (const c of crees) forgetAirport(c); });

describe('Verdict d\'atterrissage (evaluateLandingFromRaw)', () => {
    test('[R113] : altitude du terrain, QNH, température, code ou message absents, aucun verdict', () => {
        const code = terrain(9000);
        const m = metar(code);
        assert.equal(tp.evaluateLandingFromRaw(code, { ...m, elevationFt: undefined }), null);
        assert.equal(tp.evaluateLandingFromRaw(code, { ...m, elevationFt: NaN }), null);
        assert.equal(tp.evaluateLandingFromRaw(code, { ...m, qnh: null }), null);
        assert.equal(tp.evaluateLandingFromRaw(code, { ...m, oat: null }), null);
        assert.equal(tp.evaluateLandingFromRaw('', m), null);
        assert.equal(tp.evaluateLandingFromRaw(code, null), null);
    });

    test('R59 : l\'atterrissage est jugé sur la LDA de la piste en service', () => {
        const r = tp.evaluateLandingFromRaw(terrain(9000), metar('XQZZ'));
        assert.equal(r.runwayName, '09');
        assert.equal(r.distLabel, 'LDA 09');
        assert.equal(r.runwayLength, Math.floor(r.declared.lda / FT_TO_M));
        assert.equal(r.forecast, true, 'verdict tiré d\'un message, marqué comme prévision');
    });

    test('R33 : 50 ft majoré de la marge de la fiche avion, marge restante = LDA − 50 ft majoré', () => {
        const r = tp.evaluateLandingFromRaw(terrain(9000), metar('XQZZ'));
        assert.equal(r.marginPct, tp.safetyMarginPct(getActiveAircraft()));
        assert.equal(r.fiftyMargined, Math.round(r.fiftyFt * (1 + r.marginPct / 100)));
        assert.equal(r.margin, r.runwayLength - r.fiftyMargined);
    });

    test('R59 : 50 ft corrigé plus long que la LDA, atterrissage impossible', () => {
        const { fiftyFt } = reference();
        const r = tp.evaluateLandingFromRaw(terrain(fiftyFt - 60), metar('XQZZ'));
        assert.ok(r.runwayLength < r.fiftyFt);
        assert.equal(r.level, 'danger');
        assert.match(r.message, /^ATTERRISSAGE IMPOSSIBLE/);
        assert.match(r.message, /manque \d+ m/);
    });

    test('R59 : 50 ft corrigé dans la LDA mais pas sa marge, piste limitative', () => {
        const { fiftyFt, fiftyMargined } = reference();
        const r = tp.evaluateLandingFromRaw(terrain(Math.round((fiftyFt + fiftyMargined) / 2)), metar('XQZZ'));
        assert.ok(r.fiftyFt <= r.runwayLength && r.runwayLength < r.fiftyMargined);
        assert.equal(r.level, 'limitative');
        assert.match(r.message, /^PISTE LIMITATIVE \(atterrissage\)/);
        assert.ok(r.margin < 0, 'marge négative : la distance majorée dépasse la LDA');
    });

    test('R59 : marge tenue mais moins de 20 % de piste restante, marge faible', () => {
        const { fiftyMargined } = reference();
        const r = tp.evaluateLandingFromRaw(terrain(fiftyMargined + 60), metar('XQZZ'));
        assert.ok(r.margin >= 0);
        assert.ok(r.margin / r.runwayLength < tp.CAUTION_PCT / 100);
        assert.equal(r.level, 'caution');
        assert.match(r.message, /^Marge faible/);
    });

    test('R59 : au moins 20 % de piste restante après la marge, atterrissage OK', () => {
        const { fiftyMargined } = reference();
        const r = tp.evaluateLandingFromRaw(terrain(Math.ceil(fiftyMargined / 0.8) + 60), metar('XQZZ'));
        assert.ok(r.margin / r.runwayLength >= tp.CAUTION_PCT / 100);
        assert.equal(r.level, 'ok');
        assert.match(r.message, /^Atterrissage OK/);
    });

    test('R59 : chaque niveau suit runwayLevel sur les mêmes distances', () => {
        const { fiftyFt, fiftyMargined } = reference();
        for (const len of [fiftyFt - 60, Math.round((fiftyFt + fiftyMargined) / 2), fiftyMargined + 60, fiftyMargined * 2]) {
            const r = tp.evaluateLandingFromRaw(terrain(len), metar('XQZZ'));
            assert.equal(r.level, tp.runwayLevel(r.fiftyFt, r.fiftyMargined, r.runwayLength), `piste de ${len} ft`);
        }
    });

    test('Longueur de piste inconnue : niveau inconnu, jamais OK', () => {
        const r = tp.evaluateLandingFromRaw(terrain(null), metar('XQZZ'));
        assert.equal(r.level, 'unknown');
        assert.equal(r.runwayLength, null);
        assert.equal(r.margin, null);
        assert.match(r.message, /longueur de piste inconnue/);
    });

    test('[R63] : vent de face crédité à 50 %, piste face au vent retenue', () => {
        const code = terrain(9000);
        const calme = tp.evaluateLandingFromRaw(code, metar(code));
        const r = tp.evaluateLandingFromRaw(code, metar(code, '27015KT 9999 FEW040'));
        assert.equal(r.runwayName, '27');
        assert.ok(r.headwindKt > 0);
        assert.equal(r.windFactor, Math.max(0.85, 1 - 0.5 * r.headwindKt / 100));
        assert.equal(tp.correctedLandingDistance(0, 15, 1000, 2000, { headwindKt: 40 }).windFactor, 0.85, 'plancher ×0,85');
        assert.ok(r.fiftyFt < calme.fiftyFt);
        assert.match(r.message, /vent de face \d+ kt/);
    });

    test('R91 : pluie dans le temps présent, piste mouillée et distance allongée', () => {
        const code = terrain(9000);
        const sec = tp.evaluateLandingFromRaw(code, metar(code));
        const r = tp.evaluateLandingFromRaw(code, metar(code, '00000KT 6000 RA BKN020'));
        assert.equal(r.surfaceFactor, tp.surfaceFactorFor('landing', false, { wet: true }));
        assert.ok(r.surfaceFactor > 1);
        assert.ok(r.fiftyFt > sec.fiftyFt);
    });

    test('Message en anglais quand l\'interface est en anglais', () => {
        const code = terrain(9000);
        try {
            state.lang = 'en';
            assert.match(tp.evaluateLandingFromRaw(code, metar(code)).message, /^Landing OK/);
        } finally {
            state.lang = 'fr';
        }
    });
});

describe('Verdict de décollage (evaluateTakeoffFromRaw)', () => {
    const refDecollage = () => tp.evaluateTakeoffFromRaw(terrain(30000), metar('XQZZ'));

    test('R113 : altitude du terrain, QNH, température, code ou message absents, aucun verdict', () => {
        const code = terrain(9000);
        const m = metar(code);
        assert.equal(tp.evaluateTakeoffFromRaw(code, { ...m, elevationFt: undefined }), null);
        assert.equal(tp.evaluateTakeoffFromRaw(code, { ...m, elevationFt: NaN }), null);
        assert.equal(tp.evaluateTakeoffFromRaw(code, { ...m, qnh: null }), null);
        assert.equal(tp.evaluateTakeoffFromRaw(code, { ...m, oat: null }), null);
        assert.equal(tp.evaluateTakeoffFromRaw('', m), null);
        assert.equal(tp.evaluateTakeoffFromRaw(code, null), null);
    });

    test('R59 : piste en service renseignée, roulement et 50 ft majorés de la même marge', () => {
        const r = tp.evaluateTakeoffFromRaw(terrain(9000), metar('XQZZ'));
        assert.equal(r.runwayName, '09');
        assert.equal(r.fiftyMargined, Math.round(r.fiftyFt * (1 + r.marginPct / 100)));
        assert.equal(r.rollMargined, Math.round(r.groundRoll * (1 + r.marginPct / 100)));
        assert.equal(r.margin, r.runwayLength - r.fiftyMargined);
    });

    test('R59 : 50 ft corrigé plus long que la TODA, décollage impossible', () => {
        const { fiftyFt } = refDecollage();
        const r = tp.evaluateTakeoffFromRaw(terrain(fiftyFt - 60), metar('XQZZ'));
        assert.equal(r.level, 'danger');
        assert.match(r.message, /^DÉCOLLAGE IMPOSSIBLE/);
    });

    test('R59 : 50 ft corrigé dans la TODA mais pas sa marge, piste limitative', () => {
        const { fiftyFt, fiftyMargined } = refDecollage();
        const r = tp.evaluateTakeoffFromRaw(terrain(Math.round((fiftyFt + fiftyMargined) / 2)), metar('XQZZ'));
        assert.equal(r.level, 'limitative');
        assert.match(r.message, /^PISTE LIMITATIVE \(décollage\)/);
    });

    test('R59 : au moins 20 % de piste restante après la marge, décollage OK', () => {
        const { fiftyMargined } = refDecollage();
        const r = tp.evaluateTakeoffFromRaw(terrain(Math.ceil(fiftyMargined / 0.8) + 60), metar('XQZZ'));
        assert.equal(r.level, 'ok');
        assert.match(r.message, /^Décollage OK/);
    });

    test('Longueur de piste inconnue : niveau inconnu, jamais OK', () => {
        const r = tp.evaluateTakeoffFromRaw(terrain(null), metar('XQZZ'));
        assert.equal(r.level, 'unknown');
        assert.equal(r.runwayLength, null);
        assert.match(r.message, /longueur de piste inconnue/);
    });
});

describe('Piste à sens unique et texte du vent', () => {
    test('R152 : une piste publiée dans un seul sens est retenue, même vent arrière', () => {
        const sel = selectBestRunway(['09 (090°)'], { dir: 270, speed: 15 });
        assert.equal(sel.active?.name, '09');
        assert.equal(sel.active.oppositeName, null);
        assert.ok(sel.active.hw < 0, 'composante arrière');
    });

    test('R152 : à côté de pistes à double sens, la piste à sens unique face au vent l\'emporte', () => {
        const pistes = ['10L (101°)/28R (281°)', '32 (320°)'];
        assert.equal(selectBestRunway(pistes, { dir: 320, speed: 20 }).active.name, '32');
        assert.equal(selectBestRunway(pistes, { dir: 140, speed: 20 }).active.name, '10L');
    });

    test('[R152] : vent arrière sur une piste à sens unique, majoré dans le verdict d\'atterrissage', () => {
        const code = terrain(9000, ['09 (090°)']);
        const calme = tp.evaluateLandingFromRaw(code, metar(code));
        const r = tp.evaluateLandingFromRaw(code, metar(code, '27015KT 9999 FEW040'));
        assert.equal(r.runwayName, '09');
        assert.ok(r.headwindKt < 0);
        assert.ok(r.windFactor > 1);
        assert.ok(r.fiftyFt > calme.fiftyFt);
        assert.match(r.message, /vent arrière \d+ kt/);
    });

    test('R152 : vent arrière sur une piste à sens unique, majoré dans le verdict de décollage', () => {
        const code = terrain(9000, ['09 (090°)']);
        const calme = tp.evaluateTakeoffFromRaw(code, metar(code));
        const r = tp.evaluateTakeoffFromRaw(code, metar(code, '27015KT 9999 FEW040'));
        assert.equal(r.runwayName, '09');
        assert.ok(r.headwindKt < 0);
        assert.ok(r.fiftyFt > calme.fiftyFt);
        assert.match(r.message, /vent arrière \d+ kt/);
    });

    test('Sans vent, le verdict d\'atterrissage dit « vent calme », jamais « vent de face 0 kt »', () => {
        const code = terrain(9000);
        const r = tp.evaluateLandingFromRaw(code, metar(code));
        assert.match(r.message, /· vent calme/);
        assert.doesNotMatch(r.message, /vent de face 0 kt/);
    });

    test('Vent pile en travers : « vent de travers », pas « vent calme »', () => {
        const code = terrain(9000);
        const r = tp.evaluateLandingFromRaw(code, metar(code, '18010KT 9999 FEW040'));
        assert.equal(r.headwindKt, 0);
        assert.match(r.message, /vent de travers 10 kt/);
        assert.doesNotMatch(r.message, /vent calme/);
    });

    test('texteVentPiste : calme, travers, face et arrière, en français et en anglais', () => {
        assert.equal(tp.texteVentPiste(null, null, true), '');
        assert.equal(tp.texteVentPiste(0, null, true), 'vent calme');
        assert.equal(tp.texteVentPiste(0, 0.4, true), 'vent calme');
        assert.equal(tp.texteVentPiste(0, 12, true), 'vent de travers 12 kt');
        assert.equal(tp.texteVentPiste(8, 3, true), 'vent de face 8 kt');
        assert.equal(tp.texteVentPiste(-6, 3, true), 'vent arrière 6 kt');
        assert.equal(tp.texteVentPiste(0, null, false), 'calm wind');
        assert.equal(tp.texteVentPiste(0, 12, false), 'crosswind 12 kt');
        assert.equal(tp.texteVentPiste(8, null, false), 'headwind 8 kt');
        assert.equal(tp.texteVentPiste(-6, null, false), 'tailwind 6 kt');
    });
});

describe('Calcul des perfs sans accès à la page', () => {
    test('takeoff-performance.js ne lit ni la page ni le navigateur', async () => {
        const { readFile } = await import('node:fs/promises');
        const src = await readFile(new URL('../js/takeoff-performance.js', import.meta.url), 'utf8');
        assert.doesNotMatch(src, /\bdocument\.|\bwindow\./);
    });

    test('R91 : piste mouillée lue sur le texte du METAR analysé', async () => {
        const { analyserMETAR } = await import('../js/engine.js');
        const { _detectWetFromMetar } = await import('../js/takeoff-performance.js');
        assert.deepEqual(_detectWetFromMetar(analyserMETAR('LFRS 121400Z 24010KT 6000 RA BKN020 12/10 Q1010')), { wet: true, contaminated: false });
        assert.deepEqual(_detectWetFromMetar(analyserMETAR('LFRS 121400Z 24010KT 9999 FEW030 12/10 Q1010')), { wet: false, contaminated: false });
        assert.deepEqual(_detectWetFromMetar({ isMetar: true, base: {} }), { wet: false, contaminated: false });
    });
});

describe('Distances déclarées affichées telles que publiées par le SIA', async () => {
    const { readFile } = await import('node:fs/promises');
    const { _importForTests: siaPourTests } = await import('../js/sia-data.js');
    const { takeoffProfileSvg, landingProfileSvg } = await import('../js/takeoff-profile.js');
    const sia = JSON.parse(await readFile(new URL('../data/sia-runways.json', import.meta.url), 'utf8')).items;
    const lfrv22 = sia.LFRV.find(r => r.d === '04/22');

    function poser(icao, rwy) {
        siaPourTests({ [icao]: [rwy] });
        enrichAirport(icao, { lat: rwy.t1?.lat ?? 48, lon: rwy.t1?.lon ?? -3, runways: [`${rwy.t1.id}/${rwy.t2.id}`], surface: 'ASP' });
    }
    function oublier(icao) {
        forgetAirport(icao);
        siaPourTests({});
    }
    const ventDans = id => `${String(parseInt(id, 10) * 10).padStart(3, '0')}10KT 9999 FEW040`;

    test('AIP AD 2.13 : LFRV 22, TODA et LDA de 1530 m affichées 1530 m, jamais 1529 m', () => {
        poser('LFRV', lfrv22);
        try {
            const t = tp.evaluateTakeoffFromRaw('LFRV', metar('LFRV', ventDans('22')));
            const l = tp.evaluateLandingFromRaw('LFRV', metar('LFRV', ventDans('22')));
            assert.equal(t.runwayName, '22');
            assert.equal(l.runwayName, '22');
            assert.equal(t.runwayLengthM, 1530);
            assert.equal(l.runwayLengthM, 1530);
            assert.equal(tp.longueurDispoM(t), 1530);
            assert.equal(tp.longueurDispoM(l), 1530);
            assert.equal(t.runwayLength, Math.floor(1530 / FT_TO_M), 'calcul interne en ft, arrondi prudent inchangé');
            assert.equal(l.runwayLength, Math.floor(1530 / FT_TO_M));
            assert.doesNotMatch(t.message, /1529/);
            assert.doesNotMatch(l.message, /1529/);
            assert.match(takeoffProfileSvg(t), />1530 m</);
            assert.doesNotMatch(takeoffProfileSvg(t), /1529 m/);
            assert.doesNotMatch(landingProfileSvg(l), /1529 m/);
        } finally { oublier('LFRV'); }
    });

    test('AIP AD 2.13 : piste limitative, la TODA du message est celle du SIA', () => {
        poser('LFRV', lfrv22);
        try {
            state.lang = 'fr';
            const t = tp.evaluateTakeoffFromRaw('LFRV', { ...metar('LFRV', ventDans('22')), elevationFt: 14000, oat: 40 });
            assert.ok(['limitative', 'danger'].includes(t.level), t.level);
            assert.match(t.message, /TODA 1530 m/);
            assert.doesNotMatch(t.message, /1529/);
        } finally { oublier('LFRV'); }
    });

    test('AIP AD 2.13 : toute piste du SIA, longueur affichée = TODA au décollage, LDA à l\'atterrissage', () => {
        let vues = 0;
        for (const [icao, pistes] of Object.entries(sia)) {
            for (const rwy of pistes) {
                if (!rwy.t1?.id || !rwy.t2?.id) continue;
                for (const bout of [rwy.t1, rwy.t2]) {
                    if (!bout.dd || !/^\d{2}[LRC]?$/.test(bout.id) || !(bout.dd.toda > 0) || !(bout.dd.lda > 0)) continue;
                    poser(icao, rwy);
                    try {
                        const t = tp.evaluateTakeoffFromRaw(icao, metar(icao, ventDans(bout.id)));
                        const l = tp.evaluateLandingFromRaw(icao, metar(icao, ventDans(bout.id)));
                        assert.equal(t?.runwayName, bout.id, `${icao} ${bout.id} décollage`);
                        assert.equal(l?.runwayName, bout.id, `${icao} ${bout.id} atterrissage`);
                        assert.equal(tp.longueurDispoM(t), bout.dd.toda, `${icao} ${bout.id} TODA`);
                        assert.equal(tp.longueurDispoM(l), bout.dd.lda, `${icao} ${bout.id} LDA`);
                        assert.match(t.message, new RegExp(`TODA ${bout.dd.toda} m`), `${icao} ${bout.id}`);
                        vues++;
                    } finally { oublier(icao); }
                }
            }
        }
        assert.ok(vues > 400, `${vues} seuils vérifiés`);
    });

    test('AIP AD 2.13 [R59] : décollage, roulement jugé sur la TORA et 50 ft sur la TODA ; atterrissage, 50 ft jugé sur la LDA', () => {
        const niveaux = (distances) => {
            poser('XQZY', { d: '09/27', len: 1500, t1: { id: '09', dd: { tora: 1500, toda: 1500, asda: 1500, lda: 1500, ...distances } }, t2: { id: '27' } });
            try {
                return [tp.evaluateTakeoffFromRaw('XQZY', metar('XQZY')).level, tp.evaluateLandingFromRaw('XQZY', metar('XQZY')).level];
            } finally { oublier('XQZY'); }
        };
        assert.deepEqual(niveaux({}), ['ok', 'ok']);
        assert.deepEqual(niveaux({ tora: 300 }), ['limitative', 'ok']);
        assert.deepEqual(niveaux({ tora: 250 }), ['danger', 'ok']);
        assert.deepEqual(niveaux({ toda: 700 }), ['limitative', 'ok']);
        assert.deepEqual(niveaux({ toda: 600 }), ['danger', 'ok']);
        assert.deepEqual(niveaux({ lda: 550 }), ['ok', 'limitative']);
        assert.deepEqual(niveaux({ lda: 450 }), ['ok', 'danger']);
    });

    test('Écran et PDF lisent la même longueur en mètres, sans reconversion depuis les pieds', async () => {
        for (const f of ['../js/takeoff-ui.js', '../js/navlog-impression.js']) {
            const src = await readFile(new URL(f, import.meta.url), 'utf8');
            assert.doesNotMatch(src, /(ftToMDispo|FT_TO_M_DISPO)\([a-z]+\.runwayLength\)/, f);
            assert.match(src, /longueurDispoM\(/, f);
        }
    });

    test('Sans distance déclarée, repli sur la longueur physique en ft : calcul inchangé', () => {
        const r = tp.evaluateTakeoffFromRaw(terrain(9000), metar('XQZZ'));
        assert.equal(r.declared.source, 'physical');
        assert.equal(r.runwayLength, Math.floor(tp.ftToMAvail(9000) / FT_TO_M));
        assert.equal(r.margin, r.runwayLength - r.fiftyMargined);
        assert.equal(tp.longueurDispoM(r), tp.ftToMAvail(9000));
        assert.equal(tp.longueurDispoM({ runwayLength: 5019 }), tp.ftToMAvail(5019));
        assert.equal(tp.longueurDispoM({ runwayLength: null }), null);
        const inconnue = tp.evaluateLandingFromRaw(terrain(null), metar('XQZZ'));
        assert.equal(inconnue.runwayLengthM, null);
        assert.equal(tp.longueurDispoM(inconnue), null);
    });
});
