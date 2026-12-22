import { state, fetchAvecRelais, memoGet, escapeHtml, bboxAwc } from './core.js';
import { metarCategorie } from './vfr-minima.js';
import { metarObsTimeMs, metarAgeMin, AGE_THRESHOLDS } from './data-age.js';
import { getAirportByICAO } from './terrains.js';
import { CAT_COLORS } from './core.js';
import { cleTerrain } from './legende-carte.js';
import { greatCircleDistanceNm, trueCourseDeg } from './flight-planner.js';
import { getDeclinationForIcao } from './magvar.js';
import { _distToSegmentNm, graduationsTemps, placesChevron, graduationsMinutes, branchesRepassees, distanceSegment, rayonCercles, segmentHorsCercles, contourCercle } from './geo.js';
import { legAltitudesFor, setLegAltitude } from './leg-altitudes.js';
import { etiquetteHtml, boutonEtiquette, CLASSE_POPUP } from './etiquette.js';
import {
    formatEtiquetteEtape, placementEtiquetteEtape, rangEtiquetteDroite, decalageEtiquette, partVisibleSegment, PART_VISIBLE_MIN,
    directionNomTerrain, directionNomPoint, directionOpposee,
} from './map-placement.js';
// Rouge de la route, comme le trait au crayon sur la carte OACI (même teinte que les zones réglementées de la légende).
export const ROUTE_ROUGE = '#D52B1E';
// Mine graphite (crayon HB) : la route est tracée comme au crayon de bois sur la carte papier.
export const ROUTE_CRAYON = '#2B2D31';
const FILTRE_CRAYON_ID = 'prevol-crayon';
// Filtre SVG partagé, posé une fois dans la page : grain du papier qui troue la mine, bord légèrement tremblé.
// Région en coordonnées de l'utilisateur : une branche horizontale ou verticale (boîte de hauteur ou de largeur
// nulle) garde son trait, ce que la boîte englobante par défaut ne permettait pas.
function _installerFiltreCrayon() {
    if (typeof document === 'undefined' || document.getElementById(FILTRE_CRAYON_ID)) return;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.position = 'absolute';
    svg.innerHTML = `<defs><filter id="${FILTRE_CRAYON_ID}" filterUnits="userSpaceOnUse" x="-20000" y="-20000" width="40000" height="40000" color-interpolation-filters="sRGB">`
        + '<feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="grain"/>'
        + '<feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.0 1.3" result="trous"/>'
        + '<feComposite in="SourceGraphic" in2="trous" operator="in" result="grene"/>'
        + '<feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="1" seed="7" result="ondule"/>'
        + '<feDisplacementMap in="grene" in2="ondule" scale="2.2" xChannelSelector="R" yChannelSelector="G"/>'
        + '</filter></defs>';
    document.body.appendChild(svg);
}

// Le nom d'un point tournant ne touche ni son symbole de terrain ni la route.
const SENS_NOM_POINT = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
const RAYON_CERCLE_PX = 22;
const RAYON_CERCLE_MIN_PX = 7;
const MINUTES_PX = { ecart: 5, petit: 8, grand: 20, texte: 34, demiTexte: 9, marge: 3, pasPetit: 6, pasGrand: 8, pasTexte: 13 };
const CHEVRON_ECART_PX = 16;
const CHEVRON_DEMI_PX = 7;
const CHEVRON_ECART_RETOUR_PX = 50;
const BOUTONS_SEULS = '.leaflet-control, .basemap-floating, .gps-map-cluster';
// Ce qu'une étiquette d'étape ne doit pas recouvrir : les boutons de la carte et les noms de terrains.
const BOUTONS_CARTE = `${BOUTONS_SEULS}, .free-wp-label, .route-dep-label, .route-arr-label, .route-minute`;
const ZOOM_NOMS_TERRAINS_MAX = 7;
const EDITEUR_MARGE_BOUTONS_PX = 52;
const EDITEUR_LARGEUR_MIN_PX = 160;

export const PANNEAU_ROUTE = 'route-plan';
export function panneauRoute(map) {
    if (!map.getPane(PANNEAU_ROUTE)) {
        const panneau = map.createPane(PANNEAU_ROUTE, map.getPane('rotatePane'));
        panneau.style.zIndex = 450;
        panneau.style.pointerEvents = 'none';
    }
    return PANNEAU_ROUTE;
}

