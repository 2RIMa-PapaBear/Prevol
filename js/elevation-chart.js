import { themeTokens } from './night-mode.js';
import { state } from './core.js';
import { horLabel, isRdpZone } from './airspace-profile.js';
import { chartTopFt, chartStepFt, flightProfilePoints, profileLengthKm, altitudeOnProfile, clearanceColor } from './route-elevation.js';
import { cloudTopFt, coverClass, chartCeilingFt, cloudBaseFt, cloudBaseColor, interpLevelValue, windAtAltitude } from './cloud-section.js';

const PAD = { top: 18, right: 16, bottom: 28, left: 52 };
const MIN_H = 100;
const CLOUD_BAND_H = 40;
const CLOUD_BASE_H = 24;
let _canvas = null;
let _ctx = null;
let _profile = null;
let _cruiseFt = 0;
let _fromIcao = '';
let _toIcao = '';
let _waypoints = null;
let _zones = null;
let _noTerrain = false;
let _hoverFrac = null;
let _hoverY = null;
let _zoomMax = null;
let _dragging = false;
let _dragStartX = 0;
let _dragOffset = 0;
let _distTotalKm = 0;
let _fpPts = null;
let _clearanceRegFt = 1000;
let _clearanceLegalFt = 0;
let _lastScale = null;
let _legProfile = null;
let _clouds = null;
let _cloudHi = null;
let _cloudRow = null;
export function renderElevationChart(containerId, profile, cruiseAltFt, fromIcao, toIcao, waypoints = null, routeAirspaces = null, legProfile = null, clearanceRegFt = 1000, clearanceLegalFt = 0) {
    _clearanceRegFt = Number.isFinite(clearanceRegFt) && clearanceRegFt > 0 ? clearanceRegFt : 1000;
    _clearanceLegalFt = Number.isFinite(clearanceLegalFt) && clearanceLegalFt > 0 ? clearanceLegalFt : 0;
    const container = document.getElementById(containerId);
    if (!container || !profile?.points?.length) {
        clearElevationChart(containerId);
        return;
    }

    container.style.display = 'block';
    _profile = profile;
    _noTerrain = !!profile.noTerrain;
    _cruiseFt = cruiseAltFt || 0;
    _waypoints = (waypoints && waypoints.length > 2) ? waypoints : null;
    _zones = routeAirspaces || null;
    _fromIcao = fromIcao || '';
    _toIcao = toIcao || '';
    _zoomMax = null;
    _hoverFrac = null;
    _hoverY = null;
    _clouds = null;
    _legProfile = (Array.isArray(legProfile) && legProfile.length && legProfile.every(l => Number.isFinite(l?.altFt)))
        ? legProfile.map(l => ({ ...l }))
        : null;
    const pts = profile.points;
    _distTotalKm = profileLengthKm(pts);
    const label = document.getElementById('elev-route-label');
    if (label) label.textContent = `${fromIcao} → ${toIcao} · ${Math.round(_distTotalKm / 1.852)} NM`;

    _ensureCanvas(container);
    _draw();
    requestAnimationFrame(() => { _draw(); setTimeout(_draw, 250); });
}
export function refreshElevationChart() {
    _draw();
}
export function setCloudSection(sec, profileRef) {
    if (profileRef !== _profile) return;
    _clouds = (sec && Array.isArray(sec.samples) && sec.samples.length) ? sec : null;
    _cloudHi = null;
    _renderCloudRow();
    if (_canvas) {
        const h = (_clouds ? 150 + CLOUD_BAND_H + CLOUD_BASE_H : 150) + 'px';
        if (_canvas.style.height !== h) _canvas.style.height = h;
    }
    _draw();
}
export function _debugScale() { return _lastScale; }
export function clearElevationChart(containerId) {
    const container = document.getElementById(containerId);
    if (container) container.style.display = 'none';
    if (_canvas && _canvas.parentElement === container) {
        _detachListeners();
        _canvas.remove();
        _canvas = null;
        _ctx = null;
    }
    _profile = null;
    _legProfile = null;
    _clouds = null;
    _cloudHi = null;
    _cloudRow = null;
}

function _ensureCanvas(container) {
    const old = document.getElementById('elevation-canvas');
    if (old) { _detachListeners(); old.remove(); }

    const title = document.createElement('div');
    title.className = 'elev-title';
    title.style.cssText = 'font-size:11px; color:var(--text-muted); margin-bottom:4px; font-weight:600;';

    _canvas = document.createElement('canvas');
    _canvas.id = 'elevation-canvas';
    _canvas.style.cssText = 'width:100%; height:150px; cursor:crosshair; display:block;';
    _ctx = _canvas.getContext('2d');

    _cloudRow = document.createElement('div');
    _cloudRow.className = 'elev-cloud-row';
    _cloudRow.hidden = true;
    _cloudRow.addEventListener('click', (e) => {
        const b = e.target.closest?.('[data-hpa]');
        if (!b) return;
        const hPa = Number(b.dataset.hpa);
        _cloudHi = _cloudHi === hPa ? null : hPa;
        _renderCloudRow();
        _draw();
    });

    container.innerHTML = '';
    container.appendChild(title);
    container.appendChild(_canvas);
    container.appendChild(_cloudRow);

    _attachListeners();
    if (window.ResizeObserver) {
        const ro = new ResizeObserver(() => _draw());
        ro.observe(_canvas);
        _canvas._ro = ro;
    }
}

