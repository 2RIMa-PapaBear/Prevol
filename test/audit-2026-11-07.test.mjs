import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const doc = new EventTarget();
doc.getElementById = () => null;
doc.querySelector = () => null;
doc.querySelectorAll = () => [];
doc.body = { classList: { contains: () => false, add() {}, remove() {}, toggle() {} } };
doc.documentElement = { classList: { contains: () => false, add() {}, remove() {}, toggle() {} } };
globalThis.document = doc;
globalThis.window = new EventTarget();
const _ls = new Map();
globalThis.localStorage = {
    getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
    setItem: (k, v) => _ls.set(k, String(v)),
    removeItem: (k) => _ls.delete(k),
};
const _realSetTimeout = globalThis.setTimeout;
const _realSetInterval = globalThis.setInterval;
globalThis.setTimeout = () => 0;
globalThis.setInterval = () => 0;
let core, engine, metar, wind, gng, tp, sia, rn, dataAge, vfr, rz, sig, fp, fw, fleet, fmc;
try {
    core = await import('../js/core.js');
    engine = await import('../js/engine.js');
    metar = await import('../js/metar.js');
    wind = await import('../js/wind-components.js');
    gng = await import('../js/go-nogo.js');
    tp = await import('../js/takeoff-performance.js');
    sia = await import('../js/sia-data.js');
    rn = await import('../js/runway-notam.js');
    dataAge = await import('../js/data-age.js');
    vfr = await import('../js/vfr-minima.js');
    rz = await import('../js/route-zones.js');
    sig = await import('../js/sigmet.js');
    fp = await import('../js/flight-planner.js');
    fw = await import('../js/flight-window.js');
    fleet = await import('../js/aircraft-fleet.js');
    fmc = await import('../js/flight-map-collect.js');
} finally {
    globalThis.setTimeout = _realSetTimeout;
    globalThis.setInterval = _realSetInterval;
}
core.state.lang = 'fr';

const RWY_SIA = JSON.parse(fs.readFileSync(new URL('../data/sia-runways.json', import.meta.url), 'utf8')).items;
sia._importForTests({ LFRV: RWY_SIA.LFRV, LFOO: RWY_SIA.LFOO }, []);

const WT9_XWIND = 12;
const vent = (raw) => engine.analyserMETAR(raw).base.vent[0].val;

describe('P0-1 · vent VRB jamais ignoré (audit 07/11, R-02, C-01)', () => {
    test('Audit 07/11, R-02 : LFRV VRB14KT CAVOK, WT9 (limite 12 kt) → NO-GO traversier', () => {
        const r = gng.crosswindReason([vent('LFRV 071200Z VRB14KT CAVOK 10/06 Q1021')], ['04/22', '08/26'], 0, WT9_XWIND, true);
        assert.equal(r.level, 'danger');
        assert.match(r.text, /Vent variable VRB — traversier pris à 100 % \(14 kt\)/);
    });
    test('Audit 07/11, R-02 [R52] : VRB10G18KT → NO-GO sur la rafale (18 kt)', () => {
        const r = gng.crosswindReason([vent('LFRV 071200Z VRB10G18KT 9999 FEW030 14/07 Q1008')], ['04/22'], 0, WT9_XWIND, true);
        assert.equal(r.level, 'danger');
        assert.equal(Math.round(r.crosswindKt), 18);
    });
    test('Audit 07/11, R-02 : VRB03KT → traversier 3 kt, aucune alerte', () => {
        const w = wind.runwayWindComponents(metar.parseWindLoose('VRB03KT'), 220);
        assert.equal(w.crosswindKt, 3);
        assert.equal(gng.crosswindReason(['VRB03KT'], ['04/22'], 0, WT9_XWIND, true), null);
    });
    test('Audit 07/11, C-01 : décollage WT9 SL ISA avec VRB14 → vent arrière 14 kt, facteur 1,70', () => {
        const w = wind.runwayWindComponents(metar.parseWindLoose('VRB14KT'), 80);
        assert.equal(w.headwindKt, -14);
        const c = tp.correctedTakeoffDistance(0, 15, { headwindKt: w.headwindKt });
        assert.ok(Math.abs(c.windFactor - 1.70) < 1e-9, `windFactor ${c.windFactor}`);
        assert.equal(tp._headwindOnEnd('LFRV', { runways: ['08/26'] }, '08', metar.parseWindLoose('VRB14KT')), -14);
    });
});

