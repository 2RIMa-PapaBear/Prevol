import { state, I18N, fetchAvecRelais, memoGet, escapeHtml, bboxAwc } from './core.js';
import { metarVisiCeilingHund } from './vfr-minima.js';
import { getAirportByICAO } from './ui-module.js';
import { parseVisiToMeters, CAT_COLORS, getFlightCategory } from './core.js';
import { greatCircleDistanceNm, trueCourseDeg } from './flight-planner.js';
import { getDeclinationForIcao } from './magvar.js';
import { _distToSegmentNm } from './alternates.js';
import { legAltitudesFor, setLegAltitude } from './leg-altitudes.js';
import { etiquetteHtml, boutonEtiquette, CLASSE_POPUP } from './etiquette.js';

let _routeLayer = null;
let _routeMarkers = [];
let _waypointMarkers = [];
let _routeChevrons = [];
let _lastFitKey = null;
let _wpActionsBound = false;
let _legLabelMarkers = [];
let _lastMap = null;
let _lastRoutePoints = [];
let _diversionLayers = [];
export function diversionSegment(routePoints, diversionIcao, coordsOf) {
    const code = String(diversionIcao || '').toUpperCase();
    if (!code || !Array.isArray(routePoints) || routePoints.length < 2) return null;
    const dest = routePoints[routePoints.length - 1];
    if (String(dest[2] || '').toUpperCase() === code) return null;
    const c = coordsOf(code);
    if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lon)) return null;
    return { from: [dest[0], dest[1]], to: [c.lat, c.lon], destIcao: String(dest[2] || '').toUpperCase(), icao: code };
}
function _clearDiversion(map) {
    _diversionLayers.forEach(l => { try { (map || _lastMap)?.removeLayer(l); } catch { } });
    _diversionLayers = [];
}
function _drawDiversion(map, routePoints) {
    _clearDiversion(map);
    if (!map || !document.body.classList.contains('mode-nav')) return;
    const seg = diversionSegment(routePoints, state.diversionIcao, (code) => {
        const apt = getAirportByICAO(code);
        const memo = memoGet(code);
        const lat = memo?.lat ?? apt?.lat ?? null;
        const lon = memo?.lon ?? apt?.lon ?? null;
        return (lat != null && lon != null) ? { lat, lon } : null;
    });
    if (!seg) return;
    const isFr = state.lang === 'fr';
    const div = state._lastNavPlan?.plan?.fuel?.diversion;
    const info = (div && String(div.icao).toUpperCase() === seg.icao) ? div : null;
    const parts = [`${isFr ? 'Dégagement' : 'Alternate'} ${seg.icao}`];
    if (info?.distNm != null) parts.push(`${Math.round(info.distNm)} NM`);
    if (info?.magHeading != null) parts.push(`${String(info.magHeading).padStart(3, '0')}°`);
    if (info?.timeMin != null) parts.push(`${info.timeMin} min`);
    if (info?.fuelL != null) parts.push(`${info.fuelL} L`);
    const line = L.polyline([seg.from, seg.to], {
        color: '#F59E0B', weight: 3, opacity: 0.95, dashArray: '8,7', lineCap: 'round', interactive: false,
    }).addTo(map);
    const mid = [(seg.from[0] + seg.to[0]) / 2, (seg.from[1] + seg.to[1]) / 2];
    const lbl = L.marker(mid, {
        icon: L.divIcon({ className: 'diversion-lbl-pin', iconSize: [0, 0], html: `<span class="diversion-lbl">${escapeHtml(parts.join(' · '))}</span>` }),
        interactive: false, keyboard: false, zIndexOffset: -300,
    }).addTo(map);
    _diversionLayers = [line, lbl];
}
if (typeof document !== 'undefined') {
    document.addEventListener('diversion-changed', () => { if (_lastMap && _routeLayer) _drawDiversion(_lastMap, _lastRoutePoints); });
}
export function waypointLabelHtml(text, delAttrs, title) {
    const attrs = Object.entries(delAttrs || {})
        .map(([k, v]) => `${k}="${escapeHtml(String(v))}"`).join(' ');
    return `<span class="wp-lbl-txt">${escapeHtml(text)}</span>` +
        `<button type="button" class="wp-del-x" ${attrs} title="${escapeHtml(title || '')}" aria-label="${escapeHtml(title || '')}">×</button>`;
}
if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
        const btn = e.target?.closest?.('.wp-del-x[data-icao]');
        if (!btn) return;
        e.stopPropagation();
        document.dispatchEvent(new CustomEvent('remove-waypoint', { detail: { icao: btn.dataset.icao } }));
    });
}