let _routeLayer = null;
let _graduationLayer = null;
let _graduationsBranches = [];
let _minutesLayer = null;
let _routeMarkers = [];
let _waypointMarkers = [];
let _routeChevrons = [];
let _lastFitKey = null;
let _wpActionsBound = false;
let _legLabelMarkers = [];
let _legLabelItems = [];
let _lastLabelMap = null;
let _lastMap = null;
let _lastRoutePoints = [];
let _diversionLayers = [];
export function diversionSegment(routePoints, diversionIcao, coordsOf) {
    const code = String(diversionIcao || '').toUpperCase();
    if (!code || !Array.isArray(routePoints) || routePoints.length < 2) return null;
    const dest = routePoints[routePoints.length - 1];
    if (String(dest[2] || '').toUpperCase() === code) return null;
    const c = coordsOf(code);
    if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lon)) return null;
    return { from: [dest[0], dest[1]], to: [c.lat, c.lon], destIcao: String(dest[2] || '').toUpperCase(), icao: code };
}
export function vitesseSolBranche(plan, rang, de, vers) {
    const code = (p) => String(p?.icao ?? p ?? '').toUpperCase();
    const leg = Array.isArray(plan?.legs) && plan.legs.length ? plan.legs[rang] : rang === 0 ? plan : null;
    if (!leg || code(leg.from) !== code(de) || code(leg.to) !== code(vers)) return null;
    return leg.groundSpeed > 0 ? leg.groundSpeed : null;
}
function _pixelsRoute(map, points) {
    return points.map((p) => { const q = map.latLngToLayerPoint([p[0], p[1]]); return [q.x, q.y]; });
}
function _dessinerMinutes(map, px, rayon) {
    if (!_graduationLayer || !_minutesLayer) return;
    const branches = _graduationsBranches.map((fractions, i) => graduationsMinutes(px, i, fractions, rayon, MINUTES_PX));
    _graduationLayer.setLatLngs(branches.flatMap((b) => b.traits).map((t) => t.map((p) => map.layerPointToLatLng(p))));
    const cadre = map.getContainer().getBoundingClientRect();
    const demi = MINUTES_PX.demiTexte;
    const noms = [...map.getContainer().querySelectorAll('.free-wp-label, .route-dep-label, .route-arr-label')]
        .map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
    const poses = [];
    _minutesLayer.clearLayers();
    for (const t of branches.flatMap((b) => b.textes)) {
        const q = map.layerPointToContainerPoint([t.x, t.y]);
        const x = q.x + cadre.left, y = q.y + cadre.top;
        if (noms.some((r) => x > r.left - demi && x < r.right + demi && y > r.top - demi && y < r.bottom + demi)) continue;
        if (poses.some((p) => Math.hypot(p[0] - t.x, p[1] - t.y) < MINUTES_PX.pasTexte - 1)) continue;
        poses.push([t.x, t.y]);
        L.marker(map.layerPointToLatLng([t.x, t.y]), {
            icon: L.divIcon({
                className: 'route-minute-pin',
                iconSize: [0, 0],
                html: `<span class="route-minute" style="transform: translate(-50%, -50%) rotate(${t.angle.toFixed(1)}deg);">${t.minute}</span>`,
            }),
            interactive: false,
            keyboard: false,
            zIndexOffset: -400,
        }).addTo(_minutesLayer);
    }
}
function _placerChevrons() {
    const map = _lastMap;
    if (!map?._loaded || !_routeChevrons.length) return;
    const px = _pixelsRoute(map, _lastRoutePoints);
    const rayon = rayonCercles(px, RAYON_CERCLE_PX, RAYON_CERCLE_MIN_PX);
    const cadre = map.getContainer().getBoundingClientRect();
    const boites = [...map.getContainer().querySelectorAll('.route-leg-olive, .free-wp-label, .route-dep-label, .route-arr-label, .route-minute, .diversion-lbl')]
        .map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
    const traits = _graduationsBranches.flatMap((f, i) => graduationsMinutes(px, i, f, rayon, MINUTES_PX).traits);
    const degage = (p) => {
        if (traits.some(([u, v]) => distanceSegment(p, u, v) < CHEVRON_DEMI_PX + 2)) return false;
        const q = map.layerPointToContainerPoint(p);
        const x = q.x + cadre.left, y = q.y + cadre.top;
        return !boites.some((r) => x > r.left - CHEVRON_DEMI_PX && x < r.right + CHEVRON_DEMI_PX
            && y > r.top - CHEVRON_DEMI_PX && y < r.bottom + CHEVRON_DEMI_PX);
    };
    _routeChevrons.forEach((m, i) => {
        const ecarts = branchesRepassees(px, i) ? [CHEVRON_ECART_PX, CHEVRON_ECART_RETOUR_PX] : [CHEVRON_ECART_PX];
        const place = ecarts.flatMap((e) => placesChevron(px, i, rayon, e, CHEVRON_DEMI_PX)).find(degage);
        m.setOpacity(place ? 1 : 0);
        if (place) m.setLatLng(map.layerPointToLatLng(place));
    });
}
function _ajusterTrace() {
    const map = _lastMap;
    if (!map || !_routeLayer || _lastRoutePoints.length < 2) return;
    const px = _pixelsRoute(map, _lastRoutePoints);
    const rayon = rayonCercles(px, RAYON_CERCLE_PX, RAYON_CERCLE_MIN_PX);
    const centres = px.filter((p, i) => px.findIndex((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1) === i);
    const traits = px.slice(1).flatMap((p, i) => segmentHorsCercles(px[i], p, centres, rayon));
    const versCarte = (ligne) => ligne.map(([x, y]) => map.layerPointToLatLng([x, y]));
    _routeLayer.setLatLngs([...traits, ...centres.map((c) => contourCercle(c, rayon))].map(versCarte));
    for (const m of [..._routeMarkers, ..._waypointMarkers]) {
        const nom = m.getTooltip?.();
        const sens = SENS_NOM_POINT[nom?.options.direction];
        if (!sens || !m._nomRoute) continue;
        nom.options.offset = L.point(sens[0] * rayon, sens[1] * rayon);
        nom.update();
    }
    document.dispatchEvent(new CustomEvent('cercles-route', { detail: { rayon } }));
    _dessinerMinutes(map, px, rayon);
    _placerChevrons();
    _drawDiversion(map, _lastRoutePoints);
}
function _clearDiversion(map) {
    _diversionLayers.forEach(l => { try { (map || _lastMap)?.removeLayer(l); } catch { } });
    _diversionLayers = [];
}
function _drawDiversion(map, routePoints) {
    _clearDiversion(map);
    if (!map || !document.body.classList.contains('mode-nav')) return;
    const seg = diversionSegment(routePoints, state.diversionIcao, (code) => {
        const apt = getAirportByICAO(code);
        const memo = memoGet(code);
        const lat = memo?.lat ?? apt?.lat ?? null;
        const lon = memo?.lon ?? apt?.lon ?? null;
        return (lat != null && lon != null) ? { lat, lon } : null;
    });
    if (!seg) return;
    const isFr = state.lang === 'fr';
    const div = state._lastNavPlan?.plan?.fuel?.diversion;
    const info = (div && String(div.icao).toUpperCase() === seg.icao) ? div : null;
    const parts = [`${isFr ? 'Dégagement' : 'Alternate'} ${seg.icao}`];
    if (info?.distNm != null) parts.push(`${Math.round(info.distNm)} NM`);
    if (info?.magHeading != null) parts.push(`${String(info.magHeading).padStart(3, '0')}°`);
    if (info?.timeMin != null) parts.push(`${info.timeMin} min`);
    if (info?.fuelL != null) parts.push(`${info.fuelL} L`);
    const [depuis, vers] = _pixelsRoute(map, [seg.from, seg.to]);
    const rayon = rayonCercles(_pixelsRoute(map, routePoints), RAYON_CERCLE_PX, RAYON_CERCLE_MIN_PX);
    const trait = segmentHorsCercles(depuis, vers, _pixelsRoute(map, routePoints), rayon)
        .map((ligne) => ligne.map(([x, y]) => map.layerPointToLatLng([x, y])));
    const line = L.polyline(trait, {
        color: '#F59E0B', weight: 3, opacity: 0.95, dashArray: '8,7', lineCap: 'round', interactive: false, pane: panneauRoute(map),
    }).addTo(map);
    const mid = [(seg.from[0] + seg.to[0]) / 2, (seg.from[1] + seg.to[1]) / 2];
    const lbl = L.marker(mid, {
        icon: L.divIcon({ className: 'diversion-lbl-pin', iconSize: [0, 0], html: `<span class="diversion-lbl">${escapeHtml(parts.join(' · '))}</span>` }),
        interactive: false, keyboard: false, zIndexOffset: -300,
    }).addTo(map);
    _diversionLayers = [line, lbl];
}
if (typeof document !== 'undefined') {
    document.addEventListener('diversion-changed', () => { if (_lastMap && _routeLayer) _drawDiversion(_lastMap, _lastRoutePoints); });
}
export function waypointLabelHtml(text, delAttrs, title) {
    const attrs = Object.entries(delAttrs || {})
        .map(([k, v]) => `${k}="${escapeHtml(String(v))}"`).join(' ');
    return `<span class="wp-lbl-txt">${escapeHtml(text)}</span>` +
        `<button type="button" class="wp-del-x" ${attrs} title="${escapeHtml(title || '')}" aria-label="${escapeHtml(title || '')}">×</button>`;
}
if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
        const btn = e.target?.closest?.('.wp-del-x[data-icao]');
        if (!btn) return;
        e.stopPropagation();
        document.dispatchEvent(new CustomEvent('remove-waypoint', { detail: { icao: btn.dataset.icao } }));
    });
}

