import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { accelererHorloge } from './aide-horloge.mjs';

accelererHorloge();

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { evaluateLandingAtDestination, evaluateLandingFromRaw } = await import('../js/takeoff-performance.js');
const { enrichAirport, forgetAirport } = await import('../js/terrains.js');

const metars = new Map();
const stations = new Map();
const demandes = [];
let fetchAvant;

before(() => {
    fetchAvant = globalThis.fetch;
    globalThis.fetch = async (u) => {
        const cible = decodeURIComponent(String(u));
        const m = cible.match(/aviationweather\.gov\/api\/data\/metar\?ids=([A-Z0-9]{4})/);
        if (m) {
            demandes.push(m[1]);
            const raw = metars.get(m[1]);
            return raw ? new Response(raw) : new Response('', { status: 404 });
        }
        if (/aviationweather\.gov\/api\/data\/stationinfo/.test(cible)) {
            for (const [code, liste] of stations) {
                if (liste.box(cible)) return new Response(JSON.stringify(liste.stations), { headers: { 'content-type': 'application/json' } });
            }
            return new Response('[]', { headers: { 'content-type': 'application/json' } });
        }
        return new Response('', { status: 404 });
    };
});
after(() => {
    globalThis.fetch = fetchAvant;
    for (const c of ['XDAA', 'XDAB', 'XDAC', 'XDAD', 'XDAE', 'XDAF']) forgetAirport(c);
});

const deux = (n) => String(n).padStart(2, '0');
const heure = () => { const d = new Date(); return `${deux(d.getUTCDate())}${deux(d.getUTCHours())}${deux(d.getUTCMinutes())}Z`; };
function terrain(code, lat, lon) {
    enrichAirport(code, { lat, lon, elevation: 100, surface: 'ASP', runways: ['09 (090°)/27 (270°)'], runwayLengths: { '09': 3000, '27': 3000 } });
}

describe('Verdict d\'atterrissage à destination (evaluateLandingAtDestination)', () => {
    test('Code invalide : pas de verdict, aucune requête', async () => {
        const avant = demandes.length;
        assert.equal(await evaluateLandingAtDestination(''), null);
        assert.equal(await evaluateLandingAtDestination('LF'), null);
        assert.equal(await evaluateLandingAtDestination(null), null);
        assert.equal(demandes.length, avant);
    });

    test('R59 : METAR du terrain, même verdict que le calcul tiré du message', async () => {
        terrain('XDAA', 48, -3);
        const raw = `XDAA ${heure()} 27012KT 9999 FEW030 15/08 Q1013`;
        metars.set('XDAA', raw);
        const v = await evaluateLandingAtDestination('xdaa');
        assert.ok(v, 'verdict obtenu');
        assert.equal(v.metarRaw, raw);
        assert.equal(v.metarFrom, undefined);
        const attendu = evaluateLandingFromRaw('XDAA', { raw, qnh: 1013, oat: 15, elevationFt: 100 });
        assert.equal(v.level, attendu.level);
        assert.equal(v.fiftyMargined, attendu.fiftyMargined);
        assert.equal(v.distLabel, attendu.distLabel);
    });

    test('Terrain sans METAR : METAR de la station voisine, nommée avec sa distance', async () => {
        terrain('XDAB', 10, 10);
        stations.set('XDAB', {
            box: (u) => /bbox=8\.500,8\.500,11\.500,11\.500/.test(u),
            stations: [
                { icaoId: 'XDAC', lat: 10.5, lon: 10 },
                { icaoId: 'XDAB', lat: 10, lon: 10 },
            ],
        });
        metars.set('XDAC', `XDAC ${heure()} 27010KT 9999 SCT030 18/10 Q1010`);
        const v = await evaluateLandingAtDestination('XDAB');
        assert.ok(v, 'verdict obtenu');
        assert.equal(v.metarFrom, 'XDAC');
        assert.equal(v.metarDistNm, 30);
        assert.match(v.metarRaw, /^XDAC /);
    });

    test('Aucun METAR, ni au terrain ni autour : pas de verdict, jamais « OK »', async () => {
        terrain('XDAD', -30, 140);
        assert.equal(await evaluateLandingAtDestination('XDAD'), null);
    });

    test('R113 : METAR sans QNH ni température : pas de verdict', async () => {
        terrain('XDAE', 48, -2);
        metars.set('XDAE', `XDAE ${heure()} 27012KT 9999 FEW030 ////// Q////`);
        assert.equal(await evaluateLandingAtDestination('XDAE'), null);
    });

    test('METAR gardé 10 min, relu ensuite', async () => {
        terrain('XDAF', 48, -1);
        metars.set('XDAF', `XDAF ${heure()} 27012KT 9999 FEW030 15/08 Q1013`);
        const compte = () => demandes.filter(c => c === 'XDAF').length;
        await evaluateLandingAtDestination('XDAF');
        await evaluateLandingAtDestination('XDAF');
        assert.equal(compte(), 1, 'une seule requête dans les 10 min');
        const vraiNow = Date.now;
        try {
            const decale = vraiNow() + 11 * 60000;
            Date.now = () => decale;
            metars.set('XDAF', `XDAF ${heure()} 27012KT 9999 FEW030 15/08 Q0990`);
            const v = await evaluateLandingAtDestination('XDAF');
            assert.equal(compte(), 2, 'relu après 10 min');
            assert.match(v.metarRaw, /Q0990/);
        } finally {
            Date.now = vraiNow;
        }
    });
});
