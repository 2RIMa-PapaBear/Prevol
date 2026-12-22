import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateVfrMinima, metarVisiCeiling, metarCategorie, VFR_MINIMA, tafVisiCeilingAt } from '../js/vfr-minima.js';

describe('evaluateVfrMinima (matrice réglementaire)', () => {
    test('SERA.5005 b) : contrôlé : visi ≥ 5 km et base ≥ 2500 ft (clearance D) → OK', () => {
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: 9999, ceilingFt: 99999 }).level, 'ok');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: 5000, ceilingFt: 2500 }).level, 'ok');
    });

    test('SERA.5005 b) : contrôlé : plafond 1500–2500 ft → PRUDENCE (marge sous couche < 1000 ft — règle pilote 26/09)', () => {
        const v = evaluateVfrMinima({ controlled: true, visiM: 9999, ceilingFt: 1500 });
        assert.equal(v.level, 'caution');
        assert.equal(v.key, 'ctrl_clearance');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: 8000, ceilingFt: 2000 }).key, 'ctrl_clearance');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: 8000, ceilingFt: 2499 }).key, 'ctrl_clearance');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: 5000, ceilingFt: 2500 }).key, 'ctrl_ok', '2500 exactement = OK');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: 4500, ceilingFt: 2000 }).key, 'sp_needed');
    });

    test('SERA.5010 [R04] : contrôlé : sous 5 km mais ≥ 1500 m et ≥ 600 ft → VFR SPÉCIAL (jour)', () => {
        const v = evaluateVfrMinima({ controlled: true, visiM: 4500, ceilingFt: 1200 });
        assert.equal(v.level, 'caution');
        assert.equal(v.key, 'sp_needed');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: 1500, ceilingFt: 600 }).key, 'sp_needed');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: 1499, ceilingFt: 600 }).key, 'ctrl_below');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: 1500, ceilingFt: 599 }).key, 'ctrl_below');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: 8000, ceilingFt: 900 }).key, 'sp_needed');
    });

    test('contrôlé + NUIT : VFR spécial interdit → danger', () => {
        const v = evaluateVfrMinima({ controlled: true, visiM: 4500, ceilingFt: 1200, isNight: true });
        assert.equal(v.level, 'danger');
        assert.equal(v.key, 'sp_night');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: 9999, ceilingFt: 5000, isNight: true }).level, 'ok');
    });

    test('SERA.5010 : contrôlé : sous 1500 m ou sous 600 ft → sous les minima', () => {
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: 1200, ceilingFt: 1200 }).key, 'ctrl_below');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: 8000, ceilingFt: 400 }).key, 'ctrl_below');
    });

    test('SERA.5005 a), tableau S5-1 : non contrôlé : ≥ 1500 m et plafond STRICTEMENT > 500 ft → OK', () => {
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: 2000, ceilingFt: 600 }).level, 'ok');
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: 9999, ceilingFt: 99999 }).key, 'unctrl_ok');
    });

    test('SERA.5005 f) [R08] : audit 07/11, R-18 : base sous 500 ft → IMC ; à 500 ft → prudence', () => {
        const v = evaluateVfrMinima({ controlled: false, visiM: 2000, ceilingFt: 400 });
        assert.equal(v.level, 'danger');
        assert.equal(v.key, 'unctrl_below500');
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: 9999, ceilingFt: 500 }).key, 'unctrl_lowceil');
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: 6000, ceilingFt: 400, isNight: true }).key, 'night_ceil');
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: 1200, ceilingFt: 400 }).key, 'unctrl_below');
    });

    test('SERA.5005 a), tableau S5-1 : non contrôlé : visi sous le minimum → sous les minima (plafond haut ou non)', () => {
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: 1200, ceilingFt: 2000 }).key, 'unctrl_below');
    });

    test('SERA.5005 c) 3) ii), SERA.5001 [R07] : non contrôlé NUIT : la réduction à 1500 m est jour seulement — 5 km requis (fiche n°3, SERA.5005(b)(2))', () => {
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: 3000, ceilingFt: 3000, isNight: true }).key, 'unctrl_below');
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: 4999, ceilingFt: 3000, isNight: true }).key, 'unctrl_below');
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: 5000, ceilingFt: 3000, isNight: true }).key, 'unctrl_ok');
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: 1500, ceilingFt: 3000, altFt: 3000 }).key, 'unctrl_ok');
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: 4999, ceilingFt: 3000, altFt: 3001 }).key, 'unctrl_below');
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: 5000, ceilingFt: 3000, altFt: 3001 }).key, 'unctrl_ok');
    });

    test('météo manquante → unknown (jamais de faux verdict)', () => {
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: null, ceilingFt: null }).level, 'unknown');
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: NaN, ceilingFt: 1000 }).level, 'unknown');
    });

    test('SERA.5005 : constantes réglementaires intouchées (8 km dès le FL100 ajouté 06/10)', () => {
        assert.deepEqual(VFR_MINIMA, {
            CTRL_VISI_M: 5000, CTRL_VISI_M_HIGH: 8000, HIGH_VISI_ALT_FT: 10000,
            CTRL_CEIL_FT: 1500, CTRL_CLEARANCE_FT: 2500,
            SP_VISI_M: 1500, SP_CEIL_FT: 600,
            UNCTRL_VISI_M: 1500, UNCTRL_CEIL_FT: 500,
            NIGHT_CEIL_FT: 1500,
            UNCTRL_LOW_ALT_FT: 3000, UNCTRL_LOW_ASFC_FT: 1000,
        });
    });
});

