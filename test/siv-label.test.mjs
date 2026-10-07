// Tests des étiquettes SIV sur la limite (retour pilote 05/10) :
// choix du tronçon (sivLabelEdge), angle/côté en ESPACE ÉCRAN
// (sivLabelScreen, points projetés — fiable par construction) et
// CONTRÔLE AIRAC — chaque lot doit fournir nom + fréquence VHF + limites
// pour chaque SIV, sinon l'étiquette ment au pilote.
// Règle 07/10 : le tronçon le plus long est pris PARMI CEUX DONT LE
// MILIEU EST DANS LA VUE COURANTE (centre + rayon Mercator) — un secteur
// géant (SIV NANTES 2.1) ancre son étiquette près du centre de la vue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sivLabelEdge, sivLabelScreen } from '../js/airspaces.js';

const P = (lat, lng) => ({ lat, lng });
// Radians Mercator d'un écart en degrés (pour écrire les rayons de vue).
const prjX = (lng) => lng * Math.PI / 180;
const prjY = (lat) => Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * Math.PI / 360));
const mercDist = (a, b) => Math.hypot(prjX(b.lng - a.lng), prjY(b.lat) - prjY(a.lat));

test('sivLabelEdge : tronçon le plus long, milieu et centroïde', () => {
    const ring = [P(48, -2), P(48, 0), P(47, 0), P(47, -2), P(48, -2)];
    const e = sivLabelEdge(ring);
    assert.ok(e, 'arête');
    assert.equal(e.mlat, 48);
    assert.equal(e.mlng, -1);
    assert.equal(e.clat, 47.6);   // moyenne des 5 sommets (fermeture incluse)
    assert.ok(Math.abs(e.clng + 1.2) < 0.01);
});

test('sivLabelEdge : entrées invalides ou dégénérées → null', () => {
    assert.equal(sivLabelEdge(null), null);
    assert.equal(sivLabelEdge([P(1, 1), P(2, 2)]), null);
    assert.equal(sivLabelEdge([P(1, 1), P(1, 1), P(1, 1)]), null);
});

test('sivLabelEdge + centre/vue (règle 07/10) : le plus long PROCHE du centre bat le plus long global lointain', () => {
    // Trapèze façon secteur géant : bord est lointain et long (2° de lat),
    // bord oueste proche et plus court (1,4°) — une vue centrée sur le
    // bord oueste doit choisir le tronçon oueste.
    const ring = [P(49.0, 0.5), P(48.9, -0.5), P(47.5, -0.5), P(47.0, 0.5), P(49.0, 0.5)];
    // Sans centre : bord est (le plus long global).
    const glob = sivLabelEdge(ring);
    assert.ok(Math.abs(glob.mlng - 0.5) < 0.01 && Math.abs(glob.mlat - 48.0) < 0.01,
        `milieu attendu sur le bord est (48.0, 0.5), reçu (${glob.mlat}, ${glob.mlng})`);
    // Vue RECTANGLE centrée sur le bord oueste, couvrant ce bord seul
    // (rx étroit exclut les bords nord/sud, ry couvre la hauteur).
    const rx = mercDist(P(48.2, -0.5), P(48.2, -0.1)) * 1.2;
    const ry = mercDist(P(48.2, -0.5), P(48.9, -0.5)) * 1.2;
    const vu = sivLabelEdge(ring, P(48.2, -0.5), { rx, ry });
    assert.ok(Math.abs(vu.mlng + 0.5) < 1e-9 && Math.abs(vu.mlat - 48.2) < 1e-9,
        `milieu attendu sur le bord oueste (48.2, -0.5), reçu (${vu.mlat}, ${vu.mlng})`);
});

