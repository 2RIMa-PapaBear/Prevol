import { state, escapeHtml, defilement, I18N } from './core.js';
import { contexteSurvols, detourNuit, monterBranche, noteAltMiniNuit } from './agglomerations-ui.js';
import { evaluerObstaclesMemo, chargerObstacles, MARGE_OBSTACLE_FT, RAYON_M } from './obstacles-route.js';
import { declarerPins, optionsPopupPin } from './route-pins.js';

// Symboles de la carte OACI : obstacle (chevron pointé à la base) et éolienne (trois pales)
const ICON_OBST = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 20 12 4l6 16" fill="none" stroke="#1E3A8A" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="12" cy="18" r="2" fill="#1E3A8A"/></svg>';
const ICON_EOL = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 10.5V21" stroke="#1E3A8A" stroke-width="2" stroke-linecap="round"/><path d="M12 10.5 12.8 3M12 10.5l6.6 3.6M12 10.5l-6.6 3.6" stroke="#1E3A8A" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="10.5" r="1.8" fill="#1E3A8A"/></svg>';
const _ico = (g) => (g.eolien ? ICON_EOL : ICON_OBST);
const ATTRIBUTION_FR = 'Obstacles : base SIA (AIXM), cycle AIRAC en vigueur';
const ATTRIBUTION_EN = 'Obstacles: SIA database (AIXM), current AIRAC cycle';

export function evaluerObstaclesPlan(plan, load = chargerObstacles) {
    const { legs, exclusions } = contexteSurvols(plan);
    return evaluerObstaclesMemo(legs, { exclusions, load });
}

const _fmt = (v) => Math.round(v).toLocaleString('fr-FR');
const _legLib = (leg) => `${leg.from.icao || ''} → ${leg.to.icao || ''}`;
const _nom = (g, isFr) => (g.eolien
    ? (g.nombre > 1 ? (isFr ? `Parc éolien · ${g.nombre} éoliennes` : `Wind farm · ${g.nombre} turbines`) : (isFr ? 'Éolienne' : 'Wind turbine'))
    : (g.nombre > 1 ? `${g.type} + ${g.nombre - 1}` : g.type));
const _deNuit = (leg) => leg.margeFt !== MARGE_OBSTACLE_FT;
const _hauteur = (g, isFr) => (g.hFt ? `${isFr ? 'hauteur' : 'height'} ${_fmt(g.hFt * 0.3048)} m · ` : '');

export function etiquetteObstacleHtml(g, leg, isFr) {
    return `<div class="agglo-pop zone-pop${g.conflit ? ' conflit' : ''}" style="--zone-c:${g.conflit ? 'var(--c-bad)' : '#1E3A8A'};">
        <div class="agglo-pop-head"><span class="agglo-pop-ico">${_ico(g)}</span>${isFr ? 'Obstacle sous la route' : 'Obstacle under the route'}</div>
        <div class="agglo-pop-name">${escapeHtml(_nom(g, isFr))}</div>
        <div class="agglo-pop-row">${_hauteur(g, isFr)}${isFr ? 'sommet' : 'top'} ${_fmt(g.topFt)} ft${g.balise ? (isFr ? ' · balisé' : ' · lit') : ''} · ${isFr ? 'à' : ''} ${_fmt(g.distM)} m ${isFr ? 'de la trace' : 'from track'}</div>
        <div class="agglo-pop-alt">${isFr ? 'Altitude mini' : 'Min altitude'} <b>${_fmt(g.altMiniFt)} ft</b>
            <span>${isFr ? 'prévue' : 'planned'} ${Number.isFinite(leg.altFt) ? _fmt(leg.altFt) + ' ft' : '—'} · ${escapeHtml(_legLib(leg))}</span></div>
        <div class="agglo-pop-actions">
            ${g.conflit ? `<button type="button" class="agglo-btn agglo-btn-climb" data-act="climb">${isFr ? 'Monter à' : 'Climb to'} ${_fmt(g.altMiniFt)}&nbsp;ft</button>` : ''}
            <button type="button" class="agglo-btn" data-act="zoom">${isFr ? 'Voir' : 'Show'}</button>
        </div>
        <div class="agglo-pop-note">${_fmt(leg.margeFt)} ft ${isFr ? 'au-dessus du sommet' : 'above the top'} (${_deNuit(leg) ? 'FRA.5005 c) 5)' : 'SERA.5005 f) 2)'}), ${isFr ? 'ou contourner' : 'or route around'}${detourNuit(_deNuit(leg), isFr)}.</div>
    </div>`;
}

