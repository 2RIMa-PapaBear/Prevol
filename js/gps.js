import { state } from './core.js';
import { poserTraduit, suivreLangue, surLangue } from './textes-langue.js';
import { chargerModule } from './bandeaux.js';
import { etiquetteHtml, CLASSE_POPUP } from './etiquette.js';
import { vrForType, chronoThresholdKt } from './aircraft-database.js';
import { getActiveAircraft } from './aircraft-fleet.js';
import { volSave, volAll, volDel, evenementsVols,volDurMs, volName, toGpx, toKml, toG1000Csv, deriveKinematics, flightVectorGeom, DERIVE_MAX_MS, capEtVitesse, suivreChrono } from './gps-vols.js';
import { readCurrentPlan, planPoints } from './flight-plan-io.js';
import { getRegisteredMap } from './map-registry.js';
import { demanderVerrou, etatVerrou, etatVoyant } from './wake-lock.js';

const ROT_OFFSET = -45;
const TRACE_MAX = 2000;
const TRACE_COLOR = '#FFFFFF';
const TRACE_CASING = '#1E293B';
const VECTOR_MAX_MIN = 5;
const VECTOR_MIN_MS = 5;
const VECTOR_EMA = 0.35;
let ftStartMs = chronoThresholdKt(55) / 1.94384;
let chronoUp = 0;
let chronoBelowT = null;
let chronoLastT = null;
let chronoTrou = null;
const VOL_MIN_MS = (typeof window !== 'undefined' && Number(window.__gpsVolMinMs)) || 300000;
const ROT_KEY = 'mt-gps-rotation';

const isFr = () => state && state.lang === 'fr';
const T = (fr = isFr()) => fr ? {
    title: 'Suivi de ma position GPS',
    titleStop: 'Suivi actif — cliquer pour arrêter',
    titleHttp: 'Nécessite la version HTTPS (miroir Pages)',
    recenter: 'Recentrer',
    recTitleFollow: 'Recentrage auto actif — cliquer pour recentrer sur ma position',
    recTitlePaused: 'Recentrage en pause (carte déplacée) — cliquer pour recentrer et reprendre',
    voyantLock: 'écran maintenu allumé',
    infoSpd: 'Vitesse sol', infoAlt: 'Altitude GPS', infoHdg: 'Route (vraie)',
    infoVol: 'Temps de vol', infoSuivi: 'Temps de suivi',
    infoAltNote: 'Altitude GPS (WGS84) — peut différer de l\'altitude baro.',
    voyantNoLock: 'ce navigateur ne peut pas garder l\'écran allumé : réglez la mise en veille de l\'appareil',
    voyantLibere: 'écran plus maintenu allumé par le système : touchez l\'écran pour le rallumer',
    chronoTrouDep: 'Décollage pendant une coupure du suivi GPS ({de}–{a}) : heure non proposée, saisissez-la sur le log.',
    chronoTrouArr: 'Atterrissage pendant une coupure du suivi GPS ({de}–{a}) : heure non proposée, saisissez-la sur le log.',
    errDenied: 'Position indisponible : autorisez la localisation de ce site dans votre navigateur (icône cadenas → Autorisations → Localisation).',
    errOther: 'Position GPS introuvable pour le moment — réessayez.',
    errStale: 'Fixations GPS trop espacées (plus de 10 s) : vitesse et cap momentanément indisponibles.',
    lastPos: 'Signal GPS perdu — dernière position il y a {age}',
    rotNord: 'Nord', rotRoute: 'Route',
    rotTitleNord: 'Orientation Nord en haut — cliquer pour Route en haut (la carte suit votre cap)',
    rotTitleRoute: 'Route en haut : la carte tourne avec votre cap — cliquer pour revenir Nord en haut',
    rotIndispo: 'Rotation non disponible',
    vols: 'Vols',
    volsTitle: 'Vols enregistrés sur ce portable (export GPX/KML/CSV G1000)',
    volsAucun: 'Aucun vol enregistré. Chaque session de suivi GPS est enregistrée automatiquement.',
    volsFermer: 'Fermer',
    volSuppr: 'Supprimer ce vol',
    volSupprConf: 'Supprimer ce vol ? Les points enregistrés seront perdus définitivement (exportez GPX/CSV avant si besoin).',
    volTrace: 'Afficher ou masquer la trace de ce vol sur la carte',
    volCsvTitle: 'CSV format G1000 (Garmin) — le mieux reconnu par les analyseurs de vols. Altitudes : hauteur GPS WGS84, environ 150 à 180 ft au-dessus de l\'altitude réelle en France',
    volsAnciensEffaces: 'Plus de 50 vols enregistrés : le plus ancien vient d\'être effacé. Exportez les vols à garder.',
    volSaveErr: 'Impossible d\'enregistrer le vol (stockage indisponible) — il reste exportable depuis cette page ouverte',
    volsStoreErr: 'Stockage des vols indisponible (navigation privée ?) — impossible de lire l\'historique',
    routePrevue: '(prévu)',
    dureeVol: 'vol',
    dureeSuivi: 'suivi',
} : {
    title: 'Track my GPS position',
    titleStop: 'Tracking active — click to stop',
    titleHttp: 'Requires the HTTPS version (Pages mirror)',
    recenter: 'Recenter',
    recTitleFollow: 'Auto-centering on — click to center on my position',
    recTitlePaused: 'Centering paused (map moved) — click to center and resume',
    voyantLock: 'screen kept on',
    infoSpd: 'Ground speed', infoAlt: 'GPS altitude', infoHdg: 'Track (true)',
    infoVol: 'Flight time', infoSuivi: 'Tracking time',
    infoAltNote: 'GPS altitude (WGS84) — may differ from baro altitude.',
    voyantNoLock: 'this browser cannot keep the screen on: adjust the device sleep setting',
    voyantLibere: 'screen no longer kept on by the system: touch the screen to turn it back on',
    chronoTrouDep: 'Takeoff during a GPS tracking gap ({de}–{a}): time not proposed, enter it on the log.',
    chronoTrouArr: 'Landing during a GPS tracking gap ({de}–{a}): time not proposed, enter it on the log.',
    errDenied: 'Position unavailable: allow location for this site in your browser (padlock icon → Permissions → Location).',
    errOther: 'GPS position not found right now — try again.',
    errStale: 'GPS fixes too far apart (over 10 s): speed and heading temporarily unavailable.',
    lastPos: 'GPS signal lost — last position {age} ago',
    rotNord: 'North', rotRoute: 'Track',
    rotTitleNord: 'North-up — click for Track-up (map follows your heading)',
    rotTitleRoute: 'Track-up: the map rotates with your heading — click to go back to North-up',
    rotIndispo: 'Rotation unavailable',
    vols: 'Flights',
    volsTitle: 'Flights recorded on this device (GPX/KML/G1000 CSV export)',
    volsAucun: 'No recorded flight yet. Each GPS tracking session is recorded automatically.',
    volsFermer: 'Close',
    volSuppr: 'Delete this flight',
    volSupprConf: 'Delete this flight? Recorded points will be lost for good (export GPX/CSV first if needed).',
    volTrace: 'Show or hide this flight\'s track on the map',
    volCsvTitle: 'G1000 (Garmin) CSV — best recognized by flight analyzers. Altitudes: WGS84 GPS height, about 150 to 180 ft above true altitude in France',
    volsAnciensEffaces: 'More than 50 flights recorded: the oldest one has just been deleted. Export the flights you want to keep.',
    volSaveErr: 'Flight cannot be saved (storage unavailable) — it remains exportable from this open page',
    volsStoreErr: 'Flight storage unavailable (private browsing?) — history cannot be read',
    routePrevue: '(planned)',
    dureeVol: 'flight',
    dureeSuivi: 'tracking',
};

