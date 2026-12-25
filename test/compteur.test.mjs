import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
    ATTENTE_MAX, FIDELITE_MOIS, appareilCompte, envoiTermine, envoiValide, jourUtc, jourValide, lireEtat, lundiDe, moisEcoules, noterUtilisation, premierDuMois, retirerEnvoyes,
} from '../js/compteur-core.js';
import { ENVOIS_PAR_JOUR, lignesACompter, lignesFidelite, limiteConservation, traiterCompteur } from '../serveur/compteur.mjs';
import { initChoixCompteur, textesChoix } from '../js/compteur-page.js';
import { onRequest } from '../functions/compteur.js';
import { messageErreur, regrouper, texteFidelite, texteRapport } from '../scripts/compteur.mjs';

const SCHEMA = fs.readFileSync(new URL('../serveur/sync-schema.sql', import.meta.url), 'utf8');
const MIDI = Date.UTC(2026, 11, 25, 12);
const VIDE = { jour: null, arrivee: null, attente: [] };
const envoi = (jour, plus = {}) => ({ jour, semaine: false, mois: false, installee: false, arrivee: null, ...plus });

function baseD1({ schema = SCHEMA } = {}) {
    const sql = new DatabaseSync(':memory:');
    sql.exec(schema);
    class Requete {
        constructor(q, p = []) { this.q = q; this.p = p; }
        bind(...p) { return new Requete(this.q, p); }
        async all() { return { results: sql.prepare(this.q).all(...this.p) }; }
        run() { return sql.prepare(this.q).run(...this.p); }
    }
    return {
        sql,
        prepare: (q) => new Requete(q),
        async batch(requetes) {
            sql.exec('BEGIN');
            try { const r = requetes.map(q => q.run()); sql.exec('COMMIT'); return r; } catch (e) { sql.exec('ROLLBACK'); throw e; }
        },
    };
}
const requete = (corps, { methode = 'POST', origine = 'https://prevol-vfr.fr', adresse = '10.0.0.1' } = {}) => {
    const headers = { 'CF-Connecting-IP': adresse };
    if (origine) headers.Origin = origine;
    return new Request('https://prevol-vfr.fr/compteur', {
        method: methode, headers, body: methode === 'POST' ? (typeof corps === 'string' ? corps : JSON.stringify(corps)) : undefined,
    });
};
const poster = async (db, envois, options = {}) => (await traiterCompteur(requete({ envois }, options), db, { maintenant: () => options.ms ?? MIDI })).status;
const totaux = (db) => Object.fromEntries(db.sql.prepare('SELECT type, debut, mode, n FROM compteur ORDER BY type, debut, mode').all()
    .map(l => [`${l.type} ${l.debut} ${l.mode}`, l.n]));

test('compteur : jour, lundi et premier du mois en UTC', () => {
    assert.equal(jourUtc(Date.UTC(2026, 11, 25, 23, 59)), '2026-12-25');
    assert.equal(lundiDe('2026-12-25'), '2026-12-21');
    assert.equal(lundiDe('2026-12-21'), '2026-12-21');
    assert.equal(lundiDe('2026-12-27'), '2026-12-21');
    assert.equal(lundiDe('2027-01-01'), '2026-12-28');
    assert.equal(premierDuMois('2026-12-25'), '2026-12-01');
    assert.deepEqual(['2026-12-25', '2026-02-30', '2026-13-01', '25/12/2026', null].map(jourValide), [true, false, false, false, false]);
});

test('compteur : un appareil compte une fois par jour, par semaine et par mois', () => {
    let etat = noterUtilisation(VIDE, '2026-12-25', true);
    assert.deepEqual(etat.attente, [envoi('2026-12-25', { semaine: true, mois: true, installee: true, arrivee: '2026-12-01' })]);
    assert.equal(noterUtilisation(etat, '2026-12-25', true), etat);
    etat = noterUtilisation(etat, '2026-12-26', false);
    assert.deepEqual(etat.attente[1], envoi('2026-12-26'));
    etat = noterUtilisation(etat, '2026-12-28', false);
    assert.deepEqual(etat.attente[2], envoi('2026-12-28', { semaine: true }));
    etat = noterUtilisation(etat, '2027-01-01', false);
    assert.deepEqual(etat.attente[3], envoi('2027-01-01', { mois: true, arrivee: '2026-12-01' }));
});

