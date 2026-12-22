import { state, escapeHtml, I18N } from './core.js';
import { poserTraduit, surLangue } from './textes-langue.js';
import { getServiceFreq } from './freq-sia.js';
import { loadZoneFreqServices, zoneFreqInfo } from './airspace-freq.js';
import { horLabel, MAX_BASE_FT, isRdpZone } from './airspace-profile.js';
import { getCurrentNotams, getLastNotamFetchTs } from './notam.js';
import { getAzbaNotams, getAzbaReleveA, demarrerAzba, etatAzba } from './azba-source.js';
import { RDP_COLOR, ZONE_HIGHLIGHT_FILL, ZONE_ACTIVE_FILL, styleEspaceControle, espaceControleNonRepresente, _ltaHorsCarte, AIRSPACE_GROUPS, GROUPES_JAUGE, _KIND_TO_GROUP, _decodeAirspace, _decodeType, _limitFt, _limitTxt, _baseFt, plancherJaugeFt, anneauxExterieurs, premierAnneau, _rdpKey, dropZrt, _geomStats, _geomDuplicate, RDP_KINDS } from './espaces-decodage.js';
import { _ptLat, _ptLng, _prjX, _prjY, _ctrLabelNom, _ctrLabelAltDouble, _ctrLabelFreq, _reechantillonner, _sansRetour, _virageTotalDeg, _coudeMaxDeg, sivLabelEdgeAll, sivLabelScreen, _quadSurAnneau, _pointInRing } from './espaces-etiquettes.js';
import { _loadCellsGrid } from './espaces-chargement.js';
export { _expandFileItem, siaAirspacesOk, siaCoversPoint, _dropOpenAipDuplicates, _aipBelgePrioritaire, _sansOpenAipBeLu, _siaOnlyFrance, espacesIncomplets, fetchAirspacesForBbox } from './espaces-chargement.js';
export { _ctrLabelNom, _ctrLabelAltDouble, _ctrLabelFreq, _reechantillonner, _sansRetour, _virageTotalDeg, _coudeMaxDeg, sivLabelEdgeAll, sivLabelScreen, _quadSurAnneau };
export { _clipSegRect, _tmaLabelText, _ctrLabelAlt, _netTurnDeg, _isArcPts, sivLabelEdge } from './espaces-etiquettes.js';
export { RDP_COLOR, ZONE_HIGHLIGHT_FILL, ZONE_ACTIVE_FILL, styleEspaceControle, espaceControleNonRepresente, _ltaHorsCarte, AIRSPACE_GROUPS, _decodeType, _limitFt, _limitTxt, plancherJaugeFt, anneauxExterieurs, premierAnneau, _rdpKey, _geomStats, _geomDuplicate };
export { AIRSPACE_STYLE, OACI_CLASSE_STYLE, OACI_CTR_STYLE, PLANCHER_ASFC_HORS_CARTE_FT, _isZrt, _decodeIcaoClass, MARGE_FL_JAUGE_FT } from './espaces-decodage.js';
// NOTAM qui allument les zones : le dossier de la route (s'il est chargé) et l'activité RTBA nationale
// (NOTAM AZBA, quelle que soit la route), sans doublon.
function _notamsZones() {
    const dossier = getCurrentNotams();
    const azba = getAzbaNotams();
    if (!azba.length) return dossier;
    const vus = new Set(dossier.map(n => `${n.series}${n.number}/${n.year}`));
    return dossier.concat(azba.filter(n => !vus.has(`${n.series}${n.number}/${n.year}`)));
}
import { zoneActivation, zoneActiveToday, zoneActivationDetails } from './azba.js';
import { zonePPermanente, routeTraverseAnneau } from './route-zones.js';
import { placerEtiquettesRdp, nomRmzTmz, referenceRdp, altitudesRdp, zoneFaibleSuperficie, rtbaNuitSeule, RTBA_STYLE } from './rdp-etiquettes.js';
export { RTBA_STYLE };
import { FICHE_MARGE_BOUTONS_PX } from './map-vue-fiche.js';

// Points [lat, lon] du plan de vol tracé sur la carte (route-weather.js), ou null sans plan de vol.
function _routePts() {
    const pts = typeof window !== 'undefined' ? window.__routePts : null;
    return Array.isArray(pts) && pts.length >= 2 ? pts : null;
}

const MIN_ZOOM = 4;
const MAX_VIEW_CELLS = 300;

export { MAX_BASE_FT };

let _clipSeq = 0;

const _trZone = () => I18N[state.lang] || I18N.fr;

