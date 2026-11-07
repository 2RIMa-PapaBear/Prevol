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
            <i data-lucide="${icon}" class="collapsible-header-icon" style="width:16px;height:16px;"></i>
            <h2 class="collapsible-title"><span class="collapsible-btn">${title}</span></h2>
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
export function isCollapsible(container) {
    return !!container?.querySelector('[data-body]');
}