describe('P0-2 · METAR sans visibilité ni nuages (audit 07/11, R-01)', () => {
    const RAW = 'LFRV 071200Z AUTO 24010KT //// // ////// 12/08 Q1015';
    test('SERA.5005 : visibilité et nuages non transmis → lacunes détectées, catégorie INCONNU', () => {
        const p = engine.analyserMETAR(RAW);
        const g = metar.metarDataGaps(p.base.visi[0].val, p.base.nuage[0].val);
        assert.deepEqual(g, { visi: true, cloud: true });
        assert.equal(engine.calculateFlightCategoryRobust(p.base.visi[0].val, p.base.nuage[0].val).cat, 'UNKNOWN');
    });
    test('SERA.5005 [R55] : verdict NO-GO « METAR incomplet », jamais GO', () => {
        globalThis.SunCalc = undefined;
        core.state.lastParsed = engine.analyserMETAR(RAW);
        core.state.requestedIcao = 'ZZZZ';
        const r = gng.evaluateGoNoGo();
        assert.equal(r.verdict, 'NO-GO');
        assert.ok(r.reasons.some(x => /METAR incomplet \(visibilité\/nuages non transmis\) — VMC non vérifiables/.test(x.text)));
        assert.equal(r.cat, 'UNKNOWN');
        core.state.lastParsed = null;
    });
    test('CAVOK reste VMC ; NCD avec 9999 reste évaluable', () => {
        const c = engine.analyserMETAR('LFRV 071200Z 24010KT CAVOK 12/08 Q1015');
        assert.deepEqual(metar.metarDataGaps(c.base.visi[0].val, c.base.nuage[0].val), { visi: false, cloud: false });
        assert.equal(engine.calculateFlightCategoryRobust(c.base.visi[0].val, c.base.nuage[0].val).cat, 'VMC');
        const n = engine.analyserMETAR('LFRV 071200Z AUTO 24010KT 9999 NCD 12/08 Q1015');
        assert.deepEqual(metar.metarDataGaps(n.base.visi[0].val, n.base.nuage[0].val), { visi: false, cloud: false });
        assert.equal(engine.calculateFlightCategoryRobust(n.base.visi[0].val, n.base.nuage[0].val).cat, 'VMC');
    });
});

