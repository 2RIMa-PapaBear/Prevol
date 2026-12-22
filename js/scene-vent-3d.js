import { projeter, projeterPolygone, projeterSegment, ombreAuSol, camera, RAYON_SOL, LUMIERE } from './manche-a-air.js';
import { teintePiste } from './runway-paint.js';
import { contourEntre, extrusion, facesSolide, flecheInclinee, pointEcran } from './rose-3d.js';
import { runwayWindComponents } from './wind-components.js';

const DEG = Math.PI / 180;
const VERT = [74, 222, 128], ORANGE = [251, 191, 36], ROUGE = [239, 68, 68], GRIS = [148, 163, 184];
const rgb = c => `rgb(${c.join(',')})`;
const norm360 = d => ((d % 360) + 360) % 360;
const demiLongueurPiste = rayon => rayon * 0.82;

export const COULEURS_ALERTE = { ok: VERT, attention: ORANGE, danger: ROUGE };

export function teinteTheme(couleur, palette) {
    if (!palette) return couleur;
    const enTableau = Array.isArray(couleur);
    const m = enTableau ? couleur : String(couleur ?? '').match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/)?.slice(1).map(Number);
    if (!m) return couleur;
    const cle = Object.keys(COULEURS_ALERTE).find(k => COULEURS_ALERTE[k].every((v, i) => v === m[i]));
    const theme = cle && palette[cle];
    if (!theme) return couleur;
    return enTableau ? theme : rgb(theme);
}

export function couleurVitesse(kt) {
    if (kt == null || !(kt >= 0)) return GRIS;
    if (kt < 12) return VERT;
    if (kt < 28) return ORANGE;
    return ROUGE;
}

function reperePiste(cap) {
    const c = cap * DEG;
    return { u: [Math.sin(c), Math.cos(c)], n: [Math.cos(c), -Math.sin(c)] };
}

export function composantesPiste(vent, capPiste) {
    const c = vent ? runwayWindComponents({ dir: vent.dir, speed: vent.speed, gust: vent.gust }, capPiste, 0) : null;
    if (!c) return null;
    return { face: c.headwindKt, travers: c.crosswindKt, cote: c.side, variable: c.variable };
}

export const REGLAGES_SEUIL_APPLI = {
    composantes: { style: 'peint' },
};

export const FORMATS_SEUIL = {
    large: { hauteur: 300, camera: { zoom: 1.05, elevation: 18, hauteurOeil: 3 } },
    etroit: { hauteur: 220, camera: { zoom: 0.95, elevation: 22, hauteurOeil: 3 } },
};

export function capVrai(capMagnetique, declinaison = 0) {
    if (!Number.isFinite(capMagnetique)) return null;
    const d = Number.isFinite(declinaison) ? declinaison : 0;
    return (((capMagnetique + d) % 360) + 360) % 360;
}

export function optionsVueSeuil(piste, { declinaison = 0, vitesse = 0, traversMax = null, isFr = true, soleil = null, format = 'large', revetement = null } = {}) {
    const F = FORMATS_SEUIL[format] || FORMATS_SEUIL.large;
    if (!piste || !Number.isFinite(piste.hdg)) return { capPiste: null, isFr, soleil };
    return {
        capPiste: capVrai(piste.hdg, declinaison),
        isFr,
        soleil,
        rose: { nomPiste: piste.name ?? '', nomOppose: piste.oppositeName ?? '', couleur: couleurVitesse(vitesse), revetement: teintePiste(revetement), fermee: !!piste.closed },
        vue: { hauteur: F.hauteur },
        extras: {
            seuil: true,
            cartouche: false,
            composantes: { traversMax: Number.isFinite(traversMax) && traversMax > 0 ? traversMax : null },
            reglages: { ...REGLAGES_SEUIL_APPLI, camera: F.camera },
        },
    };
}

export function couleurTravers(travers, traversMax) {
    if (!Number.isFinite(traversMax) || traversMax <= 0) return ORANGE;
    if (travers >= traversMax) return ROUGE;
    if (travers >= traversMax * 2 / 3) return ORANGE;
    return VERT;
}

