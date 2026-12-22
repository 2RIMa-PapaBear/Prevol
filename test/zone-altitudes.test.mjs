import { test } from 'node:test';
import assert from 'node:assert/strict';
import { legFractions } from '../js/route-zones.js';
import { zoneAEviter, planZoneAltitudes, appliquerMorceaux, MARGE_PLANCHER_FT } from '../js/zone-altitudes.js';
import { analyseNuit, solAdaptation } from '../js/marge-nuit.js';
import { _adaptation, _adaptationHtml } from '../js/map-route-panel.js';

const seg = (zone, fa, fb, lo, up, cls = null) => ({ zone, fa, fb, lo, up, cls });
// Relief plat au niveau de la mer : ces tests portent sur la découpe, pas sur le relief.
const SOL0 = () => 0;

test('zoneAEviter : seulement les zones R, P et D à plancher au-dessus du sol', () => {
    assert.equal(zoneAEviter(seg('TMA PARIS 2', 0, 0.1, 1500, 2500, 'A')), false, 'espace contrôlé : altitude inchangée');
    assert.equal(zoneAEviter(seg('TMA EVREUX 1', 0, 0.1, 1500, 6500, 'D')), false);
    assert.equal(zoneAEviter(seg('R 205 /2', 0, 0.1, 1500, 2500)), true);
    assert.equal(zoneAEviter(seg('P 23', 0, 0.1, 1000, 2500)), true);
    assert.equal(zoneAEviter(seg('D 227 C', 0, 0.1, 500, 2500)), true);
    assert.equal(zoneAEviter(seg('R 324', 0, 0.1, 0, 2500)), false, 'part du sol');
    assert.equal(zoneAEviter(seg('TMA PARIS 1', 0, 0.1, 3500, 11500, 'E')), false, 'classe E : pas de clairance VFR');
    assert.equal(zoneAEviter(seg('SIV PARIS SUD', 0, 0.1, 0, 19500)), false);
    assert.equal(zoneAEviter(seg('CTR DEAUVILLE', 0, 0.1, 0, 2500, 'D')), false, 'part du sol : pas de passage dessous');
});

test('planZoneAltitudes : portion abaissée sous le plancher, coupure en deux points', () => {
    const legs = legFractions([{ nm: 100, altFt: 2500 }]);
    const r = planZoneAltitudes({ solAt: SOL0, legs, totalNm: 100, segs: [seg('R 1 TEST', 0.4, 0.6, 1500, 6500)] });
    const m = r.branches[0].morceaux;
    assert.equal(m.length, 3);
    assert.equal(m[0].altFt, 2500);
    assert.equal(m[1].altFt, 1500 - MARGE_PLANCHER_FT);
    assert.deepEqual(m[1].zones, ['R 1 TEST']);
    assert.ok(m[1].fa < 0.4 && m[1].fa > 0.38, 'descente anticipée de 1 NM');
    assert.equal(m[2].altFt, 2500);
    assert.deepEqual(r.conflits, []);
});

test('planZoneAltitudes : zone au départ, pas de point près du terrain', () => {
    const legs = legFractions([{ nm: 30, altFt: 2500 }]);
    const r = planZoneAltitudes({ solAt: SOL0, legs, totalNm: 30, segs: [seg('R 205 /2', 0, 0.2, 1500, 2500)] });
    const m = r.branches[0].morceaux;
    assert.equal(m.length, 2);
    assert.equal(m[0].fa, 0);
    assert.equal(m[0].altFt, 1300);
});

test('planZoneAltitudes : TMA traversée → altitude inchangée', () => {
    const legs = legFractions([{ nm: 50, altFt: 2500 }]);
    const r = planZoneAltitudes({ solAt: SOL0, legs, totalNm: 50, segs: [seg('TMA PARIS 2', 0.2, 0.6, 1500, 2500, 'A')] });
    assert.equal(r.branches[0].morceaux.length, 1);
});

test('planZoneAltitudes : zone survolée ou plancher bien au-dessus → rien ne change', () => {
    const legs = legFractions([{ nm: 50, altFt: 2500 }]);
    const r = planZoneAltitudes({ solAt: SOL0, legs, totalNm: 50, segs: [seg('D 12', 0.2, 0.4, 0, 900), seg('R 9', 0.3, 0.5, 8500, 11500)] });
    assert.equal(r.branches[0].morceaux.length, 1);
    assert.equal(r.branches[0].morceaux[0].altFt, 2500);
});

test('planZoneAltitudes : relief trop haut sous la zone → conflit, altitude inchangée', () => {
    const legs = legFractions([{ nm: 50, altFt: 3500 }]);
    const r = planZoneAltitudes({ legs, totalNm: 50, segs: [seg('D 5', 0.4, 0.6, 1500, 6500)], solAt: () => 1200, hauteurMiniFt: 500 });
    assert.equal(r.branches[0].morceaux.length, 1);
    assert.equal(r.conflits.length, 1);
    assert.equal(r.conflits[0].plafondFt, 1300);
    assert.equal(r.conflits[0].solMiniFt, 1700);
});