describe('P0-3 · nuit aéronautique, une seule source (audit 07/11, E-02, R-08, R-09, R-16)', () => {
    const T = (h, m) => new Date(Date.UTC(2026, 10, 7, h, m, 0));
    const TIMES = { dawn: T(6, 43), sunrise: T(7, 15), sunset: T(16, 46), dusk: T(17, 19) };
    const stub = { getTimes: () => ({ ...TIMES }) };
    test('Règlement (UE) 923/2012 art. 2 : LFRV 07/11 → nightStart = min(17:19, 16:46 + 30) = 17:16Z ; nightEnd = max(06:43, 07:15 − 30) = 06:45Z', () => {
        globalThis.SunCalc = stub;
        const w = engine.aeroNightWindow(47.72, -2.72, T(12, 0));
        assert.equal(w.nightStart.getTime(), T(17, 16).getTime());
        assert.equal(w.nightEnd.getTime(), T(6, 45).getTime());
    });
    test('Règlement (UE) 923/2012 art. 2 : à 17:17Z nuit, WT9 (VFR jour) → NO-GO ; à 16:50Z jour + « fin de journée proche »', () => {
        globalThis.SunCalc = stub;
        assert.equal(engine.isAeroNight(47.72, -2.72, T(17, 17)), true);
        assert.equal(engine.isAeroNight(47.72, -2.72, T(16, 50)), false);
        const nuit = fw.computeFlightWindow(47.72, -2.72, T(17, 17));
        assert.equal(nuit.status, 'night');
        const r = gng.nightReason({ nightNow: true, vfrDayOnly: true }, true);
        assert.equal(r.level, 'danger');
        assert.match(r.text, /avion limité au VFR de jour/);
        const soir = fw.computeFlightWindow(47.72, -2.72, T(16, 50));
        assert.equal(soir.status, 'closing');
        assert.equal(soir.minutesLeft, 26);
        assert.match(gng.nightReason({ closingMin: soir.minutesLeft }, true).text, /Fin de journée proche \(26 min avant la nuit\)/);
    });
    test('Règlement (UE) 923/2012 art. 2 [R14] : pilote qualifié VFR de nuit → PRUDENCE, sauf avion limité au VFR de jour', () => {
        assert.equal(gng.nightReason({ nightNow: true }, true).level, 'danger');
        const q = gng.nightReason({ nightNow: true, qualifNuit: true }, true);
        assert.equal(q.level, 'caution');
        assert.equal(q.night, true);
        assert.match(q.text, /réserve 45 min \(NCO\.OP\.125\), 1 500 ft au-dessus du point le plus haut à 8 km, 2 000 ft en montagne ; plan de vol si vous volez de nuit hors des abords \(CTR, ou 12 km\)$/);
        assert.match(gng.nightReason({ nightNow: true, qualifNuit: true }, false).text, /1,500 ft above the highest point within 8 km, 2,000 ft in mountainous areas; flight plan if you fly at night beyond the aerodrome vicinity \(CTR, or 12 km\)$/);
        assert.equal(gng.nightReason({ navNight: true, qualifNuit: true }, false).level, 'caution');
        assert.match(gng.nightReason({ navNight: true, qualifNuit: true }, true).text, /^Départ, arrivée ou réserve de nuit — vol VFR de nuit/);
        assert.match(gng.nightReason({ navNight: true }, false).text, /^Night departure, arrival or reserve — night rating required$/);
        const jour = gng.nightReason({ nightNow: true, qualifNuit: true, vfrDayOnly: true }, true);
        assert.equal(jour.level, 'danger');
        assert.match(jour.text, /avion limité au VFR de jour/);
    });
    test('Règlement (UE) 923/2012 art. 2 : jamais « fin de journée proche (0 min) » — sous la minute, c\'est la nuit', () => {
        globalThis.SunCalc = stub;
        assert.equal(fw.computeFlightWindow(47.72, -2.72, new Date(T(17, 16).getTime() - 20000)).status, 'night');
        assert.equal(gng.nightReason({ closingMin: 0 }, true), null);
    });
    test('Règlement (UE) 923/2012 art. 2 : le matin, nuit avant 06:45Z, jour après', () => {
        globalThis.SunCalc = stub;
        assert.equal(engine.isAeroNight(47.72, -2.72, T(6, 44)), true);
        assert.equal(engine.isAeroNight(47.72, -2.72, T(6, 46)), false);
        assert.equal(fw.computeFlightWindow(47.72, -2.72, T(6, 30)).status, 'before');
    });
    test('NCO.OP.125 [R69] : départ 16:30Z + 30 min de vol + 30 min de réserve → vol de nuit, réserve 45 min', () => {
        globalThis.SunCalc = stub;
        const p = { lat: 47.72, lon: -2.72 };
        assert.equal(engine.flightIsNight(p, p, T(16, 30), 30, 0), false);
        assert.equal(engine.flightIsNight(p, p, T(16, 30), 30, 30), true);
        assert.equal(fp.regulatoryReserveMin({ isNight: true }), 45);
    });
    test('Règlement (UE) 923/2012 art. 2 : dossier PDF, ligne « Vol de nuit » ou NO-GO avion VFR jour en tête', () => {
        assert.deepEqual(fp.nightCoverRows({ night: false }, true), []);
        assert.equal(fp.nightCoverRows({ night: true, vfrDayOnly: true }, true)[0].label, 'NO-GO : avion VFR jour, vol de nuit');
        const [nuit] = fp.nightCoverRows({ night: true, vfrDayOnly: false }, true);
        assert.equal(nuit.label, 'Vol de nuit');
        assert.match(nuit.detail, /réserve 45 min \(NCO\.OP\.125\), 1 500 ft au-dessus du point le plus haut à 8 km, 2 000 ft en montagne$/);
        assert.match(fp.nightCoverRows({ night: true }, false)[0].detail, /1,500 ft above the highest point within 8 km, 2,000 ft in mountainous areas$/);
    });
    test('pied de page : une seule définition, la plus prudente', () => {
        assert.match(core.I18N.fr.lblAeroHours, /la plus prudente des deux limites, fin du crépuscule civil ou coucher du soleil \+ 30 min/);
        assert.doesNotMatch(core.I18N.fr.lblAeroHours, /\+\/-30/);
    });
});

