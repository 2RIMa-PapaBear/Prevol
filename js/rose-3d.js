import { projeter, projeterPolygone, projeterSegment, ombreAuSol, teinte, RAYON_SOL, LUMIERE } from './manche-a-air.js';

const DEG = Math.PI / 180;
const HAUTEUR_FLECHE = 0.42;
const EPAISSEUR_FLECHE = 0.18;
const HAUTEUR_BATON = 0.45;
const EPAISSEUR_DISQUE = 0.07;

const surSol = (cap, r, z = 0) => [r * Math.sin(cap * DEG), r * Math.cos(cap * DEG), z];

export function pointEcran(p, cam) {
    const q = projeter(p, cam);
    return q.devant ? { x: q.x, y: q.y, echelle: cam.distance / q.profondeur } : null;
}

export function longueurFleche(vitesseKt, rayon = RAYON_SOL) {
    const v = Math.min(Math.max(0, Number(vitesseKt) || 0), 50);
    return rayon * (0.2 + 0.85 * v / 50);
}

export function contourLocal(longueur, { tige = 0.07, aile = 0.24, tete = 0.45 } = {}) {
    const t = Math.min(tete, longueur * 0.5);
    return [
        [0, tige], [longueur - t, tige], [longueur - t, aile],
        [longueur, 0],
        [longueur - t, -aile], [longueur - t, -tige], [0, -tige],
    ];
}

export function contourEntre(a, b, forme = {}) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const longueur = Math.hypot(dx, dy) || 1e-9;
    const u = [dx / longueur, dy / longueur], n = [u[1], -u[0]];
    return contourLocal(longueur, forme).map(([le, tr]) => [a[0] + u[0] * le + n[0] * tr, a[1] + u[1] * le + n[1] * tr]);
}

export function contourFleche(direction, longueur, rayon = RAYON_SOL) {
    const u = [Math.sin(direction * DEG), Math.cos(direction * DEG)];
    return contourEntre([u[0] * rayon, u[1] * rayon], [u[0] * (rayon - longueur), u[1] * (rayon - longueur)]);
}

function normale(a, b, c) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    return n.map(x => x / l);
}

export function facesSolide(faces3D, cam, couleurs, lumiere = LUMIERE) {
    const tous = faces3D.flat();
    const centre = tous.reduce((s, p) => [s[0] + p[0] / tous.length, s[1] + p[1] / tous.length, s[2] + p[2] / tous.length], [0, 0, 0]);
    const l = Math.hypot(...lumiere) || 1;
    const sortie = [];
    faces3D.forEach((face, i) => {
        let n = normale(face[0], face[1], face[2]);
        const milieu = face.reduce((s, p) => [s[0] + p[0] / face.length, s[1] + p[1] / face.length, s[2] + p[2] / face.length], [0, 0, 0]);
        const dehors = [milieu[0] - centre[0], milieu[1] - centre[1], milieu[2] - centre[2]];
        if (n[0] * dehors[0] + n[1] * dehors[1] + n[2] * dehors[2] < 0) n = n.map(x => -x);
        const vers = [cam.position[0] - milieu[0], cam.position[1] - milieu[1], cam.position[2] - milieu[2]];
        if (n[0] * vers[0] + n[1] * vers[1] + n[2] * vers[2] < 0) return;
        const points = projeterPolygone(face, cam);
        if (!points.length) return;
        const eclairage = 0.5 + 0.5 * Math.max(0, (n[0] * lumiere[0] + n[1] * lumiere[1] + n[2] * lumiere[2]) / l);
        const base = Array.isArray(couleurs[0]) ? couleurs[i] : couleurs;
        sortie.push({ points, profondeur: projeter(milieu, cam).profondeur, couleur: teinte(base, eclairage) });
    });
    return sortie.sort((a, b) => b.profondeur - a.profondeur);
}