function _draw() {
    if (!_ctx || !_canvas || !_profile) return;
    const T = themeTokens();
    const isFr = (document.documentElement.lang || 'fr') === 'fr';
    const cruiseRefFt = Math.max(_cruiseFt, _legMaxAlt());
    const cloudCeil = _clouds ? chartCeilingFt(_profile.maxFt, cruiseRefFt, cloudTopFt(_clouds, 15)) : null;
    const hasClouds = !!(_clouds?.samples?.some(s => (s.levels || [])
        .some(l => l.cover >= 12.5 && l.altFt <= (_zoomMax ?? cloudCeil))));
    const titleEl = _canvas.parentElement?.querySelector('.elev-title');
    if (titleEl) {
        titleEl.textContent = (isFr
            ? `Profil d'élévation — ${_fromIcao} → ${_toIcao}`
            : `Elevation profile — ${_fromIcao} → ${_toIcao}`)
            + (hasClouds ? (isFr ? ' · nuages AROME (modèle)' : ' · AROME clouds (model)') : '');
    }

    const dpr = window.devicePixelRatio || 1;
    const cw = _canvas.clientWidth;
    const ch = Math.max(MIN_H, _canvas.clientHeight);
    _canvas.width = cw * dpr;
    _canvas.height = ch * dpr;
    _ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    _ctx.clearRect(0, 0, cw, ch);

    const pts = _profile.points;
    const plotW = cw - PAD.left - PAD.right;
    const padT = _clouds ? PAD.top + CLOUD_BAND_H : PAD.top;
    const padB = _clouds ? PAD.bottom + CLOUD_BASE_H : PAD.bottom;
    const plotH = ch - padT - padB;
    const yMin = Math.min(0, _profile.minFt);
    let yMax = _zoomMax ?? (_clouds
        ? cloudCeil
        : chartTopFt(Math.max(_profile.maxFt, _cruiseFt, _legMaxAlt())));
    if (yMax - yMin < 500) yMax = yMin + 500;
    _lastScale = { yMin, yMax };

    const xOf = frac => PAD.left + frac * plotW;
    const yOf = elev => padT + (1 - (elev - yMin) / (yMax - yMin)) * plotH;
    const skyGrad = _ctx.createLinearGradient(0, padT + plotH, 0, padT);
    skyGrad.addColorStop(0, '#FFFFFF');
    skyGrad.addColorStop(1, '#87CEEB');
    _ctx.fillStyle = skyGrad;
    _ctx.fillRect(PAD.left, padT, plotW, plotH);
    _ctx.strokeStyle = T.grid;
    _ctx.lineWidth = 1;
    _ctx.fillStyle = T.dim;
    _ctx.font = '9px "DM Mono", monospace';
    _ctx.textAlign = 'right';
    const stepFt = chartStepFt(yMax - yMin);
    for (let elev = 0; elev <= yMax + 0.1; elev += stepFt) {
        const y = yOf(elev);
        _ctx.beginPath();
        _ctx.moveTo(PAD.left, y);
        _ctx.lineTo(cw - PAD.right, y);
        _ctx.stroke();
        _ctx.fillText(Math.round(elev) + ' ft', PAD.left - 6, y + 3);
    }
    _drawCloudMasses(xOf, yOf, plotW, plotH, padT);
    _drawWindBand(xOf, padT, plotW, cw);
    const hoveredZone = _drawZones(xOf, yOf, yMax, plotW, plotH);
    _ctx.beginPath();
    _ctx.moveTo(xOf(pts[0].frac), padT + plotH);
    pts.forEach(p => _ctx.lineTo(xOf(p.frac), yOf(p.elevFt)));
    _ctx.lineTo(xOf(pts[pts.length - 1].frac), padT + plotH);
    _ctx.closePath();
    const grad = _ctx.createLinearGradient(0, PAD.top, 0, PAD.top + plotH);
    grad.addColorStop(0, 'rgba(251,146,60,0.35)');
    grad.addColorStop(1, 'rgba(251,146,60,0.05)');
    _ctx.fillStyle = grad;
    _ctx.fill();
    _ctx.beginPath();
    pts.forEach((p, i) => {
        const x = xOf(p.frac), y = yOf(p.elevFt);
        if (i === 0) _ctx.moveTo(x, y); else _ctx.lineTo(x, y);
    });
    _ctx.strokeStyle = '#FB923C';
    _ctx.lineWidth = 1.8;
    _ctx.stroke();
    if (_noTerrain) {
        const fr = state.lang !== 'en';
        const txt = fr ? 'Relief momentanément indisponible (service saturé), réessayez plus tard'
                       : 'Terrain temporarily unavailable (service saturated), try again later';
        _ctx.font = '600 11px "DM Sans", sans-serif';
        const tw = _ctx.measureText(txt).width;
        const bw = tw + 22, bh = 22;
        const bx = PAD.left + (plotW - bw) / 2, by = padT + 6;
        _ctx.fillStyle = 'rgba(245,158,11,0.16)';
        _ctx.strokeStyle = 'rgba(245,158,11,0.7)';
        _ctx.lineWidth = 1;
        _ctx.beginPath();
        if (_ctx.roundRect) _ctx.roundRect(bx, by, bw, bh, 6);
        else _ctx.rect(bx, by, bw, bh);
        _ctx.fill(); _ctx.stroke();
        _ctx.fillStyle = '#D97706';
        _ctx.textAlign = 'center';
        _ctx.fillText(txt, bx + bw / 2, by + 15);
        _ctx.textAlign = 'left';
    }
    const _legSegs = _legAltSegments()
        || (Number.isFinite(_cruiseFt) && _cruiseFt > 0
            ? [{ f0: 0, f1: 1, altFt: _cruiseFt, gsKt: null,
                nm: _distTotalKm ? _distTotalKm / 1.852 : null, poseEnd: true }]
            : null);
    _fpPts = null;
    if (_legSegs && _legSegs.length) {
        const fpPts = flightProfilePoints(_legSegs, _groundAtFrac);
        _fpPts = fpPts;
        if (fpPts) {
            _ctx.strokeStyle = '#E6007E';
            _ctx.lineWidth = 1.6;
            _ctx.setLineDash([6, 4]);
            _ctx.beginPath();
            fpPts.forEach(([f, ft], i) => {
                const x = xOf(f), y = yOf(ft);
                if (i === 0) _ctx.moveTo(x, y); else _ctx.lineTo(x, y);
            });
            _ctx.stroke();
            _ctx.setLineDash([]);
            _ctx.fillStyle = '#0F172A';
            _ctx.font = 'bold 9px "DM Sans", sans-serif';
            _ctx.textAlign = 'center';
            if (fpPts.length === 1 + _legSegs.length * 3) {
                for (let i = 0; i < _legSegs.length; i++) {
                    const a = fpPts[i * 3 + 1], b = fpPts[i * 3 + 2];
                    if (!a || !b) continue;
                    if (xOf(b[0]) - xOf(a[0]) < 34) continue;
                    const y = yOf(_legSegs[i].altFt);
                    if (y < padT + 12 || y > padT + plotH) continue;
                    const ly = y < padT + 30 ? y + 12 : y - 5;
                    _ctx.fillText(Math.round(_legSegs[i].altFt) + ' ft', xOf((a[0] + b[0]) / 2), ly);
                }
            }
            _ctx.textAlign = 'left';
        }
    }
    _ctx.fillStyle = T.muted;
    _ctx.font = '9px "DM Mono", monospace';
    _ctx.textAlign = 'center';
    const distTotalNm = _distTotalKm / 1.852;
    const bornes = [0];
    if (_waypoints && _waypoints.length > 2) {
        for (let i = 1; i < _waypoints.length - 1; i++) {
            const f = _findWaypointFrac(_waypoints[i]);
            if (f != null) bornes.push(f);
        }
        bornes.sort((a, b) => a - b);
    }
    bornes.push(1);
    const nmY = _clouds ? ch - 10 : ch - PAD.bottom + 16;
    for (let i = 0; i < bornes.length - 1; i++) {
        const nm = Math.round((bornes[i + 1] - bornes[i]) * distTotalNm);
        _ctx.fillText(nm + ' NM', xOf((bornes[i] + bornes[i + 1]) / 2), nmY);
    }
    _drawCloudBaseRow(xOf, padT + plotH, plotW);
    _ctx.font = 'bold 9px "DM Mono", monospace';
    _ctx.fillStyle = T.text;
    const yDep = Math.max(PAD.top + 10, yOf(pts[0].elevFt) - 5);
    const yArr = Math.max(PAD.top + 10, yOf(pts[pts.length - 1].elevFt) - 5);
    _ctx.textAlign = 'left';
    _ctx.fillText(_fromIcao, PAD.left + 2, yDep);
    _ctx.textAlign = 'right';
    _ctx.fillText(_toIcao, cw - PAD.right - 2, yArr);
    if (_waypoints && _waypoints.length > 2) {
        for (let i = 1; i < _waypoints.length - 1; i++) {
            const wp = _waypoints[i];
            const frac = _findWaypointFrac(wp);
            if (frac == null) continue;
            const wx = xOf(frac);
            _ctx.beginPath();
            _ctx.setLineDash([3, 3]);
            _ctx.moveTo(wx, padT);
            _ctx.lineTo(wx, padT + plotH);
            _ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
            _ctx.lineWidth = 1;
            _ctx.stroke();
            _ctx.setLineDash([]);
            // Repère et nom posés sur la ligne de vol, à l'altitude prévue au passage du point.
            const lib = wp.name || wp.icao;
            const altVol = altitudeOnProfile(_fpPts, frac);
            const yPt = Number.isFinite(altVol) ? Math.max(padT + 2, yOf(altVol)) : padT + 2;
            _ctx.fillStyle = Number.isFinite(altVol) ? '#E6007E' : '#FBBF24';
            _ctx.beginPath();
            _ctx.arc(wx, yPt, 3, 0, Math.PI * 2);
            _ctx.fill();
            _ctx.fillStyle = '#FBBF24';
            _ctx.font = 'bold 9px "DM Mono", monospace';
            if (Number.isFinite(altVol)) {
                // À droite du repère (l'altitude de la branche précédente est centrée à sa gauche), dans la
                // couleur de la ligne de vol avec un liseré clair pour rester lisible sur les zones.
                const yTxt = Math.max(padT + 9, yPt - 5);
                _ctx.textAlign = 'left';
                _ctx.lineWidth = 3;
                _ctx.lineJoin = 'round';
                _ctx.strokeStyle = 'rgba(255,255,255,0.9)';
                _ctx.strokeText(lib, wx + 5, yTxt);
                _ctx.fillStyle = '#E6007E';
                _ctx.fillText(lib, wx + 5, yTxt);
            } else {
                _ctx.textAlign = 'center';
                _ctx.fillText(lib, wx, padT - 4 > 0 ? padT - 4 : padT + 14);
            }
        }
    }
    if (_hoverFrac != null) {
        const hx = xOf(_hoverFrac);
        const pt = _nearestPoint(_hoverFrac);
        if (pt) {
            const hy = yOf(pt.elevFt);
            _ctx.beginPath();
            _ctx.setLineDash([3, 3]);
            _ctx.moveTo(hx, padT);
            _ctx.lineTo(hx, padT + plotH);
            _ctx.strokeStyle = T.gridStrong;
            _ctx.lineWidth = 1;
            _ctx.stroke();
            _ctx.setLineDash([]);
            _ctx.beginPath();
            _ctx.arc(hx, hy, 4, 0, Math.PI * 2);
            _ctx.fillStyle = '#FB923C';
            _ctx.fill();
            _ctx.strokeStyle = '#fff';
            _ctx.lineWidth = 1.5;
            _ctx.stroke();
            const nm = Math.round(pt.frac * _distTotalKm / 1.852);
            const altVol = altitudeOnProfile(_fpPts, _hoverFrac) ?? _legAltAt(_hoverFrac);
            const clearance = Math.round(altVol - pt.elevFt);
            const lines = [
                `${Math.round(pt.elevFt)} ft`,
                `${nm} NM`,
                clearance >= 0 ? `+${clearance} ft` : `${clearance} ft`,
            ];
            const tipW = 76, tipH = 40;
            let tipX = hx + 10;
            if (tipX + tipW > cw - PAD.right) tipX = hx - tipW - 10;
            const tipY = Math.max(padT, hy - tipH - 8);

            _ctx.fillStyle = 'rgba(15,23,42,0.95)';
            _ctx.strokeStyle = T.gridStrong;
            _ctx.lineWidth = 1;
            _roundRect(tipX, tipY, tipW, tipH, 5);
            _ctx.fill();
            _ctx.stroke();

            _ctx.font = '9px "DM Mono", monospace';
            _ctx.textAlign = 'left';
            const colors = ['#FB923C', T.muted, clearanceColor(clearance, _clearanceRegFt, _clearanceLegalFt)];
            lines.forEach((line, i) => {
                _ctx.fillStyle = colors[i];
                _ctx.fillText(line, tipX + 6, tipY + 12 + i * 11);
            });
        }
    }
    if (hoveredZone) _drawZoneTooltip(hoveredZone, cw, xOf, padT);
}
function _fmtAlt(ft) {
    return String(Math.round(ft / 100) * 100).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
function _bearingDeg(a, b) {
    if (!a || !b) return 0;
    const toRad = d => d * Math.PI / 180;
    const y = Math.sin(toRad(b.lon - a.lon)) * Math.cos(toRad(b.lat));
    const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat))
        - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lon - a.lon));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