describe('P0-4 · distances déclarées et NOTAM de piste (audit 07/11, C-17)', () => {
    test('AIP AD 2.13 : LFOO 06 → LDA 620 m (et non 700 m de longueur physique)', () => {
        const d = sia.siaDeclaredDistances('LFOO', '06');
        assert.equal(d.lda, 620);
        assert.equal(d.lenM, 700);
    });
    test('AIP AD 2.13 : atterrissage WT9 à LFOO 06, 2 kt de face → disponible 620 m, marge ≈ 321 m', () => {
        const c = tp.correctedLandingDistance(0, 15, 246, 863, { headwindKt: 2 });
        const fiftyM = Math.round(Math.round(c.fiftyFt * 1.15) * 0.3048);
        const marge = 620 - fiftyM;
        assert.ok(Math.abs(marge - 321) <= 3, `marge ${marge}`);
    });
    test('AIP AD 2.13 : LFRV 08 → TORA 995, TODA 995, LDA 915 (eAIP)', () => {
        const d = sia.siaDeclaredDistances('LFRV', '08');
        assert.deepEqual([d.tora, d.toda, d.lda, d.source], [995, 995, 915, 'declared']);
    });
    test('Repli : sans distances déclarées, LDA = longueur physique − seuil décalé', () => {
        sia._importForTests({ LFZZ: [{ d: '10/28', len: 800, t1: { id: '10', lat: 47, lon: -2, d: { lat: 47, lon: -1.998686 } }, t2: { id: '28', lat: 47, lon: -1.99, d: null } }] }, []);
        const d = sia.siaDeclaredDistances('LFZZ', '10');
        assert.equal(d.source, 'physical');
        assert.ok(Math.abs(d.lda - 700) <= 2, `lda ${d.lda}`);
        assert.equal(d.tora, 800);
        sia._importForTests({ LFRV: RWY_SIA.LFRV, LFOO: RWY_SIA.LFOO }, []);
    });
    const NOTAM = {
        itemA: 'LFRV', series: 'E', number: '5229', year: '2026',
        startValidity: '2026-11-08T17:00:00Z', endValidity: '2026-11-30T23:59:00Z',
        itemE: 'RWY 08 DECLARED DISTANCES MODIFIED: TORA 995M TODA 895M ASDA 995M LDA 815M.',
    };
    test('Audit 07/11, C-17 : LFRV 08 le 08/11 à 18:00 avec le NOTAM E 5229/26 → LDA 815, TODA 895', () => {
        const d = tp.getDeclaredForRunway('LFRV', '08', { nowMs: Date.UTC(2026, 10, 8, 18), notams: [NOTAM] });
        assert.equal(d.lda, 815);
        assert.equal(d.toda, 895);
        assert.equal(d.notam.lda, 'E 5229/26');
    });
    test('Audit 07/11, C-17 : avant la fenêtre du NOTAM, valeurs AIP', () => {
        const d = tp.getDeclaredForRunway('LFRV', '08', { nowMs: Date.UTC(2026, 10, 7, 8), notams: [NOTAM] });
        assert.equal(d.lda, 915);
        assert.equal(d.toda, 995);
    });
    test('Distances déclarées à l\'heure de départ saisie : NOTAM actif au départ prévu (dans 9 h 30) appliqué', () => {
        const prev = core.state.planDepartHour;
        core.state.planDepartHour = 17.5;
        try {
            const d = tp.getDeclaredForRunway('LFRV', '08', { nowMs: Date.UTC(2026, 10, 8, 8), notams: [NOTAM] });
            assert.equal(d.lda, 815);
        } finally { core.state.planDepartHour = prev; }
    });
    test('Audit 07/11, C-17 : « LDA RWY 08 REDUCED TO 815M » est lu ; un NOTAM de distances illisible est signalé', () => {
        assert.deepEqual(rn.parseRunwayDistances('LDA RWY 08 REDUCED TO 815M'), [{ rwy: '08', kind: 'lda', m: 815 }]);
        const info = rn.runwayDistanceNotams([{ itemA: 'LFRV', series: 'E', number: '1', year: '2026', itemE: 'DECLARED DIST RWY 08 MODIFIED, SEE AIP SUP' }], 'LFRV');
        assert.deepEqual(info.unparsed, ['E 1/26']);
    });
});

