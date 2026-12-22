import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const core = await import('../js/core.js');
const { computeMultiLegFlightPlan, navLogLegs, RESERVES } = await import('../js/flight-planner.js');
const { donneesLogNav, dureeLog, frequenceLog, profilLogNav } = await import('../js/navlog-donnees.js');
const { messagesNuit } = await import('../js/marge-nuit.js');

let jsPDF, drawNavLogPdf;
async function chargerPdf() {
    const winAvant = globalThis.window, selfAvant = globalThis.self;
    globalThis.self = globalThis;
    globalThis.window = globalThis;
    try {
        const jspdfMod = await import('../vendor/jspdf.umd.min.js');
        jsPDF = jspdfMod.default?.jsPDF || globalThis.jspdf?.jsPDF;
        ({ drawNavLogPdf } = await import('../js/navlog-pdf.js'));
    } finally { globalThis.window = winAvant; globalThis.self = selfAvant; }
}

const POINTS = { ZZNA: { lat: 47.0, lon: 1.0 }, ZZNB: { lat: 47.31, lon: 1.13 }, ZZNC: { lat: 47.62, lon: 1.27 }, ZZND: { lat: 47.8, lon: 1.6 } };
const NOMS = { ZZNA: 'Départ fictif', ZZNC: 'Arrivée fictive' };
const FREQS = { ZZNB: { freq: 119.25, type: 'AFIS' }, ZZNC: { freq: 118.5, type: 'TWR' } };

let plan;
let fetchAvant, warnAvant, geomagAvant;
before(async () => {
    for (const [c, p] of Object.entries(POINTS)) core.memoSet(c, p);
    fetchAvant = globalThis.fetch; warnAvant = console.warn; geomagAvant = globalThis.window;
    console.warn = () => {};
    globalThis.fetch = async () => { throw new Error('hors ligne'); };
    globalThis.window = { geomag: { field: () => ({ declination: 1.2 }) } };
    plan = await computeMultiLegFlightPlan(['ZZNA', 'ZZNB', 'ZZNC'], { cruiseAltFt: 3000, tasKt: 100, fuelBurnLph: 30, diversionIcao: 'ZZND' });
});
after(() => { globalThis.fetch = fetchAvant; console.warn = warnAvant; globalThis.window = geomagAvant; });

const options = (sup = {}) => ({
    tasKt: 100, alt: 3000, burn: 30, isNight: false, isFr: true, local: false,
    nomPoint: (c) => (c === 'ZZNB' ? 'Château d\'eau' : c),
    nomTerrain: (c) => NOMS[c] ?? null,
    frequence: (c) => FREQS[c] ?? null,
    avion: { registration: 'F-GXXX', name: 'DR400' },
    depart: { departJour: '13/12', departHeure: '09h30Z' },
    ...sup,
});

