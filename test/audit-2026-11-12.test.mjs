import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';

// Inspection du 12/11/2026 : non-régression des cinq défauts touchant la sécurité du vol.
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
globalThis.setTimeout = () => 0;
globalThis.setInterval = () => 0;

const core = await import('../js/core.js');
const engine = await import('../js/engine.js');
const tp = await import('../js/takeoff-performance.js');
const fp = await import('../js/flight-planner.js');
const sia = await import('../js/sia-data.js');
const ui = await import('../js/ui-module.js');

const lire = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const etat = (raw) => {
    const r = tp._wetFromTokens(raw);
    return r.contaminated ? 'contaminée' : r.wet ? 'mouillée' : 'sèche';
};
const metar = (wx, station = 'LFRV') => `${station} 121000Z 24010KT 5000 ${wx} BKN020 12/10 Q1010`;

describe('R91 · état de la piste lu dans le message (inspection du 12/11)', () => {
    test('[R91] inspection 12/11 : codes composés TSRA, RASN, SHSN, TSGR, +DZRA → contaminée', () => {
        for (const wx of ['TSRA', 'RASN', 'SHSN', 'TSGR', '+DZRA', '-FZDZ', 'VCTS']) assert.equal(etat(metar(wx)), 'contaminée', wx);
    });
    test('R91 inspection 12/11 : -RADZ, RERA, BR → mouillée ; brouillard seul → sèche', () => {
        for (const wx of ['-RADZ', 'RERA', 'BR']) assert.equal(etat(metar(wx)), 'mouillée', wx);
        for (const wx of ['FG', 'BCFG', 'HZ']) assert.equal(etat(metar(wx)), 'sèche', wx);
    });
    test('R91 inspection 12/11 : l\'indicatif de la station (LFSN, LFSG, LFPL, EBBR, LIRA) n\'est pas du temps présent', () => {
        for (const st of ['LFSN', 'LFSG', 'LFPL', 'EBBR', 'LIRA', 'LSGS']) {
            assert.equal(etat(`${st} 121000Z 24010KT 9999 FEW035 18/12 Q1013`), 'sèche', st);
            assert.equal(etat(`METAR ${st} 121000Z AUTO 24010KT CAVOK 18/12 Q1013 NOSIG`), 'sèche', st);
        }
    });
    test('R91 inspection 12/11 : code couleur militaire et remarques ignorés', () => {
        assert.equal(etat('LFRV 121000Z 24010KT 9999 SCT040 18/12 Q1013 GRN'), 'sèche');
        assert.equal(etat('LFRV 121000Z 24010KT 9999 SCT040 18/12 Q1013 RMK SN'), 'sèche');
    });
    test('[R114] : TAF, un phénomène d’un groupe TEMPO compte pendant le TEMPO, pas en dehors', () => {
        const taf = engine.analyserTAF('TAF LFRV 121100Z 1212/1312 24010KT 9999 BKN020 TEMPO 1214/1218 4000 SHRA');
        const lu = (h) => { const r = tp._detectWetFromMetar(taf, h); return r.contaminated ? 'contaminée' : r.wet ? 'mouillée' : 'sèche'; };
        assert.equal(lu(15), 'contaminée');
        assert.equal(lu(20), 'sèche');
    });
    test('R114 : METAR, une tendance TEMPO ou BECMG n’est pas du temps présent', () => {
        assert.equal(etat('LFRV 121000Z 24010KT 9999 SCT040 18/12 Q1013 TEMPO SHRA'), 'sèche');
        assert.equal(etat('LFRV 121000Z 24010KT 6000 RA BKN020 12/10 Q1010 BECMG NSW'), 'mouillée');
    });
    test('R91 inspection 12/11 : au départ, TSRA donne « contaminée » en français comme en anglais', () => {
        ui.enrichAirport('LFZX', { runways: ['06 (060°)/24 (240°)'], elevation: 100, longestRunway: 3000, runwayLengths: { '06': 3000, '24': 3000 } });
        const lang = core.state.lang;
        try {
            for (const l of ['fr', 'en']) {
                core.state.lang = l;
                core.state.lastParsed = engine.analyserMETAR(metar('TSRA', 'LFZX'));
                core.state.requestedIcao = 'LFZX';
                const r = tp.evaluateTakeoffPerformance('LFZX');
                assert.equal(r.surfaceState, 'contaminated', l);
                assert.equal(r.surfaceFactor, 1.25, l);
            }
        } finally {
            core.state.lang = lang;
            core.state.lastParsed = null;
            core.state.requestedIcao = null;
        }
    });
});

