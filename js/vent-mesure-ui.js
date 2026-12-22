import { state, I18N, escapeHtml, fetchAvecRelais } from './core.js';
import { config } from './config.js';
import { fmtAge } from './data-age.js';
import { renderGoNoGo } from './go-nogo.js';
import { assemblerVent, ventUtilisable, titreVent, valeurVent, heureUtc } from './vent-mesure.js';

const RECHARGE_VENT_MS = 6 * 60e3;
let _stations = null;
let _demande = null;
let _charge = 0;
let _minuterie = null;

function _chargerStations() {
    _stations ??= fetch('data/stations-vent.json')
        .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(j => j.terrains || {})
        .catch((e) => { _stations = null; throw e; });
    return _stations;
}

export function htmlVent(vent, lang, nowMs = Date.now()) {
    const tr = I18N[lang];
    const source = tr.ventMesureSource
        .replace('{nom}', vent.nom)
        .replace('{heure}', heureUtc(vent.obsMs))
        .replace('{age}', fmtAge(Math.max(0, Math.round((nowMs - vent.obsMs) / 60000))));
    return `<i data-lucide="wind" class="icon-sm"></i><span class="vent-station-titre">${escapeHtml(titreVent(vent, tr, lang))}</span>`
        + `<span class="vent-station-valeur">${escapeHtml(valeurVent(vent, tr))}</span>`
        + `<span class="vent-station-source">${escapeHtml(source)}</span>`;
}

export function renderVentMesure() {
    const zone = document.getElementById('vent-mesure');
    if (!zone) return;
    const visible = ventUtilisable(state._ventMesure, state.requestedIcao, state.lastParsed?.code);
    zone.hidden = !visible;
    const html = visible ? htmlVent(state._ventMesure, state.lang) : '';
    if (zone.dataset.rendu === html) return;
    zone.dataset.rendu = html;
    zone.innerHTML = html;
    if (visible) window.lucide?.createIcons();
}

async function _charger(icao) {
    _charge = Date.now();
    let vent = null;
    try {
        const station = (await _chargerStations())[icao];
        if (station) vent = assemblerVent(icao, station, await fetchAvecRelais(`${config.PROXY_URL}/vent?station=${station.id}`, 'json', 240));
    } catch { }
    if (_demande !== icao) return;
    if (vent) state._ventMesure = vent;
    renderVentMesure();
    renderGoNoGo();
}

export async function refreshVentMesure(icao, codeMessage) {
    const code = String(icao || '').toUpperCase();
    if (_demande !== code) { state._ventMesure = null; _charge = 0; }
    _demande = code;
    _minuterie ??= setInterval(_tic, 60e3);
    _minuterie?.unref?.();
    if (code && code !== String(codeMessage || '').toUpperCase() && Date.now() - _charge >= RECHARGE_VENT_MS) await _charger(code);
}

function _tic() {
    if (document.hidden || !_demande) return;
    if (state.lastParsed?.code !== _demande && Date.now() - _charge >= RECHARGE_VENT_MS) { _charger(_demande); return; }
    renderVentMesure();
    renderGoNoGo();
}