export function boiteDe(polygones) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    polygones.forEach(p => p.forEach(([x, y]) => {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
    }));
    return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

export function recouvre(a, b, marge = 2) {
    return !!a && !!b && a.x0 < b.x1 + marge && a.x1 > b.x0 - marge && a.y0 < b.y1 + marge && a.y1 > b.y0 - marge;
}

export function placerEtiquettes(etiquettes, obstacles, { largeur = Infinity, hauteur = Infinity, ecart = 6 } = {}) {
    const posees = [];
    const obs = obstacles.filter(Boolean);
    return etiquettes.map(e => {
        const w = e.largeur, h = e.hauteur;
        const rect = ([x, y]) => ({ x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 });
        const candidats = [[e.x, e.y]];
        const b = e.boite;
        if (b) {
            const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
            const droite = b.x1 + ecart + w / 2, gauche = b.x0 - ecart - w / 2;
            const dessus = b.y0 - ecart - h / 2, dessous = b.y1 + ecart + h / 2;
            candidats.push([droite, cy], [gauche, cy], [cx, dessus], [cx, dessous],
                [droite, dessus], [gauche, dessus], [droite, dessous], [gauche, dessous]);
        }
        const dedans = r => r.x0 >= 0 && r.y0 >= 0 && r.x1 <= largeur && r.y1 <= hauteur;
        const libre = r => dedans(r) && !obs.some(o => recouvre(r, o)) && !posees.some(p => recouvre(r, p));
        const distance = ([x, y]) => Math.hypot(x - e.x, y - e.y);
        const libres = candidats.filter(c => libre(rect(c))).sort((p, q) => distance(p) - distance(q));
        const brut = libres[0] || candidats.find(c => dedans(rect(c)) && !obs.some(o => recouvre(rect(c), o))) || candidats[0];
        const borne = (v, demi, max) => (Number.isFinite(max) ? Math.max(demi, Math.min(max - demi, v)) : v);
        const choix = [borne(brut[0], w / 2, largeur), borne(brut[1], h / 2, hauteur)];
        posees.push(rect(choix));
        return { ...e, x: choix[0], y: choix[1], masque: !libres.length };
    });
}

export const REGLAGES_COMPOSANTES = { avanceFace: -0.6, ecartFace: 0.35, avanceTravers: -0.35, ecartTravers: 0.35, roulis: 35, hauteur: 0.15, style: 'peint' };

export function cotesComposantes(comp) {
    const travers = comp?.cote === 'G' ? -1 : 1;
    return { travers, face: -travers };
}

