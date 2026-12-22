import { state, escapeHtml, defilement, I18N } from './core.js';
import { getAirportByICAO } from './terrains.js';
import { getActiveAircraft } from './aircraft-fleet.js';
import { setLegAltitude } from './leg-altitudes.js';
import { routeLegsOf, evaluerSurvolsMemo } from './agglomerations.js';
import { chargerObstacles, MARGE_OBSTACLE_AGGLO_FT } from './obstacles-route.js';
import { declarerPins, optionsPopupPin } from './route-pins.js';
import { margeZSecuFt } from './flight-planner.js';
import { RAYON_NUIT_KM } from './marge-nuit.js';

// Tache d'agglomération à la manière de la carte OACI 1/500 000 : aplat jaune, contour brun
const ICON_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4.5 8.5 9 4.5l3.5 1.8L17 4l3.2 4.2-1.3 3.6 2 4.1-3.8 4.1-4.6-1.6-4.3 2.1-4-3.4.9-4.3Z" fill="#FFE45C" stroke="#9A6B1F" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.5 9.5l5 1.5M8.5 14l6.5-.8" fill="none" stroke="#9A6B1F" stroke-width="1.1" stroke-linecap="round" opacity=".7"/></svg>';
export const ATTRIBUTION_FR = 'Zones bâties : Corine Land Cover 2018 (© UE, Copernicus) · noms © OpenStreetMap';
export const ATTRIBUTION_EN = 'Built-up areas: Corine Land Cover 2018 (© EU, Copernicus) · names © OpenStreetMap';

function _routeCodes(plan) {
    if (Array.isArray(plan?.waypoints) && plan.waypoints.length >= 2) return plan.waypoints.map(w => w.icao);
    if (plan?.from?.icao && plan?.to?.icao) return [plan.from.icao, plan.to.icao];
    return [];
}

function _margesDeNuit(plan, legs) {
    if (!plan?.isNight) return legs;
    const fins = plan.elevationProfile?.finsBranches;
    const bornes = i => (fins?.length === legs.length ? [i ? fins[i - 1] : 0, fins[i]] : [0, 1]);
    return legs.map((l, i) => ({ ...l, margeFt: margeZSecuFt(plan, ...bornes(i)) }));
}

export const detourNuit = (nuit, isFr) => (nuit ? (isFr ? ` à plus de ${RAYON_NUIT_KM} km` : ` by more than ${RAYON_NUIT_KM} km`) : '');

export const noteAltMiniNuit = (plan, isFr) => (plan?.isNight ? `<div class="agglo-muted" style="margin-top:6px;">${escapeHtml(I18N[isFr ? 'fr' : 'en'].altMiniNuit)}</div>` : '');

export function contexteSurvols(plan) {
    const legs = _margesDeNuit(plan, routeLegsOf(plan));
    const pts = Array.isArray(plan?.waypoints) && plan.waypoints.length ? plan.waypoints : [plan?.from, plan?.to].filter(Boolean);
    const exclusions = pts
        .filter(p => /^[A-Z]{4}$/.test(String(p.icao || '')) && getAirportByICAO(p.icao))
        .map(p => ({ lat: p.lat, lon: p.lon }));
    return { legs, multi: !!getActiveAircraft()?.isMultiTurbine, exclusions };
}

export function evaluerSurvolsPlan(plan, sources = {}) {
    const { legs, multi, exclusions } = contexteSurvols(plan);
    return evaluerSurvolsMemo(legs, { multi, exclusions, obstacles: chargerObstacles, ...sources });
}

const _fmt = (v) => Math.round(v).toLocaleString('fr-FR');
const _marge = (ft, isFr) => ft.toLocaleString(isFr ? 'fr-FR' : 'en-US').replace(/\s/g, ' ');
const _reference = (sv) => (sv.margeObstacleFt > MARGE_OBSTACLE_AGGLO_FT ? ' (FRA.5005 c) 5))' : '');
const _classeLib = (c, isFr) => (isFr
    ? { petite: 'Petite agglomération', moyenne: 'Agglomération moyenne', grande: 'Grande agglomération' }
    : { petite: 'Small built-up area', moyenne: 'Medium built-up area', grande: 'Large built-up area' })[c];
const _legLib = (leg) => `${leg.from.icao || ''} → ${leg.to.icao || ''}`;

