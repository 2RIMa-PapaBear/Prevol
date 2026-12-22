// Panneau « Route » flottant à gauche de la carte en Plein cadre : trajet, branches, dégagement et
// zones le long du tracé. Alimenté par flight-planner-ui.js à chaque calcul (setMapRoutePlan) ;
// visible seulement quand la carte est en plein cadre (CSS #regional-map-panel.map-fullscreen).
import { escapeHtml, memoGet, state } from './core.js';
import { navLogLegs, passagesEscale, basculerEscale } from './flight-planner.js';
import { getAirportByICAO } from './terrains.js';
import { renderRouteZonesSection } from './route-zones-ui.js';
import { routeBbox } from './airspace-profile.js';
import { fetchAirspacesForBbox, AIRSPACE_STYLE, ZONE_HIGHLIGHT_FILL, _decodeType } from './airspaces.js';
import { getRegisteredMap } from './map-registry.js';
import { legFractions } from './route-zones.js';
import { planZoneAltitudes, appliquerMorceaux } from './zone-altitudes.js';
import { solAdaptation } from './marge-nuit.js';
import { setLegAltitudes } from './leg-altitudes.js';
import { parseWaypointsField, formatWaypointsField } from './route-outils.js';

const LS_REPLIE = 'map-route-panel-replie';
let _plan = null;
let _isFr = true;

const _fmt = (v, isFr) => Math.round(v).toLocaleString(isFr ? 'fr-FR' : 'en-US');
const _dur = (min) => {
    if (!Number.isFinite(min)) return '—';
    const m = Math.round(min);
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};
const _nom = (icao) => getAirportByICAO(icao)?.name || '';
const _deg = (v) => (Number.isFinite(v) ? String(Math.round(v) % 360).padStart(3, '0') + '°' : '');
export const routeBranche = (r, isFr) => _deg(r.rmDeg) || (Number.isFinite(r.trueCourse) ? `${isFr ? 'Rv' : 'TT'} ${_deg(r.trueCourse)}` : '—');

// Sans choix enregistré, le panneau démarre replié sur téléphone : déplié, il couvrait presque toute la carte.
const _petitEcran = () => { try { return window.matchMedia('(max-width: 700px)').matches; } catch { return false; } };
function _replie() {
    let v = null;
    try { v = localStorage.getItem(LS_REPLIE); } catch { }
    return v === null ? _petitEcran() : v === '1';
}
function _setReplie(on) {
    try { localStorage.setItem(LS_REPLIE, on ? '1' : '0'); } catch { }
}

// Cale le panneau sur l'emprise de la carte (marge de 12 px), dans le repère de leur parent commun.
function _caler(el, map) {
    if (el.parentElement === map) return;
    const m = 12;
    el.style.top = (map.offsetTop + m) + 'px';
    el.style.left = (map.offsetLeft + m) + 'px';
    // Repli : le panneau sort entièrement à gauche, marge du bloc parent comprise.
    el.style.setProperty('--mrp-retrait', (map.offsetLeft + m) + 'px');
    el.style.bottom = 'auto';
    el.style.height = Math.max(0, map.offsetHeight - 2 * m) + 'px';
}

