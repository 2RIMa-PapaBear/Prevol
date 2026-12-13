import { camera, projeter, projeterPolygone, teinte, profondeurBrute, LUMIERE } from './manche-a-air.js';
import { volumeSousPointeur, RAYON_TERRAIN_NM } from './scene-terrain-3d.js';
import { themeTokens, isLightTheme } from './night-mode.js';
import { I18N, state } from './core.js';

const AZIMUT_DEPART = 200;
const ELEVATION_DEPART = 30;
const ELEVATION_MIN = 10;
const ELEVATION_MAX = 80;
const ZOOM_MIN = 0.3;
const ZOOM_MAX = 3;
const DEG_PAR_PIXEL = 0.8;
const ELEVATION_PAR_PIXEL = 0.3;
const FACTEUR_DISTANCE = 2.6;
const KM_PAR_NM = 1.852;
const ALPHA_FACE = 0.25;
const ALPHA_ARETE = 0.8;
const ALPHA_MIS = 0.45;
const ALPHA_ATTENUE = 0.1;
const RAYON_SURVOL_PX = 36;
const BIAIS_PISTE = 0.7;
const BAS = [96, 140, 86];
const HAUT = [172, 150, 122];

const borne = (v, min, max) => Math.max(min, Math.min(max, v));

export function etatVue(rayonScene) {
    const r = Number.isFinite(rayonScene) && rayonScene > 0 ? rayonScene : 1;
    const distance = r * FACTEUR_DISTANCE;
    return { azimut: AZIMUT_DEPART, elevation: ELEVATION_DEPART, distance, distanceBase: distance };
}

const MARGE_CADRAGE = 0.05;

function boiteScene(scene, type) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const ajouter = p => {
        if (p[0] < x0) x0 = p[0];
        if (p[0] > x1) x1 = p[0];
        if (p[1] < y0) y0 = p[1];
        if (p[1] > y1) y1 = p[1];
        if (p[2] < z0) z0 = p[2];
        if (p[2] > z1) z1 = p[2];
    };
    (scene?.relief?.sommets || []).forEach(ajouter);
    (scene?.volumes || []).forEach(v => (v.faces || []).forEach(f => f.forEach(ajouter)));
    if (type === 'terrain') {
        const r = RAYON_TERRAIN_NM * KM_PAR_NM;
        ajouter([-r, -r, 0]);
        ajouter([r, r, 0]);
    }
    if (!Number.isFinite(x0)) return { x0: -1, y0: -1, z0: 0, x1: 1, y1: 1, z1: 1 };
    return { x0, y0, z0, x1, y1, z1 };
}

export function coinsBoite(b) {
    const coins = [];
    [b.x0, b.x1].forEach(x => [b.y0, b.y1].forEach(y => [b.z0, b.z1].forEach(z => coins.push([x, y, z]))));
    return coins;
}

export function cadrageInitial(scene, type, largeur, hauteur) {
    const boite = boiteScene(scene, type);
    const cible = [(boite.x0 + boite.x1) / 2, (boite.y0 + boite.y1) / 2, (boite.z0 + boite.z1) / 2];
    const coins = coinsBoite(boite);
    const rayon = Math.max(1e-6, Math.hypot(boite.x1 - boite.x0, boite.y1 - boite.y0, boite.z1 - boite.z0) / 2);
    const focale = Math.max(1, largeur);
    const mx = largeur * MARGE_CADRAGE, my = hauteur * MARGE_CADRAGE;
    const tient = distance => {
        const cam = camera({ azimut: AZIMUT_DEPART, elevation: ELEVATION_DEPART, distance, cible, focale, cx: largeur / 2, cy: hauteur / 2 });
        return coins.every(c => {
            const q = projeter(c, cam);
            return q.devant && q.x >= mx && q.x <= largeur - mx && q.y >= my && q.y <= hauteur - my;
        });
    };
    let bas = rayon * 1.01, haut = rayon * 64;
    for (let i = 0; i < 60; i++) {
        const mil = (bas + haut) / 2;
        if (tient(mil)) haut = mil; else bas = mil;
    }
    return { etat: { azimut: AZIMUT_DEPART, elevation: ELEVATION_DEPART, distance: haut, distanceBase: haut }, cible, focale };
}

const PRIORITE_AUTRE = 4;

