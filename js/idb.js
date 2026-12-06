export function idbOpen(nom, version, upgrade) {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') return reject(new Error('IDB indisponible'));
        const req = indexedDB.open(nom, version);
        if (upgrade) req.onupgradeneeded = () => upgrade(req);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

export function creerStores(...stores) {
    return req => {
        for (const s of stores) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
}

// Base « openaip-cache » partagée par les aérodromes (openaip.js) et les espaces aériens (airspaces.js).
// Chacun l'ouvrait en version 1 avec son seul magasin : le premier arrivé créait la base, l'autre magasin
// n'existait jamais et sa mise en cache échouait en silence (cellules, index, base SIA). Une seule ouverture,
// version 2 : les bases déjà créées reçoivent le magasin qui leur manque.
export const ouvrirCacheOpenAip = () => idbOpen('openaip-cache', 2, creerStores('airports', 'airspaces'));

// Base « prevol-cache » partagée par les caches météo et SIA (TEMSI, fronts, icarus, SUP AIP).
const _ouvrirCachePrevol = () => idbOpen('prevol-cache', 1, creerStores('cache'));
export const cachePrevolGet = (key) => idbGet(_ouvrirCachePrevol, 'cache', key);
export const cachePrevolPut = (key, val) => idbPut(_ouvrirCachePrevol, 'cache', key, val);

// Un échec d'écriture (quota plein, base bloquée) ne reste plus muet : idbPut rend false et émet l'événement
// « prevol-idb-echec » sur evenementsIdb, que app.js affiche en bandeau (audit du 06/12/2026). Une lecture en échec
// rend toujours null (l'appelant passe au réseau), avec un avertissement en console.
export const EVENEMENT_ECHEC_IDB = 'prevol-idb-echec';
export const evenementsIdb = new EventTarget();
function _signalerEchec(operation, store, err) {
    const nom = err?.name || 'Error';
    console.warn(`IndexedDB ${operation} ${store} : ${nom}`, err?.message || '');
    if (operation !== 'écriture') return;
    try {
        evenementsIdb.dispatchEvent(new CustomEvent(EVENEMENT_ECHEC_IDB, { detail: { store, nom, quota: nom === 'QuotaExceededError' } }));
    } catch { }
}

export async function idbGet(ouvrir, store, key) {
    try {
        const db = await ouvrir();
        return await new Promise(resolve => {
            const r = db.transaction(store, 'readonly').objectStore(store).get(key);
            r.onsuccess = () => { db.close(); resolve(r.result || null); };
            r.onerror = () => { db.close(); _signalerEchec('lecture', store, r.error); resolve(null); };
        });
    } catch (e) { _signalerEchec('lecture', store, e); return null; }
}

export async function idbPut(ouvrir, store, key, value) {
    try {
        const db = await ouvrir();
        return await new Promise(resolve => {
            const tx = db.transaction(store, 'readwrite');
            tx.objectStore(store).put(value, key);
            tx.oncomplete = () => { db.close(); resolve(true); };
            // onerror puis onabort se suivent : l'échec n'est traité qu'une fois.
            let traite = false;
            const echec = () => {
                if (traite) return;
                traite = true;
                db.close(); _signalerEchec('écriture', store, tx.error); resolve(false);
            };
            tx.onerror = echec;
            tx.onabort = echec;
        });
    } catch (e) { _signalerEchec('écriture', store, e); return false; }
}