describe('P1-1 · secteur de variation dddVddd (audit 07/11, R-03, C-02)', () => {
    test('Audit 07/11, R-03 : 22012G20KT 160V280 piste 22 → traversier 17 kt → NO-GO WT9', () => {
        const r = gng.crosswindReason(['22012G20KT 160V280'], ['04/22'], 0, WT9_XWIND, true);
        assert.equal(Math.round(r.crosswindKt), 17);
        assert.equal(r.level, 'danger');
        assert.match(r.text, /secteur 160V280/);
    });
    test('Audit 07/11, R-03 : 13012KT 080V180 piste 08 → secteur contenant QFU + 90° (170°), traversier 100 % = 12 kt → PRUDENCE', () => {
        const r = gng.crosswindReason(['13012KT 080V180'], ['08/26'], 0, null, true);
        assert.equal(r.crosswindKt, 12);
        assert.equal(r.level, 'caution');
    });
    test('Audit 07/11, C-02 : vent arrière au pire cas du secteur', () => {
        const w = wind.runwayWindComponents(metar.parseWindLoose('22010KT 180V280'), 40);
        assert.equal(w.headwindKt, -10);
    });
});

describe('P1-2 · TAF : vent de l\'heure du vol (audit 07/11, R-04)', () => {
    test('Audit 07/11, R-04 : FM071600 31018G28KT, à 17 h → traversier sur 310/28', () => {
        const taf = engine.analyserTAF('TAF LFRV 071100Z 0712/0812 22005KT 9999 SCT030 FM071600 31018G28KT 9999 SCT030');
        const cands = wind.tafWindCandidatesAt(taf, 17);
        assert.ok(cands.some(v => /310/.test(v) && /G28/.test(v)), cands.join(' | '));
        const r = gng.crosswindReason(cands, ['04/22'], 0, WT9_XWIND, true);
        assert.equal(Math.round(r.crosswindKt), 28);
    });
    test('Audit 07/11, R-04 : TEMPO 0716/0720 VRB15G25KT, à 17 h → 25 kt', () => {
        const taf = engine.analyserTAF('TAF LFRV 071100Z 0712/0812 22005KT 9999 SCT030 TEMPO 0716/0720 VRB15G25KT');
        const r = gng.crosswindReason(wind.tafWindCandidatesAt(taf, 17), ['04/22'], 0, WT9_XWIND, true);
        assert.equal(Math.round(r.crosswindKt), 25);
        assert.equal(r.level, 'danger');
    });
});

describe('P1-3 · atterrissage : vent arrière et crédit de face (audit 07/11, C-03, C-04)', () => {
    test('Safety Sense 7 : WT9 SL ISA 863 ft, vent arrière 5 kt, Vapp inconnue (50 kt) → ×1,40 → 1208 ft', () => {
        assert.equal(tp.correctedLandingDistance(0, 15, 246, 863, { headwindKt: -5 }).fiftyFt, 1208);
    });
    test('Décision pilote 07/11 : vent de face 20 kt crédité à 50 % → 777 ft', () => {
        assert.equal(tp.correctedLandingDistance(0, 15, 246, 863, { headwindKt: 20 }).fiftyFt, 777);
    });
    test('Décision pilote 07/11 : vent de face 40 kt → plancher ×0,85 → 734 ft', () => {
        assert.equal(tp.correctedLandingDistance(0, 15, 246, 863, { headwindKt: 40 }).fiftyFt, 734);
    });
    test('Safety Sense 7 : pas de plafond (vent arrière 15 kt, Vapp inconnue → ×2,20)', () => {
        assert.ok(Math.abs(tp.correctedLandingDistance(0, 15, 246, 863, { headwindKt: -15 }).windFactor - 2.2) < 1e-9);
    });
});