test('sivLabelEdge + centre/vue : vue LARGE ET BASSE — un tronçon DANS le cadre bat un plus long hors champ', () => {
    // Secteur haut (bords verticaux de 1,55° de lat, milieux AU-DESSUS
    // du cadre d'une carte basse) : seul le petit bord sud est DANS le
    // cadre — la règle rectangle doit le préférer aux verticales plus
    // longues mais hors champ.
    const ring = [P(49.4, -1.06), P(47.85, -1.06), P(47.85, -0.6), P(49.4, -0.6), P(49.4, -1.06)];
    // Sans centre : bord ouest vertical (le plus long global).
    const glob = sivLabelEdge(ring);
    assert.ok(Math.abs(glob.mlng + 1.06) < 0.01, `plus long global = bord ouest vertical, reçu lng ${glob.mlng}`);
    // Vue centrée (47.9, -0.83) : carte large et basse — rx généreux,
    // ry étroit : seul le bord sud DANS le cadre qualifie.
    const view = {
        rx: mercDist(P(47.9, -0.83), P(47.9, -0.13)) * 1.2,
        ry: mercDist(P(47.9, -0.83), P(48.08, -0.83)) * 1.2,
    };
    const e = sivLabelEdge(ring, P(47.9, -0.83), view);
    assert.ok(Math.abs(e.mlat - 47.85) < 0.01 && Math.abs(e.mlng + 0.83) < 0.01,
        `tronçon sud attendu (47.85, -0.83), reçu (${e.mlat}, ${e.mlng})`);
});

test('sivLabelEdge + centre/vue : zone entièrement cadrée → choix inchangé (le plus long)', () => {
    // La vue couvre toute la zone : la règle 05/10 doit rester celle
    // qui parle (aucune régression des placements déjà validés).
    const ring = [P(48, -2), P(48, 0), P(47, 0), P(47, -2), P(48, -2)];
    const view = { rx: mercDist(P(47.5, -1), P(47.5, 1.5)), ry: mercDist(P(47.5, -1), P(48.8, -1)) };
    const e = sivLabelEdge(ring, P(47.5, -1), view);
    assert.equal(e.mlat, 48);
    assert.equal(e.mlng, -1);
});

test('sivLabelEdge + centre/vue : zone entière hors vue → repli sur le plus long global', () => {
    const ring = [P(48, -2), P(48, 0), P(47, 0), P(47, -2), P(48, -2)];
    const view = { rx: 0.001, ry: 0.001 };   // vue minuscule ailleurs
    const e = sivLabelEdge(ring, P(43, 8), view);
    assert.equal(e.mlat, 48);
    assert.equal(e.mlng, -1, 'repli = plus long global');
});

test('Lisibilité (option 05/10 actée 07/10) : tronçon ≤45° d\u2019au moins 65 % du plus long → il gagne', () => {
    // Rectangle 1° de lat (vertical, ~0,026 rad Mercator) × 1° de lon
    // (horizontal, ~0,0175 rad) : ratio ~0,67 ≥ 0,65 → l'horizontal
    // (confortable à lire) détrône le vertical plus long.
    const ring = [P(48, -1), P(47, -1), P(47, 0), P(48, 0), P(48, -1)];
    const e = sivLabelEdge(ring);
    assert.ok(Math.abs(e.mlat - 47) < 0.01 && Math.abs(e.mlng + 0.5) < 0.01,
        `tronçon horizontal attendu (47, -0.5), reçu (${e.mlat}, ${e.mlng})`);
});

test('Lisibilité : alternative ≤45° trop courte (<65 %) → le plus long (vertical) reste', () => {
    // Même rectangle, mais bords horizontaux de 0,5° seulement : ratio
    // ~0,34 < 0,65 → le vertical garde la place.
    const ring = [P(48, -1), P(47, -1), P(47, -0.5), P(48, -0.5), P(48, -1)];
    const e = sivLabelEdge(ring);
    assert.ok(Math.abs(e.mlng + 1) < 0.01 && Math.abs(e.mlat - 47.5) < 0.01,
        `tronçon vertical attendu (47.5, -1), reçu (${e.mlat}, ${e.mlng})`);
});

