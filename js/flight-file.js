import { state, escapeHtml, defilement, sansMessageMeteo, isMetarLikeMessage } from './core.js';
import { signalerModuleIndisponible, chargerModule } from './bandeaux.js';
import { makeCollapsible, allerAuPanneau } from './collapsible.js';
import { getActiveAircraft } from './aircraft-fleet.js';
import { computeWb, resolveLoads, stopBurnsL, carburantAuxiliaireL } from './wb-core.js';
import { evaluateTakeoffPerformance, evaluateLandingPerformance, evaluateLandingAtDestination, stopoverIcaos } from './takeoff-performance.js';
import { getCurrentNotams, getLastNotamFetchTs, getSelectedNotams } from './notam.js';
import { hasVac, openVac, getVacConsultedTs } from './vac-viewer.js';
import { getLastMetarObsMs, tafConsulte } from './data-age.js';
import { computeLocalFuelDevis, localFlightIsNight } from './flight-planner.js';
const _isNav = () => typeof document !== 'undefined' && document.body?.classList.contains('mode-nav');
export const VAC_CONSULTEE_MS = 24 * 3600 * 1000;

// Couleurs de la palette réduite (variables de thème)
const LVL = { ok: 'var(--c-ok)', warn: 'var(--c-warn)', danger: 'var(--c-bad)' };
export function computeFileTiles(i) {
    const t = {};
    const m = i.metarAgeMin == null ? 'danger'
        : i.metarAgeMin < 60 ? 'ok' : i.metarAgeMin < 120 ? 'warn' : 'danger';
    let w = m;
    if (w === 'ok' && i.tafState == null) w = 'warn';
    if (w === 'ok' && i.arrWeather === false) w = 'warn';
    // Le vert veut dire « on peut voler », pas seulement « METAR récent » : IMC ou VMC non vérifiables passent au rouge,
    // conditions limites à l'orange (SERA.5005, mêmes règles que le verdict).
    const vmc = i.vmcLevel ?? null;
    if (vmc === 'danger' || vmc === 'unverified') w = 'danger';
    const imprimable = m === 'ok' && i.arrWeather !== false && (vmc == null || vmc === 'ok' || vmc === 'plafond_inconnu');
    if ((vmc === 'caution' || vmc === 'plafond_inconnu') && w === 'ok') w = 'warn';
    t.weather = { status: w, imprimable, metar: m, vmc, taf: i.tafState ?? null, arr: i.arrWeather == null ? null : !!i.arrWeather };
    // Dossier chargé sans aucun NOTAM sur la zone (petit terrain) : vert ou orange selon l'âge, comme un dossier
    // non vide ; « non chargé » reste rouge (audit du 06/12/2026).
    if (!i.notamCount && i.notamLoaded && !i.notamTotal) t.notam = {
        status: (i.notamAgeMin == null || i.notamAgeMin > 30) ? 'warn' : 'ok',
        count: 0, vide: true, ageMin: i.notamAgeMin,
    };
    else if (!i.notamCount) t.notam = { status: 'danger', count: 0 };
    else t.notam = {
        status: (i.notamAgeMin == null || i.notamAgeMin > 30) ? 'warn' : 'ok',
        count: i.notamCount, ageMin: i.notamAgeMin,
    };
    const needed = (i.vac || []).filter(v => v.hasVac);
    if (!needed.length) t.vac = { status: 'ok', items: [] };
    else t.vac = { status: needed.every(v => v.consulted) ? 'ok' : 'warn', items: needed };
    if (i.fuelRequired == null) t.fuel = { status: 'warn', unknown: true, diversion: i.diversion };
    else if (i.fuelOnBoard == null || i.fuelOnBoard + 0.05 < i.fuelRequired) t.fuel = { status: 'danger', short: true, diversion: i.diversion };
    else t.fuel = { status: 'ok', diversion: i.diversion };
    const levels = [i.takeoffLevel, i.landingLevel].filter(Boolean);
    t.perf = {
        status: i.takeoffLevel == null ? 'warn'
            : levels.includes('danger') ? 'danger'
            : levels.some(l => l !== 'ok') ? 'warn' : 'ok',
        imprimable: i.takeoffLevel != null && levels.every(l => l === 'ok' || l === 'unknown'),
    };
    t.wb = { status: i.wbLevel === 'ok' ? 'ok' : i.wbLevel === 'out' ? 'danger' : 'warn' };

    return t;
}
export function rubriquesBloquantes(t) {
    return PRINT_KEYS.filter(k => t[k]?.status !== 'ok' && !t[k]?.imprimable);
}
export function rubriquesDuPanneau(panel) {
    return Object.fromEntries(PRINT_KEYS.map(k => {
        const d = panel.querySelector(`.ff-tile[data-goto="${k}"]`)?.dataset;
        return [k, { status: d?.status, imprimable: d?.imprimable === '1' }];
    }));
}
function _metarAgeMin() {
    const t = getLastMetarObsMs();
    return t ? Math.max(0, Math.round((Date.now() - t) / 60000)) : null;
}
export function etatTaf(message, consulte = null) {
    const v = String(message || '').trim();
    if (/Aucun message TAF|No TAF message found/i.test(v)) return 'none';
    return v.length > 20 && !sansMessageMeteo(v) && !isMetarLikeMessage(v) ? 'loaded' : consulte;
}
export async function collectFileInputs() {
    const mode = _isNav() ? 'nav' : 'local';
    const ac = getActiveAircraft();
    const icao = String(state.requestedIcao || state.lastParsed?.code || '').toUpperCase();
    const destInput = (document.getElementById('route-to-input')?.value || '').trim().toUpperCase();
    const seqL = Array.isArray(state.route) ? state.route : [];
    const boucle = destInput === icao && seqL.length >= 3
        && String(seqL[0]).toUpperCase() === icao
        && String(seqL[seqL.length - 1]).toUpperCase() === destInput;
    const hasDest = mode === 'nav' && /^[A-Z][A-Z0-9]{3}$/.test(destInput) && (destInput !== icao || boucle);
    const metarAgeMin = _metarAgeMin();
    const tafState = etatTaf(document.getElementById('tafInput')?.value, tafConsulte());
    let vmcLevel = null;
    try { vmcLevel = (await chargerModule('./go-nogo.js')).currentVmcLevel(); } catch {  }
    let arrWeather = null;
    let landingLevel = null;
    if (hasDest) {
        const ldg = await evaluateLandingAtDestination(destInput);
        arrWeather = !!ldg;
        landingLevel = ldg?.level ?? null;
    }
    const notamTotal = getCurrentNotams().length;
    const notamCount = notamTotal ? getSelectedNotams().length : 0;
    const ts = getLastNotamFetchTs();
    // getLastNotamFetchTs() vaut 0 tant qu'aucun dossier n'est chargé (revue du 06/12/2026).
    const notamLoaded = ts > 0;
    const notamAgeMin = notamLoaded ? Math.round((Date.now() - ts) / 60000) : null;
    // VAC à consulter : départ, étapes posées, arrivée, dégagement (mêmes terrains que le PDF).
    const etapes = hasDest ? stopoverIcaos(state.route, state.routePoses) : [];
    const fields = [...new Set([icao, ...etapes, hasDest ? destInput : null, hasDest ? (state.diversionIcao || null) : null]
        .filter(v => v && /^[A-Z][A-Z0-9]{3}$/.test(v)))];
    const vac = [];
    for (const f of fields) {
        // Consultation valable 24 h : une carte vue la veille peut avoir été remplacée par un nouveau cycle AIRAC
        // (audit du 06/12/2026). Au-delà, la tuile repasse à « à consulter ».
        const vu = getVacConsultedTs(f);
        vac.push({ icao: f, hasVac: await hasVac(f), consulted: !!vu && Date.now() - vu < VAC_CONSULTEE_MS });
    }
    const loads = resolveLoads(ac.id);
    const embarqueL = Math.round((loads.fuelL + carburantAuxiliaireL(ac.wb, loads.masses)) * 10) / 10;
    const fuelOnBoard = embarqueL > 0 ? embarqueL : null;
    let fuelRequired = null;
    let fuelParts = null;
    if (mode === 'nav') {
        const f = state._lastNavPlan?.plan?.fuel;
        fuelRequired = f?.totalL ?? null;
        if (f) fuelParts = {
            trip: f.tripFuelL, ground: f.groundL ?? 0,
            reserve: f.reserveL, diversion: f.diversionL || 0,
            unusable: f.unusableL || 0,
        };
    } else {
        const min = parseInt(document.getElementById('wb-local-min')?.value, 10);
        if (Number.isFinite(min) && min > 0) {
            fuelRequired = computeLocalFuelDevis(min, ac, localFlightIsNight(icao, min)).totalL;
        }
    }
    const takeoffLevel = evaluateTakeoffPerformance(icao)?.level ?? null;
    if (mode !== 'nav') landingLevel = evaluateLandingPerformance(icao)?.level ?? null;
    let wbLevel = null;
    if (ac.wb) {
        // Même calcul que le widget Centrage : en navigation, les escales comptent.
        const w = computeWb(ac.wb, mode === 'nav' ? { ...loads, stops: stopBurnsL(state._lastNavPlan?.plan) } : loads);
        if (w?.points?.takeoff) wbLevel = w.level === 'ok' ? 'ok' : 'out';
    }

    return {
        mode, icao, dest: hasDest ? destInput : null,
        metarAgeMin, tafState, arrWeather, vmcLevel,
        notamCount, notamTotal, notamAgeMin, notamLoaded, vac,
        fuelRequired, fuelOnBoard, fuelParts,
        fuelImpossible: mode === 'nav' && !!state._lastNavPlan?.plan?.fuel?.impossible,
        diversion: mode === 'nav' ? !!state.diversionIcao : null,
        takeoffLevel, landingLevel, wbLevel,
    };
}

