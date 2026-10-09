// Collecteur de la carte de vol imprimable (B7) — pont entre les données
// applicatives et le module pur flight-map-pdf.js :
//   - normalizeZones() : items d espaces (cellules SIA/openAIP, format
//     compact ou étendu) -> descripteurs normalisés pour le tracé PDF,
//     avec les MÊMES filtres et la même sémantique AZBA que le rendu de
//     la carte régionale (plancher > FL195 écarté, FIR/UIR/LTA exclues,
//     pointillé = « par NOTAM » sans activation aujourd hui) ;
//   - buildFlightMapData() : emprise + zoom + tuiles OpenTopoMap
//     recomposées en une seule image JPEG (canvas) + zones, prêt pour
//     drawFlightMapPage().
//
// Node-safe : normalizeZones/zoneLegend sont pures (importées par la
// maquette test/gen-apercu-flight-map.mjs) ; les parties navigateur
// (canvas, fetch tuiles) sont gardées par typeof document.

import {
    AIRSPACE_STYLE, AIRSPACE_GROUPS, MAX_BASE_FT, _limitFt, _limitTxt, _rdpKey,
    _expandFileItem, _decodeType, _geometryToLatLngs, fetchAirspacesForBbox,
} from './airspaces.js';
import { zoneActiveToday } from './azba.js';
import { computeMapBounds, pickTileZoom, safeTileRange, mapArea } from './flight-map-pdf.js';
import { loadZoneFreqServices, zoneFreqInfo, terrainFreqText } from './airspace-freq.js';
import { parseRadioPoints } from './radio-points.js';
import { loadSiaAux, getSiaAirfield, getSiaRunways } from './sia-data.js';
import { classifyOaciSymbol, oaciRunwayBearing } from './oaci-symbols.js';

// Palette IMPRESSION = COULEURS ÉCRAN EXACTES (retour pilote 08/10 : « le
// rendu PDF doit être à l'identique du paramétrage de la carte, TOUT doit
// être identique ») — l'ancienne palette assombrie d'un cran est abandonnée.
const _hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const SCREEN_COLORS = Object.fromEntries(
    Object.entries(AIRSPACE_STYLE).map(([k, v]) => [k, _hexRgb(v.color)])
);
const PRINT_COLORS = SCREEN_COLORS;   // nom historique conservé (tests/imports)
const PRINT_WEIGHT = {
    CTR: 0.8, TMA: 0.8, CTA: 0.7, SIV: 1.0, ATZ: 0.6,
    RESTRICTED: 0.9, DANGER: 0.9, PROHIBITED: 1.0, DROP: 0.9,
    'A': 1.0, 'B': 1.0, 'C': 0.9, 'D': 0.8, TMZ: 0.7, RMZ: 0.7,
};
/** Familles (groups) cochées dans le menu « Espaces » de la carte —
 *  LA SOURCE DE VÉRITÉ du paramétrage pilote (retour 08/10 : le PDF doit
 *  montrer exactement ce qui est affiché). Lit les cases du DOM ; null si
 *  le menu n'existe pas (Node/maquette : aucun filtrage) ou aucune case
 *  (pilote n'a rien coché → AUCUNE zone, comme à l'écran). */
export function chosenGroups() {
    if (typeof document === 'undefined') return null;
    const boxes = [...document.querySelectorAll('input[data-rp-airgroup]')];
    if (!boxes.length) return null;
    return new Set(boxes.filter(b => b.checked).map(b => b.dataset.rpAirgroup));
}

/** Items d espaces -> zones normalisées pour le PDF.
 *  notams : dossier NOTAM courant (vide = trait plein partout — pas
 *  d info ≠ inactive, même règle que la carte).
 *  services : index des fréquences officielles par organisme
 *  (loadZoneFreqServices) — les zones SIV/CTR/TMA/CTA reçoivent une
 *  3e ligne « freq » pour leur étiquette (retour pilote 22/09) ;
 *  null = résolution sautée, étiquettes à 2 lignes comme avant. */
