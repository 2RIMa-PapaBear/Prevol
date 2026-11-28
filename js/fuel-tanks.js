// Réservoirs par type d'avion : capacité, carburant inutilisable et emplacement sur la vue de dessus du manuel de vol.
// Module sans DOM (testable sous Node) ; l'affichage est dans wb-ui.js.

// Vue de dessus du WT9 : manuel de vol LSA AS-POH-03-000, fig. 1.5-1 (plan 3 vues), cotes effacées, nez en haut.
// PNG 600 × 433, traits opaques sur fond transparent : sert de masque, les traits prennent la couleur du thème.
const PLAN_WT9 = 'data:image/png;base64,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';

export const FUEL_TANKS = {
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