test('compteur : le mois d’arrivée part une fois par mois et s’oublie après 12 mois', () => {
    assert.deepEqual([moisEcoules('2026-12-01', '2026-12-31'), moisEcoules('2026-12-01', '2027-03-01')], [0, 3]);
    let etat = noterUtilisation(VIDE, '2026-12-25', false);
    const envoyees = [];
    for (let m = 0; m <= FIDELITE_MOIS + 1; m++) {
        etat = noterUtilisation(etat, jourUtc(Date.UTC(2027, m, 10)), false);
        envoyees.push(etat.attente.at(-1).arrivee);
    }
    assert.deepEqual(envoyees.slice(0, FIDELITE_MOIS), Array(FIDELITE_MOIS).fill('2026-12-01'));
    assert.deepEqual([envoyees[FIDELITE_MOIS], envoyees[FIDELITE_MOIS + 1], etat.arrivee], [null, null, null]);
});

test('compteur : après un refus levé, l’appareil ne passe pas pour un nouveau venu', () => {
    const etat = noterUtilisation({ jour: '2026-12-25', arrivee: null, attente: [] }, '2027-01-02', false);
    assert.deepEqual([etat.attente[0].mois, etat.attente[0].arrivee, etat.arrivee], [true, null, null]);
});

test('compteur : un mois d’arrivée impossible est refusé', () => {
    const avec = (arrivee, mois = true) => envoiValide(envoi('2026-12-25', { mois, arrivee }));
    assert.deepEqual([avec('2026-12-01'), avec('2025-12-01'), avec(null)], [true, true, true]);
    assert.deepEqual([avec('2025-11-01'), avec('2027-01-01'), avec('2026-12-02'), avec('x'), avec(undefined), avec('2026-12-01', false)], Array(6).fill(false));
});

test('compteur : les jours hors ligne restent en attente, dans la limite prévue', () => {
    let etat = VIDE;
    for (let i = 0; i < ATTENTE_MAX + 5; i++) etat = noterUtilisation(etat, jourUtc(MIDI + i * 86400000), false);
    assert.equal(etat.attente.length, ATTENTE_MAX);
    const reste = retirerEnvoyes(etat, etat.attente.slice(0, -1));
    assert.deepEqual([reste.attente.length, reste.jour], [1, etat.jour]);
});

test('compteur : un état illisible repart de zéro et les réponses décident du renvoi', () => {
    for (const brut of [null, '', '{', '[]', '{"jour":"x","attente":[{"jour":"2026-12-25"}]}']) assert.deepEqual(lireEtat(brut), VIDE);
    const etat = noterUtilisation(VIDE, '2026-12-25', false);
    assert.deepEqual(lireEtat(JSON.stringify(etat)), etat);
    assert.deepEqual([200, 204, 400, 413].map(envoiTermine), [true, true, true, true]);
    assert.deepEqual([403, 404, 429, 500, 503].map(envoiTermine), [false, false, false, false, false]);
    assert.equal(envoiValide({ ...envoi('2026-12-25'), semaine: 1 }), false);
});

test('compteur : seule la prod compte, sans refus ni navigateur automatisé', () => {
    const prod = { protocol: 'https:', hostname: 'prevol-vfr.fr' };
    assert.equal(appareilCompte({ lieu: prod }), true);
    assert.equal(appareilCompte({ lieu: prod, refus: true }), false);
    assert.equal(appareilCompte({ lieu: prod, automate: true }), false);
    for (const hostname of ['localhost', 'prevol.localhost', 'test.prevol-vfr.pages.dev', 'papabear56.pages-perso.free.fr']) {
        assert.equal(appareilCompte({ lieu: { protocol: 'https:', hostname } }), false, hostname);
    }
});

test('compteur serveur : les totaux par période et par mode', async () => {
    const db = baseD1();
    assert.equal(await poster(db, [envoi('2026-12-25', { semaine: true, mois: true, installee: true })]), 204);
    assert.equal(await poster(db, [envoi('2026-12-25', { semaine: true, mois: true })], { adresse: '10.0.0.2' }), 204);
    assert.equal(await poster(db, [envoi('2026-12-24'), envoi('2026-12-25')], { adresse: '10.0.0.3' }), 204);
    assert.deepEqual(totaux(db), {
        'jour 2026-12-24 navigateur': 1, 'jour 2026-12-25 installee': 1, 'jour 2026-12-25 navigateur': 2,
        'mois 2026-12-01 installee': 1, 'mois 2026-12-01 navigateur': 1,
        'semaine 2026-12-21 installee': 1, 'semaine 2026-12-21 navigateur': 1,
    });
});