function _host() {
    const map = document.getElementById('regional-map');
    if (!map) return null;
    let el = document.getElementById('map-route-panel');
    if (!el) {
        el = document.createElement('div');
        el.id = 'map-route-panel';
        el.className = 'mrp';
        // Le panneau est posé à côté de la carte, pas dedans : Leaflet impose touch-action: none
        // à son conteneur, et Safari (iPad) l'applique aussi aux descendants, même défilants.
        // Dans la carte, le panneau ne défilait donc pas au doigt.
        const hote = map.parentElement || map;
        hote.appendChild(el);
        _caler(el, map);
        if (typeof ResizeObserver === 'function') new ResizeObserver(() => _caler(el, map)).observe(map);
        window.addEventListener('map-fullscreen-changed', () => _caler(el, map));
        // La carte ne doit ni défiler ni recevoir les clics faits dans le panneau.
        const L = window.L;
        if (L?.DomEvent) { L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); }
        el.addEventListener('click', (e) => {
            if (e.target.closest?.('[data-mrp-adapter]')) { _appliquerAdaptation(); return; }
            const suppr = e.target.closest?.('[data-mrp-suppr]');
            if (suppr) { _fermerGlisses(el); _retirer(Number(suppr.dataset.mrpSuppr), suppr.dataset.icao); return; }
            const esc = e.target.closest?.('[data-mrp-escale]');
            if (esc) { _fermerGlisses(el); _basculerEscale(esc.dataset.mrpEscale, Number(esc.dataset.passage) || 1); return; }
            // Le clic qui suit un glissement ne referme pas la ligne qu'il vient d'ouvrir.
            if (Date.now() - _finGlisse > 400) _fermerGlisses(el);
            const carte = e.target.closest?.('.rz-carte, .rz-siv-l');
            if (carte) { _surligner(carte, el); return; }
            if (!e.target.closest?.('[data-mrp-toggle]')) return;
            const on = !el.classList.contains('mrp-replie');
            el.classList.toggle('mrp-replie', on);
            document.getElementById('regional-map-panel')?.classList.toggle('mrp-ouvert', !on && !!_plan);
            _setReplie(on);
            window.dispatchEvent(new CustomEvent(on ? 'map-route-panel-ferme' : 'map-route-panel-ouvert'));
        });
        _brancherGlisse(el);
        _brancherDeplacement(el);
    }
    return el;
}

// Glissement au doigt d'un point en route : la ligne suit le doigt vers la gauche et reste ouverte
// au-delà de la moitié du bouton « Retirer ». Un seul point ouvert à la fois ; le défilement
// vertical du panneau reste au navigateur (touch-action: pan-y sur la ligne).
const GLISSE_PX = 96;
let _finGlisse = 0;
function _fermerGlisses(panneau, sauf = null) {
    panneau.querySelectorAll('.mrp-glisse.mrp-ouverte').forEach(g => {
        if (g === sauf) return;
        g.classList.remove('mrp-ouverte');
        const l = g.querySelector('.mrp-wp');
        if (l) l.style.transform = '';
    });
}
function _brancherGlisse(panneau) {
    let g = null, ligne = null, id = null, x0 = 0, y0 = 0, base = 0, dx = 0, actif = false;
    const fin = (garder) => {
        if (!g) return;
        ligne.style.transition = '';
        const ouvre = garder && actif && base + dx < -GLISSE_PX / 2;
        g.classList.toggle('mrp-ouverte', ouvre);
        ligne.style.transform = ouvre ? `translateX(${-GLISSE_PX}px)` : '';
        if (actif) _finGlisse = Date.now();
        g = ligne = id = null; actif = false;
    };
    panneau.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' || e.target.closest?.('[data-mrp-poignee]')) return;
        const l = e.target.closest?.('.mrp-glisse > .mrp-wp');
        if (!l) { _fermerGlisses(panneau); return; }
        g = l.parentElement; ligne = l; id = e.pointerId;
        x0 = e.clientX; y0 = e.clientY; dx = 0; actif = false;
        base = g.classList.contains('mrp-ouverte') ? -GLISSE_PX : 0;
        _fermerGlisses(panneau, g);
    });
    panneau.addEventListener('pointermove', (e) => {
        if (!g || e.pointerId !== id) return;
        const ddx = e.clientX - x0, ddy = e.clientY - y0;
        if (!actif) {
            if (Math.abs(ddx) < 8 || Math.abs(ddx) < Math.abs(ddy)) return;
            actif = true;
            ligne.style.transition = 'none';
            try { ligne.setPointerCapture(id); } catch { }
        }
        dx = ddx;
        ligne.style.transform = `translateX(${Math.min(0, Math.max(-GLISSE_PX * 1.2, base + dx))}px)`;
    });
    panneau.addEventListener('pointerup', (e) => { if (e.pointerId === id) fin(true); });
    panneau.addEventListener('pointercancel', (e) => { if (e.pointerId === id) fin(false); });
}

