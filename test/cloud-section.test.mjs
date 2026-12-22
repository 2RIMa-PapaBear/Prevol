import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { texteBaseNuage } from '../js/cloud-section.js';
import { accelererHorloge } from './aide-horloge.mjs';
// Relances et espacement des requêtes : attentes écoulées en temps virtuel.
accelererHorloge();
import {
    fetchCloudSection, sampleProfilePoints, coverOpacity, coverOkta, coverClass, cloudTopFt, chartCeilingFt,
    interpLevelValue, windAtAltitude, cloudBaseFt, cloudBaseColor, _clearCache,
} from '../js/cloud-section.js';
describe('sampleProfilePoints', () => {
    const pts = n => Array.from({ length: n }, (_, i) => ({
        lat: 48 + i * 0.01, lon: 2 + i * 0.01, frac: n > 1 ? i / (n - 1) : 0, elevFt: 100,
    }));

    test('moins de 2 points → null', () => {
        assert.equal(sampleProfilePoints([]), null);
        assert.equal(sampleProfilePoints(pts(1)), null);
        assert.equal(sampleProfilePoints(null), null);
    });

    test('profil court : tous les points, dans l\'ordre', () => {
        assert.deepEqual(sampleProfilePoints(pts(10)), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    });

    test('profil long : borné, PREMIER et DERNIER toujours gardés', () => {
        const idx = sampleProfilePoints(pts(200));
        assert.ok(idx.length <= 16, 'plafond MAX_SAMPLES');
        assert.equal(idx[0], 0, 'départ');
        assert.equal(idx[idx.length - 1], 199, 'arrivée');
        for (let i = 1; i < idx.length; i++) assert.ok(idx[i] > idx[i - 1], 'strictement croissant');
    });
});
describe('coverOpacity / cloudTopFt', () => {
    test('opacité : bruit < 10 % invisible, puis 0,10 → 0,72 linéaire', () => {
        assert.equal(coverOpacity(0), 0);
        assert.equal(coverOpacity(9.9), 0);
        assert.equal(coverOpacity(10), 0.10);
        assert.equal(coverOpacity(55), 0.41);
        assert.equal(coverOpacity(100), 0.72);
        assert.equal(coverOpacity(150), 0.72, 'borné à 100');
        assert.equal(coverOpacity(NaN), 0);
        assert.equal(coverOpacity(null), 0);
    });

    test('cloudTopFt : sommet des couches au-dessus du seuil, 0 sinon', () => {
        const sec = {
            samples: [
                { levels: [{ hPa: 850, altFt: 4800, cover: 90 }, { hPa: 700, altFt: 9900, cover: 12 }] },
                { levels: [{ hPa: 700, altFt: 10000, cover: 60 }] },
            ],
        };
        assert.equal(cloudTopFt(sec, 15), 10000, '12 % sous le seuil ignoré, 60 % retenu');
        assert.equal(cloudTopFt(sec, 15) > 0, true);
        assert.equal(cloudTopFt(sec, 90), 4800);
        assert.equal(cloudTopFt({ samples: [{ levels: [{ altFt: 5000, cover: 5 }] }] }), 0);
        assert.equal(cloudTopFt(null), 0);
        assert.equal(cloudTopFt({ samples: [] }), 0);
    });

    test('coverOkta : % → oktas 0-8 (langage FEW/SCT/BKN/OVC)', () => {
        assert.equal(coverOkta(0), 0);
        assert.equal(coverOkta(12.5), 1, 'FEW');
        assert.equal(coverOkta(25), 2, 'FEW');
        assert.equal(coverOkta(40), 3, 'SCT');
        assert.equal(coverOkta(60), 5, 'BKN');
        assert.equal(coverOkta(87.5), 7, 'BKN');
        assert.equal(coverOkta(100), 8, 'OVC');
        assert.equal(coverOkta(150), 8, 'borné');
        assert.equal(coverOkta(-20), 0, 'borné');
        assert.equal(coverOkta(NaN), 0);
        assert.equal(coverOkta(null), 0);
    });

    test('coverClass : % → FEW/SCT/BKN/OVC (null sous 1 okta)', () => {
        assert.equal(coverClass(5), null, 'négligeable');
        assert.equal(coverClass(20), 'FEW');
        assert.equal(coverClass(40), 'SCT');
        assert.equal(coverClass(70), 'BKN');
        assert.equal(coverClass(100), 'OVC');
        assert.equal(coverClass(NaN), null);
        assert.equal(coverClass(null), null);
    });

    test('chartCeilingFt : nuages plafonnés à 2× l\'altitude de vol (règle pilote 24/10)', () => {
        assert.equal(chartCeilingFt(1000, 2000, 13800), 4000);
        assert.equal(chartCeilingFt(1000, 2000, 3000), 3700);
        assert.equal(chartCeilingFt(2600, 5500, 0), 6700);
        assert.equal(chartCeilingFt(9000, 2000, 13800), 10900);
        assert.equal(chartCeilingFt(1000, 0, 5000), 1300);
    });
});
describe('vent / température / base au niveau de vol', () => {
    const levels = [
        { hPa: 1000, altFt: 400, cover: 90, tempC: 15, windKt: 10, windDir: 180 },
        { hPa: 925, altFt: 2400, cover: 70, tempC: 10, windKt: 20, windDir: 200 },
        { hPa: 850, altFt: 4800, cover: 20, tempC: 5, windKt: 30, windDir: 220 },
    ];

    test('interpLevelValue : bornes et interpolation linéaire', () => {
        assert.equal(interpLevelValue(levels, 0, 'tempC'), 15, 'sous le plus bas niveau → valeur du bas');
        assert.equal(interpLevelValue(levels, 4800, 'tempC'), 5);
        assert.equal(interpLevelValue(levels, 20000, 'tempC'), 5, 'au-dessus → valeur du haut');
        assert.equal(interpLevelValue(levels, 1400, 'tempC'), 12.5, 'mi-distance 400-2400');
        assert.equal(interpLevelValue(levels, 1400, 'cover'), 80);
        assert.equal(interpLevelValue([], 1000, 'tempC'), null);
        assert.equal(interpLevelValue(null, 1000, 'tempC'), null);
        assert.equal(interpLevelValue([{ altFt: 1000 }], 1000, 'tempC'), null, 'clé absente → null');
    });

    test('windAtAltitude : interpolation en u/v (jamais les degrés), direction FROM', () => {
        const eq = [
            { altFt: 400, windKt: 10, windDir: 180 },
            { altFt: 2400, windKt: 10, windDir: 200 },
            { altFt: 4800, windKt: 10, windDir: 220 },
        ];
        const w = windAtAltitude(eq, 1400);
        assert.equal(w.kt, 10);
        assert.equal(w.dirFrom, 190, 'mi-chemin 180°→200°');
        const ramp = [
            { altFt: 400, windKt: 10, windDir: 270 },
            { altFt: 2400, windKt: 30, windDir: 270 },
        ];
        assert.equal(windAtAltitude(ramp, 1400).kt, 20, 'force interpolée à iso-direction');
        const cross = windAtAltitude([
            { altFt: 1000, windKt: 20, windDir: 350 },
            { altFt: 3000, windKt: 20, windDir: 10 },
        ], 2000);
        assert.equal(cross.dirFrom, 0, '350°→10° passe par le nord, pas par 180°');
        assert.equal(cross.kt, 20);
        assert.equal(windAtAltitude([{ altFt: 1000 }], 1000), null, 'sans vent → null');
        assert.equal(windAtAltitude([], 1000), null);
        assert.equal(windAtAltitude(null, 1000), null);
    });

    test('Mesure METAR 23/10-06/11/2026 : cloudBaseFt prend le premier niveau dès 12,5 %, null sinon', () => {
        assert.equal(cloudBaseFt(levels), 400, '1000 hPa à 90 % = base');
        assert.equal(cloudBaseFt(levels, 80), 400);
        assert.equal(cloudBaseFt([
            { altFt: 400, cover: 10 },
            { altFt: 2400, cover: 40 },
        ]), 2400, 'sous 12,5 %, niveau ignoré : base = couche suivante');
        assert.equal(cloudBaseFt([{ altFt: 400, cover: 12.5 }, { altFt: 2400, cover: 90 }]), 400, 'dès 12,5 %, un niveau FEW fait la base');
        assert.equal(cloudBaseFt([{ altFt: 400, cover: 12 }]), null, 'sous le seuil : pas de base');
        assert.equal(cloudBaseFt([]), null);
        assert.equal(cloudBaseFt(null), null);
    });

    test('cloudBaseColor : vert haut → rouge bas', () => {
        assert.equal(cloudBaseColor(700), '#dc2626');
        assert.equal(cloudBaseColor(1499), '#dc2626');
        assert.equal(cloudBaseColor(1500), '#ea580c');
        assert.equal(cloudBaseColor(2900), '#ea580c');
        assert.equal(cloudBaseColor(3000), '#ca8a04');
        assert.equal(cloudBaseColor(4900), '#ca8a04');
        assert.equal(cloudBaseColor(5000), '#16a34a');
        assert.equal(cloudBaseColor(null), null);
    });
});
describe('fetchCloudSection — requête/décodage AROME', () => {
    const TIME = ['2026-10-24T10:00', '2026-10-24T11:00', '2026-10-24T12:00'];
    const NOW = Date.UTC(2026, 9, 24, 11, 30);
    let origNow;
    test.before(() => { origNow = Date.now; Date.now = () => NOW; });
    test.after(() => { Date.now = origNow; });
    const LOC = (levels) => {
        const hourly = { time: TIME };
        for (const [p, z, c10, c11, c12] of levels) {
            hourly[`cloud_cover_${p}hPa`] = [c10, c11, c12];
            hourly[`geopotential_height_${p}hPa`] = [z, z, z];
        }
        return { latitude: 0, longitude: 0, hourly };
    };
    const FT = 3.28084;
    const pts = (coords, elevFt = 100) => coords.map(([lat, lon], i) => ({
        lat, lon, frac: i / (coords.length - 1), elevFt,
    }));

    test('une seule requête multi-points, modèle AROME explicite, variables isobariques', async () => {
        _clearCache();
        const calls = [];
        const orig = globalThis.fetch;
        globalThis.fetch = async (url) => {
            calls.push(String(url));
            return { ok: true, status: 200, json: async () => [
                LOC([[1000, 150, 30, 60, 90], [850, 1500, 20, 50, 80]]),
                LOC([[950, 600, 10, 10, 10]]),
            ] };
        };
        try {
            const out = await fetchCloudSection(pts([[48.85, 2.35], [47.25, -1.55]]), { totalMinutes: 60 });
            assert.equal(calls.length, 1, 'une seule requête HTTP');
            assert.ok(calls[0].startsWith('https://api.open-meteo.com/v1/forecast?'), 'hôte open-meteo uniquement');
            assert.ok(calls[0].includes('models=meteofrance_arome_france'), 'modèle AROME France explicite');
            assert.ok(calls[0].includes('cloud_cover_1000hPa'), 'nébulosité isobarique');
            assert.ok(calls[0].includes('geopotential_height_1000hPa'), 'altitude vraie des surfaces');
            assert.ok(calls[0].includes('wind_speed_1000hPa'), 'vent au niveau (bande au niveau du vol)');
            assert.ok(calls[0].includes('temperature_925hPa'), 'température au niveau');
            assert.ok(calls[0].includes('timezone=UTC'));
            assert.ok(calls[0].includes('latitude=48.85,47.25'), 'points regroupés en une URL');

            assert.equal(out.samples.length, 2);
            const s0 = out.samples[0];
            assert.deepEqual(s0.levels.map(l => l.hPa), [1000, 850], 'triées par altitude croissante');
            assert.equal(s0.levels[0].altFt, Math.round(150 * FT));
            assert.equal(s0.levels[0].cover, 60);
            assert.equal(s0.levels[1].cover, 50);
            assert.equal(s0.frac, 0);
            assert.equal(out.samples[1].frac, 1);
        } finally {
            globalThis.fetch = orig;
        }
    });

    test('ETA : totalMinutes réparti le long de la route — extrémités à des créneaux différents', async () => {
        _clearCache();
        const orig = globalThis.fetch;
        globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => LOC([[850, 1500, 10, 20, 30]]) });
        try {
            const zero = await fetchCloudSection(pts([[48.9, 2.0], [48.9, 2.0]]), { totalMinutes: 0 });
            assert.equal(zero.samples[0].levels[0].cover, 20, 'frac 0 à NOW → créneau 11:00');
            const long = await fetchCloudSection(pts([[48.91, 2.0], [48.91, 2.1]]), { totalMinutes: 90 });
            assert.equal(long.samples[0].levels[0].cover, 20, 'frac 0 → 11:30 → 11:00');
            assert.equal(long.samples[1].levels[0].cover, 30, 'frac 1 → 13:00 → créneau 12:00 (borne)');
        } finally {
            globalThis.fetch = orig;
        }
    });

    test('niveau absent (null) et niveau extrapolé SOUS le relief : écartés', async () => {
        _clearCache();
        const orig = globalThis.fetch;
        globalThis.fetch = async () => ({
            ok: true, status: 200,
            json: async () => LOC([[1000, 100, 80, 80, 80], [850, 1500, 70, 70, 70], [700, 3000, 40, 40, 40]]),
        });
        try {
            const out = await fetchCloudSection(pts([[45.9, 7.0], [45.91, 7.01]], 5000), { totalMinutes: 0 });
            assert.ok(out, 'section non nulle');
            const lvs = out.samples[0].levels;
            assert.deepEqual(lvs.map(l => l.hPa), [700], '1000/850 hPa sous le relief filtrés');
        } finally {
            globalThis.fetch = orig;
        }
    });

    test('une location sans donnée est omise, les autres gardées', async () => {
        _clearCache();
        const orig = globalThis.fetch;
        globalThis.fetch = async () => ({
            ok: true, status: 200,
            json: async () => [LOC([[850, 1500, 10, 20, 30]]), { hourly: { time: [] } }],
        });
        try {
            const out = await fetchCloudSection(pts([[48.1, 2.1], [48.2, 2.2]]), { totalMinutes: 0 });
            assert.equal(out.samples.length, 1, 'seul le point décodé survit');
            assert.equal(out.samples[0].frac, 0);
        } finally {
            globalThis.fetch = orig;
        }
    });

    test('doublon de point (même clé) : une seule location demandée ; cache : zéro requête', async () => {
        _clearCache();
        const calls = [];
        const orig = globalThis.fetch;
        globalThis.fetch = async (url) => {
            calls.push(String(url));
            return { ok: true, status: 200, json: async () => LOC([[850, 1500, 10, 20, 30]]) };
        };
        try {
            const P = [[48.3, 2.3], [48.31, 2.31], [48.3, 2.3]];
            const first = await fetchCloudSection(pts(P), { totalMinutes: 0 });
            assert.equal(calls.length, 1);
            assert.equal(first.samples.length, 3, 'réponse alignée sur l\'entrée (doublon répété)');
            await fetchCloudSection(pts(P), { totalMinutes: 0 });
            assert.equal(calls.length, 1, 'cache session sans nouvelle requête');
        } finally {
            globalThis.fetch = orig;
        }
    });

    test('échec réseau / profil vide : null, sans exception', async () => {
        _clearCache();
        const orig = globalThis.fetch;
        globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
        try {
            assert.equal(await fetchCloudSection(pts([[48.4, 2.4], [48.5, 2.5]]), { totalMinutes: 0 }), null);
        } finally {
            globalThis.fetch = orig;
        }
        assert.equal(await fetchCloudSection([]), null);
        assert.equal(await fetchCloudSection([{ lat: 1, lon: 2, frac: 0, elevFt: 0 }]), null);
    });

    test('couverture bornée 0-100 (valeurs aberrantes tolérées)', async () => {
        _clearCache();
        const orig = globalThis.fetch;
        const raw = LOC([[850, 1500, 0, 0, 0]]);
        raw.hourly.cloud_cover_850hPa = [-20, 150, 0];
        globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => [raw] });
        try {
            const out = await fetchCloudSection(pts([[48.6, 2.6], [48.61, 2.61]]), { totalMinutes: 0 });
            assert.equal(out.samples[0].levels[0].cover, 100, '150 % lu au créneau 11:00 → clampé à 100');
        } finally {
            globalThis.fetch = orig;
        }
    });

    test('vent/température décodés aux 3 niveaux bas (km/h → kt)', async () => {
        _clearCache();
        const loc = LOC([[1000, 150, 30, 30, 30], [925, 700, 30, 30, 30]]);
        loc.hourly.temperature_1000hPa = [14, 14, 14];
        loc.hourly.temperature_925hPa = [11, 11, 11];
        loc.hourly.wind_speed_1000hPa = [18.52, 18.52, 18.52];
        loc.hourly.wind_speed_925hPa = [37.04, 37.04, 37.04];
        loc.hourly.wind_direction_1000hPa = [270, 270, 270];
        loc.hourly.wind_direction_925hPa = [280, 280, 280];
        const orig = globalThis.fetch;
        globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => [loc] });
        try {
            const out = await fetchCloudSection(pts([[48.7, 2.7], [48.71, 2.71]]), { totalMinutes: 0 });
            const lvs = out.samples[0].levels;
            assert.equal(lvs[0].windKt, 10, '18,52 km/h → 10 kt');
            assert.equal(lvs[0].windDir, 270);
            assert.equal(lvs[0].tempC, 14);
            assert.equal(lvs[1].windKt, 20, '37,04 km/h → 20 kt');
            assert.equal(lvs[1].tempC, 11);
        } finally {
            globalThis.fetch = orig;
        }
    });
});

