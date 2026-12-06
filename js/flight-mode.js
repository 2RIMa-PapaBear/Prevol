import { state, signalerModuleIndisponible, I18N } from './core.js';
import { showAlternates } from './alternates.js';
import { clearElevationChart } from './elevation-chart.js';
import { openRegionalMap } from './regional-map.js';

const STORAGE_KEY = 'flight-mode';
export function getFlightMode() {
    try {
        const m = localStorage.getItem(STORAGE_KEY);
        return m === 'nav' ? 'nav' : 'local';
    } catch {
        return 'local';
    }
}
export function setFlightMode(mode, { focus = true } = {}) {
    try {
        localStorage.setItem(STORAGE_KEY, mode);
    } catch {
    }

    document.body.classList.remove('mode-local', 'mode-nav');
    document.body.classList.add(mode === 'nav' ? 'mode-nav' : 'mode-local');
    const rp = document.getElementById('route-planner');
    if (rp) delete rp.dataset.navInitiale;
    const search = document.querySelector('.center-column > header.card .hpp-group.search-group');
    if (rp && search) {
        if (mode === 'nav') {
            rp._homeParent ??= rp.parentElement;
            rp._homeNext ??= rp.nextSibling;
            search.parentElement.insertBefore(rp, search);
        } else if (rp._homeParent && rp.parentElement !== rp._homeParent) {
            rp._homeParent.insertBefore(rp, rp._homeNext);
        }
    }
    const banner = document.getElementById('flight-window-banner');
    const headerRow = document.querySelector('.center-column > header.card .header-row');
    if (banner && headerRow && banner.parentElement !== headerRow.parentElement) {
        headerRow.parentElement.insertBefore(banner, headerRow.nextSibling);
    }
    const toggle = document.getElementById('flight-mode-toggle');
    if (toggle) {
        toggle.setAttribute('data-mode', mode);
        toggle.setAttribute('aria-checked', String(mode === 'nav'));
        updateToggleLabels();
    }
    if (mode === 'local') {
        state.manualTargetHour = null;
        const toInput = document.getElementById('route-to-input');
        if (toInput) toInput.value = '';
        const toName = document.getElementById('route-to-name');
        if (toName) toName.textContent = '';
        const fpPanel = document.getElementById('flight-planner-panel');
        if (fpPanel) fpPanel.style.display = 'none';
        state.route = null;
        state.routePoses = []; state.routeTouches = [];
        const wpInput = document.getElementById('fp-waypoints');
        if (wpInput) wpInput.value = '';
        clearElevationChart('elevation-profile-container');
        document.querySelectorAll('.dep-dest-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.side === 'dep');
        });
        document.dispatchEvent(new CustomEvent('clear-route'));
    }
    const altC = document.getElementById('alternates-container');
    if (mode === 'nav') {
        if (state.requestedIcao) showAlternates(state.requestedIcao);
        openRegionalMap();
        if (focus) setTimeout(() => document.getElementById('route-to-input')?.focus({ preventScroll: true }), 120);
    } else if (altC) {
        altC.style.display = 'none';
    }
    if (state.requestedIcao) {
        import('./frequencies-ui.js').then(m => m.showFrequenciesWidget(state.requestedIcao)).catch(signalerModuleIndisponible);
    }
    if (state.refreshCallback) {
        state.lastRenderState = null;
        state.refreshCallback();
    }
}
export function toggleFlightMode() {
    setFlightMode(getFlightMode() === 'nav' ? 'local' : 'nav');
}
function updateToggleLabels() {
    const toggle = document.getElementById('flight-mode-toggle');
    if (!toggle) return;
    // Libellés lus dans I18N (audit du 06/12/2026), comme le titre du bouton.
    const L = I18N[state.lang] || I18N.fr;
    const localLbl = toggle.querySelector('.seg-local');
    const navLbl = toggle.querySelector('.seg-nav');
    if (localLbl) localLbl.textContent = L.flightModeLocal;
    if (navLbl) navLbl.textContent = L.flightModeNav;
}
export function initFlightMode() {
    const navInitiale = document.getElementById('route-planner')?.dataset.navInitiale === '1';
    if (!navInitiale) setFlightMode('local');

    const toggle = document.getElementById('flight-mode-toggle');
    if (toggle) {
        if (navInitiale) {
            toggle.setAttribute('data-mode', 'nav');
            toggle.setAttribute('aria-checked', 'true');
        }
        toggle.addEventListener('click', toggleFlightMode);
        updateToggleLabels();
    }
}