export function sceneComposantes(cam, vent, capPiste, { traversMax = null, rayon = RAYON_SOL, lumiere = LUMIERE, soleil = null, isFr = true, reglages = {} } = {}) {
    const comp = composantesPiste(vent, capPiste);
    if (!comp) return null;
    const R = { ...REGLAGES_COMPOSANTES, ...reglages };
    const { u, n } = reperePiste(capPiste);
    const L = demiLongueurPiste(rayon), demiLargeur = 0.3;
    const peint = R.style === 'peint';
    const forme = peint ? { tige: 0.13, aile: 0.32, tete: 0.42 } : { tige: 0.06, aile: 0.2, tete: 0.32 };
    const cotes = cotesComposantes(comp);
    const solides = [], ombres = [], etiquettes = [], placements = {}, marquages = [];
    const sur = (le, tr) => [u[0] * le + n[0] * tr, u[1] * le + n[1] * tr];
    const ajouterFleche = (cle, a, b, couleur, texte, ancre) => {
        let boite;
        if (peint) {
            const points = projeterPolygone(contourEntre(a, b, forme).map(([x, y]) => [x, y, 0.02]), cam);
            marquages.push({ cle, points, couleur: rgb(couleur) });
            boite = boiteDe([points]);
        } else {
            const f = flecheInclinee(a, b, cam, { zA: R.hauteur, zB: R.hauteur, roulis: R.roulis, epaisseur: 0.08, forme, couleur, lumiere, soleil });
            solides.push(...f.faces);
            ombres.push(f.ombre);
            boite = boiteDe(f.faces.map(face => face.points));
        }
        placements[cle] = { a, b, boite };
        const e = pointEcran([ancre[0], ancre[1], peint ? 0.05 : R.hauteur + 0.05], cam);
        if (e) etiquettes.push({ cle, texte, couleur: rgb(couleur), boite, ...e });
    };
    const face = comp.face;
    if (Math.abs(face) >= 0.5) {
        const longueur = Math.min(1.8, 0.5 + Math.abs(face) * 0.07);
        const lat = cotes.face * (demiLargeur + R.ecartFace + forme.aile);
        const centre = R.avanceFace * L;
        const vers = face > 0 ? -1 : 1;
        const a = sur(centre - vers * longueur / 2, lat), b = sur(centre + vers * longueur / 2, lat);
        const texte = face > 0 ? `${isFr ? 'Face' : 'Head'} ${Math.round(face)} kt` : `${isFr ? 'Arrière' : 'Tail'} ${Math.round(-face)} kt`;
        ajouterFleche('face', a, b, face > 0 ? VERT : ROUGE, texte, sur(centre, lat + cotes.face * 0.55));
    }
    if (comp.travers >= 0.5) {
        const longueur = Math.min(1.8, 0.5 + comp.travers * 0.07);
        const le = R.avanceTravers * L;
        const interieur = cotes.travers * (demiLargeur + R.ecartTravers);
        const exterieur = interieur + cotes.travers * longueur;
        const texte = `${isFr ? 'Travers' : 'Cross'} ${Math.round(comp.travers)} kt`;
        ajouterFleche('travers', sur(le, exterieur), sur(le, interieur), couleurTravers(comp.travers, traversMax), texte, sur(le, exterieur + cotes.travers * 0.5));
    }
    solides.sort((p, q) => q.profondeur - p.profondeur);
    return { comp, cotes, solides, ombres, marquages, etiquettes, placements };
}

export function lignesCartouche(vent, { capPiste = null, traversMax = null, composantes = false, isFr = true } = {}) {
    const lignes = [];
    if (!vent) return lignes;
    const v = Math.round(Number(vent.speed) || 0);
    const g = Number(vent.gust) > Number(vent.speed) ? Math.round(vent.gust) : null;
    if (v === 0) {
        lignes.push({ texte: isFr ? 'Vent calme' : 'Calm wind', couleur: GRIS });
    } else {
        const dir = vent.dir == null ? 'VRB' : `${String(Math.round(norm360(vent.dir))).padStart(3, '0')}°`;
        const rafale = g ? (isFr ? ` · rafales ${g} kt` : ` · gusts ${g} kt`) : '';
        const secteur = vent.varFrom != null && vent.varTo != null ? ` · ${vent.varFrom}°–${vent.varTo}°` : '';
        lignes.push({ texte: `${isFr ? 'Vent' : 'Wind'} ${dir} ${v} kt${rafale}${secteur}`, couleur: couleurVitesse(v) });
    }
    if (composantes && Number.isFinite(capPiste)) {
        const c = composantesPiste(vent, capPiste);
        if (c) {
            const face = Math.round(c.face);
            if (face >= 0) lignes.push({ texte: `${isFr ? 'Vent de face' : 'Headwind'} ${face} kt`, couleur: VERT });
            else lignes.push({ texte: `${isFr ? 'Vent arrière' : 'Tailwind'} ${-face} kt`, couleur: ROUGE });
            const max = Number.isFinite(traversMax) ? (isFr ? ` · max ${traversMax} kt` : ` · max ${traversMax} kt`) : '';
            lignes.push({ texte: `${isFr ? 'Vent de travers' : 'Crosswind'} ${Math.round(c.travers)} kt${max}`, couleur: couleurTravers(c.travers, traversMax) });
        }
    }
    return lignes;
}

