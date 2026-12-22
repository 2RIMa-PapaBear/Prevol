import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const _store = new Map();
globalThis.localStorage = {
    getItem: (k) => (_store.has(k) ? _store.get(k) : null),
    setItem: (k, v) => _store.set(k, String(v)),
    removeItem: (k) => _store.delete(k),
};

const { recommendedAlternate, _diversionScore } = await import('../js/alternates.js');
const { evaluateVmc } = await import('../js/core.js');
const { hasUnmeasuredCeiling } = await import('../js/metar.js');
const { metarVisiCeiling, tafVisiCeilingAt, evaluateVfrMinima } = await import('../js/vfr-minima.js');
const { analyserTAF } = await import('../js/engine.js');
const { computeWb } = await import('../js/wb-core.js');
const { magneticTrackDeg, vfrCruiseLevel, windCorrection } = await import('../js/flight-planner.js');
const { computeRouteAirspaces } = await import('../js/airspace-profile.js');

describe('N1 — dégagement recommandé', () => {
    const dest = { lat: 48.069, lon: -1.734 };
    const heure = new Date(Date.now() - 600000).toISOString().replace(/^.{8}(..)T(..):(..).*/, '$1$2$3Z');
    const row = (code, lat, lon) => ({ code, lat, lon, raw: `METAR ${code} ${heure} 24008KT CAVOK 15/05 Q1015`, cat: { cat: 'VMC' }, ldg: { level: 'ok' } });
    const sia = { horAtsCode: null, prive: true };
    test('le meilleur score l’emporte, pas la première ligne', () => {
        const rows = [row('LFEQ', 47.481, -3.102), row('LFED', 48.058, -2.922), row('LFSS', 47.79, -1.56)];
        assert.equal(recommendedAlternate(rows, dest, () => sia), 'LFSS');
    });
    test('un IMC n’est jamais recommandé', () => {
        const rows = [row('LFSS', 47.79, -1.56), row('LFEQ', 47.481, -3.102)];
        rows[0].cat.cat = 'IMC';
        assert.equal(recommendedAlternate(rows, dest, () => sia), 'LFEQ');
    });
    test('N3 — terrain absent des données SIA pénalisé (+10)', () => {
        const r = row('LFXQ', 47.94, -2.13);
        const inSia = _diversionScore(r, dest, { horAtsCode: null, prive: false });
        const horsSia = _diversionScore(r, dest, undefined);
        assert.equal(horsSia.horsSia, true);
        assert.ok(Math.abs(horsSia.score - inSia.score - 10) < 1e-9);
    });
});

describe('M2 — VFR de nuit : plafond 1500 ft dans tous les espaces (SERA.5005 c) 3) i))', () => {
    test('SERA.5005 c) 3) i) : espace G de nuit, plafond 1000 ft → interdit', () => {
        const v = evaluateVmc({ controlled: false, visiM: 9999, ceilingFt: 1000, isNight: true });
        assert.equal(v.level, 'danger');
        assert.equal(v.key, 'night_ceil');
    });
    test('SERA.5005 c) 3) i) : espace G de nuit, plafond 1500 ft → OK', () => {
        assert.equal(evaluateVmc({ controlled: false, visiM: 9999, ceilingFt: 1500, isNight: true }).level, 'ok');
    });
    test('SERA.5005 a), tableau S5-1 : espace G de jour, plafond 1000 ft → OK (inchangé)', () => {
        assert.equal(evaluateVmc({ controlled: false, visiM: 9999, ceilingFt: 1000 }).level, 'ok');
    });
});