describe('R93 · altitude vraie alimentée par le METAR du départ (audit 23/10, M4 ; inspection du 12/11)', () => {
    test('R93 inspection 12/11 : l\'analyse conserve le texte du message, METAR et TAF', () => {
        assert.equal(engine.analyserMETAR('METAR LFRV 121000Z 24010KT 9999 FEW030 02/01 Q0995').raw,
            'LFRV 121000Z 24010KT 9999 FEW030 02/01 Q0995');
        assert.equal(engine.analyserTAF('TAF LFRV 121100Z 1212/1312 24010KT 9999 BKN020').raw,
            'LFRV 121100Z 1212/1312 24010KT 9999 BKN020');
    });
    test('[R93] inspection 12/11 : QNH 995 et 2 °C lus au départ → la marge au relief perd de la hauteur', () => {
        try {
            core.state.lastParsed = engine.analyserMETAR('LFRV 121000Z 24010KT 9999 FEW030 02/01 Q0995');
            core.state.requestedIcao = 'LFRV';
            const wx = fp._depQnhOat('LFRV');
            assert.equal(wx?.qnh, 995);
            assert.equal(wx?.oat, 2);
            const tc = fp.trueCruiseAltitude(3500, wx.qnh, wx.oat, 'METAR LFRV', wx.elevFt);
            assert.equal(tc.qnhPenaltyFt, Math.round(27.3 * (1013.25 - 995)));
            assert.ok(tc.tempPenaltyFt > 0, `air froid : ${tc.tempPenaltyFt} ft`);
            assert.ok(tc.trueFt < 3500 - 498, `altitude vraie ${tc.trueFt} ft`);
        } finally {
            core.state.lastParsed = null;
            core.state.requestedIcao = null;
        }
    });
    test('R93 inspection 12/11 : pas de correction avec un TAF, ni avec le METAR d\'un autre terrain', () => {
        try {
            core.state.lastParsed = engine.analyserTAF('TAF LFRV 121100Z 1212/1312 24010KT 9999 BKN020');
            core.state.requestedIcao = 'LFRV';
            assert.equal(fp._depQnhOat('LFRV'), null);
            core.state.lastParsed = engine.analyserMETAR('LFRN 121000Z 24010KT 9999 FEW030 02/01 Q0995');
            core.state.requestedIcao = 'LFRN';
            assert.equal(fp._depQnhOat('LFRV'), null);
        } finally {
            core.state.lastParsed = null;
            core.state.requestedIcao = null;
        }
    });
});

describe('R92 · longueur de piste hors distances déclarées (inspection du 12/11)', () => {
    ui.enrichAirport('KZZA', { runways: ['09 (090°)/27 (270°)', '18 (180°)/36 (360°)'], longestRunway: 3000,
        runwayLengths: { '09': 3000, '27': 3000, '18': 1500, '36': 1500 } });
    ui.enrichAirport('KZZB', { runways: ['09 (090°)/27 (270°)', '18 (180°)/36 (360°)'], longestRunway: 3000 });
    ui.enrichAirport('KZZC', { runways: ['09 (090°)/27 (270°)'], longestRunway: 3000 });
    const decl = (icao, rwy) => tp.getDeclaredForRunway(icao, rwy, { notams: [] });

    test('R92 inspection 12/11 : la piste demandée donne sa propre longueur, pas celle de la plus longue', () => {
        assert.deepEqual([decl('KZZA', '18').tora, decl('KZZA', '18').lengthBasis], [457, 'piste']);
        assert.deepEqual([decl('KZZA', '09').tora, decl('KZZA', '09').lengthBasis], [914, 'piste']);
    });
    test('[R92] inspection 12/11 : piste absente de la base → la plus courte piste connue du terrain', () => {
        const d = decl('KZZA', '05');
        assert.deepEqual([d.tora, d.lda, d.lengthBasis], [457, 457, 'courte']);
    });
    test('R92 inspection 12/11 : seule la plus longue est connue sur un terrain à plusieurs pistes → signalée', () => {
        assert.equal(decl('KZZB', '18').lengthBasis, 'longue');
        assert.equal(decl('KZZC', '09').lengthBasis, 'piste');
        assert.equal(decl('KZZD', '09'), null);
    });
    test('R92 inspection 12/11 : données SIA, piste inconnue → la plus courte piste SIA, jamais la piste principale', () => {
        sia._importForTests({ LFZY: [
            { d: '10/28', len: 800, main: true, t1: { id: '10' }, t2: { id: '28' } },
            { d: '04/22', len: 500, t1: { id: '04' }, t2: { id: '22' } },
        ] }, []);
        try {
            assert.equal(tp.runwayLengthInfo('LFZY', '04').lenFt, Math.round(500 * 3.28084));
            const inconnue = tp.runwayLengthInfo('LFZY', '13');
            assert.deepEqual([inconnue.lenFt, inconnue.basis], [Math.round(500 * 3.28084), 'courte']);
        } finally {
            sia._importForTests({}, []);
        }
    });
    test('R92 inspection 12/11 : le verdict écrit d\'où vient la longueur', () => {
        const src = lire('js/takeoff-performance.js');
        assert.match(src, /longueur de la plus courte piste du terrain/);
        assert.match(src, /plus longue piste du terrain, à vérifier/);
    });
});

