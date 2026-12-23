
import { chargerJson } from './json-compresse.js';
import {
    AIRSPACE_STYLE, AIRSPACE_GROUPS, styleEspaceControle, espaceControleNonRepresente, _ltaHorsCarte, MAX_BASE_FT, _limitFt, _limitTxt, _rdpKey,
    _expandFileItem, _decodeType, _decodeIcaoClass, _geometryToLatLngs, fetchAirspacesForBbox, espacesIncomplets,
    _ctrLabelNom, _ctrLabelAltDouble, _ctrLabelFreq, zoneSunTimes,
} from './airspaces.js';
import { zoneActiveToday, zoneActivation } from './azba.js';
import { zonePPermanente, routeTraverseAnneau } from './route-zones.js';
import { computeMapBounds, pickTileZoom, safeTileRange, mapArea } from './flight-map-pdf.js';
import { loadZoneFreqServices, zoneFreqInfo, terrainFreqText } from './airspace-freq.js';
import { parseRadioPoints, parseObstacles } from './radio-points.js';
import { obstacleRepresente } from './obstacles-symboles.js';
import { fusionnerReserves, anneauxPrn } from './survol-reglemente.js';
import { loadSiaAux, getSiaAirfield } from './sia-data.js';
import { classifyOaciSymbol, oaciRunwayBearing, oaciLongueurPisteDur, oaciNomCarte, oaciLongueurHm } from './oaci-symbols.js';
import { nomRmzTmz, referenceRdp, zoneFaibleSuperficie, altitudesRdp, rtbaNuitSeule } from './rdp-etiquettes.js';
import { triangleIfrPoints } from './ifr-triangles.js';
const _hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const SCREEN_COLORS = Object.fromEntries(
    Object.entries(AIRSPACE_STYLE).map(([k, v]) => [k, _hexRgb(v.color)])
);
const PRINT_COLORS = SCREEN_COLORS;
const PRINT_WEIGHT = {
    CTR: 0.8, TMA: 0.8, CTA: 0.7, SIV: 1.0, ATZ: 0.6,
    RESTRICTED: 0.9, DANGER: 0.9, PROHIBITED: 1.0, DROP: 0.9,
    'A': 1.0, 'B': 1.0, 'C': 0.9, 'D': 0.8, TMZ: 0.7, RMZ: 0.7,
};
export function chosenGroups() {
    if (typeof document === 'undefined') return null;
    const boxes = [...document.querySelectorAll('input[data-rp-airgroup]')];
    if (!boxes.length) return null;
    return new Set(boxes.filter(b => b.checked).map(b => b.dataset.rpAirgroup));
}
export function normalizeZones(items, { notams = [], now = Date.now(), services = null, groups = null, routePts = null } = {}) {
    const kindToGroup = {};
    for (const [g, def] of Object.entries(AIRSPACE_GROUPS)) for (const k of def.kinds) kindToGroup[k] = g;
    const allowed = groups === null ? null : new Set(
        [...groups].flatMap(g => AIRSPACE_GROUPS[g]?.kinds || [])
    );
    const out = [];
    for (const raw of items || []) {
        const as = raw && raw.geometry ? raw : _expandFileItem(raw);
        if (!as || !as.geometry || !as.geometry.coordinates) continue;
        const nameU = String(as.name || as.designator || '').toUpperCase();
        if (/\bFIR\b|\bUIR\b/.test(nameU) || _ltaHorsCarte(as)) continue;
        const kind0 = _decodeType(as) || 'OTHER';
        if (kind0 === 'CTA') continue;
        if (espaceControleNonRepresente(kind0, as.lowerLimit ?? as.lower)) continue;
        if (!as._sia && (as.type === 10 || as.type === 11 || as.type === 27)) continue;
        const baseFt = _limitFt(as.lowerLimit ?? as.lower) ?? 0;
        if (baseFt > MAX_BASE_FT) continue;
        // Comme à l'écran : une zone active (AZBA, NOTAM) ou une zone P permanente traversée par la route
        // figure toujours, même groupe décoché (audit du 06/12/2026, P2-11).
        const allumee = () => {
            if (kind0 === 'PROHIBITED' && Array.isArray(routePts) && routePts.length >= 2 && zonePPermanente(as.hor)) {
                const rk = (as.radius && typeof as.radius.value === 'number') ? as.radius.value : 5;
                if (_geometryToLatLngs(as.geometry, rk).some(r => routeTraverseAnneau(routePts, r))) return true;
            }
            const cle = _rdpKey(as.name);
            return !!(cle && notams.length) && zoneActivation(cle, notams, now, zoneSunTimes(as, now))?.status === 'ACTIVE';
        };
        if (allowed && !allowed.has(kind0) && !allumee()) continue;

        const kind = kind0;
        const rtbaActive = kind === 'RESTRICTED' && !!as.rtba && allumee();
        const color = PRINT_COLORS[kind] || PRINT_COLORS.OTHER;
        const dashedAzba = notams.length > 0
            && !zoneActiveToday({ hor: as.hor, key: _rdpKey(as.name) }, notams, now, zoneSunTimes(as, now));
        const radiusKm = (as.radius && typeof as.radius.value === 'number') ? as.radius.value : 5;
        const rings = _geometryToLatLngs(as.geometry, radiusKm);
        if (!rings.length) continue;

        const style = AIRSPACE_STYLE[kind] || AIRSPACE_STYLE.OTHER;
        const lo = _limitTxt(as.lowerLimit) || 'SFC';
        const up = _limitTxt(as.upperLimit);
        const ctrTma = kind === 'CTR' || kind === 'TMA';
        let freq = null;
        if (services && (ctrTma || kind === 'SIV')) {
            const fi = zoneFreqInfo(as, kind, services);
            // CTR et TMA : comme sur la carte, fréquence entre parenthèses, astérisque si le service n'est pas H24.
            if (fi) freq = ctrTma ? _ctrLabelFreq(fi.freq, as.hor) : (fi.tag ? `${fi.freq} ${fi.tag}` : fi.freq);
        }
        let cls = null;
        if (ctrTma || kind === 'LTA') {
            try { cls = String(_decodeIcaoClass(as) || as.icaoClass || as.classe || '').trim().toUpperCase(); } catch { cls = ''; }
            if (!/^[A-G]$/.test(cls)) cls = null;
        }
        const sc = cls ? styleEspaceControle(kind, cls) : null;
        const oaci = sc?.bande ? sc : null;
        const DARK = [26, 26, 26];
        const SIVC = [43, 93, 52];
        const MARKED = new Set(['PROHIBITED', 'RESTRICTED', 'DANGER', 'A', 'B', 'C']);
        const SLASH = new Set(['A', 'B', 'C']);
        // Zones R, P, D : bande intérieure rayée à 45°, comme sur la carte.
        const HACHURES = new Set(['RESTRICTED', 'DANGER', 'PROHIBITED']);
        const lineStyle = oaci
            ? { color: _hexRgb(oaci.line), w: kind === 'CTR' ? 0.9 : oaci.lineW * 0.42, dash: kind === 'CTR' ? [4.2, 1.3] : null }
            : kind === 'SIV'
            ? { color: SIVC, w: 2.0, dash: [2, 4.5] }
            : (kind === 'RMZ' || kind === 'TMZ')
                ? { color: DARK, w: 1.0, dash: [3, 3, 8, 3] }
                : kind === 'ATZ'
                ? { color: _hexRgb(style.color), w: 1.0, dash: [0.01, 2.2], cap: 'round' }
                : kind === 'CTR'
                    ? { color: DARK, w: 0.5, dash: [8, 3] }
                    : MARKED.has(kind)
                        ? { color, w: 0.55, dash: null }
                        : { color: DARK, w: 0.5, dash: null };
        const BANDED = { CTR: 5, TMA: 5 };
        out.push({
            rings,
            color: oaci ? _hexRgb(oaci.line) : color, fill: color,
            lineStyle,
            bandW: oaci ? oaci.bandW * 5 / 12 : (BANDED[kind] ?? 0),
            bande: oaci ? _hexRgb(oaci.bande) : null,
            bandeOpacite: oaci ? oaci.bandeOpacite : null,
            crosses: false,
            slashes: SLASH.has(kind),
            hachures: HACHURES.has(kind),
            quadrillage: !!style.quadrillage,
            rtba: rtbaActive,
            nuitSeule: rtbaActive && rtbaNuitSeule(as.horTxt),
            lignesRtba: rtbaActive
                ? altitudesRdp(as.lowerLimit ?? as.lower, as.upperLimit ?? as.upper, as.altitudeMax, as.gestionnaire, { plancher2: as.lowerLimit2, plafond2: as.upperLimit2 }) : null,
            croix: HACHURES.has(kind) && rings.every((r) => zoneFaibleSuperficie(r)),
            // Zones R, P, D : référence (« R 278 ») posée au centre de la zone, ou à côté avec un trait de rappel.
            // RMZ, TMZ et ATZ : leur type et leurs limites.
            ref: HACHURES.has(kind) ? referenceRdp(as.name || as.designator)
                : (kind === 'RMZ' || kind === 'TMZ') ? nomRmzTmz(as.name || as.designator, kind)
                : kind === 'ATZ' ? kind : null,
            nomZone: as.name || as.designator || '',
            refCouleur: (kind === 'RMZ' || kind === 'TMZ' || kind === 'ATZ') ? (kind === 'ATZ' ? _hexRgb(style.color) : DARK) : null,
            refAltitudes: (kind === 'ATZ' || kind === 'RMZ' || kind === 'TMZ') ? altitudesRdp(as.lowerLimit ?? as.lower, as.upperLimit ?? as.upper) : null,
            weight: PRINT_WEIGHT[kind] ?? 0.7,
            dashed: dashedAzba || kind === 'SIV',
            // CTR et TMA : nom et altitudes comme sur la carte (« CTR 2 St NAZAIRE », « SFC - 1500 »),
            // classe dans un carré de la couleur de la zone.
            label: ctrTma ? _ctrLabelNom(as.name || as.designator || style.label, kind) : zoneMapLabel(as, kind, style),
            cls,
            sub: ctrTma ? _ctrLabelAltDouble(as, lo, up || '∞') : (up ? `${lo} - ${up}` : lo),
            kind,
            freq,
        });
    }
    const sigZone = (z) => z.rings.map((r) => r.map(([la, lo]) => la.toFixed(4) + ',' + lo.toFixed(4)).join(';')).join('|');
    const rmz = new Map();
    for (const z of out) if (z.kind === 'RMZ') rmz.set(sigZone(z), z);
    for (const z of out) {
        if (z.kind !== 'TMZ') continue;
        const r = rmz.get(sigZone(z));
        if (r) { r.ref = nomRmzTmz(r.nomZone, 'RMZ-TMZ'); z.ref = r.ref; }
    }
    return out;
}

