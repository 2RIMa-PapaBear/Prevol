export const NB_SEGMENTS = 5;
export const KT_PAR_ANNEAU = 5;
export const HAUTEUR_MAT = 3;
export const LONGUEUR_MANCHE = 3.6;
export const RAYON_ENTREE = 0.42;
export const RAYON_SORTIE = 0.2;
export const RAYON_SOL = 3.2;
const COTES = 28;
export const SOUS_ANNEAUX = 4;
const PAS_AFFAISSEMENT = 28;
const AFFAISSEMENT_MAX = 85;
const DEG = Math.PI / 180;
const ROUGE = [214, 38, 38];
const BLANC = [242, 242, 240];
export const LUMIERE = normer([-0.45, -0.55, 0.75]);

const borne = (x, a, b) => Math.min(b, Math.max(a, x));
const ajouter = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const soustraire = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const echelle = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const scalaire = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vectoriel = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function normer(a) {
    const n = Math.hypot(a[0], a[1], a[2]);
    return n > 1e-9 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 0, 0];
}

export function anneauxGonfles(vitesseKt) {
    const v = Number(vitesseKt);
    if (!Number.isFinite(v) || v <= 0) return 0;
    return Math.min(NB_SEGMENTS, Math.floor(v / KT_PAR_ANNEAU + 1e-9));
}

export function profilManche(vitesseKt) {
    const v = Math.max(0, Number(vitesseKt) || 0);
    let inclinaison = 0;
    return Array.from({ length: NB_SEGMENTS }, (_, i) => {
        const gonflage = borne(v / KT_PAR_ANNEAU - i, 0, 1);
        inclinaison = Math.min(AFFAISSEMENT_MAX, inclinaison + (1 - gonflage) * PAS_AFFAISSEMENT);
        return { gonflage, inclinaison };
    });
}

export function ventAnime(vent, t = 0) {
    const vitesse = Math.max(0, Number(vent?.speed) || 0);
    const rafale = Number(vent?.gust) > vitesse ? Number(vent.gust) : vitesse;
    const bouffee = Math.pow(Math.max(0, Math.sin(t * 0.8) * Math.sin(t * 0.29 + 1.1)), 1.5);
    const turbulence = vitesse * 0.04 * Math.sin(t * 2.3);
    const effective = Math.max(0, vitesse + (rafale - vitesse) * bouffee + turbulence);
    let direction;
    if (vent?.varFrom != null && vent?.varTo != null) {
        const ecart = ((vent.varTo - vent.varFrom) % 360 + 360) % 360;
        direction = vent.varFrom + ecart / 2 + (ecart / 2) * Math.sin(t * 0.25);
    } else if (vent?.dir == null) {
        direction = vitesse > 0 ? 180 + 150 * Math.sin(t * 0.12) : 0;
    } else {
        direction = vent.dir + 4 * Math.sin(t * 0.7);
    }
    return { vitesse: effective, direction: ((direction % 360) + 360) % 360 };
}

export function bouffeeRafale(vent, vitesse) {
    const moyen = Number(vent?.speed) || 0, rafale = Number(vent?.gust) || 0;
    if (!(rafale > moyen)) return 0;
    return Math.max(0, Math.min(1, (vitesse - moyen) / (rafale - moyen)));
}

export const ECART_PISTE = 1.2;

export function piedManche(capPiste) {
    if (!Number.isFinite(capPiste)) return [0, 0];
    const c = capPiste * DEG;
    return [-Math.cos(c) * ECART_PISTE, Math.sin(c) * ECART_PISTE];
}

export function geometrieManche(vitesseKt, directionDeg, t = 0, pied = [0, 0], taille = 1) {
    const v = Math.max(0, Number(vitesseKt) || 0);
    const profil = profilManche(v);
    const longueurSegment = LONGUEUR_MANCHE * taille / NB_SEGMENTS;
    const hauteurMat = HAUTEUR_MAT * taille, rEntree = RAYON_ENTREE * taille, rSortie = RAYON_SORTIE * taille;
    const azimut = ((Number(directionDeg) || 0) + 180) * DEG;
    const agitation = 1.5 + Math.min(v, 30) * 0.12;
    const vers = [Math.sin(azimut), Math.cos(azimut), 0];
    let centre = [pied[0] + vers[0] * rEntree, pied[1] + vers[1] * rEntree, hauteurMat];
    const anneaux = [{ centre, rayon: rEntree, gonflage: 1 }];
    const axes = [];
    profil.forEach((s, i) => {
        const k = (i + 1) / NB_SEGMENTS;
        const lacet = azimut + agitation * k * Math.sin(t * 3.1 - i * 0.9) * DEG;
        const incl = borne(s.inclinaison + agitation * 0.6 * k * Math.sin(t * 2.3 - i * 1.1), 0, 89) * DEG;
        const axe = [Math.sin(lacet) * Math.cos(incl), Math.cos(lacet) * Math.cos(incl), -Math.sin(incl)];
        axes.push(axe);
        centre = ajouter(centre, echelle(axe, longueurSegment));
        const rayonCone = rEntree + (rSortie - rEntree) * k;
        anneaux.push({ centre, rayon: rayonCone * (0.5 + 0.5 * s.gonflage), gonflage: s.gonflage });
    });
    anneaux.forEach((a, i) => {
        const avant = axes[Math.max(0, i - 1)];
        const apres = axes[Math.min(axes.length - 1, i)];
        a.axe = normer(ajouter(avant, apres));
    });
    return { mat: hauteurMat, pied: [pied[0], pied[1]], anneaux, profil };
}

