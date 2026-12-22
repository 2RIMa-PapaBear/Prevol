import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { accelererHorloge } from './aide-horloge.mjs';

accelererHorloge();

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const core = await import('../js/core.js');
const { computeMultiLegFlightPlan, computeFlightPlan, navLogLegs, RESERVES, legDeclination, magneticTrackDeg, trueToMagneticHdg } = await import('../js/flight-planner.js');
const { htmlResultatNav, capBranche } = await import('../js/flight-planner-ui.js');
const { enrichAirport, forgetAirport } = await import('../js/terrains.js');
const magvar = await import('../js/magvar.js');
const { identityRows } = await import('../js/frequencies-ui.js');
const { routeBranche } = await import('../js/map-route-panel.js');
const { selectBestRunway } = await import('../js/engine.js');
const { donneesLogNav } = await import('../js/navlog-donnees.js');

const POINTS = { ZZRA: { lat: 47.0, lon: 1.0 }, ZZRB: { lat: 47.31, lon: 1.13 }, ZZRC: { lat: 47.62, lon: 1.27 }, ZZRD: { lat: 47.8, lon: 1.6 }, ZZRE: { lat: 47.9, lon: 1.9 } };

let multi, quatre, simple;
let fetchAvant, warnAvant, winAvant, langAvant;
before(async () => {
    for (const [c, p] of Object.entries(POINTS)) core.memoSet(c, p);
    fetchAvant = globalThis.fetch; warnAvant = console.warn; winAvant = globalThis.window; langAvant = core.state.lang;
    console.warn = () => {};
    globalThis.fetch = async () => { throw new Error('hors ligne'); };
    globalThis.window = { geomag: { field: () => ({ declination: 1.2 }) } };
    multi = await computeMultiLegFlightPlan(['ZZRA', 'ZZRB', 'ZZRC'], { cruiseAltFt: 3000, tasKt: 100, fuelBurnLph: 30, diversionIcao: 'ZZRD' });
    quatre = await computeMultiLegFlightPlan(['ZZRA', 'ZZRB', 'ZZRC', 'ZZRE'], { cruiseAltFt: 6500, tasKt: 100, fuelBurnLph: 30 });
    simple = await computeFlightPlan('ZZRA', 'ZZRC', { cruiseAltFt: 3000, tasKt: 100, fuelBurnLph: 30, diversionIcao: 'ZZRD' });
});
after(() => {
    globalThis.fetch = fetchAvant; console.warn = warnAvant; globalThis.window = winAvant; core.state.lang = langAvant;
    forgetAirport('ZZRX');
});
beforeEach(() => { core.state.lang = 'fr'; });

