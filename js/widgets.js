
import { state, I18N, CAT_COLORS, parseVisiToMeters, getCeiling, findActiveValueAtHour, escapeHtml } from './core.js';
import { parseWindLoose, hasUnmeasuredCeiling } from './metar.js';
import { evaluateIcingRisk, fetchFreezingLevel } from './freezing-level.js';
import { evaluateCarbIcing } from './carb-icing.js';

function _tr() { return I18N[state.lang]; }

// Situation affichée dans le bandeau Givrage, reprise par la fenêtre du diagramme au moment du clic.
const _givrage = { t: null, td: null, icao: null };
const _escAttr = escapeHtml;

export function showDecryptedWidgets(show) {
    const el = document.getElementById('decrypted-widgets');
    if (!el) return;
    if (show) { el.classList.add('visible'); el.hidden = false; }
    else { el.classList.remove('visible'); el.hidden = true; }
    // Les quatre cases (vent, visibilité, température, QNH) vivent dans la carte Observation.
    const cases = document.querySelector('#flight-cat-badge .vfr-widgets');
    if (cases) cases.hidden = !show;
}

function _emptyWidget(id, iconName, titleText) {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = `
        <i data-lucide="${iconName}" class="widget-watermark"></i>
        <div class="widget-title"><i data-lucide="${iconName}" class="widget-title-icon"></i>${titleText}</div>
        <div class="widget-body"><span class="widget-empty">--</span></div>`;
    if (window.lucide) window.lucide.createIcons({ root: el });
}

function _parseTempDew(tempStr) {
    if (!tempStr) return null;
    const m = tempStr.match(/(-?\d+)\s*°C\s*\/\s*(-?\d+)\s*°C/);
    if (!m) return null;
    const temp = parseInt(m[1], 10), dew = parseInt(m[2], 10);
    if (isNaN(temp) || isNaN(dew)) return null;
    return { temp, dew, spread: temp - dew };
}

function _parseQnh(qnhStr) {
    if (!qnhStr) return null;
    const m = qnhStr.match(/(\d{3,4})\s*hPa(?:\s*\((\d+\.\d+)\s*inHg\))?/);
    if (!m) return null;
    const hpa = parseInt(m[1], 10);
    if (isNaN(hpa)) return null;
    return { hpa, inhg: m[2] || null };
}

// Une valeur ne prend de couleur que lorsqu'elle demande de l'attention : un vent faible
// ou une visibilité VMC s'affichent en couleur de texte, comme la température.
const _catTexte = (cat) => (cat === 'VMC' ? 'var(--text-color)' : CAT_COLORS[cat]);
function _windSpeedColor(speed) {
    if (speed == null || speed < 12) return 'var(--text-color)';
    if (speed < 20) return '#FBBF24';
    if (speed < 28) return '#F97316';
    return '#EF4444';
}

const ARROW_SVG = `<svg class="widget-arrow-svg" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"></line><polyline points="5 12 12 5 19 12"></polyline></svg>`;

function _renderWindWidget(windStr) {
    const tr = _tr();
    const el = document.getElementById('widget-wind');
    if (!el) return;
    if (!windStr) { _emptyWidget('widget-wind', 'wind', tr.lblWidgetWind); return; }
    const w = parseWindLoose(windStr);
    if (!w || (w.speed == null && !w.variable)) { _emptyWidget('widget-wind', 'wind', tr.lblWidgetWind); return; }
    const isCalm = w.speed === 0 && !w.variable;
    const dirLabel = w.variable ? tr.lblWidgetVariable : (w.dir != null ? `${String(w.dir).padStart(3, '0')}°` : '--');
    const speedColor = _windSpeedColor(w.speed);
    let subHtml = '';
    if (w.gust != null && w.gust > 0) subHtml += `<div class="widget-row"><span class="widget-label">${tr.lblWidgetGust}</span><span class="widget-data" style="color:var(--c-warn);">${w.gust} KT</span></div>`;
    if (w.varFrom != null && w.varTo != null) subHtml += `<div class="widget-row"><span class="widget-label">${tr.lblWidgetVariable}</span><span class="widget-data">${w.varFrom}°–${w.varTo}°</span></div>`;
    const arrowHtml = (!w.variable && w.dir != null) ? `<span class="widget-arrow" style="transform: rotate(${(w.dir + 180) % 360}deg); color:${speedColor};">${ARROW_SVG}</span>` : '';
    const valueHtml = isCalm ? `<div class="widget-value">${tr.lblWidgetCalm}</div>` : `<div class="widget-value" style="color:${speedColor};">${w.speed ?? '--'}<span class="widget-unit">KT</span></div>`;
    el.innerHTML = `<i data-lucide="wind" class="widget-watermark"></i><div class="widget-title"><i data-lucide="wind" class="widget-title-icon"></i>${tr.lblWidgetWind}</div><div class="widget-body"><div class="widget-row" style="justify-content:space-between;"><div style="display:flex; flex-direction:column;">${valueHtml}<span class="widget-sub">${dirLabel}</span></div>${arrowHtml}</div>${subHtml}</div>`;
    if (window.lucide) window.lucide.createIcons({ root: el });
}