test('Lisibilité : l\u2019alternative ≤45° doit être DANS LA MÊME réserve (vue) — un horizontal hors-cadre ne détrône pas un vertical visible', () => {
    const ring = [P(48, -1), P(47, -1), P(47, 0), P(48, 0), P(48, -1)];
    // Vue étroite posée sur le bord ouest vertical : seule la limite
    // verticale est dans le cadre ; les horizontaux (milieux à 0,5° à
    // l'est) n'y sont pas — le vertical DANS LA VUE reste choisi.
    const view = {
        rx: mercDist(P(47.5, -1), P(47.5, -0.8)),
        ry: mercDist(P(47.5, -1), P(48.5, -1)),
    };
    const e = sivLabelEdge(ring, P(47.5, -1), view);
    assert.ok(Math.abs(e.mlng + 1) < 0.01 && Math.abs(e.mlat - 47.5) < 0.01,
        `vertical dans la vue attendu (47.5, -1), reçu (${e.mlat}, ${e.mlng})`);
});

test('Règle 07/10 (v2, retour « RENNES invisibles ») : une limite qui TRAVERSE la vue sans y avoir son milieu ancre sur la partie VISIBLE', () => {
    // Longue limite verticale dont le milieu est au NORD du cadre, mais
    // qui traverse le bord supérieur : l'ancre doit être le milieu de la
    // PARTIE VISIBLE (dans le rectangle), pas le milieu du tronçon.
    const ring = [P(49.4, -1.0), P(48.0, -1.0), P(47.8, -0.4), P(49.4, -0.4), P(49.4, -1.0)];
    const view = {
        rx: mercDist(P(47.9, -0.7), P(47.9, -0.45)),
        ry: mercDist(P(47.9, -0.7), P(48.05, -0.7)),
    };
    const e = sivLabelEdge(ring, P(47.9, -0.7), view);
    assert.ok(e, 'arête');
    // L'ancre (milieu de partie visible) doit être DANS le rectangle.
    assert.ok(Math.abs(prjX(e.mlng) - prjX(-0.7)) <= view.rx + 1e-9
        && Math.abs(prjY(e.mlat) - prjY(47.9)) <= view.ry + 1e-9,
        `ancre (${e.mlat.toFixed(3)}, ${e.mlng.toFixed(3)}) hors du rectangle de vue`);
    // Et ce n'est PAS le milieu du tronçon choisi (48.7 pour le bord ouest).
    assert.ok(Math.abs(e.mlat - 48.7) > 0.05, 'ancre = milieu de partie visible, pas du tronçon entier');
});

test('_clipSegRect : intersection segment/rectangle (Liang-Barsky)', async () => {
    const { _clipSegRect } = await import('../js/airspaces.js');
    // traverse entièrement → clipping aux deux bords
    assert.deepEqual(_clipSegRect(-2, 0, 2, 0, -1, 1, -1, 1), { t0: 0.25, t1: 0.75 });
    // un bout dedans
    assert.deepEqual(_clipSegRect(0, 0, 4, 0, -1, 1, -1, 1), { t0: 0, t1: 0.25 });
    // entièrement dehors
    assert.equal(_clipSegRect(2, 0, 4, 0, -1, 1, -1, 1), null);
    // dégénéré : un point sur le bord → null (longueur nulle)
    assert.equal(_clipSegRect(1, 0, 3, 0, -1, 1, -1, 1), null);
});

test('sivLabelEdge : centre invalide ou vue nulle → règle 05/10 pure', () => {
    const ring = [P(48, -2), P(48, 0), P(47, 0), P(47, -2), P(48, -2)];
    for (const [c, v] of [[null, { rx: 0.05, ry: 0.05 }], [P(null, -1), { rx: 0.05, ry: 0.05 }], [P(47.5, -1), null], [P(47.5, -1), 0]]) {
        const e = sivLabelEdge(ring, c, v);
        assert.equal(e.mlat, 48);
        assert.equal(e.mlng, -1);
    }
});

