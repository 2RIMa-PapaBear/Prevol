import { test } from 'node:test';
import assert from 'node:assert/strict';
import { legFractions } from '../js/route-zones.js';
import { zoneAEviter, planZoneAltitudes, appliquerMorceaux, MARGE_PLANCHER_FT } from '../js/zone-altitudes.js';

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
