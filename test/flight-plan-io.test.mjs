import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
const _lsStore = new Map();
globalThis.localStorage = {
    getItem: (k) => (_lsStore.has(k) ? _lsStore.get(k) : null),
    setItem: (k, v) => _lsStore.set(k, String(v)),
    removeItem: (k) => _lsStore.delete(k),
};
import { parseGpx, parseKml, buildGpx, buildKml, parsePlanJson, importPlanFile } from '../js/flight-plan-io.js';
import { I18N } from '../js/core.js';

describe('parseGpx', () => {
    test('extrait une route rte > rtept (nom + coordonnées)', () => {
        const gpx = `<?xml version="1.0"?>
<gpx xmlns="http://www.topografix.com/GPX/1/1">
  <rte><name>A-B</name>
    <rtept lat="45.5" lon="-73.6"><name>CYUL</name></rtept>
    <rtept lat="45.7" lon="-74.0"><name>CYMX</name></rtept>
  </rte>
</gpx>`;
        const pts = parseGpx(gpx);
        assert.equal(pts.length, 2);
        assert.deepEqual(pts[0], { lat: 45.5, lon: -73.6, name: 'CYUL' });
        assert.deepEqual(pts[1], { lat: 45.7, lon: -74.0, name: 'CYMX' });
    });

    test('fallback sur les wpt isolés (sans rte)', () => {
        const gpx = `<gpx><wpt lat="1.5" lon="2.5"><name>REP1</name></wpt><wpt lat="3.5" lon="4.5"><name>REP2</name></wpt></gpx>`;
        const pts = parseGpx(gpx);
        assert.equal(pts.length, 2);
        assert.equal(pts[0].name, 'REP1');
        assert.equal(pts[1].lat, 3.5);
    });

    test('rtept sans name → nom vide', () => {
        const pts = parseGpx(`<gpx><rte><rtept lat="10" lon="20"></rtept></rte></gpx>`);
        assert.equal(pts.length, 1);
        assert.equal(pts[0].name, '');
    });
});

describe('parseKml', () => {
    test('extrait les Placemark Point (lon,lat inversées en lat,lon)', () => {
        const kml = `<kml><Document>
  <Placemark><name>CYUL</name><Point><coordinates>-73.6,45.5,0</coordinates></Point></Placemark>
  <Placemark><name>CYMX</name><Point><coordinates>-74.0,45.7,0</coordinates></Point></Placemark>
</Document></kml>`;
        const pts = parseKml(kml);
        assert.equal(pts.length, 2);
        assert.deepEqual(pts[0], { lat: 45.5, lon: -73.6, name: 'CYUL' });
    });

    test('ignore la LineString (route) et ne garde que les Points', () => {
        const kml = `<kml><Document>
  <Placemark><name>A</name><Point><coordinates>1,2,0</coordinates></Point></Placemark>
  <Placemark><name>Route</name><LineString><coordinates>1,2,0 3,4,0</coordinates></LineString></Placemark>
  <Placemark><name>B</name><Point><coordinates>3,4,0</coordinates></Point></Placemark>
</Document></kml>`;
        const pts = parseKml(kml);
        assert.equal(pts.length, 2);
        assert.equal(pts[0].name, 'A');
    });
});

