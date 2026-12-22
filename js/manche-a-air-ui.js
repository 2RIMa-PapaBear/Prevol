import { ventAnime, geometrieManche, construireScene, camera, anneauxGonfles, piedManche, LUMIERE } from './manche-a-air.js';
import { construireRose, teintesDisque } from './rose-3d.js';
import {
    sceneComposantes, sceneAvion, sceneAltitude, scenePistes, pisteSousPointeur, cameraSeuilCentree,
    interpolerVent, trainees, projeterTrainees, soleilDepuisSunCalc, eclairageSoleil, textePosSoleil, lignesCartouche,
    soleilDansLaVue, boiteDe, placerEtiquettes,
    marquagesPiste, teinteTheme,
} from './scene-vent-3d.js';
import { themeTokens } from './night-mode.js';

const VUE_MANCHE = { hauteur: 170, elevation: 26, distance: 12.5, cible: [0, 0, 1.9], focale: 1.8, cy: 0.34 };
const DUREE_TRANSITION = 1200;
const TAILLE_MANCHE_SEUIL = 0.35;

export function legendeManche(vent, isFr = true) {
    const v = Math.max(0, Number(vent?.speed) || 0);
    if (v === 0) return isFr ? 'Vent calme : manche pendante' : 'Calm wind: windsock hanging';
    const n = anneauxGonfles(v);
    const g = Number(vent?.gust) > v ? anneauxGonfles(vent.gust) : n;
    const nombre = g > n ? `${n} → ${g}` : `${n}`;
    const pluriel = g > 1;
    return isFr
        ? `${nombre} anneau${pluriel ? 'x' : ''} gonflé${pluriel ? 's' : ''}${g > n ? ' en rafale' : ''}`
        : `${nombre} ring${pluriel ? 's' : ''} inflated${g > n ? ' in gusts' : ''}`;
}

function rgbDeCss(canvas, valeur) {
    if (Array.isArray(valeur)) return valeur;
    if (!valeur) return [148, 163, 184];
    const ancien = canvas.style.color;
    canvas.style.color = valeur;
    const m = getComputedStyle(canvas).color.match(/\d+(\.\d+)?/g);
    canvas.style.color = ancien;
    return m ? m.slice(0, 3).map(Number) : [148, 163, 184];
}

let paletteMemo = null;
function paletteTheme(canvas) {
    const cle = document.documentElement.className;
    if (paletteMemo?.cle !== cle) {
        paletteMemo = { cle, palette: { ok: rgbDeCss(canvas, 'var(--c-ok)'), attention: rgbDeCss(canvas, 'var(--c-warn)'), danger: rgbDeCss(canvas, 'var(--c-bad)') } };
    }
    return paletteMemo.palette;
}

function trace(ctx, points, fermer = true) {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (fermer) ctx.closePath();
}

function segment(ctx, s) {
    if (!s) return false;
    ctx.beginPath();
    ctx.moveTo(s[0][0], s[0][1]);
    ctx.lineTo(s[1][0], s[1][1]);
    return true;
}