test('compteur serveur : la fidélité par mois d’arrivée', async () => {
    const db = baseD1();
    for (const adresse of ['10.0.0.1', '10.0.0.2']) await poster(db, [envoi('2026-12-25', { mois: true, arrivee: '2026-12-01' })], { adresse });
    await poster(db, [envoi('2026-12-25', { mois: true, arrivee: '2026-10-01' }), envoi('2026-12-24')], { adresse: '10.0.0.3' });
    assert.deepEqual(db.sql.prepare('SELECT arrivee, mois, n FROM fidelite ORDER BY arrivee').all().map(l => ({ ...l })),
        [{ arrivee: '2026-10-01', mois: '2026-12-01', n: 1 }, { arrivee: '2026-12-01', mois: '2026-12-01', n: 2 }]);
    assert.deepEqual(lignesFidelite([envoi('2026-12-25', { mois: true })], MIDI), []);
});

test('compteur serveur : rien n’identifie l’appareil dans la base', async () => {
    const db = baseD1();
    await poster(db, [envoi('2026-12-25')], { adresse: '192.0.2.77' });
    const contenu = JSON.stringify([db.sql.prepare('SELECT * FROM compteur').all(), db.sql.prepare('SELECT * FROM debit').all()]);
    assert.ok(!contenu.includes('192.0.2.77'));
    assert.deepEqual(db.sql.prepare('PRAGMA table_info(fidelite)').all().map(c => c.name), ['arrivee', 'mois', 'n']);
    assert.deepEqual(db.sql.prepare('PRAGMA table_info(compteur)').all().map(c => c.name), ['type', 'debut', 'mode', 'n']);
});

test('compteur serveur : dates impossibles ignorées, doublons d’un envoi comptés une fois', () => {
    const lignes = lignesACompter([envoi('2026-12-25'), envoi('2026-12-25'), envoi('2026-12-26'), envoi('2026-12-28'), envoi('2026-01-01')], MIDI);
    assert.deepEqual(lignes.map(l => l.debut), ['2026-12-25', '2026-12-26']);
});

test('compteur serveur : demandes refusées', async () => {
    const db = baseD1();
    const code = async (corps, options) => (await traiterCompteur(requete(corps, options), db, { maintenant: () => MIDI })).status;
    assert.equal(await code(undefined, { methode: 'GET' }), 405);
    assert.equal(await code({ envois: [envoi('2026-12-25')] }, { origine: 'https://ailleurs.example' }), 403);
    assert.equal(await code({ envois: [envoi('2026-12-25')] }, { origine: null }), 403);
    for (const corps of ['{', '{}', { envois: [] }, { envois: [{}] }, { envois: Array(ATTENTE_MAX + 1).fill(envoi('2026-12-25')) }]) assert.equal(await code(corps), 400);
    assert.equal(await code('x'.repeat(5000)), 413);
    assert.deepEqual(totaux(db), {});
});

test('compteur serveur : plafond du jour par connexion, levé le lendemain', async () => {
    const db = baseD1();
    for (let i = 0; i < ENVOIS_PAR_JOUR; i++) assert.equal(await poster(db, [envoi('2026-12-25')]), 204);
    assert.equal(await poster(db, [envoi('2026-12-25')]), 429);
    assert.equal(await poster(db, [envoi('2026-12-25')], { adresse: '10.0.0.2' }), 204);
    assert.equal(await poster(db, [envoi('2026-12-26')], { ms: MIDI + 86400000 }), 204);
    assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM debit').get().n, 1);
});

test('compteur serveur : 25 mois de conservation', async () => {
    assert.equal(limiteConservation(MIDI), '2024-11-01');
    const db = baseD1();
    db.sql.exec("INSERT INTO compteur VALUES ('mois', '2024-10-01', 'navigateur', 9), ('mois', '2024-11-01', 'navigateur', 4)");
    db.sql.exec("INSERT INTO fidelite VALUES ('2024-10-01', '2024-10-01', 9), ('2024-10-01', '2024-11-01', 4)");
    await poster(db, [envoi('2026-12-25')]);
    assert.deepEqual(db.sql.prepare('SELECT n FROM fidelite').all().map(l => l.n), [4]);
    assert.deepEqual(totaux(db), { 'jour 2026-12-25 navigateur': 1, 'mois 2024-11-01 navigateur': 4 });
});