test('planZoneAltitudes : paliers successifs, chacun sous sa propre zone', () => {
    const legs = legFractions([{ nm: 100, altFt: 3000 }]);
    const r = planZoneAltitudes({ solAt: SOL0, legs, totalNm: 100, segs: [seg('R 10', 0.30, 0.40, 2500, 6500), seg('R 11', 0.41, 0.50, 2000, 6500)] });
    assert.deepEqual(r.branches[0].morceaux.map(m => m.altFt), [3000, 2300, 1800, 3000]);
    assert.deepEqual(r.branches[0].morceaux[2].zones, ['R 11'], 'zone qui fixe le palier');
});

test('planZoneAltitudes : remontée trop courte entre deux zones → palier bas continu', () => {
    const legs = legFractions([{ nm: 100, altFt: 3000 }]);
    const r = planZoneAltitudes({ solAt: SOL0, legs, totalNm: 100, segs: [seg('R 10', 0.30, 0.40, 2000, 6500), seg('R 11', 0.42, 0.50, 2000, 6500)] });
    assert.deepEqual(r.branches[0].morceaux.map(m => m.altFt), [3000, 1800, 3000]);
});

test('appliquerMorceaux : points insérés à leur place, une altitude par tronçon', () => {
    const legs = legFractions([{ nm: 100, altFt: 2500 }, { nm: 100, altFt: 2500 }]);
    const branches = [
        { morceaux: [{ fa: 0, fb: 0.25, altFt: 2500 }, { fa: 0.25, fb: 0.5, altFt: 1300 }] },
        { morceaux: [{ fa: 0.5, fb: 1, altFt: 2500 }] },
    ];
    const coords = [{ lat: 48, lon: 0 }, { lat: 48, lon: 2 }, { lat: 48, lon: 4 }];
    const r = appliquerMorceaux(['AAAA', 'BBBB', 'CCCC'], coords, legs, branches, (alt, d) => `${d ? 'DESC' : 'MONT'} ${alt}`);
    assert.equal(r.route.length, 4);
    assert.equal(r.route[0], 'AAAA');
    assert.equal(r.route[1].nom, 'DESC 1300');
    assert.equal(r.route[1].lon, 1);
    assert.equal(r.route[2], 'BBBB');
    assert.deepEqual(r.alts, [2500, 1300, 2500]);
});

test('planZoneAltitudes : sous une zone, on tombe dans une autre plus basse → descente jusqu’à une altitude libre', () => {
    const legs = legFractions([{ nm: 100, altFt: 2500 }]);
    // Survolée à 2 500 ft (plafond 2 000), traversée une fois descendu à 1 800 ft sous la R 205.
    const r = planZoneAltitudes({ solAt: SOL0, legs, totalNm: 100, segs: [seg('R 205 /3', 0.3, 0.6, 2000, 2500), seg('R 35 B', 0.4, 0.5, 1500, 2000)] });
    const m = r.branches[0].morceaux;
    assert.deepEqual(m.map(x => x.altFt), [2500, 1800, 1300, 1800, 2500]);
    assert.deepEqual(m[2].zones, ['R 35 B']);
});

test('Audit 06/12, P2-16 : relief inconnu → aucune descente proposée, conflit « relief inconnu »', () => {
    const legs = legFractions([{ nm: 100, altFt: 2500 }]);
    for (const solAt of [null, () => null]) {
        const r = planZoneAltitudes({ legs, totalNm: 100, segs: [seg('R 1 TEST', 0.4, 0.6, 1500, 6500)], solAt });
        assert.deepEqual(r.branches[0].morceaux.map(m => m.altFt), [2500], 'croisière gardée');
        assert.equal(r.conflits.length, 1);
        assert.equal(r.conflits[0].reliefInconnu, true);
        assert.equal(r.conflits[0].solMiniFt, null);
    }
});