function _renderVisiWidget(visiStr, nuageStr) {
    const tr = _tr();
    const el = document.getElementById('widget-visi');
    if (!el) return;
    // Visibilité minimale directionnelle (N15) : la tuile montre la dominante et une ligne « Min ».
    const dirMin = visiStr ? String(visiStr).match(/\bmin (\d{4}) m (\w+)/) : null;
    const visiM = visiStr ? parseVisiToMeters(dirMin ? String(visiStr).replace(dirMin[0], '') : visiStr) : 0;
    const ceilHund = nuageStr ? getCeiling(nuageStr) : 999;
    const ceilFt = ceilHund * 100;
    const ceilUnlimited = ceilHund >= 999;
    if (!visiStr && !nuageStr) { _emptyWidget('widget-visi', 'eye', tr.lblWidgetVisi); return; }
    const visiLabel = visiStr ? (visiM >= 10000 ? '≥ 10 km' : `${(visiM / 1000).toFixed(1)} km`) : '--';
    const visiColor = !visiStr ? 'var(--text-muted)' : _catTexte(visiM < 1500 ? "IMC" : (visiM < 5000 ? "MARGINAL" : "VMC"));
    const ceilUnmeasured = !!nuageStr && hasUnmeasuredCeiling(nuageStr);
    // Plafond non mesuré : le groupe en cause (BKN///) ; station automatique sans nuage détecté : NCD dit.
    const groupeNonMesure = ceilUnmeasured ? (String(nuageStr).match(/\b(BKN|OVC)\/{3}/)?.[0] || 'BKN///') : '';
    const ceilLabel = !nuageStr ? '--'
        : ceilUnmeasured ? `${tr.lblCeilingUnknown} (${groupeNonMesure})`
        : /\bNCD\b/.test(nuageStr) ? tr.lblCeilingNcd
        : (ceilUnlimited ? tr.lblWidgetUnlimited : `${ceilFt} ft`);
    const ceilColor = !nuageStr ? 'var(--text-muted)' : ceilUnmeasured ? CAT_COLORS.NONE : _catTexte(!ceilUnlimited && ceilFt < 600 ? "IMC" : (!ceilUnlimited && ceilFt < 2500 ? "MARGINAL" : "VMC"));
    el.innerHTML = `<i data-lucide="eye" class="widget-watermark"></i><div class="widget-title"><i data-lucide="eye" class="widget-title-icon"></i>${tr.lblWidgetVisi}</div><div class="widget-body"><div class="widget-value" style="color:${visiColor};">${visiLabel}</div>${dirMin ? `<div class="widget-row"><span class="widget-label">Min ${dirMin[2]}</span><span class="widget-data" style="color:${_catTexte(parseInt(dirMin[1], 10) < 1500 ? 'IMC' : (parseInt(dirMin[1], 10) < 5000 ? 'MARGINAL' : 'VMC'))};">${parseInt(dirMin[1], 10)} m</span></div>` : ''}<div class="widget-row"><span class="widget-label">${tr.lblWidgetCeiling}</span><span class="widget-data" style="color:${ceilColor};">${ceilLabel}</span></div></div>`;
    if (window.lucide) window.lucide.createIcons({ root: el });
}

