import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFrontieres, analyseFrontieres, delaiDepotMin, limiteDepotMs, nuitDuTroncon, DELAI_DEPOT_NUIT_MIN, _importForTests } from '../js/frontieres.js';
import { analyserPlan, motifTroncon, reglesPdv, suitePdf, plandeVolPourPdf, afficherAlertePlanificateur, afficherBandeauDossier, champJour } from '../js/frontieres-ui.js';
import { construirePlanDeVol, eobtsInitiaux, eobtsSaisis, joursProposes } from '../js/plan-de-vol-oaci.js';
import { state, I18N } from '../js/core.js';
import { fenetreVol } from '../js/notam-hazards.js';
import { minutesJusquAtterrissage } from '../js/route-outils.js';
import { nav, LFQQ, EBOS, LFPN, LFLA, FRONTIERE, LES_DEUX, NUIT } from './aide-nav.mjs';
import { Element } from './aide-dom.mjs';

const LFAC = ['LFAC', 50.962, 1.955], LFPV = ['LFPV', 48.7742, 2.1914], EBAW = ['EBAW', 51.1894, 4.4603];
const data = await loadFrontieres();
const DEPART = Date.UTC(2026, 11, 22, 16, 0);
const nuitDe = () => true;
const verdict = ({ nuit, motifs, delaiMin, obligatoire }) => ({ nuit, motifs, delaiMin, obligatoire });
const tronconUnique = (plan, options = { nuitDe }) => {
    const { troncons } = analyseFrontieres(plan, data, options);
    assert.equal(troncons.length, 1);
    return verdict(troncons[0]);
};
const AUCUN = { motifs: [], delaiMin: null, obligatoire: false };
const DE_NUIT = { nuit: true, motifs: ['nuit'], delaiMin: 30, obligatoire: true };
const DE_NUIT_60 = { ...DE_NUIT, delaiMin: 60 };

test('SERA.4001 b) 6) [R185] : vol de nuit entre deux terrains français, plan de vol obligatoire, déposé au moins 30 min avant le départ (FRA.4001 d))', () => {
    assert.equal(DELAI_DEPOT_NUIT_MIN, 30);
    assert.deepEqual(tronconUnique(nav([LFPN, LFLA])), DE_NUIT);
    assert.equal(limiteDepotMs(DEPART, DELAI_DEPOT_NUIT_MIN), Date.UTC(2026, 11, 22, 15, 30));
});

test('SERA.4001 b) 6) [R185] : de nuit vers un autre terrain à moins de 12 km (Toussus → Villacoublay, 6,7 km), plan de vol obligatoire', () => {
    assert.deepEqual(tronconUnique(nav([LFPN, LFPV])), DE_NUIT);
});

test('SERA.4001 d) 3) [R185] : de nuit hors de France ou avec un terrain de pays inconnu, délai général de 60 min', () => {
    const inconnu = ['ZZZZ', LFLA[1], LFLA[2]];
    for (const points of [[EBOS, EBAW], [LFPN, inconnu], [inconnu, LFPN]]) assert.deepEqual(tronconUnique(nav(points)), DE_NUIT_60);
    assert.deepEqual(tronconUnique(nav([EBOS, EBAW]), {}), { nuit: false, ...AUCUN });
});

test('SERA.4001 b) 6) [R185] : le même vol de jour, ou sans calcul de nuit fourni, n\'exige pas de plan de vol', () => {
    assert.deepEqual(tronconUnique(nav([LFPN, LFLA]), { nuitDe: () => false }), { nuit: false, ...AUCUN });
    assert.deepEqual(tronconUnique(nav([LFPN, LFLA]), {}), { nuit: false, ...AUCUN });
});

test('SERA.4001 b) 6) [R185] : boucle de nuit dans les abords (10 km), pas de plan de vol', () => {
    const point = ['WP1', LFPN[1] + 0.09, LFPN[2]];
    assert.deepEqual(tronconUnique(nav([LFPN, point, LFPN])), { nuit: true, ...AUCUN });
    assert.deepEqual(tronconUnique(nav([LFPN, point, ['LFPN#2', LFPN[1], LFPN[2]]])), { nuit: true, ...AUCUN });
});

test('SERA.4001 b) 6) [R185] : boucle de nuit hors des abords (13,3 km), plan de vol obligatoire', () => {
    assert.deepEqual(tronconUnique(nav([LFPN, ['WP1', LFPN[1] + 0.12, LFPN[2]], LFPN])), DE_NUIT);
});

