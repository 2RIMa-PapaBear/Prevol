import { state, escapeHtml } from './core.js';
import { poserTraduit } from './textes-langue.js';
import { getSiaRunways, getSiaAirfield, loadSiaAux } from './sia-data.js';
import { fetchVac, loadPdfjs } from './vac-viewer.js';
import { georeferencerVac } from './vac-georef.js';
import { loadRadioPoints } from './radio-points.js';

const PDFJS_WORKER_URL = new URL('../vendor/pdfjs-worker-4.10.38.min.js', import.meta.url).href;

let _dataPromise = null;

function loadCircuits() {
    if (!_dataPromise) {
        _dataPromise = (async () => {
            try {
                const r = await fetch('data/vac-circuits.json',
                    { cache: 'no-store', signal: AbortSignal.timeout(8000) });
                if (!r.ok) return null;
                const d = await r.json();
                return d && d.items ? d : null;
            } catch { return null; }
        })();
        _dataPromise.then(d => { if (!d) _dataPromise = null; }).catch(() => { });
    }
    return _dataPromise;
}
export async function getCircuitsFor(icao) {
    const d = await loadCircuits();
    return d?.items?.[String(icao || '').toUpperCase()] || null;
}

const NM_PER_DEG_LAT = 60;
const _rad = d => d * Math.PI / 180;
export function buildPatternPoints(pattern, runway) {
    if (!pattern || !runway || !runway.t1 || !runway.t2) return null;
    const qfu = String(pattern.qfu || '').toUpperCase();
    const t1 = runway.t1, t2 = runway.t2;
    const served = String(t1.id).toUpperCase() === qfu ? t1
        : String(t2.id).toUpperCase() === qfu ? t2 : null;
    const far = served === t1 ? t2 : served === t2 ? t1 : null;
    if (!served || !far) return null;
    const coslat = Math.cos(_rad(served.lat));
    const toEn = (lat, lon) => ({
        E: (lon - served.lon) * coslat * NM_PER_DEG_LAT,
        N: (lat - served.lat) * NM_PER_DEG_LAT,
    });
    const toLatLon = (p) => [
        served.lat + p.N / NM_PER_DEG_LAT,
        served.lon + p.E / (coslat * NM_PER_DEG_LAT),
    ];

    const f = toEn(far.lat, far.lon);
    const lenNm = Math.hypot(f.E, f.N) || (runway.len ? runway.len / 1852 : 0.8);
    if (!lenNm) return null;
    const along = { E: f.E / lenNm, N: f.N / lenNm };
    const left = { E: -along.N, N: along.E };
    const sens = pattern.sens === 'D' ? 'D' : pattern.sens === 'G' ? 'G' : (pattern.sens ?? null);
    const side = sens === 'D' ? { E: -left.E, N: -left.N } : left;

    const beyond = Math.max(0.05, Number(pattern.geo?.beyond) || 0.4);
    const offset = Math.max(0.15, Number(pattern.geo?.offset) || 1.0);
    const move = (p, dir, dist) => ({ E: p.E + dir.E * dist, N: p.N + dir.N * dist });

    const P0 = { E: 0, N: 0 };
    const P1 = move(move(P0, along, lenNm), along, beyond * lenNm);
    const P2 = move(P1, side, offset * lenNm);
    const P3 = move(move(P0, along, -beyond * lenNm), side, offset * lenNm);
    const P4 = move(move(P0, along, -0.18 * lenNm), side, 0.55 * offset * lenNm);
    const P5 = move(P0, along, -0.10 * lenNm);

    let headingDeg = (Math.atan2(along.E, along.N) * 180 / Math.PI + 360) % 360;
    return {
        pts: [P0, P1, P2, P3, P4, P5].map(toLatLon),
        headingDeg,
        sens,
        servedId: String(served.id).toUpperCase(),
        lenNm,
    };
}