test('AIRAC : SIV NANTES 2.1 vu de Nantes — l\u2019ancre reste dans la vue (retour pilote 07/10)', () => {
    const base = JSON.parse(readFileSync(new URL('../data/sia-airspaces.json', import.meta.url), 'utf8'));
    const z = (base.items || []).find((x) => /^SIV NANTES 2\.1$/i.test(x.n || ''));
    if (!z) return;   // sectorisation renommée par un lot futur : pas un défaut
    const ring = (z.g?.c?.[0] || []).map(([lon, lat]) => P(lat, lon));
    assert.ok(ring.length >= 3, 'géométrie exploitable');
    // Vue type z10, carte 774×420 px, centrée Nantes Atlantique :
    // ±0,64° lon × ±0,24° lat (marge incluse).
    const NANTES = P(47.15, -1.60);
    const view = {
        rx: 1.2 * mercDist(NANTES, P(47.15, -0.97)),
        ry: 1.2 * mercDist(NANTES, P(47.39, -1.60)),
    };
    const e = sivLabelEdge(ring, NANTES, view);
    assert.ok(e, 'arête');
    const d = mercDist(NANTES, P(e.mlat, e.mlng));
    assert.ok(d <= Math.hypot(view.rx, view.ry),
        `ancre à ${(d * 6378).toFixed(0)} km du centre — l'étiquette doit être dans/reprès la vue`);
    // S'il existe un tronçon DANS le cadre, c'est lui qui doit être choisi :
    // l'ancre est alors dans le rectangle lui-même.
    assert.ok(Math.abs(prjX(e.mlng) - prjX(NANTES.lng)) <= view.rx + 1e-12
        && Math.abs(prjY(e.mlat) - prjY(NANTES.lat)) <= view.ry + 1e-12,
        'ancre dans le rectangle de la vue quand un tronçon y est');
});

test('sivLabelScreen : tronçon vers l\u2019EST, centroïde au SUD → angle 0, intérieur +1 (sous le texte)', () => {
    const r = sivLabelScreen({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 40 });
    assert.ok(Math.abs(r.angle) < 0.01);
    assert.equal(r.side, 1);
});

test('sivLabelScreen : tronçon vers l\u2019OUEST (texte retourné) — le côté suit le retournement (cas RENNES SUD A / NANTES 1, 05/10)', () => {
    // a→b va vers l'ouest ; le texte sera retourné pour rester lisible ;
    // le centroïde est au sud : il doit rester « sous le texte » (+1).
    const r = sivLabelScreen({ x: 100, y: 0 }, { x: 0, y: 0 }, { x: 50, y: 40 });
    assert.ok(Math.abs(r.angle) < 0.01, `angle ${r.angle}`);
    assert.equal(r.side, 1);
});

test('sivLabelScreen : tronçon vers le NORD-EST, centroïde au sud-est', () => {
    // a(0,0) → b(80,-80) (nord-est, y écran négatif) : angle -45°.
    const r = sivLabelScreen({ x: 0, y: 0 }, { x: 80, y: -80 }, { x: 60, y: 10 });
    assert.ok(Math.abs(r.angle + 45) < 0.01, `angle ${r.angle}`);
    // centroïde à droite du sens de lecture → +1.
    assert.equal(r.side, 1);
});

test('sivLabelScreen : points manquants → repli neutre', () => {
    assert.deepEqual(sivLabelScreen(null, { x: 1, y: 1 }, { x: 0, y: 0 }), { angle: 0, side: 1 });
});