export function zoneMapLabel(as, kind, style = {}) {
    const name = String(as?.name || style.label || kind).trim();
    if (kind !== 'CTR' && kind !== 'TMA') return name;
    let cls = '';
    try { cls = String(_decodeIcaoClass(as) || as?.icaoClass || as?.classe || '').trim().toUpperCase(); } catch { cls = ''; }
    if (/^[A-G]$/.test(cls) && !new RegExp(`\\(${cls}\\)$`).test(name)) return `${name} (${cls})`;
    return name;
}

const LEGEND_GROUPS = (isFr) => ([
    { kinds: ['CTR'], color: _hexRgb(AIRSPACE_GROUPS.ctr.color), label: isFr ? 'CTR (tirets)' : 'CTR (dashed)', dashed: true },
    { kinds: ['TMA'], color: _hexRgb(AIRSPACE_GROUPS.tma.color), label: isFr ? 'TMA (trait plein)' : 'TMA (solid)' },
    { kinds: ['SIV'], color: _hexRgb(AIRSPACE_GROUPS.siv.color), label: 'SIV', dashed: true },
    { kinds: ['ATZ'], color: _hexRgb(AIRSPACE_GROUPS.atz.color), label: 'ATZ' },
    {
        kinds: ['RESTRICTED', 'PROHIBITED', 'DANGER', 'DROP', 'A', 'B', 'C', 'D'],
        color: _hexRgb(AIRSPACE_GROUPS.rpd.color), label: isFr ? 'Zones R · P · D' : 'R · P · D',
    },
    { kinds: ['TMZ', 'RMZ'], color: _hexRgb(AIRSPACE_GROUPS.tmz.color), label: 'TMZ · RMZ' },
]);
export function zoneLegend(zones, isFr = true) {
    const kinds = new Set(zones.map((z) => z.kind));
    return LEGEND_GROUPS(isFr)
        .filter((g) => g.kinds.some((k) => kinds.has(k)))
        .map((g) => ({ label: g.label, color: g.color, dashed: !!g.dashed }));
}

