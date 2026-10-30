import { state, escapeHtml, signalerModuleIndisponible } from './core.js';
import { makeCollapsible } from './collapsible.js';
import { mountTakeoffProfile, mountLandingProfile } from './takeoff-profile.js';
import {
    evaluateTakeoffPerformance, evaluateLandingPerformance, evaluateLandingAtDestination,
    getRunwayLength, getAircraftRef, getActiveRunwayNameForIcao, _parseWindForAxial, stopoverIcaos,
} from './takeoff-performance.js';
import { getFleet, getActiveAircraft, getActiveAircraftId, setActiveAircraft } from './aircraft-fleet.js';
import { getDeclinationForIcao } from './magvar.js';
import { getActiveRunwaySurfaceInfo, surfaceLabel, isSoftSurface, runwayBelongsToAirport } from './runway-surface.js';
import { getAirportByICAO } from './ui-module.js';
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
        fleetBtn.style.cssText = 'background:none; border:1px solid var(--border-color); color:var(--text-muted); border-radius:6px; padding:3px 8px; font-size:max(var(--fs-min, 0px), 11px); cursor:pointer; display:flex; align-items:center; gap:4px; margin-left:auto; margin-right:8px;';
        fleetBtn.innerHTML = `<i data-lucide="plane" style="width:13px;height:13px;"></i> ${isFr ? 'Flotte' : 'Fleet'}`;
        fleetBtn.addEventListener('click', (e) => e.stopPropagation());
        header.appendChild(fleetBtn);
        if (window.lucide) window.lucide.createIcons({ root: header });
    }

    render(body, result, icao);
    if (note) {
        body.insertAdjacentHTML('afterbegin',
            `<div style="font-size:max(var(--fs-min, 0px), 10px);color:var(--text-muted);margin:2px 0 6px;">⚠ ${note}</div>`);
    }
    container.style.display = 'block';
}
async function _renderWithNearestMetar(container, icao) {
    const seq = ++_estSeq;
    try {
        const { fetchMetarWithFallback, evaluateTakeoffFromRaw, getRunwayLength } =
            await import('./takeoff-performance.js');
        const { parseMetarQnhOat } = await import('./core.js');
        const mb = await fetchMetarWithFallback(icao);
        if (!mb?.raw || seq !== _estSeq) return;
        const { qnh, oat } = parseMetarQnhOat(mb.raw) || {};
        if (qnh == null || oat == null || seq !== _estSeq) return;
        const apt = (await import('./ui-module.js')).getAirportByICAO(icao);
        const elevationFt = (apt && typeof apt.elevation === 'number') ? apt.elevation : 0;
        const result = evaluateTakeoffFromRaw(icao, { raw: mb.raw, qnh, oat, elevationFt });
        if (!result || seq !== _estSeq) return;
        const isFr = state.lang === 'fr';
        const src = mb.from
            ? (isFr ? `météo estimée — METAR ${mb.from} à ${mb.distNm ?? '?'} NM` : `estimated weather — METAR ${mb.from}, ${mb.distNm ?? '?'} NM`)
            : (isFr ? 'météo estimée' : 'estimated weather');
        _renderWidget(container, result, icao, src);
    } catch {  }
}
const FT_TO_M = 0.3048;
function ftToM(ft) { return Math.round(ft * FT_TO_M); }
function _surfaceState(state, isFr) {
    if (state === 'contaminated') return isFr ? 'contaminée' : 'contaminated';
    if (state === 'wet') return isFr ? 'humide' : 'wet';
    return '';
}