function download(name, content, mime) {
    const b = new Blob([content], { type: mime });
    const u = URL.createObjectURL(b);
    const a = document.createElement('a');
    a.href = u; a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 2000);
}
function planeSvg(hdg) {
    return `<svg class="gps-plane-icon" xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 24 24"
        fill="#FFFFFF" stroke="#1E293B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"
        style="transform: rotate(${hdg + ROT_OFFSET}deg)">
        <path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>
    </svg>`;
}
const CSS = `
.gps-error {
    display: none; position: fixed; top: 150px; left: 10px; z-index: 4000; max-width: 380px;
    background: #450A0A; border: 1px solid #F87171; color: #FECACA; border-radius: 8px;
    font-size: var(--fs-legende); padding: 8px 10px;
}
.gps-error.on { display: block; }
.precip-toggle.gps-disabled { opacity: .45; cursor: not-allowed; }
.gps-plane-icon { filter: drop-shadow(0 1px 2px rgba(0, 0, 0, .8)); }
.leaflet-container .leaflet-tooltip.gps-stale-tip { background: #7F1D1D; border: 1px solid #F87171; color: #FEE2E2; font: 700 var(--fs-legende) 'DM Sans', sans-serif; white-space: normal; width: max-content; max-width: 170px; text-align: center; }
.leaflet-container .leaflet-tooltip.gps-stale-tip::before { border-top-color: #F87171 !important; }
.gps-vols-panel {
    display: none; position: fixed; top: 60px; left: 10px; z-index: 4000; width: min(420px, calc(100vw - 20px));
    max-height: 65vh; overflow: auto; background: rgba(2, 6, 23, .96); border: 1px solid #334155;
    border-radius: 10px; color: #E2E8F0; font-size: var(--fs-legende); box-shadow: 0 8px 24px rgba(0, 0, 0, .5);
}
.gps-vols-panel.on { display: block; }
.gps-vols-head { display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 9px 11px; border-bottom: 1px solid #334155; font-weight: 600; }
.gps-vols-close { background: none; border: none; color: #94A3B8; cursor: pointer; padding: 2px; display: flex; }
.gps-vols-list { padding: 6px 11px 10px; }
.gps-vol-row { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid #1E293B; }
.gps-vol-row:last-child { border-bottom: none; }
.gps-vol-date { flex: 1; min-width: 0; }
.gps-vol-date b { color: #F1F5F9; }
.gps-vol-meta { color: #94A3B8; font-size: var(--fs-legende); }
.gps-vol-btn { background: #1E293B; color: #E2E8F0; border: 1px solid #334155; border-radius: 6px;
    font-size: var(--fs-legende); padding: 3px 8px; cursor: pointer; white-space: nowrap; }
.gps-vol-btn:hover { background: #334155; }
.gps-vol-btn.active { background: #4C1D95; border-color: #A78BFA; color: #EDE9FE; }
.gps-vols-count { color: #FBBF24; font-weight: 600; margin-left: 2px; }
.gps-vols-count:empty { display: none; }
/* ---- Barre d'origine : deux rangées (style.css .map-layers-row), sans les
   boutons GPS — sécurité très petit écran : chaque rangée défile sans barre
   visible si elle ne tient pas, plutôt que de déborder. ---- */
.map-layers-bar .map-layers-row { overflow-x: auto; scrollbar-width: none; }
.map-layers-row::-webkit-scrollbar { display: none; }
.map-layers-bar .precip-control-group { flex: 0 0 auto; }
/* ---- Paquet d'icônes GPS flottant SUR la carte (demande pilote 08/09) ---- */
.gps-map-cluster {
    position: absolute; top: 10px; right: 10px; z-index: 1000;
    display: flex; flex-direction: column; gap: 6px;
}
.gps-map-btn {
    width: 38px; height: 38px; display: flex; align-items: center; justify-content: center;
    background: rgba(2, 6, 23, .88); color: #E2E8F0; border: 1px solid #334155; border-radius: 10px;
    cursor: pointer; position: relative; padding: 0;
}
.gps-map-btn:hover { background: #1E293B; }
.gps-map-btn.active { background: #1D4ED8; border-color: #60A5FA; color: #FFFFFF; }
.gps-map-btn.gps-disabled { opacity: .45; cursor: not-allowed; }
.gps-map-count {
    position: absolute; bottom: -4px; right: -4px; background: #FBBF24; color: #020617;
    font-size: var(--fs-legende); font-weight: 700; border-radius: 8px; padding: 0 4px; line-height: 14px;
}
.gps-map-count:empty { display: none; }
.gps-cluster-sep { height: 1px; background: #334155; margin: 4px 3px; }
.gps-vols-count { color: #FBBF24; font-weight: 600; margin-left: 2px; }
.gps-vols-count:empty { display: none; }
.gps-led { position: relative; }
.gps-led.on::after {
    content: ''; position: absolute; top: 4px; right: 5px; width: 7px; height: 7px; box-sizing: border-box;
    border-radius: 50%; background: #86EFAC; box-shadow: 0 0 6px #86EFAC;
}
/* Boutons de la carte toujours sombres (style.css) : couleurs fixes ; anneau creux = écran non maintenu. */
.gps-led.on.lock-perdu::after { background: transparent; border: 2px solid #FBBF24; box-shadow: 0 0 6px #FBBF24; }
.gps-vol-del { background: none; border: none; color: #94A3B8; cursor: pointer; padding: 3px; display: flex; }
.gps-vol-del:hover { color: #F87171; }
.gps-vols-empty { color: #94A3B8; padding: 10px 0; }
`;
let btn = null, recBtn = null, errBox = null, errTimer = null;
let rotBtn = null, volsBtn = null, volsCount = null, volsPanel = null;
let mode = 'off';
let watchId = null, verrouTenu = null;
let marker = null, circle = null, traceLine = null, traceCasing = null, trace = [];
let lastFix = null, lastFixT = 0, lastHdg = 0, haveHdg = false;
let lastAcc = 8;
let lastSpd = null, lastAltM = null;
let staleWarned = false;
// Perte du signal : au-delà de GPS_STALE_MS sans position, l'avion est grisé et l'âge de la dernière position affiché.
const GPS_STALE_MS = 10000;
let lastRecvT = 0, staleTimer = null;
let activeMap = null;
let rotationOn = false;
let curBearing = 0;
let curVol = null;
let panelOpen = false;
let gpsSaveTimer = null;
let replayLine = null, replayCasing = null, replayVolId = null;
let vectorCasing = null, vectorLine = null, vectorTicks = [];
let vecSpdEma = null;