describe('P1-4 · carburant de nav suit la fiche avion (audit 07/11, C-21)', () => {
    test('DR400 → WT9 : 100 kt, 18 L/h, inutilisable 6 L, réserve 30 + 5 min', () => {
        const dr = fleet.addAircraft({ name: 'DR400 essai', type: 'DR400-120', cruiseSpeedKt: 104, fuelBurnLph: 25, unusableFuelL: 10, reserveExtraMin: 0 });
        const wt = fleet.addAircraft({ name: 'WT9 essai', type: 'WT9-LSA', cruiseSpeedKt: 100, fuelBurnLph: 18, unusableFuelL: 6, reserveExtraMin: 5, vfrDayOnly: true });
        fleet.setActiveAircraft(dr.id);
        assert.equal(fp.getDefaultAircraftPerf().tasKt, 104);
        fleet.setActiveAircraft(wt.id);
        const p = fp.getDefaultAircraftPerf();
        assert.deepEqual([p.tasKt, p.fuelBurnLph, p.unusableFuelL, p.reserveExtraMin], [100, 18, 6, 5]);
        assert.equal(fp.regulatoryReserveMin({}) + p.reserveExtraMin, 35);
    });
    test('Audit 07/11, E-01 : ajouter une fiche ne change pas l\'avion actif', () => {
        const before = fleet.getActiveAircraftId();
        fleet.addAircraft({ name: 'Autre', type: 'DR400-120' });
        assert.equal(fleet.getActiveAircraftId(), before);
    });
});

describe('P1-5 · METAR collé périmé (audit 07/11, R-06)', () => {
    test('Audit 07/11, R-06 : LFRV 060600Z collé le 07/11 à 12:00Z → observé il y a 30 h → périmé', () => {
        const now = Date.UTC(2026, 10, 7, 12, 0);
        const t = dataAge.metarObsTimeMs('LFRV 060600Z 24010KT 9999 FEW030 14/07 Q1008', now);
        assert.equal(t, Date.UTC(2026, 10, 6, 6, 0));
        assert.equal(dataAge.ageLevel(dataAge.metarAgeMin(t, now)), 'old');
    });
    test('Audit 07/11, R-06 : changement de mois — 300600Z lu le 01/11 → 30/10', () => {
        assert.equal(dataAge.metarObsTimeMs('LFRV 300600Z 24010KT', Date.UTC(2026, 10, 1, 8)), Date.UTC(2026, 9, 30, 6, 0));
    });
});