test('compteur serveur : base sans table, l’appareil garde son envoi pour plus tard', async (t) => {
    t.mock.method(console, 'error', () => {});
    const code = await poster(baseD1({ schema: 'CREATE TABLE debit (ip TEXT, minute INTEGER, n INTEGER, PRIMARY KEY (ip, minute))' }), [envoi('2026-12-25')]);
    assert.equal(code, 503);
    assert.equal(envoiTermine(code), false);
});

test('compteur : la fonction Pages écrit dans la base de synchronisation', async () => {
    const db = baseD1();
    const jour = jourUtc(Date.now());
    const res = await onRequest({ request: requete({ envois: [envoi(jour)] }), env: { SYNC: db } });
    assert.equal(res.status, 204);
    assert.deepEqual(totaux(db), { [`jour ${jour} navigateur`]: 1 });
});

test('compteur : rapport en ligne de commande', () => {
    const lignes = [
        { type: 'mois', debut: '2026-11-01', mode: 'navigateur', n: 5 }, { type: 'mois', debut: '2026-12-01', mode: 'installee', n: 30 },
        { type: 'mois', debut: '2026-12-01', mode: 'navigateur', n: 12 }, { type: 'jour', debut: '2026-12-25', mode: 'installee', n: 3 },
    ];
    assert.deepEqual(regrouper(lignes).mois[0], { debut: '2026-12-01', installee: 30, navigateur: 12, total: 42 });
    assert.match(texteRapport(lignes), /12\/2026\s+42\s+30\s+12\n11\/2026\s+5\s+0\s+5/);
    assert.equal(texteRapport([]), 'Aucun appareil compté pour le moment.');
    assert.match(messageErreur('no such table: compteur: SQLITE_ERROR'), /sync-schema\.sql/);
    assert.match(messageErreur('Authentication error'), /Lecture impossible : Authentication error/);
});

test('compteur : la fidélité en pourcentage, un tiret pour les mois à venir', () => {
    const lignes = [
        { arrivee: '2026-10-01', mois: '2026-10-01', n: 40 }, { arrivee: '2026-10-01', mois: '2026-12-01', n: 25 },
        { arrivee: '2026-12-01', mois: '2026-12-01', n: 8 },
    ];
    const texte = texteFidelite(lignes, '2026-12-25');
    assert.match(texte, /10\/2026\s+40\s+0 %\s+63 %(\s+-){6}\n/);
    assert.match(texte, /12\/2026\s+8(\s+-){8}\n/);
    assert.equal(texteFidelite([], '2026-12-25'), '');
    assert.ok(texteRapport([{ type: 'jour', debut: '2026-12-25', mode: 'installee', n: 3 }], lignes, '2026-12-25').includes(texte));
});

test('compteur : les pages de confidentialité décrivent le comptage et ne promettent plus l’inverse', () => {
    const lire = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    const fr = lire('confidentialite.html'), en = lire('en/confidentialite.html');
    assert.match(fr, /<h2 id="comptage">Comptage anonyme des appareils<\/h2>/);
    assert.match(en, /<h2 id="count">Anonymous device count<\/h2>/);
    assert.match(fr, /mois\s+de votre première utilisation/);
    assert.match(en, /month of your first use/);
    assert.doesNotMatch(fr, /pas d'outil de mesure d'audience|ni traceur/);
    assert.doesNotMatch(en, /no audience measurement tool|no tracker/);
    for (const page of [fr, en]) {
        assert.match(page, /<button[^>]+id="compteur-choix"/);
        assert.match(page, /id="compteur-etat" role="status"/);
        assert.match(page, /<script type="module" src="(\.\.\/)?js\/compteur-page\.js/);
    }
});

async function appli(t, { hote = 'prevol-vfr.fr', installee = false } = {}) {
    const m = new Map();
    const page = new EventTarget(), fenetre = new EventTarget();
    page.getElementById = () => null;
    fenetre.matchMedia = () => ({ matches: installee });
    const a = { envois: [], statut: 204, ms: MIDI, stockage: m };
    const poser = (nom, value) => {
        const avant = Object.getOwnPropertyDescriptor(globalThis, nom);
        Object.defineProperty(globalThis, nom, { value, configurable: true, writable: true });
        t.after(() => (avant ? Object.defineProperty(globalThis, nom, avant) : delete globalThis[nom]));
    };
    poser('document', page);
    poser('window', fenetre);
    poser('navigator', { webdriver: false });
    poser('localStorage', { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) });
    poser('fetch', async (url, o) => {
        a.envois.push({ url, ...JSON.parse(o.body) });
        if (!a.statut) throw new TypeError('hors ligne');
        return new Response(null, { status: a.statut });
    });
    const ui = await import('../js/compteur-ui.js');
    const attendre = () => new Promise(r => setImmediate(() => setImmediate(r)));
    a.ui = ui;
    a.geste = async (type = 'pointerdown', vrai = true) => {
        const e = new Event(type);
        const vu = new Proxy(e, { get: (o, k) => (k === 'isTrusted' ? vrai : k === 'target' ? null : Reflect.get(o, k, o)) });
        for (const f of a.gestes[type] ?? []) f(vu);
        await attendre();
    };
    a.gestes = {};
    page.addEventListener = (type, f) => { (a.gestes[type] ??= []).push(f); };
    a.reseau = async () => { fenetre.dispatchEvent(new Event('online')); await attendre(); };
    a.etat = () => JSON.parse(m.get('compteur-etat') ?? 'null');
    ui.initCompteur({ lieu: { protocol: 'https:', hostname: hote }, maintenant: () => a.ms });
    return a;
}

