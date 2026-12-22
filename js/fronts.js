import { state, escapeHtml } from './core.js';
import { poserTraduit, surLangue } from './textes-langue.js';
import { temsiLabels, nearestEcheance, temsiTargetMs, listeEncoreValable, LIEN_AEROWEB } from './temsi.js';
import { cachePrevolGet as _idbGet, cachePrevolPut as _idbPut } from './idb.js';

const RELAY_FRONTS = 'https://meteo-relais.papabear56.workers.dev/fronts';
// Une carte amendée garde la même échéance : l'image est redemandée après 1 h, et la copie gardée ne sert
// plus que si le relais ne répond pas (audit du 06/12/2026).
export const IMG_TTL_MS = 3600 * 1000;
const LIST_TTL_MS = 10 * 60 * 1000;
export const LISTE_PERIMEE_MS = 24 * 3600 * 1000;
export function noteFronts(source, isFr) {
    if (source === 'DWD') return isFr
        ? 'AEROWEB injoignable : analyse des fronts du Deutscher Wetterdienst (DWD, CC BY 4.0) en secours, sans prévision. Heures UTC et locale.'
        : 'AEROWEB unreachable: backup front analysis from Deutscher Wetterdienst (DWD, CC BY 4.0), no forecast. UTC and local times.';
    return isFr
        ? 'Cartes « fronts et isobares » Météo-France (AEROWEB) — analyse puis prévisions toutes les 6 h ; chaque vignette porte son heure de validité UTC et locale.'
        : 'Météo-France fronts & isobars charts (AEROWEB) — analysis then 6-hourly forecasts; each thumbnail carries its UTC and local validity time.';
}

