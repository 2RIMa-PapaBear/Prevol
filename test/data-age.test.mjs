import test from 'node:test';
import assert from 'node:assert/strict';
import { metarAgeMin, garderMetarRecent, ageLevel, nextAgeState, AGE_THRESHOLDS, thresholdsFor, fmtAge } from '../js/data-age.js';

const NOW = Date.UTC(2026, 8, 9, 12, 0, 0);

test('metarAgeMin : minutes écoulées, jamais négatif', () => {
    assert.equal(metarAgeMin(NOW - 5 * 60000, NOW), 5);
    assert.equal(metarAgeMin(NOW - 90 * 60000, NOW), 90);
    assert.equal(metarAgeMin(NOW + 3 * 60000, NOW), 0, 'horloge en avance → 0');
    assert.equal(metarAgeMin(NaN, NOW), null);
    assert.equal(metarAgeMin(null, NOW), null);
});

test('Audit 07/11, R-06 [R64] : ageLevel : seuils METAR (cycle horaire + SPECI)', () => {
    assert.equal(ageLevel(0), 'fresh');
    assert.equal(ageLevel(55), 'fresh');
    assert.equal(ageLevel(56), 'aging', 'au-delà d un cycle complet sans renouvellement');
    assert.equal(ageLevel(115), 'aging');
    assert.equal(ageLevel(116), 'old', 'près de deux cycles : périmé pour un briefing');
    assert.equal(ageLevel(24 * 60), 'old');
    assert.equal(ageLevel(null), null);
});

test('nextAgeState : échec réseau = on garde la dernière observation', () => {
    const loaded = nextAgeState(null, { obsTimeMs: NOW - 10 * 60000 });
    assert.equal(loaded.offline, false);
    const offline = nextAgeState(loaded, { offline: true });
    assert.deepEqual(offline, { obsTimeMs: NOW - 10 * 60000, offline: true, type: 'metar' },
        'l observation précédente est conservée, marquée offline');
    const recovered = nextAgeState(offline, { obsTimeMs: NOW - 60000 });
    assert.deepEqual(recovered, { obsTimeMs: NOW - 60000, offline: false, type: 'metar' },
        'retour du réseau : nouvelle observation, offline effacé');
});

test('nextAgeState : sans timestamp (TAF sans heure ?) → null propre', () => {
    assert.deepEqual(nextAgeState({ obsTimeMs: 123, offline: true, type: 'taf' }, {}), { obsTimeMs: null, offline: false, type: 'metar' });
});

test('seuils cohérents entre eux, pour chaque type', () => {
    for (const [type, th] of Object.entries(AGE_THRESHOLDS)) {
        assert.ok(th.freshMin < th.agingMin, type);
    }
    assert.ok(AGE_THRESHOLDS.taf.freshMin > AGE_THRESHOLDS.metar.agingMin,
        'le TAF vit plus longtemps que le METAR (cycle 6 h vs 1 h)');
    assert.deepEqual(thresholdsFor('inconnu'), AGE_THRESHOLDS.metar);
});

test('ageLevel : seuils TAF adaptés au cycle d emission (~6 h)', () => {
    assert.equal(ageLevel(300, 'taf'), 'fresh', '5 h = TAF parfaitement normal');
    assert.equal(ageLevel(389, 'taf'), 'fresh');
    assert.equal(ageLevel(390, 'taf'), 'aging', 'au-delà de 6 h 30 : cycle routine manqué');
    assert.equal(ageLevel(700, 'taf'), 'aging');
    assert.equal(ageLevel(720, 'taf'), 'old', '12 h sans émission : périmé');
});

test('ageLevel : METAR inchangé par défaut, TAF ≠ METAR à âge égal', () => {
    assert.equal(ageLevel(90), 'aging');
    assert.equal(ageLevel(90, 'metar'), 'aging');
    assert.equal(ageLevel(90, 'taf'), 'fresh', 'un TAF de 1 h 30 est frais');
    assert.equal(ageLevel(400, 'inconnu'), 'old', 'type inconnu → seuils metar');
});

