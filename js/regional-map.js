import { state, I18N, fetchAvecRelais, memoGet, memoSet, surfaceLabel, escapeHtml, bboxAwc } from './core.js';
import { renommerCodeRoute, renommerCodeAltitudes } from './leg-altitudes.js';
import { installerDeclutter } from './map-declutter.js';
import { installerGestesCarte } from './map-gestures.js';
import { metarCategorie, metarPopupDonnees } from './vfr-minima.js';
import { getAirportByICAO, getAirportsInBbox, enrichAirport, forgetAirport } from './ui-module.js';
import { parseWaypointsField, formatWaypointsField, registerFreeWpResolver, _wpDisplayName } from './flight-planner-ui.js';
import { parseVisiToMeters, getCeiling, getFlightCategory, CAT_COLORS } from './core.js';
import { confirmerIntegre } from './confirm-modal.js';
import { retirerPoint } from './retrait-point.js';
import { HAZARD_COLORS, sigmetEnVigueur } from './sigmet.js';
import { showRouteWeather, resetRouteFit, waypointLabelHtml, effacerRoute } from './route-weather.js';
import { greatCircleDistanceNm } from './flight-planner.js';
import { destinationPoint } from './geo.js';
import { _oaciEtiquettesAGauche } from './oaci-symbols.js';
export { OACI_VOISIN_NM, _oaciEtiquettesAGauche } from './oaci-symbols.js';
import { createPrecipController } from './radar-layer.js';
import { createAirspaceController } from './airspaces.js';
import { monterLimitesFir } from './fir-layer.js';
import { monterSurvolReglemente } from './survol-layer.js';
import { monterJaugeAltitude, lireAltitudeJauge, signalerUtiliteJauge } from './jauge-altitude-carte.js';
import { createRadioPointsController } from './radio-points-layer.js';
import { createItinerairesVfrLayer } from './itineraires-vfr.js';
import { getRunwayThresholds } from './runways-geo.js';
import { bePistesSansPosition } from './runways-be.js';
import { hasVac, openVac } from './vac-viewer.js';
import { mountCircuitVacButton } from './vac-circuits.js';
import { registerMap } from './map-registry.js';
import { mountAgglomerationLayer } from './agglomerations-ui.js';
import { mountIfrTrianglesLayer } from './ifr-triangles-ui.js';
import { retourVueApresFiche } from './map-vue-fiche.js';
import { mountObstacleRouteLayer } from './obstacles-route-ui.js';
import { mountCarteHorsLigneButton } from './carte-hors-ligne-ui.js';
import { mountRayonLocalLayer, mountRayonLocalButton, rafraichirRayonLocal } from './rayon-local-ui.js';
import { FONDS_IGN } from './tuiles-couloir.js';
import { etiquetteHtml, boutonEtiquette, CLASSE_POPUP } from './etiquette.js';
import { mountWindLayer } from './wind-layer.js';
import { mountTemsiButton, closeTemsiViewer } from './temsi.js';
import { mountFrontsButton, closeFrontsViewer } from './fronts.js';
import { getAirportFreqs, loadFreqSources } from './freq-sia.js';
import { classifyOaciSymbol, classifyForeignSymbolOa, oaciRunwayBearing, oaciLongueurPisteDur, oaciSymbolSvg, OACI_SYMBOL_SIZE, oaciNomCarte, oaciLongueurHm } from './oaci-symbols.js';

let _map = null;
let _precip = null;
let _airspaces = null;
let _radioPoints = null;
let _sigmetLayer = null;
let _vacCircuits = null;
let _currentBaseLayer = null;
let _airportMarkers = [];
let _neighborMarkers = [];
let _metarByIcao = {};
let _stationPosByIcao = {};
let _displayedNeighborsIcao = new Set();
let _currentIcao = null;

let _runwayLayer = null;
let _neighborRunwayLayer = null;
let _currentRunwayPts = null;
let _currentDesignators = [];
const RUNWAY_MIN_ZOOM = 11;
let _oaciLabelMarkers = new Map();
const OACI_LABEL_MIN_ZOOM = 9;
const OACI_NAME_MIN_ZOOM = 10;
function _skipDisplayedIcao(icao) {
    return _displayedNeighborsIcao.has(icao);
}

