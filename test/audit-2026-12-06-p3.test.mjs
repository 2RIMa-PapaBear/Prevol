import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

// Ménage P3 de l'audit du 06/12/2026 : un test par point corrigé, dans l'ordre du journal de relecture.
const _store = new Map();
globalThis.localStorage = {
    getItem: (k) => (_store.has(k) ? _store.get(k) : null),
    setItem: (k, v) => _store.set(k, String(v)),
    removeItem: (k) => _store.delete(k),
};

describe('flight-planner : correction QNH et température en multi-étapes', () => {
    test('pire cas du départ et du terrain de début de branche', async () => {
        const { pireQnhOat } = await import('../js/flight-planner.js');
        const dep = { qnh: 1018, oat: 12, elevFt: 100 };
        const leg = { qnh: 1002, oat: 15, elevFt: 900 };
        const w = pireQnhOat(dep, leg, 'LFRN', 'LFLY');
        assert.equal(w.qnh, 1002);
        assert.equal(w.oat, 12);
        assert.equal(w.elevFt, 100);
        assert.equal(w.source, 'METAR LFLY');
        assert.equal(pireQnhOat(dep, null, 'LFRN', 'LFLY').source, 'METAR LFRN');
        assert.equal(pireQnhOat(null, null, 'LFRN', 'LFLY'), null);
    });
});

describe('alternates : dégagement recommandé', () => {
    const dest = { lat: 48.069, lon: -1.734 };
    const heure = new Date(Date.now() - 600000).toISOString().replace(/^.{8}(..)T(..):(..).*/, '$1$2$3Z');
    const row = (code, lat, lon, extra = {}) => ({ code, lat, lon, raw: `METAR ${code} ${heure} 24008KT CAVOK 15/05 Q1015`, cat: { cat: 'VMC' }, ldg: { level: 'ok' }, ...extra });
    const sia = { horAtsCode: null, prive: true };
    test('jamais sur le METAR emprunté d’une autre station', async () => {
        const { recommendedAlternate } = await import('../js/alternates.js');
        const rows = [row('LFSS', 47.79, -1.56, { metarFrom: 'LFRN', metarDistNm: 20 }), row('LFEQ', 47.481, -3.102)];
        assert.equal(recommendedAlternate(rows, dest, () => sia), 'LFEQ');
    });
    test('jamais sous les minima du TAF à l’heure d’arrivée', async () => {
        const { recommendedAlternate } = await import('../js/alternates.js');
        const rows = [row('LFSS', 47.79, -1.56, { tafEta: { level: 'danger' } }), row('LFEQ', 47.481, -3.102)];
        assert.equal(recommendedAlternate(rows, dest, () => sia), 'LFEQ');
    });
});

describe('wb-core, flotte, décollage', () => {
    test('carburant pré-rempli au litre supérieur', async () => {
        const { resolveLoads } = await import('../js/wb-core.js');
        assert.equal(resolveLoads('avion-sans-chargement', { fuel: { totalL: 45.4, tripFuelL: 30 } }).fuelL, 46);
        assert.equal(resolveLoads('avion-sans-chargement', { fuel: { totalL: 45, tripFuelL: 30 } }).fuelL, 45);
    });
    test('fiche sans roulage ni 50 ft : distances du DR400-120 signalées', async () => {
        const { addAircraft, getFleet } = await import('../js/aircraft-fleet.js');
        const a = addAircraft({ name: 'Sans distances' });
        assert.equal(getFleet().find(x => x.id === a.id).distancesParDefaut, true);
        const b = addAircraft({ name: 'Complet', groundRoll: 800, fiftyFt: 1500 });
        assert.equal(getFleet().find(x => x.id === b.id).distancesParDefaut, undefined);
    });
    test('T&G du seul passage retour : le décollage aller reste « étape »', async () => {
        const { estTouchEscale } = await import('../js/takeoff-performance.js');
        const route = ['LFRN', 'LFXX', 'LFYY', 'LFXX', 'LFRN'];
        assert.equal(estTouchEscale(route, ['LFXX#1'], ['LFXX#2'], 'LFXX'), false);
        assert.equal(estTouchEscale(route, ['LFXX#2'], ['LFXX#2'], 'LFXX'), true);
        assert.equal(estTouchEscale(route, ['LFXX'], ['LFXX'], 'LFXX'), true);
    });
});

