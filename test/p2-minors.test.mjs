import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const doc = new EventTarget();
doc.getElementById = () => null;
globalThis.document = doc;
globalThis.window = new EventTarget();
globalThis.localStorage = {
    getItem: () => null, setItem: () => {}, removeItem: () => {},
};
const _realSetTimeout = globalThis.setTimeout;
const _realSetInterval = globalThis.setInterval;
let core, engine, fp, wb, acdb, fleet, io;
globalThis.setTimeout = () => 0;
globalThis.setInterval = () => 0;
try {
    await import('../js/regional-map.js');
    core = await import('../js/core.js');
    engine = await import('../js/engine.js');
    fp = await import('../js/flight-planner.js');
    wb = await import('../js/wb-core.js');
    acdb = await import('../js/aircraft-database.js');
    fleet = await import('../js/aircraft-fleet.js');
    io = await import('../js/flight-plan-io.js');
} finally {
    globalThis.setTimeout = _realSetTimeout;
    globalThis.setInterval = _realSetInterval;
}

describe('m1 — parseVisiToMeters : illisible → null, plus de repli 10 km', () => {
    test('//// et texte inconnu → null ; « > 10 km » → 10000 (borne explicite)', () => {
        assert.equal(core.parseVisiToMeters('////'), null);
        assert.equal(core.parseVisiToMeters('1 200 m'), null);
        assert.equal(core.parseVisiToMeters('> 10 km'), 10000);
        assert.equal(core.parseVisiToMeters('9999'), 10000);
        assert.equal(core.parseVisiToMeters('8000ND'), 8000);
        assert.equal(core.parseVisiToMeters('1 1/2SM'), 2414);
        assert.equal(core.parseVisiToMeters(''), null);
    });
});

describe('m2+m3+m4 — décodage METAR (Td>T, codes 4678, RMK borné)', () => {
    test('m2 : Td > T → rosée masquée (N7 généralisé à l\'affichage)', () => {
        const p = engine.analyserMETAR('LFXX 231200Z 00000KT 9999 07/12 Q1015');
        assert.equal(p.base.temp[0].val, '7°C / —');
        const ok = engine.analyserMETAR('LFXX 231200Z 00000KT 9999 12/07 Q1015');
        assert.equal(ok.base.temp[0].val, '12°C / 7°C');
    });
    test('m3 : SS/DS/SQ/FC/PO traduits ; VCSH rendu « à proximité »', () => {
        const fr = core.traduireCode('SS SQ');
        assert.ok(fr.includes('Tempête de sable'), fr);
        assert.ok(fr.includes('Grains'), fr);
        const vic = core.traduireCode('VCSH');
        assert.ok(vic.includes('proximité'), vic);
        assert.ok(vic.includes('Averse'), vic);
    });
    test('m4 : la section RMK n\'est plus décodée comme temps présent', () => {
        const p = engine.analyserMETAR('LFXX 231200Z 00000KT 9999 SCT020 12/07 Q1015 RMK AO2 FZRA');
        assert.equal(p.base.temps[0]?.val || '', '');
    });
});

describe('m5 — getForecastAtHour : TAF sans bloc actif = INCONNU', () => {
    test('TAF réduit à sa validité → plus de badge VMC fabriqué', () => {
        const taf = { base: { visi: [], nuage: [], temps: [] }, tempo: [], startH: 0, endH: 24 };
        const f = engine.getForecastAtHour(taf, 12);
        assert.equal(f.icon, 'help-circle');
        assert.notEqual(f.catObj.cat, 'VMC');
    });
    test('TAF avec bloc actif : comportement inchangé (visi décodée)', () => {
        const taf = {
            base: { visi: [{ start: 0, end: 24, val: '9999' }], nuage: [{ start: 0, end: 24, val: 'SCT020' }], temps: [] },
            tempo: [], startH: 0, endH: 24,
        };
        const f = engine.getForecastAtHour(taf, 12);
        assert.notEqual(f.icon, 'help-circle');
        assert.equal(f.catObj.cat, 'VMC');
    });
});