test('SERA.4001 d) 3) [R185] : nuit et frontière sur le même tronçon, un seul délai, 60 min', () => {
    assert.deepEqual(tronconUnique(nav([LFQQ, EBOS])), { nuit: true, motifs: ['frontiere', 'nuit'], delaiMin: 60, obligatoire: true });
    assert.deepEqual(tronconUnique(nav([LFQQ, EBOS]), {}), { nuit: false, motifs: ['frontiere'], delaiMin: 60, obligatoire: true });
});

test('SERA.4001 b) 6) [R185] : deux tronçons, le second seul de nuit et seul concerné ; son départ compte le vol et l\'escale', () => {
    const plan = nav([LFPN, LFLA, LFPN], { temps: [30, 30], poses: [true, true] });
    plan.legs[0].escale.min = 15;
    const a = analyseFrontieres(plan, data, { nuitDe: ({ debutMin }) => debutMin > 0 });
    assert.deepEqual(a.troncons.map(t => t.debutMin), [0, 45]);
    assert.deepEqual(a.troncons.map(verdict), [{ nuit: false, ...AUCUN }, DE_NUIT]);
    assert.equal(a.obligatoire, true);
});

test('SERA.4001 d) 3) [R185] : délai unique de la nav, le plus long des tronçons concernés, dans les deux sens', () => {
    const troncons = (points, options) => analyseFrontieres(nav(points, { poses: [true, true] }), data, options).troncons;
    const aller = troncons([LFPN, LFQQ, EBOS], { nuitDe }), retour = troncons([EBOS, LFQQ, LFPN], { nuitDe });
    assert.deepEqual(aller.map(t => t.delaiMin), [30, 60]);
    assert.deepEqual(retour.map(t => t.delaiMin), [60, 30]);
    assert.deepEqual([aller, retour].map(delaiDepotMin), [60, 60]);
    assert.equal(limiteDepotMs(DEPART, delaiDepotMin(aller)), Date.UTC(2026, 11, 22, 15, 0));
    assert.equal(delaiDepotMin(troncons([LFPN, LFLA, LFPN], { nuitDe })), 30);
    assert.equal(delaiDepotMin(troncons([LFPN, LFLA, LFPN], {})), null);
});

test('SERA.4001 d) 3) [R185] : frontières non chargées, la nuit et les pays des terrains restent contrôlés, délai de 60 min', () => {
    const a = analyseFrontieres(nav([LFPN, LFLA]), null, { nuitDe });
    assert.equal(a.obligatoire, true);
    assert.deepEqual(a.passages, []);
    assert.deepEqual(a.troncons[0].passages, []);
    assert.deepEqual(verdict(a.troncons[0]), DE_NUIT_60);
    assert.deepEqual(analyseFrontieres(nav([LFQQ, EBOS]), null).troncons[0].motifs, ['frontiere']);
});

test('SERA.4001 b) 6) [R185] : durée de vol inconnue, transmise à null, comme le départ du tronçon suivant', () => {
    const plan = nav([LFPN, LFLA, LFPN], { temps: [30, 30], poses: [true, true] });
    plan.legs[0].legTimeMin = null;
    const recus = [];
    analyseFrontieres(plan, data, { nuitDe: (t) => { recus.push(t); return true; } });
    const [lfpn, lfla] = plan.waypoints;
    assert.deepEqual(recus, [
        { dep: lfpn, dest: lfla, debutMin: 0, dureeMin: null },
        { dep: lfla, dest: lfpn, debutMin: null, dureeMin: 30 },
    ]);
});

const jugerNuit = (plan, reponse, troncon = {}) => {
    const appels = [];
    const nuit = nuitDuTroncon(plan, DEPART, (...args) => { appels.push(args); return reponse; })(
        { dep: LFPN, dest: LFLA, debutMin: 45, dureeMin: 30, ...troncon });
    return { nuit, appels };
};