function _drawCloudMasses(xOf, yOf, plotW, plotH, padT) {
    const samples = _clouds?.samples;
    if (!samples?.length) return;
    const n = samples.length;
    _ctx.save();
    _ctx.beginPath();
    _ctx.rect(PAD.left, padT, plotW, plotH);
    _ctx.clip();
    _ctx.filter = 'blur(5px)';
    for (let i = 0; i < n; i++) {
        const s = samples[i];
        const xi = xOf(s.frac);
        const xL = i > 0 ? (xOf(samples[i - 1].frac) + xi) / 2 : xOf(0);
        const xR = i < n - 1 ? (xi + xOf(samples[i + 1].frac)) / 2 : xOf(1);
        const colW = xR - xL;
        if (colW < 6) continue;
        for (const lv of s.levels || []) {
            if (lv.cover < 12.5) continue;
            const y = yOf(lv.altFt);
            if (y < padT - 40 || y > padT + plotH + 40) continue;
            // Opacité = couverture du niveau : FEW 24 % → 0,24, BKN 60 % → 0,60
            const a = Math.min(100, lv.cover) / 100;
            _ctx.fillStyle = `rgba(100,116,139,${a.toFixed(3)})`;
            _ctx.beginPath();
            _ctx.ellipse(xi, y, Math.max(14, colW / 2), lv.cover >= 87.5 ? 15 : 12, 0, 0, Math.PI * 2);
            _ctx.fill();
        }
    }
    _ctx.filter = 'none';
    _ctx.restore();
    _drawCloudMarkers(yOf, plotW, plotH, padT);
}
// Couches nuageuses de la route (une par niveau de pression), numérotées de la plus basse à la plus haute :
// altitude médiane le long de la route et couverture maximale. Détail dans la rangée « Nuages » sous le graphe.
export function couchesNuageuses(samples) {
    const perLayer = new Map();
    for (const s of samples || []) {
        for (const lv of s.levels || []) {
            if (!coverClass(lv.cover) || !Number.isFinite(lv.altFt)) continue;
            const e = perLayer.get(lv.hPa) || { cover: 0, alts: [] };
            e.cover = Math.max(e.cover, lv.cover);
            e.alts.push(lv.altFt);
            perLayer.set(lv.hPa, e);
        }
    }
    return [...perLayer].map(([hPa, e]) => {
        e.alts.sort((a, b) => a - b);
        return { hPa, altFt: e.alts[Math.floor(e.alts.length / 2)], cover: e.cover, cls: coverClass(e.cover) };
    }).sort((a, b) => a.altFt - b.altFt).map((c, i) => ({ ...c, n: i + 1 }));
}
function _drawCloudMarkers(yOf, plotW, plotH, padT) {
    const couches = couchesNuageuses(_clouds?.samples);
    if (!couches.length) return;
    const x = PAD.left + 9;
    let lastY = Infinity;
    for (const c of couches) {
        const yLayer = yOf(c.altFt);
        if (yLayer < padT + 7 || yLayer > padT + plotH - 7) continue;
        const hi = _cloudHi === c.hPa;
        _ctx.save();
        _ctx.setLineDash(hi ? [] : [3, 3]);
        _ctx.strokeStyle = hi ? 'rgba(37,99,235,0.95)' : 'rgba(100,116,139,0.55)';
        _ctx.lineWidth = hi ? 1.6 : 1;
        _ctx.beginPath();
        _ctx.moveTo(x + 7, yLayer);
        _ctx.lineTo(PAD.left + plotW, yLayer);
        _ctx.stroke();
        _ctx.restore();
        // Ronds empilés sans chevauchement quand deux couches sont proches
        const y = Math.min(yLayer, lastY - 15);
        lastY = y;
        _ctx.beginPath();
        _ctx.arc(x, y, 7, 0, Math.PI * 2);
        _ctx.fillStyle = hi ? '#2563EB' : '#475569';
        _ctx.fill();
        _ctx.strokeStyle = '#ffffff';
        _ctx.lineWidth = 1.2;
        _ctx.stroke();
        _ctx.fillStyle = '#ffffff';
        _ctx.font = 'bold 8.5px "DM Mono", monospace';
        _ctx.textAlign = 'center';
        _ctx.fillText(String(c.n), x, y + 3);
    }
}
function _renderCloudRow() {
    if (!_cloudRow) return;
    const couches = couchesNuageuses(_clouds?.samples);
    _cloudRow.hidden = !couches.length;
    if (!couches.length) { _cloudRow.innerHTML = ''; return; }
    _cloudRow.innerHTML = `<span class="elev-cloud-lbl">Nuages</span>` + couches.map(c =>
        `<button type="button" class="elev-cloud-chip" data-hpa="${c.hPa}" aria-pressed="${_cloudHi === c.hPa}" title="Surligner la couche dans le profil">`
        + `<span class="elev-cloud-num">${c.n}</span>${c.cls} ${Math.round(c.cover)} % · ${_fmtAlt(c.altFt)}</button>`).join('');
}
function _drawWindBand(xOf, padT, plotW, cw) {
    const samples = _clouds?.samples;
    if (!samples?.length) return;
    const n = samples.length;
    const T = themeTokens();
    _ctx.font = '8.5px "DM Mono", monospace';
    _ctx.fillStyle = T.muted;
    _ctx.textAlign = 'right';
    _ctx.fillText('Vent', PAD.left - 6, padT - 26);
    _ctx.fillText('°C', PAD.left - 6, padT - 6);
    let lastX = -Infinity;
    for (let i = 0; i < n; i++) {
        const s = samples[i];
        const x = Math.max(PAD.left + 14, Math.min(cw - PAD.right - 14, xOf(s.frac)));
        if (x - lastX < 34) continue;
        lastX = x;
        const altVol = _legAltAt(s.frac);
        const a = samples[Math.max(0, i - 1)];
        const b = samples[Math.min(n - 1, i + 1)];
        const brg = _bearingDeg(a, b);
        const w = windAtAltitude(s.levels, altVol);
        if (w) {
            const dirTo = (w.dirFrom + 180) % 360;
            _ctx.save();
            _ctx.translate(x, padT - 30);
            _ctx.rotate((dirTo - brg) * Math.PI / 180);
            _ctx.beginPath();
            _ctx.moveTo(-11, 0);
            _ctx.lineTo(11, 0);
            _ctx.moveTo(5, -4);
            _ctx.lineTo(11, 0);
            _ctx.lineTo(5, 4);
            _ctx.strokeStyle = w.kt < 10 ? '#16a34a' : (w.kt < 20 ? '#ea580c' : '#dc2626');
            _ctx.lineWidth = 1.6;
            _ctx.stroke();
            _ctx.restore();
            _ctx.fillStyle = T.text;
            _ctx.font = 'bold 8.5px "DM Mono", monospace';
            _ctx.textAlign = 'center';
            _ctx.fillText(w.kt + ' kt', x, padT - 15);
        } else {
            _ctx.fillStyle = T.muted;
            _ctx.font = '8.5px "DM Mono", monospace';
            _ctx.textAlign = 'center';
            _ctx.fillText('—', x, padT - 22);
        }
        const t = interpLevelValue(s.levels, altVol, 'tempC');
        if (t != null) {
            _ctx.fillStyle = T.text;
            _ctx.font = 'bold 8.5px "DM Mono", monospace';
            _ctx.textAlign = 'center';
            _ctx.fillText(Math.round(t) + '°', x, padT - 2);
        }
    }
}
function _drawCloudBaseRow(xOf, yTop, plotW) {
    const samples = _clouds?.samples;
    if (!samples?.length) return;
    const T = themeTokens();
    const w = plotW < 400 ? 34 : 40;
    _ctx.font = '8.5px "DM Mono", monospace';
    _ctx.fillStyle = T.muted;
    _ctx.textAlign = 'right';
    _ctx.fillText(plotW < 400 ? 'Base' : 'Base ft', PAD.left - w / 2 - 5, yTop + 16);
    // Échantillons irrégulièrement espacés : une pastille n'est dessinée que si elle a la place
    const xMax = PAD.left + plotW + PAD.right - w / 2 - 1;
    let lastX = -Infinity;
    for (const s of samples) {
        const x = Math.min(xMax, xOf(s.frac));
        if (x - lastX < w + 3) continue;
        lastX = x;
        const base = cloudBaseFt(s.levels);
        _ctx.beginPath();
        if (_ctx.roundRect) _ctx.roundRect(x - w / 2, yTop + 7, w, 13, 6.5);
        else _ctx.rect(x - w / 2, yTop + 7, w, 13);
        _ctx.fillStyle = base == null ? 'rgba(148,163,184,0.25)' : cloudBaseColor(base);
        _ctx.fill();
        _ctx.fillStyle = base == null ? T.muted : '#ffffff';
        _ctx.font = 'bold 8px "DM Mono", monospace';
        _ctx.textAlign = 'center';
        _ctx.fillText(base == null ? '—' : _fmtAlt(base), x, yTop + 17);
    }
}
function _altTxt(ft) {
    if (ft <= 0) return 'SFC';
    return `${Math.round(ft)} ft`;
}
let _rdpHatch = null;
function _rdpHatchPattern() {
    if (_rdpHatch) return _rdpHatch;
    const c = document.createElement('canvas');
    c.width = c.height = 8;
    const h = c.getContext('2d');
    h.strokeStyle = 'rgba(239,68,68,0.50)';
    h.lineWidth = 1.4;
    h.beginPath();
    h.moveTo(-2, 10); h.lineTo(10, -2);
    h.moveTo(-2, 2); h.lineTo(2, -2);
    h.moveTo(6, 10); h.lineTo(10, 6);
    h.stroke();
    _rdpHatch = _ctx.createPattern(c, 'repeat');
    return _rdpHatch;
}