export function extrusion(contour, zHaut, epaisseur) {
    const haut = contour.map(([x, y]) => [x, y, zHaut]);
    const bas = contour.map(([x, y]) => [x, y, zHaut - epaisseur]);
    const cotes = contour.map((_, i) => {
        const j = (i + 1) % contour.length;
        return [haut[i], haut[j], bas[j], bas[i]];
    });
    return [haut, bas, ...cotes];
}

const norme3 = v => {
    const l = Math.hypot(v[0], v[1], v[2]);
    return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 0];
};
const croix3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const comb = (...termes) => termes.reduce((s, [v, k]) => [s[0] + v[0] * k, s[1] + v[1] * k, s[2] + v[2] * k], [0, 0, 0]);

export function repereFleche(A, B, roulisDeg, versCamera = null) {
    const d = norme3([B[0] - A[0], B[1] - A[1], B[2] - A[2]]);
    let n0 = norme3(croix3(d, [0, 0, 1]));
    if (n0[0] === 0 && n0[1] === 0 && n0[2] === 0) n0 = [1, 0, 0];
    const w = croix3(n0, d);
    const candidat = signe => {
        const r = signe * roulisDeg * DEG;
        return { d, n: comb([n0, Math.cos(r)], [w, Math.sin(r)]), w: comb([n0, -Math.sin(r)], [w, Math.cos(r)]) };
    };
    const plus = candidat(1), moins = candidat(-1);
    if (!versCamera) return plus;
    const score = r => r.w[0] * versCamera[0] + r.w[1] * versCamera[1] + r.w[2] * versCamera[2];
    return score(plus) >= score(moins) ? plus : moins;
}

export function flecheInclinee(a, b, cam, {
    zA = HAUTEUR_FLECHE, zB = zA, roulis = 0, epaisseur = EPAISSEUR_FLECHE, forme = {},
    couleur = [148, 163, 184], lumiere = LUMIERE, soleil = null,
} = {}) {
    const A = [a[0], a[1], zA], B = [b[0], b[1], zB];
    const longueur = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]) || 1e-9;
    const milieu = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
    const R = repereFleche(A, B, roulis, [cam.position[0] - milieu[0], cam.position[1] - milieu[1], cam.position[2] - milieu[2]]);
    const point = (le, tr, ep = 0) => comb([A, 1], [R.d, le], [R.n, tr], [R.w, -ep]);
    const local = contourLocal(longueur, forme);
    const haut = local.map(([le, tr]) => point(le, tr));
    const bas = local.map(([le, tr]) => point(le, tr, epaisseur));
    const cotes = local.map((_, i) => {
        const j = (i + 1) % local.length;
        return [haut[i], haut[j], bas[j], bas[i]];
    });
    return {
        faces: facesSolide([haut, bas, ...cotes], cam, couleur, lumiere),
        ombre: projeterPolygone(haut.map(p => ombreAuSol(p, soleil)), cam),
        point,
        longueur,
        repere: R,
    };
}

const ajoute = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const scal = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function axeFleche(A, B) {
    const brut = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const longueur = Math.hypot(...brut) || 1e-9;
    const d = brut.map(x => x / longueur);
    let e1 = norme3(croix3(d, [0, 0, 1]));
    if (!e1[0] && !e1[1] && !e1[2]) e1 = [1, 0, 0];
    const e2 = croix3(d, e1);
    return { A, d, e1, e2, longueur };
}

export function cercleAutour(axe, le, r, segments = 16) {
    const c = ajoute(axe.A, axe.d, le);
    return Array.from({ length: segments }, (_, i) => {
        const a = (i / segments) * 2 * Math.PI;
        return ajoute(ajoute(c, axe.e1, r * Math.cos(a)), axe.e2, r * Math.sin(a));
    });
}

