import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const { evaluateVmc, getFlightCategory, I18N } = await import('../js/core.js');

describe('P3-A · règles et libellés météo (audit 07/11)', () => {
    test('SERA.5001 [R73] : audit 07/11, R-14 : hors espace contrôlé, 5 km au-dessus de 3 000 ft AMSL', () => {
        const a3km = (altFt, groundFt) => evaluateVmc({ controlled: false, visiM: 3000, ceilingFt: 99999, altFt, groundFt }).vmc;
        assert.deepEqual([a3km(3000), a3km(3001)], ['VMC', 'IMC']);
        assert.deepEqual([a3km(3500, 2500), a3km(3501, 2500)], ['VMC', 'IMC'], '1 000 ft au-dessus du sol');
        assert.equal(evaluateVmc({ controlled: false, visiM: 3000, ceilingFt: 99999, altFt: 2500 }).vmc, 'VMC');
        assert.equal(evaluateVmc({ controlled: false, visiM: 3000, ceilingFt: 99999, altFt: 3500 }).vmc, 'IMC');
        assert.equal(evaluateVmc({ controlled: false, visiM: 5000, ceilingFt: 99999, altFt: 3500 }).vmc, 'VMC');
    });
    test('SERA.5001 : audit 07/11, R-14 : ou 1 000 ft au-dessus du sol si c’est plus haut', () => {
        assert.equal(evaluateVmc({ controlled: false, visiM: 3000, ceilingFt: 99999, altFt: 3500, groundFt: 2800 }).vmc, 'VMC');
        assert.equal(evaluateVmc({ controlled: false, visiM: 3000, ceilingFt: 99999, altFt: 4000, groundFt: 2800 }).vmc, 'IMC');
    });
    test('SERA.5005 f) : audit 07/11, R-18 : 2000 BR OVC003 en classe G → tuile IMC', () => {
        assert.equal(getFlightCategory(2000, 3, { controlled: false }).cat, 'IMC');
    });
    test('Audit 07/11, R-17 : « Cumulus bourgeonnants (TCU) »', () => {
        assert.equal(I18N.fr.alertToweringCu, 'Cumulus bourgeonnants (TCU)');
    });
    test('Audit 07/11, R-20 : NCD → « Aucun nuage détecté (AUTO) », pas « Plafond illimité »', () => {
        assert.equal(I18N.fr.lblCeilingNcd, 'Aucun nuage détecté (AUTO)');
        assert.ok(I18N.en.lblCeilingNcd);
    });
});

describe('P3-B · calculs (audit 07/11)', () => {
    test('Audit 07/11, C-09 : la capacité du réservoir est en litres (capacityL), les anciennes fiches sont reprises', async () => {
        const { fuelCapacityOf } = await import('../js/aircraft-fleet.js');
        assert.equal(fuelCapacityOf({ wb: { stations: [{ name: 'Carburant', fuel: true, capacityL: 126 }] } }), 126);
        assert.equal(fuelCapacityOf({ wb: { stations: [{ name: 'Carburant', fuel: true, maxKg: 119 }] } }), 119, 'fiche enregistrée avant le renommage');
    });
});

describe('P3-B · calculs, suite (audit 07/11)', () => {
    test('Audit 07/11, C-13 : surconsommation de montée seulement si la fiche a vario et conso de montée', async () => {
        const { climbExtraFuelL } = await import('../js/flight-planner.js');
        assert.equal(climbExtraFuelL({ cruiseAltFt: 3500, depElevFt: 500, climbFpm: 600, climbBurnLph: 30, fuelBurnLph: 18 }), 1);
        assert.equal(climbExtraFuelL({ cruiseAltFt: 3500, depElevFt: 500, fuelBurnLph: 18 }), 0);
    });
    test('Audit 07/11, C-12 [R76] : carburant au litre supérieur (0,1 L), temps à la minute supérieure', async () => {
        const { ceil1, ceilMin, computeFuel } = await import('../js/flight-planner.js');
        assert.equal(ceil1(11.51), 11.6);
        assert.equal(ceil1(11.5), 11.5);
        assert.equal(ceilMin(18.01), 19);
        const f = computeFuel(30, 25, 30, 15);
        assert.equal(f.totalL, ceil1((30 + 30 + 15) / 60 * 25));
        const { ftToMNeed, ftToMAvail } = await import('../js/takeoff-performance.js');
        assert.deepEqual([ftToMNeed(100), ftToMAvail(100)], [31, 30], '100 ft = 30,48 m');
    });
    test('Audit 07/11, C-12 : distances nécessaires au plafond, disponibles au plancher', async () => {
        const { ftToMNeed, ftToMAvail } = await import('../js/takeoff-performance.js');
        assert.equal(ftToMNeed(1000), 305);
        assert.equal(ftToMAvail(1000), 304);
    });
    test('Audit 07/11, C-10 : déclinaison du tronçon = moyenne départ / arrivée', async () => {
        const { legDeclination } = await import('../js/flight-planner.js');
        assert.equal(legDeclination(-1, -3), -2);
        assert.equal(legDeclination(null, 2), 2);
    });
});