function rotationWanted() { try { return localStorage.getItem(ROT_KEY) === '1'; } catch (e) { return false; } }
function rotationStore(v) { try { localStorage.setItem(ROT_KEY, v ? '1' : '0'); } catch (e) {  } }

// Panneaux propres au GPS, au-dessus de toutes les autres couches de la carte.
function gpsPane(map, nom) {
    if (!map.getPane(nom)) {
        const pane = map.createPane(nom);
        pane.style.zIndex = nom === 'gps-avion' ? 830 : 820;
        if (nom === 'gps-trace') pane.style.pointerEvents = 'none';
    }
    return nom;
}

function drawPlane(ll, hdg, accM) {
    if (!activeMap) return;
    const rel = hdg + curBearing;
    const icon = L.divIcon({ html: planeSvg(rel), className: '', iconSize: [30, 30], iconAnchor: [15, 15] });
    if (!marker) {
        const avion = gpsPane(activeMap, 'gps-avion');
        marker = L.marker(ll, { icon, zIndexOffset: 1000, interactive: true, pane: avion }).addTo(activeMap);
        marker.bindPopup(() => _volInfoHtml(), { closeButton: true, autoPan: false, className: CLASSE_POPUP, pane: avion });
        circle = L.circle(ll, {
            radius: accM, color: '#FFFFFF', weight: 1, opacity: .9,
            fillColor: '#FFFFFF', fillOpacity: .15, interactive: false,
            className: 'gps-acc-circle', pane: gpsPane(activeMap, 'gps-trace'),
        }).addTo(activeMap);
    } else {
        marker.setIcon(icon).setLatLng(ll);
        circle.setLatLng(ll).setRadius(accM);
    }
}

function _ageTxt(ms) {
    const s = Math.round(ms / 1000);
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}
function majFraicheur() {
    if (!marker || !lastRecvT) return;
    const age = Date.now() - lastRecvT;
    const perdu = age > GPS_STALE_MS;
    marker.setOpacity(perdu ? 0.4 : 1);
    circle?.setStyle({ opacity: perdu ? 0.3 : 0.9, fillOpacity: perdu ? 0.04 : 0.15 });
    if (perdu) {
        const txt = T().lastPos.replace('{age}', _ageTxt(age));
        if (marker.getTooltip()) marker.setTooltipContent(txt);
        else marker.bindTooltip(txt, { permanent: true, direction: 'top', offset: [0, -16], className: 'gps-stale-tip', pane: 'gps-avion' }).openTooltip();
    } else if (marker.getTooltip()) marker.unbindTooltip();
}

