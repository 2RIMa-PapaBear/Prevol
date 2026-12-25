import { state, memoSet, memoGet, escapeHtml, I18N, fetchOpenMeteo, isMetarLikeMessage, rechercheMeteoEnCours, sansMessageMeteo, bboxAwc, fuseauRepli } from './core.js';
import { fetchAvecRelais } from './core.js';
import { signalerModuleIndisponible, afficherNouvelleVersion, estEchecChargementModule, chargerModule, signalerHorsLigneIncomplet, signalerStockageEnEchec } from './bandeaux.js';
import { EVENEMENT_ECHEC_IDB, evenementsIdb } from './idb.js';
evenementsIdb.addEventListener(EVENEMENT_ECHEC_IDB, (e) => signalerStockageEnEchec(!!e.detail?.quota));
import { basculeDepDest } from './selecteur-dep-dest.js';

// Mise à jour de l'appli. Une PWA reprise depuis l'arrière-plan ne recharge pas sa page : le navigateur ne cherche
// alors aucune nouvelle version. On la cherche au retour au premier plan (30 min d'écart au moins) ; quand un
// nouveau service worker prend la main sur une page déjà contrôlée, la page est d'une version périmée : bandeau.
const MAJ_ECART_MS = 30 * 60 * 1000;
// Copie hors ligne : le service worker compte les fichiers de la coquille absents de son cache.
function verifierHorsLigne() {
    const ctrl = navigator.serviceWorker.controller;
    if (!ctrl) return;
    const canal = new MessageChannel();
    canal.port1.onmessage = (e) => {
        const n = e.data && e.data.manquants;
        if (typeof n === 'number' && n >= 0) signalerHorsLigneIncomplet(n > 0);
    };
    ctrl.postMessage({ type: 'etat-hors-ligne' }, [canal.port2]);
}
function initMiseAJour() {
    const sw = navigator.serviceWorker;
    const dejaControlee = !!sw.controller;
    sw.addEventListener('controllerchange', () => { if (dejaControlee) afficherNouvelleVersion(); verifierHorsLigne(); });
    sw.register('sw.js').then((reg) => {
        let derniere = Date.now();
        verifierHorsLigne();
        window.addEventListener('online', verifierHorsLigne);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') verifierHorsLigne();
            if (document.visibilityState !== 'visible' || Date.now() - derniere < MAJ_ECART_MS) return;
            derniere = Date.now();
            reg.update().catch(() => {});
        });
    }).catch(() => {});
    // Module chargé à la demande sans gestion d'erreur : un échec de chargement n'est pas passé sous silence.
    window.addEventListener('unhandledrejection', (e) => {
        if (!estEchecChargementModule(e.reason)) return;
        if (navigator.onLine === false) signalerModuleIndisponible(e.reason);
        else afficherNouvelleVersion();
    });
}
import { analyserMETAR, analyserTAF, publishActiveRunway, basculerPiste } from './engine.js';
import { displayWeatherAlerts } from './weather.js';
import { tzGet, tzPut } from './db.js';
import { installerIconesPrevol } from './icones-prevol.js';
import {
    sanitizeStorage, initAirportsDB, updateFavoritesUI, renderSearchHistory,
    initAutocomplete, handleInput, handleScroll, toggleLanguage, setLanguage,
    updateFinalUI, _hideDashboard, _reserveDashboard, finAttenteMeteo, addToHistory, toggleFavorite,
    updateHighlights, getAirportByICAO, getAirportsInBbox, _selectAndFetch, enrichAirport,
    getStartupFavorite, initGeoDepart
} from './ui-module.js';
import { initTheme, toggleTheme } from './night-mode.js';
import { dataAgeUpdate, initDataAge, garderMetarRecent, noterTaf } from './data-age.js';
import { refreshVentMesure, renderVentMesure } from './vent-mesure-ui.js';
import { refreshVentPrevu, renderVentPrevu } from './vent-prevu-ui.js';
import { showFlightWindow, hideFlightWindow, reserveFlightWindow } from './flight-window.js';
import { initFlightMode, setFlightMode, getFlightMode } from './flight-mode.js';
import { preloadDeclination } from './magvar.js';
import { renderGoNoGo, refreshPressureTrend, refreshSigmet, refreshFreezingLevel, refreshAirspaceCtx } from './go-nogo.js';
import {
    toggleRegionalMap, showRegionalMapFor, showAlternates, showTakeoffWidget, showFlightFile, refreshWbWidget,
    showFrequenciesWidget, showFlightPlanner, majBoutonRetour, changerEscale, clearElevationChart, refreshElevationChart,
    chargerModulesLourds, prechargerModulesLourds,
} from './modules-lourds.js';
import { baseCouvre, basePartielle, chargerBaseComplete } from './terrains.js';
import { parseWaypointsField, formatWaypointsField, greatCircleDistanceNm, cheapestWaypointInsertion, trierDestinations, escaleCode } from './route-outils.js';
import { retirerPoint } from './retrait-point.js';
import { initCockpitMode, toggleCockpitMode } from './cockpit-mode.js';
import { initPanelOrder } from './panel-order.js';
import { openShareModal, hasPermalink, readPermalink, permalienValide } from './permalink.js';
import { initWatchdog, openWatchdogPanel, getWatchdogSettings } from './watchdog.js';
import { fetchAirportByIcao } from './openaip.js';
import { initPlanIo, readCurrentPlan, restorePlan } from './flight-plan-io.js';
import { loadRouteSnapshot, saveRouteSnapshot, buildRouteSnapshot } from './route-persist.js';
import { initBriefingNav } from './briefing-nav.js';
import { makeHeaderAccessible } from './collapsible.js';
import { loadFreqSources, getSiaAirac } from './freq-sia.js';
import { getSiaAuxAirac, airacCycleInfo } from './sia-data.js';
import { applyLocalOverride } from './config.js';
import { loadSiaAux, siaAuxCharge } from './sia-data.js';
// Icônes d'interface au style carte OACI, branchées avant le premier dessin des icônes Lucide.
if (typeof window !== 'undefined' && !installerIconesPrevol()) {
    document.addEventListener('DOMContentLoaded', installerIconesPrevol, { once: true });
}
// Console de debug (dev/console-debug.js) : outil de développement, sur localhost, 127.0.0.1 ou [::1] seulement.
// Le dossier dev/ n'est jamais déployé : en prod, cette ligne ne charge rien. « prevol.localhost » simule la prod.
if (typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
    import('../dev/console-debug.js').catch(() => {});
}
loadSiaAux();

const lastFetchTime = {};
let _depIcao = null;
let _viewingDest = false;
function _navDepRef() {
    return (_viewingDest ? _depIcao : state.requestedIcao) || state.requestedIcao;
}
function _resetRouteOnDepartureChange(dep) {
    if (!dep || !Array.isArray(state.route) || state.route.length < 3) return;
    if (String(state.route[0] || '').toUpperCase() === String(dep).toUpperCase()) return;
    const wpInput = document.getElementById('fp-waypoints');
    if (wpInput && wpInput.value.trim()) wpInput.value = '';
    state.route = null;
    state.routePoses = []; state.routeTouches = [];
}
let _lastPlannedDest = null;