test('SERA.4001 b) 6) [R185] : nuit d\'un tronçon jugée du départ à l\'arrivée estimée du planificateur, sans la réserve', () => {
    assert.equal(minutesJusquAtterrissage({ totalTimeMin: 30, fuel: { groundMin: 15 } }), 40);
    assert.deepEqual(jugerNuit({ nightSource: 'auto', isNight: true, nightAuto: true }, false),
        { nuit: false, appels: [[LFPN, LFLA, Date.UTC(2026, 11, 22, 16, 45), 40, 0]] });
    assert.equal(jugerNuit({ nightSource: 'auto', isNight: false, nightAuto: false }, true).nuit, true);
    assert.equal(jugerNuit({ nightSource: 'auto', isNight: false, nightAuto: false }, null).nuit, false);
});

test('SERA.4001 b) 6) [R185] : case « nuit » cochée à la main, tous les tronçons de nuit ; case « jour », l\'heure décide', () => {
    assert.deepEqual(jugerNuit({ nightSource: 'manual', isNight: true, nightAuto: false }, false), { nuit: true, appels: [] });
    for (const reponse of [true, false]) {
        const { nuit, appels } = jugerNuit({ nightSource: 'manual', isNight: false, nightAuto: true }, reponse);
        assert.equal(nuit, reponse);
        assert.equal(appels.length, 1);
    }
});

test('SERA.4001 b) 6) [R185] : durée ou départ inconnus, la nuit du calcul de nav (R69) est reprise', () => {
    for (const inconnu of [{ dureeMin: null }, { debutMin: null }]) {
        const reprise = (plan) => jugerNuit(plan, false, inconnu);
        assert.deepEqual(reprise({ nightAuto: true, isNight: false }), { nuit: true, appels: [] });
        assert.deepEqual(reprise({ nightAuto: false, isNight: true }), { nuit: false, appels: [] });
        assert.deepEqual(reprise({ isNight: true }), { nuit: true, appels: [] });
        assert.deepEqual(reprise({}), { nuit: false, appels: [] });
    }
});

const enAnglais = (t) => { state.lang = 'en'; t.after(() => { state.lang = 'fr'; }); };

test('SERA.4001 b) 5) et 6) [R185] : motif affiché, frontière seule, nuit seule, ou les deux', (t) => {
    assert.equal(motifTroncon(FRONTIERE), 'frontière France–Belgique franchie 8 min après le décollage');
    assert.equal(motifTroncon(NUIT), "vol de nuit vers un autre terrain ou hors des abords");
    assert.equal(motifTroncon(LES_DEUX), 'frontière France–Belgique franchie 8 min après le décollage, de nuit');
    assert.equal(motifTroncon({ ...LES_DEUX, passages: [] }), 'terrains de part et d’autre d’une frontière (France, Belgique), de nuit');
    enAnglais(t);
    assert.equal(motifTroncon(NUIT), 'night flight to another aerodrome or beyond the vicinity');
    assert.equal(motifTroncon(LES_DEUX), 'France–Belgium border crossed 8 min after take-off, at night');
});

test('SERA.4001 d) 3) et FRA.4001 d) [R185] : règles des motifs présents, puis un seul délai, le plus long', () => {
    for (const t of [I18N.fr, I18N.en]) {
        const texte = reglesPdv([NUIT, FRONTIERE], t);
        for (const attendu of ['b) 5)', 'b) 6)', '60 min', 'SERA.4001 d) 3)']) assert.ok(texte.includes(attendu), `${attendu} : ${texte}`);
        assert.ok(!texte.includes('30 min'), texte);
    }
    assert.equal(reglesPdv([FRONTIERE], I18N.fr), 'Un vol qui franchit une frontière exige un plan de vol (SERA.4001 b) 5)). Dépôt au moins 60 min avant le départ (SERA.4001 d) 3)).');
    assert.equal(reglesPdv([NUIT], I18N.fr), 'Un vol de nuit qui quitte les abords (la CTR, ou 12 km sans CTR) exige un plan de vol (SERA.4001 b) 6)). Dépôt au moins 30 min avant le départ (FRA.4001 d)).');
});