// Empreinte d'un PDF VAC, calculée comme dans scripts/georef-vac.mjs (16 premiers caractères du SHA-256).
async function _empreinte(bytes) {
    if (!crypto?.subtle) return null;
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
        .map(o => o.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

// Calage enregistré à la mise à jour AIRAC (calage), ou ancien calage manuel vérifié (calageSecours) :
// valable seulement pour le PDF dont il porte l'empreinte.
async function _calageEnregistre(code, bytes, cle) {
    const c = (await getCircuitsFor(code))?.[cle];
    if (!c?.bounds || !c.vacHash || c.vacHash !== await _empreinte(bytes)) return null;
    return { page: c.page || 1, bounds: c.bounds, rotDeg: c.rotDeg || 0, confirme: c.confirme !== false, pisteVerifiee: c.pisteVerifiee !== false };
}

// Rectangle d'une page tournée d'un nombre impair de quarts de tour autour de son centre : hauteur et largeur
// (en mètres) échangées.
export function _boundsTournes(bounds, quarts) {
    if (quarts % 2 === 0) return bounds;
    const [[s, w], [n, e]] = bounds;
    const la = (s + n) / 2, lo = (w + e) / 2, cs = Math.cos(la * Math.PI / 180);
    const demiLat = (e - w) / 2 * cs, demiLon = (n - s) / 2 / cs;
    return [[la - demiLat, lo - demiLon], [la + demiLat, lo + demiLon]];
}

// Le calage est linéaire en latitude, mais Leaflet étire l'image linéairement en Mercator : le milieu d'une carte
// de grande étendue remontait vers le nord (EBOS : 170 m, EBBE : 290 m, 23/12/2026). Bandes horizontales de la
// page à recopier pour compenser : [ligne source, hauteur source, ligne d'arrivée, hauteur], ou null sous un pixel.
export function bandesMercator(sud, nord, hauteur, pas = 8) {
    const merc = (la) => Math.asinh(Math.tan(la * Math.PI / 180));
    const yN = merc(nord), yS = merc(sud);
    const source = (y) => (nord - Math.atan(Math.sinh(yN - y / hauteur * (yN - yS))) * 180 / Math.PI) / (nord - sud) * hauteur;
    if (!(nord > sud) || Math.abs(source(hauteur / 2) - hauteur / 2) < 1) return null;
    const bandes = [];
    for (let y = 0; y < hauteur; y += pas) {
        const h = Math.min(pas, hauteur - y), s0 = Math.max(0, source(y)), s1 = Math.min(hauteur, source(y + h));
        bandes.push([s0, s1 - s0, y, h]);
    }
    return bandes;
}

function _redresser(cv, [[sud], [nord]]) {
    const bandes = bandesMercator(sud, nord, cv.height);
    if (!bandes) return cv;
    const out = document.createElement('canvas');
    out.width = cv.width;
    out.height = cv.height;
    const c = out.getContext('2d');
    for (const [sy, sh, y, h] of bandes) c.drawImage(cv, 0, sy, cv.width, sh, 0, y, cv.width, h);
    return out;
}

// Page légèrement de travers : taille et rectangle géographique du cadre droit qui contient la page tournée de
// rotDeg autour de son centre, ou null si elle est déjà droite.
export function cadreTourne([[s, w], [n, e]], largeur, hauteur, rotDeg) {
    if (!(Math.abs(rotDeg) > 0.05)) return null;
    const a = Math.abs(rotDeg) * Math.PI / 180;
    const l = Math.ceil(largeur * Math.cos(a) + hauteur * Math.sin(a));
    const h = Math.ceil(hauteur * Math.cos(a) + largeur * Math.sin(a));
    const la = (s + n) / 2, lo = (w + e) / 2;
    const dLa = (n - s) / 2 * h / hauteur, dLo = (e - w) / 2 * l / largeur;
    return { largeur: l, hauteur: h, bounds: [[la - dLa, lo - dLo], [la + dLa, lo + dLo]] };
}

// La rotation est faite dans l'image, pas en CSS : la propriété rotate faisait aussi tourner le déplacement posé
// par Leaflet, et la page partait de 100 m à 20 km selon le terrain vu avant (LFRO, LFLS, LFKG, 23/12/2026).
// Les bandes blanches latérales sont retirées ici : un clip-path droit ne suivrait plus la page tournée.
function _poserDroite(cv, bounds, rotDeg, marges) {
    const cadre = cadreTourne(bounds, cv.width, cv.height, rotDeg);
    if (!cadre) return { cv, bounds, marges };
    const out = document.createElement('canvas');
    out.width = cadre.largeur;
    out.height = cadre.hauteur;
    const c = out.getContext('2d');
    c.translate(out.width / 2, out.height / 2);
    c.rotate(-rotDeg * Math.PI / 180);
    const x = (marges?.g || 0) * cv.width, l = cv.width - x - (marges?.d || 0) * cv.width;
    c.drawImage(cv, x, 0, l, cv.height, x - cv.width / 2, -cv.height / 2, l, cv.height);
    return { cv: out, bounds: cadre.bounds, marges: null };
}

// Bandes blanches à gauche et à droite du contenu de la page, en fraction de sa largeur.
// Elles sont masquées à l'affichage (clip-path) : le calage reste celui de la page entière.
function _margesLaterales(c2, w, h) {
    try {
        const px = c2.getImageData(0, 0, w, h).data;
        const contenu = x => {
            for (let y = 0; y < h; y += 2) {
                const i = (y * w + x) * 4;
                if (px[i] < 225 || px[i + 1] < 225 || px[i + 2] < 225) return true;
            }
            return false;
        };
        let g = 0, d = w - 1;
        while (g < d && !contenu(g)) g++;
        while (d > g && !contenu(d)) d--;
        if (d - g < w * 0.5) return null;
        const jeu = Math.round(w * 0.003);
        return { g: Math.max(0, g - jeu) / w, d: Math.max(0, w - 1 - d - jeu) / w };
    } catch { return null; }
}

// Page « ATTERRISSAGE À VUE » entière, avec son fond blanc. Le calage vient de data/vac-circuits.json ;
// il n'est recalculé ici que si le PDF reçu est plus récent que ces données.
const _vacCalques = new Map();
function _calqueVac(icao, arpRepli) {
    const code = String(icao || '').toUpperCase();
    const prec = _vacCalques.get(code);
    if (prec) return prec;
    const p = (async () => {
        const data = await fetchVac(code);
        if (!data) return null;
        await loadSiaAux().catch(() => { });
        const af = getSiaAirfield(code);
        const arp = Number.isFinite(af?.lat) && Number.isFinite(af?.lon) ? { lat: af.lat, lon: af.lon } : arpRepli;
        if (!arp) return null;
        const lib = await loadPdfjs();
        const bytes = new Uint8Array(await data.blob.arrayBuffer());
        const ouvrir = () => lib.getDocument({ data: bytes.slice(), isEvalSupported: false, fontExtraProperties: true }).promise;
        let pdf;
        try { pdf = await ouvrir(); } catch {
            window.pdfjsWorker ??= await import(PDFJS_WORKER_URL);
            pdf = await ouvrir();
        }
        try {
            let geo = await _calageEnregistre(code, bytes, 'calage');
            if (!geo) {
                const vrps = ((await loadRadioPoints().catch(() => null))?.vrp || [])
                    .filter(v => v.cc === 'FR' && Math.abs(v.lat - arp.lat) < 0.4 && Math.abs(v.lon - arp.lon) < 0.6);
                geo = await georeferencerVac(pdf, lib.OPS, arp, getSiaRunways(code) || [], vrps,
                    { surPiste: (await getCircuitsFor(code))?.calerSurPiste ?? 'auto' });
                if (!geo?.confirme) geo = await _calageEnregistre(code, bytes, 'calageSecours') || geo;
            }
            if (!geo) return null;
            const page = await pdf.getPage(geo.page);
            const echelle = Math.min(6, Math.max(2, 2400 / Math.max(...page.view.slice(2))));
            // Carte dessinée couchée (VAC belges, nord à gauche : rotDeg ≈ -90) : la page est tournée par quarts
            // de tour au rendu, et le reste est redressé dans l'image par _poserDroite.
            const quarts = Math.round((geo.rotDeg || 0) / 90);
            const vp = page.getViewport({ scale: echelle, rotation: (((page.rotate || 0) - quarts * 90) % 360 + 360) % 360 });
            if (quarts) geo = { ...geo, bounds: _boundsTournes(geo.bounds, quarts), rotDeg: geo.rotDeg - quarts * 90 };
            const cv = document.createElement('canvas');
            cv.width = Math.ceil(vp.width);
            cv.height = Math.ceil(vp.height);
            const c2 = cv.getContext('2d');
            await page.render({ canvasContext: c2, viewport: vp }).promise;
            const pose = _poserDroite(cv, geo.bounds, geo.rotDeg || 0, _margesLaterales(c2, cv.width, cv.height));
            const blob = await new Promise(res => _redresser(pose.cv, pose.bounds).toBlob(res, 'image/png'));
            if (!blob) return null;
            // Calage non confirmé et sans calage de secours, ou piste dessinée non retrouvée sur les seuils SIA
            // (LFOI, 23/12/2026 : 147 m d'écart sans alerte) : la page est posée, mais signalée.
            return { url: URL.createObjectURL(blob), bounds: pose.bounds, page: geo.page, marges: pose.marges, approx: geo.confirme === false || geo.pisteVerifiee === false };
        } finally { pdf.destroy?.(); }
    })().catch(e => { console.info('Carte VAC : positionnement impossible —', e?.message || e); return null; });
    p.then(r => { if (!r) _vacCalques.delete(code); });
    _vacCalques.set(code, p);
    return p;
}

const MIN_ZOOM = 11;
export function mountCircuitVacButton(row, ctx) {
    const isFr = () => state.lang === 'fr';
    const group = document.createElement('div');
    group.className = 'precip-control-group';
    poserTraduit(group, (fr) => `
        <button class="precip-toggle vac-circuit-btn" aria-pressed="false"
                title="${fr ? 'Carte VAC (atterrissage à vue) posée sur la carte (zoom ≥ 11)' : 'VAC chart (visual landing) laid on the map (zoom ≥ 11)'}">
            <i data-lucide="plane-takeoff" style="width:14px;height:14px;"></i>
            <span>${fr ? 'Circuit VAC' : 'VAC pattern'}</span>
        </button>`);
    row.appendChild(group);
    if (window.lucide) window.lucide.createIcons({ root: group });
    const btn = group.querySelector('.vac-circuit-btn');

    const st = { active: false, layer: null, layerIcao: null, img: null, marges: null, icao: null, drawing: false, pendingDraw: null };

    // Une seule feuille de style, même si le bouton est monté plusieurs fois (audit du 06/12/2026).
    const _style = document.getElementById('vac-circuits-style') || document.createElement('style');
    _style.id = 'vac-circuits-style';
    _style.textContent = `
        .vac-circuit-btn[aria-pressed="true"] { background:rgba(15,23,42,.92); color:#F8FAFC; }
        .vac-circuit-label { display:flex;align-items:center;gap:5px;padding:3px 8px;border-radius:6px;
            background:rgba(253,253,253,.94);border:1px solid rgba(15,23,42,.55);color:#0B1220;
            font:700 11px/1.25 'DM Mono',monospace;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.35); }
        .vac-circuit-label .vac-badge { background:#F59E0B;color:#1C1917;border-radius:4px;
            padding:1px 4px;font-size:9px;font-weight:800;letter-spacing:.02em; }
        .vac-circuit-label.dark { background:rgba(10,16,30,.92);border-color:rgba(248,250,252,.35);color:#F8FAFC; }`;
    if (!_style.isConnected) document.head.appendChild(_style);

    const allSt = { layer: null, imgs: new Map(), pending: new Set() };

    // Première couche au-dessus du fond de carte : radar (300), espaces aériens (overlayPane 400), route (450),
    // puis repères passent tous devant la page VAC. Le z-index ne compte que dans rotatePane (leaflet-rotate),
    // qui porte le fond de carte (tilePane 200) : hors de ce panneau, 250 passerait sous le fond.
    function _imgPane(map) {
        const P = 'vac-circuits-img';
        if (!map.getPane(P)) {
            const pane = map.createPane(P, map.getPane('rotatePane'));
            pane.style.zIndex = 250;
            pane.style.pointerEvents = 'none';
        }
        return P;
    }
    function _rogner(img, marges) {
        const el = img?.getElement?.();
        if (!el || !marges) return;
        el.style.clipPath = `inset(0 ${(marges.d * 100).toFixed(2)}% 0 ${(marges.g * 100).toFixed(2)}%)`;
    }

    // Mode navigation : départ, arrivée, étapes posées et dégagement choisi (route), plus les dégagements
    // proposés autour de l'arrivée (proposes). Mode local : aucun, le départ a son propre calque.
    function _terrainsRoute() {
        if (!document.body.classList.contains('mode-nav')) return { route: new Set(), proposes: new Set() };
        const up = c => String(c || '').trim().toUpperCase();
        const valide = c => /^[A-Z][A-Z0-9]{3}$/.test(c);
        const dest = up(document.getElementById('route-to-input')?.value);
        const seq = Array.isArray(state.route) && state.route.length >= 2 ? state.route.map(up) : [];
        const depart = seq[0] || up(document.getElementById('route-from-input')?.value) || up(ctx.getIcao?.());
        const poses = new Set((state.routePoses || []).map(c => up(c).replace(/#\d+$/, '')));
        const etapes = seq.slice(1, -1).filter(c => poses.has(c));
        const route = new Set([depart, dest, ...etapes, up(state.diversionIcao)].filter(valide));
        const proposes = new Set((dest ? state.degagementsProposes || [] : []).map(up).filter(c => valide(c) && !route.has(c)));
        return { route, proposes };
    }

    function _syncAllOverlays() {
        const map = ctx.getMap?.();
        if (!map || !st.active || !allSt.layer) return;
        if (map.getZoom() < MIN_ZOOM) {
            if (map.hasLayer(allSt.layer)) map.removeLayer(allSt.layer);
            return;
        }
        if (!map.hasLayer(allSt.layer)) allSt.layer.addTo(map);
        const { route, proposes } = _terrainsRoute();
        // Dégagements proposés : chargés seulement près de la vue, pour ne pas rendre six PDF d'un coup.
        const vue = map.getBounds().pad(0.5);
        // Position du terrain : base SIA, sinon base des terrains (VAC belges et luxembourgeoises).
        const position = (icao) => {
            const af = getSiaAirfield(icao);
            return Number.isFinite(af?.lat) && Number.isFinite(af?.lon) ? { lat: af.lat, lon: af.lon } : ctx.getAirportLatLon?.(icao) || null;
        };
        const aCharger = [...route, ...[...proposes].filter(icao => {
            const pos = position(icao);
            return pos && vue.contains([pos.lat, pos.lon]);
        })];
        for (const icao of aCharger) {
            if (allSt.imgs.has(icao) || allSt.pending.has(icao)) continue;
            allSt.pending.add(icao);
            _calqueVac(icao, position(icao)).then(c => {
                allSt.pending.delete(icao);
                if (!c || !st.active || !allSt.layer) return;
                const img = L.imageOverlay(c.url, c.bounds, { pane: _imgPane(map), interactive: false, className: 'vac-circuit-img' });
                allSt.layer.addLayer(img);
                _rogner(img, c.marges);
                // Pages voisines qui se chevauchent : un dégagement proposé ne cache pas un terrain de la route.
                if (!route.has(icao)) img.bringToBack();
                const badge = c.approx ? _badgeApprox(c.bounds, icao).addTo(allSt.layer) : null;
                allSt.imgs.set(icao, { img, badge });
            }).catch(() => { allSt.pending.delete(icao); });
        }
        for (const [icao, e] of [...allSt.imgs]) {
            if (!route.has(icao) && !proposes.has(icao)) {
                allSt.layer.removeLayer(e.img);
                if (e.badge) allSt.layer.removeLayer(e.badge);
                allSt.imgs.delete(icao);
            }
        }
    }

    function _disposeAllOverlays() {
        const map = ctx.getMap?.();
        if (map && allSt.layer && map.hasLayer(allSt.layer)) map.removeLayer(allSt.layer);
        allSt.imgs.clear();
        allSt.pending.clear();
        allSt.layer = null;
    }

    function _chevron(a, b, map) {
        const pa = map.latLngToLayerPoint(a), pb = map.latLngToLayerPoint(b);
        const deg = Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180 / Math.PI;
        const clat = (a[0] + b[0]) / 2, clon = (a[1] + b[1]) / 2;
        return L.marker([clat, clon], {
            icon: L.divIcon({
                className: 'vac-chev-pin',
                iconSize: [0, 0],
                html: `<svg style="transform: rotate(${deg.toFixed(1)}deg);" width="13" height="9" viewBox="0 0 13 9"><path d="M2.5 1 L10 4.5 L2.5 8" fill="none" stroke="#0B1220" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
            }),
            interactive: false, keyboard: false, zIndexOffset: -350,
        });
    }

    // Étiquette posée au bord nord de la page VAC dont le calage automatique n'est pas confirmé.
    function _badgeApprox(bounds, icao) {
        const isFrL = isFr();
        const b = L.latLngBounds(bounds);
        const dark = !document.documentElement?.classList?.contains('theme-light');
        return L.marker([b.getNorth(), b.getCenter().lng], {
            icon: L.divIcon({
                className: 'vac-circuit-lbl-pin',
                iconSize: [0, 0],
                html: `<div class="vac-circuit-label${dark ? ' dark' : ''}"><span>${escapeHtml(icao)}</span>`
                    + `<span class="vac-badge">${isFrL ? 'calage approximatif' : 'approximate placement'}</span></div>`,
            }),
            interactive: false, keyboard: false, zIndexOffset: 500,
        });
    }

    function _label(pattern, geo, mid) {
        const isFrL = isFr();
        const sensTxt = pattern.sens === 'G' ? (isFrL ? 'main gauche' : 'left hand')
            : pattern.sens === 'D' ? (isFrL ? 'main droite' : 'right hand')
                : (isFrL ? 'sens à vérifier' : 'sense to verify');
        const alt = pattern.altFt != null
            ? (pattern.aalFt != null ? `${pattern.altFt} ft (${pattern.aalFt} AAL)` : `${pattern.altFt} ft`)
            : (isFrL ? 'altitude à vérifier' : 'altitude to verify');
        const dark = !document.documentElement?.classList?.contains('theme-light');
        return L.marker(mid, {
            icon: L.divIcon({
                className: 'vac-circuit-lbl-pin',
                iconSize: [0, 0],
                html: `<div class="vac-circuit-label${dark ? ' dark' : ''}">` +
                    `<span>QFU ${escapeHtml(String(pattern.qfu))} · ${escapeHtml(sensTxt)} · ${escapeHtml(alt)}</span>` +
                    `${pattern.verified ? '' : `<span class="vac-badge">${isFrL ? 'à vérifier' : 'check'}</span>`}</div>`,
            }),
            interactive: true, keyboard: false, zIndexOffset: 500,
        });
    }

    async function _circuitsVectoriels(icao, lg, map) {
        const ad = await getCircuitsFor(icao).catch(() => null);
        if (!ad) return false;
        const runways = getSiaRunways(icao) || [];
        let any = false;
        for (const pattern of (ad.patterns || [])) {
            const rw = runways.find(r => String(r.d).split('/').some(x => x.trim() === String(pattern.qfu).toUpperCase())
                || [r.t1?.id, r.t2?.id].some(x => String(x || '').toUpperCase() === String(pattern.qfu).toUpperCase()));
            if (!rw) continue;
            const geo = buildPatternPoints(pattern, rw);
            if (!geo) continue;
            any = true;
            L.polyline(geo.pts, { color: '#FFFFFF', weight: 4, opacity: .85, lineCap: 'round', lineJoin: 'round' }).addTo(lg);
            L.polyline(geo.pts, { color: '#0B1220', weight: 2, opacity: .95, lineCap: 'round', lineJoin: 'round' }).addTo(lg);
            if (geo.sens === 'G' || geo.sens === 'D') {
                for (let i = 0; i + 1 < geo.pts.length; i++) _chevron(geo.pts[i], geo.pts[i + 1], map).addTo(lg);
            }
            const mid = [(geo.pts[2][0] + geo.pts[3][0]) / 2, (geo.pts[2][1] + geo.pts[3][1]) / 2];
            _label(pattern, geo, mid).addTo(lg);
        }
        return any;
    }

    async function _draw(icao) {
        const map = ctx.getMap?.();
        if (!map || !icao) return;
        // Changement de terrain pendant un rendu : la demande est gardée et dessinée juste après,
        // sinon la carte restait sur l'ancien terrain.
        if (st.drawing) { st.pendingDraw = icao; return; }
        st.drawing = true;
        st.pendingDraw = null;
        st.icao = icao;
        const _next = () => { const n = st.pendingDraw; st.pendingDraw = null; if (n) _draw(n); };
        try {
            _oublierCalque();
            const lg = L.layerGroup();
            let any = false;
            const calque = await _calqueVac(icao, ctx.getAirportLatLon?.());
            if (calque && st.icao === icao) {
                st.img = L.imageOverlay(calque.url, calque.bounds, { pane: _imgPane(map), interactive: false, className: 'vac-circuit-img' }).addTo(lg);
                st.marges = calque.marges;
                if (calque.approx) _badgeApprox(calque.bounds, icao).addTo(lg);
                any = true;
            } else {
                any = await _circuitsVectoriels(icao, lg, map);
            }
            if (!any || st.icao !== icao) return;
            st.layer = lg;
            st.layerIcao = icao;
            _applyVisibility();
        } finally { st.drawing = false; _next(); }
    }

    // Calque du terrain précédent : retiré de la carte et oublié, pour ne jamais le réafficher sur un autre terrain.
    function _oublierCalque() {
        const map = ctx.getMap?.();
        if (map && st.layer) map.removeLayer(st.layer);
        st.layer = null;
        st.layerIcao = null;
        st.img = null;
    }

    function _applyVisibility() {
        const map = ctx.getMap?.();
        if (!map || !st.layer) return;
        const visible = st.active && map.getZoom() >= MIN_ZOOM;
        if (visible && !map.hasLayer(st.layer)) st.layer.addTo(map);
        if (!visible && map.hasLayer(st.layer)) map.removeLayer(st.layer);
        _rogner(st.img, st.marges);
    }

    function _activate() {
        const map = ctx.getMap?.();
        const icao = ctx.getIcao?.();
        if (!map || !icao) return;
        st.active = true;
        btn.setAttribute('aria-pressed', 'true');
        btn.classList.add('active');
        document.dispatchEvent(new CustomEvent('vac-circuits-active', { detail: { active: true } }));
        // Mode local : centrage sur le terrain ; mode navigation : la vue de la route est conservée
        const ll = ctx.getAirportLatLon?.();
        if (ll && !document.body.classList.contains('mode-nav')) map.setView([ll.lat, ll.lon], 13, { animate: true });
        map.on('zoomend', _applyVisibility);
        if (!allSt.layer) allSt.layer = L.layerGroup();
        map.on('moveend', _syncAllOverlays);
        map.on('zoomend', _syncAllOverlays);
        _syncAllOverlays();
        _syncDepart(icao);
        // Carte déjà posée (2e activation, même terrain) : réaffichée tout de suite, sans attendre un zoom.
        if (st.layer && st.layerIcao === icao && !document.body.classList.contains('mode-nav')) _applyVisibility();
    }

    function _deactivate() {
        st.active = false;
        btn.setAttribute('aria-pressed', 'false');
        btn.classList.remove('active');
        document.dispatchEvent(new CustomEvent('vac-circuits-active', { detail: { active: false } }));
        const map = ctx.getMap?.();
        if (map) {
            map.off('zoomend', _applyVisibility);
            map.off('moveend', _syncAllOverlays);
            map.off('zoomend', _syncAllOverlays);
            if (st.layer) map.removeLayer(st.layer);
        }
        _disposeAllOverlays();
    }

    btn.addEventListener('click', () => { st.active ? _deactivate() : _activate(); });
    // Carte du terrain de départ : mode local uniquement
    function _syncDepart(icao) {
        if (document.body.classList.contains('mode-nav')) {
            _oublierCalque();
            return;
        }
        const cible = icao || st.icao || ctx.getIcao?.();
        if (!st.layer || st.layerIcao !== cible) _draw(cible);
    }
    const _resync = () => { if (st.active) { _syncDepart(ctx.getIcao?.()); _syncAllOverlays(); } };
    window.addEventListener('navplan-changed', _resync);
    document.addEventListener('route-drawn', _resync);
    document.addEventListener('diversion-changed', _resync);
    document.addEventListener('degagements-proposes', _resync);
    // Bascule local / navigation (classe mode-nav du body)
    let _modeNav = document.body.classList.contains('mode-nav');
    new MutationObserver(() => {
        const nav = document.body.classList.contains('mode-nav');
        if (nav !== _modeNav) { _modeNav = nav; _resync(); }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

    return {
        refresh(icao) {
            st.icao = icao;
            if (st.layerIcao && st.layerIcao !== icao) _oublierCalque();
            if (st.active) {
                if (document.body.classList.contains('mode-nav')) _syncDepart(icao); else _draw(icao);
                _syncAllOverlays();
            }
        },
    };
}