export async function fetchFrontsList() {
    const key = 'fronts:list';
    const hit = await _idbGet(key);
    if (hit?.data?.layers?.length && Date.now() - hit.ts < LIST_TTL_MS) return hit.data;
    try {
        const r = await fetch(RELAY_FRONTS, { signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const data = await r.json();
        if (!Array.isArray(data?.layers) || !data.layers.length) throw new Error('réponse sans couches');
        await _idbPut(key, { ts: Date.now(), data });
        return data;
    } catch (e) {
        console.warn('fronts liste indisponible :', e.message);
        return listeEncoreValable(hit?.data, LISTE_PERIMEE_MS);
    }
}
export async function fetchFrontsImageBlob(type, utc) {
    const key = `fronts:img:${type}:${utc}`;
    const hit = await _idbGet(key);
    if (hit?.blob instanceof Blob && Date.now() - hit.ts < IMG_TTL_MS) {
        return hit.blob;
    }
    try {
        const r = await fetch(`${RELAY_FRONTS}?img=${encodeURIComponent(type)}&date=${utc}`,
            { signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const blob = await r.blob();
        if (!blob.size || !/^image\//.test(blob.type)) throw new Error('réponse non image');
        await _idbPut(key, { ts: Date.now(), blob });
        return blob;
    } catch (e) {
        console.warn('fronts image indisponible :', e.message);
        return hit?.blob instanceof Blob ? hit.blob : null;
    }
}
export async function fetchFrontsImage(type, utc) {
    const blob = await fetchFrontsImageBlob(type, utc);
    return blob ? URL.createObjectURL(blob) : null;
}
export async function openFrontsPanel() {
    if (typeof document === 'undefined') return;
    const isFr = state.lang === 'fr';
    let panel = document.getElementById('fronts-panel');
    if (panel?.dataset.langue === state.lang) { panel.hidden = false; return; }
    panel?.remove();

    panel = document.createElement('div');
    panel.id = 'fronts-panel';
    panel.dataset.langue = state.lang;
    panel.className = 'fronts-panel card';
    panel.innerHTML = `
        <div class="fronts-head">
            <h3>${isFr ? 'Fronts — situation générale' : 'Fronts — general situation'}</h3>
            <button class="fronts-close" title="${isFr ? 'Fermer' : 'Close'}" aria-label="${isFr ? 'Fermer' : 'Close'}"><i data-lucide="x" style="width:16px;height:16px;"></i></button>
        </div>
        <div class="fronts-note">${noteFronts(null, isFr)}</div>
        <div class="fronts-body"><div class="fronts-wait">${isFr ? 'Chargement des échéances…' : 'Loading times…'}</div></div>`;
    const host = document.getElementById('regional-map-body') || document.body;
    host.appendChild(panel);
    if (window.lucide) window.lucide.createIcons({ root: panel });
    panel.querySelector('.fronts-close').addEventListener('click', () => { panel.hidden = true; });

    const body = panel.querySelector('.fronts-body');
    const list = await fetchFrontsList();
    if (!list) {
        body.innerHTML = `<div class="fronts-wait">${isFr
            ? 'Cartes des fronts indisponibles : AEROWEB injoignable. Consultez-les avec votre compte sur'
            : 'Fronts charts unavailable: AEROWEB unreachable. View them with your own account on'}
            <a href="${LIEN_AEROWEB}" target="_blank" rel="noopener">aviation.meteo.fr</a>.</div>`;
        return;
    }
    panel.querySelector('.fronts-note').textContent = noteFronts(list.source, isFr);
    const targetMs = temsiTargetMs();
    body.innerHTML = list.layers.map((l) => ({ ...l, label: escapeHtml(l.label), type: escapeHtml(l.type) })).map((l) => `
        <div class="fronts-layer" data-type="${l.type}">
            <div class="fronts-layer-title">${l.label}</div>
            <div class="fronts-grid" data-type="${l.type}">
                ${l.echeances.map((e) => {
                    const lab = temsiLabels(e.utc);
                    const near = list.source !== 'DWD' && nearestEcheance(l.echeances, targetMs)?.utc === e.utc;
                    return `<button class="fronts-thumb${near ? ' near' : ''}" data-type="${l.type}" data-utc="${e.utc}"
                        title="${l.label} — ${lab.utc}${near ? (isFr ? ' (≈ heure d arrivée prévue)' : ' (≈ ETA)') : ''}">
                        <div class="fronts-when"><b>${lab.utc}</b><span>${lab.loc}</span>${near ? `<em>${isFr ? '≈ arrivée' : '≈ ETA'}</em>` : ''}</div>
                        <img alt="${l.label} ${lab.utc}" loading="lazy">
                        <div class="fronts-load">${isFr ? 'chargement…' : 'loading…'}</div>
                    </button>`;
                }).join('')}
            </div>
        </div>`).join('');
    const thumbs = [...body.querySelectorAll('.fronts-thumb')];
    const ordered = [...thumbs.filter(t => t.classList.contains('near')), ...thumbs.filter(t => !t.classList.contains('near'))];
    (async () => {
        for (const t of ordered) {
            if (!t.isConnected) return;
            const url = await fetchFrontsImage(t.dataset.type, t.dataset.utc);
            const img = t.querySelector('img');
            const load = t.querySelector('.fronts-load');
            if (url) { img.src = url; img.onload = () => { load.hidden = true; }; }
            else { load.textContent = isFr ? 'indisponible' : 'unavailable'; }
        }
    })();
    body.querySelectorAll('.fronts-thumb').forEach((t) => {
        t.addEventListener('click', () => {
            if (!t.querySelector('img')?.src) return;
            showFrontsViewer(t.dataset.type, t.dataset.utc, t.querySelector('img').src);
        });
    });
}

let _viewer = null;
function showFrontsViewer(type, utc, src) {
    closeFrontsViewer();
    const isFr = state.lang === 'fr';
    _viewer = document.createElement('div');
    _viewer.className = 'fronts-viewer';
    _viewer.innerHTML = `
        <div class="fronts-viewer-bar">
            <span></span>
            <button title="${isFr ? 'Fermer (Échap)' : 'Close (Esc)'}" aria-label="${isFr ? 'Fermer' : 'Close'}"><i data-lucide="x" style="width:16px;height:16px;"></i></button>
        </div>`;
    const img = document.createElement('img');
    img.src = src;
    img.alt = `Fronts ${utc}`;
    _viewer.appendChild(img);
    document.body.appendChild(_viewer);
    if (window.lucide) window.lucide.createIcons({ root: _viewer });
    const lab = temsiLabels(utc);
    _viewer.querySelector('span').textContent = `${isFr ? 'Fronts' : 'Fronts'} · ${lab.utc} (${lab.loc})`;
    _viewer.querySelector('button').addEventListener('click', closeFrontsViewer);
    _viewer.addEventListener('click', (e) => { if (e.target === _viewer) closeFrontsViewer(); });
}
export function closeFrontsViewer() {
    if (_viewer) { _viewer.remove(); _viewer = null; }
}
export function mountFrontsButton(bar) {
    if (!bar || bar.querySelector('.fronts-btn')) return;
    const group = document.createElement('div');
    group.className = 'precip-control-group';
    poserTraduit(group, (isFr) => `
        <button class="precip-toggle fronts-btn" title="${isFr ? 'Cartes des fronts et isobares Météo-France (situation générale, vignettes datées)' : 'Météo-France fronts & isobars charts (general situation, dated thumbnails)'}">
            <i data-lucide="activity" style="width:14px;height:14px;"></i>
            <span>Fronts</span>
        </button>`);
    bar.appendChild(group);
    if (window.lucide) window.lucide.createIcons({ root: group });
    group.querySelector('.fronts-btn').addEventListener('click', openFrontsPanel);
    surLangue(() => { if (document.getElementById('fronts-panel')?.hidden === false) openFrontsPanel(); });
}
if (typeof document !== 'undefined') {
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (_viewer) { closeFrontsViewer(); return; }
        const panel = document.getElementById('fronts-panel');
        if (panel && !panel.hidden) panel.hidden = true;
    });
}