describe('runway-notam : distances déclarées', () => {
    test('« RWY 04/22 TORA 800M » vaut pour les deux seuils ; les pieds sont convertis au mètre inférieur', async () => {
        const { parseRunwayDistances } = await import('../js/runway-notam.js');
        assert.deepEqual(parseRunwayDistances('RWY 04/22 TORA 800M'), [
            { rwy: '04', kind: 'tora', m: 800 }, { rwy: '22', kind: 'tora', m: 800 }]);
        assert.deepEqual(parseRunwayDistances('RWY 04 TORA 2600FT'), [{ rwy: '04', kind: 'tora', m: 792 }]);
    });
});

describe('AZBA et espaces : heures de soleil en UTC, géométries', () => {
    test('zoneSunTimes rend des minutes UTC, quel que soit le fuseau de l’appareil', async () => {
        const { zoneSunTimes } = await import('../js/airspaces.js');
        globalThis.SunCalc = { getTimes: () => ({ sunrise: new Date('2026-06-21T03:50:00Z'), sunset: new Date('2026-06-21T20:05:00Z') }) };
        try {
            const as = { geometry: { type: 'Polygon', coordinates: [[[2, 48], [3, 48], [3, 49], [2, 48]]] } };
            assert.deepEqual(zoneSunTimes(as, Date.parse('2026-06-21T12:00:00Z')), { sr: 3 * 60 + 50, ss: 20 * 60 + 5 });
        } finally { delete globalThis.SunCalc; }
    });
    test('sans heures de soleil : fenêtre SR-SS par défaut 04:00Z-20:30Z, active à 20:00Z en été', async () => {
        const { zoneActivation } = await import('../js/azba.js');
        const n = { series: 'P', number: 123, year: 2026, itemD: 'SR-SS', itemE: 'R 71', startValidity: '2026-06-01T00:00:00Z', endValidity: '2026-06-30T23:59:00Z' };
        const r = zoneActivation('R71', [n], Date.parse('2026-06-21T20:00:00Z'), null);
        assert.equal(r?.status, 'ACTIVE');
    });
    test('MultiPolygon : chaque anneau extérieur est lu ; « D » en texte est une zone dangereuse', async () => {
        const { anneauxExterieurs, premierAnneau, _decodeType } = await import('../js/airspaces.js');
        const g = { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]], [[[5, 5], [6, 5], [6, 6], [5, 5]]]] };
        assert.equal(anneauxExterieurs(g).length, 2);
        assert.deepEqual(premierAnneau(g)[0], [0, 0]);
        assert.equal(_decodeType({ type: 'D', name: 'X' }), 'DANGER');
    });
});

describe('airspace-profile : traversées courtes', () => {
    test('seuil au plus 0,5 NM sur une longue nav, 1,2 % sur une courte', async () => {
        const { seuilTraversee } = await import('../js/airspace-profile.js');
        assert.ok(Math.abs(seuilTraversee(200) * 200 - 0.5) < 1e-9);
        assert.equal(seuilTraversee(20), 0.012);
        assert.equal(seuilTraversee(0), 0.012);
    });
});

describe('dossier de vol : tuiles', () => {
    test('dossier NOTAM chargé mais vide : pas « non chargé »', async () => {
        const { computeFileTiles, tileReason } = await import('../js/flight-file.js');
        const vide = computeFileTiles({ metarAgeMin: 10, tafState: 'loaded', notamCount: 0, notamTotal: 0, notamLoaded: true, notamAgeMin: 5, vac: [] });
        assert.equal(vide.notam.status, 'ok');
        assert.equal(vide.notam.vide, true);
        const ancien = { metarAgeMin: 10, notamCount: 0, notamTotal: 0, notamLoaded: true, notamAgeMin: 45, vac: [] };
        assert.equal(tileReason('notam', computeFileTiles(ancien), ancien, true), 'dossier de plus de 30 min');
        const absent = computeFileTiles({ metarAgeMin: 10, notamCount: 0, notamTotal: 0, notamLoaded: false, vac: [] });
        assert.equal(absent.notam.status, 'danger');
    });
});

describe('log de nav : résumé du METAR', () => {
    test('couche CB et visibilité verticale lues', async () => {
        const { _metarSummary } = await import('../js/navlog-pdf.js');
        const s = String(_metarSummary('METAR LFRN 061200Z 27010KT 8000 BKN010CB 12/08 Q1015', true));
        assert.match(s, /BKN 1000 ft CB/);
        const v = String(_metarSummary('METAR LFRN 061200Z 00000KT 0200 FG VV002 05/05 Q1020', true));
        assert.match(v, /VV 200 ft/);
    });
    test('ciel invisible écrit, et la tendance ne remplace pas l’observation', async () => {
        const { _metarSummary } = await import('../js/navlog-pdf.js');
        const lu = (suite) => _metarSummary(`METAR LFRN 061200Z 00000KT 0800 FG VV/// 05/05 Q1020${suite}`, true);
        assert.match(lu(''), /visibilité 0800 m · ciel invisible \(VV\/\/\/\) · température 05°C/);
        for (const suite of [' BECMG CAVOK', ' NOSIG', ' RMK CAVOK']) assert.equal(lu(suite), lu(''), suite);
        assert.match(_metarSummary('METAR LFRN 061200Z 27010KT 8000 SCT030 12/08', true), /12°C/);
    });
});