function _drawZones(xOf, yOf, yMax, plotW, plotH) {
    if (!_zones?.length) return null;
    let hovered = null;
    for (const g of _zones) {
        const rdp = isRdpZone(g.name) || (g.segs || []).some(s => isRdpZone(s.zone));
        const clamped = g.up > yMax;
        const yT = yOf(Math.min(g.up, yMax));
        const yB = yOf(g.lo);
        if (yB - yT < 3) continue;
        for (const [fa, fb] of g.ranges) {
            const x0 = Math.max(xOf(fa), PAD.left);
            const x1 = Math.min(xOf(fb), PAD.left + plotW);
            if (x1 - x0 < 2) continue;

            if (rdp) {
                _ctx.fillStyle = _rdpHatchPattern();
                _ctx.fillRect(x0, yT, x1 - x0, yB - yT);
                _ctx.strokeStyle = 'rgba(239,68,68,0.9)';
            } else {
                _ctx.fillStyle = 'rgba(56,189,248,0.10)';
                _ctx.fillRect(x0, yT, x1 - x0, yB - yT);
                _ctx.strokeStyle = 'rgba(56,189,248,0.85)';
            }
            _ctx.lineWidth = 1.2;
            _ctx.strokeRect(x0 + 0.5, yT + 0.5, x1 - x0 - 1, yB - yT - 1);
            if (clamped) {
                _ctx.setLineDash([4, 3]);
                _ctx.beginPath();
                _ctx.moveTo(x0 + 1, yT + 0.5);
                _ctx.lineTo(x1 - 1, yT + 0.5);
                _ctx.stroke();
                _ctx.setLineDash([]);
            }
            for (let i = 1; i < g.segs.length; i++) {
                const sx = xOf((g.segs[i - 1].fb + g.segs[i].fa) / 2);
                if (sx <= x0 || sx >= x1) continue;
                _ctx.setLineDash([3, 3]);
                _ctx.strokeStyle = rdp ? 'rgba(239,68,68,0.5)' : 'rgba(56,189,248,0.5)';
                _ctx.lineWidth = 1;
                _ctx.beginPath();
                _ctx.moveTo(sx, yT + 1);
                _ctx.lineTo(sx, yB - 1);
                _ctx.stroke();
                _ctx.setLineDash([]);
            }
            if (_hoverFrac != null && _hoverY != null &&
                _hoverFrac >= fa && _hoverFrac <= fb && _hoverY >= yT && _hoverY <= yB) {
                if (!hovered || g.span < hovered.g.span) {
                    const seg = g.segs.find(s => _hoverFrac >= s.fa && _hoverFrac <= s.fb) || g.segs[0];
                    hovered = { g, seg };
                }
            }
        }
    }
    return hovered;
}
function _drawZoneTooltip({ g, seg }, cw, xOf, padT) {
    const nm = Math.round(_hoverFrac * _distTotalKm / 1.852);
    const zone = seg.zone && seg.zone.toUpperCase() !== g.name.toUpperCase() ? seg.zone : null;
    const fq = seg.freq || g.freq;
    let line3 = fq ? `${fq} MHz` : (seg.act || `${nm} NM`);
    if (seg.hor) line3 += `  ·  ${horLabel(seg.hor, true, seg.horTxt)}`;
    const lines = [
        g.name,
        `ALT MIN : ${_altTxt(g.lo)}   ALT MAX : ${_altTxt(seg.up)}`,
        line3,
    ];
    _ctx.font = 'bold 10px "DM Sans", sans-serif';
    const w0 = _ctx.measureText(lines[0]).width;
    _ctx.font = '9.5px "DM Mono", monospace';
    let wRest = Math.max(_ctx.measureText(lines[1]).width, _ctx.measureText(lines[2]).width);
    if (zone) wRest = Math.max(wRest, _ctx.measureText(zone).width);
    const tipW = Math.max(w0, wRest) + 14, tipH = zone ? 58 : 46;
    const hx = xOf(_hoverFrac);
    let tipX = hx + 12;
    if (tipX + tipW > cw - PAD.right - 2) tipX = hx - tipW - 12;
    if (tipX < PAD.left + 2) tipX = PAD.left + 2;
    const tipY = Math.max(padT + 2, (_hoverY ?? padT) - tipH - 10);

    _ctx.fillStyle = 'rgba(15,23,42,0.95)';
    _ctx.strokeStyle = 'rgba(56,189,248,0.5)';
    _ctx.lineWidth = 1;
    _roundRect(tipX, tipY, tipW, tipH, 5);
    _ctx.fill();
    _ctx.stroke();

    _ctx.textAlign = 'left';
    _ctx.font = 'bold 10px "DM Sans", sans-serif';
    _ctx.fillStyle = '#E2E8F0';
    _ctx.fillText(lines[0], tipX + 7, tipY + 13);
    let y = tipY + 26;
    _ctx.font = '9.5px "DM Mono", monospace';
    if (zone) {
        _ctx.fillStyle = 'rgba(226,232,240,0.55)';
        _ctx.fillText(zone, tipX + 7, y);
        y += 12;
    }
    _ctx.fillStyle = 'rgba(226,232,240,0.75)';
    _ctx.fillText(lines[1], tipX + 7, y);
    y += 13;
    _ctx.fillStyle = '#60A5FA';
    _ctx.fillText(lines[2], tipX + 7, y);
}

