import { state, memoGet, I18N } from './core.js';
import { getAirportByICAO, basePartielle, chargerBaseComplete } from './terrains.js';
import { getActiveAircraft } from './aircraft-fleet.js';
import { parseWaypointsField, formatWaypointsField } from './route-outils.js';
import { chargerModulesLourds } from './modules-lourds.js';
import { idbOpen, idbGet, idbPut, creerStores } from './idb.js';
import { legAltitudesFor, setLegAltitudes } from './leg-altitudes.js';

const DB_NAME = 'mt-plan-io';
const DIR_STORE = 'handles';
export function readCurrentPlan() {
    const toInput = document.getElementById('route-to-input');
    const dest = (toInput?.value || '').trim().toUpperCase();
    const dep = (state.requestedIcao || '').toUpperCase();
    const wps = [];
    const wpInput = document.getElementById('fp-waypoints');
    const codes = wpInput ? parseWaypointsField(wpInput.value) : [];
    for (const code of codes) {
        const apt = getAirportByICAO(code);
        if (apt?.freeWp && apt?.lat != null) {
            wps.push({ name: apt.name || code, lat: apt.lat, lon: apt.lon });
        } else {
            wps.push(code);
        }
    }
    const alt = document.getElementById('fp-cruise-alt')?.value;
    const tas = document.getElementById('fp-tas')?.value;
    const burn = document.getElementById('fp-burn')?.value;
    const night = document.getElementById('fp-night')?.checked;
    return {
        app: 'metar-taf-visualiseur', version: 1,
        dep, dest, wps,
        cruiseAltFt: alt ? parseInt(alt, 10) : null,
        tasKt: tas ? parseInt(tas, 10) : null,
        burnLph: burn ? parseInt(burn, 10) : null,
        night: night === true,
        // Escales (posés, touchés) et altitudes par branche : un plan rechargé les retrouve (audit du 06/12/2026).
        poses: [...(state.routePoses || [])],
        touches: [...(state.routeTouches || [])],
        legAltsFt: legAltitudesFor(state.route || [])?.alts ?? null,
    };
}

export function buildPlanJson(plan) {
    return JSON.stringify(plan, null, 2);
}

