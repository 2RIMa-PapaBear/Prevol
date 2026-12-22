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

describe('Légende SCAN OACI 2026 [R150] : obstacles', () => {
    test('Légende SCAN OACI 2026 : seuls les obstacles de 300 ft sol et plus sont représentés', async () => {
        const { obstacleRepresente, OBSTACLE_SEUIL_FT } = await import('../js/obstacles-symboles.js');
        assert.equal(OBSTACLE_SEUIL_FT, 300);
        assert.equal(obstacleRepresente({ hFt: 299 }), false);
        assert.equal(obstacleRepresente({ hFt: 300 }), true);
        assert.equal(obstacleRepresente({ hFt: null }), false);
    });

    test('Légende SCAN OACI 2026 : symbole élevé dès 500 ft, double pour un groupe, rayons si balisé ; éolienne et câble à part', async () => {
        const { symboleObstacle, obstacleTraces } = await import('../js/obstacles-symboles.js');
        assert.deepEqual(symboleObstacle({ cat: 1, hFt: 499, grp: 0, lgt: 0, type: 'Pylône' }), { forme: 'obstacle', eleve: false, groupe: false, balise: false });
        assert.deepEqual(symboleObstacle({ cat: 1, hFt: 500, grp: 1, lgt: 1, type: 'Pylône' }), { forme: 'obstacle', eleve: true, groupe: true, balise: true });
        assert.equal(symboleObstacle({ cat: 0, hFt: 400 }).forme, 'eolienne');
        assert.equal(symboleObstacle({ cat: 1, hFt: 400, type: 'Câble' }).forme, 'cable');
        const simple = obstacleTraces({ forme: 'obstacle', eleve: false, groupe: false, balise: false }, '#000');
        const groupe = obstacleTraces({ forme: 'obstacle', eleve: false, groupe: true, balise: false }, '#000');
        assert.equal((groupe.match(/<circle/g) || []).length, 2 * (simple.match(/<circle/g) || []).length);
    });

    test('Légende SCAN OACI 2026 : étiquette altitude du sommet, hauteur sol entre parenthèses, en ft', async () => {
        const { etiquettesObstacle } = await import('../js/obstacles-symboles.js');
        assert.deepEqual(etiquettesObstacle({ elevFt: 916, hFt: 552 }), { sommet: '916', hauteur: '(552)' });
    });

    test('Légende SCAN OACI 2026 : feux aéronautiques au sol à plus de 3 km de tout aérodrome', async () => {
        const { FEUX_DISTANCE_AD_KM } = await import('../scripts/lib/feux-sol.mjs');
        assert.equal(FEUX_DISTANCE_AD_KM, 3);
        const d = lire('feux-sol.json');
        assert.ok(d.feux.length > 0 && d.feux.every((f) => f.p.length === 2));
        assert.ok(lire('obstacles.json').obstacles.every((o) => o.length === 9));
    });
});