function _roundRect(x, y, w, h, r) {
    _ctx.beginPath();
    _ctx.moveTo(x + r, y);
    _ctx.arcTo(x + w, y, x + w, y + h, r);
    _ctx.arcTo(x + w, y + h, x, y + h, r);
    _ctx.arcTo(x, y + h, x, y, r);
    _ctx.arcTo(x, y, x + w, y, r);
    _ctx.closePath();
}

function _nearestPoint(frac) {
    if (!_profile?.points) return null;
    let best = _profile.points[0], bestD = Infinity;
    for (const p of _profile.points) {
        const d = Math.abs(p.frac - frac);
        if (d < bestD) { bestD = d; best = p; }
    }
    return best;
}
function _legAltSegments() {
    if (!_legProfile || !_legProfile.length || !_profile) return null;
    const bornes = [0];
    if (_waypoints && _waypoints.length > 2) {
        for (let i = 1; i < _waypoints.length - 1; i++) {
            const f = _findWaypointFrac(_waypoints[i]);
            if (f != null) bornes.push(f);
        }
        bornes.sort((a, b) => a - b);
    }
    bornes.push(1);
    if (bornes.length - 1 !== _legProfile.length) return null;
    const segs = [];
    for (let i = 0; i < _legProfile.length; i++) {
        segs.push({ ..._legProfile[i], f0: bornes[i], f1: bornes[i + 1] });
    }
    return segs;
}

