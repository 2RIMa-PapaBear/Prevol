import { config } from './config.js';
import { injectMagvar } from './magvar.js';
import { idbGet, idbPut, ouvrirCacheOpenAip } from './idb.js';

const BASE_URL = 'https://api.core.openaip.net/api/airports';
const FT_PER_M = 3.28084;

const IDB_STORE = 'airports';

const _openDB = ouvrirCacheOpenAip;
function _idbGet(icao) { return idbGet(_openDB, IDB_STORE, icao.toUpperCase()); }
function _idbPut(icao, data) { return idbPut(_openDB, IDB_STORE, icao.toUpperCase(), { data, ts: Date.now() }); }



function _mapSurface(mainComposite) {
    switch (mainComposite) {
        case 0: return 'ASP';
        case 1: return 'CON';
        case 2: return 'GRS';
        case 3: return 'GVL';
        case 4: return 'GRE';
        case 5: return 'SAN';
        case 6: return 'WAT';
        default: return 'U';
    }
}

function _mToFt(m) { return Math.round(m * FT_PER_M); }
export function _relabelUnk(name) {
    const n = String(name || '');
    if (/\bA\s*\/\s*A\b|AIR[\s\/-]?AIR/i.test(n)) return 'A/A';
    if (/\bTWR\b|TOUR DE CONTR|TOWER/i.test(n)) return 'TWR';
    if (/\bAFIS\b/i.test(n)) return 'AFIS';
    if (/\bAPP\b|APPROCHE/i.test(n)) return 'APP';
    if (/\bATIS\b/i.test(n)) return 'ATIS';
    if (/\bGND\b/i.test(n)) return 'GND';
    if (/\bDEL\b/i.test(n)) return 'DEL';
    return '';
}
function _sanitizeCachedAirport(key, data) {
    if (Array.isArray(data?.frequencies) && data.frequencies.some(f => f && _relabelUnk(f?.name) && ['UNK', 'COM', 'VOLMET'].includes(f.type))) {
        for (const f of data.frequencies) {
            const byName = f && _relabelUnk(f.name);
            if (f && byName && ['UNK', 'COM', 'VOLMET'].includes(f.type)) f.type = byName;
        }
        _idbPut(key, data);
    }
    return data;
}
export function _mapAirport(aip) {
    const [lon, lat] = aip.geometry?.coordinates || [null, null];
    const elevM = aip.elevation?.value;
    const elevFt = typeof elevM === 'number' ? _mToFt(elevM) : null;

    const runways = [];
    const runwayLengths = {};
    const runwaySurfaces = {};
    let longestRunway = 0;
    let dominantSurface = null;
    const surfCounts = {};

    (aip.runways || []).forEach(rw => {
        const desig = rw.designator;
        if (!desig) return;
        const lenM = rw.dimension?.length?.value;
        const lenFt = typeof lenM === 'number' ? _mToFt(lenM) : null;
        const surfCode = _mapSurface(rw.surface?.mainComposite);

        if (lenFt) {
            runwayLengths[desig] = lenFt;
            if (lenFt > longestRunway) longestRunway = lenFt;
        }
        if (surfCode && surfCode !== 'U') {
            runwaySurfaces[desig] = surfCode;
            surfCounts[surfCode] = (surfCounts[surfCode] || 0) + 1;
        }
    });

    if (Object.keys(surfCounts).length > 0) {
        dominantSurface = Object.entries(surfCounts).sort((a, b) => b[1] - a[1])[0][0];
    }

    const FREQ_TYPE_LABELS = {
        0: 'APP',
        1: 'ARR',
        2: 'DEP',
        3: 'CTR',
        4: 'FIS',
        5: 'AFIS',
        6: 'RAD',
        7: 'INFO',
        8: 'DEL',
        9: 'GND',
        10: 'TWR',
        11: 'ATIS',
        12: 'VOLMET',
        13: 'OPS',
        14: 'TWR',
        15: 'ATIS',
        16: 'UNK',
        17: 'AOC',
        18: 'EMER',
        19: 'SAFETY',
    };
    const frequencies = (aip.frequencies || [])
        .filter(f => f && f.value)
        .map(f => {
            let label = FREQ_TYPE_LABELS[f.type] ?? 'COM';
            if (label === 'UNK') label = _relabelUnk(f.name);
            const byName = _relabelUnk(f.name);
            if (byName && ['UNK', 'COM', 'VOLMET'].includes(label)) label = byName;
            return {
                freq: parseFloat(f.value),
                name: f.name || '',
                type: label,
                primary: !!f.primary,
            };
        })
        .filter(f => !isNaN(f.freq))

        .sort((a, b) => (b.primary - a.primary) || a.freq - b.freq);

    return {
        icao: aip.name?.match(/[A-Z]{4}/)?.[0] || '',
        name: aip.name || '',
        country: aip.country || '',
        lat,
        lon,
        elevation: elevFt,
        magneticDeclination: typeof aip.magneticDeclination === 'number' ? aip.magneticDeclination : null,
        runways: _buildRunwayPairs(aip.runways),
        runwayLengths,
        runwaySurfaces,
        longestRunway: longestRunway || null,
        surface: dominantSurface,
        military: !!aip.military,
        frequencies,
        type: aip.type,
        source: 'openaip',
        ts: Date.now(),
    };
}