function enveloppe(points) {
    const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (p.length < 3) return p;
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const bas = [], haut = [];
    p.forEach(q => { while (bas.length >= 2 && cr(bas[bas.length - 2], bas[bas.length - 1], q) <= 0) bas.pop(); bas.push(q); });
    [...p].reverse().forEach(q => { while (haut.length >= 2 && cr(haut[haut.length - 2], haut[haut.length - 1], q) <= 0) haut.pop(); haut.push(q); });
    return [...bas.slice(0, -1), ...haut.slice(0, -1)];
}

export function flecheCylindrique(A, B, cam, {
    rayon = 0.11, rayonTete = 0.27, longueurTete = 0.6, segments = 16,
    couleur = [148, 163, 184], lumiere = LUMIERE, soleil = null,
} = {}) {
    const axe = axeFleche(A, B);
    const { d, longueur } = axe;
    const t = Math.min(longueurTete, longueur * 0.5);
    const leTete = longueur - t;
    const queue = cercleAutour(axe, 0, rayon, segments);
    const col = cercleAutour(axe, leTete, rayon, segments);
    const tete = cercleAutour(axe, leTete, rayonTete, segments);
    const l = Math.hypot(...lumiere) || 1;
    const hyp = Math.hypot(t, rayonTete) || 1;
    const radial = a => ajoute([0, 0, 0], ajoute(axe.e1.map(x => x * Math.cos(a)), axe.e2, Math.sin(a)));
    const brutes = [];
    for (let i = 0; i < segments; i++) {
        const j = (i + 1) % segments;
        const am = ((i + 0.5) / segments) * 2 * Math.PI;
        const r = radial(am);
        brutes.push({ points: [queue[i], queue[j], col[j], col[i]], n: r });
        brutes.push({ points: [tete[i], tete[j], B], n: norme3(ajoute(r.map(x => x * t / hyp), d, rayonTete / hyp)) });
    }
    brutes.push({ points: [...queue].reverse(), n: d.map(x => -x) });
    brutes.push({ points: [...tete].reverse(), n: d.map(x => -x) });
    const faces = [];
    brutes.forEach(({ points, n }) => {
        const milieu = points.reduce((s, p) => ajoute(s, p, 1 / points.length), [0, 0, 0]);
        if (scal(n, [cam.position[0] - milieu[0], cam.position[1] - milieu[1], cam.position[2] - milieu[2]]) <= 0) return;
        const ecran = projeterPolygone(points, cam);
        if (!ecran.length) return;
        const eclairage = 0.45 + 0.55 * Math.max(0, scal(n, lumiere) / l);
        faces.push({ points: ecran, profondeur: projeter(milieu, cam).profondeur, couleur: teinte(couleur, eclairage) });
    });
    faces.sort((a, b) => b.profondeur - a.profondeur);
    const ombre = soleil
        ? projeterPolygone(enveloppe([...queue, ...tete, B].map(p => ombreAuSol(p, soleil))).map(([x, y]) => [x, y, 0.01]), cam)
        : [];
    return { faces, ombre, longueur, axe, point: (le, lat = 0, haut = 0) => ajoute(ajoute(ajoute(A, d, le), axe.e1, lat), axe.e2, haut) };
}

export function eclaircir(couleur, k) {
    return couleur.map(c => Math.round(c + (255 - c) * Math.max(0, Math.min(1, k))));
}

export function bandeVariable(cam, debut, ecart, rayon = RAYON_SOL, largeur = 0.4) {
    const pas = Math.max(2, Math.ceil(ecart / 4));
    const angles = Array.from({ length: pas + 1 }, (_, i) => debut + ecart * i / pas);
    const exterieur = angles.map(a => surSol(a, rayon + largeur, 0.015));
    const interieur = angles.map(a => surSol(a, rayon, 0.015)).reverse();
    return projeterPolygone([...exterieur, ...interieur], cam);
}