describe('metarVisiCeiling (extraction METAR brut)', () => {
    test('visi 9999 (10 000 m, comme metarVisiCeilingHund) + BKN012 → plafond 1200 ft (après le groupe vent)', () => {
        const vc = metarVisiCeiling('LFRV 171200Z 34009KT 9999 FEW035 BKN012 18/07 Q1018');
        assert.equal(vc.visiM, 10000);
        assert.equal(vc.ceilingFt, 1200);
    });

    test('CAVOK → 10 km, plafond illimité', () => {
        const vc = metarVisiCeiling('LFRV 171200Z 34009KT CAVOK 18/07 Q1018');
        assert.equal(vc.visiM, 10000);
        assert.ok(vc.ceilingFt >= 99999);
    });

    test('le QNH (1018) et le vent (34009KT) ne sont pas pris pour la visi', () => {
        const vc = metarVisiCeiling('LFST 171200Z 16004KT 9999 FEW048 SCT190 20/08 Q1018=');
        assert.equal(vc.visiM, 10000);
        assert.equal(vc.ceilingFt, 99999 - 99900 + 99900);
    });

    test('visi réduite 3500 m + OVC006', () => {
        const vc = metarVisiCeiling('LFxx 171200Z VRB03KT 3500 OVC006 12/10 Q1025');
        assert.equal(vc.visiM, 3500);
        assert.equal(vc.ceilingFt, 600);
    });

    test('METAR absent ou sans visi exploitable → null', () => {
        assert.equal(metarVisiCeiling(null), null);
        assert.equal(metarVisiCeiling(''), null);
        assert.equal(metarVisiCeiling('NO DATA'), null);
    });
    test('format français AUTO : 9999NDZ + nuages à suffixe + « = » final', () => {
        const vc = metarVisiCeiling('LFRV 171520Z AUTO 33008KT 9999NDZ SCT043 BKN049SC 17/08 Q1019=');
        assert.equal(vc.visiM, 10000);
        assert.equal(vc.ceilingFt, 4900);
    });

    test('format français : visi réduite avec suffixe ND', () => {
        const vc = metarVisiCeiling('LFxx 171520Z AUTO 24010KT 3500ND BKN009 14/11 Q1015=');
        assert.equal(vc.visiM, 3500);
        assert.equal(vc.ceilingFt, 900);
    });

    test('vent illisible (/////KT) : la visi se lit quand même', () => {
        const vc = metarVisiCeiling('LFxx 171520Z AUTO /////KT 9999NDZ FEW030 12/09 Q1018=');
        assert.equal(vc.visiM, 10000);
    });
    test('visi impériale SM : 1 1/2SM, 1/4SM, M1/4SM, 3SM', () => {
        const vc = metarVisiCeiling('KXYZ 171753Z AUTO 18012KT 1 1/2SM FEW031 18/07 A2992');
        assert.ok(Math.abs(vc.visiM - 2414) < 5, `1 1/2SM → ${vc.visiM} m`);
        const q = metarVisiCeiling('KXYZ 171753Z AUTO 18012KT 1/4SM FG VV002 18/07 A2992');
        assert.ok(Math.abs(q.visiM - 402) < 5, `1/4SM → ${q.visiM} m`);
        const m = metarVisiCeiling('KXYZ 171753Z AUTO 18012KT M1/4SM FG VV002 18/07 A2992');
        assert.ok(Math.abs(m.visiM - 402) < 5, `M1/4SM → ${m.visiM} m (pas 4 SM ≈ 6437 m)`);
        const t = metarVisiCeiling('KXYZ 171753Z AUTO 18012KT 3SM SKC 18/07 A2992');
        assert.ok(Math.abs(t.visiM - 4828) < 5, `3SM → ${t.visiM} m`);
    });
});