test('fmtAge : minutes puis heures', () => {
    assert.equal(fmtAge(45), '45 min');
    assert.equal(fmtAge(60), '1 h');
    assert.equal(fmtAge(95), '1 h 35');
    assert.equal(fmtAge(390), '6 h 30');
    assert.equal(fmtAge(NaN), '—');
});

test('nextAgeState : le type est porté et survit à une panne réseau', () => {
    const taf = nextAgeState(null, { obsTimeMs: 1000, type: 'taf' });
    assert.equal(taf.type, 'taf');
    const offline = nextAgeState(taf, { offline: true });
    assert.equal(offline.type, 'taf', 'panne : on reste sur le libellé TAF');
    const metar = nextAgeState(offline, { obsTimeMs: 2000, type: 'metar' });
    assert.equal(metar.type, 'metar');
});

test('SERA.2010 b) : ancienneté du dossier NOTAM jugée en durée, pas au jour calendaire', async () => {
    const { bandeauAgeNotam } = await import('../js/data-age.js');
    const now = Date.UTC(2026, 10, 27, 17, 0, 0);
    const il = (min) => now - min * 60000;
    assert.equal(bandeauAgeNotam(0, now, 'fr'), null, 'aucun dossier chargé : pas de bandeau');
    assert.equal(bandeauAgeNotam(il(30), now, 'fr'), null, '30 min : à jour, comme la tuile du dossier de vol');
    const aging = bandeauAgeNotam(il(70), now, 'fr');
    assert.equal(aging.level, 'aging');
    assert.equal(aging.text, 'dossier NOTAM chargé il y a 1 h 10 : pensez à l’actualiser');
    const old = bandeauAgeNotam(il(11 * 60), now, 'fr');
    assert.equal(old.level, 'old', 'chargé à 7 h, regardé à 18 h le même jour : périmé');
    assert.equal(old.text, 'dossier NOTAM chargé il y a 11 h : actualisez-le avant de partir');
    assert.match(bandeauAgeNotam(il(5 * 60), now, 'en').text, /^NOTAM briefing loaded 5 h ago: refresh it before you leave$/);
    // Dossier de la veille à 23 h 50 (heure de Paris) regardé à 0 h 05 : 15 min, aucun bandeau, quel que soit le fuseau.
    const veille = new Date(2026, 10, 26, 23, 50).getTime();
    assert.equal(bandeauAgeNotam(veille, veille + 15 * 60000, 'fr'), null);
});

test('garderMetarRecent : un METAR plus ancien du même terrain ne remplace jamais le plus récent', () => {
    const now = Date.UTC(2026, 11, 22, 9, 6);
    const m0830 = 'METAR LFRV 220830Z AUTO 31006KT 9999', m0800 = 'METAR LFRV 220800Z AUTO 31006KT 9999';
    const a = garderMetarRecent({}, 'LFRV', m0830, now);
    assert.equal(a.texte, m0830);
    const b = garderMetarRecent(a.memoire, 'LFRV', m0800, now);
    assert.equal(b.texte, m0830);
    assert.equal(b.memoire.LFRV, m0830);
    const cor = 'METAR COR LFRV 220830Z AUTO 32010KT 9999';
    assert.equal(garderMetarRecent(a.memoire, 'LFRV', cor, now).texte, cor, 'même heure : le message corrigé passe');
    assert.equal(garderMetarRecent(a.memoire, 'LFRN', m0800.replace('LFRV', 'LFRN'), now).memoire.LFRV, m0830);
    assert.equal(garderMetarRecent(a.memoire, 'LFRV', 'METAR LFRV 220900Z 32005KT', now).texte, 'METAR LFRV 220900Z 32005KT');
    assert.equal(garderMetarRecent(a.memoire, 'LFRV', 'illisible', now).texte, 'illisible');
    assert.deepEqual(Object.keys(garderMetarRecent(a.memoire, 'LFRN', 'METAR LFRN 221500Z 32005KT', Date.UTC(2026, 11, 22, 15, 5)).memoire), ['LFRN'], 'oublié au bout de 3 h');
});
