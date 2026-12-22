import test from 'node:test';
import { ok, equal } from 'node:assert';
import assert from 'node:assert/strict';
import { _distToSegmentNm } from '../js/geo.js';
import { _attachMetars, _pickEvenSpread, _diversionScore, _parseMetarQnhOat, _nearDestination, DEGAGEMENT_RAYON_NM } from '../js/alternates.js';
import { _wetFromTokens } from '../js/takeoff-performance.js';
const A = { lat: 0, lon: 0 }, B = { lat: 0, lon: 2 };

test('point au nord d\'un segment est-ouest → à gauche (~ 60 NM)', () => {
    const r = _distToSegmentNm({ lat: 1, lon: 1 }, A, B);
    assert.ok(Math.abs(r.nm - 60) < 1, `nm=${r.nm}`);
    assert.equal(r.side, -1);
});

test('point au sud d\'un segment est-ouest → à droite (~ 30 NM)', () => {
    const r = _distToSegmentNm({ lat: -0.5, lon: 0.5 }, A, B);
    assert.ok(Math.abs(r.nm - 30) < 1, `nm=${r.nm}`);
    assert.equal(r.side, 1);
});

test('point sur la route → distance ~0', () => {
    const r = _distToSegmentNm({ lat: 0, lon: 1 }, A, B);
    assert.ok(r.nm < 0.5, `nm=${r.nm}`);
});

test('point au-delà de l\'extrémité B → distance à B (pas perpendiculaire)', () => {
    const r = _distToSegmentNm({ lat: -0.25, lon: 3 }, A, B);
    assert.ok(Math.abs(r.nm - 61.8) < 1.5, `nm=${r.nm}`);
});

test('point au-delà de l\'extrémité A → distance à A', () => {
    const r = _distToSegmentNm({ lat: 0, lon: -1 }, A, B);
    assert.ok(Math.abs(r.nm - 60) < 1, `nm=${r.nm}`);
});

test('segment oblique : côté cohérent avec le cap', () => {
    const r = _distToSegmentNm({ lat: 1, lon: 1 }, { lat: 0, lon: 0 }, { lat: 2, lon: 0 });
    assert.equal(r.side, 1);
    assert.ok(Math.abs(r.nm - 60) < 1, `nm=${r.nm}`);
});
const METARS = { LFPB: 'LFPB 260800Z 27010KT 9999 FEW040 22/12 Q1018', LFRM: 'LFRM 260800Z 00000KT 8000 SCT030 20/11 Q1017' };
const POOL = [
    { code: 'LFPB', lat: 48.97, lon: 2.44 },
    { code: 'LFRM', lat: 47.95, lon: 0.26 },
];

test('terrain émetteur → son propre METAR, sans marque de substitution', () => {
    const rows = _attachMetars([{ code: 'LFPB', name: 'LE BOURGET', lat: 48.97, lon: 2.44, offsetNm: 3, side: 1 }], METARS, POOL);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].raw, METARS.LFPB);
    assert.equal(rows[0].metarFrom, null);
    assert.equal(rows[0].metarDistNm, null);
});

test('terrain SANS METAR (petit terrain sans code) → METAR de la station la plus proche, marquée', () => {
    const rows = _attachMetars([{ code: '', name: 'LOGNES', lat: 48.83, lon: 2.63, offsetNm: 5, side: -1 }], METARS, POOL);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].metarFrom, 'LFPB');
    assert.equal(rows[0].raw, METARS.LFPB);
    assert.ok(rows[0].metarDistNm > 5 && rows[0].metarDistNm < 15, `dist=${rows[0].metarDistNm}`);
});

test('aucune station émettrice disponible → candidat écarté', () => {
    assert.deepEqual(_attachMetars([{ code: '', name: 'X', lat: 48, lon: 2, offsetNm: 1, side: 1 }], {}, []), []);
});
test('METAR sec (FEW/TEMPS nc) → ni humide ni contaminé', () => {
    assert.deepEqual(_wetFromTokens('LFPB 190830Z 28012KT 9999 FEW035 18/12 Q1013 NOSIG'),
        { wet: false, contaminated: false });
});

test('pluie modérée RA → humide seulement', () => {
    assert.deepEqual(_wetFromTokens('LFRM 190830Z 28012KT 6000 RA BKN010 15/11 Q1013'),
        { wet: true, contaminated: false });
});

