const STORAGE_KEY = 'theme-mode';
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
            grid: 'rgba(15, 23, 42, 0.10)',
            gridStrong: 'rgba(15, 23, 42, 0.22)',
        }
        : {
            bg: '#111A2C',
            text: '#F1F5FB',
            muted: '#8FA0BC',
            dim: 'rgba(241, 245, 251, 0.35)',
            grid: 'rgba(241, 245, 251, 0.08)',
            gridStrong: 'rgba(241, 245, 251, 0.15)',
        };
}
export function setTheme(mode) {
    const light = mode === 'light';
    const root = document.documentElement;
    root.classList.toggle('theme-light', light);
    root.classList.remove('night-mode');
    try {
        localStorage.setItem(STORAGE_KEY, light ? 'light' : 'dark');
        localStorage.removeItem('night-mode-enabled');
    } catch {
    }
    const btn = document.getElementById('btn-theme');
    if (btn) {
        btn.setAttribute('aria-pressed', String(light));
        const lbl = btn.querySelector('.theme-lbl');
        if (lbl) {
            const fr = (document.documentElement.lang || 'fr') === 'fr';
            lbl.textContent = light
                ? (fr ? 'Sombre' : 'Dark')
                : (fr ? 'Clair' : 'Light');
        }
        btn.title = light
            ? 'Passer en thème sombre'
            : 'Passer en thème clair';
    }
    document.dispatchEvent(new CustomEvent('theme-changed', { detail: { light } }));
}
export function toggleTheme() {
    setTheme(isLightTheme() ? 'dark' : 'light');
}
export function initTheme() {
    let mode = 'dark';
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === 'light' || saved === 'dark') mode = saved;
        localStorage.removeItem('night-mode-enabled');
    } catch {
    }
    document.documentElement.classList.toggle('theme-light', mode === 'light');
    const btn = document.getElementById('btn-theme');
    if (btn) btn.setAttribute('aria-pressed', String(mode === 'light'));
    try { localStorage.setItem(STORAGE_KEY, mode); } catch {  }
}
