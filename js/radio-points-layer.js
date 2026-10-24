import { state, escapeHtml } from './core.js';
import { AIRSPACE_GROUPS } from './airspaces.js';
import {
    loadRadioPoints, loadObstacles, filterBbox, visibleKinds,
    LABEL_MIN_ZOOM, LAYER_MAX_POINTS, formatFreq, OBSTACLE_CATS,
} from './radio-points.js';
import {
    RADIONAV_BLUE, RADIONAV_KINDS, RADIONAV_KIND_LABEL,
    radionavMarkerHtml, radionavMapSize, radionavSymbolSvg,
} from './oaci-radionav.js';
const COLORS = {
    vor: RADIONAV_BLUE, 'vor-dme': RADIONAV_BLUE, ndb: RADIONAV_BLUE, dme: RADIONAV_BLUE, tacan: RADIONAV_BLUE, 'vor-tacan': RADIONAV_BLUE,
    vrp: '#2563EB', obstacle: '#F87171',
};
const _esc = escapeHtml;
function _radionavIcon(kind, it, withLabels) {
    const [w, h] = radionavMapSize(kind);
    return L.divIcon({
        className: 'rn-marker rn-' + kind,
        html: radionavMarkerHtml(kind, it, { withLabel: withLabels, esc: _esc }),
        iconSize: [w, h],
        iconAnchor: [Math.round(w / 2), Math.round(h / 2)],
    });
}
function _icon(kind) {
    const c = COLORS[kind];
    const svg = `<path d="M9 1.5 L16 14 L2 14 Z" fill="none" stroke="${c}" stroke-width="1.8" stroke-linejoin="round"/>`
        + `<path d="M9 5.2 L13.3 12.4 L4.7 12.4 Z" fill="${c}" opacity="0.5"/>`;
    return L.divIcon({
        className: 'rp-marker rp-' + kind,
        html: `<svg width="18" height="18" viewBox="0 0 18 18" style="display:block;overflow:visible">${svg}</svg>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
    });
}
const OBST_COLORS = COLORS.obstacle;
function _obstacleIcon(cat) {
    const c = OBST_COLORS;
    const svg = cat === 0
        ? `<path d="M9 7.5 L9 16.5" stroke="${c}" stroke-width="1.6"/>`
            + `<path d="M9 7 L9 1.5 M9 7 L4 10 M9 7 L14 10" stroke="${c}" stroke-width="1.7" stroke-linecap="round"/>`
            + `<circle cx="9" cy="7" r="1.3" fill="${c}"/>`
        : cat === 1
            ? `<path d="M5 16 L9 2.5 L13 16" fill="none" stroke="${c}" stroke-width="1.5" stroke-linejoin="round"/>`
                + `<path d="M6.6 11.5 L11.4 11.5 M5.8 14 L12.2 14" stroke="${c}" stroke-width="1.1"/>`
                + `<circle cx="9" cy="2.5" r="1.1" fill="${c}"/>`
            : cat === 2
                ? `<path d="M7.3 16.5 L7.3 6 L10.7 6 L10.7 16.5 Z" fill="none" stroke="${c}" stroke-width="1.5" stroke-linejoin="round"/>`
                    + `<path d="M6.4 6 L11.6 6" stroke="${c}" stroke-width="1.9" stroke-linecap="round"/>`
                : cat === 3
                    ? `<path d="M4.8 4.2 L13.2 4.2 L13.2 9 L4.8 9 Z" fill="${c}" opacity="0.85"/>`
                        + `<path d="M5.8 9 L5.8 15.5 M12.2 9 L12.2 15.5 M9 9 L9 15.5" stroke="${c}" stroke-width="1.2"/>`
                    : cat === 4
                        ? `<rect x="5.5" y="5.5" width="7" height="7" fill="${c}" opacity="0.85"/>`
                        : `<circle cx="9" cy="9" r="2.6" fill="${c}"/>`;
    return L.divIcon({
        className: 'rp-marker rp-obstacle',
        html: `<svg width="18" height="18" viewBox="0 0 18 18" style="display:block;overflow:visible">${svg}</svg>`,
        iconSize: [18, 18],
        iconAnchor: cat === 0 || cat === 1 ? [9, 16] : [9, 9],
    });
}

export function createRadioPointsController(map, deps = {}) {
    let data = null, loadPromise = null;
    let obstData = null, obstPromise = null;
    let layerGroup = null;
    const enabled = { vor: false, 'vor-dme': false, ndb: false, dme: false, tacan: false, 'vor-tacan': false, vrp: false, obstacle: false };
    let refreshTimer = null;
    let menuEl = null;

    const isFr = () => state.lang === 'fr';
    const anyEnabled = () => Object.values(enabled).some(Boolean);

    function ensureLayer() {
        layerGroup ??= L.layerGroup().addTo(map);
        return layerGroup;
    }

    function ensureData() {
        if (data) return Promise.resolve(data);
        loadPromise ??= loadRadioPoints().then((d) => { data = d; return d; }).catch(() => null);
        return loadPromise;
    }

    function ensureObstacles() {
        if (obstData) return Promise.resolve(obstData);
        obstPromise ??= loadObstacles().then((d) => { obstData = d; return d; }).catch(() => null);
        return obstPromise;
    }

    function popupHtml(kind, it) {
        const fr = isFr();
        const parts = [];
        if (kind === 'vrp') {
            parts.push(`<div class="fw-title"><strong>${_esc(it.name)}</strong></div>`);
            if (it.desc) parts.push(`<div style="font-size:11px;margin-top:2px;">${_esc(it.desc)}</div>`);
            parts.push(`<div style="font-size:11px;color:var(--text-muted,#94A3B8);">${fr ? 'Point de repère VFR' : 'VFR reporting point'}${it.cc ? ' · ' + _esc(it.cc) : ''}${it.sia ? ' · SIA' : ''}</div>`);
        } else {
            parts.push(`<div class="fw-title"><strong style="color:${COLORS[kind]};">${_esc(it.ident)}</strong></div>`);
            if (it.officialName) parts.push(`<div style="font-size:11px;color:var(--text-muted,#94A3B8);">${_esc(it.officialName)}</div>`);
            else parts.push(`<div style="font-size:11px;color:var(--text-muted,#94A3B8);">${RADIONAV_KIND_LABEL[kind] || 'VOR'}</div>`);
            if (it.freq != null) parts.push(`<div style="font-family:'DM Mono',monospace;font-size:12px;">${_esc(formatFreq(it.freq, kind === 'ndb' ? 1 : 2))}${it.rangeNm ? ` <span style="color:var(--text-muted,#94A3B8);font-size:10px;">· ${fr ? 'portée' : 'range'} ${it.rangeNm} NM</span>` : ''}</div>`);
        }
        const wpName = kind === 'vrp' ? it.name : `${it.ident} (${RADIONAV_KIND_LABEL[kind]})`;
        const freqStr = it.freq != null ? formatFreq(it.freq, kind === 'ndb' ? 1 : 2) : '';
        parts.push(`<div class="mp-btns"><button class="rp-wp-btn" data-lat="${it.lat}" data-lon="${it.lon}" data-name="${_esc(wpName)}" data-freq="${_esc(freqStr)}" data-kind="${kind === 'vrp' ? 'VRP' : RADIONAV_KIND_LABEL[kind]}" title="${fr ? 'Ajouter comme waypoint du plan de navigation' : 'Add as waypoint to the flight plan'}">+ Waypoint</button></div>`);
        return `<div class="fw-inner">${parts.join('')}</div>`;
    }
    function obstaclePopupHtml(it) {
        const fr = isFr();
        const FT_TO_M = 0.3048;
        const FAMILLES = ['Éolienne', 'Antenne / pylône', 'Cheminée', 'Château d\'eau / silo', 'Bâtiment / tour', 'Obstacle'];
        const parts = [`<div class="fw-title"><strong style="color:${OBST_COLORS};">${_esc(it.name || it.type || 'Obstacle')}</strong></div>`];
        parts.push(`<div style="font-size:11px;color:var(--text-muted,#94A3B8);">${_esc(it.type || FAMILLES[it.cat])}</div>`);
        if (it.hFt != null) {
            const m = Math.round(it.hFt * FT_TO_M);
            parts.push(`<div style="font-size:11px;">${fr ? 'Hauteur' : 'Height'} : <b>${it.hFt} ft (${m} m)</b></div>`);
        }
        if (it.elevFt != null) {
            const solFt = it.hFt != null ? it.elevFt - it.hFt : null;
            const ligne = solFt != null
                ? `${fr ? 'Sol' : 'Ground'} : ${solFt} ft · ${fr ? 'Sommet' : 'Top'} : <b>${it.elevFt} ft</b> AMSL`
                : `${fr ? 'Sommet' : 'Top'} : <b>${it.elevFt} ft</b> AMSL`;
            parts.push(`<div style="font-size:11px;color:var(--text-muted,#94A3B8);">${ligne}</div>`);
        }
        parts.push(`<div style="font-size:11px;">${fr ? 'Balisage lumineux' : 'Lighting'} : `
            + (it.lgt
                ? `<b style="color:${OBST_COLORS};">✶ ${fr ? 'oui' : 'yes'}</b>`
                : (fr ? 'non' : 'no'))
            + `</div>`);
        return `<div class="fw-inner">${parts.join('')}</div>`;
    }

    function refresh() {
        if (!layerGroup) return;
        layerGroup.clearLayers();
        if (!anyEnabled()) return;
        const zoom = map.getZoom();
        const kinds = visibleKinds(zoom);
        const b = map.getBounds().pad(0.2);
        if (data) for (const kind of [...RADIONAV_KINDS, 'vrp']) {
            if (!enabled[kind] || !kinds[kind]) continue;
            let pts = filterBbox(data[kind] || [], b.getWest(), b.getSouth(), b.getEast(), b.getNorth());
            if (pts.length > LAYER_MAX_POINTS[kind]) pts = pts.slice(0, LAYER_MAX_POINTS[kind]);
            const withLabels = zoom >= LABEL_MIN_ZOOM[kind];
            const oaci = RADIONAV_KINDS.includes(kind);
            for (const it of pts) {
                const m = L.marker([it.lat, it.lon], {
                    icon: oaci ? _radionavIcon(kind, it, withLabels) : _icon(kind),
                    keyboard: false,
                    zIndexOffset: kind === 'vrp' ? -200 : 0,
                });
                if (!oaci && withLabels) {
                    const l2 = isFr() ? 'point VFR' : 'VFR point';
                    const nom = it.desc ? _esc(it.desc.replace(/^VRP-/i, '').slice(0, 24)) : '';
                    const labelHtml = `<strong>${_esc(it.name)}</strong>`
                        + (nom ? ' — ' + nom : '')
                        + `<br><span style="color:${COLORS[kind]};font-weight:700;">${l2}</span>`;
                    m.bindTooltip(labelHtml, { permanent: true, direction: 'right', className: 'rp-label rp-label-' + kind });
                } else if (!withLabels) {
                    m.bindTooltip(_esc(kind === 'vrp' ? it.name : it.ident), { direction: 'top' });
                }
                m.bindPopup(() => popupHtml(kind, it), { maxWidth: 250 });
                m.on('contextmenu', (e) => {
                    L.DomEvent.stopPropagation(e);
                    map.closePopup();
                    const wpName = kind === 'vrp' ? it.name : `${it.ident} (${RADIONAV_KIND_LABEL[kind]})`;
                    const freqStr = it.freq != null ? formatFreq(it.freq, kind === 'ndb' ? 1 : 2) : '';
                    deps.createWaypoint?.(it.lat, it.lon, wpName, freqStr, kind === 'vrp' ? 'VRP' : RADIONAV_KIND_LABEL[kind]);
                });
                m.addTo(layerGroup);
            }
        }
        if (enabled.obstacle && kinds.obstacle && obstData?.obstacles) {
            let pts = filterBbox(obstData.obstacles, b.getWest(), b.getSouth(), b.getEast(), b.getNorth());
            if (pts.length > LAYER_MAX_POINTS.obstacle) pts = pts.slice(0, LAYER_MAX_POINTS.obstacle);
            const withLabels = zoom >= LABEL_MIN_ZOOM.obstacle;
            for (const it of pts) {
                const m = L.marker([it.lat, it.lon], {
                    icon: _obstacleIcon(it.cat),
                    keyboard: false,
                    zIndexOffset: -250,
                });
                if (withLabels && it.hFt != null) {
                    m.bindTooltip(`${Math.round(it.hFt * 0.3048)} m`, { permanent: true, direction: 'right', className: 'rp-label rp-label-obstacle' });
                }
                m.bindPopup(() => obstaclePopupHtml(it), { maxWidth: 250 });
                m.addTo(layerGroup);
            }
        }
    }

    function scheduleRefresh() {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
            Promise.all([
                ensureData().catch(() => null),
                enabled.obstacle ? ensureObstacles().catch(() => null) : null,
            ]).then(() => refresh());
        }, 200);
    }

    function setKind(kind, on) {
        enabled[kind] = !!on;
        if (on) {
            ensureLayer();
            (kind === 'obstacle' ? ensureObstacles() : ensureData()).then(() => refresh());
        }
        else if (layerGroup) refresh();
    }
    map.on('popupopen', (e) => {
        const btn = e.popup?.getElement()?.querySelector?.('.rp-wp-btn');
        if (!btn) return;
        btn.addEventListener('click', () => {
            map.closePopup();
            deps.createWaypoint?.(+btn.dataset.lat, +btn.dataset.lon, btn.dataset.name, btn.dataset.freq, btn.dataset.kind);
        });
    });
    function mountControls(bar) {
        const oldBtn = bar.querySelector('.precip-toggle-airspaces');
        if (!oldBtn || bar.querySelector('.rp-menu')) return;
        const btn = oldBtn.cloneNode(true);
        btn.setAttribute('aria-haspopup', 'true');
        btn.setAttribute('aria-expanded', 'false');
        oldBtn.replaceWith(btn);
        const group = btn.closest('.precip-control-group') || btn.parentElement;
        group.style.position = 'relative';

        menuEl = document.createElement('div');
        menuEl.className = 'rp-menu';
        menuEl.style.cssText = 'display:none;position:absolute;top:calc(100% + 6px);left:0;min-width:170px;'
            + 'background:var(--input-bg,#0F172A);border:1px solid var(--border-color,#334155);border-radius:10px;'
            + 'padding:6px;z-index:1200;box-shadow:0 8px 24px rgba(0,0,0,.45);font-size:12px;color:var(--text-color,#E2E8F0);';
        menuEl.innerHTML = _menuHtml();
        group.appendChild(menuEl);

        const close = () => { menuEl.style.display = 'none'; btn.setAttribute('aria-expanded', 'false'); };
        const open = () => { _syncFromState(); menuEl.style.display = 'block'; btn.setAttribute('aria-expanded', 'true'); };
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            menuEl.style.display === 'block' ? close() : open();
        });
        document.addEventListener('click', (e) => {
            if (menuEl.style.display !== 'block') return;
            if (!menuEl.contains(e.target) && !btn.contains(e.target)) close();
        });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

        menuEl.addEventListener('change', (e) => {
            const kind = e.target?.dataset?.rpKind;
            if (kind) setKind(kind, e.target.checked);
            else {
                const group = e.target?.dataset?.rpAirgroup;
                if (group && deps.airspace) {
                    deps.airspace.setGroup(group, e.target.checked);
                    if (e.target.checked && !deps.airspace.visible) deps.airspace.toggle(true);
                    else if (!e.target.checked && deps.airspace.visible) {
                        const left = Object.values(deps.airspace.getGroups());
                        if (left.length > 0 && left.every(v => !v)) deps.airspace.toggle(false);
                    }
                }
            }
        });
    }

    function _menuHtml() {
        const fr = isFr();
        const row = (attrs, label, color, slot = null) => `
            <label style="display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;cursor:pointer;white-space:nowrap;">
                <input type="checkbox" ${attrs} style="accent-color:${color};width:14px;height:14px;cursor:pointer;">
                ${slot || ''}
                <span>${label}</span>
            </label>`;
        const chip = (color) => `<span class="rp-menu-ic"><span style="width:18px;height:18px;border-radius:3px;background:${color};opacity:.9;border:1px solid rgba(255,255,255,.55);"></span></span>`;
        const icon = (kind) => {
            const svg = kind === 'vrp'
                ? `<svg viewBox="0 0 18 18" style="display:block;width:100%;height:100%">`
                    + `<path d="M9 1.5 L16 14 L2 14 Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`
                    + `<path d="M9 5.2 L13.3 12.4 L4.7 12.4 Z" fill="currentColor" opacity="0.5"/></svg>`
                : kind === 'obstacle'
                    ? `<svg viewBox="0 0 18 18" style="display:block;width:100%;height:100%">`
                        + `<path d="M9 7.5 L9 16.5" stroke="currentColor" stroke-width="1.6"/>`
                        + `<path d="M9 7 L9 1.5 M9 7 L4 10 M9 7 L14 10" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`
                        + `<circle cx="9" cy="7" r="1.3" fill="currentColor"/></svg>`
                    : (radionavSymbolSvg(kind) || '').replaceAll(RADIONAV_BLUE, 'currentColor');
            return `<span class="rp-menu-ic" style="--rp-ic:${COLORS[kind]};">${svg}</span>`;
        };
        let html = '';
        for (const [g, def] of Object.entries(AIRSPACE_GROUPS)) {
            if (g === 'autres') continue;
            html += row(`data-rp-airgroup="${g}"`, fr ? def.label : def.en, def.color, chip(def.color));
        }
        return html
            + row('data-rp-kind="vor"', 'VOR', COLORS.vor, icon('vor'))
            + row('data-rp-kind="vor-dme"', 'VOR-DME', COLORS['vor-dme'], icon('vor-dme'))
            + row('data-rp-kind="ndb"', 'NDB', COLORS.ndb, icon('ndb'))
            + row('data-rp-kind="dme"', fr ? 'DME ENR' : 'ENR DME', COLORS.dme, icon('dme'))
            + row('data-rp-kind="tacan"', 'TACAN', COLORS.tacan, icon('tacan'))
            + row('data-rp-kind="vor-tacan"', 'VOR-TACAN', COLORS['vor-tacan'], icon('vor-tacan'))
            + row('data-rp-kind="vrp"', fr ? 'Points VFR' : 'VFR points', COLORS.vrp, icon('vrp'))
            + row('data-rp-kind="obstacle"', fr ? 'Obstacles' : 'Obstacles', COLORS.obstacle, icon('obstacle'))
            + `<div style="padding:4px 8px 2px;font-size:9px;color:var(--text-muted,#94A3B8);border-top:1px solid var(--border-color,#334155);margin-top:4px;">${fr ? 'Points radio : SIA (France) + openAIP (monde) · maj' : 'Radio points: SIA (France) + openAIP (world) · upd'} <span class="rp-date">—</span></div>`;
    }

    function _syncFromState() {
        const cb = menuEl?.querySelector('[data-rp-airspaces]');
        if (cb && deps.airspace) cb.checked = !!deps.airspace.visible;
        if (deps.airspace?.getGroups) {
            const groups = deps.airspace.getGroups();
            for (const g of Object.keys(groups)) {
                const el = menuEl?.querySelector(`[data-rp-airgroup="${g}"]`);
                if (el) el.checked = groups[g];
            }
        }
        for (const k of ['vor', 'vor-dme', 'ndb', 'dme', 'tacan', 'vor-tacan', 'vrp', 'obstacle']) {
            const el = menuEl?.querySelector(`[data-rp-kind="${k}"]`);
            if (el) el.checked = enabled[k];
        }
        const d = menuEl?.querySelector('.rp-date');
        if (d) d.textContent = data?.generatedAt ? data.generatedAt.slice(0, 10) : '…';
    }

    map.on('moveend', scheduleRefresh);
    map.on('zoomend', scheduleRefresh);

    return {
        mountControls,
        setKind,
        refresh,
        get enabled() { return { ...enabled }; },
        destroy() {
            clearTimeout(refreshTimer);
            map.off('moveend', scheduleRefresh);
            map.off('zoomend', scheduleRefresh);
            if (layerGroup) { map.removeLayer(layerGroup); layerGroup = null; }
            menuEl?.remove();
            menuEl = null;
        },
    };
}