export function camera({ azimut = 0, elevation = 20, distance = 10, cible = [0, 0, 1.5], focale = 300, cx = 130, cy = 75 } = {}) {
    const az = azimut * DEG, el = elevation * DEG;
    const avantSol = [Math.sin(az), Math.cos(az), 0];
    const droite = [Math.cos(az), -Math.sin(az), 0];
    const avant = [avantSol[0] * Math.cos(el), avantSol[1] * Math.cos(el), -Math.sin(el)];
    const haut = [avantSol[0] * Math.sin(el), avantSol[1] * Math.sin(el), Math.cos(el)];
    const position = soustraire(cible, echelle(avant, distance));
    return { cible, distance, focale, cx, cy, droite, avant, haut, position };
}

export const PLAN_PROCHE = 0.2;

export function profondeurBrute(p, cam) {
    return scalaire(soustraire(p, cam.cible), cam.avant) + cam.distance;
}

export function projeter(p, cam) {
    const d = soustraire(p, cam.cible);
    const brute = scalaire(d, cam.avant) + cam.distance;
    const profondeur = Math.max(0.1, brute);
    return {
        x: cam.cx + cam.focale * scalaire(d, cam.droite) / profondeur,
        y: cam.cy - cam.focale * scalaire(d, cam.haut) / profondeur,
        profondeur,
        devant: brute >= PLAN_PROCHE,
    };
}

const couperPlan = (p, q, dp, dq) => ajouter(p, echelle(soustraire(q, p), (PLAN_PROCHE - dp) / (dq - dp)));
const versEcran = (p, cam) => {
    const q = projeter(p, cam);
    return [q.x, q.y];
};

export function projeterPolygone(points, cam) {
    const d = points.map(p => profondeurBrute(p, cam));
    if (d.every(x => x >= PLAN_PROCHE)) return points.map(p => versEcran(p, cam));
    const garde = [];
    points.forEach((p, i) => {
        const j = (i + 1) % points.length, q = points[j];
        if (d[j] >= PLAN_PROCHE) {
            if (d[i] < PLAN_PROCHE) garde.push(couperPlan(p, q, d[i], d[j]));
            garde.push(q);
        } else if (d[i] >= PLAN_PROCHE) {
            garde.push(couperPlan(p, q, d[i], d[j]));
        }
    });
    return garde.length >= 3 ? garde.map(p => versEcran(p, cam)) : [];
}

export function projeterSegment(a, b, cam) {
    let da = profondeurBrute(a, cam), db = profondeurBrute(b, cam);
    if (da < PLAN_PROCHE && db < PLAN_PROCHE) return null;
    if (da < PLAN_PROCHE) a = couperPlan(a, b, da, db);
    else if (db < PLAN_PROCHE) b = couperPlan(b, a, db, da);
    return [versEcran(a, cam), versEcran(b, cam)];
}

export function ombreAuSol(p, soleil = null) {
    if (!soleil || soleil[2] <= 0.05) return [p[0], p[1], 0];
    const k = p[2] / soleil[2];
    return [p[0] - soleil[0] * k, p[1] - soleil[1] * k, 0];
}

function pointsAnneau(anneau) {
    let h = normer(vectoriel(anneau.axe, [0, 0, 1]));
    if (h[0] === 0 && h[1] === 0 && h[2] === 0) h = [1, 0, 0];
    const b = vectoriel(h, anneau.axe);
    const aplati = 0.4 + 0.6 * anneau.gonflage;
    return Array.from({ length: COTES }, (_, j) => {
        const a = (j / COTES) * 2 * Math.PI;
        return ajouter(anneau.centre, ajouter(echelle(h, anneau.rayon * Math.cos(a)), echelle(b, anneau.rayon * aplati * Math.sin(a))));
    });
}

export function teinte(base, lumiere) {
    const k = borne(lumiere, 0, 1);
    return `rgb(${base.map(c => Math.round(c * k)).join(',')})`;
}

const catmullRom = (p0, p1, p2, p3, t) => {
    const t2 = t * t, t3 = t2 * t;
    return [0, 1, 2].map(c => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t3));
};