const TILE_HOSTS = ['a', 'b', 'c'];
const PDF_BASEMAPS = {
    satellite: {
        url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        maxNative: 19, label: 'Esri World Imagery',
    },
    'ign-ortho': {
        url: (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&FORMAT=image/jpeg`,
        maxNative: 19, label: 'IGN — Géoportail — Licence Ouverte 2.0',
    },
    'ign-plan': {
        url: (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&FORMAT=image/png`,
        maxNative: 19, label: 'IGN Plan — Géoportail — Licence Ouverte 2.0',
    },
    osm: {
        url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
        maxNative: 19, label: '© OpenStreetMap contributors',
    },
    terrain: {
        url: (z, x, y) => `https://${TILE_HOSTS[(x + y * 3) % 3]}.tile.opentopomap.org/${z}/${x}/${y}.png`,
        maxNative: 17, label: '© OpenTopoMap (CC-BY-SA)',
    },
};
export function chosenBasemap(storage = null) {
    let saved = null;
    try { saved = (storage || localStorage).getItem('mt-basemap'); } catch { }
    return PDF_BASEMAPS[saved] ? saved : 'ign-plan';
}

export const TILE_FALLBACK_BG = '#F2EFE9';
const TILE_TIMEOUT_MS = 8000;
function _loadTileImg(src, timeoutMs = TILE_TIMEOUT_MS) {
    return new Promise((resolve) => {
        const img = new Image();
        let done = false;
        const end = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
        const t = setTimeout(() => end(null), timeoutMs);
        img.crossOrigin = 'anonymous';
        img.onload = () => end(img.naturalWidth > 0 || img.width > 0 ? img : null);
        img.onerror = () => end(null);
        img.src = src + (src.includes('?') ? '&' : '?') + 'cors=1';
    });
}
export async function compositeBasemapTiles(bounds, range, key) {
    if (typeof document === 'undefined') return null;
    const bm = PDF_BASEMAPS[key] || PDF_BASEMAPS['ign-plan'];
    const bw = range.nx * 256, bh = range.ny * 256;
    let canvas, ctx;
    try {
        canvas = document.createElement('canvas');
        canvas.width = bw; canvas.height = bh;
        ctx = canvas.getContext('2d');
        ctx.fillStyle = TILE_FALLBACK_BG;
        ctx.fillRect(0, 0, bw, bh);
    } catch { return null; }
    const dz = Math.max(0, range.z - bm.maxNative);
    const nz = range.z - dz;
    const ntx0 = Math.floor(range.x0 / 2 ** dz), nty0 = Math.floor(range.y0 / 2 ** dz);
    const ntx1 = Math.floor((range.x0 + range.nx - 1) / 2 ** dz), nty1 = Math.floor((range.y0 + range.ny - 1) / 2 ** dz);
    const scale = 256 * 2 ** dz;
    const jobs = [];
    for (let tx = ntx0; tx <= ntx1; tx++) for (let ty = nty0; ty <= nty1; ty++) jobs.push({ tx, ty });
    const deadline = Date.now() + 30000;
    const loaded = new Set();
    const runPass = async (list) => {
        let i = 0;
        const worker = async () => {
            while (i < list.length && Date.now() < deadline) {
                const j = list[i++];
                const img = await _loadTileImg(bm.url(nz, j.tx, j.ty), Math.max(1000, Math.min(TILE_TIMEOUT_MS, deadline - Date.now())));
                if (img) {
                    ctx.drawImage(img, j.tx * scale - range.x0 * 256, j.ty * scale - range.y0 * 256, scale, scale);
                    loaded.add(j);
                }
            }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
    };
    await runPass(jobs);
    const missing = jobs.filter(j => !loaded.has(j));
    if (missing.length && Date.now() < deadline) await runPass(missing);
    if (!loaded.size) return null;
    try {
        return { z: range.z, single: { data: canvas.toDataURL('image/jpeg', 0.82), fmt: 'JPEG' }, label: bm.label, missingTiles: jobs.length - loaded.size };
    } catch { return null; }
}

export const compositeOtmTiles = (bounds, range) => compositeBasemapTiles(bounds, range, 'terrain');
export async function withOaciInfo(pts) {
    try { await loadSiaAux(); } catch {  }
    let aptByCode = null;
    try {
        let json = null;
        if (typeof document === 'undefined') {
            const { default: fs } = await import('node:fs');
            const { default: path } = await import('node:path');
            const { fileURLToPath } = await import('node:url');
            const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
            json = JSON.parse(fs.readFileSync(path.join(root, 'data', 'airports.json'), 'utf8'));
        } else {
            json = await chargerJson('data/airports.json', { cache: 'no-store' });
        }
        const items = json?.items || json || [];
        aptByCode = new Map((Array.isArray(items) ? items : []).map((a) => [a.icao, a]));
    } catch {  }
    return (pts || []).map((p) => {
        if (!p?.code) return p;
        // Hors France, le symbole vient de data/airports.json (cap et revêtement de la plus longue piste).
        const apt = aptByCode?.get(String(p.code).toUpperCase()) || null;
        const cls = classifyOaciSymbol(p.code, null, null, apt);
        if (!cls) return p;
        const elev = getSiaAirfield(p.code)?.elevFt ?? apt?.elevation;
        return {
            ...p,
            oaci: { icon: cls.icon, bearing: oaciRunwayBearing(p.code, null, apt), longueur: oaciLongueurPisteDur(p.code, null, apt) },
            elevFt: Number.isFinite(elev) ? Math.round(elev) : null,
            nomCarte: oaciNomCarte(p.code, p.name),
            longueurHm: oaciLongueurHm(p.code, apt),
        };
    });
}
export async function collectNavaids(bounds, route) {
    let json = null;
    try {
        if (typeof document === 'undefined') {
            const { default: fs } = await import('node:fs');
            const { default: path } = await import('node:path');
            const { fileURLToPath } = await import('node:url');
            const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
            json = JSON.parse(fs.readFileSync(path.join(root, 'data', 'radio-points.json'), 'utf8'));
        } else {
            json = await chargerJson('data/radio-points.json', { cache: 'no-store' });
        }
    } catch { return []; }
    const parsed = parseRadioPoints(json);
    if (!parsed) return [];
    const all = [];
    for (const k of ['vor', 'vor-dme', 'ndb', 'dme', 'tacan', 'vor-tacan'])
        for (const it of parsed[k] || []) all.push({ kind: k, ident: it.ident, lat: it.lat, lon: it.lon, freq: it.freq, name: it.officialName || null });
    const inBox = all.filter((n) => n.lat >= bounds.minLat && n.lat <= bounds.maxLat
        && n.lon >= bounds.minLon && n.lon <= bounds.maxLon);
    const d2 = (n) => Math.min(...(route || []).map((p) => (p.lat - n.lat) ** 2 + (p.lon - n.lon) ** 2));
    // Les 24 plus proches de la route ; le nombre de moyens omis est gardé pour la légende (audit du 06/12/2026).
    const retenus = inBox.sort((a, b2) => d2(a) - d2(b2)).slice(0, NAVAIDS_MAX);
    retenus.omis = Math.max(0, inBox.length - NAVAIDS_MAX);
    return retenus;
}
export const NAVAIDS_MAX = 24;
// Fichiers des activités aériennes (parachutage, voltige, ballon, aéromodélisme, planeurs).
export const ACTIVITES_FICHIERS = { para: 'parachutage', voltige: 'voltige', ballon: 'ballon', aeromodelisme: 'aeromodelisme', planeur: 'planeur' };
// Sites d'activités dans l'emprise de la carte : [{ kind, site }].
export async function collectActivites(bounds, kinds = null) {
    const out = [];
    for (const [kind, fichier] of Object.entries(ACTIVITES_FICHIERS)) {
        if (kinds && !kinds.has(kind)) continue;
        let json = null;
        try {
            if (typeof document === 'undefined') {
                const { default: fs } = await import('node:fs');
                const { default: path } = await import('node:path');
                const { fileURLToPath } = await import('node:url');
                const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
                json = JSON.parse(fs.readFileSync(path.join(root, 'data', `${fichier}.json`), 'utf8'));
            } else {
                json = await chargerJson(`data/${fichier}.json`);
            }
        } catch { continue; }
        for (const site of json?.items || []) {
            if (site.lat >= bounds.minLat && site.lat <= bounds.maxLat && site.lon >= bounds.minLon && site.lon <= bounds.maxLon) {
                out.push({ kind, site: { ref: site.ref, lat: site.lat, lon: site.lon, ad: site.ad || null, nom: site.nom || null,
                    ...(kind === 'planeur' ? { act: site.act, volumes: site.volumes } : {}) } });
            }
        }
    }
    return out;
}
async function _lireDonnee(fichier) {
    if (typeof document === 'undefined') {
        const { default: fs } = await import('node:fs');
        const { default: path } = await import('node:path');
        const { fileURLToPath } = await import('node:url');
        const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
        return JSON.parse(fs.readFileSync(path.join(root, 'data', fichier), 'utf8'));
    }
    return chargerJson(`data/${fichier}`);
}

export async function collectObstacles(bounds) {
    const dedans = (la, lo) => la >= bounds.minLat && la <= bounds.maxLat && lo >= bounds.minLon && lo <= bounds.maxLon;
    let obstacles = [], feux = [];
    try { obstacles = (parseObstacles(await _lireDonnee('obstacles.json'))?.obstacles || []).filter((o) => obstacleRepresente(o) && dedans(o.lat, o.lon)); } catch { obstacles = []; }
    try { feux = ((await _lireDonnee('feux-sol.json'))?.feux || []).filter((f) => dedans(f.p[0], f.p[1])); } catch { feux = []; }
    return { obstacles, feux };
}

export async function collectSurvols(bounds) {
    const m = 0.1;
    const dedans = ([la, lo]) => la >= bounds.minLat - m && la <= bounds.maxLat + m && lo >= bounds.minLon - m && lo <= bounds.maxLon + m;
    let d = null, parcs = [];
    try { d = await _lireDonnee('survol-reglemente.json'); } catch { d = null; }
    try { parcs = (await _lireDonnee('parcs-nationaux.json'))?.items || []; } catch { parcs = []; }
    let reserves = null;
    try { reserves = await _lireDonnee('reserves-naturelles.json'); } catch { reserves = null; }
    return {
        prn: fusionnerReserves(d?.prn, reserves).filter((i) => (anneauxPrn(i) ? anneauxPrn(i).some((a) => a.some(dedans)) : dedans(i.p))),
        sur: (d?.sur || []).filter((i) => dedans(i.p)),
        parcs: parcs.filter((p) => p.polygones.some((poly) => poly[0].some(dedans))),
    };
}

export async function collectLimitesFir(bounds) {
    let json = null;
    try {
        if (typeof document === 'undefined') {
            const { default: fs } = await import('node:fs');
            const { default: path } = await import('node:path');
            const { fileURLToPath } = await import('node:url');
            const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
            json = JSON.parse(fs.readFileSync(path.join(root, 'data', 'fir-limites.json'), 'utf8'));
        } else {
            json = await chargerJson('data/fir-limites.json');
        }
    } catch { return []; }
    const m = 0.2;
    const dedans = ([la, lo]) => la >= bounds.minLat - m && la <= bounds.maxLat + m && lo >= bounds.minLon - m && lo <= bounds.maxLon + m;
    return (json?.lignes || []).filter((l) => l.c.some(dedans));
}

export async function collectTrianglesIfr(bounds) {
    let json = null;
    try {
        if (typeof document === 'undefined') {
            const { default: fs } = await import('node:fs');
            const { default: path } = await import('node:path');
            const { fileURLToPath } = await import('node:url');
            const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
            json = JSON.parse(fs.readFileSync(path.join(root, 'data', 'ifr-hors-controle.json'), 'utf8'));
        } else {
            json = await chargerJson('data/ifr-hors-controle.json');
        }
    } catch { return []; }
    const dedans = ([la, lo]) => la >= bounds.minLat && la <= bounds.maxLat && lo >= bounds.minLon && lo <= bounds.maxLon;
    return (json?.items || []).map((it) => triangleIfrPoints(it)).filter((pts) => pts.some(dedans));
}
export async function buildFlightMapData({
    isFr = true, generatedLabel = '', routeLabel = '',
    route = [], alternates = [], notams = [], heureVolMs = Date.now(),
} = {}) {
    if (!route.length && !alternates.length) return null;
    const bounds = computeMapBounds(route, alternates, { aspect: mapArea().w / mapArea().h });
    const z = pickTileZoom(bounds);
    const range = safeTileRange(bounds, z);

    let tiles = null;
    try { tiles = await compositeBasemapTiles(bounds, range, chosenBasemap()); } catch {  }
    // Espaces non chargés (hors ligne, cellule en échec, base SIA d'un autre cycle) : la carte le dit, comme le
    // profil d'élévation (« ESPACES AÉRIENS INCOMPLETS ») ; audit du 06/12/2026.
    let items = [];
    let espacesKo = false;
    try {
        items = await fetchAirspacesForBbox(bounds.minLat, bounds.minLon, bounds.maxLat, bounds.maxLon) || [];
    } catch { espacesKo = true; }
    try { espacesKo = espacesKo || await espacesIncomplets(bounds.minLat, bounds.minLon, bounds.maxLat, bounds.maxLon); } catch {  }
    let services = null;
    try { services = await loadZoneFreqServices(); } catch {  }
    const withTerrainFreq = async (pts) => {
        const out = [];
        for (const p of pts || []) {
            if (!p || !p.code) { out.push(p); continue; }
            let t = null;
            try { t = await terrainFreqText(p.code); } catch {  }
            out.push(t ? { ...p, freq: t } : p);
        }
        return out;
    };
    const routeT = await withOaciInfo(await withTerrainFreq(route));
    const alternatesT = await withOaciInfo(await withTerrainFreq(alternates));

    const groupes = chosenGroups();
    const routePts = (route || []).filter(p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon)).map(p => [p.lat, p.lon]);
    const zones = normalizeZones(items, { notams, now: heureVolMs, services, groups: groupes, routePts });
    // Aucun groupe coché : la carte le dit, pour qu'une carte sans espaces ne passe pas pour un ciel libre.
    const sansGroupe = groupes !== null && groupes.size === 0;
    const legend = zoneLegend(zones, isFr);
    const hasAzbaDash = zones.some((zn) => zn.dashed && zn.kind !== 'SIV');
    const navaids = await collectNavaids(bounds, route);
    // Activités aériennes : toujours reprises, comme sur la carte où elles s'affichent d'office dès le zoom 10.
    const activites = await collectActivites(bounds);
    const trianglesIfr = await collectTrianglesIfr(bounds);
    const limitesFir = sansGroupe ? [] : await collectLimitesFir(bounds);
    const survols = await collectSurvols(bounds);
    const obstacles = await collectObstacles(bounds);
    return {
        isFr, generatedLabel, routeLabel,
        bounds, tiles,
        route: routeT, alternates: alternatesT, zones, legend, navaids, activites, trianglesIfr, limitesFir, survols, obstacles,
        legendNote: [
            espacesKo ? (isFr ? 'ESPACES AÉRIENS INCOMPLETS : données non chargées, vérifiez la carte VAC et l\u2019AIP'
                : 'INCOMPLETE AIRSPACE: data not loaded, check the VAC chart and the AIP') : '',
            tiles?.missingTiles > 0 ? (isFr ? `Fond de carte incomplet : ${tiles.missingTiles} tuile(s) manquante(s)`
                : `Incomplete basemap: ${tiles.missingTiles} missing tile(s)`) : '',
            navaids.omis > 0 ? (isFr ? `Radiophares : les ${NAVAIDS_MAX} plus proches de la route (${navaids.omis} omis)`
                : `Radio aids: the ${NAVAIDS_MAX} closest to the route (${navaids.omis} omitted)`) : '',
            sansGroupe ? (isFr ? 'Espaces aériens non cochés sur la carte : seules les zones actives et les P traversées figurent'
                : 'No airspace group ticked on the map: only active areas and crossed P areas are shown') : '',
            hasAzbaDash ? (isFr ? 'Plein : active ou sans info · pointillé : non active ce jour (AZBA)'
                : 'Solid: active or unknown · dashed: not active today (AZBA)') : '',
        ].filter(Boolean).join('\n'),
    };
}