export function prioriteVolume(v) {
    const nom = String(v?.nom || '').toUpperCase();
    if (/\bCTR\b/.test(nom)) return 0;
    if (/\bTMA\b/.test(nom)) return 1;
    if (v?.rdp) return 2;
    if (/\bSIV\b/.test(nom)) return 3;
    return PRIORITE_AUTRE;
}

const seRecouvrent = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

export function retenirEtiquettes(candidats) {
    const ordre = [...candidats].sort((a, b) =>
        Number(!!b.mis) - Number(!!a.mis) || (a.priorite ?? PRIORITE_AUTRE) - (b.priorite ?? PRIORITE_AUTRE) || (b.surface || 0) - (a.surface || 0));
    const gardees = [];
    ordre.forEach(e => {
        if (e.mis || !gardees.some(g => seRecouvrent(g.boite, e.boite))) gardees.push(e);
    });
    return gardees;
}

export function appliquerGeste(etat, { dx = 0, dy = 0, zoom = 1 } = {}) {
    const base = etat.distanceBase ?? etat.distance;
    const facteur = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    return {
        ...etat,
        azimut: etat.azimut - dx * DEG_PAR_PIXEL,
        elevation: borne(etat.elevation + dy * ELEVATION_PAR_PIXEL, ELEVATION_MIN, ELEVATION_MAX),
        distance: borne(etat.distance * facteur, base * ZOOM_MIN, base * ZOOM_MAX),
    };
}

export function rayonDeScene(scene, type) {
    if (type === 'terrain') return RAYON_TERRAIN_NM * KM_PAR_NM;
    return Number.isFinite(scene?.rayonScene) && scene.rayonScene > 0 ? scene.rayonScene : 1;
}

export function cibleScene(scene) {
    const s = scene?.relief?.sommets || [];
    if (!s.length) return [0, 0, 0];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, z = 0;
    for (const p of s) {
        if (p[0] < x0) x0 = p[0];
        if (p[0] > x1) x1 = p[0];
        if (p[1] < y0) y0 = p[1];
        if (p[1] > y1) y1 = p[1];
        z += p[2];
    }
    return [(x0 + x1) / 2, (y0 + y1) / 2, z / s.length + 1];
}

export function rgbDeHex(hex, defaut = [148, 163, 184]) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return defaut;
    const h = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1];
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}

function normale(points) {
    const [a, b, c] = points;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    return [n[0] / l, n[1] / l, n[2] / l];
}

function eclairage(points) {
    const n = normale(points);
    const d = Math.abs(n[0] * LUMIERE[0] + n[1] * LUMIERE[1] + n[2] * LUMIERE[2]);
    return 0.5 + 0.5 * d;
}

function couleurRelief(f, plat) {
    if (plat) return teinte([110, 124, 104], eclairage(f.coins));
    const t = borne((f.altMoyFt || 0) / 8000, 0, 1);
    const base = BAS.map((c, i) => c + (HAUT[i] - c) * t);
    return teinte(base, eclairage(f.coins));
}

function rgbTexte(rgb) {
    return `rgb(${rgb.join(',')})`;
}