test('bruine DZ et brume BR → humide', () => {
    assert.deepEqual(_wetFromTokens('AAAA 190830Z 00000KT 3000 DZ BR OVC005 10/09 Q1015'),
        { wet: true, contaminated: false });
});

test('pluie forte +RA → contaminé', () => {
    assert.deepEqual(_wetFromTokens('AAAA 190830Z 28020KT 4000 +RA BKN012 16/12 Q1008'),
        { wet: false, contaminated: true });
});

test('averses SHRA / TSRA / FZRA → contaminé', () => {
    for (const wx of ['SHRA', 'TSRA', '-SHRA', 'FZRA']) {
        assert.equal(_wetFromTokens(`AAAA 190830Z 28015KT 5000 ${wx} BKN015 14/10 Q1011`).contaminated, true, wx);
    }
});

test('neige SN (toute intensité), grêle GR, grésil GS → contaminé', () => {
    for (const wx of ['SN', '-SN', '+SN', 'GR', 'GS', 'SG']) {
        assert.equal(_wetFromTokens(`AAAA 190830Z 28010KT 5000 ${wx} OVC020 02/01 Q1020`).contaminated, true, wx);
    }
});

test('NOSIG / CAVOK / nuages ne déclenchent rien', () => {
    for (const extra of ['NOSIG', 'CAVOK', 'SCT045 BKN120', 'VRB03KT']) {
        const r = _wetFromTokens(`AAAA 190830Z ${extra} 18/10 Q1013`);
        assert.deepEqual(r, { wet: false, contaminated: false }, extra);
    }
});

test('_pickEvenSpread : la sélection couvre le MILIEU, pas seulement les extrémités', () => {
    const rows = [
        { code: 'AAAA', offsetNm: 3, atdNm: 5 },
        { code: 'AAAB', offsetNm: 4, atdNm: 10 },
        { code: 'AAAC', offsetNm: 5, atdNm: 15 },
        { code: 'AAAD', offsetNm: 6, atdNm: 20 },
        { code: 'ZZZA', offsetNm: 3, atdNm: 220 },
        { code: 'ZZZB', offsetNm: 4, atdNm: 228 },
        { code: 'ZZZC', offsetNm: 5, atdNm: 234 },
        { code: 'ZZZD', offsetNm: 6, atdNm: 238 },
        { code: 'MMMM', offsetNm: 8, atdNm: 110 },
        { code: 'MMMN', offsetNm: 9, atdNm: 130 },
        { code: 'MMMS', offsetNm: 10, atdNm: 150 },
    ];
    const picks = _pickEvenSpread(rows, 8, 240);
    ok(picks.filter(r => r.atdNm >= 80 && r.atdNm <= 160).length >= 2, 'le milieu de route est couvert');
    const pos = picks.map(r => r.atdNm);
    ok(pos.every((v, i) => i === 0 || v > pos[i - 1]), 'ordre du vol (positions croissantes)');
    ok(picks.length <= 8, 'max 8');
});

test('_pickEvenSpread : une grappe dense ne colonise pas plusieurs secteurs', () => {
    const rows = [
        { code: 'GR01', offsetNm: 2, atdNm: 10 },
        { code: 'GR02', offsetNm: 3, atdNm: 11 },
        { code: 'GR03', offsetNm: 4, atdNm: 12 },
        { code: 'GR04', offsetNm: 5, atdNm: 13 },
        { code: 'GR05', offsetNm: 6, atdNm: 14 },
        { code: 'GR06', offsetNm: 7, atdNm: 15 },
        { code: 'MID1', offsetNm: 4, atdNm: 130 },
        { code: 'END1', offsetNm: 5, atdNm: 200 },
    ];
    const picks = _pickEvenSpread(rows, 8, 200);
    equal(picks.filter(r => r.code.startsWith('GR')).length, 2, 'la grappe fournit 2 alternates au plus (secteurs 1-2)');
    ok(picks.some(r => r.code === 'MID1') && picks.some(r => r.code === 'END1'), 'milieu et fin couverts');
});

test('_pickEvenSpread : la météo ne joue AUCUN rôle — le plus proche de l’ancre gagne', () => {
    const rows = [
        { code: 'IMC1', cat: { cat: 'IMC' }, offsetNm: 2, atdNm: 120 },
        { code: 'VMC1', cat: { cat: 'VMC' }, offsetNm: 10, atdNm: 125 },
    ];
    const picks = _pickEvenSpread(rows, 8, 200);
    ok(picks.some(r => r.code === 'IMC1'), 'le terrain le plus proche est retenu même IMC');
});