async function _renderTempWidget(tempStr, nuageStr, icao) {
    const tr = _tr();
    const el = document.getElementById('widget-temp');
    if (!el) return;
    const band = document.getElementById('widget-icing');
    const td = _parseTempDew(tempStr);
    if (!td) {
        _emptyWidget('widget-temp', 'thermometer', tr.lblWidgetTempDew);
        if (band) band.innerHTML = `<span class="widget-band-title"><i data-lucide="snowflake" class="widget-title-icon"></i>${tr.lblWidgetIcing}</span><span class="widget-empty">--</span>`;
        if (band && window.lucide) window.lucide.createIcons({ root: band });
        return;
    }
    if (Number.isFinite(td.temp) && Number.isFinite(td.dew) && td.dew > td.temp) {
        td.dew = null; td.spread = null;
    }
    const spreadColor = (td.spread != null && td.spread <= 2) ? '#FBBF24' : 'var(--text-muted)';
    const carbLabelTip = tr.tipCarbChart
        .replace('{t}', td.temp)
        .replace('{td}', td.dew != null ? td.dew : '—')
        .replace('{s}', td.spread != null ? td.spread : '—');
    // Case compacte : la mesure (T / Td, écart). L'interprétation (givrage) va dans le bandeau sous les cases.
    el.innerHTML = `<i data-lucide="thermometer" class="widget-watermark"></i><div class="widget-title"><i data-lucide="thermometer" class="widget-title-icon"></i>${tr.lblWidgetTempDew}</div><div class="widget-body"><div class="widget-value">${td.temp}°<span class="widget-unit">/</span> ${td.dew != null ? td.dew + '°' : '—'}</div><div class="widget-row"><span class="widget-label">${tr.lblWidgetSpread}</span><span class="widget-data" style="color:${spreadColor};">${td.spread != null ? td.spread + '°C' : '—'}</span></div></div>`;
    if (window.lucide) window.lucide.createIcons({ root: el });
    if (band) {
        band.innerHTML = `<span class="widget-band-title"><i data-lucide="snowflake" class="widget-title-icon"></i>${tr.lblWidgetIcing}</span>`
            + `<span class="widget-band-item"><span class="widget-label" title="${_escAttr(tr.tipIcingCell)}">${tr.lblIcingCellShort}</span><span id="widget-icing-slot"><span class="widget-sub">…</span></span></span>`
            + `<span class="widget-band-item"><span class="widget-label" title="${_escAttr(carbLabelTip)}">${tr.lblIcingCarbShort}</span><span id="widget-carb-slot"><span class="widget-sub">…</span></span></span>`;
        if (window.lucide) window.lucide.createIcons({ root: band });
    }
    _givrage.t = td.temp; _givrage.td = td.dew; _givrage.icao = icao || null;
    _renderCarbIcingPill(td);
    try {
        const fl = icao ? await fetchFreezingLevel(icao) : null;
        const flFt = fl?.altFt ?? state._freezingLevel ?? null;
        const tdC = (typeof td.dew === 'number') ? td.dew : (fl?.dewPointC ?? null);
        const risk = evaluateIcingRisk(flFt, nuageStr, td.temp, tdC);
        _renderIcingPill(risk);
    } catch { _renderIcingPill(null); }
}

function _renderIcingPill(risk) {
    const slot = document.getElementById('widget-icing-slot');
    if (!slot) return;
    const tr = _tr();
    if (!risk || risk.level === 'ok') {
        slot.innerHTML = `<span class="widget-pill icing-ok" title="${_escAttr(tr.tipIcingCell)}">${tr.lblIcingOk}</span>`;
        return;
    }
    const cls = risk.level === 'danger' ? 'icing-danger' : 'icing-caution';
    const msg = risk.message || '';
    slot.innerHTML = `<span class="widget-pill ${cls}" title="${_escAttr(msg)}">${escapeHtml(msg)}</span>`;
}
function _renderCarbIcingPill(td) {
    const slot = document.getElementById('widget-carb-slot');
    if (!slot) return;
    const tr = _tr();
    const r = evaluateCarbIcing(td.temp, td.dew);
    if (!r) {
        slot.innerHTML = `<span class="widget-sub">--</span>`;
        return;
    }
    const ZONES = {
        serious:  { cls: 'icing-danger',  lbl: tr.lblCarbSerious },
        moderate: { cls: 'icing-descent', lbl: tr.lblCarbModerate },
        descent:  { cls: 'icing-descent', lbl: tr.lblCarbDescent },
        light:   { cls: 'icing-caution', lbl: tr.lblCarbLight },
        none:    { cls: 'icing-ok',      lbl: tr.lblCarbNone },
    };
    const z = ZONES[r.level];
    const tip = tr.tipCarbChart.replace('{t}', td.temp).replace('{td}', td.dew).replace('{s}', r.spread);
    slot.innerHTML = `<button type="button" class="widget-pill widget-pill-btn ${z.cls}" data-diag-givrage title="${_escAttr(tip)}">${z.lbl}</button>`;
}