function clearMarker() {
    if (marker && activeMap) activeMap.removeLayer(marker);
    if (circle && activeMap) activeMap.removeLayer(circle);
    marker = null; circle = null;
}
function clearVector() {
    if (vectorCasing && activeMap) activeMap.removeLayer(vectorCasing);
    if (vectorLine && activeMap) activeMap.removeLayer(vectorLine);
    vectorTicks.forEach(t => { if (t && activeMap) activeMap.removeLayer(t); });
    vectorCasing = null; vectorLine = null; vectorTicks = [];
}
function updateVector() {
    if (!activeMap) return;
    const airborne = !!(curVol && curVol.flightStartT);
    const g = (airborne && haveHdg && vecSpdEma != null && vecSpdEma >= VECTOR_MIN_MS)
        ? flightVectorGeom(lastFix, lastHdg, vecSpdEma, VECTOR_MAX_MIN, 1) : null;
    if (!g) { clearVector(); return; }
    if (!vectorLine) {
        const pane = gpsPane(activeMap, 'gps-trace');
        vectorCasing = L.polyline([g.axis, ...g.ticks], {
            color: TRACE_CASING, weight: 6, opacity: .9, interactive: false, className: 'gps-vector-casing', pane,
        }).addTo(activeMap);
        vectorLine = L.polyline(g.axis, {
            color: TRACE_COLOR, weight: 3.5, opacity: .95, interactive: false, className: 'gps-vector-line', pane,
        }).addTo(activeMap);
        vectorTicks = g.ticks.map(seg => L.polyline(seg, {
            color: TRACE_COLOR, weight: 2.5, opacity: .95, interactive: false, className: 'gps-vector-tick', pane,
        }).addTo(activeMap));
    } else {
        vectorCasing.setLatLngs([g.axis, ...g.ticks]);
        vectorLine.setLatLngs(g.axis);
        vectorTicks.forEach((poly, i) => poly.setLatLngs(g.ticks[i]));
    }
}

function resetTrace() {
    trace = [];
    if (traceLine && activeMap) activeMap.removeLayer(traceLine);
    if (traceCasing && activeMap) activeMap.removeLayer(traceCasing);
    traceLine = null; traceCasing = null;
}

function appendTrace(ll) {
    trace.push(ll);
    if (trace.length > TRACE_MAX) trace = trace.filter((_, i) => i % 2 === 0);
    if (!traceLine) {
        const pane = gpsPane(activeMap, 'gps-trace');
        traceCasing = L.polyline(trace, { color: TRACE_CASING, weight: 8, opacity: .9, interactive: false, pane }).addTo(activeMap);
        traceLine = L.polyline(trace, { color: TRACE_COLOR, weight: 5, opacity: .95, interactive: false, className: 'gps-trace-path', pane }).addTo(activeMap);
    } else {
        traceCasing.setLatLngs(trace);
        traceLine.setLatLngs(trace);
    }
}