let _refreshToken = 0;
let _lastLoadedIcao = null;
let _cursorMarker = null;
if (typeof document !== 'undefined') document.addEventListener('elevation-hover', (e) => {
    if (!_map) return;
    const d = e.detail;
    if (!d) {
        if (_cursorMarker) { _map.removeLayer(_cursorMarker); _cursorMarker = null; }
        return;
    }
    const latlng = [d.lat, d.lon];
    if (!_cursorMarker) {
        _cursorMarker = L.circleMarker(latlng, {
            radius: 6,
            fillColor: '#FBBF24',
            color: '#fff',
            weight: 2,
            opacity: 1,
            fillOpacity: 0.9,
            zIndexOffset: 1000,
        }).addTo(_map);
    } else {
        _cursorMarker.setLatLng(latlng);
    }
});
if (typeof document !== 'undefined') {
    loadFreqSources().then(() => {
        for (const [mk, info] of _oaciLabelMarkers) _renderOaciLabel(mk, info);
    }).catch(() => {  });
}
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
function _runwayColorForSurface(code) {
    return RUNWAY_SURFACE_COLORS[code] || RUNWAY_COLOR_DEFAULT;
}
function _resolveRunwaySurface(apt, desig) {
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

export function toggleRegionalMap() {
    const panel = document.getElementById('regional-map-panel');
    if (!panel) return;
    const isOpen = panel.classList.toggle('open');
    if (isOpen) {
        setTimeout(() => _initOrRefresh(), 100);
    }
}
export function openRegionalMap() {
    const panel = document.getElementById('regional-map-panel');
    if (!panel || panel.classList.contains('open')) return;
    panel.classList.add('open');
    setTimeout(() => _initOrRefresh(), 100);
}

function _routeDrawable(toIcao) {
    if (!toIcao || !/^[A-Z][A-Z0-9]{3}$/.test(toIcao)) return false;
    if (toIcao !== _currentIcao.toUpperCase()) return true;
    const seq = Array.isArray(state.route) ? state.route : [];
    return seq.length >= 3
        && String(seq[0]).toUpperCase() === _currentIcao.toUpperCase()
        && String(seq[seq.length - 1]).toUpperCase() === toIcao.toUpperCase();
}

export function showRegionalMapFor(icao, force = false) {
    _currentIcao = icao;
    const panel = document.getElementById('regional-map-panel');
    if (panel && panel.classList.contains('open')) {
        if (force || _lastLoadedIcao !== _currentIcao || !_map) {
            _lastLoadedIcao = _currentIcao;
            _initOrRefresh();
        }
    }
}
const BASEMAPS = {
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

let _mapReadyPromise = null;
function _ensureMapReady(lat, lon) {
    if (_map) return Promise.resolve(true);
    if (!_mapReadyPromise) {
        _mapReadyPromise = (async () => {
        const el = document.getElementById('regional-map');
            if (!el) return;
            // Texte affiché sous les tuiles tant qu'elles ne couvrent pas le cadre (E-03, audit 09/11).
            el.dataset.chargement = state.lang === 'en' ? 'Loading map…' : 'Chargement de la carte…';
            if (typeof L === 'undefined') {
                try { await window.__chargerLib(['vendor/leaflet.min.css', 'vendor/leaflet.min.js', 'vendor/leaflet-rotate.js']); }
                catch { console.warn('Leaflet indisponible (vendor/) — carte régionale inactive'); _mapReadyPromise = null; return; }
            }
            _map = L.map(el, { zoomControl: true, attributionControl: true, maxZoom: 19, rotate: true }).setView([lat, lon], 7);
            registerMap(_map);
            installerGestesCarte(_map, () => !!document.getElementById('regional-map-panel')?.classList.contains('map-fullscreen'));
            window.__regionalMap = _map;
            retourVueApresFiche(_map);
            mountAgglomerationLayer(_map);
            mountObstacleRouteLayer(_map);
            mountRayonLocalLayer(_map, () => {
                const apt = _currentIcao ? getAirportByICAO(_currentIcao) : null;
                const memo = _currentIcao ? memoGet(_currentIcao) : null;
                const lat = memo?.lat ?? apt?.lat ?? null;
                const lon = memo?.lon ?? apt?.lon ?? null;
                return (lat != null && lon != null) ? { lat, lon } : null;
            });
            const savedBase = localStorage.getItem('mt-basemap');
            const baseKey = (savedBase && BASEMAPS[savedBase]) ? savedBase : 'ign-plan';
            _currentBaseLayer = BASEMAPS[baseKey]().addTo(_map);
            el.dataset.baseLayer = baseKey;

            _initLayerControls();
            _map.on('zoom zoomend', _applyVacCircuitMask);
            document.addEventListener('vac-circuits-active', (e) => {
                _vacCircuitOn = !!(e?.detail?.active);
                _applyVacCircuitMask();
            });
            window.dispatchEvent(new CustomEvent('prevol:map-ready'));
            let lateMounted = 0;
            for (const [code, wp] of _freeWaypoints) {
                if (!wp.marker) { _mountFreeWpLayers(code, wp); lateMounted++; }
            }
            if (lateMounted) window.dispatchEvent(new CustomEvent('route-changed'));

            _runwayLayer = L.layerGroup().addTo(_map);
            _neighborRunwayLayer = L.layerGroup();
            _map.on('zoomend', _updateRunwayVisibility);
            _map.on('zoomend', _updateOaciLabelVisibility);
            _map.on('zoomend', _updateAirportSymByZoom);
            _map.on('moveend zoomend', _updateRunwayDesignatorVisibility);
            document.addEventListener('route-drawn', () => setTimeout(_updateRunwayDesignatorVisibility, 400));
            _updateOaciLabelVisibility();
            installerDeclutter(_map);
            _map.on('popupopen', (e) => {
                const el = e.popup?.getElement();
                const btn = el?.querySelector('.mp-load-btn');
                if (btn) {
                    btn.addEventListener('click', () => {
                        const icao = btn.dataset.icao;
                        if (!icao) return;
                        _map.closePopup();
                        const input = document.getElementById('icaoInput');
                        if (input) {
                            input.value = icao;
                            document.getElementById('btn-fetch-metar')?.click();
                        }
                    });
                }
                const destBtn = el?.querySelector('.mp-dest-btn');
                if (destBtn) {
                    destBtn.addEventListener('click', () => {
                        const icao = destBtn.dataset.icao;
                        if (!icao) return;
                        _map.closePopup();
                        document.dispatchEvent(new CustomEvent('set-destination', { detail: { icao } }));
                    });
                }
                const wpBtn = el?.querySelector('.mp-waypoint-btn');
                if (wpBtn) {
                    wpBtn.addEventListener('click', () => {
                        const icao = wpBtn.dataset.icao;
                        if (!icao) return;
                        _map.closePopup();
                        document.dispatchEvent(new CustomEvent('add-waypoint', { detail: { icao } }));
                    });
                }
                const stopBtn = el?.querySelector('.mp-stop-btn');
                if (stopBtn) {
                    stopBtn.addEventListener('click', () => {
                        const icao = stopBtn.dataset.icao;
                        if (!icao) return;
                        _map.closePopup();
                        document.dispatchEvent(new CustomEvent('add-stop', { detail: { icao } }));
                    });
                }
                const vacBtn = el?.querySelector('.mp-vac-btn');
                if (vacBtn) {
                    vacBtn.addEventListener('click', () => {
                        const icao = vacBtn.dataset.icao;
                        if (icao) openVac(icao);
                    });
                    hasVac(vacBtn.dataset.icao).then(ok => { if (ok && vacBtn.isConnected) vacBtn.style.display = ''; }).catch(() => {});
                }
                const fwOk = el?.querySelector('.fw-ok-btn');
                if (fwOk) {
                    const readName = () => {
                        const raw = el.querySelector('.fw-name-input')?.value?.trim() || '';
                        return raw.slice(0, 24) || null;
                    };
                    const validate = () => {
                        const code = fwOk.dataset.code;
                        const lat = parseFloat(fwOk.dataset.lat);
                        const lon = parseFloat(fwOk.dataset.lon);
                        _map.closePopup();
                        if (code) {
                            const name = readName();
                            if (name) _renameFreeWaypoint(code, name);
                        } else if (isFinite(lat) && isFinite(lon)) {
                            _createFreeWaypoint(lat, lon, readName() || _formatDmCoords(lat, lon));
                        }
                    };
                    fwOk.addEventListener('click', validate);
                    el.querySelector('.fw-name-input')?.addEventListener('keydown', (ev) => {
                        if (ev.key === 'Enter') { ev.preventDefault(); validate(); }
                    });
                    el.querySelector('.fw-name-input')?.focus();
                    el.querySelector('.fw-name-input')?.select();
                }
                const fwAdd = el?.querySelector('.fw-add-btn');
                if (fwAdd) {
                    fwAdd.addEventListener('click', () => {
                        const code = fwAdd.dataset.code;
                        if (!code) return;
                        _map.closePopup();
                        document.dispatchEvent(new CustomEvent('add-waypoint', { detail: { icao: code } }));
                    });
                }
            });
            _map.on('moveend', _onMapMovedForNeighbors);
            return true;
        })();
    }
    return _mapReadyPromise;
}

async function _initOrRefresh() {
    if (!_currentIcao) return;

    const apt = getAirportByICAO(_currentIcao);
    const memo = memoGet(_currentIcao);
    const lat = memo?.lat ?? apt?.lat ?? null;
    const lon = memo?.lon ?? apt?.lon ?? null;
    if (lat == null || lon == null) return;

    const myToken = ++_refreshToken;

    const etaitPremiereInit = !_map;
    if (!(await _ensureMapReady(lat, lon))) return;
    if (myToken !== _refreshToken) return;
    if (!etaitPremiereInit) _map.panTo([lat, lon], { animate: true });


    _clearAirportMarkers();
    _clearNeighborMarkers();
    resetRouteFit();
    _addAirportMarker(lat, lon, _currentIcao, apt?.name || _currentIcao, null, true);
    rafraichirRayonLocal();
    await _drawRunways(lat, lon, apt);
    if (_vacCircuits) _vacCircuits.refresh(_currentIcao);
    const vb = _viewBboxCapped(_map.getBounds());
    await _loadNeighborCategories(vb.minLat, vb.minLon, vb.maxLat, vb.maxLon);
    if (myToken !== _refreshToken) return;

    const toInput = document.getElementById('route-to-input');
    const toIcao = toInput?.value?.trim().toUpperCase();
    if (_routeDrawable(toIcao)) {
        await showRouteWeather(_map, _currentIcao, toIcao, { skipIcao: _skipDisplayedIcao });
        if (myToken !== _refreshToken) return;
    } else {
        effacerRoute(_map);
    }

    setTimeout(() => _map.invalidateSize(), 50);
}

function _initLayerControls() {
    let bar = document.getElementById('map-layers-bar');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'map-layers-bar';
        bar.className = 'map-layers-bar';
        const mapEl = document.getElementById('regional-map');
        mapEl?.parentNode?.insertBefore(bar, mapEl);
    }
    let row1 = bar.querySelector('.map-layers-row-top');
    let row2 = bar.querySelector('.map-layers-row-bottom');
    if (!row1) { row1 = document.createElement('div'); row1.className = 'map-layers-row map-layers-row-top'; bar.appendChild(row1); }
    if (!row2) { row2 = document.createElement('div'); row2.className = 'map-layers-row map-layers-row-bottom'; bar.appendChild(row2); }
    _precip = createPrecipController(_map);
    try { _mountBasemapSwitcher(null); } catch (e) { console.error('basemap switcher failed:', e.message); }
    _airspaces = createAirspaceController(_map);
    _airspaces.mountControls(row1);
    _airspaces.setPlafond(lireAltitudeJauge());
    monterJaugeAltitude(document.getElementById('regional-map'), (ft) => _airspaces?.setPlafond(ft));
    _airspaces.onFiltrage(signalerUtiliteJauge);
    try { monterLimitesFir(_map, _airspaces); } catch (e) { console.error('fir layer failed:', e.message); }
    let survol = null;
    try { survol = monterSurvolReglemente(_map); } catch (e) { console.error('survol layer failed:', e.message); }
    try {
        const itineraires = createItinerairesVfrLayer(_map);
        try { mountIfrTrianglesLayer(_map, itineraires); } catch (e) { console.error('ifr triangles failed:', e.message); }
        _radioPoints = createRadioPointsController(_map, {
            airspace: _airspaces,
            itineraires,
            survol,
            createWaypoint: (lat, lon, name, freq, kind) => _createFreeWaypoint(lat, lon, name, freq, kind),
        });
        _radioPoints.mountControls(row1);
    } catch (e) { console.error('radio points layer failed:', e.message); }
    try { mountWindLayer(_map, row2); } catch (e) { console.error('wind layer failed:', e.message); }
    try { mountTemsiButton(row2); } catch (e) { console.error('temsi button failed:', e.message); }
    try { mountFrontsButton(row2); } catch (e) { console.error('fronts button failed:', e.message); }
    try {
        _sigmetLayer = createSigmetController(_map);
        _sigmetLayer.mountControls(row2);
    } catch (e) { console.error('sigmet layer failed:', e.message); }
    _precip.mountControls(row2);
    document.addEventListener('sigmets-updated', (e) => {
        if (_sigmetLayer && e.detail) _sigmetLayer.refresh(e.detail);
    });

    _mountZoomAirfieldButton(row1);
    try {
        _vacCircuits = mountCircuitVacButton(row1, {
            getMap: () => _map,
            getIcao: () => _currentIcao,
            // Terrain affiché par défaut, ou un autre terrain de la route (VAC belges : hors base SIA).
            getAirportLatLon: (code = _currentIcao) => {
                const apt = code ? getAirportByICAO(code) : null;
                const memo = code ? memoGet(code) : null;
                const lat = memo?.lat ?? apt?.lat ?? null;
                const lon = memo?.lon ?? apt?.lon ?? null;
                return (lat != null && lon != null) ? { lat, lon } : null;
            },
        });
    } catch (e) { console.error('vac circuits button failed:', e.message); }
    try { mountRayonLocalButton(row1); } catch (e) { console.error('range button failed:', e.message); }
    _wireFreeWaypointShortcuts();
    _mountFitPlanButton(row2);
    try {
        mountCarteHorsLigneButton(row2, {
            getBaseKey: () => document.getElementById('regional-map')?.dataset.baseLayer,
            setBaseKey: (cle) => {
                const sel = document.querySelector('.basemap-select');
                if (!sel || sel.value === cle) return;
                sel.value = cle;
                sel.dispatchEvent(new Event('change'));
            },
        });
    } catch (e) { console.error('offline map button failed:', e.message); }
    _mountFullscreenButton(row2);
    window.addEventListener('route-changed', () => {
        _refreshOaciRoles();
        if (!_map || !_currentIcao) return;
        const toInput = document.getElementById('route-to-input');
        const toIcao = toInput?.value?.trim().toUpperCase();
        if (_routeDrawable(toIcao)) {
            showRouteWeather(_map, _currentIcao, toIcao, { skipMetars: true, skipIcao: _skipDisplayedIcao });
        } else {
            effacerRoute(_map);
        }
    });
    window.addEventListener('navplan-changed', () => {
        _refreshOaciRoles();
        if (!_map || !_currentIcao) return;
        const toInput = document.getElementById('route-to-input');
        const toIcao = toInput?.value?.trim().toUpperCase();
        if (_routeDrawable(toIcao)) {
            showRouteWeather(_map, _currentIcao, toIcao, { skipMetars: true, skipIcao: _skipDisplayedIcao });
        } else {
            effacerRoute(_map);
        }
    });
}
function createSigmetController(map) {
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
            const isFr = state.lang === 'fr';
            const group = document.createElement('div');
            group.className = 'precip-control-group';
            group.innerHTML = `
                <button class="precip-toggle sigmet-toggle ${visible ? 'active' : ''}" aria-pressed="${String(visible)}" title="${isFr ? 'Afficher les SIGMET/AIRMET' : 'Show SIGMET/AIRMET'}">
                    <i data-lucide="alert-triangle" style="width:14px;height:14px;"></i>
                    <span>SIGMET</span>
                </button>`;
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
function _mountBasemapSwitcher(bar) {
    const isFr = state.lang === 'fr';
    const group = document.createElement('div');
    group.className = bar ? 'precip-control-group' : 'basemap-floating';
    const savedBase = localStorage.getItem('mt-basemap');
    const currentBase = (savedBase && BASEMAPS[savedBase]) ? savedBase : 'ign-plan';
    const options = [
        ['satellite', 'Satellite'],
        ['ign-ortho', isFr ? 'IGN Ortho' : 'IGN Aerial'],
        ['ign-plan',  isFr ? 'IGN Plan'  : 'IGN Plan'],
        ['osm',       isFr ? 'Plan'   : 'Map'],
        ['terrain',   isFr ? 'Relief' : 'Terrain'],
    ];
    group.innerHTML = `
        <select class="basemap-select" title="${isFr ? 'Fond de carte' : 'Base map'}" aria-label="${isFr ? 'Fond de carte' : 'Base map'}">
            ${options.map(([v, lbl]) => `<option value="${v}" ${v === currentBase ? 'selected' : ''}>${lbl}</option>`).join('')}
        </select>`;
    (bar || document.getElementById('regional-map')).appendChild(group);
    group.querySelector('.basemap-select')?.addEventListener('change', (ev) => {
        const key = ev.target.value;
        if (!BASEMAPS[key] || !_map) return;
        if (_currentBaseLayer) _map.removeLayer(_currentBaseLayer);
        _currentBaseLayer = BASEMAPS[key]().addTo(_map);
        _currentBaseLayer.bringToBack();
        const el = document.getElementById('regional-map');
        if (el) el.dataset.baseLayer = key;
        try { localStorage.setItem('mt-basemap', key); } catch (e) {  }
    });
}

function _mountZoomAirfieldButton(bar) {
    const isFr = state.lang === 'fr';
    const group = document.createElement('div');
    group.className = 'precip-control-group';
    group.innerHTML = `
        <button class="precip-toggle zoom-airfield-btn" title="${isFr ? 'Zoomer sur le terrain' : 'Zoom to airfield'}">
            <i data-lucide="locate-fixed" style="width:14px;height:14px;"></i>
            <span>${isFr ? 'Terrain' : 'Airfield'}</span>
        </button>`;
    bar.appendChild(group);
    if (window.lucide) window.lucide.createIcons({ root: group });

    group.querySelector('.zoom-airfield-btn')?.addEventListener('click', async () => {
        if (!_map || !_currentIcao) return;
        const apt = getAirportByICAO(_currentIcao);
        const memo = memoGet(_currentIcao);
        const lat = memo?.lat ?? apt?.lat ?? null;
        const lon = memo?.lon ?? apt?.lon ?? null;
        if (lat != null && lon != null) {
            _map.setView([lat, lon], 14, { animate: true });
            await _drawRunways(lat, lon, apt);
        }
    });
}

let _freeWaypoints = new Map();
function _formatDmCoords(lat, lon) {
    const fmt = (v, pad, pos, neg) => {
        const a = Math.abs(v);
        let d = Math.floor(a);
        let m = Math.round((a - d) * 60);
        if (m === 60) { d += 1; m = 0; }
        return String(d).padStart(pad, '0') + String(m).padStart(2, '0') + (v >= 0 ? pos : neg);
    };
    return fmt(lat, 2, 'N', 'S') + ' ' + fmt(lon, 3, 'E', 'W');
}
function _nearestKnownAirport(lat, lon) {
    const R = 0.025;
    let best = null, bestD = Infinity;
    for (const a of getAirportsInBbox(lat - R, lon - R, lat + R, lon + R)) {
        const d = Math.hypot(a.lat - lat, a.lon - lon);
        if (d < bestD) { bestD = d; best = a; }
    }
    return bestD <= R ? best : null;
}
function _slugForName(name) {
    const norm = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    return (norm.match(/[A-Z0-9][A-Z0-9-]{0,8}/) || [''])[0] || null;
}

function _freeWpCode(name, lat, lon) {
    const base = (_slugForName(name) || _formatDmCoords(lat, lon).replace(/\s+/g, '')).slice(0, 10);
    let code = base, n = 2;
    while (_freeWaypoints.has(code) || getAirportByICAO(code)) code = (base + (n++)).slice(0, 10);
    return code;
}

function _freeWpInPlan(code) {
    const wpInput = document.getElementById('fp-waypoints');
    return !!wpInput && parseWaypointsField(wpInput.value).includes(code);
}
function _freeWpPopupHtml(code) {
    const wp = _freeWaypoints.get(code);
    if (!wp) return '';
    const isFr = state.lang === 'fr';
    const inPlan = _freeWpInPlan(code);
    return etiquetteHtml({
        couleur: '#FBBF24', type: isFr ? 'Waypoint libre' : 'Free waypoint',
        nom: escapeHtml(wp.name), sousNom: escapeHtml(code),
        lignes: [_formatDmCoords(wp.lat, wp.lon)],
        corps: `<input type="text" name="wp-name" aria-label="Nom du waypoint" class="fw-name-input zone-pop-input" maxlength="24" value="${escapeHtml(wp.name)}" placeholder="${isFr ? 'Nom du waypoint' : 'Waypoint name'}">`,
        boutons: [
            boutonEtiquette(isFr ? 'Renommer' : 'Rename', { classe: 'fw-ok-btn', principal: true, attrs: `data-code="${escapeHtml(code)}"` }),
            !inPlan ? boutonEtiquette(`+ ${isFr ? 'Plan' : 'Plan'}`, { classe: 'fw-add-btn', attrs: `data-code="${escapeHtml(code)}"` }) : '',
        ],
    });
}
function _freeWpCreatePopupHtml(lat, lon) {
    const isFr = state.lang === 'fr';
    return etiquetteHtml({
        couleur: '#FBBF24', type: isFr ? 'Waypoint libre' : 'Free waypoint',
        nom: isFr ? 'Nouveau waypoint' : 'New waypoint',
        corps: `<input type="text" name="wp-name" aria-label="Nom du waypoint" class="fw-name-input zone-pop-input" maxlength="24" value="${escapeHtml(_formatDmCoords(lat, lon))}" placeholder="${isFr ? 'Nom du waypoint' : 'Waypoint name'}">`,
        boutons: [boutonEtiquette(isFr ? 'Valider' : 'OK', { classe: 'fw-ok-btn', principal: true, attrs: `data-lat="${lat}" data-lon="${lon}"` })],
    });
}
function _dropFreeWaypoint(latlng) {
    const known = _nearestKnownAirport(latlng.lat, latlng.lng);
    if (known) {
        document.dispatchEvent(new CustomEvent('add-waypoint', { detail: { icao: known.icao } }));
        return;
    }
    _openFreeWpEditor(latlng, null);
}

function _openFreeWpEditor(latlng, code = null) {
    if (!_map) return;
    L.popup({ maxWidth: 250, keepInView: true, className: `free-wp-popup ${CLASSE_POPUP}` })
        .setLatLng(latlng)
        .setContent(code ? _freeWpPopupHtml(code) : _freeWpCreatePopupHtml(latlng.lat, latlng.lng))
        .openOn(_map);
}
function _mountFreeWpLayers(code, wp) {
    const marker = L.circleMarker([wp.lat, wp.lon], {
        radius: 7, fillColor: '#FBBF24', color: '#fff',
        weight: 2, opacity: 1, fillOpacity: 0.9,
    }).addTo(_map);
    marker.bindTooltip(
        waypointLabelHtml(wp.name, { 'data-code': code }, state.lang === 'fr' ? 'Supprimer le repère' : 'Delete waypoint'),
        { permanent: true, direction: 'right', className: 'free-wp-label', interactive: true });
    const coarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
    const hit = L.marker([wp.lat, wp.lon], {
        interactive: true,
        keyboard: false,
        draggable: !coarse,
        icon: L.divIcon({ className: 'pin-hit', iconSize: [24, 24], iconAnchor: [12, 12] }),
    }).addTo(_map);
    hit.getElement()?.setAttribute('aria-label', code);
    hit.bindPopup(() => _freeWpPopupHtml(code), { maxWidth: 250, keepInView: true, className: CLASSE_POPUP });
    hit.on('contextmenu', (e) => {
        L.DomEvent.stopPropagation(e);
        if (!_freeWpInPlan(code)) document.dispatchEvent(new CustomEvent('add-waypoint', { detail: { icao: code } }));
        else hit.openPopup();
    });
    wp.marker = marker;
    wp.hit = hit;
    if (coarse) {
        _wireFreeWpLongPress(code, wp, hit);
    } else {
        hit.on('drag', () => wp.marker.setLatLng(hit.getLatLng()));
        hit.on('dragend', () => {
            const ll = hit.getLatLng();
            _moveFreeWaypoint(code, ll.lat, ll.lng);
        });
    }
}

function _createFreeWaypoint(lat, lon, name, freq, kind) {
    const code = registerFreeWaypoint(lat, lon, name, freq, kind);
    document.dispatchEvent(new CustomEvent('add-waypoint', { detail: { icao: code } }));
}

// Point libre créé et dessiné, sans l'ajouter à la route (l'appelant place lui-même le code).
export function registerFreeWaypoint(lat, lon, name, freq, kind) {
    const code = _freeWpCode(name, lat, lon);
    const freqNum = parseFloat(freq);
    const extras = (Number.isFinite(freqNum) && freqNum > 0)
        ? { frequencies: [{ freq: freqNum, name: '', type: kind || 'COM', primary: true }] }
        : {};
    enrichAirport(code, { lat, lon, name, freeWp: true, ...extras });
    memoSet(code, { name, lat, lon, freeWp: true, ...extras });

    const wp = { lat, lon, name };
    if (_map) _mountFreeWpLayers(code, wp);
    _freeWaypoints.set(code, wp);
    document.dispatchEvent(new CustomEvent('free-waypoint-created', { detail: { icao: code } }));
    return code;
}

function _renameFreeWaypoint(code, name) {
    const wp = _freeWaypoints.get(code);
    if (!wp) return;
    const wpInput = document.getElementById('fp-waypoints');
    const codes = wpInput?.value.trim() ? parseWaypointsField(wpInput.value) : null;
    wp.name = name;
    const slug = _slugForName(name);
    if (slug && slug !== code) {
        const old = getAirportByICAO(code) || {};
        const newCode = _freeWpCode(name, wp.lat, wp.lon);
        _map?.removeLayer(wp.marker);
        _map?.removeLayer(wp.hit);
        _freeWaypoints.delete(code);
        enrichAirport(newCode, { lat: wp.lat, lon: wp.lon, name, freeWp: true,
            frequencies: old.frequencies || undefined });
        memoSet(newCode, { name, lat: wp.lat, lon: wp.lon, freeWp: true,
            frequencies: old.frequencies || undefined });
        forgetAirport(code);
        _mountFreeWpLayers(newCode, wp);
        _freeWaypoints.set(newCode, wp);
        if (codes) {
            const i = codes.indexOf(code);
            if (i >= 0) codes[i] = newCode;
        }
        renommerCodeRoute(state, code, newCode);
        renommerCodeAltitudes(code, newCode);
    } else {
        enrichAirport(code, { name });
        memoSet(code, { name, lat: wp.lat, lon: wp.lon });
        wp.marker.setTooltipContent(waypointLabelHtml(name, { 'data-code': code }, state.lang === 'fr' ? 'Supprimer le repère' : 'Delete waypoint'));
    }
    if (wpInput && codes) {
        wpInput.value = formatWaypointsField(codes);
        wpInput.dispatchEvent(new Event('change'));
    }
}
function _moveFreeWaypoint(code, lat, lon) {
    const wp = _freeWaypoints.get(code);
    if (!wp || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const prev = getAirportByICAO(code) || {};
    const coordName = _formatDmCoords(wp.lat, wp.lon);
    wp.lat = lat; wp.lon = lon;
    if (wp.name === coordName) {
        wp.name = _formatDmCoords(lat, lon);
        wp.marker.setTooltipContent(waypointLabelHtml(wp.name, { 'data-code': code }, state.lang === 'fr' ? 'Supprimer le repère' : 'Delete waypoint'));
    }
    const extras = prev.frequencies?.length ? { frequencies: prev.frequencies } : {};
    enrichAirport(code, { lat, lon, name: wp.name, freeWp: true, ...extras });
    memoSet(code, { name: wp.name, lat, lon, freeWp: true, ...extras });
    const wpInput = document.getElementById('fp-waypoints');
    if (wpInput && _freeWpInPlan(code)) wpInput.dispatchEvent(new Event('change'));
}
const _WP_HOLD_MS = 450;
let _wpHintEl = null;
function _wpMoveHint(show) {
    if (!show) { _wpHintEl?.remove(); _wpHintEl = null; return; }
    if (_wpHintEl || !_map) return;
    _wpHintEl = L.DomUtil.create('div', 'wp-move-hint', _map.getContainer());
    _wpHintEl.textContent = state.lang === 'fr' ? 'Relâchez pour poser le repère' : 'Release to drop the waypoint';
}
function _wireFreeWpLongPress(code, wp, hit) {
    const el = hit.getElement?.();
    if (!el) return;
    let hold = null, moving = false, moved = false, x0 = 0, y0 = 0;
    L.DomEvent.on(el, 'touchstart', (e) => {
        if (e.touches?.length !== 1) { clearTimeout(hold); hold = null; moving = false; return; }
        const t = e.touches[0];
        x0 = t.clientX; y0 = t.clientY; moving = false; moved = false;
        hold = setTimeout(() => {
            hold = null; moving = true;
            _map?.dragging.disable();
            wp.marker.setStyle({ radius: 10, weight: 3, fillColor: '#FDE68A' });
            _wpMoveHint(true);
            try { navigator.vibrate?.(30); } catch {    }
        }, _WP_HOLD_MS);
    });
    L.DomEvent.on(el, 'touchmove', (e) => {
        if (!moving) {
            const t = e.touches[0];
            if (hold && Math.hypot(t.clientX - x0, t.clientY - y0) > 12) { clearTimeout(hold); hold = null; }
            return;
        }
        L.DomEvent.stop(e);
        const t = e.touches[0];
        const ll = _map.containerPointToLatLng(_map.mouseEventToContainerPoint({ clientX: t.clientX, clientY: t.clientY }));
        hit.setLatLng(ll);
        wp.marker.setLatLng(ll);
        moved = true;
    });
    const fin = (e) => {
        clearTimeout(hold); hold = null;
        if (!moving) return;
        moving = false;
        if (e.cancelable) L.DomEvent.preventDefault(e);
        _map?.dragging.enable();
        wp.marker.setStyle({ radius: 7, weight: 2, fillColor: '#FBBF24' });
        _wpMoveHint(false);
        if (moved) {
            const ll = hit.getLatLng();
            _moveFreeWaypoint(code, ll.lat, ll.lng);
        }
    };
    L.DomEvent.on(el, 'touchend', fin);
    L.DomEvent.on(el, 'touchcancel', fin);
}

function _deleteFreeWaypoint(code) {
    const wp = _freeWaypoints.get(code);
    if (!wp) return;
    retirerPoint(code, () => {
        _map?.removeLayer(wp.marker);
        _map?.removeLayer(wp.hit);
        _freeWaypoints.delete(code);
        forgetAirport(code);
        const wpInput = document.getElementById('fp-waypoints');
        if (wpInput && wpInput.value.trim()) {
            const wps = parseWaypointsField(wpInput.value).filter(w => w !== code);
            wpInput.value = formatWaypointsField(wps);
            wpInput.dispatchEvent(new Event('change'));
        }
    });
}
if (typeof document !== 'undefined') {
    registerFreeWpResolver((token) => {
        const t = String(token || '').trim().toUpperCase();
        if (!t) return null;
        for (const [code, wp] of _freeWaypoints) {
            const full = String(wp.name || '').trim().toUpperCase();
            if (code === t || full === t) return code;
        }
        return null;
    });

    document.addEventListener('rename-free-waypoint', (e) => {
        const icao = e.detail?.icao;
        const name = (e.detail?.name || '').trim().slice(0, 24);
        if (icao && name) _renameFreeWaypoint(icao.toUpperCase(), name);
    });
    document.addEventListener('click', async (e) => {
        const btn = e.target?.closest?.('.wp-del-x[data-code]');
        if (!btn) return;
        e.stopPropagation();
        const code = btn.dataset.code;
        const isFr = state.lang === 'fr';
        const nom = _freeWaypoints.get(code)?.name || code;
        const ok = await confirmerIntegre({
            titre: isFr ? 'Supprimer le repère' : 'Delete waypoint',
            message: isFr ? `Supprimer le repère ${nom} et son étape du plan ?` : `Delete waypoint ${nom} and its plan leg?`,
            ok: isFr ? 'Supprimer' : 'Delete',
        });
        if (ok) _deleteFreeWaypoint(code);
    });
    document.addEventListener('edit-free-waypoint', (e) => {
        const icao = (e.detail?.icao || '').toUpperCase();
        const wp = _freeWaypoints.get(icao);
        if (wp) _openFreeWpEditor(L.latLng(wp.lat, wp.lon), icao);
    });
}
if (typeof document !== 'undefined') {
    document.addEventListener('restore-free-waypoint', (e) => {
        const { lat, lon, name } = e.detail || {};
        if (typeof lat !== 'number' || typeof lon !== 'number') return;
        _createFreeWaypoint(lat, lon, String(name || 'WPT').slice(0, 24));
    });
}
function _toggleMapFullscreen(on) {
    const panel = document.getElementById('regional-map-panel');
    if (!panel) return;
    panel.classList.toggle('map-fullscreen', on);
    window.dispatchEvent(new CustomEvent('map-fullscreen-changed', { detail: { on } }));
    document.body.classList.toggle('map-overlay-open', on);
    const btn = document.querySelector('.map-fs-btn');
    if (btn) {
        btn.setAttribute('aria-pressed', String(on));
        const lbl = btn.querySelector('span');
        if (lbl) lbl.textContent = state.lang === 'fr' ? (on ? 'Réduire' : 'Plein cadre') : (on ? 'Reduce' : 'Full view');
    }
    requestAnimationFrame(() => setTimeout(() => { _map?.invalidateSize(); }, 60));
    setTimeout(() => { _map?.invalidateSize(); }, 350);
}

function _mountFullscreenButton(bar) {
    const isFr = state.lang === 'fr';
    const group = document.createElement('div');
    group.className = 'precip-control-group';
    group.innerHTML = `
        <button class="precip-toggle map-fs-btn" aria-pressed="false" title="${isFr ? 'Agrandir la carte sur tout l\u2019écran (Échap pour revenir)' : 'Expand the map to the whole screen (Esc to return)'}">
            <i data-lucide="maximize-2" class="fs-ic-max" style="width:14px;height:14px;"></i>
            <i data-lucide="minimize-2" class="fs-ic-min" style="width:14px;height:14px;"></i>
            <span>${isFr ? 'Plein cadre' : 'Full view'}</span>
        </button>`;
    bar.appendChild(group);
    if (window.lucide) window.lucide.createIcons({ root: group });
    group.querySelector('.map-fs-btn')?.addEventListener('click', (ev) => {
        ev.currentTarget.blur();
        const panel = document.getElementById('regional-map-panel');
        _toggleMapFullscreen(!panel?.classList.contains('map-fullscreen'));
    });
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const panel = document.getElementById('regional-map-panel');
        if (panel?.classList.contains('map-fullscreen')) _toggleMapFullscreen(false);
    });
}
// Points du plan de vol courant (départ, points en route, arrivée), en [lat, lon].
function _pointsPlan() {
    const toIcao = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase();
    const raw = (Array.isArray(state.route) && state.route.length >= 2)
        ? state.route : [_currentIcao, toIcao];
    const pts = [];
    for (const c of raw) {
        const code = String(c || '').toUpperCase();
        if (!code) continue;
        const apt = getAirportByICAO(code);
        const memo = memoGet(code);
        const lat = memo?.lat ?? apt?.lat ?? null, lon = memo?.lon ?? apt?.lon ?? null;
        if (lat != null && lon != null) pts.push([lat, lon]);
    }
    return pts;
}

// Bord gauche de la partie visible de la carte : à droite du panneau Route s'il est ouvert en plein cadre.
function _bordGaucheVisible() {
    const panel = document.getElementById('regional-map-panel');
    const mrp = document.getElementById('map-route-panel');
    // Le panneau est à côté de la carte, dans le même parent (map-route-panel.js) : mesure par
    // décalages, qui ignore l'animation d'ouverture (transform) en cours.
    const carte = document.getElementById('regional-map');
    if (!(panel?.classList.contains('map-fullscreen') && panel.classList.contains('mrp-ouvert') && mrp && !mrp.hidden && carte)) return 0;
    const memeParent = mrp.offsetParent === carte.offsetParent;
    return Math.max(0, mrp.offsetLeft + mrp.offsetWidth - (memeParent ? carte.offsetLeft : 0));
}

// Cadre le plan sur la partie visible de la carte (bouton « Cadrer plan »). Renvoie false s'il n'y a pas de plan.
function _cadrerPlan() {
    const pts = _pointsPlan();
    if (pts.length < 2 || !_map) return false;
    const marge = 40;
    _map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [_bordGaucheVisible() + marge, marge], paddingBottomRight: [marge, marge], maxZoom: 10 });
    return true;
}