import { couchesNuageuses } from '../js/elevation-chart.js';
import { test as t2 } from 'node:test';
import assertB from 'node:assert/strict';
t2('couches nuageuses du profil : une par niveau, numérotées de bas en haut', () => {
    const samples = [
        { levels: [{ hPa: 850, altFt: 5000, cover: 90 }, { hPa: 925, altFt: 2500, cover: 20 }, { hPa: 700, altFt: 10000, cover: 5 }] },
        { levels: [{ hPa: 925, altFt: 2700, cover: 30 }] },
    ];
    const c = couchesNuageuses(samples);
    assertB.deepEqual(c.map(x => [x.n, x.hPa, x.altFt, x.cls]), [[1, 925, 2700, 'FEW'], [2, 850, 5000, 'BKN']]);
    assertB.deepEqual(couchesNuageuses([]), []);
});

import {
    familleColonne, groupesCb, nuagesHautsPresents, repartitionNuages, indexerNuages, niveauA,
} from '../js/cloud-section.js';
import { couchesVisibles } from '../js/elevation-chart.js';
const niveaux = (...covers) => covers.map((cover, i) => ({ hPa: 1000 - i * 50, altFt: 1000 + i * 1500, cover }));

t2('Estimation Prévol : sans instabilité et sur moins de 3 niveaux couverts, le nuage reste une couche', () => {
    const r = familleColonne({ levels: niveaux(90, 90, 10), cape: 0, showersMm: 0, weatherCode: 3 });
    assertB.equal(r.cb, false);
    assertB.deepEqual([...r.familles.values()], ['couche', 'couche', 'couche']);
});
t2('Estimation Prévol : épaisseur en air stable (cas réel LFPN-LFRM, CAPE 10 J/kg) : couche, ni développement ni CB', () => {
    const r = familleColonne({ levels: niveaux(40, 40, 40, 10, 40), cape: 10 });
    assertB.deepEqual([...new Set(r.familles.values())], ['couche']);
    assertB.equal(r.cb, false);
});
test('Estimation Prévol [R48] : CAPE de 200 J/kg ou averses de 0,1 mm : développement sur tous les niveaux', () => {
    assertB.equal(familleColonne({ levels: niveaux(20), cape: 199 }).familles.get(1000), 'couche');
    assertB.equal(familleColonne({ levels: niveaux(20), cape: 200 }).familles.get(1000), 'developpement');
    assertB.equal(familleColonne({ levels: niveaux(20), showersMm: 0.1 }).familles.get(1000), 'developpement');
});
test('Estimation Prévol [R47] : CB possible sur code orage, ou CAPE de 1000 J/kg avec 3 niveaux couverts', () => {
    for (const weatherCode of [95, 96, 97, 99]) assertB.equal(familleColonne({ levels: niveaux(10), weatherCode }).cb, true);
    assertB.equal(familleColonne({ levels: niveaux(40, 40, 40), cape: 1000 }).cb, true);
    assertB.equal(familleColonne({ levels: niveaux(40, 40, 40), cape: 999 }).cb, false);
    assertB.equal(familleColonne({ levels: niveaux(40, 40), cape: 3000 }).cb, false, 'instable sans épaisseur');
    assertB.equal(familleColonne({ levels: niveaux(40, 40, 10, 40), cape: 3000 }).cb, false, '3 niveaux non contigus');
    assertB.equal(familleColonne({ levels: niveaux(30, 30, 30), cape: 3000 }).cb, false, 'FEW à 30 % : pas couvert');
    assertB.equal(familleColonne({ levels: niveaux(40, 40, 40) }).cb, false, 'donnée absente : aucune alerte inventée');
    assertB.equal(familleColonne(null).cb, false);
});
t2('groupesCb : tronçons contigus, base au premier niveau couvert et sommet au plus haut niveau connu', () => {
    const cb = { levels: niveaux(10, 50, 50), weatherCode: 95 };
    const g = groupesCb([
        { frac: 0, ...cb }, { frac: 0.2, ...cb }, { frac: 0.4, levels: niveaux(10) }, { frac: 1, ...cb },
    ]);
    assertB.deepEqual(g.map(x => [x.frac, x.baseFt, x.sommetFt]), [[0.1, 2500, 4000], [1, 2500, 4000]]);
    assertB.deepEqual(groupesCb(null), []);
});
t2('nuagesHautsPresents : dès 12,5 % de nuages hauts sur un point de la route', () => {
    assertB.equal(nuagesHautsPresents([{ highCover: 12 }, { highCover: null }, {}]), false);
    assertB.equal(nuagesHautsPresents([{ highCover: 0 }, { highCover: 12.5 }]), true);
    assertB.equal(nuagesHautsPresents(null), false);
});
t2('repartitionNuages : la part de largeur occupée suit la couverture, OVC continu, positions stables', () => {
    const occupe = (c, W = 6000) => {
        const pos = new Uint8Array(W);
        for (const s of repartitionNuages(() => c, W, 925)) {
            for (let x = Math.floor(s.x); x < Math.min(W, s.x + s.w); x++) pos[x] = 1;
        }
        return pos.reduce((a, b) => a + b, 0) / W;
    };
    assertB.ok(Math.abs(occupe(0.2) - 0.2) < 0.07, `FEW ${occupe(0.2)}`);
    assertB.ok(Math.abs(occupe(0.45) - 0.45) < 0.07, `SCT ${occupe(0.45)}`);
    assertB.ok(Math.abs(occupe(0.7) - 0.7) < 0.07, `BKN ${occupe(0.7)}`);
    assertB.ok(occupe(1) > 0.99, `OVC ${occupe(1)}`);
    assertB.deepEqual(repartitionNuages(() => 0.1, 500, 925), [], 'sous 12,5 % : rien');
    assertB.deepEqual(repartitionNuages(() => 0.4, 500, 925), repartitionNuages(() => 0.4, 500, 925));
});
t2('niveauA : couverture et altitude interpolées, niveau absent d\'une colonne compté à 0 %', () => {
    const idx = indexerNuages([
        { frac: 0, levels: [{ hPa: 900, altFt: 3000, cover: 100 }, { hPa: 850, altFt: 5000, cover: 0 }] },
        { frac: 1, levels: [{ hPa: 850, altFt: 5200, cover: 40 }] },
    ]);
    assertB.equal(niveauA(idx, 900, 0.5).cover, 50);
    assertB.equal(niveauA(idx, 850, 0.5).altFt, 5100);
    assertB.equal(niveauA(idx, 850, 0).demiBasFt, 1000);
    assertB.equal(niveauA(idx, 700, 0.5), null);
    assertB.equal(niveauA([], 900, 0), null);
});
t2('couchesVisibles : seules les couches dans l\'échelle restent, avec leur numéro ; le zoom arrière les rend', () => {
    const c = couchesNuageuses([
        { levels: [{ hPa: 925, altFt: 2500, cover: 60 }, { hPa: 850, altFt: 5000, cover: 90 }, { hPa: 700, altFt: 10000, cover: 8 }] },
    ]);
    assertB.deepEqual(couchesVisibles(c, 0, 4000).map(x => x.n), [1]);
    assertB.deepEqual(couchesVisibles(c, 0, 6000).map(x => x.n), [1, 2]);
    assertB.deepEqual(couchesVisibles(c, 0, 20000).map(x => x.n), [1, 2], '8 % : jamais dessinée, donc jamais listée');
    assertB.deepEqual(couchesVisibles(null, 0, 1000), []);
});
t2('couches nuageuses : famille la plus développée rencontrée le long de la route', () => {
    const lv = [{ hPa: 925, altFt: 2500, cover: 60 }];
    assertB.equal(couchesNuageuses([{ levels: lv }, { levels: lv }])[0].famille, 'couche');
    assertB.equal(couchesNuageuses([{ levels: lv }, { levels: lv, cape: 500 }])[0].famille, 'developpement');
});
t2('fetchCloudSection : CAPE, code temps, averses et nuages hauts demandés et portés par chaque point', async () => {
    _clearCache();
    const NOW = Date.UTC(2026, 9, 24, 11, 0);
    const origNow = Date.now, orig = globalThis.fetch;
    Date.now = () => NOW;
    let url = '';
    globalThis.fetch = async (u) => {
        url = String(u);
        return { ok: true, status: 200, json: async () => ({ hourly: {
            time: ['2026-10-24T11:00'], cloud_cover_850hPa: [50], geopotential_height_850hPa: [1500],
            cape: [1200], weather_code: [95], showers: [0.4], cloud_cover_high: [30],
        } }) };
    };
    try {
        const pts = [{ lat: 49.1, lon: 3.1, frac: 0, elevFt: 100 }, { lat: 49.1, lon: 3.1, frac: 1, elevFt: 100 }];
        const s = (await fetchCloudSection(pts, { totalMinutes: 0 })).samples[0];
        assertB.ok(url.includes(',cape,weather_code,showers,cloud_cover_high'));
        assertB.deepEqual([s.cape, s.weatherCode, s.showersMm, s.highCover], [1200, 95, 0.4, 30]);
        const cache = (await fetchCloudSection(pts, { totalMinutes: 0 })).samples[0];
        assertB.equal(cache.cape, 1200, 'conservés par le cache');
    } finally {
        globalThis.fetch = orig;
        Date.now = origNow;
    }
});

describe('texteBaseNuage', () => {
    test('base des nuages à la centaine, séparateur de milliers comme la rangée « Base ft » de la 2D', () => {
        assert.equal(texteBaseNuage(2480), '2.500');
        assert.equal(texteBaseNuage(840), '800');
        assert.equal(texteBaseNuage(12340), '12.300');
    });
});