export function handleDestinationChange({ baseAttendue = false } = {}) {
    const toInput = document.getElementById('route-to-input');
    if (!toInput) return;
    const toIcao = toInput.value.trim().toUpperCase();
    const toNameEl = document.getElementById('route-to-name');
    if (!baseAttendue && /^[A-Z][A-Z0-9]{3}$/.test(toIcao) && !baseCouvre([toIcao])) {
        if (toNameEl) toNameEl.textContent = '…';
        chargerBaseComplete().then(() => {
            if (toInput.value.trim().toUpperCase() === toIcao) handleDestinationChange({ baseAttendue: true });
        });
        return;
    }
    if (toNameEl) {
        const apt = /^[A-Z][A-Z0-9]{3}$/.test(toIcao) ? getAirportByICAO(toIcao) : null;
        toNameEl.textContent = apt
            ? apt.name
            : (/^[A-Z][A-Z0-9]{3}$/.test(toIcao) ? (state.lang === 'fr' ? '(terrain inconnu)' : '(unknown airfield)') : '');
    }

    const depForNav = _navDepRef();
    const destApt = /^[A-Z][A-Z0-9]{3}$/.test(toIcao) ? getAirportByICAO(toIcao) : null;
    const validDest = !!(destApt && depForNav);
    const viaLeg2 = toInput.dataset.leg2Posee === '1';
    delete toInput.dataset.leg2Posee;
    if (validDest && toIcao !== _lastPlannedDest) {
        const boucle = toIcao === depForNav.toUpperCase();
        if (!boucle && !viaLeg2) {
            const wpInput = document.getElementById('fp-waypoints');
            if (wpInput && wpInput.value.trim()) wpInput.value = '';
            state.route = null;
            state.routePoses = []; state.routeTouches = [];
        } else {
            const wpInput = document.getElementById('fp-waypoints');
            const wps = wpInput?.value.trim() ? parseWaypointsField(wpInput.value, { dep: depForNav, dest: toIcao }) : [];
            state.route = wps.length ? [depForNav, ...wps, toIcao] : null;
            state.routePoses = (state.routePoses || []).filter(c => wps.includes(escaleCode(c)));
        }
        _lastPlannedDest = toIcao;
    } else if (validDest) {
        _lastPlannedDest = toIcao;
    }
    const panel = document.getElementById('regional-map-panel');
    if (panel && panel.classList.contains('open') && depForNav) {
        showRegionalMapFor(depForNav, true);
    }
    if (getFlightMode() === 'nav' && depForNav) {
        if (validDest) {
            showFlightPlanner(depForNav, toIcao);
        } else {
            const fpPanel = document.getElementById('flight-planner-panel');
            if (fpPanel) fpPanel.style.display = 'none';
            majBoutonRetour(null, null);
            clearElevationChart('elevation-profile-container');
        }
    }
    _scheduleRouteAlternates();
}

let _altTimer = null;
function _scheduleRouteAlternates() {
    clearTimeout(_altTimer);
    _altTimer = setTimeout(() => {
        const dep = _navDepRef();
        if (dep && getFlightMode() === 'nav') showAlternates(dep);
    }, 900);
}
function _icaoCoords(code) {
    if (!code || typeof code !== 'string') return null;
    const apt = getAirportByICAO(code);
    const memo = memoGet(code);
    const lat = memo?.lat ?? apt?.lat ?? null;
    const lon = memo?.lon ?? apt?.lon ?? null;
    return (lat != null && lon != null) ? { lat, lon } : null;
}
function _destDistNm(apt) {
    const dep = _icaoCoords(_navDepRef());
    if (!dep || apt.lat == null) return null;
    return greatCircleDistanceNm(dep.lat, dep.lon, apt.lat, apt.lon);
}
function _formatDestItem(apt) {
    const nm = _destDistNm(apt);
    const distHtml = nm != null
        ? `<span class="autocomplete-dist">${Math.round(nm)} NM</span>`
        : '';
    return `<span class="autocomplete-topline"><span class="autocomplete-icao">${escapeHtml(apt.icao)}</span>${distHtml}</span>` +
           `<span class="autocomplete-name">${escapeHtml(apt.name)}</span>`;
}
function _sortDestMatches(matches, valUpper) {
    return trierDestinations(matches, valUpper, _destDistNm);
}


export function genererGraphique() {
    const raw = document.getElementById('tafInput').value;
    
    const currentRenderState = `${raw}|${state.lang}|${state.manualTargetHour}|${state.forcedRunway || ''}`;
    if (state.lastRenderState === currentRenderState) return;
    state.lastRenderState = currentRenderState;

    if (!raw.trim() || sansMessageMeteo(raw)) {
        _hideDashboard();
        if (raw.trim() && !rechercheMeteoEnCours(raw)) { finAttenteMeteo(); hideFlightWindow(); }
        displayWeatherAlerts(null);
        renderGoNoGo();
        showTakeoffWidget(null);
        showFlightFile(null);
        refreshWbWidget(null);
        showFrequenciesWidget(null);
        const fpPanel = document.getElementById('flight-planner-panel');
        if (fpPanel) fpPanel.style.display = 'none';
        return;
    }

    const cacheKey = `${raw}|${state.lang}`;
    if (cacheKey !== state.lastCacheKey) {
        state.lastCacheKey = cacheKey;
        const isMetarLike = isMetarLikeMessage(raw);
        state.lastParsed = isMetarLike ? analyserMETAR(raw) : analyserTAF(raw);
    }

    const res = state.lastParsed;
    if (!res) {
        displayWeatherAlerts(null);
        return;
    }
    if (res.code && /^[A-Z][A-Z0-9]{3}$/.test(res.code) && !state.requestedIcao) {
        state.requestedIcao = res.code;
        document.dispatchEvent(new CustomEvent('airport-changed', { detail: { icao: res.code } }));
    }

    state.isMetar = res.isMetar;
    if (!state.isDragging) {
        _chercherNomAeroport(res.code, res.validity);
        showFlightWindow(state.requestedIcao);
        if (!_viewingDest && (res.code || '').toUpperCase() === (state.requestedIcao || '').toUpperCase()) {
            showRegionalMapFor(state.requestedIcao);
        }

        const memo = memoGet(res.code);
        if (memo && memo !== 'PENDING' && memo.lat != null && memo.lon != null) {
            const cachedTz = tzGet(res.code);
            if (cachedTz && typeof memo.tzOffset !== 'number') {
                memo.tzOffset = cachedTz.tzOffset;
                state.lastRenderState = null; genererGraphique();
            }
            memo.tzOffset = memo.tzOffset === undefined ? 'FETCHING' : memo.tzOffset;
            fetchOpenMeteo(`https://api.open-meteo.com/v1/forecast?latitude=${memo.lat}&longitude=${memo.lon}&current=temperature_2m,pressure_msl&timezone=auto`)
                .then(d => {
                    if (d && d.utc_offset_seconds !== undefined) {
                        const prev = `${memo.tzOffset}|${memo.temperature}|${memo.qnh}`;
                        memo.tzOffset = d.utc_offset_seconds / 3600;
                        memo.tzEstime = false;
                        memo.temperature = d.current ? d.current.temperature_2m : null;
                        memo.qnh = d.current ? d.current.pressure_msl : null;
                        tzPut(res.code, { name: memo.name, lat: memo.lat, lon: memo.lon, tzOffset: memo.tzOffset });
                        const next = `${memo.tzOffset}|${memo.temperature}|${memo.qnh}`;
                        if (prev !== next) { state.lastRenderState = null; setTimeout(() => genererGraphique(), 0); }
                    } else if (memo.tzOffset === 'FETCHING') {
                        const r = fuseauRepli(res.code); memo.tzOffset = r.offset; memo.tzEstime = r.estime;
                    }
                }).catch(() => { if (memo.tzOffset === 'FETCHING') { const r = fuseauRepli(res.code); memo.tzOffset = r.offset; memo.tzEstime = r.estime; } });
        }
    }

    updateFinalUI(res, raw, state.forcedRunway);
    renderVentMesure();
    renderVentPrevu();
    renderGoNoGo();
    showTakeoffWidget(state.requestedIcao || res.code);
    showFlightFile(state.requestedIcao || res.code);
    refreshWbWidget(state.requestedIcao || res.code);
}
async function _enrichFromOpenAIP(icao) {
    if (!icao) return;
    const enriched = await fetchAirportByIcao(icao);
    if (!enriched) return;
    enrichAirport(icao, enriched);
    // Le pilote a changé de terrain pendant la requête : les données restent en mémoire, l'affichage ne bouge pas.
    if (String(state.requestedIcao || '').toUpperCase() !== String(icao).toUpperCase()) return;
    showFrequenciesWidget(icao);
    state.lastRenderState = null;
    genererGraphique();
}