let _timer = null;

const _visible = (el) => !!el && el.offsetParent !== null;
function _reveal(el) {
    if (!el) return;
    if (el.classList.contains('collapsible-panel') && !el.classList.contains('open')) {
        el.classList.add('open');
        try { localStorage.setItem('collapse-' + el.id, '1'); } catch {  }
    }
    allerAuPanneau(el);
}
export function focusFuelInput() {
    if (typeof document === 'undefined') return;
    let essais = 0;
    const tenter = () => {
        const el = [...document.querySelectorAll('#wb-fuel-l')].find(_visible);
        if (el) {
            el.scrollIntoView({ behavior: defilement(), block: 'center' });
            el.focus({ preventScroll: true });
            el.select?.();
        } else if (++essais < 20) setTimeout(tenter, 100);
    };
    tenter();
}
export function gotoFlightFileTile(key) { _gotoTile(key); }
function _gotoTile(key, tileEl) {
    if (key === 'vac') {
        const btns = [...(tileEl?.querySelectorAll('button[data-vac]') || [])];
        const target = btns.find(b => !getVacConsultedTs(b.dataset.vac)) || btns[0];
        if (target) openVac(target.dataset.vac);
        return;
    }
    if (key === 'weather') { _reveal(document.getElementById('metar-dashboard')); return; }
    if (key === 'notam') { _reveal(document.getElementById('notam-panel')); return; }
    if (key === 'fuel') {
        const wb = document.getElementById('wb-widget');
        if (_visible(wb) && wb.querySelector('#wb-fuel-l')) { _reveal(wb); focusFuelInput(); return; }
    }
    if (key === 'perf' || key === 'wb' || key === 'fuel') {
        const w = document.getElementById(key === 'perf' ? 'takeoff-widget' : 'wb-widget');
        if (key !== 'fuel' && _visible(w)) { _reveal(w); return; }
        import('./fleet-ui.js').then(async ({ openFleetManager }) => {
            if (key === 'perf') {
                const { showTakeoffWidget } = await import('./takeoff-ui.js');
                const icao = String(state.requestedIcao || state.lastParsed?.code || '').toUpperCase();
                openFleetManager(() => showTakeoffWidget(icao));
            } else {
                const { refreshWbWidget } = await import('./wb-ui.js');
                openFleetManager(() => { refreshWbWidget(); if (key === 'fuel') focusFuelInput(); });
            }
        }).catch(signalerModuleIndisponible);
        return;
    }
}
const _tile = (key, icon, title, status, detail, extra = '') => `
    <div class="ff-tile" data-goto="${key}" data-status="${status}" role="button" tabindex="0" style="border-left:3px solid ${LVL[status] || LVL.warn};">
        <div class="ff-tile-head">
            <i data-lucide="${icon}" style="width:14px;height:14px;color:${LVL[status] || LVL.warn};"></i>
            <span>${title}</span>
            <i data-lucide="corner-down-right" style="width:14px;height:14px;margin-left:auto;color:var(--text-muted);opacity:.7;"></i>
        </div>
        <div class="ff-tile-detail">${detail}</div>
        ${extra}
    </div>`;