const texte = (html) => html.replace(/<\/?[a-zA-Z][^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const rendu = (plan, { isFr = true, nuit = false } = {}) => htmlResultatNav(plan, isFr, nuit, plan.cruiseAltFt ?? 3000, 100, 30);
const PROFIL = { maxFt: 2900, minFt: 300, points: [{ frac: 0, elevFt: 300 }, { frac: 1, elevFt: 2900 }] };
const cellule = (html, libelle) => {
    const i = html.indexOf(`>${libelle}</div>`);
    assert.ok(i >= 0, `cellule « ${libelle} » présente`);
    const v = html.indexOf('fp-value', i);
    return texte(html.slice(html.indexOf('>', v) + 1, html.indexOf('</div>', v)));
};

describe('Affichage du résultat de nav (htmlResultatNav)', () => {
    test('Plans calculés hors ligne', () => {
        assert.equal(multi.legs.length, 2);
        assert.equal(quatre.legs.length, 3);
        assert.ok(simple && !simple.legs?.length);
    });

    test('Distance, route vraie sur trois chiffres, cap magnétique et déclinaison signée', () => {
        const h = rendu(simple);
        assert.equal(cellule(h, 'Distance'), `${simple.distanceNm} NM (${simple.distanceKm} km)`);
        assert.equal(cellule(h, 'Route vraie (Rv)'), `${String(simple.trueCourse).padStart(3, '0')}°`);
        assert.equal(cellule(h, 'Cap magnétique (Cm)'), `${String(simple.magHeading).padStart(3, '0')}°`);
        const decl = simple.declination ?? 0;
        assert.equal(cellule(h, 'Déclinaison'), `${decl > 0 ? '+' : ''}${decl}°`);
    });

    test('Plan à plusieurs branches : distance totale et temps total du plan', () => {
        const h = rendu(multi);
        assert.equal(cellule(h, 'Distance'), `${multi.totalDistanceNm} NM (${multi.totalDistanceKm} km)`);
        const m = multi.totalTimeMin;
        assert.equal(cellule(h, 'Temps de vol'), m >= 60 ? `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}` : `${Math.round(m)} min`);
    });

    test('Temps de vol : minutes sous une heure, heures au-delà, tiret si inconnu', () => {
        assert.equal(cellule(rendu({ ...simple, legTimeMin: 42 }), 'Temps de vol'), '42 min');
        assert.equal(cellule(rendu({ ...simple, legTimeMin: 75 }), 'Temps de vol'), '1h15');
        assert.equal(cellule(rendu({ ...simple, legTimeMin: null }), 'Temps de vol'), '—');
    });

    test('Vent indisponible : signalé, sans case vent ni dérive', () => {
        const h = rendu({ ...simple, wind: null });
        assert.match(texte(h), /Vent indisponible/);
        assert.ok(!h.includes('>Dérive<'));
    });

    test('Vent connu : direction sur trois chiffres, dérive signée, orange à partir de 10°', () => {
        const faible = rendu({ ...simple, wind: { dir: 90, speedKt: 12 }, windCorrection: { driftDeg: 4 } });
        assert.equal(cellule(faible, 'Vent'), '090° / 12 kt');
        assert.equal(cellule(faible, 'Dérive'), '+4°');
        assert.ok(!/c-warn\);">\s*\+4°/.test(faible));
        const forte = rendu({ ...simple, wind: { dir: 270, speedKt: 25 }, windCorrection: { driftDeg: -12 } });
        assert.equal(cellule(forte, 'Dérive'), '-12°');
        assert.match(forte, /var\(--c-warn\);">\s*-12°/);
    });

    test('Vent plus fort que la vitesse propre : vitesse sol en rouge avec ⚠ et alerte du tronçon', () => {
        const ko = { ...simple, gsFallback: true, groundSpeed: 20 };
        const h = rendu(ko);
        assert.match(cellule(h, 'Vitesse sol (GS)'), /20 kt ⚠/);
        assert.match(h, /role="alert"[^]*Tronçon impossible avec ce vent/);
    });

    test('NCO.OP.125 : carburant trajet, roulage, réserve et total du plan', () => {
        const h = rendu(simple);
        const f = simple.fuel;
        assert.equal(cellule(h, 'Trajet'), `${f.tripFuelL}L`);
        assert.equal(cellule(h, `Roulage + intégr. (${f.groundMin ?? 0}min)`), `${f.groundL ?? 0}L`);
        assert.equal(cellule(h, `Réserve (${f.reserveMin}min)`), `${f.reserveL}L`);
        assert.equal(cellule(h, 'Total requis'), `${f.totalL}L`);
    });

    test('NCO.OP.125 : réserve de jour ou de nuit quand le plan ne la précise pas', () => {
        const sans = { ...simple, fuel: { ...simple.fuel, reserveMin: undefined } };
        assert.ok(rendu(sans).includes(`Réserve (${RESERVES.DAY_MIN}min)`));
        assert.ok(rendu(sans, { nuit: true }).includes(`Réserve (${RESERVES.NIGHT_MIN}min)`));
    });

    test('Dégagement : case carburant avec son code, sa distance et son cap', () => {
        const h = rendu(simple);
        const dv = simple.fuel.diversion;
        assert.equal(cellule(h, 'Dégagement ZZRD'), `${dv.fuelL}L`);
        assert.match(texte(h), new RegExp(`${Math.round(dv.distNm)} NM · ${String(dv.magHeading).padStart(3, '0')}°`));
        assert.match(h, /fp-grid-5/, 'cinq cases : trajet, dégagement, roulage, réserve, total');
    });

    test('Carburant inutilisable : case affichée seulement s\'il y en a', () => {
        assert.ok(!rendu(simple).includes('>Inut.<'));
        const h = rendu({ ...simple, fuel: { ...simple.fuel, unusableL: 10 } });
        assert.equal(cellule(h, 'Inut.'), '10L');
        assert.match(h, /fp-grid-6/);
    });

    test('Alertes en tête : espaces incomplets, vent prévu indisponible, fiche avion incomplète', () => {
        const h = texte(rendu({ ...simple, espacesAeriensIncomplets: true, ventIndisponible: true, perfDefauts: { tas: true, burn: true } }));
        assert.match(h, /Espaces aériens incomplets sur cette route/);
        assert.match(h, /Vent prévu indisponible/);
        assert.match(h, /Fiche avion incomplète : vitesse 110 kt et consommation 35 L\/h par défaut/);
        const propre = texte(rendu({ ...simple, espacesAeriensIncomplets: false, ventIndisponible: false, perfDefauts: null }));
        assert.doesNotMatch(propre, /Espaces aériens incomplets|Vent prévu indisponible|Fiche avion incomplète/);
    });

    test('SERA.5005 g) : moins de 3 000 ft au-dessus du sol, aucun niveau semi-circulaire proposé', () => {
        const bas = { ...simple, elevationProfile: { ...PROFIL, minFt: 500 } };
        assert.doesNotMatch(texte(rendu(bas)), /plus proche conforme/);
        assert.match(texte(rendu({ ...simple, elevationProfile: { ...PROFIL, minFt: 0 } })), /la plus proche conforme pour la route 000-179° est 3 500 ft/);
    });

    test('SERA.5005 g) : au-dessus de 3 000 ft sol, niveau conforme à la route magnétique', () => {
        const h = texte(rendu(quatre));
        assert.match(h, /plus proche conforme|Niveau conforme différent selon la branche/);
        assert.match(h, /altitude de transition \(5 000 ft\)/);
    });

    test('FRA.5005 c) 5) et SERA.5005 f) 2) : marge sous le minimum réglementaire, de jour et de nuit', () => {
        const p = { ...simple, elevationProfile: PROFIL, clearance: { minClearanceFt: 300, level: 'danger', belowTerrain: false } };
        const jour = texte(rendu(p));
        assert.match(jour, /Sous la hauteur minimale réglementaire \(500 ft au-dessus du sol ou de l’obstacle, SERA\.5005 f\) 2\)\)/);
        assert.equal(cellule(rendu(p), 'Marge mini'), '+300 ft');
        const nuit = texte(rendu({ ...p, clearanceLegalFt: 1500 }, { nuit: true }));
        assert.match(nuit, /Sous la hauteur minimale réglementaire \(1500 ft de nuit, FRA\.5005 c\) 5\)\)/);
    });

    test('Croisière sous le relief : alerte rouge, marge négative', () => {
        const p = { ...simple, elevationProfile: PROFIL, clearance: { minClearanceFt: -200, level: 'danger', belowTerrain: true } };
        const h = rendu(p);
        assert.match(texte(h), /Altitude de croisière SOUS le relief — augmentez l'altitude/);
        assert.equal(cellule(h, 'Marge mini'), '-200 ft');
        assert.match(h, /color:var\(--c-bad\);">\s*-200 ft/);
    });

    test('Marge réduite : avertissement orange, marge conseillée rappelée', () => {
        const p = { ...simple, elevationProfile: PROFIL, clearance: { minClearanceFt: 700, level: 'caution' } };
        const h = rendu(p);
        assert.match(texte(h), /Marge de franchissement réduite \(< 1000 ft conseillés\)/);
        assert.match(h, /color:var\(--c-warn\);">\s*\+700 ft/);
    });

    test('Marge suffisante : vert, aucun avertissement', () => {
        const p = { ...simple, elevationProfile: PROFIL, clearance: { minClearanceFt: 1400, level: 'ok' } };
        const h = rendu(p);
        assert.match(h, /color:var\(--c-ok\);">\s*\+1400 ft/);
        assert.doesNotMatch(texte(h), /Marge de franchissement réduite|hauteur minimale/);
    });

    test('Relief : altitude maximale du sol et obstacle le plus haut du couloir', () => {
        const p = { ...simple, elevationProfile: PROFIL, clearance: { minClearanceFt: 900, level: 'caution' },
            obstacles: [{ topFt: 1200, type: 'Antenne' }, { topFt: 3100, type: 'Pylône' }] };
        const h = rendu(p);
        assert.equal(cellule(h, 'Altitude max sol'), '2900 ft');
        assert.equal(cellule(h, 'Obstacle max'), '3100 ft · Pylône');
    });

    test('Altitude vraie : pénalités QNH et air froid expliquées', () => {
        const p = { ...simple, elevationProfile: PROFIL, clearance: { minClearanceFt: 900, level: 'caution' },
            trueCruise: { qnhPenaltyFt: 120, tempPenaltyFt: 80, trueFt: 2800, source: 'METAR ZZRA' } };
        const h = texte(rendu(p));
        assert.match(h, /altitude VRAIE ≈ 2800 ft \(QNH ZZRA sous 1013 : −120 ft .* · air froid −80 ft\)/);
    });

    test('R151 : alerte vols militaires à basse altitude sous la section relief', () => {
        const p = { ...simple, elevationProfile: PROFIL, clearance: { minClearanceFt: 900, level: 'caution' }, volsMilitaires: true };
        assert.match(rendu(p), /fp-vols-mil/);
        assert.doesNotMatch(rendu({ ...p, volsMilitaires: false }), /fp-vols-mil/);
    });

    test('Détail des branches : une ligne par branche, ligne de dégagement, total du plan', () => {
        const h = rendu(multi);
        const lignes = [...h.matchAll(/<tr( class="[^"]*")?>[^]*?<\/tr>/g)].map(m => m[0]).filter(t => !t.includes('<th>'));
        const route = lignes.filter(t => !/fp-div-row|class="total"/.test(t));
        const legs = navLogLegs(multi).filter(r => !r.diversion);
        assert.equal(route.length, legs.length);
        route.forEach((l, i) => {
            assert.match(texte(l), new RegExp(`^${legs[i].fromIcao} → ${legs[i].toIcao}`));
            assert.match(texte(l), new RegExp(`${legs[i].distNm} NM`));
        });
        assert.match(texte(h), /ZZRC ⇢ ZZRD Dégagement/);
        const total = texte(lignes.find(t => t.includes('class="total"')));
        assert.match(total, new RegExp(`^TOTAL ${multi.totalDistanceNm} NM`));
        assert.match(total, new RegExp(`${navLogLegs(multi).totalFuelL ?? multi.fuel.tripFuelL} L —$`));
    });

    test('Bouton posé / survol seulement sur les points intermédiaires', () => {
        const n = (h) => (h.match(/class="fp-pose-toggle/g) || []).length;
        assert.equal(n(rendu(multi)), 1);
        assert.equal(n(rendu(quatre)), 2);
    });

    test('Bouton « Inverser » à partir de trois branches seulement', () => {
        assert.doesNotMatch(rendu(multi), /fp-invert-btn/);
        assert.match(rendu(quatre), /fp-invert-btn/);
    });

    test('Plan d\'une seule branche : pas de tableau des branches', () => {
        assert.doesNotMatch(rendu(simple), /fp-navlog/);
    });

    test('Fréquence du terrain au format 118.500, tiret sans fréquence publiée', () => {
        enrichAirport('ZZRB', { lat: 47.31, lon: 1.13, name: 'Terrain fictif', frequencies: [{ freq: 119.25, type: 'AFIS', primary: true }] });
        try {
            const cases = [...rendu(multi).matchAll(/<td class="freq-cell"[^>]*>([^<]*)<\/td>/g)].map(m => m[1]);
            assert.deepEqual(cases, ['119.250 AFIS', '—', '—', '—']);
        } finally { forgetAirport('ZZRB'); }
    });

    test('Nom d\'un point libre échappé : jamais de HTML injecté', () => {
        enrichAirport('ZZRB', { lat: 47.31, lon: 1.13, freeWp: true, name: '<img src=x onerror=alert(1)>' });
        try {
            const h = rendu(multi);
            assert.ok(!h.includes('<img src=x'), 'balise échappée');
            assert.ok(h.includes('&lt;img src=x onerror=alert(1)&gt;'));
        } finally { forgetAirport('ZZRB'); }
    });

    test('Interface en anglais : libellés en anglais', () => {
        core.state.lang = 'en';
        const h = rendu(multi, { isFr: false });
        assert.match(texte(h), /True track \(TT\)/);
        assert.match(texte(h), /Total req\./);
        assert.match(texte(h), /Leg details \(2\)/);
        assert.match(texte(h), /ZZRC ⇢ ZZRD Alternate/);
    });
});

describe('Déclinaison magnétique inconnue (R115)', () => {
    const calculer = async (route) => {
        const avant = globalThis.window;
        globalThis.window = {};
        magvar._clearSessionCache();
        try { return await computeMultiLegFlightPlan(route, { cruiseAltFt: 6500, tasKt: 100, fuelBurnLph: 30 }); }
        finally { globalThis.window = avant; magvar._clearSessionCache(); }
    };
    test('aucun cap inventé : « — », route vraie par branche, alerte, aucun niveau proposé', async () => {
        const plan = await calculer(['ZZRA', 'ZZRB', 'ZZRC']);
        assert.equal(plan.declination, null);
        assert.equal(plan.declinaisonInconnue, true);
        for (const isFr of [true, false]) {
            const h = rendu(plan, { isFr });
            assert.equal(cellule(h, isFr ? 'Cap magnétique (Cm)' : 'Magnetic heading (MH)'), '—');
            assert.equal(cellule(h, isFr ? 'Déclinaison' : 'Declination'), '—');
            assert.match(texte(h), isFr ? /Déclinaison magnétique inconnue/ : /Magnetic declination unknown/);
            assert.match(texte(h), isFr ? /Rv \d{3}°/ : /TT \d{3}°/);
            assert.doesNotMatch(texte(h), /proche conforme|nearest complying|\bnull\b|NaN|undefined/);
        }
    });
    test('route mixte : le niveau est nommé par branche, « — » pour la branche inconnue', async () => {
        magvar._clearSessionCache();
        const plan = structuredClone(quatre);
        plan.legs[2].declination = null;
        plan.legs[2].magHeading = null;
        plan.declinaisonInconnue = true;
        const t = texte(rendu(plan));
        assert.match(t, /ZZRA → ZZRB \(000-179°\)/);
        assert.match(t, /ZZRC → ZZRE —/);
        assert.doesNotMatch(t, /proche conforme pour la route/);
    });
    test('une seule extrémité connue : sa valeur, pas la moitié', () => {
        assert.equal(legDeclination(null, 3.2), 3.2);
        assert.equal(legDeclination(null, null), null);
        assert.equal(magneticTrackDeg(90, null), null);
        assert.equal(trueToMagneticHdg(90, null), null);
        assert.equal(capBranche({ cmDeg: 95 }, true), '095°');
        assert.equal(capBranche({ cmDeg: null, trueCourse: 7 }, true), 'Rv 007°');
        assert.equal(capBranche({}, true), '—');
    });
    test('dégagement : sa propre déclinaison, pas la moitié ; route vraie écrite si aucune n’est connue', async () => {
        const avant = globalThis.window;
        const opt = { cruiseAltFt: 3000, tasKt: 100, fuelBurnLph: 30, diversionIcao: 'ZZRD' };
        try {
            globalThis.window = {};
            magvar._clearSessionCache();
            const sans = await computeFlightPlan('ZZRA', 'ZZRC', opt);
            assert.equal(sans.fuel.diversion.magHeading, null);
            assert.match(texte(rendu(sans)), new RegExp(`Dégagement ZZRD .{0,60}Rv ${String(sans.fuel.diversion.trueCourse).padStart(3, '0')}°`));
            assert.equal(donneesLogNav(sans, { tasKt: 100, alt: 3000, burn: 30 }).rows.at(-1).tc, sans.fuel.diversion.trueCourse);
            magvar.injectMagvar('ZZRD', 3.2);
            const plan = await computeFlightPlan('ZZRA', 'ZZRC', opt);
            assert.equal(plan.declination, null);
            assert.equal(plan.fuel.diversion.declination, 3.2);
            assert.equal(plan.declinaisonInconnue, true);
        } finally { globalThis.window = avant; magvar._clearSessionCache(); }
    });
    test('déclinaison connue : aucune alerte', () => {
        assert.equal(simple.declinaisonInconnue, false);
        assert.doesNotMatch(texte(rendu(simple)), /Déclinaison magnétique inconnue/);
    });
    test('panneau de la carte : route vraie signalée quand la route magnétique est inconnue', () => {
        assert.equal(routeBranche({ rmDeg: 95 }, true), '095°');
        assert.equal(routeBranche({ rmDeg: null, trueCourse: 197 }, true), 'Rv 197°');
        assert.equal(routeBranche({ rmDeg: null, trueCourse: 197 }, false), 'TT 197°');
        assert.equal(routeBranche({}, true), '—');
    });
    test('fiche terrain hors SIA : déclinaison calculée sur ses coordonnées, ligne absente si inconnue', () => {
        const avant = globalThis.window;
        const ligne = () => identityRows('ZZZX', { lat: 50, lon: 8 }, null, true).find(r => r.l === 'Déclinaison');
        try {
            globalThis.window = {};
            magvar._clearSessionCache();
            assert.equal(ligne(), undefined);
            globalThis.window = { geomag: { field: () => ({ declination: 3.78 }) } };
            assert.equal(ligne().v, '3.8° E');
        } finally { globalThis.window = avant; magvar._clearSessionCache(); }
    });
    test('choix de la piste : déclinaison inconnue traitée comme 0', () => {
        const pistes = ['06 (060°)/24 (240°)'];
        assert.deepEqual(selectBestRunway(pistes, { dir: 230, speed: 10 }, null, null), selectBestRunway(pistes, { dir: 230, speed: 10 }, null, 0));
    });
});

describe('Minima VFR du plan : plafond inconnu ou illimité (R170)', () => {
    const ligne = (sup) => ({ icao: 'ZZRA', controlled: false, visiM: 9999, ceilingFt: null, verdict: { level: 'unknown', key: 'unknown' }, ...sup });
    const avec = (r, isFr = true) => {
        const avant = core.state._vfrMinima;
        core.state._vfrMinima = [r];
        try { return texte(rendu(simple, { isFr })); } finally { core.state._vfrMinima = avant; }
    };
    test('plafond non mesuré : dit inconnu, jamais « null ft »', () => {
        assert.match(avec(ligne()), /plafond inconnu.*Plafond inconnu : minima non vérifiables/);
        assert.match(avec(ligne(), false), /ceiling unknown.*Ceiling unknown: minima cannot be checked/);
        assert.doesNotMatch(avec(ligne()), /null/);
    });
    test('visibilité non transmise : dite inconnue, avec le plafond reçu', () => {
        const r = ligne({ source: 'METAR', visiM: null, ceilingFt: 2000 });
        assert.match(avec(r), /METAR : visibilité inconnue · plafond 2000 ft.*Visibilité inconnue : minima non vérifiables/);
        assert.match(avec(r, false), /visibility unknown · ceiling 2000 ft.*Visibility unknown: minima cannot be checked/);
        assert.match(avec(ligne({ visiM: null })), /météo indisponible/);
    });
    test('ciel sans plafond : « illimité »', () => {
        const r = ligne({ ceilingFt: 99999, verdict: { level: 'ok', key: 'unctrl_ok' } });
        assert.match(avec(r), /plafond illimité/);
        assert.match(avec(r, false), /ceiling unlimited/);
    });
});
