import { state, I18N, fetchAvecRelais, memoGet, escapeHtml } from './core.js';
import { metarVisiCeilingHund } from './vfr-minima.js';
import { getAirportByICAO } from './ui-module.js';
import { parseVisiToMeters, CAT_COLORS, getFlightCategory } from './core.js';
import { greatCircleDistanceNm, trueCourseDeg } from './flight-planner.js';
import { getDeclinationForIcao } from './magvar.js';
import { _distToSegmentNm } from './alternates.js';

let _routeLayer = null;
let _routeMarkers = [];
let _waypointMarkers = [];
let _routeChevrons = [];        // chevrons de sens de vol (retour pilote 08/10)
let _lastFitKey = null;
let _wpActionsBound = false;   // handlers popupopen des waypoints de route

// Étiquettes de tronçons (Cap / Distance / Temps) + case à cocher bas-gauche.
const ROUTE_LABELS_LS = 'mt-route-labels';
let _legLabelMarkers = [];
let _routeLabelsCtl = null;
let _lastMap = null;
let _lastRoutePoints = [];

// Étiquette d'un point de passage : texte + bouton « × » de suppression
// intégré (retour pilote 17/09 : suppression directement depuis la carte).
// data-icao = waypoint de route (→ event remove-waypoint) ;
// data-code = repère libre (→ _deleteFreeWaypoint, regional-map).
export function waypointLabelHtml(text, delAttrs, title) {
    const attrs = Object.entries(delAttrs || {})
        .map(([k, v]) => `${k}="${escapeHtml(String(v))}"`).join(' ');
    return `<span class="wp-lbl-txt">${escapeHtml(text)}</span>` +
        `<button type="button" class="wp-del-x" ${attrs} title="${escapeHtml(title || '')}" aria-label="${escapeHtml(title || '')}">×</button>`;
}

// Clic sur le « × » d'une étiquette de waypoint DE ROUTE : même chaîne que
// l'ancien bouton « Retirer du plan » du popup (app.js filtre le champ
// Waypoints puis relance le calcul → redraw carte). Délégation au niveau
// document : les tooltips sont recréés à chaque redraw.
if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
        const btn = e.target?.closest?.('.wp-del-x[data-icao]');
        if (!btn) return;
        e.stopPropagation();
        document.dispatchEvent(new CustomEvent('remove-waypoint', { detail: { icao: btn.dataset.icao } }));
    });
}