test('SERA.4001 d) 3) [R185] : ligne du log PDF, premier tronçon, nombre des autres et délai le plus long', () => {
    assert.deepEqual(suitePdf([LES_DEUX, NUIT, NUIT], I18N.fr),
        ['LFQQ → EBOS, frontière France–Belgique franchie 8 min après le décollage, de nuit', 'et 2 autres tronçons · dépôt au moins 60 min avant le départ']);
    assert.deepEqual(suitePdf([NUIT, FRONTIERE], I18N.fr),
        ["LFPN → LFLA, vol de nuit vers un autre terrain ou hors des abords", 'et 1 autre tronçon · dépôt au moins 60 min avant le départ']);
    assert.deepEqual(suitePdf([NUIT], I18N.fr), ["LFPN → LFLA, vol de nuit vers un autre terrain ou hors des abords", 'dépôt au moins 30 min avant le départ']);
    assert.equal(state.lang, 'fr');
    assert.deepEqual(suitePdf([LES_DEUX, NUIT, NUIT], I18N.en),
        ['LFQQ → EBOS, France–Belgium border crossed 8 min after take-off, at night', 'and 2 other legs · file at least 60 min before departure']);
    assert.deepEqual(suitePdf([NUIT, FRONTIERE], I18N.en),
        ['LFPN → LFLA, night flight to another aerodrome or beyond the vicinity', 'and 1 other leg · file at least 60 min before departure']);
    assert.equal(motifTroncon({ ...LES_DEUX, passages: [] }, I18N.en), 'airfields on both sides of a border (France, Belgium), at night');
});

test('SERA.4001 b) 6) [R185] : plan de vol OACI d\'un tronçon de nuit, cases 13, 15 et 16 remplies, sans EET/', () => {
    const plan = nav([LFPN, LFLA], { temps: [42] });
    const { cases, manquants, firInconnue } = construirePlanDeVol({ troncon: analyseFrontieres(plan, data, { nuitDe }).troncons[0], plan, eobtMs: DEPART });
    assert.deepEqual([13, 15, 16, 18].map(c => cases[c]), ['LFPN1600', 'N0105A025 DCT', 'LFLA0042', 'DOF/261222']);
    assert.deepEqual(manquants.filter(c => ['13', '15', '16'].includes(c)), []);
    assert.equal(firInconnue, false);
});

const tronconsConcernes = (points, nuitDe) => {
    const plan = nav(points, { temps: [30, 30], poses: [true, true] });
    plan.legs[0].escale.min = 15;
    return { plan, obl: analyseFrontieres(plan, data, { nuitDe }).troncons.filter(tr => tr.obligatoire) };
};

