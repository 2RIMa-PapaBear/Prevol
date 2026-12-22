import { state, escapeHtml } from './core.js';
import { poserTraduit, surLangue } from './textes-langue.js';
import { heureReferenceVol } from './notam-hazards.js';
import { cachePrevolGet as _idbGet, cachePrevolPut as _idbPut } from './idb.js';

const RELAY_TEMSI = 'https://meteo-relais.papabear56.workers.dev/temsi';
// Une carte amendée garde la même échéance : l'image est redemandée après 1 h, et la copie gardée ne sert
// plus que si le relais ne répond pas (audit du 06/12/2026).
export const IMG_TTL_MS = 3600 * 1000;
const LIST_TTL_MS = 10 * 60 * 1000;

export const LIEN_AEROWEB = 'https://aviation.meteo.fr/';
export const LISTE_PERIMEE_MS = 6 * 3600 * 1000;
export function listeEncoreValable(data, margeMs, nowMs = Date.now()) {
    const layers = (data?.layers || [])
        .map(l => ({ ...l, echeances: (l.echeances || []).filter(e => _utc14Ms(e.utc) >= nowMs - margeMs) }))
        .filter(l => l.echeances.length);
    return layers.length ? { ...data, layers } : null;
}
function _utc14Ms(utc) {
    return Date.parse(String(utc).replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/, '$1-$2-$3T$4:$5:$6Z'));
}
export async function fetchTemsiList() {
    const key = 'temsi:list';
    const hit = await _idbGet(key);
    if (hit?.data?.layers?.length && Date.now() - hit.ts < LIST_TTL_MS) return hit.data;
    try {
        const r = await fetch(RELAY_TEMSI, { signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const data = await r.json();
        if (!Array.isArray(data?.layers) || !data.layers.length) throw new Error('réponse sans couches');
        await _idbPut(key, { ts: Date.now(), data });
        return data;
    } catch (e) {
        console.warn('TEMSI liste indisponible :', e.message);
        return listeEncoreValable(hit?.data, LISTE_PERIMEE_MS);
    }
}
export async function fetchTemsiImageBlob(type, utc) {
    const key = `temsi:img:${type}:${utc}`;
    const hit = await _idbGet(key);
    if (hit?.blob instanceof Blob && Date.now() - hit.ts < IMG_TTL_MS) {
        return hit.blob;
    }
    try {
        const r = await fetch(`${RELAY_TEMSI}?img=${encodeURIComponent(type)}&date=${utc}`,
            { signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const blob = await r.blob();
        if (!blob.size || !/^image\//.test(blob.type)) throw new Error('réponse non image');
        await _idbPut(key, { ts: Date.now(), blob });
        return blob;
    } catch (e) {
        console.warn('TEMSI image indisponible :', e.message);
        return hit?.blob instanceof Blob ? hit.blob : null;
    }
}
export async function fetchTemsiImage(type, utc) {
    const blob = await fetchTemsiImageBlob(type, utc);
    return blob ? URL.createObjectURL(blob) : null;
}
export function temsiLabels(utc) {
    const d = new Date(utc.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/, '$1-$2-$3T$4:$5:$6Z'));
    if (isNaN(d)) return { utc: '?', loc: '?' };
    const p = (x) => String(x).padStart(2, '0');
    return {
        utc: `${p(d.getUTCHours())}h${p(d.getUTCMinutes())} UTC`,
        loc: `${p(d.getHours())}h${p(d.getMinutes())}`,
    };
}
export function nearestEcheance(echeances, targetMs) {
    let best = null, bestD = Infinity;
    for (const e of echeances || []) {
        const t = Date.parse(e.utc.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/, '$1-$2-$3T$4:$5:$6Z'));
        if (isNaN(t)) continue;
        const d = Math.abs(t - targetMs);
        if (d < bestD) { bestD = d; best = e; }
    }
    return best;
}
// Échéance mise en avant : fin du vol, comptée depuis l'heure du vol (heure choisie sur le TAF, sinon
// départ prévu, sinon maintenant), pas depuis l'heure où les cartes sont ouvertes (audit du 06/12/2026, P2-8).
export function temsiTargetMs(nowMs = Date.now()) {
    const totalMin = state._lastNavPlan?.plan?.totalTimeMin;
    const departMs = heureReferenceVol(nowMs, state.lastParsed, state.manualTargetHour, state.planDepartHour);
    return departMs + (Number.isFinite(+totalMin) && +totalMin > 0 ? +totalMin : 60) * 60000;
}
export async function openTemsiPanel() {
    if (typeof document === 'undefined') return;
    const isFr = state.lang === 'fr';
    let panel = document.getElementById('temsi-panel');
    if (panel?.dataset.langue === state.lang) { panel.hidden = false; return; }
    panel?.remove();

    panel = document.createElement('div');
    panel.id = 'temsi-panel';
    panel.dataset.langue = state.lang;
    panel.className = 'temsi-panel card';
    panel.innerHTML = `
        <div class="temsi-head">
            <h3>${isFr ? 'TEMSI — temps significatif' : 'TEMSI — significant weather'}</h3>
            <button class="temsi-close" title="${isFr ? 'Fermer' : 'Close'}" aria-label="${isFr ? 'Fermer' : 'Close'}"><i data-lucide="x" style="width:16px;height:16px;"></i></button>
        </div>
        <div class="temsi-note">${isFr
            ? 'Cartes Météo-France (AEROWEB) — chaque vignette porte son heure de validité UTC et locale.'
            : 'Météo-France charts (AEROWEB) — each thumbnail carries its UTC and local validity time.'}</div>
        <div class="temsi-body"><div class="temsi-wait">${isFr ? 'Chargement des échéances…' : 'Loading times…'}</div></div>`;
    const host = document.getElementById('regional-map-body') || document.body;
    host.appendChild(panel);
    if (window.lucide) window.lucide.createIcons({ root: panel });
    panel.querySelector('.temsi-close').addEventListener('click', () => { panel.hidden = true; });

    const body = panel.querySelector('.temsi-body');
    const list = await fetchTemsiList();
    if (!list) {
        body.innerHTML = `<div class="temsi-wait">${isFr
            ? 'TEMSI indisponible : AEROWEB injoignable. Consultez les cartes avec votre compte sur'
            : 'TEMSI unavailable: AEROWEB unreachable. View the charts with your own account on'}
            <a href="${LIEN_AEROWEB}" target="_blank" rel="noopener">aviation.meteo.fr</a>.</div>`;
        return;
    }
    const targetMs = temsiTargetMs();
    body.innerHTML = list.layers.map((l) => ({ ...l, label: escapeHtml(l.label), type: escapeHtml(l.type) })).map((l) => `
        <div class="temsi-layer" data-type="${l.type}">
            <div class="temsi-layer-title">${l.label}</div>
            <div class="temsi-grid" data-type="${l.type}">
                ${l.echeances.map((e) => {
                    const lab = temsiLabels(e.utc);
                    const near = nearestEcheance(l.echeances, targetMs)?.utc === e.utc;
                    return `<button class="temsi-thumb${near ? ' near' : ''}" data-type="${l.type}" data-utc="${e.utc}"
                        title="${l.label} — ${lab.utc}${near ? (isFr ? ' (≈ heure d arrivée prévue)' : ' (≈ ETA)') : ''}">
                        <div class="temsi-when"><b>${lab.utc}</b><span>${lab.loc}</span>${near ? `<em>${isFr ? '≈ arrivée' : '≈ ETA'}</em>` : ''}</div>
                        <img alt="${l.label} ${lab.utc}" loading="lazy">
                        <div class="temsi-load">${isFr ? 'chargement…' : 'loading…'}</div>
                    </button>`;
                }).join('')}
            </div>
        </div>`).join('');
    const thumbs = [...body.querySelectorAll('.temsi-thumb')];
    const ordered = [...thumbs.filter(t => t.classList.contains('near')), ...thumbs.filter(t => !t.classList.contains('near'))];
    (async () => {
        for (const t of ordered) {
            if (!t.isConnected) return;
            const url = await fetchTemsiImage(t.dataset.type, t.dataset.utc);
            const img = t.querySelector('img');
            const load = t.querySelector('.temsi-load');
            if (url) { img.src = url; img.onload = () => { load.hidden = true; }; }
            else { load.textContent = isFr ? 'indisponible' : 'unavailable'; }
        }
    })();
    body.querySelectorAll('.temsi-thumb').forEach((t) => {
        t.addEventListener('click', () => {
            if (!t.querySelector('img')?.src) return;
            showTemsiViewer(t.dataset.type, t.dataset.utc, t.querySelector('img').src);
        });
    });
}

let _viewer = null;
function showTemsiViewer(type, utc, src) {
    closeTemsiViewer();
    const isFr = state.lang === 'fr';
    _viewer = document.createElement('div');
    _viewer.className = 'temsi-viewer';
    _viewer.innerHTML = `
        <div class="temsi-viewer-bar">
            <span></span>
            <button title="${isFr ? 'Fermer (Échap)' : 'Close (Esc)'}" aria-label="${isFr ? 'Fermer' : 'Close'}"><i data-lucide="x" style="width:16px;height:16px;"></i></button>
        </div>`;
    const img = document.createElement('img');
    img.src = src;
    img.alt = `TEMSI ${utc}`;
    _viewer.appendChild(img);
    document.body.appendChild(_viewer);
    if (window.lucide) window.lucide.createIcons({ root: _viewer });
    const lab = temsiLabels(utc);
    _viewer.querySelector('span').textContent = `${type.includes('wintemp') ? 'WINTEM' : 'TEMSI'} · ${lab.utc} (${lab.loc})`;
    _viewer.querySelector('button').addEventListener('click', closeTemsiViewer);
    _viewer.addEventListener('click', (e) => { if (e.target === _viewer) closeTemsiViewer(); });
}
export function closeTemsiViewer() {
    if (_viewer) { _viewer.remove(); _viewer = null; }
}
export function mountTemsiButton(bar) {
    if (!bar || bar.querySelector('.temsi-btn')) return;
    const group = document.createElement('div');
    group.className = 'precip-control-group';
    poserTraduit(group, (isFr) => `
        <button class="precip-toggle temsi-btn" title="${isFr ? 'Cartes TEMSI/WinTEM du temps significatif (Météo-France, vignettes datées)' : 'TEMSI/WinTEM significant weather charts (dated thumbnails)'}">
            <i data-lucide="cloud-lightning" style="width:14px;height:14px;"></i>
            <span>TEMSI</span>
        </button>`);
    bar.appendChild(group);
    if (window.lucide) window.lucide.createIcons({ root: group });
    group.querySelector('.temsi-btn').addEventListener('click', openTemsiPanel);
    surLangue(() => { if (document.getElementById('temsi-panel')?.hidden === false) openTemsiPanel(); });
}
if (typeof document !== 'undefined') {
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (_viewer) { closeTemsiViewer(); return; }
        const panel = document.getElementById('temsi-panel');
        if (panel && !panel.hidden) panel.hidden = true;
    });
}