test('_pickEvenSpread : moins de candidats que de secteurs → tout est retenu', () => {
    const rows = [
        { code: 'AAAA', offsetNm: 2, atdNm: 10 },
        { code: 'BBBB', offsetNm: 3, atdNm: 70 },
        { code: 'CCCC', offsetNm: 4, atdNm: 130 },
        { code: 'DDDD', offsetNm: 5, atdNm: 190 },
    ];
    const picks = _pickEvenSpread(rows, 8, 200);
    equal(picks.length, 4, 'chaque terrain prend une ancre, aucun rejet');
});

test('_pickEvenSpread : alternates équidistants sur trajet équilibré', () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({ code: `T${i}`, offsetNm: 5, atdNm: 12.5 + i * 25 }));
    const picks = _pickEvenSpread(rows, 8, 200);
    equal(picks.length, 8, '8 terrains retenus');
    const gaps = picks.slice(1).map((r, i) => r.atdNm - picks[i].atdNm);
    ok(gaps.every(g => Math.abs(g - 25) < 1), `espacement régulier (~25 NM) : ${gaps.join(',')}`);
});
test('_diversionScore : un VMC un peu plus loin bat un IMC plus proche', () => {
    const dest = { lat: 47.5, lon: -3 };
    const vmc = { code: 'LFRE', lat: 47.6, lon: -3.1, cat: { cat: 'VMC' } };
    const imc = { code: 'LFRZ', lat: 47.55, lon: -3.02, cat: { cat: 'IMC' } };
    const sVmc = _diversionScore(vmc, dest, { horAtsCode: 'H24', prive: false });
    const sImc = _diversionScore(imc, dest, { horAtsCode: 'H24', prive: false });
    ok(sVmc.score < sImc.score, 'IMC sous les minimas = pénalité qui domine la distance');
    equal(sVmc.h24, true);
    equal(sVmc.prive, false);
});

test('_diversionScore : pénalités privé (+6) et horaires non H24 (+2)', () => {
    const dest = { lat: 47.5, lon: -3 };
    const r = { code: 'LFXX', lat: 47.6, lon: -3.1, cat: { cat: 'VMC' } };
    const base = _diversionScore(r, dest, { horAtsCode: 'H24', prive: false });
    const penal = _diversionScore(r, dest, { horAtsCode: 'HX', prive: true });
    ok(Math.abs((penal.score - base.score) - 8) < 0.001, `écart attendu 8, obtenu ${penal.score - base.score}`);
});

test('_diversionScore : ordre des catégories VMC < MARGINAL < IMC', () => {
    const dest = { lat: 47.5, lon: -3 };
    const mk = (cat) => _diversionScore({ code: 'LF' + cat, lat: 47.6, lon: -3.1, cat: { cat } }, dest, null);
    ok(mk('VMC').score < mk('MARGINAL').score && mk('MARGINAL').score < mk('IMC').score);
});
test('_parseMetarQnhOat : QNH et température extraits du METAR brut', () => {
    assert.deepEqual(
        _parseMetarQnhOat('LFPB 260800Z 27010KT 9999 FEW040 22/12 Q1018'),
        { qnh: 1018, oat: 22 });
    assert.deepEqual(
        _parseMetarQnhOat('AAAA 190830Z 28012KT 6000 RA BKN010 M05/M07 Q1002'),
        { qnh: 1002, oat: -5 });
    assert.deepEqual(
        _parseMetarQnhOat('KLAX 261953Z 27012KT 10SM FEW250 22/12 A2992 RMK AO2'),
        { qnh: 1013, oat: 22 });
    assert.deepEqual(_parseMetarQnhOat('AAAA 190830Z 28012KT 6000 BKN010'), { qnh: null, oat: null });
});

test('_diversionScore : sans verdict atterrissage, le score reste neutre', () => {
    const dest = { lat: 47.5, lon: -3 };
    const af = { horAtsCode: 'H24', prive: false };
    const r = { code: 'LFXX', lat: 47.6, lon: -3.1, cat: { cat: 'VMC' } };
    equal(_diversionScore({ ...r, ldg: null }, dest, af).score, _diversionScore(r, dest, af).score);
    equal(_diversionScore(r, dest, af).ldg, null);
});

