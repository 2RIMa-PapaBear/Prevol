import { state, I18N, memoGet } from './core.js';
import { chargerModule } from './bandeaux.js';
import { getAirportByICAO } from './terrains.js';
import { isLightTheme } from './night-mode.js';
import { aeroNightWindow } from './engine.js';
function _statusColor(base) {
    if (!isLightTheme()) return base;
    return { '#10B981': '#047857', '#F59E0B': '#B45309', '#EF4444': '#B91C1C' }[base] || base;
}

let _updateInterval = null;
let _currentIcao = null;
let _lastStatus = null;

let _attenteTimer = null;

function _finAttente() {
    clearTimeout(_attenteTimer);
    _attenteTimer = setTimeout(() => {
        const container = typeof document !== 'undefined' ? document.getElementById('flight-window-banner') : null;
        if (container?.classList.contains('fw-attente')) {
            container.classList.remove('fw-attente');
            container.style.display = 'none';
        }
    }, 15000);
    _attenteTimer?.unref?.();
}

if (typeof document !== 'undefined') _finAttente();

export function reserveFlightWindow() {
    const container = document.getElementById('flight-window-banner');
    if (!container) return;
    stopLiveUpdate();
    if (container.style.display === 'none') return;
    container.classList.add('fw-attente');
    _finAttente();
}
export function showFlightWindow(icao) {
    const container = document.getElementById('flight-window-banner');
    if (!container) return;
    container.classList.remove('fw-attente');

    _currentIcao = icao;
    if (!icao || typeof SunCalc === 'undefined') {
        container.style.display = 'none';
        stopLiveUpdate();
        return;
    }

    const apt = getAirportByICAO(icao);
    const memo = memoGet(icao);
    const lat = memo?.lat ?? apt?.lat ?? null;
    const lon = memo?.lon ?? apt?.lon ?? null;
    if (lat == null || lon == null) {
        container.style.display = 'none';
        stopLiveUpdate();
        return;
    }

    render(lat, lon);
    startLiveUpdate(lat, lon);
}
export function hideFlightWindow() {
    const container = document.getElementById('flight-window-banner');
    if (container) { container.classList.remove('fw-attente'); container.style.display = 'none'; }
    stopLiveUpdate();
    _currentIcao = null;
}
export function computeFlightWindow(lat, lon, now = new Date()) {
    const w = aeroNightWindow(lat, lon, now);
    if (!w) return null;
    const aeroStart = w.nightEnd;
    const aeroEnd = w.nightStart;
    let status;
    let minutesLeft = null;
    if (now < aeroStart) {
        status = 'before';
        minutesLeft = Math.ceil((aeroStart - now) / 60000);
    } else if (aeroEnd - now < 60000) {
        status = 'night';
    } else {
        status = 'open';
        minutesLeft = Math.floor((aeroEnd - now) / 60000);
    }
    if (status === 'open' && minutesLeft <= 30) status = 'closing';
    return { sunrise: w.sunrise, sunset: w.sunset, aeroStart, aeroEnd, civil: w.civil, status, minutesLeft };
}
function render(lat, lon) {
    const container = document.getElementById('flight-window-banner');
    if (!container) return;

    const isFr = state.lang === 'fr';
    const w = computeFlightWindow(lat, lon);
    _lastStatus = w?.status ?? null;

    if (!w) {
        container.style.display = 'none';
        return;
    }

    const fmt = (d) => {
        const pad = (n) => String(n).padStart(2, '0');
        return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} Z`;
    };
    const configs = {
        open: {
            color: '#10B981',
            bg: 'rgba(16, 185, 129, 0.12)',
            icon: 'sun',
            label: isFr ? 'Fenêtre de vol ouverte' : 'Flight window open',
            detail: _formatRemaining(w.minutesLeft, isFr, false),
        },
        closing: {
            color: '#F59E0B',
            bg: 'rgba(245, 158, 11, 0.12)',
            icon: 'alert-triangle',
            label: isFr ? 'Fin de journée proche' : 'Daylight ending soon',
            detail: _formatRemaining(w.minutesLeft, isFr, true),
        },
        before: {
            color: '#F59E0B',
            bg: 'rgba(245, 158, 11, 0.12)',
            icon: 'sunrise',
            label: isFr ? "Pas encore en heures de jour" : 'Not yet in daylight',
            detail: isFr ? `Ouverture dans ${_mmss(w.minutesLeft)}` : `Opens in ${_mmss(w.minutesLeft)}`,
        },
        night: {
            color: 'var(--c-bad)',
            bg: 'rgba(239, 68, 68, 0.12)',
            icon: 'moon',
            label: isFr ? 'Nuit aéronautique' : 'Aeronautical night',
            detail: isFr
                ? 'Qualification de nuit requise. Prochain lever civil demain matin.'
                : 'Night rating required. Next civil sunrise tomorrow morning.',
        },
    };

    const cfg = configs[w.status] || configs.open;
    const fg = _statusColor(cfg.color);

    const srLabel = isFr ? 'Lever' : 'Sunrise';
    const ssLabel = isFr ? 'Coucher' : 'Sunset';
    const aeroLabel = isFr ? 'Jour aéro' : 'Aero day';

    container.innerHTML = `
        <div class="flight-window-content fw-content">
            <div class="flight-window-status fw-status">
            <div class="flight-window-icon" style="width:42px; height:42px; border-radius:50%; background:${cfg.bg}; border:2px solid ${fg}; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                <i data-lucide="${cfg.icon}" style="width:20px;height:20px; color:${fg};"></i>
                </div>
                <div class="fw-text">
                    <!-- PAS de white-space:nowrap sur le libellé : un libellé
                         long figé sur une ligne poussait le bandeau hors du
                         cadre téléphone (et la page entière avec). -->
                    <div style="font-weight:800; font-size:var(--fs-corps); color:${fg}; letter-spacing:0.5px;">${cfg.label}</div>
                    <div class="fw-detail">${cfg.detail}</div>
                </div>
            </div>
            <div class="flight-window-times">
                <div class="fw-center">
                    <div class="fw-kicker">${srLabel}</div>
                    <div class="fw-val">${fmt(w.sunrise)}</div>
                </div>
                <div class="fw-center">
                    <div class="fw-kicker">${ssLabel}</div>
                    <div class="fw-val">${fmt(w.sunset)}</div>
                </div>
                <div class="fw-center">
                    <div class="fw-kicker">${aeroLabel}</div>
                    <div class="fw-aero"><span>${fmt(w.aeroStart)}</span><i>·</i><span>${fmt(w.aeroEnd)}</span></div>
                </div>
            </div>
        </div>
    `;
    container.style.background = cfg.bg;
    container.style.borderColor = fg;
    container.style.display = 'block';
    if (window.lucide) window.lucide.createIcons({ root: container });
}
function _formatRemaining(minutes, isFr, urgent) {
    if (minutes === null) return '';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const timeStr = `${h}h${String(m).padStart(2, '0')}`;
    if (urgent) {
        return isFr ? `Plus que ${timeStr} avant la nuit — prévoyez votre retour` : `Only ${timeStr} before night — plan your return`;
    }
    return isFr ? `${timeStr} restantes avant la nuit` : `${timeStr} before nightfall`;
}
function _mmss(minutes) {
    if (minutes === null) return '--';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h > 0) return `${h}h${String(m).padStart(2, '0')}`;
    return `${m} min`;
}
function startLiveUpdate(lat, lon) {
    stopLiveUpdate();
    _updateInterval = setInterval(() => {
        const before = _lastStatus;
        render(lat, lon);
        if (before !== null && _lastStatus !== before) {
            chargerModule('./go-nogo.js').then(m => m.renderGoNoGo()).catch(() => {});
        }
    }, 60000);
}
function stopLiveUpdate() {
    if (_updateInterval) {
        clearInterval(_updateInterval);
        _updateInterval = null;
    }
}