export async function showRouteWeather(map, fromIcao, toIcao, opts = {}) {
    const seqLoop = Array.isArray(state.route) ? state.route : [];
    const boucle = String(fromIcao || '').toUpperCase() === String(toIcao || '').toUpperCase()
        && seqLoop.length >= 3
        && String(seqLoop[0]).toUpperCase() === String(fromIcao).toUpperCase()
        && String(seqLoop[seqLoop.length - 1]).toUpperCase() === String(toIcao).toUpperCase();
    if (!map || !fromIcao || !toIcao || (fromIcao === toIcao && !boucle)) {
        _clearRoute(map);
        return;
    }

    const fromApt = getAirportByICAO(fromIcao);
    const toApt = getAirportByICAO(toIcao);
    const fromMemo = memoGet(fromIcao);
    const toMemo = memoGet(toIcao);

    const fromLat = fromMemo?.lat ?? fromApt?.lat ?? null;
    const fromLon = fromMemo?.lon ?? fromApt?.lon ?? null;
    const toLat = toMemo?.lat ?? toApt?.lat ?? null;
    const toLon = toMemo?.lon ?? toApt?.lon ?? null;

    if (fromLat == null || toLat == null) {
        _clearRoute(map);
        return;
    }

    _clearRoute(map);
    const seq = Array.isArray(state.route) ? state.route : [];
    const route = (seq.length >= 3
        && String(seq[0]).toUpperCase() === fromIcao.toUpperCase()
        && String(seq[seq.length - 1]).toUpperCase() === toIcao.toUpperCase())
        ? seq : [fromIcao, toIcao];
    const routePoints = [];
    for (const icao of route) {
        if (!icao) continue;
        const apt = getAirportByICAO(icao);
        const memo = memoGet(icao);
        const lat = memo?.lat ?? apt?.lat ?? null;
        const lon = memo?.lon ?? apt?.lon ?? null;
        if (lat != null && lon != null) routePoints.push([lat, lon, icao]);
    }
    if (routePoints.length < 2) { _clearRoute(map); return; }
    _installerFiltreCrayon();
    _routeLayer = L.polyline(routePoints.map(p => [p[0], p[1]]), {
        color: ROUTE_CRAYON,
        weight: 4,
        opacity: 1,
        className: 'route-crayon',
        pane: panneauRoute(map),
        smoothFactor: 0,
        interactive: false,
    }).addTo(map);
    _graduationLayer = L.polyline([], {
        color: ROUTE_CRAYON,
        weight: 2.6,
        opacity: 1,
        className: 'route-crayon route-graduations',
        pane: panneauRoute(map),
        smoothFactor: 0,
        interactive: false,
    }).addTo(map);
    _minutesLayer = L.layerGroup().addTo(map);
    _graduationsBranches = [];
    window.__routePts = routePoints.map(p => [p[0], p[1]]);
    document.dispatchEvent(new CustomEvent('route-drawn'));
    const _toRad = Math.PI / 180;
    const distNm = (lat1, lon1, lat2, lon2) => Math.hypot(
        (lat2 - lat1) * 60,
        (lon2 - lon1) * 60 * Math.cos((lat1 + lat2) / 2 * _toRad),
    );
    _routeChevrons = [];
    const poserChevron = (lat, lon, deg) => {
        _routeChevrons.push(L.marker([lat, lon], {
            icon: L.divIcon({
                className: 'route-chev-pin',
                iconSize: [0, 0],
                html: `<svg class="route-chev" style="transform: rotate(${deg.toFixed(1)}deg);" width="14" height="14" viewBox="0 0 14 14">`
                    + `<g fill="none" stroke-linecap="round" stroke-linejoin="round" filter="url(#${FILTRE_CRAYON_ID})">`
                    + `<path d="M4 2.5 L10 7 L4 11.5" stroke="${ROUTE_CRAYON}" stroke-width="2.6"/>`
                    + `</g></svg>`,
            }),
            interactive: false,
            keyboard: false,
            zIndexOffset: -400,
        }).addTo(map));
    };
    for (let i = 0; i + 1 < routePoints.length; i++) {
        const a = routePoints[i], b = routePoints[i + 1];
        const lenNm = distNm(a[0], a[1], b[0], b[1]);
        const pa = map.latLngToLayerPoint([a[0], a[1]]);
        const pb = map.latLngToLayerPoint([b[0], b[1]]);
        const deg = Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180 / Math.PI;
        const graduations = graduationsTemps(lenNm, vitesseSolBranche(state._lastNavPlan?.plan, i, a[2], b[2]));
        _graduationsBranches.push(graduations.map((d) => d / lenNm));
        poserChevron(a[0], a[1], deg);
    }
    const isBoucle = fromIcao.toUpperCase() === toIcao.toUpperCase();
    // Vecteur est/nord, en NM, d'un point de la route vers un autre.
    const vecteur = (a, b) => [(b[1] - a[1]) * 60 * Math.cos((a[0] + b[0]) / 2 * _toRad), (b[0] - a[0]) * 60];
    const dernier = routePoints.length - 1;
    const nomDepart = directionNomTerrain(...vecteur(routePoints[0], routePoints[1]));
    const nomArrivee = isBoucle
        ? directionOpposee(nomDepart)
        : directionNomTerrain(...vecteur(routePoints[dernier], routePoints[dernier - 1]));
    _addRouteEndpoint(map, fromLat, fromLon, fromIcao, true, nomDepart);
    _addRouteEndpoint(map, toLat, toLon, toIcao, false, nomArrivee);
    const isFr = state.lang === 'fr';
    _waypointMarkers = routePoints.slice(1, -1).map((p, rangPoint) => {
        const isFreeWp = !!getAirportByICAO(p[2])?.freeWp;
        const apt = getAirportByICAO(p[2]);
        const name = apt?.name && apt.name !== p[2] ? apt.name : null;
        const marker = L.circleMarker([p[0], p[1]], {
            radius: 12, stroke: false, fillOpacity: 0,
        }).addTo(map).bindPopup(etiquetteHtml({
            couleur: '#FBBF24', type: isFr ? 'Point tournant' : 'Waypoint',
            nom: escapeHtml(name || p[2]), sousNom: name && name !== p[2] ? escapeHtml(p[2]) : '',
            boutons: [isFreeWp ? boutonEtiquette(isFr ? 'Renommer' : 'Rename', { classe: 'mp-renamewp-btn', principal: true, attrs: `data-icao="${escapeHtml(p[2])}"` }) : ''],
        }), { maxWidth: 250, keepInView: true, className: CLASSE_POPUP });
        if (!isFreeWp) {
            const direction = directionNomPoint(vecteur(p, routePoints[rangPoint]), vecteur(p, routePoints[rangPoint + 2]));
            marker.bindTooltip(
                waypointLabelHtml(p[2], { 'data-icao': p[2] }, isFr ? 'Retirer du plan' : 'Remove from plan'),
                {
                    permanent: true,
                    direction,
                    className: 'free-wp-label',
                    interactive: true,
                });
            marker._nomRoute = true;
        }
        return marker;
    });
    _mountWaypointPopupActions(map);
    _lastMap = map;
    _lastRoutePoints = routePoints;
    if (!map._cerclesRouteLies) {
        map._cerclesRouteLies = true;
        map.on('zoomend', _ajusterTrace);
    }
    _ajusterTrace();
    _drawLegLabels(map, routePoints);
    const fitKey = routePoints.map(p => p[2]).join('>');
    if (fitKey !== _lastFitKey) {
        _lastFitKey = fitKey;
        map.fitBounds(L.latLngBounds(routePoints.map(p => [p[0], p[1]])), { padding: [40, 40], maxZoom: 10 });
    }

    if (!opts.skipMetars) {
        await _loadCorridorMetars(map, routePoints, opts);
    }
}
export function resetRouteFit() {
    _lastFitKey = null;
}
if (typeof document !== 'undefined') {
    document.addEventListener('clear-route', () => {
        if (_lastMap) _clearRoute(_lastMap);
        _lastRoutePoints = [];
        resetRouteFit();
    });
}
const CORRIDOR_NM = 48;
export function _distToRouteNm(lat, lon, routePoints) {
    const p = { lat, lon };
    let best = Infinity;
    for (let i = 1; i < routePoints.length; i++) {
        const a = { lat: routePoints[i - 1][0], lon: routePoints[i - 1][1] };
        const b = { lat: routePoints[i][0], lon: routePoints[i][1] };
        const d = _distToSegmentNm(p, a, b).nm;
        if (d < best) best = d;
    }
    return best;
}

