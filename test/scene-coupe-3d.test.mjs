import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { hauteurScene } from '../js/scene-3d-commun.js';
import { altitudeOnProfile, chartStepFt, chartTopFt, clearanceColor, profileLengthKm } from '../js/route-elevation.js';
import { texteLimite } from '../js/airspace-profile.js';
import { RDP_COLOR } from '../js/espaces-decodage.js';
import {
    construireCoupe, pointProche, zonesAuPoint, assemblerDonneesCoupe, exagerationCoupe, azimutLateral, plafondCoupe, graduationsFt,
    bandeSurRideau, positionSurChemin, EXAGERATION_MIN, EXAGERATION_MAX, RAPPORT_RIDEAU, DECALAGE_TROIS_QUARTS, nuagesSurCoupe, pointGraphiqueSurCoupe, GRAPHIQUE_NUAGES, etirementNuages,
    profondeurCoupe, decalerChemin, dalleSurCoupe, repereTexte, altitudesBranches, pointsTournants, grilleIndexee,
    RAPPORT_PROFONDEUR, PROFONDEUR_MIN_KM, PROFONDEUR_MAX_KM, ONGLET_MAX, pointRecul, RECUL_NUAGE, RECUL_GRILLE,
} from '../js/scene-coupe-3d.js';
import { I18N, state } from '../js/core.js';
import { COULEUR_CB, SOMMET_CB_MIN_FT } from '../js/nuages-formes.js';
import { ROUTE, planNuit } from './aide-nuit.mjs';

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
const faces = (s, face) => s.relief.facettes.filter(f => f.face === face);
const noms = s => s.textes.filter(t => t.style === 'nom');

const grilleSegments = (chemin, ft, exag) => grilleIndexee(chemin, ft, exag).map(g => g.segment);

