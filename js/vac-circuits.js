/* ================================================================
 * VAC CIRCUITS — circuits de piste des cartes VAC sur la carte régionale
 * ================================================================
 *
 * FONCTIONNALITÉ (retour pilote 10/10)
 * ---------------
 * Bouton « Circuit VAC » (rangée 1, juste après « Terrain ») : zoome au
 * niveau 11 sur le terrain courant et dessine son(ses) circuit(s) de
 * piste tel(s) que publié(s) sur la carte VAC du SIA — sens (main
 * gauche/droite par QFU), altitude (AMSL + hauteur AAL) et dimensions
 * des jambes relevés sur la carte. La couche apparaît dès le zoom ≥ 11
 * (elle disparaît en dessous — retour pilote 10/10, initialement 14).
 *
 * SOURCE
 * ------
 * data/vac-circuits.json — extrait de l'Atlas-VAC SIA (data/vac-sia/)
 * par scripts/fetch-vac-circuits.py : altitude = cote TEXTUELLE de la
 * carte (« 1400 (1000) »), sens = flèches du circuit, dimensions =
 * longueur des jambes en multiples de la longueur de piste. L'extraction
 * est AUTOMATIQUE : chaque circuit non confirmé porte verified=false et
 * s'affiche avec le badge « à vérifier » — le pilote valide terrain par
 * terrain (la correction fige verified=true dans le JSON).
 *
 * GÉOMÉTRIE (pure et testée — buildPatternPoints)
 * ---------
 * Rectangle de circuit reconstruit depuis les seuils OFFICIELS SIA
 * (js/sia-data.js) : le circuit part du seuil servi (départ vent
 * debout), dépasse le seuil opposé de beyond×L, s'écarte latéralement
 * de offset×L du côté dicté par le sens (gauche du QFU = main gauche),
 * revient en vent arrière puis étape de base et finale. Les multiples
 * beyond/offset viennent de la VAC quand ils ont pu être mesurés.
 * ================================================================ */

import { state, escapeHtml } from './core.js';
import { bigDataUrl } from './data-base.js';
import { getSiaRunways } from './sia-data.js';
import { fetchVac } from './vac-viewer.js';

// ---- Données ------------------------------------------------------

let _dataPromise = null;
let _dataset = null;   // dernier jeu chargé (couleurs globales…)

/** Couleurs d'aplats supprimées sur TOUS les terrains (sélection pilote,
 *  racine « removeColors » du dataset). */
export function getRemoveColors() {
    return Array.isArray(_dataset?.removeColors) ? _dataset.removeColors : [];
}

/** OACI des terrains dont le calage circuit VAC a été VALIDÉ par le pilote
 *  (anchor « calage-pilote ») — coche ✓ debug sur la carte. */
export async function getPilotCalibratedList() {
    await loadCircuits();
    const out = [];
    for (const [k, ad] of Object.entries(_dataset?.items || {})) {
        if (ad?.overlay?.anchor === 'calage-pilote') out.push(k);
    }
    return out;
}

function loadCircuits() {
    // Échec/timeout JAMAIS mis en cache : un fetch coincé (p. ex. service
    // worker en cours d'activation) ne doit pas geler la couche pour la
    // session — le prochain clic relance le chargement.
    if (!_dataPromise) {
        _dataPromise = (async () => {
            try {
                // CHEMIN RELATIF, PAS bigDataUrl : le dataset est publié DANS
                // /test/ par deploy:test — via bigDataUrl il serait lu à la
                // RACINE (prod = vieux dataset pré-campagne, retour pilote
                // 22/10 « la carte LFRD n'apparaît pas sur test »). Seuls les
                // GROS dossiers (vac-sia, airspaces/cells) passent par la
                // racine, via leurs appels dédiés dans vac-viewer/airspaces.
                const r = await fetch('data/vac-circuits.json',
                    { cache: 'no-store', signal: AbortSignal.timeout(8000) });
                if (!r.ok) return null;
                const d = await r.json();
                if (d && d.items) { _dataset = d; return d; }
                return null;
            } catch { return null; }
        })();
        _dataPromise.then(d => { if (!d) _dataPromise = null; }).catch(() => { });
    }
    return _dataPromise;
}

/** Circuits d'un terrain : { name, patterns:[…] } ou null. */
export async function getCircuitsFor(icao) {
    const d = await loadCircuits();
    return d?.items?.[String(icao || '').toUpperCase()] || null;
}

/** Cycle AIRAC du jeu de circuits (ex. « 2026-10-01 ») ou ''. */
export async function getCircuitsAirac() {
    const d = await loadCircuits();
    return d?.airac || '';
}

// ---- Géométrie pure (testable Node, sans Leaflet) -----------------

const NM_PER_DEG_LAT = 60;
const _rad = d => d * Math.PI / 180;

/**
 * Points du circuit d'un QFU, dans l'ORDRE DE VOL.
 * @param {object} pattern {qfu, sens:'G'|'D'|null, geo:{beyond,offset}}
 * @param {object} runway  Piste SIA {t1:{id,lat,lon}, t2:{id,lat,lon}, len}
 *                         (t1/t2 dans n'importe quel ordre).
 * @returns {{pts:Array<[lat,lon]>, headingDeg:number, sens:string,
 *            servedId:string, lenNm:number}|null}
 */
export function buildPatternPoints(pattern, runway) {
    if (!pattern || !runway || !runway.t1 || !runway.t2) return null;
    const qfu = String(pattern.qfu || '').toUpperCase();
    const t1 = runway.t1, t2 = runway.t2;
    // Seuil servi = celui dont le désignateur correspond au QFU.
    const served = String(t1.id).toUpperCase() === qfu ? t1
        : String(t2.id).toUpperCase() === qfu ? t2 : null;
    const far = served === t1 ? t2 : served === t2 ? t1 : null;
    if (!served || !far) return null;

    // Repère local Est/Nord en NM autour du seuil servi.
    const coslat = Math.cos(_rad(served.lat));
    const toEn = (lat, lon) => ({
        E: (lon - served.lon) * coslat * NM_PER_DEG_LAT,
        N: (lat - served.lat) * NM_PER_DEG_LAT,
    });
    const toLatLon = (p) => [
        served.lat + p.N / NM_PER_DEG_LAT,
        served.lon + p.E / (coslat * NM_PER_DEG_LAT),
    ];

    const f = toEn(far.lat, far.lon);
    const lenNm = Math.hypot(f.E, f.N) || (runway.len ? runway.len / 1852 : 0.8);
    if (!lenNm) return null;
    const along = { E: f.E / lenNm, N: f.N / lenNm };       // cap de décollage/atterrissage
    // Gauche du cap (sens trigonométrique, Nord vers le haut).
    const left = { E: -along.N, N: along.E };
    const sens = pattern.sens === 'D' ? 'D' : pattern.sens === 'G' ? 'G' : (pattern.sens ?? null);
    // Main gauche = jambes à GAUCHE du cap QFU ; sens inconnu → tracé à
    // gauche MAIS sans chevrons (le pilote valide).
    const side = sens === 'D' ? { E: -left.E, N: -left.N } : left;

    const beyond = Math.max(0.05, Number(pattern.geo?.beyond) || 0.4);
    const offset = Math.max(0.15, Number(pattern.geo?.offset) || 1.0);
    const move = (p, dir, dist) => ({ E: p.E + dir.E * dist, N: p.N + dir.N * dist });

    const P0 = { E: 0, N: 0 };                                        // seuil servi (vent debout)
    const P1 = move(move(P0, along, lenNm), along, beyond * lenNm);   // fin vent debout
    const P2 = move(P1, side, offset * lenNm);                        // fin travers
    const P3 = move(move(P0, along, -beyond * lenNm), side, offset * lenNm);  // fin vent arrière
    const P4 = move(move(P0, along, -0.18 * lenNm), side, 0.55 * offset * lenNm);  // étape de base
    const P5 = move(P0, along, -0.10 * lenNm);                        // finale (dans l'axe)

    let headingDeg = (Math.atan2(along.E, along.N) * 180 / Math.PI + 360) % 360;
    return {
        pts: [P0, P1, P2, P3, P4, P5].map(toLatLon),
        headingDeg,
        sens,
        servedId: String(served.id).toUpperCase(),
        lenNm,
    };
}

// ---- Couche Leaflet + bouton -------------------------------------

const MIN_ZOOM = 11;   // réglages DÉFAUT pilote 10/10 : visible z≥11, opacité 100 %

// RÈGLE PILOTE 11/10 : le PANNEAU de réglage (opacité, cadre, rotation,
// pipette, gomme, export/import) est un OUTIL DE DEBUG — présent à l'écran
// UNIQUEMENT en local (localhost/127.0.0.1), JAMAIS en production NI sur le
// canal /test/ (règle pilote 22/10 : le debug se fait uniquement en local).
const DEBUG_TOOLS = typeof location !== 'undefined'
    && (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(location.hostname));
// Règle pilote 22/10 (revue) : le BOUTON « Circuit VAC » et la carte VAC du
// terrain sélectionné existent AUSSI sur le canal /test/ (préversion à
// valider) — mais SANS les instruments de debug (panneau de réglage, badges,
// pastilles, mode « toutes les cartes » : localhost uniquement). La prod
// n'a ni le bouton ni le calque (règle 18/10).
const VAC_ON_TEST = typeof location !== 'undefined'
    && location.pathname.startsWith('/test/');

/**
 * Monte le bouton « Circuit VAC » (appelé par regional-map juste après
 * le bouton « Terrain »).
 * @param {HTMLElement} row Rangée 1 de la barre de contrôles.
 * @param {object} ctx { getMap(), getIcao(), getAirportLatLon() }
 * @returns {{refresh:function}} refresh(icao) — nouveau terrain courant.
 */
