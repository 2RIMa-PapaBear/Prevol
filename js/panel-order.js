import { state } from './core.js';

const ORDER_KEY = 'panel-order-v1';
const HOLD_MS = 450;
const MOUSE_START_PX = 6;
const TOUCH_CANCEL_PX = 12;
const AUTOSCROLL_MARGIN = 48;
const AUTOSCROLL_STEP = 10;
const MOVABLE = [
    'takeoff-widget',
    'wb-widget',
    'airfield-widget',
    'frequencies-widget',
    'alternates-container',
    'flight-planner-panel',
    'sup-panel',
    'notam-panel',
    'regional-map-panel',
];
const MOVABLE_SET = new Set(MOVABLE);
const GRIP_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true">' +
    '<circle cx="2.5" cy="2" r="1.5"></circle><circle cx="7.5" cy="2" r="1.5"></circle>' +
    '<circle cx="2.5" cy="8" r="1.5"></circle><circle cx="7.5" cy="8" r="1.5"></circle>' +
    '<circle cx="2.5" cy="14" r="1.5"></circle><circle cx="7.5" cy="14" r="1.5"></circle></svg>';

const _drag = {
    pending: null,
    active: null,
};

const _isFr = () => state.lang === 'fr';

function _announce(msg) {
    const el = document.getElementById('sr-announcements');
    if (el) {
        el.textContent = '';
        setTimeout(() => { el.textContent = msg; }, 30);
    }
}

function _headerOf(panel) {
    return panel.querySelector(':scope > .collapsible-header, :scope > .regional-map-header, :scope > .alternates-header');
}

function _panelTitle(panel) {
    const h = _headerOf(panel);
    return (h?.querySelector('.collapsible-title, #lbl-regional-map, #lbl-alternates')?.textContent || panel.id || '').trim();
}
export function decorateOrderable(panel) {
    if (!panel || !MOVABLE_SET.has(panel.id)) return;
    const header = _headerOf(panel);
    if (!header) return;
    header.title = _isFr()
        ? 'Glisser pour réordonner · clic : replier/déplier'
        : 'Drag to reorder · click: collapse/expand';
    if (header.dataset.orderGrip) return;
    header.dataset.orderGrip = '1';
    header.classList.add('panel-order-header');
    const grip = document.createElement('span');
    grip.className = 'panel-order-grip';
    grip.setAttribute('aria-hidden', 'true');
    grip.innerHTML = GRIP_SVG;
    header.insertBefore(grip, header.firstChild);
}

function _readSavedOrder() {
    try {
        const order = JSON.parse(localStorage.getItem(ORDER_KEY) || 'null');
        return Array.isArray(order) ? order.filter(id => MOVABLE_SET.has(id)) : null;
    } catch {  }
    return null;
}
function _persistOrder(container) {
    const ids = [...container.children]
        .filter(el => MOVABLE_SET.has(el.id))
        .map(el => el.id);
    if (ids.length < 2) return;
    try { localStorage.setItem(ORDER_KEY, JSON.stringify(ids)); } catch {  }
}
function _applySavedOrder(container) {
    const saved = _readSavedOrder();
    if (!saved || saved.length < 2) return;
    const kids = [...container.children];
    const movableEls = [];
    for (let i = 0; i < kids.length; i++) {
        if (MOVABLE_SET.has(kids[i].id)) movableEls.push(kids[i]);
    }
    if (movableEls.length < 2) return;
    const byId = new Map(movableEls.map(el => [el.id, el]));
    const known = saved.filter(id => byId.has(id));
    let k = 0;
    const queue = movableEls.map(el => (known.includes(el.id) ? known[k++] : el.id));
    if (movableEls.every((el, i) => el.id === queue[i])) return;
    const anchors = movableEls.map((el) => {
        for (let sib = el.nextElementSibling; sib; sib = sib.nextElementSibling) {
            if (!MOVABLE_SET.has(sib.id)) return sib;
        }
        return null;
    });
    movableEls.forEach(el => el.remove());
    queue.forEach((id, i) => {
        const el = byId.get(id);
        if (!el) return;
        if (anchors[i]) container.insertBefore(el, anchors[i]);
        else container.appendChild(el);
    });
}

function _startDrag() {
    const p = _drag.pending;
    if (!p) return;
    _drag.pending = null;
    const { panel, header, container } = p;
    const rect = panel.getBoundingClientRect();
    const originalNext = panel.nextElementSibling;

    const placeholder = document.createElement('div');
    placeholder.className = 'panel-order-placeholder';
    placeholder.style.height = Math.round(rect.height) + 'px';
    container.insertBefore(placeholder, panel);

    panel.classList.add('panel-order-dragging');
    panel.style.width = Math.round(rect.width) + 'px';
    panel.style.left = Math.round(rect.left) + 'px';
    panel.style.top = Math.round(rect.top) + 'px';
    document.body.classList.add('panel-order-moving');

    _drag.active = {
        panel, header, container, placeholder,
        pointerId: p.pointerId,
        startClientY: p.y0,
        originalNext,
        lastY: p.y0,
        moved: false,
    };
    try { navigator.vibrate?.(30); } catch {  }
    _announce(_isFr()
        ? `Déplacement de « ${_panelTitle(panel)} » — relâchez pour poser`
        : `Moving “${_panelTitle(panel)}” — release to drop`);
    _startAutoScroll();
}
function _movePlaceholder(d, pointerY) {
    const others = [...d.container.children].filter(el =>
        MOVABLE_SET.has(el.id) && el !== d.panel && el !== d.placeholder
        && el.getBoundingClientRect().height > 0);
    let ref = null;
    for (const el of others) {
        const r = el.getBoundingClientRect();
        if (pointerY < r.top + r.height / 2) { ref = el; break; }
    }
    if (ref) {
        if (d.placeholder.nextElementSibling !== ref) d.container.insertBefore(d.placeholder, ref);
    } else {
        const last = others[others.length - 1];
        if (last && d.placeholder.previousElementSibling !== last) {
            d.container.insertBefore(d.placeholder, last.nextSibling);
        }
    }
}