function _buildRunwayPairs(aipRunways) {
    if (!aipRunways || aipRunways.length === 0) return [];
    const pairs = [];
    const used = new Set();

    aipRunways.forEach(rw => {
        if (used.has(rw.designator)) return;

        const oppHeading = (rw.trueHeading + 180) % 360;
        let opp = aipRunways.find(o =>
            !used.has(o.designator) &&
            o.designator !== rw.designator &&
            Math.abs(o.trueHeading - oppHeading) < 5
        );
        if (!opp) {

            pairs.push(`${rw.designator} (${String(Math.round(rw.trueHeading)).padStart(3,'0')}°)`);
            used.add(rw.designator);
            return;
        }
        pairs.push(`${rw.designator} (${String(Math.round(rw.trueHeading)).padStart(3,'0')}°)/${opp.designator} (${String(Math.round(opp.trueHeading)).padStart(3,'0')}°)`);
        used.add(rw.designator);
        used.add(opp.designator);
    });

    return pairs;
}

const _memCache = new Map();

// Clé locale (js/config.local.js, poste du développeur) : appel direct. Sinon, l'appli publiée passe par le
// relais Cloudflare, qui garde la clé en secret : aucune clé n'est servie aux navigateurs.
function _rechercheAeroports(search, limit, delaiMs) {
    const q = `search=${encodeURIComponent(search)}&limit=${limit}`;
    if (config.OPENAIP_API_KEY) {
        return fetch(`${BASE_URL}?${q}`, {
            headers: { 'x-openaip-api-key': config.OPENAIP_API_KEY },
            signal: AbortSignal.timeout(delaiMs),
        });
    }
    return fetch(`${config.PROXY_URL}/openaip/airports?${q}`, { signal: AbortSignal.timeout(delaiMs) });
}

// Moins d'appels à openAIP, dont la réponse prend souvent 2 s et parfois plus de 10 :
// - terrain absent d'openAIP : retenu pour la séance (_memCache vaut null), plus redemandé ;
// - échec réseau ou erreur du service : pas de nouvel essai pendant ECHEC_PAUSE_MS ;
// - plusieurs demandes simultanées pour un même terrain : un seul appel, partagé.
export const ECHEC_PAUSE_MS = 2 * 60 * 1000;
const _echecs = new Map();
const _enCours = new Map();

export function fetchAirportByIcao(icao, opts = {}) {
    if (!icao) return Promise.resolve(null);
    const key = icao.toUpperCase();
    if (!opts.forceRefresh) {
        if (_memCache.has(key)) return Promise.resolve(_memCache.get(key));
        if (Date.now() - (_echecs.get(key) ?? -Infinity) < ECHEC_PAUSE_MS) return Promise.resolve(null);
        if (_enCours.has(key)) return _enCours.get(key);
    }
    const p = _chargerAirport(key, opts).finally(() => { if (_enCours.get(key) === p) _enCours.delete(key); });
    _enCours.set(key, p);
    return p;
}

async function _chargerAirport(key, opts) {
    if (!opts.forceRefresh) {
        const cached = await _idbGet(key);
        if (cached?.data) {
            const data = _sanitizeCachedAirport(key, cached.data);
            _memCache.set(key, data);
            return data;
        }
    }

    try {
        const res = await _rechercheAeroports(key, 1, 12000);
        if (!res.ok) {
            console.warn('OpenAIP fetch failed:', res.status);
            _echecs.set(key, Date.now());
            return null;
        }
        const data = await res.json();
        const item = data.items?.[0];
        if (!item) { _memCache.set(key, null); return null; }
        _echecs.delete(key);

        const mapped = _mapAirport(item);

        mapped.icao = key;
        if (typeof mapped.magneticDeclination === 'number') {
            injectMagvar(key, mapped.magneticDeclination);
        }

        _memCache.set(key, mapped);
        _idbPut(key, mapped);
        return mapped;
    } catch (e) {
        console.warn('OpenAIP fetch error:', e.message);
        _echecs.set(key, Date.now());
        return null;
    }
}

export async function searchAirports(query, limit = 8) {
    if (!query || query.trim().length < 2) return [];
    try {
        const res = await _rechercheAeroports(query.trim(), limit, 8000);
        if (!res.ok) return [];
        const data = await res.json();
        return (data.items || []).map(a => {
            const [lon, lat] = a.geometry?.coordinates || [null, null];
            return {
                icao: _extractIcao(a),
                name: a.name || '',
                country: a.country || '',
                lat,
                lon,
                type: a.type,
            };
        }).filter(a => a.name);
    } catch {
        return [];
    }
}

function _extractIcao(aip) {

    if (aip.icaoId && /^[A-Z][A-Z0-9]{3}$/.test(aip.icaoId)) return aip.icaoId;
    if (aip.ICAO && /^[A-Z][A-Z0-9]{3}$/.test(aip.ICAO)) return aip.ICAO;

    return '';
}

export function _clearMemCache() {
    _memCache.clear();
    _echecs.clear();
    _enCours.clear();
}