let _map = null;
let _layers = [];
let _seq = 0;
function _clear() {
    _layers.forEach(l => { try { _map?.removeLayer(l); } catch { } });
    _layers = [];
    declarerPins(_map, 'obstacles', []);
}

function _zoomOn(g) {
    if (!_map) return;
    const [s, w, n, e] = g.bbox;
    if (g.nombre > 1) _map.fitBounds([[s, w], [n, e]], { padding: [60, 60], maxZoom: 14 });
    else _map.setView([g.lat, g.lon], 14);
}

async function _refresh() {
    const seq = ++_seq;
    const plan = state._lastNavPlan?.plan;
    if (!_map || !plan || !document.body.classList.contains('mode-nav') || !window.__routePts) { _clear(); return; }
    let res;
    try { res = await evaluerObstaclesPlan(plan); } catch { res = null; }
    if (seq !== _seq) return;
    _clear();
    if (!res || state._lastNavPlan?.plan !== plan) return;
    const isFr = state.lang === 'fr';
    for (const g of res.conflits) {
        const mk = L.marker([g.lat, g.lon], {
            icon: L.divIcon({ className: 'agglo-pin', iconSize: [28, 28], iconAnchor: [14, 14], html: `<span class="agglo-pin-ico">${_ico(g)}</span>` }),
            keyboard: false, zIndexOffset: 400,
            title: `${_nom(g, isFr)} — ${isFr ? 'altitude mini' : 'min altitude'} ${_fmt(g.altMiniFt)} ft`,
            repere: { altMiniFt: g.altMiniFt, legIdx: g.legIdx, monter: (altFt) => monterBranche(plan, g.legIdx, altFt) },
        });
        mk.bindPopup(etiquetteObstacleHtml(g, g.leg, isFr), optionsPopupPin(_map));
        mk.on('popupopen', (e) => {
            const el = e.popup.getElement();
            el?.querySelector('[data-act="climb"]')?.addEventListener('click', () => { _map.closePopup(); monterBranche(plan, g.legIdx, g.altMiniFt); });
            el?.querySelector('[data-act="zoom"]')?.addEventListener('click', () => { _map.closePopup(); _zoomOn(g); });
        });
        _layers.push(mk);
    }
    declarerPins(_map, 'obstacles', [..._layers]);
}

export function mountObstacleRouteLayer(map) {
    if (!map || _map === map) return;
    _map = map;
    window.addEventListener('navplan-changed', _refresh);
    document.addEventListener('route-drawn', _refresh);
}

// Liste des obstacles survolés avec la marge : le pilote l'ouvre ou la ferme, et elle le reste au recalcul.
let _listeOkOuverte = null;