describe('P3-C · libellés interface et PDF (audit 07/11, E-12, A-17, A-19)', () => {
    test('Audit 07/11, E-12 : « Décollage : marge faible » au lieu de « Décollage ! »', async () => {
        const { perfLevelText } = await import('../js/flight-file.js');
        assert.equal(perfLevelText('caution', true), '\u00a0: marge faible');
        assert.equal(perfLevelText('danger', true), '\u00a0: insuffisant');
        assert.equal(perfLevelText('ok', true), ' ✓');
    });
    test('Audit 07/11, E-12 : titre aller-retour « LFRV → LFOO → LFRV »', async () => {
        const { routeTitleCodes } = await import('../js/flight-planner.js');
        const plan = { waypoints: [{ icao: 'LFRV' }, { icao: 'LFOO' }, { icao: 'LFRV' }], legPoses: [true, true] };
        assert.equal(routeTitleCodes(plan).join(' → '), 'LFRV → LFOO → LFRV');
        const survol = { waypoints: [{ icao: 'LFRV' }, { icao: 'VOR1' }, { icao: 'LFOO' }], legPoses: [false, true] };
        assert.equal(routeTitleCodes(survol).join(' → '), 'LFRV → LFOO');
    });
    test('Audit 07/11, E-12 : bouton Alertes, nom accessible aligné sur le libellé visible', () => {
        assert.match(I18N.fr.watchdogAria, /^Alertes/);
    });
    test('Audit 07/11, A-19 : espace insécable avant « : » et titre « TEMSI SFC–FL150 »', async () => {
        const { espacesFr } = await import('../js/navlog-pdf.js');
        const { titreSigwx } = await import('../js/sigwx-dossier.js');
        assert.equal(espacesFr('Horomètre Départ :'), 'Horomètre Départ\u00a0:');
        assert.equal(titreSigwx('TEMSI SFC -FL 150'), 'TEMSI SFC\u2013FL150');
        assert.equal(titreSigwx('WINTEM FL 020 - 100'), 'WINTEM FL020\u2013100');
    });
});