function _chercherNomAeroport(icao, validityStr) {
    if (!icao) return; 
    
    const warningDiv = document.getElementById('lbl-warning');
    if (warningDiv) {
        warningDiv.innerHTML = state.warningMessage
            ? `<span style="color:var(--danger);font-size:0.9em;background:rgb(var(--rgb-rouge) / 0.1);padding:3px 8px;border-radius:4px;display:inline-block;margin-top:6px;border:1px solid rgb(var(--rgb-rouge) / 0.3);"><i data-lucide="alert-triangle" class="icon-sm"></i> ${escapeHtml(state.warningMessage)}</span>`
            : '';
        if (window.lucide) window.lucide.createIcons();
    }

    const memo = memoGet(icao); 
    if (memo && memo !== 'PENDING') return;
    if (memo === 'PENDING') return; 
    const localApt = getAirportByICAO(icao);
    if (localApt && localApt.lat != null && localApt.lon != null) {
        memoSet(icao, { name: localApt.name, lat: localApt.lat, lon: localApt.lon });
        state.lastRenderState = null; genererGraphique();
        return;
    }
    memoSet(icao, 'PENDING');
    fetchAvecRelais(`https://aviationweather.gov/api/data/stationinfo?ids=${icao}&format=json`, 'json', 3600)
        .then(data => {
            if (data && data.length > 0) {
                const elevM = data[0].elev;
                const elevFt = (typeof elevM === 'number') ? Math.round(elevM * 3.28084) : undefined;
                memoSet(icao, { name: data[0].site || data[0].name || icao, lat: data[0].lat, lon: data[0].lon, elevation: elevFt });
            } else {
                memoSet(icao, { name: icao, lat: null, lon: null });
            }
            state.lastRenderState = null; genererGraphique();
        }).catch(() => {
            memoSet(icao, { name: icao, lat: null, lon: null });
            state.lastRenderState = null; genererGraphique();
        });
}