export function elementsDessin(scene, cam, palette = {}) {
    const mis = palette.mis ?? null;
    const faces = [];
    const plat = !!scene.reliefPlat;
    (scene.relief?.facettes || []).forEach(f => {
        faces.push({ points3D: f.coins, type: 'relief', couleur: couleurRelief(f, plat), alpha: 1, trait: null });
    });
    (scene.dalles || []).forEach(d => {
        const rgb = rgbTexte([226, 232, 240]);
        d.faces.forEach(pts => faces.push({ points3D: pts, type: 'dalle', couleur: rgb, alpha: 0.18, trait: { couleur: rgb, alpha: 0.4, largeur: 0.6 } }));
    });
    (scene.pistes || []).forEach(pts => {
        const c = palette.claire ? 'rgb(51,65,85)' : 'rgb(226,232,240)';
        faces.push({ points3D: pts, type: 'piste', couleur: c, alpha: 1, trait: null, piste: true });
    });
    const traj = scene.trajectoire;
    if (traj) {
        traj.ombre.forEach((pts, i) => faces.push({ points3D: pts, type: 'ombre', couleur: 'rgb(0,0,0)', alpha: 0.35, trait: null, index: i }));
        traj.ruban.forEach((pts, i) => {
            const c = rgbTexte(rgbDeHex(traj.couleurs[i]));
            faces.push({ points3D: pts, type: 'ruban', couleur: c, alpha: 0.95, trait: { couleur: c, alpha: 1, largeur: 1 }, index: i });
        });
    }
    (scene.volumes || []).forEach((v, k) => {
        const id = v.id ?? k;
        const c = rgbTexte(rgbDeHex(v.couleur));
        const alpha = mis == null ? ALPHA_FACE : (id === mis ? ALPHA_MIS : ALPHA_ATTENUE);
        const arete = mis == null || id === mis ? ALPHA_ARETE : ALPHA_ATTENUE;
        v.faces.forEach(pts => faces.push({ points3D: pts, type: 'volume', id, couleur: c, alpha, trait: { couleur: c, alpha: arete, largeur: id === mis ? 1.6 : 1 } }));
    });
    const elements = [];
    const triees = faces
        .map(f => {
            const d = f.points3D.map(p => profondeurBrute(p, cam));
            const profondeur = f.piste ? Math.min(...d) - BIAIS_PISTE : d.reduce((a, b) => a + b, 0) / d.length;
            return { ...f, profondeur };
        })
        .sort((a, b) => b.profondeur - a.profondeur);
    triees.forEach(f => {
        const points = projeterPolygone(f.points3D, cam);
        if (points.length < 3) return;
        const { points3D, piste, ...reste } = f;
        elements.push({ ...reste, points });
    });
    return elements;
}

export function volumesEcran(elements) {
    const parId = new Map();
    elements.forEach(e => {
        if (e.type !== 'volume') return;
        if (!parId.has(e.id)) parId.set(e.id, { id: e.id, faces: [] });
        parId.get(e.id).faces.push({ polygone: e.points, profondeur: e.profondeur });
    });
    return [...parId.values()];
}

function centreFacesVolume(v) {
    if (v.centre) return v.centre;
    let n = 0;
    const s = [0, 0, 0];
    v.faces.forEach(f => f.forEach(p => { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; n++; }));
    return n ? s.map(c => c / n) : null;
}

export function etiquettesVolumes(scene, cam, type, mis = null) {
    const liste = [];
    (scene.volumes || []).forEach((v, k) => {
        const c = centreFacesVolume(v);
        if (!c) return;
        const id = v.id ?? k;
        const p = projeterPolygone([c, [c[0] + 1e-6, c[1], c[2]], [c[0], c[1] + 1e-6, c[2]]], cam)[0];
        if (!p) return;
        const complet = type === 'terrain' && id === mis;
        const texte = complet ? (v.texte || v.nom) : v.nom;
        if (!texte) return;
        liste.push({ id, texte, x: p[0], y: p[1], mis: id === mis, priorite: prioriteVolume(v) });
    });
    return liste;
}

export function selectionApresAppui(courant, identifie, bouge) {
    if (bouge) return courant;
    if (identifie == null || identifie === courant) return null;
    return identifie;
}

export function fracSurvol(scene, index) {
    const pts = scene?.survol?.profilPoints || [];
    if (pts.length < 2) return null;
    const f = i => (Number.isFinite(pts[i]?.frac) ? pts[i].frac : i / (pts.length - 1));
    const i = borne(index, 0, pts.length - 2);
    return (f(i) + f(i + 1)) / 2;
}

function plusProche(elements, x, y) {
    let meilleur = null, dmin = RAYON_SURVOL_PX;
    elements.forEach(e => {
        if (e.type !== 'ruban') return;
        const cx = e.points.reduce((s, p) => s + p[0], 0) / e.points.length;
        const cy = e.points.reduce((s, p) => s + p[1], 0) / e.points.length;
        const d = Math.hypot(cx - x, cy - y);
        if (d < dmin) { dmin = d; meilleur = e; }
    });
    return meilleur;
}

function texteI18n(cle, n) {
    const tr = I18N[state.lang] || I18N.fr;
    return String(tr[cle] ?? I18N.fr[cle] ?? '').replace('{n}', n);
}

function trace(ctx, points) {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
}

