import { state, escapeHtml } from './core.js';
import { signalerModuleIndisponible } from './bandeaux.js';
import { makeCollapsible } from './collapsible.js';
import { mountTakeoffProfile, mountLandingProfile } from './takeoff-profile.js';
import {
    evaluateTakeoffPerformance, evaluateLandingPerformance, evaluateLandingAtDestination, evaluateTakeoffAtStop,
    getRunwayLength, getAircraftRef, getActiveRunwayNameForIcao, _parseWindForAxial, _windsForActiveRunway, stopoverIcaos, ftToMNeed, ftToMAvail, estTouchEscale,
} from './takeoff-performance.js';
import { getFleet, getActiveAircraft, getActiveAircraftId, setActiveAircraft } from './aircraft-fleet.js';
import { getDeclinationForIcao } from './magvar.js';
import { getActiveRunwaySurfaceInfo, surfaceLabel, isSoftSurface } from './runway-surface.js';
import { getSiaAirfield } from './sia-data.js';
let _ldgSeq = 0;
let _estSeq = 0;
export function showTakeoffWidget(icao) {
    const container = document.getElementById('takeoff-widget');
    if (!container) return;

    if (!icao) {
        container.style.display = 'none';
        return;
    }

    let result = evaluateTakeoffPerformance(icao);
    const isNav = document.body.classList.contains('mode-nav');
    const destInput = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase();
    const hasNavDest = isNav && /^[A-Z][A-Z0-9]{3}$/.test(destInput);
    if (!result && !hasNavDest) {
        container.style.display = 'none';
        _renderWithNearestMetar(container, icao);
        return;
    }
    // Météo affichée d'une autre station (terrain sans METAR, ou arrivée consultée) :
    // le décollage se calcule quand même, sur le METAR du départ ou de la station la plus proche.
    if (!result) {
        _renderWidget(container, null, icao, null);
        _renderWithNearestMetar(container, icao);
        return;
    }
    ++_estSeq;
    _renderWidget(container, result, icao, null);
}
function _renderWidget(container, result, icao, note) {
    const isFr = state.lang === 'fr';
    const body = makeCollapsible(container, isFr ? 'Performances piste' : 'Runway performance', 'plane-takeoff');
    const header = container.querySelector('.collapsible-header');
    if (header && !header.querySelector('#to-fleet-btn')) {
        const lblManage = isFr ? 'Gérer la flotte' : 'Manage fleet';
        const fleetBtn = document.createElement('button');
        fleetBtn.id = 'to-fleet-btn';
        fleetBtn.className = 'fleet-open-btn';
        fleetBtn.title = lblManage;
        fleetBtn.style.cssText = 'background:none; border:1px solid var(--border-color); color:var(--text-muted); border-radius:6px; padding:3px 8px; font-size:var(--fs-legende); cursor:pointer; display:flex; align-items:center; gap:4px; margin-left:auto; margin-right:8px;';
        fleetBtn.innerHTML = `<i data-lucide="plane" style="width:14px;height:14px;"></i> ${isFr ? 'Flotte' : 'Fleet'}`;
        fleetBtn.addEventListener('click', (e) => e.stopPropagation());
        header.appendChild(fleetBtn);
        if (window.lucide) window.lucide.createIcons({ root: header });
    }

    render(body, result, icao);
    if (note) {
        body.insertAdjacentHTML('afterbegin',
            `<div class="to-alert-note">⚠ ${note}</div>`);
    }
    container.style.display = 'block';
}
async function _renderWithNearestMetar(container, icao) {
    const seq = ++_estSeq;
    // Rien d'exploitable : le message d'attente du décollage (s'il est affiché) le dit.
    const _echec = () => {
        if (seq !== _estSeq) return;
        const ph = container.querySelector('.to-placeholder');
        if (!ph) return;
        const isFr = state.lang === 'fr';
        ph.textContent = isFr
            ? `Décollage · ${icao} — aucun METAR exploitable au départ ni à proximité : décollage non calculé.`
            : `Takeoff · ${icao} — no usable METAR at departure or nearby: takeoff not computed.`;
    };
    try {
        const { fetchMetarWithFallback, evaluateTakeoffFromRaw, getRunwayLength } =
            await import('./takeoff-performance.js');
        const { parseMetarQnhOat } = await import('./core.js');
        const mb = await fetchMetarWithFallback(icao);
        if (!mb?.raw) return _echec();
        if (seq !== _estSeq) return;
        const { qnh, oat } = parseMetarQnhOat(mb.raw) || {};
        if (qnh == null || oat == null) return _echec();
        if (seq !== _estSeq) return;
        const apt = (await import('./ui-module.js')).getAirportByICAO(icao);
        const elevationFt = getSiaAirfield(icao)?.elevFt ?? ((apt && typeof apt.elevation === 'number') ? apt.elevation : null);
        const result = evaluateTakeoffFromRaw(icao, { raw: mb.raw, qnh, oat, elevationFt });
        if (!result) return _echec();
        if (seq !== _estSeq) return;
        const isFr = state.lang === 'fr';
        // METAR du terrain lui-même (arrivée affichée à l'écran) : pas d'estimation à signaler.
        const src = mb.from
            ? (isFr ? `météo estimée — METAR ${mb.from} à ${mb.distNm ?? '?'} NM` : `estimated weather — METAR ${mb.from}, ${mb.distNm ?? '?'} NM`)
            : null;
        _renderWidget(container, result, icao, src);
    } catch { _echec(); }
}
// Comme le dossier PDF : requis au mètre supérieur, disponible (et marge) au mètre inférieur (audit du 06/12/2026).
function ftToM(ft) { return ftToMNeed(ft); }
function ftToMDispo(ft) { return ftToMAvail(ft); }
function _surfaceState(state, isFr) {
    if (state === 'contaminated') return isFr ? 'contaminée' : 'contaminated';
    if (state === 'wet') return isFr ? 'humide' : 'wet';
    return '';
}

