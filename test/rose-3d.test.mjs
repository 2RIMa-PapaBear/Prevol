import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { longueurFleche, contourFleche, construireRose, flecheCylindrique, cercleAutour, axeFleche, fantomeRafale, eclaircir, bandeVariable } from '../js/rose-3d.js';
import { camera, RAYON_SOL } from '../js/manche-a-air.js';

const cam = camera({ azimut: 0, elevation: 50, distance: 10, cible: [0, 0, 0], focale: 350, cx: 140, cy: 100 });

describe('rose 3D : flèche du vent', () => {
    test('longueur croissante avec le vent, plafonnée à 50 kt', () => {
        assert.ok(longueurFleche(10) < longueurFleche(20));
        assert.equal(longueurFleche(50), longueurFleche(80));
        assert.equal(longueurFleche(0), RAYON_SOL * 0.2);
    });
    test('vent du 270° : la flèche part du bord ouest et pointe vers le centre', () => {
        const c = contourFleche(270, longueurFleche(20));
        const base = c[0], pointe = c[3];
        assert.ok(base[0] < -RAYON_SOL + 0.2);
        assert.ok(pointe[0] > base[0] && Math.abs(pointe[1]) < 1e-9);
    });
});

describe('rose 3D : scène', () => {
    test('36 graduations, 12 caps dont N E S O', () => {
        const r = construireRose(cam, {});
        assert.equal(r.graduations.length, 36);
        assert.equal(r.graduations.filter(g => g.fort).length, 12);
        assert.deepEqual(r.textes.filter(t => t.role === 'cardinal').map(t => t.texte), ['N', 'E', 'S', 'O']);
        assert.deepEqual(construireRose(cam, { isFr: false }).textes.filter(t => t.role === 'cardinal').map(t => t.texte), ['N', 'E', 'S', 'W']);
    });
    test('le disque a de l\'épaisseur : tranche visible seulement du côté de la caméra, sous le bord', () => {
        const t = construireRose(cam, {}).tranche;
        const n = t.length / 2;
        assert.ok(Number.isInteger(n) && n > 10 && n <= 37, `au plus la moitié avant : ${n} points`);
        for (let i = 0; i < n; i++) assert.ok(t[t.length - 1 - i][1] > t[i][1], 'le dessous est plus bas à l\'écran');
        const yBord = construireRose(cam, {}).disque.map(p => p[1]);
        assert.ok(Math.max(...t.map(p => p[1])) > Math.max(...yBord), 'la tranche dépasse sous le disque, côté caméra');
    });
    test('un petit bâton vertical tous les 30° sur le bord extérieur, points cardinaux compris', () => {
        const r = construireRose(cam, {});
        assert.equal(r.batons.length, 12);
        const nord = r.batons.find(b => b.cap === 0);
        const bordNord = r.graduations[0];
        assert.ok(Math.hypot(nord.x1 - bordNord.x1, nord.y1 - bordNord.y1) < 1e-9, 'pied sur le bord extérieur');
        r.batons.forEach(b => assert.ok(b.y2 < b.y1, 'le bâton monte'));
        assert.deepEqual(r.batons.map(b => b.cap), [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]);
        const plat = construireRose(camera({ azimut: 0, elevation: 0, distance: 10000, cible: [0, 0, 0], focale: 350000, cx: 140, cy: 100 }), {});
        const haut = cap => { const b = plat.batons.find(x => x.cap === cap); return b.y1 - b.y2; };
        [30, 60, 120, 300].forEach(c => assert.ok(Math.abs(haut(c) / haut(c - c % 90) - 0.5) < 0.05, `${c}° : moitié du cardinal`));
    });
    test('nord en haut : le N au-dessus du S, l\'E à droite de l\'O', () => {
        const t = Object.fromEntries(construireRose(cam, {}).textes.filter(x => x.role === 'cardinal').map(x => [x.texte, x]));
        assert.ok(t.N.y < t.S.y && t.E.x > t.O.x);
    });
    test('vue seuil : points cardinaux sur l\'anneau des caps, et non au-delà', () => {
        const r0 = Object.fromEntries(construireRose(cam, {}).textes.filter(x => x.role === 'cardinal').map(x => [x.texte, x]));
        const dedans = construireRose(cam, { cardinauxDedans: true }).textes;
        const N = dedans.find(x => x.texte === 'N'), cap030 = dedans.find(x => x.texte === '030');
        assert.deepEqual(dedans.filter(x => x.role === 'cardinal').map(x => x.texte), ['N', 'E', 'S', 'O']);
        assert.ok(N.y > r0.N.y, 'N rentré vers le centre');
        assert.ok(Math.abs(N.y - cap030.y) < Math.abs(r0.N.y - cap030.y), 'sur le même anneau que les caps');
    });
    test('piste 22 : le numéro 22 est peint au bout nord-est, le 04 au bout sud-ouest', () => {
        const r = construireRose(cam, { capPiste: 220, nomPiste: '22', nomOppose: '04' });
        assert.ok(r.piste.nomPiste.x > r.piste.nomOppose.x);
        assert.ok(r.piste.nomPiste.y < r.piste.nomOppose.y);
    });
    test('sans piste, pas de piste ; sans vent, pas de flèche', () => {
        const r = construireRose(cam, {});
        assert.equal(r.piste, null);
        assert.equal(r.fleche, null);
    });
    test('rafale : marque G25 seulement si la rafale dépasse le vent moyen', () => {
        assert.equal(construireRose(cam, { direction: 220, vitesse: 15, rafale: 25 }).fleche.rafale.texte, 'G25');
        assert.equal(construireRose(cam, { direction: 220, vitesse: 15 }).fleche.rafale, null);
    });
    test('vent VRB : cercle tournant au lieu d\'une flèche', () => {
        const f = construireRose(cam, { direction: null, vitesse: 3 }).fleche;
        assert.ok(f.tournant.length > 10 && !f.faces);
    });
    test('vent variable 230V300 : secteur et étiquettes 230° et 300°', () => {
        const s = construireRose(cam, { direction: 270, vitesse: 8, varFrom: 230, varTo: 300 }).secteur;
        assert.deepEqual(s.etiquettes.map(e => e.texte), ['230°', '300°']);
        assert.ok(s.arc.length >= 3);
    });
});