let _reqSeq = 0;
let _reqBtn = null;
const CLE_METARS_RECENTS = 'metars-recents';
function _metarRecent(code, texte) {
    let memoire = {};
    try { memoire = JSON.parse(localStorage.getItem(CLE_METARS_RECENTS)) || {}; } catch {  }
    const garde = garderMetarRecent(memoire, code, texte);
    try { localStorage.setItem(CLE_METARS_RECENTS, JSON.stringify(garde.memoire)); } catch {  }
    return garde.texte;
}
export function telechargerMessage(typeMessage, { baseAttendue = false } = {}) {
    const inputVal = document.getElementById('icaoInput').value.trim(); 
    if (!inputVal) return;
    
    const icao = inputVal.toUpperCase();
    if (!baseAttendue && !baseCouvre([icao])) {
        const bouton = document.getElementById(typeMessage === 'metar' ? 'btn-fetch-metar' : 'btn-fetch-taf');
        bouton?.classList.add('btn-loading');
        chargerBaseComplete().then(() => {
            bouton?.classList.remove('btn-loading');
            if (document.getElementById('icaoInput').value.trim() === inputVal) telechargerMessage(typeMessage, { baseAttendue: true });
        });
        return;
    }
    const estCode = /^[A-Z][A-Z0-9]{3}$/.test(icao);
    // Recherche par nom de lieu : le terrain retenu est la station trouvée, pas le texte saisi.
    let parLieu = !estCode;
    const throttleKey = `${icao}_${typeMessage}`;
    const now = Date.now();
    if (lastFetchTime[throttleKey] && (now - lastFetchTime[throttleKey] < 2000)) return; 
    lastFetchTime[throttleKey] = now;

    const tr = I18N[state.lang];
    const textarea = document.getElementById('tafInput');
    const activeBtn = typeMessage === 'metar' ? document.getElementById('btn-fetch-metar') : document.getElementById('btn-fetch-taf');
    const navDepAvant = _navDepRef();
    const reqId = ++_reqSeq;
    _reqBtn = activeBtn;
    const perime = () => {
        if (reqId === _reqSeq) return false;
        if (activeBtn && activeBtn !== _reqBtn) activeBtn.classList.remove('btn-loading');
        return true;
    };

    state.forcedRunway = null;
    state.manualTargetHour = null;
    state.warningMessage = '';
    state.messageSource = null;
    // Un nom de ville n'est pas un terrain : le terrain courant ne change qu'une fois la station trouvée.
    if (estCode) {
        state.requestedIcao = icao;
        document.dispatchEvent(new CustomEvent('airport-changed', { detail: { icao } }));
    }

    // Un seul signal de chargement : le bouton qui tourne (E-03, audit 09/11). La zone de texte se vide.
    textarea.value = '';
    if(activeBtn) activeBtn.classList.add('btn-loading');
    
    document.getElementById('lbl-info').innerHTML = '';
    const canvas = document.getElementById('tafCanvas');
    if(canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    
    _reserveDashboard();
    clearInterval(state.horlogeInterval);
    displayWeatherAlerts(null);
    reserveFlightWindow();
    updateHighlights();

    function nettoyerUI() {
        if(activeBtn) activeBtn.classList.remove('btn-loading');
        if (textarea.value === tr.searchInProgress) textarea.value = '';
        updateHighlights();
    }
    function restaurerDepartSurEchecTaf() {
        if (typeMessage !== 'taf') return;
        if (!navDepAvant && parLieu) return;
        state.requestedIcao = navDepAvant || icao;
        document.dispatchEvent(new CustomEvent('airport-changed', { detail: { icao: state.requestedIcao } }));
    }

    function noterAucunMessage() {
        restaurerDepartSurEchecTaf();
        if (typeMessage === 'taf') noterTaf('none');
    }

    function traiterSucces(codeOaciFinal, texteMeteo, codeDemandeInitial, stationActuelle) {
        if (perime()) return;
        if (typeMessage === 'metar') texteMeteo = _metarRecent(codeOaciFinal, texteMeteo);
        state.requestedIcao = parLieu ? codeOaciFinal : (codeDemandeInitial || codeOaciFinal);
        document.dispatchEvent(new CustomEvent('airport-changed', { detail: { icao: state.requestedIcao } }));
        const estSubstitut = !parLieu && codeDemandeInitial && codeOaciFinal !== codeDemandeInitial.toUpperCase();
        const tafConsult = typeMessage === 'taf' && estSubstitut;
        document.getElementById('icaoInput').value = estSubstitut ? codeDemandeInitial : codeOaciFinal;
        addToHistory(state.requestedIcao || codeOaciFinal);
        renderSearchHistory('search-history-list', _selectAndFetch);
        try { localStorage.setItem('last-icao', state.requestedIcao || codeOaciFinal); } catch {  }
        
        // Station de remplacement : sa distance au terrain demandé est donnée, elle peut aller jusqu'à 90 NM
        // environ (audit du 06/12/2026). dist : carré de l'écart en degrés, longitude corrigée du cosinus.
        const distNm = Number.isFinite(stationActuelle?.dist) && stationActuelle.dist > 0 ? Math.round(Math.sqrt(stationActuelle.dist) * 60) : null;
        const trouve = distNm != null ? tr.stationRemplacement.replace('{code}', codeOaciFinal).replace('{nm}', distNm) : codeOaciFinal;
        state.messageSource = estSubstitut ? { code: codeOaciFinal, nm: distNm } : null;
        if (estSubstitut) {
            state.warningMessage = tr.warnClosest.replace('{type}', typeMessage.toUpperCase()).replace('{req}', codeDemandeInitial).replace('{found}', trouve);
        } else if (parLieu) {
            state.warningMessage = tr.warnNearestPlace.replace('{req}', inputVal).replace('{found}', trouve);
        } else {
            state.warningMessage = ''; 
        }

        if (stationActuelle && stationActuelle.lat !== undefined) {
            const localApt = getAirportByICAO(codeOaciFinal);
            const apiName = stationActuelle.name || stationActuelle.site;
            const finalName = (apiName && apiName !== codeOaciFinal) ? apiName : (localApt ? localApt.name : codeOaciFinal);
            const memoData = { name: finalName, lat: stationActuelle.lat, lon: stationActuelle.lon };
            if (typeof stationActuelle.elev === 'number') memoData.elevation = Math.round(stationActuelle.elev * 3.28084);
            memoSet(codeOaciFinal, memoData);
        }
        
        state.lastCacheKey = null;
        state.lastRenderState = null;
        textarea.value = texteMeteo.trim();
        dataAgeUpdate(texteMeteo.trim(), { type: typeMessage });
        nettoyerUI();
        showFlightWindow(state.requestedIcao || codeOaciFinal);
        refreshPressureTrend(state.requestedIcao);
        const sigApt = getAirportByICAO(state.requestedIcao);
        const sigMemo = memoGet(state.requestedIcao);
        const sigLat = sigMemo?.lat ?? sigApt?.lat ?? null;
        const sigLon = sigMemo?.lon ?? sigApt?.lon ?? null;
        refreshSigmet(sigLat, sigLon, state.requestedIcao);
        refreshVentMesure(state.requestedIcao, codeOaciFinal);
        refreshVentPrevu(state.requestedIcao, codeOaciFinal);
        refreshFreezingLevel(state.requestedIcao);
        refreshAirspaceCtx(state.requestedIcao || codeOaciFinal);
        preloadDeclination(state.requestedIcao);
        _enrichFromOpenAIP(state.requestedIcao);
        showTakeoffWidget(state.requestedIcao);
        showFlightFile(state.requestedIcao);
        refreshWbWidget(state.requestedIcao);
        showFrequenciesWidget(state.requestedIcao);
        const depForNav = _viewingDest ? _depIcao : (tafConsult ? navDepAvant : (state.requestedIcao || codeOaciFinal));
        _resetRouteOnDepartureChange(depForNav);
        if (!_viewingDest && !tafConsult) {
            showRegionalMapFor(state.requestedIcao || codeOaciFinal);
            const routeFromInput = document.getElementById('route-from-input');
            if (routeFromInput && document.activeElement !== routeFromInput) routeFromInput.value = state.requestedIcao || codeOaciFinal;
        }
        if (depForNav && getFlightMode() === 'nav') {
            showAlternates(depForNav);
            const toIcao = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase();
            if (toIcao && /^[A-Z][A-Z0-9]{3}$/.test(toIcao)) {
                showFlightPlanner(depForNav, toIcao);
                _lastPlannedDest = toIcao;
            } else {
                clearElevationChart('elevation-profile-container');
            }
        } else if (!_viewingDest) {
            const altC = document.getElementById('alternates-container');
            if (altC) altC.style.display = 'none';
            const fpPanel = document.getElementById('flight-planner-panel');
            if (fpPanel) fpPanel.style.display = 'none';
            clearElevationChart('elevation-profile-container');
        }
        genererGraphique();
    }

    function chercherParallel(listeCodes, codeDemandeInitial, siEchec = null) {
        if (perime()) return;
        const topN = listeCodes.slice(0, 30);
        if (topN.length === 0) {
            noterAucunMessage();
            textarea.value = tr.errNoMsgNear.replace('{type}', typeMessage.toUpperCase()).replace('{req}', codeDemandeInitial);
            nettoyerUI(); state.lastRenderState=null; genererGraphique(); return;
        }
        const idsStr = topN.map(st => st.code).join(',');
        const url = `https://aviationweather.gov/api/data/${typeMessage.toLowerCase()}?ids=${idsStr}&format=json`;
        
        fetchAvecRelais(url, 'json', null, { prioritaire: true })
            .then(data => {
                if (perime()) return;
                if (!Array.isArray(data) || data.length === 0) {
                    if (siEchec) { siEchec(); return; }
                    throw new Error('No data');
                }
                
                let gagnant = null;
                let gagnantTexte = null;
                for (const st of topN) {
                    const found = data.find(m => m.icaoId === st.code || m.stationId === st.code);
                    if (found) {
                        const txt = found.rawTaf || found.rawTAF || found.rawOb || found.rawMetar || found.rawText || found.raw;
                        if (txt && txt.trim().length > 15 && !/\bNIL\b/i.test(txt)) {
                            gagnant = st;
                            gagnantTexte = txt;
                            break;
                        }
                    }
                }
                
                if (gagnant) traiterSucces(gagnant.code, gagnantTexte, codeDemandeInitial, gagnant);
                else if (siEchec) siEchec();
                else {
                    noterAucunMessage();
                    textarea.value = tr.errNoMsgNear.replace('{type}', typeMessage.toUpperCase()).replace('{req}', codeDemandeInitial);
                    nettoyerUI(); state.lastRenderState=null; genererGraphique();
                }
            })
            .catch((err) => {
                if (perime()) return;
                if (siEchec) { siEchec(); return; }
                restaurerDepartSurEchecTaf();
                const detail = (err && err.message && !err.message.includes('fetch'))
                    ? err.message
                    : tr.errNetwork;
                textarea.value = `${detail} (${codeDemandeInitial})`;
                dataAgeUpdate(null, { offline: true });
                nettoyerUI();
                finAttenteMeteo();
                hideFlightWindow();
            });
    }

    // Terrains voisins : la base locale d'abord (immédiate), la liste des stations d'AviationWeather
    // (souvent 10 à 20 s) seulement si aucun terrain local n'a de message.
    function lancerRechercheZone(lat, lon, targetIcao, targetName) {
        if (perime()) return;
        const locaux = getAirportsInBbox(lat - 1.5, lon - 1.5, lat + 1.5, lon + 1.5)
            .filter(a => /^[A-Z][A-Z0-9]{3}$/.test(a.icao || '') && a.icao !== targetIcao)
            .map(a => ({ code: a.icao, name: a.name || a.icao, lat: a.lat, lon: a.lon, dist: Math.pow(a.lat - lat, 2) + Math.pow((a.lon - lon) * Math.cos(lat * Math.PI / 180), 2) }))
            .sort((a, b) => a.dist - b.dist);
        if (!locaux.length) { rechercheZoneReseau(lat, lon, targetIcao, targetName); return; }
        if (targetIcao) locaux.unshift({ code: targetIcao, name: targetName || targetIcao, lat, lon, dist: 0 });
        chercherParallel(locaux, targetIcao || targetName || locaux[0].code,
            () => rechercheZoneReseau(lat, lon, targetIcao, targetName));
    }

    function rechercheZoneReseau(lat, lon, targetIcao, targetName) {
        if (perime()) return;
        const minLat = lat - 1.5;
        const minLon = lon - 1.5;
        const maxLat = lat + 1.5;
        const maxLon = lon + 1.5;
        
        const noaaUrl = `https://aviationweather.gov/api/data/stationinfo?bbox=${bboxAwc(minLat, minLon, maxLat, maxLon)}&format=json`;
        
        fetchAvecRelais(noaaUrl, 'json', 3600)
            .then(stations => {
                if (perime()) return;
                if (!Array.isArray(stations)) stations = [];
                let aerosTries = stations
                    .map(st => {
                        const code = st.icaoId || st.id;
                        if (!code || !/^[A-Z][A-Z0-9]{3}$/.test(code)) return null;
                        return { code, name: st.site || st.name || code, lat: st.lat, lon: st.lon, dist: Math.pow(st.lat - lat, 2) + Math.pow((st.lon - lon) * Math.cos(lat * Math.PI / 180), 2) };
                    })
                    .filter(Boolean)
                    .sort((a, b) => a.dist - b.dist);
                    
                if (targetIcao) {
                    aerosTries = aerosTries.filter(a => a.code !== targetIcao);
                    aerosTries.unshift({ code: targetIcao, name: targetName || targetIcao, lat, lon, dist: 0 });
                }
                
                if (aerosTries.length > 0) chercherParallel(aerosTries, targetIcao || targetName || aerosTries[0].code);
                else if (targetIcao) chercherParallel([{ code: targetIcao, lat, lon }], targetIcao);
                else { restaurerDepartSurEchecTaf(); textarea.value = tr.errZone; nettoyerUI(); finAttenteMeteo(); hideFlightWindow(); }
            })
            .catch(() => {
                if (perime()) return;
                if (targetIcao) chercherParallel([{ code: targetIcao, lat, lon }], targetIcao);
                else { restaurerDepartSurEchecTaf(); textarea.value = tr.errDb; nettoyerUI(); finAttenteMeteo(); hideFlightWindow(); }
            });
    }

    // Terrain demandé d'abord, seul (une requête rapide) ; la recherche des terrains voisins
    // (liste des stations de la zone, parfois lente) ne part que s'il n'a pas de message.
    const direct = (lat, lon, name) => chercherParallel([{ code: icao, name: name || icao, lat, lon, dist: 0 }], icao,
        () => lancerRechercheZone(lat, lon, icao, name));
    // villeSeule : 4 lettres qui ne sont ni une station ni un terrain connu (« NICE », « LYON », « METZ »).
    // La recherche se limite alors aux villes et villages, pour ne pas afficher la météo d'un lieu sans rapport.
    function chercherParLieu(villeSeule) {
        parLieu = true;
        const filtre = villeSeule ? '&featureType=settlement' : '';
        fetchAvecRelais(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(inputVal)}&format=json&limit=1${filtre}`, 'json')
            .then(data => {
                if (perime()) return;
                if (!data || data.length === 0) {
                    throw new Error(villeSeule
                        ? tr.errNoMsgNear.replace('{type}', typeMessage.toUpperCase()).replace('{req}', icao)
                        : 'Lieu introuvable sur la carte.');
                }
                lancerRechercheZone(parseFloat(data[0].lat), parseFloat(data[0].lon), null, inputVal);
            })
            .catch(err => {
                if (perime()) return;
                restaurerDepartSurEchecTaf();
                textarea.value = I18N[state.lang].lblErrorPrefix + err.message;
                state.warningMessage = '';
                state.lastRenderState = null;
                genererGraphique();
                nettoyerUI();
            });
    }
    if (estCode) {
        fetchAvecRelais(`https://aviationweather.gov/api/data/stationinfo?ids=${icao}&format=json`, 'json', 3600, { prioritaire: true })
            .then(data => {
                if (perime()) return;
                if (data && data.length > 0) direct(data[0].lat, data[0].lon, data[0].site || data[0].name);
                else {
                    const localApt = getAirportByICAO(icao);
                    if (localApt && localApt.lat != null && localApt.lon != null) {
                        direct(localApt.lat, localApt.lon, localApt.name);
                    } else {
                        chercherParLieu(true);
                    }
                }
            })
            .catch(() => {
                const localApt = getAirportByICAO(icao);
                if (localApt && localApt.lat != null && localApt.lon != null) {
                    direct(localApt.lat, localApt.lon, localApt.name);
                } else {
                    chercherParallel([{ code: icao }], icao);
                }
            });
        return;
    }

    chercherParLieu(false);
}

function _retirerEcranLancement() {
    const el = document.getElementById('app-boot');
    if (!el || el.classList.contains('is-done')) return;
    el.classList.add('is-done');
    setTimeout(() => el.remove(), 300);
}
setTimeout(_retirerEcranLancement, 15000);
document.addEventListener('DOMContentLoaded', async function () {
    await applyLocalOverride();
    initTheme();
    initFlightMode();
    initCockpitMode();
    initPanelOrder();
    initWatchdog();
    if ('serviceWorker' in navigator) initMiseAJour();

    sanitizeStorage(); await initAirportsDB(_pointsDuDemarrage());
    if (basePartielle()) document.addEventListener('meteo-affichee', () => setTimeout(chargerBaseComplete, 1500), { once: true });
    const siaDejaCharge = siaAuxCharge();
    Promise.all([loadFreqSources().catch(() => null), loadSiaAux().catch(() => null)]).then(() => {
        if (!siaDejaCharge && state.lastRenderState) {
            state.lastRenderState = null;
            state.refreshCallback?.();
        }
        if (!siaDejaCharge) document.dispatchEvent(new CustomEvent('sia-aux-charge'));
        const dates = [getSiaAirac(), getSiaAuxAirac()].filter(Boolean).sort();
        const airac = dates[0];
        const el = document.getElementById('sia-airac');
        if (el && airac) {
            // Textes dans I18N (audit du 06/12/2026 : le bandeau était en français même en anglais).
            const L = I18N[state.lang] || I18N.fr;
            el.textContent = L.airacMaj.replace('{date}', airac.split('-').reverse().join('/'));
            const info = airacCycleInfo(airac);
            if (info?.expired) {
                el.textContent += L.airacPerime.replace('{date}', new Date(info.nextMs).toISOString().slice(0, 10).split('-').reverse().join('/'));
                el.style.color = 'var(--c-bad)';
                el.title = L.airacPerimeTitre;
            }
        }
    }).catch(() => {});
    try {
        const src = document.querySelector('script[src*="js/app.js"]')?.src || '';
        window.APP_VERSION = (src.match(/v=([\d.]+|test\.\d+)/) || [])[1] || '?';
        const build = document.getElementById('app-build');
        if (build) build.textContent = 'v' + window.APP_VERSION;
        console.info('%c✈ météo VFR %cv' + window.APP_VERSION, 'font-weight:700;color:#38BDF8', 'color:#94A3B8');
    } catch {  }

    state.refreshCallback = genererGraphique;
    // La langue choisie est reprise au lancement suivant.
    let _langue = 'fr';
    try { if (localStorage.getItem('prevol-lang') === 'en') _langue = 'en'; } catch {}
    setLanguage(_langue);
    if (/(^|\.)papabear56\.(pages-perso\.)?free\.fr$/i.test(location.hostname)) {
        chargerModule('./demenagement-ui.js').then(m => m.proposerDemenagement(_langue)).catch(() => {});
    }
    // Synchronisation des appareils par code secret (js/sync-ui.js, menu Réglages).
    chargerModule('./sync-ui.js').then(m => m.initSynchro()).catch(() => {});
    chargerModule('./compteur-ui.js').then(m => m.initCompteur()).catch(() => {});
    document.getElementById('tafInput').addEventListener('input', handleInput);
    document.getElementById('tafInput').addEventListener('scroll', handleScroll);
    const _tafInput = document.getElementById('tafInput');
    const _editorContainer = document.querySelector('.editor-container');
    // Message brut replié sur une ligne par défaut : le verdict et les tuiles décodées passent avant.
    // Il se déplie au focus ou par le bouton, et le choix du pilote est mémorisé.
    const _editorToggle = document.getElementById('btn-editor-toggle');
    const EDITOR_KEY = 'prevol-editor-replie';
    let _editorReplie = true;
    try { _editorReplie = localStorage.getItem(EDITOR_KEY) !== '0'; } catch {}
    function _autoResizeEditor() {
        if (!_tafInput || !_editorContainer) return;
        _tafInput.style.height = 'auto';
        _tafInput.style.alignSelf = 'start';
        _editorContainer.style.height = 'auto';
        const cs = getComputedStyle(_tafInput);
        const lhPx = parseFloat(cs.lineHeight) || 22.4;
        const cap = parseFloat(getComputedStyle(_editorContainer).maxHeight) || 280;
        const vides = ((_tafInput.value.match(/^\s+|\s+$/g) || []).join('').match(/\n/g) || []).length;
        const plein = Math.max(48, _tafInput.scrollHeight + 4 - vides * lhPx);
        const uneLigne = Math.max(48, Math.ceil(lhPx + 26));
        // Plusieurs lignes seulement si le texte dépasse d'au moins une demi-ligne (la marge de 4 px n'en est pas une).
        const multiLigne = plein - uneLigne > lhPx / 2;
        const replie = _editorReplie && document.activeElement !== _tafInput && multiLigne;
        const h = Math.min(replie ? uneLigne : cap, plein);
        _tafInput.style.alignSelf = '';
        _tafInput.style.height = h + 'px';
        _editorContainer.style.height = h + 'px';
        _editorContainer.classList.toggle('is-collapsed', replie);
        if (replie) { _tafInput.scrollTop = 0; handleScroll(); }
        if (_editorToggle) {
            _editorToggle.hidden = !multiLigne;
            _editorToggle.setAttribute('aria-expanded', String(!replie));
            const tr = I18N[state.lang] || I18N.fr;
            const lbl = document.getElementById('lbl-editor-toggle');
            if (lbl) lbl.textContent = replie ? tr.editorExpand : tr.editorCollapse;
        }
    }
    _tafInput.setAttribute('rows', '1');
    _tafInput.addEventListener('input', _autoResizeEditor);
    _tafInput.addEventListener('focus', _autoResizeEditor);
    _tafInput.addEventListener('blur', _autoResizeEditor);
    _editorToggle?.addEventListener('click', () => {
        _editorReplie = !_editorContainer.classList.contains('is-collapsed');
        try { localStorage.setItem(EDITOR_KEY, _editorReplie ? '1' : '0'); } catch {}
        _autoResizeEditor();
    });
    window.addEventListener('lang-changed', _autoResizeEditor);
    const _origTafSet = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    Object.defineProperty(_tafInput, 'value', {
        get: Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').get,
        set(v) { _origTafSet.call(this, v); _autoResizeEditor(); updateHighlights(); },
    });
    _autoResizeEditor();
    document.getElementById('btn-lang-toggle').addEventListener('click', toggleLanguage);
    document.addEventListener('theme-changed', () => {
        state.lastRenderState = null;
        genererGraphique();
        refreshElevationChart();
    });
    document.addEventListener('airspace-ctx-updated', () => {
        state.lastRenderState = null;
        genererGraphique();
    });
    window.addEventListener('lang-changed', () => {
        const icao = state.requestedIcao;
        if (icao) {
            showTakeoffWidget(icao);
            refreshWbWidget(icao);
            showFrequenciesWidget(icao);
            if (getFlightMode() === 'nav') {
                const depForNav = _viewingDest ? _depIcao : icao;
                if (depForNav) {
                    showAlternates(depForNav);
                    const toIcao = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase();
                    if (toIcao && /^[A-Z][A-Z0-9]{3}$/.test(toIcao)) {
                        showFlightPlanner(depForNav, toIcao);
                    }
                }
            }
            refreshElevationChart();
        }
    });
    window.addEventListener('navplan-changed', () => {
        const icao = state.requestedIcao;
        if (icao) refreshWbWidget(icao);
    });
    // Chargement modifié dans le centrage : la masse change les distances de piste (au-delà de la masse de
    // référence du manuel) et donc le verdict. Recalcul seulement quand une masse a réellement changé.
    let _wbMasseVue = null, _wbMasseMinuteur = null;
    document.addEventListener('wb-recalc', (e) => {
        const d = e.detail || {};
        const cle = `${d.acId}|${d.massKg}|${d.escales}`;
        if (_wbMasseVue === null || d.acId == null) { _wbMasseVue = cle; return; }
        if (cle === _wbMasseVue) return;
        _wbMasseVue = cle;
        clearTimeout(_wbMasseMinuteur);
        _wbMasseMinuteur = setTimeout(() => {
            const icao = state.requestedIcao;
            if (!icao) return;
            showTakeoffWidget(icao);
            try { renderGoNoGo(); } catch { /* verdict indisponible : le widget piste reste à jour */ }
        }, 300);
    });
    let _fleetRefreshBusy = false;
    document.addEventListener('fleet-changed', () => {
        if (_fleetRefreshBusy) return;
        _fleetRefreshBusy = true;
        try {
            const icao = state.requestedIcao;
            if (icao) {
                showTakeoffWidget(icao);
                refreshWbWidget(icao);
            }
            const to = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase();
            if (getFlightMode() === 'nav' && /^[A-Z][A-Z0-9]{3}$/.test(to)) {
                handleDestinationChange();
            }
        } finally {
            _fleetRefreshBusy = false;
        }
    });
    document.getElementById('btn-theme').addEventListener('click', toggleTheme);
    initSettingsMenu();
    initBriefingNav();
    document.getElementById('btn-cockpit-mode')?.addEventListener('click', toggleCockpitMode);
    document.getElementById('btn-share')?.addEventListener('click', openShareModal);
    document.getElementById('btn-watchdog')?.addEventListener('click', () => {
        openWatchdogPanel();
        const btn = document.getElementById('btn-watchdog');
        const s = getWatchdogSettings();
        btn.classList.toggle('active', s.enabled);
    });
    const wdBtn = document.getElementById('btn-watchdog');
    if (wdBtn) wdBtn.classList.toggle('active', getWatchdogSettings().enabled);
    document.getElementById('btn-fetch-metar').addEventListener('click', () => telechargerMessage('metar'));
    document.getElementById('btn-fetch-taf').addEventListener('click', () => telechargerMessage('taf'));
    
    document.getElementById('icaoInput').addEventListener('keyup', function (e) { if (e.key === 'Enter') telechargerMessage('metar'); });
    
    document.getElementById('btn-add-favorite').addEventListener('click', () => {
        const icao = document.getElementById('icaoInput').value.trim().toUpperCase();
        if (icao.length === 4) { toggleFavorite(icao); updateFavoritesUI(_selectAndFetch); }
    });
    // Code OACI affiché dans chaque bouton du sélecteur départ / destination, tenu à jour
    // à chaque changement des champs de route, y compris quand le code les remplit.
    const _majCodesDepDest = () => {
        const code = (id) => {
            const v = (document.getElementById(id)?.value || '').trim().toUpperCase();
            return /^[A-Z][A-Z0-9]{3}$/.test(v) ? v : '';
        };
        const dep = document.getElementById('dep-dest-code-dep');
        const dest = document.getElementById('dep-dest-code-dest');
        if (dep) dep.textContent = code('route-from-input');
        if (dest) dest.textContent = code('route-to-input');
    };
    const _valeurNative = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    ['route-from-input', 'route-to-input'].forEach(id => {
        const champ = document.getElementById(id);
        if (!champ || !_valeurNative) return;
        Object.defineProperty(champ, 'value', {
            configurable: true,
            get() { return _valeurNative.get.call(this); },
            set(v) { _valeurNative.set.call(this, v); _majCodesDepDest(); },
        });
        champ.addEventListener('input', _majCodesDepDest);
    });
    _majCodesDepDest();
    document.querySelectorAll('.dep-dest-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const input = document.getElementById('icaoInput');
            const action = basculeDepDest(btn.dataset.side, {
                affiche: input.value,
                depart: document.getElementById('route-from-input')?.value,
                destination: document.getElementById('route-to-input')?.value,
                departMemo: _depIcao,
                vueDest: _viewingDest,
            });
            if (!action) return;
            _depIcao = action.departMemo;
            _viewingDest = action.vueDest;
            input.value = action.icao;
            telechargerMessage(action.message);
            document.querySelectorAll('.dep-dest-btn').forEach(b => b.classList.toggle('active', b === btn));
        });
    });
    const mapToggle = document.getElementById('regional-map-toggle');
    if (mapToggle) mapToggle.addEventListener('click', () => {
        toggleRegionalMap();
    });
    makeHeaderAccessible(mapToggle, document.getElementById('regional-map-panel'), document.getElementById('regional-map-body'));
    const altToggle = document.getElementById('alternates-toggle');
    if (altToggle) {
        altToggle.addEventListener('click', () => {
            document.getElementById('alternates-container')?.classList.toggle('open');
        });
    }
    makeHeaderAccessible(altToggle, document.getElementById('alternates-container'), document.getElementById('alternates-body'));
    const routeToInput = document.getElementById('route-to-input');
    if (routeToInput) {
        routeToInput.addEventListener('input', () => {
            routeToInput.value = routeToInput.value.toUpperCase();
            handleDestinationChange();
        });
    }
    const routeFromInput = document.getElementById('route-from-input');
    const _applyDepartureFromField = () => {
        const code = routeFromInput.value.trim().toUpperCase();
        if (!/^[A-Z][A-Z0-9]{3}$/.test(code)) return;
        const input = document.getElementById('icaoInput');
        if (input) input.value = code;
        _depIcao = null;
        _viewingDest = false;
        document.querySelectorAll('.dep-dest-btn').forEach(b => b.classList.toggle('active', b.dataset.side === 'dep'));
        telechargerMessage('metar');
    };
    if (routeFromInput) {
        routeFromInput.addEventListener('focus', () => routeFromInput.select());
        routeFromInput.addEventListener('input', () => {
            routeFromInput.value = routeFromInput.value.toUpperCase();
            if (/^[A-Z][A-Z0-9]{3}$/.test(routeFromInput.value.trim())) _applyDepartureFromField();
        });
        routeFromInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') _applyDepartureFromField();
        });
        routeFromInput.addEventListener('blur', () => {
            if (!/^[A-Z][A-Z0-9]{3}$/.test(routeFromInput.value.trim())) {
                routeFromInput.value = _navDepRef() || '';
            }
        });
        initAutocomplete('route-from-input', (icao) => {
            routeFromInput.value = icao.toUpperCase();
            _applyDepartureFromField();
        }, {
            formatItem: _formatDestItem,
            filterList: _sortDestMatches,
            requireIcao: true,
            preferLocal: true,
        });
    }
    document.addEventListener('remove-waypoint', (e) => {
        const icao = e.detail?.icao;
        if (!icao) return;
        const wpInput = document.getElementById('fp-waypoints');
        if (!wpInput) return;
        retirerPoint(icao, () => {
            const wps = parseWaypointsField(wpInput.value).filter(w => w !== icao);
            wpInput.value = formatWaypointsField(wps);
            wpInput.dispatchEvent(new Event('change'));
        });
    });
    window.addEventListener('navplan-changed', _scheduleRouteAlternates);
    initAutocomplete('route-to-input', (icao) => {
        const toInput = document.getElementById('route-to-input');
        if (toInput) toInput.value = icao.toUpperCase();
        handleDestinationChange();
    }, {
        formatItem: _formatDestItem,
        filterList: _sortDestMatches,
        requireIcao: true,
        preferLocal: true,
    });
    // Escale de l'aller-retour, modifiable dans la barre de route (même recherche que la destination).
    initAutocomplete('route-escale-input', (icao) => {
        const inp = document.getElementById('route-escale-input');
        if (inp) { inp.value = icao.toUpperCase(); inp.blur(); }
        changerEscale(icao);
    }, {
        formatItem: _formatDestItem,
        filterList: _sortDestMatches,
        requireIcao: true,
        preferLocal: true,
    });
    const escaleInput = document.getElementById('route-escale-input');
    // Tout sélectionner à l'entrée dans le champ (après le clic, qui sinon replace le curseur) : la frappe remplace l'escale.
    escaleInput?.addEventListener('focus', () => setTimeout(() => escaleInput.select(), 0));
    escaleInput?.addEventListener('change', () => {
        // Saisie directe d'un code OACI validée par Entrée ou en quittant le champ ; un nom passe par la liste.
        const v = escaleInput.value.trim().toUpperCase();
        if (/^[A-Z][A-Z0-9]{3}$/.test(v)) changerEscale(v);
    });
    escaleInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { escaleInput.blur(); changerEscale(''); }
    });
    document.addEventListener('set-destination', (e) => {
        const icao = e.detail?.icao;
        if (!icao) return;
        const toInput = document.getElementById('route-to-input');
        if (toInput) {
            toInput.value = icao;
            handleDestinationChange();
        }
    });
    const ajouterWaypoint = (icao, { pose = false } = {}) => {
        if (!icao) return;
        const wpInput = document.getElementById('fp-waypoints');
        const wps = wpInput ? parseWaypointsField(wpInput.value) : [];
        const toIcao = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase();
        if (!toIcao) return;
        const depRef = (_navDepRef() || '').toUpperCase();
        if (icao === depRef || icao === toIcao) return;
        if (pose) {
            const code = String(icao).toUpperCase();
            state.routePoses = [...new Set([...(state.routePoses || []).map(c => String(c).toUpperCase()), code])];
        }
        if (wps.includes(icao)) {
            if (pose && wpInput) wpInput.dispatchEvent(new Event('change'));
            return;
        }
        const idx = cheapestWaypointInsertion(_navDepRef(), wps, toIcao, icao, _icaoCoords);
        const at = (idx == null) ? wps.length : idx;
        const next = [...wps.slice(0, at), icao, ...wps.slice(at)];
        if (wpInput) {
            wpInput.value = formatWaypointsField(next);
            wpInput.dispatchEvent(new Event('change'));
        } else {
            state.route = [depRef, ...next, toIcao];
            showFlightPlanner(depRef, toIcao);
            setTimeout(() => window.dispatchEvent(new CustomEvent('route-changed')), 0);
        }
    };
    document.addEventListener('add-waypoint', (e) => ajouterWaypoint(e.detail?.icao));
    document.addEventListener('add-stop', (e) => ajouterWaypoint(e.detail?.icao, { pose: true }));

    initPlanIo();
    { const { initWakeLock } = await import('./wake-lock.js'); initWakeLock(); }
    initDataAge();
    { const { initSupPanel } = await import('./sup-sia.js'); initSupPanel().catch(() => {}); }
    initAutocomplete('icaoInput', (icao) => { document.getElementById('icaoInput').value = icao; telechargerMessage('metar'); });
    renderSearchHistory('search-history-list', _selectAndFetch);
    updateFavoritesUI(_selectAndFetch);
    const _sideColToggle = (e) => {
        if (window.innerWidth > 1100) return;
        const h3 = e.target.closest('.side-column h3');
        if (h3) h3.closest('.side-column').classList.toggle('expanded');
    };
    document.removeEventListener('click', _sideColToggle);
    document.addEventListener('click', _sideColToggle);
    document.addEventListener('clear-route', () => {
        if (state.requestedIcao) showRegionalMapFor(state.requestedIcao, true);
    });

    // Dossier NOTAM chargé : une piste fermée ne peut plus être la piste retenue au vent (rose, perfs).
    document.addEventListener('notams-updated', () => {
        if (!state.lastParsed) return;
        publishActiveRunway(getAirportByICAO(state.requestedIcao || state.lastParsed?.code));
        state.lastRenderState = null;
        genererGraphique();
    });

    document.addEventListener('click', (e) => {
        const bubble = e.target.closest('.rwy-bubble');
        if (bubble) {
            state.forcedRunway = basculerPiste(state.forcedRunway, bubble.dataset.rwyId);
            publishActiveRunway(getAirportByICAO(state.requestedIcao || state.lastParsed?.code));
            state.lastRenderState = null;
            genererGraphique();
        }
    });

    const canvas = document.getElementById('tafCanvas');
    let tooltip = document.getElementById('drag-tooltip');
    if (!tooltip) {
        tooltip = document.createElement('div');
        tooltip.id = 'drag-tooltip';
        tooltip.className = 'canvas-tooltip';
        document.body.appendChild(tooltip);
    }
    let dragRafId = null;
    function scheduleDragRender() {
        if (dragRafId) return;
        dragRafId = requestAnimationFrame(() => {
            dragRafId = null;
            state.lastRenderState = null;
            genererGraphique();
        });
    }
    function cancelDragRender() {
        if (dragRafId) { cancelAnimationFrame(dragRafId); dragRafId = null; }
    }

    function getHourFromMouse(e) {
        const rect = canvas.getBoundingClientRect();
        const clientX = e.touches && e.touches.length > 0 ? e.touches[0].clientX : e.clientX;
        const mouseX = clientX - rect.left;
        const m = state.graphMetrics;
        if (!m) return null;
        let clampedX = Math.max(m.startX, Math.min(mouseX, m.endX));
        return m.startH + (clampedX - m.startX) / m.pxPerH;
    }

    function handleDrag(e) {
        if (!state.lastParsed || state.lastParsed.isMetar) return;
        
        const rawHour = getHourFromMouse(e);
        if (rawHour === null) return;

        state.manualTargetHour = Math.round(rawHour * 4) / 4;
        state.isDragging = true;
        
        let zuluH = Math.floor(state.manualTargetHour) % 24; 
        if (zuluH < 0) zuluH += 24;
        let zuluM = Math.round((state.manualTargetHour - Math.floor(state.manualTargetHour)) * 60); 
        if (zuluM === 60) { zuluM = 0; zuluH = (zuluH + 1) % 24; }
        
	    const timeStr = String(zuluH).padStart(2, '0') + 'h' + String(zuluM).padStart(2, '0') + 'Z';
	        tooltip.innerHTML = `${I18N[state.lang].lblPlannedArrival} ${timeStr}`;
        
        const clientX = e.touches && e.touches.length > 0 ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches && e.touches.length > 0 ? e.touches[0].clientY : e.clientY;
        const ttRect = tooltip.getBoundingClientRect();
        const margin = 10;
        const clampedX = Math.max(ttRect.width / 2 + margin, Math.min(clientX, window.innerWidth - ttRect.width / 2 - margin));
        const clampedY = Math.max(ttRect.height + margin, clientY);
        tooltip.style.left = clampedX + 'px';
        tooltip.style.top = clampedY + 'px';
        scheduleDragRender();
    }
    let touchGhostUntil = 0;
    canvas.addEventListener('touchstart', () => { touchGhostUntil = Date.now() + 800; }, { passive: true });
    const isTouchGhost = () => Date.now() < touchGhostUntil;
    const tafDisplayed = () => !!(state.lastParsed && !state.lastParsed.isMetar);

    canvas.addEventListener('touchstart', (e) => {
        if (!tafDisplayed()) return;
        state.isDragging = true;
        tooltip.style.opacity = '1';
        handleDrag(e);
    }, { passive: true });

    canvas.addEventListener('touchmove', (e) => {
        if (state.isDragging) { handleDrag(e); e.preventDefault(); }
    }, { passive: false });

    window.addEventListener('touchend', () => {
        if (state.isDragging) {
            state.isDragging = false;
            tooltip.style.opacity = '0';
            cancelDragRender();
            state.lastRenderState = null; genererGraphique();
        }
    });

    canvas.addEventListener('mousedown', (e) => {
        if (isTouchGhost()) return;
        state.isDragging = true;
        tooltip.style.opacity = '1';
        handleDrag(e);
    });
    
    canvas.addEventListener('mousemove', (e) => {
        if (!state.lastParsed || state.lastParsed.isMetar) { canvas.style.cursor = 'default'; return; }
        const m = state.graphMetrics;
        const rect = canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        if (m && mouseX >= m.startX - 10 && mouseX <= m.endX + 10) canvas.style.cursor = 'ew-resize';
        else canvas.style.cursor = 'default';
        if (state.isDragging) handleDrag(e);
    });
    
    window.addEventListener('mouseup', () => {
        if (state.isDragging) {
            state.isDragging = false;
            tooltip.style.opacity = '0';
            cancelDragRender();
            state.lastRenderState = null; genererGraphique();
        }
    });

    canvas.addEventListener('dblclick', () => {
        state.manualTargetHour = null;
        state.isDragging = false;
        tooltip.style.opacity = '0';
        cancelDragRender();
        state.lastRenderState = null; genererGraphique();
    });

    let resizeDebounce = null;
    const resizeObserver = new ResizeObserver(() => {
        if (resizeDebounce) clearTimeout(resizeDebounce);
        resizeDebounce = setTimeout(() => { state.lastRenderState = null; genererGraphique(); }, 60);
    });
    resizeObserver.observe(document.getElementById('graphScroll'));
    if (hasPermalink() || loadRouteSnapshot()?.mode === 'nav') await chargerModulesLourds().catch(() => {});
    if (hasPermalink()) {
        const link = permalienValide(readPermalink());
        if (link.icao) {
            const input = document.getElementById('icaoInput');
            if (input) input.value = link.icao;
            if (link.mode === 'nav') setFlightMode('nav');
            const destVal = link.dest;
            if (destVal) {
                const toInput = document.getElementById('route-to-input');
                if (toInput) toInput.value = destVal;
                const apt = getAirportByICAO(destVal);
                const toNameEl = document.getElementById('route-to-name');
                if (toNameEl) toNameEl.textContent = apt?.name || (state.lang === 'fr' ? '(terrain inconnu)' : '(unknown airfield)');
            }
            setTimeout(() => {
                telechargerMessage(link.taf ? 'taf' : 'metar');
                // Heure du graphique partagée : posée après la remise à zéro du chargement, avant le tracé.
                if (link.t != null) state.manualTargetHour = link.t;
            }, 300);
            if (destVal && link.wp) {
                const wps = link.wp;
                const inject = (tries) => {
                    const wpInput = document.getElementById('fp-waypoints');
                    if (wpInput && !wpInput.value.trim()) {
                        wpInput.value = wps;
                        wpInput.dispatchEvent(new Event('change'));
                    } else if (tries > 0) {
                        setTimeout(() => inject(tries - 1), 900);
                    }
                };
                setTimeout(() => inject(12), 2500);
            }
        }
    } else if (_restoreSavedRoute()) {
        _routePersistReady = true;
    } else {
        _routePersistReady = true;
        const icaoToLoad = _terrainDuDemarrage();
        if (icaoToLoad) {
            const input = document.getElementById('icaoInput');
            if (input) input.value = icaoToLoad;
            setTimeout(() => telechargerMessage('metar'), 300);
        }
        initGeoDepart(icaoToLoad, (icao) => {
            const input = document.getElementById('icaoInput');
            if (input) input.value = icao;
            telechargerMessage('metar');
        });
    }
    requestAnimationFrame(_retirerEcranLancement);
    prechargerModulesLourds();
});

