import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { segmentsColores, PALETTE, TEMPO_LINE_COLOR } from '../js/core.js';
import { analyserTAF, analyserMETAR } from '../js/engine.js';
const _ls = new Map();
globalThis.localStorage = {
    getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
    setItem: (k, v) => _ls.set(k, String(v)),
    removeItem: (k) => _ls.delete(k),
};

const TAF_LFRS = 'TAF LFRS 251100Z 2512/2618 30012KT 9999 BKN030 BECMG 2519/2521 VRB03KT BECMG 2601/2603 16010KT TEMPO 2603/2605 4500 -RA BECMG 2605/2607 4500 -RA BKN012 OVC020 TEMPO 2607/2612 2000 DZ BKN003 OVC007 BECMG 2612/2614 23010KT BKN016';

describe('message brut colorié comme le graphique', () => {
    test('TAF : base, BECMG et TEMPO dans les couleurs du graphique', () => {
        const segs = segmentsColores(TAF_LFRS);
        assert.equal(segs.map(s => s.text).join(''), TAF_LFRS);
        assert.deepEqual(segs.map(s => s.color), [PALETTE[0], PALETTE[1], PALETTE[2], TEMPO_LINE_COLOR, PALETTE[3], TEMPO_LINE_COLOR, PALETTE[4]]);
        assert.deepEqual(segs.map(s => s.tempo), [false, false, false, true, false, true, false]);
    });
    test('TAF : chaque groupe non TEMPO a la couleur de son tracé', () => {
        const parsed = analyserTAF(TAF_LFRS);
        const graph = new Set(Object.values(parsed.base).flat().map(b => b.color).filter(Boolean));
        for (const s of segmentsColores(TAF_LFRS).filter(s => !s.tempo)) assert.ok(graph.has(s.color), `${s.color} absent du graphique`);
    });
    test('TAF : PROB30 et PROB40 TEMPO en rouge, FM avance la palette', () => {
        const taf = 'TAF LFPG 251100Z 2512/2618 27010KT 9999 SCT030 PROB30 2515/2518 4000 SHRA FM260300 31015KT CAVOK PROB40 TEMPO 2606/2609 BKN008';
        const segs = segmentsColores(taf);
        assert.equal(segs.map(s => s.text).join(''), taf);
        assert.deepEqual(segs.map(s => s.color), [PALETTE[0], TEMPO_LINE_COLOR, PALETTE[1], TEMPO_LINE_COLOR]);
    });
    test('METAR : TEMPO rouge, NOSIG neutre, texte conservé à l’identique', () => {
        const metar = 'METAR LFRV 251630Z 30005KT 9999 OVC041 14/07 Q1018 BECMG 4000 BR TEMPO 2000 RA NOSIG';
        const segs = segmentsColores(metar);
        assert.equal(segs.map(s => s.text).join(''), metar);
        assert.deepEqual(segs.map(s => s.color), [PALETTE[0], PALETTE[1], TEMPO_LINE_COLOR, null]);
        assert.equal(analyserMETAR(metar).base.visi.at(-1).color, PALETTE[1]);
    });
    test('vide → aucun segment', () => {
        assert.deepEqual(segmentsColores(''), []);
    });
});