const _lvlColor = (lvl) => lvl === 'danger' ? 'var(--c-bad)' : (lvl === 'caution' || lvl === 'limitative' ? 'var(--c-warn)' : 'var(--c-ok)');
// etape : true (étape posée) ou 'div' (terrain de dégagement)
const _ldgQuoi = (etape, isFr) => etape === 'div' ? (isFr ? ' dégagement' : ' alternate') : (etape ? (isFr ? ' étape' : ' stopover') : '');
function _ldgTitleHTML(icao, isFr, etape) {
    return `
                    <div class="to-kicker">
                        <i data-lucide="plane-landing" style="width:14px;height:14px;"></i>
                        ${isFr ? 'Atterrissage' : 'Landing'}${_ldgQuoi(etape, isFr)} · ${escapeHtml(icao)}
                    </div>`;
}
function _ldgLoadingHTML(icao, isFr, etape) {
    return _ldgTitleHTML(icao, isFr, etape) + `
                    <div class="to-empty">
                        <i data-lucide="loader-2" style="width:16px;height:16px;animation:spin 1s linear infinite;vertical-align:middle;margin-right:6px;"></i>
                        ${isFr ? `Calcul de l'atterrissage à ${escapeHtml(icao)} (météo du terrain)…` : `Computing landing at ${escapeHtml(icao)} (airfield weather)…`}
                    </div>`;
}
function _ldgNoMetarHTML(icao, isFr, etape) {
    return _ldgTitleHTML(icao, isFr, etape) + `
                    <div class="to-empty-sm">
                        ${isFr ? `Aucun METAR pour ${escapeHtml(icao)} ni à proximité — atterrissage non calculé.` : `No METAR for ${escapeHtml(icao)} or nearby — landing not computed.`}
                    </div>`;
}
function _fillLanding(host, landing, icao, isFr, etape) {
    if (!landing) {
        host.innerHTML = _ldgNoMetarHTML(icao, isFr, etape);
    } else {
        host.innerHTML = _ldgSectionHTML(landing, icao, isFr, null, etape);
        const prof = host.querySelector('.to-landing-profile');
        if (prof) mountLandingProfile(prof, landing, isFr);
    }
    if (window.lucide) window.lucide.createIcons({ root: host });
}
// Redécollage d'une étape : « T&G » quand l'escale est un touch-and-go, « étape » pour un posé.
const _estTouch = (icao) => estTouchEscale(state.route, state.routePoses, state.routeTouches, icao);
function _tkoStopTitleHTML(icao, isFr) {
    const quoi = _estTouch(icao) ? 'T&G' : (isFr ? 'étape' : 'stopover');
    return `
                    <div class="to-kicker">
                        <i data-lucide="plane-takeoff" style="width:14px;height:14px;"></i>
                        ${isFr ? 'Décollage' : 'Takeoff'} ${quoi} · ${escapeHtml(icao)}
                    </div>`;
}
function _tkoStopLoadingHTML(icao, isFr) {
    return _tkoStopTitleHTML(icao, isFr) + `
                    <div class="to-empty">
                        <i data-lucide="loader-2" style="width:16px;height:16px;animation:spin 1s linear infinite;vertical-align:middle;margin-right:6px;"></i>
                        ${isFr ? `Calcul du décollage à ${escapeHtml(icao)} (météo du terrain)…` : `Computing takeoff at ${escapeHtml(icao)} (airfield weather)…`}
                    </div>`;
}
function _fillTakeoffStop(host, tko, icao, isFr) {
    if (!tko) {
        host.innerHTML = _tkoStopTitleHTML(icao, isFr) + `
                    <div class="to-empty-sm">
                        ${isFr ? `Aucun METAR pour ${escapeHtml(icao)} ni à proximité — décollage non calculé.` : `No METAR for ${escapeHtml(icao)} or nearby — takeoff not computed.`}
                    </div>`;
    } else {
        const src = tko.metarFrom
            ? `<div class="to-alert-note">⚠ ${isFr ? `météo estimée — METAR ${escapeHtml(tko.metarFrom)} à ${tko.metarDistNm ?? '?'} NM` : `estimated weather — METAR ${escapeHtml(tko.metarFrom)}, ${tko.metarDistNm ?? '?'} NM`}</div>`
            : '';
        host.innerHTML = _tkoStopTitleHTML(icao, isFr) + src + _tkoBodyHTML(tko, icao, isFr, tko.runwayName, true) + `
                    <div class="to-help-tight">
                        <i data-lucide="info" style="width:14px;height:14px;vertical-align:middle;"></i>
                        ${isFr
                            ? `Masse à l'escale (carburant consommé jusqu'à l'étape déduit), météo du terrain${_estTouch(icao) ? ' — touch-and-go : distance comptée depuis l’arrêt, la piste restante après le toucher doit la couvrir' : ''}.`
                            : `Mass at the stopover (fuel burnt so far deducted), airfield weather${_estTouch(icao) ? ' — touch-and-go: distance counted from standstill, the runway left after touchdown must cover it' : ''}.`}
                    </div>`;
        const prof = host.querySelector('.to-profile');
        if (prof) mountTakeoffProfile(prof, tko, isFr);
    }
    if (window.lucide) window.lucide.createIcons({ root: host });
}
// Marge de sécurité de la fiche avion déduite de la longueur restante (50 ft majoré)
function _margeTxt(v, isFr) {
    if (v?.fiftyMargined == null || v?.fiftyFt == null) return '';
    const m = ftToM(v.fiftyMargined) - ftToM(v.fiftyFt);
    const pct = v.marginPct ?? 20;
    return isFr ? `(marge ${pct} % déduite : ${m} m)` : `(${pct}% margin deducted: ${m} m)`;
}
function _ldgSectionHTML(landing, icao, isFr, activeRwyFallback, etape = false) {
    const hw = landing.headwindKt;
    const surfInfo = getActiveRunwaySurfaceInfo(icao);
    const ldgLenM = landing.runwayLength != null ? ftToMDispo(landing.runwayLength) : null;
    const rwyLbl = landing.forecast
        ? (isFr ? 'Piste prévue (vent METAR)' : 'Forecast rwy (METAR wind)')
        : (isFr ? 'Piste en service' : 'Runway in use');
    const rwyVal = landing.runwayName || activeRwyFallback;
    return `
            <div class="to-kicker">
                <i data-lucide="plane-landing" style="width:14px;height:14px;"></i>
                ${isFr ? 'Atterrissage' : 'Landing'}${_ldgQuoi(etape, isFr)} · ${escapeHtml(icao)}
            </div>
            ${landing.metarFrom ? `
            <div class="to-help">
                <i data-lucide="info" style="width:14px;height:14px;vertical-align:middle;"></i>
                ${isFr
                    ? `${escapeHtml(icao)} sans METAR propre — météo de <b>${escapeHtml(landing.metarFrom)}</b> (${landing.metarDistNm} NM)`
                    : `${escapeHtml(icao)} has no METAR — weather from <b>${escapeHtml(landing.metarFrom)}</b> (${landing.metarDistNm} NM)`}
            </div>` : ''}
            <div class="to-metrics-grid">
                <span title="${isFr ? 'Le premier chiffre (blanc) = performance calculée du jour, le second (ambre) = distance majorée de la marge de sécurité de l’avion (Flotte) pour la comparaison à la LDA.' : 'First figure (white) = calculated performance, second (amber) = distance with the aircraft safety margin (Fleet) for LDA comparison.'}"><span class="lab">${isFr ? '50 ft corrigé' : '50 ft corrected'} :</span> <span class="val">${ftToM(landing.fiftyFt)}m${landing.fiftyMargined ? ` · <span class="to-warn">${isFr ? 'avec marge' : 'with margin'} +${landing.marginPct ?? 20} % : ${ftToM(landing.fiftyMargined)}m</span>` : ''}</span></span>
                <span><span class="lab">${isFr ? 'Roulement' : 'Roll'} :</span> <span class="val">${ftToM(landing.rollFt)}m</span></span>
                <span><span class="lab">${isFr ? 'Vent' : 'Wind'} :</span> <span class="val" title="${isFr ? 'F : vent de face · A : vent arrière · D/G : composante de travers droite/gauche' : 'H: headwind · T: tailwind · R/L: crosswind right/left'}">${hw == null ? '—' : `${Math.abs(hw)}kt ${hw >= 0 ? (isFr ? 'F' : 'H') : (isFr ? 'A' : 'T')}`}${landing.crosswindKt != null ? ` / ${landing.crosswindKt}kt ${landing.crosswindSide === 'D' ? (isFr ? 'D' : 'R') : (isFr ? 'G' : 'L')}` : ''}</span></span>
                <span><span class="lab">${isFr ? 'Revêtement' : 'Surface'} :</span> <span class="val">${surfInfo ? escapeHtml(surfInfo.label) : '—'}${landing.surfaceFactor > 1
                    ? ` <span class="to-warn">+${Math.round((landing.surfaceFactor - 1) * 100)}%</span>` : ''}</span></span>
                <span><span class="lab">${isFr ? 'Densité-alt.' : 'Density alt.'} :</span> <span class="val">${landing.da}ft</span></span>
            </div>
            <div class="to-landing-profile to-mt10"></div>
            <div class="to-meta-row">
                <span class="to-muted">${rwyLbl} :</span>
                <span class="to-mono">${rwyVal ? 'RWY ' + escapeHtml(rwyVal) : '—'}</span>
                <span class="to-muted">·</span>
                <span class="to-muted">${landing.distLabel ? (isFr ? `Disponible (${escapeHtml(landing.distLabel)})` : `Available (${escapeHtml(landing.distLabel)})`) : (isFr ? 'Longueur de piste' : 'Runway length')} :</span>
                <span class="to-mono">${ldgLenM != null ? ldgLenM + ' m' : '—'}</span>
                ${landing.margin != null ? `
                    <span class="to-aside">${isFr ? 'Restant' : 'Remaining'} :</span>
                    <span style="font-family:'DM Mono',monospace; font-weight:500; color:${_lvlColor(landing.level)};">${landing.margin >= 0 ? '+' : ''}${ftToMDispo(landing.margin)} m</span>
                    <span class="to-note">${_margeTxt(landing, isFr)}</span>
                ` : ''}
            </div>
            <div class="to-help-tight">
                <i data-lucide="info" style="width:14px;height:14px;vertical-align:middle;"></i>
                ${isFr
                    ? `Distances d'arrêt corrigées densité-altitude, vent et état de piste (réf. POH « Atterr. roulement / 50 ft » de la flotte)${landing.forecast ? ' — piste prévue au vent du METAR de l\u2019arrivée, à confirmer en approche' : ''}.`
                    : `Stop distances corrected for density altitude, wind and runway state (fleet POH refs)${landing.forecast ? ' — runway forecast from the arrival METAR wind, confirm on approach' : ''}.`}
            </div>`;
}
// Distances de décollage, profil et piste : départ et redécollage des étapes.
function _tkoBodyHTML(r, icao, isFr, activeRwy, escale = false) {
    const surfInfo = getActiveRunwaySurfaceInfo(icao);
    const surfSoft = surfInfo ? isSoftSurface(surfInfo.code) : false;
    const surfState = (r?.surfaceState && r.surfaceState !== 'dry') ? _surfaceState(r.surfaceState, isFr) : '';
    const ref = getAircraftRef();
    const marginColor = _lvlColor(r.level);
    const rwyLenM = r.runwayLength != null ? ftToMDispo(r.runwayLength) : null;
    const lblRoll = isFr ? 'Roulement' : 'Ground roll';
    const lbl50ft = isFr ? '50 ft corrigé' : '50 ft corrected';
    const lblDa = isFr ? 'Densité-alt.' : 'Density alt.';
    const lblAcRef = isFr ? 'Réf. avion' : 'A/C ref';
    return `
        <div class="to-metrics-grid">
            <span><span class="lab">${lblRoll} :</span> <span class="val">${ftToM(r.groundRoll)}m</span></span>
            <span><span class="lab">${lbl50ft} :</span> <span class="val">${ftToM(r.fiftyFt)}m</span></span>
            <span><span class="lab">${lblDa} :</span> <span class="val">${r.da}ft</span></span>
            <span><span class="lab">${isFr ? 'Revêtement' : 'Surface'} :</span> <span class="val">${surfInfo ? escapeHtml(surfInfo.label) : '—'}${r.surfaceFactor > 1
                ? `${surfState ? ' · ' + surfState : ''} <span style="color:${surfSoft ? 'var(--c-warn)' : 'var(--c-info)'};">+${Math.round((r.surfaceFactor - 1) * 100)}%</span>` : ''}</span></span>
            <span><span class="lab">${isFr ? 'Vent' : 'Wind'} :</span> <span class="val" title="${isFr ? 'F : vent de face · A : vent arrière' : 'H: headwind · T: tailwind'}">${r.headwindKt == null ? '—' : `${Math.abs(r.headwindKt)}kt ${r.headwindKt >= 0 ? (isFr ? 'F' : 'H') : (isFr ? 'A' : 'T')}`}${r.windFactor > 1
                ? ` <span class="to-warn">+${Math.round((r.windFactor - 1) * 100)}%</span>` : ''}</span></span>
            <span><span class="lab">${lblAcRef} :</span> <span class="val">${ftToM(ref.groundRoll)}/${ftToM(ref.fiftyFt)}m</span></span>
        </div>
        <div class="to-profile to-mt10"></div>
        <div class="to-meta-row">
            <span class="to-muted">${escale ? (isFr ? 'Piste prévue (vent METAR)' : 'Expected runway (METAR wind)') : (isFr ? 'Piste en service' : 'Runway in use')} :</span>
            <span title="${escale ? (isFr ? 'Piste au vent du METAR du terrain, à confirmer sur place' : 'Runway into the airfield METAR wind, confirm on site') : (isFr ? 'Piste sélectionnée dans la rose des vents' : 'Runway selected in wind compass')}" class="to-mono">${activeRwy ? 'RWY ' + escapeHtml(activeRwy) : '—'}</span>
            <span class="to-muted">·</span>
            <span class="to-muted">${r?.declared ? 'TORA / TODA' : (isFr ? 'Longueur de piste' : 'Runway length')} :</span>
            <span class="to-mono">${r?.declared ? `${r.declared.tora} / ${r.declared.toda} m` : (rwyLenM != null ? rwyLenM + ' m' : '—')}</span>
            ${r.margin != null ? `
                <span class="to-aside">${isFr ? 'Longueur restante' : 'Remaining length'} :</span>
                <span style="font-family:'DM Mono',monospace; font-weight:500; color:${marginColor};">${r.margin >= 0 ? '+' : ''}${ftToMDispo(r.margin)} m</span>
                <span class="to-note">${_margeTxt(r, isFr)}</span>
            ` : ''}
        </div>`;
}
function render(container, r, icao) {
    const isFr = state.lang === 'fr';
    // Même piste que le verdict (R-01, audit 09/11) : vent du message courant, à l'heure visée pour un TAF.
    const ventStr = _windsForActiveRunway()[0];
    const rwyWind = ventStr ? _parseWindForAxial(ventStr) : null;
    const activeRwy = getActiveRunwayNameForIcao(icao, rwyWind, getDeclinationForIcao(icao));
    const fleet = getFleet();
    const activeId = getActiveAircraftId();
    const lblAircraft = isFr ? 'Avion' : 'Aircraft';

    const isNav = document.body.classList.contains('mode-nav');
    const destInput = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase();
    const hasNavDest = isNav && /^[A-Z][A-Z0-9]{3}$/.test(destInput);
    const acActive = getActiveAircraft();
    const hasLdgRefs = !!(acActive?.ldgRoll && acActive?.ldgFifty);
    const ldgSync = hasLdgRefs && !isNav ? evaluateLandingPerformance(icao) : null;
    const ldgTarget = isNav ? destInput : icao;
    const stops = (isNav && hasNavDest && hasLdgRefs)
        ? stopoverIcaos(state.route, state.routePoses).filter(c => c !== destInput)
        : [];
    const divIcao = (isNav && hasNavDest && hasLdgRefs && /^[A-Z][A-Z0-9]{3}$/.test(state.diversionIcao || '') && state.diversionIcao !== destInput)
        ? state.diversionIcao : null;

    container.innerHTML = `
        <div class="to-aircraft-bar">
            <span class="to-aircraft-lbl">${lblAircraft}</span>
            <select id="to-aircraft-select" class="to-ac-select" title="${isFr ? 'Changer d\'avion' : 'Change aircraft'}" aria-label="${isFr ? 'Avion actif' : 'Active aircraft'}">
                ${fleet.map(ac => `<option value="${escapeHtml(ac.id)}"${ac.id === (activeId || acActive?.id) ? ' selected' : ''}>${escapeHtml(ac.name)}${ac.registration ? ' (' + escapeHtml(ac.registration) + ')' : ''}</option>`).join('')}
            </select>
        </div>
        ${r ? `
        ${_tkoBodyHTML(r, icao, isFr, activeRwy)}
        <div class="to-help-8">
            <i data-lucide="info" style="width:14px;height:14px;vertical-align:middle;"></i>
            ${isFr
                ? `Distances corrigées densité-altitude, vent arrière et état de piste (réf. manuel de vol au niveau mer/ISA). « Flotte » pour gérer vos avions.`
                : `Distances corrected for density altitude, tailwind and runway state (POH ref. at SL/ISA). "Fleet" to manage your aircraft.`}
        </div>` : `
        <div class="to-placeholder">
            <i data-lucide="plane-takeoff" style="width:14px;height:14px;vertical-align:-2px;"></i>
            ${isFr
                ? ` Décollage · ${escapeHtml(icao)} — recherche du METAR du départ ou de la station la plus proche…`
                : ` Takeoff · ${escapeHtml(icao)} — looking for the departure METAR or the nearest station…`}
        </div>`}
        ${hasLdgRefs ? `
        <div class="to-stops">
            ${stops.map(c => `<div class="to-stop">
                <div class="to-ldg-stop" data-icao="${escapeHtml(c)}">${_ldgLoadingHTML(c, isFr, true)}</div>
                <div class="to-tko-stop to-mt10" data-icao="${escapeHtml(c)}">${_tkoStopLoadingHTML(c, isFr)}</div>
            </div>`).join('')}
            <div class="to-ldg-body">
                ${ldgSync ? _ldgSectionHTML(ldgSync, icao, isFr, activeRwy) : (isNav && hasNavDest ? _ldgLoadingHTML(ldgTarget, isFr, false) : '')}
            </div>
            ${divIcao ? `<div class="to-ldg-stop to-ldg-div" data-icao="${escapeHtml(divIcao)}">${_ldgLoadingHTML(divIcao, isFr, 'div')}</div>` : ''}
        </div>` : (!isNav || hasNavDest ? `
        <div class="to-ldg-warn">
            <i data-lucide="plane-landing" style="width:14px;height:14px;vertical-align:-2px;color:var(--c-warn);"></i>
            ${isFr
                ? ` Pour calculer l'atterrissage${isNav ? ` à ${escapeHtml(ldgTarget)}` : ''}, renseignez les distances du manuel de vol dans la flotte — champs <b>« Atterr. roulement (ft) »</b> et <b>« Atterr. 50ft (ft) »</b>.`
                : ` To compute the landing${isNav ? ` at ${escapeHtml(ldgTarget)}` : ''}, enter the POH distances in the fleet — fields <b>"Landing roll (ft)"</b> and <b>"Landing 50ft (ft)"</b>.`}
            <button id="to-ldg-fleet" class="to-fleet-btn">${isFr ? 'Ouvrir la flotte' : 'Open fleet'}</button>
        </div>` : '')}
    `;
    const profileHost = container.querySelector('.to-profile');
    if (profileHost && r) mountTakeoffProfile(profileHost, { ...r, runwayName: r.runwayName || activeRwy }, isFr);
    if (ldgSync) {
        const ldgHost0 = container.querySelector('.to-ldg-body .to-landing-profile');
        if (ldgHost0) mountLandingProfile(ldgHost0, { ...ldgSync, runwayName: ldgSync.runwayName || activeRwy }, isFr);
    }
    if (isNav && hasNavDest && hasLdgRefs) {
        const token = ++_ldgSeq;
        evaluateLandingAtDestination(ldgTarget).then(landing => {
            if (token !== _ldgSeq || !container.isConnected) return;
            const ldgBody = container.querySelector('.to-ldg-body');
            if (ldgBody) _fillLanding(ldgBody, landing, ldgTarget, isFr, false);
        });
        for (const c of stops) {
            evaluateLandingAtDestination(c).then(landing => {
                if (token !== _ldgSeq || !container.isConnected) return;
                const host = container.querySelector(`.to-ldg-stop[data-icao="${CSS.escape(c)}"]`);
                if (host) _fillLanding(host, landing, c, isFr, true);
            });
            // Posé ou T&G : l'avion repart de l'étape, son décollage se vérifie aussi.
            evaluateTakeoffAtStop(c).then(tko => {
                if (token !== _ldgSeq || !container.isConnected) return;
                const host = container.querySelector(`.to-tko-stop[data-icao="${CSS.escape(c)}"]`);
                if (host) _fillTakeoffStop(host, tko, c, isFr);
            });
        }
        if (divIcao) {
            evaluateLandingAtDestination(divIcao).then(landing => {
                if (token !== _ldgSeq || !container.isConnected) return;
                const host = container.querySelector('.to-ldg-div');
                if (host) _fillLanding(host, landing, divIcao, isFr, 'div');
            });
        }
    }
    const ldgFleetBtn = container.querySelector('#to-ldg-fleet');
    if (ldgFleetBtn) {
        ldgFleetBtn.addEventListener('click', () => {
            import('./fleet-ui.js').then(({ openFleetManager }) => openFleetManager(() => {
                showTakeoffWidget(icao);
                if (state.refreshCallback) {
                    state.lastRenderState = null;
                    state.refreshCallback();
                }
            })).catch(signalerModuleIndisponible);
        });
    }
    const acSelect = container.querySelector('#to-aircraft-select');
    if (acSelect) {
        acSelect.addEventListener('change', () => {
            setActiveAircraft(acSelect.value);
            showTakeoffWidget(icao);
            if (state.refreshCallback) {
                state.lastRenderState = null;
                state.refreshCallback();
            }
        });
    }
    const fleetBtn = container.closest('.collapsible-panel')?.querySelector('#to-fleet-btn');
    // Un seul écouteur : à chaque rendu, il s'en ajoutait un, et un clic ouvrait la Flotte N fois (audit du 06/12/2026).
    if (fleetBtn && !fleetBtn.dataset.ecoute) {
        fleetBtn.dataset.ecoute = '1';
        fleetBtn.addEventListener('click', () => {
            import('./fleet-ui.js').then(({ openFleetManager }) => openFleetManager(() => {
                showTakeoffWidget(icao);
                if (state.refreshCallback) {
                    state.lastRenderState = null;
                    state.refreshCallback();
                }
            })).catch(signalerModuleIndisponible);
        });
    }

    if (window.lucide) window.lucide.createIcons({ root: container });
}
// Route, poses ou dégagement modifiés : les atterrissages affichés suivent le plan.
if (typeof document !== 'undefined') {
    let _rafraichir = null;
    const _suivrePlan = () => {
        clearTimeout(_rafraichir);
        _rafraichir = setTimeout(() => {
            const c = document.getElementById('takeoff-widget');
            if (c && c.style.display !== 'none' && state.requestedIcao) showTakeoffWidget(state.requestedIcao);
        }, 300);
    };
    window.addEventListener('navplan-changed', _suivrePlan);
    document.addEventListener('diversion-changed', _suivrePlan);
}