const _lvlColor = (lvl) => lvl === 'danger' ? '#EF4444' : (lvl === 'caution' || lvl === 'limitative' ? '#F59E0B' : '#10B981');
function _ldgTitleHTML(icao, isFr, etape) {
    return `
                    <div style="display:flex; align-items:center; gap:6px; font-size:max(var(--fs-min, 0px), 11px); font-weight:700; text-transform:uppercase; letter-spacing:0.8px; color:var(--text-muted); margin-bottom:5px;">
                        <i data-lucide="plane-landing" style="width:13px;height:13px;"></i>
                        ${isFr ? 'Atterrissage' : 'Landing'}${etape ? (isFr ? ' étape' : ' stopover') : ''} · ${escapeHtml(icao)}
                    </div>`;
}
function _ldgLoadingHTML(icao, isFr, etape) {
    return _ldgTitleHTML(icao, isFr, etape) + `
                    <div style="padding:14px 0; text-align:center; color:var(--text-muted); font-size:12px;">
                        <i data-lucide="loader-2" style="width:15px;height:15px;animation:spin 1s linear infinite;vertical-align:middle;margin-right:6px;"></i>
                        ${isFr ? `Calcul de l'atterrissage à ${escapeHtml(icao)} (météo du terrain)…` : `Computing landing at ${escapeHtml(icao)} (airfield weather)…`}
                    </div>`;
}
function _ldgNoMetarHTML(icao, isFr, etape) {
    return _ldgTitleHTML(icao, isFr, etape) + `
                    <div style="padding:10px 0; text-align:center; color:var(--text-muted); font-size:12px;">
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
    const ldgLenM = landing.runwayLength != null ? ftToM(landing.runwayLength) : null;
    const rwyLbl = landing.forecast
        ? (isFr ? 'Piste prévue (vent METAR)' : 'Forecast rwy (METAR wind)')
        : (isFr ? 'Piste en service' : 'Runway in use');
    const rwyVal = landing.runwayName || activeRwyFallback;
    return `
            <div style="display:flex; align-items:center; gap:6px; font-size:max(var(--fs-min, 0px), 11px); font-weight:700; text-transform:uppercase; letter-spacing:0.8px; color:var(--text-muted); margin-bottom:5px;">
                <i data-lucide="plane-landing" style="width:13px;height:13px;"></i>
                ${isFr ? 'Atterrissage' : 'Landing'}${etape ? (isFr ? ' étape' : ' stopover') : ''} · ${escapeHtml(icao)}
            </div>
            ${landing.metarFrom ? `
            <div style="font-size:max(var(--fs-min, 0px), 10px); color:var(--text-muted); margin:-1px 0 6px 0; line-height:1.4;">
                <i data-lucide="info" style="width:11px;height:11px;vertical-align:middle;"></i>
                ${isFr
                    ? `${escapeHtml(icao)} sans METAR propre — météo de <b>${escapeHtml(landing.metarFrom)}</b> (${landing.metarDistNm} NM)`
                    : `${escapeHtml(icao)} has no METAR — weather from <b>${escapeHtml(landing.metarFrom)}</b> (${landing.metarDistNm} NM)`}
            </div>` : ''}
            <div class="to-metrics-grid">
                <span title="${isFr ? 'Le premier chiffre (blanc) = performance calculée du jour, le second (ambre) = distance majorée de la marge de sécurité de l’avion (Flotte) pour la comparaison à la LDA.' : 'First figure (white) = calculated performance, second (amber) = distance with the aircraft safety margin (Fleet) for LDA comparison.'}"><span class="lab">${isFr ? 'Franch. 50ft' : '50 ft obst.'} :</span> <span class="val">${ftToM(landing.fiftyFt)}m${landing.fiftyMargined ? ` <span style="color:var(--fg-warn, var(--c-warn));">→ ${ftToM(landing.fiftyMargined)}m (+${landing.marginPct ?? 20} %)</span>` : ''}</span></span>
                <span><span class="lab">${isFr ? 'Roulement' : 'Roll'} :</span> <span class="val">${ftToM(landing.rollFt)}m</span></span>
                <span><span class="lab">${isFr ? 'Vent' : 'Wind'} :</span> <span class="val" title="${isFr ? 'F : vent de face · A : vent arrière · D/G : composante de travers droite/gauche' : 'H: headwind · T: tailwind · R/L: crosswind right/left'}">${hw == null ? '—' : `${Math.abs(hw)}kt ${hw >= 0 ? (isFr ? 'F' : 'H') : (isFr ? 'A' : 'T')}`}${landing.crosswindKt != null ? ` / ${landing.crosswindKt}kt ${landing.crosswindSide === 'D' ? (isFr ? 'D' : 'R') : (isFr ? 'G' : 'L')}` : ''}</span></span>
                <span><span class="lab">${isFr ? 'Revêtement' : 'Surface'} :</span> <span class="val">${surfInfo ? escapeHtml(surfInfo.label) : '—'}${landing.surfaceFactor > 1
                    ? ` <span style="color:var(--fg-warn, var(--c-warn));">+${Math.round((landing.surfaceFactor - 1) * 100)}%</span>` : ''}</span></span>
                <span><span class="lab">${isFr ? 'Densité-alt.' : 'Density alt.'} :</span> <span class="val">${landing.da}ft</span></span>
            </div>
            <div class="to-landing-profile" style="margin-top:10px;"></div>
            <div style="display:flex; align-items:baseline; gap:6px; margin-top:10px; flex-wrap:wrap; font-size:12px; line-height:1.6;">
                <span style="color:var(--text-muted);">${rwyLbl} :</span>
                <span style="font-family:'DM Mono',monospace; color:var(--text-color);">${rwyVal ? 'RWY ' + escapeHtml(rwyVal) : '—'}</span>
                <span style="color:var(--text-muted);">·</span>
                <span style="color:var(--text-muted);">${isFr ? 'Longueur de piste' : 'Runway length'} :</span>
                <span style="font-family:'DM Mono',monospace; color:var(--text-color);">${ldgLenM != null ? ldgLenM + ' m' : '—'}</span>
                ${landing.margin != null ? `
                    <span style="margin-left:auto; color:var(--text-muted);">${isFr ? 'Restant' : 'Remaining'} :</span>
                    <span style="font-family:'DM Mono',monospace; font-weight:500; color:${_lvlColor(landing.level)};">${landing.margin >= 0 ? '+' : ''}${ftToM(landing.margin)} m</span>
                    <span style="color:var(--text-muted); font-size:max(var(--fs-min, 0px), 10.5px);">${_margeTxt(landing, isFr)}</span>
                ` : ''}
            </div>
            <div style="font-size:max(var(--fs-min, 0px), 10px); color:var(--text-muted); margin-top:6px; line-height:1.4;">
                <i data-lucide="info" style="width:11px;height:11px;vertical-align:middle;"></i>
                ${isFr
                    ? `Distances d'arrêt corrigées densité-altitude, vent et état de piste (réf. POH « Atterr. roulement / 50 ft » de la flotte)${landing.forecast ? ' — piste prévue au vent du METAR de l\u2019arrivée, à confirmer en approche' : ''}.`
                    : `Stop distances corrected for density altitude, wind and runway state (fleet POH refs)${landing.forecast ? ' — runway forecast from the arrival METAR wind, confirm on approach' : ''}.`}
            </div>`;
}
function render(container, r, icao) {
    const isFr = state.lang === 'fr';

    const lblRoll = isFr ? 'Roulement' : 'Ground roll';
    const lbl50ft = isFr ? 'Franch. 50ft' : '50 ft obstacle';
    const lblDa = isFr ? 'Densité-alt.' : 'Density alt.';
    const lblAcRef = isFr ? 'Réf. avion' : 'A/C ref';
    const ref = getAircraftRef();
    let rwyWind = null;
    const ventStr = state.lastParsed?.base?.vent?.[0]?.val;
    if (ventStr) {
        rwyWind = _parseWindForAxial(ventStr);
    }
    const activeRwy = (state.activeRunwayName
        && runwayBelongsToAirport(getAirportByICAO(icao), state.activeRunwayName))
        ? state.activeRunwayName
        : getActiveRunwayNameForIcao(icao, rwyWind, getDeclinationForIcao(state.requestedIcao || state.lastParsed?.code));
    const surfInfo = getActiveRunwaySurfaceInfo(icao);
    const surfSoft = surfInfo ? isSoftSurface(surfInfo.code) : false;
    const surfState = (r?.surfaceState && r.surfaceState !== 'dry') ? _surfaceState(r.surfaceState, isFr) : '';
    const fleet = getFleet();
    const activeId = getActiveAircraftId();
    const lblAircraft = isFr ? 'Avion' : 'Aircraft';

    const marginColor = r ? _lvlColor(r.level) : '#94A3B8';
    const rwyLenM = r?.runwayLength != null ? ftToM(r.runwayLength) : null;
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

    container.innerHTML = `
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:10px; background:var(--input-bg); border:1px solid var(--border-color); border-radius:6px; padding:6px 10px;">
            <label for="to-aircraft-select" style="font-size:max(var(--fs-min, 0px), 10px); color:var(--text-muted); text-transform:uppercase; letter-spacing:1px; margin:0; white-space:nowrap;">${lblAircraft}</label>
            <select id="to-aircraft-select" style="flex:1; background:transparent; border:none; color:var(--primary); font-family:'DM Sans',sans-serif; font-size:13px; font-weight:700; outline:none; cursor:pointer;">
                ${fleet.map(ac => `<option value="${ac.id}" ${ac.id === activeId ? 'selected' : ''}>${escapeHtml(ac.name)}${ac.registration ? ' (' + escapeHtml(ac.registration) + ')' : ''}</option>`).join('')}
            </select>
        </div>
        ${r ? `
        <div class="to-metrics-grid">
            <span><span class="lab">${lblRoll} :</span> <span class="val">${ftToM(r.groundRoll)}m</span></span>
            <span><span class="lab">${lbl50ft} :</span> <span class="val">${ftToM(r.fiftyFt)}m</span></span>
            <span><span class="lab">${lblDa} :</span> <span class="val">${r.da}ft</span></span>
            <span><span class="lab">${isFr ? 'Revêtement' : 'Surface'} :</span> <span class="val">${surfInfo ? escapeHtml(surfInfo.label) : '—'}${r.surfaceFactor > 1
                ? `${surfState ? ' · ' + surfState : ''} <span style="color:${surfSoft ? 'var(--c-warn)' : 'var(--c-info)'};">+${Math.round((r.surfaceFactor - 1) * 100)}%</span>` : ''}</span></span>
            <span><span class="lab">${isFr ? 'Vent' : 'Wind'} :</span> <span class="val" title="${isFr ? 'F : vent de face · A : vent arrière' : 'H: headwind · T: tailwind'}">${r.headwindKt == null ? '—' : `${Math.abs(r.headwindKt)}kt ${r.headwindKt >= 0 ? (isFr ? 'F' : 'H') : (isFr ? 'A' : 'T')}`}${r.windFactor > 1
                ? ` <span style="color:var(--fg-warn, var(--c-warn));">+${Math.round((r.windFactor - 1) * 100)}%</span>` : ''}</span></span>
            <span><span class="lab">${lblAcRef} :</span> <span class="val">${ftToM(ref.groundRoll)}/${ftToM(ref.fiftyFt)}m</span></span>
        </div>
        <div class="to-profile" style="margin-top:10px;"></div>
        <div style="display:flex; align-items:baseline; gap:6px; margin-top:10px; flex-wrap:wrap; font-size:12px; line-height:1.6;">
            <span style="color:var(--text-muted);">${isFr ? 'Piste en service' : 'Runway in use'} :</span>
            <span title="${isFr ? 'Piste sélectionnée dans la rose des vents' : 'Runway selected in wind compass'}" style="font-family:'DM Mono',monospace; color:var(--text-color);">${activeRwy ? 'RWY ' + escapeHtml(activeRwy) : '—'}</span>
            <span style="color:var(--text-muted);">·</span>
            <span style="color:var(--text-muted);">${isFr ? 'Longueur de piste' : 'Runway length'} :</span>
            <span style="font-family:'DM Mono',monospace; color:var(--text-color);">${rwyLenM != null ? rwyLenM + ' m' : '—'}</span>
            ${r.margin != null ? `
                <span style="margin-left:auto; color:var(--text-muted);">${isFr ? 'Longueur restante' : 'Remaining length'} :</span>
                <span style="font-family:'DM Mono',monospace; font-weight:500; color:${marginColor};">${r.margin >= 0 ? '+' : ''}${ftToM(r.margin)} m</span>
                <span style="color:var(--text-muted); font-size:max(var(--fs-min, 0px), 10.5px);">${_margeTxt(r, isFr)}</span>
            ` : ''}
        </div>
        <div style="font-size:max(var(--fs-min, 0px), 10px); color:var(--text-muted); margin-top:8px; line-height:1.4;">
            <i data-lucide="info" style="width:11px;height:11px;vertical-align:middle;"></i>
            ${isFr
                ? `Distances corrigées densité-altitude, vent arrière et état de piste (réf. manuel de vol au niveau mer/ISA). « Flotte » pour gérer vos avions.`
                : `Distances corrected for density altitude, tailwind and runway state (POH ref. at SL/ISA). "Fleet" to manage your aircraft.`}
        </div>` : `
        <div style="padding:12px; background:var(--input-bg); border:1px dashed var(--border-color); border-radius:8px; font-size:max(var(--fs-min, 0px), 11.5px); color:var(--text-muted); text-align:center; line-height:1.5;">
            <i data-lucide="plane-takeoff" style="width:14px;height:14px;vertical-align:-2px;"></i>
            ${isFr
                ? ` Décollage — le METAR affiché est celui de l'arrivée (TAF) : revenez au <b>départ</b> (bouton « Départ ») pour recalculer le décollage.`
                : ` Takeoff — the displayed weather is the arrival (TAF): switch back to <b>departure</b> ("Departure" button) to recompute takeoff.`}
        </div>`}
        ${hasLdgRefs ? `
        <div style="margin-top:10px; padding-top:8px; border-top:1px dashed var(--border-color);">
            ${stops.map(c => `<div class="to-ldg-stop" data-icao="${escapeHtml(c)}" style="padding-bottom:8px; margin-bottom:8px; border-bottom:1px dashed var(--border-color);">${_ldgLoadingHTML(c, isFr, true)}</div>`).join('')}
            <div class="to-ldg-body">
                ${ldgSync ? _ldgSectionHTML(ldgSync, icao, isFr, activeRwy) : (isNav && hasNavDest ? _ldgLoadingHTML(ldgTarget, isFr, false) : '')}
            </div>
        </div>` : (!isNav || hasNavDest ? `
        <div style="margin-top:10px; padding:10px 12px; background:rgba(245,158,11,0.10); border:1px solid rgba(245,158,11,0.30); border-radius:8px; font-size:max(var(--fs-min, 0px), 11.5px); line-height:1.5; color:var(--text-color);">
            <i data-lucide="plane-landing" style="width:13px;height:13px;vertical-align:-2px;color:var(--c-warn);"></i>
            ${isFr
                ? ` Pour calculer l'atterrissage${isNav ? ` à ${escapeHtml(ldgTarget)}` : ''}, renseignez les distances du manuel de vol dans la flotte — champs <b>« Atterr. roulement (ft) »</b> et <b>« Atterr. 50ft (ft) »</b>.`
                : ` To compute the landing${isNav ? ` at ${escapeHtml(ldgTarget)}` : ''}, enter the POH distances in the fleet — fields <b>"Landing roll (ft)"</b> and <b>"Landing 50ft (ft)"</b>.`}
            <button id="to-ldg-fleet" style="margin-left:6px; height:24px; padding:0 8px; border:1px solid var(--border-color); border-radius:6px; background:transparent; color:var(--primary); font:600 max(var(--fs-min, 0px), 11px) 'DM Sans',sans-serif; cursor:pointer;">${isFr ? 'Ouvrir la flotte' : 'Open fleet'}</button>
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
    if (fleetBtn) {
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