describe('N13 — couches BKN/OVC de base non mesurée', () => {
    test('détection brute et décodée', () => {
        assert.equal(hasUnmeasuredCeiling('OVC///'), true);
        assert.equal(hasUnmeasuredCeiling('OVC'), true);
        assert.equal(hasUnmeasuredCeiling('BKN  CB | FEW 2000ft'), true);
        assert.equal(hasUnmeasuredCeiling('BKN 800ft'), false);
        assert.equal(hasUnmeasuredCeiling('BKN008'), false);
        assert.equal(hasUnmeasuredCeiling('FEW020 SCT040'), false);
        assert.equal(hasUnmeasuredCeiling('BKN008 OVC///'), false);
    });
    test('METAR AUTO 9999 OVC/// → plafond inconnu, jamais « illimité »', () => {
        const r = metarVisiCeiling('LFRN 280800Z AUTO 24012KT 9999 OVC/// 12/11 Q1012');
        assert.equal(r.ceilingFt, null);
        assert.equal(r.ceilingUnknown, true);
        assert.equal(evaluateVfrMinima({ controlled: false, visiM: r.visiM, ceilingFt: r.ceilingFt }).level, 'unknown');
    });
});

describe('N14 — BECMG : pire cas pendant la période d’évolution', () => {
    const at = (taf, h) => Date.UTC(taf.startYear, taf.startMonth - 1, taf.startDay) + h * 3600e3;
    test('amélioration : l’ancien temps est retenu jusqu’à la fin du BECMG', () => {
        const t = analyserTAF('TAF LFRN 280500Z 2806/2906 24008KT 2000 BR BKN005 BECMG 2812/2814 9999 SCT030');
        const mid = tafVisiCeilingAt(t, at(t, 13));
        assert.equal(mid.visiM, 2000);
        assert.equal(mid.ceilingFt, 500);
        const after = tafVisiCeilingAt(t, at(t, 15));
        assert.equal(after.ceilingFt, 99999);
    });
    test('dégradation : appliquée dès le début (inchangé)', () => {
        const t = analyserTAF('TAF LFRN 280500Z 2806/2906 24008KT 9999 SCT030 BECMG 2812/2814 2000 BR BKN005');
        assert.equal(tafVisiCeilingAt(t, at(t, 12.5)).ceilingFt, 500);
    });
});

describe('M1 — centrage : maximum par poste', () => {
    const wb = {
        emptyMassKg: 354, emptyArmMm: 2641, mtowKg: 600, fuelDensity: 0.72,
        envelope: [[405, 2704], [542.5, 2704], [600, 2748], [600, 2824], [465.3, 2824], [445, 2810], [405, 2713]],
        stations: [
            { name: 'Pilote', armMm: 3130, maxKg: 120, fuel: false },
            { name: 'Bagages', armMm: 3795, maxKg: 40, fuel: false },
            { name: 'Carburant', armMm: 2580, maxKg: 119, fuel: true },
        ],
    };
    test('siège pilote à 150 kg (max 120) → hors limites même dans l’enveloppe', () => {
        const r = computeWb(wb, { masses: { Pilote: 150 }, fuelL: 40, burnL: 10 });
        assert.equal(r.points.takeoff.inside, true);
        assert.equal(r.level, 'danger');
        assert.deepEqual(r.overStations.map(s => s.name), ['Pilote']);
    });
    test('chargement nominal → OK, aucun poste en dépassement', () => {
        const r = computeWb(wb, { masses: { Pilote: 85 }, fuelL: 75, burnL: 20 });
        assert.equal(r.level, 'ok');
        assert.equal(r.overStations.length, 0);
    });
    test('le poste carburant (capacité en litres) n’est pas compté comme surchargé', () => {
        const r = computeWb(wb, { masses: { Pilote: 85 }, fuelL: 113, burnL: 0 });
        assert.equal(r.overStations.length, 0);
    });
});

