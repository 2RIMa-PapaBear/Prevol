import { chargerJson } from './json-compresse.js';
import { bigDataUrl } from './data-base.js';
import { FICHIER_CELLULES_VIDES, decoderVides } from './cellules-vides.js';
import { FICHIER_RENVOIS, cellulesRenvoyees, rectangleZone, celluleAJour } from './cellules-renvois.js';
import { _decodeType, anneauxExterieurs, _rdpKey, dropZrt, _geomStats, _geomDuplicate } from './espaces-decodage.js';
import { airacInForce } from './sia-data.js';
import { loadTerritoireBeLu, territoireBeLu, dansBeLu } from './territoire-be-lu.js';
import { idbGet, idbPut, ouvrirCacheOpenAip } from './idb.js';

const IDB_STORE = 'airspaces';
const _openDB = ouvrirCacheOpenAip;
function _idbGet(key) { return idbGet(_openDB, IDB_STORE, key); }
function _idbPut(key, data) { return idbPut(_openDB, IDB_STORE, key, { data, ts: Date.now() }); }
const CELL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const _cellCache = new Map();
const _cellPending = new Map();
// Index des cellules vides (js/cellules-vides.js), lu à côté des cellules (même serveur, bigDataUrl).
// Sans index (hors ligne au premier lancement, fichier absent), retour à l'ancien comportement :
// requête de la cellule, puis repli API si elle manque.
let _videsPromise = null;
function _cellulesVides() {
    if (!_videsPromise) {
        _videsPromise = (async () => {
            try {
                const res = await fetch(bigDataUrl(FICHIER_CELLULES_VIDES), { signal: AbortSignal.timeout(12000) });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const obj = await res.json();
                _idbPut('cellules-vides', obj);
                return decoderVides(obj);
            } catch {
                const cached = await _idbGet('cellules-vides');
                return cached?.data ? decoderVides(cached.data) : null;
            }
        })();
    }
    return _videsPromise;
}
let _renvoisPromise = null;
function _renvoisCellules() {
    if (!_renvoisPromise) {
        _renvoisPromise = (async () => {
            try {
                const obj = await chargerJson(bigDataUrl(FICHIER_RENVOIS), { cache: 'no-cache', signal: AbortSignal.timeout(12000) });
                _idbPut('cellules-renvois', obj);
                return obj;
            } catch {
                return (await _idbGet('cellules-renvois'))?.data || null;
            }
        })();
    }
    return _renvoisPromise;
}
export function _expandFileItem(c) {
    const g = c.g;
    let geometry = null;
    if (g) {
        if (g.t === 0) geometry = { type: 'Point', coordinates: g.c };
        else if (g.t === 1) geometry = { type: 'Polygon', coordinates: g.c };
        else if (g.t === 2) geometry = { type: 'MultiPolygon', coordinates: g.c };
        else if (g.t === 3) geometry = { type: 'LineString', coordinates: g.c };
    }
    const lim = (l) => (Array.isArray(l)
        ? { value: l[0], unit: l[1], ...(l[2] === 1 ? { ref: 'ASFC' } : {}) }
        : null);
    return {
        _id: c.i, name: c.n, type: c.ty, icaoClass: c.ic,
        cl: c.cl,
        lowerLimit: lim(c.lo), upperLimit: lim(c.up),
        frequencies: c.f || [], radius: Array.isArray(c.r) ? { value: c.r[0] } : null,
        activity: c.act || null,
        hor: c.hor || null,
        horTxt: c.horTxt || null,
        ...(c.rt ? { rtba: true } : {}),
        ...(Number.isFinite(c.lo2) ? { lowerLimit2: { value: c.lo2, unit: 1, ref: 'ASFC' } } : {}),
        ...(Number.isFinite(c.up2) ? { upperLimit2: { value: c.up2, unit: 1, ref: 'ASFC' } } : {}),
        ...(Array.isArray(c.rq) && c.rq.length ? { remarquesAltitude: c.rq } : {}),
        ...(c.amx ? { altitudeMax: c.amx } : {}),
        ...(Array.isArray(c.gf) ? { gestionnaire: { freq: c.gf[0], indicatif: c.gf[1] } } : {}),
        ...(c.fa ? { frontiereApprochee: true } : {}),
        geometry,
    };
}
// Cellules servies depuis une copie d'un passage précédent, faute de réseau : la liste est incomplète
// (espacesIncomplets le dit) et la cellule est retentée après une minute (audit du 06/12/2026).
const _cellulesPerimees = new Set();
const NOUVEL_ESSAI_MS = 60000;
function _loadCellItems(lat, lon) {
    const k = `${lat}_${lon}`;
    if (_cellCache.has(k)) return Promise.resolve(_cellCache.get(k));
    if (!_cellPending.has(k)) {
        _cellPending.set(k, (async () => {
            if ((await _cellulesVides())?.has(k)) {
                _cellCache.set(k, []);
                _cellPending.delete(k);
                return [];
            }
            const idbKey = `cellfile:${k}`;
            const [cached, renvois] = await Promise.all([_idbGet(idbKey), _renvoisCellules()]);
            const run = renvois?.ts || null;
            if (celluleAJour(cached, run)) {
                _cellCache.set(k, cached.data);
                return cached.data;
            }
            try {
                const res = await fetch(`${bigDataUrl(`data/airspaces/cells/${k}.json`)}?t=${encodeURIComponent(run || cached?.ts || 0)}`, {
                    signal: AbortSignal.timeout(12000),
                });
                if (res.status === 404) {
                    _cellCache.set(k, null);
                    return null;
                }
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const items = (await res.json()).items.map(_expandFileItem);
                idbPut(_openDB, IDB_STORE, idbKey, { data: items, ts: Date.now(), run });
                _cellCache.set(k, items);
                _cellulesPerimees.delete(k);
                return items;
            } catch {
                _cellCache.set(k, cached?.data || null);
                if (cached?.data) _cellulesPerimees.add(k);
                setTimeout(() => { if (_cellCache.get(k) === (cached?.data || null)) _cellCache.delete(k); }, NOUVEL_ESSAI_MS)?.unref?.();
                return cached?.data || null;
            } finally {
                _cellPending.delete(k);
            }
        })());
    }
    return _cellPending.get(k);
}
const SIA_COVERAGE = [41, -63, 52, 12];
let _siaItems = null;
let _siaPending = null;
let _siaEnCours = false;
let _siaOk = false;
let _siaEchecTs = 0;
// Espaces officiels : SIA (France) et AIP belge (skeyes, data/be-airspaces.json). Les deux sont marqués _sia
// (codes de type du SIA, priorité sur openAIP) ; les espaces belges portent aussi _be.
async function _chargerOfficiel(fichier, cle, be) {
    const stamp = (arr) => { for (const it of arr) { it._sia = true; if (be) it._be = true; } return arr; };
    const cached = await _idbGet(cle);
    const frais = cached?.data?.items?.length
        && Date.now() - cached.ts < CELL_TTL_MS
        && !(cached.data.airac && cached.data.airac < airacInForce());
    if (frais) return { items: stamp(cached.data.items), ok: true };
    try {
        const d = await chargerJson(`${fichier}?t=${cached?.ts || 0}`, { signal: AbortSignal.timeout(15000) });
        const items = stamp(d.items.map(_expandFileItem));
        _idbPut(cle, { items, airac: d.airac });
        return { items, ok: true };
    } catch {
        // Hors ligne : la copie gardée sert, mais une copie d'un cycle AIRAC dépassé n'est pas complète
        // (audit du 06/12/2026 : elle passait pour à jour).
        const ok = !!(cached?.data?.items?.length) && !(cached.data.airac && cached.data.airac < airacInForce());
        return { items: stamp(cached?.data?.items || []), ok };
    }
}
// Belgique (rectangle large) : une route qui y passe a besoin du fichier de l'AIP belge pour être complète.
const BE_COUVERTURE = [49.4, 1.9, 51.6, 6.6];
let _beOk = false;
async function _loadSiaItems() {
    if (_siaItems && ((_siaOk && _beOk) || Date.now() - _siaEchecTs < NOUVEL_ESSAI_MS)) return _siaItems;
    // Nouvel essai après un échec : une seule tentative à la fois, les appels concurrents l'attendent.
    if (_siaItems && !(_siaOk && _beOk) && !_siaEnCours) _siaPending = null;
    if (!_siaPending) _siaEnCours = true;
    _siaPending ??= (async () => {
        const [fr, be, territoire] = await Promise.all([
            _chargerOfficiel('data/sia-airspaces.json', 'sia:airspaces:v12', false),
            _chargerOfficiel('data/be-airspaces.json', 'be:airspaces:v2', true),
            loadTerritoireBeLu(),
        ]);
        _siaItems = [...fr.items, ...be.items];
        _siaOk = fr.ok;
        _beOk = be.ok && !!territoire;
        if (!(_siaOk && _beOk)) _siaEchecTs = Date.now();
        return _siaItems;
    })().finally(() => { _siaEnCours = false; });
    return _siaPending;
}
function _bboxOverlapsBeLu(minLat, minLon, maxLat, maxLon) {
    const [a, b, c, d] = BE_COUVERTURE;
    return minLat <= c && maxLat >= a && minLon <= d && maxLon >= b;
}
export function siaAirspacesOk() { return _siaOk === true; }
export async function itemsOfficiels() {
    const items = await _loadSiaItems();
    return _siaOk ? items : null;
}
export function siaCoversPoint(lat, lon) {
    return lat >= SIA_COVERAGE[0] && lat <= SIA_COVERAGE[2]
        && lon >= SIA_COVERAGE[1] && lon <= SIA_COVERAGE[3];
}
function _bboxOverlapsSia(minLat, minLon, maxLat, maxLon) {
    return minLat <= SIA_COVERAGE[2] && maxLat >= SIA_COVERAGE[0]
        && minLon <= SIA_COVERAGE[3] && maxLon >= SIA_COVERAGE[1];
}
function _siaItemsForArea(minLat, minLon, maxLat, maxLon) {
    if (!_siaItems) return [];
    const out = [];
    for (const it of _siaItems) {
        // Tous les anneaux extérieurs : un MultiPolygon n'est plus ignoré (audit du 06/12/2026).
        const rings = anneauxExterieurs(it.geometry);
        if (!rings.length) continue;
        let a = 90, b = -90, c = 180, d2 = -180;
        for (const ring of rings) for (const [lon, lat] of ring) {
            if (lat < a) a = lat; if (lat > b) b = lat;
            if (lon < c) c = lon; if (lon > d2) d2 = lon;
        }
        if (b >= minLat && a <= maxLat && d2 >= minLon && c <= maxLon) out.push(it);
    }
    return out;
}
export function _dropOpenAipDuplicates(items, sia) {
    const norm = (n) => String(n || '').toUpperCase()
        .replace(/\s+PARTIE\s+(?=[A-Z0-9.]+$)/, ' ')
        .replace(/\b0+(\d)/g, '$1')
        .replace(/\s+/g, ' ').trim();
    const glued = (n) => norm(n).replace(/[^A-Z0-9]/g, '');
    const siaNames = new Set();
    for (const z of sia) {
        const n = String(z.name || '').toUpperCase();
        siaNames.add(n);
        siaNames.add(norm(z.name));
        siaNames.add(glued(z.name));
    }
    const siaRdp = new Set(sia.map(z => _rdpKey(z.name)).filter(Boolean));
    const siaStats = sia.map(s => ({ stat: _geomStats(s), item: s })).filter(x => x.stat);
    const twinFor = (z) => {
        const raw = String(z.name || '').toUpperCase(), n = norm(z.name), g = glued(z.name);
        const rk = _rdpKey(z.name);
        for (const s of sia) {
            const sn = String(s.name || '').toUpperCase();
            if (sn === raw || norm(s.name) === n || glued(s.name) === g) return s;
            if (rk && _rdpKey(s.name) === rk) return s;
        }
        const st = siaStats.length ? _geomStats(z) : null;
        if (st) for (const { stat, item } of siaStats) if (_geomDuplicate(st, stat)) return item;
        return null;
    };
    return items.filter(z => {
        if (sia.includes(z)) return true;
        const dropped = siaNames.has(String(z.name || '').toUpperCase())
            || siaNames.has(norm(z.name)) || siaNames.has(glued(z.name)) || siaRdp.has(_rdpKey(z.name))
            || (() => {
                const st = siaStats.length ? _geomStats(z) : null;
                return !!(st && siaStats.some(({ stat }) => _geomDuplicate(st, stat)));
            })();
        if (!dropped) return true;
        const freqs = (Array.isArray(z.frequencies) ? z.frequencies : []).filter(f => f && f.value);
        if (freqs.length) {
            const twin = twinFor(z);
            if (twin && !twin._be) {
                twin._oaFreqs ||= [];
                for (const f of freqs) {
                    if (!twin._oaFreqs.some(x => x.value === f.value)) twin._oaFreqs.push(f);
                }
            }
        }
        return false;
    });
}
const _REGULATED_KINDS = new Set(['RESTRICTED', 'DANGER', 'PROHIBITED', 'DROP']);
// Zones réglementées openAIP : en France le SIA seul fait foi, à l'étranger openAIP reste la seule source.
// Le rectangle de couverture SIA déborde sur l'Espagne, l'Italie, la Suisse, la Belgique et l'Angleterre :
// une zone n'est écartée que si elle est française, par son nom (« LF-R45 », « ZRT … », « PARACHUTAGE … » ;
// openAIP écrit aussi « LR- » trois zones françaises) ou, sans marque étrangère, par son centre posé dans
// un espace du SIA. « LFA06 ARDENNES » est belge (Low Flying Area), d'où le « LF- » avec tiret.
const _NOM_ZONE_FRANCAISE = /^(?:LF-|LR-|Z[RDI]T\b|PARACHUTAGE\b)/;
const _NOM_ZONE_ETRANGERE = /^(?:L[A-EG-Z]|E[A-Z]|C[A-Z]|K[A-Z])[A-Z]?-?[A-Z]?\d|^LFA\d|^(?:TRA|TSA|HTA)|\((?:PA|UAV|FIRINGAREA|ACRO|AIRWORK|LASERBEAM|ULM)\)| (?:E[A-Z]|L[A-EG-Z])[A-Z]{2}$/;
function _dansAnneau(lon, lat, ring) {
    let dedans = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) dedans = !dedans;
    }
    return dedans;
}
// Belgique et Luxembourg : aucun espace openAIP (_sansOpenAipBeLu, contour de data/territoire-be-lu.json) ; l'AIP
// belge les décrit tous. _aipBelgePrioritaire écarte en plus le double openAIP d'un espace belge qui déborde
// chez un voisin (« EB-R41 », « EBLG TMA1 », « BRUSSELS TMA 2 », secteurs « CTA EAST 4B »).
const _TYPES_AIP_BE = new Set(['RESTRICTED', 'DANGER', 'PROHIBITED', 'CTR', 'TMA', 'CTA', 'RMZ', 'TMZ', 'ATZ', 'GLIDER', 'DROP']);
const _NOM_ESPACE_BELGE = /^EB-?[A-Z]{0,2}\d|^EB[A-Z]{2}\b|^(?!LOWER\b).*\bBRUSSELS\b|^CTA (?:EAST|WEST|SOUTH|NORTH|[EWSN]) ?\d/;
export function _aipBelgePrioritaire(items) {
    // Même terrain écrit autrement (« ANTWERP CTR » pour « ANTWERPEN CTR ») : type et six premières lettres.
    const racine = (z) => `${_decodeType(z)}|${String(z.name || '').toUpperCase()
        .replace(/\b(?:CTR|TMA|CTA|RMZ|TMZ)\b/g, '').replace(/[^A-Z ]/g, ' ').trim().split(/\s+/)[0]?.slice(0, 6) || ''}`;
    const be = items.filter(z => z._be)
        .map(z => ({ st: _geomStats(z), ring: z.geometry?.coordinates?.[0], racine: racine(z) }))
        .filter(s => s.st && Array.isArray(s.ring) && s.ring.length >= 3);
    if (!be.length) return items;
    // Même espace : centre dans le contour belge, ou rectangles englobants communs à plus de moitié (la moyenne
    // des sommets d'un contour concave, CTA EAST 4B, tombe hors de lui).
    const recouvre = (st, liste) => liste.some(({ st: { bbox }, ring }) => {
        if (st.cx >= bbox[0] && st.cx <= bbox[2] && st.cy >= bbox[1] && st.cy <= bbox[3] && _dansAnneau(st.cx, st.cy, ring)) return true;
        const b = st.bbox;
        const iw = Math.min(b[2], bbox[2]) - Math.max(b[0], bbox[0]), ih = Math.min(b[3], bbox[3]) - Math.max(b[1], bbox[1]);
        if (iw <= 0 || ih <= 0) return false;
        const inter = iw * ih;
        return inter / ((b[2] - b[0]) * (b[3] - b[1]) + (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]) - inter) >= 0.5;
    });
    return items.filter(z => {
        if (z._sia || !_TYPES_AIP_BE.has(_decodeType(z))) return true;
        const st = _geomStats(z);
        if (!st) return true;
        if (_NOM_ESPACE_BELGE.test(String(z.name || '').trim().toUpperCase())) return !recouvre(st, be);
        // Une partie luxembourgeoise ou néerlandaise décrite par l'AIP belge n'écarte que son double openAIP
        // posé dans cette même partie, pas l'espace voisin qui porte le même nom.
        const r = racine(z);
        return !recouvre(st, be.filter(b => b.racine === r));
    });
}
const _NOM_BE_LU = /\bE[BL][A-Z]{2}\b|^E[BL]-?[A-Z]?\d|^ELTSA|^EBBU|^LOW FLYING AREA\b|^(?:TRA|TSA|HTA|LFA|CBA)\b|^TRA\/TSA|\bBRUSSELS\b|^LUXEMBOURG\b|\bLUXEMBOURG TMA\b|KLEINE.?BROGEL|ELSENBORN|MEEUWEN/;
const _NOM_VOISIN = /\b(?:EH|ED|ET|LF)[A-Z]{2}\b|^(?:EH|ED|ET)[A-Z]{0,3}[- ]?\d|^LF-|\bMAASTRICHT\b/;
export function _sansOpenAipBeLu(items, territoire = territoireBeLu()) {
    if (!territoire) return items.filter(z => z._sia);
    return items.filter(z => {
        if (z._sia) return true;
        const nom = String(z.name || '').trim().toUpperCase();
        if (_NOM_VOISIN.test(nom)) return true;
        const g = z.geometry;
        if (g?.type === 'Point') return !dansBeLu(g.coordinates?.[1], g.coordinates?.[0], territoire);
        const ring = g?.coordinates?.[0];
        if (!Array.isArray(ring) || !ring.length) return true;
        const pas = Math.max(1, Math.floor(ring.length / 40));
        let dedans = 0, total = 0;
        for (let k = 0; k < ring.length; k += pas) {
            total++;
            if (dansBeLu(ring[k][1], ring[k][0], territoire)) dedans++;
        }
        if (dedans * 2 >= total) return false;
        return !(dedans > 0 && _NOM_BE_LU.test(nom));
    });
}
export function _siaOnlyFrance(items) {
    const sia = items.filter(z => z._sia && !z._be)
        .map(z => ({ st: _geomStats(z), ring: z.geometry?.coordinates?.[0] }))
        .filter(s => s.st && Array.isArray(s.ring) && s.ring.length >= 3);
    const dansLeSia = (lon, lat) => sia.some(({ st: { bbox }, ring }) =>
        lon >= bbox[0] && lon <= bbox[2] && lat >= bbox[1] && lat <= bbox[3] && _dansAnneau(lon, lat, ring));
    return items.filter(z => {
        if (z._sia || !_REGULATED_KINDS.has(_decodeType(z))) return true;
        const nom = String(z.name || '').trim().toUpperCase();
        if (_NOM_ZONE_FRANCAISE.test(nom)) return false;
        if (_NOM_ZONE_ETRANGERE.test(nom)) return true;
        const st = _geomStats(z);
        return !(st && siaCoversPoint(st.cy, st.cx) && dansLeSia(st.cx, st.cy));
    });
}
export async function _loadCellsGrid(minLat, minLon, maxLat, maxLon) {
    await _loadSiaItems();
    const sia = _siaItemsForArea(minLat, minLon, maxLat, maxLon);

    const cells = [];
    for (let lat = Math.floor(minLat); lat < Math.ceil(maxLat); lat++)
        for (let lon = Math.floor(minLon); lon < Math.ceil(maxLon); lon++)
            cells.push([lat, lon]);
    const extra = cellulesRenvoyees(await _renvoisCellules(), cells.map(([la, lo]) => `${la}_${lo}`));
    const [results, resExtra] = await Promise.all([
        Promise.all(cells.map(([la, lo]) => _loadCellItems(la, lo))),
        Promise.all(extra.map(k => _loadCellItems(...k.split('_').map(Number)))),
    ]);
    const items = [...sia];
    for (const r of results) if (r) items.push(...r);
    // Cellules d'origine des zones qui débordent : seules leurs zones qui recoupent la zone demandée.
    const la0 = Math.floor(minLat), lo0 = Math.floor(minLon), la1 = Math.ceil(maxLat), lo1 = Math.ceil(maxLon);
    for (const r of resExtra) {
        for (const z of (r || [])) {
            const rect = rectangleZone(z.geometry?.coordinates, z.radius?.value);
            if (rect && rect[0] < la1 && rect[2] > la0 && rect[1] < lo1 && rect[3] > lo0) items.push(z);
        }
    }
    const horsBeLu = _bboxOverlapsBeLu(minLat, minLon, maxLat, maxLon) ? _sansOpenAipBeLu(items) : items;
    if (sia.length) return { items: dropZrt(_aipBelgePrioritaire(_siaOnlyFrance(_dropOpenAipDuplicates(horsBeLu, sia)))) };
    return { items: dropZrt(horsBeLu) };
}
// Espaces de la zone incomplets : fetchAirspacesForBbox renvoie ce qu'il a, même quand une cellule n'a pas pu
// être chargée (hors ligne, délai dépassé) ou que la base SIA manque. Le plan de vol le signale au lieu de
// présenter une liste partielle comme complète, en France comme ailleurs : openAIP a coupé les requêtes par
// zone de son API, il n'y a plus de repli.
export async function espacesIncomplets(minLat, minLon, maxLat, maxLon) {
    const lat0 = Math.floor(minLat), lon0 = Math.floor(minLon);
    let lat1 = Math.ceil(maxLat), lon1 = Math.ceil(maxLon);
    if (lat1 - lat0 > 12) lat1 = lat0 + 12;
    if (lon1 - lon0 > 12) lon1 = lon0 + 12;
    if (_bboxOverlapsSia(lat0, lon0, lat1, lon1)) {
        await _loadSiaItems();
        if (!siaAirspacesOk()) return true;
        const [a, b, c, d] = BE_COUVERTURE;
        if (!_beOk && minLat <= c && maxLat >= a && minLon <= d && maxLon >= b) return true;
    }
    const cles = [];
    for (let lat = lat0; lat < lat1; lat++) for (let lon = lon0; lon < lon1; lon++) cles.push(`${lat}_${lon}`);
    cles.push(...cellulesRenvoyees(await _renvoisCellules(), cles));
    const lus = await Promise.all(cles.map(k => _loadCellItems(...k.split('_').map(Number))));
    return lus.some(r => !r) || cles.some(k => _cellulesPerimees.has(k));
}
export async function fetchAirspacesForBbox(minLat, minLon, maxLat, maxLon) {
    const lat0 = Math.floor(minLat), lon0 = Math.floor(minLon);
    let lat1 = Math.ceil(maxLat), lon1 = Math.ceil(maxLon);
    if (lat1 - lat0 > 12) lat1 = lat0 + 12;
    if (lon1 - lon0 > 12) lon1 = lon0 + 12;
    const { items } = await _loadCellsGrid(lat0, lon0, lat1, lon1);
    return dropZrt(items);
}