// Raison visible du bouton Imprimer désactivé (le libellé seul ne disait pas pourquoi).
function _printHint(inp, t, isFr) {
    if (inp.mode === 'nav') return isFr ? 'Choisissez une destination pour imprimer le dossier.' : 'Set a destination to print the flight file.';
    const noms = { weather: isFr ? 'Météo' : 'Weather', notam: 'NOTAM', fuel: isFr ? 'Carburant' : 'Fuel', perf: isFr ? 'Perfs piste' : 'Rwy perf', wb: isFr ? 'Centrage' : 'Balance' };
    const restes = rubriquesBloquantes(t).map(k => noms[k]);
    return (isFr ? 'Impression possible quand ces rubriques sont au vert : ' : 'Printing unlocks once these are green: ') + restes.join(', ');
}
export function perfLevelText(level, isFr) {
    if (!level) return ' —';
    if (level === 'ok') return ' ✓';
    // Tient sans marge mais pas avec : ce n'est pas une « marge faible », c'est une piste limitative (−x m avec la marge).
    if (level === 'limitative') return isFr ? ' : piste limitative' : ': limiting runway';
    if (level === 'danger') return isFr ? ' : insuffisant' : ': insufficient';
    if (level === 'unknown') return isFr ? ' : piste inconnue' : ': runway unknown';
    return isFr ? ' : marge faible' : ': low margin';
}
export function tileReason(key, t, inp, isFr) {
    const x = t[key];
    if (!x || x.status === 'ok') return '';
    if (key === 'weather') {
        if (x.vmc === 'danger') return isFr ? 'conditions IMC' : 'IMC conditions';
        if (x.vmc === 'unverified') return isFr ? 'VMC non vérifiables' : 'VMC cannot be checked';
        if (inp.metarAgeMin == null) return isFr ? 'METAR absent' : 'no METAR';
        if (x.metar !== 'ok') return isFr ? `METAR de ${_min(inp.metarAgeMin, isFr)}` : `METAR ${_min(inp.metarAgeMin, isFr)} old`;
        if (x.arr === false) return isFr ? 'météo d’arrivée indisponible' : 'destination weather unavailable';
        if (x.vmc === 'caution') return isFr ? 'conditions VMC limites' : 'marginal VMC';
        if (x.vmc === 'plafond_inconnu') return isFr ? 'plafond non mesuré' : 'ceiling not measured';
        if (x.taf == null) return isFr ? 'TAF à charger' : 'TAF missing';
        return '';
    }
    if (key === 'notam') return (x.count || x.vide) ? (isFr ? 'dossier de plus de 30 min' : 'briefing older than 30 min') : (isFr ? 'dossier NOTAM non chargé' : 'NOTAM briefing not loaded');
    if (key === 'vac') {
        const restes = x.items.filter(v => !v.consulted).map(v => v.icao);
        return (isFr ? 'à consulter : ' : 'to view: ') + restes.join(', ');
    }
    if (key === 'fuel') {
        if (x.unknown && inp.fuelImpossible) return isFr ? 'tronçon impossible avec ce vent' : 'leg impossible with this wind';
        if (x.unknown) return inp.mode === 'nav'
            ? (isFr ? 'plan de navigation non calculé' : 'nav plan not computed')
            : (isFr ? 'durée du vol non renseignée' : 'flight duration not set');
        return isFr ? `embarqué ${inp.fuelOnBoard ?? 0} L, requis ${inp.fuelRequired} L` : `on board ${inp.fuelOnBoard ?? 0} L, required ${inp.fuelRequired} L`;
    }
    if (key === 'perf') {
        if (inp.takeoffLevel == null) return isFr ? 'décollage non calculé' : 'takeoff not computed';
        if (x.status === 'danger') return isFr ? 'marge insuffisante' : 'insufficient margin';
        if (x.imprimable) return isFr ? 'longueur de piste inconnue' : 'runway length unknown';
        return [inp.takeoffLevel, inp.landingLevel].includes('limitative')
            ? (isFr ? 'piste limitative' : 'limiting runway')
            : (isFr ? 'marge faible' : 'low margin');
    }
    if (key === 'wb') return x.status === 'danger' ? (isFr ? 'hors limites' : 'out of limits') : (isFr ? 'non configuré' : 'not configured');
    return '';
}
const PRINT_KEYS = ['weather', 'notam', 'fuel', 'perf', 'wb'];
function _syncPrintBtn() {
    if (typeof document === 'undefined') return;
    const panel = document.getElementById('flight-file-panel');
    const btn = panel?.querySelector('#ff-print');
    if (!btn || btn.getAttribute('aria-busy') === 'true' || btn.dataset.mode === 'nav') return;
    const isFr = state.lang === 'fr';
    const noms = { weather: isFr ? 'Météo' : 'Weather', notam: 'NOTAM', fuel: isFr ? 'Carburant' : 'Fuel', perf: isFr ? 'Perfs piste' : 'Rwy perf', wb: isFr ? 'Centrage' : 'Balance' };
    const restes = rubriquesBloquantes(rubriquesDuPanneau(panel));
    btn.disabled = restes.length > 0;
    let hint = panel.querySelector('.ff-print-hint');
    if (!restes.length) { hint?.remove(); return; }
    if (!hint) {
        hint = document.createElement('div');
        hint.className = 'ff-print-hint';
        btn.after(hint);
    }
    hint.textContent = (isFr ? 'Impression possible quand ces rubriques sont au vert : ' : 'Printing unlocks once these are green: ') + restes.map(k => noms[k]).join(', ');
}
function _setTileStatus(tile, status, reason = '') {
    tile.style.borderLeftColor = LVL[status];
    tile.querySelector('.ff-tile-head svg')?.style.setProperty('color', LVL[status], 'important');
    tile.dataset.reason = status === 'ok' ? '' : reason;
    tile.dataset.status = status;
    _syncPrintBtn();
}
const _min = (v, isFr) => v == null ? '' : (v < 60 ? `${v} min` : `${Math.floor(v / 60)} h ${String(v % 60).padStart(2, '0')}`);
export async function showFlightFile(forceIcao) {
    const container = document.getElementById('flight-file-panel');
    if (!container) return;

    const icao = forceIcao === null ? null : (forceIcao || state.requestedIcao || state.lastParsed?.code);
    if (!icao) {
        container.style.display = 'none';
        if (_timer) { clearInterval(_timer); _timer = null; }
        return;
    }

    const isFr = state.lang === 'fr';
    const body = makeCollapsible(container, isFr ? 'Dossier de vol' : 'Flight file', 'clipboard-check');
    container.style.display = 'block';

    const inp = await collectFileInputs();
    const t = computeFileTiles(inp);
    const printReady = inp.mode === 'nav'
        ? !!inp.dest
        : !rubriquesBloquantes(t).length;
    const vacRows = t.vac.items.map(v => {
        const seen = v.consulted ? getVacConsultedTs(v.icao) : null;
        const seenLbl = seen
            ? new Date(seen).toISOString().replace(/^\d{4}-(\d{2})-(\d{2})T(\d{2}:\d{2}).*$/, '$2/$1 $3') + ' UTC'
            : null;
        return `<div style="display:flex; align-items:center; gap:6px;">
            <span style="font-family:'DM Mono',monospace; font-weight:700;">${escapeHtml(v.icao)}</span>
            <span style="color:${seen ? LVL.ok : LVL.warn}; font-weight:600;">${seen ? (isFr ? 'consultée' : 'viewed') + ' ' + seenLbl : (isFr ? 'à consulter' : 'to view')}</span>
            <button data-vac="${escapeHtml(v.icao)}" style="margin-left:auto; min-height:24px; padding:0 8px; border:1px solid var(--border-color); border-radius:6px; background:transparent; color:var(--primary); font:600 var(--fs-legende) 'DM Sans',sans-serif; cursor:pointer;">${isFr ? 'Voir' : 'View'}</button>
        </div>`;
    }).join('');

    body.innerHTML = `
        <div class="ff-grid">
            ${_tile('weather', 'cloud-sun', isFr ? 'Météo' : 'Weather', t.weather.status,
                ({ ok: 'VMC · ', caution: isFr ? 'VMC limites · ' : 'Marginal VMC · ', plafond_inconnu: isFr ? 'Plafond non mesuré · ' : 'Ceiling not measured · ', danger: 'IMC · ', unverified: isFr ? 'VMC non vérifiables · ' : 'VMC unverified · ' }[t.weather.vmc] || '')
                + `METAR ${inp.metarAgeMin != null ? _min(inp.metarAgeMin, isFr) : '—'}`
                + `${inp.arrWeather != null ? ` · ${isFr ? 'arrivée' : 'dest.'} ${t.weather.arr ? '✓' : '?'}` : ''}`
                + (t.weather.taf === 'loaded' ? '' : t.weather.taf === 'none'
                    ? ` · TAF ${isFr ? 'sans objet' : 'n/a'}`
                    : ` · TAF ${isFr ? 'à charger' : 'missing'}`))}
            ${_tile('notam', 'triangle-alert', 'NOTAM', t.notam.status,
                inp.notamCount
                    ? `${inp.notamCount}/${inp.notamTotal} ${isFr ? 'NOTAM · il y a' : 'NOTAM ·'} ${_min(inp.notamAgeMin, isFr)}`
                    : t.notam.vide
                        ? `${isFr ? 'Aucun NOTAM sur la zone · il y a' : 'No NOTAM in the area ·'} ${_min(inp.notamAgeMin, isFr)}`
                        : (isFr ? 'Aucun dossier chargé' : 'No briefing loaded'))}
            ${_tile('vac', 'map', 'VAC', t.vac.status,
                t.vac.items.length ? vacRows : (isFr ? 'Aucune VAC publiée sur ce vol' : 'No VAC charts on this flight'))}
            ${_tile('fuel', 'fuel', isFr ? 'Carburant' : 'Fuel', t.fuel.status,
                inp.fuelRequired != null
                    ? `${isFr ? 'Requis' : 'Req.'} ${inp.fuelRequired} L` + (inp.fuelParts
                        ? ` (${isFr ? 'trajet' : 'trip'} ${inp.fuelParts.trip} + ${isFr ? 'roulage' : 'taxi'} ${inp.fuelParts.ground} + ${isFr ? 'rés.' : 'res.'} ${inp.fuelParts.reserve}${inp.fuelParts.diversion ? ` + ${isFr ? 'dégag.' : 'alt.'} ${inp.fuelParts.diversion}` : ''}${inp.fuelParts.unusable ? ` + ${isFr ? 'inutil.' : 'unus.'} ${inp.fuelParts.unusable}` : ''})`
                        : '')
                      + ` · ${isFr ? 'embarqué' : 'on board'} ${inp.fuelOnBoard ?? '—'} L`
                      + (inp.mode === 'nav' ? ` · ${isFr ? 'dégagement' : 'alternate'} ${inp.diversion ? '✓' : '—'}` : '')
                    : (isFr ? 'Devis non renseigné (durée ou plan)' : 'No fuel plan yet (duration or route)'))}
            ${_tile('perf', 'gauge', isFr ? 'Perfs piste' : 'Rwy perf', t.perf.status,
                `${isFr ? 'Décollage' : 'Takeoff'}${perfLevelText(inp.takeoffLevel, isFr)}`
                + ` · ${isFr ? 'atterrissage' : 'landing'}${perfLevelText(inp.landingLevel, isFr)}`)}
            ${_tile('wb', 'weight', isFr ? 'Centrage' : 'Balance', t.wb.status,
                t.wb.status === 'ok' ? (isFr ? 'Dans l\u2019enveloppe' : 'Within envelope')
                : t.wb.status === 'danger' ? (isFr ? 'HORS LIMITES' : 'OUT OF LIMITS')
                : (isFr ? 'Non configuré (flotte)' : 'Not configured (fleet)'))}
        </div>
        <div style="font-size:var(--fs-legende); color:var(--text-muted); margin-top:8px; line-height:1.4;">
            <i data-lucide="info" style="width:14px;height:14px;vertical-align:middle;"></i>
            ${isFr
                ? 'Vue de préparation — chaque rubrique doit être verte avant le vol. Cliquez sur une tuile pour aller à sa rubrique. La VAC est attestée à son ouverture et jointe au PDF du dossier ; le dossier NOTAM n\u2019est jamais mis en cache.'
                : 'Preparation view — every tile should be green before flight. Click a tile to jump to its section. VAC is attested on opening and attached to the dossier PDF; the NOTAM briefing is never cached.'}
        </div>
        <button id="ff-print" class="btn-primary" data-mode="${inp.mode}" ${printReady ? '' : 'disabled'}
            title="${inp.mode === 'nav'
                ? (printReady
                    ? (isFr ? 'Générer le PDF du dossier de vol (log de nav + cartes TEMSI/WinTEM/fronts + VAC + NOTAM).' : 'Generate the flight file PDF (nav log + TEMSI/WinTEM/fronts charts + VAC + NOTAM).')
                    : (isFr ? 'Choisissez une destination pour générer le PDF du dossier (log de nav + cartes TEMSI/WinTEM/fronts + VAC + NOTAM).' : 'Set a destination to generate the flight file PDF (nav log + TEMSI/WinTEM/fronts charts + VAC + NOTAM).'))
                : (printReady
                    ? (isFr ? 'Imprimer le dossier de vol local (page de garde, log terrain, météo, cartes TEMSI/WinTEM/fronts, NOTAM, carte, VAC, centrage).' : 'Print the local flight file (cover, field log, weather, TEMSI/WinTEM/fronts charts, NOTAM, map, VAC, balance).')
                    : (isFr
                        ? 'Le dossier s\u2019imprime quand les rubriques Météo, NOTAM, Carburant, Perfs et Centrage sont au vert — la VAC est facultative.'
                        : 'The dossier prints once Weather, NOTAM, Fuel, Runway perf and Balance tiles are green — VAC is optional.'))}"
            style="margin-top:10px; height:26px; padding:0 12px; font-size:var(--fs-legende);">
            <i data-lucide="printer" style="width:14px;height:14px;vertical-align:-2px;"></i>
            ${isFr ? 'Imprimer le dossier de vol' : 'Print flight file'}
        </button>
        <button id="ff-log" type="button" class="btn-secondary"
            title="${isFr ? 'Rouvrir le dernier dossier généré pour remplir le log de nav (saisie, stylet, heures GPS)' : 'Reopen the latest flight file to fill in the nav log (typing, stylus, GPS times)'}"
            style="display:none; margin-top:6px; height:26px; padding:0 12px; font-size:var(--fs-legende);">
            <i data-lucide="notebook-pen" style="width:14px;height:14px;vertical-align:-2px;"></i>
            ${isFr ? 'Log à remplir' : 'Nav log to fill'}
        </button>
        ${printReady ? '' : `<div class="ff-print-hint">${escapeHtml(_printHint(inp, t, isFr))}</div>`}
    `;

    chargerModule('./frontieres-ui.js').then(m => m.afficherBandeauDossier(body, inp.mode)).catch(() => {});
    body.querySelectorAll('.ff-tile[data-goto]').forEach(tile => {
        tile.dataset.reason = tileReason(tile.dataset.goto, t, inp, isFr);
        tile.dataset.imprimable = t[tile.dataset.goto]?.imprimable ? '1' : '';
    });
    body.querySelectorAll('button[data-vac]').forEach(btn => {
        btn.addEventListener('click', () => { openVac(btn.dataset.vac); });
    });
    const grid = body.querySelector('.ff-grid');
    if (grid) {
        grid.addEventListener('click', (e) => {
            if (e.target.closest('button')) return;
            const tile = e.target.closest('.ff-tile[data-goto]');
            if (tile) _gotoTile(tile.dataset.goto, tile);
        });
        grid.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const tile = e.target.closest('.ff-tile[data-goto]');
            if (tile) { e.preventDefault(); _gotoTile(tile.dataset.goto, tile); }
        });
    }
    const logBtn = body.querySelector('#ff-log');
    if (logBtn) {
        chargerModule('./dossier-vol.js').then(m => m.aUnDossier()).then(ok => { logBtn.style.display = ok ? '' : 'none'; }).catch(() => {});
        logBtn.addEventListener('click', () => {
            chargerModule('./pdf-saisie-ui.js').then(m => m.ouvrirDossierEnregistre()).catch(() => {});
        });
    }
    const printBtn = body.querySelector('#ff-print');
    if (printBtn) {
        printBtn.addEventListener('click', async () => {
            const { printFlightFile } = await import('./navlog-impression.js');
            const label = printBtn.innerHTML;
            const fuelShort = t.fuel.status === 'danger' ? { required: inp.fuelRequired, onBoard: inp.fuelOnBoard ?? 0 } : null;
            await printFlightFile({
                fuelShort,
                onStart: () => {
                    printBtn.disabled = true;
                    printBtn.setAttribute('aria-busy', 'true');
                    printBtn.innerHTML = `<i data-lucide="loader" class="ff-spin" style="width:14px;height:14px;vertical-align:-2px;"></i> ${isFr ? 'Génération du dossier\u2026' : 'Generating the flight file\u2026'}`;
                    if (window.lucide) window.lucide.createIcons({ root: printBtn });
                },
            });
            if (!printBtn.isConnected) return;
            printBtn.removeAttribute('aria-busy');
            printBtn.innerHTML = label;
            printBtn.disabled = false;
            _syncPrintBtn();
        });
    }

    if (window.lucide) window.lucide.createIcons({ root: container });
    if (_timer) clearInterval(_timer);
    _timer = setInterval(() => { if (container.isConnected) showFlightFile(); else { clearInterval(_timer); _timer = null; } }, 60000);
}
if (typeof document !== 'undefined') {
    document.addEventListener('diversion-changed', () => showFlightFile());
    document.addEventListener('notam-dossier-ready', () => showFlightFile());
    window.addEventListener('navplan-changed', () => showFlightFile());
    document.addEventListener('input', (e) => {
        const id = e.target?.id;
        if (id !== 'wb-fuel-l' && id !== 'wb-local-min') return;
        _refreshFuelTileNow();
    });
    document.addEventListener('notam-selection-changed', _refreshNotamTileNow);
    document.addEventListener('wb-recalc', (e) => _refreshWbTileNow(e.detail?.level ?? null));
    document.addEventListener('vac-consulted', (e) => _refreshVacTileNow(e.detail?.icao));
}
function _refreshFuelTileNow() {
    if (typeof document === 'undefined') return;
    const tile = document.querySelector('#flight-file-panel .ff-tile[data-goto="fuel"]');
    if (!tile) return;
    const isFr = state.lang === 'fr';
    const ac = getActiveAircraft();
    const isNav = _isNav();
    const flRaw = parseFloat(String(document.getElementById('wb-fuel-l')?.value ?? '').replace(',', '.'));
    const onBoard = (Number.isFinite(flRaw) && flRaw > 0) ? flRaw : null;
    let req = null, detail = null;
    if (isNav) {
        const f = state._lastNavPlan?.plan?.fuel;
        req = f?.totalL ?? null;
        if (req != null) detail = `${isFr ? 'Requis' : 'Req.'} ${req} L · ${isFr ? 'embarqué' : 'on board'} ${onBoard ?? '—'} L`
            + ` · ${isFr ? 'dégagement' : 'alternate'} ${state.diversionIcao ? '✓' : '—'}`;
    } else {
        const min = parseInt(document.getElementById('wb-local-min')?.value, 10);
        if (Number.isFinite(min) && min > 0) {
            req = computeLocalFuelDevis(min, ac, localFlightIsNight(state.requestedIcao, min)).totalL;
            detail = `${isFr ? 'Requis' : 'Req.'} ${req} L · ${isFr ? 'embarqué' : 'on board'} ${onBoard ?? '—'} L`;
        }
    }
    if (req == null) {
        detail = isFr ? 'Devis non renseigné (durée ou plan)' : 'No fuel plan yet (duration or route)';
    }
    const status = req == null ? 'warn' : (onBoard == null || onBoard + 0.05 < req) ? 'danger' : 'ok';
    const reason = req == null
        ? (isNav ? (isFr ? 'plan de navigation non calculé' : 'nav plan not computed') : (isFr ? 'durée du vol non renseignée' : 'flight duration not set'))
        : (isFr ? `embarqué ${onBoard ?? 0} L, requis ${req} L` : `on board ${onBoard ?? 0} L, required ${req} L`);
    const d = tile.querySelector('.ff-tile-detail');
    if (d && detail) d.textContent = detail;
    _setTileStatus(tile, status, reason);
}
// Tuile Centrage recalculée à chaque saisie du widget, sans attendre le rafraîchissement d'une minute.
function _refreshWbTileNow(level) {
    if (typeof document === 'undefined') return;
    const tile = document.querySelector('#flight-file-panel .ff-tile[data-goto="wb"]');
    if (!tile) return;
    const isFr = state.lang === 'fr';
    const status = level === 'ok' ? 'ok' : level === 'out' ? 'danger' : 'warn';
    const d = tile.querySelector('.ff-tile-detail');
    if (d) d.textContent = status === 'ok' ? (isFr ? 'Dans l’enveloppe' : 'Within envelope')
        : status === 'danger' ? (isFr ? 'HORS LIMITES' : 'OUT OF LIMITS')
        : (isFr ? 'Non configuré (flotte)' : 'Not configured (fleet)');
    _setTileStatus(tile, status, status === 'danger' ? (isFr ? 'hors limites' : 'out of limits') : (isFr ? 'non configuré' : 'not configured'));
}
function _refreshNotamTileNow() {    if (typeof document === 'undefined') return;
    const tile = document.querySelector('#flight-file-panel .ff-tile[data-goto="notam"]');
    if (!tile) return;
    const isFr = state.lang === 'fr';
    const total = getCurrentNotams().length;
    const sel = total ? getSelectedNotams().length : 0;
    const ts = getLastNotamFetchTs();
    const ageMin = ts ? Math.round((Date.now() - ts) / 60000) : null;
    const status = !sel ? 'danger' : (ageMin == null || ageMin > 30) ? 'warn' : 'ok';
    _setTileStatus(tile, status, sel ? (isFr ? 'dossier de plus de 30 min' : 'briefing older than 30 min') : (isFr ? 'dossier NOTAM non chargé' : 'NOTAM briefing not loaded'));
    const d = tile.querySelector('.ff-tile-detail');
    if (d) {
        d.textContent = sel
            ? `${sel}/${total} ${isFr ? 'NOTAM · il y a' : 'NOTAM ·'} ${_min(ageMin, isFr)}`
            : (isFr ? 'Aucun dossier chargé' : 'No briefing loaded');
    }
}
function _refreshVacTileNow(icaoConsulte) {
    if (typeof document === 'undefined') return;
    const tile = document.querySelector('#flight-file-panel .ff-tile[data-goto="vac"]');
    if (!tile) return;
    const isFr = state.lang === 'fr';
    const restent = [];
    for (const row of [...tile.querySelectorAll('.ff-tile-detail > div')]) {
        const spans = row.querySelectorAll('span');
        const code = spans[0]?.textContent?.trim();
        if (!code) continue;
        const seen = getVacConsultedTs(code);
        if (seen && spans[1]) {
            spans[1].textContent = (isFr ? 'consultée ' : 'viewed ')
                + new Date(seen).toLocaleTimeString([], { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hour12: false }) + ' UTC';
            spans[1].style.color = LVL.ok;
        } else if (!seen) restent.push(code);
    }
    _setTileStatus(tile, restent.length ? 'warn' : 'ok', (isFr ? 'à consulter : ' : 'to view: ') + restent.join(', '));
}