describe('agglomérations : sol échantillonné sur toute la traversée', () => {
    test('grande ville traversée sur 12 km : plus de 5 points de relief, 40 au plus', async () => {
        const { survolsBranche, SOL_POINTS_MAX } = await import('../js/agglomerations.js');
        const ring = [[48.45, 0.92], [48.45, 1.08], [48.55, 1.08], [48.55, 0.92], [48.45, 0.92]];
        const ville = { id: 1, nom: 'Grande', largeurM: 12000, km2: 130, bbox: [48.45, 0.92, 48.55, 1.08], rings: [ring] };
        const [sv] = survolsBranche({ lat: 48.5, lon: 0.8 }, { lat: 48.5, lon: 1.2 }, [ville]);
        assert.ok(sv.points.length > 5, `${sv.points.length} points`);
        assert.ok(sv.points.length <= SOL_POINTS_MAX);
    });
});

describe('couche vent : réglage d\'affichage seulement', () => {
    test('choisir l\'altitude des flèches ne réécrit pas la croisière du plan', async () => {
        const { setWindLayerAltFt, windLayerAltFt } = await import('../js/wind-layer.js');
        const input = { value: '3500', dispatchEvent() { throw new Error('croisière réécrite'); } };
        globalThis.document = {
            body: { classList: { contains: (c) => c === 'mode-nav' } },
            getElementById: (id) => (id === 'fp-cruise-alt' ? input : null),
        };
        try {
            assert.equal(windLayerAltFt(), 3500);
            setWindLayerAltFt(5500);
            assert.equal(input.value, '3500');
            assert.equal(windLayerAltFt(), 5500);
            input.value = '4500';
            assert.equal(windLayerAltFt(), 4500, 'une nouvelle croisière reprend la main');
        } finally {
            delete globalThis.document;
        }
    });
});

describe('coupe nuageuse AROME : heure de passage hors prévision', () => {
    test('départ au-delà de la dernière heure disponible : pas de colonne', async () => {
        const { _parseLocation } = await import('../js/cloud-section.js');
        const d = { hourly: { time: ['2026-12-06T00:00', '2026-12-07T23:00'], cloud_cover_1000hPa: [50, 50], geopotential_height_1000hPa: [100, 100] } };
        assert.ok(_parseLocation(d, Date.UTC(2026, 11, 7, 23, 30), 0), 'heure couverte');
        assert.equal(_parseLocation(d, Date.UTC(2026, 11, 9, 12), 0), null);
    });
});

describe('surveillance des favoris : METAR ancien', () => {
    test('un METAR de plus de 2 h donne un état inconnu, pas sa dernière couleur', async () => {
        const { etatSurveillance } = await import('../js/watchdog.js');
        const now = Date.UTC(2026, 11, 6, 12, 0);
        assert.equal(etatSurveillance('LFRN 061130Z 24008KT 9999 FEW030 08/04 Q1020', now), 'GO');
        assert.equal(etatSurveillance('LFRN 060900Z 24008KT 9999 FEW030 08/04 Q1020', now), 'UNKNOWN');
    });
});

describe('radiophares et obstacles', () => {
    test('annotation OACI : échappement HTML par défaut', async () => {
        const { radionavAnnotationHtml } = await import('../js/oaci-radionav.js');
        const html = radionavAnnotationHtml('vor', { ident: '<img>', officialName: 'A&B', freq: 113.5 });
        assert.ok(!html.includes('<img>'));
        assert.match(html, /&lt;img&gt;/);
        assert.match(html, /A&amp;B/);
    });

    test('contrôle d\'obstacles sur une base périmée : le résultat le signale', async () => {
        const { evaluerObstacles } = await import('../js/obstacles-route.js');
        const base = [{ lat: 48.5, lon: 1.0, elevFt: 900, hFt: 300, cat: 'eol', type: 'EOLIENNE' }];
        base.perimee = true;
        const legs = [{ from: { lat: 48.5, lon: 0.9 }, to: { lat: 48.5, lon: 1.1 }, altFt: 2000 }];
        const r = await evaluerObstacles(legs, { load: async () => base });
        assert.equal(r.basePerimee, true);
        const r2 = await evaluerObstacles(legs, { load: async () => base.slice() });
        assert.equal(r2.basePerimee, false);
    });
});

