const TTL_MS = 7 * 24 * 60 * 60 * 1000;
let _sia = null;
let _siaAa = null;
let _vac = null;
let _be = null;
let _overrides = null;
let _loading = null;

import { airacInForce } from './sia-data.js';
import { chargerJson } from './json-compresse.js';
import { idbOpen, idbGet, idbPut } from './idb.js';

async function _fetchJsonCached(url, idbKey) {
    const cached = await _idbGet(idbKey);
    if (cached?.data && Date.now() - cached.ts < TTL_MS
        && !(cached.data.airac && cached.data.airac < airacInForce())) return cached.data;
    try {
        const sep = url.includes('?') ? '&' : '?';
        const data = await chargerJson(url + `${sep}t=${cached?.ts || 0}`);
        _idbPut(idbKey, data);
        return data;
    } catch { return cached?.data || null; }
}
function _idbOpen() {
    return idbOpen('freq-sia-cache', 3, req => {
        if (!req.result.objectStoreNames.contains('freq')) req.result.createObjectStore('freq');
        try { req.transaction.objectStore('freq').clear(); } catch {  }
    });
}
function _idbGet(key) { return idbGet(_idbOpen, 'freq', key); }
function _idbPut(key, data) { return idbPut(_idbOpen, 'freq', key, { data, ts: Date.now() }); }
export function loadFreqSources() {
    _loading ??= (async () => {
        try {
            const res = await fetch('data/freq-overrides.json', { cache: 'no-cache' });
            if (res.ok) _overrides = await res.json();
        } catch {   }
        const [sia, aa, vac, be] = await Promise.all([
            _fetchJsonCached('data/freq-sia.json?v=3', 'sia:v3'),
            _fetchJsonCached('data/freq-aa-sia.json', 'sia-aa:v2'),
            _fetchJsonCached('data/freq-vac.json', 'vac'),
            _fetchJsonCached('data/freq-be.json', 'be'),
        ]);
        _sia = sia;
        _siaAa = aa;
        _vac = vac;
        _be = be;
        if (!_sia && !_siaAa && !_vac && !_be) _loading = null;
    })();
    return _loading;
}
const _isGonio = (f) => /^(VDF|GONIO)$/i.test(f.type || '') || /gonio/i.test(f.name || '');
// Fréquences de l'en-tête de la carte VAC du terrain (data/freq-vac.json, scripts/fetch-freq-vac.mjs), celles du
// terrain d'abord. `autreOrganisme` : fréquence d'un organisme nommé sur la carte (« NANTES Approche »,
// « PROVENCE Tour »), qui n'est pas forcément celui du terrain : elle ne sert jamais de fréquence du terrain.
const RANG_VAC = ['TWR', 'AFIS', 'A/A', 'ATIS', 'GND', 'DEL', 'RAI', 'APP', 'FIS'];
function _freqsVac(code) {
    const liste = _vac?.airports?.[code];
    if (!Array.isArray(liste)) return [];
    const rang = (t) => { const i = RANG_VAC.indexOf(t); return i < 0 ? RANG_VAC.length : i; };
    return liste.map(f => ({
        freq: parseFloat(f.value), type: f.type || '', hor: null, rem: null,
        // Sans nom d'organisme, la remarque de la carte (« Absence ATS · FR seulement/only ») en tient lieu.
        name: f.name || (f.rem && f.rem.length > 2 ? f.rem : ''),
        primary: /^(TWR|AFIS)$/.test(f.type || '') && !f.name,
        vac: true, autreOrganisme: !!f.name,
    })).filter(f => Number.isFinite(f.freq)).sort((a, b) => rang(a.type) - rang(b.type));
}

