import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { hauteurScene } from '../js/scene-3d-commun.js';
import { altitudeOnProfile, chartStepFt, chartTopFt, clearanceColor, profileLengthKm } from '../js/route-elevation.js';
import { RDP_COLOR } from '../js/espaces-decodage.js';
import {
    construireCoupe, pointProche, zonesAuPoint, assemblerDonneesCoupe, exagerationCoupe, azimutLateral, plafondCoupe, graduationsFt,
    bandeSurRideau, positionSurChemin, EXAGERATION_MIN, EXAGERATION_MAX, RAPPORT_RIDEAU, DECALAGE_TROIS_QUARTS, EPAISSEUR_NUAGE_FT,
} from '../js/scene-coupe-3d.js';

const route = (n, lonFin = 2.5, lat = 45, elevFt = 500) => Array.from({ length: n }, (_, i) => ({ lat, lon: 2 + (lonFin - 2) * i / (n - 1), elevFt, frac: i / (n - 1) }));
const groupe = (nom, segs, extra = {}) => ({
    name: nom,
    lo: Math.min(...segs.map(s => s.lo)),
    up: Math.max(...segs.map(s => s.up)),
    ranges: segs.map(s => [s.fa, s.fb]),
    segs: segs.map(s => ({ cls: null, zone: nom, ...s })),
    ...extra,
});
const sommetsVolume = v => v.faces.flat();
const zMin = pts => Math.min(...pts.map(p => p[2]));
const zMax = pts => Math.max(...pts.map(p => p[2]));
const proche = (a, b, tol = 1e-9) => Math.abs(a - b) < tol;

describe('coupe 3D : rideau du relief', () => {
    test('sommet du mur = altitude du profil 2D en chaque point, pied sur le plan du sol', () => {
        const pts = route(11).map((p, i) => ({ ...p, elevFt: 300 + i * 100 }));
        const s = construireCoupe({ profile: { points: pts }, cruiseFt: 3000 });
        assert.equal(s.relief.facettes.length, 10);
        s.relief.facettes.forEach((f, i) => {
            assert.ok(proche(f.coins[3][2], hauteurScene(pts[i].elevFt, s.exag)));
            assert.ok(proche(f.coins[2][2], hauteurScene(pts[i + 1].elevFt, s.exag)));
            assert.equal(f.coins[0][2], 0);
            assert.equal(f.coins[1][2], 0);
            assert.equal(f.altMoyFt, (pts[i].elevFt + pts[i + 1].elevFt) / 2);
        });
        assert.ok(s.sol.coins.every(p => p[2] === 0));
        assert.equal(s.sol.ombre.length, 10);
    });
    test('relief sous le niveau de la mer : plan du sol abaissé', () => {
        const pts = route(5).map((p, i) => ({ ...p, elevFt: i === 2 ? -200 : 100 }));
        const s = construireCoupe({ profile: { points: pts }, cruiseFt: 2000 });
        assert.ok(proche(s.sol.coins[0][2], hauteurScene(-200, s.exag)));
    });
    test('point tournant : le rideau suit le coude, comme sur la carte', () => {
        const est = route(11, 2.5);
        const coin = est[est.length - 1];
        const nord = Array.from({ length: 10 }, (_, i) => ({ lat: 45 + 0.3 * (i + 1) / 10, lon: 2.5, elevFt: 500 }));
        const pts = [...est, ...nord].map((p, i, t) => ({ ...p, frac: i / (t.length - 1) }));
        const wps = [{ icao: 'LFAA', lat: 45, lon: 2 }, { name: 'COUDE', lat: coin.lat, lon: coin.lon }, { icao: 'LFBB', lat: 45.3, lon: 2.5 }];
        const zones = [groupe('TMA COUDE', [{ fa: 0.3, fb: 0.7, lo: 1000, up: 4000 }])];
        const s = construireCoupe({ profile: { points: pts }, waypoints: wps, zones, cruiseFt: 3000, depart: 'LFAA', arrivee: 'LFBB' });
        const xyCoin = s.repere.versXY(coin.lat, coin.lon);
        const premier = s.relief.facettes[0].coins, dernier = s.relief.facettes[s.relief.facettes.length - 1].coins;
        assert.ok(proche(premier[0][1], premier[1][1], 1e-6), 'première branche vers l\'est');
        assert.ok(proche(dernier[0][0], dernier[1][0], 1e-6), 'dernière branche vers le nord');
        assert.ok(s.relief.sommets.some(p => proche(p[0], xyCoin[0], 1e-6) && proche(p[1], xyCoin[1], 1e-6)));
        const faces = s.volumes[0].faces;
        assert.ok(faces.some(f => proche(f[0][1], f[1][1], 1e-6) && !proche(f[0][0], f[1][0], 1e-6)), 'panneau sur la branche est');
        assert.ok(faces.some(f => proche(f[0][0], f[1][0], 1e-6) && !proche(f[0][1], f[1][1], 1e-6)), 'panneau sur la branche nord');
        assert.deepEqual(s.pointsRoute.map(p => p.texte), ['LFAA', 'COUDE', 'LFBB']);
        assert.ok(proche(s.pointsRoute[1].p[0], xyCoin[0], 1e-6) && s.pointsRoute[1].p[2] === 0);
    });
    test('profil vide : scène vide sans erreur', () => {
        const s = construireCoupe({ profile: { points: [] } });
        assert.equal(s.relief.facettes.length, 0);
        assert.deepEqual(s.pointsRoute, []);
        assert.equal(s.echelle, null);
    });
});

