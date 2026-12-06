import { getServiceFreq, loadFreqSources, getAirportFreqs } from './freq-sia.js';

const _FREQ_KINDS = new Set(['CTR', 'TMA', 'CTA', 'SIV']);

// Fréquence affichée toujours au format XXX.YYY (118.500), quelle que soit la source (openAIP envoie « 123.5 »).
const _f3 = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n.toFixed(3) : String(v); };
const _isVhf = (v) => {
    const f = parseFloat(v);
    // Même borne que freq-sia.js : dernier canal VHF aviation 136.975 (audit du 06/12/2026).
    return Number.isFinite(f) && f >= 118 && f <= 136.975 + 1e-6;
};
function _normCity(s) {
    return String(s || '').toUpperCase()
        .replace(/[-']/g, ' ')
        .replace(/\bST\b/g, 'SAINT')
        .replace(/\s+/g, ' ')
        .trim();
}
export function zoneCity(name) {
    let s = String(name || '').toUpperCase().trim()
        .replace(/^(CTR|TMA|CTA|SIV)\s+/, '')
        .replace(/\s+PARTIE\s+[A-Z0-9.]+$/, '');
    let prev = null;
    while (prev !== s) {
        prev = s;
        s = s.replace(/[\s\-]+\d+(?:[.\-]\d+)*$/, '')
            .replace(/\s+[A-Z]$/, '');
    }
    return s.trim();
}
export function buildServicesIndex(raw) {
    const out = [];
    for (const [key, entries] of Object.entries(raw?.services || {})) {
        const parts = String(key || '').trim().split(/\s+/);
        if (parts.length < 3) continue;
        const family = parts[0].toUpperCase();
        if (family !== 'TWR' && family !== 'APP' && family !== 'FIS') continue;
        const role = parts[parts.length - 1].toUpperCase();
        const cityRaw = parts.slice(1, -1).join(' ').toUpperCase();
        const freqs = (Array.isArray(entries) ? entries : [])
            .filter((e) => e && _isVhf(e.freq))
            .map((e) => String(e.freq));
        if (!freqs.length) continue;
        out.push({ family, role, cityRaw, city: _normCity(cityRaw), freqs });
    }
    return out;
}
function _cityMatch(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 2;
    if (a.startsWith(b + ' ') || b.startsWith(a + ' ')) return 1;
    return 0;
}
function _serviceOverride(family, cityRaw) {
    const suffix = family === 'FIS' ? 'INFORMATION'
        : family === 'APP' ? 'APPROCHE' : 'TOUR';
    return getServiceFreq(`${cityRaw} ${suffix}`) || null;
}
export function zoneFreqInfo(as, kind, index) {
    if (!as || !_FREQ_KINDS.has(kind)) return null;
    const own = (Array.isArray(as.frequencies) ? as.frequencies : [])
        .find((f) => f && f.value && _isVhf(f.value));
    if (own) {
        const fixed = own.name ? getServiceFreq(own.name) : null;
        return { freq: _f3(fixed || own.value), tag: String(own.name || '').trim() };
    }
    if (Array.isArray(index) && index.length) {
        const city = _normCity(zoneCity(as.name || as.designator));
        if (city) {
            const prefs = kind === 'CTR'
                ? [['TWR', 'TOUR'], ['TWR', null], ['APP', null]]
                : kind === 'SIV'
                    ? [['FIS', null], ['APP', null]]
                    : [['APP', null], ['FIS', null], ['TWR', 'TOUR']];
            for (const [fam, role] of prefs) {
                let best = null, bestScore = 0;
                for (const s of index) {
                    if (s.family !== fam || (!role && s.role === 'SOL')) continue;
                    if (role && s.role !== role) continue;
                    const sc = _cityMatch(city, s.city);
                    if (sc > bestScore) { best = s; bestScore = sc; }
                }
                if (best) {
                    const fixed = _serviceOverride(fam, best.cityRaw);
                    return {
                        // 121.500 (détresse) n'est jamais la fréquence de contact d'un organisme.
                        freq: _f3(fixed || best.freqs.find(f => parseFloat(f) !== 121.5) || best.freqs[0]),
                        tag: `${best.cityRaw} ${fam}`,
                    };
                }
            }
        }
    }
    const oa = (Array.isArray(as._oaFreqs) ? as._oaFreqs : [])
        .find((f) => f && f.value && _isVhf(f.value));
    if (oa) return { freq: _f3(oa.value), tag: String(oa.name || '').trim() };

    return null;
}

let _servicesIndex = null;
let _servicesPending = null;
export function loadZoneFreqServices() {
    if (_servicesIndex) return Promise.resolve(_servicesIndex);
    _servicesPending ??= (async () => {
        let raw = null;
        if (typeof window !== 'undefined') {
            try { await Promise.race([loadFreqSources(), new Promise(r => setTimeout(r, 4000))]); } catch {  }
            try {
                const res = await fetch('data/freq-services-sia.json', { signal: AbortSignal.timeout(8000) });
                if (res.ok) raw = await res.json();
            } catch {  }
        } else {
            try {
                const { readFileSync } = await import('node:fs');
                raw = JSON.parse(readFileSync(new URL('../data/freq-services-sia.json', import.meta.url), 'utf8'));
            } catch {  }
        }
        _servicesIndex = buildServicesIndex(raw);
        return _servicesIndex;
    })();
    return _servicesPending;
}
export function aaAfisFreqText(entries) {
    const pick = (t) => (Array.isArray(entries) ? entries : [])
        .filter((e) => e && e.type === t && _isVhf(e.value))
        .map((e) => _f3(e.value))[0] || null;
    const afis = pick('AFIS'), aa = pick('A/A');
    if (!afis && !aa) return null;
    const parts = [];
    if (afis) parts.push(`${afis} AFIS`);
    if (aa && aa !== afis) parts.push(`${aa} A/A`);
    return parts.join(' · ');
}

let _terrainNodeMap = null;
export async function terrainFreqText(icao) {
    const code = String(icao || '').toUpperCase();
    if (!/^[A-Z][A-Z0-9]{3}$/.test(code)) return null;
    if (typeof window !== 'undefined') {
        try { await Promise.race([loadFreqSources(), new Promise(r => setTimeout(r, 4000))]); } catch {  }
        const r = getAirportFreqs(code, []);
        const entries = (r?.freqs || []).filter((f) => !f.autreOrganisme).map((f) => ({ type: f.type, value: String(f.freq) }));
        return aaAfisFreqText(entries);
    }
    _terrainNodeMap ??= (async () => {
        const { readFileSync } = await import('node:fs');
        const read = (f) => {
            try { return JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8')); } catch { return null; }
        };
        const map = {};
        // Même réunion que dans le navigateur : AIP, puis fréquences du terrain lues sur sa carte VAC.
        const vac = read('freq-vac.json');
        const carte = vac ? { airports: Object.fromEntries(Object.entries(vac.airports || {}).map(([c, l]) => [c, (l || []).filter((f) => !f.name)])) } : null;
        for (const src of [read('freq-sia.json'), read('freq-aa-sia.json'), carte]) {
            for (const [icao2, list] of Object.entries(src?.airports || {})) {
                map[icao2] ||= [];
                for (const f of list || []) {
                    if (f && f.value && !map[icao2].some((x) => Number(x.value) === Number(f.value))) {
                        map[icao2].push({ type: f.type, value: String(f.value) });
                    }
                }
            }
        }
        return { airports: map };
    })();
    const map = await _terrainNodeMap;
    return aaAfisFreqText(map.airports[code] || []);
}