const P = (x, y) => ({ lat: 47 + y / 60, lon: x / (60 * Math.cos(47 * Math.PI / 180)) });
const ROUTE = Array.from({ length: 41 }, (_, x) => ({ ...P(x, 0), frac: x / 40, elevFt: 0 }));
const planDeNuit = (plancherFt, { trueFt = 6000, ...absents } = {}) => ({
    from: { icao: 'DEP', ...P(0, 0) }, to: { icao: 'ARR', ...P(40, 0) }, distanceNm: 40, cruiseAltFt: 6000, clearanceLegalFt: 1500,
    elevationProfile: { points: ROUTE }, routeAirspaces: [{ segs: [seg('R 1 TEST', 0.4, 0.6, plancherFt, 9000)] }],
    ...analyseNuit({
        profil: { points: ROUTE }, bande: [...ROUTE, { ...P(20, 3), elevFt: 2500 }], obstacles: [], obstaclesAxe: [], abords: [P(0, 0), P(40, 0)], etranger: false,
        branches: [{ f0: 0, f1: 1, altFt: 6000, trueFt, vraieA: ft => ft + trueFt - 6000, gsKt: 100, nm: 40, poseEnd: true, dep: 'DEP', arr: 'ARR' }],
        ...absents,
    }),
});
const propose = (plan) => {
    const { branches, conflits } = _adaptation(plan);
    return [branches[0].morceaux.map(m => m.altFt), conflits.map(c => [c.plafondFt, c.solMiniFt, !!c.reliefInconnu])];
};
test('FRA.5005 c) 5) : adaptation de nuit, jamais sous l’exigence d’un sommet à 3 NM de la route', () => {
    const solAt = solAdaptation(planDeNuit(3000), 40);
    assert.deepEqual([0.1, 0.5].map(solAt), [1500, 4000]);
    assert.deepEqual(propose(planDeNuit(3000)), [[6000], [[2800, 4000, false]]]);
    assert.deepEqual(propose(planDeNuit(4100)), [[6000], [[3900, 4000, false]]]);
    assert.deepEqual(propose(planDeNuit(4200)), [[6000, 4000, 6000], []]);
});
test('FRA.5005 c) 5) : adaptation de nuit, altitude indiquée relevée de la correction QNH et température', () => {
    assert.deepEqual(propose(planDeNuit(4400, { trueFt: 5700 })), [[6000], [[4200, 4300, false]]]);
    assert.deepEqual(propose(planDeNuit(4500, { trueFt: 5700 })), [[6000, 4300, 6000], []]);
});
test('FRA.5005 c) 5) : adaptation de nuit, obstacle de la route à moins de 1 NM du palier, rangé au point du profil suivant', () => {
    for (const [terrainNm, zoneNm] of [[0, 3], [0.45, 4]]) {
        const plan = planDeNuit(2200, { obstaclesAxe: [{ frac: (zoneNm + 2.6) / 40, topFt: 1500 }], abords: [P(terrainNm, 0), P(40, 0)] });
        const segs = [seg('R 1 TEST', zoneNm / 40, (zoneNm + 1.2) / 40, 2200, 9000)];
        assert.deepEqual(propose({ ...plan, routeAirspaces: [{ segs }] }), [[6000], [[2000, 3000, false]]]);
    }
});
test('FRA.5005 c) 5) : adaptation de nuit, relief ou obstacles non lus = aucune descente proposée', () => {
    for (const absent of [{ profil: null }, { bande: null }, { obstacles: null }, { obstaclesAxe: null }]) {
        const plan = planDeNuit(3000, absent);
        assert.equal(solAdaptation(plan, 40)(0.5), null);
        assert.deepEqual(propose(plan), [[6000], [[2800, null, true]]]);
    }
});
test('Descente non proposée : de nuit, le panneau nomme le relief et les obstacles ; de jour, texte inchangé', () => {
    const textes = (plan) => [true, false].map(isFr => _adaptationHtml(_adaptation(plan), isFr));
    const blocs = (...lignes) => lignes.map(l => `<div class="mrp-adapt"><div class="mrp-adapt-ko">${l}</div></div>`);
    for (const absent of [{ bande: null }, { obstacles: null }]) {
        assert.deepEqual(textes(planDeNuit(3000, absent)), blocs(
            'R 1 TEST : relief ou obstacles indisponibles, passage dessous non proposé · vérifiez le relief et les obstacles ou demandez une clairance',
            'R 1 TEST: terrain or obstacles unavailable, no descent below proposed · check the terrain and obstacles or request a clearance'));
    }
    assert.deepEqual(textes({ ...planDeNuit(3000), nuit: null, elevationProfile: { points: ROUTE, noTerrain: true } }), blocs(
        'R 1 TEST : relief indisponible, passage dessous non proposé · vérifiez le relief ou demandez une clairance',
        'R 1 TEST: terrain unavailable, no descent below proposed · check the terrain or request a clearance'));
});
test('SERA.5005 f) 2) : adaptation de jour inchangée, relief sous la route et hauteur minimale de 500 ft', () => {
    const jour = (elevFt) => ({ ...planDeNuit(3000), nuit: null, clearanceLegalFt: 500, elevationProfile: { points: ROUTE.map(p => ({ ...p, elevFt })) } });
    assert.equal(solAdaptation(jour(0), 40), null);
    assert.deepEqual(propose(jour(2300)), [[6000, 2800, 6000], []]);
    assert.deepEqual(propose(jour(2301)), [[6000], [[2800, 2900, false]]]);
});