export function mountCircuitVacButton(row, ctx) {
    // PROD : PAS de bouton « Circuit VAC » (règle pilote 18/10). localhost :
    // tout. /test/ : bouton + carte du terrain courant SEUL (règle 22/10).
    if (!DEBUG_TOOLS && !VAC_ON_TEST) return { refresh() { } };
    const isFr = () => state.lang === 'fr';
    const group = document.createElement('div');
    group.className = 'precip-control-group';
    group.innerHTML = `
        <button class="precip-toggle vac-circuit-btn" aria-pressed="false"
                title="${isFr() ? 'Circuits de piste de la carte VAC (zoom ≥ 11)' : 'VAC traffic patterns (zoom ≥ 11)'}">
            <i data-lucide="plane-takeoff" style="width:14px;height:14px;"></i>
            <span>${isFr() ? 'Circuit VAC' : 'VAC pattern'}</span>
        </button>`;
    row.appendChild(group);
    if (window.lucide) window.lucide.createIcons({ root: group });
    const btn = group.querySelector('.vac-circuit-btn');

    const st = {
        active: false,
        layer: null,          // L.layerGroup
        img: null,            // L.imageOverlay du calque VAC (si mode image)
        panel: null,          // panneau de réglage (opacité/déplacer/échelle)
        moving: false,        // mode déplacement manuel du raster
        rotation: 0,          // rotation fine du raster (°, pivot = centre)
        _zoomPct: 100,        // zoom du curseur (%, mémorisé adj.zoomPct)
        pipette: false,       // mode pipette (couleur à supprimer)
        eraser: false,        // mode gomme (effacer des pixels)
        eraserR: 12,          // rayon du pinceau en pt page
        handles: [],          // poignées des 4 bords du cadre
        cropCanvas: null,     // canevas de travail PLEIN (rendu + traitements)
        expanding: false,      // élargissement du cadre en cours
        ovPage: 1,             // page VAC rendue
        ovEraser: [],          // gommages gravés au dataset (segments)
        PR: null,              // dimensions page pt [0,0,L,H]
        cropSrc: null,        // canevas PRISTIN (prélèvement pipette)
        cropCtx: null, cropW: 0, cropH: 0,
        R: null,              // recadrage complet [x0,y0,x1,y1] pt page
        scale: 1,             // px par pt du rendu
        dispRect: null,       // fenêtre VISIBLE (rogne sans étirer)
        icao: null,
        drawing: false,
    };

    const _style = document.createElement('style');
    _style.textContent = `
        .vac-circuit-btn[aria-pressed="true"] { background:rgba(15,23,42,.92); color:#F8FAFC; }
        .vac-circuit-label { display:flex;align-items:center;gap:5px;padding:3px 8px;border-radius:6px;
            background:rgba(253,253,253,.94);border:1px solid rgba(15,23,42,.55);color:#0B1220;
            font:700 11px/1.25 'DM Mono',monospace;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.35); }
        .vac-circuit-label .vac-badge { background:#F59E0B;color:#1C1917;border-radius:4px;
            padding:1px 4px;font-size:9px;font-weight:800;letter-spacing:.02em; }
        .vac-circuit-label.dark { background:rgba(10,16,30,.92);border-color:rgba(248,250,252,.35);color:#F8FAFC; }
        .vac-circuit-adj { position:absolute;right:10px;bottom:10px;z-index:900;padding:10px 14px;border-radius:10px;
            background:var(--panel-bg,#0F172A);border:1px solid var(--border-color,rgba(255,255,255,.15));
            color:var(--text-color,#F8FAFC);font:600 12px/1.5 system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.4);
            min-width:520px; }
        .vac-circuit-adj .vadj-row { display:flex;align-items:center;gap:6px;margin-top:4px; }
        .vac-circuit-adj .vadj-title { font-size:12px;font-weight:800;margin-top:0;letter-spacing:.02em; }
        .vac-circuit-adj button { background:rgba(148,163,184,.14);border:1px solid var(--border-color,rgba(255,255,255,.18));
            border-radius:6px;color:var(--text-color,#F8FAFC);font:700 11.5px/1.4 system-ui,sans-serif;
            padding:3px 8px;cursor:pointer; }
        .vac-circuit-adj button[aria-pressed="true"] { background:#38BDF8;color:#0B1220; }
        .vac-circuit-adj input[type=range] { accent-color:#38BDF8; }
        .vac-circuit-adj input[type=number] { background:rgba(148,163,184,.12);border:1px solid var(--border-color,rgba(255,255,255,.2));
            border-radius:4px;color:var(--text-color,#F8FAFC);font:600 11px monospace;text-align:right;padding:2px 4px; }
        .vac-circuit-adj .vadj-def { min-width:32px;background:rgba(148,163,184,.12);border:1px solid var(--border-color,rgba(255,255,255,.18));
            border-radius:4px;color:var(--text-color,#F8FAFC);font:700 10px system-ui;padding:2px 4px;cursor:pointer; }
        .vac-circuit-adj .vadj-hint { color:#FBBF24;font-size:11px;margin-top:4px; }
        .vac-edge-handle div { width:16px;height:16px;border-radius:50%;background:#F59E0B;
            border:2px solid #0B1220;box-shadow:0 1px 4px rgba(0,0,0,.5);pointer-events:auto;touch-action:none; }
        .vac-circuit-adj .vadj-chip { display:inline-block;width:16px;height:16px;border-radius:4px;
            border:1px solid rgba(255,255,255,.5);margin-left:4px;cursor:pointer;vertical-align:middle; }`;
    document.head.appendChild(_style);

    // REPÈRES PETIT ZOOM (retour pilote 18/10 nuit) : sous le zoom 11 le calque
    // VAC ne s'affiche pas — des pastilles bleues balisent alors les terrains
    // « calage à vérifier » (anchor recette-att), pour les repérer en survolant
    // la France. Disparaissent dès que le vrai calque devient visible.
    // Même porte DEBUG_TOOLS que les autres badges de recalage (jamais prod).
    let recetteLayer = null;
    const recettePins = new Map();   // icao -> pastille (retrait immediat a la validation)
    const _syncRecetteLayer = () => {
        const map = ctx.getMap?.();
        if (!map || !recetteLayer) return;
        const show = map.getZoom() < MIN_ZOOM;
        if (show && !map.hasLayer(recetteLayer)) recetteLayer.addTo(map);
        if (!show && map.hasLayer(recetteLayer)) map.removeLayer(recetteLayer);
    };
    if (DEBUG_TOOLS) {
        loadCircuits().then(d => {
            const map = ctx.getMap?.();
            const items = d?.items || {};
            if (!map || !Object.keys(items).length) return;
            const pins = Object.entries(items)
                .filter(([icao, v]) => v?.overlay?.anchor === 'recette-att' && !_loadAdj(icao)?.validated)
                .map(([icao, v]) => {
                    const b = v.overlay.bounds;
                    const mid = [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2];
                    const mk = L.marker(mid, {
                        icon: L.divIcon({
                            className: 'vac-circuit-lbl-pin', iconSize: [0, 0],
                            html: `<div class="vac-circuit-label dark" style="padding:1px 2px;">` +
                                  `<span style="background:#0284C7;color:#FFF;border-radius:4px;padding:1px 5px;">${icao}</span></div>`,
                        }),
                        interactive: false, keyboard: false, pane: _uiPane(map),
                    });
                    recettePins.set(icao, mk);
                    return mk;
                });
            if (!pins.length) return;
            recetteLayer = L.layerGroup(pins);
            map.on('zoomend', _syncRecetteLayer);
            map.on('moveend', _syncRecetteLayer);
            _syncRecetteLayer();
        }).catch(() => { });
    }

    // MODE « TOUTES LES CARTES » (retour pilote 18/10 nuit) : bouton Circuit
    // VAC actif → dès le zoom 11, les calques VAC des terrains VOISINS
    // s'affichent aussi — chargés paresseusement (vue + marge uniquement),
    // rendu léger (rect du dataset, blanc→transparent, couleurs globales du
    // dataset), sans panneau d'édition. Le terrain courant garde SON rendu
    // complet (réglages, pipette, gomme). « Masquer calés » masque aussi les
    // voisins calés ; les voisins en recette portent le badge bleu.
    const allSt = { layer: null, imgs: new Map(), pending: new Set(), cache: new Map() };

    async function _allThumbUrl(icao, ov) {
        const key = icao + '|' + (ov.vacHash || '') + '|' + (ov.rect || []).join(',');
        if (allSt.cache.has(key)) return allSt.cache.get(key);
        const [x0, y0, x1, y1] = ov.rect;
        const scale = Math.min(5, Math.max(1, 1600 / Math.max(x1 - x0, y1 - y0)));
        const src = await _renderVacPage(icao, ov.page || 1, scale);
        if (!src) return null;
        const cv = document.createElement('canvas');
        cv.width = Math.ceil((x1 - x0) * scale);
        cv.height = Math.ceil((y1 - y0) * scale);
        const c2 = cv.getContext('2d');
        c2.drawImage(src[0], x0 * scale, y0 * scale, cv.width, cv.height, 0, 0, cv.width, cv.height);
        const im = c2.getImageData(0, 0, cv.width, cv.height);
        const px = im.data;
        for (let i = 0; i < px.length; i += 4) {
            if (px[i] >= 246 && px[i + 1] >= 246 && px[i + 2] >= 246) px[i + 3] = 0;
        }
        c2.putImageData(im, 0, 0);
        for (const chex of getRemoveColors()) _removeColor(c2, cv.width, cv.height, chex);
        const url = cv.toDataURL('image/png');
        if (allSt.cache.size > 32) allSt.cache.delete(allSt.cache.keys().next().value);
        allSt.cache.set(key, url);
        return url;
    }

    function _syncAllOverlays() {
        const map = ctx.getMap?.();
        if (!map || !st.active || !allSt.layer) return;
        if (map.getZoom() < MIN_ZOOM) {
            if (map.hasLayer(allSt.layer)) map.removeLayer(allSt.layer);
            for (const [, e] of allSt.imgs) {
                allSt.layer.removeLayer(e.img);
                if (e.lbl) allSt.layer.removeLayer(e.lbl);
            }
            allSt.imgs.clear();
            return;
        }
        const PANE = 'vac-circuits-img';
        if (!map.getPane(PANE)) {
            const pane = map.createPane(PANE);
            pane.style.zIndex = 800;
            pane.style.pointerEvents = 'none';
        }
        if (!map.hasLayer(allSt.layer)) allSt.layer.addTo(map);
        const vb = map.getBounds().pad(0.35);
        const hideCal = st.panel?.querySelector('.vadj-hide-cal')?.checked;
        const cur = ctx.getIcao?.();
        const items = _dataset?.items || {};
        const wanted = new Set();
        for (const [icao, v] of Object.entries(items)) {
            const ov = v?.overlay;
            if (!ov?.bounds || !ov?.rect) continue;
            if (icao === cur) continue;
            if (hideCal && ov.anchor === 'calage-pilote') continue;
            const [[S, W], [N, E]] = ov.bounds;
            if (E < vb.getWest() || W > vb.getEast() || S > vb.getNorth() || N < vb.getSouth()) continue;
            wanted.add(icao);
            if (allSt.imgs.has(icao) || allSt.pending.has(icao)) continue;
            if (allSt.pending.size >= 2) continue;   // rendus séquentiels (pdf.js)
            allSt.pending.add(icao);
            _allThumbUrl(icao, ov).then(url => {
                allSt.pending.delete(icao);
                if (!url || !st.active) return;
                const img = L.imageOverlay(url, ov.bounds, { pane: PANE, interactive: false, opacity: 0.9, className: 'vac-circuit-img vac-circuit-thumb' });
                const badges = ov.anchor === 'recette-att' && !_loadAdj(icao)?.validated
                    ? `<span class="vac-badge" style="background:#0284C7;color:#FFF;">${isFr() ? 'calage à vérifier' : 'check fit'}</span>` : '';
                const lbl = L.marker([ov.bounds[1][0], (ov.bounds[0][1] + ov.bounds[1][1]) / 2], {
                    icon: L.divIcon({
                        className: 'vac-circuit-lbl-pin', iconSize: [0, 0],
                        html: `<div class="vac-circuit-label${!document.documentElement?.classList?.contains('theme-light') ? ' dark' : ''}">` +
                              `<span>${escapeHtmlS(icao)} · ${isFr() ? 'tracé VAC' : 'VAC trace'}</span>${badges}</div>`,
                    }),
                    interactive: false, keyboard: false, zIndexOffset: 400,
                    pane: _uiPane(map),
                });
                allSt.layer.addLayer(img);
                allSt.layer.addLayer(lbl);
                allSt.imgs.set(icao, { img, lbl });
                _syncAllOverlays();   // enchaîner la file + élaguer les lointains
            }).catch(() => { allSt.pending.delete(icao); });
        }
        for (const [icao, e] of [...allSt.imgs]) {
            if (!wanted.has(icao)) {
                allSt.layer.removeLayer(e.img);
                if (e.lbl) allSt.layer.removeLayer(e.lbl);
                allSt.imgs.delete(icao);
            }
        }
    }

    function _disposeAllOverlays() {
        const map = ctx.getMap?.();
        if (map && allSt.layer && map.hasLayer(allSt.layer)) map.removeLayer(allSt.layer);
        allSt.imgs.clear();
        allSt.pending.clear();
        allSt.layer = null;
    }

    function _chevron(a, b, map) {
        // Angle ÉCRAN du tronçon (Web Mercator conforme — stable au zoom).
        const pa = map.latLngToLayerPoint(a), pb = map.latLngToLayerPoint(b);
        const deg = Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180 / Math.PI;
        const clat = (a[0] + b[0]) / 2, clon = (a[1] + b[1]) / 2;
        return L.marker([clat, clon], {
            icon: L.divIcon({
                className: 'vac-chev-pin',
                iconSize: [0, 0],
                html: `<svg style="transform: rotate(${deg.toFixed(1)}deg);" width="13" height="9" viewBox="0 0 13 9"><path d="M2.5 1 L10 4.5 L2.5 8" fill="none" stroke="#0B1220" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
            }),
            interactive: false, keyboard: false, zIndexOffset: -350,
        });
    }

    function _label(pattern, geo, mid) {
        const isFrL = isFr();
        const sensTxt = pattern.sens === 'G' ? (isFrL ? 'main gauche' : 'left hand')
            : pattern.sens === 'D' ? (isFrL ? 'main droite' : 'right hand')
                : (isFrL ? 'sens à vérifier' : 'sense to verify');
        const alt = pattern.altFt != null
            ? (pattern.aalFt != null ? `${pattern.altFt} ft (${pattern.aalFt} AAL)` : `${pattern.altFt} ft`)
            : (isFrL ? 'altitude à vérifier' : 'altitude to verify');
        // Thème sombre par défaut ; pastille claire si thème clair actif.
        const dark = !document.documentElement?.classList?.contains('theme-light');
        return L.marker(mid, {
            icon: L.divIcon({
                className: 'vac-circuit-lbl-pin',
                iconSize: [0, 0],
                html: `<div class="vac-circuit-label${dark ? ' dark' : ''}">` +
                    `<span>QFU ${escapeHtmlS(String(pattern.qfu))} · ${escapeHtmlS(sensTxt)} · ${escapeHtmlS(alt)}</span>` +
                    `${pattern.verified ? '' : `<span class="vac-badge">${isFrL ? 'à vérifier' : 'check'}</span>`}</div>`,
            }),
            interactive: true, keyboard: false, zIndexOffset: 500,
        });
    }

    // m17 (audit 23/10) : plus de copie locale — délègue à core.escapeHtml
    // (principe m3 : un seul échappement, pas de divergence future).
    function escapeHtmlS(s) { return escapeHtml(s); }

    async function _draw(icao) {
        const map = ctx.getMap?.();
        if (!map || !icao || st.drawing) return;
        st.drawing = true;
        // Ceinture de sécurité : un rendu qui ne répond plus (pdfjs bloqué,
        // fetch muet) ne doit pas verrouiller la couche pour la session.
        const watchdog = setTimeout(() => { st.drawing = false; }, 15000);
        try {
            if (st.layer) { map.removeLayer(st.layer); st.layer = null; }
            st.img = null;
            const ad = await getCircuitsFor(icao).catch(() => null);
            if (!ad) return;
            const lg = L.layerGroup();
            let any = false;

            // MODE CALQUE IMAGE (piste du pilote 10/10) : le diagramme VAC
            // recadré et géoréférencé par le barreau de piste — le tracé du
            // circuit apparaît TEL QUEL (flèches, cotations, formes propres
            // au terrain). Rendu dans le navigateur depuis le PDF VAC déjà
            // hébergé/caché — rien à déployer en plus. Réglages du pilote
            // (glisser/échelle/opacité) mémorisés par terrain.
            if (ad.overlay) {
                const adj = _loadAdj(icao);
                const bounds = adj?.bounds || ad.overlay.bounds;
                if (await _addOverlay(map, lg, icao, ad.overlay, bounds, adj?.opacity ?? 1)) {
                    any = true;
                    _syncPanel(true, icao, !!adj?.bounds || ad.overlay.auto !== false);
                    // Une pastille discrète au nord : source + badge.
                    // RÈGLE PILOTE 17/10 : les badges de RECALAGE (⚠ VAC
                    // modifiée — détection AIRAC, « à positionner », « à
                    // vérifier ») sont des infos de travail pilote — canal
                    // test/local UNIQUEMENT, JAMAIS en prod (le calque et
                    // l'étiquette source restent visibles partout).
                    const badges = DEBUG_TOOLS
                        ? `${ad.overlay.stale ? `<span class="vac-badge" style="background:#EF4444;color:#FFF;">${isFr() ? '⚠ VAC modifiée — recalier' : '⚠ VAC changed'}</span>` : ''}` +
                          `${(ad.overlay.anchor === 'recette-att' && !_loadAdj(icao)?.validated) ? `<span class="vac-badge" style="background:#0284C7;color:#FFF;">${isFr() ? 'calage à vérifier' : 'check fit'}</span>` : ''}` +
                          `${(ad.overlay.auto === false && !_loadAdj(icao)?.bounds) ? `<span class="vac-badge">${isFr() ? 'à positionner' : 'position me'}</span>` : ''}` +
                          `${(ad.patterns || []).every(p => p.verified) ? '' : `<span class="vac-badge">${isFr() ? 'à vérifier' : 'check'}</span>`}`
                        : '';
                    const [[, w], [n2, e]] = bounds;
                    const mid = [n2, (w + e) / 2];
                L.marker(mid, {
                    icon: L.divIcon({
                        className: 'vac-circuit-lbl-pin', iconSize: [0, 0],
                        html: `<div class="vac-circuit-label${!document.documentElement?.classList?.contains('theme-light') ? ' dark' : ''}">` +
                            `<span>${escapeHtmlS(icao)} · ${isFr() ? 'tracé VAC' : 'VAC trace'}</span>` +
                            `${badges}</div>`,
                    }),
                    interactive: false, keyboard: false, zIndexOffset: 500,
                    pane: _uiPane(map),
                }).addTo(lg);
                }
            } else {
                // MODE VECTORIEL (repli — terrain sans géoréférencement ou
                // rendu PDF impossible) : rectangle reconstruit. Pas de
                // panneau de réglage (rien à déplacer).
                _syncPanel(false);
                const runways = getSiaRunways(icao) || [];
                for (const pattern of (ad.patterns || [])) {
                    // Piste SIA contenant ce QFU (désignateur seul ou paire).
                    const rw = runways.find(r => String(r.d).split('/').some(x => x.trim() === String(pattern.qfu).toUpperCase())
                        || [r.t1?.id, r.t2?.id].some(x => String(x || '').toUpperCase() === String(pattern.qfu).toUpperCase()));
                    if (!rw) continue;
                    const geo = buildPatternPoints(pattern, rw);
                    if (!geo) continue;
                    any = true;
                    // Halo clair SOUS le trait noir : lisible sur les 5 fonds
                    // (satellite/ortho clairs comme fond sombre OSM).
                    L.polyline(geo.pts, { color: '#FFFFFF', weight: 4, opacity: .85, lineCap: 'round', lineJoin: 'round' }).addTo(lg);
                    L.polyline(geo.pts, { color: '#0B1220', weight: 2, opacity: .95, lineCap: 'round', lineJoin: 'round' }).addTo(lg);
                    if (geo.sens === 'G' || geo.sens === 'D') {
                        for (let i = 0; i + 1 < geo.pts.length; i++) _chevron(geo.pts[i], geo.pts[i + 1], map).addTo(lg);
                    }
                    // Étiquette au milieu du vent arrière (tronçon 2→3).
                    const mid = [(geo.pts[2][0] + geo.pts[3][0]) / 2, (geo.pts[2][1] + geo.pts[3][1]) / 2];
                    _label(pattern, geo, mid).addTo(lg);
                }
            }
            if (!any) { _syncPanel(false); return; }
            st.layer = lg;
            _applyVisibility();
        } finally { clearTimeout(watchdog); st.drawing = false; }
    }

    /** Applique la rotation mémorisée (st.rotation) : pivot = CENTRE du
     *  cadre, transform-origin réaffirmé (Leaflet le déplace aux zooms). */
    function _applyRotation() {
        const el = st.img?.getElement?.();
        if (el) {
            el.style.transformOrigin = 'center';
            el.style.rotate = st.rotation ? `${st.rotation}deg` : '';
        }
        const lbl = st.panel?.querySelector('.vadj-rot');
        if (lbl) lbl.textContent = `${st.rotation >= 0 ? '+' : ''}${Number(st.rotation || 0).toFixed(2)}°`;
        const rng = st.panel?.querySelector('.vadj-rot-range');
        if (rng) rng.value = st.rotation || 0;
    }

    // ---- Réglages du calque image (pilote) : opacité, glisser, échelle --

    /** Panneau UI au-DESSUS du raster (800) : contour, poignées et
     *  étiquette restent visibles et préhensibles. */
    function _uiPane(map) {
        const P = 'vac-circuits-ui';
        if (!map.getPane(P)) {
            const pane = map.createPane(P);
            pane.style.zIndex = 810;
            pane.style.pointerEvents = 'none';
        }
        return P;
    }

    const LS_ADJ = 'vac-circuit-ovl';
    // Version du SCHÉMA des réglages locaux. Les calages gravés dans le
    // dataset (data/vac-circuits.json, 420/420 validés) font FOI : un
    // localStorage posé par une version antérieure du code (conventions de
    // bornes/cadrage/zoom ayant évolué au fil des sessions de calage)
    // écrasait le calage gravé et décalait le calque — retour pilote 18/10 :
    // « la mise en place n'est pas correcte / les dernières sessions ne sont
    // pas prises en compte ». Tout réglage local sans CETTE version est
    // ignoré puis purgé : le dataset reprend la main.
    const ADJ_SCHEMA = 2;

    function _loadAdj(icao) {
        try {
            const m = JSON.parse(localStorage.getItem(LS_ADJ) || '{}');
            const k = String(icao).toUpperCase();
            const a = m[k] || null;
            if (!a) return null;
            if (a.schema !== ADJ_SCHEMA) {   // réglage périmé → ARCHIVÉ (récupérable pour un re-bake) puis ignoré
                try {
                    const arch = JSON.parse(localStorage.getItem(LS_ADJ + '-archive-v1') || '{}');
                    arch[k] = a;
                    localStorage.setItem(LS_ADJ + '-archive-v1', JSON.stringify(arch));
                } catch { /* archive impossible → simple oubli */ }
                delete m[k];
                localStorage.setItem(LS_ADJ, JSON.stringify(m));
                return null;
            }
            // bornes sérialisées [[s,w],[n,e]] (jamais l'objet Leaflet brut)
            if (a.bounds && !(Array.isArray(a.bounds) && Array.isArray(a.bounds[0]))) a.bounds = null;
            return a;
        } catch { return null; }
    }

    function _boundsArr(b) {
        return [[b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]];
    }

    function _saveAdj(icao, patch) {
        try {
            const m = JSON.parse(localStorage.getItem(LS_ADJ) || '{}');
            m[String(icao).toUpperCase()] = Object.assign(_loadAdj(icao) || {}, patch, { schema: ADJ_SCHEMA });
            localStorage.setItem(LS_ADJ, JSON.stringify(m));
        } catch { /* localStorage indisponible */ }
    }

    function _clearAdj(icao) {
        try {
            const m = JSON.parse(localStorage.getItem(LS_ADJ) || '{}');
            delete m[String(icao).toUpperCase()];
            localStorage.setItem(LS_ADJ, JSON.stringify(m));
        } catch { }
    }

    /** Panneau de réglage (créé une fois, flottant en bas à droite). */
    function _buildPanel(map) {
        const panel = document.createElement('div');
        panel.className = 'vac-circuit-adj';
        // Isoler le panneau de la carte : aucun événement ne doit fuir vers
        // Leaflet (pan, zoom, wheel — retour pilote 11/10).
        for (const ev of ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'contextmenu']) {
            panel.addEventListener(ev, e => e.stopPropagation(), { passive: ev === 'touchstart' || ev === 'wheel' });
        }
        panel.style.userSelect = 'none';
        panel.innerHTML = `
            <div class="vadj-row vadj-title">${isFr() ? 'Calque VAC' : 'VAC layer'}</div>
            <div class="vadj-row">
                <span style="min-width:56px;">${isFr() ? 'Opacité' : 'Opacity'}</span>
                <input type="range" min="20" max="100" step="0.5" value="100" style="flex:1;">
                <input type="number" min="20" max="100" step="0.5" value="100" class="vadj-num" style="width:54px;">
                <button type="button" class="vadj-def" data-def="100" title="100 %">100</button>
            </div>
            <div class="vadj-row">
                <span style="min-width:56px;">${isFr() ? 'Zoom' : 'Zoom'}</span>
                <input type="range" class="vadj-zoom-range" min="10" max="400" step="0.5" value="100" style="flex:1;">
                <input type="number" min="10" max="400" step="0.5" value="100" class="vadj-num vadj-zoom-num" style="width:54px;">
                <button type="button" class="vadj-def" data-def="100" data-target="zoom" title="100 %">100</button>
            </div>
            <div class="vadj-row">
                <span style="min-width:56px;">⟳</span>
                <input type="range" class="vadj-rot-range" min="-10" max="10" step="0.05" value="0" style="flex:1;">
                <input type="number" min="-10" max="10" step="0.05" value="0" class="vadj-num vadj-rot-num" style="width:54px;">
                <button type="button" class="vadj-def" data-def="0" data-target="rot" title="0°">0</button>
            </div>
            <div class="vadj-row" style="flex-wrap:wrap;gap:4px;">
                <button type="button" class="vadj-pipette" aria-pressed="false" title="${isFr() ? 'Cliquer une couleur du raster pour la supprimer (aplats)' : 'Pick a raster color to remove'}">💧</button>
                <button type="button" class="vadj-eraser" aria-pressed="false" title="${isFr() ? 'Gommer au doigt les pixels indésirables — glisser sur le raster' : 'Erase unwanted pixels by dragging'}">🧽</button>
                <button type="button" class="vadj-move" aria-pressed="false" title="${isFr() ? 'Glisser le raster + poignées sur les 4 côtés du cadre' : 'Drag the raster + side handles'}">✥</button>
                <button type="button" class="vadj-reset" title="${isFr() ? 'Réinitialiser le placement automatique' : 'Reset to automatic placement'}">↺</button>
                <label title="${isFr() ? 'Masque de la carte TOUS les terrains déjà calés' : 'Hide all already-calibrated airfields'}" style="display:flex;align-items:center;gap:3px;margin-left:auto;">
                    <input type="checkbox" class="vadj-hide-cal">
                    ${isFr() ? 'Masquer calés' : 'Hide'}
                </label>
            </div>
            <div class="vadj-row vadj-eraser-size-row" style="display:none;">
                <span style="min-width:56px;">⤢</span>
                <input type="range" class="vadj-eraser-size" min="2" max="60" step="0.5" value="12" style="flex:1;">
                <input type="number" min="2" max="60" step="0.5" value="12" class="vadj-num vadj-eraser-num" style="width:54px;">
            </div>
            <div class="vadj-row">
                <button type="button" class="vadj-validate" title="${isFr() ? 'Valider le calage ACTUEL sans modification — le terrain passe en « calé par le pilote » et le badge disparaît' : 'Validate the CURRENT calibration as-is — marks it pilot-calibrated'}" style="background:rgba(45,212,191,.15);border-color:rgba(45,212,191,.4);font-weight:800;flex:1;">✓ ${isFr() ? 'Valider ce calage' : '✓ Validate'}</button>
            </div>
            <div class="vadj-row">
                <button type="button" class="vadj-export" title="${isFr() ? 'Copie tes réglages circuits dans le presse-papiers — utile seulement depuis un AUTRE appareil (ex. téléphone canal test) pour me les transmettre' : 'Copy my circuit adjustments to the clipboard'}">⤓ ${isFr() ? 'Copier' : 'Copy'}</button>
                <button type="button" class="vadj-import" title="${isFr() ? 'Coller des réglages exportés (JSON)' : 'Paste exported adjustments'}">⥷ ${isFr() ? 'Importer' : 'Import'}</button>
            </div>
            <div class="vadj-hint" style="display:none;"></div>`;
        map.getContainer().appendChild(panel);

        const btnExport = panel.querySelector('.vadj-export');
        const lblExport0 = btnExport.textContent;
        btnExport.addEventListener('click', async (e) => {
            // e.currentTarget vaut null après un await : on capture AVANT.
            const b = e.currentTarget;
            const txt = localStorage.getItem(LS_ADJ) || '{}';
            let ok = false;
            // certains webviews ne répondent JAMAIS (ni ok ni erreur) :
            // attente bornée avant de basculer sur les replis.
            try {
                ok = await Promise.race([
                    navigator.clipboard.writeText(txt).then(() => true).catch(() => false),
                    new Promise(r => setTimeout(() => r(false), 800)),
                ]);
            } catch { }
            if (!ok) {
                try {
                    const z = document.createElement('textarea');
                    z.value = txt;
                    z.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
                    document.body.appendChild(z);
                    z.focus();
                    z.select();
                    ok = !!document.execCommand?.('copy');
                    z.remove();
                } catch { }
            }
            if (ok) {
                b.textContent = isFr() ? '✓ Copié' : '✓ Copied';
                setTimeout(() => { b.textContent = lblExport0; }, 1800);
                return;
            }
            // dernier recours (webview sans presse-papiers) : fenêtre de
            // copie manuelle — zone de texte sélectionnable d'un clic.
            b.textContent = isFr() ? '⤓ voir fenêtre' : '⤓ see window';
            setTimeout(() => { b.textContent = lblExport0; }, 2400);
            const ov = document.createElement('div');
            ov.style.cssText = 'position:fixed;inset:0;z-index:5000;background:rgba(2,6,23,.7);display:flex;align-items:center;justify-content:center;padding:16px;';
            const box = document.createElement('div');
            box.style.cssText = 'max-width:520px;width:100%;max-height:70vh;display:flex;flex-direction:column;gap:8px;background:var(--panel-bg,#0F172A);border:1px solid var(--border-color,rgba(255,255,255,.2));border-radius:12px;padding:12px;color:var(--text-color,#F8FAFC);font:600 12px/1.4 system-ui;';
            box.innerHTML = `<div>${isFr()
                ? 'Réglages circuits — sélectionnez tout (clic dans la zone) et copiez (Ctrl+C) :'
                : 'Circuit adjustments — click inside, select all and copy:'}</div>`;
            const ta = document.createElement('textarea');
            ta.readOnly = true;
            ta.value = txt;
            ta.style.cssText = 'flex:1;min-height:180px;resize:vertical;background:rgba(148,163,184,.1);border:1px solid var(--border-color,rgba(255,255,255,.2));border-radius:8px;color:var(--text-color,#F8FAFC);font:12px/1.4 monospace;padding:8px;';
            ta.addEventListener('focus', () => ta.select());
            ta.addEventListener('click', () => ta.select());
            const close = document.createElement('button');
            close.type = 'button';
            close.textContent = isFr() ? 'Fermer' : 'Close';
            close.style.cssText = 'align-self:flex-end;background:rgba(148,163,184,.2);border:none;border-radius:6px;color:inherit;padding:5px 12px;cursor:pointer;font-weight:700;';
            close.addEventListener('click', () => ov.remove());
            box.appendChild(close);
            box.appendChild(ta);
            ov.appendChild(box);
            ov.addEventListener('click', (ev) => { if (ev.target === ov) ov.remove(); });
            document.body.appendChild(ov);
            ta.focus();
        });
        panel.querySelector('.vadj-import').addEventListener('click', () => {
            const txt = prompt(isFr()
                ? 'Coller ci-dessous les réglages exportés (JSON) :'
                : 'Paste the exported adjustments (JSON):');
            if (!txt) return;
            try {
                const imp = JSON.parse(txt);
                const m = JSON.parse(localStorage.getItem(LS_ADJ) || '{}');
                for (const [k, v] of Object.entries(imp)) {
                    m[k] = Object.assign(m[k] || {}, v);
                }
                localStorage.setItem(LS_ADJ, JSON.stringify(m));
                if (st.icao) _draw(st.icao);
            } catch { alert(isFr() ? 'JSON invalide' : 'Invalid JSON'); }
        });

        // ---- fabrique : slider ↔ input numérique bidirectionnel ---------
        // Chaque ligne a <input type=range> + <input type=number> + bouton def.
        // Le callback reçoit la valeur ; l'affichage est synchronisé.
        const wireSlider = (rowSel, numSel, onChange, fmt) => {
            const row = panel.querySelector(rowSel)?.closest('.vadj-row');
            if (!row) return;
            const slider = row.querySelector('input[type=range]');
            const num = row.querySelector(numSel) || row.querySelector('.vadj-num');
            const def = row.querySelector('.vadj-def');
            const sync = (v, from) => {
                if (from !== 'slider') slider.value = v;
                if (from !== 'num') num.value = fmt ? fmt(v) : v;
            };
            slider.addEventListener('input', () => { const v = Number(slider.value); sync(v, 'slider'); onChange(v); });
            num.addEventListener('input', () => {
                const v = Number(num.value);
                if (Number.isFinite(v)) { sync(v, 'num'); onChange(v); }
            });
            num.addEventListener('blur', () => { const v = Number(num.value); if (Number.isFinite(v)) { slider.value = v; onChange(v); } });
            if (def) def.addEventListener('click', () => {
                const v = Number(def.dataset.def);
                sync(v); onChange(v);
            });
            return { slider, num, def, sync };
        };

        // OPACITÉ (ligne 1)
        const wOpacity = wireSlider('input[type=range]', '.vadj-num', (v) => {
            const o = Math.max(0.05, Math.min(1, v / 100));
            st.img?.setOpacity?.(o);
            if (st.icao) _saveAdj(st.icao, { opacity: o });
        }, v => v.toFixed(1));
        // valeur par défaut au premier affichage
        st._wOpacity = wOpacity;
        panel.querySelector('.vadj-move').addEventListener('click', (e) => {
            const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
            e.currentTarget.setAttribute('aria-pressed', String(on));
            panel.querySelector('.vadj-hint').style.display = on ? '' : 'none';
            _setPipette(false);
            _setMoveMode(on);
        });
        panel.querySelector('.vadj-pipette').addEventListener('click', (e) => {
            const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
            e.currentTarget.setAttribute('aria-pressed', String(on));
            _setMoveMode(false);
            _setEraser(false);
            panel.querySelector('.vadj-move')?.setAttribute('aria-pressed', 'false');
            panel.querySelector('.vadj-eraser')?.setAttribute('aria-pressed', 'false');
            _setPipette(on);
        });
        panel.querySelector('.vadj-eraser').addEventListener('click', (e) => {
            const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
            e.currentTarget.setAttribute('aria-pressed', String(on));
            _setMoveMode(false);
            _setPipette(false);
            panel.querySelector('.vadj-move')?.setAttribute('aria-pressed', 'false');
            panel.querySelector('.vadj-pipette')?.setAttribute('aria-pressed', 'false');
            panel.querySelector('.vadj-eraser-size-row').style.display = on ? '' : 'none';
            _setEraser(on);
        });
        // TAILLE GOMME (ligne conditionnelle)
        const wEsz = wireSlider('.vadj-eraser-size', '.vadj-eraser-num', (v) => {
            st.eraserR = v;
            try { localStorage.setItem('vac-eraser-r', String(v)); } catch { }
            const ring = _brushRing();
            if (st.eraser && ring.style.display !== 'none' && st._lastPtr) {
                const rayon = Math.max(4, v * (st._pxPerPt?.() || 1));
                ring.style.width = ring.style.height = `${rayon * 2}px`;
            }
        }, v => v.toFixed(1));
        try { const r = Number(localStorage.getItem('vac-eraser-r')); if (r) { wEsz?.sync(r); st.eraserR = r; } } catch { }

        // « ✓ Valider ce calage » (retour pilote 12/10 — valider sans
        // modifier) : écrit l'overlay ACTUEL du dataset en localStorage
        // comme si le pilote l'avait calé → le prochain « sauv » grave
        // anchor=calage-pilote + hash + badge effacé.
        panel.querySelector('.vadj-validate')?.addEventListener('click', async (e) => {
            if (!st.icao) return;
            const b = e.currentTarget;
            b.disabled = true;
            try {
                // Retour pilote 18/10 soir : le bouton staging (valeurs du
                // dataset) ÉCRASAIT le calage manuel à l'écran (« rien ne se
                // passe »). On valide désormais le calage ACTUELLEMENT AFFICHÉ
                // (fenêtre + bornes + rotation/zoom courants).
                const cur = st.dispRect || (st.R ? [...st.R] : null);
                const gb = st.img?.getBounds?.();
                if (!cur || !gb) { b.disabled = false; return; }
                _saveAdj(st.icao, {
                    bounds: _boundsArr(gb),
                    crop: cur.map(v => Math.round(v * 10) / 10),
                    rotation: st.rotation ?? 0,
                    zoomPct: st._zoomPct ?? 100,
                    validated: true,   // le badge/pastille s'efface AVANT le gravage dataset
                });
                b.textContent = isFr() ? '✓ Calage enregistré' : '✓ Saved';
                // pastille petit zoom : retrait IMMEDIAT (le calque n'est
                // reconstruit qu'au chargement de la page)
                const pin = recettePins.get(st.icao);
                if (pin && recetteLayer) {
                    recetteLayer.removeLayer(pin);
                    recettePins.delete(st.icao);
                }
                b.style.background = 'rgba(45,212,191,.35)';
                setTimeout(() => {
                    b.textContent = isFr() ? '✓ Valider ce calage' : '✓ Validate';
                    b.style.background = '';
                    b.disabled = false;
                }, 2000);
            } catch { b.disabled = false; }
        });

        // « Masquer terrains calés »
        const hideCal = panel.querySelector('.vadj-hide-cal');
        hideCal?.addEventListener('change', async () => {
            const list = hideCal.checked ? await getPilotCalibratedList() : [];
            document.dispatchEvent(new CustomEvent('vac-circuits-hide-calibrated', { detail: { icaos: list } }));
        });
        // ZOOM (ligne 2) — facteur relatif au % mémorisé
        const wZoom = wireSlider('.vadj-zoom-range', '.vadj-zoom-num', (v) => {
            const f = v / Math.max(1, st._zoomPct);
            st._zoomPct = v;
            if (f !== 1) _scaleOverlay(f);
            if (st.icao) _saveAdj(st.icao, { zoomPct: v });
        }, v => v.toFixed(1));
        st._wZoom = wZoom;

        // ROTATION (ligne 3)
        const wRot = wireSlider('.vadj-rot-range', '.vadj-rot-num', (v) => {
            st.rotation = v;
            _applyRotation();
            if (st.icao) _saveAdj(st.icao, { rotation: v });
        }, v => (v >= 0 ? '+' : '') + v.toFixed(2));
        st._wRot = wRot;
        panel.querySelector('.vadj-reset').addEventListener('click', () => {
            if (st.icao) _clearAdj(st.icao);
            _setMoveMode(false);
            _draw(st.icao);
            // Recentre aussi la vue sur le terrain (calque « perdu » en
            // déplacement : un clic ↺ ramène tout au point de départ).
            const map = ctx.getMap?.();
            const ll = ctx.getAirportLatLon?.();
            if (map && ll) map.setView([ll.lat, ll.lon], Math.max(11, map.getZoom()), { animate: true });
        });
        return panel;
    }

    function _syncPanel(show, icao, placed) {
        const map = ctx.getMap?.();
        if (!map) return;
        if (!DEBUG_TOOLS) return;   // PROD : jamais de panneau (règle pilote 11/10)
        st.panel ??= _buildPanel(map);
        st.icao = icao ?? st.icao;
        st.panel.style.display = (show && st.active) ? '' : 'none';
        if (show) {
            const adj = icao ? _loadAdj(icao) : null;
            // synchroniser slider+num de chaque ligne
            const o = (adj?.opacity ?? 1) * 100;
            st._wOpacity?.sync(Math.round(o * 10) / 10);
            const z = st._zoomPct || 100;
            st._wZoom?.sync(Math.round(z * 10) / 10);
            st._wRot?.sync(st.rotation || 0);
            st.panel.querySelector('.vadj-move')?.setAttribute('aria-pressed', 'false');
            st.panel.querySelector('.vadj-pipette')?.setAttribute('aria-pressed', 'false');
            st.panel.querySelector('.vadj-hint').style.display = 'none';
            _renderColorChips();
            _setMoveMode(false);
        }
    }

    /** Déplacement manuel : glisser le raster (pointeur), bornes mises à
     *  jour en direct puis mémorisées. Le pan de la carte est suspendu le
     *  temps du geste et un CONTOUR POINTILLÉ matérialise le calque (il
     *  reste localisable même à faible opacité). */
    function _syncOutline(b = null) {
        const map = ctx.getMap?.();
        if (!map || !st.img || !st.outline) return;
        st.outline.setBounds(b || st.img.getBounds());
    }

    // ---- Fenêtre d'affichage (rogner SANS changer l'échelle) ----------

    /** Projette un sous-rectangle S du recadrage R sur les bornes géo de R
     *  (mapping linéaire page → carte). */
    function _mapRectToBounds(R, S, bounds) {
        const [rx0, rx1, ry0, ry1] = [R[0], R[2], R[1], R[3]];
        const fx0 = (S[0] - rx0) / (rx1 - rx0), fx1 = (S[2] - rx0) / (rx1 - rx0);
        const fy0 = (S[1] - ry0) / (ry1 - ry0), fy1 = (S[3] - ry0) / (ry1 - ry0);
        const [[s0, w0], [n0, e0]] = bounds;
        return [[s0 + fy1 * (n0 - s0), w0 + fx0 * (e0 - w0)],
                [s0 + fy0 * (n0 - s0), w0 + fx1 * (e0 - w0)]];
    }

    /** Image affichée = fenêtre st.dispRect du canevas plein. */
    function _displayUrl() {
        const [rx0, ry0] = st.R;
        const [sx0, sy0, sx1, sy1] = st.dispRect;
        const cv = document.createElement('canvas');
        cv.width = Math.max(2, Math.ceil((sx1 - sx0) * st.scale));
        cv.height = Math.max(2, Math.ceil((sy1 - sy0) * st.scale));
        cv.getContext('2d').drawImage(st.cropCanvas,
            (sx0 - rx0) * st.scale, (sy0 - ry0) * st.scale,
            (sx1 - sx0) * st.scale, (sy1 - sy0) * st.scale,
            0, 0, cv.width, cv.height);
        return cv.toDataURL('image/png');
    }

    /** latlng → point page (via fenêtre courante ↔ bornes courantes). */
    function _latLngToPt(latlng) {
        const b = st.img.getBounds();
        const [sx0, sy0, sx1, sy1] = st.dispRect;
        const fx = (latlng.lng - b.getWest()) / (b.getEast() - b.getWest());
        const fy = (b.getNorth() - latlng.lat) / (b.getNorth() - b.getSouth());
        return [sx0 + fx * (sx1 - sx0), sy0 + fy * (sy1 - sy0)];
    }

    /** Déplace un bord de la FENÊTRE visible : rogne vers l'intérieur,
     * ÉLARGIT vers l'extérieur (re-rendu PDF au relâchement) — sans jamais
     * changer l'échelle ni la position du contenu. Mapping linéaire :
     * lng(x) = W + (x−x0)/(x1−x0)·(E−W), lat(y) = S + (y1−y)/(y1−y0)·(N−S).
     *
     * PERF (retour pilote 17/10 « grosses lenteurs au placement ») : le
     * calcul est ancré sur la fenêtre de DÉBUT de geste (st._dragBase, posé
     * au pointerdown) et l'image n'est PLUS ré-encodée à chaque mouvement —
     * le toDataURL du canevas multi-mégapixels coûtait des centaines de ms
     * par mouvement (gel du drag sur téléphone). Pendant le geste : bornes
     * de l'img inchangées + clip-path (GPU) qui cache la partie rognée,
     * contour et poignées déplacés aux bornes VIVANTES. Le recadrage réel —
     * UNIQUE encodage du geste — se fait au relâchement (_wireEdgeHandles).
     * Une marge révélée vers l'EXTÉRIEUR de la fenêtre de départ apparaît
     * au relâchement (elle vit dans le canevas plein, pas dans le clip). */
    function _dragEdgeTo(edge, latlng) {
        const base = st._dragBase || { rect: [...st.dispRect], bounds: st.img.getBounds() };
        const [ox0, oy0, ox1, oy1] = base.rect;
        const [px0, py0, px1, py1] = st.PR || [0, 0, 1000, 1400];
        const MIN = 20;   // pt : taille minimale de la fenêtre
        const DAMP = 0.3; // amortissement (retour pilote 12/10 : trop sensible)
        const pt = _latLngToPt(latlng);   // bornes img = base pendant le geste
        const n0 = base.bounds.getNorth(), s0 = base.bounds.getSouth();
        const w0 = base.bounds.getWest(), e0 = base.bounds.getEast();
        const fx = (x) => (x - ox0) / (ox1 - ox0);
        const fy = (y) => (oy1 - y) / (oy1 - oy0);
        let nx0 = ox0, ny0 = oy0, nx1 = ox1, ny1 = oy1;
        let n = n0, s = s0, w = w0, e = e0;
        if (edge === 'N') {
            ny0 = Math.max(py0, Math.min(oy1 - MIN, oy0 + (pt[1] - oy0) * DAMP));
            n = s0 + fy(ny0) * (n0 - s0);
        } else if (edge === 'S') {
            ny1 = Math.min(py1, Math.max(oy0 + MIN, oy1 + (pt[1] - oy1) * DAMP));
            s = n0 - (1 - fy(ny1)) * (n0 - s0);
        } else if (edge === 'W') {
            nx0 = Math.max(px0, Math.min(ox1 - MIN, ox0 + (pt[0] - ox0) * DAMP));
            w = w0 + fx(nx0) * (e0 - w0);
        } else if (edge === 'E') {
            nx1 = Math.min(px1, Math.max(ox0 + MIN, ox1 + (pt[0] - ox1) * DAMP));
            e = w0 + fx(nx1) * (e0 - w0);
        }
        // garde : une valeur dégénérée ne doit JAMAIS détruire les bornes
        if (![n, s, w, e].every(Number.isFinite) || e - w < 1e-9 || n - s < 1e-9) return;
        st.dispRect = [nx0, ny0, nx1, ny1];
        st._dragLive = L.latLngBounds([s, w], [n, e]);
        const el = st.img.getElement?.();
        if (el) {
            const fw = Math.max(1e-6, ox1 - ox0), fh = Math.max(1e-6, oy1 - oy0);
            const pc = (x) => (Math.max(0, Math.min(100, x * 100))).toFixed(3);
            el.style.clipPath = `inset(${pc((ny0 - oy0) / fh)}% ${pc((ox1 - nx1) / fw)}% ${pc((oy1 - ny1) / fh)}% ${pc((nx0 - ox0) / fw)}%)`;
        }
    }

    /** Poignées des 4 côtés du cadre (retour pilote 10/10) : chaque bord
     *  ROGNE la fenêtre visible — l'échelle du raster ne change jamais. */
    function _edgeHandles() {
        const map = ctx.getMap?.();
        if (!map || !st.img) return [];
        const b = st.img.getBounds();
        const mk = (lat, lng, dir) => L.marker([lat, lng], {
            icon: L.divIcon({
                className: 'vac-edge-handle',
                iconSize: [16, 16], iconAnchor: [8, 8],
                html: `<div style="cursor:${dir === 'N' || dir === 'S' ? 'ns-resize' : 'ew-resize'};"
                    data-edge="${dir}"></div>`,
            }),
            interactive: false, keyboard: false, zIndexOffset: 1000,
            pane: _uiPane(map),
        });
        const w = b.getWest() + (b.getEast() - b.getWest()) / 2;
        const h = b.getSouth() + (b.getNorth() - b.getSouth()) / 2;
        return [
            mk(b.getNorth(), w, 'N'), mk(b.getSouth(), w, 'S'),
            mk(h, b.getWest(), 'W'), mk(h, b.getEast(), 'E'),
        ];
    }

    /** Repositionne UNE poignée au milieu de son bord — SANS reconstruire :
     * reconstruire pendant un glisser détruit l'élément tiré (le drag meurt
     * au premier mouvement — bug pilote 10/10). `b` : bornes VIVANTES du
     * geste (l'img reste aux bornes de départ pendant un drag de bord). */
    function _placeEdgeHandle(h, b = null) {
        if (!st.img || !h?._edge) return;
        const bb = b || st.img.getBounds();
        const w = bb.getWest() + (bb.getEast() - bb.getWest()) / 2;
        const m = bb.getSouth() + (bb.getNorth() - bb.getSouth()) / 2;
        h.setLatLng(h._edge === 'N' ? [bb.getNorth(), w] : h._edge === 'S' ? [bb.getSouth(), w]
            : h._edge === 'W' ? [m, bb.getWest()] : [m, bb.getEast()]);
    }

    function _placeAllHandles(b = null) {
        for (const h of st.handles || []) _placeEdgeHandle(h, b);
    }

    function _wireEdgeHandles(handles) {
        const map = ctx.getMap?.();
        for (const h of handles) {
            h.addTo(map);
            const el = h.getElement?.()?.firstElementChild;
            if (!el) continue;
            h._edge = el.dataset.edge;
            el.addEventListener('pointerdown', (ev) => {
                if (!st.moving) return;
                ev.preventDefault();
                ev.stopPropagation();
                const edge = el.dataset.edge;
                try { el.setPointerCapture?.(ev.pointerId); } catch { /* pointeur synthétique */ }
                // Fenêtre de référence du geste (cf. _dragEdgeTo — PERF 17/10).
                st._dragBase = { rect: [...st.dispRect], bounds: st.img.getBounds() };
                st._dragLive = null;
                const onMove = (e2) => {
                    _dragEdgeTo(edge, map.mouseEventToLatLng(e2));
                    _placeEdgeHandle(h, st._dragLive);   // bornes vivantes, sans reconstruire
                    _syncOutline(st._dragLive);
                };
                const onUp = () => {
                    el.removeEventListener('pointermove', onMove);
                    el.removeEventListener('pointerup', onUp);
                    el.removeEventListener('pointercancel', onUp);
                    // Recadrage réel : UNIQUE encodage du geste (pendant le
                    // glisser, seul le clip-path masquait — cf. _dragEdgeTo).
                    const elImg = st.img.getElement?.();
                    if (elImg) elImg.style.clipPath = '';
                    if (st._dragLive) st.img.setBounds(st._dragLive);
                    st._dragBase = null; st._dragLive = null;
                    const url = _displayUrl();
                    const el2 = st.img.getElement?.();
                    if (el2) el2.src = url; else st.img.setUrl(url);
                    _syncOutline();
                    _placeAllHandles();
                    if (st.icao) _saveAdj(st.icao, {
                        bounds: _boundsArr(st.img.getBounds()),
                        crop: st.dispRect.map(v => Math.round(v * 10) / 10),
                    });
                    // cadre ÉLARGI au-delà du rendu → re-rendu PDF de la
                    // zone manquante (retour pilote 10/10 — ex. LFES).
                    if (_outsideR()) _expandR();
                };
                el.addEventListener('pointermove', onMove);
                el.addEventListener('pointerup', onUp);
                el.addEventListener('pointercancel', onUp);
            });
        }
    }

    function _refreshHandles() {
        const map = ctx.getMap?.();
        for (const h of st.handles || []) { if (map?.hasLayer(h)) map.removeLayer(h); }
        if (st.moving && st.img) {
            st.handles = _edgeHandles();
            _wireEdgeHandles(st.handles);
        } else {
            st.handles = [];
        }
    }

    // ---- Pipette : couleurs du raster à supprimer (aplats) -------------

    function _setPipette(on) {
        st.pipette = on;
        const el = st.img?.getElement?.();
        if (el) el.style.cursor = on ? 'crosshair' : (st.eraser ? 'none' : (st.moving ? 'grab' : ''));
        if (st.panel) st.panel.querySelector('.vadj-hint').style.display = on ? '' : 'none';
        if (st.panel && on) st.panel.querySelector('.vadj-hint').textContent =
            isFr() ? 'Cliquez une couleur du raster à supprimer' : 'Click a raster color to remove';
    }

    // ---- Gomme : effacer des PIXELS du raster (retour pilote 10/10) -----

    /** Efface un disque du canevas de travail (px canevas). */
    function _eraseDisc(cctx, x, y, r) {
        cctx.save();
        cctx.globalCompositeOperation = 'destination-out';
        cctx.beginPath();
        cctx.arc(x, y, r, 0, Math.PI * 2);
        cctx.fill();
        cctx.restore();
    }

    /** Rejoue les coups de gomme : SEGMENTS [x1,y1,x2,y2,r] (compression
     *  ~100× vs disques) ou disques legacy [x,y,r]. Sources : dataset
     *  (st.ovEraser, gravé) + ajustements locaux du terrain. */
    function _replayEraser(cctx, R, scale, icao) {
        const coups = [...(st.ovEraser || []), ...(_loadAdj(icao)?.eraser || [])];
        if (!coups.length) return;
        cctx.save();
        cctx.globalCompositeOperation = 'destination-out';
        cctx.lineCap = 'round';
        for (const c of coups) {
            if (!Array.isArray(c)) continue;
            if (c.length >= 5) {          // segment
                cctx.lineWidth = 2 * c[4] * scale;
                cctx.beginPath();
                cctx.moveTo((c[0] - R[0]) * scale, (c[1] - R[1]) * scale);
                cctx.lineTo((c[2] - R[0]) * scale, (c[3] - R[1]) * scale);
                cctx.stroke();
            } else if (c.length >= 3) {   // disque (ancien format)
                cctx.beginPath();
                cctx.arc((c[0] - R[0]) * scale, (c[1] - R[1]) * scale, c[2] * scale, 0, Math.PI * 2);
                cctx.fill();
            }
        }
        cctx.restore();
    }

    /** Compresse un trait (x,y,r à plat) en segments [x1,y1,x2,y2,r],
     *  puis FUSIONNE les colinéaires (un trait droit = UN segment — sans
     *  cela, un long gommage fin produirait des milliers de segments et
     *  gèlerait la sauvegarde, retour plantage 10/10). */
    function _strokeToSegments(flat) {
        const pts = [];
        for (let i = 0; i + 2 < flat.length; i += 3) pts.push([flat[i], flat[i + 1], flat[i + 2]]);
        if (!pts.length) return [];
        const seg = [];
        let last = pts[0];
        for (let i = 1; i < pts.length; i++) {
            const p = pts[i];
            if (Math.hypot(p[0] - last[0], p[1] - last[1]) > Math.max(1.2, p[2] * 0.9) || p[2] !== last[2]) {
                seg.push([last[0], last[1], p[0], p[1], p[2]]);
                last = p;
            }
        }
        const fin = pts[pts.length - 1];
        if (seg.length && (fin[0] !== last[0] || fin[1] !== last[1])) {
            seg.push([last[0], last[1], fin[0], fin[1], fin[2]]);
        }
        if (!seg.length) return [[pts[0][0], pts[0][1], pts[0][0], pts[0][1], pts[0][2]]];
        // fusion colinéaire (identique au script de gravage)
        let changed = true;
        let out = seg;
        while (changed) {
            changed = false;
            const next = [];
            for (const s of out) {
                if (next.length) {
                    const p = next[next.length - 1];
                    if (Math.hypot(p[2] - s[0], p[3] - s[1]) < 1.6 && p[4] === s[4]) {
                        const r = p[4];
                        const abx = p[2] - p[0], aby = p[3] - p[1];
                        const acx = s[2] - p[0], acy = s[3] - p[1];
                        const l2 = abx * abx + aby * aby;
                        const dist = l2 ? Math.abs(abx * acy - aby * acx) / Math.sqrt(l2) : Math.hypot(acx, acy);
                        if (dist < 0.6 + r * 0.35) {
                            p[2] = s[2]; p[3] = s[3];
                            changed = true;
                            continue;
                        }
                    }
                }
                next.push(s);
            }
            out = next;
        }
        return out;
    }

    /** Anneau de la gomme : BIEN VISIBLE (double contour + point central
     *  pour la précision — retour pilote 10/10). */
    function _brushRing() {
        let ring = document.getElementById('vac-eraser-ring');
        if (!ring) {
            ring = document.createElement('div');
            ring.id = 'vac-eraser-ring';
            ring.style.cssText = 'position:fixed;border:2.5px solid #F8FAFC;outline:1.5px solid #0B1220;'
                + 'border-radius:50%;pointer-events:none;z-index:6000;display:none;transform:translate(-50%,-50%);';
            const dot = document.createElement('div');
            dot.style.cssText = 'position:absolute;left:50%;top:50%;width:3px;height:3px;'
                + 'background:#F8FAFC;outline:1px solid #0B1220;border-radius:50%;transform:translate(-50%,-50%);';
            ring.appendChild(dot);
            document.body.appendChild(ring);
        }
        return ring;
    }

    function _setEraser(on) {
        st.eraser = on;
        const map = ctx.getMap?.();
        const el = st.img?.getElement?.();
        const ring = _brushRing();
        ring.style.display = 'none';
        if (el) el.style.cursor = on ? 'none' : (st.pipette ? 'crosshair' : (st.moving ? 'grab' : ''));
        if (st.panel) {
            st.panel.querySelector('.vadj-hint').style.display = on ? '' : 'none';
            if (on) st.panel.querySelector('.vadj-hint').textContent = isFr()
                ? 'Glissez sur le raster pour gommer' : 'Drag on the raster to erase';
        }
        if (!map) return;

        // SUIVI de l'anneau : sur le CONTENEUR CARTE en capture — marche
        // quel que soit l'élément sous le pointeur (l'image est recréée à
        // chaque tracé, ses écouteurs ne survivent pas ; lui, si).
        const cont = map.getContainer();
        if (!cont._vcRingWired) {
            cont._vcRingWired = true;
            cont.addEventListener('pointermove', (ev) => {
                const ring2 = _brushRing();
                if (!st.eraser) { ring2.style.display = 'none'; return; }
                const el2 = st.img?.getElement?.();
                const r = el2 ? el2.getBoundingClientRect() : null;
                // sur le raster uniquement
                if (!r || ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) {
                    ring2.style.display = 'none';
                    return;
                }
                const rayon = Math.max(4, st.eraserR * (st._pxPerPt?.() || 1));
                ring2.style.display = '';
                ring2.style.width = ring2.style.height = `${rayon * 2}px`;
                ring2.style.left = `${ev.clientX}px`;
                ring2.style.top = `${ev.clientY}px`;
            }, true);
            cont.addEventListener('pointerleave', () => { _brushRing().style.display = 'none'; }, true);
        }

        if (!on || !el) return;
        _wireEraserOnImg(el);
    }

    /** Branche le trait de gomme sur l'image COURANTE (à rappeler après
     *  chaque re-dessin si le mode est actif). PAS DE MOLETTE : elle
     *  ferait double emploi avec le zoom de la carte — la taille se règle
     *  au curseur du panneau (retour pilote 11/10). */
    function _wireEraserOnImg(el) {
        if (!el._vcErase) {
            el._vcErase = (ev) => {
                if (!st.eraser) return;
                ev.preventDefault();
                const map2 = ctx.getMap?.();
                const b0 = _latLngToPt(map2.mouseEventToLatLng(ev));
                try { el.setPointerCapture?.(ev.pointerId); } catch { }
                let prev = b0;
                st._eraseStroke = [b0[0], b0[1], st.eraserR];
                const onMove = (e2) => {
                    const p = _latLngToPt(map2.mouseEventToLatLng(e2));
                    // interpoler pour un trait continu
                    const d = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
                    const pas = Math.max(1, st.eraserR / 2);
                    for (let t = 0; t <= d; t += pas) {
                        const f = d ? t / d : 0;
                        const x = prev[0] + (p[0] - prev[0]) * f;
                        const y = prev[1] + (p[1] - prev[1]) * f;
                        _eraseDisc(st.cropCtx, (x - st.R[0]) * st.scale, (y - st.R[1]) * st.scale, st.eraserR * st.scale);
                        st._eraseStroke.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10, st.eraserR);
                    }
                    st._eraseFlush ??= 0;
                    const now = performance.now();
                    if (now - st._eraseFlush > 400) {
                        st._eraseFlush = now;
                        el.src = _displayUrl();
                    }
                };
                const onUp = () => {
                    el.removeEventListener('pointermove', onMove);
                    el.removeEventListener('pointerup', onUp);
                    el.removeEventListener('pointercancel', onUp);
                    el.src = _displayUrl();
                    // mémoriser le trait (liste plate x,y,r — repliée par 3)
                    const trait = st._eraseStroke || [];
                    st._eraseStroke = null;
                    if (trait.length >= 3 && st.icao) {
                        const adj = _loadAdj(st.icao) || {};
                        const coups = (adj.eraser || []).filter(c => c.length >= 5);   // segments uniquement
                        coups.push(..._strokeToSegments(trait));
                        // garde-fou volume (2048 segments ≈ traits très longs)
                        _saveAdj(st.icao, { eraser: coups.slice(-2048) });
                    }
                };
                el.addEventListener('pointermove', onMove);
                el.addEventListener('pointerup', onUp);
                el.addEventListener('pointercancel', onUp);
            };
            el.addEventListener('pointerdown', el._vcErase);
        }
    }


    /** Supprime du canevas de travail toutes les teintes proches de hex
     *  (tolérance en distance RGB). */
    function _removeColor(cctx, w, h, hex, tol = 42) {
        const m = /^#?([0-9a-f]{6})$/i.exec(String(hex));
        if (!m) return;
        const r0 = parseInt(m[1].slice(0, 2), 16), g0 = parseInt(m[1].slice(2, 4), 16), b0 = parseInt(m[1].slice(4, 6), 16);
        const im = cctx.getImageData(0, 0, w, h);
        const px = im.data;
        for (let i = 0; i < px.length; i += 4) {
            if (px[i + 3] === 0) continue;
            const d = Math.hypot(px[i] - r0, px[i + 1] - g0, px[i + 2] - b0);
            if (d <= tol) px[i + 3] = 0;
        }
        cctx.putImageData(im, 0, 0);
    }

    function _applySavedColors() {
        const colors = _loadAdj(st.icao)?.colors || [];
        if (!st.cropCtx || !colors.length) return;
        for (const c of colors) _removeColor(st.cropCtx, st.cropW, st.cropH, c);
        st.img?.setUrl?.(st.cropCanvas.toDataURL('image/png'));
        _renderColorChips();
    }

    function _renderColorChips() {
        const box = st.panel?.querySelector('.vadj-colors');
        if (!box) return;
        const colors = (_loadAdj(st.icao)?.colors || []);
        box.innerHTML = colors.map((c, i) =>
            `<span class="vadj-chip" data-i="${i}" style="background:${c};"></span>`).join('');
        box.querySelectorAll('.vadj-chip').forEach(ch => ch.addEventListener('click', () => {
            const adj = _loadAdj(st.icao);
            const cs = (adj?.colors || []);
            cs.splice(Number(ch.dataset.i), 1);
            if (st.icao) _saveAdj(st.icao, { colors: cs });
            st.panel.querySelector('.vadj-pipette')?.setAttribute('aria-pressed', 'false');
            _setPipette(false);
            _draw(st.icao);   // re-rendu propre depuis le PDF
        }));
    }

    /** Clic pipette sur le raster : prélève la teinte sous le point (sur le
     *  canevas PRISTIN plein, via la fenêtre courante) puis la supprime +
     *  mémorise. */
    function _pickColorAt(latlng) {
        if (!st.cropSrc || !st.cropCtx || !st.img || !st.R) return;
        const [rx0, ry0] = st.R;
        const pt = _latLngToPt(latlng);
        const px = Math.max(0, Math.min(st.cropW - 1, Math.round((pt[0] - rx0) * st.scale)));
        const py = Math.max(0, Math.min(st.cropH - 1, Math.round((pt[1] - ry0) * st.scale)));
        const d = st.cropSrc.getContext('2d').getImageData(px, py, 1, 1).data;
        if (d[3] === 0) return;
        const hex = '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
        const adj = _loadAdj(st.icao) || {};
        const cs = adj.colors || [];
        if (!cs.includes(hex)) cs.push(hex);
        if (st.icao) _saveAdj(st.icao, { colors: cs });
        _removeColor(st.cropCtx, st.cropW, st.cropH, hex);
        const url2 = _displayUrl();
        const el2 = st.img.getElement?.();
        if (el2) el2.src = url2; else st.img.setUrl(url2);
        _renderColorChips();
    }

    function _setMoveMode(on) {
        const map = ctx.getMap?.();
        const el = st.img?.getElement?.();
        st.moving = on;
        if (!map || !el) return;
        if (on) {
            map.dragging?.disable();
            el.style.cursor = 'grab';
            el.style.touchAction = 'none';
            st.outline ??= L.rectangle(st.img.getBounds(), {
                color: '#F59E0B', weight: 2, dashArray: '6,4', fill: false,
                interactive: false, pane: _uiPane(map),
            });
            st.outline.setBounds(st.img.getBounds());
            if (!map.hasLayer(st.outline)) st.outline.addTo(map);
            _refreshHandles();
            if (!el._vcDown) {
                el._vcDown = (ev) => {
                    if (!st.moving) return;
                    ev.preventDefault();
                    const sx = ev.clientX, sy = ev.clientY;
                    const b0 = st.img.getBounds();
                    const p0 = map.mouseEventToLatLng(ev);
                    try { el.setPointerCapture?.(ev.pointerId); } catch { /* pointeur synthétique */ }
                    const onMove = (e2) => {
                        const p1 = map.mouseEventToLatLng(e2);
                        st.img.setBounds(L.latLngBounds(
                            [b0.getSouth() + p1.lat - p0.lat, b0.getWest() + p1.lng - p0.lng],
                            [b0.getNorth() + p1.lat - p0.lat, b0.getEast() + p1.lng - p0.lng]));
                        _syncOutline();
                        _placeAllHandles();
                    };
                    const onUp = () => {
                        el.removeEventListener('pointermove', onMove);
                        el.removeEventListener('pointerup', onUp);
                        el.removeEventListener('pointercancel', onUp);
                        if (st.icao) _saveAdj(st.icao, {
                            bounds: _boundsArr(st.img.getBounds()),
                            crop: st.dispRect?.map(v => Math.round(v * 10) / 10),
                        });
                    };
                    el.addEventListener('pointermove', onMove);
                    el.addEventListener('pointerup', onUp);
                    el.addEventListener('pointercancel', onUp);
                };
                el.addEventListener('pointerdown', el._vcDown);
            }
        } else {
            map.dragging?.enable();
            if (el._vcDown) el.removeEventListener('pointerdown', el._vcDown);
            el.style.cursor = st.pipette ? 'crosshair' : '';
            el.style.touchAction = '';
            if (st.outline && map.hasLayer(st.outline)) map.removeLayer(st.outline);
            _refreshHandles();
        }
    }

    function _scaleOverlay(f) {
        if (!st.img) return;
        const b = st.img.getBounds();
        const cLat = (b.getSouth() + b.getNorth()) / 2;
        const cLng = (b.getWest() + b.getEast()) / 2;
        const dLat = (b.getNorth() - b.getSouth()) / 2 * f;
        const cos = Math.cos(cLat * Math.PI / 180);
        const dLng = (b.getEast() - b.getWest()) / 2 * f;
        st.img.setBounds(L.latLngBounds([cLat - dLat, cLng - dLng], [cLat + dLat, cLng + dLng]));
        _syncOutline();
        if (st.icao) _saveAdj(st.icao, { bounds: _boundsArr(st.img.getBounds()) });
    }

    // ---- Calque image : recadrage du diagramme VAC géoréférencé --------

    let _pdfjsPromise = null;
    function _loadPdfjs() {
        _pdfjsPromise ??= new Promise((resolve, reject) => {
            if (window.pdfjsLib) return resolve(window.pdfjsLib);
            const s = document.createElement('script');
            s.src = 'vendor/pdfjs-3.11.174.min.js';
            s.onload = () => {
                const lib = window.pdfjsLib;
                if (!lib) return reject(new Error('pdfjsLib absent'));
                lib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs-worker-3.11.174.min.js';
                resolve(lib);
            };
            s.onerror = () => reject(new Error('pdfjs non chargé'));
            document.head.appendChild(s);
        });
        return _pdfjsPromise;
    }

    /** Ouvre le PDF et rend une page — avec délai, puis REPLAN SANS WORKER
     *  (pdfjsWorker chargé en script global : rendu sur le fil principal).
     *  Retourne [srcCanvas, scale] ou null. Le rendu pdfjs peut se figer
     *  silencieusement selon l'état du worker — jamais sans issue. */
    async function _renderVacPage(icao, pageNo, scale) {
        const data = await fetchVac(icao);
        if (!data) return null;
        const bytes = new Uint8Array(await data.blob.arrayBuffer());
        const lib = await _loadPdfjs();

        // getDocument DÉTACHE le buffer passé : une copie fraîche par essai.
        // La promesse de render() peut ne JAMAIS se résoudre dans certains
        // contextes (onglet en arrière-plan, rAF gelé) alors que le dessin
        // est bien fait : on scrute le canevas au lieu d'attendre la
        // promesse, avec délai de garde.
        const renderWith = async () => {
            const pdf = await lib.getDocument({ data: bytes.slice() }).promise;
            const page = await pdf.getPage(Math.min(pageNo, pdf.numPages));
            const vp = page.getViewport({ scale });
            const cv = document.createElement('canvas');
            cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
            const c2 = cv.getContext('2d');
            const t = page.render({ canvasContext: c2, viewport: vp });
            for (let i = 0; i < 60; i++) {
                const d = c2.getImageData(0, 0, 2, 2).data;
                if (d[3] !== 0) break;   // des pixels sont posés : rendu en cours/fini
                await new Promise(r => setTimeout(r, 100));
            }
            if (c2.getImageData(0, 0, 2, 2).data[3] === 0) {
                t.cancel?.();
                throw new Error('rendu muet');
            }
            await new Promise(r => setTimeout(r, 300));   // laisser finir les derniers opérateurs
            return cv;
        };

        try {
            return [await renderWith(), scale];
        } catch { /* worker : seconde chance sans worker */ }
        try {
            if (!window.pdfjsWorker) {
                await new Promise((res, rej) => {
                    const s = document.createElement('script');
                    s.src = 'vendor/pdfjs-worker-3.11.174.min.js';
                    s.onload = res;
                    s.onerror = () => rej(new Error('worker script KO'));
                    document.head.appendChild(s);
                });
            }
            lib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs-worker-3.11.174.min.js';
            return [await renderWith(), scale];
        } catch (e) {
            console.info('Circuit VAC : rendu PDF impossible —', e?.message || e);
            return null;
        }
    }

    /** Prépare le canevas PLEIN depuis un rendu de page : copie pristine
     *  (pipette), fond blanc → transparent, couleurs d'aplats retirées
     *  (globales du dataset + locales du terrain). */
    /** px écran par pt page (taille apparente du pinceau). */
    st._pxPerPt = () => {
        const el = st.img?.getElement?.();
        if (!el || !st.dispRect) return 1;
        const r = el.getBoundingClientRect();
        return r.width / Math.max(1, st.dispRect[2] - st.dispRect[0]);
    };

    function _applyProcessing(cv, R, scale, icao) {
        const cctx = cv.getContext('2d');
        st.cropSrc = document.createElement('canvas');
        st.cropSrc.width = cv.width; st.cropSrc.height = cv.height;
        st.cropSrc.getContext('2d').drawImage(cv, 0, 0);
        const im = cctx.getImageData(0, 0, cv.width, cv.height);
        const px = im.data;
        for (let i = 0; i < px.length; i += 4) {
            if (px[i] >= 246 && px[i + 1] >= 246 && px[i + 2] >= 246) px[i + 3] = 0;
        }
        cctx.putImageData(im, 0, 0);
        st.cropCanvas = cv;
        st.cropCtx = cctx;
        st.cropW = cv.width;
        st.cropH = cv.height;
        st.R = R;
        st.scale = scale;
        // couleurs retirées : globales du dataset + PIPETTES GRAVÉES du
        // terrain (st.ovColors — retour pilote 18/10 : retirer les gris des
        // tableaux à la teinte près, aplats préservés) + locales du terrain.
        for (const chex of [...getRemoveColors(), ...(st.ovColors || []), ...(_loadAdj(icao)?.colors || [])]) {
            _removeColor(cctx, cv.width, cv.height, chex);
        }
        _replayEraser(cctx, R, scale, icao);
    }

    /** La fenêtre visible déborde-t-elle du canevas rendu ? */
    function _outsideR() {
        if (!st.R || !st.dispRect) return false;
        const [rx0, ry0, rx1, ry1] = st.R;
        const [dx0, dy0, dx1, dy1] = st.dispRect;
        return dx0 < rx0 - 1 || dy0 < ry0 - 1 || dx1 > rx1 + 1 || dy1 > ry1 + 1;
    }

    /** ÉLARGISSEMENT du cadre (retour pilote 10/10 — ex. LFES : infos
     *  manquantes) : re-rend la page sur une zone plus grande, traitements
     *  réappliqués, fenêtre/bornes inchangées — le contenu s'étend autour. */
    async function _expandR() {
        if (!st.R || st.expanding || !st.ovPage) return;
        st.expanding = true;
        try {
            const [px0, py0, px1, py1] = st.PR || [0, 0, 1000, 1400];
            const R2 = [
                Math.max(px0, Math.min(st.R[0], st.dispRect[0] - 4)),
                Math.max(py0, Math.min(st.R[1], st.dispRect[1] - 4)),
                Math.min(px1, Math.max(st.R[2], st.dispRect[2] + 4)),
                Math.min(py1, Math.max(st.R[3], st.dispRect[3] + 4)),
            ];
            if (!_outsideR()) return;
            const scale2 = Math.min(12, Math.max(1.5, 2200 / Math.max(R2[2] - R2[0], R2[3] - R2[1])));
            const src = await _renderVacPage(st.icao, st.ovPage, scale2);
            if (!src) return;
            const cv = document.createElement('canvas');
            cv.width = Math.ceil((R2[2] - R2[0]) * scale2);
            cv.height = Math.ceil((R2[3] - R2[1]) * scale2);
            cv.getContext('2d').drawImage(src[0], R2[0] * scale2, R2[1] * scale2,
                (R2[2] - R2[0]) * scale2, (R2[3] - R2[1]) * scale2, 0, 0, cv.width, cv.height);
            _applyProcessing(cv, R2, scale2, st.icao);
            const url = _displayUrl();
            const el = st.img?.getElement?.();
            if (el) el.src = url; else st.img?.setUrl?.(url);
        } catch (e) {
            console.info('Circuit VAC : élargissement impossible —', e?.message || e);
        } finally { st.expanding = false; }
    }

    /**
     * Rend le rectangle du diagramme VAC (page + rect en points PDF) en
     * calque image : fond blanc → transparent. Bornes/opacité effectives =
     * réglages mémorisés du pilote sinon placement automatique. Le recadrage
     * S'ÉTEND d'office pour couvrir une fenêtre mémorisée plus large.
     * @returns {boolean} true si l'image a pu être posée.
     */
    async function _addOverlay(map, lg, icao, ov, bounds, opacity = 1) {
        try {
            const [x0, y0, x1, y1] = ov.rect;
            if (x1 - x0 < 10 || y1 - y0 < 10) return false;
            st.ovPage = ov.page;
            st.ovEraser = Array.isArray(ov.eraser) ? ov.eraser : [];
            st.ovColors = Array.isArray(ov.colors) ? ov.colors : [];
            const adj = _loadAdj(icao) || {};
            // fenêtre mémorisée éventuelle — le rendu couvre SON UNION avec
            // le recadrage du dataset (le cadre peut avoir été ÉLARGI).
            let R = [x0, y0, x1, y1];
            if (Array.isArray(adj.crop) && adj.crop.length === 4) {
                R = [Math.min(R[0], adj.crop[0]), Math.min(R[1], adj.crop[1]),
                     Math.max(R[2], adj.crop[2]), Math.max(R[3], adj.crop[3])];
            }
            // rendu haute définition (PDF vectoriel), plafonné mémoire.
            const scale = Math.min(12, Math.max(1.5, 2200 / Math.max(R[2] - R[0], R[3] - R[1])));
            const src = await _renderVacPage(icao, ov.page, scale);
            if (!src) return false;
            // dimensions de la PAGE en pt (pour borner les extensions)
            st.PR = [0, 0, src[0].width / scale, src[0].height / scale];
            R = [Math.max(0, R[0]), Math.max(0, R[1]),
                 Math.min(st.PR[2], R[2]), Math.min(st.PR[3], R[3])];

            const crop = document.createElement('canvas');
            crop.width = Math.ceil((R[2] - R[0]) * scale);
            crop.height = Math.ceil((R[3] - R[1]) * scale);
            crop.getContext('2d').drawImage(src[0], R[0] * scale, R[1] * scale,
                (R[2] - R[0]) * scale, (R[3] - R[1]) * scale, 0, 0, crop.width, crop.height);
            _applyProcessing(crop, R, scale, icao);

            // fenêtre visible : mémorisée (rogne/élargissement) sinon pleine.
            st.dispRect = (Array.isArray(adj.crop) && adj.crop.length === 4)
                ? [...adj.crop]
                : [...R];
            // bornes de la fenêtre : mémorisées sinon projection du recadrage
            // OFFICIEL (ov.rect ↔ bounds) sur la fenêtre.
            let dispBounds = bounds;
            if (!adj.bounds && (st.dispRect[0] !== x0 || st.dispRect[1] !== y0 ||
                                st.dispRect[2] !== x1 || st.dispRect[3] !== y1)) {
                dispBounds = _mapRectToBounds([x0, y0, x1, y1], st.dispRect, bounds);
            }

            // Panneau DÉDIÉ au-dessus des tuiles. La carte utilise
            // leaflet-rotate : les tuiles vivent dans rotate-pane (z 400) —
            // un panneau à 350 passerait SOUS la carte entière (retour
            // pilote 10/10). 800 = au-dessus de TOUTES les couches de la carte
            // (tuiles, espaces, route, marqueurs — retour pilote). Le panneau laisse
            // passer les pointeurs SAUF sur l'image (clic VAC, glisser).
            const PANE = 'vac-circuits-img';
            if (!map.getPane(PANE)) {
                const pane = map.createPane(PANE);
                pane.style.zIndex = 800;   // au-dessus de TOUTES les couches (retour pilote)
                pane.style.pointerEvents = 'none';
            }
            const img = L.imageOverlay(_displayUrl(), dispBounds, {
                pane: PANE, interactive: true,
                className: 'vac-circuit-img',
            }).on('click', (e) => {
                if (st.pipette) _pickColorAt(e.latlng);
                
            }).addTo(lg);
            img.setOpacity(opacity);
            const el = img.getElement?.();
            if (el) {
                el.style.pointerEvents = 'auto';
                if (st.pipette) el.style.cursor = 'crosshair';
            }
            st.img = img;
            _renderColorChips();
            if (st.eraser) _wireEraserOnImg(img.getElement?.());   // gomme active → rebrancher la nouvelle image
            // rotation fine mémorisée — pivot centre réaffirmé
            st.rotation = Number(adj.rotation ?? ov.rotation) || 0;
            _applyRotation();
            // zoom mémorisé (curseur) : synchroniser l'affichage SANS re-scaler.
            // Retomber sur ov.zoomPct comme la rotation ci-dessus : un calage
            // gravé zoomé (ex. 135 %) sinon amorcerait le curseur à 100 →
            // premier geste du pilote sur-zoomé (f = v/100).
            st._zoomPct = Number(adj.zoomPct ?? ov.zoomPct) || 100;
            const zr = st.panel?.querySelector('.vadj-zoom-range');
            if (zr) zr.value = st._zoomPct;
            const zl = st.panel?.querySelector('.vadj-zoom-val');
            if (zl) zl.textContent = `${st._zoomPct}%`;
            return true;
        } catch (e) {
            console.info('Circuit VAC : calque image impossible, repli vectoriel —', e?.message || e);
            return false;
        }
    }

    function _applyVisibility() {
        const map = ctx.getMap?.();
        if (!map || !st.layer) return;
        const visible = st.active && map.getZoom() >= MIN_ZOOM;
        if (visible && !map.hasLayer(st.layer)) st.layer.addTo(map);
        if (!visible && map.hasLayer(st.layer)) map.removeLayer(st.layer);
    }

    function _activate() {
        const map = ctx.getMap?.();
        const icao = ctx.getIcao?.();
        if (!map || !icao) return;
        st.active = true;
        btn.setAttribute('aria-pressed', 'true');
        // Masque VAC (retour pilote 11/10) : l'app efface ses doublons
        // (axe + numéros de piste + icône terrain) tant que le calque est actif.
        document.dispatchEvent(new CustomEvent('vac-circuits-active', { detail: { active: true } }));
        // Zoom 13 centré sur le terrain courant (retour pilote 11/10).
        const ll = ctx.getAirportLatLon?.();
        if (ll) map.setView([ll.lat, ll.lon], 13, { animate: true });
        map.on('zoomend', _applyVisibility);
        map.on('zoomend', _applyRotation);   // pivot centre réaffirmé après zoom (Leaflet déplace transform-origin)
        // « toutes les cartes » : les voisins visibles dès z≥11 — DEBUG
        // (localhost uniquement ; sur /test/ SEULE la carte du terrain
        // sélectionné s'affiche, règle pilote 22/10)
        if (DEBUG_TOOLS) {
            if (!allSt.layer) allSt.layer = L.layerGroup();
            map.on('moveend', _syncAllOverlays);
            map.on('zoomend', _syncAllOverlays);
            _syncAllOverlays();
        }
        _draw(icao);
    }

    function _deactivate() {
        st.active = false;
        btn.setAttribute('aria-pressed', 'false');
        document.dispatchEvent(new CustomEvent('vac-circuits-active', { detail: { active: false } }));
        _setPipette(false);
        _setEraser(false);
        _setMoveMode(false);
        if (st.panel) st.panel.style.display = 'none';
        const map = ctx.getMap?.();
        if (map) {
            map.off('zoomend', _applyVisibility);
            map.off('moveend', _syncAllOverlays);
            map.off('zoomend', _syncAllOverlays);
            if (st.layer) map.removeLayer(st.layer);
        }
        _disposeAllOverlays();
    }

    btn.addEventListener('click', () => { st.active ? _deactivate() : _activate(); });

    return {
        refresh(icao) {
            st.icao = icao;
            if (st.active) _draw(icao);
        },
    };
}
