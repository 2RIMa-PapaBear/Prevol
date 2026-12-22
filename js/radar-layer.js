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
const CONTROLE_MS = 60 * 1000;
const RADAR_PERIME_MS = 30 * 60 * 1000;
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
const _derniereObservee = (images) => {
    const i = images.map(f => f.forecast).lastIndexOf(false);
    return i >= 0 ? i : images.length - 1;
};
export function imageApresRelecture(avant, apres, idx) {
    if (!avant.length || idx === _derniereObservee(avant)) return _derniereObservee(apres);
    const meme = apres.findIndex(f => f.time === avant[idx]?.time);
    return meme >= 0 ? meme : _derniereObservee(apres);
}
export function radarPerime(images, maintenant) {
    return images.length > 0 && maintenant - images[_derniereObservee(images)].time * 1000 > RADAR_PERIME_MS;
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
    let _lecture = null;
    let _manifesteLu = null;
    let _initOk = false;
    function _ensureInit() {
        _lecture ??= _loadManifest().then((mf) => {
            if (mf === _manifesteLu) return;
            const images = _buildRadarFrames(mf);
            frameIdx = imageApresRelecture(radarFrames, images, frameIdx);
            radarFrames = images;
            _manifesteLu = mf;
            _initOk = true;
        }).catch(e => {
            console.warn('Liste des images radar illisible :', e.message);
        }).finally(() => { _lecture = null; });
        return _lecture;
    }
    async function _relire() {
        if (!radarVisible || !_initOk || document.hidden) return;
        const avant = _manifesteLu;
        await _ensureInit();
        if (!radarVisible) return;
        if (_manifesteLu === avant) { _updateFrameLabel(); return; }
        _syncSliderMax();
        _showRadarFrame();
    }
    const _controle = setInterval(_relire, CONTROLE_MS);
    _controle?.unref?.();
    document.addEventListener('visibilitychange', _relire);

    function _annoncerHeure(f) {
        const ms = (image) => image.time * 1000;
        document.dispatchEvent(new CustomEvent('radar-heure', {
            detail: f ? { ms: ms(f), debut: ms(radarFrames[0]), fin: ms(radarFrames.at(-1)) } : null,
        }));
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
        _annoncerHeure(f);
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
        const isFr = state.lang === 'fr';
        const tag = radarPerime(radarFrames, Date.now()) ? (isFr ? 'pas à jour' : 'outdated')
            : f.forecast ? (isFr ? 'prév.' : 'fcst') : '';
        label.textContent = `${hhmm} Z${tag ? ' ' + tag : ''}`;
    }
    function mountControls(el, reglages = el) {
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
            </div>
            <div class="map-options-groupe precip-slider-group" role="group" aria-label="Radar" hidden>
                <span class="map-options-titre">Radar</span>
                <button class="precip-play-btn" aria-label="${isFr ? 'Lecture' : 'Play'}" title="${isFr ? 'Animation précipitations' : 'Precipitation animation'}">
                    <i data-lucide="play" style="width:14px;height:14px;"></i>
                </button>
                <input type="range" name="precip-frame" class="precip-slider" min="0" max="${Math.max(0, radarFrames.length - 1)}" value="${frameIdx}" step="1" aria-label="${isFr ? 'Horloge animation' : 'Animation clock'}">
                <span class="precip-time-label">—</span>
            </div>
        `;
        const [groupe, curseur] = tmp.children;
        _mountedGroups = [groupe, curseur];
        el.appendChild(groupe);
        reglages.appendChild(curseur);
        controlsEl = curseur;
        for (const root of _mountedGroups) window.lucide?.createIcons({ root });
        _majCurseur();
        const radarBtn = groupe.querySelector('.precip-toggle-radar');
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
                    signalerIndispo(reglages, isFr ? 'Radar indisponible, réessayez plus tard' : 'Radar unavailable, try again later');
                    _majCurseur();
                    return;
                }
                _showRadarFrame();
                _syncSliderMax();
            } else {
                _pause();
                _removeRadarLayer();
                _annoncerHeure(null);
            }
            _majCurseur();
        });
        curseur.querySelector('.precip-play-btn').addEventListener('click', async () => {
            await _ensureInit();
            _syncSliderMax();
            if (playing) _pause(); else _play();
        });
        const slider = curseur.querySelector('.precip-slider');
        slider.addEventListener('input', () => {
            _pause();
            _setFrame(parseInt(slider.value, 10));
        });
    }

    // Curseur et heure seulement radar affiché : éteint, il ne montrait qu'un point et un tiret.
    function _majCurseur() {
        if (controlsEl) controlsEl.hidden = !(radarVisible && radarFrames.length);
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
                _annoncerHeure(null);
            }
            _majCurseur();
        },
        preload() { return _ensureInit().then(_syncSliderMax); },
        destroy() {
            clearInterval(_controle);
            document.removeEventListener('visibilitychange', _relire);
            _pause();
            _removeRadarLayer();
            controlsEl = null;
        },
    };
}
