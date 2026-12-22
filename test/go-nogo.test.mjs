import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { xwindThresholds, sortReasons, verdictDesRaisons, splitReason, phraseVerdict, contexteEspaceAerien, libelleDepliage, RAISONS_VISIBLES } from '../js/go-nogo.js';

describe('phraseVerdict (annonce lecteur d\'écran : verdict et titres, sans détails)', () => {
    const r = (level, text) => ({ level, text });
    test('NO-GO : compte des raisons et des bloquantes, titres seuls', () => {
        const res = { verdict: 'NO-GO', reasons: [r('danger', 'Conditions IMC — sous les minima VMC'), r('caution', 'Plafond bas: 1300 ft')] };
        assert.equal(phraseVerdict(res, true), 'Verdict NO-GO : 2 raisons, dont 1 bloquante. Conditions IMC, Plafond bas: 1300 ft.');
        assert.equal(phraseVerdict(res, false), 'Verdict NO-GO: 2 reasons, 1 blocking. Conditions IMC, Plafond bas: 1300 ft.');
    });
    test('PRUDENCE en français, CAUTION en anglais, singulier sans bloquante', () => {
        const res = { verdict: 'CAUTION', reasons: [r('caution', 'Zone R 278 sur le terrain — vérifier l’activité')] };
        assert.equal(phraseVerdict(res, true), 'Verdict PRUDENCE : 1 raison. Zone R 278 sur le terrain.');
        assert.equal(phraseVerdict(res, false), 'Verdict CAUTION: 1 reason. Zone R 278 sur le terrain.');
    });
    test('GO sans raison, ou verdict absent', () => {
        assert.equal(phraseVerdict({ verdict: 'GO', reasons: [] }, true), 'Verdict GO.');
        assert.equal(phraseVerdict(null), '');
    });
});

describe('splitReason (bandeau GO/NO-GO : titre en couleur, détail atténué)', () => {
    test('coupe au premier tiret long : titre court, détail complet', () => {
        assert.deepEqual(
            splitReason('Conditions IMC — sous les minima VMC (SIV NANTES 1) (SERA.5005)'),
            { titre: 'Conditions IMC', detail: 'sous les minima VMC (SIV NANTES 1) (SERA.5005)' });
    });

    test('seul le premier tiret long coupe : les suivants restent dans le détail', () => {
        const r = splitReason('PISTE LIMITATIVE (décollage) — 50 ft corrigé 881 m — pleins gaz sur freins');
        assert.equal(r.titre, 'PISTE LIMITATIVE (décollage)');
        assert.equal(r.detail, '50 ft corrigé 881 m — pleins gaz sur freins');
    });

    test('sans tiret long : tout reste en titre, détail vide', () => {
        assert.deepEqual(splitReason('Plafond critique: 200 ft'), { titre: 'Plafond critique: 200 ft', detail: '' });
        // Un trait d'union ou un tiret moyen ne coupent pas.
        assert.equal(splitReason('Vent 10–15 kt - rafales').detail, '');
    });

    test('titre de plus de 70 caractères : pas de coupe, le motif se lit d\'un bloc', () => {
        const long = 'x'.repeat(71);
        assert.deepEqual(splitReason(`${long} — détail`), { titre: `${long} — détail`, detail: '' });
        const juste = 'x'.repeat(70);
        assert.deepEqual(splitReason(`${juste} — détail`), { titre: juste, detail: 'détail' });
    });

    test('tiret long en tête de texte : pas de titre vide', () => {
        assert.deepEqual(splitReason(' — détail seul'), { titre: ' — détail seul', detail: '' });
    });

    test('entrée absente ou non textuelle : chaîne vide ou convertie, sans erreur', () => {
        assert.deepEqual(splitReason(undefined), { titre: '', detail: '' });
        assert.deepEqual(splitReason(null), { titre: '', detail: '' });
        assert.deepEqual(splitReason(42), { titre: '42', detail: '' });
    });
});

describe('verdictDesRaisons [R169] : le verdict ne vient que des raisons', () => {
    const r = (...niveaux) => niveaux.map(level => ({ level, text: level }));
    test('aucune raison = GO', () => {
        assert.equal(verdictDesRaisons([]), 'GO');
    });
    test('une seule raison bloquante suffit pour NO-GO, où qu’elle soit', () => {
        for (const liste of [r('danger'), r('danger', 'caution'), r('caution', 'caution', 'danger')]) assert.equal(verdictDesRaisons(liste), 'NO-GO');
    });
    test('toute autre raison donne PRUDENCE, même d’un niveau imprévu : jamais un GO avec une raison', () => {
        for (const liste of [r('caution'), r('caution', 'caution'), r('warning'), r(undefined)]) assert.equal(verdictDesRaisons(liste), 'CAUTION');
    });
});

describe('sortReasons (verdict unifié : bloquants en tête)', () => {
    test('danger avant caution, ordre d\'origine conservé à gravité égale', () => {
        const r = [
            { level: 'caution', text: 'a' },
            { level: 'danger', text: 'b' },
            { level: 'caution', text: 'c' },
            { level: 'danger', text: 'd' },
        ];
        assert.deepEqual(sortReasons(r).map(x => x.text), ['b', 'd', 'a', 'c']);
        assert.deepEqual(r.map(x => x.text), ['a', 'b', 'c', 'd'], 'tableau d\'origine intact');
    });
});

