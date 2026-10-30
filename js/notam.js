import { config } from './config.js';
import { getAirportByICAO, getAirportsInBbox } from './ui-module.js';
import { state, memoGet, escapeHtml } from './core.js';
import { makeCollapsible } from './collapsible.js';

const isFr = () => state.lang === 'fr';
const CATS = () => (isFr() ? {
    aerodromes_services: 'Aérodrome & services',
    aire_mouvement: 'Aires de mouvement',
    aire_trafic: 'Circulation aérienne',
    balisage: 'Balisage',
    aides_atter_instal_radionav_GNSS: 'Aides à l\'atterrissage / radionav / GNSS',
    procedures: 'Procédures',
    organisation_espace_services_circulation: 'Organisation de l\'espace & services',
    meteorologie_equipements: 'Météo & équipements',
    reglementation_espace_aerien: 'Réglementation de l\'espace aérien',
    avertissements_navigation: 'Avertissements navigation',
    obstacles: 'Obstacles',
    autres_info: 'Autres informations',
} : {
    aerodromes_services: 'Aerodrome & services',
    aire_mouvement: 'Movement areas',
    aire_trafic: 'Air traffic',
    balisage: 'Lighting',
    aides_atter_instal_radionav_GNSS: 'Landing aids / radionav / GNSS',
    procedures: 'Procedures',
    organisation_espace_services_circulation: 'Airspace organisation & services',
    meteorologie_equipements: 'Weather & equipment',
    reglementation_espace_aerien: 'Airspace regulations',
    avertissements_navigation: 'Navigation warnings',
    obstacles: 'Obstacles',
    autres_info: 'Other information',
});
const CATS_FIR = () => (isFr() ? {
    organisation_espace_procedures: 'Organisation de l’espace & procédures',
    services_circulation_aerienne_VOLMET: 'Services circulation aérienne / VOLMET',
    installations_com_surveillance: 'Installations communication & surveillance',
    GNSS_installations_radionav: 'GNSS & installations radionav',
    reglementation_espace_aerien: 'Réglementation de l’espace aérien',
    avertissements_navigation: 'Avertissements navigation',
    obstacles: 'Obstacles',
    autres_info: 'Autres informations',
} : {
    organisation_espace_procedures: 'Airspace organisation & procedures',
    services_circulation_aerienne_VOLMET: 'ATC services / VOLMET',
    installations_com_surveillance: 'Communication & surveillance facilities',
    GNSS_installations_radionav: 'GNSS & radionavigation facilities',
    reglementation_espace_aerien: 'Airspace regulations',
    avertissements_navigation: 'Navigation warnings',
    obstacles: 'Obstacles',
    autres_info: 'Other information',
});
const GROUPS = () => (isFr() ? {
    ADDep: 'Départ', ADDes: 'Arrivée', ADDeg: 'Dégagements', ADSur: 'Survollés',
    FIR: 'En route (FIR)', Other: 'Autres zones',
} : {
    ADDep: 'Departure', ADDes: 'Destination', ADDeg: 'Alternates', ADSur: 'En route',
    FIR: 'En route (FIR)', Other: 'Other areas',
});
export function isVfrNotam(n) {
    const t = String(n?.qLine?.traffic || '').toUpperCase();
    return !t || t.includes('V');
}
export function notamTitle(n) {
    const q = n.qLine?.code23 || '';
    return `${n.series || ''} ${n.number || ''}/${String(n.year || '').slice(-2)}${q ? ' · ' + q : ''}`.trim();
}
export function notamPeriod(n) {
    const fmt = (iso) => {
        if (!iso) return '';
        const d = new Date(iso);
        const p = (x) => String(x).padStart(2, '0');
        return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}Z`;
    };
    let s = n.startValidityFormat || fmt(n.startValidity);
    const fin = n.endValidityFormat || fmt(n.endValidity);
    s = `${s || '?'} → ${fin || '?'}`;
    if (n.itemD && n.itemD.trim()) s += ` (${n.itemD.trim()})`;
    return s;
}
export function notamBody(n) {
    return (n.multiLanguage && n.multiLanguage.itemE) || n.itemE || '';
}
export function flattenFirList(list) {
    const out = [];
    for (const entry of list || []) {
        for (const ad of entry.sortedNotamsByImpactedAerodromes || []) {
            for (const p of ad.sortedNotamsByPurpose || []) {
                for (const n of p.notam || []) out.push(n);
            }
        }
    }
    return out;
}
export function _isFreeWp(code) {
    return memoGet(String(code || '').toUpperCase())?.freeWp === true;
}
export function _freeWpNature(code) {
    const f = memoGet(code)?.frequencies?.[0]?.type;
    if (f === 'VOR') return { fr: 'VOR', en: 'VOR' };
    if (f === 'NDB') return { fr: 'NDB', en: 'NDB' };
    if (f === 'VRP') return { fr: 'point VFR', en: 'VFR point' };
    return null;
}
export function _excludedBreakdown(codes, t) {
    const n = { VOR: 0, NDB: 0, VRP: 0, libre: 0 };
    for (const c of codes) {
        const nat = _freeWpNature(c);
        if (nat) n[nat.fr === 'point VFR' ? 'VRP' : nat.fr]++;
        else n.libre++;
    }
    const parts = [];
    if (n.VOR) parts.push(`${n.VOR} VOR`);
    if (n.NDB) parts.push(`${n.NDB} NDB`);
    if (n.VRP) parts.push(t ? `${n.VRP} point${n.VRP > 1 ? 's' : ''} VFR` : `${n.VRP} VFR point${n.VRP > 1 ? 's' : ''}`);
    if (n.libre) parts.push(t ? `${n.libre} repère${n.libre > 1 ? 's' : ''} libre${n.libre > 1 ? 's' : ''}` : `${n.libre} free w${n.libre > 1 ? 'ps' : 'p'}`);
    return parts.length ? parts.join(', ') : null;
}
export function _excludedItems(codes, t) {
    return codes.map(code => {
        const nat = _freeWpNature(code);
        const name = (memoGet(code)?.name || code).replace(/\s*\((VOR|NDB)\)$/, '');
        if (!nat) return t ? `repère libre ${name}` : `free waypoint ${name}`;
        return `${nat.fr === 'point VFR' ? (t ? 'point VFR' : 'VFR point') : nat.fr} ${name}`;
    });
}
// Fenêtre de 36 h à partir de maintenant : un dossier préparé la veille couvre le vol du lendemain.
export const NOTAM_WINDOW_MIN = 36 * 60;
export function buildPibRequest(route, opts = {}) {
    const clean = (route || []).map(c => String(c || '').toUpperCase().trim())
        .filter(c => /^[A-Z][A-Z0-9]{3}$/.test(c) && !_isFreeWp(c));
    return {
        route: clean,
        validFrom: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        durationMin: opts.durationMin || NOTAM_WINDOW_MIN,
        traffic: 'V',
        flLower: opts.flLower ?? 0,
        flUpper: opts.flUpper ?? 999,
        widthNm: opts.widthNm || 15,
        radiusAdNm: opts.radiusAdNm || 30,
    };
}
export function decToSofiaDms(lat, lon) {
    const fmt = (v, pos, neg, pad) => {
        const hemi = v >= 0 ? pos : neg;
        const a = Math.abs(v);
        let d = Math.floor(a);
        let m = Math.round((a - d) * 60);
        if (m === 60) { d += 1; m = 0; }
        return String(d).padStart(pad, '0') + String(m).padStart(2, '0') + hemi;
    };
    return { lat: fmt(lat, 'N', 'S', 2), long: fmt(lon, 'E', 'W', 3) };
}
export const NOTAM_RADIUS_DEFAULT = 20;
const NOTAM_TIMEOUT_MS = 60000;
export function clampRadiusNm(v) {
    const n = parseInt(v, 10);
    if (!Number.isFinite(n)) return NOTAM_RADIUS_DEFAULT;
    return Math.min(40, Math.max(10, n));
}
function getRadiusNm() {
    try { return clampRadiusNm(localStorage.getItem('mt-notam-radius')); }
    catch { return NOTAM_RADIUS_DEFAULT; }
}
function setRadiusNm(v) {
    try { localStorage.setItem('mt-notam-radius', String(clampRadiusNm(v))); } catch {  }
}
export function airfieldsWithinNm(centerLat, centerLon, radiusNm, allAirports, max = 10) {
    const R = 3440.1;
    const toRad = (d) => d * Math.PI / 180;
    const dist = (a, b) => {
        const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
        return 2 * R * Math.asin(Math.sqrt(h));
    };
    const centre = { lat: centerLat, lon: centerLon };
    const proches = (allAirports || [])
        .filter(a => Number.isFinite(a.lat) && Number.isFinite(a.lon) && a.icao)
        .map(a => ({ a, d: dist(centre, a) }))
        .filter(x => x.d <= radiusNm)
        .sort((x, y) => x.d - y.d)
        .slice(0, max);
    return proches.map(x => x.a.icao);
}
export function waypointLegs(route) {
    const clean = (route || []).filter(Boolean);
    return clean.length > 2
        ? clean.slice(1, -1).map((_, i) => [clean[i + 1], clean[i + 2]])
        : [];
}
export async function fetchRoutePib(req) {
    try {
        const res = await fetch(config.NOTAM_RELAY_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...req, legs: waypointLegs(req.route) }),
            signal: AbortSignal.timeout(NOTAM_TIMEOUT_MS),
        });
        const data = await res.json();
        if (!res.ok || data.error) return { error: data.error || `relais HTTP ${res.status}` };
        return data;
    } catch (e) {
        return { error: isFr() ? 'Relais NOTAM injoignable' : 'NOTAM relay unreachable' };
    }
}
export function collectFlat(pib, planRoute = []) {
    const isFrL = isFr();
    const groups = GROUPS();
    const dep = planRoute[0], arr = planRoute[planRoute.length - 1];
    const out = [];
    const push = (gLabel, list) => { for (const n of list || []) { n._grp = gLabel; out.push(n); } };
    push(dep ? `${groups.ADDep} ${dep}` : groups.ADDep, flatVfr(pib.listnotams?.ADDep));
    push(groups.FIR, flatVfrFir(pib.listnotams?.FIR));
    for (const [icao, dos] of Object.entries(pib.waypointDossiers || {}))
        push(icao, flatVfr(dos));
    push(arr && arr !== dep ? `${groups.ADDes} ${arr}` : groups.ADDes, flatVfr(pib.listnotams?.ADDes));
    return out;
}
const flatVfr = (grp) => Object.values(grp || {}).filter(Array.isArray).flat().filter(isVfrNotam);
const flatVfrFir = (grp) => flattenFirList(Object.values(grp || {}).filter(Array.isArray).flat()).filter(isVfrNotam);
export function collectFlatLocal(pib, planRoute = [], radiusNm = null) {
    const groups = GROUPS_LOCAL(radiusNm);
    const icao = planRoute[0];
    const out = [];
    const push = (gLabel, list) => { for (const n of list || []) { n._grp = gLabel; out.push(n); } };
    push(icao ? `${groups.ADSur} ${icao}` : groups.ADSur, flatVfr(pib.listnotams?.ADSur));
    push(groups.FIR, flatVfrFir(pib.listnotams?.FIR));
    push(groups.Other, flatVfr(pib.listnotams?.Other));
    return out;
}

let _flat = [];
let _lastFetchTs = 0;
export function getSelectedNotams() {
    const boxes = document.querySelectorAll('#notam-results .notam-ckb');
    if (!boxes.length) return [];
    const ids = new Set();
    boxes.forEach(b => { if (b.checked) ids.add(b.dataset.nid); });
    return _flat.filter(n => ids.has(String(n.id)));
}
export function getCurrentNotams() {
    return _flat;
}
export function getLastNotamFetchTs() {
    return _lastFetchTs;
}
const GROUPS_LOCAL = (radiusNm) => (isFr() ? {
    ADSur: `Zone ${radiusNm || 20} NM`, FIR: 'En route (FIR)', Other: 'Autres zones',
    ADDep: 'Départ', ADDes: 'Arrivée', ADDeg: 'Dégagements',
} : {
    ADSur: `${radiusNm || 20} NM zone`, FIR: 'En route (FIR)', Other: 'Other areas',
    ADDep: 'Departure', ADDes: 'Destination', ADDeg: 'Alternates',
});
export async function fetchZonePib(icao, lat, lon, opts = {}) {
    const dms = decToSofiaDms(lat, lon);
    const ring = opts.ring || [icao];
    const legs = ring.length > 1
        ? ring.slice(0, -1).map((a, i) => [a, ring[i + 1]])
        : [];
    try {
        const res = await fetch(config.NOTAM_RELAY_URL, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(NOTAM_TIMEOUT_MS),
            body: JSON.stringify({ ...buildPibRequest([icao], opts), route: ring,
                legs, area: { lat: dms.lat, long: dms.long, radiusNm: opts.radiusNm || NOTAM_RADIUS_DEFAULT } }),
        });
        const data = await res.json();
        if (!res.ok || data.error) return { error: data.error || `relais HTTP ${res.status}` };
        return data;
    } catch (e) {
        return { error: isFr() ? 'Relais NOTAM injoignable' : 'NOTAM relay unreachable' };
    }
}
let _panel = null, _body = null;

function _notamHtml(n) {
    const body = notamBody(n).replace(/</g, '&lt;');
    const fr = n.multiLanguage && n.multiLanguage.itemE;
    const orig = (fr && n.itemE && n.itemE.trim() && n.itemE.trim() !== fr.trim())
        ? `<details style="margin-top:2px;"><summary style="cursor:pointer;color:#94A3B8;font-size:max(var(--fs-min, 0px), 10px);">${isFr() ? 'Original (EN)' : 'Original (EN)'}</summary><div style="white-space:pre-wrap;font-size:max(var(--fs-min, 0px), 11px);color:#94A3B8;">${n.itemE.replace(/</g, '&lt;')}</div></details>`
        : '';
    const loc = n.itemA && n.itemA !== n.sectionCode ? `<span style="color:#7DD3FC;font-size:max(var(--fs-min, 0px), 10px);">${escapeHtml(n.itemA)}</span>` : '';
    return `<li style="margin:0 0 10px 0;">
        <div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;">
            <input type="checkbox" checked class="notam-ckb" data-nid="${escapeHtml(n.id)}" title="${isFr() ? 'Inclure dans le log de nav PDF' : 'Include in the nav log PDF'}" style="accent-color:var(--c-info);">
            <b style="font-family:'DM Mono',monospace;font-size:12px;">${escapeHtml(notamTitle(n))}</b>${loc}
            <span style="color:#94A3B8;font-size:max(var(--fs-min, 0px), 11px);">${escapeHtml(notamPeriod(n))}</span>
        </div>
        <div style="white-space:pre-wrap;font-size:12px;margin-top:2px;">${body}</div>${orig}
    </li>`;
}

export function _renderPib(pib, planRoute = [], opts = {}) {
    const local = !!opts.local;
    const t = isFr();
    const aucun = t ? 'aucun NOTAM VFR' : 'no VFR NOTAM';
    const fmtPibDate = (iso, sep) => {
        if (!iso) return '';
        const d = new Date(iso);
        if (isNaN(d)) return String(iso);
        const p = (x) => String(x).padStart(2, '0');
        return `${p(d.getUTCDate())}-${p(d.getUTCMonth() + 1)}-${d.getUTCFullYear()} ${sep} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
    };
    let html = `<p style="font-size:max(var(--fs-min, 0px), 11px);color:var(--text-muted);margin:4px 0 8px;">
        ${t ? 'Dossier généré par SOFIA-Briefing (SIA)' : 'Bulletin from SOFIA-Briefing (SIA)'} ·
        ${pib.nbNotams ?? '?'} NOTAM · ${t ? 'valide du' : 'valid from'} ${fmtPibDate(pib.validFrom, t ? 'à' : 'at')} ${t ? 'au' : 'to'} ${fmtPibDate(pib.validTo, t ? 'à' : 'at')} (UTC)
    </p>`;
    if (!local && opts.excludedDetails?.length) {
        html += `<p style="font-size:max(var(--fs-min, 0px), 11px);color:var(--text-muted);margin:0 0 6px;">${t
            ? `Non interrogé${opts.excludedDetails.length > 1 ? 's' : ''} (terrain${opts.excludedDetails.length > 1 ? 's' : ''} inconnu${opts.excludedDetails.length > 1 ? 's' : ''} de SOFIA) : ${escapeHtml(opts.excludedDetails.join(' · '))}`
            : `Skipped (unknown to SOFIA): ${escapeHtml(opts.excludedDetails.join(' · '))}`}</p>`;
    }
    const cats = { ...CATS(), ...CATS_FIR() }, groups = local ? GROUPS_LOCAL() : GROUPS();
    const dep = planRoute[0], arr = planRoute[planRoute.length - 1];
    const wps = pib.waypointDossiers || {};
    const wpKeys = Object.keys(wps);
    let wpHtml = '';
    if (wpKeys.length) {
        wpHtml += `<h4 style="font-size:12px;margin:10px 0 4px;">${local ? (t ? `Terrains dans la zone (${opts.radiusNm || 20} NM)` : `Airfields in the zone (${opts.radiusNm || 20} NM)`) : (t ? 'Points de passage' : 'Waypoints')}</h4>`;
        for (const icao of wpKeys) {
            const dos = wps[icao] || {};
            const vfr2 = {};
            let tot2 = 0;
            for (const [cat, list] of Object.entries(dos)) {
                const kept = (Array.isArray(list) ? list : []).filter(isVfrNotam);
                if (kept.length) { vfr2[cat] = kept; tot2 += kept.length; }
            }
            wpHtml += `<details style="margin:2px 0;">
                <summary style="cursor:pointer;font-size:max(var(--fs-min, 0px), 11px);font-weight:600;color:var(--primary);display:flex;align-items:center;gap:6px;">
                    <input type="checkbox" checked class="notam-cat-ckb" style="accent-color:var(--c-info);" ${tot2 ? '' : 'disabled'}>
                    <span>${escapeHtml(icao)} — ${tot2 || aucun}</span>
                </summary>
                ${tot2 ? `<ul style="list-style:none;padding-left:2px;">${Object.values(vfr2).flat().map(_notamHtml).join('')}</ul>` : ''}
            </details>`;
        }
    }
    const ordre = [];
    if (local) {
        ordre.push(['__WP__', null]);
        ordre.push(['ADSur', groups.ADSur], ['FIR', groups.FIR], ['Other', groups.Other]);
    } else {
        if (dep) ordre.push(['ADDep', `${groups.ADDep} ${dep}`]);
        ordre.push(['FIR', groups.FIR]);
        ordre.push(['__WP__', null]);
        if (arr && arr !== dep) ordre.push(['ADDes', `${groups.ADDes} ${arr}`]);
        ordre.push(['ADDeg', groups.ADDeg], ['ADSur', groups.ADSur], ['Other', groups.Other]);
    }
    for (const [gKey, gLabel] of ordre) {
        if (gKey === '__WP__') { html += wpHtml; continue; }
        const group = pib.listnotams?.[gKey];
        const vfr = {};
        let total = 0;
        for (const [cat, list] of Object.entries(group || {})) {
            if (!Array.isArray(list)) continue;
            const kept = (gKey === 'FIR' ? flattenFirList(list) : list).filter(isVfrNotam);
            if (kept.length) { vfr[cat] = kept; total += kept.length; }
        }
        for (const kept of Object.values(vfr))
            for (const n of kept) { n._grp = gLabel; n._icao = n.sectionCode || ''; }
        const toujours = !local && (gKey === 'ADDep' || gKey === 'ADDes');
        if (!total && !toujours) continue;
        html += `<h4 style="font-size:12px;margin:10px 0 4px;">${escapeHtml(gLabel)} — ${total || aucun}</h4>`;
        for (const [cat, list] of Object.entries(vfr)) {
            html += `<details style="margin:2px 0;">
                <summary style="cursor:pointer;font-size:max(var(--fs-min, 0px), 11px);font-weight:600;color:var(--primary);display:flex;align-items:center;gap:6px;">
                    <input type="checkbox" checked class="notam-cat-ckb" style="accent-color:var(--c-info);">
                    <span>${cats[cat] || cat} (${list.length})</span>
                </summary>
                <ul style="list-style:none;padding-left:2px;">${list.map(_notamHtml).join('')}</ul>
            </details>`;
        }
    }
    return html;
}
export function planFlUpper() {
    const v = parseInt(document.getElementById('fp-cruise-alt')?.value || '', 10);
    if (!Number.isFinite(v) || v <= 0) return 999;
    return Math.ceil(v / 100) + 10;
}