// Ouverture ou fermeture du panneau Route : le plan glisse au centre de la partie visible de la carte
// (à droite du panneau ouvert, toute la carte une fois fermé), sans changer le zoom. S'il n'y tient
// plus à ce zoom, il est recadré (dézoom).
function _centrerPlan() {
    const pts = _pointsPlan();
    if (pts.length < 2 || !_map) return;
    const marge = 40;
    const taille = _map.getSize();
    const bord = _bordGaucheVisible();
    const b = L.latLngBounds(pts);
    const no = _map.latLngToContainerPoint(b.getNorthWest());
    const se = _map.latLngToContainerPoint(b.getSouthEast());
    if (se.x - no.x > taille.x - bord - 2 * marge || se.y - no.y > taille.y - 2 * marge) { _cadrerPlan(); return; }
    const dx = (no.x + se.x) / 2 - (bord + (taille.x - bord) / 2);
    const dy = (no.y + se.y) / 2 - taille.y / 2;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) _map.panBy([dx, dy]);
}
if (typeof window !== 'undefined') {
    window.addEventListener('map-route-panel-ouvert', _centrerPlan);
    window.addEventListener('map-route-panel-ferme', _centrerPlan);
    window.addEventListener('map-fullscreen-changed', (e) => {
        if (!e.detail?.on) return;
        // Après les invalidateSize de _toggleMapFullscreen : la taille de la carte est alors à jour.
        setTimeout(() => {
            if (document.getElementById('regional-map-panel')?.classList.contains('mrp-ouvert')) _centrerPlan();
        }, 400);
    });
}