describe('rose 3D : flèche cylindrique', () => {
    const A = [2, 0, 0.6], B = [0, 0, 0.5];
    test('tige et pointe : des faces visibles, longueur exacte', () => {
        const f = flecheCylindrique(A, B, cam);
        assert.ok(f.faces.length > 10);
        assert.ok(Math.abs(f.longueur - Math.hypot(2, 0, 0.1)) < 1e-9);
    });
    test('faces triées du fond vers l\'avant', () => {
        const f = flecheCylindrique(A, B, cam);
        for (let i = 1; i < f.faces.length; i++) assert.ok(f.faces[i - 1].profondeur >= f.faces[i].profondeur);
    });
    test('cercle autour de l\'axe : tous les points au bon rayon, perpendiculaires à l\'axe', () => {
        const axe = axeFleche(A, B);
        cercleAutour(axe, 1, 0.3, 12).forEach(p => {
            const c = [A[0] + axe.d[0], A[1] + axe.d[1], A[2] + axe.d[2]];
            const v = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
            assert.ok(Math.abs(Math.hypot(...v) - 0.3) < 1e-9);
            assert.ok(Math.abs(v[0] * axe.d[0] + v[1] * axe.d[1] + v[2] * axe.d[2]) < 1e-9);
        });
    });
    test('ombre portée seulement avec un soleil', () => {
        assert.equal(flecheCylindrique(A, B, cam).ombre.length, 0);
        assert.ok(flecheCylindrique(A, B, cam, { soleil: [0.5, 0.5, 0.7] }).ombre.length >= 3);
    });
    test('éclaircir : 0 garde la couleur, 1 donne du blanc', () => {
        assert.deepEqual(eclaircir([100, 50, 0], 0), [100, 50, 0]);
        assert.deepEqual(eclaircir([100, 50, 0], 1), [255, 255, 255]);
    });
});

describe('rose 3D : rafales en fantôme', () => {
    const A = [2, 0, 0.6], B = [-1, 0, 0.5];
    test('flèche translucide à la longueur de la rafale', () => {
        assert.ok(fantomeRafale(cam, A, B, { couleur: [251, 191, 36] }).faces.length > 10);
    });
    test('plus visible pendant la bouffée, bornée', () => {
        const alpha = b => fantomeRafale(cam, A, B, { bouffee: b }).alpha;
        assert.ok(alpha(1) > alpha(0));
        assert.equal(alpha(3), alpha(1));
        assert.equal(alpha(-1), alpha(0));
    });
    test('rose : fantôme seulement si la rafale dépasse le vent moyen', () => {
        assert.ok(construireRose(cam, { direction: 220, vitesse: 15, rafale: 25 }).fleche.rafale.fantome.length > 0);
        assert.equal(construireRose(cam, { direction: 220, vitesse: 15, rafale: 12 }).fleche.rafale, null);
    });
});

describe('rose 3D : bande du vent variable sur le pourtour', () => {
    test('vent variable 230V300 : bande partielle', () => {
        const b = construireRose(cam, { direction: 270, vitesse: 8, varFrom: 230, varTo: 300 }).bande;
        assert.equal(b.complet, false);
        assert.ok(b.polygone.length >= 6);
    });
    test('VRB : bande sur tout le pourtour', () => {
        assert.equal(construireRose(cam, { direction: null, vitesse: 4 }).bande.complet, true);
    });
    test('vent établi ou calme : pas de bande', () => {
        assert.equal(construireRose(cam, { direction: 270, vitesse: 8 }).bande, null);
        assert.equal(construireRose(cam, { direction: null, vitesse: 0 }).bande, null);
    });
    test('bande plus large qu\'un secteur étroit : polygone fermé à l\'extérieur du disque', () => {
        assert.ok(bandeVariable(cam, 350, 30).length >= 6);
    });
});
