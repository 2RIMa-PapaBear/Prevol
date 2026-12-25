import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Element } from './aide-dom.mjs';
import { I18N } from '../js/core.js';
import { CLES_SYNCHRO, PREFIXES_SYNCHRO, decider } from '../js/sync-core.js';
import { importerTout, ANCIENNES_ORIGINES, MSG } from '../js/demenagement.js';
import { pageDemenagement } from '../js/demenagement-ui.js';

const HTTPS = 'https://papabear56.pages-perso.free.fr';
const HTTP = 'http://papabear56.free.fr';
const VOL = { id: 1_700_000_000_000, startedAt: '2026-01-01T10:00:00Z', endedAt: '2026-01-01T11:00:00Z', flightStartT: null, pts: [{ t: 1_700_000_000_000, lat: 47, lon: -2 }] };

function stockage(init = {}) {
    const m = new Map(Object.entries(init));
    return {
        get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, clear: () => m.clear(),
        getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => m.delete(k),
        contenu: () => Object.fromEntries(m),
    };
}
function idbFactice() {
    const bases = new Map();
    const requete = (f) => { const r = {}; queueMicrotask(() => { r.result = f(); r.onsuccess?.(); }); return r; };
    return {
        bases,
        deleteDatabase: (nom) => requete(() => { bases.delete(nom); }),
        open(nom, version) {
            const r = {};
            queueMicrotask(() => {
                if (!bases.has(nom)) {
                    if (version === undefined) { r.transaction = { abort() { } }; r.onupgradeneeded?.(); r.onerror?.({}); return; }
                    const b = { version, stores: {} };
                    bases.set(nom, b);
                    r.result = {
                        createObjectStore(n, { keyPath } = {}) { b.stores[n] = { keyPath, lignes: new Map() }; return { createIndex() { } }; },
                        transaction() {
                            const tx = { objectStore: (n) => ({ put(v, k) { b.stores[n].lignes.set(b.stores[n].keyPath ? v[b.stores[n].keyPath] : k, v); } }) };
                            setTimeout(() => tx.oncomplete?.(), 0);
                            return tx;
                        },
                        close() { },
                    };
                    r.onupgradeneeded?.();
                }
                r.onsuccess?.();
            });
            return r;
        },
    };
}
const fenetre = (init) => ({ localStorage: stockage(init), indexedDB: idbFactice() });
const paquet = (ls, bases = []) => ({ v: 1, localStorage: ls, bases });
const baseVols = (valeurs, plus = {}) => ({ nom: 'mt-gps-test', version: 1, stores: [{ nom: 'vols', keyPath: 'id', index: [], cles: valeurs.map((_, i) => i), valeurs }], ...plus });

test('déménagement : le code de synchronisation n’est jamais repris depuis une adresse http', async () => {
    const envoi = { 'sync-code': 'CODE-FICTIF', 'sync-etat': '{"rev":9}', 'sync-vols-effaces': '[]', 'ac-fleet': '[]' };
    for (const origine of [...ANCIENNES_ORIGINES.filter(o => o.startsWith('http:')), undefined, null, '']) {
        const w = fenetre();
        await importerTout(w, paquet(envoi), origine);
        assert.deepEqual(w.localStorage.contenu(), { 'ac-fleet': '[]' }, String(origine));
    }
    const w = fenetre();
    await importerTout(w, paquet(envoi), HTTPS);
    assert.deepEqual(w.localStorage.contenu(), envoi, 'en https, le pilote garde sa synchronisation');
});

