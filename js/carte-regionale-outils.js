import { state, escapeHtml, CAT_COLORS } from './core.js';
import { poserTraduit } from './textes-langue.js';
import { metarCategorie, metarPopupDonnees } from './vfr-minima.js';
import { getAirportByICAO, getAirportsInBbox } from './terrains.js';
import { parseWaypointsField } from './route-outils.js';
import { HAZARD_COLORS, sigmetEnVigueur } from './sigmet.js';
import { destinationPoint } from './geo.js';
import { FONDS_IGN } from './tuiles-couloir.js';
import { etiquetteHtml, boutonEtiquette, CLASSE_POPUP } from './etiquette.js';
import { getAirportFreqs } from './freq-sia.js';
import { oaciNomCarte, oaciLongueurHm } from './oaci-symbols.js';

const RUNWAY_SURFACE_COLORS = {
    ASP: '#CBD5E1', BIT: '#CBD5E1', CON: '#E2E8F0', MAC: '#CBD5E1',
    MIX: '#CBD5E1', PEM: '#CBD5E1', PER: '#CBD5E1', MEM: '#CBD5E1',
    COP: '#CBD5E1', COM: '#CBD5E1', BRI: '#D6A87A',
    GRS: '#4ADE80',
    GRE: '#D97706', CLA: '#D97706', SAN: '#D97706', LAT: '#D97706', COR: '#D97706',
    GVL: '#A8A29E',
    ICE: '#7DD3FC', SNO: '#7DD3FC',
    PSP: '#94A3B8',
    WAT: '#60A5FA',
    U:   '#94A3B8',
};
const RUNWAY_COLOR_DEFAULT = '#94A3B8';
export function _runwayColorForSurface(code) {
    return RUNWAY_SURFACE_COLORS[code] || RUNWAY_COLOR_DEFAULT;
}
export function _resolveRunwaySurface(apt, desig) {
    if (!apt) return null;
    if (!desig) return apt.surface || null;
    const key = desig.toUpperCase();
    const keyBase = key.replace(/[LRC]$/, '');
    if (apt.runwaySurfaces) {
        return apt.runwaySurfaces[key]
            || apt.runwaySurfaces[keyBase]
            || apt.surface
            || null;
    }
    return apt.surface || null;
}
export const BASEMAPS = {
    satellite: () => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        attribution: 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics',
        maxZoom: 19, maxNativeZoom: 19,
    }),
    'ign-ortho': () => L.tileLayer(FONDS_IGN['ign-ortho'].url, {
        attribution: 'IGN — Géoportail — Licence Ouverte 2.0', maxZoom: 19, maxNativeZoom: 19,
    }),
    'ign-plan': () => L.tileLayer(FONDS_IGN['ign-plan'].url, {
        attribution: 'IGN — Géoportail — Licence Ouverte 2.0', maxZoom: 19, maxNativeZoom: 19,
    }),
    osm: () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors', maxZoom: 19,
    }),
    terrain: () => L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenTopoMap (CC-BY-SA)', maxZoom: 17, subdomains: 'abc',
    }),
};
export function createSigmetController(map) {
    let layer = null;
    let visible = false;
    let sigmets = [];

    function _redraw() {
        if (layer) { map.removeLayer(layer); layer = null; }
        if (!visible || !sigmets || !sigmets.length) return;

        const markers = [];
        for (const s of sigmets) {
            if (!sigmetEnVigueur(s)) continue; // expiré : plus dessiné (R101)
            const color = HAZARD_COLORS[s.hazard] || HAZARD_COLORS.OTHER;
            const isAirmet = s.type === 'AIRMET';
            const label = isAirmet ? `AIRMET ${s.hazard}` : `SIGMET ${s.hazard}`;
            const popupHtml = etiquetteHtml({
                couleur: color, type: isAirmet ? 'AIRMET' : 'SIGMET',
                nom: escapeHtml(String(s.hazard || '')), brut: escapeHtml(s.raw),
            });

            if (s.polygon && s.polygon.length >= 3) {
                markers.push(L.polygon(s.polygon, {
                    color, weight: 2, opacity: 0.9, fillColor: color, fillOpacity: 0.12,
                    dashArray: isAirmet ? '4 4' : null, zIndex: 500,
                }).bindPopup(popupHtml, { maxWidth: 300, className: CLASSE_POPUP }));
            } else if (s.center) {
                markers.push(L.circleMarker([s.center.lat, s.center.lon], {
                    radius: 8, color, weight: 2, fillColor: color, fillOpacity: 0.25, zIndex: 500,
                }).bindPopup(popupHtml, { maxWidth: 300, className: CLASSE_POPUP }));
            }
        }
        if (markers.length) {
            layer = L.layerGroup(markers).addTo(map);
        }
    }

    return {
        refresh(newSigmets) { sigmets = newSigmets || []; _redraw(); },
        toggle(on) { visible = on; _redraw(); },
        isVisible() { return visible; },
        mountControls(bar) {
            const group = document.createElement('div');
            group.className = 'precip-control-group';
            poserTraduit(group, (isFr) => `
                <button class="precip-toggle sigmet-toggle ${visible ? 'active' : ''}" aria-pressed="${String(visible)}" title="${isFr ? 'Afficher les SIGMET/AIRMET' : 'Show SIGMET/AIRMET'}">
                    <i data-lucide="alert-triangle" style="width:14px;height:14px;"></i>
                    <span>SIGMET</span>
                </button>`);
            bar.appendChild(group);
            if (window.lucide) window.lucide.createIcons({ root: group });
            group.querySelector('.sigmet-toggle')?.addEventListener('click', (ev) => {
                visible = !visible;
                ev.currentTarget.setAttribute('aria-pressed', String(visible));
                ev.currentTarget.classList.toggle('active', visible);
                _redraw();
            });
            if (state._sigmets && state._sigmets.length) {
                sigmets = state._sigmets;
                _redraw();
            }
        },
    };
}
export function _formatDmCoords(lat, lon) {
    const fmt = (v, pad, pos, neg) => {
        const a = Math.abs(v);
        let d = Math.floor(a);
        let m = Math.round((a - d) * 60);
        if (m === 60) { d += 1; m = 0; }
        return String(d).padStart(pad, '0') + String(m).padStart(2, '0') + (v >= 0 ? pos : neg);
    };
    return fmt(lat, 2, 'N', 'S') + ' ' + fmt(lon, 3, 'E', 'W');
}
export function _nearestKnownAirport(lat, lon) {
    const R = 0.025;
    let best = null, bestD = Infinity;
    for (const a of getAirportsInBbox(lat - R, lon - R, lat + R, lon + R)) {
        const d = Math.hypot(a.lat - lat, a.lon - lon);
        if (d < bestD) { bestD = d; best = a; }
    }
    return bestD <= R ? best : null;
}
export function _slugForName(name) {
    const norm = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    return (norm.match(/[A-Z0-9][A-Z0-9-]{0,8}/) || [''])[0] || null;
}
export function _freeWpInPlan(code) {
    const wpInput = document.getElementById('fp-waypoints');
    return !!wpInput && parseWaypointsField(wpInput.value).includes(code);
}
export function _freeWpCreatePopupHtml(lat, lon) {
    const isFr = state.lang === 'fr';
    return etiquetteHtml({
        couleur: '#FBBF24', type: isFr ? 'Waypoint libre' : 'Free waypoint',
        nom: isFr ? 'Nouveau waypoint' : 'New waypoint',
        corps: `<input type="text" name="wp-name" aria-label="Nom du waypoint" class="fw-name-input zone-pop-input" maxlength="24" value="${escapeHtml(_formatDmCoords(lat, lon))}" placeholder="${isFr ? 'Nom du waypoint' : 'Waypoint name'}">`,
        boutons: [boutonEtiquette(isFr ? 'Valider' : 'OK', { classe: 'fw-ok-btn', principal: true, attrs: `data-lat="${lat}" data-lon="${lon}"` })],
    });
}
// Bord gauche de la partie visible de la carte : à droite du panneau Route s'il est ouvert en plein cadre.
export function _bordGaucheVisible() {
    const panel = document.getElementById('regional-map-panel');
    const mrp = document.getElementById('map-route-panel');
    // Le panneau est à côté de la carte, dans le même parent (map-route-panel.js) : mesure par
    // décalages, qui ignore l'animation d'ouverture (transform) en cours.
    const carte = document.getElementById('regional-map');
    if (!(panel?.classList.contains('map-fullscreen') && panel.classList.contains('mrp-ouvert') && mrp && !mrp.hidden && carte)) return 0;
    const memeParent = mrp.offsetParent === carte.offsetParent;
    return Math.max(0, mrp.offsetLeft + mrp.offsetWidth - (memeParent ? carte.offsetLeft : 0));
}
const NEIGHBOR_MAX_SPAN = 6;
export function _viewBboxCapped(b) {
    let s = b.getSouth(), w = b.getWest(), n = b.getNorth(), e = b.getEast();
    const cLat = (s + n) / 2, cLon = (w + e) / 2;
    if (n - s > NEIGHBOR_MAX_SPAN) { s = cLat - NEIGHBOR_MAX_SPAN / 2; n = cLat + NEIGHBOR_MAX_SPAN / 2; }
    if (e - w > NEIGHBOR_MAX_SPAN) { w = cLon - NEIGHBOR_MAX_SPAN / 2; e = cLon + NEIGHBOR_MAX_SPAN / 2; }
    return { minLat: s, minLon: w, maxLat: n, maxLon: e };
}
export const _catLibelle = (c) => (c === 'NONE' ? (state.lang === 'fr' ? 'METAR incomplet' : 'Incomplete METAR') : c);
export function _categoryFromMetar(raw) {
    // Visibilité ou plafond absents : pastille grise (« NONE »), jamais VMC.
    return metarCategorie(raw, null);
}
export const CAT_PIN_COLORS = CAT_COLORS;
export const _decodeMetarForPopup = metarPopupDonnees;
function _oaciFreqText(icao) {
    try {
        const { freqs } = getAirportFreqs(icao) || {};
        // Les fréquences d'un autre organisme nommé sur la carte VAC (tour ou approche voisine) sont écartées.
        const list = (Array.isArray(freqs) ? freqs : []).filter(f => !f.autreOrganisme);
        const pick = list.find(f => /^TWR/i.test(f.type || ''))
            || list.find(f => /^AFIS$/i.test(f.type || ''))
            || list.find(f => /^A\/A$/i.test(f.type || ''));
        if (pick && Number.isFinite(pick.freq)) return pick.freq.toFixed(3);
    } catch {  }
    return '';
}
// Cartouches du style carte OACI, sous l'étiquette : rôle dans le vol (DÉP, ARR) et météo en toutes lettres.
// meteo : 'VMC' | 'MARGINAL' | 'IMC' | 'NONE' (METAR incomplet) | null (pas de METAR propre : rien).
const _OACI_MET_MOT = { VMC: 'VMC', MARGINAL: { fr: 'LIMITE', en: 'MARGINAL' }, IMC: 'IMC', NONE: '–' };
function _oaciTagsHtml({ role = null, meteo = null } = {}) {
    const lang = state.lang === 'en' ? 'en' : 'fr';
    const roleMot = role === 'dep' ? (lang === 'fr' ? 'DÉP' : 'DEP') : (role === 'arr' ? 'ARR' : '');
    const m = _OACI_MET_MOT[meteo];
    const metMot = m ? (typeof m === 'string' ? m : m[lang]) : '';
    if (!roleMot && !metMot) return '';
    return `<div class="oaci-tags">`
        + (roleMot ? `<span class="oaci-role">${roleMot}</span>` : '')
        + (metMot ? `<span class="oaci-met" style="background:${CAT_PIN_COLORS[meteo] || CAT_PIN_COLORS.NONE}">${metMot}</span>` : '')
        + `</div>`;
}
export function _oaciLabelHtml(icao, name, apt, sym = null, tags = null) {
    const rec = apt ?? getAirportByICAO(icao);
    const elev = Number.isFinite(rec?.elevation) ? String(Math.round(rec.elevation)) : '';
    const data = [elev ? `<span class="oaci-alt">${elev}</span>` : '', _oaciFreqText(icao), oaciLongueurHm(icao, rec)].filter(Boolean).join(' ');
    const mil = String(sym?.icon || '').startsWith('militaire') ? ' oaci-mil' : '';
    const nom = oaciNomCarte(icao, name);
    return `<div class="oaci-in${mil}">`
        + `<div class="oaci-code">${escapeHtml(icao)}</div>`
        + (nom ? `<div class="oaci-name">${escapeHtml(nom)}</div>` : '')
        + (data ? `<div class="oaci-data">${data}</div>` : '')
        + (tags ? _oaciTagsHtml(tags) : '')
        + `</div>`;
}
// Rôle du terrain dans la navigation en cours : départ = terrain chargé, arrivée = destination saisie.
export function _oaciRole(icao, isCurrent) {
    if (typeof document === 'undefined' || !document.body.classList.contains('mode-nav')) return null;
    const dest = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase();
    if (isCurrent) return /^[A-Z][A-Z0-9]{3}$/.test(dest) ? 'dep' : null;
    return dest && dest === String(icao || '').toUpperCase() ? 'arr' : null;
}
export function _oaciBaseOffset(zoom) {
    const T = [[9, 6], [10, 15], [11, 30], [12, 40], [13, 50]];
    if (zoom <= T[0][0]) return T[0][1];
    if (zoom >= T[T.length - 1][0]) return T[T.length - 1][1];
    for (let i = 1; i < T.length; i++) {
        if (zoom <= T[i][0]) {
            const [z0, v0] = T[i - 1], [z1, v1] = T[i];
            return Math.round(v0 + (v1 - v0) * (zoom - z0) / (z1 - z0));
        }
    }
    return T[T.length - 1][1];
}
function _destinationPoint(lat, lon, bearing, distM) {
    const p = destinationPoint(lat, lon, bearing, distM / 1852);
    return [p.lat, p.lon];
}
function _parseRunwayPairs(runways) {
    if (!Array.isArray(runways)) return [];
    const out = [];
    runways.forEach(pair => {
        const halves = String(pair).split('/').map(s => s.trim());
        halves.forEach(h => {
            const m = h.match(/^(\d{2}[LRC]?)\s*\((\d{3})°\)/);
            if (m) out.push({ desig: m[1], hdg: parseInt(m[2], 10) });
        });
    });
    return out;
}
export function _computeRunwaysFromCentroid(lat, lon, apt) {
    const thresholds = _parseRunwayPairs(apt.runways);
    if (thresholds.length === 0) return [];

    const lenM = desig => apt.runwayLengths && apt.runwayLengths[desig]
        ? apt.runwayLengths[desig] * 0.3048 : null;
    const longestM = apt.longestRunway ? apt.longestRunway * 0.3048 : 2000;

    const used = new Set();
    const pairs = [];
    thresholds.forEach(t => {
        if (used.has(t.desig)) return;
        const oppHdg = (t.hdg + 180) % 360;
        const opp = thresholds.find(o =>
            !used.has(o.desig) && o.desig !== t.desig &&
            Math.abs(((o.hdg - oppHdg + 360) % 360 + 540) % 360 - 180) < 5
        );
        const rwLen = lenM(t.desig) || (opp ? lenM(opp.desig) : null) || longestM;
        pairs.push({ hdg: t.hdg, len: rwLen, desig1: t.desig, desig2: opp?.desig });
        used.add(t.desig);
        if (opp) used.add(opp.desig);
    });

    const groups = [];
    pairs.forEach(p => {
        let grp = groups.find(g => Math.abs(((g[0].hdg - p.hdg + 360) % 360 + 540) % 360 - 180) < 5);
        if (!grp) { grp = []; groups.push(grp); }
        grp.push(p);
    });

    const PARALLEL_SPACING_M = 300;
    const drawn = [];
    groups.forEach(grp => {
        grp.forEach((p, idx) => {
            const n = grp.length;
            const lateralOffset = (idx - (n - 1) / 2) * PARALLEL_SPACING_M;
            const perpBearing = (p.hdg + 90) % 360;
            const [clat, clon] = lateralOffset !== 0
                ? _destinationPoint(lat, lon, perpBearing, lateralOffset)
                : [lat, lon];
            const endA = _destinationPoint(clat, clon, p.hdg, p.len / 2);
            const endB = _destinationPoint(clat, clon, (p.hdg + 180) % 360, p.len / 2);
            drawn.push({ endA, endB, desigAtEndA: p.desig2, desigAtEndB: p.desig1 });
        });
    });
    return drawn;
}