describe('tafVisiCeilingAt (heure sur l\'axe du TAF)', () => {
    test('TAF fictif : prend la valeur de l\'échéance, pas la première', () => {
        const taf = {
            startYear: 2026, startMonth: 9, startDay: 17,
            base: {
                visi: [{ start: 0, end: 24, val: '9999' }, { start: 24, end: 48, val: '3500' }],
                nuage: [{ start: 0, end: 24, val: 'FEW030' }, { start: 24, end: 48, val: 'BKN008' }],
            },
        };
        const hier = tafVisiCeilingAt(taf, Date.UTC(2026, 8, 17, 10));
        assert.equal(hier.visiM, 10000);
        const demain = tafVisiCeilingAt(taf, Date.UTC(2026, 8, 18, 10));
        assert.equal(demain.visiM, 3500);
        assert.equal(demain.ceilingFt, 800);
    });

    test('TAF illisible → null', () => {
        assert.equal(tafVisiCeilingAt(null, Date.now()), null);
        assert.equal(tafVisiCeilingAt({}, Date.now()), null);
    });

    test('M4 (audit 27/09) : heure hors validité (TAF périmé / ETA au-delà) → null, pas de « >10 km/CAVOK » fabriqué', () => {
        const taf = {
            startYear: 2026, startMonth: 9, startDay: 17,
            base: {
                visi: [{ start: 0, end: 24, val: '9999' }, { start: 24, end: 48, val: '3500' }],
                nuage: [{ start: 0, end: 24, val: 'FEW030' }, { start: 24, end: 48, val: 'BKN008' }],
            },
        };
        assert.equal(tafVisiCeilingAt(taf, Date.UTC(2026, 8, 19, 10)), null);
        assert.equal(tafVisiCeilingAt(taf, Date.UTC(2026, 8, 16, 18)), null);
    });

    test('M7 (audit 27/09) : TEMPO actif à l\'heure cible → on retient le plus pénalisant', () => {
        const taf = {
            startYear: 2026, startMonth: 9, startDay: 17,
            base: {
                visi: [{ start: 0, end: 24, val: '9999' }],
                nuage: [{ start: 0, end: 24, val: 'BKN030' }],
            },
            tempo: [
                { start: 10, end: 12, visi: '4000', nuage: 'BKN012', type: 'TEMPO', prob: '' },
            ],
        };
        const enTempo = tafVisiCeilingAt(taf, Date.UTC(2026, 8, 17, 11));
        assert.equal(enTempo.visiM, 4000, 'TEMPO 4000 → 4000 m, pas le 9999 de la base');
        assert.equal(enTempo.ceilingFt, 1200, 'BKN012 → 1200 ft, pas le SCT030 de la base');
        const horsTempo = tafVisiCeilingAt(taf, Date.UTC(2026, 8, 17, 14));
        assert.equal(horsTempo.visiM, 10000);
        assert.equal(horsTempo.ceilingFt, 3000);
    });
});