test('compteur appli : rien au chargement, un seul envoi par jour au premier vrai geste', async (t) => {
    const a = await appli(t, { installee: true });
    assert.deepEqual([a.envois.length, a.etat()], [0, null]);
    await a.geste('pointerdown', false);
    assert.equal(a.envois.length, 0);
    await a.geste('wheel');
    await a.geste('keydown');
    assert.deepEqual(a.envois, [{ url: 'compteur', envois: [envoi('2026-12-25', { semaine: true, mois: true, installee: true, arrivee: '2026-12-01' })] }]);
    assert.deepEqual(a.etat(), { jour: '2026-12-25', arrivee: '2026-12-01', attente: [] });
    a.ms += 86400000;
    await a.geste();
    assert.deepEqual(a.envois[1].envois, [envoi('2026-12-26', { installee: true })]);
});

test('compteur appli : hors ligne ou serveur en panne, l’envoi repart au retour du réseau', async (t) => {
    const a = await appli(t);
    a.statut = 0;
    await a.geste();
    assert.equal(a.etat().attente.length, 1);
    a.statut = 503;
    await a.reseau();
    assert.equal(a.etat().attente.length, 1);
    a.statut = 204;
    await a.reseau();
    assert.deepEqual([a.envois.length, a.etat().attente], [3, []]);
    await a.reseau();
    assert.equal(a.envois.length, 3);
});

test('compteur appli : refuser arrête tout, revenir ne recompte pas le jour même', async (t) => {
    const a = await appli(t);
    t.mock.timers.enable({ apis: ['Date'], now: MIDI });
    const ecouteurs = [];
    const bouton = { addEventListener: (_, f) => ecouteurs.push(f) }, etat = {};
    initChoixCompteur({ documentElement: { lang: 'fr' }, getElementById: (id) => (id === 'compteur-choix' ? bouton : etat) });
    assert.deepEqual([bouton.textContent, etat.textContent], ['Ne pas compter cet appareil', 'Cet appareil est compté.']);
    await a.geste();
    ecouteurs[0]();
    assert.deepEqual([a.ui.comptageRefuse(), a.etat(), bouton.textContent, etat.textContent], [true, null, 'Compter à nouveau cet appareil', 'Cet appareil n’est pas compté.']);
    a.ms += 86400000;
    t.mock.timers.setTime(a.ms);
    await a.geste();
    await a.reseau();
    assert.equal(a.envois.length, 1);
    ecouteurs[0]();
    await a.geste();
    assert.deepEqual([a.envois.length, a.ui.comptageRefuse(), a.etat()], [1, false, { jour: '2026-12-26', arrivee: null, attente: [] }]);
});

test('compteur : le choix en français et en anglais, sans effet sur une page sans bouton', () => {
    assert.deepEqual(textesChoix('en', false), { bouton: 'Leave this device out', etat: 'This device is counted.' });
    assert.deepEqual(textesChoix('en', true), { bouton: 'Count this device again', etat: 'This device is not counted.' });
    assert.deepEqual(textesChoix('de', true), textesChoix('fr', true));
    assert.doesNotThrow(() => initChoixCompteur({ getElementById: () => null }));
});

test('compteur appli : rien n’est envoyé hors de la prod', async (t) => {
    const a = await appli(t, { hote: 'localhost' });
    await a.geste();
    await a.reseau();
    assert.deepEqual([a.envois.length, a.etat()], [0, null]);
});