export function angleCorrection(travers, cote, vitesseApproche = 65) {
    if (!(travers > 0) || !(vitesseApproche > 0) || !cote) return 0;
    const a = Math.asin(Math.min(1, travers / vitesseApproche)) / DEG;
    return cote === 'D' ? a : -a;
}

const ECHELLE_AVION = 1;
function boite(av0, av1, dr, ht0, ht1, drAvant = dr, ht1Avant = ht1) {
    const p = [
        [av0, -dr, ht0], [av0, dr, ht0], [av0, dr, ht1], [av0, -dr, ht1],
        [av1, -drAvant, ht0], [av1, drAvant, ht0], [av1, drAvant, ht1Avant], [av1, -drAvant, ht1Avant],
    ];
    return [
        [p[0], p[1], p[2], p[3]], [p[4], p[5], p[6], p[7]],
        [p[0], p[1], p[5], p[4]], [p[3], p[2], p[6], p[7]],
        [p[0], p[3], p[7], p[4]], [p[1], p[2], p[6], p[5]],
    ];
}

export function modeleAvion() {
    const pieces = [
        { faces: boite(-0.55, 0.45, 0.035, 0.0, 0.05, 0.075, 0.09), couleur: [236, 238, 242] },
        { faces: boite(-0.05, 0.16, 0.62, 0.015, 0.035), couleur: [226, 230, 236] },
        { faces: boite(-0.56, -0.43, 0.22, 0.035, 0.05), couleur: [226, 230, 236] },
        { faces: boite(-0.56, -0.4, 0.01, 0.05, 0.26, 0.01, 0.06), couleur: [200, 40, 40] },
        { faces: boite(0.12, 0.3, 0.06, 0.08, 0.13, 0.05, 0.095), couleur: [70, 110, 160] },
    ];
    return pieces.map(p => ({ couleur: p.couleur, faces: p.faces.map(f => f.map(([a, d, h]) => [a * ECHELLE_AVION, d * ECHELLE_AVION, h * ECHELLE_AVION])) }));
}

export function placerAvion(capPiste, { t = 0, cap = null, rayon = RAYON_SOL, periode = 7, rafales = false } = {}) {
    const { u } = reperePiste(capPiste);
    const L = demiLongueurPiste(rayon);
    const s = ((t / periode) % 1 + 1) % 1;
    const avantSeuil = 3.2 * (1 - s) - 0.4;
    const roule = avantSeuil < 0;
    const z = roule ? 0.03 : 0.03 + avantSeuil * 0.22 + (rafales ? 0.03 * Math.sin(t * 4.1) : 0);
    const position = [-u[0] * (L + avantSeuil), -u[1] * (L + avantSeuil), z];
    const roulis = (roule ? 0 : (rafales ? 7 : 2.5) * Math.sin(t * 2.7)) * DEG;
    const capNez = (roule ? capPiste : (cap ?? capPiste)) * DEG;
    return { position, capNez, roulis, roule };
}

export function avionDansLeMonde(placement) {
    const { position, capNez, roulis } = placement;
    const av = [Math.sin(capNez), Math.cos(capNez), 0];
    const dr0 = [Math.cos(capNez), -Math.sin(capNez), 0];
    const dr = [dr0[0] * Math.cos(roulis), dr0[1] * Math.cos(roulis), Math.sin(roulis)];
    const ht = [-dr0[0] * Math.sin(roulis), -dr0[1] * Math.sin(roulis), Math.cos(roulis)];
    const monde = ([a, d, h]) => [
        position[0] + av[0] * a + dr[0] * d + ht[0] * h,
        position[1] + av[1] * a + dr[1] * d + ht[1] * h,
        position[2] + av[2] * a + dr[2] * d + ht[2] * h,
    ];
    return modeleAvion().map(p => ({ couleur: p.couleur, faces: p.faces.map(f => f.map(monde)) }));
}