function _mountFitPlanButton(bar) {
    const isFr = state.lang === 'fr';
    const group = document.createElement('div');
    group.className = 'precip-control-group';
    group.innerHTML = `
        <button class="precip-toggle map-fitplan-btn" title="${isFr ? 'Cadrer et zoomer sur le plan de vol courant' : 'Fit and zoom to the current flight plan'}">
            <i data-lucide="focus" style="width:14px;height:14px;"></i>
            <span>${isFr ? 'Cadrer plan' : 'Fit plan'}</span>
        </button>`;
    bar.appendChild(group);
    if (window.lucide) window.lucide.createIcons({ root: group });
    group.querySelector('.map-fitplan-btn')?.addEventListener('click', () => {
        if (_cadrerPlan()) return;
        let hint = document.getElementById('fitplan-hint');
        if (!hint) {
            hint = document.createElement('div');
            hint.id = 'fitplan-hint';
            hint.className = 'wp-insert-hint';
            document.getElementById('regional-map-body')?.appendChild(hint);
        }
        hint.textContent = isFr ? 'Aucun plan de vol actif — saisissez une destination' : 'No active flight plan — enter a destination';
        hint.hidden = false;
        clearTimeout(hint._t);
        hint._t = setTimeout(() => { hint.hidden = true; }, 1800);
    });
}
function _wireFreeWaypointShortcuts() {
    _map.on('contextmenu', (e) => {
        _dropFreeWaypoint(e.latlng);
    });
}
let _neighborMoveDebounce = null;
let _lastNeighborsBbox = null;
const NEIGHBOR_MAX_SPAN = 6;

