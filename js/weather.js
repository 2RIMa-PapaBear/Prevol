import { I18N, parseVisiToMeters, parseWindGroupToKt, getCeiling, findActiveValueAtHour, parseMetarQnhOat } from './core.js';
import { state } from './core.js';
import { parseWindLoose } from './metar.js';

const STORAGE_KEY = 'metar-alert-thresholds';

export const DEFAULT_THRESHOLDS = {
    ceiling: { warning: 1500, danger: 500, enabled: true },
    visibility: { warning: 5000, danger: 1500, enabled: true },
    wind: { warning: 15, danger: 25, enabled: true },
    gusts: { warning: 20, danger: 30, enabled: true },
    temperature: { warningHigh: 35, dangerHigh: 40, warningLow: -10, dangerLow: -20, enabled: true },
    qnh: { warningHigh: 1030, dangerHigh: 1040, warningLow: 990, dangerLow: 980, enabled: true }
};

export function getThresholds() {
    let th = JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS)); 
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved && saved !== 'undefined') {
            const parsed = JSON.parse(saved);
            if (parsed && typeof parsed === 'object') {
                if (parsed.ceiling) th.ceiling = { ...th.ceiling, ...parsed.ceiling };
                if (parsed.visibility) th.visibility = { ...th.visibility, ...parsed.visibility };
                if (parsed.wind) th.wind = { ...th.wind, ...parsed.wind };
                if (parsed.gusts) th.gusts = { ...th.gusts, ...parsed.gusts };
                if (parsed.temperature) th.temperature = { ...th.temperature, ...parsed.temperature };
                if (parsed.qnh) th.qnh = { ...th.qnh, ...parsed.qnh };
            }
        }
    } catch (e) { console.warn('Thresholds load error:', e); }
    return th;
}

export function saveThresholds(thresholds) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(thresholds)); return true; } catch (e) { console.warn('Thresholds save error:', e); return false; }
}

function _lockBodyScroll() {
    const scrollY = window.scrollY;
    document.body.style.position = 'fixed';
    document.body.style.top = `-${scrollY}px`;
    document.body.style.left = '0';
    document.body.style.right = '0';
    document.body.style.overflow = 'hidden';
    document.body.dataset.scrollY = String(scrollY);
}

function _unlockBodyScroll() {
    const scrollY = parseInt(document.body.dataset.scrollY || '0', 10);
    document.body.style.position = '';
    document.body.style.top = '';
    document.body.style.left = '';
    document.body.style.right = '';
    document.body.style.overflow = '';
    window.scrollTo(0, scrollY);
    delete document.body.dataset.scrollY;
}