describe('M9 — centrage : masse minimale du pilote', () => {
    const wb = {
        emptyMassKg: 354, emptyArmMm: 2641, mtowKg: 600, minPilotKg: 65, fuelDensity: 0.72,
        envelope: [[405, 2704], [542.5, 2704], [600, 2748], [600, 2824], [465.3, 2824], [445, 2810], [405, 2713]],
        stations: [
            { name: 'Pilote', armMm: 3130, maxKg: 120, fuel: false },
            { name: 'Carburant', armMm: 2580, maxKg: 119, fuel: true },
        ],
    };
    test('pilote de 60 kg pour un minimum de 65 kg → hors limites', () => {
        const r = computeWb(wb, { masses: { Pilote: 60 }, fuelL: 60 });
        assert.equal(r.level, 'danger');
        assert.deepEqual(r.pilotUnder, { name: 'Pilote', massKg: 60, minKg: 65 });
    });
    test('pilote au minimum, pilote non saisi ou minimum absent → pas d’alerte', () => {
        assert.equal(computeWb(wb, { masses: { Pilote: 65 }, fuelL: 60 }).pilotUnder, null);
        assert.equal(computeWb(wb, { masses: {}, fuelL: 60 }).pilotUnder, null);
        assert.equal(computeWb({ ...wb, minPilotKg: null }, { masses: { Pilote: 60 }, fuelL: 60 }).pilotUnder, null);
    });
});

describe('N11 — règle semi-circulaire sur la route magnétique', () => {
    test('route magnétique = route vraie − déclinaison Est', () => {
        assert.equal(magneticTrackDeg(62, 1), 61);
        assert.equal(magneticTrackDeg(0.5, 1), 359.5);
        assert.equal(magneticTrackDeg(null, 1), null);
    });
    test('Rm 175° par vent d’ouest : le cap passe à 186° mais le niveau reste impair', () => {
        const wc = windCorrection(176, 100, { dir: 270, speedKt: 20 });
        assert.ok(176 + wc.wcaDeg > 180);
        const lvl = vfrCruiseLevel(4000, magneticTrackDeg(176, 1));
        assert.equal(lvl.band, '000-179');
        assert.equal(lvl.flFt % 2000, 1500);
    });
});

describe('N8 / N9 / N10 — espaces traversés', () => {
    const lat = 47, nmPerDegLon = 60 * Math.cos(lat * Math.PI / 180);
    const points = Array.from({ length: 21 }, (_, i) => ({ frac: i / 20, lat, lon: (i * 3) / nmPerDegLon, elevFt: 300 }));
    const circle = (cNm, rNm) => ({
        type: 'Polygon',
        coordinates: [Array.from({ length: 37 }, (_, k) => {
            const a = k * 10 * Math.PI / 180;
            return [(cNm + rNm * Math.cos(a)) / nmPerDegLon, lat + (rNm * Math.sin(a)) / 60];
        })],
    });
    const zone = (name, cNm, rNm, lo, up, extra = {}) => ({
        name, _sia: true, geometry: circle(cNm, rNm),
        lowerLimit: { value: lo, unit: 1 }, upperLimit: { value: up, unit: 1 }, ...extra,
    });
    const found = (z, cruiseAltFt) => !!computeRouteAirspaces(points, [z], { cruiseAltFt });
    test('N8 : zone P de 1 NM de rayon entre deux points d’échantillonnage', () => {
        assert.equal(found(zone('LF-P 1', 31.5, 1, 0, 3000), 2500), true);
    });
    test('N9 : CTR de plafond 2000 ft traversée en montée (croisière 4500 ft)', () => {
        assert.equal(found(zone('CTR DEP', 2, 3, 0, 2000), 4500), true);
    });
    test('N9 : la même CTR survolée en palier à 4500 ft au milieu de la route n’est pas listée', () => {
        assert.equal(found(zone('CTR MILIEU', 30, 3, 0, 2000), 4500), false);
    });
    test('N10 : CTA de classe D listée, CTA sans classe A–D toujours écartée', () => {
        assert.equal(found(zone('CTA TEST', 30, 10, 1500, 5500, { cl: 'D' }), 2500), true);
        assert.equal(found(zone('CTA TEST', 30, 10, 1500, 5500, { cl: 'E' }), 2500), false);
    });
});