describe('P3-D · accessibilité et cibles (audit 07/11)', () => {
    test('Audit 07/11, E-15 : état des onglets donné en texte, pas seulement en couleur', () => {
        assert.equal(I18N.fr.tabState_warn, 'à faire');
        assert.equal(I18N.fr.tabState_ok, 'fait');
        assert.equal(I18N.fr.tabState_bad, 'alerte');
        assert.ok(I18N.en.tabState_bad);
    });
    test('Audit 07/11, E-13 et E-16 : barre d\u2019onglets jusqu\u2019à 1100 px, gestes de carte', async () => {
        const fs = await import('node:fs');
        const css = fs.readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
        assert.match(css, /@media \(max-width: 1100px\) \{\s*\.mobile-tabs \{/);
        const js = fs.readFileSync(new URL('../js/map-gestures.js', import.meta.url), 'utf8');
        assert.match(js, /map\.scrollWheelZoom\.disable\(\)/);
        assert.match(js, /map\.dragging\.disable\(\)/);
    });
});

describe('P3-E · design (audit 07/11)', () => {
    test('Audit 07/11, A-15 : zones R, P et D d\u2019une seule couleur', async () => {
        const fs = await import('node:fs');
        const src = fs.readFileSync(new URL('../js/espaces-decodage.js', import.meta.url), 'utf8');
        assert.match(src, /export const RDP_COLOR = '#DC2626';/);
        const bloc = src.slice(src.indexOf("'RESTRICTED': {"), src.indexOf("'PROHIBITED': {") + 80);
        assert.ok(!/#EF4444/.test(bloc), 'plus de #EF4444 sur R et D');
    });
    test('Audit 07/11, A-14 : icônes Lucide sur la grille 14 / 16 / 20 px', async () => {
        const fs = await import('node:fs');
        const tailles = new Set();
        for (const f of fs.readdirSync(new URL('../js/', import.meta.url))) {
            if (!f.endsWith('.js')) continue;
            const s = fs.readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
            for (const m of s.matchAll(/<i data-lucide="[^"]*"[^>]*style="[^"]*width: ?(\d+)px; ?height: ?\1px/g)) tailles.add(+m[1]);
        }
        tailles.delete(29);
        assert.deepEqual([...tailles].sort((a, b) => a - b), [14, 16, 20]);
    });
    test('Audit 07/11, A-18 : VAC en paysage si l\u2019image est plus large que haute', async () => {
        const { vacPaysage } = await import('../js/navlog-pdf.js');
        assert.equal(vacPaysage({ w: 1400, h: 1000 }), true);
        assert.equal(vacPaysage({ w: 1000, h: 1400 }), false);
    });
});

describe('P3-F · divers (audit 07/11)', () => {
    test('Audit 07/11, E-17 : terrains français d\u2019abord, étrangers seulement sans correspondance', async () => {
        const { trierDestinations } = await import('../js/flight-planner.js');
        const m = [
            { icao: 'K0M2', name: 'Reelfoot Lake', country: 'United States' },
            { icao: 'LFOO', name: 'Les Sables', country: 'France' },
        ];
        assert.deepEqual(trierDestinations(m, 'L').map(a => a.icao), ['LFOO']);
        assert.deepEqual(trierDestinations([m[0]], 'K0').map(a => a.icao), ['K0M2']);
    });
    test('Audit 07/11, E-18 : « Ma flotte » propose les fiches intégrées', async () => {
        const fs = await import('node:fs');
        const src = fs.readFileSync(new URL('../js/fleet-ui.js', import.meta.url), 'utf8');
        assert.match(src, /id="fleet-from-db"/);
        assert.ok(!/placeholder="830"/.test(src), 'placeholders « ex. 830 »');
    });
});

describe('Carte de vol du dossier : cap, distance, temps et altitude de chaque branche', () => {
    test('libellé de branche « 147° · 85 NM · 57 min · 2 500 ft »', async () => {
        const { legMapLabel } = await import('../js/flight-planner.js');
        assert.equal(legMapLabel({ cmDeg: 147, distNm: 85.3, tavMin: 57, zRetFt: 2500 }), '147° · 85 NM · 57 min · 2 500 ft');
        assert.equal(legMapLabel({ cmDeg: 5, distNm: null, tavMin: null, zRetFt: null }), '005°');
        assert.equal(legMapLabel(null), '');
    });
    test('le libellé est dessiné sur la carte du PDF', async () => {
        globalThis.self = globalThis;
        const hadWindow = 'window' in globalThis;
        if (!hadWindow) globalThis.window = globalThis;
        const jspdfMod = await import('../vendor/jspdf.umd.min.js');
        const jsPDF = jspdfMod.default?.jsPDF || globalThis.jspdf?.jsPDF;
        const { computeMapBounds, drawFlightMapPage, mapArea } = await import('../js/flight-map-pdf.js');
        const route = [
            { lat: 47.7192, lon: -2.7233, code: 'LFRV', role: 'dep' },
            { lat: 46.9360, lon: -1.7890, code: 'LFOO', role: 'dest', legInfo: '147° · 85 NM · 57 min · 2 500 ft' },
        ];
        const doc = new jsPDF({ unit: 'pt', format: 'a5' });
        const textes = [];
        const t = doc.text.bind(doc);
        doc.text = (s, ...r) => { textes.push(String(s)); return t(s, ...r); };
        drawFlightMapPage(doc, { isFr: true, bounds: computeMapBounds(route, [], { aspect: mapArea().w / mapArea().h }), route, alternates: [], zones: [], legend: [], navaids: [] });
        assert.ok(textes.includes('147° · 85 NM · 57 min · 2 500 ft'));
    });
});

describe('Renommage d\u2019un waypoint créé sur la carte', () => {
    test('le nouveau code remplace l\u2019ancien dans la route, les escales et le dégagement', async () => {
        const { renommerCodeRoute } = await import('../js/leg-altitudes.js');
        const etat = { route: ['LFRV', 'POINTE', 'LFOO'], routePoses: ['POINTE'], routeTouches: [], diversionIcao: null };
        renommerCodeRoute(etat, 'POINTE', 'CHATEAU');
        assert.deepEqual(etat.route, ['LFRV', 'CHATEAU', 'LFOO']);
        assert.deepEqual(etat.routePoses, ['CHATEAU']);
    });
    test('les altitudes par branche suivent le nouveau code', async () => {
        const mem = new Map();
        globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
        const { renommerCodeAltitudes, setLegAltitude, legAltitudesFor } = await import('../js/leg-altitudes.js');
        setLegAltitude(['LFRV', 'POINTE', 'LFOO'], 1, 3500);
        renommerCodeAltitudes('POINTE', 'CHATEAU');
        assert.equal(legAltitudesFor(['LFRV', 'CHATEAU', 'LFOO'])?.alts[1], 3500);
    });
});