export function monterBranche(plan, legIdx, altFt) {
    const route = _routeCodes(plan);
    if (route.length < 2) return;
    setLegAltitude(route, legIdx, altFt);
    window.dispatchEvent(new CustomEvent('leg-alt-changed', { detail: { from: route[0], to: route[route.length - 1] } }));
}

export function etiquetteHtml(sv, leg, isFr) {
    const largeur = sv.largeurM >= 1000 ? `${(sv.largeurM / 1000).toFixed(1).replace('.', isFr ? ',' : '.')} km` : `${sv.largeurM} m`;
    const sol = sv.solFt != null ? `${isFr ? 'sol' : 'ground'} ${_fmt(sv.solFt)} ft` : (isFr ? 'relief indisponible' : 'terrain unavailable');
    return `<div class="agglo-pop zone-pop${sv.conflit ? ' conflit' : ''}" style="--zone-c:${sv.conflit ? 'var(--c-bad)' : '#9A6B1F'};">
        <div class="agglo-pop-head"><span class="agglo-pop-ico">${ICON_SVG}</span>${isFr ? 'Survol d’agglomération' : 'Built-up area overflight'}</div>
        <div class="agglo-pop-name">${escapeHtml(sv.nom || (isFr ? 'Agglomération' : 'Built-up area'))}</div>
        <div class="agglo-pop-row">${_classeLib(sv.classe, isFr)} · ${isFr ? 'largeur' : 'width'} ${largeur}</div>
        <div class="agglo-pop-row">${isFr ? 'Hauteur mini' : 'Min height'} ${sv.margeNuitSolFt ? `${_marge(sv.margeNuitSolFt, isFr)} ft (FRA.5005 c) 5))` : `${_fmt(sv.hauteurM)} m (${_fmt(sv.hauteurM * 3.28084)} ft)`} · ${sol}</div>
        ${sv.obstacleMax ? `<div class="agglo-pop-row${sv.motif === 'obstacle' ? ' agglo-pop-motif' : ''}">${isFr ? 'Obstacle le plus haut à 600 m' : 'Highest obstacle within 600 m'} : ${escapeHtml(sv.obstacleMax.type || 'obstacle')} ${_fmt(sv.obstacleMax.topFt)} ft${sv.motif === 'obstacle' ? ` → + ${_marge(sv.margeObstacleFt, isFr)} ft${_reference(sv)}` : ''}</div>` : ''}
        <div class="agglo-pop-alt">${isFr ? 'Altitude mini' : 'Min altitude'} <b>${sv.altMiniFt != null ? _fmt(sv.altMiniFt) + ' ft' : '—'}</b>
            <span>${isFr ? 'prévue' : 'planned'} ${Number.isFinite(leg.altFt) ? _fmt(leg.altFt) + ' ft' : '—'} · ${escapeHtml(_legLib(leg))}</span></div>
        <div class="agglo-pop-actions">
            ${sv.conflit ? `<button type="button" class="agglo-btn agglo-btn-climb" data-act="climb">${isFr ? 'Monter à' : 'Climb to'} ${_fmt(sv.altMiniFt)}&nbsp;ft</button>` : ''}
            <button type="button" class="agglo-btn" data-act="zoom">${isFr ? 'Voir la ville' : 'Show the town'}</button>
        </div>
        <div class="agglo-pop-note">${leg.margeFt ? `${isFr ? 'Ou contourner' : 'Or route around'}${detourNuit(true, isFr)}.` : (isFr ? 'Ou contourner à plus de 600 m des zones bâties.' : 'Or stay more than 600 m clear of built-up areas.')}</div>
    </div>`;
}

let _map = null;
let _layers = [];
let _seq = 0;
function _clear() {
    _layers.forEach(l => { try { _map?.removeLayer(l); } catch { } });
    _layers = [];
    declarerPins(_map, 'agglomerations', []);
}

function _zoomOn(sv) {
    if (!_map) return;
    const [s, w, n, e] = sv.bbox;
    _map.fitBounds([[s, w], [n, e]], { padding: [40, 40], maxZoom: 13 });
}