async function _loadCorridorMetars(map, routePoints, opts = {}) {
    try {
        if (!Array.isArray(routePoints) || routePoints.length < 2) return;
        const skip = opts.skipIcao || (() => false);
        const routeCodes = new Set(routePoints.map(p => String(p[2]).toUpperCase()));

        let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
        for (const p of routePoints) {
            minLat = Math.min(minLat, p[0]); maxLat = Math.max(maxLat, p[0]);
            minLon = Math.min(minLon, p[1]); maxLon = Math.max(maxLon, p[1]);
        }
        const midLat = (minLat + maxLat) / 2;
        const latMarginDeg = CORRIDOR_NM / 60 + 0.05;
        const lonMarginDeg = CORRIDOR_NM / (60 * Math.max(0.2, Math.cos(midLat * Math.PI / 180))) + 0.05;
        minLat -= latMarginDeg; maxLat += latMarginDeg;
        minLon -= lonMarginDeg; maxLon += lonMarginDeg;

        const stationsUrl = `https://aviationweather.gov/api/data/stationinfo?bbox=${bboxAwc(minLat, minLon, maxLat, maxLon)}&format=json`;
        const stations = await fetchAvecRelais(stationsUrl, 'json', 3600);
        if (!Array.isArray(stations)) return;
        const candidates = [];
        for (const s of stations) {
            if (!s.icaoId || !/^[A-Z][A-Z0-9]{3}$/.test(s.icaoId)) continue;
            const code = s.icaoId.toUpperCase();
            if (routeCodes.has(code) || skip(code)) continue;
            const distNm = _distToRouteNm(s.lat, s.lon, routePoints);
            if (distNm < CORRIDOR_NM) candidates.push({ s, distNm });
        }
        const corridorStations = candidates
            .sort((x, y) => x.distNm - y.distNm)
            .slice(0, 10)
            .map(x => x.s);

        if (corridorStations.length === 0) return;

        const metarUrl = `https://aviationweather.gov/api/data/metar?ids=${corridorStations.map(s => s.icaoId).join(',')}&format=json`;
        const metars = await fetchAvecRelais(metarUrl, 'json');
        if (!Array.isArray(metars)) return;

        const metarByCode = {};
        metars.forEach(m => {
            const code = (m.icaoId || m.stationId || '').toUpperCase();
            if (code) metarByCode[code] = m.rawOb || m.rawMetar || m.rawText || '';
        });

        const catColors = CAT_COLORS;
        const cruiseAltFt = state._lastNavPlan?.plan?.cruiseAltFt ?? null;
        corridorStations.forEach(s => {
            const raw = metarByCode[s.icaoId.toUpperCase()];
            if (!raw) return;
            const cat = _categoryFromMetar(raw, cruiseAltFt);
            const color = catColors[cat] || '#94A3B8';

            const marker = L.circleMarker([s.lat, s.lon], {
                radius: 6,
                fillColor: color,
                color: '#fff',
                weight: 1,
                opacity: 1,
                fillOpacity: 0.85,
            }).addTo(map);
            marker._legende = cleTerrain({ cat });

            marker.bindTooltip(`<strong>${escapeHtml(s.icaoId)}</strong> — <span style="color:${color};font-weight:700;">${cat === 'NONE' ? (state.lang === 'fr' ? 'METAR incomplet' : 'Incomplete METAR') : cat}</span>`, { direction: 'top' });
            _routeMarkers.push(marker);
        });
    } catch (e) {
        console.warn('Corridor METAR load failed:', e);
    }
}
function _mountWaypointPopupActions(map) {
    if (_wpActionsBound || !map) return;
    _wpActionsBound = true;
    map.on('popupopen', (e) => {
        const el = e.popup?.getElement();
        const rnBtn = el?.querySelector('.mp-renamewp-btn');
        if (rnBtn) {
            rnBtn.addEventListener('click', () => {
                const icao = rnBtn.dataset.icao;
                if (!icao) return;
                map.closePopup();
                document.dispatchEvent(new CustomEvent('edit-free-waypoint', { detail: { icao } }));
            });
        }
    });
}