async function _search(body, planRoute) {
    const tr = isFr();
    body.innerHTML = `<p style="font-size:12px;">${tr ? 'Recherche du dossier NOTAM…' : 'Fetching NOTAM…'}</p>`;
    const local = !!planRoute._local;
    const excluded = local ? [] : planRoute.filter(c => _isFreeWp(c));
    const route = local ? planRoute.icaos
        : planRoute.filter(c => !_isFreeWp(c));
    const excludedDetails = excluded.length ? _excludedItems(excluded, tr) : null;
    let pib;
    if (local) {
        const { _lat: lat, _lon: lon } = planRoute;
        const radiusNm = getRadiusNm();
        const dLat = (radiusNm / 60) * 1.1, dLon = dLat / Math.cos(lat * Math.PI / 180);
        let ring = airfieldsWithinNm(lat, lon, radiusNm,
            getAirportsInBbox(lat - dLat, lon - dLon, lat + dLat, lon + dLon));
        if (!ring.includes(route[0])) ring.unshift(route[0]);
        if (ring.length === 1) {
            const proches = airfieldsWithinNm(lat, lon, 150,
                getAirportsInBbox(lat - 2.5, lon - 3, lat + 2.5, lon + 3), 4)
                .filter(i => i !== route[0]);
            if (proches.length) ring.push(proches[0]);
        }
        pib = await fetchZonePib(route[0], lat, lon, { flUpper: planFlUpper(), ring, radiusNm });
    } else {
        pib = await fetchRoutePib(buildPibRequest(route, { flUpper: planFlUpper() }));
    }
    if (pib.error) {
        body.innerHTML = `<p style="font-size:12px;color:var(--fg-bad, var(--c-bad));">${tr ? 'Erreur : ' : 'Error: '}${escapeHtml(pib.error)}</p>`;
        return;
    }
    _flat = local ? collectFlatLocal(pib, route) : collectFlat(pib, route);
    _lastFetchTs = Date.now();
    const rendered = _renderPib(pib, route, { local, radiusNm: local ? getRadiusNm() : undefined, excludedDetails });
    const again = document.createElement('button');
    again.className = 'btn-primary';
    again.style.cssText = 'margin:8px 0;padding:6px 12px;font-size:12px;';
    again.textContent = tr ? 'Actualiser' : 'Refresh';
    body.innerHTML = rendered;
    _refreshSummary();
    document.dispatchEvent(new CustomEvent('notam-dossier-ready'));
    const counter = document.createElement('p');
    counter.id = 'notam-pdf-counter';
    counter.style.cssText = 'font-size:max(var(--fs-min, 0px), 11px);color:var(--text-muted);margin:6px 0 0;';
    body.appendChild(counter);
    const majCounter = () => {
        const sel = getSelectedNotams().length;
        counter.textContent = isFr()
            ? `${sel}/${_flat.length} NOTAM cochés → inclus dans le « log de nav » PDF`
            : `${sel}/${_flat.length} NOTAM checked → included in the nav log PDF`;
    };
    const syncCat = (catBox) => {
        const boxes = [...catBox.closest('details').querySelectorAll('.notam-ckb')];
        const checked = boxes.filter(b => b.checked).length;
        catBox.checked = checked > 0 && checked === boxes.length;
        catBox.indeterminate = checked > 0 && checked < boxes.length;
    };
    body.addEventListener('change', (e) => {
        const t = e.target;
        if (t.classList?.contains('notam-cat-ckb')) {
            t.closest('details').querySelectorAll('.notam-ckb').forEach(b => { b.checked = t.checked; });
            t.indeterminate = false;
        } else if (t.classList?.contains('notam-ckb')) {
            const cat = t.closest('details')?.querySelector('.notam-cat-ckb');
            if (cat) syncCat(cat);
        } else return;
        majCounter();
        document.dispatchEvent(new CustomEvent('notam-selection-changed'));
    });
    body.addEventListener('click', (e) => {
        if (e.target.classList?.contains('notam-cat-ckb')) e.stopPropagation();
    }, true);
    majCounter();
    body.appendChild(again);
    again.addEventListener('click', () => _search(body, planRoute));
}