function texte(ctx, t, x, y, taille, couleur, T, graisse = 700) {
    if (!t || !Number.isFinite(x) || !Number.isFinite(y)) return;
    ctx.font = `${graisse} ${Math.min(26, Math.max(7, taille)).toFixed(1)}px "DM Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = T.bg;
    ctx.strokeText(t, x, y);
    ctx.fillStyle = couleur;
    ctx.fillText(t, x, y);
}

function bandeau(ctx, lignes, T, largeur, hauteurCanvas = 0, enBas = false) {
    const hauteurLigne = 18, marge = 8, pastille = 4;
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const avecPastille = lignes.some(l => l.couleur && !l.alerte);
    const decalage = avecPastille ? pastille * 2 + 6 : 0;
    const largeurBoite = Math.min(largeur - 12, Math.max(...lignes.map(l => ctx.measureText(l.texte).width)) + marge * 2 + decalage);
    const hauteurBoite = lignes.length * hauteurLigne + marge;
    const haut = enBas ? Math.max(6, hauteurCanvas - hauteurBoite - 6) : 6;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(6, haut, largeurBoite, hauteurBoite, 6);
    else ctx.rect(6, haut, largeurBoite, hauteurBoite);
    ctx.fillStyle = T.bg;
    ctx.globalAlpha = 0.88;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = T.gridStrong;
    ctx.lineWidth = 1;
    ctx.stroke();
    lignes.forEach((l, i) => {
        const y = haut + marge / 2 + hauteurLigne * i + hauteurLigne / 2;
        const couleur = Array.isArray(l.couleur) ? `rgb(${l.couleur.join(',')})` : l.couleur;
        if (couleur && !l.alerte) {
            ctx.beginPath();
            ctx.arc(6 + marge + pastille, y, pastille, 0, 2 * Math.PI);
            ctx.fillStyle = couleur;
            ctx.fill();
        }
        ctx.fillStyle = l.alerte ? couleur : T.text;
        ctx.fillText(l.texte, 6 + marge + decalage, y, largeurBoite - marge * 2 - decalage);
    });
}

function remplirFaces(ctx, faces) {
    faces.forEach(face => {
        trace(ctx, face.points);
        ctx.fillStyle = face.couleur;
        ctx.strokeStyle = face.couleur;
        ctx.lineWidth = 0.6;
        ctx.fill();
        ctx.stroke();
    });
}

function remplirOmbres(ctx, polygones, alpha = 0.2) {
    ctx.beginPath();
    polygones.forEach(p => {
        if (!p.length) return;
        p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
    });
    ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
    ctx.fill('nonzero');
}

function dessinerCardinaux(ctx, scene, T) {
    scene.cardinaux.forEach(c => texte(ctx, c.lettre, c.x, c.y, 10, c.lettre === 'N' ? T.text : T.muted, T));
}

function dessinerSolSimple(ctx, scene, T) {
    trace(ctx, scene.sol);
    ctx.fillStyle = T.grid;
    ctx.fill();
    ctx.strokeStyle = T.gridStrong;
    ctx.lineWidth = 1;
    ctx.stroke();
    if (scene.piste) {
        trace(ctx, scene.piste);
        ctx.fillStyle = 'rgba(100, 116, 139, 0.45)';
        ctx.fill();
    }
}

function dessinerPiste(ctx, p, T, taille, { actif = true, fermee = false, revetement = null, marquages = null } = {}) {
    if (!p.polygone.length) return;
    trace(ctx, p.polygone);
    ctx.fillStyle = revetement?.couleur ?? (actif ? '#475569' : 'rgba(71, 85, 105, 0.55)');
    ctx.fill();
    ctx.strokeStyle = fermee ? T.danger : (actif ? 'rgba(232, 237, 244, 0.75)' : T.gridStrong);
    ctx.lineWidth = fermee ? 1.5 : 1;
    ctx.stroke();
    (marquages || []).forEach(m => {
        trace(ctx, m.polygone);
        ctx.fillStyle = m.couleur;
        ctx.fill();
    });
    if (!marquages && revetement?.balisee !== false && segment(ctx, p.axe)) {
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = actif ? 'rgba(232, 237, 244, 0.8)' : 'rgba(232, 237, 244, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.setLineDash([]);
    }
    if (actif && segment(ctx, p.seuil)) {
        ctx.strokeStyle = T.ok;
        ctx.lineWidth = 2.5;
        ctx.stroke();
    }
    (p.croix || []).forEach(s => {
        if (segment(ctx, s)) {
            ctx.strokeStyle = T.danger;
            ctx.lineWidth = 3;
            ctx.lineCap = 'round';
            ctx.stroke();
        }
    });
    const nom = p.nomPiste || p.nom, opp = p.nomOppose || p.oppose;
    if (opp) texte(ctx, opp.texte, opp.x, opp.y, taille * 11 * opp.echelle, T.muted, T, 800);
    if (nom) texte(ctx, nom.texte, nom.x, nom.y, taille * 12 * nom.echelle, actif && !fermee ? T.ok : T.muted, T, 900);
}

function dessinerDisque(ctx, rose, rgb) {
    if (!rose.disque.length) return;
    const teintes = teintesDisque(rgb, document.documentElement.classList.contains('theme-light'));
    const xs = rose.disque.map(p => p[0]), ys = rose.disque.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const degrade = (g, couleurs) => { couleurs.forEach((c, i) => g.addColorStop(i / (couleurs.length - 1), c)); return g; };
    if (rose.tranche?.length) {
        ctx.save();
        ctx.shadowColor = teintes.ombre;
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 7;
        trace(ctx, rose.tranche);
        ctx.fillStyle = degrade(ctx.createLinearGradient(x0, 0, x1, 0), teintes.tranche);
        ctx.fill();
        ctx.restore();
    }
    trace(ctx, rose.disque);
    ctx.fillStyle = degrade(ctx.createLinearGradient(0, y0, 0, y1), teintes.dessus);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = teintes.reflet;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();
    trace(ctx, rose.disque);
    ctx.strokeStyle = teintes.bord;
    ctx.lineWidth = 1.2;
    ctx.stroke();
}

function dessinerRoseSol(ctx, rose, T, rgb, taille, pistesEcran, capsCompacts = false, echelleTexte = 1) {
    const css = a => `rgba(${rgb.join(',')}, ${a})`;
    dessinerDisque(ctx, rose, rgb);
    if (rose.secteur) {
        if (rose.secteur.coin.length) {
            trace(ctx, rose.secteur.coin);
            ctx.fillStyle = css(0.12);
            ctx.fill();
        }
        rose.secteur.arc.forEach(s => {
            segment(ctx, s);
            ctx.strokeStyle = css(0.7);
            ctx.lineWidth = 2.5;
            ctx.stroke();
        });
    }
    if (rose.bande?.polygone.length) {
        trace(ctx, rose.bande.polygone);
        ctx.fillStyle = css(rose.bande.complet ? 0.4 : 0.6);
        ctx.fill();
        ctx.strokeStyle = css(0.95);
        ctx.lineWidth = 1.2;
        ctx.stroke();
    }
    if (segment(ctx, rose.axeVent)) {
        ctx.strokeStyle = css(0.35);
        ctx.lineWidth = 1;
        ctx.stroke();
    }
    rose.graduations.forEach(g => {
        ctx.beginPath();
        ctx.moveTo(g.x1, g.y1);
        ctx.lineTo(g.x2, g.y2);
        ctx.strokeStyle = g.fort ? T.gridStrong : T.grid;
        ctx.lineWidth = g.fort ? 2 : 1.2;
        ctx.stroke();
    });
    (rose.batons || []).forEach(b => {
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.strokeStyle = T.text;
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.stroke();
    });
    if (pistesEcran) {
        pistesEcran.filter(p => !p.actif).forEach(p => dessinerPiste(ctx, p, T, taille, { actif: false, fermee: p.fermee }));
        pistesEcran.filter(p => p.actif).forEach(p => dessinerPiste(ctx, p, T, taille, { actif: true, fermee: p.fermee }));
    } else if (rose.piste) {
        dessinerPiste(ctx, rose.piste, T, taille, { revetement: rose.revetement, fermee: rose.fermee, marquages: rose.marquages });
    }
    rose.textes.forEach(t => {
        if (t.role === 'cap') texte(ctx, t.texte, t.x, t.y, Math.max(9, Math.min(capsCompacts ? 14 * echelleTexte : 26, taille * 8.5 * t.echelle)), T.muted, T, 600);
        else if (capsCompacts && t.role === 'cardinal') texte(ctx, t.texte, t.x, t.y, Math.max(12, Math.min(20 * echelleTexte, taille * 12 * t.echelle)), T.text, T, 800);
    });
    rose.secteur?.etiquettes.forEach(e => texte(ctx, e.texte, e.x, e.y, taille * 8.5 * e.echelle, css(1), T, 800));
}

function dessinerCercleVrb(ctx, rose, rgb) {
    if (!rose.cercleVrb?.length) return;
    ctx.setLineDash([6, 4]);
    trace(ctx, rose.cercleVrb);
    ctx.strokeStyle = `rgba(${rgb.join(',')}, 0.75)`;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);
}

function dessinerCardinauxRose(ctx, rose, T, taille, limite = 1.8) {
    rose.textes.forEach(t => {
        if (t.role === 'cardinal' && t.echelle < limite) texte(ctx, t.texte, t.x, t.y, taille * 13 * t.echelle, T.text, T, 800);
    });
}

function dessinerTrainees(ctx, liste) {
    const clair = document.documentElement.classList.contains('theme-light');
    ctx.lineCap = 'round';
    liste.forEach(tr => {
        ctx.beginPath();
        ctx.moveTo(tr.a[0], tr.a[1]);
        ctx.lineTo(tr.b[0], tr.b[1]);
        ctx.strokeStyle = clair ? `rgba(30, 64, 120, ${tr.alpha})` : `rgba(226, 236, 255, ${tr.alpha})`;
        ctx.lineWidth = 1.3;
        ctx.stroke();
    });
}

function dessinerManche(ctx, scene, T, apresMat, ombres) {
    if (ombres) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
        scene.ombre.forEach(o => {
            ctx.beginPath();
            ctx.ellipse(o.x, o.y, Math.max(1, o.rayon), Math.max(0.6, o.rayon * 0.35), 0, 0, 2 * Math.PI);
            ctx.fill();
        });
        if (segment(ctx, scene.ombreMat)) {
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
            ctx.lineWidth = 2.5;
            ctx.stroke();
        }
    }
    let matDessine = false;
    scene.elements.forEach(e => {
        if (e.type === 'mat') {
            trace(ctx, e.points, false);
            ctx.strokeStyle = T.muted;
            ctx.lineWidth = 2.5;
            ctx.lineCap = 'round';
            ctx.stroke();
            apresMat();
            matDessine = true;
            return;
        }
        trace(ctx, e.points);
        ctx.fillStyle = e.couleur;
        ctx.strokeStyle = e.couleur;
        ctx.lineWidth = 0.6;
        ctx.fill();
        ctx.stroke();
    });
    if (!matDessine) apresMat();
}

function reglagesCamera(X) {
    const c = X.reglages?.camera || {};
    const r = {};
    if (Number.isFinite(c.recul)) r.recul = c.recul;
    if (Number.isFinite(c.hauteurOeil)) r.hauteurOeil = c.hauteurOeil;
    if (Number.isFinite(c.elevation)) r.elevation = c.elevation;
    return r;
}

function dessinerMarquages(ctx, marquages) {
    marquages.forEach(m => {
        if (m.points.length < 3) return;
        ctx.beginPath();
        m.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = m.couleur.replace('rgb(', 'rgba(').replace(')', ', 0.28)');
        ctx.fill();
        ctx.setLineDash([5, 3]);
        ctx.strokeStyle = m.couleur;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);
    });
}

function pastille(ctx, x, y, l, h, T) {
    ctx.save();
    ctx.globalAlpha = 0.78;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, l, h, h / 2);
    else ctx.rect(x, y, l, h);
    ctx.fillStyle = T.bg;
    ctx.fill();
    ctx.restore();
}

function echelleTexte(largeur) {
    return Math.max(0.72, Math.min(1, largeur / 480));
}

function dessinerSoleil(ctx, cam, eclairage, largeur, hauteur) {
    const astre = eclairage ? soleilDansLaVue(cam, eclairage, largeur, hauteur) : null;
    if (!astre) return;
    const coeur = astre.bas ? '255, 196, 120' : '255, 240, 190';
    const halo = ctx.createRadialGradient(astre.x, astre.y, 0, astre.x, astre.y, 46);
    halo.addColorStop(0, `rgba(${coeur}, 0.55)`);
    halo.addColorStop(0.35, `rgba(${coeur}, 0.18)`);
    halo.addColorStop(1, `rgba(${coeur}, 0)`);
    ctx.fillStyle = halo;
    ctx.fillRect(astre.x - 46, astre.y - 46, 92, 92);
    ctx.beginPath();
    ctx.arc(astre.x, astre.y, 8, 0, 2 * Math.PI);
    ctx.fillStyle = `rgb(${coeur})`;
    ctx.fill();
}

function positionSoleil(options, quand) {
    const S = globalThis.SunCalc;
    if (!options || !S || !Number.isFinite(options.lat) || !Number.isFinite(options.lon)) return null;
    return soleilDepuisSunCalc(S.getPosition(quand, options.lat, options.lon));
}

export function monterManche(canvas, ventInitial, {
    capPiste = null, isFr = true, rose = null, manche = true, vue = null,
    trainees: avecTrainees = true, soleil = null, extras = {},
} = {}) {
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const V = { ...VUE_MANCHE, ...(vue || {}) };
    const reduit = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let rgb = rose ? rgbDeCss(canvas, rose.couleur) : null;
    let azimutVue = 0, glisse = null, visible = true, idImage = 0, dernierEcranPistes = null;
    let ventCible = ventInitial, ventDepart = ventInitial, debutTransition = 0;
    const X = { ...extras };
    const pistes = X.pistes ? { ...X.pistes } : null;
    let cap = pistes ? pistes.liste[pistes.actif]?.cap ?? capPiste : capPiste;

    const dimensionner = () => {
        const largeur = canvas.clientWidth || 260;
        const dpr = Math.max(2, window.devicePixelRatio || 1);
        if (canvas.width !== Math.round(largeur * dpr) || canvas.height !== Math.round(V.hauteur * dpr)) {
            canvas.width = Math.round(largeur * dpr);
            canvas.height = Math.round(V.hauteur * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return largeur;
    };

    const image = (ms) => {
        if (!canvas.isConnected) return;
        const t = reduit ? 0 : ms / 1000;
        const largeur = dimensionner();
        const palette = paletteTheme(canvas);
        const T = { ...themeTokens(), ok: `rgb(${palette.ok.join(',')})`, danger: `rgb(${palette.danger.join(',')})` };
        const rgbTheme = rgb ? teinteTheme(rgb, palette) : null;
        const vent = reduit ? ventCible : interpolerVent(ventDepart, ventCible, (performance.now() - debutTransition) / DUREE_TRANSITION);
        const etat = reduit ? { vitesse: Math.max(0, vent?.speed || 0), direction: vent?.dir ?? 0 } : ventAnime(vent, t);
        const pos = positionSoleil(soleil, soleil?.date ? new Date(soleil.date) : new Date());
        const lumiere = pos ? eclairageSoleil(pos.azimut, pos.hauteur) : { lumiere: LUMIERE, soleil: null, ombres: true, assombrir: 0 };
        const optionsCam = { focale: V.hauteur * V.focale, cx: largeur / 2, cy: V.hauteur * V.cy };
        const cam = X.seuil && Number.isFinite(cap)
            ? cameraSeuilCentree(cap, V.hauteur, { ...optionsCam, ...reglagesCamera(X), focale: V.hauteur * (X.reglages?.camera?.zoom ?? 0.9), cy: V.hauteur / 2 })
            : camera({ azimut: azimutVue, elevation: V.elevation, distance: V.distance, cible: V.cible, ...optionsCam });
        const taille = V.taille || 1;
        const lignes = [];
        ctx.clearRect(0, 0, largeur, V.hauteur);
        ctx.lineJoin = 'round';
        if (X.seuil) dessinerSoleil(ctx, cam, pos ? lumiere : null, largeur, V.hauteur);

        const scene = manche
            ? construireScene(geometrieManche(etat.vitesse, etat.direction, t, piedManche(cap), V.tailleManche ?? (X.seuil ? TAILLE_MANCHE_SEUIL : 1)), cam, { capPiste: cap, lumiere: lumiere.lumiere, soleil: lumiere.soleil })
            : null;
        let roseScene = null;
        let pistesEcran = null;
        if (rose) {
            roseScene = construireRose(cam, {
                capPiste: pistes ? null : cap, nomPiste: rose.nomPiste, nomOppose: rose.nomOppose, isFr,
                direction: vent?.dir == null ? null : etat.direction,
                vitesse: vent?.dir == null ? vent?.speed : etat.vitesse,
                varFrom: vent?.varFrom, varTo: vent?.varTo,
                cardinauxDedans: !!X.seuil,
            });
            roseScene.revetement = rose.revetement ?? null;
            roseScene.fermee = !!rose.fermee;
            roseScene.marquages = X.seuil && !pistes ? marquagesPiste(cam, cap, { balisee: rose.revetement?.balisee !== false }) : null;
            if (pistes) pistesEcran = scenePistes(cam, pistes.liste, pistes.actif);
            dessinerRoseSol(ctx, roseScene, T, rgbTheme, taille, pistesEcran, !!X.seuil, echelleTexte(largeur));
        } else if (scene) {
            dessinerSolSimple(ctx, scene, T);
        }
        dernierEcranPistes = pistesEcran;

        let etiquettesComposantes = [];
        if (X.composantes && Number.isFinite(cap)) {
            const c = sceneComposantes(cam, vent, cap, {
                traversMax: X.composantes.traversMax, lumiere: lumiere.lumiere, soleil: lumiere.soleil, isFr, reglages: X.reglages?.composantes || {},
            });
            if (c) {
                if (lumiere.ombres) remplirOmbres(ctx, c.ombres.filter(o => o.length));
                remplirFaces(ctx, c.solides);
                dessinerMarquages(ctx, c.marquages.map(m => ({ ...m, couleur: teinteTheme(m.couleur, palette) })));
                etiquettesComposantes = c.etiquettes.map(e => ({ ...e, couleur: teinteTheme(e.couleur, palette) }));
            }
        }
        if (roseScene) dessinerCercleVrb(ctx, roseScene, rgbTheme);

        if (avecTrainees && !reduit) dessinerTrainees(ctx, projeterTrainees(trainees(t, vent, { direction: vent?.dir == null ? null : etat.direction, hauteurMax: X.seuil ? 1.4 : 2.6 }), cam));

        if (X.altitude) {
            const a = sceneAltitude(cam, X.altitude.vents, { lumiere: lumiere.lumiere, isFr });
            if (segment(ctx, a.poteau)) {
                ctx.setLineDash([3, 4]);
                ctx.strokeStyle = T.gridStrong;
                ctx.lineWidth = 1.2;
                ctx.stroke();
                ctx.setLineDash([]);
            }
            remplirFaces(ctx, a.solides);
            [...a.etiquettes].reverse().forEach(e => lignes.push({ texte: e.texte, couleur: e.couleur }));
            a.alertes.forEach(l => lignes.push({ texte: `⚠ ${l}`, couleur: 'rgb(251, 191, 36)', alerte: true }));
        }

        let avion = null;
        if (X.avion && Number.isFinite(cap)) {
            avion = sceneAvion(cam, vent, cap, { t, vitesseApproche: X.avion.vitesseApproche, lumiere: lumiere.lumiere, soleil: lumiere.soleil, isFr });
            if (lumiere.ombres) remplirOmbres(ctx, avion.ombres, 0.22);
            lignes.push({ texte: avion.texte });
        }

        const cardinaux = () => (roseScene ? (X.seuil ? null : dessinerCardinauxRose(ctx, roseScene, T, taille)) : dessinerCardinaux(ctx, scene, T));
        const avionDevant = avion && scene && avion.placement.position[2] < 1.2;
        if (avion && !avionDevant) remplirFaces(ctx, avion.solides);
        if (scene) dessinerManche(ctx, scene, T, cardinaux, lumiere.ombres);
        else cardinaux();
        if (avionDevant) remplirFaces(ctx, avion.solides);
        if (etiquettesComposantes.length) {
            const mesurees = etiquettesComposantes.map(e => {
                const corps = Math.max(12, Math.min(17 * echelleTexte(largeur), 13 * e.echelle));
                ctx.font = `800 ${corps}px "DM Mono", monospace`;
                return { ...e, corps, largeur: ctx.measureText(e.texte).width + 8, hauteur: corps + 6 };
            });
            const obstacles = [...mesurees.map(e => e.boite), roseScene?.piste?.polygone?.length ? boiteDe([roseScene.piste.polygone]) : null, ...(roseScene?.textes || []).filter(t => t.role === 'cardinal').map(t => ({ x0: t.x - 10, y0: t.y - 10, x1: t.x + 10, y1: t.y + 10 }))];
            placerEtiquettes(mesurees, obstacles, { largeur, hauteur: V.hauteur })
                .forEach(e => {
                    pastille(ctx, e.x - e.largeur / 2, e.y - e.hauteur / 2, e.largeur, e.hauteur, T);
                    texte(ctx, e.texte, e.x, e.y, e.corps, e.couleur, T, 800);
                });
        }

        if (lumiere.assombrir > 0) {
            ctx.fillStyle = `rgba(4, 10, 30, ${X.seuil ? lumiere.assombrir * 0.5 : lumiere.assombrir})`;
            ctx.fillRect(0, 0, largeur, V.hauteur);
        }
        if (rose) lignes.unshift(...lignesCartouche(vent, { capPiste: cap, composantes: !!X.composantes && !X.seuil, traversMax: X.composantes?.traversMax, isFr }));
        if (pos && soleil?.legende && !X.seuil) lignes.unshift({ texte: textePosSoleil(pos.azimut, pos.hauteur, isFr) });
        if (X.legende) lignes.unshift({ texte: X.legende });
        if (lignes.length && X.cartouche !== false) bandeau(ctx, lignes, T, largeur, V.hauteur, !!X.altitude || !!X.seuil);
        if (!reduit && visible) idImage = requestAnimationFrame(image);
    };
    const relancer = () => {
        cancelAnimationFrame(idImage);
        idImage = requestAnimationFrame(image);
    };

    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', manche ? `${isFr ? 'Manche à air' : 'Windsock'} : ${legendeManche(ventInitial, isFr)}` : (isFr ? 'Rose des vents en 3D' : '3D wind rose'));
    canvas.title = X.seuil
        ? (isFr ? 'Vue depuis le seuil de la piste en service' : 'View from the active runway threshold')
        : (isFr ? 'Faire glisser pour tourner autour, double-clic pour revenir au nord' : 'Drag to orbit, double-click to return north');
    canvas.addEventListener('pointerdown', e => {
        glisse = { x: e.clientX, azimut: azimutVue, bouge: false };
        canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
        if (!glisse || X.seuil) return;
        if (Math.abs(e.clientX - glisse.x) > 3) glisse.bouge = true;
        azimutVue = glisse.azimut - (e.clientX - glisse.x) * 0.8;
        if (reduit) relancer();
    });
    canvas.addEventListener('pointerup', e => {
        if (glisse && !glisse.bouge && pistes && dernierEcranPistes) {
            const r = canvas.getBoundingClientRect();
            const i = pisteSousPointeur(e.clientX - r.left, e.clientY - r.top, dernierEcranPistes);
            if (i != null) {
                if (i === pistes.actif) {
                    const p = pistes.liste[i];
                    pistes.liste = pistes.liste.map((q, k) => (k === i ? { ...q, cap: (p.cap + 180) % 360, nom: p.nomOppose, nomOppose: p.nom } : q));
                }
                pistes.actif = i;
                cap = pistes.liste[i].cap;
                pistes.surChoix?.(pistes.liste[i]);
                if (reduit) relancer();
            }
        }
        glisse = null;
    });
    canvas.addEventListener('pointercancel', () => { glisse = null; });
    canvas.addEventListener('dblclick', () => { azimutVue = 0; if (reduit) relancer(); });

    if (typeof IntersectionObserver === 'function') {
        const obs = new IntersectionObserver(([entree]) => {
            if (!canvas.isConnected) { obs.disconnect(); return; }
            const avant = visible;
            visible = entree.isIntersecting;
            if (visible && !avant) relancer();
        });
        obs.observe(canvas);
    }
    relancer();
    return {
        majVent(v, couleur, legende) {
            if (legende !== undefined) X.legende = legende;
            ventDepart = interpolerVent(ventDepart, ventCible, (performance.now() - debutTransition) / DUREE_TRANSITION);
            ventCible = v;
            debutTransition = performance.now();
            if (couleur && rose) rgb = rgbDeCss(canvas, couleur);
            if (reduit) relancer();
        },
        majReglages(reglages) {
            X.reglages = { ...(X.reglages || {}), ...reglages };
            if (reduit) relancer();
        },
        majPiste(piste) {
            cap = piste.cap;
            if (rose) {
                rose.nomPiste = piste.nomPiste;
                rose.nomOppose = piste.nomOppose;
            }
            if (reduit) relancer();
        },
        majSoleil(date) {
            if (soleil) soleil.date = date;
            if (reduit) relancer();
        },
    };
}