function _addRouteEndpoint(map, lat, lon, icao, isStart, direction = 'right') {
    const marker = L.circleMarker([lat, lon], {
        radius: 0, stroke: false, fillOpacity: 0, interactive: false,
    }).addTo(map);
    marker.bindTooltip(escapeHtml(icao), {
        permanent: true,
        direction,
        className: isStart ? 'route-dep-label' : 'route-arr-label',
    });
    marker._nomRoute = true;
    _routeMarkers.push(marker);
}

function _fmtMin(min) {
    if (min == null || min < 0) return null;
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`;
}
export function _tooltipDirForTrack(tc) {
    const horizontal = (tc >= 45 && tc < 135) || (tc >= 225 && tc < 315);
    return horizontal ? 'top' : 'right';
}

export function _legOliveText(leg, fallbackLeg, prefs, altFt) {
    const parts = [];
    if (prefs.cap) {
        const mag = leg?.magHeading ?? fallbackLeg?.magHeading;
        if (mag != null) parts.push(`${String(Math.round(mag)).padStart(3, '0')}°`);
    }
    if (prefs.dist) {
        const nm = leg?.distanceNm ?? fallbackLeg?.distanceNm;
        if (nm != null) parts.push(`${Math.round(nm)} NM`);
    }
    if (prefs.time) {
        const t = _fmtMin(leg?.legTimeMin ?? fallbackLeg?.legTimeMin ?? null);
        if (t) parts.push(t);
    }
    if (altFt != null) parts.push(`${Math.round(altFt)} ft`);
    return parts.join(' - ');
}

export function blocEtapeLignes(leg, altFt) {
    const cap = leg?.magHeading != null ? `${String(Math.round(leg.magHeading)).padStart(3, '0')}°` : null;
    const dist = leg?.distanceNm != null ? `${Math.round(leg.distanceNm)}NM` : null;
    const min = leg?.legTimeMin;
    const temps = min == null || min < 0 ? null : min >= 60 ? _fmtMin(min) : `${Math.round(min)}'`;
    const alt = altFt != null ? `${Math.round(altFt)}ft` : null;
    return { cap, dist, temps, alt };
}

