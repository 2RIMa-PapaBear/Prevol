import test from 'node:test';
import assert from 'node:assert/strict';
import { volName, dureeLisible, ligneVolHtml, toGpx, toKml, toG1000Csv, volDurMs, exportPts, deriveKinematics, derivableDt, bearingDeg, destPointM, flightVectorGeom, DERIVE_MAX_MS } from '../js/gps-vols.js';
const distM = (a, b) => {
    const rad = Math.PI / 180, R = 6371000;
    const s = Math.sin((b[0] - a[0]) * rad / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin((b[1] - a[1]) * rad / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
};

const VOL = {
    id: Date.UTC(2026, 8, 9, 14, 30),
    pts: [
        { t: Date.UTC(2026, 8, 9, 14, 30, 0), lat: 48.769, lon: 2.105, alt: 200, spd: 12.5, hdg: 90.0 },
        { t: Date.UTC(2026, 8, 9, 14, 31, 0), lat: 48.800, lon: 2.160, alt: 350, spd: 51.4, hdg: 78.3 },
    ],
};

test('volName : horodatage lisible AAAAMMJJ-HHMM (heure locale)', () => {
    const d = new Date(VOL.id);
    const p = (n) => String(n).padStart(2, '0');
    const attendu = 'vol-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
    assert.equal(volName(VOL), attendu);
});

test('Audit 23/12, C-13 : la ligne d’un vol donne sa date et sa durée, sans insérer de balise reçue', () => {
    const t = { dureeVol: 'vol', dureeSuivi: 'suivi', volTrace: 'Voir', volSuppr: 'Supprimer' };
    const d = new Date(VOL.id), p = (n) => String(n).padStart(2, '0');
    const ligne = ligneVolHtml(VOL, t);
    assert.ok(ligne.startsWith(`<div class="gps-vol-row" data-id="${VOL.id}">`));
    assert.ok(ligne.includes(`<b>${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}</b>`));
    assert.ok(ligne.includes('suivi 1 min · 2 pts'));
    assert.ok(ligneVolHtml({ ...VOL, flightStartT: VOL.pts[1].t - 3_720_000 }, t).includes('vol 1h02 · 2 pts'));
    assert.ok(ligneVolHtml({ ...VOL, pts: [] }, t).includes('suivi — · 0 pts'));
    assert.deepEqual([/ active"/.test(ligne), / active"/.test(ligneVolHtml(VOL, t, true))], [false, true]);
    const hostile = ligneVolHtml({ ...VOL, id: '1"><b>faux</b>' }, t);
    assert.ok(hostile.includes('data-id="1&quot;&gt;&lt;b&gt;faux&lt;/b&gt;"'));
    assert.equal(hostile.match(/<b>/g).length, ligne.match(/<b>/g).length);
});

test('dureeLisible : heures et minutes, tiret si la durée manque', () => {
    assert.deepEqual([0, -5, NaN, undefined, 59_999, 60_000, 3_600_000, 5_430_000].map(dureeLisible), ['—', '—', '—', '—', '0 min', '1 min', '1h00', '1h30']);
});

test('toGpx : trkpts avec ele/time/speed/course', () => {
    const g = toGpx(VOL);
    assert.ok(g.includes('<gpx version="1.1"'));
    assert.ok(g.includes('lat="48.769000" lon="2.105000"'));
    assert.ok(g.includes('<ele>200.0</ele>'));
    assert.ok(g.includes('<speed>12.5</speed>'));
    assert.ok(g.includes('<course>78.3</course>'));
    assert.ok(g.includes('<time>2026-09-09T14:31:00.000Z</time>'));
    assert.equal((g.match(/<trkpt /g) || []).length, 2);
});

test('toKml : gx:Track absolu, heure + altitude + vitesse par point', () => {
    const k = toKml(VOL);
    assert.ok(k.includes('<kml'));
    assert.ok(k.includes('xmlns:gx="http://www.google.com/kml/ext/2.2"'));
    assert.ok(k.includes('<gx:Track>'));
    assert.ok(k.includes('<altitudeMode>absolute</altitudeMode>'));
    assert.ok(k.includes('<gx:coord>2.105000 48.769000 200.0</gx:coord>'));
    assert.ok(k.includes('<gx:coord>2.160000 48.800000 350.0</gx:coord>'));
    assert.ok(k.includes('<when>2026-09-09T14:30:00.000Z</when>'));
    assert.ok(k.includes('<gx:SimpleArrayData name="speed">'));
    assert.ok(k.includes('<gx:value>12.5</gx:value>'));
    assert.ok(k.includes('<gx:value>51.4</gx:value>'));
});

test('volDurMs : dernier point − départ de session', () => {
    assert.equal(volDurMs(VOL), 60000);
    assert.equal(volDurMs({ id: 5, pts: [] }), 0);
});
test('exportPts : retire les points immobiles, garde premier + dernier', () => {
    const pts = [
        { t: 0, lat: 47.60, lon: -2.77, alt: 100, spd: 0.1 },
        { t: 1000, lat: 47.60, lon: -2.77, alt: 100, spd: 0.2 },
        { t: 2000, lat: 47.605, lon: -2.775, alt: 100, spd: null },
        { t: 3000, lat: 47.610, lon: -2.780, alt: 900, spd: 45 },
        { t: 4000, lat: 47.6101, lon: -2.7801, alt: 100, spd: 0.0 },
        { t: 5000, lat: 47.6101, lon: -2.7801, alt: 100, spd: 0.1 },
    ];
    const f = exportPts(pts);
    assert.equal(f.length, 4);
    assert.equal(f[0], pts[0], 'premier point conservé');
    assert.equal(f[f.length - 1], pts[pts.length - 1], 'dernier point conservé');
    assert.ok(!f.includes(pts[1]) && !f.includes(pts[4]), 'points immobiles retirés');
    assert.equal((toGpx({ id: VOL.id, pts }).match(/<trkpt /g) || []).length, 4);
    const kml4 = toKml({ id: VOL.id, pts });
    assert.equal((kml4.match(/<gx:coord>/g) || []).length, 4);
    const arr = (n) => (kml4.split(`<gx:SimpleArrayData name="${n}">`)[1] || '').split('</gx:SimpleArrayData>')[0];
    assert.equal((arr('speed').match(/<gx:value>/g) || []).length, 4, 'vitesses alignées point à point');
    assert.equal((arr('vs').match(/<gx:value>/g) || []).length, 4, 'varios alignés point à point');
    assert.deepEqual(exportPts([]), []);
});
test('toGpx/toKml : vario dérivé, précision GPS, route prévue', () => {
    const vol = {
        id: VOL.id,
        pts: [
            { t: VOL.pts[0].t, lat: 48.769, lon: 2.105, alt: 200, spd: 12.5, hdg: 90, acc: 12 },
            { t: VOL.pts[1].t, lat: 48.800, lon: 2.160, alt: 350, spd: 51.4, hdg: 78.3, acc: 9 },
        ],
    };
    const route = [
        { name: 'LFRV', lat: 47.60, lon: -2.70 },
        { name: 'LFEQ', lat: 48.55, lon: -4.28 },
    ];
    const g = toGpx(vol, route);
    assert.ok(g.includes('<mfr:vs>2.5</mfr:vs>'), 'vario dérivé');
    assert.ok(g.includes('<mfr:accuracy>12</mfr:accuracy>'), 'précision GPS');
    assert.ok(g.includes('<wpt lat="47.600000" lon="-2.700000"><name>LFRV</name></wpt>'));
    assert.ok(g.includes('<wpt lat="48.550000" lon="-4.280000"><name>LFEQ</name></wpt>'));
    assert.ok(g.indexOf('<wpt ') < g.indexOf('<trk>'), 'wpt avant trk (schéma GPX)');
    assert.ok(!toGpx(VOL).includes('mfr:accuracy'));
    const k = toKml(vol, route, '(prévu)');
    assert.ok(k.includes('<gx:SimpleArrayData name="vs">'), 'vario en tableau KML');
    assert.ok(k.includes('(prévu)'), 'libellé route prévue');
    assert.ok(k.includes('fff8bd38'), 'ligne bleue route');
    assert.ok(k.includes('<LineString><coordinates>-2.700000,47.600000,0 -4.280000,48.550000,0'), 'coordonnées route');
});

test('toG1000Csv : structure authentique (prologue + 70 colonnes, unités G1000)', async () => {
    const stub = new Map();
    globalThis.localStorage = {
        getItem: k => (stub.has(k) ? stub.get(k) : null),
        setItem: (k, v) => stub.set(k, String(v)),
        removeItem: k => stub.delete(k),
    };
    const fleetMod = await import('../js/aircraft-fleet.js');
    const ac = fleetMod.addAircraft({ name: 'QA2', registration: 'F-QA02', type: 'WT9-LSA', groundRoll: 150, fiftyFt: 400, safetyMargin: 10 });
    fleetMod.setActiveAircraft(ac.id);
    const c = toG1000Csv(VOL);
    assert.ok(c.includes('airframe_name="WT9-LSA"'), 'nom avion actif dans le prologue');
    const lines = c.trimEnd().split('\n');
    assert.equal(lines.length, 5, 'prologue×3 + 2 points');
    assert.ok(lines[0].startsWith('#airframe_info,'), 'ligne airframe');
    assert.ok(/system_id="[0-9]{1,9}"/.test(lines[0]), 'system_id présent (exigé par flysto)');
    assert.ok(lines[1].startsWith('#yyy-mm-dd,'), 'ligne unités');
    assert.ok(lines[2].startsWith('  Lcl Date,'), 'en-tête 70 colonnes');
    const hdr = lines[2].split(',').map(s => s.trim());
    assert.equal(hdr.length, 70, 'largeur G1000 réelle');
    assert.ok(hdr.includes('E1 CHT6') && hdr.includes('E1 TIT1'), 'colonnes moteur réelles');
    for (const l of lines.slice(3)) assert.equal(l.split(',').length, 70, 'lignes alignées');
    const at = (l, n) => l.split(',').map(s => s.trim())[hdr.indexOf(n)];
    assert.equal(at(lines[3], 'Lcl Date'), new Date(VOL.pts[0].t).toISOString().slice(0, 10));
    assert.match(at(lines[3], 'UTCOfst'), /^[+-]\d{2}:\d{2}$/, 'décalage UTC signé');
    assert.equal(at(lines[3], 'Latitude'), '48.7690000', '7 décimales');
    assert.equal(at(lines[3], 'AltMSL'), '656.2', '200 m → pieds');
    assert.equal(at(lines[3], 'GndSpd'), '24.30', '12,5 m/s → nœuds');
    assert.equal(at(lines[3], 'VSpd'), '492.13', 'vario 2,5 m/s → pieds/min');
    assert.equal(at(lines[3], 'VSpdG'), '492.13');
    assert.equal(at(lines[3], 'TRK'), '90.0');
    assert.equal(at(lines[3], 'HSIS'), 'GPS');
    assert.equal(at(lines[3], 'GPSfix'), '3D');
    assert.equal(at(lines[3], 'E1 RPM'), '', 'colonne moteur vide');
    const vPark = { id: VOL.id, pts: [...VOL.pts, { t: VOL.pts[1].t + 60000, lat: 48.800, lon: 2.160, alt: 350, spd: 0.0 }] };
    assert.equal(toG1000Csv(vPark).trimEnd().split('\n').length, 6, 'stationnaire final conservé (3+3)');
});
test('toGpx/toKml portent le type + immatriculation de l avion actif', async () => {
    const stub = new Map();
    globalThis.localStorage = {
        getItem: (k) => (stub.has(k) ? stub.get(k) : null),
        setItem: (k, v) => stub.set(k, String(v)),
        removeItem: (k) => stub.delete(k),
    };
    const fleetMod = await import('../js/aircraft-fleet.js');
    const ac = fleetMod.addAircraft({ name: 'QA', registration: 'F-QA01', type: 'WT9-LSA', groundRoll: 150, fiftyFt: 400, safetyMargin: 10 });
    fleetMod.setActiveAircraft(ac.id);
    const g = toGpx(VOL), k = toKml(VOL);
    assert.ok(g.includes('<metadata><name>WT9-LSA · F-QA01</name></metadata>'), 'metadata GPX');
    assert.ok(g.includes('<desc>WT9-LSA · F-QA01</desc>'), 'desc GPX');
    assert.ok(/<name>F-QA01 · vol-\d{8}-\d{4}<\/name>/.test(g), 'nom de trace préfixé immat');
    assert.ok(/<name>F-QA01 · vol-\d{8}-\d{4}<\/name>/.test(k), 'nom KML préfixé immat');
    // Depuis l'audit du 06/12/2026, la description KML ajoute la note sur la hauteur ellipsoïdale du GPS.
    assert.ok(k.includes('<description>WT9-LSA · F-QA01 · Altitudes : hauteur GPS'), 'description KML');
    assert.equal((g.match(/<trkpt /g) || []).length, 2);
});
test('deriveKinematics : vitesse + cap dérivés entre fixations proches', () => {
    const est = deriveKinematics({ ll: [48.769, 2.105], t: 0 }, { ll: [48.769, 2.110], t: 5000 });
    assert.ok(est, 'dérivation valide à 5 s d écart');
    assert.ok(Math.abs(est.spdMs - 73.3) < 0.3, '≈ 366,5 m / 5 s = 73,3 m/s');
    assert.ok(Math.abs(est.hdg - 90) < 0.2, 'cap est ≈ 090°');
    const nord = deriveKinematics({ ll: [48.769, 2.105], t: 0 }, { ll: [48.770, 2.105], t: 2000 });
    assert.ok(Math.abs(nord.spdMs - 55.6) < 0.3, '≈ 111,2 m / 2 s = 55,6 m/s');
    assert.ok(Math.abs(nord.hdg) < 0.2 || Math.abs(nord.hdg - 360) < 0.2, 'cap nord ≈ 000°');
    const sud = deriveKinematics({ ll: [48.770, 2.105], t: 0 }, { ll: [48.769, 2.105], t: 2000 });
    assert.ok(Math.abs(sud.hdg - 180) < 0.2, 'cap sud ≈ 180°');
});

test('deriveKinematics : fenêtre de validité 10 s — au-delà, null (fiche 13)', () => {
    const A = { ll: [48.769, 2.105], t: 0 }, B = { ll: [48.769, 2.110], t: 0 };
    assert.equal(deriveKinematics(A, { ...B, t: 30000 }), null, 'coupure 30 s → dérivation invalidée');
    assert.equal(deriveKinematics(A, { ...B, t: 120000 }), null, 'coupure 2 min → invalidée');
    assert.ok(deriveKinematics(A, { ...B, t: DERIVE_MAX_MS }), 'borne haute incluse');
    assert.equal(deriveKinematics(A, { ...B, t: DERIVE_MAX_MS + 1 }), null, 'borne haute + 1 ms → invalide');
    assert.equal(deriveKinematics(A, { ...B, t: 0 }), null, 'dt = 0 → null');
    assert.equal(deriveKinematics({ ll: A.ll, t: 5000 }, { ...B, t: 5000 }), null);
    assert.equal(deriveKinematics(null, { ll: A.ll, t: 1000 }), null);
    assert.equal(derivableDt(5000), true);
    assert.equal(derivableDt(0), false);
    assert.equal(derivableDt(-200), false);
    assert.equal(derivableDt(NaN), false);
    assert.equal(derivableDt(null), false);
});

test('bearingDeg : caps cardinaux exacts', () => {
    const O = [48.769, 2.105];
    const d = 0.01;
    assert.ok(Math.abs(bearingDeg(O, [O[0] + d, O[1]])) < 0.01, 'nord → 0°');
    assert.ok(Math.abs(bearingDeg(O, [O[0], O[1] + d]) - 90) < 0.01, 'est → 90°');
    assert.ok(Math.abs(bearingDeg(O, [O[0] - d, O[1]]) - 180) < 0.01, 'sud → 180°');
    assert.ok(Math.abs(bearingDeg(O, [O[0], O[1] - d]) - 270) < 0.01, 'ouest → 270°');
});
test('destPointM : points cardinaux à distance exacte', () => {
    const O = [48.769, 2.105];
    const nord = destPointM(O, 0, 10000);
    assert.ok(Math.abs(distM(O, nord) - 10000) < 2, 'distance conservée (nord)');
    assert.ok(Math.abs(nord[0] - O[0] - 10000 / 6371000 * 180 / Math.PI) < 1e-6, 'Δlat = δ/R (nord)');
    assert.ok(Math.abs(nord[1] - O[1]) < 1e-6, 'longitude inchangée vers le nord');
    const est = destPointM(O, 90, 10000);
    assert.ok(Math.abs(distM(O, est) - 10000) < 2, 'distance conservée (est)');
    assert.ok(Math.abs(est[0] - O[0]) < 1e-4, 'latitude inchangée vers l est');
    assert.ok(est[1] > O[1], 'longitude croissante vers l est');
    const p = destPointM(O, 120, 25000);
    const retour = bearingDeg(p, O);
    assert.ok(Math.abs(retour - 300) < 0.5, `cap retour ${retour.toFixed(2)}° ≈ 300° (convergence incluse)`);
    assert.ok(Math.abs(distM(O, destPointM(O, -90, 5000)) - 5000) < 2, 'cap −90° ≡ ouest');
});

test('flightVectorGeom : axe = vitesse × 5 min dans le cap, 5 graduations/minute', () => {
    const O = [48.769, 2.105];
    const g = flightVectorGeom(O, 90, 51.4444);
    assert.ok(g, 'vitesse valide → géométrie');
    const total = 51.4444 * 5 * 60;
    assert.ok(Math.abs(distM(g.axis[0], g.axis[1]) - total) < 3, `axe ≈ ${(total / 1000).toFixed(1)} km`);
    assert.equal(g.axis[0], O, 'l axe part de la position avion');
    assert.ok(g.axis[1][0] > O[0] - 5e-4 && g.axis[1][0] < O[0] + 5e-4, 'cap est → latitude quasi constante');
    assert.ok(g.axis[1][1] > O[1], 'cap est → l axe part vers l est');
    assert.equal(g.ticks.length, 5, 'une graduation par minute (5 max)');
    g.ticks.forEach((tk, i) => {
        const min = i + 1;
        const centre = [(tk[0][0] + tk[1][0]) / 2, (tk[0][1] + tk[1][1]) / 2];
        assert.ok(Math.abs(distM(O, centre) - 51.4444 * min * 60) < 3, `graduation ${min} min à vitesse × ${min} min`);
        assert.ok(Math.abs(tk[0][1] - tk[1][1]) < 1e-6, `graduation ${min} : longitude constante (perpendiculaire)`);
        const longM = distM(tk[0], tk[1]);
        const attendu = (min === 5 ? 2 : 1) * total * 0.015 * 2;
        assert.ok(Math.abs(longM - attendu) < 1, `graduation ${min} : ${min === 5 ? 'double (repère 5 min)' : 'taille normale'}`);
    });
    const g310 = flightVectorGeom(O, 310, 30);
    const perp = bearingDeg(g310.ticks[2][0], g310.ticks[2][1]);
    const ecart = [((310 + 90) % 360), ((310 + 90 + 180) % 360)].map(c => {
        let d2 = Math.abs(perp - c); return Math.min(d2, 360 - d2);
    });
    assert.ok(Math.min(...ecart) < 0.5, `graduation perpendiculaire au cap 310° (lu ${perp.toFixed(1)}°)`);
});

test('flightVectorGeom : vitesse inutilisable → null ; longueur proportionnelle à la vitesse', () => {
    const O = [48.769, 2.105];
    assert.equal(flightVectorGeom(O, 90, 0), null, 'vitesse nulle → pas de vecteur');
    assert.equal(flightVectorGeom(O, 90, -5), null, 'vitesse négative → pas de vecteur');
    assert.equal(flightVectorGeom(O, 90, NaN), null, 'vitesse NaN → pas de vecteur');
    assert.equal(flightVectorGeom(O, 90, null), null, 'vitesse absente → pas de vecteur');
    const l = (spd) => distM(O, flightVectorGeom(O, 65, spd).axis[1]);
    assert.ok(Math.abs(l(28.29) / l(56.58) - 0.5) < 0.001, 'vitesse doublée → longueur doublée');
});

test('toKml : les noms de la route (points libres, libellé) sont échappés, le KML reste du XML valide', () => {
    const route = [{ name: 'LFRN', lat: 48.07, lon: -1.73 }, { name: 'A&B <lac>', lat: 48.2, lon: -1.5 }];
    const k = toKml(VOL, route, 'via R&D');
    assert.ok(k.includes('<name>LFRN-A&amp;B &lt;lac&gt; via R&amp;D</name>'));
    assert.ok(!/&(?!amp;|lt;|gt;|quot;|apos;|#)/.test(k));
});

test('gps-vols.js reste un module métier sans DOM : le téléchargement des fichiers est dans gps.js', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../js/gps-vols.js', import.meta.url), 'utf8');
    assert.ok(!/\bdocument\.|\bwindow\.|createObjectURL/.test(src));
    const ui = readFileSync(new URL('../js/gps.js', import.meta.url), 'utf8');
    assert.match(ui, /function download\(name, content, mime\)/);
});