describe('P1-6 · décodage NDV, BKN///, VV/// (audit 07/11, R-05, R-07, R-19)', () => {
    test('Audit 07/11, R-05 [R57] : AUTO 24008KT 2500NDV BR NCD → visibilité 2500 m, jamais VMC', () => {
        const p = engine.analyserMETAR('LFRV 071200Z AUTO 24008KT 2500NDV BR NCD 12/11 Q1015');
        assert.equal(core.parseVisiToMeters(p.base.visi[0].val), 2500);
        assert.notEqual(engine.calculateFlightCategoryRobust(p.base.visi[0].val, p.base.nuage[0].val).cat, 'VMC');
        assert.equal(vfr.metarVisiCeiling('LFRV 071200Z AUTO 24008KT 2500NDV BR NCD 12/11 Q1015').visiM, 2500);
    });
    test('Audit 07/11, R-05 : 9999NDV NCD → 10 km', () => {
        const p = engine.analyserMETAR('LFRV 071200Z AUTO 24008KT 9999NDV NCD 12/08 Q1015');
        assert.equal(core.parseVisiToMeters(p.base.visi[0].val), 10000);
    });
    test('Audit 07/11, R-07 : AUTO 9999 BKN/// //////CB → plafond inconnu, catégorie INCONNU', () => {
        const p = engine.analyserMETAR('LFRV 071200Z AUTO 24008KT 9999 BKN/// //////CB 12/08 Q1015');
        const n = p.base.nuage[0].val;
        assert.ok(metar.hasUnmeasuredCeiling(n), n);
        assert.match(n, /BKN\/\/\//);
        assert.equal(engine.calculateFlightCategoryRobust(p.base.visi[0].val, n).cat, 'UNKNOWN');
        assert.equal(vfr.metarVisiCeiling('LFRV 071200Z AUTO 24008KT 9999 BKN/// //////CB 12/08 Q1015').ceilingUnknown, true);
    });
    test('Audit 07/11, R-19 [R58] : 0150 FG VV/// → plafond 0 partout', () => {
        const raw = 'LFRV 071200Z 00000KT 0150 FG VV/// 08/08 Q1020';
        assert.equal(vfr.metarVisiCeiling(raw).ceilingFt, 0);
        assert.equal(vfr.metarVisiCeilingHund(raw).ceilHund, 0);
        assert.equal(core.getCeiling(engine.analyserMETAR(raw).base.nuage[0].val), 0);
    });
});

describe('P1-7 · classes B, C, D : clairance (audit 07/11, R-10)', () => {
    test('SERA.6001 : CTR de classe D sur la route → clairance ATC', () => {
        assert.equal(rz.zoneAction('CTR', 'D'), 'clairance');
        assert.equal(rz.zoneAction('TMA', 'C'), 'clairance');
        assert.equal(rz.zoneAction('ATZ', null), 'contact');
        assert.equal(rz.zoneAction('RMZ', null), 'contact');
    });
});

describe('P1-8 · SIGMET : tronçons et sévérité (audit 07/11, R-11, R-12)', () => {
    const A = { lat: 47, lon: -3 }, B = { lat: 45, lon: -3 };
    const carre = (lat, lon, d = 0.05) => [
        { lat: lat - d, lon: lon - d }, { lat: lat - d, lon: lon + d }, { lat: lat + d, lon: lon + d }, { lat: lat + d, lon: lon - d },
    ];
    test('Audit 07/11, R-11 : polygone au milieu du tronçon, à plus de 40 NM des deux terrains → détecté', () => {
        assert.equal(sig._sigmetNear({ coords: carre(46, -3) }, [A, B]), true);
    });
    test('Audit 07/11, R-11 : polygone à 30 NM du tronçon → détecté ; à 60 NM → ignoré', () => {
        const dLon = (nm) => nm / (60 * Math.cos(46 * Math.PI / 180));
        assert.equal(sig._sigmetNear({ coords: carre(46, -3 + dLon(30)) }, [A, B]), true);
        assert.equal(sig._sigmetNear({ coords: carre(46, -3 + dLon(60)) }, [A, B]), false);
    });
    test('Audit 07/11, R-12 [R67] : SIGMET SEV TURB → danger ; AIRMET TURB → prudence', () => {
        assert.equal(sig.evaluateSigmetAirmet([{ type: 'SIGMET', hazard: 'TURB', coords: [] }])[0].level, 'danger');
        assert.equal(sig.evaluateSigmetAirmet([{ type: 'SIGMET', hazard: 'MTW', coords: [] }])[0].level, 'danger');
        assert.equal(sig.evaluateSigmetAirmet([{ type: 'AIRMET', hazard: 'TURB', coords: [] }])[0].level, 'caution');
    });
});

describe('P1-9 · Z sécu en bande ±5 NM (audit 07/11, C-05)', () => {
    const pts = Array.from({ length: 11 }, (_, i) => ({ lat: 47, lon: -3 + i * 0.05, elevFt: 0, frac: i / 10 }));
    const nm3 = 3 / 60;
    test('Décision pilote 07/11 : obstacle de 900 ft à 3 NM de l\'axe retenu dans la bande, pas dans le couloir de 0,5 NM', () => {
        const obs = [{ lat: 47 + nm3, lon: -2.75, elevFt: 900 }];
        assert.equal(fp.obstaclesNearRoute(pts, obs, 0.5), null);
        const band = fp.obstaclesNearRoute(pts, obs, fp.ZSECU_BAND_NM);
        assert.equal(band.length, 1);
        assert.ok(Math.abs(band[0].distNm - 3) < 0.2, `distNm ${band[0].distNm}`);
    });
    test('Décision pilote 07/11 : obstacle de 900 ft à 3 NM → Z sécu 2000 ft', () => {
        const plan = {
            from: { icao: 'AAAA' }, to: { icao: 'BBBB' }, distanceNm: 20, trueCourse: 90, magHeading: 90, legTimeMin: 12,
            groundSpeed: 100, cruiseAltFt: 2500, fuel: { tripFuelL: 4 }, clearanceRegFt: 1000,
            elevationProfile: { points: pts, maxFt: 0 },
            zSecuBand: { obstacles: fp.obstaclesNearRoute(pts, [{ lat: 47 + nm3, lon: -2.75, elevFt: 900 }], fp.ZSECU_BAND_NM), terrain: null },
        };
        assert.equal(fp.navLogLegs(plan)[0].zSecuFt, 2000);
    });
    test('Décision pilote 07/11 : relief échantillonné sur les parallèles à ±2,5 et ±5 NM', () => {
        const s = fp.bandSamplePoints(pts.slice(0, 2));
        assert.equal(s.length, 8);
        const offs = s.slice(0, 4).map(p => Math.round(fp.greatCircleDistanceNm(47, -3, p.lat, p.lon) * 10) / 10);
        assert.deepEqual(offs, [5, 2.5, 2.5, 5]);
    });
});

describe('P1-10 · carte de vol PDF (audit 07/11, A-01, A-02)', () => {
    test('fond de secours #F2EFE9 sous les tuiles manquantes', () => {
        assert.equal(fmc.TILE_FALLBACK_BG, '#F2EFE9');
    });
    test('CTR et TMA étiquetées avec leur classe ; légende CTR ≠ TMA', () => {
        assert.equal(fmc.zoneMapLabel({ name: 'LORIENT CTR', icaoClass: 'D' }, 'CTR'), 'LORIENT CTR (D)');
        assert.equal(fmc.zoneMapLabel({ name: 'LORIENT CTR (D)', icaoClass: 'D' }, 'CTR'), 'LORIENT CTR (D)');
        const lg = fmc.zoneLegend([{ kind: 'CTR' }, { kind: 'TMA' }], true);
        assert.equal(lg.length, 2);
        assert.notEqual(lg[0].dashed, lg[1].dashed);
    });
});

describe('P1-11 · avion actif visible dans le verdict (audit 07/11, E-01)', () => {
    test('le verdict porte le nom de l\'avion actif', () => {
        globalThis.SunCalc = undefined;
        core.state.lastParsed = engine.analyserMETAR('LFRV 071200Z 24005KT CAVOK 12/08 Q1015');
        core.state.requestedIcao = 'ZZZZ';
        const r = gng.evaluateGoNoGo();
        assert.equal(r.aircraftName, fleet.getActiveAircraft().name);
        core.state.lastParsed = null;
    });
});

describe('Audit 06/12, P2-11 · carte du dossier sans groupe coché', () => {
    const carre = (lat, lon) => ({ type: 'Polygon', coordinates: [[[lon, lat], [lon + 0.2, lat], [lon + 0.2, lat + 0.2], [lon, lat + 0.2], [lon, lat]]] });
    const zoneP = { name: 'LF-P 23 CIVAUX', type: 3, geometry: carre(46.4, 0.6) };
    const zoneR = { name: 'LF-R 45 A', type: 1, hor: 'NOTAM', geometry: carre(47.0, 1.0) };
    const ctr = { name: 'CTR POITIERS', type: 4, geometry: carre(46.5, 0.3) };
    test('AIP ENR 5.1 : zone P permanente traversée par la route gardée, même aucun groupe coché ; le reste écarté', () => {
        const route = [[46.3, 0.5], [46.7, 0.9]];
        const z = fmc.normalizeZones([zoneP, zoneR, ctr], { groups: new Set(), routePts: route });
        assert.deepEqual(z.map(x => x.kind), ['PROHIBITED']);
    });
    test('Audit 06/12, P2-11 : sans route ni NOTAM, aucun groupe coché → aucune zone', () => {
        assert.equal(fmc.normalizeZones([zoneP, zoneR, ctr], { groups: new Set() }).length, 0);
    });
    test('Audit 06/12, P2-11 : groupes non lus (pas de cases) → toutes les zones', () => {
        assert.equal(fmc.normalizeZones([zoneP, zoneR, ctr], { groups: null }).length, 3);
    });
});