describe('Légende SCAN OACI 2026 [R151] : vols militaires à basse altitude', () => {
    const stub = { getTimes: (d) => { const j = new Date(d); return { sunrise: new Date(Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate(), 7, 0)), sunset: new Date(Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate(), 16, 0)) }; } };

    test('Code du travail L3133-1 : jours fériés nationaux, Pâques mobile', async () => {
        const { joursFeries } = await import('../js/vols-militaires-bas.js');
        const j = joursFeries(2026);
        assert.equal(j.size, 11);
        for (const d of ['2026-01-01', '2026-04-06', '2026-05-14', '2026-05-25', '2026-07-14', '2026-12-25']) assert.ok(j.has(d), d);
    });

    test('Légende SCAN OACI 2026 : lundi à vendredi, jours fériés exceptés, de LS-30 à CS+30', async () => {
        const { periodeVolsMilitaires, jourOuvre } = await import('../js/vols-militaires-bas.js');
        const avant = globalThis.SunCalc;
        globalThis.SunCalc = stub;
        try {
            assert.equal(jourOuvre(Date.UTC(2026, 11, 14, 12)), true);
            assert.equal(jourOuvre(Date.UTC(2026, 11, 12, 12)), false, 'samedi');
            assert.equal(jourOuvre(Date.UTC(2026, 11, 25, 12)), false, 'Noël');
            assert.equal(periodeVolsMilitaires(Date.UTC(2026, 11, 14, 6, 35), 47, 2), true, 'LS-25');
            assert.equal(periodeVolsMilitaires(Date.UTC(2026, 11, 14, 6, 25), 47, 2), false, 'LS-35');
            assert.equal(periodeVolsMilitaires(Date.UTC(2026, 11, 14, 16, 30), 47, 2), true, 'CS+30');
            assert.equal(periodeVolsMilitaires(Date.UTC(2026, 11, 14, 16, 31), 47, 2), false);
        } finally { globalThis.SunCalc = avant; }
    });

    test('Légende SCAN OACI 2026 : alerte sous 1500 ft ASFC seulement', async () => {
        const { alerteVolsMilitaires, texteVolsMilitaires, VOL_MIL_HAUTEUR_FT } = await import('../js/vols-militaires-bas.js');
        assert.equal(VOL_MIL_HAUTEUR_FT, 1500);
        const avant = globalThis.SunCalc;
        globalThis.SunCalc = stub;
        try {
            const profil = { points: [{ frac: 0, elevFt: 300 }, { frac: 0.5, elevFt: 1200 }, { frac: 1, elevFt: 400 }] };
            const b = (altFt, h) => ({ debutMs: Date.UTC(2026, 11, 14, h), finMs: Date.UTC(2026, 11, 14, h, 40), altFt, frFrom: 0, frTo: 1, from: { lat: 47, lon: 2 }, to: { lat: 47.5, lon: 2.5 } });
            assert.deepEqual(alerteVolsMilitaires(profil, [b(2500, 10)]), { branches: [{ branche: 0, hauteurFt: 1300 }], hauteurMinFt: 1300 });
            assert.equal(alerteVolsMilitaires(profil, [b(2700, 10)]), null, '1500 ft sol : pas d\'alerte');
            assert.equal(alerteVolsMilitaires(profil, [b(2500, 20)]), null, 'de nuit');
            assert.match(texteVolsMilitaires({ volsMilitaires: { branches: [{ branche: 0, hauteurFt: 1300 }], hauteurMinFt: 1300 } }), /1500 ft ASFC/);
        } finally { globalThis.SunCalc = avant; }
    });
});

test('RMZ et TMZ : étiquette avec le type et le nom de la zone', async () => {
    const { nomRmzTmz } = await import('../js/rdp-etiquettes.js');
    assert.equal(nomRmzTmz('RMZ MEAUX', 'RMZ'), 'RMZ MEAUX');
    assert.equal(nomRmzTmz('RMZ LE HAVRE', 'RMZ-TMZ'), 'RMZ-TMZ LE HAVRE');
    assert.equal(nomRmzTmz('', 'TMZ'), 'TMZ');
});