export function fantomeRafale(cam, A, Brafale, { bouffee = 0, rayon = 0.11, rayonTete = 0.27, couleur = [148, 163, 184], lumiere = LUMIERE, soleil = null } = {}) {
    const f = flecheCylindrique(A, Brafale, cam, { rayon: rayon * 1.15, rayonTete: rayonTete * 1.1, couleur: eclaircir(couleur, 0.35), lumiere, soleil });
    return { faces: f.faces, alpha: 0.18 + 0.32 * Math.max(0, Math.min(1, bouffee)) };
}

export function ombreContour(contour, z, cam, soleil = null) {
    const decale = soleil ? null : [0.1, -0.08];
    return projeterPolygone(contour.map(([x, y]) => (decale ? [x + decale[0], y + decale[1], 0] : ombreAuSol([x, y, z], soleil))), cam);
}

export function trancheDisque(cam, rayon = RAYON_SOL, epaisseur = EPAISSEUR_DISQUE) {
    const visible = Array.from({ length: 72 }, (_, i) => {
        const m = (i * 5 + 2.5) * DEG;
        return Math.sin(m) * (cam.position[0] - rayon * Math.sin(m)) + Math.cos(m) * (cam.position[1] - rayon * Math.cos(m)) > 0;
    });
    if (!visible.some(Boolean)) return [];
    const debut = visible.every(Boolean) ? 0 : visible.findIndex((v, i) => v && !visible[(i + 71) % 72]);
    const caps = [];
    for (let k = 0; k < 72 && visible[(debut + k) % 72]; k++) caps.push((debut + k) * 5);
    caps.push(caps[caps.length - 1] + 5);
    return projeterPolygone([...caps.map(a => surSol(a, rayon)), ...caps.reverse().map(a => surSol(a, rayon, -epaisseur))], cam);
}