describe('Hauteur minimale — deux seuils (SERA.5005 f) 2) / marge conseillée)', async () => {
    const { evaluateClearance, clearanceColor } = await import('../js/route-elevation.js');
    const { clearanceMinFt, clearanceLegalFt } = await import('../js/flight-planner.js');
    const prof = { points: [{ frac: 0, elevFt: 0 }, { frac: 0.5, elevFt: 1000 }, { frac: 1, elevFt: 0 }] };
    const jour = (alt) => evaluateClearance(prof, alt, clearanceMinFt(false), null, 0, 1, clearanceLegalFt(false));
    test('SERA.5005 f) 2), FRA.5005 c) 5) [R16] : seuils : 500 ft réglementaire / 1000 ft conseillé le jour, 1500 ft la nuit', () => {
        assert.equal(clearanceLegalFt(false), 500);
        assert.equal(clearanceLegalFt(true), 1500);
    });
    test('Choix Prévol [R17] : jour : rouge sous 500 ft, orange entre 500 et 1000 ft, vert au-delà', () => {
        assert.equal(clearanceMinFt(true), 1500);
        assert.equal(jour(1300).level, 'danger');
        assert.equal(jour(1300).belowTerrain, false);
        assert.equal(jour(1500).level, 'caution');
        assert.equal(jour(1999).level, 'caution');
        assert.equal(jour(2000).level, 'ok');
        assert.equal(jour(900).belowTerrain, true);
    });
    test('FRA.5005 c) 5) : nuit : rouge sous 1500 ft', () => {
        const nuit = evaluateClearance(prof, 2400, clearanceMinFt(true), null, 0, 1, clearanceLegalFt(true));
        assert.equal(nuit.level, 'danger');
    });
    test('obstacle pris en compte pour le seuil réglementaire', () => {
        const r = evaluateClearance(prof, 2000, 1000, [{ frac: 0.5, topFt: 1600 }], 0, 1, 500);
        assert.equal(r.level, 'danger');
        assert.equal(r.belowTerrain, false);
    });
    test('couleur du graphique', () => {
        assert.equal(clearanceColor(300, 1000, 500), '#EF4444');
        assert.equal(clearanceColor(700, 1000, 500), '#FBBF24');
        assert.equal(clearanceColor(1200, 1000, 500), '#4ADE80');
    });
});

describe('Règle semi-circulaire au-dessus de 3 000 ft ASFC', () => {
    test('seuil mesuré au-dessus du sol le plus bas de la route', () => {
        assert.equal(vfrCruiseLevel(3500, 90, 0).label, '3 500 ft');
        assert.equal(vfrCruiseLevel(3500, 90, 800), null, '2 700 ft ASFC : altitude libre');
        assert.equal(vfrCruiseLevel(4000, 90, 800).label, '3 500 ft');
        assert.equal(vfrCruiseLevel(6000, 270, 2500).label, 'FL065');
        assert.equal(vfrCruiseLevel(3500, 90, null).label, '3 500 ft', 'sol inconnu : 0 ft');
    });
});

describe('Hors ligne — précache complet (N6/N12)', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { precacheList } = await import('../scripts/precache-list.mjs');
    const { bumpVersions } = await import('../scripts/bump-version.mjs');
    const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
    const listeSw = [...sw.match(/const PRECACHE = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
    test('sw.js à jour : tous les modules js/, vendor/ et les ressources ?v= de index.html (sinon `npm run precache`)', () => {
        assert.deepEqual(listeSw, precacheList());
        for (const m of ['js/fleet-ui.js', 'js/navlog-pdf.js', 'js/flight-map-pdf.js', 'js/flight-map-collect.js',
            'js/airspace-freq.js', 'js/sigwx-dossier.js', 'js/taf-chart-capture.js', 'vendor/jspdf.umd.min.js']) {
            assert.ok(listeSw.includes(m), m);
        }
        const idx = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
        assert.ok(listeSw.includes(idx.match(/src="(js\/app\.js\?v=[\d.]+)"/)[1]), 'app.js précaché avec son ?v=');
    });
    test('le bump de version met aussi à jour les ?v= de la liste du service worker', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bump-sw-'));
        fs.writeFileSync(path.join(dir, 'index.html'), '<script src="js/app.js?v=1.9"></script>');
        fs.writeFileSync(path.join(dir, 'sw.js'), "const CACHE = 'mt-shell-v3';\nconst PRECACHE = ['js/app.js?v=1.9'];");
        bumpVersions(dir).write();
        assert.ok(fs.readFileSync(path.join(dir, 'sw.js'), 'utf8').includes("'js/app.js?v=1.10'"));
    });
});

