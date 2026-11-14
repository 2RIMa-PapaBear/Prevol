const TTL_MS = 7 * 24 * 60 * 60 * 1000;
let _sia = null;
let _siaAa = null;
let _overrides = null;
let _loading = null;

import { airacInForce } from './sia-data.js';

async function _fetchJsonCached(url, idbKey) {
    const cached = await _idbGet(idbKey);
    if (cached?.data && Date.now() - cached.ts < TTL_MS
        && !(cached.data.airac && cached.data.airac < airacInForce())) return cached.data;
    try {
        const sep = url.includes('?') ? '&' : '?';
        const res = await fetch(url + `${sep}t=${cached?.ts || 0}`);
        if (!res.ok) return cached?.data || null;
        const data = await res.json();
        _idbPut(idbKey, data);
        return data;
    } catch { return cached?.data || null; }
}
function _idbOpen() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') return reject(new Error('no idb'));
        const req = indexedDB.open('freq-sia-cache', 3);
        req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains('freq')) req.result.createObjectStore('freq');
            try { req.transaction.objectStore('freq').clear(); } catch {  }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
async function _idbGet(key) {
    try {
        const db = await _idbOpen();
        return await new Promise((resolve) => {
            const r = db.transaction('freq', 'readonly').objectStore('freq').get(key);
            r.onsuccess = () => { db.close(); resolve(r.result || null); };
            r.onerror = () => { db.close(); resolve(null); };
        });
    } catch { return null; }
}
async function _idbPut(key, data) {
    try {
        const db = await _idbOpen();
        await new Promise((resolve) => {
            const tx = db.transaction('freq', 'readwrite');
            tx.objectStore('freq').put({ data, ts: Date.now() }, key);
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onerror = () => { db.close(); resolve(); };
        });
    } catch {   }
}
export function loadFreqSources() {
    _loading ??= (async () => {
        try {
            const res = await fetch('data/freq-overrides.json', { cache: 'no-cache' });
            if (res.ok) _overrides = await res.json();
        } catch {   }
        const [sia, aa] = await Promise.all([
            _fetchJsonCached('data/freq-sia.json?v=3', 'sia:v3'),
            _fetchJsonCached('data/freq-aa-sia.json', 'sia-aa'),
        ]);
        _sia = sia;
        _siaAa = aa;
        if (!_sia && !_siaAa) _loading = null;
    })();
    return _loading;
}
const _isGonio = (f) => /^(VDF|GONIO)$/i.test(f.type || '') || /gonio/i.test(f.name || '');

export function getAirportFreqs(icao, openaipFreqs) {
    const code = String(icao || '').toUpperCase();
    const ov = _overrides?.airports?.[code];
    if (Array.isArray(ov) && ov.length) {
        return { source: 'overrides', freqs: ov.filter(f => !_isGonio(f)).map(f => ({
            freq: parseFloat(f.value), name: f.name || '', type: f.type || '', hor: f.hor || null,
            primary: /^(TWR|AFIS|APP)$/i.test(f.type || ''),
        })) };
    }
    const sia = _sia?.airports?.[code];
    const aa = _siaAa?.airports?.[code];
    if ((Array.isArray(sia) && sia.length) || (Array.isArray(aa) && aa.length)) {
        const merged = [...(sia || [])].filter(f => !_isGonio(f));
        for (const f of aa || []) {
            if (_isGonio(f)) continue;
            if (!merged.some(x => x.value === f.value)) merged.push(f);
        }
        return { source: 'sia', freqs: merged.map(f => ({
            freq: parseFloat(f.value), name: f.name || '', type: f.type || '',
            hor: f.hor || null, rem: f.rem || null,
            primary: /^(TWR|AFIS|APP)$/i.test(f.type || ''),
        })) };
    }
    const oaFreqs = (openaipFreqs || []).filter(f => !_isGonio(f)).map(f => ({ ...f }));
    if (oaFreqs.length && !oaFreqs.some(f => f.primary)) {
        let pick = null;
        for (const t of ['TWR', 'AFIS', 'APP']) {
            pick ??= oaFreqs.find(f => (f.type || '').toUpperCase() === t);
        }
        (pick || oaFreqs.find(f => (f.type || '').toUpperCase() !== 'VOLMET') || oaFreqs[0]).primary = true;
    }
    return { source: 'openaip', freqs: oaFreqs };
}
// Terrain français sans fréquence propre : l'auto-information se fait sur la fréquence commune
// (arrêté du 17 juillet 1992, procédures générales de circulation aérienne pour l'utilisation des aérodromes).
export const FREQ_AUTO_INFO_MHZ = 123.5;
// Fréquences à afficher pour un terrain du vol : celles publiées, à défaut la fréquence commune pour un terrain
// français connu de la base. `apt` est la fiche du terrain (null si inconnu) ; hors de France, la liste reste vide.
export function freqsDuTerrain(icao, apt) {
    const code = String(icao || '').toUpperCase();
    const publiees = getAirportFreqs(code, apt?.frequencies);
    if (publiees.freqs.length || !apt || !/^LF/.test(code)) return publiees;
    return { source: 'commune', freqs: [{ freq: FREQ_AUTO_INFO_MHZ, name: '', type: 'A/A', hor: null, rem: null, primary: false, commune: true }] };
}
export function getServiceFreq(serviceName) {
    const s = _overrides?.services?.[String(serviceName || '').trim().toUpperCase()];
    return s || null;
}
export function parseAtisTel(rem) {
    const s = String(rem || '').trim();
    const m = s.match(/\bT[EÉ]L\b[^0-9+(]{0,24}?([+(]?\d[\d\s().\-]{6,})/i);
    if (!m) return null;
    const display = m[1].trim().replace(/[.\s()]+$/, '');
    const href = display.replace(/\(0\)/g, '').replace(/[\s.()\-]/g, '');
    if (!/^\+?\d{9,13}$/.test(href)) return null;
    const rest = (s.slice(0, m.index) + s.slice(m.index + m[0].length))
        .replace(/\s+/g, ' ').replace(/^[ .·\/,;:\-]+/, '').replace(/[ .·\/,;:\-]+$/, '').trim();
    return { href, display, rest };
}
export function getSiaAirac() { return _sia?.airac || null; }
export function hasSiaEaip(icao) {
    const code = String(icao || '').toUpperCase();
    return Array.isArray(_sia?.airports?.[code]) && _sia.airports[code].length > 0;
}
export function getCharts(icao) {
    const code = String(icao || '').toUpperCase();
    const all = _sia?.charts?.[code];
    return Array.isArray(all) ? all : null;
}
export function _setSources(sia, overrides, siaAa) { _sia = sia; _overrides = overrides; _siaAa = siaAa; }