function _viewBboxCapped(b) {
    let s = b.getSouth(), w = b.getWest(), n = b.getNorth(), e = b.getEast();
    const cLat = (s + n) / 2, cLon = (w + e) / 2;
    if (n - s > NEIGHBOR_MAX_SPAN) { s = cLat - NEIGHBOR_MAX_SPAN / 2; n = cLat + NEIGHBOR_MAX_SPAN / 2; }
    if (e - w > NEIGHBOR_MAX_SPAN) { w = cLon - NEIGHBOR_MAX_SPAN / 2; e = cLon + NEIGHBOR_MAX_SPAN / 2; }
    return { minLat: s, minLon: w, maxLat: n, maxLon: e };
}

function _onMapMovedForNeighbors() {
    if (!_map) return;
    clearTimeout(_neighborMoveDebounce);
    _neighborMoveDebounce = setTimeout(() => {
        const bb = _viewBboxCapped(_map.getBounds());
        if (_lastNeighborsBbox
            && _lastNeighborsBbox.minLat <= bb.minLat + 0.05
            && _lastNeighborsBbox.minLon <= bb.minLon + 0.05
            && _lastNeighborsBbox.maxLat >= bb.maxLat - 0.05
            && _lastNeighborsBbox.maxLon >= bb.maxLon - 0.05) return;
        _loadNeighborCategories(bb.minLat, bb.minLon, bb.maxLat, bb.maxLon);
    }, 600);
}