function _legMaxAlt() {
    if (!_legProfile || !_legProfile.length) return 0;
    return _legProfile.reduce((m, l) => Math.max(m, l.altFt || 0), 0);
}

function _legAltAt(frac) {
    const segs = _legAltSegments();
    if (!segs) return _cruiseFt;
    for (const s of segs) {
        if (frac >= s.f0 && frac <= s.f1) return s.altFt;
    }
    return segs[segs.length - 1].altFt;
}

function _groundAtFrac(frac) {
    const pt = _nearestPoint(frac);
    return pt ? pt.elevFt : 0;
}

function _findWaypointFrac(wp) {
    if (!_profile?.points || !wp) return null;
    let best = null, bestD = Infinity;
    for (const p of _profile.points) {
        if (p.lat == null || p.lon == null) continue;
        const d = _haversineKm(p.lat, p.lon, wp.lat, wp.lon);
        if (d < bestD) { bestD = d; best = p.frac; }
    }
    return best;
}

function _attachListeners() {
    if (!_canvas) return;
    _canvas.addEventListener('mousemove', _onMove);
    _canvas.addEventListener('mouseleave', _onLeave);
    _canvas.addEventListener('wheel', _onWheel, { passive: false });
    _canvas.addEventListener('mousedown', _onDown);
    window.addEventListener('mouseup', _onUp);
    _canvas.addEventListener('touchstart', _onTouchStart, { passive: false });
    _canvas.addEventListener('touchmove', _onTouchMove, { passive: false });
}