describe('Carburant : plafond = capacité totale (M3)', async () => {
    const { fuelCapacityOf, usableFuelOf } = await import('../js/aircraft-fleet.js');
    test('capacité totale (inutilisable compris) distincte de l’utilisable', () => {
        const ac = { unusableFuelL: 6, wb: { stations: [{ name: 'Carburant', fuel: true, maxKg: 119 }] } };
        assert.equal(fuelCapacityOf(ac), 119);
        assert.equal(usableFuelOf(ac), 113);
        assert.equal(fuelCapacityOf({}), null);
    });
});

describe('NOTAM : fenêtre de 36 h (N5)', async () => {
    const { buildPibRequest, NOTAM_WINDOW_MIN } = await import('../js/notam.js');
    test('durée par défaut 36 h', () => {
        assert.equal(NOTAM_WINDOW_MIN, 2160);
        assert.equal(buildPibRequest(['LFRV']).durationMin, 2160);
    });
});

describe('Altitude de transition locale (AIP, export AIXM)', async () => {
    const fs = await import('node:fs');
    const { transitionAltitudeFor } = await import('../js/flight-planner.js');
    const { extraireTa } = await import('../scripts/fetch-transition-alt.mjs');
    const data = JSON.parse(fs.readFileSync(new URL('../data/transition-altitudes.json', import.meta.url), 'utf8'));
    test('Chambéry 6 500 ft, Strasbourg 7 000 ft, Le Touquet 4 000 ft ; 5 000 ft ailleurs', () => {
        assert.equal(transitionAltitudeFor([{ lat: 45.64, lon: 5.88 }], data.items).taFt, 6500);
        assert.equal(transitionAltitudeFor([{ lat: 48.54, lon: 7.63 }], data.items).taFt, 7000);
        assert.equal(transitionAltitudeFor([{ lat: 50.51, lon: 1.63 }], data.items).taFt, 4000);
        assert.deepEqual(transitionAltitudeFor([{ lat: 47.6, lon: -2.7 }], data.items), { taFt: 5000, icao: null, nom: null });
    });
    test('niveau : 5 500 ft reste une altitude sous une TA de 6 500 ft, FL au-dessus', () => {
        assert.equal(vfrCruiseLevel(5500, 90, 0, 6500).label, '5 500 ft');
        assert.equal(vfrCruiseLevel(6500, 270, 0, 6500).label, '6 500 ft', 'à la TA : altitude (SERA.3110)');
        assert.equal(vfrCruiseLevel(7500, 90, 0, 6500).label, 'FL075');
        assert.equal(vfrCruiseLevel(4500, 270, 0, 4000).label, 'FL045');
    });
    test('extraction AIXM : TA ≠ 5000 seulement, coordonnées décodées', () => {
        const xml = '<AIXM-Snapshot effective="2026-10-01T00:00"><Ahp><AhpUid><codeId>LFLB</codeId></AhpUid><OrgUid><txtName>FRANCE</txtName></OrgUid><txtName>CHAMBERY</txtName><geoLat>453821N</geoLat><geoLong>0055248E</geoLong><valTransitionAlt>6500</valTransitionAlt></Ahp>'
            + '<Ahp><AhpUid><codeId>LFOT</codeId></AhpUid><geoLat>472555N</geoLat><geoLong>0004323E</geoLong><valTransitionAlt>5000</valTransitionAlt></Ahp></AIXM-Snapshot>';
        const r = extraireTa(xml);
        assert.equal(r.airac, '2026-10-01');
        assert.deepEqual(r.items, [['LFLB', 'CHAMBERY', 45.63917, 5.88, 6500]]);
    });
});