describe('buildGpx / buildKml (round-trip)', () => {
    const plan = {
        dep: 'AAAA', dest: 'BBBB',
        wps: ['CCCC', { name: 'Repère test', lat: 12.34, lon: -5.67 }],
    };
    const planRep = {
        dep: 'AAAA', dest: 'BBBB',
        wps: [{ name: 'R1', lat: 1.5, lon: 2.5 }, { name: 'R2', lat: 3.5, lon: 4.5 }],
    };

    test('GPX construit se relit : mêmes points, même ordre', () => {
        const gpx = buildGpx({ ...planRep, wps: planRep.wps });
        const pts = parseGpx(gpx);
        assert.equal(pts.length, 2);
        assert.equal(pts[0].name, 'R1');
        assert.equal(pts[1].lat, 3.5);
    });

    test('KML construit se relit : mêmes points, mêmes noms', () => {
        const kml = buildKml(planRep);
        const pts = parseKml(kml);
        assert.equal(pts.length, 2);
        assert.equal(pts[0].name, 'R1');
        assert.equal(pts[0].lon, 2.5);
    });

    test('GPX échappe les noms (& < >)', () => {
        const gpx = buildGpx({ dep: 'AAAA', dest: 'BBBB', wps: [{ name: 'A&B<C>', lat: 0, lon: 0 }] });
        assert.ok(gpx.includes('A&amp;B&lt;C&gt;'));
        const pts = parseGpx(gpx);
        assert.equal(pts[0].name, 'A&B<C>');
    });
    test('GPX/KML plan portent l altitude de croisière', () => {
        const gpx = buildGpx({ ...planRep, cruiseAltFt: 3500 });
        assert.ok(gpx.includes('<ele>1067</ele>'), 'ele = 3500 ft en mètres');
        assert.equal(parseGpx(gpx).length, 2, 'le parseur ignore ele sans broncher');
        const kml = buildKml({ ...planRep, cruiseAltFt: 3500 });
        assert.ok(kml.includes('<altitudeMode>absolute</altitudeMode><coordinates>2.500000,1.500000,1067</coordinates>'), 'Point KML à 1067 m');
        assert.equal(parseKml(kml).length, 2, 'round-trip KML intact');
        assert.ok(!buildGpx(planRep).includes('<ele>'));
        assert.ok(buildKml(planRep).includes('<coordinates>2.500000,1.500000,0</coordinates>'));
    });
    test('GPX/KML portent le type + immatriculation de l avion actif', async () => {
        const fleetMod = await import('../js/aircraft-fleet.js');
        const ac = fleetMod.addAircraft({ name: 'QA Machine', registration: 'F-QA01', type: 'WT9-LSA', groundRoll: 150, fiftyFt: 400, safetyMargin: 10 });
        fleetMod.setActiveAircraft(ac.id);
        const gpx = buildGpx(planRep);
        assert.ok(gpx.includes('<desc>WT9-LSA · F-QA01</desc>'), 'desc GPX');
        assert.ok(gpx.includes('<metadata><name>WT9-LSA · F-QA01</name></metadata>'), 'metadata GPX');
        const kml = buildKml(planRep);
        assert.ok(kml.includes('<description>WT9-LSA · F-QA01</description>'), 'description KML');
        assert.equal(parseGpx(gpx).length, 2);
        assert.equal(parseKml(kml).length, 2);
        fleetMod.updateAircraft(ac.id, { type: '', registration: '' });
        const gpx2 = buildGpx(planRep);
        assert.ok(!gpx2.includes('<desc>'), 'pas de desc sans type/immat');
        assert.equal(parseGpx(gpx2).length, 2);
    });
});

describe('parsePlanJson', () => {
    test('accepte un plan natif valide', () => {
        const p = parsePlanJson(JSON.stringify({
            app: 'metar-taf-visualiseur', dep: 'CYMX', dest: 'CNU8',
            wps: ['CYQB', { name: 'Repère', lat: 45, lon: -74 }],
        }));
        assert.equal(p.dep, 'CYMX');
        assert.equal(p.dest, 'CNU8');
        assert.equal(p.wps.length, 2);
    });

    test('rejette un JSON étranger', () => {
        assert.equal(parsePlanJson('{"foo":1}'), null);
    });
});