export function sceneAvion(cam, vent, capPiste, { t = 0, vitesseApproche = 65, rayon = RAYON_SOL, lumiere = LUMIERE, soleil = null, isFr = true } = {}) {
    const comp = composantesPiste(vent, capPiste);
    const correction = comp ? angleCorrection(comp.travers, comp.cote, vitesseApproche) : 0;
    const rafales = Number(vent?.gust) > Number(vent?.speed);
    const placement = placerAvion(capPiste, { t, cap: capPiste + correction, rayon, rafales });
    const pieces = avionDansLeMonde(placement);
    const faces = pieces.flatMap(p => p.faces);
    const couleurs = pieces.flatMap(p => p.faces.map(() => p.couleur));
    const solides = facesSolide(faces, cam, couleurs, lumiere);
    const ombres = faces.map(f => projeterPolygone(f.map(p => ombreAuSol(p, soleil)), cam)).filter(o => o.length);
    const arrondi = Math.round(Math.abs(correction));
    const texte = arrondi === 0
        ? (isFr ? 'Pas de correction de dérive' : 'No drift correction')
        : (isFr ? `Correction de dérive ${arrondi}° à ${correction > 0 ? 'droite' : 'gauche'}` : `Drift correction ${arrondi}° ${correction > 0 ? 'right' : 'left'}`);
    return { correction, placement, solides, ombres, texte };
}

export function cisaillements(vents, { ecartDirection = 30, ecartVitesse = 15 } = {}) {
    const alertes = [];
    for (let i = 1; i < vents.length; i++) {
        const a = vents[i - 1], b = vents[i];
        const dDir = Math.abs(((b.dir - a.dir + 540) % 360) - 180);
        const dV = Math.abs(b.vitesse - a.vitesse);
        if ((a.dir != null && b.dir != null && dDir >= ecartDirection) || dV >= ecartVitesse) {
            alertes.push({ de: a.altFt, a: b.altFt, rotation: Math.round(dDir), ecartVitesse: Math.round(dV) });
        }
    }
    return alertes;
}

export function sceneAltitude(cam, vents, { hauteurParMille = 1, base = 3.8, lumiere = LUMIERE, isFr = true } = {}) {
    const niveaux = vents.filter(v => v.altFt > 0 && v.dir != null).sort((a, b) => a.altFt - b.altFt);
    const sommet = base + (niveaux.at(-1)?.altFt || 0) / 1000 * hauteurParMille + 0.4;
    const poteau = projeterSegment([0, 0, 0], [0, 0, sommet], cam);
    const solides = [], etiquettes = [];
    niveaux.forEach(v => {
        const z = base + v.altFt / 1000 * hauteurParMille;
        const versOu = (v.dir + 180) * DEG;
        const longueur = Math.min(3, 0.6 + v.vitesse * 0.06);
        const a = [-Math.sin(versOu) * longueur / 2, -Math.cos(versOu) * longueur / 2];
        const b = [Math.sin(versOu) * longueur / 2, Math.cos(versOu) * longueur / 2];
        const couleur = couleurVitesse(v.vitesse);
        solides.push(...facesSolide(extrusion(contourEntre(a, b, { tige: 0.06, aile: 0.2, tete: 0.32 }), z + 0.05, 0.1), cam, couleur, lumiere));
        const e = pointEcran([0, 0, z], cam);
        if (e) etiquettes.push({ texte: `${v.altFt} ft · ${String(v.dir).padStart(3, '0')}°/${Math.round(v.vitesse)} kt`, couleur: rgb(couleur), ...e });
    });
    solides.sort((p, q) => q.profondeur - p.profondeur);
    const alertes = cisaillements(niveaux).map(c => isFr
        ? `Cisaillement ${c.de}–${c.a} ft : ${c.rotation}°, ${c.ecartVitesse} kt`
        : `Wind shear ${c.de}–${c.a} ft: ${c.rotation}°, ${c.ecartVitesse} kt`);
    return { poteau, solides, etiquettes, alertes };
}

export const PEINTURE_PISTE = 'rgba(240, 244, 248, 0.92)';
export const BALISE_EXTREMITE = 'rgb(220, 38, 38)';