test('TA : l’aérodrome le plus proche de chaque point (Annecy 6 500 ft, pas Genève 7 000 ft)', async () => {
    const fs = await import('node:fs');
    const { transitionAltitudeFor } = await import('../js/flight-planner.js');
    const data = JSON.parse(fs.readFileSync(new URL('../data/transition-altitudes.json', import.meta.url), 'utf8'));
    assert.equal(transitionAltitudeFor([{ lat: 45.64, lon: 5.88 }, { lat: 45.93, lon: 6.11 }], data.items).taFt, 6500);
});

describe('Cœurs des parcs nationaux : 1 000 m sol', async () => {
    const fs = await import('node:fs');
    const { traverseesBranche, evaluerParcs, dansParc, altitudeMiniFt } = await import('../js/parcs-nationaux.js');
    const data = JSON.parse(fs.readFileSync(new URL('../data/parcs-nationaux.json', import.meta.url), 'utf8'));
    test('Décret de chaque parc [R188] : 8 cœurs de métropole, hauteur 1 000 m', () => {
        assert.deepEqual(data.items.map(i => i.nom), ['Vanoise', 'Port-Cros', 'Pyrénées', 'Cévennes', 'Ecrins', 'Mercantour', 'Calanques', 'Forêts']);
        assert.ok(data.items.every(i => i.hauteurM === 1000));
    });
    test('La Meije (Écrins) dans le cœur, Grenoble dehors', () => {
        const ecrins = data.items.find(i => i.nom === 'Ecrins');
        assert.equal(dansParc(45.005, 6.308, ecrins), true);
        assert.equal(dansParc(45.19, 5.72, ecrins), false);
    });
    const carre = { id: 'X', nom: 'Test', url: 'u', hauteurM: 1000, bbox: [45, 6, 45.1, 6.1],
        polygones: [[[[45, 6], [45.1, 6], [45.1, 6.1], [45, 6.1], [45, 6]]]] };
    test('traversée détectée avec début et fin', () => {
        const t = traverseesBranche({ lat: 45.05, lon: 5.9 }, { lat: 45.05, lon: 6.2 }, [carre]);
        assert.equal(t.length, 1);
        assert.ok(t[0].debutM > 7000 && t[0].debutM < 8500 && t[0].finM > 15000 && t[0].finM < 16500, `${t[0].debutM}-${t[0].finM}`);
        assert.deepEqual(traverseesBranche({ lat: 44.9, lon: 5.9 }, { lat: 44.9, lon: 6.2 }, [carre]), []);
    });
    test('conflit sous relief + 1 000 m', async () => {
        const legs = [{ from: { lat: 45.05, lon: 5.9 }, to: { lat: 45.05, lon: 6.2 }, altFt: 8000 }];
        const r = await evaluerParcs(legs, { load: async () => [carre], elevations: async pts => pts.map(() => 1500) });
        const t = r.legs[0].traversees[0];
        assert.equal(t.solFt, 4921);
        assert.equal(t.altMiniFt, altitudeMiniFt(4921, 1000));
        assert.equal(t.conflit, true);
        assert.equal(r.conflits.length, 1);
        const r2 = await evaluerParcs([{ ...legs[0], altFt: 8300 }], { load: async () => [carre], elevations: async pts => pts.map(() => 1500) });
        assert.equal(r2.conflits.length, 0);
    });
});