async function _loadNeighborCategories(minLat, minLon, maxLat, maxLon) {
    const setLoading = (on) => {
        let el = document.getElementById('neighbors-loading');
        if (on && !el) {
            el = document.createElement('div');
            el.id = 'neighbors-loading';
            el.className = 'neighbors-loading';
            const isFr = state.lang === 'fr';
            el.innerHTML = `<i data-lucide="loader-2" style="width:14px;height:14px;"></i>
                <span>${isFr ? 'Météo des terrains…' : 'Airfield weather…'}</span>`;
            document.getElementById('regional-map-body')?.appendChild(el);
            if (window.lucide) window.lucide.createIcons({ root: el });
        }
        if (el) el.style.display = on ? 'flex' : 'none';
    };
    setLoading(true);
    try {
        _lastNeighborsBbox = { minLat, minLon, maxLat, maxLon };
        const localAirports = getAirportsInBbox(minLat, minLon, maxLat, maxLon);
        // Une seule requête : les METAR de la zone, positions des stations comprises
        const metarUrl = `https://aviationweather.gov/api/data/metar?bbox=${bboxAwc(minLat, minLon, maxLat, maxLon)}&format=json`;
        const metars = await fetchAvecRelais(metarUrl, 'json', 240);
        const metarByCode = {};
        const stationPos = {};
        if (Array.isArray(metars)) {
            metars.forEach(m => {
                const code = m.icaoId || m.stationId;
                if (!code || !/^[A-Z][A-Z0-9]{3}$/.test(code)) return;
                metarByCode[code] = m.rawOb || m.rawMetar || m.rawText || '';
                if (typeof m.lat === 'number' && typeof m.lon === 'number') stationPos[code] = { lat: m.lat, lon: m.lon };
            });
        }
        _metarByIcao = { ..._metarByIcao, ...metarByCode };
        _stationPosByIcao = { ..._stationPosByIcao, ...stationPos };
        const emitters = Object.keys(_metarByIcao)
            .map(code => {
                const p = _stationPosByIcao[code] || getAirportByICAO(code);
                return (p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) ? { code, lat: p.lat, lon: p.lon } : null;
            })
            .filter(Boolean);
        localAirports.forEach(a => {
            if (a.icao === _currentIcao) return;
            if (_displayedNeighborsIcao.has(a.icao)) return;
            const pos = stationPos[a.icao] || { lat: a.lat, lon: a.lon };
            const raw = metarByCode[a.icao] ?? _metarByIcao[a.icao] ?? null;
            if (raw) {
                const cat = _categoryFromMetar(raw);
                if (cat) {
                    _addAirportMarker(pos.lat, pos.lon, a.icao, a.name, cat, false, raw);
                    _displayedNeighborsIcao.add(a.icao);
                    return;
                }
            }
            if (emitters.length > 0) {
                let best = null;
                for (const s of emitters) {
                    const d = greatCircleDistanceNm(pos.lat, pos.lon, s.lat, s.lon);
                    if (!best || d < best.d) best = { s, d };
                }
                const subRaw = _metarByIcao[best.s.code];
                const cat = _categoryFromMetar(subRaw);
                _addAirportMarker(pos.lat, pos.lon, a.icao, a.name, cat, false, subRaw, { from: best.s.code, distNm: Math.round(best.d) });
                _displayedNeighborsIcao.add(a.icao);
                return;
            }
            _addAirportMarker(pos.lat, pos.lon, a.icao, a.name, null, false, raw);
            _displayedNeighborsIcao.add(a.icao);
        });
        if (Object.keys(metarByCode).length === 0 && localAirports.length > 1) _nouvelEssaiVoisins(minLat, minLon, maxLat, maxLon);
    } catch (e) {
        console.warn('Neighbor categories load failed:', e);
        _nouvelEssaiVoisins(minLat, minLon, maxLat, maxLon);
    } finally {
        setLoading(false);
    }
}
let _neighborRetryDone = false;
// Une seule nouvelle tentative, 4 s plus tard, après avoir retiré les pastilles grises posées faute de METAR.
function _nouvelEssaiVoisins(minLat, minLon, maxLat, maxLon) {
    if (_neighborRetryDone) return;
    _neighborRetryDone = true;
    console.warn('[voisins] Aucun METAR récupéré — nouvelle tentative dans 4 s');
    setTimeout(() => {
        _clearNeighborMarkers();
        _loadNeighborCategories(minLat, minLon, maxLat, maxLon).finally(() => { _neighborRetryDone = false; });
    }, 4000);
}
// Pastilles des terrains voisins rafraîchies toutes les 10 min : une carte ouverte depuis deux heures
// montrait des METAR anciens (audit du 06/12/2026).
const VOISINS_RAFRAICHIR_MS = 10 * 60 * 1000;
// Carte masquée (onglet ou volet fermé) : pas de requête. Les anciennes pastilles restent affichées jusqu'à
// l'arrivée des nouvelles, au lieu de disparaître pendant le chargement (revue du 06/12/2026).
setInterval(() => {
    if (!_map || !_lastNeighborsBbox || document.hidden) return;
    if (!_map.getContainer()?.offsetParent) return;
    const b = _lastNeighborsBbox;
    const anciensMarqueurs = _neighborMarkers;
    const anciennesPistes = _neighborRunwayLayer?.getLayers() || [];
    _neighborMarkers = [];
    _displayedNeighborsIcao.clear();
    _metarByIcao = {};
    _stationPosByIcao = {};
    _loadNeighborCategories(b.minLat, b.minLon, b.maxLat, b.maxLon).finally(() => {
        anciensMarqueurs.forEach(_retirerMarqueur);
        anciennesPistes.forEach(l => _neighborRunwayLayer?.removeLayer(l));
    });
}, VOISINS_RAFRAICHIR_MS)?.unref?.();

const _catLibelle = (c) => (c === 'NONE' ? (state.lang === 'fr' ? 'METAR incomplet' : 'Incomplete METAR') : c);
function _categoryFromMetar(raw) {
    // Visibilité ou plafond absents : pastille grise (« NONE »), jamais VMC.
    return metarCategorie(raw, null);
}

const CAT_PIN_COLORS = CAT_COLORS;
const _decodeMetarForPopup = metarPopupDonnees;
const _oaciSymMarkers = new Set();
function _updateAirportSymByZoom() {
    if (!_map) return;
    const z = _map.getZoom();
    const sizeCls = z <= 7 ? 's7' : (z === 8 ? 's8' : '');
    const olives = z <= 6;
    document.querySelectorAll('.oaci-sym').forEach((el) => {
        el.classList.toggle('s7', sizeCls === 's7');
        el.classList.toggle('s8', sizeCls === 's8');
        el.style.display = olives ? 'none' : '';
    });
    for (const m of _oaciSymMarkers) {
        if (!m?.oaciIcon) continue;
        if (olives) {
            m.oaciIcon.setOpacity(0);
            m.setStyle({ fill: true, fillOpacity: 0.85, radius: 8, weight: 1.5, color: '#fff', fillColor: m.oaciColor || '#94A3B8' });
        } else {
            const r = sizeCls === 's7' ? 10.2 : (sizeCls === 's8' ? 11.9 : 17);
            const wgt = sizeCls === 's7' ? 2 : (sizeCls === 's8' ? 2.5 : 3.5);
            m.oaciIcon.setOpacity(1);
            // Style carte OACI : dès que l'étiquette s'affiche, la météo passe dans son cartouche et l'anneau
            // coloré disparaît. Le terrain chargé garde son halo ambre.
            const anneau = m.isCurrent || z < OACI_LABEL_MIN_ZOOM ? 1 : 0;
            m.setStyle({ fill: false, radius: r, weight: wgt, color: m.oaciColor || '#FBBF24', opacity: anneau });
        }
    }
    _applyVacCircuitMask();
}

function _applyAirportSymbol(marker, lat, lon, icao, sym) {
    if (!_map) return;
    const apt = getAirportByICAO(icao);
    const bearing = oaciRunwayBearing(icao, null, apt);
    const svg = oaciSymbolSvg(sym.icon, bearing, oaciLongueurPisteDur(icao, null, apt));
    if (!svg) return;
    const icon = L.divIcon({
        className: 'oaci-sym',
        html: svg,
        iconSize: [OACI_SYMBOL_SIZE, OACI_SYMBOL_SIZE],
        iconAnchor: [OACI_SYMBOL_SIZE / 2, OACI_SYMBOL_SIZE / 2],
    });
    _oaciSymMarkers.add(marker);
    marker.oaciSymIcon = sym.icon;
    if (marker.oaciIcon) {
        marker.oaciIcon.setIcon(icon);
    } else {
        marker.oaciIcon = L.marker([lat, lon], {
            interactive: false,
            keyboard: false,
            icon,
        }).addTo(_map);
    }
    _updateAirportSymByZoom();
}
// Terrain étranger : openAIP (mis en cache par openaip.js) complète ce que data/airports.json
// ignore, le statut militaire, fermé ou hélistation. Le revêtement reste celui de la fiche locale.
async function _enrichForeignSymbolOa(marker, lat, lon, icao) {
    const code = String(icao || '').toUpperCase();
    try {
        const { fetchAirportByIcao } = await import('./openaip.js');
        const oa = await fetchAirportByIcao(code);
        if (!oa || typeof oa.military === 'undefined' || !_map?.hasLayer(marker)) return;
        const sym = classifyForeignSymbolOa(oa);
        if (!sym || !/^(militaire|desaffecte|civil-helistation)/.test(sym.icon)) return;
        if (marker.oaciSymIcon === sym.icon) return;
        marker.setStyle({ fill: false, radius: 17, weight: 3.5, color: marker.oaciColor });
        _applyAirportSymbol(marker, lat, lon, code, sym);
        const info = marker.oaciLabel ? _oaciLabelMarkers.get(marker.oaciLabel) : null;
        if (info) {
            info.sym = sym;
            _renderOaciLabel(marker.oaciLabel, info);
        }
    } catch {  }
}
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
function _oaciRole(icao, isCurrent) {
    if (typeof document === 'undefined' || !document.body.classList.contains('mode-nav')) return null;
    const dest = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase();
    if (isCurrent) return /^[A-Z][A-Z0-9]{3}$/.test(dest) ? 'dep' : null;
    return dest && dest === String(icao || '').toUpperCase() ? 'arr' : null;
}
function _renderOaciLabel(mk, info) {
    const el = mk?.getElement();
    if (!el) return;
    const tags = { role: _oaciRole(info.icao, info.isCurrent), meteo: info.meteo ?? null };
    el.innerHTML = _oaciLabelHtml(info.icao, info.name, null, info.sym, tags);
}
function _refreshOaciRoles() {
    for (const [mk, info] of _oaciLabelMarkers) _renderOaciLabel(mk, info);
    _updateOaciLabelOffsets();
}

function _addOaciLabel(lat, lon, icao, name, sym = null, extra = {}) {
    if (!_map) return null;
    // Étiquette d'un terrain voisin cliquable : elle ouvre la même fiche que le symbole (cartouche météo compris).
    const marker = L.marker([lat, lon], {
        interactive: !extra.isCurrent,
        keyboard: false,
        icon: L.divIcon({
            className: 'oaci-label',
            iconSize: null,
            iconAnchor: [0, 0],
        }),
    }).addTo(_map);
    const info = { icao, name, sym, isCurrent: !!extra.isCurrent, meteo: extra.meteo ?? null };
    _oaciLabelMarkers.set(marker, info);
    _renderOaciLabel(marker, info);
    return marker;
}