describe('parseGpx — rtept sans nom / attributs inversés (N6+N7, audit 27/09)', () => {
    test('rtept SANS <name> : le point suivant n est plus avalé', () => {
        const gpx = `<gpx><rte>
            <rtept lat="47.0" lon="-2.5"></rtept>
            <rtept lat="47.1" lon="-2.6"><name>AVENUE</name></rtept>
        </rte></gpx>`;
        const pts = parseGpx(gpx);
        assert.equal(pts.length, 2, 'DEUX points (l ancien code n en rendait qu un)');
        assert.equal(pts[0].name, '');
        assert.equal(pts[1].name, 'AVENUE');
        assert.equal(pts[1].lat, 47.1);
        assert.equal(pts[1].lon, -2.6);
    });

    test('attributs lon AVANT lat (fichiers tiers) reconnus', () => {
        const pts = parseGpx('<gpx><wpt lon="-2.5" lat="47.0"><name>BIDON</name></wpt></gpx>');
        assert.equal(pts.length, 1);
        assert.equal(pts[0].lat, 47.0);
        assert.equal(pts[0].lon, -2.5);
        assert.equal(pts[0].name, 'BIDON');
    });

    test('rtept auto-fermé toléré', () => {
        const gpx = '<gpx><rte><rtept lat="47.0" lon="-2.5"/><rtept lat="47.1" lon="-2.6"><name>X</name></rtept></rte></gpx>';
        const pts = parseGpx(gpx);
        assert.equal(pts.length, 2);
        assert.equal(pts[0].name, '');
        assert.equal(pts[1].name, 'X');
    });

    test('round-trip buildGpx → parseGpx inchangé', () => {
        const plan = {
            dep: 'LFRV', dest: 'LFRN',
            wps: [
                { name: 'LFRV', lat: 47.66, lon: -2.76 },
                { name: 'LFRN', lat: 48.07, lon: -1.73 },
            ],
        };
        const pts = parseGpx(buildGpx(plan));
        assert.equal(pts.length, 2);
        assert.equal(pts[1].name, 'LFRN');
        assert.ok(Math.abs(pts[1].lat - 48.07) < 1e-5);
    });
});

describe('Import KML/GPX d\'autres logiciels', () => {
    test('KML : <Placemark id="…"> est lu comme les autres', () => {
        const kml = '<kml><Document><Placemark id="p1"><name>LFPN</name><Point><coordinates>2.11,48.75,0</coordinates></Point></Placemark>'
            + '<Placemark id="p2"><name>LFPT</name><Point><coordinates>2.04,49.10,0</coordinates></Point></Placemark></Document></kml>';
        assert.deepEqual(parseKml(kml).map(p => p.name), ['LFPN', 'LFPT']);
    });
    test('KML et GPX : nom en CDATA conservé', () => {
        const kml = '<kml><Placemark><name><![CDATA[Étang & phare]]></name><Point><coordinates>2.1,48.7,0</coordinates></Point></Placemark></kml>';
        assert.equal(parseKml(kml)[0].name, 'Étang & phare');
        const gpx = '<gpx><rte><rtept lat="48.7" lon="2.1"><name><![CDATA[Étang & phare]]></name></rtept><rtept lat="49" lon="2"/></rte></gpx>';
        assert.equal(parseGpx(gpx)[0].name, 'Étang & phare');
    });
    test('GPX : attributs lat/lon entre apostrophes', () => {
        const gpx = "<gpx><rte><rtept lat='48.75' lon='2.11'><name>A</name></rtept><rtept lat='49.1' lon='-2.04'/></rte></gpx>";
        assert.deepEqual(parseGpx(gpx).map(p => [p.lat, p.lon]), [[48.75, 2.11], [49.1, -2.04]]);
    });
});