export function marquagesPiste(cam, cap, { balisee = true, rayon = RAYON_SOL, demiLargeur = 0.3 } = {}) {
    if (!Number.isFinite(cap)) return [];
    const L = demiLongueurPiste(rayon), W = demiLargeur;
    const { u, n } = reperePiste(cap);
    const pt = (l, t) => [u[0] * l + n[0] * t, u[1] * l + n[1] * t, 0];
    const rect = (l1, l2, t1, t2) => [pt(l1, t1), pt(l1, t2), pt(l2, t2), pt(l2, t1)];
    const formes = [];
    const ajouter = (sommets, role, couleur = PEINTURE_PISTE) => {
        const polygone = projeterPolygone(sommets, cam);
        if (polygone.length >= 3) formes.push({ role, couleur, polygone });
    };
    const auxDeuxBouts = (f) => [-1, 1].forEach(sens => f(sens, d => sens * (L - d)));
    if (balisee) {
        auxDeuxBouts((sens, l) => {
            for (let k = 0; k < 4; k++) {
                const t = 0.05 + k * 0.058;
                [t, -t - 0.032].forEach(t1 => ajouter(rect(l(0.05), l(0.38), t1, t1 + 0.032), 'seuil'));
            }
            ajouter(rect(l(1.0), l(1.32), 0.08, 0.17), 'visee');
            ajouter(rect(l(1.0), l(1.32), -0.17, -0.08), 'visee');
            [1.55, 1.8].forEach(d => {
                ajouter(rect(l(d), l(d + 0.14), 0.1, 0.15), 'toucher');
                ajouter(rect(l(d), l(d + 0.14), -0.15, -0.1), 'toucher');
            });
        });
        ajouter(rect(-L + 0.02, L - 0.02, W - 0.035, W - 0.02), 'bord');
        ajouter(rect(-L + 0.02, L - 0.02, -W + 0.02, -W + 0.035), 'bord');
        for (let l = -L + 0.85; l + 0.2 < L - 0.85; l += 0.34) ajouter(rect(l, l + 0.2, -0.012, 0.012), 'axe');
    } else {
        auxDeuxBouts((sens, l) => {
            [1, -1].forEach(cote => {
                const t = cote * (W - 0.02);
                ajouter(rect(l(0.02), l(0.06), t, t - cote * 0.2), 'coin');
                ajouter(rect(l(0.02), l(0.24), t, t - cote * 0.04), 'coin');
                ajouter(rect(l(-0.12), l(-0.04), cote * (W - 0.01), cote * (W - 0.09)), 'extremite', BALISE_EXTREMITE);
            });
        });
        for (let l = -L + 0.55; l + 0.14 < L - 0.5; l += 0.5) {
            ajouter(rect(l, l + 0.14, W - 0.06, W - 0.02), 'bord');
            ajouter(rect(l, l + 0.14, -W + 0.02, -W + 0.06), 'bord');
        }
    }
    return formes;
}

export function scenePistes(cam, pistes, actif, { rayon = RAYON_SOL } = {}) {
    const L = demiLongueurPiste(rayon), l = 0.3;
    return pistes.map((p, i) => {
        const { u, n } = reperePiste(p.cap);
        const pt = (a, b) => [u[0] * a + n[0] * b, u[1] * a + n[1] * b, 0];
        const sommets = [pt(L, l), pt(L, -l), pt(-L, -l), pt(-L, l)];
        const croix = p.fermee ? [-L * 0.55, L * 0.55].flatMap(c => [
            projeterSegment(pt(c - 0.25, -0.22), pt(c + 0.25, 0.22), cam), projeterSegment(pt(c - 0.25, 0.22), pt(c + 0.25, -0.22), cam),
        ]).filter(Boolean) : [];
        const nom = pointEcran(pt(-(L - 0.5), 0), cam), oppose = pointEcran(pt(L - 0.5, 0), cam);
        return {
            index: i, actif: i === actif, fermee: !!p.fermee,
            polygone: projeterPolygone(sommets, cam),
            axe: projeterSegment(pt(L * 0.6, 0), pt(-L * 0.6, 0), cam),
            croix,
            nom: nom ? { texte: p.nom, ...nom } : null,
            oppose: oppose ? { texte: p.nomOppose, ...oppose } : null,
        };
    });
}