async function updateVolsCount() {
    if (!volsCount) return;
    try {
        const all = await volAll();
        volsCount.textContent = all.length ? String(all.length) : '';
    } catch { volsCount.textContent = ''; }
}
let volsSaveWarned = false;
let volsEffacesSignale = false;
async function saveVol(vol) {
    const ok = await volSave(vol, updateVolsCount, () => {
        if (volsEffacesSignale) return;
        volsEffacesSignale = true;
        showErr(T().volsAnciensEffaces);
    });
    if (!ok && !volsSaveWarned) {
        volsSaveWarned = true;
        showErr(T().volSaveErr);
    }
    return ok;
}
function updateBearing() {
    if (!rotationOn || !activeMap || !activeMap.setBearing || !haveHdg) return;
    const target = -lastHdg;
    const cur = activeMap.getBearing ? (activeMap.getBearing() || 0) : 0;
    const delta = ((target - cur + 540) % 360) - 180;
    activeMap.setBearing(cur + delta);
    curBearing = activeMap.getBearing ? (activeMap.getBearing() || 0) : (cur + delta);
    if (lastFix && marker) drawPlane(lastFix, lastHdg, lastAcc);
}
function setRotation(on) {
    rotationOn = on;
    rotationStore(on);
    if (!on && activeMap && activeMap.setBearing) { activeMap.setBearing(0); curBearing = 0; }
    if (lastFix && marker) drawPlane(lastFix, lastHdg, lastAcc);
    renderRot();
}
function renderRot() {
    if (!rotBtn) return;
    const t = T();
    rotBtn.classList.toggle('active', rotationOn);
    rotBtn.innerHTML = '<i data-lucide="compass" style="width:20px;height:20px;"></i>';
    rotBtn.title = rotationOn ? t.rotTitleRoute : t.rotTitleNord;
    if (window.lucide) window.lucide.createIcons({ root: rotBtn });
}
function replayMap() { return getRegisteredMap() || activeMap; }
function resetReplay() {
    const map = replayMap();
    if (replayLine && map) map.removeLayer(replayLine);
    if (replayCasing && map) map.removeLayer(replayCasing);
    replayLine = null; replayCasing = null; replayVolId = null;
}
function toggleReplay(v) {
    const map = replayMap();
    if (!map) return;
    if (replayVolId === v.id) { resetReplay(); return; }
    resetReplay();
    const precis = v.pts.filter(p => !(p.acc > 150));
    const replayPts = (precis.length >= 2 ? precis : v.pts).map(p => [p.lat, p.lon]);
    const pane = gpsPane(map, 'gps-trace');
    const trait = { interactive: false, lineCap: 'round', lineJoin: 'round', smoothFactor: 1.5, pane };
    replayCasing = L.polyline(replayPts, { ...trait, color: TRACE_CASING, weight: 8, opacity: .9 }).addTo(map);
    replayLine = L.polyline(replayPts, {
        ...trait, color: TRACE_COLOR, weight: 5, opacity: 1, className: 'gps-replay-path',
    }).addTo(map);
    replayVolId = v.id;
    map.fitBounds(replayLine.getBounds(), { padding: [40, 40] });
}
const KT = 1.94384, FT = 3.28084;
function _fmtDur(ms) {
    if (!Number.isFinite(ms) || ms < 0) return '—';
    const m = Math.floor(ms / 60000), h = Math.floor(m / 60);
    return h ? `${h}h${String(m % 60).padStart(2, '0')}` : `${m} min`;
}
function _volInfoHtml() {
    const t = T();
    const now = lastFixT || Date.now();
    const spdKt = Number.isFinite(lastSpd) ? Math.round(lastSpd * KT) : null;
    const altFt = Number.isFinite(lastAltM) ? Math.round(lastAltM * FT) : null;
    const vol = curVol?.flightStartT ? _fmtDur(now - curVol.flightStartT) : null;
    const suivi = curVol ? _fmtDur(now - curVol.id) : null;
    return etiquetteHtml({
        couleur: '#2563EB', type: 'GPS', nom: state.lang === 'fr' ? 'Position actuelle' : 'Current position',
        lignes: [
            [t.infoSpd, spdKt != null ? spdKt + ' kt' : '—'],
            [t.infoAlt, altFt != null ? altFt.toLocaleString('fr-FR') + ' ft' : '—'],
            [t.infoHdg, haveHdg ? Math.round(((lastHdg % 360) + 360) % 360) + '°' : '—'],
            [t.infoVol, vol ?? '—'],
            [t.infoSuivi, suivi ?? '—'],
        ],
        note: t.infoAltNote,
    });
}
// Verrou d'écran : celui de wake-lock.js (tenu en permanence, redemandé au retour et au toucher).
// Sa perte en suivi s'affiche sans survol : anneau orange sur le bouton et message de 8 s.
function updateVoyant() {
    if (!btn) return;
    const t = T();
    const verrou = etatVerrou();
    const v = etatVoyant(mode, verrou);
    btn.classList.toggle('on', !!v);
    btn.classList.toggle('lock-ok', v?.cls === 'lock-ok');
    btn.classList.toggle('lock-perdu', v?.cls === 'lock-perdu');
    const label = v ? t.titleStop + ' — ' + t[v.cle] : t.title;
    btn.title = label;
    btn.setAttribute('aria-label', label);
    // Appli passée en arrière-plan : le verrou tombe normalement et revient au retour, pas de message.
    const msgLibere = t.voyantLibere[0].toUpperCase() + t.voyantLibere.slice(1);
    if (v && verrouTenu === true && !verrou.actif && document.visibilityState === 'visible') showErr(msgLibere);
    else if (verrou.actif && errBox?.textContent === msgLibere) errBox.classList.remove('on');
    verrouTenu = v ? verrou.actif : null;
}
document.addEventListener('verrou-ecran', updateVoyant);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && curVol) saveVol(curVol);
});
window.addEventListener('pagehide', () => { if (curVol) saveVol(curVol); });
// Dossier de vol à remplir (dossier-vol.js), chargé à la première position.
let _dossierMod = null;
function _dossier(fn) {
    (_dossierMod ||= chargerModule('./dossier-vol.js')).then(fn).catch(() => {});
}
function onFix(pos) {
    const c = pos.coords;
    const ll = [c.latitude, c.longitude];
    const t = pos.timestamp || Date.now();
    const prev = (lastFix && lastFixT) ? { ll: lastFix, t: lastFixT } : null;
    const dtMs = prev ? t - prev.t : null;
    const kin = deriveKinematics(prev, { ll, t });
    const cv = capEtVitesse(c, kin, dtMs, { hdg: lastHdg, ok: haveHdg });
    lastHdg = cv.hdg; haveHdg = cv.ok;
    const spd = cv.spd;
    if (dtMs != null && dtMs > DERIVE_MAX_MS && !Number.isFinite(c.speed) && !Number.isFinite(c.heading)) {
        if (!staleWarned) { staleWarned = true; showErr(T().errStale); }
    } else if (kin || Number.isFinite(c.speed) || Number.isFinite(c.heading)) staleWarned = false;
    lastFix = ll; lastFixT = t;
    lastSpd = Number.isFinite(spd) ? spd : null;
    if (Number.isFinite(spd)) vecSpdEma = vecSpdEma == null ? spd : vecSpdEma + VECTOR_EMA * (spd - vecSpdEma);
    lastAltM = Number.isFinite(c.altitude) ? c.altitude : null;
    lastAcc = Math.max(Number.isFinite(c.accuracy) ? c.accuracy : 0, 8);
    if (curVol) {
        curVol.pts.push({
            t, lat: c.latitude, lon: c.longitude,
            alt: Number.isFinite(c.altitude) ? c.altitude : null,
            spd: Number.isFinite(spd) ? spd : null,
            hdg: haveHdg ? Math.round(lastHdg * 10) / 10 : null,
            acc: Number.isFinite(c.accuracy) ? c.accuracy : null,
        });
        const ch = suivreChrono({ up: chronoUp, belowT: chronoBelowT, startT: curVol.flightStartT, lastT: chronoLastT, trouDebut: chronoTrou },
            { t, spd, acc: lastAcc }, ftStartMs);
        chronoUp = ch.up; chronoBelowT = ch.belowT; curVol.flightStartT = ch.startT; chronoLastT = ch.lastT; chronoTrou = ch.trouDebut;
        if (ch.evt && ch.evt.t == null) _signalerTrou(ch.evt);
        else if (ch.evt?.type === 'decollage') _dossier(m => m.surDecollage(ch.evt.t));
        else if (ch.evt?.type === 'atterrissage') _dossier(m => m.surAtterrissage(ch.evt.t, { lat: c.latitude, lon: c.longitude }));
        // Passage aux points du plan → heures réelles proposées sur le log (fix assez précis seulement).
        if (!(c.accuracy > 150)) _dossier(m => m.surPositionGps({ lat: c.latitude, lon: c.longitude, t }));
    }
    lastRecvT = Date.now();
    drawPlane(ll, lastHdg, lastAcc);
    majFraicheur();
    if (marker && marker.isPopupOpen()) marker.setPopupContent(_volInfoHtml());
    appendTrace(ll);
    if (mode === 'follow' && activeMap) activeMap.panTo(ll, { animate: true, duration: .25 });
    updateBearing();
    updateVector();
}

