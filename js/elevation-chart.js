import { themeTokens } from './night-mode.js';
import { state, I18N } from './core.js';
import { horLabel, isRdpZone, routeBbox } from './airspace-profile.js';
import { chartTopFt, chartStepFt, flightProfilePoints, profileLengthKm, aerodromesVue3d, altitudeOnProfile, clearanceColor } from './route-elevation.js';
import {
    cloudTopFt, coverClass, chartCeilingFt, cloudBaseFt, cloudBaseColor, interpLevelValue, windAtAltitude,
    familleColonne, groupesCb, nuagesHautsPresents, aleaStable, repartitionNuages, indexerNuages, niveauA, SEUIL_MASSE_PCT,
} from './cloud-section.js';
import { initialBearingDeg } from './geo.js';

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
let _cloudRowHtml = '';
let _couches = [];
let _cbGroupes = [];
let _nuagesIndex = [];
let _nuagesImg = null;
let _cloudVersion = 0;
let _vue3d = null;
let _altEspacesFt = null;
let _jeton3d = 0;
let _hote3d = null;
let _bulle3d = null;
let _bouton3d = null;
let _conteneur = null;
let _boutonsEspaces = [];
function _t(cle) {
    return (I18N[state.lang] || I18N.fr)[cle];
}
export function donneesCoupe() {
    if (!_profile?.points?.length) return null;
    return {
        profile: _profile,
        waypoints: _waypoints,
        legProfilePts: _fpPts,
        legSegs: _legAltSegments(),
        cruiseFt: _cruiseFt,
        altitudeEspacesFt: _altEspacesFt ?? Math.max(_cruiseFt, _legMaxAlt()),
        noTerrain: _noTerrain,
        nuages: _clouds,
        clearanceRegFt: _clearanceRegFt,
        clearanceLegalFt: _clearanceLegalFt,
        plafondFt: _echelleVerticale().yMax,
        depart: _fromIcao,
        arrivee: _toIcao,
    };
}
function _plafondDefautFt() {
    return _clouds
        ? chartCeilingFt(_profile.maxFt, Math.max(_cruiseFt, _legMaxAlt()), cloudTopFt(_clouds, 15))
        : chartTopFt(Math.max(_profile.maxFt, _cruiseFt, _legMaxAlt()));
}
function _echelleVerticale() {
    const yMin = Math.min(0, _profile.minFt);
    let yMax = _zoomMax ?? _plafondDefautFt();
    if (yMax - yMin < 500) yMax = yMin + 500;
    return { yMin, yMax };
}
function _majBouton3d() {
    if (!_bouton3d) return;
    const en3d = _hote3d !== null;
    _bouton3d.textContent = _t(en3d ? 'vue2dBouton' : 'vue3dBouton');
    _bouton3d.setAttribute('aria-pressed', en3d ? 'true' : 'false');
    for (const b of _boutonsEspaces) b.textContent = `${_t('espaces3dBouton')} · ${b.dataset.icao}`;
}
async function _ouvrirEspaces3d(aero, declencheur) {
    try {
        const m = await import('./vue-terrain-fenetre.js');
        m.ouvrirVueTerrain({ ...aero, declencheur });
    } catch (e) {
        _afficherEchec3d();
    }
}
function _quitter3d(redessiner = true) {
    const etaitOuvert = _hote3d !== null;
    _jeton3d++;
    if (_vue3d) { _vue3d.detruire(); _vue3d = null; }
    if (_hote3d) { _hote3d.remove(); _hote3d = null; }
    _bulle3d = null;
    if (_canvas) _canvas.style.display = 'block';
    if (_cloudRow) _cloudRow.style.display = '';
    _majBouton3d();
    if (redessiner && etaitOuvert && _profile) _draw();
}
function _bulleSurvol3d(info) {
    if (!_bulle3d) return;
    if (!info) { _bulle3d.hidden = true; return; }
    const tr = I18N[state.lang] || I18N.fr;
    const inconnu = _noTerrain || info.noTerrain;
    const nm = Math.round(info.frac * _distTotalKm / 1.852);
    const marge = Math.round(info.margeFt);
    _bulle3d.replaceChildren();
    const ligne = (txt, couleur) => {
        const d = document.createElement('div');
        d.textContent = txt;
        if (couleur) d.style.color = couleur;
        _bulle3d.appendChild(d);
    };
    if (inconnu) {
        ligne(tr.elevReliefInconnu);
        ligne(`${nm} NM`);
        ligne(tr.elevMargeInconnue, clearanceColor(NaN));
    } else {
        ligne(`${Math.round(info.solFt)} ft`, '#FB923C');
        ligne(`${nm} NM`);
        ligne(marge >= 0 ? `+${marge} ft` : `${marge} ft`, clearanceColor(marge, _clearanceRegFt, _clearanceLegalFt));
    }
    if (info.zones?.length) ligne(info.zones.join(', '));
    _bulle3d.hidden = false;
}
async function _entrer3d() {
    const jeton = ++_jeton3d;
    const brut = donneesCoupe();
    if (!brut || !_conteneur) return;
    const hote = document.createElement('div');
    hote.className = 'elev-3d';
    const msg = document.createElement('div');
    msg.className = 'elev-3d-message';
    msg.textContent = _t('vue3dChargement');
    hote.appendChild(msg);
    _hote3d = hote;
    if (_canvas) _canvas.style.display = 'none';
    if (_cloudRow) _cloudRow.style.display = 'none';
    _conteneur.appendChild(hote);
    _majBouton3d();
    try {
        const [ui, scn, aps, ter] = await Promise.all([
            import('./vue-3d-ui.js'), import('./scene-couloir-3d.js'), import('./airspaces.js'), import('./terrain-tiles.js'),
        ]);
        if (jeton !== _jeton3d) return;
        const donnees = scn.assemblerDonneesCoupe(brut);
        const bbox = routeBbox(donnees.profile.points, 0.1);
        const espaces = bbox ? await aps.fetchAirspacesForBbox(bbox[0], bbox[1], bbox[2], bbox[3]).catch(() => []) : [];
        if (jeton !== _jeton3d) return;
        const echantillon = scn.pointsEchantillonCoupe(donnees.profile, donnees.waypoints);
        const metres = await ter.sampleElevationsTerrarium(echantillon).catch(() => null);
        if (jeton !== _jeton3d) return;
        const altitudes = Array.isArray(metres) ? metres.map(m => Number.isFinite(m) ? m * 3.28084 : null) : null;
        const scene = scn.construireCouloir({ ...donnees, espaces: espaces || [], altitudes });
        msg.remove();
        _bulle3d = document.createElement('div');
        _bulle3d.className = 'elev-3d-bulle';
        _bulle3d.hidden = true;
        hote.appendChild(_bulle3d);
        _vue3d = ui.monterVue3d(hote, scene, {
            type: 'couloir',
            onSurvol: (s) => _bulleSurvol3d(s && Number.isFinite(s.frac) ? scn.pointProche(scene, s.frac) : null),
        });
    } catch (e) {
        if (jeton === _jeton3d) {
            _quitter3d();
            _afficherEchec3d();
        }
    }
}
function _afficherEchec3d() {
    if (!_conteneur) return;
    const e = document.createElement('div');
    e.className = 'elev-3d-message';
    e.textContent = _t('vue3dEchec');
    _conteneur.appendChild(e);
    setTimeout(() => e.remove(), 4000);
}
function _basculer3d() {
    if (_hote3d) _quitter3d();
    else _entrer3d();
}
function _resetNuages(sec) {
    _clouds = sec;
    _cloudHi = null;
    _couches = couchesNuageuses(sec?.samples);
    _cbGroupes = groupesCb(sec?.samples);
    _nuagesIndex = indexerNuages(sec?.samples);
    _nuagesImg = null;
    _cloudVersion++;
}
export function renderElevationChart(containerId, profile, cruiseAltFt, fromIcao, toIcao, waypoints = null, routeAirspaces = null, legProfile = null, clearanceRegFt = 1000, clearanceLegalFt = 0, altitudeEspacesFt = null) {
    _clearanceRegFt = Number.isFinite(clearanceRegFt) && clearanceRegFt > 0 ? clearanceRegFt : 1000;
    _clearanceLegalFt = Number.isFinite(clearanceLegalFt) && clearanceLegalFt > 0 ? clearanceLegalFt : 0;
    const container = document.getElementById(containerId);
    if (!container || !profile?.points?.length) {
        clearElevationChart(containerId);
        return;
    }

    _quitter3d(false);
    container.style.display = 'block';
    _profile = profile;
    _altEspacesFt = Number.isFinite(altitudeEspacesFt) && altitudeEspacesFt > 0 ? altitudeEspacesFt : null;
    _noTerrain = !!profile.noTerrain;
    _cruiseFt = cruiseAltFt || 0;
    _waypoints = (waypoints && waypoints.length > 2) ? waypoints : null;
    _zones = routeAirspaces || null;
    _fromIcao = fromIcao || '';
    _toIcao = toIcao || '';
    _zoomMax = null;
    _hoverFrac = null;
    _hoverY = null;
    _fpPts = null;
    _resetNuages(null);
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
    _resetNuages((sec && Array.isArray(sec.samples) && sec.samples.length) ? sec : null);
    if (_canvas) {
        const h = (_clouds ? 150 + CLOUD_BAND_H + CLOUD_BASE_H : 150) + 'px';
        if (_canvas.style.height !== h) _canvas.style.height = h;
    }
    _draw();
}
export function _debugScale() { return _lastScale; }
export function clearElevationChart(containerId) {
    _quitter3d(false);
    const container = document.getElementById(containerId);
    if (container) container.style.display = 'none';
    if (_canvas && _canvas.parentElement === container) {
        _detachListeners();
        _canvas.remove();
        _canvas = null;
        _ctx = null;
    }
    _profile = null;
    _altEspacesFt = null;
    _fpPts = null;
    _bouton3d = null;
    _boutonsEspaces = [];
    _conteneur = null;
    _legProfile = null;
    _resetNuages(null);
    _cloudRow = null;
    _cloudRowHtml = '';
}