export async function renderObstacleSection(el, plan, isFr) {
    if (!el) return;
    const titre = isFr ? 'Obstacles sous la route' : 'Obstacles under the route';
    el.innerHTML = `<div class="fp-section agglo-section">
        <div class="fp-section-title">${titre}</div>
        <div class="agglo-muted">${isFr ? 'Recherche des obstacles sous la route…' : 'Looking for obstacles under the route…'}</div></div>`;
    let res;
    try { res = await evaluerObstaclesPlan(plan); } catch { res = null; }
    if (!el.isConnected) return;
    const body = (() => {
        if (!res) return `<div class="agglo-muted">${isFr ? 'Base d’obstacles indisponible.' : 'Obstacle database unavailable.'}</div>`;
        const tous = res.legs.flatMap(l => l.groupes.map(g => ({ g, leg: l })));
        if (!tous.length) return `<div class="agglo-muted">${isFr ? `Aucun obstacle à moins de ${RAYON_M} m de la route.` : `No obstacle within ${RAYON_M} m of the route.`}</div>`;
        const ko = tous.filter(x => x.g.conflit);
        const ok = tous.filter(x => !x.g.conflit);
        const ligne = ({ g, leg }) => `<div class="agglo-item${g.conflit ? ' conflit' : ''}">
            <span class="agglo-item-ico">${_ico(g)}</span>
            <span class="agglo-item-txt"><b>${escapeHtml(_nom(g, isFr))}</b> <span class="agglo-muted">${isFr ? 'sommet' : 'top'} ${_fmt(g.topFt)} ft · ${_fmt(g.distM)} m · ${escapeHtml(_legLib(leg))}</span><br>
                ${isFr ? 'Altitude mini' : 'Min altitude'} <b>${_fmt(g.altMiniFt)} ft</b> · ${isFr ? 'prévue' : 'planned'} ${Number.isFinite(leg.altFt) ? _fmt(leg.altFt) + ' ft' : '—'}</span>
            <span class="agglo-item-actions">
                ${g.conflit ? `<button type="button" class="agglo-btn agglo-btn-climb" data-climb="${leg.idx}:${g.altMiniFt}">${isFr ? 'Monter' : 'Climb'}</button>` : ''}
                <button type="button" class="agglo-btn" data-zoom="${leg.idx}:${g.id}" title="${isFr ? 'Voir sur la carte' : 'Show on the map'}">${isFr ? 'Voir' : 'Show'}</button>
            </span></div>`;
        const marges = [...new Set(ko.map(x => x.leg.margeFt))].sort((a, b) => a - b).map(_fmt).join(isFr ? ' ou ' : ' or ');
        const perimee = res.basePerimee ? `<div class="agglo-alert">${(isFr ? I18N.fr : I18N.en).obstBasePerimee}</div>` : '';
        return perimee + `${ko.length ? `<div class="agglo-alert"><b>${ko.length} ${isFr ? `obstacle${ko.length > 1 ? 's' : ''} à moins de ${marges} ft sous la croisière` : `obstacle${ko.length > 1 ? 's' : ''} less than ${marges} ft below cruise`}</b> — ${isFr ? 'montez ou contournez' : 'climb or route around'}${detourNuit(plan.isNight, isFr)}.</div>` : ''}
            ${ko.map(ligne).join('')}
            ${ok.length ? `<details class="agglo-ok"${(_listeOkOuverte ?? !ko.length) ? ' open' : ''}><summary>${ok.length} ${isFr ? 'survolé(s) avec la marge' : 'cleared with margin'}</summary>${ok.map(ligne).join('')}</details>` : ''}${noteAltMiniNuit(plan, isFr)}`;
    })();
    el.innerHTML = `<div class="fp-section agglo-section">
        <div class="fp-section-title">${titre} <span class="agglo-muted">(± ${RAYON_M} m)</span></div>
        ${body}
        <div class="agglo-attrib">${isFr ? ATTRIBUTION_FR : ATTRIBUTION_EN}</div></div>`;
    el.querySelector('details.agglo-ok')?.addEventListener('toggle', (e) => { _listeOkOuverte = e.target.open; });
    // Un seul écouteur par élément, qui lit le dernier rendu (audit du 06/12/2026, voir agglomerations-ui).
    el._obstaclesCtx = { plan, res };
    if (el.dataset.ecouteObstacles) return;
    el.dataset.ecouteObstacles = '1';
    el.addEventListener('click', (e) => {
        const { plan, res } = el._obstaclesCtx || {};
        const c = e.target.closest?.('[data-climb]');
        if (c) { const [i, alt] = c.dataset.climb.split(':').map(Number); monterBranche(plan, i, alt); return; }
        const z = e.target.closest?.('[data-zoom]');
        if (z && res) {
            const [i, id] = [Number(z.dataset.zoom.split(':')[0]), z.dataset.zoom.slice(z.dataset.zoom.indexOf(':') + 1)];
            const g = res.legs[i]?.groupes.find(x => x.id === id);
            if (g) { document.getElementById('regional-map')?.scrollIntoView?.({ behavior: defilement(), block: 'center' }); _zoomOn(g); }
        }
    });
}