export function getAirportFreqs(icao, openaipFreqs) {
    const code = String(icao || '').toUpperCase();
    const ov = _overrides?.airports?.[code];
    if (Array.isArray(ov) && ov.length) {
        return { source: 'overrides', freqs: ov.filter(f => !_isGonio(f)).map(f => ({
            freq: parseFloat(f.value), name: f.name || '', type: f.type || '', hor: f.hor || null,
            primary: /^(TWR|AFIS|APP)$/i.test(f.type || ''),
        })) };
    }
    // Terrain belge : l'AIP belge (AD 2.18, data/freq-be.json, scripts/fetch-freq-be.mjs) passe avant openAIP,
    // comme le SIA en France. Sans publication, rien n'est supposé : on retombe sur openAIP seulement si l'AIP
    // belge ne donne aucune fréquence pour ce terrain. Le Luxembourg (EL) est publié dans le même AIP.
    const be = /^E[BL][A-Z]{2}$/.test(code) ? _be?.airports?.[code] : null;
    if (Array.isArray(be) && be.length) {
        return { source: 'aip-be', recoupe: null, freqs: be.filter(f => !_isGonio(f)).map(f => ({
            freq: parseFloat(f.value), name: f.name || '', type: f.type || '',
            hor: f.hor || null, rem: f.rem || null,
            primary: /^(TWR|AFIS|APP)$/i.test(f.type || ''),
        })).filter(f => Number.isFinite(f.freq)) };
    }
    const sia = _sia?.airports?.[code];
    const aa = _siaAa?.airports?.[code];
    const vac = _freqsVac(code);
    if ((Array.isArray(sia) && sia.length) || (Array.isArray(aa) && aa.length) || vac.length) {
        const merged = [...(sia || [])].filter(f => !_isGonio(f));
        for (const f of aa || []) {
            if (_isGonio(f)) continue;
            if (!merged.some(x => x.value === f.value)) merged.push(f);
        }
        const freqs = merged.map(f => ({
            freq: parseFloat(f.value), name: f.name || '', type: f.type || '',
            hor: f.hor || null, rem: f.rem || null,
            primary: /^(TWR|AFIS|APP)$/i.test(f.type || ''),
        }));
        if (!vac.length) return { source: 'sia', recoupe: null, freqs };
        if (!freqs.length) return { source: 'vac', recoupe: 'vac', freqs: vac };
        // Recoupement : la fréquence du terrain (TWR, AFIS, A/A) publiée dans l'AIP doit se retrouver sur sa
        // carte VAC. Les deux listes sont réunies ; les fréquences de la carte seule viennent à la suite.
        const cle = (f) => f.freq.toFixed(3);
        const duTerrain = (l) => new Set(l.filter(f => /^(TWR|AFIS|A\/A)$/i.test(f.type) && !f.autreOrganisme).map(cle));
        const aip = duTerrain(freqs), carte = duTerrain(vac);
        const recoupe = !aip.size || !carte.size || [...aip].some(v => carte.has(v)) ? 'accord' : 'ecart';
        const surCarte = new Set(vac.map(cle));
        for (const f of freqs) f.vac = surCarte.has(cle(f));
        const connues = new Set(freqs.map(cle));
        for (const f of vac) if (!connues.has(cle(f))) freqs.push({ ...f, primary: false });
        return { source: 'sia', recoupe, freqs };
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
// Fréquence à afficher pour un terrain sur une branche du log de nav. Écartées : VOLMET, sol et prévol
// (classés TWR par le SIA) et toute fréquence hors de la bande VHF aviation 118.000–136.975 (UHF militaires,
// radiobalises). Les fréquences d'un autre organisme nommé sur la carte VAC ne servent qu'à défaut.
export function frequencePrincipale(freqs, nomTerrain = '') {
    const tous = (freqs || []).filter(x => x.type !== 'VOLMET'
        && !/(?:^|[\s-])(?:sol|pr[ée]vol|ground|delivery)(?:$|[\s-])/i.test(x.name || '')
        && Number.isFinite(x.freq) && x.freq >= 118 && x.freq <= 136.975 + 1e-6);
    const usable = tous.some(x => !x.autreOrganisme) ? tous.filter(x => !x.autreOrganisme) : tous;
    if (!usable.length) return null;
    for (const t of ['TWR', 'AFIS', 'A/A', 'APP', 'FIS', 'ATIS']) {
        let f = usable.find(x => x.type === t);
        if (t === 'A/A') {
            const cands = usable.filter(x => x.type === t);
            if (cands.length > 1) {
                const word = String(nomTerrain).split(/[\s-]/)[0]?.toUpperCase();
                f = cands.find(x => word && (x.name || '').toUpperCase().includes(word))
                    || cands.find(x => Math.abs((x.freq || 0) - 123.5) > 0.001)
                    || cands[0];
            }
        }
        if (f) return f;
    }
    return usable[0];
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
export function getVacFreqAirac() { return _vac?.airac || null; }
export function getBeFreqAirac() { return _be?.airac || null; }
export function hasSiaEaip(icao) {
    const code = String(icao || '').toUpperCase();
    return Array.isArray(_sia?.airports?.[code]) && _sia.airports[code].length > 0;
}
export function getCharts(icao) {
    const code = String(icao || '').toUpperCase();
    const all = _sia?.charts?.[code];
    return Array.isArray(all) ? all : null;
}
export function _setSources(sia, overrides, siaAa, vac = null, be = null) { _sia = sia; _overrides = overrides; _siaAa = siaAa; _vac = vac; _be = be; }
