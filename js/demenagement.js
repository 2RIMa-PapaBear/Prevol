export const NOUVELLE_ORIGINE = 'https://prevol-vfr.fr';
export const ANCIENNES_ORIGINES = ['https://papabear56.pages-perso.free.fr', 'http://papabear56.free.fr', 'http://www.papabear56.free.fr'];
export const DEMENAGEMENT_OUVERT = true;
const BASES = {
    'mt-gps-test': { store: 'vols', keyPath: 'id', retenir: (v) => (Number.isFinite(v?.id) && Array.isArray(v.pts) ? v : null) },
    'prevol-dossier': {
        store: 'dossier', keyPath: null,
        retenir: (v, cle) => (cle === 'courant' && v?.blob instanceof Blob ? { ...v, blob: new Blob([v.blob], { type: 'application/pdf' }) } : null),
    },
};
export const BASES_UTILISATEUR = Object.keys(BASES);
const CLES_LIEES_AU_CODE = ['sync-code', 'sync-etat', 'sync-vols-effaces'];
const CLES_REPRISES = new Set([
    ...CLES_LIEES_AU_CODE,
    'ac-fleet', 'ac-active-id', 'ac-fiches-ignorees', 'ac-takeoff-ref', 'ac-wt9-poh2021', 'ac-wt9-atterrissage-poh2021',
    'favorites', 'startup-favorite', 'search-history', 'last-icao', 'route-saisie', 'mt-route-alts', 'vac-consulted',
    'prevol-lang', 'theme-mode', 'theme-chosen', 'cockpit-mode', 'flight-mode', 'panel-order-v1', 'prevol-editor-replie',
    'mt-basemap', 'mt-notam-radius', 'mt-gps-rotation', 'carte-jauge-altitude', 'map-route-panel-replie', 'rm-rayon-local',
    'pilote-qualif-nuit', 'wb-local-min', 'density-altitude-threshold', 'metar-alert-thresholds', 'watchdog-settings',
]);
const PREFIXES_REPRIS = ['collapse-', 'ac-perf-', 'ac-wb-loads-', 'prevol-pdv-avion:'];
export const CLE_DEMENAGE = 'prevol-demenage';
export const PAGE_ACCUEIL = '/demenagement.html';
export const MSG = { pret: 'prevol-demenagement-pret', paquet: 'prevol-demenagement-paquet', fait: 'prevol-demenagement-fait', refus: 'prevol-demenagement-refus' };

export const estAncienneOrigine = (origine) => ANCIENNES_ORIGINES.includes(origine);

export function doitDemenager(lieu, ouvert = DEMENAGEMENT_OUVERT) {
    return !!ouvert && estAncienneOrigine(lieu.origin) && !/^\/test(\/|$)/.test(lieu.pathname);
}

export const SERVEUR_SYNCHRO = 'sync/sync.php';

export function urlSynchro(lieu, ouvert = DEMENAGEMENT_OUVERT) {
    return lieu && doitDemenager(lieu, ouvert) ? `${NOUVELLE_ORIGINE}/${SERVEUR_SYNCHRO}` : SERVEUR_SYNCHRO;
}

export function cibleNouvelle(lieu) {
    return NOUVELLE_ORIGINE + lieu.pathname + lieu.search + lieu.hash;
}

export function clesAEmporter(paires) {
    const sortie = {};
    for (const [k, v] of paires) if (typeof k === 'string' && !k.startsWith('test:') && k !== CLE_DEMENAGE && typeof v === 'string') sortie[k] = v;
    return sortie;
}

const objetSimple = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

export function paquetValide(p) {
    if (!objetSimple(p) || p.v !== 1 || !objetSimple(p.localStorage) || !Array.isArray(p.bases)) return false;
    if (!Object.values(p.localStorage).every(v => typeof v === 'string')) return false;
    return p.bases.every(b => objetSimple(b) && BASES_UTILISATEUR.includes(b.nom)
        && Number.isInteger(b.version) && b.version >= 1 && Array.isArray(b.stores)
        && b.stores.every(s => objetSimple(s) && typeof s.nom === 'string' && Array.isArray(s.cles) && Array.isArray(s.valeurs)
            && s.cles.length === s.valeurs.length && Array.isArray(s.index ?? [])));
}

export function paquetRetenu(p, origine) {
    const chiffree = typeof origine === 'string' && origine.startsWith('https://');
    const admise = (k) => (CLES_REPRISES.has(k) || PREFIXES_REPRIS.some(x => k.startsWith(x))) && (chiffree || !CLES_LIEES_AU_CODE.includes(k));
    const bases = p.bases.map((b) => {
        const { store, keyPath, retenir } = BASES[b.nom];
        const s = b.stores.find(x => x.nom === store);
        const lignes = (s?.valeurs ?? []).map((v, i) => [s.cles[i], retenir(v, s.cles[i])]).filter(([, v]) => v);
        return { nom: b.nom, version: 1, stores: [{ nom: store, keyPath, index: [], cles: lignes.map(l => l[0]), valeurs: lignes.map(l => l[1]) }] };
    });
    return { v: 1, localStorage: Object.fromEntries(Object.entries(p.localStorage).filter(([k]) => admise(k))), bases };
}