describe('Itinéraires VFR : altitudes sur les tronçons', () => {
    const iti = (alt, ...branches) => ({ alt, branches: branches.map((b) => b.split('-').map((c, i) => [43 + i / 10, 5, c, null])) });
    const tr = (r) => Object.fromEntries(r.troncons);

    test('altitude unique écrite sur chaque tronçon, pieds seuls, AMSL implicite', async () => {
        const { altitudesItineraire, altitudeCourte } = await import('../js/itineraires-altitudes.js');
        assert.equal(altitudeCourte('450 (1500) AMSL MNM'), '1500 ft MIN');
        assert.equal(altitudeCourte('FL 065 MNM'), 'FL065 MIN');
        assert.equal(altitudeCourte('FL075 ou au dessus / FL075 or above'), 'FL075 MIN');
        assert.equal(altitudeCourte('500 ft ASFC MNM'), '500 ft ASFC MIN');
        assert.deepEqual(tr(altitudesItineraire(iti('ALT préférentielle 1600 ft AMSL', 'A-B-C'))), { '0:0': '1600 ft préf.', '0:1': '1600 ft préf.' });
    });

    test('altitudes propres à un tronçon, valeur générale sur les autres, altitude d\'un point à part', async () => {
        const { altitudesItineraire } = await import('../js/itineraires-altitudes.js');
        assert.deepEqual(tr(altitudesItineraire(iti('1700 ft AMSL · LP - LR : 3000 ft AMSL MAX', 'CV-ME-LR-LP'))), { '0:0': '1700 ft', '0:1': '1700 ft', '0:2': '3000 ft MAX' });
        const r = altitudesItineraire(iti('EA à 1500 ft AMSL · E à 2000 ft AMSL MAX', 'EA-E'));
        assert.equal(r.troncons.size, 0);
        assert.deepEqual(r.points.map((p) => [p.p[2], p.texte]), [['EA', '1500 ft'], ['E', '2000 ft MAX']]);
    });

    test('Lorient : avions et hélicoptères ; parc national : valeur de la période du vol ; valeurs sans tronçon : rien', async () => {
        const { altitudesItineraire } = await import('../js/itineraires-altitudes.js');
        assert.equal(tr(altitudesItineraire(iti('Avions : 1200 ft AMSL / HEL : 700 ft AMSL / Sauf clairance contraire', 'W-NW')))['0:0'], '1200 ft avions / 700 ft HEL');
        const foret = iti('ALT MNM autorisée : / - 01/03-15/08 : 3000 ft AMSL / / - en dehors de cette période : 2300 ft AMSL', 'A-B');
        assert.equal(tr(altitudesItineraire(foret, Date.UTC(2026, 5, 1)))['0:0'], '3000 ft MIN');
        assert.equal(tr(altitudesItineraire(foret, Date.UTC(2026, 11, 1)))['0:0'], '2300 ft MIN');
        assert.equal(altitudesItineraire(iti('1600 ft AMSL · 1900 ft AMSL', 'N1-NE-M')).troncons.size, 0);
        assert.equal(altitudesItineraire(iti('Selon information · NANTES INFO', 'E1-E2')).troncons.size, 0);
    });
});

test('Légende SCAN OACI 2026 : réserves naturelles du SIA dessinées par leur contour INPN quand il est rattaché', async () => {
    const { fusionnerReserves, anneauxPrn } = await import('../js/survol-reglemente.js');
    const { normaliser } = await import('../scripts/fetch-reserves-naturelles.mjs');
    assert.equal(normaliser("Marais De Müllembourg"), normaliser('MARAIS DU MULLEMBOURG'));
    const anneau = [[49, 0], [49.1, 0], [49.1, 0.1], [49, 0]];
    const prn = fusionnerReserves([{ n: 'PRN 020', p: [49.05, 0.05] }, { n: 'PRN 999', p: [45, 1] }], { items: [{ n: 'PRN 020', nom: 'Estuaire', anneaux: [anneau] }] });
    assert.deepEqual(anneauxPrn(prn[0]), [anneau]);
    assert.equal(anneauxPrn(prn[1]), null, 'sans contour : point SIA conservé');
    const d = lire('reserves-naturelles.json');
    assert.ok(d.items.length >= 70 && d.items.every((i) => /^PRN /.test(i.n) && i.anneaux.length));
    assert.ok(lire('survol-reglemente.json').prn.every((p) => typeof p.nu === 'string'));
    const survols = lire('survol-reglemente.json');
    assert.equal(d.airac, survols.airac, 'réserves à régénérer avec l\'export SIA : node scripts/fetch-reserves-naturelles.mjs');
    const prnSia = new Map(survols.prn.map((p) => [p.n, p]));
    assert.ok(d.items.every((i) => prnSia.has(i.n) && !prnSia.get(i.n).c), 'chaque contour se rattache à un PRN SIA publié comme un point');
});