function _terrainDuDemarrage() {
    const startupIcao = getStartupFavorite();
    const lastIcao = (() => { try { return localStorage.getItem('last-icao'); } catch { return null; } })();
    return (startupIcao && /^[A-Z][A-Z0-9]{3}$/.test(startupIcao))
        ? startupIcao
        : (lastIcao && /^[A-Z][A-Z0-9]{3}$/.test(lastIcao) ? lastIcao : 'LFRV');
}
function _pointsDuDemarrage() {
    if (hasPermalink()) {
        const { icao, dest, wp } = permalienValide(readPermalink());
        return [icao, dest, ...(wp ? parseWaypointsField(wp) : [])];
    }
    const snap = loadRouteSnapshot();
    return snap?.mode === 'nav' ? [snap.dep, snap.dest, ...(snap.wps || [])] : [_terrainDuDemarrage()];
}
let _routePersistReady = false;
function _saveRoute() {
    if (!_routePersistReady) return;
    const plan = readCurrentPlan();
    saveRouteSnapshot(buildRouteSnapshot(plan, {
        mode: getFlightMode(),
        dep: _navDepRef() || plan.dep,
        poses: state.routePoses,
        touches: state.routeTouches,
    }));
}
function _restoreSavedRoute() {
    const snap = loadRouteSnapshot();
    if (snap?.mode !== 'nav') return false;
    setFlightMode('nav', { focus: false });
    if (!snap.dest) {
        const input = document.getElementById('icaoInput');
        if (input) input.value = snap.dep;
        setTimeout(() => telechargerMessage('metar'), 300);
        return true;
    }
    restorePlan({ dep: snap.dep, dest: snap.dest, wps: snap.wps }, {
        cruiseAltFt: snap.cruiseAltFt, tasKt: snap.tasKt, burnLph: snap.burnLph, night: snap.night,
        poses: snap.poses, touches: snap.touches,
    });
    return true;
}
if (typeof window !== 'undefined') {
    let t = null;
    const plus_tard = () => { clearTimeout(t); t = setTimeout(_saveRoute, 300); };
    window.addEventListener('navplan-changed', plus_tard);
    document.addEventListener('clear-route', plus_tard);
    document.addEventListener('input', (e) => { if (e.target?.id === 'route-to-input') plus_tard(); });
    document.addEventListener('click', (e) => { if (e.target?.closest?.('#flight-mode-toggle')) plus_tard(); });
}

