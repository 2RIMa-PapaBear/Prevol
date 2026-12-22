import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { analyserTAF, analyserMETAR } from '../js/engine.js';
import { heureTafCourante, findActiveValueAtHour, state } from '../js/core.js';
import { tafWindCandidatesAt } from '../js/wind-components.js';
import { _windsForActiveRunway } from '../js/takeoff-performance.js';

// Date.now figé le temps d'une analyse : le mois et l'année du TAF sont déduits de l'heure courante.
function aLHeure(iso, fn) {
    const orig = Date.now;
    const t = Date.parse(iso);
    Date.now = () => t;
    try { return fn(t); } finally { Date.now = orig; }
}
const iso = (d, h) => new Date(Date.UTC(d.startYear, d.startMonth - 1, d.startDay) + h * 3600e3).toISOString().slice(0, 16) + 'Z';

describe('Dates du TAF au changement de mois et d\'année', () => {
    test('TAF 3100/0106 lu le 1er novembre : départ le 31 octobre, 30 h', () => {
        const d = aLHeure('2026-11-01T00:30:00Z', () => analyserTAF('TAF LFRS 312300Z 3100/0106 24010KT 9999 SCT030'));
        assert.deepEqual([d.startYear, d.startMonth, d.startDay], [2026, 10, 31]);
        assert.equal(d.endH - d.startH, 30);
        assert.equal(iso(d, d.endH), '2026-11-01T06:00Z');
    });
    test('TAF 3118/0124 du 31 décembre : fin le 2 janvier de l\'année suivante, lu la veille ou le lendemain', () => {
        const taf = 'TAF LFPG 311700Z 3118/0124 20008KT 9999 FEW040';
        for (const now of ['2026-12-31T17:00:00Z', '2027-01-01T08:00:00Z']) {
            const d = aLHeure(now, () => analyserTAF(taf));
            assert.equal(iso(d, d.startH), '2026-12-31T18:00Z', now);
            assert.equal(iso(d, d.endH), '2027-01-02T00:00Z', now);
        }
    });
    test('TX du lendemain dans un TAF qui commence le 31 : placé le 1er', () => {
        const d = aLHeure('2026-11-01T00:30:00Z', () => analyserTAF('TAF LFRS 312300Z 3100/0106 24010KT 9999 SCT030 TX15/0102Z TN08/0106Z'));
        const tx = d.tafTemps.find(x => x.type === 'Max');
        assert.equal(iso(d, tx.continuousH), '2026-11-01T02:00Z');
    });
});

describe('Tendance METAR franchissant minuit', () => {
    const metar = 'METAR LFRS 312350Z 24010KT 9999 SCT030 12/08 Q1015 BECMG TL0050 30015KT';
    test('BECMG TL0050 après une observation à 2350Z : changement terminé à 00:50 le lendemain', () => {
        const d = aLHeure('2026-11-01T00:05:00Z', () => analyserMETAR(metar));
        const becmg = d.base.vent.find(b => b.type === 'BECMG');
        assert.equal(iso(d, becmg.becmgEnd), '2026-11-01T00:50Z');
    });
    test('BECMG TL : le nouveau vent reste en vigueur jusqu\'à la fin de la tendance', () => {
        const d = aLHeure('2026-11-01T00:05:00Z', () => analyserMETAR(metar));
        const becmg = d.base.vent.find(b => b.type === 'BECMG');
        assert.equal(becmg.end, d.base.vent[0].end);
        assert.equal(findActiveValueAtHour(d.base.vent, 25.5), '300° 15KT');
    });
    test('TEMPO TL : fin à l\'heure TL', () => {
        const d = aLHeure('2026-11-01T00:05:00Z', () => analyserMETAR('METAR LFRS 312350Z 24010KT 9999 SCT030 12/08 Q1015 TEMPO TL0050 30025KT'));
        assert.equal(iso(d, d.tempo[0].end), '2026-11-01T00:50Z');
    });
});

describe('Heure courante sur un TAF couvrant deux jours', () => {
    const taf = 'TAF LFRS 261700Z 2618/2724 20008KT 9999 FEW040 BECMG 2702/2704 27025G40KT 3000 BKN008';
    test('le lendemain à 04Z : 28 h depuis 00Z du premier jour', () => {
        const d = aLHeure('2026-11-26T18:00:00Z', () => analyserTAF(taf));
        assert.equal(heureTafCourante(d, Date.parse('2026-11-27T04:00:00Z')), 28);
        assert.equal(heureTafCourante(d, Date.parse('2026-11-26T20:30:00Z')), 20.5);
    });
    test('METAR ou rien d\'affiché : heure UTC du jour', () => {
        const t = Date.parse('2026-11-27T04:30:00Z');
        assert.equal(heureTafCourante({ isMetar: true }, t), 4.5);
        assert.equal(heureTafCourante(null, t), 4.5);
    });
    test('[R54] : TAF, vent de la période en cours le lendemain (BECMG terminé), retenu pour la perf décollage', () => {
        const d = aLHeure('2026-11-26T18:00:00Z', () => analyserTAF(taf));
        const t = Date.parse('2026-11-27T04:00:00Z');
        assert.deepEqual(tafWindCandidatesAt(d, heureTafCourante(d, t)), ['270° 25G40KT']);
        assert.deepEqual(tafWindCandidatesAt(d, 27).sort(), ['200° 08KT', '270° 25G40KT'], 'BECMG en transition : les deux vents');
        const avecTempo = aLHeure('2026-11-26T18:00:00Z', () => analyserTAF('TAF LFRS 261700Z 2618/2724 20008KT 9999 FEW040 TEMPO 2620/2622 30030G45KT'));
        assert.deepEqual(tafWindCandidatesAt(avecTempo, 21).sort(), ['200° 08KT', '300° 30G45KT'], 'TEMPO actif');
        assert.deepEqual(tafWindCandidatesAt(avecTempo, 23), ['200° 08KT'], 'TEMPO terminé');
        const avant = { lastParsed: state.lastParsed, manualTargetHour: state.manualTargetHour };
        try {
            state.lastParsed = d;
            state.manualTargetHour = null;
            assert.deepEqual(aLHeure('2026-11-27T04:00:00Z', () => _windsForActiveRunway()), ['270° 25G40KT']);
        } finally {
            state.lastParsed = avant.lastParsed;
            state.manualTargetHour = avant.manualTargetHour;
        }
    });
});