function _ensureCanvas(container) {
    const old = document.getElementById('elevation-canvas');
    if (old) { _detachListeners(); old.remove(); }

    const title = document.createElement('div');
    title.className = 'elev-title';
    title.style.cssText = 'font-size:var(--fs-legende); color:var(--text-muted); margin-bottom:4px; font-weight:600;';
    _conteneur = container;
    _bouton3d = document.createElement('button');
    _bouton3d.type = 'button';
    _bouton3d.className = 'elev-bascule-3d';
    _bouton3d.addEventListener('click', _basculer3d);
    const texteTitre = document.createElement('span');
    texteTitre.className = 'elev-titre-texte';
    title.append(texteTitre, _bouton3d);
    _boutonsEspaces = aerodromesVue3d(_profile?.points, _fromIcao, _toIcao).map(aero => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'elev-bascule-3d';
        b.dataset.icao = aero.icao;
        b.addEventListener('click', () => _ouvrirEspaces3d(aero, b));
        title.appendChild(b);
        return b;
    });
    _majBouton3d();

    _canvas = document.createElement('canvas');
    _canvas.id = 'elevation-canvas';
    _canvas.style.cssText = 'width:100%; height:150px; cursor:crosshair; display:block;';
    _ctx = _canvas.getContext('2d');

    _cloudRow = document.createElement('div');
    _cloudRow.className = 'elev-cloud-row';
    _cloudRow.hidden = true;
    _cloudRowHtml = '';
    _cloudRow.addEventListener('click', (e) => {
        const b = e.target.closest?.('[data-hpa]');
        if (!b) return;
        const hPa = Number(b.dataset.hpa);
        _cloudHi = _cloudHi === hPa ? null : hPa;
        _draw();
    });

    container.innerHTML = '';
    container.appendChild(title);
    container.appendChild(_canvas);
    container.appendChild(_cloudRow);

    _attachListeners();
    if (window.ResizeObserver) {
        // Redessin à l'image suivante : le canvas redimensionné dans le rappel relançait l'observateur.
        let raf = 0;
        const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(_draw); });
        ro.observe(_canvas);
        _canvas._ro = ro;
    }
}

