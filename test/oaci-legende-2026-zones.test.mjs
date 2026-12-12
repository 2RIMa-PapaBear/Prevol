import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    referenceRdp, zoneFaibleSuperficie, ZONE_FAIBLE_SUPERFICIE_NM, rtbaNuitSeule, altitudesRdp, texteLimiteDouble,
} from '../js/rdp-etiquettes.js';
import { _expandFileItem, _ctrLabelAltDouble } from '../js/airspaces.js';
import { symboleActivite, activiteCable } from '../js/activites-symboles.js';
import { limitesFir, traitsLimite } from '../js/fir-limites.js';
import { hauteurSurvolTexte, hauteurParcFt, sensInterieur, SURVOL_HAUTEUR_DEFAUT_FT } from '../js/survol-reglemente.js';

const lire = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const sia = lire('sia-airspaces.json');
const zone = (n) => _expandFileItem(sia.items.find((i) => i.n === n));

describe('Légende SCAN OACI 2026 : zones P, R, D', () => {
    test('Légende SCAN OACI 2026 : référence CBA lue comme sur la carte', () => {
        assert.equal(referenceRdp('CBA1L - EST'), 'CBA 1L');
        assert.equal(referenceRdp('LF-R 45 N5.1'), 'R 45 N5.1');
    });

    test('Légende SCAN OACI 2026 : zone de faible superficie sous 0,5 NM, représentée par une croix', () => {
        assert.equal(ZONE_FAIBLE_SUPERFICIE_NM, 0.5);
        const carre = (cote) => [[45, 2], [45, 2 + cote], [45 + cote, 2 + cote], [45 + cote, 2]];
        assert.equal(zoneFaibleSuperficie(carre(0.003)), true);
        assert.equal(zoneFaibleSuperficie(carre(0.05)), false);
    });

    test('Légende SCAN OACI 2026 : RTBA activable de nuit seulement (R 152), pas R 69', () => {
        assert.equal(zone('R 152').rtba, true);
        assert.equal(rtbaNuitSeule(zone('R 152').horTxt), true);
        assert.equal(rtbaNuitSeule(zone('R 69').horTxt), false);
        assert.equal(sia.items.filter((i) => i.rt).length, 65);
    });
});

describe('Légende SCAN OACI 2026 : limites verticales', () => {
    test('Légende SCAN OACI 2026 : SFC jusqu’au plafond, plafond souligné', () => {
        assert.deepEqual(altitudesRdp({ value: 0, unit: 1 }, { value: 2000, unit: 1 }), [{ t: '2000', souligne: true }]);
    });

    test('Légende SCAN OACI 2026 : limite double, la plus haute des deux, ASFC puis valeur publiée (R 209)', () => {
        const r = zone('R 209');
        assert.deepEqual(r.upperLimit2, { value: 2700, unit: 1, ref: 'ASFC' });
        const l = altitudesRdp(r.lowerLimit, r.upperLimit, null, null, { plancher2: r.lowerLimit2, plafond2: r.upperLimit2 });
        assert.equal(l[0].t, '2700 ASFC/4100');
        assert.equal(texteLimiteDouble('1500', null), '1500');
    });

    test('Légende SCAN OACI 2026 : limite double aussi dans l’altitude des CTR (CTR BASTIA)', () => {
        const c = zone('CTR BASTIA');
        assert.match(_ctrLabelAltDouble(c, 'SFC', '1500'), /1000 ASFC\/1500/);
    });
});

describe('Légende SCAN OACI 2026 : activités diverses', () => {
    test('Légende SCAN OACI 2026 : vélisurface et mention CABLE seulement si le SIA les publie', () => {
        assert.equal(symboleActivite('planeur', { nom: 'VELISURFACE DE X', volumes: [] }), 'velisurface');
        assert.equal(symboleActivite('planeur', { nom: 'X', volumes: [] }), 'planeur');
        assert.equal(activiteCable('planeur', { volumes: [{ rem: ['Treuillage'] }] }), true);
        assert.equal(activiteCable('planeur', { volumes: [{ rem: ['Remorquage'] }] }), false);
        assert.equal(activiteCable('para', { volumes: [{ rem: ['treuil'] }] }), false);
    });
});

describe('Légende SCAN OACI 2026 : limite de FIR', () => {
    const a = { nom: 'A', ring: [[0, 0], [1, 0], [1, 1], [0, 1]] };
    const b = { nom: 'B', ring: [[1, 0], [2, 0], [2, 1], [1, 1]] };

    test('Légende SCAN OACI 2026 : limite commune tracée une fois, petits traits des deux côtés ; ailleurs côté intérieur', () => {
        const l = limitesFir([a, b]);
        const communes = l.filter((x) => x.g === 0);
        assert.equal(communes.length, 1);
        assert.deepEqual(communes[0].c.map(([la, lo]) => `${lo},${la}`).sort(), ['1,0', '1,1']);
        assert.ok(l.filter((x) => x.g !== 0).every((x) => x.g === 1));
    });

    test('Légende SCAN OACI 2026 : petits traits décalés, alternés sur une limite commune', () => {
        const t = traitsLimite([[0, 0], [100, 0]], 0, { pas: 20, long: 5 });
        assert.equal(t.length, 5);
        assert.deepEqual(t.map((s) => Math.sign(s[3] - s[1])), [1, -1, 1, -1, 1]);
        assert.ok(traitsLimite([[0, 0], [100, 0]], 1, { pas: 20, long: 5 }).every((s) => s[3] > s[1]));
    });

    test('Légende SCAN OACI 2026 : les 5 FIR métropolitaines, limite Paris-Reims commune', () => {
        const d = lire('fir-limites.json');
        const communes = d.lignes.filter((x) => x.g === 0);
        assert.ok(communes.some((x) => x.c.some(([la, lo]) => Math.abs(la - 48.95) < 1e-3 && Math.abs(lo - 4.8) < 1e-3)));
        assert.ok(d.lignes.length >= 5);
    });
});

describe('Légende SCAN OACI 2026 : règles de survol', () => {
    test('Légende SCAN OACI 2026 : hauteur écrite seulement si elle diffère de 1000 ft ; parc national 3300 ASFC', () => {
        assert.equal(SURVOL_HAUTEUR_DEFAUT_FT, 1000);
        assert.equal(hauteurSurvolTexte({ h: 1000 }), null);
        assert.equal(hauteurSurvolTexte({ h: 500 }), '500 ASFC');
        assert.equal(hauteurParcFt(1000), 3300);
        assert.equal(hauteurSurvolTexte({ hauteurM: 1000 }), '3300 ASFC');
    });

    test('Légende SCAN OACI 2026 : points de contour côté intérieur quel que soit le sens', () => {
        const anneau = [[0, 0], [0, 1], [1, 1], [1, 0]];
        assert.equal(sensInterieur(anneau), -sensInterieur([...anneau].reverse()));
    });

    test('Légende SCAN OACI 2026 : parcs et réserves (PRN) et installations (SUR) de l’export SIA', () => {
        const d = lire('survol-reglemente.json');
        assert.equal(d.prn.length, 102);
        assert.equal(d.sur.length, 179);
        assert.ok(d.sur.every((i) => Array.isArray(i.p) && i.h === 1000));
        assert.ok(d.prn.every((i) => (i.c ? i.c.length >= 3 : i.p.length === 2) && Number.isFinite(i.h)));
    });
});