const POINTS_MAX = 100;
const dansBornes = (min, max) => (v) => v == null || (Number.isFinite(v) && v >= min && v <= max);
const altitudeValide = dansBornes(0, 60000), vitesseValide = dansBornes(1, 1000), consoValide = dansBornes(0, 5000);
const codeValide = (c) => typeof c === 'string' && /^[A-Z0-9][A-Z0-9-]{0,9}$/.test(c);
const escaleValide = (c) => typeof c === 'string' && codeValide(c.replace(/#\d+$/, ''));
const pointValide = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
const listeValide = (l, valide, max = POINTS_MAX) => l == null || (Array.isArray(l) && l.length <= max && l.every(valide));
const refuser = (cle) => { throw new Error(I18N[state.lang][cle]); };

export function parsePlanJson(text) {
    const p = JSON.parse(text);
    if (p?.app !== 'metar-taf-visualiseur' || !p.dep || !p.dest) return null;
    if (!codeValide(p.dep) || !codeValide(p.dest) || !listeValide(p.poses, escaleValide) || !listeValide(p.touches, escaleValide)) refuser('planErrCode');
    if (!listeValide(p.wps, w => codeValide(w) || pointValide(w))) refuser('planErrPoint');
    if (!altitudeValide(p.cruiseAltFt) || !vitesseValide(p.tasKt) || !consoValide(p.burnLph)
        || !listeValide(p.legAltsFt, altitudeValide, POINTS_MAX + 1)) refuser('planErrValeur');
    return p;
}
function _xmlDecode(s) {
    return String(s)
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&');
}
function aircraftMention() {
    const ac = getActiveAircraft();
    const parts = [];
    if (ac?.type) parts.push(ac.type);
    if (ac?.registration) parts.push(ac.registration);
    return parts.join(' · ');
}

export function buildGpx(plan) {
    const pts = planPoints(plan);
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const altM = plan?.cruiseAltFt ? Math.round(plan.cruiseAltFt * 0.3048) : null;
    const rtepts = pts.map(p => `    <rtept lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">${altM != null ? `<ele>${altM}</ele>` : ''}<name>${esc(p.name)}</name></rtept>`).join('\n');
    const avion = aircraftMention();
    const desc = avion ? `\n    <desc>${esc(avion)}</desc>` : '';
    const meta = avion ? `\n  <metadata><name>${esc(avion)}</name></metadata>` : '';
    return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="metar-taf-visualiseur" xmlns="http://www.topografix.com/GPX/1/1">${meta}
  <rte>${desc}
    <name>${esc(plan.dep)}-${esc(plan.dest)}</name>
${rtepts}
  </rte>
</gpx>`;
}
export function parseGpx(text) {
    const pts = [];
    const rte = /<rtept\b([^<>]*?)(\/>|>((?:(?!<\/?rtept)[\s\S])*?)<\/rtept>)/g;
    let m;
    while ((m = rte.exec(text)) !== null) {
        const p = _gpxPoint(m[1], m[2] === '/>' ? '' : (m[3] || ''));
        if (p) pts.push(p);
    }
    if (pts.length) return pts;
    const wpt = /<wpt\b([^<>]*?)(\/>|>((?:(?!<\/?wpt)[\s\S])*?)<\/wpt>)/g;
    while ((m = wpt.exec(text)) !== null) {
        const p = _gpxPoint(m[1], m[2] === '/>' ? '' : (m[3] || ''));
        if (p) pts.push(p);
    }
    return pts;
}
// <name>, en clair ou en CDATA (Google Earth, SkyDemon…).
function _nomXml(bloc) {
    const debut = bloc.indexOf('<name>');
    const m = debut >= 0 && bloc.slice(debut + 6).match(/^(?:\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*|([^<]*))<\/name>/);
    if (!m) return '';
    return (m[1] != null ? m[1] : _xmlDecode(m[2] || '')).trim();
}
function _gpxPoint(attrs, inner) {
    const lat = (attrs.match(/\blat=["']([-\d.]+)["']/) || [])[1];
    const lon = (attrs.match(/\blon=["']([-\d.]+)["']/) || [])[1];
    if (lat == null || lon == null) return null;
    const name = _nomXml(inner);
    return { lat: parseFloat(lat), lon: parseFloat(lon), name };
}

export function buildKml(plan) {
    const pts = planPoints(plan);
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const altM = plan?.cruiseAltFt ? Math.round(plan.cruiseAltFt * 0.3048) : null;
    const marks = pts.map(p =>
        `    <Placemark><name>${esc(p.name)}</name><Point>${altM != null ? '<altitudeMode>absolute</altitudeMode>' : ''}<coordinates>${p.lon.toFixed(6)},${p.lat.toFixed(6)},${altM != null ? altM : 0}</coordinates></Point></Placemark>`
    ).join('\n');
    const line = pts.map(p => `${p.lon.toFixed(6)},${p.lat.toFixed(6)},${altM != null ? altM : 0}`).join(' ');
    const avion = aircraftMention();
    const desc = avion ? `\n    <description>${esc(avion)}</description>` : '';
    return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${esc(plan.dep)}-${esc(plan.dest)}</name>${desc}
${marks}
    <Placemark><name>Route</name><LineString>${altM != null ? '<altitudeMode>absolute</altitudeMode>' : ''}<coordinates>${line}</coordinates></LineString></Placemark>
  </Document>
</kml>`;
}
export function parseKml(text) {
    const pts = [];
    const pm = /<Placemark\b[^<>]*>((?:(?!<Placemark\b)[\s\S])*?)<\/Placemark>/g;
    let m;
    while ((m = pm.exec(text)) !== null) {
        const block = m[1];
        const co = block.match(/<coordinates>([^<]*)<\/coordinates>/);
        if (!co) continue;
        if (/<LineString|<Polygon|<Track/.test(block)) continue;
        const xyz = co[1].trim().split(/[\s,]+/).map(Number);
        if (!isFinite(xyz[0]) || !isFinite(xyz[1])) continue;
        if (co[1].trim().split(/\s+/).length > 1) continue;
        pts.push({ lat: xyz[1], lon: xyz[0], name: _nomXml(block) });
    }
    return pts;
}

function coordsOf(code) {
    const apt = getAirportByICAO(code);
    const memo = memoGet(code);
    const lat = memo?.lat ?? apt?.lat ?? null;
    const lon = memo?.lon ?? apt?.lon ?? null;
    return (lat != null && lon != null) ? { lat, lon } : null;
}

export function planPoints(plan) {
    const seq = [plan.dep, ...(Array.isArray(plan.wps) ? plan.wps : []), plan.dest];
    const pts = [];
    for (const w of seq) {
        if (typeof w === 'string') {
            const c = coordsOf(w);
            if (c) pts.push({ ...c, name: w });
        } else if (w && typeof w.lat === 'number' && typeof w.lon === 'number') {
            pts.push({ lat: w.lat, lon: w.lon, name: w.name || 'WPT' });
        }
    }
    return pts;
}

const _idb = () => idbOpen(DB_NAME, 1, creerStores(DIR_STORE));
const _rememberDir = (handle) => idbPut(_idb, DIR_STORE, 'plan-dir', handle);
const _recallDir = () => idbGet(_idb, DIR_STORE, 'plan-dir');
export async function savePlanFile(filename, content, mime) {
    let dir = await _recallDir();
    if (dir) {
        try {
            if ((await dir.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
                dir = (await dir.requestPermission?.({ mode: 'readwrite' })) === 'granted' ? dir : null;
            }
        } catch { dir = null; }
    }
    if (!dir && window.showDirectoryPicker) {
        try {
            dir = await Promise.race([
                window.showDirectoryPicker({ mode: 'readwrite' }),
                new Promise((_, rej) => setTimeout(() => rej(new Error('picker-timeout')), 90000)),
            ]);
        } catch { dir = null; }
        if (dir) await _rememberDir(dir);
    }
    if (dir) {
        try {
            const fh = await dir.getFileHandle(filename, { create: true });
            const w = await fh.createWritable();
            await w.write(new Blob([content], { type: mime }));
            await w.close();
            return { ok: true, where: 'dossier' };
        } catch {  }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: mime }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return { ok: true, where: 'telechargement' };
}

function _setDeparture(icao) {
    const input = document.getElementById('icaoInput');
    if (input) {
        input.value = icao;
        document.getElementById('btn-fetch-metar')?.click();
    }
}

function _setDestination(icao) {
    const toInput = document.getElementById('route-to-input');
    if (!toInput) return;
    toInput.value = icao;
    const apt = getAirportByICAO(icao);
    const toNameEl = document.getElementById('route-to-name');
    if (toNameEl) toNameEl.textContent = apt?.name || '';
    toInput.dispatchEvent(new Event('input'));
}
function _safeWptName(raw, fallback = 'WPT') {
    const n = String(raw || '').replace(/[<>"'`=&;]/g, '').trim().slice(0, 24);
    return n || fallback;
}
function _resolvePoint(p) {
    const name = (p.name || '').trim().toUpperCase();
    if (/^[A-Z][A-Z0-9]{3}$/.test(name) && getAirportByICAO(name)) return name;
    document.dispatchEvent(new CustomEvent('restore-free-waypoint', {
        detail: { lat: p.lat, lon: p.lon, name: _safeWptName(p.name) },
    }));
    return null;
}
function _resolveEndpoint(p) {
    return _resolvePoint(p) || _createdCodes[_createdCodes.length - 1] || null;
}
let _createdCodes = [];
if (typeof document !== 'undefined') {
    document.addEventListener('free-waypoint-created', (e) => {
        if (e.detail?.icao) _createdCodes.push(e.detail.icao);
    });
}

export function restorePlan(planOrPoints, settings = null) {
    const points = Array.isArray(planOrPoints) ? planOrPoints : null;
    let plan = planOrPoints;
    if (points) {
        if (points.length < 2) return false;
        _createdCodes = [];
        const dep = _resolveEndpoint(points[0]);
        const dest = _resolveEndpoint(points[points.length - 1]);
        if (!dep || !dest) return false;
        plan = { dep, dest, wps: points.slice(1, -1) };
    }
    if (!plan?.dep || !plan?.dest) return false;
    _createdCodes = [];
    const freeCount = (plan.wps || [])
        .filter(w => w && typeof w.lat === 'number' && typeof w.lon === 'number').length;
    for (const w of (plan.wps || [])) {
        if (w && typeof w.lat === 'number' && typeof w.lon === 'number') {
            document.dispatchEvent(new CustomEvent('restore-free-waypoint', {
                detail: { lat: w.lat, lon: w.lon, name: _safeWptName(w.name) },
            }));
        }
    }
    if (_createdCodes.length < freeCount) {
        console.warn(`restorePlan : ${freeCount - _createdCodes.length} repère(s) libre(s) non créé(s) — étape(s) omise(s) de la route.`);
    }

    _setDeparture(plan.dep);
    const buildSeq = () => {
        let ci = 0;
        const codes = (plan.wps || [])
            .map(w => typeof w === 'string' ? w : (_createdCodes[ci++] ?? null))
            .filter(Boolean);
        return [plan.dep, ...codes, plan.dest];
    };
    state.route = buildSeq(); state.routePoses = []; state.routeTouches = [];
    _setDestination(plan.dest);
    state.route = buildSeq(); state.routePoses = []; state.routeTouches = [];
    window.dispatchEvent(new CustomEvent('route-changed'));
    const applySettings = (tries) => {
        const fp = document.getElementById('flight-planner-panel');
        const wpInput = document.getElementById('fp-waypoints');
        const retry = () => { if (tries > 0) setTimeout(() => applySettings(tries - 1), 800); };
        if (!fp || !wpInput) { retry(); return; }
        const head = fp.querySelector('.fp-route')?.textContent || '';
        if (!head.includes(plan.dep) || !head.includes(plan.dest)) { retry(); return; }

        const ordered = buildSeq().slice(1, -1);
        state.route = buildSeq();
        state.routePoses = [...(settings?.poses || [])];
        state.routeTouches = [...(settings?.touches || [])];
        wpInput.value = formatWaypointsField([...new Set(ordered)]);
        if (settings?.cruiseAltFt != null) { const el = document.getElementById('fp-cruise-alt'); if (el) el.value = settings.cruiseAltFt; }
        if (settings?.tasKt != null) { const el = document.getElementById('fp-tas'); if (el) el.value = settings.tasKt; }
        if (settings?.burnLph != null) { const el = document.getElementById('fp-burn'); if (el) el.value = settings.burnLph; }
        // Le fichier fixe la case « nuit » dans les deux sens : un plan de jour rechargé après un plan de nuit
        // n'hérite plus de la nuit (audit du 06/12/2026).
        if (typeof settings?.night === 'boolean') { const el = document.getElementById('fp-night'); if (el) el.checked = settings.night; }
        if (Array.isArray(settings?.legAltsFt) && settings.legAltsFt.length === state.route.length - 1) {
            setLegAltitudes(state.route, settings.legAltsFt);
        }
        wpInput.dispatchEvent(new Event('change'));
    };
    setTimeout(() => applySettings(20), 1500);
    return true;
}

async function restaurerApresChargement(plan, settings) {
    await chargerModulesLourds();
    return restorePlan(plan, settings);
}

export async function importPlanFile(file) {
    const text = await file.text();
    if (basePartielle()) await chargerBaseComplete();
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext === 'json') {
        const p = parsePlanJson(text);
        if (!p) throw new Error('JSON non reconnu (pas un plan de cette app)');
        return restaurerApresChargement(p, p);
    }
    if (ext === 'gpx') {
        if (!/<\/gpx\s*>/i.test(text)) throw new Error('GPX incomplet (balise </gpx> manquante) — fichier tronqué ?');
        const pts = parseGpx(text);
        if (pts.length < 2) throw new Error('GPX sans rtept/wpt exploitable');
        if (!listeValide(pts, pointValide)) refuser('planErrPoint');
        return restaurerApresChargement(pts);
    }
    if (ext === 'kml' || ext === 'xml') {
        if (!/<\/kml\s*>/i.test(text)) throw new Error('KML incomplet (balise </kml> manquante) — fichier tronqué ?');
        const pts = parseKml(text);
        if (pts.length < 2) throw new Error('KML sans Placemark Point exploitable');
        if (!listeValide(pts, pointValide)) refuser('planErrPoint');
        return restaurerApresChargement(pts);
    }
    throw new Error('Format non supporté : ' + ext);
}

export function initPlanIo() {
    const btn = document.getElementById('plan-io-btn');
    const menu = document.getElementById('plan-io-menu');
    if (!btn || !menu) return;

    const close = () => menu.classList.remove('visible');
    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        menu.classList.toggle('visible');
    });
    document.addEventListener('click', (e) => {
        if (!menu.contains(e.target) && e.target !== btn) close();
    });

    menu.querySelector('[data-act="save-json"]')?.addEventListener('click', async () => {
        close();
        const plan = readCurrentPlan();
        const d = new Date().toISOString().slice(0, 10);
        await savePlanFile(`Plan_${plan.dep}-${plan.dest}_${d}.json`, buildPlanJson(plan), 'application/json');
    });
    menu.querySelector('[data-act="save-gpx"]')?.addEventListener('click', async () => {
        close();
        const plan = readCurrentPlan();
        const d = new Date().toISOString().slice(0, 10);
        await savePlanFile(`Plan_${plan.dep}-${plan.dest}_${d}.gpx`, buildGpx(plan), 'application/gpx+xml');
    });
    menu.querySelector('[data-act="save-kml"]')?.addEventListener('click', async () => {
        close();
        const plan = readCurrentPlan();
        const d = new Date().toISOString().slice(0, 10);
        await savePlanFile(`Plan_${plan.dep}-${plan.dest}_${d}.kml`, buildKml(plan), 'application/vnd.google-earth.kml+xml');
    });
    menu.querySelector('[data-act="import"]')?.addEventListener('click', () => {
        close();
        let input = document.getElementById('plan-io-file');
        if (!input) {
            input = document.createElement('input');
            input.type = 'file';
            input.id = 'plan-io-file';
            input.accept = '.json,.gpx,.kml,.xml';
            input.style.display = 'none';
            document.body.appendChild(input);
            input.addEventListener('change', async () => {
                const f = input.files?.[0];
                input.value = '';
                if (!f) return;
                try {
                    await importPlanFile(f);
                } catch (err) {
                    const { choisirIntegre } = await import('./confirm-modal.js');
                    const fr = state.lang === 'fr';
                    choisirIntegre({ titre: fr ? 'Import impossible' : 'Import failed', message: err.message, icone: 'alert-triangle', choix: [{ label: 'OK', value: true }] });
                }
            });
        }
        input.click();
    });
}
