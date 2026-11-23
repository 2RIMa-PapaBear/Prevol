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

// Base « prevol-cache » partagée par les caches météo et SIA (TEMSI, fronts, icarus, SUP AIP).
const _ouvrirCachePrevol = () => idbOpen('prevol-cache', 1, creerStores('cache'));
export const cachePrevolGet = (key) => idbGet(_ouvrirCachePrevol, 'cache', key);
export const cachePrevolPut = (key, val) => idbPut(_ouvrirCachePrevol, 'cache', key, val);

export async function idbGet(ouvrir, store, key) {
    try {
        const db = await ouvrir();
        return await new Promise(resolve => {
            const r = db.transaction(store, 'readonly').objectStore(store).get(key);
            r.onsuccess = () => { db.close(); resolve(r.result || null); };
            r.onerror = () => { db.close(); resolve(null); };
        });
    } catch { return null; }
}

export async function idbPut(ouvrir, store, key, value) {
    try {
        const db = await ouvrir();
        await new Promise(resolve => {
            const tx = db.transaction(store, 'readwrite');
            tx.objectStore(store).put(value, key);
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onerror = () => { db.close(); resolve(); };
        });
    } catch {  }
}