export function resume(p) {
    const enregistrements = p.bases.reduce((n, b) => n + b.stores.reduce((m, s) => m + s.valeurs.length, 0), 0);
    return { reglages: Object.keys(p.localStorage).length, enregistrements };
}

const attendre = (req) => new Promise((ok, ko) => { req.onsuccess = () => ok(req.result); req.onerror = () => ko(req.error); });
const finTransaction = (tx) => new Promise((ok, ko) => { tx.oncomplete = () => ok(); tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error); });

function ouvrirExistante(idb, nom) {
    return new Promise((ok) => {
        let req;
        try { req = idb.open(nom); } catch { ok(null); return; }
        req.onupgradeneeded = () => { try { req.transaction.abort(); } catch { } };
        req.onsuccess = () => ok(req.result);
        req.onerror = (e) => { e?.preventDefault?.(); ok(null); };
        req.onblocked = () => ok(null);
    });
}

async function exporterBase(idb, nom) {
    const db = await ouvrirExistante(idb, nom);
    if (!db) return null;
    try {
        const noms = [...db.objectStoreNames];
        if (!noms.length) return null;
        const tx = db.transaction(noms, 'readonly');
        const fin = finTransaction(tx);
        const stores = await Promise.all(noms.map(async (n) => {
            const st = tx.objectStore(n);
            const index = [...st.indexNames].map((i) => {
                const x = st.index(i);
                return { nom: i, keyPath: x.keyPath, unique: x.unique, multiEntry: x.multiEntry };
            });
            const [cles, valeurs] = await Promise.all([attendre(st.getAllKeys()), attendre(st.getAll())]);
            return { nom: n, keyPath: st.keyPath, autoIncrement: st.autoIncrement, index, cles, valeurs };
        }));
        await fin;
        return { nom, version: db.version, stores };
    } finally { db.close(); }
}

async function importerBase(idb, base) {
    await attendre(idb.deleteDatabase(base.nom)).catch(() => {});
    const req = idb.open(base.nom, base.version);
    req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of base.stores) {
            const st = db.createObjectStore(s.nom, { keyPath: s.keyPath ?? undefined, autoIncrement: !!s.autoIncrement });
            for (const i of s.index ?? []) st.createIndex(i.nom, i.keyPath, { unique: !!i.unique, multiEntry: !!i.multiEntry });
        }
    };
    const db = await attendre(req);
    try {
        if (!base.stores.length) return;
        const tx = db.transaction(base.stores.map(s => s.nom), 'readwrite');
        const fin = finTransaction(tx);
        for (const s of base.stores) {
            const st = tx.objectStore(s.nom);
            s.valeurs.forEach((v, i) => (s.keyPath == null ? st.put(v, s.cles[i]) : st.put(v)));
        }
        await fin;
    } finally { db.close(); }
}

const pairesStockage = (ls) => Array.from({ length: ls.length }, (_, i) => ls.key(i)).map(k => [k, ls.getItem(k)]);

export async function exporterTout(win = window) {
    const bases = [];
    for (const nom of BASES_UTILISATEUR) {
        const b = await exporterBase(win.indexedDB, nom).catch(() => null);
        if (b) bases.push(b);
    }
    return { v: 1, origine: win.location.origin, date: new Date().toISOString(), localStorage: clesAEmporter(pairesStockage(win.localStorage)), bases };
}

export async function aDesDonnees(win = window) {
    if (Object.keys(clesAEmporter(pairesStockage(win.localStorage))).length) return true;
    for (const nom of BASES_UTILISATEUR) {
        const b = await exporterBase(win.indexedDB, nom).catch(() => null);
        if (b && b.stores.some(s => s.valeurs.length)) return true;
    }
    return false;
}

export async function importerTout(win, recu, origine) {
    if (!paquetValide(recu)) throw new Error('paquet invalide');
    const paquet = paquetRetenu(recu, origine);
    const code = paquet.localStorage['sync-code'] ?? win.localStorage.getItem('sync-code');
    win.localStorage.clear();
    for (const [k, v] of Object.entries(paquet.localStorage)) win.localStorage.setItem(k, v);
    if (code) win.localStorage.setItem('sync-code', code);
    for (const base of paquet.bases) await importerBase(win.indexedDB, base);
    const emportees = new Set(paquet.bases.map(b => b.nom));
    for (const nom of BASES_UTILISATEUR.filter(n => !emportees.has(n))) await attendre(win.indexedDB.deleteDatabase(nom)).catch(() => {});
}