describe('xwindThresholds (A3 : limite traversier par avion)', () => {
    test('Manuel de vol [R37] : sans limite avion → seuils génériques école 12/15 kt', () => {
        assert.deepEqual(xwindThresholds(null), { limit: null, caution: 12, danger: 15 });
        assert.deepEqual(xwindThresholds(undefined), { limit: null, caution: 12, danger: 15 });
    });

    test('limite avion 12 kt : PRUDENCE à 80 % (9.6 → 10), NO-GO à la limite', () => {
        const t = xwindThresholds(12);
        assert.equal(t.limit, 12);
        assert.equal(t.caution, Math.min(12, Math.round(9.6)));
        assert.equal(t.danger, 12);
    });

    test('limite basse 8 kt : PRUDENCE dès 6 kt (80 % de la limite < seuil école)', () => {
        const t = xwindThresholds(8);
        assert.equal(t.caution, 6);
        assert.equal(t.danger, 8);
    });

    test('limite haute 25 kt : PRUDENCE reste plafonnée à 12 kt, NO-GO à 25', () => {
        const t = xwindThresholds(25);
        assert.equal(t.caution, 12);
        assert.equal(t.danger, 25);
    });
});

describe('Contexte d\'espace aérien : la nuit suit l\'heure, pas l\'instant du chargement', () => {
    test('SERA.5005 c) : chargé de jour, le contexte passe à la nuit après le coucher du soleil', () => {
        const avant = globalThis.SunCalc;
        const h = (hh, mm) => new Date(Date.UTC(2026, 11, 5, hh, mm));
        globalThis.SunCalc = { getTimes: () => ({ sunrise: h(7, 30), sunset: h(15, 55), dawn: h(6, 55), dusk: h(16, 35) }) };
        try {
        let t = Date.UTC(2026, 11, 5, 12, 0);
        const ctx = contexteEspaceAerien({ controlled: false }, 48.85, 2.35, () => new Date(t));
        assert.equal(ctx.isNight, false);
        t = Date.UTC(2026, 11, 5, 22, 0);
        assert.equal(ctx.isNight, true);
        assert.equal({ ...ctx }.isNight, true);
        } finally { globalThis.SunCalc = avant; }
    });
});

describe('verdict en bandeau : bouton de dépliage', () => {
    test('trois raisons visibles, les autres comptées', () => {
        assert.equal(RAISONS_VISIBLES, 3);
        assert.equal(libelleDepliage(4, false, false), '+1 autre · détails');
        assert.equal(libelleDepliage(9, true, false), '+6 autres · détails');
        assert.equal(libelleDepliage(9, true, false, false), '+6 more · details');
    });
    test('toutes visibles : « Détails » seulement s\'il y a des lignes de détail', () => {
        assert.equal(libelleDepliage(3, true, false), 'Détails');
        assert.equal(libelleDepliage(2, true, false, false), 'Details');
        assert.equal(libelleDepliage(3, false, false), null);
        assert.equal(libelleDepliage(0, false, false), null);
    });
    test('déplié : « Replier »', () => {
        assert.equal(libelleDepliage(9, true, true), 'Replier');
        assert.equal(libelleDepliage(9, true, true, false), 'Collapse');
    });
});

describe('verdict affiché en même temps que la rose des vents', () => {
    const FONCTIONS = ['renderGoNoGo', 'refreshPressureTrend', 'refreshSigmet', 'refreshFreezingLevel', 'refreshAirspaceCtx'];
    test('l\'appli prend le verdict et ses données dans go-nogo.js, chargé au démarrage', () => {
        const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
        const noms = app.match(/^import \{([^}]*)\} from '\.\/go-nogo\.js';/m)?.[1].split(',').map(n => n.trim()) ?? [];
        for (const f of FONCTIONS) assert.ok(noms.includes(f), `${f} n'est pas importée directement`);
    });
    test('aucune de ces fonctions n\'attend le groupe des modules différés', async () => {
        const differes = await import('../js/modules-lourds.js');
        for (const f of FONCTIONS) assert.equal(differes[f], undefined, `${f} est encore différée`);
    });
});

describe('attente de la météo au lancement', () => {
    const lire = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    test('Sup AIP, carte et pied de page : cachés avec le reste, puis visibles seuls au bout de 4 s', () => {
        const css = lire('css/style.css');
        const regle = css.match(/^body\.attente-meteo :is\(#sup-panel, #regional-map-panel, \.footer-wrap\) \{([^}]*)\}/m)?.[1] ?? '';
        assert.match(regle, /visibility: hidden;/);
        assert.match(regle, /animation: attente-finie 0s 4s forwards;/);
        assert.match(css, /@keyframes attente-finie \{ to \{ visibility: visible; \} \}/);
        const page = lire('index.html') + lire('js/sup-sia.js');
        for (const repere of ["_panel.id = 'sup-panel'", 'id="regional-map-panel"', 'class="footer-wrap"']) assert.ok(page.includes(repere), repere);
    });
    test('recherche en échec : le message d\'erreur s\'affiche tout de suite', () => {
        const app = lire('js/app.js');
        for (const message of ['textarea.value = `${detail} (${codeDemandeInitial})`;', 'textarea.value = tr.errZone;', 'textarea.value = tr.errDb;']) {
            const i = app.indexOf(message);
            assert.ok(i > 0, message);
            assert.match(app.slice(i, i + 300), /nettoyerUI\(\);\s*finAttenteMeteo\(\);\s*hideFlightWindow\(\);/, message);
        }
    });
});