// Zone cliquée dans la liste : dessinée sur la carte, aplat translucide de la couleur de son contour
// (même rendu qu'un clic sur la zone dans la carte). Un second clic sur la même carte l'efface.
let _calque = null;
let _selNom = null;
function _effacer() {
    if (_calque) { _calque.remove(); _calque = null; }
    _selNom = null;
    document.querySelectorAll('#map-route-panel .rz-sel').forEach(x => x.classList.remove('rz-sel'));
}
const _norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toUpperCase();
async function _surligner(carte, panneau) {
    const nom = carte.dataset.rzNom;
    const map = getRegisteredMap();
    const L = window.L;
    if (!nom || !map || !L) return;
    if (_selNom === nom) { _effacer(); return; }
    _effacer();
    _selNom = nom;
    carte.classList.add('rz-sel');
    const bbox = routeBbox(_plan?.elevationProfile?.points || []);
    let items = [];
    try { items = bbox ? await fetchAirspacesForBbox(bbox[0], bbox[1], bbox[2], bbox[3]) : []; } catch { items = []; }
    if (_selNom !== nom) return;
    const zones = (items || []).filter(as => as?.geometry && _norm(as.name || as.designator) === nom);
    if (!zones.length) return;
    const st = AIRSPACE_STYLE[_decodeType(zones[0])] || AIRSPACE_STYLE.OTHER;
    _calque = L.featureGroup(zones.map(as => (as.geometry.type === 'Point'
        ? L.circle([as.geometry.coordinates[1], as.geometry.coordinates[0]], { radius: (as.radius?.value ?? 5) * 1000 })
        : L.geoJSON(as.geometry))))
        .setStyle({ color: st.color, weight: (st.lineW || st.weight || 2) + 2.5, fillColor: st.color, fillOpacity: ZONE_HIGHLIGHT_FILL, interactive: false })
        .addTo(map);
    const ouvert = !panneau.classList.contains('mrp-replie');
    map.fitBounds(_calque.getBounds(), { paddingTopLeft: [ouvert ? panneau.offsetWidth + 24 : 24, 24], paddingBottomRight: [24, 24], maxZoom: 11 });
}

// Proposition d'altitudes adaptées aux zones pour le plan affiché (voir zone-altitudes.js).
export function _adaptation(p) {
    const rows = navLogLegs(p).filter(r => !r.diversion);
    const legs = legFractions(rows.map(r => ({ nm: r.distNm, altFt: r.zRetFt ?? p.cruiseAltFt })));
    const segs = (Array.isArray(p.routeAirspaces) ? p.routeAirspaces : []).flatMap(g => g.segs || []);
    if (!legs || !segs.length || legs.some(l => !Number.isFinite(l.altFt))) return null;
    const route = [rows[0].fromIcao, ...rows.map(r => r.toIcao)].map(c => String(c || '').toUpperCase());
    const wps = Array.isArray(p.waypoints) ? p.waypoints : [];
    const coords = route.map((c, i) => {
        const w = wps[i]?.icao?.toUpperCase() === c ? wps[i] : null;
        const src = w || (i === 0 ? p.from : i === route.length - 1 ? p.to : null) || memoGet(c) || getAirportByICAO(c);
        return src && Number.isFinite(src.lat) ? { lat: src.lat, lon: src.lon } : null;
    });
    if (coords.some(c => !c)) return null;
    const totalNm = rows.reduce((s, r) => s + (r.distNm || 0), 0);
    const pts = p.elevationProfile?.noTerrain ? [] : (p.elevationProfile?.points || []);
    const fen = 1 / Math.max(totalNm, 1);
    const solAt = pts.length ? (f) => {
        let m = null;
        for (const q of pts) if (Math.abs(q.frac - f) <= fen && Number.isFinite(q.elevFt)) m = m == null ? q.elevFt : Math.max(m, q.elevFt);
        for (const o of p.obstacles || []) if (Math.abs((o.frac ?? -9) - f) <= fen && Number.isFinite(o.topFt)) m = m == null ? o.topFt : Math.max(m, o.topFt);
        return m;
    } : null;
    const solNuit = solAdaptation(p, totalNm);
    const res = planZoneAltitudes({ legs, totalNm, segs, solAt: solNuit ?? solAt, hauteurMiniFt: solNuit ? 0 : p.clearanceLegalFt ?? 500 });
    const change = res.branches.some((b, i) => b.morceaux.length > 1 || b.morceaux[0].altFt !== legs[i].altFt);
    return { ...res, legs, route, coords, change, nuit: !!solNuit };
}