test('SERA.4001 b) 6) [R185] : plan de vol OACI du retour seul de nuit, case 13 à compléter, jamais à l\'heure de départ de la nav', () => {
    const { plan, obl } = tronconsConcernes([LFPN, LFLA, LFPN], ({ debutMin }) => debutMin > 0);
    assert.deepEqual(obl.map(tr => [tr.dep, tr.deb]), [['LFLA', 1]]);
    const eobts = eobtsInitiaux(obl, DEPART);
    assert.deepEqual(eobts, [null]);
    const { cases, manquants, message } = construirePlanDeVol({ troncon: obl[0], plan, eobtMs: eobts[0] });
    assert.equal(cases[13], 'LFLA');
    assert.ok(manquants.includes('13'));
    assert.match(message, /\n-LFLA…\n/);
    assert.doesNotMatch(message, /1600|DOF\//);
    assert.deepEqual(eobtsInitiaux(tronconsConcernes([LFPN, LFLA, LFPN], nuitDe).obl, DEPART), [DEPART, null]);
    assert.deepEqual(eobtsInitiaux(tronconsConcernes([LFPN, LFQQ, EBOS]).obl, DEPART), [null]);
    assert.deepEqual(eobtsInitiaux(tronconsConcernes([EBOS, LFQQ, LFPN]).obl, DEPART), [DEPART]);
});

const { plan: ALLER_RETOUR, obl: RETOUR } = tronconsConcernes([LFPN, LFLA, LFPN], ({ debutMin }) => debutMin > 0);
const { obl: DEUX } = tronconsConcernes([LFPN, LFLA, LFPN], nuitDe);
const le = (jour, h, min = 0) => Date.UTC(2026, 11, jour, h, min);
const sur = (ms) => ({ ms, jourSur: true }), aChoisir = (ms) => ({ ms, jourSur: false });

test('Plan de vol OACI : heure de départ saisie, datée après le départ de la nav et après le tronçon précédent', () => {
    const demain = (heure, jour = null) => eobtsSaisis([heure], [jour], RETOUR, le(23, 13), le(22, 15));
    assert.deepEqual(demain('1645'), [aChoisir(le(23, 16, 45))]);
    assert.deepEqual(demain('1645', le(23, 16, 45)), [sur(le(23, 16, 45))]);
    assert.deepEqual(demain('0030'), [aChoisir(le(24, 0, 30))]);
    for (const incomplet of ['', '1', '164', '2460']) assert.deepEqual(demain(incomplet), [null]);
    const sansChoix = [null, null];
    assert.deepEqual(eobtsSaisis(['1645'], [null], RETOUR, null, le(22, 15)), [sur(le(22, 16, 45))]);
    assert.deepEqual(eobtsSaisis(['1930'], [null], RETOUR, le(22, 17), le(22, 15)), [sur(le(22, 19, 30))]);
    assert.deepEqual(eobtsSaisis(['2200', '0030'], sansChoix, DEUX, le(22, 22), le(22, 21)), [sur(le(22, 22)), sur(le(23, 0, 30))]);
    assert.deepEqual(eobtsSaisis(['', '1645'], sansChoix, DEUX, le(23, 13), le(22, 15)), [null, aChoisir(le(23, 16, 45))]);
    assert.deepEqual(eobtsSaisis(['', '1645'], sansChoix, DEUX, null, le(22, 15)), [null, sur(le(22, 16, 45))]);
    assert.deepEqual(eobtsSaisis(['1300', ''], sansChoix, DEUX, le(22, 16), le(22, 15)), [sur(le(23, 13)), null]);
});

test('Plan de vol OACI : retour préparé à l\'escale, plus d\'une heure après le départ prévu, DOF/ à compléter tant que le jour n\'est pas choisi', () => {
    const maintenant = le(22, 17, 15), depart = fenetreVol(maintenant, 16).fromMs;
    assert.equal(depart, le(23, 16));
    const saisir = (heure, jour = null) => eobtsSaisis([heure], [jour], RETOUR, depart, maintenant)[0];
    const planDeVol = (eobt) => construirePlanDeVol({ troncon: RETOUR[0], plan: ALLER_RETOUR, eobtMs: eobt.ms, jourSur: eobt.jourSur });
    const attente = planDeVol(saisir('1800'));
    assert.equal(attente.cases[13], 'LFLA1800');
    assert.equal(attente.cases[18], 'DOF/…');
    assert.ok(attente.manquants.includes('18'));
    assert.doesNotMatch(attente.message, /DOF\/\d/);
    for (const [jour, dof] of [[22, 'DOF/261222'], [23, 'DOF/261223']]) {
        const { cases, manquants } = planDeVol(saisir('1800', le(jour, 18)));
        assert.deepEqual([cases[13], cases[18]], ['LFLA1800', dof]);
        assert.ok(!manquants.includes('18'));
    }
    assert.deepEqual(saisir('1815', le(22, 18)), sur(le(22, 18, 15)));
    assert.deepEqual(saisir('0030', le(22, 18)), aChoisir(le(24, 0, 30)));
    const deuxHeures = (jours) => eobtsSaisis(['1600', '1800'], jours, DEUX, depart, maintenant);
    assert.deepEqual(deuxHeures([null, null]), [sur(le(23, 16)), aChoisir(le(23, 18))]);
    assert.deepEqual(deuxHeures([null, le(22, 18)]), [sur(le(23, 16)), sur(le(22, 18))]);
    assert.deepEqual(deuxHeures([le(24, 16), null]), [sur(le(24, 16)), sur(le(24, 18))]);
});

test('Plan de vol OACI : départ prévu avant minuit, fenêtre ouverte juste après, le jour reste à choisir', () => {
    const maintenant = le(23, 0, 10), depart = fenetreVol(maintenant, 23.5).fromMs;
    assert.deepEqual(eobtsSaisis(['2330'], [null], DEUX.slice(0, 1), depart, maintenant), [aChoisir(le(23, 23, 30))]);
    assert.deepEqual(joursProposes(le(23, 23, 30), maintenant).slice(0, 2), [le(22, 23, 30), le(23, 23, 30)]);
});

test('Plan de vol OACI : cinq jours proposés à partir du premier départ possible, le jour retenu toujours présent', () => {
    const maintenant = le(22, 17, 15), jours = (premier, h, n = 5) => Array.from({ length: n }, (_, j) => le(premier + j, h));
    assert.deepEqual(joursProposes(le(23, 18), maintenant), jours(22, 18));
    assert.deepEqual(joursProposes(le(23, 16), maintenant), jours(23, 16));
    assert.deepEqual(joursProposes(le(28, 18), maintenant), jours(22, 18, 7));
    assert.deepEqual(joursProposes(le(22, 16), maintenant), jours(22, 16));
});

test('Plan de vol OACI : jour du départ affiché à côté de l\'heure, à compléter quand deux jours sont possibles, FR et EN', () => {
    const champ = (eobt, t) => {
        const boite = new Element('div');
        boite.innerHTML = champJour(eobt, 0, le(22, 17, 15), t);
        const options = [...boite.descendants()].filter(e => e.nom === 'option');
        return { libelle: boite.textContent, jours: options.map(o => o.textContent), choisis: options.filter(o => 'selected' in o.attributs).map(o => o.textContent) };
    };
    const jours = ['22/12', '23/12', '24/12', '25/12', '26/12'];
    const connu = champ(sur(le(22, 18)), I18N.fr);
    assert.ok(connu.libelle.startsWith('Jour du départ (UTC, JJ/MM)'), connu.libelle);
    assert.deepEqual([connu.jours, connu.choisis], [jours, ['22/12']]);
    for (const [t, vide] of [[I18N.fr, 'à compléter'], [I18N.en, 'to complete']]) {
        const attente = champ(aChoisir(le(23, 18)), t);
        assert.deepEqual([attente.jours, attente.choisis], [[vide, ...jours], [vide]]);
    }
    assert.ok(champ(sur(le(22, 18)), I18N.en).libelle.startsWith('Departure day (UTC, DD/MM)'));
    assert.equal(champJour(null, 0, le(22, 17, 15), I18N.fr), '');
});

const deNuit = (points, options) => ({ ...nav(points, options), nightSource: 'manual', isNight: true });
const avecSoleil = (t) => {
    t.after(() => { delete globalThis.SunCalc; });
    globalThis.SunCalc = { getTimes: (date) => {
        const h = (heure) => new Date(Math.floor(date / 86400000) * 86400000 + heure * 3600000);
        return { dawn: h(7), sunrise: h(7.5), sunset: h(16.25), dusk: h(16.75) };
    } };
};

test('SERA.4001 b) 6) [R185] : nuit jugée à l\'heure de départ prévue ; la réserve seule dans la nuit n\'exige pas de plan de vol', async (t) => {
    t.after(() => { state.planDepartHour = null; });
    state.planDepartHour = 16;
    avecSoleil(t);
    const motifs = async (min) => (await analyserPlan({ ...nav([LFPN, LFLA], { temps: [min] }), nightSource: 'auto', isNight: true, nightAuto: true })).troncons[0].motifs;
    assert.deepEqual(await motifs(40), ['nuit']);
    assert.deepEqual(await motifs(30), []);
});

test('SERA.4001 b) 6) [R185] : frontières non chargées, le vol de nuit reste signalé sur le log PDF, délai de 60 min', async (t) => {
    t.after(() => _importForTests(data));
    _importForTests(null);
    assert.deepEqual(await plandeVolPourPdf(deNuit([LFPN, LFLA])), {
        lead: 'PLAN DE VOL OBLIGATOIRE : ',
        suite: ["LFPN → LFLA, vol de nuit vers un autre terrain ou hors des abords", 'dépôt au moins 60 min avant le départ'],
    });
    assert.equal(await plandeVolPourPdf(nav([LFPN, LFLA])), null);
    assert.equal(await plandeVolPourPdf(undefined), null);
});

const avecDom = (t) => {
    t.after(() => { state.planDepartHour = null; state._lastNavPlan = null; delete globalThis.document; delete globalThis.window; });
    state.planDepartHour = 16;
    globalThis.window = {};
    globalThis.document = { createElement: (nom) => new Element(nom) };
};
const alerteEtBandeau = async (plan) => {
    const alerte = new Element('div'), dossier = new Element('div');
    dossier.prepend = (n) => dossier.appendChild(n);
    state._lastNavPlan = { plan };
    await afficherAlertePlanificateur(alerte, plan);
    await afficherBandeauDossier(dossier, 'nav');
    return [alerte.textContent, dossier.textContent];
};

test('SERA.4001 b) 5) : dégagement de l\'autre côté d\'une frontière, signalé de nuit comme de jour quand la route reste en France', async (t) => {
    avecDom(t);
    t.after(() => { delete state.memo.EBOS; });
    state.memo.EBOS = { lat: EBOS[1], lon: EBOS[2] };
    const alerte = async (plan) => {
        const boite = new Element('div');
        await afficherAlertePlanificateur(boite, plan);
        return boite.textContent;
    };
    const versEbos = { degagement: 'EBOS' }, avis = 'Le dégagement EBOS est de l’autre côté d’une frontière : un déroutement exigerait un plan de vol.';
    assert.equal(await alerte(nav([LFQQ, LFAC], versEbos)), avis);
    const nuit = await alerte(deNuit([LFQQ, LFAC], versEbos));
    assert.match(nuit, /LFQQ → LFAC : vol de nuit vers un autre terrain ou hors des abords/);
    assert.match(nuit, /Dépôt au plus tard le \d\d\/\d\d à 15h30Z, avant le premier départ\./);
    assert.ok(nuit.includes(avis), nuit);
    assert.doesNotMatch(await alerte(deNuit([LFQQ, LFAC])), /dégagement/);
    const retour = [LFQQ, EBOS, LFQQ], poses = { ...versEbos, poses: [true, true] };
    for (const plan of [nav(retour, poses), deNuit(retour, poses)]) {
        const texte = await alerte(plan);
        assert.match(texte, /LFQQ → EBOS : frontière France–Belgique/);
        assert.doesNotMatch(texte, /dégagement/);
    }
});

test('SERA.4001 d) 3) [R185] : alerte du planificateur et bandeau du dossier, une seule heure limite, au délai le plus long', async (t) => {
    avecDom(t);
    for (const texte of await alerteEtBandeau(deNuit([LFPN, LFLA]))) {
        assert.match(texte, /LFPN → LFLA : vol de nuit vers un autre terrain ou hors des abords/);
        assert.match(texte, /SERA\.4001 b\) 6\)\)\. Dépôt au moins 30 min avant le départ \(FRA\.4001 d\)\)\. Dépôt au plus tard le \d\d\/\d\d à 15h30Z, avant le premier départ\./);
    }
    for (const texte of await alerteEtBandeau(deNuit([LFPN, LFQQ, EBOS], { poses: [true, true] }))) {
        assert.match(texte, /LFPN → LFQQ : vol de nuit vers un autre terrain ou hors des abords/);
        assert.match(texte, /LFQQ → EBOS : frontière France–Belgique franchie \d+ min après le décollage, de nuit/);
        assert.match(texte, /Dépôt au moins 60 min avant le départ \(SERA\.4001 d\) 3\)\)\. Dépôt au plus tard le \d\d\/\d\d à 15h00Z, avant le premier départ\./);
        assert.doesNotMatch(texte, /30 min/);
    }
    for (const texte of await alerteEtBandeau(nav([LFQQ, EBOS]))) {
        assert.match(texte, /SERA\.4001 b\) 5\)\)\. Dépôt au moins 60 min avant le départ \(SERA\.4001 d\) 3\)\)\. Dépôt au plus tard le \d\d\/\d\d à 15h00Z, avant le premier départ\./);
        assert.doesNotMatch(texte, /nuit/);
    }
});

