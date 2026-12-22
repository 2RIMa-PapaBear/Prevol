import { state } from './core.js';
import { poserTraduit, suivreLangue } from './textes-langue.js';
import { getWindAtAltitude, fetchWindsAloftMulti, pointsACharger } from './winds-aloft.js';
import { delaiBudget, dessinerBarbule, grilleVent } from './barbules.js';

const PANNEAU = 'vent-barbules';
const COUT_POINT = 1.2;
const REPRISE_MS = 30e3;
let _manualAltFt = 2000;
// En mode nav, les barbules suivent l'altitude de croisière du plan. Un choix dans la liste n'est qu'un réglage
// d'affichage : il ne réécrit plus l'altitude de croisière (audit du 06/12/2026) et vaut tant que la croisière
// du plan ne change pas.
let _choixNav = null;

function _croisierePlan() {
    if (typeof document === 'undefined' || !document.body?.classList.contains('mode-nav')) return null;
    const v = parseInt(document.getElementById('fp-cruise-alt')?.value, 10);
    return Number.isFinite(v) && v > 0 ? v : null;
}
export function windLayerAltFt() {
    const croisiere = _croisierePlan();
    if (croisiere == null) return _manualAltFt;
    if (_choixNav && _choixNav.croisiere === croisiere) return _choixNav.altFt;
    return croisiere;
}
export function setWindLayerAltFt(altFt, { rerender = null } = {}) {
    _manualAltFt = Number.isFinite(+altFt) && +altFt > 0 ? +altFt : 2000;
    const croisiere = _croisierePlan();
    _choixNav = croisiere != null ? { altFt: _manualAltFt, croisiere } : null;
    rerender?.();
}
export async function fetchWindGrid(pts, altFt) {
    if (!Array.isArray(pts) || !pts.length) return null;
    try {
        const arr = await fetchWindsAloftMulti(pts, undefined, { altFt });
        if (!arr) return null;
        const out = [];
        arr.forEach((winds, i) => {
            const p = pts[i];
            if (!p || !winds) return;
            const w = getWindAtAltitude(winds, altFt);
            if (w) out.push({ lat: p.lat, lon: p.lon, speedKt: w.speedKt, dir: w.dir });
        });
        return out.length ? out : null;
    } catch (e) {
        console.warn('wind grid fetch failed:', e.message);
        return null;
    }
}
// Message bref (6 s) à côté d'un bouton de couche dont les données n'ont pas pu être chargées (audit du 06/12/2026).
export function signalerIndispo(group, texte) {
    if (!group || typeof document === 'undefined') return;
    group.querySelector('.couche-indispo')?.remove();
    const s = document.createElement('span');
    s.className = 'couche-indispo';
    s.setAttribute('role', 'status');
    s.textContent = texte;
    s.style.cssText = 'font-size:var(--fs-legende);color:var(--fg-warn, var(--c-warn));margin-left:var(--sp-1);white-space:nowrap;';
    group.appendChild(s);
    setTimeout(() => s.remove(), 6000);
}
export function suiteChargement(delai, recus, attendus, isFr) {
    if (!delai && recus >= attendus) return null;
    const attente = delai || REPRISE_MS, s = Math.ceil(attente / 1000);
    if (delai) return { attente, message: isFr ? `Vent complété dans ${s} s` : `Wind completed in ${s} s` };
    const etat = recus ? (isFr ? 'Vent incomplet' : 'Wind incomplete') : (isFr ? 'Vent indisponible' : 'Wind unavailable');
    return { attente, message: isFr ? `${etat}, nouvel essai dans ${s} s` : `${etat}, retrying in ${s} s` };
}
function creerCoucheBarbules(map) {
    if (!map.getPane(PANNEAU)) {
        const panneau = map.createPane(PANNEAU, map.getPane('norotatePane'));
        panneau.style.zIndex = 610;
        panneau.style.pointerEvents = 'none';
    }
    const toile = L.DomUtil.create('canvas', 'leaflet-zoom-hide', map.getPane(PANNEAU));
    let vents = [];
    function peindre() {
        const { x: largeur, y: hauteur } = map.getSize(), finesse = window.devicePixelRatio || 1;
        toile.width = Math.round(largeur * finesse);
        toile.height = Math.round(hauteur * finesse);
        toile.style.width = `${largeur}px`;
        toile.style.height = `${hauteur}px`;
        L.DomUtil.setPosition(toile, L.DomUtil.getPosition(map.getPane('mapPane')).multiplyBy(-1));
        const ctx = toile.getContext('2d'), cap = map.getBearing?.() || 0;
        ctx.scale(finesse, finesse);
        for (const v of vents) dessinerBarbule(ctx, { ...v, ...map.latLngToContainerPoint([v.lat, v.lon]) }, cap);
    }
    const suivre = () => { if (vents.length) peindre(); };
    map.on('moveend zoomend resize rotate', suivre);
    return { montrer(nouveaux) { vents = nouveaux; peindre(); } };
}
export function mountWindLayer(map, bar, reglages = bar) {
    if (!map || !bar || bar.querySelector('.wind-layer-btn')) return;
    const ALTS = [500, 1000, 1500, 2000, 2500, 3000, 3500, 4500, 5500, 6500, 7500, 8500, 9500];

    const group = document.createElement('div');
    group.className = 'precip-control-group';
    poserTraduit(group, (isFr) => `
        <button class="precip-toggle wind-layer-btn" aria-pressed="false" title="${isFr ? 'Vent en barbules à l\u2019altitude choisie sous les boutons : demi-barbule 5 kt, barbule 10 kt, fanion 50 kt' : 'Wind barbs at the altitude chosen below the buttons: half barb 5 kt, full barb 10 kt, pennant 50 kt'}">
            <i data-lucide="wind" style="width:14px;height:14px;"></i>
            <span class="wind-layer-label">${isFr ? 'Vent' : 'Wind'}</span>
        </button>`);
    const optionsHtml = (isFr) => `
        <span class="map-options-titre">${isFr ? 'Vent' : 'Wind'}</span>
        <select class="wind-alt-select" title="Altitude (ft)" aria-label="${isFr ? 'Altitude du vent' : 'Wind altitude'}">
            ${ALTS.map(a => `<option value="${a}">${a}</option>`).join('')}
        </select>
        <span>ft</span>`;
    const options = document.createElement('div');
    options.className = 'map-options-groupe';
    options.setAttribute('role', 'group');
    options.setAttribute('aria-label', state.lang === 'fr' ? 'Vent' : 'Wind');
    options.hidden = true;
    options.innerHTML = optionsHtml(state.lang === 'fr');
    suivreLangue(options, (isFr) => `<div aria-label="${isFr ? 'Vent' : 'Wind'}">${optionsHtml(isFr)}</div>`);
    bar.appendChild(group);
    reglages.appendChild(options);
    if (window.lucide) window.lucide.createIcons({ root: group });

    const btn = group.querySelector('.wind-layer-btn');
    const altSelect = options.querySelector('.wind-alt-select');
    const couche = creerCoucheBarbules(map);
    let epoch = 0, altAffichee = null, _moveTimer = null, demandes = [];

    async function refresh() {
        const myEpoch = ++epoch;
        const altFt = windLayerAltFt();
        if (altSelect && String(altSelect.value) !== String(altFt)) {
            const opts = [...altSelect.options].map(o => +o.value);
            const nearest = opts.reduce((a, b) => Math.abs(b - altFt) < Math.abs(a - altFt) ? b : a, opts[0] ?? 2000);
            altSelect.value = String(opts.includes(+altFt) ? altFt : nearest);
        }
        if (btn.getAttribute('aria-pressed') !== 'true') return;

        if (altFt !== altAffichee) couche.montrer([]);
        const b = map.getBounds();
        const pts = grilleVent({ sud: b.getSouth(), ouest: b.getWest(), nord: b.getNorth(), est: b.getEast() }, map.getZoom());
        if (!pts.length) return;
        const manquants = pointsACharger(pts, altFt), maintenant = Date.now();
        const cout = new Set(manquants.map(p => `${p.lat.toFixed(1)},${p.lon.toFixed(1)}`)).size * COUT_POINT;
        const delai = cout ? delaiBudget(demandes, cout, maintenant) : 0;
        if (cout && !delai) demandes = [...demandes.filter(d => maintenant - d.ms < 60e3), { ms: maintenant, cout }];
        const results = await fetchWindGrid(delai ? pts.filter(p => !manquants.includes(p)) : pts, altFt);
        if (myEpoch !== epoch) return;
        altAffichee = altFt;
        couche.montrer(results || []);
        const suite = suiteChargement(delai, results?.length ?? 0, pts.length, state.lang === 'fr');
        if (!suite) return;
        signalerIndispo(reglages, suite.message);
        clearTimeout(_moveTimer);
        _moveTimer = setTimeout(refresh, suite.attente);
    }
    altSelect?.addEventListener('change', () => {
        setWindLayerAltFt(parseInt(altSelect.value, 10), { rerender: refresh });
    });
    if (typeof document !== 'undefined') {
        document.addEventListener('windlayer:plan-alt', refresh);
    }
    const onMoveEnd = () => {
        if (btn.getAttribute('aria-pressed') !== 'true') return;
        clearTimeout(_moveTimer);
        _moveTimer = setTimeout(refresh, 350);
    };
    map.on('moveend', onMoveEnd);
    map.on('zoomend', onMoveEnd);

    btn.addEventListener('click', () => {
        const on = btn.getAttribute('aria-pressed') !== 'true';
        btn.setAttribute('aria-pressed', String(on));
        btn.classList.toggle('active', on);
        options.hidden = !on;
        if (on) {
            refresh();
        } else {
            epoch++;
            couche.montrer([]);
        }
    });
}