// Menu Réglages : flotte, thème et notice, rangés derrière un seul bouton de la barre d'outils (la langue reste visible à part).
function initSettingsMenu() {
    const btn = document.getElementById('btn-settings');
    const menu = document.getElementById('settings-menu');
    if (!btn || !menu) return;
    const ouvrir = (oui) => {
        menu.hidden = !oui;
        btn.setAttribute('aria-expanded', String(oui));
        btn.classList.toggle('active', oui);
    };
    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        ouvrir(menu.hidden);
        if (!menu.hidden) menu.querySelector('button')?.focus();
    });
    menu.addEventListener('click', () => ouvrir(false));
    // Flotte : à la fermeture, les widgets qui dépendent de l'avion (performances, centrage) se recalculent.
    document.getElementById('btn-fleet')?.addEventListener('click', () => {
        import('./fleet-ui.js').then(({ openFleetManager }) => openFleetManager(() => {
            const icao = state.requestedIcao;
            if (!icao) return;
            showTakeoffWidget(icao);
            refreshWbWidget(icao);
            state.lastRenderState = null;
            state.refreshCallback?.();
        })).catch(signalerModuleIndisponible);
    });
    // Qualification VFR de nuit : la nuit passe de NO-GO à PRUDENCE, le verdict se recalcule aussitôt.
    const nuit = document.getElementById('btn-night-rating');
    if (nuit) {
        import('./go-nogo.js').then(({ qualifNuitPilote, setQualifNuitPilote }) => {
            nuit.setAttribute('aria-checked', String(qualifNuitPilote()));
            nuit.addEventListener('click', () => {
                const oui = !qualifNuitPilote();
                setQualifNuitPilote(oui);
                nuit.setAttribute('aria-checked', String(oui));
                state.lastRenderState = null;
                state.refreshCallback?.();
            });
        }).catch(signalerModuleIndisponible);
    }
    document.addEventListener('click', (e) => {
        if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) ouvrir(false);
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !menu.hidden) { ouvrir(false); btn.focus(); }
    });
}