function onErr(err) {
    const t = T();
    showErr(err && err.code === 1 ? t.errDenied : t.errOther);
    if (err && err.code === 1) stop();
}

// Décollage ou atterrissage pendant une coupure du suivi : aucune heure inventée, le pilote est prévenu.
// Heures locales, comme celles proposées sur le log.
function _signalerTrou(evt) {
    const hm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const t = T();
    showErr((evt.type === 'decollage' ? t.chronoTrouDep : t.chronoTrouArr).replace('{de}', hm(evt.entre[0])).replace('{a}', hm(evt.entre[1])));
}
function showErr(msg) {
    if (!errBox) return;
    errBox.textContent = msg;
    errBox.classList.add('on');
    clearTimeout(errTimer);
    errTimer = setTimeout(() => errBox.classList.remove('on'), 8000);
}

function start() {
    const map = getRegisteredMap();
    if (!map || !navigator.geolocation) return;
    activeMap = map;
    resetTrace();
    resetReplay();
    clearMarker();
    clearVector();
    vecSpdEma = null;
    lastFix = null; lastFixT = 0; haveHdg = false; lastHdg = 0; staleWarned = false;
    lastRecvT = 0;
    clearInterval(staleTimer);
    staleTimer = setInterval(majFraicheur, 2000);
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {  }
    curVol = { id: Date.now(), startedAt: new Date().toISOString(), endedAt: null, flightStartT: null, pts: [] };
    try {
        const vr = vrForType(getActiveAircraft()?.type);
        ftStartMs = chronoThresholdKt(vr) / 1.94384;
    } catch (e) {  }
    saveVol(curVol);
    gpsSaveTimer = setInterval(() => { if (curVol) saveVol(curVol); }, 180000);
    mode = 'follow';
    render();
    demanderVerrou();
    watchId = navigator.geolocation.watchPosition(onFix, onErr,
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
    map.on('dragstart', onUserDrag);
    updateBearing();
    renderRec();
}

function stop() {
    if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    if (gpsSaveTimer) { clearInterval(gpsSaveTimer); gpsSaveTimer = null; }
    clearInterval(staleTimer); staleTimer = null;
    if (activeMap) activeMap.off('dragstart', onUserDrag);
    clearMarker();
    clearVector();
    if (curVol) {
        curVol.endedAt = new Date().toISOString();
        if (curVol.pts.length >= 2 && (Date.now() - curVol.id) >= VOL_MIN_MS) saveVol(curVol);
        else volDel(curVol.id, updateVolsCount);
        curVol = null;
    }
    chronoUp = 0; chronoBelowT = null; chronoLastT = null; chronoTrou = null;
    mode = 'off';
    render();
    renderRec();
}

function onUserDrag() {
    if (mode === 'follow') { mode = 'recenter'; renderRec(); }
}
function fmtDur(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return '—';
    const m = Math.floor(ms / 60000), h = Math.floor(m / 60);
    return h ? `${h}h${String(m % 60).padStart(2, '0')}` : `${m} min`;
}
async function openPanel() {
    const t = T();
    panelOpen = true;
    volsPanel.classList.add('on');
    let all = null;
    try { all = await volAll(); } catch (e) {  }
    const rows = all === null ? `<div class="gps-vols-empty">${t.volsStoreErr}</div>` : all.length ? all.map(v => {
        const d = new Date(v.id);
        const p = n => String(n).padStart(2, '0');
        const date = `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
        const lastT = v.pts.length ? v.pts[v.pts.length - 1].t : v.id;
        const duree = v.flightStartT
            ? `${T().dureeVol} ${fmtDur(lastT - v.flightStartT)}`
            : `${T().dureeSuivi} ${fmtDur(lastT - v.id)}`;
        return `<div class="gps-vol-row" data-id="${v.id}">
            <div class="gps-vol-date"><b>${date}</b><div class="gps-vol-meta">${duree} · ${v.pts.length} pts</div></div>
            <button class="gps-vol-btn${replayVolId === v.id ? ' active' : ''}" data-x="see" title="${t.volTrace}">Trace</button>
            <button class="gps-vol-btn" data-x="gpx">GPX</button>
            <button class="gps-vol-btn" data-x="kml">KML</button>
            <button class="gps-vol-btn" data-x="csv" title="${t.volCsvTitle || 'CSV G1000'}">CSV</button>
            <button class="gps-vol-del" data-x="del" title="${t.volSuppr}"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
        </div>`;
    }).join('') : `<div class="gps-vols-empty">${t.volsAucun}</div>`;
    volsPanel.innerHTML = `<div class="gps-vols-head"><span>${t.volsTitle}</span>
        <button class="gps-vols-close" title="${t.volsFermer}"><i data-lucide="x" style="width:16px;height:16px;"></i></button></div>
        <div class="gps-vols-list">${rows}</div>`;
    if (window.lucide) window.lucide.createIcons({ root: volsPanel });
    volsPanel.querySelector('.gps-vols-close').addEventListener('click', closePanel);
    volsPanel.querySelectorAll('.gps-vol-row').forEach(row => {
        const v = all.find(x => String(x.id) === row.dataset.id);
        if (!v) return;
        row.querySelector('[data-x="see"]').addEventListener('click', () => { toggleReplay(v); openPanel(); });
        const routeAtClick = () => {
            try {
                const plan = readCurrentPlan();
                if (!plan.dep || !plan.dest) return null;
                const pts = planPoints(plan);
                return pts.length >= 2 ? pts : null;
            } catch (e) { return null; }
        };
        row.querySelector('[data-x="gpx"]').addEventListener('click', () => download(volName(v) + '.gpx', toGpx(v, routeAtClick()), 'application/gpx+xml'));
        row.querySelector('[data-x="kml"]').addEventListener('click', () => download(volName(v) + '.kml', toKml(v, routeAtClick(), t.routePrevue), 'application/vnd.google-earth.kml+xml'));
        row.querySelector('[data-x="csv"]').addEventListener('click', () => download(volName(v) + '.csv', toG1000Csv(v), 'text/csv'));
        row.querySelector('[data-x="del"]').addEventListener('click', async () => {
            const { confirmerIntegre } = await import('./confirm-modal.js');
            if (!await confirmerIntegre({ message: t.volSupprConf, ok: state.lang === 'en' ? 'Delete' : 'Supprimer' })) return;
            if (replayVolId === v.id) resetReplay();
            await volDel(v.id, updateVolsCount, { partout: true }); openPanel();
        });
    });
}
function closePanel() { panelOpen = false; volsPanel.classList.remove('on'); }
function render() {
    if (!btn) return;
    const t = T();
    btn.innerHTML = '<i data-lucide="navigation" style="width:20px;height:20px;"></i>';
    btn.classList.toggle('active', mode !== 'off');
    btn.title = mode === 'off' ? t.title : t.titleStop;
    if (window.lucide) window.lucide.createIcons({ root: btn });
    updateVoyant();
}
function renderRec() {
    if (!recBtn) return;
    const t = T();
    const tracking = mode !== 'off';
    recBtn.style.display = tracking ? '' : 'none';
    recBtn.classList.toggle('active', mode === 'follow');
    recBtn.title = mode === 'follow' ? t.recTitleFollow : (mode === 'recenter' ? t.recTitlePaused : '');
}
function retraduire() {
    if (btn.disabled) btn.title = T().titleHttp;
    else render();
    renderRec();
    renderRot();
    if (panelOpen) openPanel();
}

function mount() {
    if (window.__gpsController) return;
    const bar = document.getElementById('map-layers-bar');
    if (!bar) return;
    window.__gpsController = api;

    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    errBox = document.createElement('div');
    errBox.className = 'gps-error';
    document.body.appendChild(errBox);

    volsPanel = document.createElement('div');
    volsPanel.className = 'gps-vols-panel';
    document.body.appendChild(volsPanel);

    const t = T();
    const titresLog = (fr) => `title="${fr ? 'Log de nav à remplir (dernier dossier de vol)' : 'Nav log to fill in (latest flight file)'}" aria-label="${fr ? 'Log de nav à remplir' : 'Nav log to fill in'}"`;
    const cluster = document.createElement('div');
    cluster.className = 'gps-map-cluster';
    cluster.innerHTML = `
        <button class="gps-map-btn gps-led" id="gps-toggle-btn" title="${t.title}">
            <i data-lucide="navigation" style="width:20px;height:20px;"></i>
        </button>
        <button class="gps-map-btn" id="gps-recenter-btn" style="display:none" title="${t.recTitleFollow}">
            <i data-lucide="locate" style="width:20px;height:20px;"></i>
        </button>
        <button class="gps-map-btn" id="gps-rot-btn" title="${t.rotTitleNord}">
            <i data-lucide="compass" style="width:20px;height:20px;"></i>
        </button>
        <button class="gps-map-btn" id="gps-log-btn" style="display:none" ${titresLog(isFr())}>
            <i data-lucide="notebook-pen" style="width:20px;height:20px;"></i>
        </button>`;
    const host = document.getElementById('regional-map');
    (host || bar).appendChild(cluster);
    const groupVols = document.createElement('div');
    groupVols.className = 'precip-control-group gps-vols-group';
    poserTraduit(groupVols, (fr) => `
        <button class="precip-toggle" id="gps-vols-btn" title="${T(fr).volsTitle}">
            <i data-lucide="download" style="width:14px;height:14px;"></i><span>${T(fr).vols}</span><span class="gps-vols-count"></span>
        </button>`);
    const rowTop = bar.querySelector('.map-layers-row-top');
    (rowTop || bar).appendChild(groupVols);

    btn = cluster.querySelector('#gps-toggle-btn');
    recBtn = cluster.querySelector('#gps-recenter-btn');
    rotBtn = cluster.querySelector('#gps-rot-btn');
    // Accès en vol au log de nav du dernier dossier généré, conservé sur l'appareil.
    const logBtn = cluster.querySelector('#gps-log-btn');
    suivreLangue(logBtn, (fr) => `<button ${titresLog(fr)}></button>`);
    const majLogBtn = () => _dossier(m => m.aUnDossier().then(ok => { logBtn.style.display = ok ? '' : 'none'; }));
    majLogBtn();
    document.addEventListener('prevol:dossier-maj', (e) => { if (e.detail?.origine === 'nouveau') majLogBtn(); });
    logBtn.addEventListener('click', () => {
        chargerModule('./pdf-saisie-ui.js').then(m => m.ouvrirDossierEnregistre()).catch(() => {});
    });
    volsBtn = groupVols.querySelector('#gps-vols-btn');
    volsCount = groupVols.querySelector('.gps-vols-count');
    if (window.lucide) window.lucide.createIcons({ root: cluster });
    if (window.lucide) window.lucide.createIcons({ root: groupVols });
    const sep = document.createElement('div');
    sep.className = 'gps-cluster-sep';
    cluster.appendChild(sep);
    ['.map-fitplan-btn', '.map-fs-btn'].forEach(sel => {
        const b = bar.querySelector(sel);
        if (!b) return;
        const oldGroup = b.closest('.precip-control-group');
        b.classList.add('gps-map-btn');
        b.querySelectorAll('svg').forEach(svg => { svg.style.width = '18px'; svg.style.height = '18px'; });
        const span = b.querySelector('span');
        if (span) span.remove();
        cluster.appendChild(b);
        if (oldGroup && !oldGroup.querySelector('button, select')) oldGroup.remove();
    });
    surLangue(retraduire);
    if (!(window.isSecureContext && navigator.geolocation)) {
        btn.disabled = true;
        btn.classList.add('gps-disabled');
        btn.title = t.titleHttp;
        return;
    }
    btn.addEventListener('click', () => {
        if (mode === 'off') start(); else stop();
    });

    recBtn.addEventListener('click', () => {
        if (mode === 'off') return;
        mode = 'follow';
        if (lastFix && activeMap) activeMap.panTo(lastFix, { animate: true, duration: .3 });
        renderRec();
    });
    const _regMap = getRegisteredMap();
    if (_regMap && typeof _regMap.setBearing === 'function') {
        rotationOn = rotationWanted();
        rotBtn.addEventListener('click', () => setRotation(!rotationOn));
        renderRot();
    } else {
        rotBtn.style.display = 'none';
    }

    volsBtn.addEventListener('click', () => panelOpen ? closePanel() : openPanel());
    const placeRpMenus = () => {
        document.querySelectorAll('.rp-menu').forEach(m => {
            if (m.style.display !== 'block') return;
            const btn = m._rpBtn || (m._rpBtn = m.parentElement?.querySelector?.('button'));
            if (!btn) return;
            if (m.parentElement !== document.body) document.body.appendChild(m);
            const r = btn.getBoundingClientRect();
            m.style.position = 'fixed';
            m.style.left = Math.max(8, Math.min(r.left, window.innerWidth - m.offsetWidth - 8)) + 'px';
            m.style.top = (r.bottom + 6) + 'px';
            m.style.zIndex = 4000;
            m.style.maxHeight = '60vh';
            m.style.overflowY = 'auto';
        });
    };
    document.addEventListener('click', () => setTimeout(placeRpMenus, 0), true);
    window.addEventListener('scroll', placeRpMenus, true);
    window.addEventListener('resize', placeRpMenus);
    (async () => {
        let all;
        try { all = await volAll(); } catch { return; }
        for (const v of all) {
            if (v.endedAt) continue;
            const lastT = v.pts.length ? v.pts[v.pts.length - 1].t : v.id;
            if (Date.now() - lastT < 60000) continue;
            if (volDurMs(v) >= VOL_MIN_MS) { v.endedAt = new Date(lastT).toISOString(); saveVol(v); }
            else volDel(v.id, updateVolsCount);
        }
        updateVolsCount();
    })();
    evenementsVols.addEventListener('recus', () => {
        updateVolsCount();
        if (panelOpen) openPanel();
        if (replayVolId != null) volAll().then(all => { if (!all.some(v => v.id === replayVolId)) resetReplay(); }).catch(() => {});
    });
    updateVolsCount();
    render();
}
const api = {
    start, stop, get mode() { return mode; },
    _qaFix: (f) => onFix({
        coords: {
            latitude: f.lat, longitude: f.lon,
            altitude: Number.isFinite(f.alt) ? f.alt : null,
            accuracy: Number.isFinite(f.acc) ? f.acc : 10,
            speed: Number.isFinite(f.spd) ? f.spd : null,
            heading: Number.isFinite(f.hdg) ? f.hdg : null,
        },
        timestamp: f.t || Date.now(),
    }),
};
function _tryMount() {
    if (document.getElementById('map-layers-bar') && getRegisteredMap()) { mount(); return true; }
    return false;
}
if (!_tryMount()) {
    window.addEventListener('prevol:map-ready', () => _tryMount());
    // Page sans carte : la recherche s'arrête après une minute, l'événement prevol:map-ready suffit ensuite.
    let essais = 0;
    const poll = setInterval(() => { if (_tryMount() || ++essais >= 60) clearInterval(poll); }, 1000);
}