describe('activités : remarques anglaises', () => {
    test('retirées si la fiche a un texte français, gardées sinon', async () => {
        const { remarquesStructurees } = await import('../js/parachutage.js');
        assert.deepEqual(remarquesStructurees(['Vols radiocommandés', 'Radio controlled model flying'], true).map(r => r.texte), ['Vols radiocommandés']);
        assert.equal(remarquesStructurees(['Reserved for MIL only'], true).length, 1);
    });
});

describe('profil d\'élévation : point en route', () => {
    test('projeté sur le segment de profil, pas posé sur le point le plus proche', async () => {
        const { fracSurProfil } = await import('../js/elevation-chart.js');
        const pts = [{ lat: 48, lon: 0, frac: 0 }, { lat: 48, lon: 1, frac: 0.5 }, { lat: 48, lon: 2, frac: 1 }];
        assert.ok(Math.abs(fracSurProfil(pts, { lat: 48.01, lon: 0.5 }) - 0.25) < 1e-9);
        assert.ok(Math.abs(fracSurProfil(pts, { lat: 48, lon: 1.5 }) - 0.75) < 1e-9);
    });
});

describe('recherche openAIP : résultat sans code OACI', () => {
    test('homonyme lointain refusé, terrain proche retenu', async () => {
        const { codeHomonyme } = await import('../js/ui-module.js');
        const base = [
            { icao: 'LFAA', name: 'Saint-Pierre', lat: 46.0, lon: 2.0 },
            { icao: 'LFBB', name: 'Saint-Pierre', lat: 48.0, lon: -3.0 },
        ];
        assert.equal(codeHomonyme({ name: 'Saint-Pierre', lat: 48.01, lon: -3.01 }, base), 'LFBB');
        assert.equal(codeHomonyme({ name: 'Saint-Pierre', lat: 44.0, lon: 5.0 }, base), null);
        assert.equal(codeHomonyme({ name: 'Saint-Pierre' }, base), null, 'sans position, deux homonymes exacts : aucun');
        assert.equal(codeHomonyme({ name: 'Saint-Pierre' }, [base[0]]), 'LFAA', 'sans position, candidat unique');
        assert.equal(codeHomonyme({ name: 'Pierre' }, [...base, { icao: 'LFCC', name: 'Pierrelatte' }]), null, 'plusieurs, aucun exact');
    });
});

describe('METAR du couloir de route', () => {
    test('station muette depuis plus de 2 h : gris', async () => {
        const { _categoryFromMetar } = await import('../js/route-weather.js');
        const now = Date.UTC(2026, 11, 6, 12, 0);
        assert.equal(_categoryFromMetar('LFRN 061130Z 24008KT 9999 FEW030 08/04 Q1020', null, now), 'VMC');
        assert.equal(_categoryFromMetar('LFRN 060800Z 24008KT 9999 FEW030 08/04 Q1020', null, now), 'NONE');
    });
});

describe('références des zones R, P, D', () => {
    test('référence posée seulement si la moitié de la zone est visible', async () => {
        const { placerEtiquettesRdp } = await import('../js/rdp-etiquettes.js');
        const vue = { x0: 0, y0: 0, x1: 400, y1: 300 };
        const mesure = () => ({ w: 40, h: 12 });
        const carre = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
        const grande = placerEtiquettesRdp([{ nom: 'R 45', pts: carre(200, -800, 2200, 1200) }], { vue, mesure });
        assert.equal(grande.length, 0);
        const moitie = placerEtiquettesRdp([{ nom: 'R 46', pts: carre(100, 50, 500, 250) }], { vue, mesure });
        assert.equal(moitie.length, 1);
    });
});