function _htmlEtiquetteEtape(item, format) {
    const altSpan = (txt) => `<span class="rll-alt" data-leg="${item.rang}">${txt}</span>`;
    if (format === 'ligne') {
        return _legOliveText(item.leg, null, { cap: true, dist: true, time: true }, item.altFt)
            .replace(/(\d+ ft)$/, altSpan('$1'));
    }
    const { cap, dist, temps, alt } = blocEtapeLignes(item.leg, item.altFt);
    if (format === 'cap') return cap || dist || temps || altSpan(alt);
    const l1 = [cap, dist].filter(Boolean).join(' ');
    const l2 = [temps, alt ? altSpan(alt) : null].filter(Boolean).join(' ');
    return [l1, l2].filter(Boolean).map(l => `<span class="rll-l">${l}</span>`).join('');
}

function _placerEtiquetteEtape(map, item) {
    const tip = item.marker.getTooltip?.();
    const el = tip?.getElement?.();
    if (!el) return;
    const cadre = map.getContainer();
    const cr0 = cadre.getBoundingClientRect();
    // Seuls le cadre et les boutons masquent une branche : les repères posés dessus ne comptent pas.
    const masques = [...cadre.querySelectorAll(BOUTONS_SEULS)].map(o => {
        const r = o.getBoundingClientRect();
        return { x: r.left - cr0.left, y: r.top - cr0.top, l: r.width, h: r.height };
    }).filter(o => o.l > 0 && o.h > 0);
    const part = partVisibleSegment(map.latLngToContainerPoint(item.a), map.latLngToContainerPoint(item.b),
        { l: cr0.width, h: cr0.height }, masques);
    const visible = part > PART_VISIBLE_MIN;
    el.classList.toggle('rll-masquee', !visible);
    if (!visible) {
        item.place = null;
        if (el.querySelector('.rll-alt-editor')) _closeAltEditors();
        return;
    }
    const a = map.latLngToLayerPoint(item.a), b = map.latLngToLayerPoint(item.b);
    const dx = b.x - a.x, dy = b.y - a.y;
    const brut = formatEtiquetteEtape(dx, dy);
    const format = brut === 'cap' && item.ouvert ? 'bloc' : brut;
    if (format !== item.format) {
        _closeAltEditors();
        item.format = format;
        tip.setContent(_htmlEtiquetteEtape(item, format));
        el.classList.remove('rll-fmt-ligne', 'rll-fmt-bloc', 'rll-fmt-cap');
        el.classList.add(`rll-fmt-${format}`);
    }
    el.classList.toggle('rll-ouvert', brut === 'cap' && item.ouvert);
    const place = placementEtiquetteEtape(dx, dy, rangEtiquetteDroite(dx, dy), el.offsetWidth, el.offsetHeight);
    tip.options.direction = place.direction;
    tip.options.offset = place.offset;
    tip.update();
    item.place = place;
}

// Écarte une étiquette de ce qu'elle recouvre : boutons, noms de terrains et étiquettes d'étape déjà posées.
function _ecarterEtiquetteEtape(map, item, autres) {
    const tip = item.marker.getTooltip?.();
    const el = tip?.getElement?.();
    if (!el || !item.place) return;
    const cadre = map.getContainer();
    const cr = cadre.getBoundingClientRect();
    const versRect = (e) => {
        const b = e.getBoundingClientRect();
        return { x: b.left - cr.left, y: b.top - cr.top, l: b.width, h: b.height };
    };
    const ancre = map.latLngToContainerPoint([(item.a[0] + item.b[0]) / 2, (item.a[1] + item.b[1]) / 2]);
    if (ancre.x < 0 || ancre.y < 0 || ancre.x > cr.width || ancre.y > cr.height) return;
    const obstacles = [
        ...cadre.querySelectorAll(BOUTONS_CARTE),
        ...autres.map(o => o.marker.getTooltip?.()?.getElement?.()).filter(Boolean),
    ].map(versRect).filter(o => o.l > 0 && o.h > 0
        && Math.abs(o.x + o.l / 2 - ancre.x) < 200 && Math.abs(o.y + o.h / 2 - ancre.y) < 200);
    const { direction, offset } = item.place;
    const sens = direction === 'top' ? -1 : direction === 'bottom' ? 1 : 0;
    const { dx, dy } = decalageEtiquette(versRect(el), { l: cr.width, h: cr.height }, obstacles, sens);
    if (dx || dy) {
        tip.options.offset = [offset[0] + dx, offset[1] + dy];
        tip.update();
    }
}