describe('coupe 3D : panneaux des espaces de la coupe 2D', () => {
    const pts = route(21);
    const L = profileLengthKm(pts);
    test('entrée et sortie du panneau à la distance fa et fb de la route', () => {
        const s = construireCoupe({ profile: { points: pts }, zones: [groupe('TMA TEST', [{ fa: 0.3, fb: 0.6, lo: 1500, up: 6500 }])], cruiseFt: 3000, plafondFt: 8000 });
        assert.equal(s.volumes.length, 1);
        const x0 = s.repere.versXY(pts[0].lat, pts[0].lon)[0];
        const xs = sommetsVolume(s.volumes[0]).map(p => p[0] - x0);
        assert.ok(Math.abs(Math.min(...xs) - 0.3 * L) < 0.01 * L, `${Math.min(...xs)} / ${0.3 * L}`);
        assert.ok(Math.abs(Math.max(...xs) - 0.6 * L) < 0.01 * L);
    });
    test('plancher et plafond = lo et up de la 2D, à l\'exagération de la scène', () => {
        const s = construireCoupe({ profile: { points: pts }, zones: [groupe('TMA TEST', [{ fa: 0.3, fb: 0.6, lo: 1500, up: 6500 }])], cruiseFt: 3000, plafondFt: 8000 });
        const v = s.volumes[0];
        assert.ok(proche(zMin(sommetsVolume(v)), hauteurScene(1500, s.exag)));
        assert.ok(proche(zMax(sommetsVolume(v)), hauteurScene(6500, s.exag)));
        assert.equal(v.texte, 'TMA TEST · 1500 ft–6500 ft');
        assert.ok(v.aretes.every(a => !a.pointille));
    });
    test('secteurs d\'un même groupe : chacun à ses propres limites, un seul volume survolable', () => {
        const g = groupe('TMA SECTEURS', [{ fa: 0.1, fb: 0.3, lo: 1500, up: 4500 }, { fa: 0.3, fb: 0.5, lo: 2500, up: 5500 }]);
        const s = construireCoupe({ profile: { points: pts }, zones: [g], cruiseFt: 3000, plafondFt: 8000 });
        assert.equal(s.volumes.length, 1);
        const x0 = s.repere.versXY(pts[0].lat, pts[0].lon)[0];
        const premier = s.volumes[0].faces.filter(f => f.every(p => p[0] - x0 <= 0.3 * L + 0.01 * L));
        const second = s.volumes[0].faces.filter(f => f.every(p => p[0] - x0 >= 0.3 * L - 0.01 * L));
        assert.ok(proche(zMax(premier.flat()), hauteurScene(4500, s.exag)));
        assert.ok(proche(zMin(second.flat()), hauteurScene(2500, s.exag)));
        assert.equal(s.volumes[0].texte, 'TMA SECTEURS · 1500 ft–5500 ft');
    });
    test('plafond 2D : panneau écrêté au sommet du graphique, bord haut en pointillé ; plancher au-dessus : absent', () => {
        const zones = [groupe('TMA HAUTE', [{ fa: 0.2, fb: 0.4, lo: 1500, up: 19500 }]), groupe('TMA LOIN', [{ fa: 0.5, fb: 0.7, lo: 6000, up: 9000 }])];
        const s = construireCoupe({ profile: { points: pts }, zones, cruiseFt: 3000, plafondFt: 4500 });
        assert.deepEqual(s.volumes.map(v => v.nom), ['TMA HAUTE']);
        assert.ok(proche(zMax(sommetsVolume(s.volumes[0])), hauteurScene(4500, s.exag)));
        assert.ok(s.volumes[0].aretes.some(a => a.pointille));
        assert.equal(s.plafondFt, 4500);
    });
    test('plancher SFC : jamais sous le relief', () => {
        const s = construireCoupe({ profile: { points: route(21, 2.5, 45, 1200) }, zones: [groupe('CTR TEST', [{ fa: 0.4, fb: 0.6, lo: 0, up: 2500 }])], cruiseFt: 3000, plafondFt: 5000 });
        assert.ok(proche(zMin(sommetsVolume(s.volumes[0])), hauteurScene(1200, s.exag)));
        assert.equal(s.volumes[0].texte, 'CTR TEST · SFC–2500 ft');
    });
    test('couleurs de la carte, R/D/P en rouge', () => {
        const zones = [groupe('LF-R 45', [{ fa: 0.1, fb: 0.2, lo: 0, up: 3000 }]), groupe('CTR TEST', [{ fa: 0.4, fb: 0.6, lo: 0, up: 2500, cls: 'D' }])];
        const s = construireCoupe({ profile: { points: pts }, zones, cruiseFt: 3000, plafondFt: 5000 });
        assert.equal(s.volumes[0].rdp, true);
        assert.equal(s.volumes[0].couleur, RDP_COLOR);
        assert.equal(s.volumes[1].rdp, false);
        assert.match(s.volumes[1].couleur, /^#[0-9A-F]{6}$/i);
    });
    test('segments invalides ignorés, aucune zone : aucun panneau', () => {
        const s = construireCoupe({ profile: { points: pts }, zones: [groupe('X', [{ fa: 0.5, fb: 0.5, lo: 0, up: 3000 }]), { name: 'Y', segs: [{ fa: NaN }] }], cruiseFt: 3000 });
        assert.equal(s.volumes.length, 0);
        assert.equal(construireCoupe({ profile: { points: pts }, cruiseFt: 3000 }).volumes.length, 0);
    });
    test('bande : relief au-dessus du plafond de la bande, pas de face, côtés verticaux aux ruptures', () => {
        const chemin = { xy: [[0, 0], [1, 0], [2, 0], [3, 0]], fr: [0, 1 / 3, 2 / 3, 1], sol: [0, 5000, 5000, 0] };
        const b = bandeSurRideau(chemin, 0, 1, 1000, 3000, 1);
        assert.equal(b.faces.length, 2);
        assert.equal(b.cotes.length, 4);
        assert.deepEqual(positionSurChemin(chemin, 0.5).p, [1.5, 0]);
        assert.equal(positionSurChemin(chemin, 0.5).sol, 5000);
        assert.equal(bandeSurRideau(chemin, 0.5, 0.5, 0, 3000, 1).faces.length, 0);
    });
});

describe('coupe 3D : nuages et trajectoire comme la 2D', () => {
    const profile = { points: route(21) };
    const niveaux = [{ altFt: 2500, cover: 80 }, { altFt: 5000, cover: 90 }];
    test('bandes de nuages à la base de la 2D, sous le plafond seulement', () => {
        const s = construireCoupe({ profile, cruiseFt: 3000, plafondFt: 6000, nuages: { samples: [{ frac: 0.2, levels: niveaux }, { frac: 0.8, levels: niveaux }] } });
        assert.equal(s.dalles.length, 2);
        assert.equal(s.dalles[0].baseFt, 2500);
        assert.ok(proche(zMin(s.dalles[0].faces.flat()), hauteurScene(2500, s.exag)));
        assert.ok(proche(zMax(s.dalles[0].faces.flat()), hauteurScene(2500 + EPAISSEUR_NUAGE_FT, s.exag)));
        assert.deepEqual(s.dalles.map(d => [d.f0, d.f1]), [[0, 0.5], [0.5, 1]]);
        assert.deepEqual(construireCoupe({ profile, cruiseFt: 3000, plafondFt: 6000, nuages: { samples: [{ frac: 0.4, levels: niveaux }] } }).dalles.map(d => [d.f0, d.f1]), [[0, 1]]);
        const haut = construireCoupe({ profile, cruiseFt: 3000, plafondFt: 2000, nuages: { samples: [{ frac: 0.5, levels: niveaux }] } });
        assert.equal(haut.dalles.length, 0);
        assert.equal(construireCoupe({ profile, cruiseFt: 3000, nuages: { samples: [] } }).dalles.length, 0);
    });
    test('trajectoire sur le rideau : altitude du profil de vol, couleur de la marge', () => {
        const leg = [[0, 500], [0.2, 1200], [0.8, 1200], [1, 500]];
        const s = construireCoupe({ profile, legProfilePts: leg, cruiseFt: 1200, clearanceRegFt: 1000 });
        assert.equal(s.trajectoire.axe.length, 20);
        assert.ok(proche(s.trajectoire.axe[10][0][2], hauteurScene(altitudeOnProfile(leg, 0.5), s.exag)));
        assert.equal(s.trajectoire.couleurs[10], '#FBBF24');
        const haut = construireCoupe({ profile, cruiseFt: 3000 });
        assert.equal(haut.trajectoire.couleurs[10], '#4ADE80');
    });
    test('relief inconnu : trajectoire neutre et marge inconnue au survol', () => {
        const s = construireCoupe({ ...assemblerDonneesCoupe({ profile: { points: route(21), noTerrain: true }, cruiseFt: 3000 }) });
        assert.equal(s.noTerrain, true);
        assert.ok(s.trajectoire.couleurs.every(c => c === clearanceColor(NaN)));
        const p = pointProche(s, 0.5);
        assert.equal(p.noTerrain, true);
        assert.ok(Number.isNaN(p.margeFt));
        assert.equal(p.altFt, 3000);
    });
});

describe('coupe 3D : survol identique à la bulle 2D', () => {
    const pts = [
        { lat: 45, lon: 2, elevFt: 100, frac: 0 },
        { lat: 45, lon: 2.25, elevFt: 900, frac: 0.5 },
        { lat: 45, lon: 2.5, elevFt: 300, frac: 1 },
    ];
    const sol2d = frac => pts.reduce((m, p) => Math.abs(p.frac - frac) < Math.abs(m.frac - frac) ? p : m, pts[0]).elevFt;
    test('même fraction : sol, altitude et marge de la 2D', () => {
        const leg = [[0, 100], [0.2, 3500], [0.8, 3500], [1, 300]];
        const s = construireCoupe({ profile: { points: pts }, legProfilePts: leg, cruiseFt: 3500 });
        for (const f of [0.1, 0.3, 0.45, 0.6, 0.9]) {
            const p = pointProche(s, f);
            assert.equal(p.solFt, sol2d(f));
            assert.equal(p.altFt, altitudeOnProfile(leg, f));
            assert.equal(p.margeFt, altitudeOnProfile(leg, f) - sol2d(f));
            assert.equal(p.frac, f);
        }
    });
    test('sans trajectoire : altitude du segment de jambe, sinon croisière', () => {
        const legSegs = [{ f0: 0, f1: 0.4, altFt: 2500 }, { f0: 0.4, f1: 1, altFt: 4500 }];
        const s = construireCoupe({ profile: { points: pts }, cruiseFt: 3000, legSegs });
        assert.equal(pointProche(s, 0.2).altFt, 2500);
        assert.equal(pointProche(s, 0.7).altFt, 4500);
        assert.equal(pointProche(construireCoupe({ profile: { points: pts }, cruiseFt: 3000 }), 0.3).altFt, 3000);
    });
    test('espaces : ceux de la coupe 2D traversés à l\'altitude du vol à cette fraction', () => {
        const zones = [
            groupe('TMA BASSE', [{ fa: 0.2, fb: 0.6, lo: 1500, up: 4500 }]),
            groupe('TMA HAUTE', [{ fa: 0.2, fb: 0.6, lo: 5500, up: 9500 }]),
            groupe('CTR LOIN', [{ fa: 0.8, fb: 0.9, lo: 0, up: 4500 }]),
        ];
        const s = construireCoupe({ profile: { points: pts }, zones, cruiseFt: 3000 });
        assert.deepEqual(pointProche(s, 0.4).zones, ['TMA BASSE']);
        assert.deepEqual(pointProche(s, 0.1).zones, []);
        assert.deepEqual(zonesAuPoint(zones, 0.85, 3000), ['CTR LOIN']);
        assert.deepEqual(zonesAuPoint(null, 0.5, 3000), []);
    });
});

describe('coupe 3D : vue, échelle et exagération', () => {
    test('vue initiale de trois quarts : départ à gauche, tournée de 30°', () => {
        const s = construireCoupe({ profile: { points: route(21) }, cruiseFt: 3000 });
        assert.equal(s.azimutVue, (azimutLateral([0, 0], [1, 0]) + DECALAGE_TROIS_QUARTS) % 360);
        const droite = az => [Math.cos(az * Math.PI / 180), -Math.sin(az * Math.PI / 180)];
        [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-3, 2]].forEach(([dx, dy]) => {
            const d = droite(azimutLateral([0, 0], [dx, dy]));
            const l = Math.hypot(dx, dy);
            assert.ok(proche(d[0], dx / l) && proche(d[1], dy / l), `${dx},${dy}`);
        });
    });
    test('plafond : celui de la coupe 2D s\'il est transmis, sinon même calcul que la 2D sans nuages', () => {
        assert.equal(plafondCoupe({ plafondFt: 6200 }), 6200);
        const p = [{ elevFt: 800 }, { elevFt: 1500 }];
        assert.equal(plafondCoupe({ profilPoints: p, cruiseFt: 3000, legPts: [[0, 800], [0.5, 4500], [1, 800]] }), chartTopFt(4500));
        assert.equal(plafondCoupe({ profilPoints: p, cruiseFt: 0 }), chartTopFt(1500));
    });
    test('échelle au départ : graduations de la coupe 2D, du sol au plafond', () => {
        const s = construireCoupe({ profile: { points: route(21) }, cruiseFt: 3000, plafondFt: 4000 });
        assert.deepEqual(s.echelle.graduations.map(g => g.ft), graduationsFt(4000));
        assert.deepEqual(graduationsFt(4000), [0, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000]);
        assert.deepEqual(graduationsFt(9000).slice(0, 2), [0, chartStepFt(9000)]);
        assert.deepEqual(graduationsFt(NaN), []);
        assert.ok(proche(s.echelle.mat[1][2], hauteurScene(4000, s.exag)));
        s.echelle.graduations.forEach(g => assert.ok(g.a[0] < g.b[0], 'trait tourné vers l\'avant du départ'));
    });
    test('exagération : rideau à 20 % de l\'étendue de la route, bornée de ×5 à ×60', () => {
        const e = exagerationCoupe({ etendueKm: 185, hauteurFt: 5000 });
        assert.ok(Math.abs(hauteurScene(5000, e) / 185 - RAPPORT_RIDEAU) < 0.01, String(e));
        assert.equal(exagerationCoupe({ etendueKm: 10, hauteurFt: 20000 }), EXAGERATION_MIN);
        assert.equal(exagerationCoupe({ etendueKm: 2000, hauteurFt: 1000 }), EXAGERATION_MAX);
        assert.equal(exagerationCoupe({ etendueKm: 0, hauteurFt: 1000 }), EXAGERATION_MIN);
        assert.equal(exagerationCoupe({ etendueKm: 100, hauteurFt: NaN }), EXAGERATION_MIN);
    });
    test('nav de 100 NM : même exagération pour le relief, les panneaux et la trajectoire', () => {
        const lonFin = 2 + 100 / 60 / Math.cos(45 * Math.PI / 180);
        const s = construireCoupe({ profile: { points: route(101, lonFin) }, cruiseFt: 3000, plafondFt: 4500, zones: [groupe('TMA', [{ fa: 0.4, fb: 0.6, lo: 1500, up: 4500 }])] });
        assert.ok(s.exag > EXAGERATION_MIN && s.exag < EXAGERATION_MAX, String(s.exag));
        assert.ok(proche(zMax(sommetsVolume(s.volumes[0])), hauteurScene(4500, s.exag)));
        assert.ok(proche(s.trajectoire.axe[50][0][2], hauteurScene(3000, s.exag)));
        assert.ok(proche(s.relief.facettes[50].coins[3][2], hauteurScene(500, s.exag)));
        assert.ok(s.cadre.some(p => proche(p[2], hauteurScene(4500, s.exag))));
    });
});