function dessinerElements(ctx, elements) {
    elements.forEach(e => {
        trace(ctx, e.points);
        ctx.globalAlpha = e.alpha;
        ctx.fillStyle = e.couleur;
        ctx.fill();
        if (e.type === 'relief') {
            ctx.strokeStyle = e.couleur;
            ctx.lineWidth = 0.5;
            ctx.stroke();
        } else if (e.trait) {
            ctx.globalAlpha = e.trait.alpha;
            ctx.strokeStyle = e.trait.couleur;
            ctx.lineWidth = e.trait.largeur;
            ctx.stroke();
        }
    });
    ctx.globalAlpha = 1;
}

function surfacesEcran(elements) {
    const boites = new Map();
    elements.forEach(e => {
        if (e.type !== 'volume') return;
        let b = boites.get(e.id);
        if (!b) { b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }; boites.set(e.id, b); }
        e.points.forEach(([x, y]) => {
            if (x < b.x0) b.x0 = x;
            if (x > b.x1) b.x1 = x;
            if (y < b.y0) b.y0 = y;
            if (y > b.y1) b.y1 = y;
        });
    });
    const surfaces = new Map();
    boites.forEach((b, id) => surfaces.set(id, Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0)));
    return surfaces;
}

function dessinerEtiquettes(ctx, etiquettes, elements, T, largeur, hauteur) {
    ctx.font = '600 12px "DM Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const surfaces = surfacesEcran(elements);
    const candidats = etiquettes.map(e => {
        const w = ctx.measureText(e.texte).width + 8, h = 16;
        const x = borne(e.x, w / 2, Math.max(w / 2, largeur - w / 2));
        const y = borne(e.y, h / 2, Math.max(h / 2, hauteur - h / 2));
        return { ...e, x, y, surface: surfaces.get(e.id) || 0, boite: { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 } };
    });
    retenirEtiquettes(candidats).forEach(e => {
        ctx.lineWidth = 3;
        ctx.strokeStyle = T.bg;
        ctx.strokeText(e.texte, e.x, e.y);
        ctx.fillStyle = e.mis ? T.text : T.muted;
        ctx.fillText(e.texte, e.x, e.y);
    });
}

