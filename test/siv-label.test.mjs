// Tests des étiquettes SIV sur la limite (retour pilote 05/10) :
// choix du tronçon (sivLabelEdge), angle/côté en ESPACE ÉCRAN
// (sivLabelScreen, points projetés — fiable par construction) et
// CONTRÔLE AIRAC — chaque lot doit fournir nom + fréquence VHF + limites
// pour chaque SIV, sinon l'étiquette ment au pilote.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sivLabelEdge, sivLabelScreen } from '../js/airspaces.js';

const P = (lat, lng) => ({ lat, lng });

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

// ---- CONTRÔLE AIRAC : la base courante doit étiqueter CHAQUE SIV -------
// (nom « SIV … », fréquence VHF 118–137 MHz à 3 décimales, limites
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
