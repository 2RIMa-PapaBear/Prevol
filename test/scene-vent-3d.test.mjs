import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    composantesPiste, couleurTravers, sceneComposantes, angleCorrection, placerAvion, sceneAvion,
    cisaillements, sceneAltitude, scenePistes, dansPolygone, pisteSousPointeur, cameraSeuil, cameraSeuilCentree,
    interpolerVent, lignesCartouche, cotesComposantes, soleilDansLaVue, capVrai, optionsVueSeuil, REGLAGES_SEUIL_APPLI, FORMATS_SEUIL, boiteDe, recouvre, placerEtiquettes, REGLAGES_COMPOSANTES, trainees, projeterTrainees, soleilDepuisSunCalc, eclairageSoleil, textePosSoleil, couleurVitesse,
    marquagesPiste, PEINTURE_PISTE, BALISE_EXTREMITE, teinteTheme, COULEURS_ALERTE,
} from '../js/scene-vent-3d.js';
import { camera, projeter, projeterPolygone, projeterSegment, ombreAuSol, RAYON_SOL } from '../js/manche-a-air.js';
import { flecheInclinee, repereFleche } from '../js/rose-3d.js';
import { teintePiste, runwaySurfacePaint } from '../js/runway-paint.js';

const cam = camera({ azimut: 0, elevation: 26, distance: 12.5, cible: [0, 0, 1.9], focale: 450, cx: 200, cy: 90 });
const VENT = { dir: 250, speed: 14, gust: 24 };

