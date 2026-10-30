import { state, I18N, memoGet } from './core.js';
import { getAirportByICAO } from './ui-module.js';
import { isLightTheme } from './night-mode.js';
function _statusColor(base) {
    if (!isLightTheme()) return base;
    return { '#10B981': '#047857', '#F59E0B': '#B45309', '#EF4444': '#B91C1C' }[base] || base;
}

let _updateInterval = null;
let _currentIcao = null;
export function showFlightWindow(icao) {
    const container = document.getElementById('flight-window-banner');
    if (!container) return;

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
    if (container) container.style.display = 'none';
    stopLiveUpdate();
    _currentIcao = null;
}
export function computeFlightWindow(lat, lon, now = new Date()) {
    if (typeof SunCalc === 'undefined' || lat == null || lon == null) return null;

    const times = SunCalc.getTimes(now, lat, lon);
    if (!times.sunrise || !times.sunset || isNaN(times.sunrise.getTime())) return null;
    const _ok = (d) => d && !isNaN(d.getTime());
    const civil = _ok(times.dawn) && _ok(times.dusk);
    const aeroStart = civil ? times.dawn
        : new Date(times.sunrise.getTime() - 30 * 60000);
    const aeroEnd = civil ? times.dusk
        : new Date(times.sunset.getTime() + 30 * 60000);

    let status;
    let minutesLeft = null;

    if (now < aeroStart) {
        status = 'before';
        minutesLeft = Math.round((aeroStart - now) / 60000);
    } else if (now > aeroEnd) {
        status = 'night';
    } else {
        status = 'open';
        minutesLeft = Math.round((aeroEnd - now) / 60000);
    }
    if (status === 'open' && minutesLeft !== null && minutesLeft <= 30) {
        status = 'closing';
    }

    return { sunrise: times.sunrise, sunset: times.sunset, aeroStart, aeroEnd, civil, status, minutesLeft };
}
function render(lat, lon) {
    const container = document.getElementById('flight-window-banner');
    if (!container) return;

    const isFr = state.lang === 'fr';
    const w = computeFlightWindow(lat, lon);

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
            label: isFr ? 'FENÊTRE DE VOL OUVERTE' : 'FLIGHT WINDOW OPEN',
            detail: _formatRemaining(w.minutesLeft, isFr, false),
        },
        closing: {
            color: '#F59E0B',
            bg: 'rgba(245, 158, 11, 0.12)',
            icon: 'alert-triangle',
            label: isFr ? 'FIN DE JOURNÉE PROCHE' : 'DAYLIGHT ENDING SOON',
            detail: _formatRemaining(w.minutesLeft, isFr, true),
        },
        before: {
            color: '#F59E0B',
            bg: 'rgba(245, 158, 11, 0.12)',
            icon: 'sunrise',
            label: isFr ? "PAS ENCORE EN HEURES DE JOUR" : 'NOT YET IN DAYLIGHT',
            detail: isFr ? `Ouverture dans ${_mmss(w.minutesLeft)}` : `Opens in ${_mmss(w.minutesLeft)}`,
        },
        night: {
            color: '#EF4444',
            bg: 'rgba(239, 68, 68, 0.12)',
            icon: 'moon',
            label: isFr ? 'NUIT AÉRONAUTIQUE' : 'AERONAUTICAL NIGHT',
            detail: isFr
                ? 'Qualification de nuit requise. Prochain lever civil demain matin.'
                : 'Night rating required. Next civil sunrise tomorrow morning.',
        },
    };

    const cfg = configs[w.status] || configs.open;
    const fg = _statusColor(cfg.color);

    const srLabel = isFr ? 'Lever' : 'Sunrise';
    const ssLabel = isFr ? 'Coucher' : 'Sunset';
    const aeroLabel = !w.civil
        ? (isFr ? 'Heures aéro*' : 'Aero hours*')
        : (isFr ? 'Crépuscules civils' : 'Civil twilight');

    container.innerHTML = `
        <div class="flight-window-content" style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
            <div class="flight-window-status" style="display:flex; align-items:center; gap:10px; min-width:0;">
            <div class="flight-window-icon" style="width:42px; height:42px; border-radius:50%; background:${cfg.bg}; border:2px solid ${fg}; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                <i data-lucide="${cfg.icon}" style="width:22px; height:22px; color:${fg};"></i>
                </div>
                <div style="min-width:0;">
                    <!-- PAS de white-space:nowrap sur le libellé : un libellé
                         long figé sur une ligne poussait le bandeau hors du
                         cadre téléphone (et la page entière avec). -->
                    <div style="font-weight:800; font-size:13px; color:${fg}; letter-spacing:0.5px;">${cfg.label}</div>
                    <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">${cfg.detail}</div>
                </div>
            </div>
            <div class="flight-window-times">
                <div style="text-align:center;">
                    <div style="color:var(--text-muted); text-transform:uppercase; font-size:max(var(--fs-min, 0px), 9px); letter-spacing:1px; margin-bottom:2px;">${srLabel}</div>
                    <div style="font-family:'DM Mono', monospace; font-weight:500; color:var(--text-color); font-size:14px;">${fmt(w.sunrise)}</div>
                </div>
                <div style="text-align:center;">
                    <div style="color:var(--text-muted); text-transform:uppercase; font-size:max(var(--fs-min, 0px), 9px); letter-spacing:1px; margin-bottom:2px;">${ssLabel}</div>
                    <div style="font-family:'DM Mono', monospace; font-weight:500; color:var(--text-color); font-size:14px;">${fmt(w.sunset)}</div>
                </div>
                <div style="text-align:center;">
                    <div style="color:var(--text-muted); text-transform:uppercase; font-size:max(var(--fs-min, 0px), 9px); letter-spacing:1px; margin-bottom:2px;">${aeroLabel}</div>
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
        return isFr ? `⚠ Plus que ${timeStr} avant la nuit — prévoyez votre retour !` : `⚠ Only ${timeStr} before night — plan your return!`;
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
        const memo = _currentIcao ? memoGet(_currentIcao) : null;
        render(lat, lon);
    }, 60000);
}
function stopLiveUpdate() {
    if (_updateInterval) {
        clearInterval(_updateInterval);
        _updateInterval = null;
    }
}
