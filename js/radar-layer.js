import { state } from './core.js';
const SOURCES = [
    {
        name: 'LibreWXR',
        url: 'https://api.librewxr.net/public/weather-maps.json',
        attribution: '© LibreWXR (EUMETNET OPERA) CC-BY 4.0',
        maxNativeZoom: 12,
    },
    {
        name: 'RainViewer',
        url: 'https://api.rainviewer.com/public/weather-maps.json',
        attribution: '© RainViewer',
        maxNativeZoom: 7,
    },
];
const MANIFEST_TTL_MS = 10 * 60 * 1000;
const DEFAULT_SPEED_MS = 600;
const TILE_SIZE = 256;
const RADAR_COLOR = 2;
const RADAR_SMOOTH = 1;
let _manifest = null;
let _manifestTs = 0;
let _source = null;
async function _loadManifest() {
    if (_manifest && Date.now() - _manifestTs < MANIFEST_TTL_MS) return _manifest;
    let lastErr = null;
    for (const src of SOURCES) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 12000);
        try {
            const res = await fetch(src.url, { signal: controller.signal });
            if (!res.ok) throw new Error(src.name + ' HTTP ' + res.status);
            const mf = await res.json();
            if (!mf?.radar?.past?.length) throw new Error(src.name + ' : aucune frame radar');
            _manifest = mf;
            _manifestTs = Date.now();
            _source = src;
            return _manifest;
        } catch (e) {
            lastErr = e;
            console.warn('Manifeste radar ' + src.name + ' indisponible :', e.message);
        } finally {
            clearTimeout(timeoutId);
        }
    }
    throw lastErr || new Error('Aucun manifeste radar disponible');
}
function _buildRadarFrames(manifest) {
    const past = (manifest.radar?.past || []).map(f => ({ ...f, forecast: false }));
    const nowcast = (manifest.radar?.nowcast || []).map(f => ({ ...f, forecast: true }));
    return [...past, ...nowcast];
}
function _tileUrl(host, path, color, smooth) {
    return `${host}${path}/${TILE_SIZE}/{z}/{x}/{y}/${color}/${smooth || 0}_1.png`;
}
export function createPrecipController(map) {
    let radarFrames = [];
    let radarLayer = null;
    let radarVisible = false;
    let frameIdx = 0;
    let playing = false;
    let playTimer = null;
    let speedMs = DEFAULT_SPEED_MS;
    let controlsEl = null;
    let _mountedGroups = [];
    let _initPromise = null;
    let _initOk = false;
    function _ensureInit() {
        if (_initOk && _initPromise) return _initPromise;
        _initPromise = (async () => {
            const mf = await _loadManifest();
            radarFrames = _buildRadarFrames(mf);
            const lastPastIdx = radarFrames.map(f => f.forecast).lastIndexOf(false);
            frameIdx = lastPastIdx >= 0 ? lastPastIdx : radarFrames.length - 1;
            _initOk = true;
        })().catch(e => {
            console.warn('Precip controller init failed:', e);
            _initOk = false;
            _initPromise = null;
        });
        return _initPromise;
    }

    function _removeRadarLayer() {
        if (radarLayer) { map.removeLayer(radarLayer); radarLayer = null; }
    }
    function _showRadarFrame() {
        if (!radarVisible || radarFrames.length === 0) return;
        const host = _manifest?.host;
        if (!host) return;
        const f = radarFrames[frameIdx];
        if (!f) return;
        const url = _tileUrl(host, f.path, RADAR_COLOR, RADAR_SMOOTH);
        _removeRadarLayer();
        // Panneau propre, à côté de tilePane dans rotatePane : dans tilePane, le radar passerait sous la page VAC (vac-circuits.js : 250).
        if (!map.getPane('radar-tuiles')) {
            const pane = map.createPane('radar-tuiles', map.getPane('rotatePane'));
            pane.style.zIndex = 300;
            pane.style.pointerEvents = 'none';
        }
        radarLayer = L.tileLayer(url, {
            opacity: 0.65,
            tileSize: TILE_SIZE,
            attribution: _source?.attribution || '© RainViewer',
            maxNativeZoom: _source?.maxNativeZoom,
            pane: 'radar-tuiles',
        }).addTo(map);
        _updateFrameLabel();
    }

    function _play() {
        if (playing || radarFrames.length < 2) return;
        playing = true;
        playTimer = setInterval(() => {
            frameIdx = (frameIdx + 1) % radarFrames.length;
            _showRadarFrame();
            _syncSlider();
        }, speedMs);
        _updatePlayBtn();
    }

    function _pause() {
        if (playTimer) { clearInterval(playTimer); playTimer = null; }
        playing = false;
        _updatePlayBtn();
    }

    function _setFrame(i) {
        frameIdx = Math.max(0, Math.min(radarFrames.length - 1, i));
        _showRadarFrame();
        _syncSlider();
    }

    function _updatePlayBtn() {
        if (!controlsEl) return;
        const btn = controlsEl.querySelector('.precip-play-btn');
        const icon = controlsEl.querySelector('.precip-play-btn i');
        if (!btn || !icon) return;
        if (playing) {
            icon.setAttribute('data-lucide', 'pause');
            btn.setAttribute('aria-label', state.lang === 'fr' ? 'Pause' : 'Pause');
        } else {
            icon.setAttribute('data-lucide', 'play');
            btn.setAttribute('aria-label', state.lang === 'fr' ? 'Lecture' : 'Play');
        }
        if (window.lucide) window.lucide.createIcons({ root: controlsEl });
    }

    function _syncSlider() {
        if (!controlsEl) return;
        const slider = controlsEl.querySelector('.precip-slider');
        if (slider) slider.value = String(frameIdx);
    }

    function _updateFrameLabel() {
        if (!controlsEl) return;
        const label = controlsEl.querySelector('.precip-time-label');
        if (!label) return;
        const f = radarFrames[frameIdx];
        if (!f) { label.style.display = 'none'; label.textContent = '—'; return; }
        label.style.display = '';
        const d = new Date(f.time * 1000);
        const pad = n => String(n).padStart(2, '0');
        const hhmm = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
        const tag = f.forecast ? (state.lang === 'fr' ? 'prév.' : 'fcst') : '';
        label.textContent = `${hhmm} Z${tag ? ' ' + tag : ''}`;
    }
    function mountControls(el) {
        controlsEl = el;
        const isFr = state.lang === 'fr';
        _mountedGroups.forEach(n => n.remove());
        _mountedGroups = [];
        const tmp = document.createElement('div');
        tmp.innerHTML = `
            <div class="precip-control-group">
                <button class="precip-toggle precip-toggle-radar" data-layer="radar" aria-pressed="false" title="${isFr ? 'Couches radar — LibreWXR (EUMETNET OPERA), secours RainViewer' : 'Radar layers — LibreWXR (EUMETNET OPERA), RainViewer fallback'}">
                    <i data-lucide="cloud-rain" style="width:14px;height:14px;"></i>
                    <span>${isFr ? 'Radar' : 'Radar'}</span>
                </button>
                <button class="precip-play-btn" aria-label="${isFr ? 'Lecture' : 'Play'}" title="${isFr ? 'Animation précipitations' : 'Precipitation animation'}">
                    <i data-lucide="play" style="width:14px;height:14px;"></i>
                </button>
            </div>
            <div class="precip-slider-group">
                <input type="range" name="precip-frame" class="precip-slider" min="0" max="${Math.max(0, radarFrames.length - 1)}" value="${frameIdx}" step="1" aria-label="${isFr ? 'Horloge animation' : 'Animation clock'}">
                <span class="precip-time-label">—</span>
            </div>
        `;
        while (tmp.firstChild) { _mountedGroups.push(tmp.firstChild); el.appendChild(tmp.firstChild); }

        if (window.lucide) window.lucide.createIcons({ root: el });
        _majCurseur();
        const radarBtn = el.querySelector('.precip-toggle-radar');
        radarBtn?.addEventListener('click', async () => {
            radarVisible = !radarVisible;
            radarBtn.classList.toggle('active', radarVisible);
            radarBtn.setAttribute('aria-pressed', String(radarVisible));
            if (radarVisible) {
                await _ensureInit();
                // Les deux sources ont échoué : le bouton s'éteint et le dit (audit du 06/12/2026).
                if (!_initOk) {
                    radarVisible = false;
                    radarBtn.classList.remove('active');
                    radarBtn.setAttribute('aria-pressed', 'false');
                    const { signalerIndispo } = await import('./wind-layer.js');
                    signalerIndispo(radarBtn.parentElement, isFr ? 'Radar indisponible, réessayez plus tard' : 'Radar unavailable, try again later');
                    _majCurseur();
                    return;
                }
                _showRadarFrame();
                _syncSliderMax();
            } else {
                _pause();
                _removeRadarLayer();
            }
            _majCurseur();
        });
        el.querySelector('.precip-play-btn')?.addEventListener('click', async () => {
            await _ensureInit();
            if (playing) _pause(); else _play();
        });
        const slider = el.querySelector('.precip-slider');
        slider?.addEventListener('input', () => {
            _pause();
            _setFrame(parseInt(slider.value, 10));
        });
    }

    // Curseur et heure seulement radar affiché : éteint, il ne montrait qu'un point et un tiret.
    function _majCurseur() {
        const g = controlsEl?.querySelector('.precip-slider-group');
        if (g) g.style.display = radarVisible && radarFrames.length ? '' : 'none';
    }

    function _syncSliderMax() {
        _majCurseur();
        if (!controlsEl) return;
        const slider = controlsEl.querySelector('.precip-slider');
        if (slider) slider.max = String(Math.max(0, radarFrames.length - 1));
        _syncSlider();
        _updateFrameLabel();
    }

    return {
        mountControls,
        async toggleRadar(on) {
            radarVisible = on;
            if (on) {
                await _ensureInit();
                _syncSliderMax();
                _showRadarFrame();
            } else {
                _pause();
                _removeRadarLayer();
            }
            _majCurseur();
        },
        preload() { return _ensureInit().then(_syncSliderMax); },
        destroy() {
            _pause();
            _removeRadarLayer();
            controlsEl = null;
        },
    };
}