async function _refresh() {
    const seq = ++_seq;
    const plan = state._lastNavPlan?.plan;
    if (!_map || !plan || !document.body.classList.contains('mode-nav') || !window.__routePts) { _clear(); return; }
    let res;
    try { res = await evaluerSurvolsPlan(plan); } catch { res = null; }
    if (seq !== _seq) return;
    _clear();
    if (!res || state._lastNavPlan?.plan !== plan) return;
    const isFr = state.lang === 'fr';
    const pins = [];
    for (const sv of res.conflits) {
        const poly = L.polygon(sv.rings, {
            color: '#DC2626', weight: 1.5, opacity: 0.85, fillColor: '#FFE45C', fillOpacity: 0.45, interactive: false,
        }).addTo(_map);
        const mk = L.marker([sv.centre.lat, sv.centre.lon], {
            icon: L.divIcon({ className: 'agglo-pin', iconSize: [28, 28], iconAnchor: [14, 14], html: `<span class="agglo-pin-ico">${ICON_SVG}</span>` }),
            keyboard: false, zIndexOffset: 400,
            title: `${sv.nom} — ${isFr ? 'altitude mini' : 'min altitude'} ${_fmt(sv.altMiniFt)} ft`,
            repere: { altMiniFt: sv.altMiniFt, legIdx: sv.legIdx, monter: (altFt) => monterBranche(plan, sv.legIdx, altFt) },
        });
        mk.bindPopup(etiquetteHtml(sv, sv.leg, isFr), optionsPopupPin(_map));
        mk.on('popupopen', (e) => {
            const el = e.popup.getElement();
            el?.querySelector('[data-act="climb"]')?.addEventListener('click', () => { _map.closePopup(); monterBranche(plan, sv.legIdx, sv.altMiniFt); });
            el?.querySelector('[data-act="zoom"]')?.addEventListener('click', () => { _map.closePopup(); _zoomOn(sv); });
        });
        _layers.push(poly, mk);
        pins.push(mk);
    }
    declarerPins(_map, 'agglomerations', pins);
}

export function mountAgglomerationLayer(map) {
    if (!map || _map === map) return;
    _map = map;
    window.addEventListener('navplan-changed', _refresh);
    document.addEventListener('route-drawn', _refresh);
    document.addEventListener('fleet-changed', _refresh);
}

export function zoomOnAgglomeration(sv) { _zoomOn(sv); }

// Liste des survols sans conflit : le pilote l'ouvre ou la ferme, et elle le reste quand le plan se recalcule.
let _listeOkOuverte = null;