// Lever et coucher du soleil sur la zone, en minutes UTC (azba.js les attend en UTC), pour le jour de `atMs`.
export function zoneSunTimes(as, atMs = Date.now()) {
    try {
        const ring = premierAnneau(as?.geometry);
        const sc = (typeof window !== 'undefined' && window.SunCalc) || globalThis.SunCalc;
        if (ring && sc) {
            let lat = 0, lon = 0;
            const pts = ring.slice(0, 50);
            for (const [lo, la] of pts) { lat += la; lon += lo; }
            const t = sc.getTimes(new Date(atMs), lat / pts.length, lon / pts.length);
            if (t?.sunrise instanceof Date && t?.sunset instanceof Date && !isNaN(t.sunrise) && !isNaN(t.sunset)) {
                return {
                    sr: t.sunrise.getUTCHours() * 60 + t.sunrise.getUTCMinutes(),
                    ss: t.sunset.getUTCHours() * 60 + t.sunset.getUTCMinutes(),
                };
            }
        }
    } catch {   }
    return null;
}
const _soleilParZone = new WeakMap();
function _zoneSunTimes(as) {
    const jour = Math.floor(Date.now() / 86400000);
    const memo = as && typeof as === 'object' ? _soleilParZone.get(as) : null;
    if (memo && memo.jour === jour) return memo.v;
    const v = zoneSunTimes(as, Date.now());
    if (as && typeof as === 'object') _soleilParZone.set(as, { jour, v });
    return v;
}
function _activationLine(as, isFr) {
    try {
        const key = _rdpKey(as.name);
        if (!key) return '';
        const notams = _notamsZones();
        if (!notams.length) return '';

        const act = zoneActivation(key, notams, Date.now(), _zoneSunTimes(as));
        if (!act) return '';
        // Créneaux en UTC, comme dans le NOTAM : « 0730-1530 » devient « 07:30-15:30 Z ».
        const hhmm = (s) => (String(s) === 'H24' ? 'H24' : String(s).replace(/(\d{2})(\d{2})/g, '$1:$2') + ' Z');
        const ref = `${act.notam.series} ${act.notam.number}/${String(act.notam.year).slice(-2)}`;
        if (act.status === 'ACTIVE') {
            return `<span style="color:#EF4444;font-weight:700;">${isFr ? 'ACTIVE maintenant' : 'ACTIVE now'}${act.detail && act.detail !== 'H24' ? ` · ${isFr ? 'jusqu\u2019à' : 'until'} ${hhmm(act.detail.split('-')[1])}` : ''} (${escapeHtml(ref)})</span><br>`;
        }
        return `<span style="color:#F59E0B;font-weight:600;">${isFr ? 'Active aujourd\u2019hui' : 'Active today'} ${hhmm(act.detail)} (${escapeHtml(ref)})</span><br>`;
    } catch { return ''; }
}
// Fiche d'une zone citée par le dossier NOTAM (AZBA comprises), au format :
//   RTBA - R 57 [ACTIVE]
//   1800 ft AGL
//   ───────────
//   800 ft AGL
//   Active du jj/mm/aaaa hh:mm au jj/mm/aaaa hh:mm
// puis la référence NOTAM et son texte complet. Renvoie '' si aucun NOTAM en vigueur ne cite la zone.
function _limiteFiche(lim) {
    const ft = _limitFt(lim);
    if (ft == null) return '—';
    if (ft <= 0) return 'SFC';
    if (lim.ref === 'ASFC') return `${ft} ft AGL`;
    if (lim.unit === 6) return `FL${String(Math.round(ft / 100)).padStart(3, '0')}`;
    return `${ft} ft AMSL`;
}
function _remarquesAltitudeHtml(as, isFr) {
    const rq = as.remarquesAltitude;
    if (!Array.isArray(rq) || !rq.length) return '';
    return `<div class="agglo-pop-note zone-pop-rq"><b>${isFr ? 'AIP :' : 'AIP (French):'}</b> ${rq.map(escapeHtml).join('<br>')}</div>`;
}
function _gestionnaireHtml(as, isFr) {
    const g = as.gestionnaire;
    if (!g) return '';
    return `<div class="agglo-pop-note zone-pop-freq">${isFr ? 'Gestionnaire' : 'Managed by'} ${escapeHtml(g.indicatif)} ${escapeHtml(g.freq)}</div>`;
}
function _activationCard(as, isFr, { name, st, lit, freqTxt }) {
    try {
        const key = _rdpKey(as.name);
        const notams = key ? _notamsZones() : [];
        const list = zoneActivationDetails(key, notams, Date.now(), _zoneSunTimes(as));
        if (!list.length) return '';
        const p = (x) => String(x).padStart(2, '0');
        // Date et heure UTC, comme dans les NOTAM : « 23/11/2026 23:59 Z ». Une heure locale à côté portait
        // à confusion, car elle pouvait tomber le lendemain de la date affichée.
        const date = (ms) => {
            if (ms == null) return '?';
            const d = new Date(ms);
            return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} Z`;
        };
        const now = Date.now();
        const type = list.some(a => a.rtba) ? 'RTBA' : st.label;
        const periodes = [];
        for (const a of list) for (const per of a.periods) periodes.push(per);
        periodes.sort((x, y) => (x.start ?? 0) - (y.start ?? 0));
        const vues = new Set();
        const lignes = periodes.filter(per => {
            const k = `${per.start}-${per.end}`;
            if (vues.has(k)) return false;
            vues.add(k);
            return true;
        }).map(per => {
            const enCours = (per.start == null || per.start <= now) && (per.end == null || now < per.end);
            const passee = per.end != null && per.end <= now;
            return `<div class="zone-act-periode${enCours ? ' en-cours' : ''}${passee ? ' passee' : ''}">
                <span>${isFr ? 'Active du' : 'Active from'}</span><b>${date(per.start)}</b>
                <span>${isFr ? 'au' : 'to'}</span><b>${date(per.end)}</b>
            </div>`;
        }).join('');
        const notamsTxt = list.map(a => {
            const ref = `${a.notam.series} ${a.notam.number}/${String(a.notam.year).slice(-2)}`;
            return `<details class="zone-act-notam">
                <summary>NOTAM ${escapeHtml(ref)}${a.itemD ? ` · ${escapeHtml(a.itemD)}` : ''}</summary>
                ${a.itemE ? `<div class="zone-act-texte">${escapeHtml(a.itemE)}</div>` : ''}
            </details>`;
        }).join('');
        // Heures de relevé en UTC « Z », comme les créneaux NOTAM de la même fiche (audit du 06/12/2026).
        const hm = (t) => t ? new Date(t).toISOString().slice(11, 16) + 'Z' : null;
        const majDossier = list.some(a => a.source === 'dossier') ? hm(getLastNotamFetchTs()) : null;
        const majAzba = list.some(a => a.source === 'azba') ? hm(getAzbaReleveA()) : null;
        // Relevé national : NOTAM AZBA (RTBA) ou NOTAM d'activation de zones R et D de toute la France.
        const nationalRtba = list.some(a => a.source === 'azba' && a.rtba);
        const sources = [
            majAzba ? (isFr
                ? `NOTAM ${nationalRtba ? 'AZBA' : 'd’activation'} de toute la France relevés sur SOFIA à ${majAzba}`
                : `${nationalRtba ? 'AZBA' : 'activation'} NOTAMs for all of France read from SOFIA at ${majAzba}`) : null,
            list.some(a => a.source === 'dossier') ? (isFr ? `dossier NOTAM chargé${majDossier ? ` à ${majDossier}` : ''}` : `NOTAM briefing loaded${majDossier ? ` at ${majDossier}` : ''}`) : null,
        ].filter(Boolean).join(isFr ? ' et ' : ' and ');
        const pubHaut = _limiteFiche(as.upperLimit ?? as.upper);
        const pubBas = _limiteFiche(as.lowerLimit ?? as.lower);
        const limN = list.find(a => a.plafondNotam || a.plancherNotam);
        const haut = limN?.plafondNotam?.txt ?? pubHaut;
        const bas = limN?.plancherNotam?.txt ?? pubBas;
        const refN = limN ? `${limN.notam.series} ${limN.notam.number}/${String(limN.notam.year).slice(-2)}` : '';
        const noteLimites = !limN ? ''
            : (haut !== pubHaut || bas !== pubBas)
                ? (isFr ? `Limites du NOTAM ${refN}. Publiées dans l’AIP : ${pubHaut} / ${pubBas}.`
                    : `Limits from NOTAM ${refN}. Published in the AIP: ${pubHaut} / ${pubBas}.`)
                : (isFr ? `Limites confirmées par le NOTAM ${refN}.` : `Limits confirmed by NOTAM ${refN}.`);
        return `<div class="agglo-pop zone-pop zone-act-fiche${lit ? ' zone-pop-active' : ''}" style="--zone-c:${st.color};">
            <div class="agglo-pop-head"><span class="zone-pop-sw"></span>${escapeHtml(`${type} - ${name}`)}${lit ? '<span class="zone-pop-badge">ACTIVE</span>' : ''}</div>
            <div class="zone-act-limites">
                <b>${escapeHtml(haut)}</b>
                <b>${escapeHtml(bas)}</b>
            </div>
            ${noteLimites ? `<div class="agglo-pop-note">${escapeHtml(noteLimites)}</div>` : ''}
            ${_remarquesAltitudeHtml(as, isFr)}
            ${_gestionnaireHtml(as, isFr)}
            ${lignes || `<div class="agglo-pop-row">${isFr ? 'Pas d’activation prévue aujourd’hui' : 'No activation planned today'}</div>`}
            ${notamsTxt}
            ${freqTxt ? `<div class="agglo-pop-note zone-pop-freq">${freqTxt}</div>` : ''}
            <div class="agglo-pop-note">${isFr
                ? `Heures UTC (Z). D’après : ${sources}. Ne remplace pas la consultation des NOTAM, SUP AIP et cartes AZBA.`
                : `Times in UTC (Z). From: ${sources}. Does not replace checking NOTAMs, AIP SUPs and AZBA charts.`}</div>
        </div>`;
    } catch { return ''; }
}

export function _geometryToLatLngs(geometry, radiusKm = 5) {
    if (!geometry || !geometry.coordinates) return [];
    const type = geometry.type;
    const rings = [];

    if (type === 'Polygon') {

        geometry.coordinates.forEach(ring => {
            rings.push(ring.map(([lon, lat]) => [lat, lon]));
        });
    } else if (type === 'MultiPolygon') {
        geometry.coordinates.forEach(poly => {
            poly.forEach(ring => {
                rings.push(ring.map(([lon, lat]) => [lat, lon]));
            });
        });
    } else if (type === 'LineString') {

        rings.push(geometry.coordinates.map(([lon, lat]) => [lat, lon]));
    } else if (type === 'Point') {

        const [lon, lat] = geometry.coordinates;
        const ring = [];
        const R = 6378.137;
        const steps = 36;
        for (let i = 0; i <= steps; i++) {
            const brg = (i / steps) * 2 * Math.PI;
            const dLat = (radiusKm / R) * (180 / Math.PI);
            const dLon = (radiusKm / R) * (180 / Math.PI) / Math.cos(lat * Math.PI / 180);
            ring.push([lat + dLat * Math.sin(brg), lon + dLon * Math.cos(brg)]);
        }
        rings.push(ring);
    }
    return rings;
}
export { _crossSegments2D, _pZoneCrossSegments } from './zone-crosses.js';
import { _pZoneCrossSegments } from './zone-crosses.js';

let _ctrMeasure = null;
export function preparerZone(as, { isFr = true, notams = [], routePts = null, plafondFt = null, filtrageUtile = false, visible = true, activeGroups = new Set(), nowMs = Date.now() } = {}) {
    if (!isRdpZone(as.name || as.designator)) {
        const baseFt = _baseFt(as);
        if (baseFt > MAX_BASE_FT) return null;
    }
    if (/\bFIR\b|\bUIR\b/.test(String(as.name || as.designator || '').toUpperCase()) || _ltaHorsCarte(as)) return null;
    if (!as._sia && (as.type === 10 || as.type === 11 || as.type === 27)) return null;
    const kind = _decodeAirspace(as);
    if (espaceControleNonRepresente(kind.kind, as.lowerLimit ?? as.lower)) return null;
    // Jauge d'altitude de la carte : zone masquée si son plancher est au-dessus de l'altitude choisie.
    // Seuls CTR, TMA, R, P, D et TMZ/RMZ sont filtrés ; SIV, ATZ, planeurs et autres restent affichés.
    // Jauge masquée (aucun groupe filtrable coché) : aucun filtre, une zone active reste affichée.
    if (plafondFt != null && filtrageUtile && GROUPES_JAUGE.has(_KIND_TO_GROUP[kind.kind] || 'autres')
        && plancherJaugeFt(as) > plafondFt) return null;
    if (kind.kind === 'CTA') return null;
    const zoneKey = _rdpKey(as.name);
    const radiusKm = (as.radius && typeof as.radius.value === 'number') ? as.radius.value : 5;
    let rings = null;
    // Zone P active H24 traversée par le plan de vol : allumée d'office, sans NOTAM (AIP ENR 5.1).
    const pRoute = kind.kind === 'PROHIBITED' && !!routePts && zonePPermanente(as.hor)
        && (rings = _geometryToLatLngs(as.geometry, radiusKm)).some(r => routeTraverseAnneau(routePts, r));
    const lit = pRoute || (!!(zoneKey && notams.length)
        && zoneActivation(zoneKey, notams, nowMs, _zoneSunTimes(as))?.status === 'ACTIVE');
    // Une zone active (AZBA, NOTAM) s'affiche toujours, même couche Espaces ou case R · P · D décochée.
    if (!lit && !(visible && activeGroups.has(_KIND_TO_GROUP[kind.kind] || 'autres'))) return null;
    const style = styleEspaceControle(kind.kind, kind.classLetter);
    const activeToday = notams.length === 0
        || zoneActiveToday({ hor: as.hor, key: zoneKey }, notams, nowMs, _zoneSunTimes(as));
    const rtba = kind.kind === 'RESTRICTED' && !!as.rtba && lit;
    const nuitSeule = rtba && rtbaNuitSeule(as.horTxt);
    const st0 = rtba ? { ...style, lineW: RTBA_STYLE.bordPx, hachures: false, rtba: true, ...(nuitSeule ? { dashArray: RTBA_STYLE.tirets } : {}) } : style;
    const st = activeToday || nuitSeule ? st0 : { ...st0, dashArray: '8 5' };
    rings ??= _geometryToLatLngs(as.geometry, radiusKm);

    const name = as.name || as.designator || style.label;
    const lower = _limitTxt(as.lowerLimit ?? as.lower) ?? 'SFC';
    const upper = _limitTxt(as.upperLimit ?? as.upper) ?? '∞';
    const cls = kind.classLetter;

    const clsDisplay = /^[A-G]$/.test(cls) ? ` · classe ${cls}` : '';
    const freqTxt = (Array.isArray(as.frequencies) ? as.frequencies : [])
        .filter(f => f && f.value)
        .map(f => {
            const fixed = f.name ? getServiceFreq(f.name) : null;
            return `${fixed || escapeHtml(String(f.value))}${f.name ? ` ${escapeHtml(f.name)}` : ''}`;
        })
        .join('<br>');
    const tooltip = `<strong>${escapeHtml(name)}</strong><br>
                <span style="color:${st.color};font-weight:700;">${st.label}</span>${clsDisplay}<br>
                ${as.activity ? `<span style="font-style:italic;">${escapeHtml(as.activity)}</span><br>` : ''}${as.hor ? `<span style="font-style:italic;">${escapeHtml(horLabel(as.hor, isFr, as.horTxt))}</span><br>` : ''}${_activationLine(as, isFr)}${isFr ? 'Alt.' : 'Alt.'}: ${lower} → ${upper}
                ${freqTxt ? `<br><span style="font-family:'DM Mono',monospace;">${freqTxt}</span>` : ''}`;
    const activation = _activationLine(as, isFr).replace(/<br>$/, '');
    const card = _activationCard(as, isFr, { name, st, lit, freqTxt }) || `<div class="agglo-pop zone-pop" style="--zone-c:${st.color};">
                <div class="agglo-pop-head"><span class="zone-pop-sw"></span>${escapeHtml(st.label)}${clsDisplay}${pRoute ? '<span class="zone-pop-badge">ACTIVE</span>' : ''}</div>
                <div class="agglo-pop-name">${escapeHtml(name)}</div>
                ${pRoute ? `<div class="agglo-pop-row">${isFr ? 'Active H24, traversée par votre route' : 'Active H24, crossed by your route'}</div>` : ''}
                ${as.activity ? `<div class="agglo-pop-row">${escapeHtml(as.activity)}</div>` : ''}${as.hor ? `<div class="agglo-pop-row">${escapeHtml(horLabel(as.hor, isFr, as.horTxt))}</div>` : ''}${activation ? `<div class="agglo-pop-row">${activation}</div>` : ''}
                <div class="agglo-pop-alt">${isFr ? 'Plancher' : 'Floor'} <b>${escapeHtml(lower)}</b> · ${isFr ? 'plafond' : 'ceiling'} <b>${escapeHtml(upper)}</b>
                    ${activeToday ? '' : `<span>${isFr ? 'Non active aujourd’hui (NOTAM)' : 'Not active today (NOTAM)'}</span>`}</div>
                ${_remarquesAltitudeHtml(as, isFr)}
                ${_gestionnaireHtml(as, isFr)}
                ${freqTxt ? `<div class="agglo-pop-note zone-pop-freq">${freqTxt}</div>` : ''}
                ${as._be ? `<div class="agglo-pop-note">${escapeHtml(_trZone().zoneSourceBe)}</div>` : ''}
                ${as.frontiereApprochee ? `<div class="agglo-pop-note">${escapeHtml(_trZone().zoneFrontiereApprochee)}</div>` : ''}
            </div>`;
    return { kind, st, lit, pRoute, activeToday, rtba, nuitSeule, rings, name, lower, upper, cls, clsDisplay, freqTxt, tooltip, card };
}
export function createAirspaceController(map) {
    let layerGroup = L.layerGroup().addTo(map);
    let visible = false;
    // Altitude de la jauge de la carte (ft) : null = toutes les zones.
    let plafondFt = null;
    const ZONE_POPUPS = true;
    const HIGHLIGHT_FILL = ZONE_HIGHLIGHT_FILL;
    let activeGroups = new Set();
    // Jauge d'altitude : utile seulement si la couche Espaces montre au moins un groupe qu'elle filtre.
    const _ecouteursFiltrage = [];
    const _ecouteursVisible = [];
    const _filtrageUtile = () => visible && [...activeGroups].some(g => GROUPES_JAUGE.has(g));
    const _notifierFiltrage = () => { const v = _filtrageUtile(); for (const cb of _ecouteursFiltrage) cb(v); };
    let lastItems = null;
    let loaded = false;
    let controlsEl = null;
    let lastBboxKey = null;

    let highlighted = null;
    let openZonePopup = null;
    let openZonePoly = null;
    let polyMeta = new Map();
    let bandLayers = [];
    let crossLayers = [];
    let sivLabelZones = [];
    // Contours des CTR affichées : l'étiquette d'une TMA évite de préférence de s'y poser.
    let ctrRings = [];
    let sivLabelMarkers = [];
    // Références des zones R, P, D (au centre de la zone, ou juste à côté, soulignées et reliées par un trait).
    let rdpLabelZones = [];
    let rdpLabelMarkers = [];
    let rdpLabelTimer = null;
    // Une couche qui pose ou retire ses repères (activités, terrains…) : les références se replacent.
    let obs = null;
    if (typeof MutationObserver !== 'undefined') {
        obs = new MutationObserver((muts) => {
            const autre = (n) => n.nodeType === 1 && !n.classList.contains('rpd-lab-pin') && !n.classList.contains('lbl-survol');
            if (muts.some((m) => [...m.addedNodes, ...m.removedNodes].some(autre))) _planifierRdpLabels(150);
        });
        map.on?.('tooltipopen', (e) => { if (!e.tooltip?.options?.permanent) e.tooltip?.getElement?.()?.classList.add('lbl-survol'); });
        const panes = map.getPanes?.() || {};
        for (const p of [panes.markerPane, panes.tooltipPane]) if (p) obs.observe(p, { childList: true });
    }
    // Index des organismes (TWR, APP, FIS) : donne la fréquence des CTR qui n'en publient pas.
    let zoneServices = null;
    loadZoneFreqServices().then((idx) => { zoneServices = idx; _placeSivLabels(); }).catch(() => {});

    let _loadEpoch = 0;

    async function loadForBounds(bounds) {
        const epoch = ++_loadEpoch;
        let minLat = Math.floor(bounds.getSouth()), minLon = Math.floor(bounds.getWest());
        let maxLat = Math.ceil(bounds.getNorth()), maxLon = Math.ceil(bounds.getEast());
        const spanLat = maxLat - minLat, spanLon = maxLon - minLon;
        if (spanLat * spanLon > MAX_VIEW_CELLS) {
            const s = Math.sqrt(MAX_VIEW_CELLS / (spanLat * spanLon));
            const cutLat = Math.floor(spanLat * (1 - s) / 2);
            const cutLon = Math.floor(spanLon * (1 - s) / 2);
            minLat += cutLat; maxLat -= cutLat;
            minLon += cutLon; maxLon -= cutLon;
        }
        const viewKey = `${minLat}_${minLon}_${maxLat}_${maxLon}`;
        if (viewKey === lastBboxKey && loaded) return;
        const { items: fileItems } = await _loadCellsGrid(minLat, minLon, maxLat, maxLon);
        if (epoch !== _loadEpoch) return;
        lastBboxKey = viewKey; loaded = true;

        const byId = new Map();
        const absorb = (items) => {
            for (const it of (items || [])) byId.set(it._id ?? JSON.stringify(it.name) + byId.size, it);
        };
        absorb(fileItems);
        if (byId.size) {
            lastItems = dropZrt([...byId.values()]);
            _render(lastItems);
        }
    }
    const ZOOM_BAND_SCALE = { 7: 0.5, 8: 0.7, 9: 0.85, 10: 0.9 };
    function _bandWidth(bandW) {
        const z = map.getZoom();
        const f = z <= 6 ? 0 : (ZOOM_BAND_SCALE[z] ?? 1);
        return f ? bandW * f : 0;
    }
    function _clipBandInside(band, ring) {
        const el = band._path;
        if (!el || !el.ownerSVGElement) return;
        const svg = el.ownerSVGElement;
        const NS = 'http://www.w3.org/2000/svg';
        let defs = svg.querySelector('defs');
        if (!defs) { defs = document.createElementNS(NS, 'defs'); svg.insertBefore(defs, svg.firstChild); }
        const cp = document.createElementNS(NS, 'clipPath');
        cp.id = 'oaci-band-clip-' + (++_clipSeq);
        const p = document.createElementNS(NS, 'path');
        cp.appendChild(p);
        defs.appendChild(cp);
        el.setAttribute('clip-path', 'url(#' + cp.id + ')');
        band._oaciClipEl = cp;
        band._oaciClipPath = p;
        _syncClipD(band);
    }

    function _syncClipD(band) {
        if (!band?._oaciClipPath || !band._path) return;
        const d = band._path.getAttribute('d');
        if (d) band._oaciClipPath.setAttribute('d', d);
    }

    function updateBands() {
        bandLayers.forEach(b => {
            const w = _bandWidth(b.bandW);
            if (w) b.poly.setStyle({ weight: w, opacity: b.opacity ?? 0.5 });
            else b.poly.setStyle({ opacity: 0 });
            _syncClipD(b.poly);
        });
    }
    // Zones R, P, D : bande intérieure rayée de traits à 45° sur l'écran, quelle que soit
    // l'orientation de la limite (motif SVG en coordonnées écran, sans rotation par segment).
    // Largeur 8,5 px à zoom 11 et plus (bande des anciens traits obliques), réduite aux petits zooms.
    const HACHURE_BAND_W = 17;
    // Pas des rayures : 30 % de traits de plus qu'au pas de 5 px.
    const HACHURE_PAS = 5 / 1.3, HACHURE_TRAIT = 1.2;
    function _hachureUrl(svg, color, quadrillage = false) {
        const id = 'oaci-hachure-' + (quadrillage ? 'q-' : '') + String(color).replace(/[^0-9a-z]/gi, '');
        if (!svg.querySelector('#' + id)) {
            const NS = 'http://www.w3.org/2000/svg';
            let defs = svg.querySelector('defs');
            if (!defs) { defs = document.createElementNS(NS, 'defs'); svg.insertBefore(defs, svg.firstChild); }
            const pat = document.createElementNS(NS, 'pattern');
            pat.id = id;
            pat.setAttribute('patternUnits', 'userSpaceOnUse');
            pat.setAttribute('width', HACHURE_PAS);
            pat.setAttribute('height', HACHURE_PAS);
            pat.setAttribute('patternTransform', 'rotate(45)');
            const r = document.createElementNS(NS, 'rect');
            r.setAttribute('width', HACHURE_TRAIT);
            r.setAttribute('height', HACHURE_PAS);
            r.setAttribute('fill', color);
            pat.appendChild(r);
            if (quadrillage) {
                const h = document.createElementNS(NS, 'rect');
                h.setAttribute('width', HACHURE_PAS);
                h.setAttribute('height', HACHURE_TRAIT);
                h.setAttribute('fill', color);
                pat.appendChild(h);
            }
            defs.appendChild(pat);
        }
        return `url(#${id})`;
    }
    function _rtbaUrl(svg, color) {
        const id = 'oaci-rtba-' + String(color).replace(/[^0-9a-z]/gi, '');
        if (!svg.querySelector('#' + id)) {
            const NS = 'http://www.w3.org/2000/svg';
            let defs = svg.querySelector('defs');
            if (!defs) { defs = document.createElementNS(NS, 'defs'); svg.insertBefore(defs, svg.firstChild); }
            const pat = document.createElementNS(NS, 'pattern');
            pat.id = id;
            pat.setAttribute('patternUnits', 'userSpaceOnUse');
            pat.setAttribute('width', RTBA_STYLE.pas);
            pat.setAttribute('height', RTBA_STYLE.pas);
            pat.setAttribute('patternTransform', 'rotate(45)');
            const r = document.createElementNS(NS, 'rect');
            r.setAttribute('width', RTBA_STYLE.trait);
            r.setAttribute('height', RTBA_STYLE.pas);
            r.setAttribute('fill', color);
            pat.appendChild(r);
            defs.appendChild(pat);
        }
        return `url(#${id})`;
    }
    const P_CROSS_PX = { size: 12, spacing: 12 * Math.SQRT1_2, inset: 12 * Math.SQRT1_2 / 2 + 0.3, weight: 1.2 };
    function _crossSpec() {
        const z = map.getZoom();
        const f = z <= 6 ? 0 : (ZOOM_BAND_SCALE[z] ?? 1);
        if (!f) return null;
        const mpp = 156543.03392 * Math.cos(map.getCenter().lat * Math.PI / 180) / 2 ** z;
        return {
            size: P_CROSS_PX.size * f * mpp,
            spacing: P_CROSS_PX.spacing * f * mpp,
            inset: P_CROSS_PX.inset * f * mpp,
        };
    }
    function updateCrosses() {
        const spec = _crossSpec();
        for (const c of crossLayers) {
            if (spec) {
                c.poly.setLatLngs(_pZoneCrossSegments(c.ring, spec, c.slash));
                c.poly.setStyle({ opacity: 0.95 });
            } else {
                c.poly.setStyle({ opacity: 0 });
            }
        }
    }

    function _render(items) {
        bandLayers.forEach(b => { b.poly?._oaciClipEl?.remove(); });
        layerGroup.clearLayers();
        polyMeta.clear();
        bandLayers = [];
        crossLayers = [];
        sivLabelZones = [];
        ctrRings = [];
        sivLabelMarkers = [];
        rdpLabelZones = [];
        rdpLabelMarkers = [];
        highlighted = null;
        if (!Array.isArray(items)) return;

        const isFr = state.lang === 'fr';
        let count = 0;
        const litPolys = [];
        const notams = _notamsZones();
        const routePts = _routePts();
        const ringSigs = new Set();
        const ringSig = ring => ring.map(pt => pt[0].toFixed(4) + ',' + pt[1].toFixed(4)).join(';');

        const filtrageUtile = _filtrageUtile();
        items.forEach(as => {
            const z = preparerZone(as, { isFr, notams, routePts, plafondFt, filtrageUtile, visible, activeGroups });
            if (!z) return;
            const { kind, st, lit, pRoute, activeToday, rtba, nuitSeule, rings, name, lower, upper, cls, freqTxt, tooltip, card } = z;
            let sivLabelDone = false;
            rings.forEach((ring, ringIdx) => {
                if (ring.length < 2) return;
                const sig = ringSig(ring);
                if (kind.kind === 'SIV' && ringSigs.has(sig)) return;
                ringSigs.add(sig);
                const finalDash = activeToday ? st.dashArray : (st.dashArray || '8 5');
                const croix = RDP_KINDS.has(kind.kind) && zoneFaibleSuperficie(ring);
                if (st.bandW && activeToday) {
                    const w = _bandWidth(st.bandW || 12);
                    if (w) {
                        const band = L.polygon(ring, {
                            stroke: true, color: st.bande || st.color, weight: w,
                            opacity: st.bandeOpacite ?? 0.5,
                            fill: false, interactive: false,
                            lineCap: 'butt', lineJoin: 'round',
                        });
                        layerGroup.addLayer(band);
                        _clipBandInside(band, ring);
                        bandLayers.push({ poly: band, bandW: st.bandW || 12, opacity: st.bandeOpacite ?? 0.5 });
                    }
                }
                if (st.rtba && !croix) {
                    if (nuitSeule) layerGroup.addLayer(L.polygon(ring, { stroke: true, color: RTBA_STYLE.rose, weight: RTBA_STYLE.bordPx, fill: false, interactive: false }));
                    const fond = L.polygon(ring, { stroke: false, fill: true, fillColor: st.color, fillOpacity: RTBA_STYLE.opacite, interactive: false });
                    layerGroup.addLayer(fond);
                    const svg = fond._path?.ownerSVGElement;
                    if (svg) fond.setStyle({ fillColor: _rtbaUrl(svg, st.color) });
                    else layerGroup.removeLayer(fond);
                }
                if (croix) {
                    let la = 0, lo = 0;
                    for (const [a, b] of ring) { la += a; lo += b; }
                    const c = L.marker([la / ring.length, lo / ring.length], {
                        icon: L.divIcon({ className: 'zone-croix', iconSize: [18, 18], iconAnchor: [9, 9],
                            html: `<svg width="18" height="18" viewBox="0 0 18 18"><path d="M9 1V17M1 9H17" stroke="${st.color}" stroke-width="2.6"/></svg>` }),
                        keyboard: false, zIndexOffset: 400,
                    });
                    c.bindTooltip(tooltip, { direction: 'top' });
                    layerGroup.addLayer(c);
                } else if (st.hachures) {
                    const band = L.polygon(ring, {
                        stroke: true, color: st.color, weight: _bandWidth(HACHURE_BAND_W),
                        opacity: _bandWidth(HACHURE_BAND_W) ? 0.95 : 0,
                        fill: false, interactive: false,
                        lineCap: 'butt', lineJoin: 'miter',
                    });
                    layerGroup.addLayer(band);
                    const svg = band._path?.ownerSVGElement;
                    if (svg) {
                        band.setStyle({ color: _hachureUrl(svg, st.color, !!st.quadrillage) });
                        _clipBandInside(band, ring);
                        bandLayers.push({ poly: band, bandW: HACHURE_BAND_W, opacity: 0.95 });
                    } else {
                        layerGroup.removeLayer(band);
                    }
                } else if (st.crosses || st.slashes) {
                    const slash = !!st.slashes;
                    const spec = _crossSpec();
                    const xl = L.polyline(spec ? _pZoneCrossSegments(ring, spec, slash) : [], {
                        color: st.color, weight: P_CROSS_PX.weight,
                        opacity: spec ? 0.95 : 0,
                        interactive: false, lineCap: 'butt',
                    });
                    layerGroup.addLayer(xl);
                    crossLayers.push({ poly: xl, ring, slash });
                }
                const poly = L.polygon(ring, {
                    color: st.line || st.color,
                    weight: st.lineW || st.weight,
                    ...(croix ? { opacity: 0 } : {}),
                    fillColor: st.color,
                    fillOpacity: lit ? ZONE_ACTIVE_FILL : 0,
                    dashArray: finalDash,
                    interactive: true,
                    ...(lit ? { weight: (st.lineW || st.weight) + 1.5, className: 'zone-allumee' } : {}),
                });
                if (lit) litPolys.push(poly);

                poly.bindTooltip(tooltip, { sticky: true, direction: 'top' });
                // Pas d'info-bulle de survol par-dessus l'étiquette ouverte
                poly.on('tooltipopen', () => { if (openZonePopup) poly.closeTooltip(); });

                poly.on('click', (e) => {
                    L.DomEvent.stopPropagation(e);
                    _highlightPoly(poly);
                    poly.closeTooltip();
                    if (!ZONE_POPUPS) return;
                    const latlng = e.latlng;
                    if (openZonePoly === poly && openZonePopup) {
                        map.closePopup(openZonePopup);
                        return;
                    }
                    let stacked = _findStackedAt(latlng.lat, latlng.lng);
                    if (!stacked.length) stacked = [{ poly, ...(polyMeta.get(poly) || {}) }];
                    if (stacked.length) {
                        _showStackPopup(latlng, stacked, isFr, poly);
                    }
                });

                polyMeta.set(poly, {
                    ring, style: st, tooltip, card, lit,

                    summary: `${st.label} — ${escapeHtml(name)} (${lower} → ${upper})`,
                });
                layerGroup.addLayer(poly);
                count++;
                if (kind.kind === 'CTR' && ring.length >= 3) ctrRings.push(ring);
                if (RDP_KINDS.has(kind.kind) && ring.length >= 3) {
                    const ref = referenceRdp(name);
                    if (ref) rdpLabelZones.push({
                        nom: ref, ring: croix ? _carreAutour(ring) : ring, color: st.color,
                        lignes: [{ t: ref, nom: true, ...(rtba ? { rtba: true } : {}) }, ...altitudesRdp(as.lowerLimit ?? as.lower, as.upperLimit ?? as.upper, as.altitudeMax, as.gestionnaire, { plancher2: as.lowerLimit2, plafond2: as.upperLimit2 })],
                    });
                }
                if (kind.kind === 'ATZ' && ring.length >= 3) rdpLabelZones.push({
                    nom: 'ATZ', sig, ring, color: st.color,
                    lignes: [{ t: 'ATZ', nom: true, couleur: st.color }, ...altitudesRdp(as.lowerLimit ?? as.lower, as.upperLimit ?? as.upper).map((l) => ({ ...l, couleur: st.color }))],
                });
                // Légende SCAN OACI 2026 : RMZ, TMZ et RMZ-TMZ (même contour) désignées par leur type, avec leur nom et leurs limites.
                if ((kind.kind === 'RMZ' || kind.kind === 'TMZ') && ring.length >= 3) {
                    const deja = rdpLabelZones.find((z) => z.sig === sig && (z.nom === 'RMZ' || z.nom === 'TMZ'));
                    if (deja && deja.nom !== kind.kind) { deja.nom = 'RMZ-TMZ'; deja.lignes = [{ t: nomRmzTmz(deja.nomZone, 'RMZ-TMZ'), nom: true, couleur: st.color }, ...deja.lignes.slice(1)]; }
                    else if (!deja) rdpLabelZones.push({
                        nom: kind.kind, nomZone: name, sig, ring, color: st.color,
                        lignes: [{ t: nomRmzTmz(name, kind.kind), nom: true, couleur: st.color }, ...altitudesRdp(as.lowerLimit ?? as.lower, as.upperLimit ?? as.upper).map((l) => ({ ...l, couleur: st.color }))],
                    });
                }
                if ((kind.kind === 'SIV' || kind.kind === 'CTR' || kind.kind === 'TMA') && !sivLabelDone && ring.length >= 3) {
                    sivLabelDone = true;
                    // CTR, TMA et SIV : même étiquette (classe, nom, fréquence) et altitudes le long de la limite.
                    sivLabelZones.push({
                        ring, type: 'CTR', as, color: st.color, bandW: activeToday ? st.bandW : 0,
                        cls: /^[A-G]$/.test(cls || '') ? cls : null,
                        espace: kind.kind, nom: _ctrLabelNom(name, kind.kind),
                    });
                    // Altitudes : seconde étiquette, mêmes règles, ailleurs sur la limite.
                    sivLabelZones.push({
                        ring, type: 'CTR', alt: true, espace: kind.kind, as, color: st.color, bandW: activeToday ? st.bandW : 0,
                        cls: null, fq: null, nom: _ctrLabelAltDouble(as, lower, upper),
                    });
                }
            });
        });

        // Comme sur la carte AZBA du SIA : une zone active reste visible même sous une zone inactive.
        for (const p of litPolys) p.bringToFront();
        litSig = _litSignature(items);
        _placeSivLabels();
        _planifierRdpLabels();

        if (controlsEl) {
            const badge = controlsEl.querySelector('.airspace-count');
            if (badge) {
                badge.textContent = visible && count > 0 ? `${count}` : '';
                badge.style.display = visible && count > 0 ? 'inline-block' : 'none';
            }
        }
    }
    // Les autres couches (terrains, activités, radiophares) se redessinent avec un léger délai après un
    // déplacement : les références R, P, D se posent après elles, pour éviter leurs textes et symboles.
    function _planifierRdpLabels(delai = 350) {
        clearTimeout(rdpLabelTimer);
        rdpLabelTimer = setTimeout(() => requestAnimationFrame(_placeRdpLabels), delai);
    }
    function _carreAutour(ring) {
        let la = 0, lo = 0;
        for (const [a, b] of ring) { la += a; lo += b; }
        la /= ring.length; lo /= ring.length;
        const d = 1 / 600, e = d / Math.cos(la * Math.PI / 180);
        return [[la - d, lo - e], [la - d, lo + e], [la + d, lo + e], [la + d, lo - e]];
    }
    function _placeRdpLabels() {
        for (const m of rdpLabelMarkers) layerGroup.removeLayer(m);
        rdpLabelMarkers = [];
        if (!rdpLabelZones.length || map.getZoom() < 9 || !map.hasLayer(layerGroup)) return;
        const cont = map.getContainer();
        const cr = cont.getBoundingClientRect();
        const sz = map.getSize();
        if (!sz.x || !sz.y) return;
        // Textes et symboles déjà affichés : marqueurs et étiquettes de toutes les couches.
        const occupes = [];
        const panes = map.getPanes();
        for (const [nom, pane] of Object.entries(panes)) {
            if (/^(mapPane|tilePane|overlayPane|shadowPane|popupPane)$/.test(nom)) continue;
            // Calques qui en contiennent d'autres (rotatePane, norotatePane) : leurs enfants sont lus à part.
            if (pane.querySelector('.leaflet-pane')) continue;
            for (const el of pane.children) {
                if (el.classList.contains('rpd-lab-pin') || el.classList.contains('lbl-masque') || el.classList.contains('lbl-survol')) continue;
                // Dessins vectoriels (contours, bandes, traits) : ce ne sont ni des textes ni des symboles.
                if (el.tagName === 'svg' || el.tagName === 'CANVAS') continue;
                for (const e of [el, ...el.querySelectorAll('*')]) {
                    if (e.classList?.contains('lbl-masque')) continue;
                    const r = e.getBoundingClientRect();
                    if (!r.width || !r.height || r.width > sz.x * 0.6 || r.height > sz.y * 0.6) continue;
                    occupes.push({ x: r.left - cr.left, y: r.top - cr.top, w: r.width, h: r.height });
                }
            }
        }
        const ctx = (_placeRdpLabels._ctx ??= document.createElement('canvas').getContext('2d'));
        ctx.font = "700 12px 'DM Sans', 'DM Sans Repli', Verdana, sans-serif";
        const LIGNE = 14, PAD = 3, BARRE_RDP_PX = 38, ECART_SOUS_BLOCS_PX = 8;
        const tw = (t) => ctx.measureText(t).width;
        const sousBlocsDe = (blocs) => {
            const sous = [];
            for (const l of blocs) {
                if (l.nom || !sous.length) sous.push([]);
                sous[sous.length - 1].push(l);
            }
            return sous;
        };
        const partsRtba = (b) => ({
            alt: b.filter((l) => l.altMax),
            frac: b.filter((l) => !l.nom && !l.altMax && !l.freq && !l.indicatif),
            reste: b.filter((l) => l.freq || l.indicatif),
        });
        const mesure = (lignes, blocs = []) => {
            const cadre = blocs.some((b) => b.freq);
            const sous = sousBlocsDe(blocs.length ? blocs : lignes.map((t) => ({ t })));
            let w = 0, h = 0;
            for (const b of sous) {
                if (b[0].rtba) {
                    const { alt, frac, reste } = partsRtba(b);
                    const wf = Math.max(BARRE_RDP_PX, ...frac.map((l) => tw(l.t)));
                    w = Math.max(w, ...alt.map((l) => tw(l.t)), tw(b[0].t) + 4 + wf, ...reste.map((l) => tw(l.t)));
                    h += (alt.length + Math.max(1, frac.length) + reste.length) * LIGNE;
                } else {
                    w = Math.max(w, b.some((l) => l.barre || l.souligne) ? BARRE_RDP_PX : 0, ...b.map((l) => tw(l.t)));
                    h += b.length * LIGNE;
                }
            }
            return { w: Math.ceil(w) + 2 * PAD + (cadre ? 14 : 0), h: h + 2 + (sous.length - 1) * ECART_SOUS_BLOCS_PX };
        };
        const zones = rdpLabelZones.map((z) => ({ nom: z.nom, lignes: z.lignes, pts: z.ring.map(([la, lo]) => map.latLngToContainerPoint([la, lo])) }));
        const vue = { x0: FICHE_MARGE_BOUTONS_PX, y0: 4, x1: sz.x - FICHE_MARGE_BOUTONS_PX, y1: sz.y - 4 };
        const cadre = { x0: 0, y0: 0, x1: sz.x, y1: sz.y };
        const poses = placerEtiquettesRdp(zones, { vue, cadre, occupes, mesure, marge: 3, bande: _bandWidth(HACHURE_BAND_W) / 2 });
        for (const p of poses) {
            const trait = p.trait
                ? `<svg class="rpd-lab-trait" width="1" height="1" style="--rpd-trait:${p.blocs[0]?.couleur || RDP_COLOR}"><line x1="${(p.trait.x1 - p.x).toFixed(1)}" y1="${(p.trait.y1 - p.y).toFixed(1)}" x2="${(p.trait.x2 - p.x).toFixed(1)}" y2="${(p.trait.y2 - p.y).toFixed(1)}"/><circle cx="${(p.trait.x2 - p.x).toFixed(1)}" cy="${(p.trait.y2 - p.y).toFixed(1)}" r="2.6"/></svg>`
                : '';
            const sousBlocs = [];
            for (const l of p.blocs) {
                if (l.nom || !sousBlocs.length) sousBlocs.push([]);
                sousBlocs[sousBlocs.length - 1].push(l);
            }
            const ligneHtml = (l) => `<span class="${[l.nom ? 'rpd-nom' : '', l.souligne ? 'rpd-souligne' : '', l.barre ? 'rpd-barre' : '', l.altMax ? 'rpd-altmax' : '', l.freq ? 'rpd-freq' : '', l.indicatif ? 'rpd-indicatif' : ''].filter(Boolean).join(' ')}">${escapeHtml(l.t)}</span>`;
            const sousBlocHtml = (b) => {
                if (b[0].rtba) {
                    const { alt, frac, reste } = partsRtba(b);
                    const r = reste.some((l) => l.freq) ? `<div class="rpd-cadre">${reste.map(ligneHtml).join('')}</div>` : reste.map(ligneHtml).join('');
                    return `<div class="rpd-sous">${alt.map(ligneHtml).join('')}<div class="rpd-rtba-l">${ligneHtml(b[0])}<div class="rpd-rtba-frac">${frac.map(ligneHtml).join('')}</div></div>${r}</div>`;
                }
                const f = b.findIndex((l) => l.freq);
                if (f < 0) return `<div class="rpd-sous">${b.map(ligneHtml).join('')}</div>`;
                return `<div class="rpd-sous"><div class="rpd-cadre">${b.slice(0, f + 1).map(ligneHtml).join('')}</div>${b.slice(f + 1).map(ligneHtml).join('')}</div>`;
            };
            const html = `<div class="rpd-lab" style="color:${p.blocs[0]?.couleur || RDP_COLOR};width:${p.w}px;height:${p.h}px;line-height:${LIGNE}px;gap:${ECART_SOUS_BLOCS_PX}px;">`
                + sousBlocs.map(sousBlocHtml).join('')
                + `</div>${trait}`;
            const m = L.marker(map.containerPointToLatLng([p.x, p.y]), {
                icon: L.divIcon({ className: 'rpd-lab-pin', iconSize: [0, 0], iconAnchor: [0, 0], html }),
                interactive: false, keyboard: false, zIndexOffset: 1100,
            });
            layerGroup.addLayer(m);
            rdpLabelMarkers.push(m);
        }
    }
    let sivLabelRaf = 0;
    function _placeSivLabels() {
        if (typeof requestAnimationFrame !== 'function') { _placeSivLabelsMaintenant(); return; }
        if (sivLabelRaf) return;
        sivLabelRaf = requestAnimationFrame(() => { sivLabelRaf = 0; _placeSivLabelsMaintenant(); });
    }
    function _placeSivLabelsMaintenant() {
        for (const m of sivLabelMarkers) layerGroup.removeLayer(m);
        sivLabelMarkers = [];
        if (!sivLabelZones.length || map.getZoom() < 9) return;
        const ctr = map.getCenter();
        const b = map.getBounds();
        const halfLon = (_prjX(b.getEast()) - _prjX(b.getWest())) / 2;
        const halfLat = (_prjY(b.getNorth()) - _prjY(b.getSouth())) / 2;
        const VIEW = { rx: 1.2 * halfLon, ry: 1.2 * halfLat };
        const centerPt = map.latLngToContainerPoint(ctr);
        const cands = [];
        for (const z of sivLabelZones) {
            const edges = sivLabelEdgeAll(z.ring, ctr, VIEW, z.type === 'CTR' ? 8 : 4);
            if (!edges.length) continue;
            let sc = null, pt = null;
            for (const e of edges) {
                sc = sivLabelScreen(
                    map.latLngToLayerPoint([e.alat, e.alng]),
                    map.latLngToLayerPoint([e.blat, e.blng]),
                    map.latLngToLayerPoint([e.clat, e.clng]),
                );
                pt = map.latLngToContainerPoint([e.mlat, e.mlng]);
                break;
            }
            if (!sc || !pt) continue;
            cands.push({
                z, edges, sc0: sc, pt0: pt,
                dCenter: Math.hypot(pt.x - centerPt.x, pt.y - centerPt.y),
            });
        }
        // Les altitudes des CTR se placent après les noms, pour prendre une autre portion de la limite.
        cands.sort((a, c) => (!!a.z.alt - !!c.z.alt) || a.dCenter - c.dCenter);
        for (const z of sivLabelZones) {
            if (z.type !== 'CTR' || z.alt || z.fq) continue;
            const fi = zoneFreqInfo(z.as, z.espace || 'CTR', zoneServices);
            z.fq = fi ? _ctrLabelFreq(fi.freq, z.as.hor) : null;
        }
        const labelHtml = (z, deg, ty) => {
            if (z.type === 'CTR') {
                return `<div class="siv-lab tma-lab ctr-lab" style="color:${z.color}; transform: rotate(${deg.toFixed(1)}deg) translate(-50%, ${ty}px);">`
                    + `<span>${z.cls ? `<b class="ctr-cls" style="background:${z.color}">${z.cls}</b> ` : ''}${escapeHtml(z.nom)}</span>`
                    + (z.fq ? `<span class="tma-lab-lim">${escapeHtml(z.fq)}</span>` : '')
                    + `</div>`;
            }
            return `<div class="siv-lab" style="transform: rotate(${deg.toFixed(1)}deg) translate(-50%, ${ty}px);">`
                + `<span>${escapeHtml(z.nom)}${z.fq ? ` <span class="siv-lab-f">(${escapeHtml(z.fq)})</span>` : ''}</span>`
                + `<span class="siv-lab-lim">${escapeHtml(z.lower)} → ${escapeHtml(z.upper)}</span>`
                + `</div>`;
        };
        let _arcUid = 0;
        // Points écran de la limite autour du point d'ancrage, sur half px de part et d'autre,
        // orientés pour que le texte se lise de gauche à droite.
        const arcChain = (z, e, t, half) => {
            const n = z.ring.length;
            let idx = -1;
            for (let i = 0; i < n; i++) {
                const a = z.ring[i], b = z.ring[(i + 1) % n];
                if (_ptLat(a) === e.alat && _ptLng(a) === e.alng
                    && _ptLat(b) === e.blat && _ptLng(b) === e.blng) { idx = i; break; }
            }
            if (idx < 0) return null;
            const P = z.ring.map(p => map.latLngToContainerPoint([_ptLat(p), _ptLng(p)]));
            const anchorPx = map.latLngToContainerPoint([
                e.alat + t * (e.blat - e.alat), e.alng + t * (e.blng - e.alng),
            ]);
            const walk = (startIdx, dir) => {
                const pts = [];
                let need = half, i = startIdx, cur = anchorPx, guard = 0;
                while (need > 0 && guard++ <= n) {
                    const p = P[i];
                    const d = Math.hypot(p.x - cur.x, p.y - cur.y);
                    if (d <= need) {
                        pts.push(p);
                        need -= d; cur = p; i = (i + dir + n) % n;
                    } else {
                        const r = need / d;
                        pts.push({ x: cur.x + (p.x - cur.x) * r, y: cur.y + (p.y - cur.y) * r });
                        need = 0;
                    }
                }
                return pts;
            };
            const back = walk(idx, -1).reverse();
            const fwd = walk((idx + 1) % n, 1);
            const chain = [...back, anchorPx, ...fwd];
            if (chain.length < 2) return null;
            const c0 = chain[0], c1 = chain[chain.length - 1];
            const head = Math.atan2(c1.y - c0.y, c1.x - c0.x) * 180 / Math.PI;
            if (head > 90 || head < -90) chain.reverse();
            return chain;
        };
        // Étiquette de CTR ou de TMA collée à l'intérieur de la limite et qui en suit le tracé :
        // classe en lettre blanche sur carré plein (couleur de la CTR), nom, puis fréquence centrée dessous.
        const ctrArcIcon = (z, e, t, side, W) => {
            const brut = arcChain(z, e, t, (W + 16) / 2);
            if (!brut) return null;
            const fin = _reechantillonner(brut, 3);
            const chain = fin.map((p, j) => {
                const a = Math.max(0, j - 3), b = Math.min(fin.length - 1, j + 3);
                let x = 0, y = 0;
                for (let i = a; i <= b; i++) { x += fin[i].x; y += fin[i].y; }
                return { x: x / (b - a + 1), y: y / (b - a + 1) };
            });
            const down = chain.map((p, j) => {
                const a = chain[Math.max(0, j - 4)], b = chain[Math.min(chain.length - 1, j + 4)];
                const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
                return { x: -dy / l, y: dx / l };
            });
            const at = (y) => _sansRetour(chain.map((p, j) => ({ x: p.x + down[j].x * y, y: p.y + down[j].y * y })), down);
            const len = (pts) => pts.reduce((s, p, j) => j ? s + Math.hypot(p.x - pts[j - 1].x, p.y - pts[j - 1].y) : 0, 0);
            // Carré de classe comme sur la carte OACI (lettre blanche maigre). Au zoom 9, tout est réduit d'un cinquième.
            const k = map.getZoom() <= 9 ? 0.8 : 1;
            const BOX = 18 * k, BOXW = 16 * k, F1 = 12 * k, LH = 14 * k, FC = 15 * k, F2 = 12 * k;
            // Le nom touche toujours la limite, décalé de la bande bleue intérieure ; la fréquence est plus à l'intérieur.
            // side > 0 : l'intérieur est sous le texte ; sinon au-dessus.
            const band = (z.bandW ? _bandWidth(z.bandW) / 2 : 0) + 1;
            const yBox = side > 0 ? band + BOX / 2 : -band - BOX / 2;
            const yName = yBox + 4 * k, yFreq = side > 0 ? yName + LH : yName - LH;
            const lBox = at(yBox), lName = at(yName), lFreq = at(yFreq);
            for (const line of [lBox, lFreq]) {
                for (const q of [line[0], line[Math.floor(line.length / 2)], line[line.length - 1]]) {
                    const ll = map.containerPointToLatLng(q);
                    if (!_pointInRing(ll.lat, ll.lng, z.ring)) return null;
                }
            }
            const ctx = (_ctrMeasure ??= document.createElement('canvas').getContext('2d'));
            ctx.font = `700 ${F1}px 'DM Sans', 'DM Sans Repli', Verdana, sans-serif`;
            const nameW = ctx.measureText(z.nom).width;
            const L1 = len(lName), Lb = len(lBox);
            const boxW = z.cls ? BOXW + 4 * k : 0;
            if (L1 < boxW + nameW || _virageTotalDeg(lName) > 110 || _coudeMaxDeg(lName, 4) > 50) return null;
            if (z.fq) {
                ctx.font = `700 ${F2}px 'DM Mono', monospace`;
                const fqW = ctx.measureText(z.fq).width;
                const milieu = Math.max(0, (L1 - boxW - nameW) / 2) + (boxW + nameW) / 2;
                if (milieu - fqW / 2 < 0 || milieu + fqW / 2 > len(lFreq)) return null;
            }
            const s0 = Math.max(0, (L1 - boxW - nameW) / 2);
            const fm = (s0 + BOXW / 2) / (L1 || 1);
            const m = 12;
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (const p of [...lBox, ...lFreq]) { x0 = Math.min(x0, p.x - m); y0 = Math.min(y0, p.y - m); x1 = Math.max(x1, p.x + m); y1 = Math.max(y1, p.y + m); }
            const w = Math.ceil(x1 - x0), h = Math.ceil(y1 - y0);
            const to = (pts) => pts.map((p, j) => `${j ? 'L' : 'M'}${(p.x - x0).toFixed(1)},${(p.y - y0).toFixed(1)}`).join('');
            const uid = 'ctrArc' + (++_arcUid);
            const tl = map.containerPointToLatLng({ x: x0, y: y0 });
            const boxStart = Math.max(0, fm * Lb - BOXW / 2);
            // Emprise réelle : bande entre le haut et le bas du bloc de texte, marge comprise, découpée
            // en quadrilatères le long de la limite.
            const M = 4;
            const yHaut = Math.min(yBox - BOX / 2, yName - F1, z.fq ? yFreq - F2 : Infinity) - M;
            const yBas = Math.max(yBox + BOX / 2, yName + 4 * k, z.fq ? yFreq + 4 * k : -Infinity) + M;
            const lH = at(yHaut), lB = at(yBas);
            const forme = [];
            for (let j = 0; j + 1 < chain.length; j++) forme.push([lH[j], lH[j + 1], lB[j + 1], lB[j]]);
            return {
                forme,
                tl: [tl.lat, tl.lng],
                icon: L.divIcon({
                    className: 'siv-lab-pin',
                    iconSize: [w, h], iconAnchor: [0, 0],
                    html: `<svg class="tma-arc ctr-arc" data-espace="${z.espace}" style="color:${z.color}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
                        + `<path id="${uid}1" d="${to(lName)}" fill="none"/>`
                        + `<path id="${uid}2" d="${to(lFreq)}" fill="none"/>`
                        + (z.cls
                            ? `<path id="${uid}3" d="${to(lBox)}" fill="none" stroke="${z.color}" stroke-width="${BOX}" stroke-linecap="butt"`
                                + ` stroke-dasharray="0 ${boxStart.toFixed(1)} ${BOXW} 100000"/>`
                                + `<text class="ctr-cls-t" dy="${(5.3 * k).toFixed(1)}" style="font-size:${FC}px; font-weight:400; fill:#fff; stroke:none"><textPath href="#${uid}3" startOffset="${(fm * Lb).toFixed(1)}" text-anchor="middle">${z.cls}</textPath></text>`                            : '')
                        + `<text class="t1" style="font-size:${F1}px"><textPath href="#${uid}1" startOffset="${(s0 + boxW).toFixed(1)}">${escapeHtml(z.nom)}</textPath></text>`
                        + (z.fq ? `<text class="t2" style="font-size:${F2}px"><textPath href="#${uid}2" startOffset="${(s0 + (boxW + nameW) / 2).toFixed(1)}" text-anchor="middle">${escapeHtml(z.fq)}</textPath></text>` : '')
                        + `</svg>`,
                }),
            };
        };
        const placed = [];
        // Emprise (rectangle tourné, marge comprise) de chaque étiquette posée : une étiquette n'en
        // chevauche jamais une autre ; sans place libre, elle n'est pas affichée.
        const placedPolys = [];
        const MARGE_ETIQ = 4;
        const _sepAxe = (A, B) => {
            for (const P of [A, B]) {
                for (let i = 0; i < P.length; i++) {
                    const p1 = P[i], p2 = P[(i + 1) % P.length];
                    const nx = p1.y - p2.y, ny = p2.x - p1.x;
                    let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
                    for (const q of A) { const d = q.x * nx + q.y * ny; aMin = Math.min(aMin, d); aMax = Math.max(aMax, d); }
                    for (const q of B) { const d = q.x * nx + q.y * ny; bMin = Math.min(bMin, d); bMax = Math.max(bMax, d); }
                    if (aMax < bMin || bMax < aMin) return true;
                }
            }
            return false;
        };
        // Une forme est une liste de polygones convexes : rectangle tourné, ou suite de quadrilatères
        // le long de la limite pour une étiquette qui en suit le tracé.
        // Étiquettes des terrains affichées (rectangles écran) : à éviter de préférence.
        const contRect = map.getContainer().getBoundingClientRect();
        const etiqTerrains = [...map.getContainer().querySelectorAll('.oaci-label .oaci-in')]
            .map((el) => el.getBoundingClientRect())
            .filter((r) => r.width > 0 && r.height > 0)
            .map((r) => {
                const x0 = r.left - contRect.left, y0 = r.top - contRect.top;
                return [{ x: x0, y: y0 }, { x: x0 + r.width, y: y0 }, { x: x0 + r.width, y: y0 + r.height }, { x: x0, y: y0 + r.height }];
            });
        let _ctrEcran = null;
        const ctrEcran = () => (_ctrEcran ??= ctrRings.map((r) => r.map(([la, lo]) => map.latLngToContainerPoint([la, lo]))));
        const surTerrain = (poly) => etiqTerrains.some((p) => !_sepAxe(poly, p));
        const chevauche = (forme) => placedPolys.some(f => f.some(p => forme.some(q => !_sepAxe(q, p))));
        for (const c of cands) {
            const first = c.edges[0];
            c.lab = L.marker([first.mlat, first.mlng], {
                icon: L.divIcon({
                    className: 'siv-lab-pin', iconSize: [0, 0],
                    html: labelHtml(c.z, c.sc0.angle, c.sc0.side > 0 ? 5 : -(5 + 35)),
                }),
                interactive: false,
                keyboard: false,
                zIndexOffset: 1200,
            });
            layerGroup.addLayer(c.lab);
            sivLabelMarkers.push(c.lab);
        }
        for (const c of cands) {
            try {
                const el = c.lab.getElement()?.querySelector('.siv-lab');
                c.W = el ? el.offsetWidth : (c.z.nom.length * 8 + 46);
                c.H = el ? el.offsetHeight : 34;
            } catch { c.W = c.z.nom.length * 8 + 46; c.H = 34; }
        }
        for (const c of cands) {
            const z = c.z;
            const lab = c.lab;
            try {
            const W = c.W;
            const H = c.H;
            let pick = null;
            const sz = map.getSize();
            const routeSegs = (Array.isArray(window.__routePts) ? window.__routePts : [])
                .map(p => map.latLngToContainerPoint(p));
            const segs = [];
            for (let i = 0; i + 1 < routeSegs.length; i++) segs.push([routeSegs[i], routeSegs[i + 1]]);
            const distSeg = (px, py, a, b) => {
                const dx = b.x - a.x, dy = b.y - a.y;
                const l2 = dx * dx + dy * dy || 1;
                const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2));
                return Math.hypot(px - a.x - t * dx, py - a.y - t * dy);
            };
            const touchesRoute = (px, py) => segs.some(([a, b]) => distSeg(px, py, a, b) <= 12);
            const estTma = z.espace === 'TMA';
            const badness = (c) => c.out + c.frame + c.route + c.ctr + c.apt;
            const better = (a, b) => !b || badness(a) < badness(b)
                || (badness(a) === badness(b) && a.route < b.route)
                || (badness(a) === badness(b) && a.route === b.route && a.frame < b.frame)
                || (badness(a) === badness(b) && a.route === b.route && a.frame === b.frame && a.k < b.k)
                || (badness(a) === badness(b) && a.route === b.route && a.frame === b.frame && a.k === b.k && a.gap > b.gap);
            // Si l'emprise réelle du texte dessiné (limite courbe, angle franchi) touche une étiquette
            // déjà posée, la position est rejetée et la recherche reprend.
            const rejets = new Set();
            let arc = null;
            // Position valable mais posée sur un nom de terrain : gardée en secours si rien de mieux.
            let secours = null;
            for (let essai = 0; essai < 20; essai++) {
            pick = null; arc = null;
            search: for (let k = 0; k < c.edges.length; k++) {
                const e = c.edges[k];
                const sc2 = sivLabelScreen(
                    map.latLngToLayerPoint([e.alat, e.alng]),
                    map.latLngToLayerPoint([e.blat, e.blng]),
                    map.latLngToLayerPoint([e.clat, e.clng]),
                );
                if (!sc2) continue;
                const ty = sc2.side > 0 ? 5 : -(5 + H);
                const th = sc2.angle * Math.PI / 180, cos = Math.cos(th), sin = Math.sin(th);
                const pinAt = (t) => {
                    const lat = e.alat + t * (e.blat - e.alat);
                    const lng = e.alng + t * (e.blng - e.alng);
                    const p = map.latLngToContainerPoint([lat, lng]);
                    return { lat, lng, x: p.x, y: p.y };
                };
                const cornersOut = (pin) => {
                    let out = 0, frame = 0, route = 0, ctr = 0;
                    for (const [x, y] of [[0, 0], [W, 0], [W, H], [0, H], [W / 2, H / 2]]) {
                        const lx = x - W / 2, ly = y + ty;
                        const px = pin.x + lx * cos - ly * sin;
                        const py = pin.y + lx * sin + ly * cos;
                        if (px < 0 || px > sz.x || py < 0 || py > sz.y) frame++;
                        const ll = map.containerPointToLatLng({ x: px, y: py });
                        if (!_pointInRing(ll.lat, ll.lng, z.ring)) out++;
                        if (segs.length && touchesRoute(px, py)) route++;
                        if (estTma && ctrRings.some((r) => _pointInRing(ll.lat, ll.lng, r))) ctr++;
                    }
                    return { out, frame, route, ctr };
                };
                const emprise = (pin) => [[-MARGE_ETIQ, -MARGE_ETIQ], [W + MARGE_ETIQ, -MARGE_ETIQ],
                    [W + MARGE_ETIQ, H + MARGE_ETIQ], [-MARGE_ETIQ, H + MARGE_ETIQ]].map(([x, y]) => {
                    const lx = x - W / 2, ly = y + ty;
                    return { x: pin.x + lx * cos - ly * sin, y: pin.y + lx * sin + ly * cos };
                });
                const tGrid = [...new Set([0, 0.05, -0.05, 0.1, -0.1, 0.15, -0.15, 0.2, -0.2, 0.25, -0.25,
                    0.3, -0.3, 0.35, -0.35, 0.4, -0.4, 0.45, -0.45]
                    .map(o => Math.min(0.96, Math.max(0.04, e.mt + o))))];
                for (const t of tGrid) {
                    const pin = pinAt(t);
                    const poly = emprise(pin);
                    if (rejets.has(k + ':' + t) || chevauche([poly])) continue;
                    const { out, frame, route, ctr } = cornersOut(pin);
                    // Une étiquette de TMA (nom ou altitudes) posée sur une CTR prêterait à confusion : exclue.
                    if (ctr) continue;
                    const apt = surTerrain(poly) ? 2 : 0;
                    const gap = placed.length
                        ? Math.min(...placed.map(p => Math.hypot(p.x - pin.x, p.y - pin.y)))
                        : Infinity;
                    const base = { k, t, out, frame, route, ctr, apt, gap, pin, poly: [poly], deg: sc2.angle, ty, edge: e, side: sc2.side };
                    if (out === 0 && frame === 0 && route === 0 && ctr === 0 && apt === 0 && gap >= 150) { pick = base; break search; }
                    if (better(base, pick)) pick = base;
                }
            }
            if (!pick || pick.frame >= 3) break;
            if (z.type !== 'CTR') break;
            arc = ctrArcIcon(z, pick.edge, pick.t, pick.side, W);
            // Texte qui ne tient pas à l'intérieur de la limite : autre position (jamais d'étiquette encadrée).
            // Test exact : un quadrilatère du texte (marge comprise) coupe le contour d'une CTR, ou l'un contient l'autre.
            const surCtr = estTma && arc && ctrRings.length && arc.forme.some((q) => ctrEcran().some((r) => _quadSurAnneau(q, r)));
            if (arc && !surCtr && !chevauche(arc.forme)) {
                if (!arc.forme.some(surTerrain)) break;
                secours ??= { pick, arc };
            }
            rejets.add(pick.k + ':' + pick.t);
            pick = null;
            }
            if ((!pick || pick.frame >= 3) && secours) ({ pick, arc } = secours);
            if (!pick || pick.frame >= 3 || (z.type === 'CTR' && !arc)) {
                layerGroup.removeLayer(lab);
                sivLabelMarkers.splice(sivLabelMarkers.indexOf(lab), 1);
                continue;
            }
            lab.setLatLng([pick.pin.lat, pick.pin.lng]);
            lab.setIcon(L.divIcon({ className: 'siv-lab-pin', iconSize: [0, 0], html: labelHtml(z, pick.deg, pick.ty) }));
            if (arc) {
                lab.setLatLng(arc.tl);
                lab.setIcon(arc.icon);
            }
            placed.push(pick.pin);
            placedPolys.push(arc ? arc.forme : pick.poly);
            } catch (err) {
                console.error('étiquette SIV', z.nom, ':', err?.message || err);
            }
        }
    }

    function _highlightPoly(poly) {
        if (highlighted === poly) return;
        _unhighlight();
        poly.bringToFront();
        const st = (polyMeta.get(poly) || {}).style || {};
        // Zone sélectionnée : aplat translucide de sa couleur de bordure
        const lit = (polyMeta.get(poly) || {}).lit;
        poly.setStyle({ weight: (st.lineW || st.weight || 2) + 2.5, fillColor: st.color, fillOpacity: lit ? ZONE_ACTIVE_FILL : HIGHLIGHT_FILL });
        highlighted = poly;
    }

    function _unhighlight() {
        if (highlighted && polyMeta.has(highlighted)) {
            const m = polyMeta.get(highlighted);
            const w = m.style.lineW || m.style.weight;
            highlighted.setStyle({ color: m.style.line || m.style.color, weight: m.lit ? w + 1.5 : w, fillOpacity: m.lit ? ZONE_ACTIVE_FILL : 0 });
        }
        highlighted = null;
    }

    function _findStackedAt(lat, lng) {
        const found = [];
        polyMeta.forEach((m, poly) => {
            if (_pointInRing(lat, lng, m.ring)) {
                found.push({ poly, ...m });
            }
        });
        return found;
    }

    // Fiche de zone placée au-dessus, au-dessous, à droite ou à gauche du point cliqué : du côté où elle cache
    // le moins d'icônes de la carte (terrains, radiophares, activités…) sans sortir du cadre ; pointe vers le point.
    function _placerFicheZone(popup, latlng) {
        const el = popup.getElement();
        const wrap = el?.querySelector('.leaflet-popup-content-wrapper');
        if (!wrap) return;
        const COTES = ['haut', 'bas', 'droite', 'gauche'];
        el.classList.remove(...COTES.map((c) => 'zone-pop-' + c));
        popup.options.offset = L.point(0, 7);
        popup.options.autoPan = false;
        popup.update();
        const r0 = wrap.getBoundingClientRect();
        const cadre = map.getContainer().getBoundingClientRect();
        const cp = map.latLngToContainerPoint(latlng);
        const px = cadre.left + cp.x, py = cadre.top + cp.y;
        const W = r0.width, H = r0.height;
        const d = Math.max(8, py - r0.bottom);
        const icones = [...map.getPane('markerPane').children]
            .map((m) => m.getBoundingClientRect())
            .filter((r) => r.width > 0 && r.height > 0);
        const cands = {
            haut: { dx: 0, dy: 0, r: { left: px - W / 2, top: py - d - H } },
            bas: { dx: 0, dy: H + 2 * d, r: { left: px - W / 2, top: py + d } },
            droite: { dx: W / 2 + d, dy: H / 2 + d, r: { left: px + d, top: py - H / 2 } },
            gauche: { dx: -(W / 2 + d), dy: H / 2 + d, r: { left: px - d - W, top: py - H / 2 } },
        };
        let choix = 'haut', mini = Infinity;
        for (const c of COTES) {
            const { left, top } = cands[c].r;
            const right = left + W, bottom = top + H;
            let score = 0;
            for (const i of icones) {
                if (i.left < right && i.right > left && i.top < bottom && i.bottom > top) score++;
            }
            // Fiche qui sort de la carte : à éviter (la carte devrait défiler pour la montrer).
            // Côtés gauche et droit : colonnes de boutons de la carte (FICHE_MARGE_BOUTONS_PX, map-vue-fiche.js).
            const deborde = Math.max(0, cadre.left + 50 - left) + Math.max(0, right - cadre.right + 50)
                + Math.max(0, cadre.top + 4 - top) + Math.max(0, bottom - cadre.bottom + 4);
            score += deborde > 0 ? 100 + deborde / 10 : 0;
            if (score < mini) { mini = score; choix = c; }
        }
        el.classList.add('zone-pop-' + choix);
        popup.options.offset = L.point(cands[choix].dx, 7 + cands[choix].dy);
        popup.options.autoPan = true;
        popup.update();
    }

    // Étiquette de la zone cliquée (même gabarit que les obstacles) ; les autres zones
    // superposées au point cliqué sont listées dessous et deviennent la zone affichée au clic.
    function _showStackPopup(latlng, stacked, isFr, fromPoly = null) {
        let cur = Math.max(0, stacked.findIndex(s => s.poly === fromPoly));
        const html = () => `${stacked[cur].card || stacked[cur].tooltip}${stacked.length > 1 ? `
            <div class="airspace-stack zone-pop-stack">
                <div class="airspace-stack-title">${isFr ? `Aussi à cet endroit (${stacked.length - 1})` : `Also here (${stacked.length - 1})`}</div>
                ${stacked.map((s, i) => (i === cur ? '' : `
                    <div class="airspace-stack-item" data-idx="${i}">
                        <span class="airspace-dot" style="background:${s.style.color};"></span>
                        <span class="airspace-stack-name">${s.summary}</span>
                    </div>`)).join('')}
            </div>` : ''}`;
        const popup = L.popup({ className: 'agglo-popup', maxWidth: 320, closeButton: true, autoPan: false })
            .setLatLng(latlng)
            .setContent(html())
            .openOn(map);
        openZonePopup = popup; openZonePoly = fromPoly;
        _placerFicheZone(popup, latlng);

        const bind = () => {
            popup.getElement()?.querySelectorAll('.airspace-stack-item').forEach(el => {
                el.addEventListener('click', (ev) => {
                    L.DomEvent.stopPropagation(ev);
                    const target = stacked[parseInt(el.dataset.idx, 10)];
                    if (!target) return;
                    cur = stacked.indexOf(target);
                    _highlightPoly(target.poly);
                    openZonePoly = target.poly;
                    popup.setContent(html());
                    _placerFicheZone(popup, latlng);
                    bind();
                });
            });
        };
        bind();
    }

    // La couche reste sur la carte : couche Espaces masquée, elle ne dessine que les zones actives.
    function toggle(on) {
        visible = on;
        _notifierFiltrage();
        for (const cb of _ecouteursVisible) cb(visible);
        if (!map.hasLayer(layerGroup)) layerGroup.addTo(map);
        if (!loaded) loadForBounds(map.getBounds());
        else if (lastItems) _render(lastItems);
        if (controlsEl) {
            const btn = controlsEl.querySelector('.precip-toggle-airspaces');
            if (btn) {
                btn.classList.toggle('active', visible);
                btn.setAttribute('aria-pressed', String(visible));
            }
        }
    }

    function mountControls(el) {
        controlsEl = el;

        let btn = el.querySelector('.precip-toggle-airspaces');
        if (!btn) {
            const group = document.createElement('div');
            group.className = 'precip-control-group';
            poserTraduit(group, (isFr) => `
                <button class="precip-toggle precip-toggle-airspaces" aria-pressed="false" title="${isFr ? 'Espaces aériens (CTR, TMA, classes...)' : 'Airspaces (CTR, TMA, classes...)'}">
                    <i data-lucide="hexagon" style="width:14px;height:14px;"></i>
                    <span>${isFr ? 'Espaces' : 'Airspaces'}</span>
                    <span class="airspace-count" style="display:none; font-size:11px; background:rgb(var(--rgb-ciel) / 0.2); color:var(--c-info); padding:0 5px; border-radius:8px; margin-left:2px; font-weight:700;"></span>
                </button>
            `);
            el.appendChild(group);
            btn = group.querySelector('.precip-toggle-airspaces');
            btn.addEventListener('click', () => toggle(!visible));
            if (window.lucide) window.lucide.createIcons({ root: el });
        }
    }

    function onMapMove() {
        updateBands();
        updateCrosses();
        if ((visible || _notamsZones().length || _routePts()) && map.getZoom() >= MIN_ZOOM) {
            loadForBounds(map.getBounds());
        }
        _placeSivLabels();
        _planifierRdpLabels();
    }

    function onMapClick() {
        _unhighlight();
        map.closePopup();
    }

    map.on('moveend', onMapMove);
    map.on('zoomend', onMapMove);
    map.on('click', onMapClick);
    map.on('popupclose', (e) => {
        if (e.popup !== openZonePopup) return;
        // Ouvrir l'étiquette d'une autre zone ferme celle-ci : ne pas éteindre la nouvelle sélection
        if (highlighted === openZonePoly) _unhighlight();
        openZonePopup = null; openZonePoly = null;
    });
    // Dossier NOTAM ou relevé AZBA arrivé : redessiner, ou charger les zones si la couche Espaces
    // n'a jamais été ouverte (les zones actives s'affichent sans elle).
    // Relevé AZBA en échec ou de plus de 12 h : la carte le dit, pour qu'aucune zone RTBA allumée ne passe
    // pour un RTBA inactif (audit du 06/12/2026, P2-12).
    let azbaEl = null;
    function _majEtatAzba() {
        const etat = etatAzba();
        const host = map.getContainer?.();
        if (!host || etat === 'ok' || etat === 'attente') { azbaEl?.remove(); azbaEl = null; return; }
        if (!azbaEl) {
            azbaEl = document.createElement('div');
            azbaEl.className = 'azba-etat';
            azbaEl.setAttribute('role', 'status');
            host.appendChild(azbaEl);
        }
        const tr = I18N[state.lang] || I18N.fr;
        const d = new Date(getAzbaReleveA());
        const h = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}Z`;
        azbaEl.textContent = etat === 'ancien' ? tr.azbaAncien.replace('{h}', h) : tr.azbaAbsent;
    }
    const onNotamReady = () => {
        _majEtatAzba();
        if (loaded && lastItems) _render(lastItems);
        else if (_notamsZones().length && map.getZoom() >= MIN_ZOOM) loadForBounds(map.getBounds());
    };
    document.addEventListener('notam-dossier-ready', onNotamReady);
    surLangue(onNotamReady);
    // Plan de vol tracé, modifié ou effacé : les zones P traversées s'allument ou s'éteignent.
    const onRouteDrawn = () => {
        if (loaded && lastItems) _render(lastItems);
        else if (_routePts() && map.getZoom() >= MIN_ZOOM) loadForBounds(map.getBounds());
    };
    document.addEventListener('route-drawn', onRouteDrawn);
    // Activité RTBA nationale : relevée dès que la carte existe, puis toutes les 30 min.
    document.addEventListener('azba-updated', onNotamReady);
    demarrerAzba();

    // Une zone s'allume ou s'éteint à l'heure de son créneau : contrôle chaque minute,
    // nouveau rendu seulement si l'ensemble des zones actives a changé.
    let litSig = '';
    function _litSignature(items) {
        const notams = _notamsZones();
        if (!notams.length || !Array.isArray(items)) return '';
        const now = Date.now();
        const keys = [];
        for (const as of items) {
            const k = _rdpKey(as.name);
            if (k && zoneActivation(k, notams, now, _zoneSunTimes(as))?.status === 'ACTIVE') keys.push(k);
        }
        return keys.sort().join(',');
    }
    const litTimer = setInterval(() => {
        _majEtatAzba();
        if (!loaded || !lastItems) return;
        if (_litSignature(lastItems) !== litSig) _render(lastItems);
    }, 60 * 1000);

    function setGroup(g, on) {
        if (!AIRSPACE_GROUPS[g]) return;
        if (on) activeGroups.add(g); else activeGroups.delete(g);
        _notifierFiltrage();
        if (lastItems) _render(lastItems);
    }
    function getGroups() {
        const out = {};
        for (const g of Object.keys(AIRSPACE_GROUPS)) out[g] = activeGroups.has(g);
        return out;
    }

    return {
        mountControls,
        setGroup,
        getGroups,
        loadForBounds,
        toggle,
        // Masque les zones dont le plancher est au-dessus de ft (null : plus de filtre).
        setPlafond(ft) {
            const v = Number.isFinite(ft) ? ft : null;
            if (v === plafondFt) return;
            plafondFt = v;
            if (lastItems) _render(lastItems);
        },
        // cb(utile) : appelé quand la jauge d'altitude devient utile ou inutile, et tout de suite.
        onFiltrage(cb) { _ecouteursFiltrage.push(cb); cb(_filtrageUtile()); },
        onVisible(cb) { _ecouteursVisible.push(cb); cb(visible); },
        get visible() { return visible; },
        destroy() {
            map.off('moveend', onMapMove);
            map.off('zoomend', onMapMove);
            map.off('click', onMapClick);
            document.removeEventListener('notam-dossier-ready', onNotamReady);
            document.removeEventListener('route-drawn', onRouteDrawn);
            document.removeEventListener('azba-updated', onNotamReady);
            clearInterval(litTimer);
            // Observateur des volets et minuterie des références R/P/D libérés (audit du 06/12/2026).
            obs?.disconnect(); obs = null;
            clearTimeout(rdpLabelTimer);
            azbaEl?.remove(); azbaEl = null;
            map.removeLayer(layerGroup);
            layerGroup = null;
            controlsEl = null;
            highlighted = null;
            polyMeta.clear();
            bandLayers = [];
            crossLayers = [];
        },
    };
}