function _removeOaciLabel(marker) {
    if (!marker) return;
    _oaciLabelMarkers.delete(marker);
    _map?.removeLayer(marker);
}

function _removeAirportDecor(m) {
    _removeOaciLabel(m?.oaciLabel);
    if (m?.oaciIcon) { _map?.removeLayer(m.oaciIcon); m.oaciIcon = null; }
}
function _oaciBaseOffset(zoom) {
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

function _updateOaciLabelVisibility() {
    if (!_map) return;
    const z = _map.getZoom();
    const cont = _map.getContainer();
    cont.classList.toggle('hide-oaci-labels', z < OACI_LABEL_MIN_ZOOM);
    cont.classList.toggle('hide-oaci-names', z < OACI_NAME_MIN_ZOOM);
    const base = _oaciBaseOffset(z) + 'px';
    cont.style.setProperty('--oaci-dx', base);
    cont.style.setProperty('--oaci-dy', base);
    _updateOaciLabelOffsets();
}
function _updateOaciLabelOffsets() {
    if (!_map) return;
    const z = _map.getZoom();
    const base = _oaciBaseOffset(z);
    const MARGIN = 15;
    const marqueurs = [_airportMarkers[0], ..._neighborMarkers].filter(m => m?.oaciLabel);
    const aGauche = _oaciEtiquettesAGauche(marqueurs.map(m => {
        const ll = m.getLatLng();
        return { id: m, lat: ll.lat, lon: ll.lng };
    }));
    const apply = (marker, pts) => {
        const inner = marker?.oaciLabel?.getElement()?.querySelector('.oaci-in');
        if (!inner) return;
        const gauche = aGauche.has(marker);
        if (z < RUNWAY_MIN_ZOOM || !pts || !pts.length) {
            inner.style.left = gauche ? 'auto' : '';
            inner.style.right = gauche ? 'var(--oaci-dx, 50px)' : '';
            inner.style.bottom = '';
            return;
        }
        const pin = _map.latLngToContainerPoint(marker.getLatLng());
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        pts.forEach(pt => {
            const p = _map.latLngToContainerPoint(pt);
            minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
            minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
        });
        if (gauche) {
            inner.style.left = 'auto';
            inner.style.right = Math.max(base, Math.round(pin.x - minX) + MARGIN) + 'px';
        } else {
            inner.style.right = '';
            inner.style.left = Math.max(base, Math.round(maxX - pin.x) + MARGIN) + 'px';
        }
        inner.style.bottom = Math.max(base, Math.round(pin.y - minY) + MARGIN) + 'px';
    };
    apply(_airportMarkers[0], _currentRunwayPts);
    _neighborMarkers.forEach(m => apply(m, m.oaciRunwayPts));
}

function _addAirportMarker(lat, lon, icao, name, cat, isCurrent, rawMetar = null, sub = null) {
    if (!_map) return;
    const color = isCurrent ? '#FBBF24' : (cat && !sub ? CAT_PIN_COLORS[cat.cat] || '#94A3B8' : '#94A3B8');
    const radius = isCurrent ? 10 : 7;
    const sym = classifyOaciSymbol(icao, null, null, getAirportByICAO(icao));

    const marker = L.circleMarker([lat, lon], {
        radius: sym ? 17 : radius,
        fillColor: color,
        fill: !sym,
        color: sym ? color : '#fff',
        weight: sym ? 3.5 : (isCurrent ? 3 : 1.5),
        opacity: 1,
        fillOpacity: 0.85,
    }).addTo(_map);
    marker.icao = String(icao || '').toUpperCase();
    marker.isCurrent = !!isCurrent;

    marker.oaciColor = color;
    if (sym) _applyAirportSymbol(marker, lat, lon, icao, sym);
    if (!/^LF/i.test(marker.icao)) _enrichForeignSymbolOa(marker, lat, lon, marker.icao);
    // Zone de clic à la taille du symbole OACI (30 px), au-dessus des étiquettes voisines.
    const hitPx = sym ? OACI_SYMBOL_SIZE : 24;
    const hit = L.marker([lat, lon], {
        interactive: true,
        keyboard: false,
        zIndexOffset: 1000,
        icon: L.divIcon({ className: 'pin-hit', iconSize: [hitPx, hitPx], iconAnchor: [hitPx / 2, hitPx / 2] }),
    }).addTo(_map);
    // Zone de clic de 24 px minimum et nommée (WCAG 2.5.8 et 4.1.2 ; E-02, audit 09/11).
    hit.getElement()?.setAttribute('aria-label', name ? `${icao} ${name}` : icao);
    // Le terrain chargé garde son halo ambre, sans cartouche météo : sa météo est dans le panneau.
    // Sans METAR propre (aucun, ou emprunté à une station voisine) : pas de cartouche, la carte reste lisible.
    const meteo = (isCurrent || !cat || sub) ? null : (cat.cat || 'NONE');
    marker.oaciLabel = _addOaciLabel(lat, lon, icao, name, sym, { isCurrent, meteo });
    if (!isCurrent && _neighborRunwayLayer) {
        const apt = getAirportByICAO(icao);
        (async () => {
            let rws = [];
            try {
                const thr = await getRunwayThresholds(icao);
                rws = thr
                    .filter(rw => isFinite(rw.lat) && isFinite(rw.lon) && isFinite(rw.lat2) && isFinite(rw.lon2))
                    .map(rw => ({ endA: [rw.lat, rw.lon], endB: [rw.lat2, rw.lon2], desigAtEndA: rw.desig, desigAtEndB: rw.desig2 }));
            } catch {  }
            if (!rws.length && !bePistesSansPosition(icao)) rws = apt ? _computeRunwaysFromCentroid(lat, lon, apt) : [];
            if (!rws.length || !_neighborRunwayLayer) return;
            marker.oaciRunwayPts = rws.flatMap(rw => [rw.endA, rw.endB]);
            rws.forEach(rw => {
                const rwColor = _runwayColorForSurface(
                    _resolveRunwaySurface(apt, rw.desigAtEndB) || _resolveRunwaySurface(apt, rw.desigAtEndA));
                const pl1 = L.polyline([rw.endA, rw.endB], { color: rwColor, weight: 3, opacity: .85, lineCap: 'round' }).addTo(_neighborRunwayLayer);
                const pl2 = L.polyline([rw.endA, rw.endB], { color: '#1E293B', weight: 1.5, opacity: .95, lineCap: 'round', dashArray: '8,6' }).addTo(_neighborRunwayLayer);
                pl1.icao = pl2.icao = icao;
            });
            _updateOaciLabelOffsets();
        })();
    }

    const label = isCurrent
        ? `<strong>${escapeHtml(icao)}</strong>${name ? ' — ' + escapeHtml(name) : ''}<br><em>${state.lang === 'fr' ? 'Terrain courant' : 'Current airport'}</em>`
        : (cat && !sub)
            ? `<strong>${escapeHtml(icao)}</strong>${name ? ' — ' + escapeHtml(name) : ''}<br><span style="color:${color};font-weight:700;">${_catLibelle(cat.cat)}</span>`
            : `<strong>${escapeHtml(icao)}</strong>${name ? ' — ' + escapeHtml(name) : ''}<br><span style="color:#94A3B8;font-weight:700;">${state.lang === 'fr' ? 'Sans METAR' : 'No METAR'}</span>`;

    hit.bindTooltip(label, { permanent: false, direction: 'top' });
    if (isCurrent) { _currentAptMarker = marker; _applyVacCircuitMask(); }
    if (!isCurrent) {
        const isFr = state.lang === 'fr';
        const isNav = document.body.classList.contains('mode-nav');
        const toInputVal = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase();
        const hasDest = isNav && /^[A-Z][A-Z0-9]{3}$/.test(toInputVal) && toInputVal !== icao.toUpperCase();
        const ic = `data-icao="${escapeHtml(icao)}"`;
        const boutons = [
            boutonEtiquette(isNav ? (isFr ? 'Définir comme départ' : 'Set as departure') : (isFr ? 'Charger ce terrain' : 'Load this airport'), {
                classe: `mp-load-btn${isNav ? ' mp-dep-btn' : ''}`, principal: true, attrs: ic,
                titre: isNav ? (isFr ? 'Charge la météo de ce terrain et en fait le départ de la navigation' : 'Loads this airfield&#39;s weather and makes it the navigation departure') : (isFr ? 'Charger ce terrain' : 'Load this airport'),
            }),
            isNav ? boutonEtiquette(isFr ? 'Définir comme destination' : 'Set as destination', { classe: 'mp-dest-btn', attrs: ic, titre: isFr ? 'Définir ce terrain comme destination de la navigation' : 'Set this airfield as the navigation destination' }) : '',
            hasDest ? boutonEtiquette('+ Waypoint', { classe: 'mp-waypoint-btn', attrs: ic, titre: isFr ? 'Ajouter ce terrain comme waypoint intermédiaire du plan de navigation' : 'Add this airfield as a waypoint to the flight plan' }) : '',
            hasDest ? boutonEtiquette(isFr ? '+ Étape (posé)' : '+ Stopover', { classe: 'mp-stop-btn', attrs: ic, titre: isFr ? 'Ajouter ce terrain comme étape posée : atterrissage pris en compte dans le profil, le carburant (roulage + intégration) et le centrage' : 'Add this airfield as a full-stop landing: counted in the profile, fuel (taxi + integration) and weight & balance' }) : '',
            boutonEtiquette(isFr ? 'Carte VAC' : 'VAC chart', { classe: 'mp-vac-btn', attrs: `${ic} style="display:none;"`, titre: isFr ? 'Ouvrir la carte VAC (Atterrissage à vue) de ce terrain' : 'Open the VAC chart of this airfield' }),
        ];
        const nomTerrain = name ? escapeHtml(name) : '';

        if (rawMetar) {
            const dec = _decodeMetarForPopup(rawMetar);
            const catColor = cat ? (CAT_PIN_COLORS[cat.cat] || '#94A3B8') : '#94A3B8';
            const obs = String(rawMetar).match(/\b(\d{2})(\d{2})(\d{2})Z\b/);
            const rows = dec ? [
                ...(sub ? [[isFr ? 'Météo de' : 'Weather from', `${sub.from} · ${sub.distNm} NM`]] : []),
                [isFr ? 'Observé' : 'Observed', obs ? `${obs[1]} · ${obs[2]}:${obs[3]} Z` : null],
                [isFr ? 'Vent' : 'Wind', dec.wind],
                [isFr ? 'Visi' : 'Vis', dec.visi],
                [isFr ? 'Plafond' : 'Ceiling', dec.ceiling],
                ['T/Td', (dec.temp || dec.dew) ? `${dec.temp ?? '—'} / ${dec.dew ?? '—'}` : null],
                ['QNH', dec.qnh],
            ] : (sub ? [[isFr ? 'Météo de' : 'Weather from', `${sub.from} · ${sub.distNm} NM`]] : []);
            hit.bindPopup(etiquetteHtml({
                couleur: catColor, type: `${isFr ? 'Terrain' : 'Airfield'}${cat ? ' · ' + _catLibelle(cat.cat) : ''}`,
                nom: `${escapeHtml(icao)}${sub ? '*' : ''}`, sousNom: nomTerrain,
                lignes: rows.filter(([, v]) => v).map(([k, v]) => [k, escapeHtml(v)]),
                brut: escapeHtml(rawMetar), boutons,
            }), { maxWidth: 300, className: CLASSE_POPUP, keepInView: true });
        } else {
            hit.bindPopup(etiquetteHtml({
                couleur: '#94A3B8', type: `${isFr ? 'Terrain' : 'Airfield'} · ${isFr ? 'sans METAR' : 'no METAR'}`,
                nom: escapeHtml(icao), sousNom: nomTerrain, boutons,
            }), { maxWidth: 300, className: CLASSE_POPUP, keepInView: true });
        }
    }
    if (!isCurrent) {
        hit.on('contextmenu', (e) => {
            L.DomEvent.stopPropagation(e);
            const toInputVal = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase();
            const isNav = document.body.classList.contains('mode-nav');
            const hasDest = isNav && /^[A-Z][A-Z0-9]{3}$/.test(toInputVal) && toInputVal !== icao.toUpperCase();
            if (hasDest) {
                document.dispatchEvent(new CustomEvent('add-waypoint', { detail: { icao } }));
            } else {
                hit.openPopup();
            }
        });
    }

    marker.hit = hit;
    if (!isCurrent && marker.oaciLabel) {
        marker.oaciLabel.on('click', (e) => { L.DomEvent.stopPropagation(e); hit.openPopup(); });
        marker.oaciLabel.on('contextmenu', (e) => hit.fire('contextmenu', e));
    }
    if (isCurrent) _airportMarkers.push(marker);
    else _neighborMarkers.push(marker);
    _updateOaciLabelOffsets();
}

// Symbole, zone de clic et anneau retirés ensemble, et sortis de la liste restylée au zoom : une infobulle
// « Terrain courant » ou un anneau VMC d'un chargement précédent restait sur la carte (audit du 06/12/2026).
function _retirerMarqueur(m) {
    _removeAirportDecor(m);
    if (m?.hit) _map.removeLayer(m.hit);
    _map.removeLayer(m);
    _oaciSymMarkers.delete(m);
}
function _clearAirportMarkers() {
    _airportMarkers.forEach(_retirerMarqueur);
    _airportMarkers = [];
    _currentRunwayPts = null;
}
function _clearHitMarkers(arr) { arr.forEach(m => _map.removeLayer(m)); }

function _clearNeighborMarkers() {
    _neighborMarkers.forEach(_retirerMarqueur);
    _neighborMarkers = [];
    _neighborRunwayLayer?.clearLayers();
    _displayedNeighborsIcao.clear();
    _metarByIcao = {};
    _stationPosByIcao = {};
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

async function _drawRunways(lat, lon, apt) {
    if (!_map || !_runwayLayer) return;
    _runwayLayer.clearLayers();
    _currentRunwayPts = null;
    _currentDesignators = [];
    if (!apt) return;

    const realThresholds = await getRunwayThresholds(_currentIcao);
    let drawn = [];

    if (realThresholds.length > 0) {
        drawn = realThresholds
            .filter(rw => isFinite(rw.lat) && isFinite(rw.lon) &&
                          isFinite(rw.lat2) && isFinite(rw.lon2))
            .map(rw => ({
                endA: [rw.lat, rw.lon],
                endB: [rw.lat2, rw.lon2],
                desigAtEndA: rw.desig,
                desigAtEndB: rw.desig2,
            }));
    }

    // Pistes publiées par l'AIP belge sans coordonnées de seuil (EBSH) : aucun croquis inventé autour de l'ARP.
    if (drawn.length === 0 && !bePistesSansPosition(_currentIcao)) {
        drawn = _computeRunwaysFromCentroid(lat, lon, apt);
    }

    if (drawn.length === 0) return;
    _currentRunwayPts = drawn.flatMap(rw => [rw.endA, rw.endB]);

    drawn.forEach(rw => {
        const surfaceCode = _resolveRunwaySurface(apt, rw.desigAtEndB) || _resolveRunwaySurface(apt, rw.desigAtEndA);
        const rwColor = _runwayColorForSurface(surfaceCode);

        L.polyline([rw.endA, rw.endB], {
            color: rwColor, weight: 5, opacity: 0.9, lineCap: 'round',
        }).addTo(_runwayLayer);
        L.polyline([rw.endA, rw.endB], {
            color: '#1E293B', weight: 2.5, opacity: 1, lineCap: 'round', dashArray: '10,8',
        }).addTo(_runwayLayer);

        const mkIcon = txt => L.divIcon({
            className: 'runway-designator',
            html: `<span>${escapeHtml(txt)}</span>`,
            iconSize: [26, 14], iconAnchor: [13, 7],
        });
        if (rw.desigAtEndA) _currentDesignators.push({ end: rw.endA, mk: L.marker(rw.endA, { icon: mkIcon(rw.desigAtEndA) }).addTo(_runwayLayer) });
        if (rw.desigAtEndB) _currentDesignators.push({ end: rw.endB, mk: L.marker(rw.endB, { icon: mkIcon(rw.desigAtEndB) }).addTo(_runwayLayer) });
    });

    _updateRunwayVisibility();
    _updateOaciLabelOffsets();
    _updateRunwayDesignatorVisibility();
}
function _updateRunwayDesignatorVisibility() {
    if (!_map) return;
    const pts = (Array.isArray(window.__routePts) ? window.__routePts : [])
        .map(p => _map.latLngToContainerPoint(p));
    const segs = [];
    for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i], pts[i + 1]]);
    const nearRoute = (pt) => {
        for (const [a, b] of segs) {
            const dx = b.x - a.x, dy = b.y - a.y;
            const l2 = dx * dx + dy * dy || 1;
            const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / l2));
            if (Math.hypot(pt.x - a.x - t * dx, pt.y - a.y - t * dy) <= 16) return true;
        }
        return false;
    };
    for (const d of _currentDesignators) {
        if (_vacCircuitShown()) { d.mk.setOpacity(0); continue; }
        d.mk.setOpacity(segs.length && nearRoute(_map.latLngToContainerPoint(d.end)) ? 0 : 1);
    }
}