export function _adaptationHtml(a, isFr) {
    if (!a) return '';
    const conflits = a.conflits.map(c => c.reliefInconnu ? `<div class="mrp-adapt-ko">${isFr
        ? `${escapeHtml(c.zones.join(', '))} : relief ${a.nuit ? 'ou obstacles indisponibles' : 'indisponible'}, passage dessous non proposé · vérifiez le relief${a.nuit ? ' et les obstacles' : ''} ou demandez une clairance`
        : `${escapeHtml(c.zones.join(', '))}: terrain${a.nuit ? ' or obstacles' : ''} unavailable, no descent below proposed · check the terrain${a.nuit ? ' and obstacles' : ''} or request a clearance`}</div>` : `<div class="mrp-adapt-ko">${isFr
        ? `${escapeHtml(c.zones.join(', '))} : passage dessous impossible (plafond ${_fmt(c.plafondFt, isFr)} ft, relief ${_fmt(c.solMiniFt, isFr)} ft mini) · clairance ou contournement`
        : `${escapeHtml(c.zones.join(', '))}: cannot pass below (ceiling ${_fmt(c.plafondFt, isFr)} ft, terrain ${_fmt(c.solMiniFt, isFr)} ft min) · clearance or route around`}</div>`).join('');
    if (!a.change) {
        return `<div class="mrp-adapt">${conflits || `<div class="agglo-muted">${isFr ? 'Altitudes compatibles avec les zones de la route.' : 'Altitudes compatible with the airspace on the route.'}</div>`}</div>`;
    }
    const pts = a.branches.reduce((s, b) => s + b.morceaux.length - 1, 0);
    const basses = a.branches.flatMap(b => b.morceaux.filter(m => m.zones.length));
    const detail = basses.map(m => `${_fmt(m.altFt, isFr)} ft ${isFr ? 'sous' : 'below'} ${escapeHtml(m.zones[0])}${m.zones.length > 1 ? ' …' : ''}`).join(' · ');
    return `<div class="mrp-adapt">
        <button type="button" class="mrp-adapt-btn" data-mrp-adapter>${isFr ? 'Adapter l’altitude aux zones' : 'Fit altitude to airspace'}</button>
        <div class="agglo-muted">${detail}${pts ? ` · ${pts} ${isFr ? (pts > 1 ? 'points ajoutés' : 'point ajouté') : (pts > 1 ? 'points added' : 'point added')}` : ''}</div>
        ${conflits}</div>`;
}