export function normalizeZones(items, { notams = [], now = Date.now(), services = null, groups = null } = {}) {
    // Familles AUTORISÉES par le paramétrage pilote (menu Espaces) :
    // groups = null → pas de filtrage (Node/maquette) ; Set vide → AUCUNE
    // zone (le pilote n'a rien coché : la carte écran est vide de zones,
    // le PDF l'est aussi — retour 08/10 « identique sur tous les
    // paramètres »).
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
        if (/\bFIR\b|\bUIR\b|\bLTA\b/.test(nameU)) continue;
        const kind0 = _decodeType(as) || 'OTHER';
        if (kind0 === 'CTA') continue;   // retiré comme sur la carte (pilote 28/09)
        if (!as._sia && (as.type === 10 || as.type === 11 || as.type === 27)) continue;
        const baseFt = _limitFt(as.lowerLimit ?? as.lower) ?? 0;
        if (baseFt > MAX_BASE_FT) continue;
        if (allowed && !allowed.has(kind0)) continue;   // famille non cochée à l'écran

        const kind = kind0;
        const color = PRINT_COLORS[kind] || PRINT_COLORS.OTHER;
        const dashedAzba = notams.length > 0
            && !zoneActiveToday({ hor: as.hor, key: _rdpKey(as.name) }, notams, now, null);
        const radiusKm = (as.radius && typeof as.radius.value === 'number') ? as.radius.value : 5;
        const rings = _geometryToLatLngs(as.geometry, radiusKm);
        if (!rings.length) continue;

        const style = AIRSPACE_STYLE[kind] || AIRSPACE_STYLE.OTHER;
        const lo = _limitTxt(as.lowerLimit) || 'SFC';
        const up = _limitTxt(as.upperLimit);
        // Fréquence radio (SIV/CTR/TMA/CTA uniquement, jamais inventée —
        // airspace-freq.js : overrides > champ f SIA > services SIA >
        // legs openAIP du dédoublonnage).
        let freq = null;
        if (services && (kind === 'CTR' || kind === 'TMA' || kind === 'SIV')) {
            const fi = zoneFreqInfo(as, kind, services);
            if (fi) freq = fi.tag ? `${fi.freq} ${fi.tag}` : fi.freq;
        }
        // Style « carte OACI » (identique à la carte régionale — pilote
        // 28/09) : limite FINE sombre + BANDE claire intérieure pour les
        // familles à bande ; SIV pointillé vert sapin ; RMZ/TMZ noir
        // court-long-court ; CTR pointillé long.
        const DARK = [26, 26, 26];
        const SIVC = [43, 93, 52];
        // Familles à MARQUES INTÉRIEURES (pilote 30/09) : P = croix « XXX »,
        // R/D/CBA frontalières (RESTRICTED/DANGER/A/B/C) = hachures « /// »
        // — ligne fine PLEINE de la couleur de famille, plus de bande.
        const MARKED = new Set(['PROHIBITED', 'RESTRICTED', 'DANGER', 'A', 'B', 'C']);
        const SLASH = new Set(['RESTRICTED', 'DANGER', 'A', 'B', 'C']);
        const lineStyle = kind === 'SIV'
            ? { color: SIVC, w: 2.0, dash: [2, 4.5] }
            : (kind === 'RMZ' || kind === 'TMZ')
                ? { color: DARK, w: 1.0, dash: [3, 3, 8, 3] }   // ×2 (pilote 30/09)
                : kind === 'CTR'
                    ? { color: DARK, w: 0.5, dash: [8, 3] }
                    : MARKED.has(kind)
                        ? { color, w: 0.55, dash: null }
                        : { color: DARK, w: 0.5, dash: null };
        const BANDED = { CTR: 5, TMA: 5 };   // P/R/D : marques intérieures, pas de bande
        out.push({
            rings,
            color, fill: color,
            lineStyle,
            bandW: BANDED[kind] ?? 0,
            // Zones P : croix ; R/D/CBA : hachures — tracées par
            // flight-map-pdf.js (_crossSegments2D, comme l'écran).
            crosses: kind === 'PROHIBITED',
            slashes: SLASH.has(kind),
            weight: PRINT_WEIGHT[kind] ?? 0.7,
            // SIV : pointillé PERMANENT (représentation SIA) ; les autres
            // familles ne le deviennent que par la sémantique AZBA.
            dashed: dashedAzba || kind === 'SIV',
            label: String(as.name || style.label || kind).trim(),
            sub: up ? `${lo} - ${up}` : lo,
            kind,
            freq,
        });
    }
    return out;
}