describe('jauge d\'altitude de la carte', () => {
    test('plancher en FL : marge de QNH bas avant de masquer la zone', async () => {
        const { plancherJaugeFt, MARGE_FL_JAUGE_FT } = await import('../js/airspaces.js');
        assert.equal(plancherJaugeFt({ lowerLimit: { value: 65, unit: 6 } }), 6500 - MARGE_FL_JAUGE_FT);
        assert.equal(plancherJaugeFt({ lowerLimit: { value: 3000, unit: 1 } }), 3000);
    });

    test('réglage gardé 12 h, ancien format ignoré', async () => {
        const { lireAltitudeJauge, JAUGE_DUREE_MS } = await import('../js/jauge-altitude-carte.js');
        const now = Date.UTC(2026, 11, 6, 12);
        localStorage.setItem('carte-jauge-altitude', JSON.stringify({ ft: 3000, ts: now - 3600e3 }));
        assert.equal(lireAltitudeJauge(now), 3000);
        localStorage.setItem('carte-jauge-altitude', JSON.stringify({ ft: 3000, ts: now - JAUGE_DUREE_MS - 1 }));
        assert.equal(lireAltitudeJauge(now), null);
        localStorage.setItem('carte-jauge-altitude', '3000');
        assert.equal(lireAltitudeJauge(now), null);
        localStorage.removeItem('carte-jauge-altitude');
    });
});

describe('cockpit-mode : les alertes météo passent toutes par le bandeau GO/NO-GO', () => {
    test('chaque alerte est « danger » ou « warning », les deux niveaux repris par evaluateGoNoGo', async () => {
        const { analyzeWeatherAlerts } = await import('../js/weather.js');
        const alerts = analyzeWeatherAlerts('METAR LFRN 061200Z 27035G50KT 0800 +TSGR FZFG BKN002CB 42/40 Q0975');
        assert.ok(alerts.length >= 5, `alertes : ${alerts.map(a => a.category).join(', ')}`);
        for (const a of alerts) assert.ok(a.level === 'danger' || a.level === 'warning', `${a.category} : ${a.level}`);
        const fs = await import('node:fs');
        const src = fs.readFileSync(new URL('../js/go-nogo.js', import.meta.url), 'utf8');
        assert.match(src, /alerts\.filter\(a => a\.level === 'danger'\)/);
        assert.match(src, /alerts\.filter\(a => a\.level === 'warning'\)/);
    });
});

describe('idb : un échec d\'écriture se signale', () => {
    test('idbPut rend false et émet « prevol-idb-echec » ; idbGet rend null', async () => {
        const { idbPut, idbGet, EVENEMENT_ECHEC_IDB, evenementsIdb } = await import('../js/idb.js');
        const recus = [];
        const ecoute = (e) => recus.push(e.detail);
        evenementsIdb.addEventListener(EVENEMENT_ECHEC_IDB, ecoute);
        const warn = console.warn; console.warn = () => {};
        try {
            const quota = Object.assign(new Error('plein'), { name: 'QuotaExceededError' });
            assert.equal(await idbPut(() => Promise.reject(quota), 'cache', 'k', 1), false);
            assert.equal(await idbGet(() => Promise.reject(quota), 'cache', 'k'), null);
        } finally {
            console.warn = warn;
            evenementsIdb.removeEventListener(EVENEMENT_ECHEC_IDB, ecoute);
        }
        assert.deepEqual(recus, [{ store: 'cache', nom: 'QuotaExceededError', quota: true }]);
    });
});

describe('etiquette : gabarit des étiquettes de carte', () => {
    test('la couleur est vérifiée, une valeur douteuse reprend le gris par défaut', async () => {
        const { couleurEtiquette, etiquetteHtml } = await import('../js/etiquette.js');
        assert.equal(couleurEtiquette('#FBBF24'), '#FBBF24');
        assert.equal(couleurEtiquette('rgba(1, 2, 3, 0.5)'), 'rgba(1, 2, 3, 0.5)');
        assert.equal(couleurEtiquette('var(--c-bad)'), 'var(--c-bad)');
        assert.equal(couleurEtiquette('red;background:url(x)'), '#64748B');
        assert.ok(!etiquetteHtml({ couleur: '"><script>' }).includes('<script>'));
    });
    test('les appelants échappent le nom, le sous-nom et le texte brut', async () => {
        const fs = await import('node:fs');
        const sur = /^(escapeHtml\(|_esc\(|`\$\{escapeHtml\(|nomTerrain\b|'[^']*'|(isFr|fr|state\.lang === 'fr') \? '|name && name !== p\[2\] \? escapeHtml\()/;
        for (const f of ['gps.js', 'radio-points-layer.js', 'regional-map.js', 'route-weather.js']) {
            const src = fs.readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
            for (const m of src.matchAll(/\b(nom|sousNom|brut): ([^,}\n]+)/g)) {
                if (!/etiquetteHtml\(\{[\s\S]{0,600}$/.test(src.slice(Math.max(0, m.index - 600), m.index))) continue;
                assert.match(m[2].trim(), sur, `${f} : ${m[1]}: ${m[2].trim()}`);
            }
        }
    });
});