describe('vent 3D : découpe au plan proche', () => {
    const seuil = cameraSeuil(220, { focale: 300, cx: 200, cy: 130 });
    test('un polygone entièrement devant reste entier', () => {
        assert.equal(projeterPolygone([[0, 0, 0], [1, 0, 0], [1, 1, 0]], cam).length, 3);
    });
    test('un polygone entièrement derrière la caméra disparaît', () => {
        assert.deepEqual(projeterPolygone([[0, -30, 0], [1, -30, 0], [1, -31, 0]], cam), []);
    });
    test('depuis le seuil, le disque de la rose est coupé mais reste dessiné', () => {
        const disque = Array.from({ length: 72 }, (_, i) => [RAYON_SOL * Math.sin(i * 5 * Math.PI / 180), RAYON_SOL * Math.cos(i * 5 * Math.PI / 180), 0]);
        const p = projeterPolygone(disque, seuil);
        assert.ok(p.length >= 3 && p.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
    });
    test('segment à cheval sur le plan proche : raccourci, jamais inversé', () => {
        const s = projeterSegment([0, -30, 0], [0, 0, 0], cam);
        assert.ok(s && s.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
        assert.equal(projeterSegment([0, -30, 0], [0, -31, 0], cam), null);
    });
});

describe('vent 3D : composantes sur la piste (premier vent du message, rafale comprise, R154)', () => {
    test('R154 : vent du 250° 14G24 sur la 22 : face 12 kt au vent moyen, travers 12 kt à la rafale, venant de droite', () => {
        const c = composantesPiste(VENT, 220);
        assert.equal(Math.round(c.face), 12);
        assert.equal(Math.round(c.travers), 12);
        assert.equal(c.cote, 'D');
    });
    test('R154 : le secteur variable n\'entre pas dans les composantes, la rafale oui (31017G30KT 280V350 sur la 04)', () => {
        const c = composantesPiste({ dir: 310, speed: 17, gust: 30, varFrom: 280, varTo: 350 }, 39);
        assert.equal(Math.round(c.travers), 30);
        assert.equal(Math.round(c.face), 0);
        assert.equal(Math.round(composantesPiste({ dir: 220, speed: 10, gust: 20 }, 40).face), -20, 'vent arrière à la rafale');
    });
    test('vent arrière : composante de face négative', () => {
        assert.ok(composantesPiste({ dir: 40, speed: 10 }, 220).face < 0);
    });
    test('couleur du travers : vert, orange aux 2/3 du démontré, rouge au-delà', () => {
        assert.deepEqual(couleurTravers(5, 15), [74, 222, 128]);
        assert.deepEqual(couleurTravers(11, 15), [251, 191, 36]);
        assert.deepEqual(couleurTravers(15, 15), [239, 68, 68]);
    });
    test('scène : une flèche de face et une de travers, étiquetées', () => {
        const s = sceneComposantes(cam, VENT, 220, { traversMax: 15 });
        assert.equal(s.marquages.length, 2);
        assert.deepEqual(s.etiquettes.map(e => e.texte), ['Face 12 kt', 'Travers 12 kt']);
    });
    test('vent arrière : étiquette « Arrière », en anglais « Tail »', () => {
        assert.match(sceneComposantes(cam, { dir: 40, speed: 10 }, 220).etiquettes[0].texte, /^Arrière/);
        assert.match(sceneComposantes(cam, { dir: 40, speed: 10 }, 220, { isFr: false }).etiquettes[0].texte, /^Tail/);
    });
});

describe('vent 3D : cartouche des valeurs, hors de la scène', () => {
    test('vent, vent de face et vent de travers, chacun avec sa couleur', () => {
        const l = lignesCartouche(VENT, { capPiste: 220, composantes: true, traversMax: 15 });
        assert.deepEqual(l.map(x => x.texte), ['Vent 250° 14 kt · rafales 24 kt', 'Vent de face 12 kt', 'Vent de travers 12 kt · max 15 kt']);
        assert.deepEqual(l[1].couleur, [74, 222, 128]);
        assert.deepEqual(l[2].couleur, [251, 191, 36]);
    });
    test('vent arrière en rouge, secteur variable, VRB et calme', () => {
        assert.deepEqual(lignesCartouche({ dir: 40, speed: 10 }, { capPiste: 220, composantes: true })[1].couleur, [239, 68, 68]);
        assert.equal(lignesCartouche({ dir: 270, speed: 8, varFrom: 230, varTo: 300 })[0].texte, 'Vent 270° 8 kt · 230°–300°');
        assert.equal(lignesCartouche({ dir: null, speed: 3 })[0].texte, 'Vent VRB 3 kt');
        assert.equal(lignesCartouche({ dir: 0, speed: 0 })[0].texte, 'Vent calme');
    });
    test('sans composantes demandées, la seule ligne est le vent ; en anglais', () => {
        assert.equal(lignesCartouche(VENT, { capPiste: 220 }).length, 1);
        assert.equal(lignesCartouche(VENT, { isFr: false })[0].texte, 'Wind 250° 14 kt · gusts 24 kt');
    });
});

describe('vue seuil : flèches de face et de travers de part et d\'autre de la piste', () => {
    const lateral = (p, cap) => p[0] * Math.cos(cap * Math.PI / 180) - p[1] * Math.sin(cap * Math.PI / 180);
    const long = (p, cap) => p[0] * Math.sin(cap * Math.PI / 180) + p[1] * Math.cos(cap * Math.PI / 180);
    test('vent venant de droite : travers à droite, face à gauche ; et l\'inverse', () => {
        assert.deepEqual(cotesComposantes({ cote: 'D' }), { travers: 1, face: -1 });
        assert.deepEqual(cotesComposantes({ cote: 'G' }), { travers: -1, face: 1 });
    });
    test('vent du 300° sur la 22 : la flèche de travers part du côté droit et pointe vers la piste', () => {
        const { placements } = sceneComposantes(cam, { dir: 300, speed: 14 }, 220);
        const { a, b } = placements.travers;
        assert.ok(lateral(a, 220) > lateral(b, 220) && lateral(b, 220) > 0.3);
    });
    test('vent du 140° sur la 22 : la flèche de travers part du côté gauche', () => {
        const { placements } = sceneComposantes(cam, { dir: 140, speed: 14 }, 220);
        assert.ok(lateral(placements.travers.a, 220) < lateral(placements.travers.b, 220));
        assert.ok(lateral(placements.travers.b, 220) < -0.3);
    });
    test('la flèche de face est du côté opposé au travers et pointe vers le pilote', () => {
        const { placements } = sceneComposantes(cam, { dir: 250, speed: 14 }, 220);
        assert.ok(lateral(placements.face.a, 220) < 0);
        assert.ok(long(placements.face.b, 220) < long(placements.face.a, 220));
    });
    test('vent arrière : la flèche pointe vers le bout de piste', () => {
        const { placements } = sceneComposantes(cam, { dir: 40, speed: 10 }, 220);
        assert.ok(long(placements.face.b, 220) > long(placements.face.a, 220));
    });
    test('réglages : l\'avance déplace la flèche de face le long de la piste', () => {
        const centre = r => {
            const { a, b } = sceneComposantes(cam, VENT, 220, { reglages: r }).placements.face;
            return long([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], 220);
        };
        assert.ok(centre({ avanceFace: 0.8 }) > centre({ avanceFace: 0 }));
        assert.ok(REGLAGES_COMPOSANTES.avanceFace < REGLAGES_COMPOSANTES.avanceTravers);
    });
    test('par défaut, la flèche de face est plus près du seuil que la flèche de travers, de l\'autre côté de la piste', () => {
        const { placements } = sceneComposantes(cam, VENT, 220);
        const milieu = ({ a, b }) => long([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], 220);
        const travers = placements.travers;
        assert.ok(milieu(placements.face) < long(travers.a, 220));
        assert.ok(Math.sign(lateral(placements.face.a, 220)) === -Math.sign(lateral(travers.a, 220)));
    });
    test('étiquettes posées à côté des flèches, avec la vitesse', () => {
        const s = sceneComposantes(cam, VENT, 220);
        assert.deepEqual(s.etiquettes.map(e => e.cle), ['face', 'travers']);
    });
});

describe('vue seuil : face et travers se distinguent de la flèche du vent', () => {
    test('par défaut, face et travers sont peints au sol, sans volume', () => {
        const s = sceneComposantes(cam, VENT, 220);
        assert.equal(s.solides.length, 0);
        assert.deepEqual(s.marquages.map(m => m.cle), ['face', 'travers']);
        s.marquages.forEach(m => assert.ok(m.points.length >= 3));
    });
    test('style « relief » : flèches en volume, sans marquage', () => {
        const s = sceneComposantes(cam, VENT, 220, { reglages: { style: 'relief' } });
        assert.ok(s.solides.length > 0);
        assert.equal(s.marquages.length, 0);
    });
    test('les étiquettes évitent aussi les flèches peintes', () => {
        sceneComposantes(cam, VENT, 220).etiquettes.forEach(e => assert.ok(e.boite && e.boite.x1 > e.boite.x0));
    });
});

describe('vue seuil : flèche inclinée vers la caméra', () => {
    test('sans inclinaison, la face de la flèche regarde le ciel', () => {
        const r = repereFleche([0, 0, 0.5], [1, 0, 0.5], 0);
        assert.ok(Math.abs(r.w[2] - 1) < 1e-9);
    });
    test('inclinée de 40°, elle se tourne vers la caméra', () => {
        const f = flecheInclinee([3, 0], [1, 0], cam, { roulis: 40 });
        const milieu = [2, 0, 0.42];
        const vers = [cam.position[0] - milieu[0], cam.position[1] - milieu[1], cam.position[2] - milieu[2]];
        const plat = repereFleche([3, 0, 0.42], [1, 0, 0.42], 0);
        const dot = w => w[0] * vers[0] + w[1] * vers[1] + w[2] * vers[2];
        assert.ok(dot(f.repere.w) >= dot(plat.w) - 1e-9);
        assert.ok(f.faces.length > 3);
    });
    test('plongée : la base plus haute que la pointe', () => {
        const f = flecheInclinee([3, 0], [1, 0], cam, { zA: 1, zB: 0.4 });
        assert.ok(f.point(0, 0)[2] > f.point(f.longueur, 0)[2]);
    });
});

describe('vue seuil : soleil réel dessiné en 3D', () => {
    const seuil = cameraSeuil(220, { focale: 378, cx: 380, cy: 210 });
    test('soleil devant le pilote : dessiné au-dessus du centre de l\'image', () => {
        const s = soleilDansLaVue(seuil, eclairageSoleil(220, 10), 760, 420);
        assert.ok(s && Math.abs(s.x - 380) < 1 && s.y < 210);
        assert.equal(s.bas, false);
    });
    test('soleil dans le dos ou sous l\'horizon : pas dessiné', () => {
        assert.equal(soleilDansLaVue(seuil, eclairageSoleil(40, 20), 760, 420), null);
        assert.equal(soleilDansLaVue(seuil, eclairageSoleil(220, -5), 760, 420), null);
    });
    test('soleil bas : teinte orangée', () => {
        assert.equal(soleilDansLaVue(seuil, eclairageSoleil(220, 4), 760, 420).bas, true);
    });
});

describe('vue seuil : les annotations ne masquent jamais les flèches', () => {
    const fleche = { x0: 100, y0: 100, x1: 200, y1: 130 };
    const autre = { x0: 230, y0: 90, x1: 300, y1: 140 };
    test('boîte englobante et recouvrement', () => {
        assert.deepEqual(boiteDe([[[1, 5], [3, 2]], [[0, 4]]]), { x0: 0, y0: 2, x1: 3, y1: 5 });
        assert.equal(boiteDe([]), null);
        assert.ok(recouvre(fleche, { x0: 150, y0: 120, x1: 160, y1: 140 }));
        assert.ok(!recouvre(fleche, { x0: 210, y0: 100, x1: 220, y1: 110 }));
    });
    test('étiquette posée sur sa flèche : déplacée à côté, sans toucher aucune flèche', () => {
        const [e] = placerEtiquettes([{ x: 150, y: 115, largeur: 60, hauteur: 18, boite: fleche }], [fleche, autre], { largeur: 600, hauteur: 400 });
        const r = { x0: e.x - 30, y0: e.y - 9, x1: e.x + 30, y1: e.y + 9 };
        assert.ok(!recouvre(r, fleche) && !recouvre(r, autre));
        assert.equal(e.masque, false);
    });
    test('déjà libre : l\'étiquette ne bouge pas', () => {
        const [e] = placerEtiquettes([{ x: 150, y: 300, largeur: 60, hauteur: 18, boite: fleche }], [fleche], { largeur: 600, hauteur: 400 });
        assert.deepEqual([e.x, e.y], [150, 300]);
    });
    test('deux étiquettes ne se chevauchent pas', () => {
        const [a, b] = placerEtiquettes([
            { x: 150, y: 300, largeur: 60, hauteur: 18, boite: fleche },
            { x: 160, y: 305, largeur: 60, hauteur: 18, boite: fleche },
        ], [fleche], { largeur: 600, hauteur: 400 });
        assert.ok(!recouvre({ x0: a.x - 30, y0: a.y - 9, x1: a.x + 30, y1: a.y + 9 }, { x0: b.x - 30, y0: b.y - 9, x1: b.x + 30, y1: b.y + 9 }));
    });
    test('l\'étiquette reste dans l\'image', () => {
        const bord = { x0: 0, y0: 100, x1: 40, y1: 130 };
        const [e] = placerEtiquettes([{ x: 20, y: 115, largeur: 60, hauteur: 18, boite: bord }], [bord], { largeur: 600, hauteur: 400 });
        assert.ok(e.x - 30 >= 0);
    });
    test('aucune place libre : l\'étiquette est quand même ramenée dans l\'image', () => {
        const tout = { x0: 0, y0: 0, x1: 100, y1: 40 };
        const [e] = placerEtiquettes([{ x: 95, y: 20, largeur: 60, hauteur: 18, boite: tout }], [tout], { largeur: 100, hauteur: 40 });
        assert.ok(e.x - 30 >= 0 && e.x + 30 <= 100);
        assert.ok(e.y - 9 >= 0 && e.y + 9 <= 40);
        assert.equal(e.masque, true);
    });
    test('scène réelle : chaque étiquette connaît la boîte de sa flèche', () => {
        const s = sceneComposantes(cameraSeuil(220, { focale: 378, cx: 380, cy: 210 }), VENT, 220);
        s.etiquettes.forEach(e => assert.ok(e.boite && e.boite.x1 > e.boite.x0));
    });
});

describe('vent 3D : avion en finale', () => {
    test('angle de correction : asin(travers / vitesse), nez dans le vent', () => {
        assert.ok(Math.abs(angleCorrection(12, 'D', 65) - Math.asin(12 / 65) * 180 / Math.PI) < 1e-9);
        assert.ok(angleCorrection(12, 'G', 65) < 0);
        assert.equal(angleCorrection(0, 'D', 65), 0);
    });
    test('l\'avion approche par le seuil de la 22 (côté nord-est) et descend', () => {
        const loin = placerAvion(220, { t: 0 }), pres = placerAvion(220, { t: 5 });
        assert.ok(loin.position[0] > 0 && loin.position[1] > 0);
        assert.ok(pres.position[2] < loin.position[2]);
    });
    test('scène : faces de l\'avion et texte de correction', () => {
        const s = sceneAvion(cam, VENT, 220, { t: 1 });
        assert.ok(s.solides.length > 5);
        assert.match(s.texte, /^Correction de dérive 11° à droite$/);
    });
});

describe('vent 3D : vent en altitude', () => {
    const vents = [{ altFt: 1000, dir: 240, vitesse: 15 }, { altFt: 2000, dir: 260, vitesse: 22 }, { altFt: 3000, dir: 300, vitesse: 30 }];
    test('cisaillement signalé seulement au-delà de 30° ou 15 kt', () => {
        assert.deepEqual(cisaillements(vents), [{ de: 2000, a: 3000, rotation: 40, ecartVitesse: 8 }]);
    });
    test('rotation calculée par le plus court chemin à travers le nord', () => {
        assert.equal(cisaillements([{ altFt: 1000, dir: 350, vitesse: 10 }, { altFt: 2000, dir: 10, vitesse: 10 }]).length, 0);
    });
    test('scène : une étiquette par niveau et une alerte', () => {
        const s = sceneAltitude(cam, vents);
        assert.equal(s.etiquettes.length, 3);
        assert.match(s.etiquettes[0].texte, /^1000 ft · 240°\/15 kt$/);
        assert.equal(s.alertes.length, 1);
    });
});

describe('vent 3D : toutes les pistes', () => {
    const liste = [{ cap: 220, nom: '22', nomOppose: '04' }, { cap: 260, nom: '26', nomOppose: '08', fermee: true }];
    test('piste fermée : deux croix rouges', () => {
        const s = scenePistes(cam, liste, 0);
        assert.equal(s[1].croix.length, 4);
        assert.equal(s[0].croix.length, 0);
        assert.ok(s[0].actif && !s[1].actif);
    });
    test('point dans un polygone', () => {
        assert.ok(dansPolygone(1, 1, [[0, 0], [2, 0], [2, 2], [0, 2]]));
        assert.ok(!dansPolygone(3, 1, [[0, 0], [2, 0], [2, 2], [0, 2]]));
    });
    test('toucher une piste : la piste non active passe devant', () => {
        const pistes = [{ index: 0, actif: true, polygone: [[0, 0], [10, 0], [10, 10], [0, 10]] }, { index: 1, actif: false, polygone: [[5, 5], [15, 5], [15, 15], [5, 15]] }];
        assert.equal(pisteSousPointeur(7, 7, pistes), 1);
        assert.equal(pisteSousPointeur(2, 2, pistes), 0);
        assert.equal(pisteSousPointeur(50, 50, pistes), null);
    });
});

describe('vent 3D : vue depuis le seuil', () => {
    test('la caméra regarde dans l\'axe de la piste, depuis l\'avant du seuil', () => {
        const c = cameraSeuil(220);
        assert.ok(c.position[0] > 0 && c.position[1] > 0);
        assert.ok(c.avant[0] < 0 && c.avant[1] < 0);
        assert.ok(projeter([0, 0, 0], c).devant);
    });
});

describe('vent 3D : lecture du TAF', () => {
    test('direction interpolée par le plus court chemin (350° → 010°)', () => {
        assert.equal(interpolerVent({ dir: 350, speed: 10 }, { dir: 10, speed: 10 }, 0.5).dir, 0);
    });
    test('bornes : départ à 0, arrivée à 1', () => {
        const a = { dir: 200, speed: 8 }, b = { dir: 250, speed: 18, gust: 28 };
        assert.equal(interpolerVent(a, b, 0).dir, 200);
        assert.equal(interpolerVent(a, b, 1).dir, 250);
        assert.equal(interpolerVent(a, b, 1).gust, 28);
    });
    test('vent VRB : bascule à mi-transition', () => {
        assert.equal(interpolerVent({ dir: 300, speed: 6 }, { dir: null, speed: 3 }, 0.2).dir, 300);
        assert.equal(interpolerVent({ dir: 300, speed: 6 }, { dir: null, speed: 3 }, 0.8).dir, null);
    });
});

describe('vent 3D : traînées de vent', () => {
    test('vent calme ou VRB : aucune traînée', () => {
        assert.deepEqual(trainees(1, { dir: 250, speed: 0 }), []);
        assert.deepEqual(trainees(1, { dir: null, speed: 5 }), []);
    });
    test('les traînées filent sous le vent : vent du 270°, vers l\'est', () => {
        const l = trainees(3, { dir: 270, speed: 15 });
        assert.ok(l.length > 5);
        l.forEach(tr => assert.ok(tr.tete[0] > tr.queue[0] && Math.abs(tr.tete[1] - tr.queue[1]) < 1e-9));
    });
    test('toutes dans le disque de la rose, et projetables', () => {
        const l = trainees(7, { dir: 250, speed: 14, gust: 24 });
        l.forEach(tr => assert.ok(Math.hypot(tr.tete[0], tr.tete[1]) <= RAYON_SOL));
        assert.equal(projeterTrainees(l, cam).length, l.length);
    });
    test('déterministes : même instant, mêmes traînées', () => {
        assert.deepEqual(trainees(4.2, VENT), trainees(4.2, VENT));
    });
});

describe('vent 3D : soleil réel', () => {
    test('SunCalc : azimut compté depuis le sud, converti en relèvement depuis le nord', () => {
        const s = soleilDepuisSunCalc({ azimuth: 0, altitude: 30 * Math.PI / 180 });
        assert.equal(s.azimut, 180);
        assert.ok(Math.abs(s.hauteur - 30) < 1e-9);
    });
    test('soleil au sud : ombre portée vers le nord, plus longue quand il est bas', () => {
        const haut = eclairageSoleil(180, 40), bas = eclairageSoleil(180, 12);
        const oh = ombreAuSol([0, 0, 1], haut.soleil), ob = ombreAuSol([0, 0, 1], bas.soleil);
        assert.ok(oh[1] > 0 && ob[1] > oh[1]);
    });
    test('nuit : pas d\'ombre, scène assombrie ; crépuscule entre les deux', () => {
        const nuit = eclairageSoleil(0, -15), crep = eclairageSoleil(250, -3), jour = eclairageSoleil(180, 30);
        assert.equal(nuit.ombres, false);
        assert.ok(nuit.assombrir > crep.assombrir && crep.assombrir > jour.assombrir);
        assert.equal(jour.assombrir, 0);
    });
    test('légende du soleil', () => {
        assert.equal(textePosSoleil(172.4, 19.2), 'Soleil au 172° · 19° de haut');
        assert.equal(textePosSoleil(300, -16), 'Nuit · soleil -16°');
        assert.equal(textePosSoleil(250, -3), 'Crépuscule · soleil -3°');
    });
});

describe('vent 3D : couleur par force du vent, comme la rose plate', () => {
    test('seuils 6, 12 et 28 kt', () => {
        assert.deepEqual([null, 0, 3, 11, 12, 27, 28].map(couleurVitesse), [[148, 163, 184], [74, 222, 128], [74, 222, 128], [74, 222, 128], [251, 191, 36], [251, 191, 36], [239, 68, 68]]);
    });
});

describe('appli : vue depuis le seuil sous la rose des vents', () => {
    test('cap vrai = QFU magnétique + déclinaison (est positive)', () => {
        assert.equal(capVrai(220, 1), 221);
        assert.equal(capVrai(359, 2), 1);
        assert.equal(capVrai(5, -10), 355);
        assert.equal(capVrai(220, undefined), 220);
        assert.equal(capVrai(null, 1), null);
    });
    test('piste en service : vue seuil, noms de piste, limite de travers de l\'avion', () => {
        const o = optionsVueSeuil({ hdg: 220, name: '22', oppositeName: '04' }, { declinaison: 1, vitesse: 14, traversMax: 15 });
        assert.equal(o.capPiste, 221);
        assert.deepEqual([o.rose.nomPiste, o.rose.nomOppose], ['22', '04']);
        assert.equal(o.extras.seuil, true);
        assert.equal(o.extras.cartouche, false);
        assert.equal(o.extras.composantes.traversMax, 15);
        assert.equal(o.extras.reglages.composantes, REGLAGES_SEUIL_APPLI.composantes);
        assert.deepEqual(o.vue, { hauteur: FORMATS_SEUIL.large.hauteur });
        assert.equal(o.extras.reglages.camera, FORMATS_SEUIL.large.camera);
        assert.deepEqual(o.rose.couleur, couleurVitesse(14));
    });
    test('piste publiée dans un seul sens : pas de nom opposé', () => {
        assert.equal(optionsVueSeuil({ hdg: 90, name: '09', oppositeName: null }).rose.nomOppose, '');
    });
    test('avion sans limite de travers : pas de seuil de couleur', () => {
        assert.equal(optionsVueSeuil({ hdg: 90, name: '09' }, { traversMax: undefined }).extras.composantes.traversMax, null);
        assert.equal(optionsVueSeuil({ hdg: 90, name: '09' }, { traversMax: 0 }).extras.composantes.traversMax, null);
    });
    test('format étroit (téléphone) : vue moins haute, caméra recadrée ; format inconnu : large', () => {
        const piste = { hdg: 220, name: '22', oppositeName: '04' };
        const etroit = optionsVueSeuil(piste, { format: 'etroit' });
        assert.equal(etroit.vue.hauteur, FORMATS_SEUIL.etroit.hauteur);
        assert.ok(FORMATS_SEUIL.etroit.hauteur < FORMATS_SEUIL.large.hauteur);
        assert.equal(etroit.extras.reglages.camera, FORMATS_SEUIL.etroit.camera);
        assert.equal(optionsVueSeuil(piste, { format: 'autre' }).vue.hauteur, FORMATS_SEUIL.large.hauteur);
    });
    test('revêtement : la piste 3D prend la teinte du dessin 2D ; inconnu : teinte neutre', () => {
        const piste = { hdg: 220, name: '22', oppositeName: '04' };
        const herbe = optionsVueSeuil(piste, { revetement: 'GRS' }).rose.revetement;
        assert.deepEqual(herbe, { couleur: runwaySurfacePaint('GRS', 0, 0, 'x').fill, balisee: false });
        assert.equal(optionsVueSeuil(piste, { revetement: 'GRV' }).rose.revetement.couleur, runwaySurfacePaint('GRV', 0, 0, 'x').fill);
        assert.equal(optionsVueSeuil(piste, { revetement: 'ASP' }).rose.revetement.balisee, true);
        assert.equal(optionsVueSeuil(piste, {}).rose.revetement, null);
        assert.equal(optionsVueSeuil(piste, { revetement: 'U' }).rose.revetement, null);
    });
    test('toutes les familles de revêtement ont une teinte', () => {
        for (const code of ['ASP', 'CON', 'MEM', 'GRS', 'GRV', 'COR', 'LAT', 'GVL', 'BRI', 'PSP', 'SNO', 'ICE', 'WAT']) {
            assert.match(teintePiste(code).couleur, /^#[0-9A-F]{6}$/i, code);
        }
    });
    test('piste fermée par NOTAM : signalée à la vue seuil', () => {
        assert.equal(optionsVueSeuil({ hdg: 220, name: '22', oppositeName: '04', closed: true }).rose.fermee, true);
        assert.equal(optionsVueSeuil({ hdg: 220, name: '22', oppositeName: '04' }).rose.fermee, false);
    });
    test('sans piste : manche seule, comme avant', () => {
        const o = optionsVueSeuil(null, { isFr: false, soleil: { lat: 1, lon: 2 } });
        assert.deepEqual(o, { capPiste: null, isFr: false, soleil: { lat: 1, lon: 2 } });
    });
});

describe('marquage de la piste vue du seuil', () => {
    const cam = cameraSeuil(220, { focale: 378, cx: 380, cy: 210 });
    const compte = (f, role) => f.filter(m => m.role === role).length;

    test('piste en dur : bandes de seuil, zones de visée et de toucher aux deux bouts, bords et axe', () => {
        const f = marquagesPiste(cam, 220, { balisee: true });
        assert.equal(compte(f, 'seuil'), 16);
        assert.equal(compte(f, 'visee'), 4);
        assert.equal(compte(f, 'toucher'), 8);
        assert.equal(compte(f, 'bord'), 2);
        assert.ok(compte(f, 'axe') >= 8);
        assert.ok(f.every(m => m.couleur === PEINTURE_PISTE && m.polygone.length >= 3));
        assert.equal(compte(f, 'coin') + compte(f, 'extremite'), 0);
    });

    test('piste en herbe : coins en L, balises rouges d\'extrémité, rectangles de bord, sans peinture d\'axe ni de seuil', () => {
        const f = marquagesPiste(cam, 220, { balisee: false });
        assert.equal(compte(f, 'coin'), 8);
        assert.equal(compte(f, 'extremite'), 4);
        assert.ok(f.filter(m => m.role === 'extremite').every(m => m.couleur === BALISE_EXTREMITE));
        assert.ok(compte(f, 'bord') >= 8 && compte(f, 'bord') % 2 === 0);
        assert.equal(compte(f, 'axe') + compte(f, 'seuil') + compte(f, 'visee'), 0);
    });

    test('vu du seuil : les bandes du seuil en service sont plus bas à l\'écran que celles du bout opposé', () => {
        const ys = marquagesPiste(cam, 220).filter(m => m.role === 'seuil').map(m => Math.max(...m.polygone.map(p => p[1])));
        const proches = ys.slice(0, 8), loin = ys.slice(8);
        assert.ok(Math.min(...proches) > Math.max(...loin));
    });

    test('sans cap de piste : aucun marquage', () => {
        assert.deepEqual(marquagesPiste(cam, null), []);
    });
});

describe('couleurs du thème dans la vue seuil', () => {
    const palette = { ok: [14, 124, 74], attention: [168, 76, 6], danger: [185, 28, 28] };
    test('vert, orange et rouge de la scène prennent les couleurs du thème (--c-ok, --c-warn, --c-bad)', () => {
        assert.deepEqual(teinteTheme(COULEURS_ALERTE.ok, palette), [14, 124, 74]);
        assert.deepEqual(teinteTheme(COULEURS_ALERTE.attention, palette), [168, 76, 6]);
        assert.equal(teinteTheme('rgb(239,68,68)', palette), 'rgb(185,28,28)');
        assert.equal(teinteTheme('rgb(74, 222, 128)', palette), 'rgb(14,124,74)');
    });
    test('vent faible : la flèche de la rose prend le même vert que le cartouche du vent', () => {
        const o = optionsVueSeuil({ hdg: 220, name: '22', oppositeName: '04' }, { vitesse: 7 });
        assert.deepEqual(teinteTheme(o.rose.couleur, palette), palette.ok);
    });
    test('autres couleurs et absence de palette : inchangées', () => {
        assert.deepEqual(teinteTheme([148, 163, 184], palette), [148, 163, 184]);
        assert.equal(teinteTheme('rgba(240, 244, 248, 0.92)', palette), 'rgba(240, 244, 248, 0.92)');
        assert.deepEqual(teinteTheme(COULEURS_ALERTE.ok, null), COULEURS_ALERTE.ok);
    });
});

describe('vue seuil : rose placée dans son cadre', () => {
    const bord = cam => {
        const ys = Array.from({ length: 72 }, (_, i) => projeter([RAYON_SOL * Math.sin(i * 5 * Math.PI / 180), RAYON_SOL * Math.cos(i * 5 * Math.PI / 180), 0], cam).y);
        return [Math.min(...ys), Math.max(...ys)];
    };
    for (const [nom, F] of Object.entries(FORMATS_SEUIL)) {
        test(`format ${nom} : le disque de la rose descend de 30 % de la marge du bas, à partir du centre`, () => {
            [40, 220, 310].forEach(cap => {
                const cam = cameraSeuilCentree(cap, F.hauteur, { ...F.camera, focale: F.hauteur * F.camera.zoom, cx: 240, cy: F.hauteur * 0.1 });
                const [haut, bas] = bord(cam);
                const m = (haut + (F.hauteur - bas)) / 2;
                assert.ok(Math.abs(haut - 1.3 * m) < 1e-6 && Math.abs((F.hauteur - bas) - 0.7 * m) < 1e-6, `${cap}° : ${haut} / ${F.hauteur - bas}`);
                assert.ok(haut > 0 && bas < F.hauteur, 'le disque tient dans le cadre');
            });
        });
    }
});