export function anneauxLisses(anneaux, sous = SOUS_ANNEAUX) {
    if (anneaux.length < 2) return anneaux.map(a => ({ ...a, segment: 0 }));
    const c = anneaux.map(a => a.centre);
    const prolonger = (a, b) => soustraire(echelle(a, 2), b);
    const avant = prolonger(c[0], c[1]), apres = prolonger(c[c.length - 1], c[c.length - 2]);
    const point = i => (i < 0 ? avant : i >= c.length ? apres : c[i]);
    const lisses = [];
    for (let i = 0; i < anneaux.length - 1; i++) {
        const a = anneaux[i], b = anneaux[i + 1];
        for (let m = 0; m < sous; m++) {
            const t = m / sous;
            lisses.push({
                centre: catmullRom(point(i - 1), a.centre, b.centre, point(i + 2), t),
                rayon: a.rayon + (b.rayon - a.rayon) * t,
                gonflage: a.gonflage + (b.gonflage - a.gonflage) * t,
                axe: normer(ajouter(echelle(a.axe, 1 - t), echelle(b.axe, t))),
                segment: i,
            });
        }
    }
    lisses.push({ ...anneaux[anneaux.length - 1], segment: anneaux.length - 2 });
    return lisses;
}

export function construireScene(geo, cam, { capPiste = null, lumiere = LUMIERE, soleil = null } = {}) {
    const elements = [];
    const lisses = anneauxLisses(geo.anneaux);
    const anneaux = lisses.map(pointsAnneau);
    for (let i = 0; i < anneaux.length - 1; i++) {
        const segment = lisses[i].segment;
        const base = segment % 2 === 0 ? ROUGE : BLANC;
        for (let j = 0; j < COTES; j++) {
            const k = (j + 1) % COTES;
            const coins = [anneaux[i][j], anneaux[i][k], anneaux[i + 1][k], anneaux[i + 1][j]];
            const milieu = echelle(coins.reduce(ajouter, [0, 0, 0]), 0.25);
            const centreAxe = echelle(ajouter(lisses[i].centre, lisses[i + 1].centre), 0.5);
            const normale = normer(soustraire(milieu, centreAxe));
            const interieur = scalaire(normale, soustraire(cam.position, milieu)) < 0;
            const eclairage = interieur
                ? 0.38 + 0.12 * Math.max(0, -scalaire(normale, lumiere))
                : 0.55 + 0.45 * Math.max(0, scalaire(normale, lumiere));
            const ecran = coins.map(p => projeter(p, cam));
            if (ecran.some(p => !p.devant)) continue;
            elements.push({
                type: 'toile',
                points: ecran.map(p => [p.x, p.y]),
                profondeur: ecran.reduce((s, p) => s + p.profondeur, 0) / 4,
                couleur: teinte(base, eclairage),
                segment,
                interieur,
            });
        }
    }
    const [px, py] = geo.pied || [0, 0];
    const pied = projeter([px, py, 0], cam);
    const sommet = projeter([px, py, geo.mat + 0.15], cam);
    if (pied.devant && sommet.devant) {
        elements.push({ type: 'mat', points: [[pied.x, pied.y], [sommet.x, sommet.y]], profondeur: projeter([px, py, geo.mat], cam).profondeur });
    }
    elements.sort((a, b) => b.profondeur - a.profondeur);

    const sol = Array.from({ length: 48 }, (_, j) => {
        const a = (j / 48) * 2 * Math.PI;
        const p = projeter([RAYON_SOL * Math.sin(a), RAYON_SOL * Math.cos(a), 0], cam);
        return [p.x, p.y];
    });
    const cardinaux = [['N', 0], ['E', 90], ['S', 180], ['O', 270]].map(([lettre, cap]) => {
        const p = projeter([(RAYON_SOL + 0.5) * Math.sin(cap * DEG), (RAYON_SOL + 0.5) * Math.cos(cap * DEG), 0], cam);
        return { lettre, cap, x: p.x, y: p.y };
    });
    let piste = null;
    if (Number.isFinite(capPiste)) {
        const c = capPiste * DEG, demiLongueur = RAYON_SOL * 1.15, demiLargeur = 0.35;
        const u = [Math.sin(c), Math.cos(c), 0], n = [Math.cos(c), -Math.sin(c), 0];
        piste = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([s, l]) => {
            const p = projeter(ajouter(echelle(u, s * demiLongueur), echelle(n, l * demiLargeur)), cam);
            return [p.x, p.y];
        });
    }
    const ombre = geo.anneaux.map(a => {
        const p = projeter(ombreAuSol(a.centre, soleil), cam);
        return { x: p.x, y: p.y, rayon: cam.focale * a.rayon / p.profondeur, devant: p.devant };
    }).filter(o => o.devant);
    const ombreMat = soleil ? projeterSegment([px, py, 0], ombreAuSol([px, py, geo.mat], soleil), cam) : null;
    return { elements, sol, cardinaux, piste, ombre, ombreMat };
}