function _finishDrag(cancelled) {
    const d = _drag.active;
    if (!d) return;
    _drag.active = null;
    _stopAutoScroll();
    const { panel, container, placeholder } = d;
    if (cancelled) {
        container.insertBefore(panel, d.originalNext);
    } else {
        container.insertBefore(panel, placeholder);
        _persistOrder(container);
        _announce(_isFr() ? 'Ordre des cadres enregistré' : 'Panel order saved');
    }
    placeholder.remove();
    panel.classList.remove('panel-order-dragging');
    for (const prop of ['left', 'top', 'width', 'transform']) panel.style.removeProperty(prop);
    document.body.classList.remove('panel-order-moving');
    document.addEventListener('click', _swallowClick, { capture: true, once: true });
    setTimeout(() => document.removeEventListener('click', _swallowClick, { capture: true }), 500);
}

const _swallowClick = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
let _scrollRaf = 0;
function _startAutoScroll() {
    const step = () => {
        const d = _drag.active;
        if (!d) { _scrollRaf = 0; return; }
        if (d.moved) {
            const y = d.lastY;
            if (y < AUTOSCROLL_MARGIN) window.scrollBy(0, -AUTOSCROLL_STEP);
            else if (y > window.innerHeight - AUTOSCROLL_MARGIN) window.scrollBy(0, AUTOSCROLL_STEP);
            _movePlaceholder(d, y);
        }
        _scrollRaf = requestAnimationFrame(step);
    };
    if (!_scrollRaf) _scrollRaf = requestAnimationFrame(step);
}
function _stopAutoScroll() {
    if (_scrollRaf) cancelAnimationFrame(_scrollRaf);
    _scrollRaf = 0;
}

function _onPointerDown(e) {
    if (_drag.pending || _drag.active) return;
    if (e.button !== 0) return;
    const target = e.target;
    if (target.closest?.('button, a, input, select, textarea, label')) return;
    const header = target.closest?.('.collapsible-header, .regional-map-header, .alternates-header');
    if (!header) return;
    const panel = header.closest('aside, section');
    if (!panel || !MOVABLE_SET.has(panel.id)) return;
    const container = panel.parentElement;
    if (!container?.classList.contains('center-column')) return;

    _drag.pending = {
        panel, header, container,
        x0: e.clientX, y0: e.clientY,
        pointerId: e.pointerId,
        pointerType: e.pointerType || 'mouse',
    };
    if (_drag.pending.pointerType !== 'mouse') {
        _drag.pending.holdTimer = setTimeout(() => { if (_drag.pending) _startDrag(); }, HOLD_MS);
    }
}

function _onPointerMove(e) {
    const d = _drag.active;
    if (d) {
        if (e.pointerId !== d.pointerId) return;
        d.lastY = e.clientY;
        d.moved = true;
        d.panel.style.transform = `translate(0px, ${Math.round(e.clientY - d.startClientY)}px)`;
        _movePlaceholder(d, e.clientY);
        return;
    }
    const p = _drag.pending;
    if (!p || e.pointerId !== p.pointerId) return;
    const dist = Math.hypot(e.clientX - p.x0, e.clientY - p.y0);
    if (p.pointerType === 'mouse') {
        if (dist >= MOUSE_START_PX) _startDrag();
    } else if (p.holdTimer && dist > TOUCH_CANCEL_PX) {
        clearTimeout(p.holdTimer);
        p.holdTimer = null;
    }
}

function _onPointerEnd(e) {
    const p = _drag.pending;
    if (p) {
        if (e.pointerId !== p.pointerId) return;
        if (p.holdTimer) clearTimeout(p.holdTimer);
        _drag.pending = null;
        return;
    }
    const d = _drag.active;
    if (!d || e.pointerId !== d.pointerId) return;
    _finishDrag(e.type === 'pointercancel');
}
export function initPanelOrder() {
    if (typeof document === 'undefined') return;
    const container = document.querySelector('.center-column');
    if (!container) return;

    const scan = () => {
        if (_drag.active) return;
        for (const id of MOVABLE) {
            const p = document.getElementById(id);
            if (p && p.parentElement === container) decorateOrderable(p);
        }
        _applySavedOrder(container);
    };
    scan();
    // Le sous-arbre reste suivi (un panneau redessiné perd sa poignée), mais les mutations de la carte Leaflet
    // (tuiles, marqueurs) sont ignorées et un seul tri est fait par image (audit du 06/12/2026).
    let _scanPrevu = false;
    new MutationObserver((muts) => {
        if (_scanPrevu || !muts.some(m => !m.target.closest?.('.leaflet-container'))) return;
        _scanPrevu = true;
        requestAnimationFrame(() => { _scanPrevu = false; scan(); });
    }).observe(container, { childList: true, subtree: true });

    document.addEventListener('pointerdown', _onPointerDown);
    document.addEventListener('pointermove', _onPointerMove);
    document.addEventListener('pointerup', _onPointerEnd);
    document.addEventListener('pointercancel', _onPointerEnd);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && _drag.active) _finishDrag(true);
    });
    document.addEventListener('touchmove', (e) => {
        if (_drag.active) e.preventDefault();
    }, { passive: false });
    document.addEventListener('contextmenu', (e) => {
        if (_drag.active || _drag.pending?.holdTimer) e.preventDefault();
    });
}