// ---- Étiquettes TMA (retour pilote 07/10 soir) --------------------------
test('_tmaLabelText : « [D] TMA NANTES 4 » + « FL055 - FL065 » (ALTITUDE LA PLUS BASSE EN PREMIER, unités compactes)', async () => {
    const { _tmaLabelText } = await import('../js/airspaces.js');
    const t = _tmaLabelText('D', 'TMA RENNES 2', '3500 ft AMSL', 'FL065');
    assert.equal(t.l1, '[D] TMA RENNES 2');
    assert.equal(t.l2, '3500 - FL065');
    // Exemple pilote 07/10 19:20 : NANTES 4, FL055 → FL065.
    const x = _tmaLabelText('D', 'TMA NANTES 4', 'FL055', 'FL065');
    assert.equal(x.l2, 'FL055 - FL065');
    // Sans classe publiée : pas de crochet.
    const u = _tmaLabelText(null, 'TMA NANTES 1', '1500 ft AMSL', '2500 ft AMSL');
    assert.equal(u.l1, 'TMA NANTES 1');
    assert.equal(u.l2, '1500 - 2500');
    const v = _tmaLabelText('D', 'TMA X', 'SFC', 'FL115');
    assert.equal(v.l2, 'SFC - FL115');
});

test('_netTurnDeg / _isArcPts : limite courbe vs droite (écriture en arc « si besoin »)', async () => {
    const { _netTurnDeg, _isArcPts } = await import('../js/airspaces.js');
    // Droite : 0°.
    assert.ok(Math.abs(_netTurnDeg([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }])) < 0.01);
    assert.equal(_isArcPts([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }]), false);
    // Arc de cercle ~45° de virage net : texte en arc.
    const arc = [];
    for (let i = -3; i <= 3; i++) {
        const a = i * 8 * Math.PI / 180;
        arc.push({ x: 100 + 100 * Math.sin(a), y: 100 - 100 * Math.cos(a) });
    }
    assert.ok(Math.abs(_netTurnDeg(arc) - 40) < 1, `virage attendu ~40°, reçu ${_netTurnDeg(arc).toFixed(1)}`);
    assert.equal(_isArcPts(arc), true);
    // Entrées invalides → 0 (droite).
    assert.equal(_netTurnDeg(null), 0);
    assert.equal(_netTurnDeg([{ x: 0, y: 0 }, { x: 1, y: 1 }]), 0);
});

// ---- CONTRÔLE AIRAC : la base courante doit étiqueter CHAQUE SIV -------// (nom « SIV … », fréquence VHF 118–137 MHz à 3 décimales, limites
// présentes). Un lot qui perd ces champs casse ce test AVANT de mentir
// sur la carte.
test('AIRAC : chaque SIV de la base porte nom, fréquence VHF et limites', () => {
    const base = JSON.parse(readFileSync(new URL('../data/sia-airspaces.json', import.meta.url), 'utf8'));
    assert.ok(base.airac, 'cycle AIRAC publié dans le fichier');
    const sivs = (base.items || []).filter((z) => z.ty === 33 || /^SIV\b/i.test(z.n || ''));
    assert.ok(sivs.length >= 100, `au moins 100 SIV en France (trouvé : ${sivs.length})`);
    const vhf = /^1[12][0-9]\.\d{3}$|^13[0-7]?\.\d{3}$/;
    // Outre-mer : la base SIA ne publie PAS de fréquence pour ces SIV
    // (Cayenne, Nouvelle-Calédonie) — l'étiquette s'affiche sans
    // fréquence, c'est le rendu attendu, pas un défaut de lot.
    const OUTRE_MER = /CALEDONIE|CAYENNE/i;
    const sansFreq = [];
    const sansLimites = [];
    for (const z of sivs) {
        const ok = (z.f || []).some((f) => f && vhf.test(String(f.value)));
        if (!ok && !OUTRE_MER.test(z.n || '')) sansFreq.push(z.n);
        if (!z.lo || !z.up) sansLimites.push(z.n);
    }
    assert.deepEqual(sansFreq, [], `SIV sans fréquence VHF exploitable (AIRAC ${base.airac})`);
    assert.deepEqual(sansLimites, [], `SIV sans limites verticales (AIRAC ${base.airac})`);
});
