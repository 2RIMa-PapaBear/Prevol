const STORAGE_KEY = 'theme-mode';
const CHOSEN_KEY = 'theme-chosen';
export function isLightTheme() {
    return document.documentElement.classList.contains('theme-light');
}
export function themeTokens() {
    return isLightTheme()
        ? {
            bg: '#FFFFFF',
            text: '#0F172A',
            muted: '#5B6774',
            dim: 'rgba(15, 23, 42, 0.45)',
            tick: 'rgba(15, 23, 42, 0.65)',
            grid: 'rgba(15, 23, 42, 0.10)',
            gridStrong: 'rgba(15, 23, 42, 0.22)',
            relief: [[0, '#8DB37A'], [1000, '#B9C285'], [2500, '#D2B98A'], [5000, '#B08B6A'], [8000, '#9C8C84'], [12000, '#E6E8EA']],
        }
        : {
            bg: '#111A2C',
            text: '#F1F5FB',
            muted: '#8FA0BC',
            dim: 'rgba(241, 245, 251, 0.35)',
            tick: 'rgba(241, 245, 251, 0.35)',
            grid: 'rgba(241, 245, 251, 0.08)',
            gridStrong: 'rgba(241, 245, 251, 0.15)',
            relief: [[0, '#4F7A52'], [1000, '#6E7D4E'], [2500, '#857452'], [5000, '#7A604C'], [8000, '#6F6A6C'], [12000, '#B8BEC6']],
        };
}
export function setTheme(mode) {
    const light = mode === 'light';
    const root = document.documentElement;
    root.classList.toggle('theme-light', light);
    root.classList.remove('night-mode');
    try {
        localStorage.setItem(STORAGE_KEY, light ? 'light' : 'dark');
        localStorage.setItem(CHOSEN_KEY, '1');
        localStorage.removeItem('night-mode-enabled');
    } catch {
    }
    _syncThemeButton(light);
    document.dispatchEvent(new CustomEvent('theme-changed', { detail: { light } }));
}
function _syncThemeButton(light) {
    const btn = document.getElementById('btn-theme');
    if (btn) {
        btn.setAttribute('aria-pressed', String(light));
        const lbl = btn.querySelector('.theme-lbl');
        if (lbl) {
            const fr = (document.documentElement.lang || 'fr') === 'fr';
            lbl.textContent = light
                ? (fr ? 'Thème sombre' : 'Dark theme')
                : (fr ? 'Thème clair' : 'Light theme');
        }
        const fr = (document.documentElement.lang || 'fr') === 'fr';
        btn.title = light
            ? (fr ? 'Passer en thème sombre' : 'Switch to dark theme')
            : (fr ? 'Passer en thème clair' : 'Switch to light theme');
    }
}
export function toggleTheme() {
    setTheme(isLightTheme() ? 'dark' : 'light');
}
export function initTheme() {
    let mode = 'light';
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (localStorage.getItem(CHOSEN_KEY) === '1' && (saved === 'light' || saved === 'dark')) mode = saved;
        localStorage.removeItem('night-mode-enabled');
    } catch {
    }
    document.documentElement.classList.toggle('theme-light', mode === 'light');
    _syncThemeButton(mode === 'light');
    try { localStorage.setItem(STORAGE_KEY, mode); } catch {  }
    // Libellé du bouton dans la langue courante
    window.addEventListener('lang-changed', () => _syncThemeButton(isLightTheme()));
}