function _majEtiquetteEtape(map, item) {
    _placerEtiquetteEtape(map, item);
    _ecarterEtiquetteEtape(map, item, _legLabelItems.filter(o => o !== item));
}

// Sur téléphone, au zoom large, les noms de terrains laissent la place aux étiquettes d'étape.
function _majNomsTerrains(map) {
    const caches = map.getZoom() <= ZOOM_NOMS_TERRAINS_MAX && window.matchMedia?.('(max-width: 600px)').matches;
    map.getContainer().classList.toggle('noms-terrains-caches', !!caches);
}

function _majEtiquettesEtapes() {
    const map = _lastLabelMap;
    if (!map?._loaded) return;
    _majNomsTerrains(map);
    _legLabelItems.forEach(item => _placerEtiquetteEtape(map, item));
    _legLabelItems.forEach((item, i) => _ecarterEtiquetteEtape(map, item, _legLabelItems.slice(0, i)));
    _placerChevrons();
}

function _drawLegLabels(map, routePoints) {
    _legLabelMarkers.forEach(m => map.removeLayer(m));
    _legLabelMarkers = [];
    _legLabelItems = [];
    _lastLabelMap = map;
    if (!map._rllLie) {
        map._rllLie = true;
        map.on('moveend resize', _majEtiquettesEtapes);
    }

    const prefs = { cap: true, dist: true, time: true };
    const route = routePoints.map(p => p[2]);
    const altStore = legAltitudesFor(route);
    const plan = state._lastNavPlan?.plan;
    const legs = plan?.legs;
    for (let i = 0; i < routePoints.length - 1; i++) {
        const [aLat, aLon] = routePoints[i];
        const [bLat, bLon] = routePoints[i + 1];
        const leg = Array.isArray(legs) ? legs[i] : null;
        const fallback = i === 0
            ? { magHeading: plan?.magHeading, distanceNm: plan?.distanceNm, legTimeMin: plan?.legTimeMin }
            : null;
        if (!leg && !fallback) continue;
        const tc = trueCourseDeg(aLat, aLon, bLat, bLon);
        // Déclinaison inconnue : pas de cap affiché, plutôt qu'un cap vrai présenté comme magnétique (audit du 06/12/2026).
        const decl = getDeclinationForIcao(routePoints[i][2], { lat: aLat, lon: aLon });
        const magFallback = fallback?.magHeading != null
            ? fallback.magHeading
            : Number.isFinite(decl) ? Math.round(((tc - decl) % 360 + 360) % 360) : null;
        const legForText = {
            magHeading: leg?.magHeading != null ? leg.magHeading : magFallback,
            distanceNm: leg?.distanceNm ?? greatCircleDistanceNm(aLat, aLon, bLat, bLon),
            legTimeMin: leg?.legTimeMin ?? fallback?.legTimeMin ?? null,
        };
        const altFt = leg?.cruiseAltFt
            ?? (altStore?.alts[i] ?? plan?.cruiseAltFt ?? state._lastNavPlan?.alt ?? null);

        const text = _legOliveText(legForText, null, prefs, altFt);
        if (!text) continue;
        const item = { a: [aLat, aLon], b: [bLat, bLon], rang: i, leg: legForText, altFt, ouvert: false, format: null, marker: null };
        const html = _htmlEtiquetteEtape(item, 'bloc');

        const marker = L.marker([(aLat + bLat) / 2, (aLon + bLon) / 2], {
            interactive: false,
            icon: L.divIcon({ className: 'rll-anchor', iconSize: [0, 0] }),
        });
        marker.bindTooltip(html, {
            permanent: true,
            interactive: true,
            direction: 'top',
            className: 'route-leg-olive',
            opacity: 1,
        });
        marker.addTo(map);
        item.marker = marker;
        const tipEl = marker.getTooltip()?.getElement?.();
        if (tipEl) {
            tipEl.addEventListener('click', (e) => {
                if (e.target.closest?.('.rll-alt-editor')) return;
                const t = e.target.closest?.('.rll-alt');
                if (t) {
                    e.stopPropagation();
                    _openAltEditor(tipEl, route, Number(t.dataset.leg), altFt, altStore?.alts[i] == null);
                    return;
                }
                if (item.format === 'cap' || item.ouvert) {
                    e.stopPropagation();
                    item.ouvert = !item.ouvert;
                    if (map._loaded) _majEtiquetteEtape(map, item);
                }
            });
        }
        _legLabelMarkers.push(marker);
        _legLabelItems.push(item);
    }
    _majEtiquettesEtapes();
}

function _closeAltEditors() {
    document.querySelectorAll('.rll-alt-editor').forEach(el => el.remove());
    document.querySelectorAll('.rll-edition').forEach(el => el.classList.remove('rll-edition'));
}