describe('Log de nav PDF : données tirées du plan de vol (donneesLogNav)', () => {
    test('Plan calculé hors ligne : deux branches et un dégagement', () => {
        assert.ok(plan, 'plan calculé');
        assert.equal(plan.legs.length, 2);
        assert.equal(plan.fuel?.diversion?.icao, 'ZZND');
    });

    test('Une ligne par branche, puis la ligne de dégagement, dans l\'ordre de la route', () => {
        const { rows } = donneesLogNav(plan, options());
        assert.deepEqual(rows.map(r => `${r.from}>${r.to}${r.diversion ? ' (dég.)' : ''}`),
            ['ZZNA>Château d\'eau', 'Château d\'eau>ZZNC', 'ZZNC>ZZND (dég.)']);
    });

    test('Distances, temps et caps de chaque ligne repris du calcul de l\'écran (navLogLegs)', () => {
        const { rows } = donneesLogNav(plan, options());
        const ecran = navLogLegs(plan, { tasKt: 100 });
        assert.equal(rows.length, ecran.length);
        rows.forEach((r, i) => {
            const e = ecran[i];
            assert.equal(r.dist, Math.round(e.distNm), `distance ligne ${i}`);
            assert.equal(r.distRemain, Math.round(e.distRemainNm), `distance restante ligne ${i}`);
            assert.equal(r.tav, e.tavMin ?? '', `temps ligne ${i}`);
            assert.equal(r.tsv, e.tsvMin ?? '', `temps sans vent ligne ${i}`);
            assert.equal(r.zSecu, e.zSecuFt ?? '', `Z sécu ligne ${i}`);
            assert.match(r.rm, /^\d{3}$/, 'route magnétique sur trois chiffres');
            assert.match(r.cm, /^\d{3}$/, 'cap magnétique sur trois chiffres');
            assert.equal(Number(r.cm), Math.round(e.cmDeg) % 360);
        });
    });

    test('Vent de travers : la route (RM) et le cap (CM) restent chacun dans leur colonne', () => {
        const venteux = { ...plan, legs: plan.legs.map(l => ({ ...l, magHeading: (l.magHeading + 9) % 360 })) };
        const { rows } = donneesLogNav(venteux, options());
        const ecran = navLogLegs(venteux, { tasKt: 100 });
        rows.filter(r => !r.diversion).forEach((r, i) => {
            assert.equal(Number(r.rm), Math.round(ecran[i].rmDeg) % 360, `RM ligne ${i}`);
            assert.equal(Number(r.cm), Math.round(ecran[i].cmDeg) % 360, `CM ligne ${i}`);
            assert.notEqual(r.rm, r.cm);
        });
    });

    test('Temps de vol total : en minutes sous une heure, en heures au-delà', () => {
        assert.equal(donneesLogNav({ ...plan, totalTimeMin: 42 }, options()).timeLabel, '42 min');
        assert.equal(donneesLogNav({ ...plan, totalTimeMin: 75 }, options()).timeLabel, '1h15');
        assert.equal(donneesLogNav({ ...plan, totalTimeMin: 120 }, options()).timeLabel, '2h00');
    });

    test('Distance restante : décroissante sur la route, la dernière branche finit à sa propre longueur', () => {
        const { rows } = donneesLogNav(plan, options());
        const route = rows.filter(r => !r.diversion);
        assert.ok(route[0].distRemain > route[1].distRemain);
        assert.equal(route.at(-1).distRemain, route.at(-1).dist);
    });

    test('En-tête : distance et temps de vol totaux du plan', () => {
        const { calc, timeLabel, totalMin } = donneesLogNav(plan, options());
        assert.equal(totalMin, plan.totalTimeMin);
        assert.equal(calc.distanceNm, Math.round(plan.totalDistanceNm));
        const h = Math.floor(plan.totalTimeMin / 60), m = Math.round(plan.totalTimeMin % 60);
        assert.equal(timeLabel, h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`);
        assert.equal(calc.timeLabel, timeLabel);
    });

    test('Titre, noms des terrains, points tournants, avion et heure de départ', () => {
        const { calc } = donneesLogNav(plan, options());
        assert.equal(calc.routeTitle, 'ZZNA - ZZNC', 'un point tournant ne figure pas dans le titre');
        const avecEscale = { ...plan, legPoses: [true] };
        assert.equal(donneesLogNav(avecEscale, options()).calc.routeTitle, 'ZZNA - Château d\'eau - ZZNC', 'une escale posée y figure');
        assert.equal(calc.fromName, 'Départ fictif');
        assert.equal(calc.toName, 'Arrivée fictive');
        assert.equal(calc.waypoints, 'Château d\'eau');
        assert.equal(calc.aircraftName, 'F-GXXX');
        assert.equal(calc.departJour, '13/12');
        assert.equal(calc.departHeure, '09h30Z');
        assert.equal(calc.cruiseAltFt, 3000);
        assert.equal(calc.fuelBurnLph, 30);
    });

    test('Terrain sans nom connu : son code, jamais une case vide', () => {
        const { calc } = donneesLogNav(plan, options({ nomTerrain: () => null }));
        assert.equal(calc.fromName, 'ZZNA');
        assert.equal(calc.toName, 'ZZNC');
    });

    test('NCO.OP.125 : carburant du plan repris tel quel, réserve de jour ou de nuit par défaut', () => {
        const { calc } = donneesLogNav(plan, options());
        assert.equal(calc.fuel.tripL, plan.fuel.tripFuelL);
        assert.equal(calc.fuel.reserveL, plan.fuel.reserveL);
        assert.equal(calc.fuel.totalL, plan.fuel.totalL);
        assert.equal(calc.fuel.diversionL, plan.fuel.diversionL || 0);
        assert.equal(calc.fuel.divIcao, 'ZZND');
        assert.equal(calc.fuel.divObstaclesInconnus, false);
        const inconnus = { ...plan, fuel: { ...plan.fuel, diversion: { ...plan.fuel.diversion, obstaclesInconnus: true } } };
        for (const [terrainMaxFt, attendu] of [[900, false], [null, true]]) {
            const p = { ...plan, fuel: { ...plan.fuel, diversion: { ...plan.fuel.diversion, terrainMaxFt } } };
            assert.equal(donneesLogNav(p, options()).calc.fuel.divReliefInconnu, attendu);
        }
        assert.equal(donneesLogNav(inconnus, options()).calc.fuel.divObstaclesInconnus, true);
        assert.equal(calc.fuel.legsL, navLogLegs(plan).totalFuelL ?? plan.fuel.tripFuelL);
        const sansReserve = { ...plan, fuel: { ...plan.fuel, reserveMin: undefined } };
        assert.equal(donneesLogNav(sansReserve, options()).calc.fuel.reserveMin, RESERVES.DAY_MIN);
        assert.equal(donneesLogNav(sansReserve, options({ isNight: true })).calc.fuel.reserveMin, RESERVES.NIGHT_MIN);
    });

    test('Fréquence du terrain d\'arrivée de chaque branche, au format 118.500', () => {
        const { calc } = donneesLogNav(plan, options());
        assert.deepEqual(calc.legs.map(l => l.freq), ['119.250 AFIS', '118.500 TWR', '']);
        assert.equal(frequenceLog({ freq: 123.5 }), '123.500');
        assert.equal(frequenceLog(null), '');
    });

    test('Durée de chaque branche : minutes, puis heures au-delà de 60 min, tiret si inconnue', () => {
        assert.equal(dureeLog(42), '42 min');
        assert.equal(dureeLog(75), '1h15');
        assert.equal(dureeLog(120), '2h00');
        assert.equal(dureeLog(null), '—');
        assert.equal(dureeLog(0), '—');
        const { calc, navLegs } = donneesLogNav(plan, options());
        assert.deepEqual(calc.legs.map(l => l.eteLabel), navLegs.map(r => dureeLog(r.tavMin)));
    });

    test('Vol local : aucune ligne de navigation', () => {
        assert.deepEqual(donneesLogNav(plan, options({ local: true })).rows, []);
    });

    test('Plan d\'une seule branche : mêmes champs, lus sur le plan lui-même', () => {
        const simple = { ...plan.legs[0], fuel: plan.fuel, wind: null };
        delete simple.legs;
        const { rows, calc, isMulti } = donneesLogNav(simple, options());
        assert.equal(isMulti, false);
        assert.equal(rows.filter(r => !r.diversion).length, 1);
        assert.equal(calc.distanceNm, Math.round(simple.distanceNm));
        assert.equal(calc.waypoints, '');
    });

    test('Interface en anglais : calc marqué en anglais', () => {
        assert.equal(donneesLogNav(plan, options({ isFr: false })).calc.isFr, false);
    });

    const NUIT = { points: [], illisible: false, etranger: true, consignes: [{ sens: 'montee-tournant', icao: 'ZZNB', altFt: 4500 }, { sens: 'descente', icao: 'ZZNC', altFt: 7200 }] };
    const ROUGE = { minClearanceFt: 429, exigeFt: 2000, montagne: true, rayonKm: 8, level: 'danger', belowTerrain: false };
    test('FRA.5005 c) 5) : messages de nuit repris tels quels, noms des points compris ; rien de jour', () => {
        const nuit = { ...plan, isNight: true, clearance: ROUGE, nuit: NUIT };
        for (const [isFr, langue] of [[true, 'fr'], [false, 'en']]) {
            const o = options({ isNight: true, isFr });
            const { calc } = donneesLogNav(nuit, o);
            assert.deepEqual(calc.nuit, messagesNuit(nuit, core.I18N[langue], isFr, o.nomPoint));
            assert.deepEqual(calc.nuit.map(m => m.niveau), ['danger', 'caution', 'info', 'info']);
            assert.match(calc.nuit[2].texte, /Château d'eau/);
            assert.equal(calc.clearance.rayonKm, 8);
        }
        assert.deepEqual(donneesLogNav(plan, options()).calc.nuit, []);
        assert.deepEqual(donneesLogNav({ ...plan, clearance: { minClearanceFt: 300, level: 'danger' } }, options()).calc.nuit, []);
    });

    async function imprimer(p, o) {
        await chargerPdf();
        const textes = [], fonds = [];
        const Enregistreur = function (opt) {
            const doc = new jsPDF(opt);
            const t = doc.text.bind(doc), f = doc.setFillColor.bind(doc);
            doc.text = (s, ...r) => { textes.push({ s: Array.isArray(s) ? s.join(' ') : String(s), p: doc.getCurrentPageInfo().pageNumber }); return t(s, ...r); };
            doc.setFillColor = (...c) => { fonds.push(c.join(' ')); return f(...c); };
            return doc;
        };
        const donnees = donneesLogNav(p, o);
        const { rows, calc, totalNm, timeLabel } = donnees;
        drawNavLogPdf(Enregistreur, {
            isFr: true, aircraftType: 'DR400', aircraftReg: 'F-GXXX', qnh: 1013, windDir: 270, windKt: 10, runway: '27',
            distanceNm: totalNm, timeLabel, metarRaw: '', rows, calc,
            perf: { isFr: true, fromIcao: 'ZZNA', toIcao: 'ZZNC', runway: '27', takeoff: null, profile: null, alternates: null, landing: null, stopLandings: [] },
            centro: null, pdv: null,
        });
        const bandeaux = (fond) => fonds.filter(c => c === fond).length;
        return {
            ...donnees, textes, tout: textes.map(t => t.s).join(' ').replace(/\u00a0/g, ' '),
            rouges: bandeaux('254 226 226'), ambres: bandeaux('254 243 199'),
        };
    }

    test('FRA.5005 c) 5) : PDF de nuit, un bandeau rouge, un orange et un seul pour toutes les altitudes à garder', async () => {
        const { tout, rouges, ambres } = await imprimer({ ...plan, isNight: true, clearance: ROUGE, nuit: NUIT }, options({ isNight: true }));
        assert.deepEqual([rouges, ambres], [1, 1]);
        assert.match(tout, /MARGE MINI \(8 KM\) \+429 ft/);
        assert.match(tout, /Sous la hauteur minimale de nuit : 2 000 ft exigés au-dessus du point le plus haut à 8 km, zone montagneuse/);
        assert.match(tout, /Obstacles non connus hors de France/);
        assert.match(tout, /Montez à 4 500 ft avant de passer Château d'eau\. En descente, restez à 7 200 ft ou plus jusqu'à 12 km de ZZNC, ou jusqu'à la limite de la CTR si elle est plus proche\./);
        assert.doesNotMatch(tout, /minimale réglementaire|Marge de franchissement réduite/);
    });

    test('FRA.5005 c) 5) : PDF de nuit sans profil de relief, la hauteur non vérifiée est écrite', async () => {
        const nuit = { points: [], illisible: true, etranger: false, consignes: [] };
        const { tout, rouges, ambres } = await imprimer({ ...plan, isNight: true, clearance: null, nuit }, options({ isNight: true }));
        assert.deepEqual([rouges, ambres], [0, 1]);
        assert.match(tout, /Hauteur de nuit non vérifiée dans un rayon de 8 km/);
        assert.doesNotMatch(tout, /MARGE MINI/);
    });

    test('SERA.5005 f) 2) : PDF de jour, textes de marge inchangés', async () => {
        const jour = (clearance) => imprimer({ ...plan, clearance }, options());
        const rouge = await jour({ minClearanceFt: 300, level: 'danger', belowTerrain: false });
        assert.deepEqual([rouge.rouges, rouge.ambres], [1, 0]);
        assert.match(rouge.tout, /MARGE MINI \+300 ft .*Sous la hauteur minimale réglementaire \(500 ft\) — augmentez l'altitude/);
        const orange = await jour({ minClearanceFt: 700, level: 'caution' });
        assert.deepEqual([orange.rouges, orange.ambres], [0, 1]);
        assert.match(orange.tout, /Marge de franchissement réduite \(< 1000 ft conseillés\)/);
    });

    test('Du plan au PDF : les lignes et le total s\'impriment en page 1', async () => {
        const { rows, totalNm, timeLabel, textes } = await imprimer(plan, options());
        const page1 = textes.filter(t => t.p === 1).map(t => t.s);
        assert.ok(page1.includes('ZZNA-Château d\'eau'), 'première branche');
        assert.ok(page1.some(s => s.startsWith('ZZNC-ZZND')), 'ligne de dégagement');
        assert.ok(page1.includes(timeLabel), 'temps de vol total');
        assert.ok(page1.some(s => s.includes(`${Math.round(totalNm)}`)), 'distance totale');
        for (const r of rows) assert.ok(page1.includes(`${r.rm}/${r.cm}`), `RM/CM ${r.rm}/${r.cm}`);
        const tout = textes.map(t => t.s).join(' | ');
        assert.match(tout, /119\.250 AFIS/, 'fréquence imprimée dans le détail des branches');
    });
});

describe('Profil d\'élévation du log de nav PDF (profilLogNav)', () => {
    const profil = (sup) => profilLogNav({ ...plan, ...sup }, { alt: 3500, fromIcao: 'ZZNA', toIcao: 'ZZNC', nomPoint: options().nomPoint });
    test('Relief, altitude, branches, points tournants et espaces du plan', () => {
        const segs = [{ name: 'R 1' }];
        const p = profil({ routeAirspaces: segs, espacesAeriensIncomplets: true });
        assert.deepEqual(p.points, plan.elevationProfile.points.map(({ frac, elevFt }) => ({ frac, elevFt })));
        assert.deepEqual([p.fromIcao, p.toIcao, p.minFt, p.maxFt], ['ZZNA', 'ZZNC', plan.elevationProfile.minFt, plan.elevationProfile.maxFt]);
        assert.deepEqual([p.cruiseAltFt, profilLogNav(plan, {}).cruiseAltFt], [3500, 3000]);
        assert.deepEqual(p.legProfile.map(l => [l.altFt, l.poseEnd]), navLogLegs(plan).filter(r => !r.diversion).map(r => [r.zRetFt, r.poseEnd]));
        assert.deepEqual(p.waypoints, [{ icao: 'ZZNB', name: 'Château d\'eau', frac: 0.5 }]);
        assert.deepEqual([p.routeAirspaces, p.espacesIncomplets], [segs, true]);
        assert.ok(Math.abs(p.distTotalKm - plan.totalDistanceKm) <= 1);
    });
    test('Pas de relief : pas de profil', () => {
        assert.equal(profil({ elevationProfile: null }), null);
    });
});