describe('Audit 23/12, A-07 : un plan reçu est contrôlé avant d’être chargé', () => {
    const PLAN = {
        app: 'metar-taf-visualiseur', version: 1, dep: 'LFRV', dest: 'LFRN',
        wps: ['LFRD', 'VOR-REN', { name: 'Repère', lat: 47.6, lon: -3.1 }],
        cruiseAltFt: 3500, tasKt: 110, burnLph: 18, night: false,
        poses: ['LFRD#2'], touches: [], legAltsFt: [2500, null, 3500, 3500],
    };
    const lire = (x) => parsePlanJson(JSON.stringify({ ...PLAN, ...x }));

    test('plan complet, plan ancien sans escales et plan sans réglages : acceptés tels quels', () => {
        const { poses, touches, legAltsFt, ...ancien } = PLAN;
        const nu = { app: PLAN.app, dep: '00AN', dest: 'REPERE-2', wps: [], cruiseAltFt: null, tasKt: null, burnLph: null };
        for (const p of [PLAN, ancien, nu]) assert.deepEqual(parsePlanJson(JSON.stringify(p)), p);
        assert.equal(lire({ cruiseAltFt: 0, burnLph: 0 }).cruiseAltFt, 0);
    });

    const X = '<img data-pwn src=x>';
    const refus = [
        ['départ hostile', { dep: X }, 'planErrCode'],
        ['arrivée hostile', { dest: X }, 'planErrCode'],
        ['arrivée qui n’est pas un texte', { dest: ['LFRN'] }, 'planErrCode'],
        ['étape hostile', { wps: ['LFRD', X] }, 'planErrPoint'],
        ['étapes qui ne sont pas une liste', { wps: 'LFRD' }, 'planErrPoint'],
        ['latitude hors limites', { wps: [{ name: 'PT', lat: 999, lon: 0 }] }, 'planErrPoint'],
        ['longitude écrite en texte', { wps: [{ name: 'PT', lat: 47, lon: '-3' }] }, 'planErrPoint'],
        ['point vide', { wps: [null] }, 'planErrPoint'],
        ['plus de 100 points', { wps: Array(101).fill('LFRD') }, 'planErrPoint'],
        ['escale hostile', { poses: [X] }, 'planErrCode'],
        ['touché hostile', { touches: [X] }, 'planErrCode'],
        ['altitude négative', { cruiseAltFt: -99999 }, 'planErrValeur'],
        ['altitude démesurée', { cruiseAltFt: 1e9 }, 'planErrValeur'],
        ['altitude en texte', { cruiseAltFt: X }, 'planErrValeur'],
        ['vitesse nulle', { tasKt: 0 }, 'planErrValeur'],
        ['consommation négative', { burnLph: -1 }, 'planErrValeur'],
        ['altitude de branche hors limites', { legAltsFt: [2500, -5, 3500, 3500] }, 'planErrValeur'],
    ];
    for (const [nom, x, cle] of refus) test(`${nom} : fichier refusé`, () => {
        assert.ok(I18N.fr[cle] && I18N.en[cle], cle);
        assert.throws(() => lire(x), { message: I18N.fr[cle] });
    });

    const fichier = (name, texte) => ({ name, text: async () => texte });
    const gpx = (lat, lon, n = 2) => `<gpx><rte>${`<rtept lat="${lat}" lon="${lon}"><name>PT</name></rtept>`.repeat(n)}</rte></gpx>`;
    const kml = (lat, lon) => `<kml>${`<Placemark><name>PT</name><Point><coordinates>${lon},${lat},0</coordinates></Point></Placemark>`.repeat(2)}</kml>`;
    test('GPX et KML : coordonnées hors limites ou trop de points, fichier refusé', async () => {
        for (const f of [fichier('a.gpx', gpx(999, 0)), fichier('a.gpx', gpx(47, -181)), fichier('a.gpx', gpx('-', 0)), fichier('a.kml', kml(91, 0)), fichier('a.gpx', gpx(47, -3, 101))]) {
            await assert.rejects(importPlanFile(f), { message: I18N.fr.planErrPoint });
        }
    });

    test('noms avec espaces ou CDATA, repère non fermé : lecture inchangée pour les points corrects', () => {
        const noms = ['  Vannes  ', ' <![CDATA[Étel & co]]> ', ''].map(n => parseGpx(`<rtept lat="47" lon="-3"><name>${n}</name></rtept>`)[0].name);
        assert.deepEqual(noms, ['Vannes', 'Étel & co', '']);
        const pts = parseKml('<Placemark><name>PERDU</name><Placemark><name>BON</name><Point><coordinates>-3,47,0</coordinates></Point></Placemark>');
        assert.deepEqual(pts, [{ lat: 47, lon: -3, name: 'BON' }]);
    });

    test('un fichier piégé ne bloque pas la lecture', () => {
        const vide = ' '.repeat(3000);
        const pieges = {
            'rtept jamais fermés': () => parseGpx('<rtept '.repeat(45000)),
            'wpt jamais fermés': () => parseGpx('<wpt '.repeat(60000)),
            'Placemark ouverts': () => parseKml('<Placemark>'.repeat(45000)),
            'Placemark jamais fermés': () => parseKml('<Placemark '.repeat(25000)),
            'nom GPX fait d’espaces': () => parseGpx(`<rtept lat="47" lon="-3"><name>${vide}x</rtept>`),
            'nom KML fait d’espaces': () => parseKml(`<Placemark><name>${vide}x<Point><coordinates>-3,47</coordinates></Point></Placemark>`),
        };
        const lents = Object.entries(pieges).map(([nom, f]) => { const t = performance.now(); f(); return [nom, Math.round(performance.now() - t)]; }).filter(([, ms]) => ms > 1000);
        assert.deepEqual(lents, []);
    });
});