// Fenêtre du diagramme de givrage carburateur, ouverte par la pastille Carburateur du bandeau Givrage.
// Elle marque la température et le point de rosée affichés à cet instant.
export async function ouvrirDiagrammeGivrage() {
    const tr = _tr();
    const { carbIcingChartSvg, COULEURS_ZONES_CARBU } = await import('./carb-icing-chart.js');
    document.getElementById('carb-icing-modal')?.remove();
    const { t, td, icao } = _givrage;
    const aPoint = Number.isFinite(t) && Number.isFinite(td);
    const { svg, niveau, horsEchelle } = carbIcingChartSvg({ t: aPoint ? t : null, td: aPoint ? td : null, lang: state.lang });
    const LBL = { serious: tr.lblCarbSerious, moderate: tr.lblCarbModerate, descent: tr.lblCarbDescent, light: tr.lblCarbLight, none: tr.lblCarbNone };
    const sg = v => (v > 0 ? `+${v}` : `${v}`);
    const situation = aPoint
        ? tr.lblCarbDiagSituation
            .replace('{icao}', icao ? escapeHtml(icao) + ' · ' : '')
            .replace('{t}', sg(t)).replace('{td}', sg(td))
            .replace('{s}', Math.round((t - td) * 10) / 10)
        : tr.lblCarbDiagNoPoint;
    const pastille = niveau
        ? `<span class="cic-pastille" style="--cic-zone:${COULEURS_ZONES_CARBU[niveau] || 'var(--border-color)'}"></span><strong>${escapeHtml(LBL[niveau] || '')}</strong>`
        : '';
    const modal = document.createElement('div');
    modal.id = 'carb-icing-modal';
    modal.className = 'modal-overlay visible';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'carb-icing-modal-titre');
    modal.innerHTML = `
        <div class="modal-content cic-modal">
            <div class="modal-header">
                <h2 id="carb-icing-modal-titre"><i data-lucide="snowflake" class="cic-titre-icone"></i>${tr.lblCarbDiagTitle}</h2>
                <button type="button" class="btn-close-modal" data-fermer aria-label="${_escAttr(tr.lblCarbDiagClose)}"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <p class="cic-situation">${situation}${horsEchelle ? ` (${tr.lblCarbDiagOffScale})` : ''}</p>
                ${pastille ? `<p class="cic-verdict">${tr.lblIcingCarbShort} : ${pastille}</p>` : ''}
                <div class="cic-cadre-svg">${svg}</div>
                <p class="cic-note">${tr.lblCarbDiagNote}</p>
            </div>
        </div>`;
    document.body.appendChild(modal);
    if (window.lucide) window.lucide.createIcons({ root: modal });
    const retour = document.activeElement;
    const fermer = () => {
        document.removeEventListener('keydown', onKey);
        modal.remove();
        retour?.focus?.();
    };
    const onKey = e => { if (e.key === 'Escape') fermer(); };
    modal.querySelector('[data-fermer]').addEventListener('click', fermer);
    modal.addEventListener('click', e => { if (e.target === modal) fermer(); });
    document.addEventListener('keydown', onKey);
    modal.querySelector('[data-fermer]').focus();
}

// Un seul écouteur délégué : le bouton est recréé à chaque rendu du bandeau.
if (typeof document !== 'undefined') {
    document.addEventListener('click', e => {
        if (e.target?.closest?.('[data-diag-givrage]')) ouvrirDiagrammeGivrage();
    });
}

function _renderQnhWidget(qnhStr) {
    const tr = _tr();
    const el = document.getElementById('widget-qnh');
    if (!el) return;
    const q = _parseQnh(qnhStr);
    if (!q) { _emptyWidget('widget-qnh', 'gauge', tr.lblWidgetQnh); return; }
    const diff = q.hpa - 1013;
    let color = 'var(--text-color)';
    if (Math.abs(diff) >= 15) color = '#FBBF24';
    const subHtml = q.inhg ? `<div class="widget-row"><span class="widget-label">inHg</span><span class="widget-data">${q.inhg}</span></div>` : '';
    el.innerHTML = `<i data-lucide="gauge" class="widget-watermark"></i><div class="widget-title"><i data-lucide="gauge" class="widget-title-icon"></i>${tr.lblWidgetQnh}</div><div class="widget-body"><div class="widget-value" style="color:${color};">${q.hpa}<span class="widget-unit">hPa</span></div>${subHtml}</div>`;
    if (window.lucide) window.lucide.createIcons({ root: el });
}

export function updateDecryptedWidgets(res, targetH = null) {
    if (!res || !res.base) { showDecryptedWidgets(false); return; }
    showDecryptedWidgets(true);
    const windStr  = res.isMetar ? res.base.vent?.[0]?.val  : findActiveValueAtHour(res.base.vent,  targetH);
    const visiStr  = res.isMetar ? res.base.visi?.[0]?.val  : findActiveValueAtHour(res.base.visi,  targetH);
    const nuageStr = res.isMetar ? res.base.nuage?.[0]?.val : findActiveValueAtHour(res.base.nuage, targetH);
    const tempStr  = res.isMetar ? res.base.temp?.[0]?.val  : findActiveValueAtHour(res.base.temp,  targetH);
    const qnhStr   = res.isMetar ? res.base.qnh?.[0]?.val   : findActiveValueAtHour(res.base.qnh,   targetH);
    const icao = state.requestedIcao || res.code;
    _renderWindWidget(windStr);
    _renderVisiWidget(visiStr, nuageStr);
    _renderQnhWidget(qnhStr);
    _renderTempWidget(tempStr, nuageStr, icao);
}