test('déménagement : le code déjà présent sur l’appareil survit au remplacement, sans son état de synchronisation', async () => {
    const ici = { 'sync-code': 'CODE-ICI', 'sync-etat': '{"rev":4}', 'ac-fleet': 'ACTUELLE' };
    for (const [origine, envoi, code] of [
        [HTTP, { 'ac-fleet': '[]' }, 'CODE-ICI'],
        [HTTP, { 'ac-fleet': '[]', 'sync-code': 'CODE-RECU', 'sync-etat': '{"rev":9}' }, 'CODE-ICI'],
        [HTTPS, { 'ac-fleet': '[]' }, 'CODE-ICI'],
        [HTTPS, { 'ac-fleet': '[]', 'sync-code': 'CODE-RECU' }, 'CODE-RECU'],
    ]) {
        const w = fenetre(ici);
        await importerTout(w, paquet(envoi), origine);
        assert.deepEqual(w.localStorage.contenu(), { 'ac-fleet': '[]', 'sync-code': code }, `${origine} ${Object.keys(envoi)}`);
    }
    assert.equal(decider({ etat: null, empreinteLocale: 'reprise', revServeur: 4, empreinteServeur: 'serveur' }), 'conflit', 'le pilote choisit au lancement suivant');
});

test('déménagement : une clé inconnue du paquet n’est pas écrite', async () => {
    const w = fenetre();
    await importerTout(w, paquet({ 'favorites': '["LFRV"]', 'cle-inconnue': 'x', 'test:favorites': '[]', 'prevol-azba-v1': '{}', 'metars-recents': '{}', 'collapse-meteo': '1', 'ac-wb-loads-ac_1': '{}' }), HTTPS);
    assert.deepEqual(w.localStorage.contenu(), { 'favorites': '["LFRV"]', 'collapse-meteo': '1', 'ac-wb-loads-ac_1': '{}' });
});

test('déménagement : vols et dossier rangés selon les bases de l’appli, pas selon le paquet', async () => {
    const w = fenetre();
    const pdf = new Blob(['%PDF-1.4'], { type: 'text/html' });
    await importerTout(w, paquet({}, [
        baseVols([VOL, { id: '"><b>x</b>', pts: [] }, { id: 5 }, null, 'x'], { version: 999 }),
        { nom: 'prevol-dossier', version: 7, stores: [
            { nom: 'dossier', keyPath: null, index: [], cles: ['courant', 'autre'], valeurs: [{ blob: pdf, title: 'Nav' }, { blob: pdf }] },
            { nom: 'piege', keyPath: null, index: [], cles: ['a'], valeurs: [1] }] },
    ]), HTTPS);
    const vols = w.indexedDB.bases.get('mt-gps-test'), dossier = w.indexedDB.bases.get('prevol-dossier');
    assert.deepEqual([vols.version, dossier.version], [1, 1], 'une autre version empêcherait l’appli d’ouvrir sa base');
    assert.deepEqual([...vols.stores.vols.lignes.values()], [VOL]);
    assert.deepEqual(Object.keys(dossier.stores), ['dossier']);
    assert.deepEqual([...dossier.stores.dossier.lignes.keys()], ['courant']);
    const range = dossier.stores.dossier.lignes.get('courant');
    assert.equal(range.blob.type, 'application/pdf');
    assert.equal(await range.blob.text(), '%PDF-1.4');
    assert.equal(range.title, 'Nav');
});

test('déménagement : un dossier sans PDF n’est pas repris', async () => {
    const w = fenetre();
    await importerTout(w, paquet({}, [{ nom: 'prevol-dossier', version: 1, stores: [{ nom: 'dossier', keyPath: null, index: [], cles: ['courant'], valeurs: [{ blob: 'x' }] }] }]), HTTPS);
    assert.equal(w.indexedDB.bases.get('prevol-dossier')?.stores.dossier.lignes.size ?? 0, 0);
});

const ABANDONNEES = ['night-mode-enabled', 'fp-leg2', 'prevol-demenage', 'compteur-etat', 'compteur-refus'];
const RETELECHARGEES = ['metars-recents', 'prevol-azba-v1', 'magvar-cache-v2', 'airport-tz'];