// Glisser-déposer d'un point en route par sa poignée (souris ou doigt) : la ligne suit le pointeur,
// un trait marque la place d'arrivée, le panneau défile près de ses bords. Départ et arrivée ne bougent pas.
function _brancherDeplacement(panneau) {
    let d = null;
    const lignes = () => [...panneau.querySelectorAll('.mrp-glisse')];
    const nettoyer = () => {
        panneau.querySelectorAll('.mrp-cible-avant, .mrp-cible-apres').forEach(x => x.classList.remove('mrp-cible-avant', 'mrp-cible-apres'));
    };
    const placer = (y) => {
        const autres = d.lignes.filter(g => g !== d.src);
        let t = 0;
        for (const g of autres) { const r = g.getBoundingClientRect(); if (r.top + r.height / 2 < y) t++; }
        d.cible = t;
        nettoyer();
        if (t < d.rang) d.lignes[t].classList.add('mrp-cible-avant');
        else if (t > d.rang) d.lignes[t].classList.add('mrp-cible-apres');
    };
    const bouger = (y) => {
        d.src.style.transform = `translateY(${y - d.y0 + d.corps.scrollTop - d.scroll0}px)`;
        placer(y);
    };
    const defiler = () => {
        if (!d?.actif) return;
        const r = d.corps.getBoundingClientRect();
        const pas = d.y < r.top + 36 ? -8 : d.y > r.bottom - 36 ? 8 : 0;
        if (pas) { d.corps.scrollTop += pas; bouger(d.y); }
        d.raf = requestAnimationFrame(defiler);
    };
    const finir = (valider) => {
        if (!d) return;
        cancelAnimationFrame(d.raf);
        nettoyer();
        d.src.classList.remove('mrp-deplace');
        d.src.style.transform = '';
        panneau.classList.remove('mrp-tri');
        const { actif, rang, cible, code } = d;
        d = null;
        if (actif) _finGlisse = Date.now();
        if (valider && actif && cible != null && cible !== rang) _deplacer(rang, cible, code);
    };
    panneau.addEventListener('pointerdown', (e) => {
        const poignee = e.target.closest?.('[data-mrp-poignee]');
        if (!poignee || e.button > 0) return;
        const src = poignee.closest('.mrp-glisse');
        const ls = lignes();
        const rang = ls.indexOf(src);
        if (rang < 0) return;
        e.preventDefault();
        _fermerGlisses(panneau);
        const corps = panneau.querySelector('.mrp-corps') || panneau;
        d = { src, lignes: ls, rang, cible: null, code: src.querySelector('[data-mrp-suppr]')?.dataset.icao,
            id: e.pointerId, y0: e.clientY, y: e.clientY, corps, scroll0: corps.scrollTop, actif: false, raf: 0 };
        try { poignee.setPointerCapture(e.pointerId); } catch { }
    });
    panneau.addEventListener('pointermove', (e) => {
        if (!d || e.pointerId !== d.id) return;
        d.y = e.clientY;
        if (!d.actif) {
            if (Math.abs(e.clientY - d.y0) < 4) return;
            d.actif = true;
            d.src.classList.add('mrp-deplace');
            panneau.classList.add('mrp-tri');
            d.raf = requestAnimationFrame(defiler);
        }
        bouger(e.clientY);
    });
    panneau.addEventListener('pointerup', (e) => { if (d && e.pointerId === d.id) finir(true); });
    panneau.addEventListener('pointercancel', (e) => { if (d && e.pointerId === d.id) finir(false); });
    document.addEventListener('keydown', (e) => { if (d && e.key === 'Escape') finir(false); });
}

async function _deplacer(rang, cible, code) {
    const wpInput = document.getElementById('fp-waypoints');
    if (!wpInput || !code) return;
    const wps = parseWaypointsField(wpInput.value);
    if (wps[rang] !== code) return;
    const [pt] = wps.splice(rang, 1);
    wps.splice(cible, 0, pt);
    // Un même point ne se suit jamais (parseWaypointsField les fusionnerait) : déplacement refusé.
    if (wps.some((c, i) => i > 0 && c === wps[i - 1])) return;
    wpInput.value = formatWaypointsField(wps);
    wpInput.dispatchEvent(new Event('change'));
}