function _openAltEditor(tipEl, route, legIdx, currentFt, isDefault) {
    _closeAltEditors();
    const isFr = state.lang === 'fr';
    const fromName = route[legIdx] || '';
    const toName = route[legIdx + 1] || '';
    const presets = [1000, 1500, 2000, 2500, 3500, 5000];
    const ed = document.createElement('div');
    ed.className = 'rll-alt-editor';
    ed.innerHTML = `
        <div class="rll-ed-title">${escapeHtml(isFr ? 'Altitude' : 'Altitude')} — ${escapeHtml(fromName)} → ${escapeHtml(toName)}</div>
        <div class="rll-ed-input">
            <input type="number" min="500" max="19500" step="100" value="${Number.isFinite(currentFt) ? Math.round(currentFt) : ''}" inputmode="numeric">
            <span>Ft MSL</span>
        </div>
        <div class="rll-ed-presets">
            ${presets.map(v => `<button type="button" data-v="${v}">${v}</button>`).join('')}
        </div>
        <div class="rll-ed-actions">
            <button type="button" class="rll-ed-clear">${isFr ? 'Effacer' : 'Clear'}</button>
            <button type="button" class="rll-ed-ok">${isFr ? 'Valider' : 'Set'}</button>
        </div>
    `;
    const input = ed.querySelector('input');
    ed.addEventListener('click', (e) => {
        const b = e.target.closest?.('button');
        if (!b) return;
        e.stopPropagation();
        if (b.dataset.v) { input.value = b.dataset.v; input.focus(); return; }
        if (b.classList.contains('rll-ed-ok')) {
            const v = Math.round(parseFloat(input.value));
            if (Number.isFinite(v) && v >= 500 && v <= 19500) {
                setLegAltitude(route, legIdx, v);
                _commitAltEditor(route);
            }
            return;
        }
        if (b.classList.contains('rll-ed-clear')) {
            setLegAltitude(route, legIdx, null);
            _commitAltEditor(route);
        }
    });
    ed.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); ed.querySelector('.rll-ed-ok')?.click(); }
        if (e.key === 'Escape') { e.preventDefault(); _closeAltEditors(); }
    });
    tipEl.appendChild(ed);
    const mapEl = tipEl.closest('.leaflet-container');
    if (mapEl) {
        tipEl.classList.add('rll-edition');
        const mb = mapEl.getBoundingClientRect();
        // Les boutons de la carte passent devant les étiquettes : l'éditeur se place à côté d'eux, plus étroit au besoin.
        const dispo = mb.width - 2 * EDITEUR_MARGE_BOUTONS_PX;
        if (ed.offsetWidth > dispo) {
            ed.classList.add('etroit');
            ed.style.width = `${Math.max(EDITEUR_LARGEUR_MIN_PX, dispo)}px`;
        }
        if (ed.getBoundingClientRect().top < mb.top + 4) ed.classList.add('below');
        const versRect = (b) => ({ x: b.left - mb.left, y: b.top - mb.top, l: b.width, h: b.height });
        const boutons = [...mapEl.querySelectorAll(BOUTONS_SEULS)]
            .map(o => versRect(o.getBoundingClientRect())).filter(o => o.l > 0 && o.h > 0);
        const { dx, dy } = decalageEtiquette(versRect(ed.getBoundingClientRect()), { l: mb.width, h: mb.height }, boutons);
        if (dx || dy) ed.style.transform = `translate(calc(-50% + ${Math.round(dx)}px), ${Math.round(dy)}px)`;
        if (dy) ed.classList.add('sans-fleche');
    }
    setTimeout(() => input?.focus?.(), 30);
    setTimeout(() => {
        document.addEventListener('click', function onDoc(e) {
            if (ed.isConnected && !ed.contains(e.target)) _closeAltEditors();
            document.removeEventListener('click', onDoc);
        });
    }, 0);
}

function _commitAltEditor(route) {
    _closeAltEditors();
    window.dispatchEvent(new CustomEvent('leg-alt-changed', {
        detail: { from: route[0], to: route[route.length - 1] },
    }));
}

// Plan vidé (destination effacée, ou boucle ramenée au seul terrain de départ) : l'ancien tracé s'efface.
export function effacerRoute(map) {
    if (map) _clearRoute(map);
}

function _clearRoute(map) {
    _closeAltEditors();
    _clearDiversion(map);
    if (_routeLayer && map) {
        map.removeLayer(_routeLayer);
        _routeLayer = null;
    }
    if (_graduationLayer && map) {
        map.removeLayer(_graduationLayer);
        _graduationLayer = null;
    }
    if (_minutesLayer && map) {
        map.removeLayer(_minutesLayer);
        _minutesLayer = null;
    }
    _graduationsBranches = [];
    window.__routePts = null;
    if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('route-drawn'));
    _routeChevrons.forEach(m => map.removeLayer(m));
    _routeChevrons = [];
    _legLabelItems = [];
    _routeMarkers.forEach(m => map.removeLayer(m));
    _routeMarkers = [];
    _waypointMarkers.forEach(m => map.removeLayer(m));
    _waypointMarkers = [];
    _legLabelMarkers.forEach(m => map.removeLayer(m));
    _legLabelMarkers = [];
}

export function _categoryFromMetar(raw, altFt = null, nowMs = Date.now()) {
    // Couloir de route : minima SERA.5005 en pire cas « contrôlé », la classe réelle par tronçon n'étant
    // pas modélisée ici. À partir du FL100, la visibilité requise passe à 8 km.
    // Visibilité ou plafond absents : « NONE », jamais VMC.
    // METAR de 2 h ou plus (station muette) : gris, pas la couleur d'une observation passée (audit du 06/12/2026).
    const age = metarAgeMin(metarObsTimeMs(raw, nowMs), nowMs);
    if (age == null || age >= AGE_THRESHOLDS.metar.agingMin) return 'NONE';
    return metarCategorie(raw, altFt != null ? { altFt } : null).cat;
}