test('SERA.4001 d) 3) [R185] : sortie de France par la mer (Saint-Brieuc → Cherbourg par Jersey), délai de 60 min affiché de nuit, rien de jour', async (t) => {
    avecDom(t);
    const route = [['LFRT', 48.5378, -2.8544], ['LFRC', 49.6501, -1.4703]];
    for (const texte of await alerteEtBandeau(deNuit(route))) {
        assert.match(texte, /LFRT → LFRC : vol de nuit/);
        assert.match(texte, /Dépôt au moins 60 min avant le départ/);
    }
    assert.deepEqual(await alerteEtBandeau(nav(route)), ['', '']);
});

const horloge = (t, ms) => { const h = { ms }; t.mock.method(Date, 'now', () => h.ms); return h; };

test('SERA.4001 d) 3) [R185] : heure limite de dépôt avec son jour UTC, la veille quand elle passe minuit, FR et EN', async (t) => {
    avecDom(t);
    horloge(t, le(22, 20));
    for (const [heure, limite, jour] of [[0.25, '23h45Z', '22/12'], [0.5, '00h00Z', '23/12'], [1, '00h30Z', '23/12'], [23, '22h30Z', '22/12']]) {
        state.planDepartHour = heure;
        for (const texte of await alerteEtBandeau(deNuit([LFPN, LFLA]))) {
            assert.ok(texte.includes(`Dépôt au plus tard le ${jour} à ${limite}, avant le premier départ.`), texte);
        }
    }
    enAnglais(t);
    state.planDepartHour = 0.25;
    for (const texte of await alerteEtBandeau(deNuit([LFPN, LFLA]))) {
        assert.ok(texte.includes('File by 23h45Z on 22/12 at the latest, before the first departure.'), texte);
    }
});