// Survol → posé → touch-and-go → survol pour ce passage du terrain, puis recalcul du plan
// (le champ des points relance le calcul, comme le bouton du log de nav).
function _basculerEscale(code, passage) {
    const wpInput = document.getElementById('fp-waypoints');
    if (!wpInput || !code) return;
    const route = (state.route || []).map(c => String(c || '').toUpperCase());
    const r = basculerEscale(state.routePoses, state.routeTouches, route, String(code).toUpperCase(), passage);
    state.routePoses = r.poses;
    state.routeTouches = r.touches;
    wpInput.dispatchEvent(new Event('change'));
}

// Retrait d'un point en route depuis le panneau. rang : position du point parmi les points en route
// (0 = premier), pour ne retirer que ce passage quand le point revient (aller-retour).
async function _retirer(rang, code) {
    const wpInput = document.getElementById('fp-waypoints');
    if (!wpInput || !code) return;
    const { retirerPoint } = await import('./retrait-point.js');
    const wps = parseWaypointsField(wpInput.value);
    const k = wps[rang] === code ? rang : wps.indexOf(code);
    if (k < 0) return;
    retirerPoint(code, () => {
        wpInput.value = formatWaypointsField(wps.filter((_, j) => j !== k));
        wpInput.dispatchEvent(new Event('change'));
    }, k + 1);
}

async function _appliquerAdaptation() {
    if (!_plan) return;
    const a = _adaptation(_plan);
    if (!a?.change) return;
    const { registerFreeWaypoint } = await import('./regional-map.js');
    const res = appliquerMorceaux(a.route, a.coords, a.legs, a.branches,
        // Altitude collée au nom : le code du point libre en est tiré (premier mot), il reste distinctif.
        (alt, desc) => `${desc ? 'DESC' : 'MONT'}${Math.round(alt)}`);
    for (const pt of res.points) pt.code = registerFreeWaypoint(pt.lat, pt.lon, pt.nom);
    const route = res.route.map(x => (typeof x === 'string' ? x : x.code));
    setLegAltitudes(route, res.alts);
    const wpInput = document.getElementById('fp-waypoints');
    if (!wpInput) return;
    wpInput.value = formatWaypointsField(route.slice(1, -1));
    wpInput.dispatchEvent(new Event('change'));
}