describe('coupe 3D : rideau du relief', () => {
    test('sommet du mur = altitude du profil 2D en chaque point, pied sur le plan du sol', () => {
        const pts = route(11).map((p, i) => ({ ...p, elevFt: 300 + i * 100 }));
        const s = construireCoupe({ profile: { points: pts }, cruiseFt: 3000 });
        assert.equal(faces(s, 'avant').length, 10);
        faces(s, 'avant').forEach((f, i) => {
            assert.ok(proche(f.coins[3][2], hauteurScene(pts[i].elevFt, s.exag)));
            assert.ok(proche(f.coins[2][2], hauteurScene(pts[i + 1].elevFt, s.exag)));
            assert.equal(f.coins[0][2], 0);
            assert.equal(f.coins[1][2], 0);
            assert.equal(f.altMoyFt, (pts[i].elevFt + pts[i + 1].elevFt) / 2);
        });
        assert.ok(s.sol.coins.every(p => p[2] === 0));
    });
    test('relief en bande pleine : face arrière à la même altitude, dessus, deux bouts, normales vers l\'extérieur', () => {
        const pts = route(11).map((p, i) => ({ ...p, elevFt: 300 + i * 100 }));
        const s = construireCoupe({ profile: { points: pts }, cruiseFt: 3000 });
        const D = s.profondeurKm;
        assert.equal(faces(s, 'arriere').length, 10);
        assert.equal(faces(s, 'dessus').length, 10);
        assert.equal(faces(s, 'bout').length, 2);
        faces(s, 'arriere').forEach((f, i) => {
            const av = faces(s, 'avant')[i];
            f.coins.forEach((c, k) => {
                assert.ok(proche(c[2], av.coins[k][2]));
                assert.ok(proche(c[1] - av.coins[k][1], D, 1e-6), 'arrière à gauche de la route (nord pour une route vers l\'est)');
                assert.ok(proche(c[0], av.coins[k][0], 1e-6));
            });
            assert.ok(proche(f.normale[0], 0) && proche(f.normale[1], 1) && f.normale[2] === 0);
        });
        faces(s, 'avant').forEach(f => assert.ok(proche(f.normale[0], 0) && proche(f.normale[1], -1)));
        faces(s, 'dessus').forEach(f => assert.ok(f.normale[2] > 0.99));
        assert.ok(faces(s, 'bout')[0].normale[0] < -0.99 && faces(s, 'bout')[1].normale[0] > 0.99);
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
        const avant = faces(s, 'avant');
        const premier = avant[0].coins, dernier = avant[avant.length - 1].coins;
        assert.ok(proche(premier[0][1], premier[1][1], 1e-6), 'première branche vers l\'est');
        assert.ok(proche(dernier[0][0], dernier[1][0], 1e-6), 'dernière branche vers le nord');
        assert.ok(s.relief.sommets.some(p => proche(p[0], xyCoin[0], 1e-6) && proche(p[1], xyCoin[1], 1e-6)));
        const fv = s.volumes[0].faces;
        assert.ok(fv.some(f => proche(f[0][1], f[1][1], 1e-6) && !proche(f[0][0], f[1][0], 1e-6)), 'panneau sur la branche est');
        assert.ok(fv.some(f => proche(f[0][0], f[1][0], 1e-6) && !proche(f[0][1], f[1][1], 1e-6)), 'panneau sur la branche nord');
        assert.deepEqual(noms(s).map(t => t.texte), ['LFAA', 'LFBB', 'COUDE']);
        const coude = noms(s)[2];
        assert.ok(proche(coude.ancre[0], xyCoin[0], 1e-6) && proche(coude.ancre[1], xyCoin[1], 1e-6) && coude.ancre[2] === 0);
        assert.ok(proche(coude.axe[0], Math.SQRT1_2, 1e-3) && proche(coude.axe[1], Math.SQRT1_2, 1e-3), 'texte du point tournant dans le plan bissecteur');
        const arr = s.chemin.arriere[s.chemin.xy.findIndex(p => proche(p[0], xyCoin[0], 1e-6) && proche(p[1], xyCoin[1], 1e-6))];
        const D = s.profondeurKm;
        assert.ok(proche(arr[0], xyCoin[0] - D, 1e-3) && proche(arr[1], xyCoin[1] + D, 1e-3), 'onglet : arrière du coude à l\'intersection des deux faces arrière');
    });
    test('profil vide : scène vide sans erreur', () => {
        const s = construireCoupe({ profile: { points: [] } });
        assert.equal(s.relief.facettes.length, 0);
        assert.deepEqual(s.textes, []);
        assert.equal(s.reperes, null);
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
        assert.deepEqual(s.textes.filter(t => t.style === 'limites').map(t => t.texte), [`${texteLimite(1500)} – ${texteLimite(6500)}`]);
        assert.equal(v.texte, undefined);
        assert.equal(v.centre, undefined);
        assert.ok(v.aretes.every(a => !a.pointille));
    });
    test('secteurs d\'un même groupe : comme la 2D, un rectangle de g.lo à g.up sur chaque plage, séparateur en pointillé', () => {
        const g = { ...groupe('TMA SECTEURS', [{ fa: 0.1, fb: 0.3, lo: 1500, up: 4500 }, { fa: 0.3, fb: 0.5, lo: 2500, up: 5500 }]), ranges: [[0.1, 0.5]] };
        const s = construireCoupe({ profile: { points: pts }, zones: [g], cruiseFt: 3000, plafondFt: 8000 });
        assert.equal(s.volumes.length, 1);
        const x0 = s.repere.versXY(pts[0].lat, pts[0].lon)[0];
        const premier = s.volumes[0].faces.filter(f => f.every(p => p[0] - x0 <= 0.3 * L - 0.01 * L));
        const second = s.volumes[0].faces.filter(f => f.every(p => p[0] - x0 >= 0.3 * L + 0.01 * L));
        [premier, second].forEach(cote => {
            assert.ok(cote.length > 0);
            assert.ok(proche(zMin(cote.flat()), hauteurScene(1500, s.exag)));
            assert.ok(proche(zMax(cote.flat()), hauteurScene(5500, s.exag)));
        });
        const xs = sommetsVolume(s.volumes[0]).map(p => p[0] - x0);
        assert.ok(Math.abs(Math.min(...xs) - 0.1 * L) < 0.01 * L && Math.abs(Math.max(...xs) - 0.5 * L) < 0.01 * L);
        const sep = s.volumes[0].aretes.filter(a => a.secteur);
        assert.equal(sep.length, 1);
        assert.ok(sep[0].pointille && Math.abs(sep[0].points[0][0] - x0 - 0.3 * L) < 0.01 * L);
        assert.ok(proche(sep[0].points[0][2], hauteurScene(1500, s.exag)) && proche(sep[0].points[1][2], hauteurScene(5500, s.exag)));
        assert.deepEqual(s.textes.filter(t => t.style === 'limites').map(t => t.texte), [`${texteLimite(1500)} – ${texteLimite(5500)}`]);
    });
    test('deux plages d\'un groupe : deux rectangles aux mêmes limites g.lo et g.up', () => {
        const g = { ...groupe('CTR DOUBLE', [{ fa: 0.1, fb: 0.2, lo: 0, up: 1500 }, { fa: 0.6, fb: 0.7, lo: 0, up: 2500 }]), lo: 0, up: 2500 };
        const s = construireCoupe({ profile: { points: pts }, zones: [g], cruiseFt: 3000, plafondFt: 8000 });
        const x0 = s.repere.versXY(pts[0].lat, pts[0].lon)[0];
        const gauche = s.volumes[0].faces.filter(f => f.every(p => p[0] - x0 <= 0.3 * L));
        const droite = s.volumes[0].faces.filter(f => f.every(p => p[0] - x0 >= 0.5 * L));
        assert.ok(proche(zMax(gauche.flat()), hauteurScene(2500, s.exag)), 'up du groupe, pas celui du secteur');
        assert.ok(proche(zMax(droite.flat()), hauteurScene(2500, s.exag)));
        assert.ok(sommetsVolume(s.volumes[0]).every(p => p[0] - x0 < 0.2 * L + 0.01 * L || p[0] - x0 > 0.6 * L - 0.01 * L), 'rien entre les deux plages');
        const zonesTxt = s.textes.filter(t => t.style === 'zone');
        assert.equal(zonesTxt.length, 2);
        assert.ok(s.textes.filter(t => t.style === 'limites').every(t => t.texte === `${texteLimite(0)} – ${texteLimite(2500)}`));
    });
    test('épaisseur des espaces : dalle de la face avant à la face arrière, côtés et liaisons', () => {
        const s = construireCoupe({ profile: { points: pts }, zones: [groupe('TMA TEST', [{ fa: 0.3, fb: 0.6, lo: 1500, up: 6500 }])], cruiseFt: 3000, plafondFt: 8000 });
        const y0 = s.repere.versXY(pts[0].lat, pts[0].lon)[1];
        const ys = sommetsVolume(s.volumes[0]).map(p => p[1] - y0);
        assert.ok(proche(Math.min(...ys), 0, 1e-6) && proche(Math.max(...ys), s.profondeurKm, 1e-6));
        const v = s.volumes[0];
        assert.ok(v.aretes.some(a => a.arriere) && v.aretes.some(a => !a.arriere));
        assert.ok(v.aretes.filter(a => !a.arriere).every(a => a.points.every(p => proche(p[1] - y0, 0, 1e-6))), 'contour avant sur le tracé');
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
        assert.deepEqual(s.textes.filter(t => t.style === 'limites').map(t => t.texte), [`${texteLimite(0)} – ${texteLimite(2500)}`]);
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
    const niveaux = [{ hPa: 925, altFt: 2500, cover: 80 }, { hPa: 850, altFt: 5000, cover: 90 }];
    test('nuages dessinés comme la 2D sur la face avant, sans dalle ; base écrite à la base de la 2D, sous le plafond', () => {
        const s = construireCoupe({ profile, cruiseFt: 3000, plafondFt: 6000, nuages: { samples: [{ frac: 0.2, levels: niveaux }, { frac: 0.8, levels: niveaux }] } });
        assert.equal(s.dalles, undefined);
        assert.ok(s.nuages.length > 0 && s.nuages.every(n => n.sous.length && n.sous.every(f => f.length >= 3)));
        const y0 = s.repere.versXY(profile.points[0].lat, profile.points[0].lon)[1];
        const ys = s.nuages.flatMap(n => n.sous.flatMap(f => f.map(p => Math.abs(p[1] - y0))));
        assert.ok(Math.max(...ys) < s.profondeurKm, 'nuages à plat sur la face avant, pas en épaisseur');
        const zs = s.nuages.flatMap(n => n.sous.flatMap(f => f.map(p => p[2])));
        assert.ok(Math.max(...zs) <= hauteurScene(6000, s.exag) + 1e-9, 'rogné au plafond de la coupe');
        const txt = s.textes.filter(t => t.style === 'nuage');
        assert.deepEqual(txt.map(t => t.texte), ['2.500 ft', '2.500 ft']);
        assert.ok(proche(txt[0].ancre[2], hauteurScene(2500, s.exag)) && txt[0].couleur);
        const haut = construireCoupe({ profile, cruiseFt: 3000, plafondFt: 2000, nuages: { samples: [{ frac: 0.5, levels: niveaux }] } });
        assert.equal(haut.textes.filter(t => t.style === 'nuage').length, 0);
        assert.equal(construireCoupe({ profile, cruiseFt: 3000, nuages: { samples: [] } }).nuages.length, 0);
        assert.equal(construireCoupe({ profile, cruiseFt: 3000 }).nuages.length, 0);
    });
    test('formes de nuages seulement pour une couverture, aucune sans couverture', () => {
        const ciel = construireCoupe({ profile, cruiseFt: 3000, plafondFt: 6000, nuages: { samples: [0, 0.5, 1].map(frac => ({ frac, levels: [{ hPa: 925, altFt: 2500, cover: 0 }, { hPa: 850, altFt: 5000, cover: 5 }] })) } });
        assert.equal(ciel.nuages.length, 0);
        const couvert = construireCoupe({ profile, cruiseFt: 3000, plafondFt: 6000, nuages: { samples: [0, 0.5, 1].map(frac => ({ frac, levels: [{ hPa: 925, altFt: 2500, cover: 100 }] })) } });
        assert.ok(couvert.nuages.length > 0);
    });
    test('un point du graphique des nuages tombe sur la face avant : fraction f à la distance, altitude h à la hauteur', () => {
        const s = construireCoupe({ profile, cruiseFt: 3000, plafondFt: 6000 });
        const { largeur: W, hauteur: H } = GRAPHIQUE_NUAGES;
        const au = (f, ft) => pointGraphiqueSurCoupe([f * W, H * (6000 - ft) / (6000 - s.plancherFt)], s.chemin, s.exag, 6000, s.plancherFt);
        [0, 0.3, 0.5, 1].forEach(f => {
            const pos = positionSurChemin(s.chemin, f);
            const p = au(f, 3000);
            assert.ok(proche(p[0], pos.p[0], 1e-9) && proche(p[1], pos.p[1], 1e-9));
            assert.ok(proche(p[2], hauteurScene(3000, s.exag), 1e-9));
        });
        assert.ok(proche(au(0.5, 6000)[2], hauteurScene(6000, s.exag), 1e-9), 'haut du graphique = plafond de la coupe');
        assert.ok(proche(au(0.5, s.plancherFt)[2], hauteurScene(s.plancherFt, s.exag), 1e-9));
        const nuages = { samples: [0, 0.5, 1].map(frac => ({ frac, levels: [{ hPa: 925, altFt: 3000, cover: 100 }] })) };
        const avecNuages = construireCoupe({ profile, cruiseFt: 3000, plafondFt: 6000, nuages });
        const zs = avecNuages.nuages.flatMap(n => n.sous.flatMap(f => f.map(p => p[2])));
        assert.ok(zs.some(z => Math.abs(z - hauteurScene(3000, s.exag)) < hauteurScene(600, s.exag)), 'nuages autour de l\'altitude du niveau');
        assert.ok(avecNuages.nuages.every(n => proche(Math.hypot(n.normale[0], n.normale[1]), 1, 1e-9)), 'normale de la branche pour masquer les nuages vus de dos');
        assert.deepEqual(nuagesSurCoupe(nuages, avecNuages.chemin, avecNuages.exag, 6000, avecNuages.plancherFt), avecNuages.nuages);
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

describe('coupe 3D : marge de nuit', () => {
    const nuitA = (altFt, options) => planNuit(altFt, options).nuit.points;
    const coupe = (cruiseFt, options) => construireCoupe(assemblerDonneesCoupe({ profile: { points: ROUTE }, cruiseFt, clearanceRegFt: 1500, clearanceLegalFt: 1500, ...options }));
    const rangs = (s, couleur) => s.trajectoire.couleurs.flatMap((c, i) => (c === couleur ? [i] : []));
    test('FRA.5005 c) 5) : sommet à 3 NM de la route, trajectoire et survol rouges autour de lui', () => {
        const s = coupe(3900, { nuit: nuitA(3900) });
        assert.deepEqual(rangs(s, '#EF4444'), [16, 17, 18, 19, 20, 21, 22, 23]);
        assert.equal(rangs(s, '#4ADE80').length, 32);
        const { solFt, altFt, margeFt, rayonKm, exigeFt, niveau, couleur } = pointProche(s, 0.5);
        assert.deepEqual([solFt, altFt, margeFt, rayonKm, exigeFt, niveau, couleur], [0, 3900, 1400, 8, 1500, 'danger', '#EF4444']);
    });
    test('FRA.5005 c) 5) : obstacle sur l\'axe dans les abords, rouge sur la trajectoire et au survol', () => {
        const s = coupe(4000, { nuit: nuitA(4000, { obstaclesAxe: [{ frac: 0.05, topFt: 3000 }] }) });
        assert.deepEqual(rangs(s, '#EF4444'), [1, 2]);
        assert.equal(rangs(s, '#4ADE80').length, 38);
        const { margeFt, couleur } = pointProche(s, 0.05);
        assert.deepEqual([margeFt, couleur], [1000, '#EF4444']);
    });
    test('FRA.5005 c) 5) : QNH bas, tracé à l\'altitude indiquée, marge et couleur à l\'altitude vraie', () => {
        const s = coupe(4000, { nuit: nuitA(4000, { trueFt: 3700 }) });
        assert.deepEqual(rangs(s, '#EF4444'), [16, 17, 18, 19, 20, 21, 22, 23]);
        const { altFt, margeFt, couleur } = pointProche(s, 0.5);
        assert.deepEqual([altFt, margeFt, couleur], [4000, 1200, '#EF4444']);
    });
    test('FRA.5005 c) 5) : hauteur suffisante mais obstacles étrangers inconnus, trajectoire orange, jamais verte', () => {
        assert.equal(rangs(coupe(4000, { nuit: nuitA(4000, { etranger: true }) }), '#FBBF24').length, 40);
    });
    test('FRA.5005 c) 5) : obstacles étrangers inconnus et sommet trop haut, rouge au droit du sommet, orange ailleurs', () => {
        const s = coupe(3900, { nuit: nuitA(3900, { etranger: true }) });
        assert.deepEqual(rangs(s, '#EF4444'), [16, 17, 18, 19, 20, 21, 22, 23]);
        assert.equal(rangs(s, '#FBBF24').length, 32);
        assert.equal(rangs(s, '#4ADE80').length, 0);
    });
    test('sans liste de nuit : couleurs et marges au-dessus du sol, inchangées', () => {
        for (const options of [{}, { nuit: null }, { nuit: [] }]) {
            const s = coupe(3900, options);
            assert.equal(rangs(s, '#4ADE80').length, 40);
            const p = pointProche(s, 0.5);
            assert.deepEqual([p.margeFt, p.couleur, 'niveau' in p, 'rayonKm' in p], [3900, '#4ADE80', false, false]);
        }
    });
    test('relief indisponible : trajectoire neutre et marge inconnue, même de nuit', () => {
        const s = coupe(3900, { nuit: nuitA(3900), noTerrain: true });
        assert.equal(rangs(s, clearanceColor(NaN)).length, 40);
        const { margeFt, couleur } = pointProche(s, 0.5);
        assert.deepEqual([margeFt, couleur], [NaN, clearanceColor(NaN)]);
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
    test('graduation de la 2D : lignes sur la face avant, libellés à gauche du départ, dans le plan de la première branche', () => {
        const s = construireCoupe({ profile: { points: route(21) }, cruiseFt: 3000, plafondFt: 4000, depart: 'LFPN' });
        assert.deepEqual(graduationsFt(4000), [0, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000]);
        assert.deepEqual(graduationsFt(9000).slice(0, 2), [0, chartStepFt(9000)]);
        assert.deepEqual(graduationsFt(NaN), []);
        assert.deepEqual(s.reperes.grille.map(g => g.ft), [500, 1000, 1500, 2000, 2500, 3000, 3500, 4000]);
        assert.ok(proche(s.reperes.mat[1][2], hauteurScene(4000, s.exag)));
        const grad = s.textes.filter(t => t.style === 'graduation');
        assert.deepEqual(grad.map(t => t.texte), graduationsFt(4000).map(ft => `${ft} ft`));
        const x0 = s.repere.versXY(45, 2);
        grad.forEach(t => {
            assert.equal(t.aligne, 'right');
            assert.ok(t.decalage[0] < 0);
            assert.ok(proche(t.ancre[0], x0[0], 1e-6) && proche(t.ancre[2], hauteurScene(t.ft, s.exag)));
        });
        const dep = noms(s)[0];
        assert.equal(dep.aligne, 'left');
        assert.equal(dep.vertical, 'haut');
        assert.ok(dep.decalage[1] > 0, 'nom du départ sous la face, à droite du départ : jamais sur « 0 ft »');
    });
    test('grille : seulement au-dessus du relief, coupée à la crête', () => {
        const chemin = { xy: [[0, 0], [1, 0], [2, 0]], fr: [0, 0.5, 1], sol: [0, 2000, 0] };
        const segs = grilleSegments(chemin, 1000, 1);
        assert.equal(segs.length, 2);
        assert.ok(proche(segs[0][1][0], 0.5) && proche(segs[1][0][0], 1.5));
        assert.equal(grilleSegments(chemin, 3000, 1).length, 2);
        assert.ok(proche(grilleSegments(chemin, 3000, 1)[0][1][0], 1));
        assert.equal(grilleSegments({ ...chemin, sol: [5000, 5000, 5000] }, 1000, 1).length, 0);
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
        assert.ok(proche(faces(s, 'avant')[50].coins[3][2], hauteurScene(500, s.exag)));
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
        assert.deepEqual(noms(s).map(t => t.texte), ['LFPN', 'LFOP']);
    });
});

describe('coupe 3D : profondeur vers l\'arrière', () => {
    test('profondeur : fraction de la longueur de la route, bornée', () => {
        assert.equal(profondeurCoupe(100), 100 * RAPPORT_PROFONDEUR);
        assert.equal(profondeurCoupe(5), PROFONDEUR_MIN_KM);
        assert.equal(profondeurCoupe(5000), PROFONDEUR_MAX_KM);
        assert.equal(profondeurCoupe(NaN), PROFONDEUR_MIN_KM);
        const s = construireCoupe({ profile: { points: route(21) }, cruiseFt: 3000 });
        assert.ok(proche(s.profondeurKm, profondeurCoupe(s.chemin.longueurKm)));
        assert.ok(proche(s.chemin.longueurKm, profileLengthKm(route(21)), 0.01 * s.chemin.longueurKm));
    });
    test('onglet au coude : face arrière parallèle à chaque branche, à la profondeur constante', () => {
        const xy = [[0, 0], [10, 0], [10, 10]];
        const arr = decalerChemin(xy, 2);
        assert.deepEqual(arr[0], [0, 2]);
        assert.ok(proche(arr[1][0], 8) && proche(arr[1][1], 2));
        assert.ok(proche(arr[2][0], 8) && proche(arr[2][1], 10));
        const droite = decalerChemin([[0, 0], [10, 0], [10, -10]], 2);
        assert.ok(proche(droite[1][0], 12) && proche(droite[1][1], 2), 'virage à droite : onglet à l\'extérieur');
    });
    test('onglet borné sur un virage serré', () => {
        const arr = decalerChemin([[0, 0], [10, 0], [0, 0.5]], 1);
        assert.ok(Math.hypot(arr[1][0] - 10, arr[1][1]) <= ONGLET_MAX + 1e-9);
        assert.deepEqual(decalerChemin([[1, 2]], 3), [[1, 2]]);
    });
    test('dalle : faces avant, arrière, dessus, dessous et côtés ; liaisons aux coins', () => {
        const xy = [[0, 0], [1, 0], [2, 0]];
        const chemin = { xy, arriere: decalerChemin(xy, 1), fr: [0, 0.5, 1], sol: [0, 0, 0] };
        const d = dalleSurCoupe(chemin, 0, 1, 1000, 3000, 1);
        assert.equal(d.avant.faces.length, 2);
        assert.equal(d.arriere.faces.length, 2);
        assert.equal(d.faces.length, 2 + 2 + 2 * 2 + 2);
        assert.equal(d.liaisons.length, 4);
        d.arriere.faces.flat().forEach(p => assert.ok(proche(p[1], 1)));
        d.liaisons.forEach(([a, b]) => assert.ok(proche(b[1] - a[1], 1) && proche(a[2], b[2])));
    });
});

describe('coupe 3D : textes posés à plat sur la coupe', () => {
    const est = route(11, 2.5);
    const coin = est[est.length - 1];
    const nord = Array.from({ length: 10 }, (_, i) => ({ lat: 45 + 0.3 * (i + 1) / 10, lon: 2.5, elevFt: 500 }));
    const pts = [...est, ...nord].map((p, i, t) => ({ ...p, frac: i / (t.length - 1) }));
    test('repère du texte : (distance, altitude) sur le plan de la branche, axe le long de la branche, normale à droite', () => {
        const s = construireCoupe({ profile: { points: pts }, cruiseFt: 3000 });
        const r = repereTexte(s.chemin, 0.25);
        const pos = positionSurChemin(s.chemin, 0.25);
        assert.deepEqual(r.p, pos.p);
        assert.ok(proche(r.axe[0], 1, 1e-3) && proche(r.axe[1], 0, 1e-3));
        assert.ok(proche(r.normale[0], 0, 1e-3) && proche(r.normale[1], -1, 1e-3));
        const r2 = repereTexte(s.chemin, 0.8);
        assert.ok(proche(r2.axe[1], 1, 1e-3), 'seconde branche vers le nord');
        assert.ok(proche(r2.normale[0], 1, 1e-3));
        const t = s.textes.find(x => x.style === 'nm');
        const ici = repereTexte(s.chemin, 0.5);
        assert.ok(proche(t.ancre[0], ici.p[0]) && proche(t.ancre[1], ici.p[1]) && t.ancre[2] === 0);
    });
    test('points tournants : fractions de la 2D, triées ; noms du départ, de l\'arrivée puis des points, espacement', () => {
        const wps = [{ icao: 'LFAA', lat: 45, lon: 2 }, { name: 'B', lat: 45.15, lon: 2.5 }, { name: 'A', lat: coin.lat, lon: coin.lon }, { icao: 'LFBB', lat: 45.3, lon: 2.5 }];
        const tp = pointsTournants(pts, wps);
        assert.deepEqual(tp.map(t => t.texte), ['A', 'B']);
        assert.ok(tp[0].frac < tp[1].frac);
        assert.deepEqual(pointsTournants(pts, null), []);
        const s = construireCoupe({ profile: { points: pts }, waypoints: wps, cruiseFt: 3000, depart: 'lfaa', arrivee: 'LFBB' });
        const n = noms(s);
        assert.deepEqual(n.map(t => [t.texte, t.role, t.aligne]), [['LFAA', 'depart', 'left'], ['LFBB', 'arrivee', 'right'], ['A', 'tournant', 'center'], ['B', 'tournant', 'center']]);
        assert.ok(proche(n[2].espacement, Math.min(tp[0].frac, tp[1].frac - tp[0].frac)));
        assert.ok(proche(n[3].espacement, Math.min(tp[1].frac - tp[0].frac, 1 - tp[1].frac)));
        const nm = s.textes.filter(t => t.style === 'nm');
        assert.equal(nm.length, 3);
        assert.ok(nm.every(t => /^\d+ NM$/.test(t.texte) && t.decalage[1] > n[0].decalage[1]), 'distances sous les noms, comme la 2D');
    });
    test('espaces : nom et limites de la 2D en haut du rectangle, place disponible jusqu\'au relief', () => {
        const s = construireCoupe({ profile: { points: route(21, 2.5, 45, 800) }, zones: [groupe('CTR TEST', [{ fa: 0.4, fb: 0.6, lo: 0, up: 2500 }])], cruiseFt: 3000, plafondFt: 5000 });
        const [nom, lim] = s.textes.filter(t => t.id === 0);
        assert.equal(nom.texte, 'CTR TEST');
        assert.equal(lim.texte, 'SFC – 2500 ft');
        assert.ok(proche(nom.ancre[2], hauteurScene(2500, s.exag)));
        assert.ok(lim.decalage[1] > nom.decalage[1]);
        assert.ok(proche(nom.cadreKm.bas, hauteurScene(2500, s.exag) - hauteurScene(800, s.exag)));
        const L = profileLengthKm(route(21));
        assert.ok(Math.abs(nom.cadreKm.gauche + nom.cadreKm.droite - 0.2 * L) < 0.01 * L);
    });
    test('altitude de chaque branche au-dessus du palier, comme la 2D', () => {
        const legPts = [[0, 500], [0.1, 3000], [0.4, 3000], [0.5, 3500], [0.6, 3500], [0.9, 3500], [1, 500]];
        const segs = [{ f0: 0, f1: 0.5, altFt: 3000 }, { f0: 0.5, f1: 1, altFt: 3500 }];
        assert.deepEqual(altitudesBranches(segs, legPts), [{ fa: 0.1, fb: 0.4, altFt: 3000 }, { fa: 0.6, fb: 0.9, altFt: 3500 }]);
        assert.deepEqual(altitudesBranches(null, [[0, 0], [0.1, 2000], [0.9, 2000], [1, 0]], 2000), [{ fa: 0.1, fb: 0.9, altFt: 2000 }]);
        assert.deepEqual(altitudesBranches(segs, legPts.slice(1)), []);
        const s = construireCoupe({ profile: { points: route(21) }, legProfilePts: legPts, legSegs: segs, cruiseFt: 3000 });
        const alt = s.textes.filter(t => t.style === 'altitude');
        assert.deepEqual(alt.map(t => t.texte), ['3000 ft', '3500 ft']);
        assert.ok(proche(alt[0].ancre[2], hauteurScene(3000, s.exag)) && alt[0].vertical === 'bas' && alt[0].decalage[1] < 0);
    });
});

describe('coupe 3D : nuages découpés par segment, mention CB, route vide', () => {
    const coude = Array.from({ length: 21 }, (_, i) => {
        const t = i / 20;
        return t <= 0.5 ? { lat: 45, lon: 2 + t, elevFt: 400, frac: t } : { lat: 45 + (t - 0.5), lon: 2.5, elevFt: 400, frac: t };
    });
    const couche = { samples: [0, 0.25, 0.5, 0.75, 1].map(frac => ({ frac, levels: [{ hPa: 925, altFt: 2500, cover: 100 }] })) };
    test('chaque morceau de nuage reste dans le plan de son segment : profondeur locale, normale de la branche', () => {
        const s = construireCoupe({ profile: { points: coude }, cruiseFt: 3000, plafondFt: 6000, nuages: couche });
        const { xy, fr } = s.chemin;
        assert.ok(s.nuages.length > 10, 'un morceau par segment couvert');
        assert.ok(new Set(s.nuages.map(n => n.segment)).size > 10);
        s.nuages.forEach(n => {
            const a = xy[n.segment], b = xy[n.segment + 1];
            const sur = p => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
            n.sous.flat().forEach(p => assert.ok(sur(p) < 1e-6, `segment ${n.segment}`));
            assert.ok(proche(n.frac, (fr[n.segment] + fr[n.segment + 1]) / 2));
            assert.deepEqual(n.repere, pointRecul(s.chemin, n.segment, RECUL_NUAGE));
            assert.ok(proche(n.cadre[0][0], a[0], 1e-9) && proche(n.cadre[1][0], b[0], 1e-9));
            assert.ok(proche(n.cadre[0][2], hauteurScene(6000, s.exag), 1e-9) && proche(n.cadre[2][2], hauteurScene(s.plancherFt, s.exag), 1e-9));
        });
        const avant = s.nuages.find(n => n.frac < 0.5), apres = s.nuages.find(n => n.frac > 0.5);
        assert.ok(Math.abs(avant.normale[0]) < 1e-6 && Math.abs(apres.normale[1]) < 1e-6, 'normale propre à chaque branche du coude');
    });
    test('point de tri en retrait sur la coupe : entre la face avant et le milieu du dessus', () => {
        const s = construireCoupe({ profile: { points: route(11) }, cruiseFt: 3000 });
        const { xy, arriere } = s.chemin;
        const r = pointRecul(s.chemin, 3, 0.4);
        const av = [(xy[3][0] + xy[4][0]) / 2, (xy[3][1] + xy[4][1]) / 2], ar = [(arriere[3][0] + arriere[4][0]) / 2, (arriere[3][1] + arriere[4][1]) / 2];
        assert.ok(proche(r[0], av[0] + 0.4 * (ar[0] - av[0]), 1e-9) && proche(r[1], av[1] + 0.4 * (ar[1] - av[1]), 1e-9));
        assert.ok(RECUL_NUAGE > 0 && RECUL_NUAGE < RECUL_GRILLE && RECUL_GRILLE < 0.5, 'nuage derrière la face avant, grille sous les nuages comme la 2D, dessus du relief derrière les deux');
        s.reperes.grille.forEach(g => assert.equal(g.reperes.length, g.segments.length));
    });
    test('CB possible : texte de la 2D, même clé et même couleur, au-dessus de la tour, vu seulement de face', () => {
        const niveaux = [{ hPa: 925, altFt: 2500, cover: 90 }, { hPa: 850, altFt: 5000, cover: 90 }, { hPa: 700, altFt: 10000, cover: 90 }];
        const samples = [0, 0.25, 0.5, 0.75, 1].map((frac, i) => ({ frac, levels: niveaux, cape: i === 2 ? 1500 : 0, weatherCode: i === 2 ? 95 : 0 }));
        const langue = state.lang;
        try {
            state.lang = 'fr';
            const s = construireCoupe({ profile: { points: route(21) }, cruiseFt: 3000, plafondFt: 8000, nuages: { samples } });
            const cb = s.textes.filter(t => t.style === 'cb');
            assert.equal(cb.length, 1);
            assert.equal(cb[0].texte, I18N.fr.elevCbPossible);
            assert.equal(cb[0].couleur, COULEUR_CB);
            assert.ok(proche(cb[0].ancre[0], positionSurChemin(s.chemin, 0.5).p[0], 1e-9));
            assert.ok(proche(cb[0].ancre[2], hauteurScene(Math.min(SOMMET_CB_MIN_FT, 8000), s.exag), 1e-9), 'en haut de la tour, rognée au plafond');
            assert.ok(cb[0].vertical === 'bas' && cb[0].decalage[1] < 0, 'écrit au-dessus');
            assert.ok(cb[0].normale && Math.hypot(cb[0].normale[0], cb[0].normale[1]) > 0.99, 'normale de la coupe pour le cacher vu de dos');
            assert.ok(s.nuages.some(n => n.type === 'cb'));
            state.lang = 'en';
            const en = construireCoupe({ profile: { points: route(21) }, cruiseFt: 3000, plafondFt: 8000, nuages: { samples } });
            assert.equal(en.textes.find(t => t.style === 'cb').texte, I18N.en.elevCbPossible);
        } finally {
            state.lang = langue;
        }
        const calme = construireCoupe({ profile: { points: route(21) }, cruiseFt: 3000, plafondFt: 8000, nuages: { samples: samples.map(x => ({ ...x, cape: 0, weatherCode: 0 })) } });
        assert.equal(calme.textes.filter(t => t.style === 'cb').length, 0);
    });
    test('profil sans aucun point valide : ni panneau, ni nuage, ni trajectoire parasites à l\'origine', () => {
        const invalides = [{ lat: NaN, lon: 2, elevFt: 0, frac: 0 }, { lat: 45, lon: null, elevFt: 0, frac: 1 }];
        const s = construireCoupe({ profile: { points: invalides }, zones: [groupe('TMA TEST', [{ fa: 0.2, fb: 0.6, lo: 1500, up: 4500 }])], nuages: couche, cruiseFt: 3000 });
        assert.deepEqual(s.volumes, []);
        assert.deepEqual(s.nuages, []);
        assert.equal(s.trajectoire, null);
        assert.deepEqual(s.textes, []);
    });
});
test('nuages en 3D : la hauteur des boules compense l\'écart entre échelle horizontale et verticale de la scène', () => {
    const { largeur: W, hauteur: H } = GRAPHIQUE_NUAGES;
    const chemin = { xy: [[0, 0], [60, 0], [60, 40]] };
    const attendu = (100 / W) / (hauteurScene(6000, 10) / H);
    assert.ok(Math.abs(etirementNuages(chemin, 10, 6000, 0) - attendu) < 1e-9);
    assert.equal(etirementNuages({ xy: [[0, 0], [10000, 0]] }, 1, 1000), 5);
    assert.equal(etirementNuages({ xy: [[0, 0], [0.001, 0]] }, 20, 20000), 0.2);
    assert.equal(etirementNuages({ xy: [[0, 0]] }, 10, 6000), 1);
    assert.equal(etirementNuages(chemin, 10, 0, 0), 1);
});