function _routeFromApp() {
    const fp = document.getElementById('flight-planner-panel');
    const hasPlanner = !!fp && fp.offsetParent !== null;
    let arr = hasPlanner
        ? (Array.isArray(state.route) && state.route.length
            ? state.route
            : [document.getElementById('route-from-input')?.value, document.getElementById('route-to-input')?.value])
        : [];
    arr = arr.map(c => String(c || '').trim()).filter(c => c && c !== '—' && c !== '-');
    if (arr.length === 1 && state.requestedIcao) arr = [state.requestedIcao, arr[0]];
    if (!arr.length) {
        const icao = state.requestedIcao;
        if (!icao) return [];
        const apt = getAirportByICAO(icao);
        if (!apt || !Number.isFinite(apt.lat) || !Number.isFinite(apt.lon)) return [];
        return { _local: true, icaos: [icao], _lat: apt.lat, _lon: apt.lon };
    }
    return arr;
}

function _mount() {
    if (_panel) return;
    const tr = isFr();
    const planner = document.getElementById('flight-planner-panel');
    let host, title;
    if (planner && planner.parentElement) {
        const sup = document.getElementById('sup-panel');
        host = (sup && sup.parentElement === planner.parentElement && sup.previousElementSibling === planner)
            ? sup.nextSibling
            : planner.nextSibling;
        title = 'NOTAM (SOFIA)';
    } else {
        const dash = document.getElementById('metar-dashboard');
        if (!dash || !dash.parentElement || !state.requestedIcao) return;
        host = dash.nextSibling;
        title = 'NOTAM (SOFIA)';
    }
    _panel = document.createElement('aside');
    _panel.id = 'notam-panel';
    _panel.className = 'card';
    host.parentElement.insertBefore(_panel, host);
    _body = makeCollapsible(_panel, title, 'triangle-alert');
    _body.innerHTML = `
        <p id="notam-summary" style="font-size:12px;color:var(--text-muted);margin:2px 0 6px;"></p>
        <div id="notam-radius-row" style="display:none;align-items:center;gap:6px;margin:0 0 6px;font-size:12px;">
            <label for="notam-radius">${tr ? 'Rayon' : 'Radius'}</label>
            <input id="notam-radius" type="number" min="10" max="40" step="1" value="${getRadiusNm()}"
                style="width:58px;background:var(--input-bg,#0F172A);border:1px solid var(--border-color,#334155);border-radius:6px;color:var(--text-color,#E2E8F0);padding:3px 6px;font-family:'DM Mono',monospace;">
            <span>NM</span>
            <span style="color:var(--text-muted,#94A3B8);font-size:max(var(--fs-min, 0px), 10px);">10–40</span>
        </div>
        <button id="notam-search" class="btn-primary" style="padding:6px 12px;font-size:12px;">
            ${tr ? 'Obtenir le dossier NOTAM' : 'Get NOTAM briefing'}
        </button>
        <div id="notam-results"></div>`;
    const radiusInput = _body.querySelector('#notam-radius');
    radiusInput?.addEventListener('change', () => {
        const v = clampRadiusNm(radiusInput.value);
        radiusInput.value = v;
        setRadiusNm(v);
        const results = _body.querySelector('#notam-results');
        if (results) results.innerHTML = '';
        _flat = [];
        _refreshSummary();
    });
    _body.querySelector('#notam-search')?.addEventListener('click', () => _search(_body.querySelector('#notam-results'), _routeFromApp()));
    _refreshSummary();
}