export function construireRose(cam, {
    rayon = RAYON_SOL, capPiste = null, nomPiste = '', nomOppose = '',
    direction = null, vitesse = 0, rafale = null, varFrom = null, varTo = null,
    couleur = [148, 163, 184], isFr = true, lumiere = LUMIERE, soleil = null, fleche3D = {}, cardinauxDedans = false,
} = {}) {
    const disque = projeterPolygone(Array.from({ length: 72 }, (_, i) => surSol(i * 5, rayon)), cam);
    const tranche = trancheDisque(cam, rayon);
    const graduations = [];
    for (let i = 0; i < 36; i++) {
        const a = i * 10, fort = a % 30 === 0;
        const s = projeterSegment(surSol(a, rayon), surSol(a, rayon - (fort ? 0.28 : 0.13)), cam);
        if (s) graduations.push({ x1: s[0][0], y1: s[0][1], x2: s[1][0], y2: s[1][1], fort });
    }
    const batons = [];
    for (let a = 0; a < 360; a += 30) {
        const s = projeterSegment(surSol(a, rayon), surSol(a, rayon, a % 90 === 0 ? HAUTEUR_BATON : HAUTEUR_BATON / 2), cam);
        if (s) batons.push({ cap: a, x1: s[0][0], y1: s[0][1], x2: s[1][0], y2: s[1][1] });
    }
    const textes = [];
    for (let a = 0; a < 360; a += 30) {
        const cardinal = { 0: 'N', 90: 'E', 180: 'S', 270: isFr ? 'O' : 'W' }[a];
        const e = pointEcran(surSol(a, cardinal && !cardinauxDedans ? rayon + 0.45 : rayon - 0.55), cam);
        if (e) textes.push({ texte: cardinal || String(a).padStart(3, '0'), ...e, role: cardinal ? 'cardinal' : 'cap' });
    }

    let piste = null;
    if (Number.isFinite(capPiste)) {
        const c = capPiste * DEG;
        const u = [Math.sin(c), Math.cos(c), 0], n = [Math.cos(c), -Math.sin(c), 0];
        const demiLongueur = rayon * 0.82, demiLargeur = 0.3;
        const pt = (l, t) => [u[0] * l + n[0] * t, u[1] * l + n[1] * t, 0];
        piste = {
            polygone: projeterPolygone([pt(demiLongueur, demiLargeur), pt(demiLongueur, -demiLargeur), pt(-demiLongueur, -demiLargeur), pt(-demiLongueur, demiLargeur)], cam),
            axe: projeterSegment(pt(demiLongueur * 0.6, 0), pt(-demiLongueur * 0.6, 0), cam),
            seuil: projeterSegment(pt(-demiLongueur + 0.04, 0.2), pt(-demiLongueur + 0.04, -0.2), cam),
            nomPiste: { texte: nomPiste, ...(pointEcran(pt(-(demiLongueur - 0.5), 0), cam) || { x: NaN, y: NaN, echelle: 0 }) },
            nomOppose: { texte: nomOppose, ...(pointEcran(pt(demiLongueur - 0.5, 0), cam) || { x: NaN, y: NaN, echelle: 0 }) },
        };
    }

    let secteur = null;
    if (varFrom != null && varTo != null) {
        const ecart = ((varTo - varFrom) % 360 + 360) % 360;
        const pas = Math.max(2, Math.ceil(ecart / 4));
        const arc3D = Array.from({ length: pas + 1 }, (_, i) => surSol(varFrom + ecart * i / pas, rayon));
        const arc = [];
        for (let i = 0; i < arc3D.length - 1; i++) {
            const s = projeterSegment(arc3D[i], arc3D[i + 1], cam);
            if (s) arc.push(s);
        }
        const etiquettes = [varFrom, varTo].map(a => {
            const e = pointEcran(surSol(a, rayon + 0.5), cam);
            return e ? { texte: `${a}°`, ...e } : null;
        }).filter(Boolean);
        secteur = { arc, coin: projeterPolygone([[0, 0, 0], ...arc3D], cam), etiquettes };
    }
    const vitesseBande = Math.max(0, Number(vitesse) || 0);
    let bande = null;
    if (varFrom != null && varTo != null) bande = { polygone: bandeVariable(cam, varFrom, ((varTo - varFrom) % 360 + 360) % 360, rayon), complet: false };
    else if (direction == null && vitesseBande > 0) bande = { polygone: bandeVariable(cam, 0, 360, rayon), complet: true };

    let fleche = null;
    const v = Math.max(0, Number(vitesse) || 0);
    if (direction != null && v > 0) {
        const u = [Math.sin(direction * DEG), Math.cos(direction * DEG)];
        const L = longueurFleche(v, rayon);
        const hauteur = fleche3D.hauteur ?? HAUTEUR_FLECHE;
        const pente = Math.tan((fleche3D.plongee || 0) * DEG);
        const rayonTige = fleche3D.rayon ?? 0.11;
        const point = le => [u[0] * (rayon - le), u[1] * (rayon - le), hauteur + (L - le) * pente];
        const A = point(0);
        const avecRafale = Number(rafale) > Number(vitesse);
        const fantome = avecRafale
            ? fantomeRafale(cam, A, point(Math.max(L, longueurFleche(rafale, rayon))), {
                bouffee: fleche3D.bouffee || 0, rayon: rayonTige, rayonTete: rayonTige * 2.45, couleur, lumiere, soleil,
            })
            : null;
        const f = flecheCylindrique(A, point(L), cam, { rayon: rayonTige, rayonTete: rayonTige * 2.45, couleur, lumiere, soleil });
        fleche = {
            faces: f.faces,
            ombre: f.ombre,
            axe: projeterSegment(surSol(direction, rayon), surSol(direction + 180, rayon), cam),
            rafale: fantome ? { fantome: fantome.faces, alpha: fantome.alpha, texte: `G${Math.round(rafale)}` } : null,
        };
    } else if (v > 0) {
        fleche = { tournant: projeterPolygone(Array.from({ length: 48 }, (_, i) => surSol(i * 7.5, rayon * 0.45, 0.02)), cam) };
    }
    return { disque, tranche, graduations, batons, textes, piste, secteur, bande, fleche };
}
