import { state, escapeHtml } from './core.js';

import { makeCollapsible } from './collapsible.js';

import { getAirportByICAO, getAirportsInBbox, getAirportsByName } from './ui-module.js';
const LIST_URL = () => 'data/sup-sia.json';
const CACHE_TTL_MS = 24 * 3600 * 1000;
const IDB_NAME = 'metar-taf-cache';
const IDB_STORE = 'cache';
function _idb() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') return reject(new Error('IDB indisponible'));
        const req = indexedDB.open(IDB_NAME, 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
async function _idbGet(key) {
    try {
        const db = await _idb();
        return await new Promise((resolve, reject) => {
            const r = db.transaction(IDB_STORE).objectStore(IDB_STORE).get(key);
            r.onsuccess = () => resolve(r.result);
            r.onerror = () => reject(r.error);
        });
    } catch { return null; }
}
async function _idbPut(key, val) {
    try {
        const db = await _idb();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).put(val, key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    } catch {  }
}
export async function loadSupSia() {
    const key = 'sup-sia:list';
    const hit = await _idbGet(key);
    if (hit?.data?.items?.length && Date.now() - hit.ts < CACHE_TTL_MS) return hit.data;
    try {
        const r = await fetch(LIST_URL() + '?t=' + (hit?.ts || 0), { signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const data = await r.json();
        if (!Array.isArray(data?.items) || !data.items.length) throw new Error('réponse sans Sup');
        await _idbPut(key, { ts: Date.now(), data });
        return data;
    } catch (e) {
        console.warn('Sup AIP indisponibles :', e.message);
        return hit?.data ?? null;
    }
}
export function supActiveOn(sup, dayIso) {
    const s = sup.start || null, e = sup.end || null;
    if (s && e && s > e) return true;
    return (!s || s <= dayIso) && (!e || e >= dayIso);
}
// Noms de terrains sans accents (« Chateaudun ») face aux objets SIA accentués (« Châteaudun ») : on compare sans diacritiques.
export const sansAccents = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
export function supMatches(sup, icaos) {
    const hits = [];
    const s = String(sup.subject || '').toUpperCase();
    const ad = Array.isArray(sup.ad) ? sup.ad : [];
    for (const icao of icaos || []) {
        if (icao && (s.includes(icao) || ad.includes(icao))) hits.push(icao);
    }
    return hits;
}
const MOTS_GENERIQUES_NOM = new Set([
    'SAINT', 'SAINTE', 'SUD', 'NORD', 'EST', 'OUEST', 'AD', 'AERODROME',
    'BASE', 'TERRAIN', 'VILLE', 'AERONAUTIQUE', 'AVIATION', 'BELLE',
]);

export function supMatchesNames(sup, candidats) {
    const s = sansAccents(sup.subject);
    const out = [];
    for (const c of candidats || []) {
        if (!c?.icao || out.includes(c.icao)) continue;
        const mots = sansAccents(c.name)
            .split(/[^A-Z]+/)
            .filter(w => w.length >= 4 && !MOTS_GENERIQUES_NOM.has(w));
        if (!mots.length) continue;
        if (s.includes(mots[0])) out.push(c.icao);
    }
    return out;
}
export const SUP_NM_LOCAL = 50;
export const SUP_NM_COULOIR = 15;
const _xy = (p, cosLat) => [p[1] * 60 * cosLat, p[0] * 60];
function _distSegNm(p, a, b, cosLat) {
    const [px, py] = _xy(p, cosLat), [ax, ay] = _xy(a, cosLat), [bx, by] = _xy(b, cosLat);
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
// Distance (NM) entre les points d'une Sup (sommets, centres, aérodromes) et le vol : un point (vol local) ou une ligne brisée (route).
export function supDistanceNm(sup, chemin) {
    const pts = Array.isArray(sup?.pts) ? sup.pts : [];
    const ch = (chemin || []).filter(p => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1]));
    if (!pts.length || !ch.length) return Infinity;
    const cosLat = Math.cos(ch[0][0] * Math.PI / 180);
    const segs = ch.length > 1 ? ch.slice(1).map((b, i) => [ch[i], b]) : [[ch[0], ch[0]]];
    let best = Infinity;
    for (const p of pts) for (const [a, b] of segs) best = Math.min(best, _distSegNm(p, a, b, cosLat));
    if (best > 0 && pts.length >= 3) {
        const la = pts.map(p => p[0]), lo = pts.map(p => p[1]);
        const [s, n, w, e] = [Math.min(...la), Math.max(...la), Math.min(...lo), Math.max(...lo)];
        // Zone compacte traversée par la route sans passer près d'un sommet : on regarde l'emprise.
        if (Math.hypot((e - w) * 60 * cosLat, (n - s) * 60) <= 80) {
            for (const [a, b] of segs) {
                const pas = Math.max(1, Math.ceil(_distSegNm(a, b, b, cosLat) / 2));
                for (let k = 0; k <= pas; k++) {
                    const la2 = a[0] + (b[0] - a[0]) * k / pas, lo2 = a[1] + (b[1] - a[1]) * k / pas;
                    if (la2 >= s && la2 <= n && lo2 >= w && lo2 <= e) return 0;
                }
            }
        }
    }
    return best;
}
const REGIONS = [
    ['Bretagne', 47.2, 49.1, -5.6, -1.0],
    ['Pays de la Loire', 46.1, 48.6, -2.6, 1.0],
    ['Normandie', 48.2, 50.3, -2.2, 1.9],
    ['Île-de-France', 48.1, 49.2, 1.3, 3.7],
    ['Hauts-de-France', 49.1, 51.2, 0.9, 4.4],
    ['Grand Est', 47.3, 50.4, 3.2, 8.3],
    ['Bourgogne-Franche-Comté', 46.1, 48.7, 2.6, 7.1],
    ['Centre-Val de Loire', 46.1, 48.7, 0.1, 3.3],
    ['Nouvelle-Aquitaine', 42.6, 46.9, -2.0, 3.1],
    ['Auvergne-Rhône-Alpes', 43.8, 46.9, 1.9, 7.3],
    ['Occitanie', 42.2, 45.0, -0.4, 4.9],
    ['Provence-Alpes-Côte d’Azur', 42.8, 45.1, 4.1, 7.8],
    ['Corse', 41.3, 43.1, 8.4, 9.7],
];
const REGION_ALIASES = [
    ['Sud-Est', ['Provence-Alpes-Côte d’Azur', 'Auvergne-Rhône-Alpes', 'Occitanie', 'Corse']],
    ['Sud-Ouest', ['Nouvelle-Aquitaine', 'Occitanie']],
    ['Nord', ['Hauts-de-France', 'Normandie', 'Île-de-France']],
    ['Est', ['Grand Est', 'Bourgogne-Franche-Comté']],
    ['Ouest', ['Bretagne', 'Pays de la Loire', 'Normandie', 'Nouvelle-Aquitaine']],
];
export function regionsForPoint(lat, lon) {
    const out = [];
    for (const [name, la, lb, oa, ob] of REGIONS) {
        if (lat >= la && lat <= lb && lon >= oa && lon <= ob) out.push(name);
    }
    return out;
}
export function supRelevance(sup, planRegions) {
    const subj = String(sup.subject || '');
    const low = sansAccents(subj);
    const regions = [];
    for (const r of planRegions || []) {
        if (r && low.includes(sansAccents(r)) && !regions.includes(r)) regions.push(r);
    }
    for (const [alias, covers] of REGION_ALIASES) {
        if (!new RegExp('(^|[^A-Za-z])' + alias, 'i').test(subj)) continue;
        if (regions.some(r => r !== alias && r.endsWith(alias))) continue;
        if ((planRegions || []).some(r => covers.includes(r)) && !regions.includes(alias)) regions.push(alias);
    }
    return { regions };
}
export function planRegions() {
    const pts = [];
    const plan = state._lastNavPlan?.plan;
    if (plan?.waypoints?.length) pts.push(...plan.waypoints);
    else if (plan?.from) pts.push(plan.from, plan.to);
    const set = new Set();
    for (const p of pts) {
        if (Number.isFinite(p?.lat) && Number.isFinite(p?.lon)) {
            regionsForPoint(p.lat, p.lon).forEach(r => set.add(r));
        }
    }
    return [...set];
}
export function planChemin() {
    const plan = state._lastNavPlan?.plan;
    const pts = plan?.waypoints?.length ? plan.waypoints : [plan?.from, plan?.to];
    return pts.filter(p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon)).map(p => [p.lat, p.lon]);
}
export function planIcaos() {
    const out = new Set();
    const add = (c) => { if (c && /^[A-Z][A-Z0-9]{3}$/.test(c)) out.add(c); };
    const plan = state._lastNavPlan?.plan;
    if (plan?.waypoints?.length) plan.waypoints.forEach(w => add(w.icao));
    else { add(plan?.from?.icao); add(plan?.to?.icao); }
    add(state.diversionIcao);
    if (document && typeof document !== 'undefined') {
        add((document.getElementById('route-to-input')?.value || '').trim().toUpperCase());
    }
    return [...out];
}

let _panel = null;
const _filters = { vfrOnly: true, todayOnly: true, q: '' };

function _render(data) {
    if (data) _lastData = data;
    const items = Array.isArray(data) ? data : (data?.items || []);
    const isFr = state.lang === 'fr';
    const body = _panel?.querySelector('.sup-body');
    if (!body) return;
    const dayIso = new Date().toISOString().slice(0, 10);
    const isNav = document.body.classList.contains('mode-nav');
    const icaos = isNav ? planIcaos() : (state.requestedIcao ? [state.requestedIcao] : []);
    let regs = isNav ? planRegions() : [];
    const chemins = [];
    if (isNav) {
        const route = planChemin();
        if (route.length) chemins.push({ ch: route, seuil: SUP_NM_COULOIR });
        const deg = state.diversionIcao ? getAirportByICAO(state.diversionIcao) : null;
        if (Number.isFinite(deg?.lat) && Number.isFinite(deg?.lon)) chemins.push({ ch: [[deg.lat, deg.lon]], seuil: SUP_NM_COULOIR });
    }
    if (!isNav && state.requestedIcao) {
        const apt = getAirportByICAO(state.requestedIcao);
        if (apt && Number.isFinite(apt.lat) && Number.isFinite(apt.lon)) {
            chemins.push({ ch: [[apt.lat, apt.lon]], seuil: SUP_NM_LOCAL });
            regs = regionsForPoint(apt.lat, apt.lon);
            const R_KM = 50 * 1.852;
            const dLat = R_KM / 111.32;
            const dLon = R_KM / (111.32 * Math.max(0.3, Math.cos(apt.lat * Math.PI / 180)));
            const voisins = getAirportsInBbox(apt.lat - dLat, apt.lon - dLon, apt.lat + dLat, apt.lon + dLon);
            for (const v of voisins) {
                if (v.icao !== state.requestedIcao && !icaos.includes(v.icao)) icaos.push(v.icao);
            }
        }
    }
    const q = _filters.q.trim().toLowerCase();

    let rows = items;
    if (_filters.todayOnly) rows = rows.filter(s => supActiveOn(s, dayIso));
    if (_filters.vfrOnly) rows = rows.filter(s => s.vfr);
    if (q && q.length >= 2) {
        const icaosQ = [];
        const tokensQ = new Set();
        for (const a of getAirportsByName(q, 40)) {
            if (!icaosQ.includes(a.icao)) icaosQ.push(a.icao);
            sansAccents(a.name)
                .split(/[^A-Z]+/).filter(w => w.length >= 4)
                .forEach(w => tokensQ.add(w));
        }
        const qU = sansAccents(q);
        rows = rows.filter(s => {
            const subj = sansAccents(s.num + ' ' + s.subject);
            if (subj.includes(qU)) return true;
            if (icaosQ.length && supMatches(s, icaosQ).length) return true;
            if (tokensQ.size && [...tokensQ].some(t => subj.includes(t))) return true;
            if (q.length >= 3 && supRelevance(s, [qU]).regions.length) return true;
            return false;
        });
    }
    const candidats = icaos.map(c => {
        const a = getAirportByICAO(c);
        return { icao: c, name: a?.name || '' };
    });
    const relOf = (s) => {
        const iDirect = supMatches(s, icaos);
        const iNom = supMatchesNames(s, candidats).filter(x => !iDirect.includes(x));
        const r = supRelevance(s, regs).regions;
        let d = Infinity;
        for (const { ch, seuil } of chemins) {
            const x = supDistanceNm(s, ch);
            if (x <= seuil) d = Math.min(d, x);
        }
        const geo = Number.isFinite(d);
        // Sup située loin du vol : un nom de terrain retrouvé dans l'objet n'est qu'un homonyme.
        const iNomRetenu = (chemins.length && s.pts?.length && !geo) ? [] : iNom;
        return { i: [...iDirect, ...iNomRetenu], r, d, n: iDirect.length + iNomRetenu.length + r.length + (geo ? 1 : 0) };
    };
    const matched = rows.map(s => ({ s, rel: relOf(s) }));
    matched.sort((a, b) => (Math.min(b.rel.n, 1) - Math.min(a.rel.n, 1)) || (a.rel.d - b.rel.d)
        || (b.rel.n - a.rel.n) || (b.s.num > a.s.num ? 1 : -1));

    const nMatch = matched.filter(x => x.rel.n).length;
    const genMs = data?.generatedAt ? Date.parse(data.generatedAt) : NaN;
    const genD = new Date(genMs);
    const genTxt = Number.isFinite(genMs)
        ? `${String(genD.getUTCFullYear())}-${String(genD.getUTCMonth() + 1).padStart(2, '0')}-${String(genD.getUTCDate()).padStart(2, '0')} ${String(genD.getUTCHours()).padStart(2, '0')}:${String(genD.getUTCMinutes()).padStart(2, '0')} UTC`
        : (isFr ? 'date inconnue' : 'unknown date');
    const ageJ = Number.isFinite(genMs) ? (Date.now() - genMs) / 86400e3 : Infinity;
    const staleHtml = ageJ >= 3
        ? ` <b style="color:var(--c-warn);">⚠ ${isFr ? `base ancienne (${Math.floor(ageJ)} j sans mise à jour)` : `stale base (${Math.floor(ageJ)} d)`}</b>`
        : '';
    _panel.querySelector('.sup-summary').innerHTML = isFr
        ? `${escapeHtml(items.length)} Sup SIA en vigueur (base du ${genTxt}${staleHtml})`
            + ` — affichées : ${matched.length}${nMatch ? ` dont <b style="color:var(--fg-warn, var(--c-warn));">${nMatch} pour votre vol</b>` : ''}`
        : `${items.length} SIA SUP in force (base ${genTxt}${staleHtml}) — shown: ${matched.length}`;

    body.innerHTML = matched.length ? matched.map(({ s, rel }) => {
        const m = rel.i, rg = rel.r;
        const dTxt = !Number.isFinite(rel.d) ? []
            : [rel.d < 1 ? (isFr ? (isNav ? 'sur la route' : 'sur le terrain') : (isNav ? 'on route' : 'at airfield'))
                : `${isFr ? 'à' : 'at'} ${Math.round(rel.d)} NM`];
        return `
        <div class="sup-row${rel.n ? ' sup-match' : ''}">
            <div class="sup-line1">
                <b class="sup-num">${escapeHtml(s.num)}</b>
                <span class="sup-dates">${escapeHtml(s.start || '?')} → ${escapeHtml(s.end || '?')}</span>
                <span class="sup-chips">${s.vfr ? '<i>VFR</i>' : ''}${s.ifr ? '<i>IFR</i>' : ''}${s.airac ? '<i>AIRAC</i>' : ''}</span>
                ${rel.n ? `<span class="sup-plan">${isFr ? 'votre vol' : 'your flight'} · ${escapeHtml([...dTxt, ...m, ...rg].join(' · '))}</span>` : ''}
                ${/^https:\/\/www\.sia\.aviation-civile\.gouv\.fr\//.test(s.url || '') ? `<a class="sup-pdf" href="${escapeHtml(s.url)}" target="_blank" rel="noopener" title="${isFr ? 'PDF officiel SIA (nouvel onglet)' : 'Official SIA PDF (new tab)'}">PDF ↗</a>` : ''}
            </div>
            <div class="sup-subject">${escapeHtml(s.subject)}</div>
        </div>`;
    }).join('')
        : `<div class="sup-empty">${isFr ? 'Aucune Sup ne correspond aux filtres.' : 'No SUP matches the filters.'}</div>`;
    _renduPourIcao = state.requestedIcao || null;
}
export async function initSupPanel() {
    if (typeof document === 'undefined') return;
    if (_panel) { _render(await loadSupSia() || { items: [] }); return; }
    const isFr = state.lang === 'fr';
    const planner = document.getElementById('flight-planner-panel');
    const dash = document.getElementById('metar-dashboard');
    const parent = planner?.parentElement || dash?.parentElement;
    if (!parent) return;
    _panel = document.createElement('section');
    _panel.id = 'sup-panel';
    _panel.className = 'card';
    const notam = document.getElementById('notam-panel');
    if (notam && notam.parentElement === parent) parent.insertBefore(_panel, notam);
    else if (planner && planner.parentElement) parent.insertBefore(_panel, planner.nextSibling);
    else parent.insertBefore(_panel, dash.nextSibling);

    const body = makeCollapsible(_panel, isFr ? 'Sup AIP (SIA)' : 'AIP SUP (SIA)', 'file-warning');
    body.innerHTML = `
        <div class="sup-summary" style="font-size:var(--fs-legende);color:var(--text-muted);margin:2px 0 6px;"></div>
        <div class="sup-filters">
            <label><input type="checkbox" class="sup-f-vfr" checked> ${isFr ? 'VFR' : 'VFR'}</label>
            <label><input type="checkbox" class="sup-f-today" checked> ${isFr ? "en vigueur aujourd'hui" : 'in force today'}</label>
            <input type="search" class="sup-f-q" placeholder="${isFr ? 'Rechercher (numéro, objet…)' : 'Search (number, subject…)'}">
        </div>
        <div class="sup-body"></div>`;
    body.querySelector('.sup-f-vfr').addEventListener('change', (e) => { _filters.vfrOnly = e.target.checked; _render(_lastData || { items: [] }); });
    body.querySelector('.sup-f-today').addEventListener('change', (e) => { _filters.todayOnly = e.target.checked; _render(_lastData || { items: [] }); });
    let qT;
    body.querySelector('.sup-f-q').addEventListener('input', (e) => {
        clearTimeout(qT);
        qT = setTimeout(() => { _filters.q = e.target.value; _render(_lastData || { items: [] }); }, 180);
    });

    const data = await loadSupSia();
    _lastData = data || { items: [] };
    if (!data) {
        _panel.querySelector('.sup-summary').textContent = isFr
            ? 'Base Sup SIA indisponible (réessayez plus tard).' : 'SIA SUP base unavailable.';
        return;
    }
    _render(data);
}

let _lastData = null;
let _renduPourIcao = null;
if (typeof document !== 'undefined') {
    document.addEventListener('route-changed', async () => {
        if (_panel && _lastData) _render(_lastData);
    });
    document.addEventListener('airport-changed', (e) => {
        const icao = e.detail?.icao || null;
        if (_panel && _lastData && icao && icao !== _renduPourIcao) _render(_lastData);
    });
}