function _detachListeners() {
    if (!_canvas) return;
    _canvas.removeEventListener('mousemove', _onMove);
    _canvas.removeEventListener('mouseleave', _onLeave);
    _canvas.removeEventListener('wheel', _onWheel);
    _canvas.removeEventListener('mousedown', _onDown);
    window.removeEventListener('mouseup', _onUp);
    _canvas.removeEventListener('touchstart', _onTouchStart);
    _canvas.removeEventListener('touchmove', _onTouchMove);
    if (_canvas._ro) _canvas._ro.disconnect();
}

function _fracFromX(clientX) {
    const rect = _canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const plotW = rect.width - PAD.left - PAD.right;
    return Math.max(0, Math.min(1, (x - PAD.left) / plotW));
}

function _yFromClient(clientY) {
    return clientY - _canvas.getBoundingClientRect().top;
}

function _onMove(e) {
    _hoverFrac = _fracFromX(e.clientX);
    _hoverY = _yFromClient(e.clientY);
    if (_dragging) {
        const rect = _canvas.getBoundingClientRect();
        const dx = e.clientX - _dragStartX;
        _dragStartX = e.clientX;
        _dragOffset += dx;
    }
    _draw();
    _emitHover();
}

function _onLeave() {
    _hoverFrac = null;
    _hoverY = null;
    _draw();
    _emitHover();
}
function _emitHover() {
    if (!_profile) return;
    const pt = _hoverFrac != null ? _nearestPoint(_hoverFrac) : null;
    document.dispatchEvent(new CustomEvent('elevation-hover', {
        detail: pt ? { lat: pt.lat, lon: pt.lon, frac: pt.frac, elevFt: pt.elevFt } : null,
    }));
}