describe('airspaceContextFor — contexte indisponible (N5, audit 27/09)', () => {
    test('réseau mort → repli CONSERVATEUR (controlled) + drapeau unknown', async () => {
        const { airspaceContextFor } = await import('../js/vfr-minima.js');
        const realFetch = globalThis.fetch;
        globalThis.fetch = async () => { throw new Error('réseau coupé'); };
        try {
            const ctx = await airspaceContextFor('LFRV', 47.66, -2.76);
            assert.equal(ctx.unknown, true, 'drapeau unknown posé');
            assert.equal(ctx.controlled, true, 'repli contrôlé (minima exigeants)');
            assert.equal(ctx.zone, null);
        } finally {
            globalThis.fetch = realFetch;
        }
    });
});

describe('N15 — visibilité minimale directionnelle', () => {
    test('SERA.5005 a), tableau S5-1 : 0800NE sous 1 500 m : retenue pour les minima', () => {
        const r = metarVisiCeiling('METAR LFRN 310930Z 24008KT 3000 0800NE BR SCT030 10/09 Q1015');
        assert.equal(r.visiM, 800);
    });
    test('1600SW au-dessus de 1 500 m : la visibilité dominante reste retenue', () => {
        const r = metarVisiCeiling('METAR LFRN 310930Z 24008KT 4000 1600SW BR SCT030 10/09 Q1015');
        assert.equal(r.visiM, 4000);
    });
});

describe('Minima VFR à l\'heure de départ saisie', () => {
    const plan = {
        totalTimeMin: 120, fuel: { groundMin: 30 },
        waypoints: [{ icao: 'LFAA', lat: 45, lon: 2 }, { icao: 'LFBB', lat: 46, lon: 2 }, { icao: 'LFCC', lat: 47, lon: 2 }],
        legs: [{ legTimeMin: 60 }, { legTimeMin: 60 }], legPoses: [true],
    };
    const NOW = Date.UTC(2026, 11, 5, 8, 0);
    test('départ dans 3 h : TAF au départ à l\'heure saisie, étape et destination décalées d\'autant', async () => {
        const { pointsVfrMinima } = await import('../js/vfr-minima.js');
        const dep = NOW + 3 * 3600000;
        const pts = pointsVfrMinima(plan, dep, NOW);
        assert.equal(pts[0].role, 'dep');
        assert.equal(pts[0].when, dep);
        assert.equal(pts[0].kind, 'taf', 'un METAR ne dit rien du temps dans 3 h');
        assert.equal(pts[1].role, 'etape');
        assert.ok(pts[1].when >= dep + 60 * 60000, 'étape après le départ saisi');
        assert.equal(pts[2].role, 'dest');
        assert.equal(pts[2].when, dep + (120 + 25) * 60000, 'atterrissage : vol + sol sans roulage arrivée');
    });
    test('départ immédiat : METAR au départ', async () => {
        const { pointsVfrMinima } = await import('../js/vfr-minima.js');
        const pts = pointsVfrMinima(plan, NOW, NOW);
        assert.equal(pts[0].kind, 'metar');
    });
});

test('Audit 06/12, P3 : un TEMPO à couche BKN non mesurée rend le plafond inconnu', () => {
    const taf = {
        startYear: 2026, startMonth: 12, startDay: 6,
        base: { visi: [{ start: 0, end: 24, val: '9999' }], nuage: [{ start: 0, end: 24, val: 'FEW040' }] },
        tempo: [{ start: 10, end: 14, visi: '9999', nuage: 'BKN///' }],
    };
    assert.equal(tafVisiCeilingAt(taf, Date.UTC(2026, 11, 6, 12)).ceilingUnknown, true);
    assert.notEqual(tafVisiCeilingAt(taf, Date.UTC(2026, 11, 6, 16)).ceilingUnknown, true);
});