export async function renderAgglomerationSection(el, plan, isFr) {
    if (!el) return;
    el.innerHTML = `<div class="fp-section agglo-section">
        <div class="fp-section-title">${isFr ? 'Survol d’agglomérations' : 'Built-up areas'}</div>
        <div class="agglo-muted">${isFr ? 'Recherche des agglomérations sous la route…' : 'Looking for built-up areas under the route…'}</div></div>`;
    let res;
    try { res = await evaluerSurvolsPlan(plan); } catch { res = null; }
    if (!el.isConnected) return;
    const body = (() => {
        if (!res) return `<div class="agglo-muted">${isFr ? 'Données d’agglomérations indisponibles.' : 'Built-up area data unavailable.'}</div>`;
        const tous = res.legs.flatMap(l => l.survols.map(sv => ({ sv, leg: l })));
        if (!tous.length) return `<div class="agglo-muted">${isFr ? 'Aucune agglomération à moins de 600 m de la route.' : 'No built-up area within 600 m of the route.'}</div>`;
        const ko = tous.filter(x => x.sv.conflit);
        const nd = tous.filter(x => x.sv.solFt == null && !x.sv.conflit);
        const ok = tous.filter(x => !x.sv.conflit && x.sv.solFt != null);
        const ligne = ({ sv, leg }) => {
            const motif = sv.motif === 'obstacle'
                ? `${isFr ? 'obstacle' : 'obstacle'} ${_fmt(sv.obstacleMax.topFt)} ft + ${_marge(sv.margeObstacleFt, true)}${_reference(sv)}`
                : sv.margeNuitSolFt ? `${isFr ? 'sol' : 'ground'} ${_fmt(sv.solFt)} ft + ${_marge(sv.margeNuitSolFt, true)} (FRA.5005 c) 5))` : `${_fmt(sv.hauteurM)} m ${isFr ? 'sol' : 'AGL'}`;
            const info = `${_classeLib(sv.classe, isFr)} · ${_legLib(leg)} · ${motif} · ${isFr ? 'prévue' : 'planned'} ${Number.isFinite(leg.altFt) ? _fmt(leg.altFt) + ' ft' : '—'}`;
            return `<tr class="${sv.conflit ? 'conflit' : ''}" title="${escapeHtml(info)}">
                <td class="agglo-td-nom"><span class="agglo-nom"><span class="agglo-item-ico">${ICON_SVG}</span><span>${escapeHtml(sv.nom)}</span></span></td>
                <td class="agglo-td-alt">${sv.altMiniFt != null ? _fmt(sv.altMiniFt) + '&nbsp;ft' : '—'}</td>
                <td class="agglo-td-act">${sv.conflit ? `<button type="button" class="agglo-btn agglo-btn-climb" data-climb="${leg.idx}:${sv.altMiniFt}" aria-label="${escapeHtml((isFr ? 'Monter à ' : 'Climb to ') + _fmt(sv.altMiniFt) + ' ft — ' + sv.nom)}">${isFr ? 'Monter' : 'Climb'}</button>` : ''}</td>
                <td class="agglo-td-act"><button type="button" class="agglo-btn" data-zoom="${leg.idx}:${sv.id}" aria-label="${escapeHtml((isFr ? 'Voir sur la carte — ' : 'Show on the map — ') + sv.nom)}">${isFr ? 'Voir' : 'Show'}</button></td>
            </tr>`;
        };
        const tableau = (items) => `<table class="agglo-table">
            <thead><tr><th scope="col">${isFr ? 'Agglomération' : 'Built-up area'}</th><th scope="col">${isFr ? 'Alt. mini' : 'Min alt.'}</th><th scope="col" colspan="2"><span class="sr-only">${isFr ? 'Actions' : 'Actions'}</span></th></tr></thead>
            <tbody>${items.map(ligne).join('')}</tbody></table>`;
        const maxRequis = ko.reduce((m, x) => Math.max(m, x.sv.altMiniFt ?? 0), 0);
        return `${ko.length ? `<div class="agglo-alert"><b>${ko.length} ${isFr ? (ko.length > 1 ? 'survols sous la hauteur mini' : 'survol sous la hauteur mini') : (ko.length > 1 ? 'overflights below minimum height' : 'overflight below minimum height')}</b> — ${isFr ? 'max requis' : 'max required'} ${_fmt(maxRequis)}&nbsp;ft. ${isFr ? 'Montez ou contournez' : 'Climb or route around'}${detourNuit(plan.isNight, isFr)}.</div>${tableau(ko)}` : ''}
            ${nd.length ? `<div class="agglo-muted" style="margin-top:6px;">${isFr ? 'Relief indisponible — hauteur à vérifier :' : 'Terrain unavailable — check the height:'}</div>${tableau(nd)}` : ''}
            ${ok.length ? `<details class="agglo-ok"${(_listeOkOuverte ?? !ko.length) ? ' open' : ''}><summary>${ok.length} ${isFr ? 'survolée(s) à altitude suffisante' : 'overflown at a sufficient altitude'}</summary>${tableau(ok)}</details>` : ''}${noteAltMiniNuit(plan, isFr)}`;
    })();
    el.innerHTML = `<div class="fp-section agglo-section">
        <div class="fp-section-title">${isFr ? 'Survol d’agglomérations' : 'Built-up areas'}${getActiveAircraft()?.isMultiTurbine ? ` <span class="agglo-muted">(${isFr ? 'multi / turbine' : 'multi / turbine'})</span>` : ''}</div>
        ${body}
        <div class="agglo-attrib">${isFr ? ATTRIBUTION_FR : ATTRIBUTION_EN}</div></div>`;
    el.querySelector('details.agglo-ok')?.addEventListener('toggle', (e) => { _listeOkOuverte = e.target.open; });
    // Un seul écouteur par élément, qui lit le dernier rendu : avant, chaque rendu en ajoutait un, et « Monter »
    // montait autant de fois (audit du 06/12/2026).
    el._aggloCtx = { plan, res };
    if (el.dataset.ecouteAgglo) return;
    el.dataset.ecouteAgglo = '1';
    el.addEventListener('click', (e) => {
        const { plan, res } = el._aggloCtx || {};
        const c = e.target.closest?.('[data-climb]');
        if (c) { const [i, alt] = c.dataset.climb.split(':').map(Number); monterBranche(plan, i, alt); return; }
        const z = e.target.closest?.('[data-zoom]');
        if (z && res) {
            const [i, id] = z.dataset.zoom.split(':').map(Number);
            const sv = res.legs[i]?.survols.find(s => s.id === id);
            if (sv) { document.getElementById('regional-map')?.scrollIntoView?.({ behavior: defilement(), block: 'center' }); _zoomOn(sv); }
        }
    });
}
