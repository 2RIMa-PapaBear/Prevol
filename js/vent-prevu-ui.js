import { state, I18N, escapeHtml, fetchOpenMeteo, memoGet } from './core.js';
import { getAirportByICAO } from './terrains.js';
import { renderGoNoGo } from './go-nogo.js';
import { heureUtc } from './vent-mesure.js';
import { assemblerPrevision, dansDomaineArome, parHeure, pointsAVenir, urlVentPrevu } from './vent-prevu.js';

const RECHARGE_PREVU_MS = 15 * 60e3;
let _demande = null;
let _charge = 0;
let _minuterie = null;

export function htmlVentPrevu(points, lang) {
    const tr = I18N[lang];
    const cases = parHeure(points).map(h => {
        const dir = h.kt === 0 ? tr.ventMesureCalme : h.dir == null ? 'VRB' : String(Math.round(h.dir) || 360).padStart(3, '0') + '°';
        return `<li><span class="vent-prevu-heure">${heureUtc(h.ms)}</span>`
            + `<span class="vent-prevu-valeur">${escapeHtml(dir)}${h.kt === 0 ? '' : ` · ${h.kt} kt`}</span>`
            + `<span class="vent-prevu-rafale">${h.gustKt == null ? '' : escapeHtml(tr.ventPrevuRafale.replace('{kt}', h.gustKt))}</span></li>`;
    }).join('');
    return `<span class="vent-station-titre">${escapeHtml(tr.ventPrevuTitre)}</span><ul class="vent-prevu-liste">${cases}</ul>`
        + `<span class="vent-station-source">${escapeHtml(tr.ventPrevuSource)}</span>`;
}

export function renderVentPrevu() {
    const zone = document.getElementById('vent-prevu');
    if (!zone) return;
    const points = pointsAVenir(state._ventPrevu, state.requestedIcao, state.lastParsed?.code);
    zone.hidden = !points.length;
    const html = points.length ? htmlVentPrevu(points, state.lang) : '';
    if (zone.dataset.rendu === html) return;
    zone.dataset.rendu = html;
    zone.innerHTML = html;
}

function _position(icao) {
    const memo = memoGet(icao);
    return [memo, getAirportByICAO(icao)].find(o => o && o !== 'PENDING' && Number.isFinite(o.lat) && Number.isFinite(o.lon)) || null;
}

async function _charger(icao) {
    const lieu = _position(icao);
    if (!lieu || !dansDomaineArome(lieu.lat, lieu.lon)) return;
    _charge = Date.now();
    let prevision = null;
    try { prevision = assemblerPrevision(icao, await fetchOpenMeteo(urlVentPrevu(lieu.lat, lieu.lon))); } catch { }
    if (_demande !== icao) return;
    if (prevision) state._ventPrevu = prevision;
    renderVentPrevu();
    renderGoNoGo();
}

export async function refreshVentPrevu(icao, codeMessage) {
    const code = String(icao || '').toUpperCase();
    if (_demande !== code) { state._ventPrevu = null; _charge = 0; }
    _demande = code;
    _minuterie ??= setInterval(_tic, 60e3);
    _minuterie?.unref?.();
    if (code && code !== String(codeMessage || '').toUpperCase() && Date.now() - _charge >= RECHARGE_PREVU_MS) await _charger(code);
}

function _tic() {
    if (document.hidden || !_demande) return;
    if (state.lastParsed?.code !== _demande && Date.now() - _charge >= RECHARGE_PREVU_MS) { _charger(_demande); return; }
    renderVentPrevu();
    renderGoNoGo();
}
