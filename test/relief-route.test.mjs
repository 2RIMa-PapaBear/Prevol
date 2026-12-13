import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { accelererHorloge } from './aide-horloge.mjs';

accelererHorloge();

const { fetchRouteElevation, nbEchantillonsRelief } = await import('../js/route-elevation.js');

const FT = 3.28084;

function chunk(nom, donnees) {
    const t = Buffer.alloc(4); t.writeUInt32BE(donnees.length);
    const corps = Buffer.concat([Buffer.from(nom, 'ascii'), donnees]);
    const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(corps) >>> 0);
    return Buffer.concat([t, corps, c]);
}
function tuileUniforme(altM) {
    const v = altM + 32768;
    const r = Math.floor(v / 256), g = Math.floor(v % 256);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(256, 0); ihdr.writeUInt32BE(256, 4); ihdr[8] = 8; ihdr[9] = 2;
    const ligne = Buffer.alloc(1 + 256 * 3);
    for (let x = 0; x < 256; x++) { ligne[1 + x * 3] = r; ligne[2 + x * 3] = g; }
    const brut = Buffer.concat(Array.from({ length: 256 }, () => ligne));
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(brut)), chunk('IEND', Buffer.alloc(0))]);
}

let tuile = null;
let openMeteo = null;
const appels = { tuiles: 0, om: [] };
let fetchAvant;

before(() => {
    fetchAvant = globalThis.fetch;
    globalThis.fetch = async (u) => {
        const url = String(u);
        if (url.includes('elevation-tiles-prod')) {
            appels.tuiles++;
            return tuile ? new Response(tuile) : new Response('', { status: 404 });
        }
        if (url.startsWith('https://api.open-meteo.com/v1/elevation')) {
            const p = new URL(url).searchParams;
            const lats = p.get('latitude').split(',').map(Number);
            const lons = p.get('longitude').split(',').map(Number);
            appels.om.push(lats.length);
            return openMeteo(lats, lons);
        }
        return new Response('', { status: 404 });
    };
});
after(() => { globalThis.fetch = fetchAvant; });
beforeEach(() => { tuile = null; openMeteo = null; appels.tuiles = 0; appels.om = []; });

const json = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
let decalage = 0;
const trajet = () => { decalage += 1; return [40 + decalage * 1.5, -20 + decalage * 3]; };

describe('Profil de relief de la route (fetchRouteElevation)', () => {
    test('Coordonnées absentes : pas de profil', async () => {
        assert.equal(await fetchRouteElevation(null, 1, 47, 2), null);
        assert.equal(await fetchRouteElevation(47, 1, null, 2), null);
    });

    test('Tuiles Terrarium lues en priorité : altitudes converties en pieds, Open-Meteo jamais appelé', async () => {
        tuile = tuileUniforme(500);
        openMeteo = () => { throw new Error('ne doit pas être appelé'); };
        const [la, lo] = trajet();
        const p = await fetchRouteElevation(la, lo, la + 0.3, lo + 0.3);
        assert.ok(p, 'profil obtenu');
        assert.ok(appels.tuiles > 0);
        assert.deepEqual(appels.om, []);
        assert.ok(p.points.every(x => x.elevFt === Math.round(500 * FT)));
        assert.equal(p.maxFt, 1640);
    });

    test('FRA.5005 c) 5) : un point par NM environ, du départ (frac 0) à l\'arrivée (frac 1)', async () => {
        tuile = tuileUniforme(100);
        const [la, lo] = trajet();
        const p = await fetchRouteElevation(la, lo, la + 1, lo);
        assert.equal(p.points.length, nbEchantillonsRelief(60));
        assert.equal(p.points[0].frac, 0);
        assert.equal(p.points.at(-1).frac, 1);
        assert.ok(Math.abs(p.points[0].lat - la) < 1e-3 && Math.abs(p.points.at(-1).lat - (la + 1)) < 1e-3);
    });

    test('Tuiles indisponibles : repli Open-Meteo, sommet, creux et moyenne exacts', async () => {
        const [la, lo] = trajet();
        openMeteo = (lats) => json({ elevation: lats.map((_, i) => (i === 7 ? 1200 : 100)) });
        const p = await fetchRouteElevation(la, lo, la + 0.2, lo + 0.2, 20);
        assert.equal(p.points.length, 20);
        assert.deepEqual(appels.om, [20]);
        assert.equal(p.maxFt, Math.round(1200 * FT), 'le sommet isolé n\'est pas lissé');
        assert.equal(p.minFt, Math.round(100 * FT));
        assert.equal(p.avgFt, Math.round((19 * Math.round(100 * FT) + Math.round(1200 * FT)) / 20));
    });

    test('Open-Meteo par paquets de 100 points, profil remis dans l\'ordre', async () => {
        const [la, lo] = trajet();
        openMeteo = (lats) => json({ elevation: lats.map(l => Math.round((l - la) * 10000)) });
        const p = await fetchRouteElevation(la, lo, la + 2.5, lo, 250);
        assert.deepEqual(appels.om, [100, 100, 50]);
        assert.equal(p.points.length, 250);
        for (let i = 1; i < p.points.length; i++) assert.ok(p.points[i].elevFt >= p.points[i - 1].elevFt, `ordre au point ${i}`);
    });

    test('Altitude des terrains publiée imposée aux deux extrémités', async () => {
        tuile = tuileUniforme(300);
        const [la, lo] = trajet();
        const p = await fetchRouteElevation(la, lo, la + 0.3, lo, null, [154.4, 2017]);
        assert.equal(p.points[0].elevFt, 154);
        assert.equal(p.points.at(-1).elevFt, 2017);
        assert.equal(p.maxFt, 2017);
    });

    test('Relief indisponible (Open-Meteo en panne) : pas de profil, jamais un relief plat inventé', async () => {
        const [la, lo] = trajet();
        openMeteo = () => new Response('', { status: 503 });
        assert.equal(await fetchRouteElevation(la, lo, la + 0.2, lo + 0.2, 20), null);
    });

    test('Réponse incomplète (moins de points que demandés) : pas de profil', async () => {
        const [la, lo] = trajet();
        openMeteo = (lats) => json({ elevation: lats.slice(1).map(() => 100) });
        assert.equal(await fetchRouteElevation(la, lo, la + 0.2, lo + 0.2, 20), null);
    });

    test('Une panne n\'est pas mise en cache : le profil revient quand le réseau revient', async () => {
        const [la, lo] = trajet();
        openMeteo = () => new Response('', { status: 503 });
        assert.equal(await fetchRouteElevation(la, lo, la + 0.2, lo + 0.2, 20), null);
        openMeteo = (lats) => json({ elevation: lats.map(() => 250) });
        const p = await fetchRouteElevation(la, lo, la + 0.2, lo + 0.2, 20);
        assert.equal(p?.maxFt, Math.round(250 * FT));
    });

    test('Profil réussi gardé en cache : pas de seconde requête pour la même branche', async () => {
        const [la, lo] = trajet();
        openMeteo = (lats) => json({ elevation: lats.map(() => 250) });
        const a = await fetchRouteElevation(la, lo, la + 0.2, lo + 0.2, 20);
        const b = await fetchRouteElevation(la, lo, la + 0.2, lo + 0.2, 20);
        assert.equal(appels.om.length, 1);
        assert.equal(b, a);
    });
});