export function dansPolygone(x, y, polygone) {
    let dedans = false;
    for (let i = 0, j = polygone.length - 1; i < polygone.length; j = i++) {
        const [xi, yi] = polygone[i], [xj, yj] = polygone[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dedans = !dedans;
    }
    return dedans;
}

export function pisteSousPointeur(x, y, pistesEcran) {
    const touchees = pistesEcran.filter(p => p.polygone.length && dansPolygone(x, y, p.polygone));
    if (!touchees.length) return null;
    return (touchees.find(p => !p.actif) || touchees[0]).index;
}

export function cameraSeuil(capPiste, { rayon = RAYON_SOL, recul = 3, hauteurOeil = 1.8, elevation = 8, distance = 6, focale = 300, cx = 130, cy = 75 } = {}) {
    const { u } = reperePiste(capPiste);
    const L = demiLongueurPiste(rayon);
    const oeil = [-u[0] * (L + recul), -u[1] * (L + recul), hauteurOeil];
    const e = elevation * DEG;
    const avant = [u[0] * Math.cos(e), u[1] * Math.cos(e), -Math.sin(e)];
    const cible = [oeil[0] + avant[0] * distance, oeil[1] + avant[1] * distance, oeil[2] + avant[2] * distance];
    return camera({ azimut: capPiste, elevation, distance, cible, focale, cx, cy });
}

const DESCENTE_ROSE = 0.3;

export function cameraSeuilCentree(capPiste, hauteurCadre, options = {}) {
    const rayon = options.rayon ?? RAYON_SOL;
    const cam = cameraSeuil(capPiste, options);
    const ys = Array.from({ length: 72 }, (_, i) => projeter([rayon * Math.sin(i * 5 * DEG), rayon * Math.cos(i * 5 * DEG), 0], cam)).filter(q => q.devant).map(q => q.y);
    if (!ys.length) return cam;
    const margeBas = (hauteurCadre - (Math.max(...ys) - Math.min(...ys))) / 2;
    const decalage = hauteurCadre / 2 - (Math.min(...ys) + Math.max(...ys)) / 2 + DESCENTE_ROSE * margeBas;
    return cameraSeuil(capPiste, { ...options, cy: cam.cy + decalage });
}

export function interpolerVent(a, b, k) {
    if (!a) return b;
    if (!b) return a;
    const t = Math.min(1, Math.max(0, k));
    const lisse = t * t * (3 - 2 * t);
    const proche = lisse < 0.5 ? a : b;
    const vitesse = a.speed + (b.speed - a.speed) * lisse;
    const gA = Number(a.gust) || a.speed, gB = Number(b.gust) || b.speed;
    const rafale = gA + (gB - gA) * lisse;
    let dir = proche.dir;
    if (a.dir != null && b.dir != null) {
        const ecart = ((b.dir - a.dir + 540) % 360) - 180;
        dir = Math.round(norm360(a.dir + ecart * lisse));
    }
    return {
        dir, speed: vitesse,
        gust: rafale > vitesse + 0.5 ? rafale : null,
        varFrom: proche.varFrom ?? null, varTo: proche.varTo ?? null,
    };
}

function hasard(i, k) {
    const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
    return x - Math.floor(x);
}

export function trainees(t, vent, { nombre = 34, rayon = RAYON_SOL, direction = null, hauteurMax = 2.6 } = {}) {
    const v = Math.max(0, Number(vent?.speed) || 0);
    if (v < 1) return [];
    const dir = direction ?? vent?.dir;
    if (dir == null) return [];
    const versOu = (dir + 180) * DEG;
    const f = [Math.sin(versOu), Math.cos(versOu)], p = [f[1], -f[0]];
    const rafale = Number(vent?.gust) > v ? Number(vent.gust) : v;
    const vitesseVisuelle = 0.25 + v * 0.07;
    const longueur = 0.2 + v * 0.03;
    const sortie = [];
    for (let i = 0; i < nombre; i++) {
        const depart = hasard(i, 1) * 2 * rayon;
        const travers = (hasard(i, 2) * 2 - 1) * rayon;
        const z = 0.25 + hasard(i, 3) * hauteurMax;
        const allure = vitesseVisuelle * (0.75 + 0.5 * hasard(i, 4)) * (1 + (rafale - v) / Math.max(v, 1) * 0.5 * Math.max(0, Math.sin(t * 0.8 + i)));
        const le = ((depart + t * allure) % (2 * rayon)) - rayon;
        const tr = travers + 0.12 * Math.sin(t * 1.7 + i);
        const tete = [f[0] * le + p[0] * tr, f[1] * le + p[1] * tr, z];
        if (Math.hypot(tete[0], tete[1]) > rayon) continue;
        const queue = [tete[0] - f[0] * longueur, tete[1] - f[1] * longueur, z];
        const alpha = Math.max(0, 1 - (le / rayon) ** 2) * 0.55;
        sortie.push({ tete, queue, alpha });
    }
    return sortie;
}

export function projeterTrainees(liste, cam) {
    return liste.map(tr => {
        const s = projeterSegment(tr.queue, tr.tete, cam);
        return s ? { a: s[0], b: s[1], alpha: tr.alpha } : null;
    }).filter(Boolean);
}

export function soleilDepuisSunCalc(position) {
    if (!position) return null;
    return { azimut: norm360(position.azimuth / DEG + 180), hauteur: position.altitude / DEG };
}

export function eclairageSoleil(azimutDeg, hauteurDeg) {
    const h = Math.max(-90, Math.min(90, hauteurDeg));
    const jour = h > 0;
    const hOmbre = Math.max(10, h) * DEG, az = azimutDeg * DEG;
    const vers = [Math.sin(az) * Math.cos(hOmbre), Math.cos(az) * Math.cos(hOmbre), Math.sin(hOmbre)];
    const crepuscule = h <= 0 && h > -6;
    const assombrir = jour ? 0 : (crepuscule ? 0.15 + (-h / 6) * 0.3 : 0.5);
    const hVraie = h * DEG;
    return {
        jour, crepuscule, hauteur: h, azimut: azimutDeg,
        direction: [Math.sin(az) * Math.cos(hVraie), Math.cos(az) * Math.cos(hVraie), Math.sin(hVraie)],
        lumiere: jour ? vers : [-0.3, -0.4, 0.86],
        soleil: h > 2 ? vers : null,
        ombres: h > 2,
        assombrir,
    };
}

export function soleilDansLaVue(cam, eclairage, largeur, hauteur, marge = 30) {
    if (!eclairage?.direction || eclairage.hauteur < -1) return null;
    const loin = 400;
    const p = [cam.position[0] + eclairage.direction[0] * loin, cam.position[1] + eclairage.direction[1] * loin, cam.position[2] + eclairage.direction[2] * loin];
    const q = projeter(p, cam);
    if (!q.devant) return null;
    if (q.x < -marge || q.x > largeur + marge || q.y < -marge || q.y > hauteur + marge) return null;
    return { x: q.x, y: q.y, bas: eclairage.hauteur < 8 };
}

export function textePosSoleil(azimutDeg, hauteurDeg, isFr = true) {
    const h = Math.round(hauteurDeg);
    if (h <= -6) return isFr ? `Nuit · soleil ${h}°` : `Night · sun ${h}°`;
    if (h <= 0) return isFr ? `Crépuscule · soleil ${h}°` : `Twilight · sun ${h}°`;
    return isFr ? `Soleil au ${String(Math.round(azimutDeg)).padStart(3, '0')}° · ${h}° de haut` : `Sun at ${String(Math.round(azimutDeg)).padStart(3, '0')}° · ${h}° high`;
}

