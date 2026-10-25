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