function _computeRunwaysFromCentroid(lat, lon, apt) {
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

function _updateRunwayVisibility() {
    if (!_map || !_runwayLayer) return;
    const show = _map.getZoom() >= RUNWAY_MIN_ZOOM && !_vacCircuitShown();
    if (show && !_map.hasLayer(_runwayLayer)) _runwayLayer.addTo(_map);
    else if (!show && _map.hasLayer(_runwayLayer)) _map.removeLayer(_runwayLayer);
    if (_neighborRunwayLayer) {
        if (show && !_map.hasLayer(_neighborRunwayLayer)) _neighborRunwayLayer.addTo(_map);
        else if (!show && _map.hasLayer(_neighborRunwayLayer)) _map.removeLayer(_neighborRunwayLayer);
    }
}
let _vacCircuitOn = false;
let _currentAptMarker = null;
function _vacCircuitShown() {
    return _vacCircuitOn && _map && _map.getZoom() >= RUNWAY_MIN_ZOOM;
}
function _applyVacCircuitMask() {
    if (!_map) return;
    _updateRunwayVisibility();
    for (const d of _currentDesignators || []) d.mk?.setOpacity?.(_vacCircuitShown() ? 0 : 1);
    const on = _vacCircuitShown();
    const code = String(_currentIcao || '').toUpperCase();
    const cibles = [..._oaciSymMarkers, ..._airportMarkers, _currentAptMarker].filter(m =>
        m && String(m.icao || '').toUpperCase() === code);
    for (const m of cibles) {
        m.setOpacity?.(on ? 0 : 1);
        try { m.setStyle?.({ opacity: on ? 0 : 1 }); } catch { }
        m.oaciIcon?.setOpacity?.(on ? 0 : 1);
        m.oaciLabel?.setOpacity?.(on ? 0 : 1);
    }
}