describe('coupe 3D : assemblerDonneesCoupe', () => {
    test('sans profil : null', () => {
        assert.equal(assemblerDonneesCoupe(null), null);
        assert.equal(assemblerDonneesCoupe({ profile: { points: [] } }), null);
    });
    test('état de la coupe 2D repris tel quel, valeurs par défaut sûres', () => {
        const profile = { points: route(5) };
        const d = assemblerDonneesCoupe({ profile, legProfilePts: [], cruiseFt: NaN, nuages: undefined, clearanceRegFt: 1000, clearanceLegalFt: 0 });
        assert.equal(d.profile, profile);
        assert.equal(d.legProfilePts, null);
        assert.equal(d.cruiseFt, 0);
        assert.equal(d.nuages, null);
        assert.deepEqual(d.zones, []);
        assert.equal(d.plafondFt, null);
        assert.equal(d.depart, '');
        const zones = [groupe('TMA', [{ fa: 0.2, fb: 0.4, lo: 0, up: 3000 }])];
        const e = assemblerDonneesCoupe({ profile, zones, legProfilePts: [[0, 3000], [1, 3000]], cruiseFt: 3000, plafondFt: 5500, depart: 'LFPN', arrivee: 'LFOP' });
        assert.equal(e.zones, zones);
        assert.equal(e.plafondFt, 5500);
        const s = construireCoupe(e);
        assert.equal(s.plafondFt, 5500);
        assert.equal(s.volumes.length, 1);
        assert.deepEqual(s.pointsRoute.map(p => p.texte), ['LFPN', 'LFOP']);
    });
});
