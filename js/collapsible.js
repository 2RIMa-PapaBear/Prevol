import { defilement, escapeHtml } from './core.js';
import { decorateOrderable } from './panel-order.js';

const STATE_KEY_PREFIX = 'collapse-';
const ALWAYS_OPEN = new Set(['go-nogo-banner', 'flight-window-banner']);
export function makeCollapsible(container, title, icon) {
    if (!container) return null;
    const existingBody = container.querySelector('[data-body]');
    if (existingBody) {
        const titleEl = container.querySelector('.collapsible-btn') || container.querySelector('.collapsible-title');
        if (titleEl) titleEl.textContent = title;
        const iconEl = container.querySelector('.collapsible-header-icon');
        if (iconEl) iconEl.setAttribute('data-lucide', icon);
        return existingBody;
    }
    const id = container.id;
    let open = true;
    if (!ALWAYS_OPEN.has(id)) {
        try {
            open = localStorage.getItem(STATE_KEY_PREFIX + id) !== '0';
        } catch {  }
    }

    if (open) container.classList.add('open');
    const existingContent = container.innerHTML;

    container.classList.add('collapsible-panel');
    container.innerHTML = `
        <div class="collapsible-header" data-toggle>
            <i data-lucide="${escapeHtml(icon)}" class="collapsible-header-icon" style="width:16px;height:16px;"></i>
            <h2 class="collapsible-title"><span class="collapsible-btn">${escapeHtml(title)}</span></h2>
            <i data-lucide="chevron-down" class="collapsible-chevron"></i>
        </div>
        <div class="collapsible-body" id="${id}-body" data-body>${existingContent}</div>
    `;
    const header = container.querySelector('[data-toggle]');
    header.addEventListener('click', () => {
        const isOpen = container.classList.toggle('open');
        if (!ALWAYS_OPEN.has(id)) {
            try {
                localStorage.setItem(STATE_KEY_PREFIX + id, isOpen ? '1' : '0');
            } catch {  }
        }
    });
    makeHeaderAccessible(header.querySelector('.collapsible-btn'), container, container.querySelector('[data-body]'));
    decorateOrderable(container);

    if (window.lucide) window.lucide.createIcons({ root: container });

    return container.querySelector('[data-body]');
}
export function makeHeaderAccessible(header, panel, body = null) {
    if (!header || !panel || header.dataset.a11y) return;
    header.dataset.a11y = '1';
    header.setAttribute('role', 'button');
    header.tabIndex = 0;
    if (body?.id) header.setAttribute('aria-controls', body.id);
    const sync = () => header.setAttribute('aria-expanded', String(panel.classList.contains('open')));
    sync();
    new MutationObserver(sync).observe(panel, { attributes: true, attributeFilter: ['class'] });
    header.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (e.target !== header) return;
        e.preventDefault();
        header.click();
    });
}
// Défilement vers un panneau. Le défilement doux vise la position calculée au départ : si la page change de
// hauteur en route (carte, images, panneaux qui se remplissent) ou s'il est interrompu, il s'arrête à côté.
// On surveille donc l'arrivée pendant 6 s et on recale d'un coup, sauf si l'utilisateur reprend la main.
export function allerAuPanneau(el) {
    if (!el) return;
    el.scrollIntoView({ behavior: defilement(), block: 'start' });
    const GESTES = ['touchstart', 'wheel', 'keydown', 'mousedown'];
    let abandon = false, dernier = null, stable = 0, tours = 0, avantRecalage = null;
    const stop = () => { abandon = true; };
    const fin = () => GESTES.forEach(t => window.removeEventListener(t, stop));
    const suivre = () => {
        if (abandon || !el.isConnected || ++tours > 40) return fin();
        const top = Math.round(el.getBoundingClientRect().top);
        stable = top === dernier ? stable + 1 : 0;
        dernier = top;
        // Immobile et mal placé : recalage immédiat, une seule fois par position (en bas de page, rien à gagner).
        if (stable >= 2 && Math.abs(top) > 8 && top !== avantRecalage) {
            avantRecalage = top;
            el.scrollIntoView({ block: 'start' });
            stable = 0;
        }
        setTimeout(suivre, 150);
    };
    setTimeout(() => {
        GESTES.forEach(t => window.addEventListener(t, stop, { passive: true }));
        suivre();
    }, 150);
}
export function isCollapsible(container) {
    return !!container?.querySelector('[data-body]');
}