export async function showRouteWeather(map, fromIcao, toIcao, opts = {}) {
    const seqLoop = Array.isArray(state.route) ? state.route : [];
    const boucle = String(fromIcao || '').toUpperCase() === String(toIcao || '').toUpperCase()
        && seqLoop.length >= 3
        && String(seqLoop[0]).toUpperCase() === String(fromIcao).toUpperCase()
        && String(seqLoop[seqLoop.length - 1]).toUpperCase() === String(toIcao).toUpperCase();
    if (!map || !fromIcao || !toIcao || (fromIcao === toIcao && !boucle)) {
        _clearRoute(map);
        return;
    }

    const fromApt = getAirportByICAO(fromIcao);
    const toApt = getAirportByICAO(toIcao);
    const fromMemo = memoGet(fromIcao);
    const toMemo = memoGet(toIcao);

    const fromLat = fromMemo?.lat ?? fromApt?.lat ?? null;
    const fromLon = fromMemo?.lon ?? fromApt?.lon ?? null;
    const toLat = toMemo?.lat ?? toApt?.lat ?? null;
    const toLon = toMemo?.lon ?? toApt?.lon ?? null;

    if (fromLat == null || toLat == null) {
        _clearRoute(map);
        return;
    }

    _clearRoute(map);
    const seq = Array.isArray(state.route) ? state.route : [];
    const route = (seq.length >= 3
        && String(seq[0]).toUpperCase() === fromIcao.toUpperCase()
        && String(seq[seq.length - 1]).toUpperCase() === toIcao.toUpperCase())
        ? seq : [fromIcao, toIcao];
    const routePoints = [];
    for (const icao of route) {
        if (!icao) continue;
        const apt = getAirportByICAO(icao);
        const memo = memoGet(icao);
        const lat = memo?.lat ?? apt?.lat ?? null;
        const lon = memo?.lon ?? apt?.lon ?? null;
        if (lat != null && lon != null) routePoints.push([lat, lon, icao]);
    }
    if (routePoints.length < 2) { _clearRoute(map); return; }
    _routeLayer = L.polyline(routePoints.map(p => [p[0], p[1]]), {
        color: '#E6007E',
        weight: 4.5,
        opacity: 1,
    }).addTo(map);
    window.__routePts = routePoints.map(p => [p[0], p[1]]);
    document.dispatchEvent(new CustomEvent('route-drawn'));
    const _toRad = Math.PI / 180;
    const CHEV_SPACING_NM = 10, CHEV_EXCL_NM = 2.5;
    const distNm = (lat1, lon1, lat2, lon2) => Math.hypot(
        (lat2 - lat1) * 60,
        (lon2 - lon1) * 60 * Math.cos((lat1 + lat2) / 2 * _toRad),
    );
    _routeChevrons = [];
    for (let i = 0; i + 1 < routePoints.length; i++) {
        const a = routePoints[i], b = routePoints[i + 1];
        const lenNm = distNm(a[0], a[1], b[0], b[1]);
        if (lenNm < CHEV_SPACING_NM + CHEV_EXCL_NM) continue;
        const pa = map.latLngToLayerPoint([a[0], a[1]]);
        const pb = map.latLngToLayerPoint([b[0], b[1]]);
        const deg = Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180 / Math.PI;
        for (let d = CHEV_SPACING_NM; d <= lenNm - CHEV_EXCL_NM; d += CHEV_SPACING_NM) {
            const f = d / lenNm;
            const clat = a[0] + (b[0] - a[0]) * f;
            const clon = a[1] + (b[1] - a[1]) * f;
            if (routePoints.some(w => distNm(clat, clon, w[0], w[1]) < CHEV_EXCL_NM)) continue;
            _routeChevrons.push(L.marker([clat, clon], {
                icon: L.divIcon({
                    className: 'route-chev-pin',
                    iconSize: [0, 0],
                    html: `<svg class="route-chev" style="transform: rotate(${deg.toFixed(1)}deg);" width="14" height="10" viewBox="0 0 14 10"><path d="M3 1.2 L11 5 L3 8.8" fill="none" stroke="#E6007E" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
                }),
                interactive: false,
                keyboard: false,
                zIndexOffset: -400,
            }).addTo(map));
        }
    }
    const isBoucle = fromIcao.toUpperCase() === toIcao.toUpperCase();
    _addRouteEndpoint(map, fromLat, fromLon, fromIcao, true);
    _addRouteEndpoint(map, toLat, toLon, toIcao, false, isBoucle);
    const isFr = state.lang === 'fr';
    _waypointMarkers = routePoints.slice(1, -1).map(p => {
        const isFreeWp = !!getAirportByICAO(p[2])?.freeWp;
        const apt = getAirportByICAO(p[2]);
        const name = apt?.name && apt.name !== p[2] ? apt.name : null;
        const marker = L.circleMarker([p[0], p[1]], {
            radius: 5, color: '#FBBF24', weight: 2, fillColor: '#FBBF24', fillOpacity: 0.4,
        }).addTo(map).bindPopup(etiquetteHtml({
            couleur: '#FBBF24', type: isFr ? 'Point tournant' : 'Waypoint',
            nom: escapeHtml(name || p[2]), sousNom: name && name !== p[2] ? escapeHtml(p[2]) : '',
            boutons: [isFreeWp ? boutonEtiquette(isFr ? 'Renommer' : 'Rename', { classe: 'mp-renamewp-btn', principal: true, attrs: `data-icao="${escapeHtml(p[2])}"` }) : ''],
        }), { maxWidth: 250, keepInView: true, className: CLASSE_POPUP });
        if (!isFreeWp) {
            marker.bindTooltip(
                waypointLabelHtml(p[2], { 'data-icao': p[2] }, isFr ? 'Retirer du plan' : 'Remove from plan'),
                { permanent: true, direction: 'right', className: 'free-wp-label', interactive: true });
        }
        return marker;
    });
    _mountWaypointPopupActions(map);
    _lastMap = map;
    _lastRoutePoints = routePoints;
    _drawLegLabels(map, routePoints);
    _drawDiversion(map, routePoints);
    const fitKey = routePoints.map(p => p[2]).join('>');
    if (fitKey !== _lastFitKey) {
        _lastFitKey = fitKey;
        map.fitBounds(_routeLayer.getBounds(), { padding: [40, 40], maxZoom: 10 });
    }

    if (!opts.skipMetars) {
        await _loadCorridorMetars(map, routePoints, opts);
    }
}
export function resetRouteFit() {
    _lastFitKey = null;
}
if (typeof document !== 'undefined') {
    document.addEventListener('clear-route', () => {
        if (_lastMap) _clearRoute(_lastMap);
        _lastRoutePoints = [];
        resetRouteFit();
    });
}
const CORRIDOR_NM = 48;
export function _distToRouteNm(lat, lon, routePoints) {
    const p = { lat, lon };
    let best = Infinity;
    for (let i = 1; i < routePoints.length; i++) {
        const a = { lat: routePoints[i - 1][0], lon: routePoints[i - 1][1] };
        const b = { lat: routePoints[i][0], lon: routePoints[i][1] };
        const d = _distToSegmentNm(p, a, b).nm;
        if (d < best) best = d;
    }
    return best;
}

async function _loadCorridorMetars(map, routePoints, opts = {}) {
    try {
        if (!Array.isArray(routePoints) || routePoints.length < 2) return;
        const skip = opts.skipIcao || (() => false);
        const routeCodes = new Set(routePoints.map(p => String(p[2]).toUpperCase()));

        let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
        for (const p of routePoints) {
            minLat = Math.min(minLat, p[0]); maxLat = Math.max(maxLat, p[0]);
            minLon = Math.min(minLon, p[1]); maxLon = Math.max(maxLon, p[1]);
        }
        const midLat = (minLat + maxLat) / 2;
        const latMarginDeg = CORRIDOR_NM / 60 + 0.05;
        const lonMarginDeg = CORRIDOR_NM / (60 * Math.max(0.2, Math.cos(midLat * Math.PI / 180))) + 0.05;
        minLat -= latMarginDeg; maxLat += latMarginDeg;
        minLon -= lonMarginDeg; maxLon += lonMarginDeg;

        const stationsUrl = `https://aviationweather.gov/api/data/stationinfo?bbox=${bboxAwc(minLat, minLon, maxLat, maxLon)}&format=json`;
        const stations = await fetchAvecRelais(stationsUrl, 'json', 3600);
        if (!Array.isArray(stations)) return;
        const candidates = [];
        for (const s of stations) {
            if (!s.icaoId || !/^[A-Z][A-Z0-9]{3}$/.test(s.icaoId)) continue;
            const code = s.icaoId.toUpperCase();
            if (routeCodes.has(code) || skip(code)) continue;
            const distNm = _distToRouteNm(s.lat, s.lon, routePoints);
            if (distNm < CORRIDOR_NM) candidates.push({ s, distNm });
        }
        const corridorStations = candidates
            .sort((x, y) => x.distNm - y.distNm)
            .slice(0, 10)
            .map(x => x.s);

        if (corridorStations.length === 0) return;

        const metarUrl = `https://aviationweather.gov/api/data/metar?ids=${corridorStations.map(s => s.icaoId).join(',')}&format=json`;
        const metars = await fetchAvecRelais(metarUrl, 'json');
        if (!Array.isArray(metars)) return;

        const metarByCode = {};
        metars.forEach(m => {
            const code = (m.icaoId || m.stationId || '').toUpperCase();
            if (code) metarByCode[code] = m.rawOb || m.rawMetar || m.rawText || '';
        });

        const catColors = CAT_COLORS;
        const cruiseAltFt = state._lastNavPlan?.plan?.cruiseAltFt ?? null;
        corridorStations.forEach(s => {
            const raw = metarByCode[s.icaoId.toUpperCase()];
            if (!raw) return;
            const cat = _categoryFromMetar(raw, cruiseAltFt);
            const color = catColors[cat] || '#94A3B8';

            const marker = L.circleMarker([s.lat, s.lon], {
                radius: 6,
                fillColor: color,
                color: '#fff',
                weight: 1,
                opacity: 1,
                fillOpacity: 0.85,
            }).addTo(map);

            marker.bindTooltip(`<strong>${escapeHtml(s.icaoId)}</strong> — <span style="color:${color};font-weight:700;">${cat}</span>`, { direction: 'top' });
            _routeMarkers.push(marker);
        });
    } catch (e) {
        console.warn('Corridor METAR load failed:', e);
    }
}
function _mountWaypointPopupActions(map) {
    if (_wpActionsBound || !map) return;
    _wpActionsBound = true;
    map.on('popupopen', (e) => {
        const el = e.popup?.getElement();
        const rnBtn = el?.querySelector('.mp-renamewp-btn');
        if (rnBtn) {
            rnBtn.addEventListener('click', () => {
                const icao = rnBtn.dataset.icao;
                if (!icao) return;
                map.closePopup();
                document.dispatchEvent(new CustomEvent('edit-free-waypoint', { detail: { icao } }));
            });
        }
    });
}

function _addRouteEndpoint(map, lat, lon, icao, isStart, ring = false) {
    const marker = L.circleMarker([lat, lon], {
        radius: ring ? 15 : 11,
        fillColor: isStart ? '#4ADE80' : '#EF4444',
        color: '#fff',
        weight: 3,
        opacity: 1,
        fillOpacity: ring ? 0.25 : 0.9,
    }).addTo(map);
    marker.bindTooltip(escapeHtml(icao), {
        permanent: true,
        direction: ring ? 'left' : 'right',
        className: isStart ? 'route-dep-label' : 'route-arr-label',
    });
    _routeMarkers.push(marker);
}

function _fmtMin(min) {
    if (min == null || min < 0) return null;
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`;
}
export function _tooltipDirForTrack(tc) {
    const horizontal = (tc >= 45 && tc < 135) || (tc >= 225 && tc < 315);
    return horizontal ? 'top' : 'right';
}

export function _legOliveText(leg, fallbackLeg, prefs, altFt) {
    const parts = [];
    if (prefs.cap) {
        const mag = leg?.magHeading ?? fallbackLeg?.magHeading;
        if (mag != null) parts.push(`${String(Math.round(mag)).padStart(3, '0')}°`);
    }
    if (prefs.dist) {
        const nm = leg?.distanceNm ?? fallbackLeg?.distanceNm;
        if (nm != null) parts.push(`${Math.round(nm)} NM`);
    }
    if (prefs.time) {
        const t = _fmtMin(leg?.legTimeMin ?? fallbackLeg?.legTimeMin ?? null);
        if (t) parts.push(t);
    }
    if (altFt != null) parts.push(`${Math.round(altFt)} ft`);
    return parts.join(' - ');
}

function _drawLegLabels(map, routePoints) {
    _legLabelMarkers.forEach(m => map.removeLayer(m));
    _legLabelMarkers = [];

    const prefs = { cap: true, dist: true, time: true };
    const route = routePoints.map(p => p[2]);
    const altStore = legAltitudesFor(route);
    const plan = state._lastNavPlan?.plan;
    const legs = plan?.legs;
    for (let i = 0; i < routePoints.length - 1; i++) {
        const [aLat, aLon] = routePoints[i];
        const [bLat, bLon] = routePoints[i + 1];
        const leg = Array.isArray(legs) ? legs[i] : null;
        const fallback = i === 0
            ? { magHeading: plan?.magHeading, distanceNm: plan?.distanceNm, legTimeMin: plan?.legTimeMin }
            : null;
        if (!leg && !fallback) continue;
        const tc = trueCourseDeg(aLat, aLon, bLat, bLon);
        const decl = getDeclinationForIcao(routePoints[i][2], { lat: aLat, lon: aLon }) ?? 0;
        const magFallback = fallback?.magHeading != null
            ? fallback.magHeading
            : Math.round(((tc - decl) % 360 + 360) % 360);
        const legForText = {
            magHeading: leg?.magHeading != null ? leg.magHeading : magFallback,
            distanceNm: leg?.distanceNm ?? greatCircleDistanceNm(aLat, aLon, bLat, bLon),
            legTimeMin: leg?.legTimeMin ?? fallback?.legTimeMin ?? null,
        };
        const altFt = leg?.cruiseAltFt
            ?? (altStore?.alts[i] ?? plan?.cruiseAltFt ?? state._lastNavPlan?.alt ?? null);

        const text = _legOliveText(legForText, null, prefs, altFt);
        if (!text) continue;
        const html = text.replace(/(\d+ ft)$/, `<span class="rll-alt" data-leg="${i}">$1</span>`);

        const marker = L.marker([(aLat + bLat) / 2, (aLon + bLon) / 2], {
            interactive: false,
            icon: L.divIcon({ className: 'rll-anchor', iconSize: [0, 0] }),
        });
        marker.bindTooltip(html, {
            permanent: true,
            interactive: true,
            direction: 'center',
            className: 'route-leg-olive',
            opacity: 1,
        });
        marker.addTo(map);
        const tipEl = marker.getTooltip()?.getElement?.();
        if (tipEl) {
            tipEl.addEventListener('click', (e) => {
                const t = e.target.closest?.('.rll-alt');
                if (!t) return;
                e.stopPropagation();
                _openAltEditor(tipEl, route, Number(t.dataset.leg), altFt, altStore?.alts[i] == null);
            });
        }
        _legLabelMarkers.push(marker);
    }
}

function _closeAltEditors() {
    document.querySelectorAll('.rll-alt-editor').forEach(el => el.remove());
}

function _openAltEditor(tipEl, route, legIdx, currentFt, isDefault) {
    _closeAltEditors();
    const isFr = state.lang === 'fr';
    const fromName = route[legIdx] || '';
    const toName = route[legIdx + 1] || '';
    const presets = [1000, 1500, 2000, 2500, 3500, 5000];
    const ed = document.createElement('div');
    ed.className = 'rll-alt-editor';
    ed.innerHTML = `
        <div class="rll-ed-title">${escapeHtml(isFr ? 'Altitude' : 'Altitude')} — ${escapeHtml(fromName)} → ${escapeHtml(toName)}</div>
        <div class="rll-ed-input">
            <input type="number" min="500" max="19500" step="100" value="${Number.isFinite(currentFt) ? Math.round(currentFt) : ''}" inputmode="numeric">
            <span>Ft MSL</span>
        </div>
        <div class="rll-ed-presets">
            ${presets.map(v => `<button type="button" data-v="${v}">${v}</button>`).join('')}
        </div>
        <div class="rll-ed-actions">
            <button type="button" class="rll-ed-clear">${isFr ? 'Effacer' : 'Clear'}</button>
            <button type="button" class="rll-ed-ok">${isFr ? 'Valider' : 'Set'}</button>
        </div>
    `;
    const input = ed.querySelector('input');
    ed.addEventListener('click', (e) => {
        const b = e.target.closest?.('button');
        if (!b) return;
        e.stopPropagation();
        if (b.dataset.v) { input.value = b.dataset.v; input.focus(); return; }
        if (b.classList.contains('rll-ed-ok')) {
            const v = Math.round(parseFloat(input.value));
            if (Number.isFinite(v) && v >= 500 && v <= 19500) {
                setLegAltitude(route, legIdx, v);
                _commitAltEditor(route);
            }
            return;
        }
        if (b.classList.contains('rll-ed-clear')) {
            setLegAltitude(route, legIdx, null);
            _commitAltEditor(route);
        }
    });
    ed.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); ed.querySelector('.rll-ed-ok')?.click(); }
        if (e.key === 'Escape') { e.preventDefault(); _closeAltEditors(); }
    });
    tipEl.appendChild(ed);
    const mapEl = tipEl.closest('.leaflet-container');
    if (mapEl) {
        const eb = ed.getBoundingClientRect();
        const mb = mapEl.getBoundingClientRect();
        if (eb.top < mb.top + 4 || eb.left < mb.left + 4 || eb.right > mb.right - 4) {
            if (eb.top < mb.top + 4) ed.classList.add('below');
            const nb = ed.getBoundingClientRect();
            const dx = Math.max(mb.left + 4 - nb.left, Math.min(0, mb.right - 4 - nb.right));
            if (dx) ed.style.transform = `translateX(calc(-50% + ${Math.round(dx)}px))`;
        }
    }
    setTimeout(() => input?.focus?.(), 30);
    setTimeout(() => {
        document.addEventListener('click', function onDoc(e) {
            if (ed.isConnected && !ed.contains(e.target)) _closeAltEditors();
            document.removeEventListener('click', onDoc);
        });
    }, 0);
}

function _commitAltEditor(route) {
    _closeAltEditors();
    window.dispatchEvent(new CustomEvent('leg-alt-changed', {
        detail: { from: route[0], to: route[route.length - 1] },
    }));
}

function _clearRoute(map) {
    _closeAltEditors();
    _clearDiversion(map);
    if (_routeLayer && map) {
        map.removeLayer(_routeLayer);
        _routeLayer = null;
    }
    window.__routePts = null;
    if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('route-drawn'));
    _routeChevrons.forEach(m => map.removeLayer(m));
    _routeChevrons = [];
    _routeMarkers.forEach(m => map.removeLayer(m));
    _routeMarkers = [];
    _waypointMarkers.forEach(m => map.removeLayer(m));
    _waypointMarkers = [];
    _legLabelMarkers.forEach(m => map.removeLayer(m));
    _legLabelMarkers = [];
}

function _categoryFromMetar(raw, altFt = null) {
    const vc = metarVisiCeilingHund(raw);
    const visiM = vc ? vc.visiM : null;
    const ceilHund = vc ? vc.ceilHund : 999;
    // Couloir de route : minima SERA.5005 en pire cas « contrôlé », la classe réelle par tronçon n'étant
    // pas modélisée ici. À partir du FL100, la visibilité requise passe à 8 km.
    return getFlightCategory(visiM, ceilHund, altFt != null ? { altFt } : null).cat;
}