describe('m7 — TAS invalide : plan refusé, plus de « InfinityhNaN »', () => {
    test('computeFlightPlan(tasKt 0 / négative / NaN) → null', async () => {
        assert.equal(await fp.computeFlightPlan('LFPG', 'LFMN', { tasKt: 0 }), null);
        assert.equal(await fp.computeFlightPlan('LFPG', 'LFMN', { tasKt: -5 }), null);
        assert.equal(await fp.computeFlightPlan('LFPG', 'LFMN', { tasKt: NaN }), null);
        assert.equal(await fp.computeMultiLegFlightPlan(['LFPG', 'LFOT', 'LFMN'], { tasKt: 0 }), null);
    });
});

describe('m11+m12 — enveloppe W&B (coin max, sommet dupliqué WT9)', () => {
    const wt9 = [
        [405, 2704], [542.5, 2704], [600, 2748],
        [600, 2824], [465.3, 2824], [445, 2810], [405, 2713],
    ];
    test('m11 : coin masse max + limite arrière exactes = DEDANS (tolérance combinée)', () => {
        assert.equal(wb.pointInEnvelopeTolerant(wt9, 600, 2824), true);
        assert.equal(wb.pointInEnvelopeTolerant(wt9, 405, 2704), true);
        assert.equal(wb.pointInEnvelopeTolerant(wt9, 600, 2900), false);
    });
    test('m12 : l\'enveloppe WT9 de la base n\'a plus d\'auto-croisement', () => {
        const ac = acdb.AIRCRAFT_DB.find(a => a.type === 'WT9-LSA');
        assert.ok(ac?.wb?.envelope, 'fiche WT9 introuvable');
        assert.equal(wb.envelopeSelfCrossings(ac.wb.envelope), 0);
    });
});

describe('m13 — DA20 : capacité totale 76 L à la base', () => {
    test('station Carburant = 76 L (l\'utilisable POH 74 vient de usableFuelOf)', () => {
        const ac = acdb.AIRCRAFT_DB.find(a => a.type === 'DA20' && a.wb);
        assert.ok(ac?.wb?.stations, 'fiche DA20 introuvable');
        const fuel = ac.wb.stations.find(s => s.fuel);
        assert.equal(fuel.capacityL, 76);
    });
});

describe('m16 — GPX/KML tronqués : erreur explicite, plus d\'import partiel silencieux', () => {
    test('GPX sans </gpx> → « incomplet »', async () => {
        const file = { name: 'plan.gpx', text: async () => '<?xml version="1.0"?><gpx><rte><rtept lat="47" lon="-3"><name>A</name></rtept><rtept lat="47.5" lon="-3"><name>B</name></rtept></rte>' };
        await assert.rejects(() => io.importPlanFile(file), /incomplet/);
    });
    test('KML sans </kml> → « incomplet »', async () => {
        const file = { name: 'plan.kml', text: async () => '<kml><Document><Placemark><name>A</name><Point><coordinates>-3,47,0</coordinates></Point></Placemark><Placemark><name>B</name><Point><coordinates>-3,47.5,0</coordinates></Point></Placemark></Document>' };
        await assert.rejects(() => io.importPlanFile(file), /incomplet/);
    });
});

describe('TAF : un groupe TEMPO à plafond non mesuré est INCONNU, jamais VMC', () => {
    test('TEMPO BKN/// sur une base VMC → catégorie TEMPO INCONNU', () => {
        const taf = {
            base: { visi: [{ start: 0, end: 24, val: '9999' }], nuage: [{ start: 0, end: 24, val: 'SCT030' }], temps: [] },
            tempo: [{ start: 10, end: 14, type: 'TEMPO', nuage: 'BKN///' }], startH: 0, endH: 24,
        };
        const f = engine.getForecastAtHour(taf, 12);
        assert.equal(f.catObj.cat, 'VMC');
        assert.equal(f.tempoCatObj?.cat, 'UNKNOWN');
        assert.equal(f.tempoProb, 'TEMPO');
    });
});