describe('SERA.5005 : plafond ou visibilité inconnus dans les minima du plan [R170]', () => {
    const juge = (raw, opt = {}) => {
        const c = metarVisiCeiling(raw);
        return evaluateVfrMinima({ controlled: false, visiM: c.visiM, ceilingFt: c.ceilingFt, ...opt });
    };
    test('nuages non mesurés (//////, BKN///, groupe absent) : plafond inconnu, minima non vérifiables', () => {
        for (const ciel of ['//////', 'BKN///', 'FEW020 OVC///', '']) {
            const raw = `LFRN 221000Z AUTO 24008KT 9999 ${ciel} 12/08 Q1015`;
            assert.equal(metarVisiCeiling(raw).ceilingFt, null, ciel);
            assert.equal(metarVisiCeiling(raw).ceilingUnknown, true, ciel);
            assert.equal(juge(raw).level, 'unknown', ciel);
        }
    });
    test('visibilité sous les minima : danger même si le plafond est inconnu', () => {
        for (const ciel of ['//////', 'BKN///', '']) assert.equal(juge(`LFRN 221000Z AUTO 00000KT 0500 FG ${ciel} 08/08 Q1015`).level, 'danger', ciel);
    });
    test('plafond sous les minima : danger même si la visibilité est inconnue', () => {
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: null, ceilingFt: 400 }).level, 'danger');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: null, ceilingFt: 4000 }).level, 'unknown');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: null, ceilingFt: null }).level, 'unknown');
    });
    test('ciel sans plafond transmis (CAVOK, NSC, NCD, SCT) : illimité, jamais inconnu', () => {
        for (const ciel of ['CAVOK', '9999 NSC', '9999 NCD', '9999 SCT040']) assert.equal(juge(`LFRN 221000Z 24008KT ${ciel} 12/08 Q1015`).level, 'ok', ciel);
    });
    test('zone contrôlée : 3 000 m sans nuages mesurés réclame toujours une clairance VFR spécial', () => {
        const raw = 'LFRB 221000Z AUTO 24005KT 3000 BR ////// 08/07 Q1015';
        assert.deepEqual(juge(raw, { controlled: true }), { level: 'caution', key: 'sp_needed' });
        assert.equal(juge(raw, { controlled: true, isNight: true }).key, 'sp_night');
        assert.equal(juge(raw.replace('3000 BR', '7000'), { controlled: true }).level, 'unknown');
        assert.equal(evaluateVfrMinima({ controlled: true, visiM: null, ceilingFt: 1000 }).key, 'sp_needed');
    });
    test('METAR sans visibilité : le plafond transmis est jugé', () => {
        const lu = (ciel) => `LFRN 221000Z AUTO 24005KT //// // ${ciel} 08/07 Q1015`;
        assert.equal(metarVisiCeiling(lu('OVC002')).visiM, null);
        assert.equal(metarVisiCeiling(lu('OVC002')).ceilingFt, 200);
        for (const controlled of [true, false]) assert.equal(juge(lu('OVC002'), { controlled }).level, 'danger');
        assert.equal(juge(lu('NSC')).level, 'unknown');
        assert.equal(metarVisiCeiling(lu('//////')), null);
    });
    test('la tendance ne remplace ni la visibilité ni les nuages observés', () => {
        for (const suite of ['BECMG NSC', 'TEMPO SCT020', 'BECMG CAVOK']) {
            assert.equal(juge(`LFRD 221000Z AUTO 24005KT 9999 ////// 08/07 Q1015 ${suite}`).level, 'unknown', suite);
        }
        const brume = 'LFRD 221000Z 00000KT 0800 FG NSC 02/02 Q1025 BECMG CAVOK';
        assert.equal(metarVisiCeiling(brume).visiM, 800);
        assert.equal(juge(brume).level, 'danger');
        assert.equal(metarCategorie(brume).cat, 'IMC');
        assert.equal(metarVisiCeiling('LFRD 221000Z 24005KT 9999 NSC 08/07 Q1015 TEMPO BKN008').ceilingFt, 800);
    });
});