export async function showRouteWeather(map, fromIcao, toIcao, opts = {}) {
    // ALLER-RETOUR (retour pilote 25/09) : départ = arrivée autorisé dès
    // qu'une vraie boucle existe dans state.route (≥ 3 étapes, extrémités
    // = départ/arrivée) — un nu A→A n'a rien à tracer.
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

    // Construit la liste des points : A→B simple, ou multi-waypoints si
    // state.route est définie ET cohérente avec le départ/destination passés
    // (une séquence périmée garderait l'ancien départ relié au plan).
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

    // Polyline principale (A→B ou multi-points) — magenta plein (pilote
    // 07/10, validé sur les 5 fonds) : l'ancien bleu #38BDF8 se noyait
    // sur les fonds clairs (IGN Plan, OSM, OpenTopoMap) ET se confondait
    // avec les CTR/TMA #3B82F6 ; le magenta n'est porté par aucune couche
    // (zones R/P/D rouges, ATZ/D ambre, waypoints ambre). Le profil
    // d'élévation reste bleu #38BDF8 (fond sombre, pas de confusion).
    _routeLayer = L.polyline(routePoints.map(p => [p[0], p[1]]), {
        color: '#E6007E',
        weight: 4.5,
        opacity: 1,
    }).addTo(map);
    // La polyligne de route exposée aux autres couches (étiquettes SIV :
    // AUCUNE étiquette ne doit se superposer à la ligne du plan de vol —
    // retour pilote 09/10). Nettoyé dans _clearRoute. 'route-drawn' :
    // les couches à répulsion (désignateurs de piste) se recalculent.
    window.__routePts = routePoints.map(p => [p[0], p[1]]);
    document.dispatchEvent(new CustomEvent('route-drawn'));

    // Chevrons de SENS DE VOL (retour pilote 08/10) : un chevron tous les
    // 10 NM le long de chaque tronçon, orienté selon la direction ÉCRAN du
    // tronçon (Web Mercator conforme : l'angle entre deux points fixes est
    // stable au zoom). JAMAIS posé à moins de 2,5 NM d'un point de repère
    // du plan (départ, waypoints, arrivée — « il ne doit jamais être
    // au-dessus d'un point de repère du plan de vol »). Tronçons plus
    // courts que l'espacement : aucun chevron (le sens reste lisible aux
    // étiquettes de tronçons).
    const _toRad = Math.PI / 180;
    const CHEV_SPACING_NM = 10, CHEV_EXCL_NM = 2.5;
    const distNm = (lat1, lon1, lat2, lon2) => Math.hypot(
        (lat2 - lat1) * 60,
        (lon2 - lon1) * 60 * Math.cos((lat1 + lat2) / 2 * _toRad),
    );
    _routeChevrons = [];
    for (let i = 0; i + 1 < routePoints.length; i++) {
        const a = routePoints[i], b = routePoints[i + 1];
        const lenNm = distNm(a[0], a[1], b[0], b[1]);
        if (lenNm < CHEV_SPACING_NM + CHEV_EXCL_NM) continue;
        const pa = map.latLngToLayerPoint([a[0], a[1]]);
        const pb = map.latLngToLayerPoint([b[0], b[1]]);
        const deg = Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180 / Math.PI;
        for (let d = CHEV_SPACING_NM; d <= lenNm - CHEV_EXCL_NM; d += CHEV_SPACING_NM) {
            const f = d / lenNm;
            const clat = a[0] + (b[0] - a[0]) * f;
            const clon = a[1] + (b[1] - a[1]) * f;
            if (routePoints.some(w => distNm(clat, clon, w[0], w[1]) < CHEV_EXCL_NM)) continue;
            _routeChevrons.push(L.marker([clat, clon], {
                icon: L.divIcon({
                    className: 'route-chev-pin',
                    iconSize: [0, 0],
                    html: `<svg class="route-chev" style="transform: rotate(${deg.toFixed(1)}deg);" width="14" height="10" viewBox="0 0 14 10"><path d="M3 1.2 L11 5 L3 8.8" fill="none" stroke="#E6007E" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
                }),
                interactive: false,
                keyboard: false,
                zIndexOffset: -400,
            }).addTo(map));
        }
    }

    // Aller-retour (départ = arrivée, retour pilote 25/09) : l'arrivée se
    // dessine en ANNEAU autour du départ, étiquette à gauche — les deux
    // extrémités restent lisibles au même point.
    const isBoucle = fromIcao.toUpperCase() === toIcao.toUpperCase();
    _addRouteEndpoint(map, fromLat, fromLon, fromIcao, true);
    _addRouteEndpoint(map, toLat, toLon, toIcao, false, isBoucle);
    // Marqueurs intermédiaires pour les waypoints (cercles ambre) — ajoutés directement
    // à la map (pas à la polyline, qui n'accepte pas addTo).
    // Étiquette permanente du CODE OACI + « × » de suppression pour les
    // aérodromes ; les repères libres portent déjà leur nom (et leur
    // « × ») via leur marqueur dédié (pas de doublon d'étiquette). La
    // suppression vit dans l'étiquette : le popup ne garde que Renommer.
    const isFr = state.lang === 'fr';
    _waypointMarkers = routePoints.slice(1, -1).map(p => {
        const isFreeWp = !!getAirportByICAO(p[2])?.freeWp;
        const apt = getAirportByICAO(p[2]);
        const name = apt?.name && apt.name !== p[2] ? apt.name : null;
        const marker = L.circleMarker([p[0], p[1]], {
            radius: 5, color: '#FBBF24', weight: 2, fillColor: '#FBBF24', fillOpacity: 0.4,
        }).addTo(map).bindPopup(`
            <div class="mp-inner">
                <div class="mp-title"><strong>${escapeHtml(name || p[2])}</strong>${name && name !== p[2] ? ` · <span style="font-family:'DM Mono',monospace;font-size:10px;color:var(--text-muted,#94A3B8);">${escapeHtml(p[2])}</span>` : ''}</div>
                ${isFreeWp ? `<div class="mp-btns">
                    <button class="mp-renamewp-btn" data-icao="${escapeHtml(p[2])}">${isFr ? 'Renommer' : 'Rename'}</button>
                </div>` : ''}
            </div>
        `, { maxWidth: 250, keepInView: true });
        if (!isFreeWp) {
            marker.bindTooltip(
                waypointLabelHtml(p[2], { 'data-icao': p[2] }, isFr ? 'Retirer du plan' : 'Remove from plan'),
                { permanent: true, direction: 'right', className: 'free-wp-label', interactive: true });
        }
        return marker;
    });
    _mountWaypointPopupActions(map);

    // Étiquettes Cap / Distance / Temps par tronçon (selon les cases cochées).
    _lastMap = map;
    _lastRoutePoints = routePoints;
    _mountRouteLabelsControl(map);
    _drawLegLabels(map, routePoints);

    // Cadrage automatique sur la route (départ + arrivée visibles) — uniquement
    // quand la route CHANGE, pas aux rafraîchissements météo, pour ne pas
    // reprendre la main sur un utilisateur qui a déplacé la carte.
    const fitKey = routePoints.map(p => p[2]).join('>');
    if (fitKey !== _lastFitKey) {
        _lastFitKey = fitKey;
        map.fitBounds(_routeLayer.getBounds(), { padding: [40, 40], maxZoom: 10 });
    }

    if (!opts.skipMetars) {
        await _loadCorridorMetars(map, routePoints, opts);
    }
}

// Force le prochain affichage de route à recadrer la carte (appelé par
// regional-map à chaque (ré)initialisation, et quand la route est effacée).
export function resetRouteFit() {
    _lastFitKey = null;
}

// Effacement de la route (retour au vol local) : supprime polyline, marqueurs
// et étiquettes de la carte (pas seulement le recadrage), puis reset du fit
// pour que le prochain tracé recadre. (Garde-fou DOM : le module est aussi
// importé par les tests Node.)
if (typeof document !== 'undefined') {
    document.addEventListener('clear-route', () => {
        if (_lastMap) _clearRoute(_lastMap);
        _lastRoutePoints = [];
        resetRouteFit();
    });
}

// Pastilles météo du COULOIR : suivent TOUS les tronçons du plan (étapes
// comprises — et l'aller-retour, dont la « ligne directe » départ→arrivée
// serait de longueur nulle). routePoints = [lat, lon, icao] de chaque étape.
// Largeur du couloir en NM : 48 = 0.8° de latitude, la largeur historique du
// filtre (exprimée en degrés) — désormais isotrope en NM, voir _distToRouteNm.
const CORRIDOR_NM = 48;

// Distance d'une station à la POLYLIGNE de la route (NM) : minimum de
// l'écart de route (cross-track) sphérique sur tous les tronçons.
// Fiche n°17 (audit 27/09) : l'ancienne version mesurait en degrés bruts sur
// un plan cartésien — sans le facteur 1/cos(lat) sur la composante
// est-ouest, le couloir était une ellipse (~48 NM N-S pour ~32 NM E-O en
// France) qui pouvait masquer un METAR latéral. Exporté pour les tests.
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
        // Anti-doublon : pas de seconde pastille sur un aérodrome déjà affiché
        // comme voisin, ni sur les terrains de la route (départ/arrivée verts
        // et rouges, étapes ambre) — sinon deux points décalés par terrain
        // (ARP vs station).
        const skip = opts.skipIcao || (() => false);
        const routeCodes = new Set(routePoints.map(p => String(p[2]).toUpperCase()));

        let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
        for (const p of routePoints) {
            minLat = Math.min(minLat, p[0]); maxLat = Math.max(maxLat, p[0]);
            minLon = Math.min(minLon, p[1]); maxLon = Math.max(maxLon, p[1]);
        }
        // Marges de la bbox DÉRIVÉES du couloir en NM : 1° de longitude ne
        // vaut que 60·cos(lat) NM, la marge est-ouest doit donc être élargie
        // d'autant pour ne pas couper le couloir AVANT le filtre par distance.
        const midLat = (minLat + maxLat) / 2;
        const latMarginDeg = CORRIDOR_NM / 60 + 0.05;
        const lonMarginDeg = CORRIDOR_NM / (60 * Math.max(0.2, Math.cos(midLat * Math.PI / 180))) + 0.05;
        minLat -= latMarginDeg; maxLat += latMarginDeg;
        minLon -= lonMarginDeg; maxLon += lonMarginDeg;

        const stationsUrl = `https://aviationweather.gov/api/data/stationinfo?bbox=${minLat},${minLon},${maxLat},${maxLon}&format=json`;
        const stations = await fetchAvecRelais(stationsUrl, 'json', 3600);
        if (!Array.isArray(stations)) return;

        // Distance au couloir calculée UNE fois par station (l'ancien
        // filter+sort la recalculait à chaque comparaison du tri).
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
        // Altitude de croisière du plan (couloir = vol EN ROUTE) : dès le
        // FL100 la visi de table passe à 8 km (Tableau 3-1 §3.9, correctif
        // 06/10) — sans plan connu, on reste sur l'évaluation basse.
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

            marker.bindTooltip(`<strong>${s.icaoId}</strong> — <span style="color:${color};font-weight:700;">${cat}</span>`, { direction: 'top' });
            _routeMarkers.push(marker);
        });
    } catch (e) {
        console.warn('Corridor METAR load failed:', e);
    }
}

// Actions des popups des waypoints de route : « Renommer » pour les repères
// libres (regional-map rouvre son éditeur au point). La suppression se fait
// désormais par le « × » de l'étiquette (délégation document ci-dessus).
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

function _addRouteEndpoint(map, lat, lon, icao, isStart, ring = false) {
    const marker = L.circleMarker([lat, lon], {
        radius: ring ? 15 : 11,
        fillColor: isStart ? '#4ADE80' : '#EF4444',
        color: '#fff',
        weight: 3,
        opacity: 1,
        fillOpacity: ring ? 0.25 : 0.9,
    }).addTo(map);
    // Étiquette permanente du code OACI (vert départ / rouge arrivée), même
    // principe que les étapes intermédiaires. Remplace l'ancien tooltip de
    // survol : l'information est désormais toujours visible. En aller-retour
    // (ring), l'étiquette d'arrivée passe à GAUCHE pour ne pas couvrir
    // celle du départ.
    marker.bindTooltip(escapeHtml(icao), {
        permanent: true,
        direction: ring ? 'left' : 'right',
        className: isStart ? 'route-dep-label' : 'route-arr-label',
    });
    _routeMarkers.push(marker);
}

// ---------------------------------------------------------------------------
// Étiquettes de tronçons : Cap / Distance / Temps.
//
// Données : plan de vol du planificateur (state._lastNavPlan.plan.legs) quand
// il est disponible — caps magnétiques et temps AVEC vent exacts ; sinon
// calcul géographique (cap vrai - déclinaison, distance orthodromique) et
// pas de temps (il faut le vent et le TAS pour l'estimer).
// Position : au milieu de chaque tronçon, du CÔTÉ DROIT du sens de vol —
// la direction écran du tooltip est choisie selon le cap pour ne jamais
// recouvrir la ligne (ex. tronçon vers l'est → étiquette en dessous).
// ---------------------------------------------------------------------------

function _readLabelPrefs() {
    const base = { cap: false, dist: false, time: false };
    try { return { ...base, ...JSON.parse(localStorage.getItem(ROUTE_LABELS_LS) || '{}') }; }
    catch { return base; }
}

function _fmtMin(min) {
    if (min == null || min < 0) return null;
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`;
}

// Cap du tronçon → direction d'écran de la pilule : à DROITE pour un tronçon
// vertical (nord/sud), AU-DESSUS pour un tronçon horizontal (est/ouest) —
// jamais en dessous ni à gauche, et jamais sur la ligne.
// Exporté pour les tests.
export function _tooltipDirForTrack(tc) {
    const horizontal = (tc >= 45 && tc < 135) || (tc >= 225 && tc < 315);
    return horizontal ? 'top' : 'right';
}

// Case à cocher « Cap / Distance / Temps » en bas à gauche de la carte.
function _mountRouteLabelsControl(map) {
    if (_routeLabelsCtl) return;
    const prefs = _readLabelPrefs();
    const ctl = L.control({ position: 'bottomleft' });
    ctl.onAdd = () => {
        const isFr = state.lang === 'fr';
        const div = L.DomUtil.create('div', 'route-labels-ctl');
        const items = [
            ['cap', isFr ? 'Cap' : 'Hdg'],
            ['dist', isFr ? 'Distance' : 'Distance'],
            ['time', isFr ? 'Temps' : 'Time'],
        ];
        div.innerHTML = items.map(([k, lbl]) =>
            `<label><input type="checkbox" data-k="${k}" ${prefs[k] ? 'checked' : ''}><span>${lbl}</span></label>`
        ).join('');
        L.DomEvent.disableClickPropagation(div);
        div.addEventListener('change', (e) => {
            const k = e.target.dataset?.k;
            if (!k) return;
            const p = _readLabelPrefs();
            p[k] = e.target.checked;
            try { localStorage.setItem(ROUTE_LABELS_LS, JSON.stringify(p)); } catch { /* quota */ }
            if (_lastMap && _lastRoutePoints.length) _drawLegLabels(_lastMap, _lastRoutePoints);
        });
        return div;
    };
    ctl.addTo(map);
    _routeLabelsCtl = ctl;
}

function _drawLegLabels(map, routePoints) {
    _legLabelMarkers.forEach(m => map.removeLayer(m));
    _legLabelMarkers = [];

    const prefs = _readLabelPrefs();
    if (!prefs.cap && !prefs.dist && !prefs.time) return;

    const plan = state._lastNavPlan?.plan;
    const legs = plan?.legs;
    for (let i = 0; i < routePoints.length - 1; i++) {
        const [aLat, aLon] = routePoints[i];
        const [bLat, bLon] = routePoints[i + 1];
        // Tronçon unique (A→B sans étape) : le plan single-leg porte aussi
        // cap/distance/temps — exposés comme une jambe virtuelle d'indice 0.
        const leg = Array.isArray(legs)
            ? legs[i]
            : (i === 0 ? { magHeading: plan?.magHeading, distanceNm: plan?.distanceNm, legTimeMin: plan?.legTimeMin } : null);
        const tc = trueCourseDeg(aLat, aLon, bLat, bLon);

        const lines = [];
        if (prefs.cap) {
            const mag = leg?.magHeading != null
                ? leg.magHeading
                : Math.round(((tc - (getDeclinationForIcao(routePoints[i][2]) ?? 0)) % 360 + 360) % 360);
            lines.push(`<span class="rll-cap">${String(mag).padStart(3, '0')}°</span>`);
        }
        if (prefs.dist) {
            const nm = Math.round(leg?.distanceNm ?? greatCircleDistanceNm(aLat, aLon, bLat, bLon));
            lines.push(`<span class="rll-dist">${nm} NM</span>`);
        }
        if (prefs.time) {
            const t = _fmtMin(leg?.legTimeMin ?? null);
            if (t) lines.push(`<span class="rll-time">${t}</span>`);
        }
        if (!lines.length) continue;

        const marker = L.marker([(aLat + bLat) / 2, (aLon + bLon) / 2], {
            interactive: false,
            icon: L.divIcon({ className: 'rll-anchor', iconSize: [0, 0] }),
        });
        marker.bindTooltip(lines.join('<br>'), {
            permanent: true,
            direction: _tooltipDirForTrack(Math.round(tc)),
            className: 'route-leg-label',
            opacity: 1,
        });
        marker.addTo(map);
        _legLabelMarkers.push(marker);
    }
}

function _clearRoute(map) {
    if (_routeLayer && map) {
        map.removeLayer(_routeLayer);
        _routeLayer = null;
    }
    window.__routePts = null;
    if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('route-drawn'));
    _routeChevrons.forEach(m => map.removeLayer(m));
    _routeChevrons = [];
    _routeMarkers.forEach(m => map.removeLayer(m));
    _routeMarkers = [];
    _waypointMarkers.forEach(m => map.removeLayer(m));
    _waypointMarkers = [];
    _legLabelMarkers.forEach(m => map.removeLayer(m));
    _legLabelMarkers = [];
}

function _categoryFromMetar(raw, altFt = null) {
    // M2 (audit 23/10) : extraction canonique partagée (vfr-minima) — les
    // regex locales perdaient la visi française à suffixe ND/NDZ (« 0800ND »
    // → null → couloir peint VMC à 800 m) et lisaient VV/// « illimité ».
    const vc = metarVisiCeilingHund(raw);
    const visiM = vc ? vc.visiM : null;
    const ceilHund = vc ? vc.ceilHund : 999;

    // Couloir = tendance comparative : table SERA.5005 en pire-cas contrôlé
    // (fiche n°3, audit 27/09) — la classe réelle par tronçon n'est pas
    // modélisée ici, le go-nogo/minima par terrain portent l'évaluation.
    // altFt = croisière du plan : ≥ FL100 la visi requise passe à 8 km.
    return getFlightCategory(visiM, ceilHund, altFt != null ? { altFt } : null).cat;
}