const LEGEND_GROUPS = (isFr) => ([
    // Couleurs = CELLES DU MENU « ESPACES » (AIRSPACE_GROUPS) — identiques
    // à l'écran (retour pilote 08/10).
    { kinds: ['CTR'], color: _hexRgb(AIRSPACE_GROUPS.ctr.color), label: 'CTR' },
    { kinds: ['TMA'], color: _hexRgb(AIRSPACE_GROUPS.tma.color), label: 'TMA' },
    { kinds: ['SIV'], color: _hexRgb(AIRSPACE_GROUPS.siv.color), label: 'SIV', dashed: true },
    { kinds: ['ATZ'], color: _hexRgb(AIRSPACE_GROUPS.atz.color), label: 'ATZ' },
    {
        kinds: ['RESTRICTED', 'PROHIBITED', 'DANGER', 'DROP', 'A', 'B', 'C', 'D'],
        color: _hexRgb(AIRSPACE_GROUPS.rpd.color), label: isFr ? 'Zones R · P · D' : 'R · P · D',
    },
    { kinds: ['TMZ', 'RMZ'], color: _hexRgb(AIRSPACE_GROUPS.tmz.color), label: 'TMZ · RMZ' },
]);

/** Échantillons de légende pour les familles RÉELLEMENT présentes. */
export function zoneLegend(zones, isFr = true) {
    const kinds = new Set(zones.map((z) => z.kind));
    return LEGEND_GROUPS(isFr)
        .filter((g) => g.kinds.some((k) => kinds.has(k)))
        .map((g) => ({ label: g.label, color: g.color, dashed: !!g.dashed }));
}

// ---------------------------------------------------------------------------
// Partie NAVIGATEUR (maquette Node : ces fonctions retournent null).
// ---------------------------------------------------------------------------

const TILE_HOSTS = ['a', 'b', 'c'];

// Fonds de carte du PDF (retour pilote 08/10 : « le fond de carte choisi »
// sur la carte régionale doit se retrouver sur la carte imprimable) —
// mêmes sources que BASEMAPS (regional-map.js), choix persisté dans
// localStorage 'mt-basemap', même DÉFAUT ign-plan. maxNative : au-delà,
// les tuiles sont servies agrandies (OTM s'arrête à z17).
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

/** Fond choisi par le pilote sur la carte régionale (mt-basemap), défaut
 *  ign-plan comme à l'écran. Exporté pour les tests. */
export function chosenBasemap(storage = null) {
    let saved = null;
    try { saved = (storage || localStorage).getItem('mt-basemap'); } catch { }
    return PDF_BASEMAPS[saved] ? saved : 'ign-plan';
}

