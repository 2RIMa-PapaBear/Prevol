import test from 'node:test';
import { equal } from 'node:assert/strict';
const { ttlRelais } = await import('../worker/index.js');

const metar = new URL('https://aviationweather.gov/api/data/metar?ids=LFRN&format=raw');
const stations = new URL('https://aviationweather.gov/api/data/stationinfo?ids=LFRN&format=json');

test('ttlRelais : METAR/TAF plafonnés à 300 s (pas d\'empoisonnement 24 h du cache partagé)', () => {
    equal(ttlRelais(metar, '86400'), 300);
    equal(ttlRelais(metar, '300'), 300);
    equal(ttlRelais(metar, '240'), 240);
    equal(ttlRelais(new URL('https://aviationweather.gov/api/data/taf?ids=LFRN'), '3600'), 300);
});

test('ttlRelais : stationinfo jusqu\'à 3600 s, jamais au-delà', () => {
    equal(ttlRelais(stations, '3600'), 3600);
    equal(ttlRelais(stations, '86400'), 3600);
});

test('ttlRelais : défaut 180 s, plancher 30 s, valeurs invalides', () => {
    equal(ttlRelais(metar, null), 180);
    equal(ttlRelais(metar, 'abc'), 180);
    equal(ttlRelais(metar, '1'), 30);
    equal(ttlRelais(metar, '-5'), 30);
});

test('validerParamsNotam : route bornée, legs filtrés et plafonnés (S3, audit 25/10)', async () => {
    const { validerParamsNotam } = await import('../worker/index.js');
    const { deepEqual, ok } = await import('node:assert/strict');
    equal(validerParamsNotam({ route: [] }).erreur, 'route vide');
    equal(validerParamsNotam(null).erreur, 'route vide');
    ok(/trop longue/.test(validerParamsNotam({ route: Array(26).fill('LFRN') }).erreur));
    const legs = Array.from({ length: 500 }, () => ['LFRN', 'LFRS']);
    const p = validerParamsNotam({ route: ['lfrn', 'ZZZZ', 'LFRS'], legs: [...legs, ['<x>', 'LFRS'], 'junk'] });
    deepEqual(p.route, ['LFRN', 'LFRS']);
    equal(p.legs.length, 24, 'au plus 24 appels SOFIA par tronçon');
});

test('validerParamsNotam : bornes numériques, date et zone', async () => {
    const { validerParamsNotam } = await import('../worker/index.js');
    const p = validerParamsNotam({ route: ['LFRN'], durationMin: 1e9, flLower: -5, flUpper: 'x', widthNm: 0, radiusAdNm: 500, validFrom: '2026-10-25T12:00:00Z' });
    equal(p.durationMin, 4320);
    equal(p.flLower, 0);
    equal(p.flUpper, 999);
    equal(p.widthNm, 1);
    equal(p.radiusAdNm, 100);
    equal(p.validFrom, '2026-10-25T12:00:00Z');
    equal(validerParamsNotam({ route: ['LFRN'], validFrom: '"; DROP' }).validFrom, null);
    const z = validerParamsNotam({ route: ['LFRN'], area: { lat: '4807N', long: '00140W', radiusNm: 20 } });
    equal(z.area.lat, '4807N');
    equal(z.area.radiusNm, 20);
    equal(validerParamsNotam({ route: ['LFRN'], area: { lat: '48&x=1', long: '00140W' } }).erreur, 'zone invalide');
});

test('hoteFinalAutorise : une redirection ne sort pas de la liste autorisée', async () => {
    const { hoteFinalAutorise } = await import('../worker/index.js');
    equal(hoteFinalAutorise('aviationweather.gov'), true);
    equal(hoteFinalAutorise('beta.aviationweather.gov'), true);
    equal(hoteFinalAutorise('www.sia.aviation-civile.gouv.fr'), true);
    equal(hoteFinalAutorise('evil.example'), false);
    equal(hoteFinalAutorise('aviationweather.gov.evil.example'), false);
    equal(hoteFinalAutorise(''), false);
});

test('dureeSofia : minutes converties en HHMM pour SOFIA (0001 à 9600)', async () => {
    const { dureeSofia } = await import('../worker/index.js');
    equal(dureeSofia(2160), '3600');
    equal(dureeSofia(180), '0300');
    equal(dureeSofia(1200), '2000');
    equal(dureeSofia(90), '0130');
    equal(dureeSofia(1), '0001');
    equal(dureeSofia(10000), '9600');
    equal(dureeSofia('x'), '0001');
});

test('relais openAIP aérodromes : recherche de 2 à 60 caractères, limite bornée de 1 à 20', async () => {
    const { paramsAeroportsOpenAip } = await import('../worker/index.js');
    const p = (q) => paramsAeroportsOpenAip(new URLSearchParams(q));
    equal(p('search=L'), null);
    equal(p('search=' + 'x'.repeat(61)), null);
    equal(JSON.stringify(p('search=%20LFRN%20&limit=1')), '{"search":"LFRN","limit":1}');
    equal(p('search=Rennes&limit=500').limit, 20);
    equal(p('search=Rennes').limit, 8);
});

test('metarPerime : une liste METAR de plus de 2 h ne reste pas en cache du relais', async () => {
    const { metarPerime } = await import('../worker/index.js');
    const json = new URL('https://aviationweather.gov/api/data/metar?ids=LFPB,LFST&format=json');
    const maintenant = Date.UTC(2026, 11, 21, 22, 36);
    const liste = (...h) => JSON.stringify(h.map(([hh, mm]) => ({ obsTime: Date.UTC(2026, 11, 21, hh, mm) / 1000 })));
    equal(metarPerime(json, liste([20, 30], [18, 0]), maintenant), true);
    equal(metarPerime(json, liste([22, 30], [18, 0]), maintenant), false);
    equal(metarPerime(json, '[]', maintenant), false);
    equal(metarPerime(json, 'PROXY_ERROR', maintenant), false);
    equal(metarPerime(new URL('https://aviationweather.gov/api/data/metar?ids=LFPB&format=raw'), liste([10, 0]), maintenant), false);
});