test('_diversionScore : attérissable = pas de pénalité, marge faible = +1', () => {
    const dest = { lat: 47.5, lon: -3 };
    const af = { horAtsCode: 'H24', prive: false };
    const base = { code: 'LFXX', lat: 47.6, lon: -3.1, cat: { cat: 'VMC' }, ldg: null };
    const sOk = _diversionScore({ ...base, ldg: { level: 'ok' } }, dest, af);
    equal(sOk.score, _diversionScore(base, dest, af).score, 'ok = neutre');
    equal(sOk.ldg, 'ok');
    const sCaution = _diversionScore({ ...base, ldg: { level: 'caution' } }, dest, af).score;
    ok(Math.abs(sCaution - _diversionScore(base, dest, af).score - 1) < 1e-9, 'caution = +1');
});

test('_diversionScore : piste limitative = +8, perd contre un terrain attérissable plus loin', () => {
    const dest = { lat: 47.5, lon: -3 };
    const af = { horAtsCode: 'H24', prive: false };
    const proche = { code: 'LFC1', lat: 47.55, lon: -3.02, cat: { cat: 'VMC' }, ldg: { level: 'limitative' } };
    const loin = { code: 'LFC2', lat: 47.7, lon: -3.2, cat: { cat: 'VMC' }, ldg: { level: 'ok' } };
    ok(Math.abs(_diversionScore(proche, dest, af).score - _diversionScore({ ...proche, ldg: null }, dest, af).score - 8) < 1e-9, 'limitative = +8');
    ok(_diversionScore(loin, dest, af).score < _diversionScore(proche, dest, af).score,
        'un dégagement attérissable plus loin bat une limitative plus proche');
});

test('_diversionScore : atterrissage impossible → score infini, jamais proposé', () => {
    const dest = { lat: 47.5, lon: -3 };
    const r = { code: 'LFXX', lat: 47.6, lon: -3.1, cat: { cat: 'VMC' }, ldg: { level: 'danger' } };
    const s = _diversionScore(r, dest, { horAtsCode: 'H24', prive: false });
    equal(s.ldg, 'danger');
    ok(!Number.isFinite(s.score), 'score infini → exclu de la proposition « Recommandé »');
});

test('_nearDestination : dégagement cherché autour de l\'arrivée, jamais près du départ', () => {
    const dep = { lat: 48.0, lon: 2.0 }, dest = { lat: 49.0, lon: 2.0 };
    const cands = [
        { code: 'LFDP', lat: dep.lat + 0.1, lon: dep.lon },
        { code: 'LFA1', lat: dest.lat + 0.3, lon: dest.lon },
        { code: 'LFA2', lat: dest.lat - 0.1, lon: dest.lon },
        { code: 'LFAR', lat: dest.lat, lon: dest.lon },
        { code: 'LFWP', lat: dest.lat + 0.05, lon: dest.lon + 0.05 },
        { code: 'LFLO', lat: dest.lat + 1.0, lon: dest.lon },
    ];
    const r = _nearDestination(cands, dest, ['LFAR', 'LFWP']);
    assert.deepEqual(r.map(c => c.code), ['LFA2', 'LFA1'], 'triés par distance à l\'arrivée, départ et > rayon exclus');
    ok(Math.abs(r[0].distArrNm - 6) < 0.2, `distArrNm=${r[0].distArrNm}`);
    ok(r.every(c => c.distArrNm <= DEGAGEMENT_RAYON_NM));
});

test('Estimation Prévol [R190] : METAR emprunté à une station à 24 NM, terrain écarté à 26 NM', () => {
    const emprunt = nm => _attachMetars([{ code: '', name: 'TERRAIN', lat: 48.97 + nm / 60, lon: 2.44, offsetNm: 1, side: 1 }], METARS, POOL);
    assert.deepEqual(emprunt(24).map(r => [r.metarFrom, r.metarDistNm]), [['LFPB', 24]]);
    assert.deepEqual(emprunt(26), []);
});

test('METAR emprunté : une station à plus de 25 NM ne représente plus le terrain, candidat écarté', () => {
    // Terrain à ~60 NM de LFPB et ~75 NM de LFRM : aucun METAR représentatif.
    const rows = _attachMetars([{ code: '', name: 'LOIN', lat: 48.97, lon: 3.95, offsetNm: 1, side: 1 }], METARS, POOL);
    assert.deepEqual(rows, []);
});
