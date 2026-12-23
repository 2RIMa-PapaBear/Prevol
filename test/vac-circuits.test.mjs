import { test } from 'node:test';
import { ok, equal } from 'node:assert/strict';
const closeTo = (actual, expected, delta, msg) => ok(Math.abs(actual - expected) <= delta,
    `${msg || 'closeTo'} : ${actual} ≉ ${expected} (±${delta})`);
import { readFileSync } from 'node:fs';
globalThis.indexedDB = undefined;
const { buildPatternPoints, getCircuitsFor, bandesMercator, cadreTourne } = await import('../js/vac-circuits.js');

const DATA = JSON.parse(readFileSync(new URL('../data/vac-circuits.json', import.meta.url), 'utf8'));
const SIA_RWY = JSON.parse(readFileSync(new URL('../data/sia-runways.json', import.meta.url), 'utf8')).items;

test('dataset : structure et AIRAC', () => {
    ok(DATA.schema === 1, 'schema v1');
    ok(/^\d{4}-\d{2}-\d{2}$/.test(DATA.airac || ''), 'cycle AIRAC daté');
    const calages = Object.values(DATA.items).map(ad => ad.calage?.airac).filter(Boolean);
    ok(calages.every(a => a <= DATA.airac), `en-tête AIRAC ${DATA.airac} antérieur à un calage`);
    ok(Object.keys(DATA.items || {}).length >= 1, 'au moins un terrain');
});

test('dataset : chaque circuit est cohérent avec les pistes SIA du terrain', () => {
    for (const [icao, ad] of Object.entries(DATA.items)) {
        // Cartes VAC de l'AIP belge (Belgique, Luxembourg) : calage seul, sans circuit ni piste dans la base SIA française.
        if (/^E[BL]/.test(icao) && !ad.patterns.length) continue;
        const rwys = SIA_RWY[icao];
        ok(Array.isArray(rwys) && rwys.length, `${icao} présent dans data/sia-runways.json`);
        for (const p of ad.patterns) {
            ok(/^\d{2}[LRC]?[T]?$/.test(String(p.qfu)), `${icao} QFU plausible : ${p.qfu}`);
            ok(p.sens === 'G' || p.sens === 'D' || p.sens === null, `${icao} ${p.qfu} sens ∈ G/D/null`);
            if (p.altFt != null && p.aalFt != null) {
                ok(p.altFt >= p.aalFt, `${icao} ${p.qfu} AMSL ≥ AAL`);
                ok(p.altFt <= 5000 && p.aalFt >= 100, `${icao} ${p.qfu} altitude plausible`);
            }
            ok(p.geo && p.geo.beyond > 0 && p.geo.offset > 0, `${icao} ${p.qfu} jambes positives`);
            ok(typeof p.verified === 'boolean', `${icao} ${p.qfu} statut verified explicite`);
            const rw = rwys.find(r => String(r.d).split('/').some(x => x.trim() === String(p.qfu).toUpperCase())
                || [r.t1?.id, r.t2?.id].some(x => String(x || '').toUpperCase() === String(p.qfu).toUpperCase()));
            ok(rw, `${icao} : le QFU ${p.qfu} existe bien sur une piste SIA`);
        }
    }
});

const LFRV_0422 = { t1: { id: '04', lat: 47.717942, lon: -2.724956 }, t2: { id: '22', lat: 47.728583, lon: -2.712083 }, len: 1530 };

test('buildPatternPoints : seuil servi selon le QFU + cap piste', () => {
    const g04 = buildPatternPoints({ qfu: '04', sens: 'G', geo: { beyond: 0.3, offset: 1 } }, LFRV_0422);
    ok(g04, 'circuit QFU 04 construit');
    equal(g04.servedId, '04');
    closeTo(g04.headingDeg, 39.1, 1.5, 'cap = axe piste SIA (39° vrai)');
    const g22 = buildPatternPoints({ qfu: '22', sens: 'G', geo: { beyond: 0.3, offset: 1 } }, LFRV_0422);
    equal(g22.servedId, '22');
    closeTo(g22.headingDeg, (g04.headingDeg + 180) % 360, 0.6, 'QFU opposés réciproques');
});

