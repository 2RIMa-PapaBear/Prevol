// Réservoirs par type d'avion : capacité, carburant inutilisable et emplacement sur la vue de dessus du manuel de vol.
// Module sans DOM (testable sous Node) ; l'affichage est dans wb-ui.js.

// Vue de dessus du WT9 : manuel de vol LSA AS-POH-03-000, fig. 1.5-1 (plan 3 vues), cotes effacées, nez en haut.
// PNG 600 × 433, traits opaques sur fond transparent : sert de masque, les traits prennent la couleur du thème.
const PLAN_WT9 = 'data:image/png;base64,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';

// Vues de dessus redessinées par Prévol à partir des cotes publiées (aucun dessin de manuel repris), nez en haut,
// traits noirs sur fond transparent : servent de masque comme le plan du WT9. Repère : mètres depuis la pointe du
// cône (y) et depuis l'axe (x) ; `s` = échelle en px/m, (x0, y0) = position du nez dans l'image.
function _silhouette({ w, h, s, x0, y0, fus, ailes, empennage, verriere, traits = [] }) {
    const X = (m) => +(x0 + m * s).toFixed(1);
    const Y = (m) => +(y0 + m * s).toFixed(1);
    const pts = (l) => l.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ');
    const sym = (l) => [...l, ...l.slice().reverse().map(([x, y]) => [-x, y])];
    const g = [];
    // Fuselage : profil de demi-largeur (distance au nez, demi-largeur), refermé par symétrie.
    g.push(`<polygon points="${pts(sym(fus.map(([d, hw]) => [hw, d])))}"/>`);
    for (const a of [ailes, empennage]) {
        for (const c of [1, -1]) g.push(`<polygon points="${pts(a.map(([x, y]) => [c * x, y]))}"/>`);
    }
    if (verriere) g.push(`<ellipse cx="${X(0)}" cy="${Y(verriere.d)}" rx="${(verriere.rx * s).toFixed(1)}" ry="${(verriere.ry * s).toFixed(1)}"/>`);
    for (const [xa, ya, xb, yb] of traits) {
        for (const c of (xa === 0 && xb === 0 ? [1] : [1, -1])) g.push(`<line x1="${X(c * xa)}" y1="${Y(ya)}" x2="${X(c * xb)}" y2="${Y(yb)}"/>`);
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`
        + `<g fill="none" stroke="#000" stroke-width="2" stroke-linejoin="round">${g.join('')}</g></svg>`;
    return { src: `data:image/svg+xml,${encodeURIComponent(svg)}`, w, h, X, Y };
}

// Robin DR400 (même cellule pour les 120, 140B, 160, 180) : longueur 7,10 m, envergure 8,72 m, corde 1,71 m, partie
// centrale rectangulaire de 2 × 2,025 m (MDV DR400-140B p. 1.02, MDV DR400-120 éd. 10 p. 1.02), dièdre des ailes
// extérieures. Référence du centrage : bord d'attaque de la partie rectangulaire, placé à 1,80 m du cône (estimation
// mesurée sur le plan 3 vues du manuel 140B). Formes du fuselage et de l'empennage : indicatives.
const DR400_REF = 1.80;
const PLAN_DR400 = _silhouette({
    w: 600, h: 470, s: 60, x0: 300, y0: 18,
    fus: [[0, 0], [0.12, 0.14], [0.45, 0.36], [1.0, 0.45], [1.6, 0.54], [2.4, 0.56], [3.4, 0.52], [4.3, 0.38],
        [5.4, 0.2], [6.5, 0.11], [7.1, 0.06]],
    ailes: [[0.56, 1.8], [4.36, 1.8], [4.36, 2.72], [3.6, 3.51], [0.56, 3.51]],
    empennage: [[0.12, 5.9], [1.6, 6.0], [1.6, 6.55], [0.12, 6.65]],
    verriere: { d: 2.55, rx: 0.46, ry: 0.95 },
    traits: [[2.025, 1.8, 2.025, 3.51], [0.5, 1.45, 0, 1.45], [0, 6.65, 0, 7.1]],
});
const _dr = (x, d) => [PLAN_DR400.X(x), PLAN_DR400.Y(DR400_REF + d)];
const _rect = (P, ref, x1, x2, d1, d2) => {
    const [ax, ay] = [P.X(x1), P.Y(ref + d1)], [bx, by] = [P.X(x2), P.Y(ref + d2)];
    return [ax, ay, +(bx - ax).toFixed(1), +(by - ay).toFixed(1)];
};
const _poly = (P, ref, x1, x2, d1, d2) => {
    const [x, y, w, h] = _rect(P, ref, x1, x2, d1, d2);
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
};
// Réservoir principal unique de 110 L sous la banquette arrière (bras 1,12 m), bouchon sur le flanc gauche du
// fuselage en arrière de l'aile (prévol, point 1). Postes aux bras du manuel : sièges AV 0,41 m, banquette 1,19 m,
// soute 1,90 m.
const _dr400 = ({ unusableL, rules, banquette }) => ({
    plan: { src: PLAN_DR400.src, w: PLAN_DR400.w, h: PLAN_DR400.h },
    // Jauge électrique « 0-1-2-3-4 » : 0 / 35 / 60 / 80 / 100 L (supplément SG025, p/n 76.26.12.020).
    gaugeMarksL: [0, 35, 60, 80, 100],
    rules,
    loads: [
        { station: 'Pilote', rects: [_rect(PLAN_DR400, DR400_REF, -0.47, -0.07, 0.16, 0.66)], label: true, refKg: 130 },
        { station: 'Passager', rects: [_rect(PLAN_DR400, DR400_REF, 0.07, 0.47, 0.16, 0.66)], label: true, refKg: 130 },
        { station: banquette, rects: [_rect(PLAN_DR400, DR400_REF, -0.42, 0.42, 0.98, 1.4)], label: true },
        { station: 'Bagages', rects: [_rect(PLAN_DR400, DR400_REF, -0.32, 0.32, 1.72, 2.08)], label: true },
    ],
    tanks: [{
        id: 'M', fr: 'principal', en: 'main', capacityL: 110, unusableL, labelX: 150, labelY: 262,
        cap: _dr(-0.5, 1.95),
        parts: [{ capacityL: 110, poly: _poly(PLAN_DR400, DR400_REF, -0.5, 0.5, 0.9, 1.34) }],
    }],
});

// Diamond DA20 : envergure 10,89 m (C1) / 10,84 m (A1), longueur 7,24 / 7,17 m, profondeur 2,664 m, 4,845 m du
// saumon au flanc du fuselage, voie 1,86 m (AFM DA20-C1 rév. 28 §1.5 et plan 3 vues). Référence du centrage : bord
// d'attaque de la nervure d'emplanture, à environ 1,80 m du cône (estimation mesurée sur le plan). Le réservoir
// unique et la soute sont au même bras (0,824 m), derrière les dossiers.
const DA20_REF = 1.80;
const PLAN_DA20 = _silhouette({
    w: 600, h: 400, s: 50, x0: 300, y0: 16,
    fus: [[0, 0], [0.1, 0.12], [0.5, 0.3], [1.1, 0.42], [1.5, 0.54], [2.0, 0.6], [2.6, 0.56], [3.2, 0.38],
        [4.0, 0.22], [5.0, 0.15], [6.6, 0.11], [7.24, 0.08]],
    ailes: [[0.6, 1.72], [5.445, 2.15], [5.15, 2.98], [0.6, 2.98]],
    empennage: [[0.1, 6.45], [1.332, 6.68], [1.332, 7.0], [0.1, 7.12]],
    verriere: { d: 1.95, rx: 0.5, ry: 0.78 },
    traits: [[0.42, 1.1, 0, 1.1], [0, 7.12, 0, 7.24]],
});
const _da = (x, d) => [PLAN_DA20.X(x), PLAN_DA20.Y(DA20_REF + d)];
const _da20 = ({ capacityL, unusableL, gaugeMarksL, rules, extension }) => ({
    plan: { src: PLAN_DA20.src, w: PLAN_DA20.w, h: PLAN_DA20.h },
    gaugeMarksL,
    gaugeLabel: { fr: 'Jauge manuelle', en: 'Dipstick' },
    rules,
    loads: [
        { station: 'Pilote', rects: [_rect(PLAN_DA20, DA20_REF, -0.47, -0.07, -0.12, 0.38)], label: true, refKg: 130 },
        { station: 'Passager', rects: [_rect(PLAN_DA20, DA20_REF, 0.07, 0.47, -0.12, 0.38)], label: true, refKg: 130 },
        { station: 'Bagages', rects: [_rect(PLAN_DA20, DA20_REF, -0.34, 0.34, 0.66, 0.98)], label: true },
        ...(extension ? [{ station: 'Extension soute', rects: [_rect(PLAN_DA20, DA20_REF, -0.17, 0.17, 1.4, 1.75)], label: true }] : []),
    ],
    tanks: [{
        id: 'M', fr: 'principal', en: 'main', capacityL, unusableL, labelX: 130, labelY: 192,
        cap: _da(-0.55, 0.95),
        parts: [{ capacityL, poly: _poly(PLAN_DA20, DA20_REF, -0.46, 0.46, 0.56, 1.08) }],
    }],
});

export const FUEL_TANKS = {
    'DR400-120': _dr400({
        unusableL: 10, banquette: 'Banquette AR',
        rules: [{
            fr: 'Réservoir unique, robinet ouvert/fermé. Avant le n° de série 2210 (manuel de 1975), les 10 derniers litres ne passent qu’en vol horizontal, pas en montée : Prévol compte 10 L inutilisables. Avion « Standard 92 » (n° 2210 et suivants) : 1 L inutilisable, à corriger dans la fenêtre Flotte d’après la plaque constructeur.',
            en: 'Single tank, ON/OFF valve. Before serial 2210 (1975 manual), the last 10 litres are usable in level flight only, not in a climb: Prévol counts 10 L unusable. “Standard 92” aircraft (serial 2210 and up): 1 L unusable, to correct in the Fleet window from the builder’s plate.',
        }],
    }),
    'DR400-140': _dr400({
        unusableL: 1, banquette: 'Sièges AR',
        rules: [{
            fr: 'Réservoir unique de 110 L dont 109 consommables, robinet ouvert/fermé. Le voyant « bas niveau essence » surveille ce réservoir ; le manuel ne publie pas son seuil (manuel de vol p. 1.09-1.11, 2.06).',
            en: 'Single 110 L tank, 109 L usable, ON/OFF valve. The “low fuel” light monitors this tank; the manual does not publish its threshold (flight manual p. 1.09-1.11, 2.06).',
        }],
    }),
    // DA20-A1-100 (manuel de vol français 2000, rév. 2) : 76 L dont 2 inutilisables, jauge manuelle en quarts du plein.
    DA20: _da20({
        capacityL: 76, unusableL: 2, gaugeMarksL: [0, 19, 38, 57, 76],
        rules: [{
            fr: 'Vol solo en place gauche uniquement (manuel de vol §2.12). Bagages 20 kg au plus, filet obligatoire. Pas de voyant de bas niveau : le voyant de pression carburant s’allume sous 0,1 bar. Bouchon sur le flanc gauche, derrière la verrière (§7.10).',
            en: 'Solo flight from the left seat only (flight manual §2.12). Baggage 20 kg max, net required. No low-fuel light: the fuel pressure light comes on below 0.1 bar. Filler on the left side, behind the canopy (§7.10).',
        }],
    }),
    // DA20-C1 rév. 28, circuit Type 2 : 93 L dont 91 utilisables ; jauge manuelle en quarts de l'utilisable (22,75 L).
    'DA20-C1': _da20({
        capacityL: 93, unusableL: 2, extension: true,
        gaugeMarksL: [2, 24.75, 47.5, 70.25, 93],
        rules: [{
            fr: 'Bagages : 20 kg au total pour la soute et son extension, filet obligatoire (AFM fig. 6.7). Robinet ouvert/fermé, pas de sélecteur. Pas de voyant de bas niveau d’origine (alarme à 5 US gal avec l’option VM1000). Bouchon sur le flanc gauche, derrière la verrière (§7.10).',
            en: 'Baggage: 20 kg in total for the compartment and its extension, net required (AFM fig. 6.7). ON/OFF valve, no selector. No standard low-fuel light (5 US gal alarm with the VM1000 option). Filler on the left side, behind the canopy (§7.10).',
        }],
    }),
    // POH AS-POH-01-000 R6 (28.04.2021) : §2.4 (2 × 63 L dont 3,5 L inutilisables par réservoir), §7.16 (par côté,
    // réservoir d'aile 26 L + réservoir de fuselage 37 L ; jauge Dynon lisible de 0 à 45 L ; voyant RES à 16 L ;
    // retour carburant dans le seul réservoir gauche : décollage à gauche jusqu'à la moitié consommée).
    // Emplacements indicatifs (le manuel ne donne pas de cotes) : caisson avant de la partie centrale et bord d'attaque
    // de l'aile ; bouchon au milieu du réservoir d'aile, à environ 30 cm du bord d'attaque et 1 m du fuselage (photo).
    'WT9-LSA': {
        plan: { src: PLAN_WT9, w: 600, h: 433 },
        gaugeMaxL: 45,
        lowLampL: 16,
        takeoffTank: 'L',
        // Jauges de chargement dessinées sur le plan, au nom des postes de la fiche avion. Échelle du dessin ≈ 66 px/m,
        // repère du POH (1,975 m devant la cloison pare-feu, tracée vers y 80). POH 2021 §7.9 : soute avant sous les
        // genoux, devant le longeron principal (bras 2,580 m) ; soute arrière entre les dossiers et la cloison, au
        // niveau des vitres arrière (bras 3,795 m = centre de gravité du chargement). Chaque soute est séparée en deux
        // par le tunnel central : deux cases remplies à la même proportion.
        loads: [
            { station: 'Bagages avant', rects: [[273, 114, 19, 20], [308, 114, 19, 20]] },
            { station: 'Pilote', rects: [[271, 145, 26, 36]], label: true },
            { station: 'Passager 1', rects: [[303, 145, 26, 36]], label: true },
            { station: 'Bagages arrière', rects: [[272, 201, 24, 27], [304, 201, 24, 27]] },
        ],
        tanks: [
            {
                id: 'L', fr: 'gauche', en: 'left', capacityL: 63, unusableL: 3.5, labelX: 180, cap: [195, 130],
                parts: [
                    { capacityL: 37, poly: [[224, 110], [259, 110], [259, 140], [224, 140]] },
                    { capacityL: 26, poly: [[170, 111.3], [220, 110], [220, 140], [170, 140]] },
                ],
            },
            {
                id: 'R', fr: 'droit', en: 'right', capacityL: 63, unusableL: 3.5, labelX: 420, cap: [406, 130],
                parts: [
                    { capacityL: 37, poly: [[342, 110], [377, 110], [377, 140], [342, 140]] },
                    { capacityL: 26, poly: [[381, 110], [431, 111.3], [431, 140], [381, 140]] },
                ],
            },
        ],
    },
};

const _r1 = (v) => Math.round(v * 10) / 10;

// Réservoirs de l'avion, seulement si leur capacité totale est celle du poste carburant de sa fiche :
// une fiche dont le pilote a changé la capacité garde la saisie unique.
export function fuelTanksOf(ac, stationCapacityL) {
    const def = FUEL_TANKS[ac?.type];
    if (!def) return null;
    const total = def.tanks.reduce((s, t) => s + t.capacityL, 0);
    return Math.abs(total - Number(stationCapacityL)) < 0.05 ? def : null;
}

// Quantité par réservoir : celle enregistrée si sa somme est le carburant embarqué, sinon le total réparti
// à parts égales (carburant pré-rempli du plan de vol), chaque réservoir plafonné à sa capacité.
export function splitFuel(def, totalL, savedTanksL) {
    const out = {};
    const saved = (savedTanksL && typeof savedTanksL === 'object') ? savedTanksL : null;
    const savedSum = saved ? def.tanks.reduce((s, t) => s + (Number(saved[t.id]) || 0), 0) : NaN;
    if (saved && Math.abs(savedSum - (Number(totalL) || 0)) < 0.05) {
        for (const t of def.tanks) out[t.id] = Math.min(t.capacityL, Math.max(0, Number(saved[t.id]) || 0));
        return out;
    }
    let reste = Math.max(0, Number(totalL) || 0);
    def.tanks.forEach((t, i) => {
        const part = Math.min(t.capacityL, _r1(reste / (def.tanks.length - i)));
        out[t.id] = part;
        reste -= part;
    });
    return out;
}

// Remplissage de chaque partie d'un réservoir, dans l'ordre (fuselage d'abord : l'aile se vide dans le fuselage).
export function partFills(tank, qL) {
    let reste = Math.max(0, Number(qL) || 0);
    return tank.parts.map(p => {
        const l = Math.min(p.capacityL, reste);
        reste -= l;
        return p.capacityL > 0 ? l / p.capacityL : 0;
    });
}