function _render() {
    _effacer();
    const el = _host();
    if (!el) return;
    const panel = document.getElementById('regional-map-panel');
    if (!_plan) {
        el.innerHTML = '';
        el.hidden = true;
        panel?.classList.remove('mrp-ouvert');
        return;
    }
    const isFr = _isFr;
    const p = _plan;
    const rows = navLogLegs(p);
    const route = rows.filter(r => !r.diversion);
    const div = rows.find(r => r.diversion);
    const from = route[0]?.fromIcao || p.from?.icao || '';
    const to = route[route.length - 1]?.toIcao || p.to?.icao || '';
    const distNm = route.reduce((s, r) => s + (r.distNm || 0), 0);
    const timeMin = p.isMultiLeg ? p.totalTimeMin : p.legTimeMin;
    const alts = route.map(r => r.zRetFt).filter(Number.isFinite);
    const altTxt = !alts.length ? '—'
        : Math.min(...alts) === Math.max(...alts) ? `${_fmt(alts[0], isFr)} ft`
            : `${_fmt(Math.min(...alts), isFr)}–${_fmt(Math.max(...alts), isFr)} ft`;
    const fuel = p.fuel?.totalL;
    const escales = route.slice(0, -1).map(r => r.toIcao);

    // Point en route : corbeille au survol (souris), ou ligne glissée vers la gauche (doigt) qui
    // découvre le bouton « Retirer » posé dessous.
    // escale (aérodrome en route) : bouton Survol → Posé → T&G → Survol, comme dans le log de nav.
    const escaleBtn = (icao, e) => {
        const lib = e.touch ? 'T&G' : e.pose ? (isFr ? 'Posé' : 'Stop') : (isFr ? 'Survol' : 'Overfly');
        const titre = e.touch
            ? (isFr ? 'Touch-and-go (sans roulage) : cliquer pour le survoler' : 'Touch-and-go (no taxi): click to overfly')
            : e.pose ? (isFr ? 'Étape posée (arrêt complet) : cliquer pour un touch-and-go' : 'Full-stop landing: click for a touch-and-go')
                : (isFr ? 'Survolé : cliquer pour s’y poser' : 'Overflown: click to land there');
        return `<button type="button" class="mrp-escale${e.touch ? ' mrp-escale-tg' : e.pose ? ' mrp-escale-pose' : ''}"
            data-mrp-escale="${escapeHtml(icao)}" data-passage="${e.passage}" title="${titre}">${escapeHtml(lib)}</button>`;
    };
    const etape = (icao, role, cls, rang = null, escale = null) => {
        const ligne = `<div class="mrp-wp ${cls}">
        <span class="mrp-dot"></span><b>${escapeHtml(icao)}</b>
        <span class="mrp-wp-nom">${escapeHtml(_nom(icao))}</span>
        ${escale ? escaleBtn(icao, escale) : `<span class="mrp-wp-role">${escapeHtml(role)}</span>`}${rang == null ? '' : `
        <button type="button" class="mrp-suppr" data-mrp-suppr="${rang}" data-icao="${escapeHtml(icao)}"
            title="${isFr ? `Retirer ${escapeHtml(icao)} du plan` : `Remove ${escapeHtml(icao)} from the plan`}"
            aria-label="${isFr ? `Retirer ${escapeHtml(icao)} du plan` : `Remove ${escapeHtml(icao)} from the plan`}"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
        <span class="mrp-poignee" data-mrp-poignee title="${isFr ? 'Glisser pour déplacer ce point dans le trajet' : 'Drag to move this point along the route'}"><i data-lucide="grip-vertical" style="width:14px;height:14px;"></i></span>`}</div>`;
        if (rang == null) return ligne;
        return `<div class="mrp-glisse">
        <button type="button" class="mrp-retirer" data-mrp-suppr="${rang}" data-icao="${escapeHtml(icao)}" tabindex="-1" aria-hidden="true">
            <i data-lucide="trash-2" style="width:16px;height:16px;"></i>${isFr ? 'Retirer' : 'Remove'}</button>
        ${ligne}</div>`;
    };
    const branche = (r) => `<div class="mrp-leg">
        <span>${routeBranche(r, isFr)} · ${_fmt(r.distNm || 0, isFr)} NM · ${_dur(r.tavMin)}</span>
        <b>${Number.isFinite(r.zRetFt) ? _fmt(r.zRetFt, isFr) + ' ft' : ''}</b></div>`;
    let trajet = etape(from, isFr ? 'Départ' : 'Departure', 'mrp-dep');
    const passages = passagesEscale([from, ...route.map(r => r.toIcao)]);
    route.forEach((r, i) => {
        trajet += branche(r);
        const last = i === route.length - 1;
        const role = last ? (isFr ? 'Arrivée' : 'Arrival')
            : r.touch ? 'T&G' : r.pose ? (isFr ? 'Posé' : 'Stop') : '';
        // Posé ou touch-and-go seulement sur un aérodrome (pas sur un repère libre ni un point VFR).
        const apt = last ? null : getAirportByICAO(r.toIcao);
        const escale = apt && !apt.freeWp ? { pose: !!r.pose, touch: !!r.touch, passage: passages[i + 1] || 1 } : null;
        trajet += etape(r.toIcao, role, last ? 'mrp-arr' : 'mrp-mid', last ? null : i, escale);
    });

    el.hidden = false;
    el.classList.toggle('mrp-replie', _replie());
    panel?.classList.toggle('mrp-ouvert', !_replie());
    el.innerHTML = `
        <button type="button" class="mrp-toggle" data-mrp-toggle
            title="${isFr ? 'Afficher ou masquer le panneau Route' : 'Show or hide the Route panel'}"
            aria-label="${isFr ? 'Afficher ou masquer le panneau Route' : 'Show or hide the Route panel'}">‹</button>
        <div class="mrp-corps">
            <div class="mrp-titre">${isFr ? 'Route' : 'Route'}</div>
            <div class="mrp-carte">
                <div class="mrp-od">
                    <div><div class="mrp-icao">${escapeHtml(from)}</div><div class="mrp-nom">${escapeHtml(_nom(from))}</div></div>
                    <div class="mrp-duree">✈<br>${_dur(timeMin)}</div>
                    <div class="mrp-droite"><div class="mrp-icao">${escapeHtml(to)}</div><div class="mrp-nom">${escapeHtml(_nom(to))}</div></div>
                </div>
                <div class="mrp-tuiles">
                    <div><span>${isFr ? 'Distance' : 'Distance'}</span><b>${_fmt(distNm, isFr)} NM</b></div>
                    <div><span>${isFr ? 'Durée' : 'Time'}</span><b>${_dur(timeMin)}</b></div>
                    <div><span>${isFr ? 'Altitude' : 'Altitude'}</span><b>${altTxt}</b></div>
                    <div title="${isFr ? 'Carburant minimum : trajet, roulage et réserve réglementaire' : 'Minimum fuel: trip, taxi and regulatory reserve'}"><span>${isFr ? 'Carburant' : 'Fuel'}</span><b>${Number.isFinite(fuel) ? _fmt(fuel, isFr) + ' L' : '—'}</b></div>
                </div>
            </div>
            <div class="mrp-carte">
                <div class="mrp-sous">${isFr ? 'Trajet' : 'Route'}
                    <span class="mrp-sous-droite">
                    <span class="agglo-muted">${escales.length
                        ? `${escales.length} ${isFr ? (escales.length > 1 ? 'points en route' : 'point en route') : (escales.length > 1 ? 'waypoints' : 'waypoint')}`
                        : (isFr ? 'Direct' : 'Direct')}</span>
                    <button type="button" class="mrp-inverser" title="${isFr ? 'Inverser le plan de vol : départ et arrivée échangés, points de passage et escales dans l’ordre inverse' : 'Reverse the flight plan: departure and arrival swapped, waypoints and stops in reverse order'}" aria-label="${isFr ? 'Inverser le plan de vol' : 'Reverse the flight plan'}">
                        <i data-lucide="arrow-down-up" style="width:14px;height:14px;"></i>
                    </button></span></div>
                ${trajet}
                ${_adaptationHtml(_adaptation(p), isFr)}
                ${div ? `<div class="mrp-sep"></div>${etape(div.toIcao, isFr ? 'Dégagement' : 'Alternate', 'mrp-deg')}
                    <div class="mrp-leg"><span>${routeBranche(div, isFr)} · ${_fmt(div.distNm || 0, isFr)} NM · ${_dur(div.tavMin)}</span></div>` : ''}
            </div>
            <div class="mrp-carte" id="mrp-zones"></div>
        </div>`;
    renderRouteZonesSection(el.querySelector('#mrp-zones'), p, isFr);
    try { window.lucide?.createIcons?.({ root: el }); } catch { /* icône absente : le bouton garde son titre */ }
}

// En quittant le plein cadre, le panneau disparaît : la zone dessinée aussi.
if (typeof window !== 'undefined') {
    window.addEventListener('map-fullscreen-changed', (e) => { if (!e.detail?.on) _effacer(); });
}

export function setMapRoutePlan(plan, isFr = true) {
    _plan = plan || null;
    _isFr = isFr;
    if (typeof document === 'undefined') return;
    _render();
}
