import { state } from './core.js';
import { getWindAtAltitude, fetchWindsAloftMulti } from './winds-aloft.js';
import { escapeHtml } from './core.js';

const GRID_CELLS = 9;
const GRID_MIN_CELLS = 6;
const MAX_POINTS = 96;
const _color = (kt) => kt < 10 ? '#94A3B8' : kt < 20 ? '#4ADE80' : kt < 30 ? '#F59E0B' : '#EF4444';
let _manualAltFt = 2000;
// En mode nav, les flèches suivent l'altitude de croisière du plan. Un choix dans la liste n'est qu'un réglage
// d'affichage : il ne réécrit plus l'altitude de croisière (audit du 06/12/2026) et vaut tant que la croisière
// du plan ne change pas.
let _choixNav = null;

function _croisierePlan() {
    if (typeof document === 'undefined' || !document.body?.classList.contains('mode-nav')) return null;
    const v = parseInt(document.getElementById('fp-cruise-alt')?.value, 10);
    return Number.isFinite(v) && v > 0 ? v : null;
}
export function windLayerAltFt() {
    const croisiere = _croisierePlan();
    if (croisiere == null) return _manualAltFt;
    if (_choixNav && _choixNav.croisiere === croisiere) return _choixNav.altFt;
    return croisiere;
}
export function setWindLayerAltFt(altFt, { rerender = null } = {}) {
    _manualAltFt = Number.isFinite(+altFt) && +altFt > 0 ? +altFt : 2000;
    const croisiere = _croisierePlan();
    _choixNav = croisiere != null ? { altFt: _manualAltFt, croisiere } : null;
    rerender?.();
}
export function buildWindGrid(minLat, minLon, maxLat, maxLon, cells = GRID_CELLS, maxPoints = MAX_POINTS) {
    const spanLat = Math.max(0.05, maxLat - minLat);
    const spanLon = Math.max(0.05, maxLon - minLon);
    const stepDeg = Math.max(spanLat, spanLon) / Math.max(2, cells);
    const nLat = Math.max(GRID_MIN_CELLS, Math.min(cells + 1, Math.round(spanLat / stepDeg) + 1));
    const nLon = Math.max(GRID_MIN_CELLS, Math.min(Math.floor(maxPoints / nLat), Math.round(spanLon / stepDeg) + 1));
    const pts = [];
    for (let i = 0; i < nLat; i++) {
        const lat = +(minLat + (spanLat * i) / (nLat - 1)).toFixed(3);
        for (let j = 0; j < nLon; j++) {
            pts.push({ lat, lon: +(minLon + (spanLon * j) / (nLon - 1)).toFixed(3) });
            if (pts.length >= maxPoints) return pts;
        }
    }
    return pts;
}
export async function fetchWindGrid(pts, altFt) {
    if (!Array.isArray(pts) || !pts.length) return null;
    try {
        const arr = await fetchWindsAloftMulti(pts);
        if (!arr) return null;
        const out = [];
        arr.forEach((winds, i) => {
            const p = pts[i];
            if (!p || !winds) return;
            const w = getWindAtAltitude(winds, altFt);
            if (w) out.push({ lat: p.lat, lon: p.lon, speedKt: w.speedKt, dir: w.dir });
        });
        return out.length ? out : null;
    } catch (e) {
        console.warn('wind grid fetch failed:', e.message);
        return null;
    }
}
// Message bref (6 s) à côté d'un bouton de couche dont les données n'ont pas pu être chargées (audit du 06/12/2026).
export function signalerIndispo(group, texte) {
    if (!group || typeof document === 'undefined') return;
    group.querySelector('.couche-indispo')?.remove();
    const s = document.createElement('span');
    s.className = 'couche-indispo';
    s.setAttribute('role', 'status');
    s.textContent = texte;
    s.style.cssText = 'font-size:var(--fs-legende);color:var(--fg-warn, var(--c-warn));margin-left:var(--sp-1);white-space:nowrap;';
    group.appendChild(s);
    setTimeout(() => s.remove(), 6000);
}
export function mountWindLayer(map, bar, reglages = bar) {
    if (!map || !bar || bar.querySelector('.wind-layer-btn')) return;
    const isFr = state.lang === 'fr';
    const ALTS = [500, 1000, 1500, 2000, 2500, 3000, 3500, 4500, 5500, 6500, 7500, 8500, 9500];

    const group = document.createElement('div');
    group.className = 'precip-control-group';
    group.innerHTML = `
        <button class="precip-toggle wind-layer-btn" aria-pressed="false" title="${isFr ? 'Vent — flèches à l\u2019altitude choisie sous les boutons' : 'Wind — arrows at the altitude chosen below the buttons'}">
            <i data-lucide="wind" style="width:14px;height:14px;"></i>
            <span class="wind-layer-label">${isFr ? 'Vent' : 'Wind'}</span>
        </button>`;
    const options = document.createElement('div');
    options.className = 'map-options-groupe';
    options.setAttribute('role', 'group');
    options.setAttribute('aria-label', isFr ? 'Vent' : 'Wind');
    options.hidden = true;
    options.innerHTML = `
        <span class="map-options-titre">${isFr ? 'Vent' : 'Wind'}</span>
        <select class="wind-alt-select" title="${isFr ? 'Altitude (ft)' : 'Altitude (ft)'}" aria-label="${isFr ? 'Altitude des flèches' : 'Arrow altitude'}">
            ${ALTS.map(a => `<option value="${a}">${a}</option>`).join('')}
        </select>
        <span>ft</span>`;
    bar.appendChild(group);
    reglages.appendChild(options);
    if (window.lucide) window.lucide.createIcons({ root: group });

    const btn = group.querySelector('.wind-layer-btn');
    const altSelect = options.querySelector('.wind-alt-select');
    let layerGroup = null;
    let epoch = 0;

    async function refresh() {
        const myEpoch = ++epoch;
        const altFt = windLayerAltFt();
        if (altSelect && String(altSelect.value) !== String(altFt)) {
            const opts = [...altSelect.options].map(o => +o.value);
            const nearest = opts.reduce((a, b) => Math.abs(b - altFt) < Math.abs(a - altFt) ? b : a, opts[0] ?? 2000);
            altSelect.value = String(opts.includes(+altFt) ? altFt : nearest);
        }
        if (btn.getAttribute('aria-pressed') !== 'true') return;

        layerGroup?.remove();
        layerGroup = L.layerGroup().addTo(map);

        const b = map.getBounds();
        const pts = buildWindGrid(b.getSouth(), b.getWest(), b.getNorth(), b.getEast());
        if (!pts.length) return;
        const results = await fetchWindGrid(pts, altFt);
        if (myEpoch !== epoch) return;
        if (!results) {
            signalerIndispo(reglages, isFr ? 'Vent indisponible' : 'Wind unavailable');
            return;
        }

        for (const r of results) {
            const toward = (r.dir + 180) % 360;
            const col = _color(r.speedKt);
            const icon = L.divIcon({
                className: 'wind-arrow-wrap',
                html: `<div class="wind-arrow" style="transform: rotate(${toward}deg); border-bottom-color:${col};">
                       </div><span class="wind-arrow-kt" style="color:${col};">${r.speedKt}</span>`,
                iconSize: [32, 32],
                iconAnchor: [16, 16],
            });
            L.marker([r.lat, r.lon], { icon, interactive: false, keyboard: false }).addTo(layerGroup);
        }
    }
    altSelect?.addEventListener('change', () => {
        setWindLayerAltFt(parseInt(altSelect.value, 10), { rerender: refresh });
    });
    if (typeof document !== 'undefined') {
        document.addEventListener('windlayer:plan-alt', refresh);
    }
    let _moveTimer = null;
    const onMoveEnd = () => {
        if (btn.getAttribute('aria-pressed') !== 'true') return;
        clearTimeout(_moveTimer);
        _moveTimer = setTimeout(refresh, 350);
    };
    map.on('moveend', onMoveEnd);
    map.on('zoomend', onMoveEnd);

    btn.addEventListener('click', () => {
        const on = btn.getAttribute('aria-pressed') !== 'true';
        btn.setAttribute('aria-pressed', String(on));
        btn.classList.toggle('active', on);
        options.hidden = !on;
        if (on) {
            refresh();
        } else {
            epoch++;
            layerGroup?.remove();
            layerGroup = null;
        }
    });
}