describe('Panneau fréquences : pas de terrain périmé (inspection du 12/11)', () => {
    test('un appel dépassé par un plus récent n\'écrit plus dans le panneau', () => {
        const src = lire('js/frequencies-ui.js');
        const corps = src.slice(src.indexOf('export async function showFrequenciesWidget'));
        assert.match(corps, /const seq = \+\+_freqSeq;/);
        const gardes = corps.match(/if \(seq !== _freqSeq\) return;/g) || [];
        const attentes = corps.slice(0, corps.indexOf('\n}\n')).match(/\bawait\b/g) || [];
        assert.ok(gardes.length >= 3, `${gardes.length} gardes pour ${attentes.length} attentes`);
        assert.ok(corps.lastIndexOf('if (seq !== _freqSeq) return;') > corps.lastIndexOf('await hasVac(code)'),
            'dernière garde placée après la dernière attente, avant l\'affichage');
    });
    test('l\'enrichissement openAIP d\'un terrain quitté ne rafraîchit plus l\'affichage', () => {
        const src = lire('js/app.js');
        const corps = src.slice(src.indexOf('async function _enrichFromOpenAIP'), src.indexOf('function _chercherNomAeroport'));
        const garde = corps.indexOf('if (String(state.requestedIcao || \'\').toUpperCase() !== String(icao).toUpperCase()) return;');
        assert.ok(garde > 0, 'garde présente');
        assert.ok(garde < corps.indexOf('showFrequenciesWidget(icao)'), 'garde placée avant l\'affichage');
    });
});

describe('SunCalc embarqué : la nuit aéronautique ne dépend d\'aucun CDN (inspection du 12/11)', () => {
    const SHA384_AMONT = 'ZHM8wxIpZLrn5eRq7p0QQvd4+K4Ve51xqJgNw1MqVv329Jntjpjal7C1C4rnZSSx';
    test('index.html charge vendor/suncalc.min.js et n\'autorise aucun script externe', () => {
        const idx = lire('index.html');
        assert.match(idx, /<script src="vendor\/suncalc\.min\.js\?v=[\d.]+" defer><\/script>/);
        assert.doesNotMatch(idx, /cdnjs/);
        assert.match(idx, /script-src 'self';/);
    });
    test('vendor/suncalc.min.js est le fichier SunCalc 1.8.0 d\'origine (empreinte SHA-384)', () => {
        const octets = fs.readFileSync(new URL('../vendor/suncalc.min.js', import.meta.url));
        assert.equal(crypto.createHash('sha384').update(octets).digest('base64'), SHA384_AMONT);
    });
    test('Règlement (UE) 923/2012 art. 2 : avec le fichier embarqué, LFRV le 12/11/2026 → nuit de 17:10Z à 06:43Z', () => {
        // Exécuté dans le contexte courant : ses dates doivent être des Date de ce contexte, comme dans le navigateur.
        vm.runInThisContext(lire('vendor/suncalc.min.js'));
        const avant = globalThis.SunCalc;
        globalThis.SunCalc = globalThis.window.SunCalc;
        delete globalThis.window.SunCalc;
        assert.equal(typeof globalThis.SunCalc?.getTimes, 'function');
        try {
            const w = engine.aeroNightWindow(47.72, -2.72, new Date(Date.UTC(2026, 10, 12, 12, 0)));
            const ecartMin = (d, h, m) => Math.abs(d.getTime() - Date.UTC(2026, 10, 12, h, m)) / 60000;
            assert.ok(ecartMin(w.nightStart, 17, 10) <= 2, `début de nuit ${w.nightStart.toISOString()}`);
            assert.ok(ecartMin(w.nightEnd, 6, 43) <= 2, `fin de nuit ${w.nightEnd.toISOString()}`);
            assert.equal(engine.isAeroNight(47.72, -2.72, new Date(Date.UTC(2026, 10, 12, 17, 30))), true);
            assert.equal(engine.isAeroNight(47.72, -2.72, new Date(Date.UTC(2026, 10, 12, 12, 0))), false);
        } finally {
            globalThis.SunCalc = avant;
        }
    });
});