function _loadTileImg(src) {
    return new Promise((resolve) => {
        const img = new Image();
        // crossorigin=anonymous : les cinq sources servent ACAO:* — le
        // canvas reste NON TAINT (toDataURL OK). PIÈGE (QA 08/10) : le
        // fetch() de ces tuiles échoue depuis la page sur OSM/Esri/IGN
        // (seul OpenTopoMap y passe) alors que <img crossorigin> marche
        // partout — même chemin de chargement que l'affichage Leaflet.
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
}

/** Mosaïque de tuiles du FOND CHOISI recomposée en UNE image JPEG aux
 *  bornes exactes de l'emprise (canvas) — la carte tient en un seul objet
 *  dans le PDF (~300 Ko) au lieu de ~30 tuiles. Le zoom natif du fond
 *  peut être inférieur au zoom d'emprise (OTM z17) : les tuiles natives
 *  sont alors agrandies à l'échelle de l'emprise. Hors ligne : null
 *  (repli vectoriel blanc, tracé conservé). Retourne {z, single, label} ;
 *  compositeOtmTiles conservé comme alias pour les outils existants. */
export async function compositeBasemapTiles(bounds, range, key) {
    if (typeof document === 'undefined') return null;
    const bm = PDF_BASEMAPS[key] || PDF_BASEMAPS['ign-plan'];
    const bw = range.nx * 256, bh = range.ny * 256;
    let canvas, ctx;
    try {
        canvas = document.createElement('canvas');
        canvas.width = bw; canvas.height = bh;
        ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fdfcf8';
        ctx.fillRect(0, 0, bw, bh);
    } catch { return null; }

    // Grille native : dz niveaux sous le zoom d'emprise, chaque tuile
    // native couvre 2^dz tuiles d'emprise (dessin agrandi).
    const dz = Math.max(0, range.z - bm.maxNative);
    const nz = range.z - dz;
    const ntx0 = Math.floor(range.x0 / 2 ** dz), nty0 = Math.floor(range.y0 / 2 ** dz);
    const ntx1 = Math.floor((range.x0 + range.nx - 1) / 2 ** dz), nty1 = Math.floor((range.y0 + range.ny - 1) / 2 ** dz);
    const scale = 256 * 2 ** dz;
    const jobs = [];
    for (let tx = ntx0; tx <= ntx1; tx++) for (let ty = nty0; ty <= nty1; ty++) jobs.push({ tx, ty });

    // File à 4 tuiles parallèles (les serveurs communautaires refusent
    // les rafales) ; les tuiles déjà affichées à l'écran sont chaudes en
    // cache HTTP — l'export n'ajoute quasiment rien. Budget global 20 s :
    // au-delà on rend la mosaïque PARTIELLE (trous blancs) plutôt que de
    // bloquer l'impression du dossier.
    const deadline = Date.now() + 20000;
    let i = 0, failed = 0;
    const worker = async () => {
        while (i < jobs.length && Date.now() < deadline) {
            const j = jobs[i++];
            const img = await _loadTileImg(bm.url(nz, j.tx, j.ty));
            if (img) ctx.drawImage(img, j.tx * scale - range.x0 * 256, j.ty * scale - range.y0 * 256, scale, scale);
            else failed++;
        }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (failed >= jobs.length) return null;   // rien : repli vectoriel
    try {
        return { z: range.z, single: { data: canvas.toDataURL('image/jpeg', 0.82), fmt: 'JPEG' }, label: bm.label };
    } catch { return null; }
}

export const compositeOtmTiles = (bounds, range) => compositeBasemapTiles(bounds, range, 'terrain');

/** Classement OACI + élévation de chaque terrain du plan : la carte du
 *  PDF dessine les MÊMES symboles que la carte régionale (classification
 *  SIA statut/piste + cap réel, cf. oaci-symbols.js). Hors France → null
 *  (le point garde son marqueur de plan). */
export async function withOaciInfo(pts) {
    try { await loadSiaAux(); } catch { /* getters vides → classement null */ }
    let elevByCode = null;
    try {
        let json = null;
        if (typeof document === 'undefined') {
            const { default: fs } = await import('node:fs');
            const { default: path } = await import('node:path');
            const { fileURLToPath } = await import('node:url');
            const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
            json = JSON.parse(fs.readFileSync(path.join(root, 'data', 'airports.json'), 'utf8'));
        } else {
            const res = await fetch('data/airports.json', { cache: 'no-store' });
            if (res.ok) json = await res.json();
        }
        const items = json?.items || json || [];
        elevByCode = new Map((Array.isArray(items) ? items : []).map((a) => [a.icao, a.elevation]));
    } catch { /* élévation absente : 3e ligne = fréquence seule */ }
    return (pts || []).map((p) => {
        if (!p?.code || !/^LF/i.test(p.code)) return p;
        const cls = classifyOaciSymbol(p.code);
        if (!cls) return p;
        const elev = elevByCode?.get(p.code);
        return {
            ...p,
            oaci: { icon: cls.icon, bearing: oaciRunwayBearing(p.code) },
            elevFt: Number.isFinite(elev) ? Math.round(elev) : null,
        };
    });
}

/** Radiophares dans l'emprise, triés par distance à la route (max 24).
 *  Node (maquette) : lecture directe du fichier ; navigateur : fetch. */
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
            const res = await fetch('data/radio-points.json', { cache: 'no-store' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            json = await res.json();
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
    return inBox.sort((a, b2) => d2(a) - d2(b2)).slice(0, 24);
}

/** Assemblage complet pour drawFlightMapPage() — null si rien à tracer
 *  (ni route ni terrain). Jamais throw : chaque source dégrade seule. */
export async function buildFlightMapData({
    isFr = true, generatedLabel = '', routeLabel = '',
    route = [], alternates = [], notams = [],
} = {}) {
    if (!route.length && !alternates.length) return null;
    const bounds = computeMapBounds(route, alternates, { aspect: mapArea().w / mapArea().h });
    const z = pickTileZoom(bounds);
    const range = safeTileRange(bounds, z);

    let tiles = null;
    try { tiles = await compositeBasemapTiles(bounds, range, chosenBasemap()); } catch { /* repli */ }
    let items = [];
    try {
        items = await fetchAirspacesForBbox(bounds.minLat, bounds.minLon, bounds.maxLat, bounds.maxLon) || [];
    } catch { /* zones absentes : la route et les terrains restent */ }

    // Fréquences officielles par organisme (65 Ko, cache session) —
    // indisponibles (hors ligne) : étiquettes de zones à 2 lignes.
    let services = null;
    try { services = await loadZoneFreqServices(); } catch { /* neutre */ }

    // Fréquences A/A-AFIS des terrains du plan (retour pilote 22/09) :
    // ligne « 122.605 AFIS » sous le code, même chaîne officielle que
    // le widget terrain (overrides > eAIP ⊕ XML > openAIP).
    const withTerrainFreq = async (pts) => {
        const out = [];
        for (const p of pts || []) {
            if (!p || !p.code) { out.push(p); continue; }
            let t = null;
            try { t = await terrainFreqText(p.code); } catch { /* neutre */ }
            out.push(t ? { ...p, freq: t } : p);
        }
        return out;
    };
    const routeT = await withOaciInfo(await withTerrainFreq(route));
    const alternatesT = await withOaciInfo(await withTerrainFreq(alternates));

    const zones = normalizeZones(items, { notams, now: Date.now(), services, groups: chosenGroups() });
    const legend = zoneLegend(zones, isFr);
    const hasAzbaDash = zones.some((zn) => zn.dashed && zn.kind !== 'SIV');

    // Radiophares OACI de l'emprise (VOR / VOR-DME / NDB / DME ENR) —
    // mêmes données que la carte régionale (SIA prioritaire France,
    // openAIP pour le reste du monde), dessinés à l'identique sur la
    // carte du PDF (harmonisation pilote 28/09). Triés par distance à la
    // route, plafonnés pour rester lisibles à l'échelle A5.
    const navaids = await collectNavaids(bounds, route);
    return {
        isFr, generatedLabel, routeLabel,
        bounds, tiles,
        route: routeT, alternates: alternatesT, zones, legend, navaids,
        legendNote: hasAzbaDash
            ? (isFr ? 'Plein : active ou sans info · pointillé : non active ce jour (AZBA)'
                : 'Solid: active or unknown · dashed: not active today (AZBA)')
            : '',
    };
}