function _refreshSummary() {
    if (!_body) return;
    const el = _body.querySelector('#notam-summary');
    if (!el) return;
    const route = _routeFromApp();
    const fl = planFlUpper();
    const flTxt = fl >= 999 ? 'FL 0-999' : `FL 0-${fl}`;
    const radiusRow = document.getElementById('notam-radius-row');
    if (radiusRow) radiusRow.style.display = route._local ? 'flex' : 'none';
    if (route._local) {
        const r = getRadiusNm();
        el.textContent = isFr()
            ? `Zone ${r} NM autour de ${route.icaos[0]} · ${flTxt} · VFR`
            : `${r} NM zone around ${route.icaos[0]} · ${flTxt} · VFR`;
        _staleDayBanner(el);
        return;
    }
    const excluded = Array.isArray(route) ? route.filter(c => _isFreeWp(c)) : [];
    const clean = Array.isArray(route) ? route.filter(c => !_isFreeWp(c)) : route;
    const breakdown = excluded.length ? _excludedBreakdown(excluded, isFr()) : null;
    const unit = isFr() ? `repère libre${excluded.length > 1 ? 's' : ''}` : `free w${excluded.length > 1 ? 'ps' : 'p'}`;
    const anyUntyped = excluded.some(c => !_freeWpNature(c));
    const exclTxt = !excluded.length ? ''
        : ` (+${excluded.length}${breakdown ? (anyUntyped ? ` ${isFr() ? 'dont' : 'incl.'} ${breakdown}` : ` ${unit} ${isFr() ? 'dont' : 'incl.'} ${breakdown}`) : ` ${unit}`})`;
    el.textContent = (Array.isArray(clean) ? clean.length : false)
        ? (isFr() ? `Trajet : ${clean.join(' → ')}${exclTxt} · demi-couloir 15 NM · rayon AD 30 NM · ${flTxt} · VFR` : `Route: ${clean.join(' → ')}${exclTxt} · corridor 15 NM · AD radius 30 NM · ${flTxt} · VFR`)
        : (state.requestedIcao
            ? (isFr()
                ? `Vol local — dossier du terrain ${state.requestedIcao} et de sa zone (${getRadiusNm()} NM) via « Actualiser ».`
                : `Local flight — dossier for ${state.requestedIcao} and its area (${getRadiusNm()} NM) via “Refresh”.`)
            : (isFr() ? 'Aucun plan actif.' : 'No active plan.'));
    _staleDayBanner(el);
}
function _staleDayBanner(el) {
    if (!_lastFetchTs) return;
    const d = new Date(_lastFetchTs);
    if (d.toDateString() === new Date().toDateString()) return;
    const fr = isFr();
    el.innerHTML = `${escapeHtml(el.textContent)} <b style="color:var(--fg-bad, var(--c-bad));"> — ${fr ? `dossier du ${d.toLocaleDateString()} : actualisez !` : `briefing from ${d.toLocaleDateString()}: refresh!`}</b>`;
}
if (typeof window === 'undefined') {
} else {
const _poll = setInterval(() => {
    if (document.getElementById('flight-planner-panel')
        || (document.getElementById('metar-dashboard') && state.requestedIcao)) {
        clearInterval(_poll);
        _mount();
    }
}, 500);
setTimeout(() => clearInterval(_poll), 120000);
function _resetOnModeChange() {
    _flat = [];
    const results = _body?.querySelector('#notam-results');
    if (results) results.innerHTML = '';
    _refreshSummary();
}
document.addEventListener('clear-route', _resetOnModeChange);
window.addEventListener('route-changed', _resetOnModeChange);
window.addEventListener('navplan-changed', _resetOnModeChange);
window.__notamApi = { getSelectedNotams };
}