test('déménagement : toute clé de stockage de l’appli est reprise, ou écartée exprès', async () => {
    const cles = new Set([...CLES_SYNCHRO, ...PREFIXES_SYNCHRO.map(p => p + 'x')]);
    const dossier = new URL('../js/', import.meta.url);
    for (const f of fs.readdirSync(dossier).filter(n => n.endsWith('.js') && n !== 'config.local.js' && n !== 'canal-test.js')) {
        const src = fs.readFileSync(new URL(f, dossier), 'utf8');
        const constantes = new Map([...src.matchAll(/\bconst (\w+) = '([^']+)'/g)].map(m => [m[1], m[2]]));
        for (const [, objet, litteral, nom, suite] of src.matchAll(/(?:(\w+)\??\.|\)\??\.|\b)(?:getItem|setItem|removeItem|_readLs|_writeLs|_lireListe)\(\s*(?:'([^']+)'|([A-Za-z_]\w*))(\s*\+)?/g)) {
            const cle = litteral ?? constantes.get(nom);
            if (cle && objet !== 'sessionStorage') cles.add(suite ? cle + 'x' : cle);
        }
    }
    assert.ok(cles.size > 40, `${cles.size} clés trouvées dans le code`);
    const w = fenetre();
    await importerTout(w, paquet(Object.fromEntries([...cles].map(k => [k, '1']))), HTTPS);
    const oubliees = [...cles].filter(k => w.localStorage.getItem(k) === null && !ABANDONNEES.includes(k) && !RETELECHARGEES.includes(k));
    assert.deepEqual(oubliees, [], 'à ajouter à CLES_REPRISES (js/demenagement.js), ou à écarter dans ce test');
});

async function ouvrirPage({ local = {}, origine = HTTPS, contenu }) {
    const ecouteurs = {}, reponses = [], racine = new Element('main');
    const opener = { postMessage() { } };
    const w = fenetre(local);
    const avant = Object.fromEntries(['window', 'document', 'navigator'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
    const poser = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
    Object.assign(w, { opener, addEventListener: (n, f) => { ecouteurs[n] = f; } });
    poser('window', w);
    poser('navigator', { language: 'fr-FR' });
    poser('document', { documentElement: {}, createElement: (n) => new Element(n) });
    const boutons = () => [...racine.descendants()].filter(e => e.nom === 'button');
    const attendre = async (f) => { for (let i = 0; i < 200 && !f(); i++) await new Promise(r => setTimeout(r, 1)); };
    pageDemenagement(racine);
    await ecouteurs.message({ origin: origine, source: { ...opener, postMessage: (m) => reponses.push(m.type) }, data: { type: MSG.paquet, paquet: contenu } });
    const recu = ecouteurs.message({ origin: origine, source: opener, data: { type: MSG.paquet, paquet: contenu } });
    opener.postMessage = (m) => reponses.push(m.type);
    await recu;
    return {
        w, reponses, boutons, texte: () => racine.querySelector('[data-etat]').textContent,
        toucher: async (libelle) => { const b = boutons().find(x => x.textContent === libelle); assert.ok(b, libelle); await b.ecouteurs.click(); await attendre(() => reponses.length); },
        fermer: () => { for (const [k, d] of Object.entries(avant)) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k]; },
    };
}
const FR = I18N.fr;

test('page du déménagement : même sur un appareil vierge, rien n’est écrit sans l’accord du pilote', async () => {
    const p = await ouvrirPage({ origine: HTTP, contenu: paquet({ 'ac-fleet': 'PIEGEE', 'sync-code': 'CODE-FICTIF', 'inconnue': 'x' }) });
    try {
        assert.deepEqual(p.w.localStorage.contenu(), {});
        assert.deepEqual(p.reponses, []);
        assert.ok(p.texte().includes(HTTP), 'l’adresse d’origine est affichée');
        assert.match(p.texte(), /\b1 réglage/);
        assert.deepEqual(p.boutons().map(b => b.textContent), [FR.demAccepter, FR.demRefuser]);
        await p.toucher(FR.demRefuser);
        assert.deepEqual(p.w.localStorage.contenu(), {});
        assert.deepEqual(p.reponses, [MSG.refus]);
        assert.equal(p.texte(), FR.demAnnule);
    } finally { p.fermer(); }
});

test('page du déménagement : transfert accepté depuis https, code de synchronisation compris', async () => {
    const p = await ouvrirPage({ contenu: paquet({ 'ac-fleet': '[]', 'sync-code': 'MON-CODE' }, [baseVols([VOL])]) });
    try {
        assert.ok(p.texte().includes(HTTPS));
        assert.ok(!p.texte().includes(FR.demHttp));
        await p.toucher(FR.demAccepter);
        assert.deepEqual(p.w.localStorage.contenu(), { 'ac-fleet': '[]', 'sync-code': 'MON-CODE' });
        assert.equal(p.w.indexedDB.bases.get('mt-gps-test').stores.vols.lignes.size, 1);
        assert.deepEqual(p.reponses, [MSG.fait]);
        assert.equal(p.texte(), FR.demResultat.replace('{r}', 2).replace('{e}', 1));
    } finally { p.fermer(); }
});

test('page du déménagement : depuis http, le pilote sait que l’adresse n’est pas protégée et que son code n’a pas suivi', async () => {
    const p = await ouvrirPage({ origine: HTTP, contenu: paquet({ 'ac-fleet': '[]', 'sync-code': 'MON-CODE' }) });
    try {
        assert.ok(p.texte().includes(FR.demHttp));
        await p.toucher(FR.demAccepter);
        assert.deepEqual(p.w.localStorage.contenu(), { 'ac-fleet': '[]' });
        assert.ok(p.texte().includes(FR.demCodeIgnore));
        assert.ok(p.texte().includes(FR.demResultat.replace('{r}', 1).replace('{e}', 0)));
    } finally { p.fermer(); }
});

test('page du déménagement : données déjà présentes, remplacer ou garder', async () => {
    const contenu = paquet({ 'ac-fleet': 'NOUVELLE' });
    const garder = await ouvrirPage({ local: { 'ac-fleet': 'ACTUELLE' }, contenu });
    try {
        assert.ok(garder.texte().includes(HTTPS) && garder.texte().includes(FR.demConflit));
        assert.deepEqual(garder.boutons().map(b => b.textContent), [FR.demRemplacer, FR.demGarder]);
        await garder.toucher(FR.demGarder);
        assert.deepEqual(garder.w.localStorage.contenu(), { 'ac-fleet': 'ACTUELLE' });
        assert.deepEqual(garder.reponses, [MSG.refus]);
    } finally { garder.fermer(); }
    const remplacer = await ouvrirPage({ local: { 'ac-fleet': 'ACTUELLE' }, contenu });
    try {
        await remplacer.toucher(FR.demRemplacer);
        assert.deepEqual(remplacer.w.localStorage.contenu(), { 'ac-fleet': 'NOUVELLE' });
    } finally { remplacer.fermer(); }
    const avecCode = await ouvrirPage({ origine: HTTP, local: { 'ac-fleet': 'ACTUELLE', 'sync-code': 'CODE-ICI' }, contenu: paquet({ 'ac-fleet': 'NOUVELLE', 'sync-code': 'CODE-RECU' }) });
    try {
        await avecCode.toucher(FR.demRemplacer);
        assert.deepEqual(avecCode.w.localStorage.contenu(), { 'ac-fleet': 'NOUVELLE', 'sync-code': 'CODE-ICI' });
        assert.ok(!avecCode.texte().includes(FR.demCodeIgnore), 'le code est toujours là : rien à ressaisir');
    } finally { avecCode.fermer(); }
});

test('déménagement : textes en français et en anglais', () => {
    for (const k of ['demConfirmer', 'demAccepter', 'demRefuser', 'demHttp', 'demCodeIgnore']) for (const l of ['fr', 'en']) assert.ok(I18N[l][k], `${l}.${k}`);
    for (const l of ['fr', 'en']) for (const v of ['{o}', '{r}', '{e}']) assert.ok(I18N[l].demConfirmer.includes(v), `${l} ${v}`);
});