test('buildPatternPoints : main GAUCHE à gauche du cap, main DROITE à droite', () => {
    const geo = { beyond: 0.4, offset: 1 };
    for (const [qfu, rwy] of [['04', LFRV_0422], ['22', LFRV_0422]]) {
        const g = buildPatternPoints({ qfu, sens: 'G', geo }, rwy);
        const coslat = Math.cos(g.pts[0][0] * Math.PI / 180);
        const en = p => [(p[1] - g.pts[0][1]) * coslat * 60, (p[0] - g.pts[0][0]) * 60];
        const hdgRad = g.headingDeg * Math.PI / 180;
        const capVec = [Math.sin(hdgRad), Math.cos(hdgRad)];
        const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
        const trav = en(g.pts[2]);
        ok(cross(capVec, trav) > 0, `QFU ${qfu} main gauche : boîte à gauche du cap`);
        const gd = buildPatternPoints({ qfu, sens: 'D', geo }, rwy);
        const travD = en(gd.pts[2]);
        ok(cross(capVec, travD) < 0, `QFU ${qfu} main droite : boîte à droite du cap`);
    }
});

test('buildPatternPoints : dimensions (beyond × L, offset × L) respectées', () => {
    const g = buildPatternPoints({ qfu: '04', sens: 'G', geo: { beyond: 0.5, offset: 1.2 } }, LFRV_0422);
    const coslat = Math.cos(g.pts[0][0] * Math.PI / 180);
    const distNm = (a, b) => Math.hypot((b[1] - a[1]) * coslat * 60, (b[0] - a[0]) * 60);
    closeTo(distNm(g.pts[0], g.pts[1]), g.lenNm * 1.5, 0.05, 'vent debout = L + beyond×L');
    closeTo(distNm(g.pts[1], g.pts[2]), g.lenNm * 1.2, 0.05, 'travers = offset×L');
    ok(g.pts.length === 6, '6 points dans l\'ordre de vol');
});

test('buildPatternPoints : QFU absent de la piste → null', () => {
    equal(buildPatternPoints({ qfu: '09', sens: 'G', geo: { beyond: .4, offset: 1 } }, LFRV_0422), null);
    equal(buildPatternPoints(null, LFRV_0422), null);
});

test('getCircuitsFor : sans fetch en Node → null (repli silencieux)', async () => {
    equal(await getCircuitsFor('LFRV'), null);
});

test('bandesMercator : la page redressée tombe à la bonne latitude sur le fond Mercator', () => {
    const H = 2400, [sud, nord] = [50.4, 51.4];
    const bandes = bandesMercator(sud, nord, H);
    equal(bandes.reduce((t, b) => t + b[3], 0), H, 'toute la hauteur couverte');
    ok(Math.abs(bandes[0][0]) < 1e-6 && Math.abs(bandes.at(-1)[0] + bandes.at(-1)[1] - H) < 1e-6, 'bords conservés');
    const merc = la => Math.asinh(Math.tan(la * Math.PI / 180));
    for (const [sy, , y] of bandes) {
        const affichee = Math.atan(Math.sinh(merc(nord) - y / H * (merc(nord) - merc(sud)))) * 180 / Math.PI;
        ok(Math.abs(affichee - (nord - sy / H * (nord - sud))) * 111320 < 1, `ligne ${y}`);
    }
    equal(bandesMercator(49.0, 49.05, H), null, 'carte à grande échelle inchangée');
});

test('cadreTourne : la page tournée tient dans le cadre, même centre et même échelle', () => {
    const b = [[48.4867, -3.7432], [48.9739, -3.2226]], W = 1692, H = 2400;
    for (const deg of [1.2, -0.81]) {
        const c = cadreTourne(b, W, H, deg), a = -deg * Math.PI / 180;
        for (const [x, y] of [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]]) {
            ok(Math.abs(x * Math.cos(a) - y * Math.sin(a)) <= c.largeur / 2 + 1e-6, 'coin dans la largeur');
            ok(Math.abs(x * Math.sin(a) + y * Math.cos(a)) <= c.hauteur / 2 + 1e-6, 'coin dans la hauteur');
        }
        const [[s, w], [n, e]] = c.bounds;
        ok(Math.abs((s + n) / 2 - 48.7303) < 1e-9 && Math.abs((w + e) / 2 + 3.4829) < 1e-9, 'centre inchangé');
        ok(Math.abs((n - s) / c.hauteur - (b[1][0] - b[0][0]) / H) < 1e-12, 'échelle nord-sud inchangée');
        ok(Math.abs((e - w) / c.largeur - (b[1][1] - b[0][1]) / W) < 1e-12, 'échelle est-ouest inchangée');
    }
    equal(cadreTourne(b, W, H, 0.03), null, 'page droite inchangée');
});

test('carte VAC : aucune rotation CSS sur l\'image posée par Leaflet', () => {
    const src = readFileSync(new URL('../js/vac-circuits.js', import.meta.url), 'utf8');
    ok(!/style\.rotate\b/.test(src), 'rotate tournerait aussi le déplacement de Leaflet');
});