function _draw() {
    if (!_ctx || !_canvas || !_profile) return;
    const T = themeTokens();
    const isFr = (document.documentElement.lang || 'fr') === 'fr';
    const cloudCeil = _clouds ? _plafondDefautFt() : null;
    const hasClouds = !!(_clouds?.samples?.some(s => (s.levels || [])
        .some(l => l.cover >= 12.5 && l.altFt <= (_zoomMax ?? cloudCeil))));
    const titleEl = _canvas.parentElement?.querySelector('.elev-titre-texte');
    if (titleEl) {
        titleEl.textContent = (isFr
            ? `Profil d'élévation — ${_fromIcao} → ${_toIcao}`
            : `Elevation profile — ${_fromIcao} → ${_toIcao}`)
            + (hasClouds ? (I18N[state.lang] || I18N.fr).elevCloudsTitle : '');
    }
    _majBouton3d();

    const dpr = window.devicePixelRatio || 1;
    const cw = _canvas.clientWidth;
    // Profil masqué (section repliée, panneau caché, redimensionnement) : largeur nulle, rien à dessiner.
    // Sans cette garde, l'image des nuages de largeur 0 faisait échouer drawImage (InvalidStateError).
    if (cw < 1) return;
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
    const { yMin, yMax } = _echelleVerticale();
    _lastScale = { yMin, yMax };
    _renderCloudRow();

    const xOf = frac => PAD.left + frac * plotW;
    const yOf = elev => padT + (1 - (elev - yMin) / (yMax - yMin)) * plotH;
    const skyGrad = _ctx.createLinearGradient(0, padT + plotH, 0, padT);
    skyGrad.addColorStop(0, '#E8F3F7');
    skyGrad.addColorStop(1, '#A9D6EA');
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
    _drawCloudMasses(cw, ch, dpr, xOf, yOf, plotW, plotH, padT, yMin, yMax);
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
            _ctx.strokeStyle = '#D52B1E';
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
            _ctx.fillStyle = Number.isFinite(altVol) ? '#D52B1E' : '#FBBF24';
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
                _ctx.fillStyle = '#D52B1E';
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
            // Relief indisponible : ni altitude du sol ni marge, plutôt qu'une marge calculée sur un sol à 0 ft
            // (audit du 06/12/2026).
            const lines = _noTerrain ? [
                (I18N[state.lang] || I18N.fr).elevReliefInconnu,
                `${nm} NM`,
                (I18N[state.lang] || I18N.fr).elevMargeInconnue,
            ] : [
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
            const colors = _noTerrain ? [T.muted, T.muted, T.muted] : ['#FB923C', T.muted, clearanceColor(clearance, _clearanceRegFt, _clearanceLegalFt)];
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
    return initialBearingDeg(a.lat, a.lon, b.lat, b.lon);
}
function _cheminCumulus(p, ombre, x0, w, base, h, graine) {
    const n = Math.max(3, Math.round(w / 7));
    for (let i = 0; i <= n; i++) {
        const t = i / n, x = x0 + t * w;
        const hh = h * Math.pow(Math.sin(Math.PI * (0.08 + 0.84 * t)), 0.65);
        const r = Math.max(3, Math.min(h * 0.34, hh * 0.42) * (0.8 + 0.45 * aleaStable(graine * 11 + i)));
        p.moveTo(x + r, base - hh + r);
        p.arc(x, base - hh + r, r, 0, Math.PI * 2);
        p.rect(x - w / n / 2 - 0.5, base - hh + r, w / n + 1, Math.max(0, hh - r));
        if (i % 2 === 0 && hh > 7) {
            const q = r * 0.75, y = base - hh * 0.3;
            ombre.moveTo(x + q, y);
            ombre.arc(x, y, q, 0, Math.PI * 2);
        }
    }
}
function _cheminCouche(p, ombre, x0, w, base, h, graine) {
    const n = Math.max(4, Math.round(w / 9)), haut = [], bas = [];
    for (let i = 0; i <= n; i++) {
        const t = i / n, x = x0 + t * w;
        const e = Math.pow(Math.sin(Math.PI * (0.03 + 0.94 * t)), 0.45);
        haut.push([x, base - h * e * (0.74 + 0.26 * aleaStable(graine * 7 + i))]);
        bas.push([x, base - h * 0.1 * e * aleaStable(graine * 5 + i)]);
    }
    p.moveTo(x0, base - 1);
    haut.forEach((a, i) => {
        const b = haut[i + 1] || a;
        p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    });
    p.lineTo(x0 + w, base - 1);
    for (let i = n; i >= 0; i--) {
        const a = bas[i], b = bas[i - 1] || a;
        p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    p.closePath();
    ombre.ellipse(x0 + w / 2, base - h * 0.08, w * 0.36, h * 0.2, 0, 0, Math.PI * 2);
}
// Le sommet n'est pas connu du modèle : la tour et son enclume restent un dessin.
function _cheminCb(p, ombre, ombreFoncee, cx, base, top, W) {
    const n = 7;
    for (let k = 0; k <= n; k++) {
        const y = base + (top - base) * (k / n);
        const r = W * (0.17 + 0.09 * aleaStable(k + 3));
        const dx = W * 0.2 * (aleaStable(k + 9) - 0.5);
        p.moveTo(cx + dx + r, y);
        p.arc(cx + dx, y, r, 0, Math.PI * 2);
        if (k < n) {
            const q = r * 0.55;
            ombre.moveTo(cx + dx - r * 0.2 + q, y);
            ombre.arc(cx + dx - r * 0.2, y, q, 0, Math.PI * 2);
        }
    }
    p.rect(cx - W * 0.16, top, W * 0.32, base - top);
    for (let i = -2; i <= 2; i++) {
        const x = cx + i * W * 0.2, r = W * 0.14;
        p.moveTo(x + r, base);
        p.arc(x, base, r, 0, Math.PI * 2);
        ombreFoncee.moveTo(x + r * 0.6, base + r * 0.5);
        ombreFoncee.arc(x, base + r * 0.5, r * 0.6, 0, Math.PI * 2);
    }
    p.moveTo(cx - W * 0.5, top + W * 0.06);
    p.bezierCurveTo(cx - W * 0.35, top - W * 0.16, cx + W * 0.4, top - W * 0.2, cx + W * 1.25, top - W * 0.06);
    p.bezierCurveTo(cx + W * 0.7, top + W * 0.05, cx + W * 0.3, top + W * 0.12, cx + W * 0.12, top + W * 0.18);
    p.closePath();
}
// Image mise en cache : _draw repasse à chaque survol, le dessin ne se refait que si l'échelle ou la taille change.
function _imageNuages(cw, ch, dpr, xOf, yOf, plotW, plotH, padT, yMin, yMax) {
    const cle = [_cloudVersion, cw, ch, dpr, padT, yMin, yMax, state.lang].join('|');
    if (_nuagesImg?.cle === cle) return _nuagesImg.canvas;
    const creer = () => {
        const c = document.createElement('canvas');
        c.width = cw * dpr;
        c.height = ch * dpr;
        const q = c.getContext('2d');
        q.setTransform(dpr, 0, 0, dpr, 0, 0);
        return [c, q];
    };
    const [sortie, cs] = creer(), [cTrait, qTrait] = creer(), [cFond, qFond] = creer();
    cs.beginPath();
    cs.rect(PAD.left, padT, plotW, plotH);
    cs.clip();
    const poser = (p, ombre, ombreFoncee) => {
        for (const q of [qTrait, qFond]) {
            q.globalCompositeOperation = 'source-over';
            q.clearRect(0, 0, cw, ch);
        }
        qTrait.strokeStyle = qTrait.fillStyle = '#334155';
        qTrait.lineWidth = 1.6;
        qTrait.stroke(p);
        qTrait.fill(p);
        qFond.fillStyle = '#FFFFFF';
        qFond.fill(p);
        qFond.globalCompositeOperation = 'source-atop';
        qFond.fillStyle = '#DCE8EC';
        qFond.fill(ombre);
        if (ombreFoncee) { qFond.fillStyle = '#C9D3D9'; qFond.fill(ombreFoncee); }
        cs.drawImage(cTrait, 0, 0, cw, ch);
        cs.drawImage(cFond, 0, 0, cw, ch);
    };
    // Du plus haut au plus bas : les nuages bas passent devant.
    const niveaux = [...new Set(_nuagesIndex.flatMap(s => [...s.parHpa.keys()]))].sort((a, b) => a - b);
    for (const hPa of niveaux) {
        const p = new Path2D(), ombre = new Path2D();
        const segs = repartitionNuages(f => (niveauA(_nuagesIndex, hPa, f)?.cover ?? 0) / 100, plotW, hPa);
        for (const s of segs) {
            const m = niveauA(_nuagesIndex, hPa, Math.min(1, (s.x + s.w / 2) / plotW));
            if (!m) continue;
            const bande = yOf(m.altFt - m.demiBasFt) - yOf(m.altFt + m.demiHautFt);
            const dev = m.famille === 'developpement';
            const h = Math.max(7, bande * (0.5 + 0.5 * s.cover) * (dev ? 1.25 : 1));
            // Centré sur l'altitude du niveau : la ligne de la couche traverse le nuage. La base plate reste un dessin.
            const base = yOf(m.altFt) + h / 2;
            if (base < padT || base - h > padT + plotH) continue;
            (dev ? _cheminCumulus : _cheminCouche)(p, ombre, PAD.left + s.x, s.w, base, h, s.k + hPa);
        }
        poser(p, ombre);
    }
    if (_cbGroupes.length) {
        const W = Math.min(84, plotW * 0.12);
        const tr = I18N[state.lang] || I18N.fr;
        for (const g of _cbGroupes) {
            const p = new Path2D(), ombre = new Path2D(), ombreFoncee = new Path2D();
            const cx = xOf(g.frac);
            // Enclume gardée dans le cadre si le sommet y tient ; sinon la tour est coupée en haut du graphique.
            const yHaut = yOf(Math.max(g.sommetFt, 13000));
            _cheminCb(p, ombre, ombreFoncee, cx, yOf(g.baseFt), yHaut >= padT ? Math.max(yHaut, padT + W * 0.22) : yHaut, W);
            poser(p, ombre, ombreFoncee);
            cs.font = 'bold 11px "DM Sans", sans-serif';
            const aGauche = cx - xOf(0) > plotW / 2;
            cs.textAlign = aGauche ? 'right' : 'left';
            const xTxt = cx + (aGauche ? -W * 0.5 : W * 0.5);
            cs.lineWidth = 3;
            cs.lineJoin = 'round';
            cs.strokeStyle = 'rgba(255,255,255,0.9)';
            cs.strokeText(tr.elevCbPossible, xTxt, padT + 14);
            cs.fillStyle = '#A32D2D';
            cs.fillText(tr.elevCbPossible, xTxt, padT + 14);
        }
    }
    _nuagesImg = { cle, canvas: sortie };
    return sortie;
}
function _drawCloudMasses(cw, ch, dpr, xOf, yOf, plotW, plotH, padT, yMin, yMax) {
    if (!_clouds?.samples?.length) return;
    _ctx.drawImage(_imageNuages(cw, ch, dpr, xOf, yOf, plotW, plotH, padT, yMin, yMax), 0, 0, cw, ch);
    _drawCloudMarkers(yOf, plotW, plotH, padT, yMin, yMax);
}
// Couches nuageuses de la route (une par niveau de pression), numérotées de la plus basse à la plus haute :
// altitude médiane le long de la route et couverture maximale. Détail dans la rangée « Nuages » sous le graphe.
// altBasFt et altHautFt bornent les altitudes où la couche est dessinée (null si elle ne l'est nulle part).
export function couchesNuageuses(samples) {
    const perLayer = new Map();
    for (const s of samples || []) {
        const { familles } = familleColonne(s);
        for (const lv of s.levels || []) {
            if (!coverClass(lv.cover) || !Number.isFinite(lv.altFt)) continue;
            const e = perLayer.get(lv.hPa) || { cover: 0, alts: [], dessinees: [], famille: 'couche' };
            e.cover = Math.max(e.cover, lv.cover);
            e.alts.push(lv.altFt);
            if (lv.cover >= SEUIL_MASSE_PCT) e.dessinees.push(lv.altFt);
            if (familles.get(lv.hPa) === 'developpement') e.famille = 'developpement';
            perLayer.set(lv.hPa, e);
        }
    }
    return [...perLayer].map(([hPa, e]) => {
        e.alts.sort((a, b) => a - b);
        return {
            hPa, altFt: e.alts[Math.floor(e.alts.length / 2)], cover: e.cover, cls: coverClass(e.cover), famille: e.famille,
            altBasFt: e.dessinees.length ? Math.min(...e.dessinees) : null,
            altHautFt: e.dessinees.length ? Math.max(...e.dessinees) : null,
        };
    }).sort((a, b) => a.altFt - b.altFt).map((c, i) => ({ ...c, n: i + 1 }));
}
// Couches réellement visibles à l'échelle du profil. Elles gardent leur numéro quand le zoom en masque d'autres.
export function couchesVisibles(couches, yMin, yMax) {
    return (couches || []).filter(c => c.altBasFt != null && c.altBasFt <= yMax && c.altHautFt >= yMin);
}
function _drawCloudMarkers(yOf, plotW, plotH, padT, yMin, yMax) {
    const couches = couchesVisibles(_couches, yMin, yMax);
    if (!couches.length) return;
    const x = PAD.left + 9;
    let lastY = Infinity;
    for (const c of couches) {
        const yLayer = yOf(c.altFt);
        const hi = _cloudHi === c.hPa;
        if (yLayer >= padT && yLayer <= padT + plotH) {
            _ctx.save();
            _ctx.setLineDash(hi ? [] : [3, 3]);
            _ctx.strokeStyle = hi ? 'rgba(37,99,235,0.95)' : 'rgba(100,116,139,0.55)';
            _ctx.lineWidth = hi ? 1.6 : 1;
            _ctx.beginPath();
            _ctx.moveTo(x + 7, yLayer);
            _ctx.lineTo(PAD.left + plotW, yLayer);
            _ctx.stroke();
            _ctx.restore();
        }
        // Ronds empilés sans chevauchement quand deux couches sont proches, et toujours dans le cadre
        const y = Math.max(padT + 8, Math.min(yLayer, lastY - 15, padT + plotH - 8));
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
    const tr = I18N[state.lang] || I18N.fr;
    const couches = couchesVisibles(_couches, _lastScale?.yMin ?? -Infinity, _lastScale?.yMax ?? Infinity);
    const samples = _clouds?.samples;
    const pastilles = couches.map(c =>
        `<button type="button" class="elev-cloud-chip" data-hpa="${c.hPa}" aria-pressed="${_cloudHi === c.hPa}" title="${tr.elevCloudChipTitle}">`
        + `<span class="elev-cloud-num">${c.n}</span>${c.cls} ${Math.round(c.cover)} % · ${_fmtAlt(c.altFt)} · ${c.famille === 'developpement' ? tr.elevFamDev : tr.elevFamLayer}</button>`);
    // Le risque de CB reste affiché quel que soit le zoom, même si la tour sort du cadre.
    if (_cbGroupes.length) pastilles.push(`<span class="elev-cloud-note elev-cloud-note-cb">${tr.elevCbPossible} · ${tr.elevCbCheck}</span>`);
    if (nuagesHautsPresents(samples)) pastilles.push(`<span class="elev-cloud-note">${tr.elevHighClouds}</span>`);
    if (samples?.length) pastilles.push(`<span class="elev-cloud-note">${tr.elevBaseModel}</span>`);
    const html = pastilles.length ? `<span class="elev-cloud-lbl">${tr.elevCloudsLbl}</span>${pastilles.join('')}` : '';
    if (html === _cloudRowHtml) return;
    _cloudRowHtml = html;
    _cloudRow.hidden = !html;
    _cloudRow.innerHTML = html;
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
    h.strokeStyle = 'rgba(220,38,38,0.50)';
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
                _ctx.strokeStyle = 'rgba(220,38,38,0.9)';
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
                _ctx.strokeStyle = rdp ? 'rgba(220,38,38,0.5)' : 'rgba(56,189,248,0.5)';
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

// Point en route projeté sur le segment de profil le plus proche, pas posé sur le point de profil le plus
// proche : les changements d'altitude du dessin tombent à l'aplomb du point (audit du 06/12/2026).
export function fracSurProfil(points, wp) {
    if (!Array.isArray(points) || !wp) return null;
    const pts = points.filter(p => p.lat != null && p.lon != null && Number.isFinite(p.frac));
    if (!pts.length) return null;
    if (pts.length === 1) return pts[0].frac;
    const k = Math.cos(wp.lat * Math.PI / 180);
    let best = null, bestD = Infinity;
    for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        const ax = (a.lon - wp.lon) * k, ay = a.lat - wp.lat;
        const bx = (b.lon - wp.lon) * k, by = b.lat - wp.lat;
        const dx = bx - ax, dy = by - ay;
        const l2 = dx * dx + dy * dy;
        const u = l2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
        const d = (ax + u * dx) ** 2 + (ay + u * dy) ** 2;
        if (d < bestD) { bestD = d; best = a.frac + u * (b.frac - a.frac); }
    }
    return best;
}
function _findWaypointFrac(wp) {
    if (!_profile?.points || !wp) return null;
    return fracSurProfil(_profile.points, wp);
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
    let yMax = _zoomMax ?? _plafondDefautFt();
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


if (typeof window !== 'undefined') window.addEventListener('lang-changed', () => _majBouton3d());