export function monterVue3d(conteneur, scene, { type = 'couloir', onSurvol = null } = {}) {
    if (!conteneur || !scene || typeof document === 'undefined') return { detruire() {} };
    const racine = document.createElement('div');
    racine.className = 'vue-3d';
    const canvas = document.createElement('canvas');
    canvas.setAttribute('role', 'img');
    const legende = document.createElement('div');
    legende.className = 'vue-3d-legende';
    const ligneExag = document.createElement('span');
    ligneExag.textContent = texteI18n('relief3dExag', scene.exag);
    legende.appendChild(ligneExag);
    if (scene.reliefPlat) {
        const indispo = document.createElement('span');
        indispo.className = 'vue-3d-indispo';
        indispo.textContent = texteI18n('relief3dIndispo');
        legende.appendChild(indispo);
    }
    racine.append(canvas, legende);
    conteneur.appendChild(racine);

    const ctx = canvas.getContext('2d');
    const rayon = rayonDeScene(scene, type);
    let depart = etatVue(rayon);
    let cible = cibleScene(scene);
    let focale = 1;
    let cleCadre = '';
    let etat = depart;
    let mis = null;
    let ecran = [];
    let largeur = 0, hauteur = 0, idImage = 0, detruit = false;
    const pointeurs = new Map();
    let glisse = null, ecartPince = 0;

    const dimensionner = () => {
        largeur = canvas.clientWidth || racine.clientWidth || 320;
        hauteur = Math.round(borne(largeur * 0.75, 260, 440));
        const dpr = Math.max(1, window.devicePixelRatio || 1);
        const w = Math.round(largeur * dpr), h = Math.round(hauteur * dpr);
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
            canvas.style.height = `${hauteur}px`;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const image = () => {
        idImage = 0;
        if (detruit || !ctx) return;
        dimensionner();
        const T = themeTokens();
        const cle = `${largeur}x${hauteur}`;
        if (cle !== cleCadre) {
            cleCadre = cle;
            const cadre = cadrageInitial(scene, type, largeur, hauteur);
            depart = cadre.etat;
            cible = cadre.cible;
            focale = cadre.focale;
            etat = depart;
        }
        const cam = camera({
            azimut: etat.azimut, elevation: etat.elevation, distance: etat.distance, cible,
            focale, cx: largeur / 2, cy: hauteur * 0.5,
        });
        ctx.clearRect(0, 0, largeur, hauteur);
        ctx.lineJoin = 'round';
        ecran = elementsDessin(scene, cam, { mis, claire: isLightTheme() });
        dessinerElements(ctx, ecran);
        dessinerEtiquettes(ctx, etiquettesVolumes(scene, cam, type, mis), ecran, T, largeur, hauteur);
    };
    const redessiner = () => {
        if (!idImage && !detruit) idImage = requestAnimationFrame(image);
    };

    const local = e => {
        const r = canvas.getBoundingClientRect();
        return [e.clientX - r.left, e.clientY - r.top];
    };

    const choisir = id => {
        if (id !== mis) {
            mis = id;
            redessiner();
            onSurvol?.(id == null ? null : (scene.volumes.find(v => v.id === id) || null));
        }
    };
    const survol = e => {
        const [x, y] = local(e);
        if (type === 'terrain') {
            const id = volumeSousPointeur(x, y, volumesEcran(ecran));
            if (id !== mis) {
                mis = id;
                redessiner();
                onSurvol?.(id == null ? null : (scene.volumes.find(v => v.id === id) || null));
            }
        } else {
            const el = plusProche(ecran, x, y);
            onSurvol?.(el ? { frac: fracSurvol(scene, el.index) } : null);
        }
    };

    canvas.addEventListener('pointerdown', e => {
        pointeurs.set(e.pointerId, [e.clientX, e.clientY]);
        glisse = { x: e.clientX, y: e.clientY, bouge: false };
        if (pointeurs.size === 2) {
            const [a, b] = [...pointeurs.values()];
            ecartPince = Math.hypot(a[0] - b[0], a[1] - b[1]);
        }
        canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
        if (!pointeurs.has(e.pointerId)) {
            survol(e);
            return;
        }
        const avant = pointeurs.get(e.pointerId);
        pointeurs.set(e.pointerId, [e.clientX, e.clientY]);
        if (pointeurs.size >= 2) {
            const [a, b] = [...pointeurs.values()];
            const ecart = Math.hypot(a[0] - b[0], a[1] - b[1]);
            if (ecartPince > 0 && ecart > 0) etat = appliquerGeste(etat, { zoom: ecartPince / ecart });
            ecartPince = ecart;
            redessiner();
            return;
        }
        if (glisse && Math.abs(e.clientX - glisse.x) + Math.abs(e.clientY - glisse.y) > 3) glisse.bouge = true;
        etat = appliquerGeste(etat, { dx: e.clientX - avant[0], dy: e.clientY - avant[1] });
        redessiner();
    });
    const lacher = e => {
        if (e.type === 'pointerup' && type === 'terrain' && glisse && pointeurs.size === 1 && e.pointerType !== 'mouse') {
            const [x, y] = local(e);
            choisir(selectionApresAppui(mis, volumeSousPointeur(x, y, volumesEcran(ecran)), glisse.bouge));
        }
        pointeurs.delete(e.pointerId);
        if (pointeurs.size < 2) ecartPince = 0;
        if (!pointeurs.size) glisse = null;
    };
    canvas.addEventListener('pointerup', lacher);
    canvas.addEventListener('pointercancel', lacher);
    canvas.addEventListener('pointerleave', e => {
        if (e.pointerType !== 'mouse') return;
        if (mis != null) { mis = null; redessiner(); }
        onSurvol?.(null);
    });
    canvas.addEventListener('wheel', e => {
        e.preventDefault();
        etat = appliquerGeste(etat, { zoom: Math.exp(e.deltaY * 0.0015) });
        redessiner();
    }, { passive: false });
    canvas.addEventListener('dblclick', () => {
        etat = depart;
        redessiner();
    });

    const surTheme = () => redessiner();
    document.addEventListener('theme-changed', surTheme);
    const observateur = typeof ResizeObserver === 'function' ? new ResizeObserver(redessiner) : null;
    observateur?.observe(racine);
    redessiner();

    return {
        detruire() {
            detruit = true;
            cancelAnimationFrame(idImage);
            document.removeEventListener('theme-changed', surTheme);
            observateur?.disconnect();
            racine.remove();
        },
    };
}