function _onWheel(e) {
    e.preventDefault();
    if (!_profile) return;
    const base = Math.min(0, _profile.minFt);
    const defMax = _clouds
        ? chartCeilingFt(_profile.maxFt, Math.max(_cruiseFt, _legMaxAlt()), cloudTopFt(_clouds, 15))
        : chartTopFt(Math.max(_profile.maxFt, _cruiseFt, _legMaxAlt()));
    let yMax = _zoomMax ?? defMax;
    yMax = base + (yMax - base) * (e.deltaY > 0 ? 1.15 : 0.87);
    _zoomMax = Math.max(base + 500, Math.min(base + 120000, yMax));
    _draw();
}

function _onDown(e) {
    _dragging = true;
    _dragStartX = e.clientX;
    _canvas.style.cursor = 'grabbing';
}

function _onUp() {
    if (_dragging) {
        _dragging = false;
        _canvas.style.cursor = 'crosshair';
    }
}
let _lastTouchX = 0;

function _onTouchStart(e) {
    if (e.touches.length === 1) {
        e.preventDefault();
        _lastTouchX = e.touches[0].clientX;
        _hoverFrac = _fracFromX(e.touches[0].clientX);
        _hoverY = _yFromClient(e.touches[0].clientY);
        _draw();
        _emitHover();
    }
}

function _onTouchMove(e) {
    if (e.touches.length === 1) {
        e.preventDefault();
        _hoverFrac = _fracFromX(e.touches[0].clientX);
        _hoverY = _yFromClient(e.touches[0].clientY);
        _draw();
        _emitHover();
    }
}

function _haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const toRad = d => d * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