test('SERA.4001 b) 6) [R185] : « Plan de vol déposé » reste coché le jour du départ, pas le lendemain', async (t) => {
    avecDom(t);
    t.after(() => { delete globalThis.sessionStorage; });
    const memoire = new Map();
    globalThis.sessionStorage = { getItem: (k) => memoire.get(k) ?? null, setItem: (k, v) => memoire.set(k, v), removeItem: (k) => memoire.delete(k) };
    const maintenant = horloge(t, le(22, 12));
    state._lastNavPlan = { plan: deNuit([LFPN, LFLA]) };
    const bandeau = async () => {
        const dossier = new Element('div');
        dossier.prepend = (n) => dossier.appendChild(n);
        await afficherBandeauDossier(dossier, 'nav');
        return dossier.querySelector('#ff-pdv') ?? dossier.children[0];
    };
    const premier = await bandeau();
    assert.ok(!premier.classList.contains('ff-pdv-ok'));
    premier.querySelector('.ff-pdv-depose').ecouteurs.change({ target: { checked: true } });
    assert.ok((await bandeau()).classList.contains('ff-pdv-ok'));
    maintenant.ms = le(23, 12);
    assert.ok(!(await bandeau()).classList.contains('ff-pdv-ok'));
});

test('SERA.4001 b) 6) [R185] : boucle de nuit à 11,5 km, une ligne d\'information sans rouge, rien dans le PDF ; de jour, rien', async (t) => {
    avecDom(t);
    const boucle = [LFQQ, ['WP1', LFQQ[1] + 0.1034, LFQQ[2]], LFQQ];
    const affiches = async (plan) => {
        const alerte = new Element('div'), dossier = new Element('div');
        dossier.prepend = (n) => dossier.appendChild(n);
        state._lastNavPlan = { plan };
        await afficherAlertePlanificateur(alerte, plan);
        await afficherBandeauDossier(dossier, 'nav');
        return [alerte, dossier].flatMap(e => e.children);
    };
    const nuit = deNuit(boucle);
    const infos = await affiches(nuit);
    assert.equal(infos.length, 2);
    for (const info of infos) {
        assert.equal(info.textContent, I18N.fr.pdvRegleNuit);
        assert.ok(info.classList.contains('fp-pdv-info') && !info.classList.contains('ff-pdv'));
        assert.equal(info.querySelector('button'), null);
    }
    assert.equal(await plandeVolPourPdf(nuit), null);
    assert.deepEqual(await affiches(nav(boucle)), []);
    for (const obligatoire of await affiches(deNuit([LFQQ, ['WP1', LFQQ[1] + 0.1034, LFQQ[2]], LFQQ, LFPN], { poses: [false, true, true] }))) {
        assert.match(obligatoire.textContent, /LFQQ → LFPN/);
        assert.ok(!obligatoire.classList.contains('fp-pdv-info'));
    }
    enAnglais(t);
    for (const info of await affiches(nuit)) assert.equal(info.textContent, I18N.en.pdvRegleNuit);
});

test('SERA.4001 b) 6) [R185] : sans heure de départ prévue, nuit jugée à l\'heure actuelle, délai affiché sans heure limite', async (t) => {
    avecDom(t);
    avecSoleil(t);
    state.planDepartHour = null;
    let maintenant = le(22, 12);
    t.mock.method(Date, 'now', () => maintenant);
    const plan = { ...nav([LFPN, LFLA], { temps: [40] }), nightSource: 'auto' };
    assert.deepEqual(await alerteEtBandeau(plan), ['', '']);
    maintenant = le(22, 18);
    for (const texte of await alerteEtBandeau(plan)) {
        assert.match(texte, /LFPN → LFLA : vol de nuit vers un autre terrain ou hors des abords/);
        assert.match(texte, /Dépôt au moins 30 min avant le départ \(FRA\.4001 d\)\)\./);
        assert.doesNotMatch(texte, /Dépôt au plus tard/);
    }
});