export function openThresholdsModal() {
    const tr = I18N[state.lang] || {};
    const th = getThresholds();
    
    const existing = document.getElementById('thresholds-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'thresholds-modal';
    modal.className = 'modal-overlay visible';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', tr.minimaTitle || "VFR Minima Settings");

    const title = tr.minimaTitle || "Paramètres des Minimums VFR";
    const lblCeil = tr.lblCeiling || "Plafond (ft)";
    const lblVisi = tr.lblVisi || "Visibilité (m)";
    const lblWind = tr.lblWindThreshold || "Vent (kt)";
    const lblGusts = tr.lblGusts || "Rafales (kt)";
    const lblTemp = tr.lblTemperature || "Température (°C)";
    const lblQnh = tr.lblQnhThreshold || "QNH (hPa)";
    const lblWarn = tr.lblWarning || "Préavis (Orange)";
    const lblDang = tr.lblDanger || "Danger (Rouge)";
    const lblHigh = tr.lblHigh || "Haut";
    const lblLow = tr.lblLow || "Bas";
    const btnSave = tr.btnSave || "Enregistrer";
    const btnReset = tr.btnReset || "Valeurs par défaut";
    // Seuils personnalisés signalés : un seuil relevé ou une alerte coupée peut faire taire un faux GO (M8, audit 27/09).
    const customized = JSON.stringify(th) !== JSON.stringify(DEFAULT_THRESHOLDS);
    const customNote = customized
        ? (tr.thCustomNote || 'Seuils personnalisés actifs — différents des valeurs par défaut.')
        : '';

    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">
                <h2 style="display:flex;align-items:center;gap:10px;"><i data-lucide="settings" class="icon-md"></i> ${title}</h2>
                <button class="btn-close-modal" id="btn-close-th" title="Fermer" aria-label="Fermer"><i data-lucide="x"></i></button>
            </div>
            ${customNote ? `<div style="margin:0 18px; padding:8px 12px; border-radius:8px; background:rgb(var(--rgb-ambre) / .14); color:var(--c-warn); font-size:var(--fs-legende); font-weight:600;">⚠ ${customNote}</div>` : ''}
            <div class="modal-body">
                <div class="threshold-section">
                    <div class="threshold-header">
                        <label class="threshold-label" style="cursor:pointer; display:flex; align-items:center; gap:10px;">
                            <input type="checkbox" id="toggle-ceiling" ${th.ceiling.enabled ? 'checked' : ''}>
                            ${lblCeil}
                        </label>
                    </div>
                    <div class="threshold-inputs">
                        <label>${lblWarn} <input type="number" id="ceiling-warning" value="${th.ceiling.warning}"></label>
                        <label>${lblDang} <input type="number" id="ceiling-danger" value="${th.ceiling.danger}"></label>
                    </div>
                </div>
                <div class="threshold-section">
                    <div class="threshold-header">
                        <label class="threshold-label" style="cursor:pointer; display:flex; align-items:center; gap:10px;">
                            <input type="checkbox" id="toggle-visibility" ${th.visibility.enabled ? 'checked' : ''}>
                            ${lblVisi}
                        </label>
                    </div>
                    <div class="threshold-inputs">
                        <label>${lblWarn} <input type="number" id="visibility-warning" value="${th.visibility.warning}"></label>
                        <label>${lblDang} <input type="number" id="visibility-danger" value="${th.visibility.danger}"></label>
                    </div>
                </div>
                <div class="threshold-section">
                    <div class="threshold-header">
                        <label class="threshold-label" style="cursor:pointer; display:flex; align-items:center; gap:10px;">
                            <input type="checkbox" id="toggle-wind" ${th.wind.enabled ? 'checked' : ''}>
                            ${lblWind}
                        </label>
                    </div>
                    <div class="threshold-inputs">
                        <label>${lblWarn} <input type="number" id="wind-warning" value="${th.wind.warning}"></label>
                        <label>${lblDang} <input type="number" id="wind-danger" value="${th.wind.danger}"></label>
                    </div>
                </div>
                <div class="threshold-section">
                    <div class="threshold-header">
                        <label class="threshold-label" style="cursor:pointer; display:flex; align-items:center; gap:10px;">
                            <input type="checkbox" id="toggle-gusts" ${th.gusts.enabled ? 'checked' : ''}>
                            ${lblGusts}
                        </label>
                    </div>
                    <div class="threshold-inputs">
                        <label>${lblWarn} <input type="number" id="gusts-warning" value="${th.gusts.warning}"></label>
                        <label>${lblDang} <input type="number" id="gusts-danger" value="${th.gusts.danger}"></label>
                    </div>
                </div>
                <div class="threshold-section">
                    <div class="threshold-header">
                        <label class="threshold-label" style="cursor:pointer; display:flex; align-items:center; gap:10px;">
                            <input type="checkbox" id="toggle-temperature" ${th.temperature.enabled ? 'checked' : ''}>
                            ${lblTemp}
                        </label>
                    </div>
                    <div class="threshold-inputs threshold-inputs--quad">
                        <label>${lblWarn} ${lblLow} <input type="number" id="temp-warning-low" value="${th.temperature.warningLow}"></label>
                        <label>${lblDang} ${lblLow} <input type="number" id="temp-danger-low" value="${th.temperature.dangerLow}"></label>
                        <label>${lblWarn} ${lblHigh} <input type="number" id="temp-warning-high" value="${th.temperature.warningHigh}"></label>
                        <label>${lblDang} ${lblHigh} <input type="number" id="temp-danger-high" value="${th.temperature.dangerHigh}"></label>
                    </div>
                </div>
                <div class="threshold-section">
                    <div class="threshold-header">
                        <label class="threshold-label" style="cursor:pointer; display:flex; align-items:center; gap:10px;">
                            <input type="checkbox" id="toggle-qnh" ${th.qnh.enabled ? 'checked' : ''}>
                            ${lblQnh}
                        </label>
                    </div>
                    <div class="threshold-inputs threshold-inputs--quad">
                        <label>${lblWarn} ${lblLow} <input type="number" id="qnh-warning-low" value="${th.qnh.warningLow}"></label>
                        <label>${lblDang} ${lblLow} <input type="number" id="qnh-danger-low" value="${th.qnh.dangerLow}"></label>
                        <label>${lblWarn} ${lblHigh} <input type="number" id="qnh-warning-high" value="${th.qnh.warningHigh}"></label>
                        <label>${lblDang} ${lblHigh} <input type="number" id="qnh-danger-high" value="${th.qnh.dangerHigh}"></label>
                    </div>
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn-secondary" id="btn-reset-th">${btnReset}</button>
                <button class="btn-primary" id="btn-save-th">${btnSave}</button>
            </div>
        </div>
    `;
    
    document.body.appendChild(modal);
    if (window.lucide) window.lucide.createIcons({ root: modal });

    _lockBodyScroll();

    function closeModal() {
        modal.remove();
        _unlockBodyScroll();
    }

    document.getElementById('btn-close-th').addEventListener('click', closeModal);

    modal.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            closeModal();
        }
        if (e.key === 'Tab') {
            const focusable = modal.querySelectorAll('button, input[type="checkbox"], input[type="number"]');
            if (focusable.length === 0) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
            }
        }
    });

    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });
    
    document.getElementById('btn-reset-th').addEventListener('click', () => {
        saveThresholds(DEFAULT_THRESHOLDS);
        closeModal();
        openThresholdsModal(); 
    });

    document.getElementById('btn-save-th').addEventListener('click', () => {
        // Planchers sur les seuils critiques (M8, audit 27/09) : un seuil nul ou négatif laissait tout passer.
        const fl = (id, min, fb) => {
            const n = parseInt(document.getElementById(id).value, 10);
            return Number.isFinite(n) ? Math.max(min, n) : fb;
        };
        const ceilW = fl('ceiling-warning', 200, 1500);
        const visiW = fl('visibility-warning', 1000, 5000);
        const windW = fl('wind-warning', 1, 15);
        const gustW = fl('gusts-warning', 1, 20);
        const nb = (id, min, max, fb) => {
            const n = parseInt(document.getElementById(id).value, 10);
            return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;
        };
        const tempWH = nb('temp-warning-high', -60, 60, 35), tempWL = nb('temp-warning-low', -60, 60, -10);
        const qnhWH = nb('qnh-warning-high', 900, 1100, 1030), qnhWL = nb('qnh-warning-low', 900, 1100, 990);
        const newTh = {
            ...th,
            ceiling: {
                enabled: document.getElementById('toggle-ceiling').checked,
                warning: ceilW,
                danger: Math.min(fl('ceiling-danger', 100, 500), ceilW)
            },
            visibility: {
                enabled: document.getElementById('toggle-visibility').checked,
                warning: visiW,
                danger: Math.min(fl('visibility-danger', 400, 1500), visiW)
            },
            wind: {
                enabled: document.getElementById('toggle-wind').checked,
                warning: windW,
                danger: Math.max(fl('wind-danger', 1, 25), windW)
            },
            gusts: {
                enabled: document.getElementById('toggle-gusts').checked,
                warning: gustW,
                danger: Math.max(fl('gusts-danger', 1, 30), gustW)
            },
            // Température et QNH : une saisie de 0 est gardée (« || 35 » la remplaçait), valeurs bornées et
            // seuil critique jamais plus permissif que le seuil d'alerte (audit du 06/12/2026).
            temperature: {
                enabled: document.getElementById('toggle-temperature').checked,
                warningHigh: tempWH,
                dangerHigh: Math.max(nb('temp-danger-high', -60, 60, 40), tempWH),
                warningLow: tempWL,
                dangerLow: Math.min(nb('temp-danger-low', -60, 60, -20), tempWL)
            },
            qnh: {
                enabled: document.getElementById('toggle-qnh').checked,
                warningHigh: qnhWH,
                dangerHigh: Math.max(nb('qnh-danger-high', 900, 1100, 1040), qnhWH),
                warningLow: qnhWL,
                dangerLow: Math.min(nb('qnh-danger-low', 900, 1100, 980), qnhWL)
            }
        };
        saveThresholds(newTh);
        closeModal();
        if (state.refreshCallback) state.refreshCallback();
    });
}

function _buildAlertsFromValues(v) {
    if (!v) return [];
    const th = getThresholds();
    const tr = I18N[state.lang] || {};
    const alerts = [];
    
    const txtPlafondCritique = tr.alertCeilingDang || 'Plafond critique';
    const txtPlafondBas = tr.alertCeilingWarn || 'Plafond bas';
    const txtVisiCritique = tr.alertVisiDang || 'Visibilité critique';
    const txtVisiBasse = tr.alertVisiWarn || 'Visibilité réduite';
    const txtVentCritique = tr.alertWindDang || 'Vent critique';
    const txtVentFort = tr.alertWindWarn || 'Vent fort';
    const txtRafalesCritiques = tr.alertGustDang || 'Rafales critiques';
    const txtRafalesFortes = tr.alertGustWarn || 'Rafales fortes';

    if (th.ceiling.enabled && v.ceiling !== null) {
        if (v.ceiling <= th.ceiling.danger) alerts.push({ category:'ceiling', level:'danger', icon:'arrow-down', title: txtPlafondCritique, value:v.ceiling });
        else if (v.ceiling <= th.ceiling.warning) alerts.push({ category:'ceiling', level:'warning', icon:'cloud', title: txtPlafondBas, value:v.ceiling });
    }
    
    if (th.visibility.enabled && v.visi !== null) {
        if (v.visi <= th.visibility.danger) alerts.push({ category:'visibility', level:'danger', icon:'eye-off', title: txtVisiCritique, value:v.visi });
        else if (v.visi <= th.visibility.warning) alerts.push({ category:'visibility', level:'warning', icon:'eye-off', title: txtVisiBasse, value:v.visi });
    }
    
    if (th.wind.enabled && v.windSpd !== null) {
        if (v.windSpd >= th.wind.danger) alerts.push({ category:'wind', level:'danger', icon:'wind', title: txtVentCritique, value:v.windSpd });
        else if (v.windSpd >= th.wind.warning) alerts.push({ category:'wind', level:'warning', icon:'wind', title: txtVentFort, value:v.windSpd });
    }
    
    if (th.gusts.enabled && v.windGust !== null) {
        if (v.windGust >= th.gusts.danger) alerts.push({ category:'gusts', level:'danger', icon:'wind', title: txtRafalesCritiques, value:v.windGust });
        else if (v.windGust >= th.gusts.warning) alerts.push({ category:'gusts', level:'warning', icon:'wind', title: txtRafalesFortes, value:v.windGust });
    }
    
    const txtOrage = tr.alertThunderstorm || 'Orage';
    const txtCb = tr.alertCumulonimbus || 'Cumulonimbus';
    const txtTcu = tr.alertToweringCu || 'TCU';
    const txtGrele = tr.alertHail || 'Grêle';
    const txtGivrage = tr.alertIcing || 'Givrage';

    if (v.ts) alerts.push({ category:'phenomenon', level:'danger', icon:'cloud-lightning', title: txtOrage, value:'TS' });
    if (v.cb) alerts.push({ category:'phenomenon', level:'warning', icon:'cloud-lightning', title: txtCb, value:'CB' });
    if (v.tcu) alerts.push({ category:'phenomenon', level:'warning', icon:'cloud', title: txtTcu, value:'TCU' });
    if (v.gr) alerts.push({ category:'phenomenon', level:'danger', icon:'cloud-snow', title: txtGrele, value:'GR' });
    if (v.fz) alerts.push({ category:'phenomenon', level:'warning', icon:'snowflake', title: txtGivrage, value:'FZ' });

    // Seuils « Température » et « QNH » de la fenêtre des minima, lus sur le METAR (audit du 06/12/2026, P2-13).
    const seuilT = th.temperature;
    if (seuilT?.enabled && Number.isFinite(v.temp)) {
        const chaud = tr.alertTempHigh || 'Forte chaleur', froid = tr.alertTempLow || 'Grand froid';
        if (v.temp >= seuilT.dangerHigh) alerts.push({ category:'temperature', level:'danger', icon:'thermometer', title: chaud, value:v.temp });
        else if (v.temp >= seuilT.warningHigh) alerts.push({ category:'temperature', level:'warning', icon:'thermometer', title: chaud, value:v.temp });
        else if (v.temp <= seuilT.dangerLow) alerts.push({ category:'temperature', level:'danger', icon:'thermometer', title: froid, value:v.temp });
        else if (v.temp <= seuilT.warningLow) alerts.push({ category:'temperature', level:'warning', icon:'thermometer', title: froid, value:v.temp });
    }
    const seuilQ = th.qnh;
    if (seuilQ?.enabled && Number.isFinite(v.qnh)) {
        const haut = tr.alertQnhHigh || 'QNH très élevé', bas = tr.alertQnhLow || 'QNH très bas';
        if (v.qnh >= seuilQ.dangerHigh) alerts.push({ category:'qnh', level:'danger', icon:'gauge', title: haut, value:v.qnh });
        else if (v.qnh >= seuilQ.warningHigh) alerts.push({ category:'qnh', level:'warning', icon:'gauge', title: haut, value:v.qnh });
        else if (v.qnh <= seuilQ.dangerLow) alerts.push({ category:'qnh', level:'danger', icon:'gauge', title: bas, value:v.qnh });
        else if (v.qnh <= seuilQ.warningLow) alerts.push({ category:'qnh', level:'warning', icon:'gauge', title: bas, value:v.qnh });
    }
    
    return alerts;
}

export function analyzeWeatherAlerts(input) {
    let text = typeof input === 'string' ? input.toUpperCase() : '';
    if (!text) return [];

    const v = { windSpd: null, windGust: null, visi: null, ceiling: null, cb: false, tcu: false, ts: false, gr: false, fz: false };
    const windGrp = parseWindGroupToKt(text);
    if (windGrp) { v.windSpd = windGrp.speed; if (windGrp.gust != null) v.windGust = windGrp.gust; }
    const visiMatch = text.match(/(?:^|\s)(\d{4})(?:NDV|NDZ|ND)?(?=\s|$)/);
    if (visiMatch) v.visi = parseInt(visiMatch[1], 10) >= 9999 ? 10000 : parseInt(visiMatch[1], 10);
    else {
        const smTok = text.match(/(?:^|\s)([PM]?\d+(?:\s\d+\/\d+)?(?:\/\d+)?)SM(?=\s|$)/);
        if (smTok) v.visi = parseVisiToMeters(smTok[0].trim());
    }
    
    const cloudMatches = [...text.matchAll(/\b(FEW|SCT|BKN|OVC)(\d{3})/g)];
    let lowestCeiling = null;
    cloudMatches.forEach(m => {
        const type = m[1], altFt = parseInt(m[2]) * 100;
        if ((type === 'BKN' || type === 'OVC') && (lowestCeiling === null || altFt < lowestCeiling)) lowestCeiling = altFt;
    });
    if (lowestCeiling !== null) v.ceiling = lowestCeiling;
    
    const vvMatch = text.match(/\bVV(\d{3})\b/);
    if (vvMatch) { const vvFt = parseInt(vvMatch[1]) * 100; if (v.ceiling === null || vvFt < v.ceiling) v.ceiling = vvFt; }
    if (/\bVV\/\/\//.test(text)) v.ceiling = 0;
    
    const afterTimeMatch = text.match(/\d{6}Z\s+(.*)/);
    // Remarques (RMK) écartées : « CB DSNT » ou « TCU » en remarque n'est pas un phénomène observé sur le
    // terrain (audit du 06/12/2026). La tendance (TEMPO, BECMG) reste lue : prévision à deux heures.
    const weatherText = (afterTimeMatch ? afterTimeMatch[1] : text).split(/\s+RMK\b/)[0];

    if (/TCU\b/.test(weatherText)) v.tcu = true;
    if (/CB\b/.test(weatherText)) v.cb = true;

    // Groupes de temps présent OMM (TSGR, +TSRAGR, SHGS, VCTS…) : l'orage ou la grêle peut être n'importe où dans le groupe.
    const groupesTemps = weatherText.split(/\s+RMK\s/)[0].split(/\s+/)
        .map(g => g.match(/^(?:[+-]|VC)?((?:MI|BC|PR|DR|BL|SH|TS|FZ|DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PY|PO|SQ|FC|SS|DS)+)$/))
        .filter(Boolean).map(m => m[1].match(/../g));
    if (groupesTemps.some(c => c.includes('TS'))) v.ts = true;
    if (groupesTemps.some(c => c.includes('GR') || c.includes('GS') || c.includes('PL'))) v.gr = true;
    if (/\bFZ/.test(weatherText)) v.fz = true;
    // Température et QNH du METAR (groupes « 12/08 » et « Q1013 », remarques exclues) ; un TAF n'en a pas.
    const qo = parseMetarQnhOat(` ${weatherText.split(/\s+RMK\s/)[0]} `);
    v.temp = qo.oat;
    v.qnh = qo.qnh;
    
    return _buildAlertsFromValues(v);
}

export function analyzeForecastAlerts(parsedData, targetHour) {
    if (!parsedData || targetHour == null) return [];

    // Pire cas à l'heure visée (R11) : la base, l'ancienne valeur pendant un BECMG en cours,
    // et chaque TEMPO ou PROB actif. Un TEMPO ne remplace jamais une base plus pénalisante.
    const base = parsedData.base || {};
    const couvrants = (arr) => (arr || []).filter(b => b?.val && targetHour >= b.start && targetHour < b.end).map(b => b.val);
    const tempos = (Array.isArray(parsedData.tempo) ? parsedData.tempo : [])
        .filter(t => targetHour >= t.start && targetHour < t.end);
    const vents = [...couvrants(base.vent), ...tempos.map(t => t.vent).filter(Boolean)];
    const visis = [...couvrants(base.visi), ...tempos.map(t => t.visi).filter(Boolean)];
    const nuages = [...couvrants(base.nuage), ...tempos.map(t => t.nuage).filter(Boolean)];
    const temps = [...couvrants(base.temps), ...tempos.map(t => t.temps).filter(Boolean)];

    const v = { windSpd: null, windGust: null, visi: null, ceiling: null, cb: false, tcu: false, ts: false, gr: false, fz: false };

    for (const s of vents) {
        const wind = parseWindLoose(s);
        if (!wind) continue;
        if (Number.isFinite(wind.speed) && (v.windSpd == null || wind.speed > v.windSpd)) v.windSpd = wind.speed;
        if (Number.isFinite(wind.gust) && (v.windGust == null || wind.gust > v.windGust)) v.windGust = wind.gust;
    }

    for (const s of visis) {
        const m = parseVisiToMeters(s);
        if (m != null && (v.visi == null || m < v.visi)) v.visi = m;
    }

    for (const s of nuages) {
        if (s.includes('CAVOK') || s.includes('NSC') || s.includes('SKC') || s.includes('NCD')) continue;
        const c = getCeiling(s) * 100;
        if (Number.isFinite(c) && (v.ceiling == null || c < v.ceiling)) v.ceiling = c;
        if (s.includes('CB')) v.cb = true;
        if (s.includes('TCU')) v.tcu = true;
    }

    for (const s of temps) {
        const tLow = s.toLowerCase();
        if (tLow.includes('orage') || tLow.includes('thunder')) v.ts = true;
        if (tLow.includes('grêle') || tLow.includes('grésil') || tLow.includes('hail') || tLow.includes('pellets') || tLow.includes('granules de glace')) v.gr = true;
        if (tLow.includes('congelant') || tLow.includes('verglaçant') || tLow.includes('freezing')) v.fz = true;
    }

    return _buildAlertsFromValues(v);
}

export function displayWeatherAlerts(rawText, parsedData = null, targetHour = null, containerId = 'weather-alerts-panel') {
    const container = document.getElementById(containerId);
    if (!container) return;

    const tr = I18N[state.lang] || {};
    const titleAlerts = tr.alertsTitle || (state.lang === 'fr' ? 'ALERTES MINIMA VFR' : 'VFR MINIMA ALERTS');
    const txtConfig = tr.configThresholds || (state.lang === 'fr' ? 'Configurer' : 'Configure');
    const txtNoAlert = tr.noAlerts || "<i data-lucide='check-circle' class='icon-sm'></i> Conditions VFR OK";

    let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <div class="dash-title" style="margin:0;">${titleAlerts}</div>
        <button id="btn-config-alerts" style="background:none;border:none;cursor:pointer;color:var(--text-muted);padding:2px;opacity:0.8;transition:all 0.2s;" title="${txtConfig}" aria-label="${txtConfig}">
            <i data-lucide="settings-2" class="icon-sm" style="margin:0;"></i>
        </button>
    </div>`;

    if (!rawText || !parsedData) {
        html += `<div class="dash-alerts-ok" style="background:transparent; border:1px dashed rgba(255,255,255,0.1); color:rgba(255,255,255,0.4);">${txtNoAlert.replace('OK', '---')}</div>`;
        container.innerHTML = html;
        if (window.lucide) window.lucide.createIcons({ root: container });
        const btn = document.getElementById('btn-config-alerts');
        if (btn) btn.addEventListener('click', openThresholdsModal);
        return;
    }

    let alerts = [];
    if (parsedData.isMetar) alerts = analyzeWeatherAlerts(rawText);
    else alerts = analyzeForecastAlerts(parsedData, targetHour);

    if (alerts.length === 0) {
        html += `<div class="dash-alerts-ok">${txtNoAlert}</div>`;
    } else {
        html += `<div style="max-height: 250px; overflow-y: auto; overflow-x: hidden; padding-right: 4px; scrollbar-width: thin;">`;
        alerts.forEach(alert => {
            const lvl = alert.level === 'danger' ? 'danger' : 'warning';
            let shortText = alert.title;
            if (alert.value !== null && alert.value !== undefined && alert.category !== 'phenomenon') {
                shortText = `${alert.title.split(' ')[0]} ${alert.value}${alert.category === 'ceiling' ? ' ft' : (alert.category === 'visibility' ? ' m' : (alert.category === 'wind' || alert.category === 'gusts' ? ' kt' : (alert.category === 'temperature' ? ' °C' : (alert.category === 'qnh' ? ' hPa' : ''))))}`;
            }
            html += `<div class="dash-alert-row ${lvl}">
                <i data-lucide="${alert.icon}" stroke-width="2.5" class="alert-emoji"></i>
                <span class="alert-label">${shortText}</span>
            </div>`;
        });
        html += `</div>`;
    }

    container.innerHTML = html;
    if (window.lucide) window.lucide.createIcons({ root: container });
    
    const btn = document.getElementById('btn-config-alerts');
    if (btn) btn.addEventListener('click', openThresholdsModal);
}