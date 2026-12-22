// Jauge verticale d'altitude de la carte, sous le bouton Plein cadre : les espaces aériens
// (CTR, TMA, zones R, P, D, TMZ/RMZ) dont le plancher est au-dessus de l'altitude choisie sont masqués ;
// SIV, ATZ et planeurs restent toujours affichés. Elle n'apparaît que si la liste Espaces montre au moins un
// groupe qu'elle filtre : voir signalerUtiliteJauge().
// Du sol (0 ft) à 10 000 ft par crans de 500 ft ; tout en haut, « Tout » : aucun filtre.
import { state } from './core.js';
import { suivreLangue, surLangue } from './textes-langue.js';

const LS = 'carte-jauge-altitude';
export const PAS_FT = 500;
export const MAX_FT = 10000;
const NB = MAX_FT / PAS_FT; // crans 0 (sol) à NB (10 000 ft) ; NB + 1 = Tout

// Cran ↔ altitude : null (Tout) au-dessus du dernier cran.
export const altitudeDuCran = (c) => (c > NB ? null : Math.max(0, c) * PAS_FT);
export const cranDeAltitude = (ft) => (ft == null ? NB + 1 : Math.round(Math.min(MAX_FT, Math.max(0, ft)) / PAS_FT));

// Réglage gardé 12 h, puis retour à « Tout » : une jauge oubliée ne masque plus, des jours plus tard, une zone
// active par NOTAM dont le plancher est au-dessus du cran (audit du 06/12/2026). Un ancien réglage sans date
// (simple nombre) est ignoré.
export const JAUGE_DUREE_MS = 12 * 3600 * 1000;
export function lireAltitudeJauge(nowMs = Date.now()) {
    try {
        const s = localStorage.getItem(LS);
        if (s === null || s === '') return null;
        const o = JSON.parse(s);
        const v = Number(o?.ft);
        if (!Number.isFinite(o?.ts) || nowMs - o.ts > JAUGE_DUREE_MS) return null;
        return Number.isFinite(v) && v >= 0 && v <= MAX_FT && v % PAS_FT === 0 ? v : null;
    } catch { return null; }
}
function _ecrire(ft) {
    try { if (ft == null) localStorage.removeItem(LS); else localStorage.setItem(LS, JSON.stringify({ ft, ts: Date.now() })); } catch { }
}

// Jauge utile (au moins un groupe filtrable coché) ; les cartes s'abonnent pour se cacher ou paraître.
let _utile = true;
const _ajusteurs = new Set();
export function signalerUtiliteJauge(utile) {
    if (utile === _utile) return;
    _utile = utile;
    for (const f of _ajusteurs) f();
}

const _fmt = (ft, isFr) => (ft === 0 ? (isFr ? 'SOL' : 'SFC') : ft.toLocaleString(isFr ? 'fr-FR' : 'en-US'));

// Monte la jauge juste sous le bouton Plein cadre (rangée de boutons de droite de la carte).
// onChange(ft | null) est appelé à chaque cran franchi.
export function monterJaugeAltitude(carte, onChange) {
    const placer = () => {
        const fs = carte.querySelector('.gps-map-cluster .map-fs-btn');
        if (!fs) return false;
        if (!carte.querySelector('.jauge-alt')) {
            const el = _creer(onChange);
            fs.after(el);
            _ajusterHauteur(carte, el);
        }
        return true;
    };
    if (placer()) return;
    // La rangée de boutons est construite plus tard (gps.js) : la jauge s'y pose dès qu'elle paraît.
    const obs = new MutationObserver(() => { if (placer()) obs.disconnect(); });
    obs.observe(carte, { childList: true, subtree: true });
}

// La piste prend la hauteur laissée sous les boutons, entre 84 et 168 px (4 à 8 px par cran) ;
// sans cette place (carte basse), la jauge se cache plutôt que de déborder de la carte.
const PISTE_MIN = 84, PISTE_MAX = 168;
function _ajusterHauteur(carte, el) {
    const piste = el.querySelector('.ja-piste');
    const ajuster = () => {
        if (!piste.isConnected) return;
        if (!_utile) { el.hidden = true; return; }
        el.hidden = false;
        const haut = piste.getBoundingClientRect().top - carte.getBoundingClientRect().top;
        const dispo = carte.clientHeight - haut - 8 - 12;
        piste.style.height = Math.min(PISTE_MAX, Math.max(PISTE_MIN, dispo)) + 'px';
        el.hidden = dispo < PISTE_MIN;
    };
    ajuster();
    _ajusteurs.add(ajuster);
    if (typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(() => requestAnimationFrame(ajuster));
        ro.observe(carte);
        // Boutons de la rangée qui paraissent ou disparaissent (GPS, log de nav) : la jauge descend.
        const rangee = el.parentElement;
        if (rangee) ro.observe(rangee);
    }
    window.addEventListener('map-fullscreen-changed', () => setTimeout(ajuster, 400));
}

const _titre = (isFr) => (isFr
        ? 'Altitude de vol : les zones (CTR, TMA, R, P, D, TMZ/RMZ) dont le plancher est plus haut sont masquées ; SIV, ATZ et planeurs restent affichés. Tout en haut : toutes les zones.'
        : 'Flight altitude: airspace (CTR, TMA, R, P, D, TMZ/RMZ) whose floor is higher is hidden; FIS areas, ATZ and gliding areas stay shown. Top: all airspace.');

function _contenuHtml(isFr) {
    let graduations = '';
    for (let c = 0; c <= NB; c++) {
        const ft = c * PAS_FT;
        const long = ft % 1000 === 0;
        graduations += `<span class="ja-trait${long ? ' ja-long' : ''}" style="--c:${c}"></span>`;
        if (ft % 2000 === 0) graduations += `<span class="ja-lib" style="--c:${c}">${ft === 0 ? (isFr ? 'SOL' : 'SFC') : ft / 1000 + 'k'}</span>`;
    }
    return `
        <div class="ja-valeur"></div>
        <div class="ja-piste" role="slider" tabindex="0" aria-orientation="vertical"
            aria-label="${isFr ? 'Altitude de vol pour l’affichage des zones' : 'Flight altitude for airspace display'}"
            aria-valuemin="0" aria-valuemax="${MAX_FT + PAS_FT}" style="--nb:${NB + 1}">
            <span class="ja-garde"></span>
            ${graduations}
            <span class="ja-curseur"></span>
        </div>`;
}

function _creer(onChange) {
    let cran = cranDeAltitude(lireAltitudeJauge());
    const el = document.createElement('div');
    el.className = 'jauge-alt';
    el.title = _titre(state.lang === 'fr');
    el.innerHTML = _contenuHtml(state.lang === 'fr');
    suivreLangue(el, (isFr) => `<div title="${_titre(isFr)}">${_contenuHtml(isFr)}</div>`);
    const piste = el.querySelector('.ja-piste');
    const valeur = el.querySelector('.ja-valeur');

    let minuterie = null;
    const afficher = () => {
        const isFr = state.lang === 'fr';
        const ft = altitudeDuCran(cran);
        const txt = ft == null ? (isFr ? 'Tout' : 'All') : _fmt(ft, isFr);
        valeur.textContent = txt;
        valeur.classList.toggle('ja-actif', ft != null);
        el.style.setProperty('--cran', cran);
        piste.setAttribute('aria-valuenow', String(ft ?? MAX_FT + PAS_FT));
        piste.setAttribute('aria-valuetext', ft == null ? (isFr ? 'Toutes les zones' : 'All airspace') : `${txt}${ft ? ' ft' : ''}`);
    };
    const choisir = (c, tout_de_suite = false) => {
        c = Math.max(0, Math.min(NB + 1, c));
        if (c === cran && !tout_de_suite) return;
        cran = c;
        afficher();
        const ft = altitudeDuCran(cran);
        _ecrire(ft);
        clearTimeout(minuterie);
        // Redessin des zones espacé pendant le glissé, immédiat au lâcher.
        if (tout_de_suite) onChange(ft);
        else minuterie = setTimeout(() => onChange(ft), 120);
    };
    // Position verticale → cran : le haut de la piste est « Tout », le bas le sol.
    const cranAuPoint = (y) => {
        const r = piste.getBoundingClientRect();
        const f = 1 - (y - r.top) / Math.max(1, r.height);
        return Math.round(f * (NB + 1));
    };

    let id = null;
    piste.addEventListener('pointerdown', (e) => {
        if (e.button > 0) return;
        e.preventDefault();
        e.stopPropagation();
        id = e.pointerId;
        try { piste.setPointerCapture(id); } catch { }
        piste.focus({ preventScroll: true });
        choisir(cranAuPoint(e.clientY));
    });
    piste.addEventListener('pointermove', (e) => { if (e.pointerId === id) choisir(cranAuPoint(e.clientY)); });
    const fin = (e) => { if (e.pointerId !== id) return; id = null; choisir(cran, true); };
    piste.addEventListener('pointerup', fin);
    piste.addEventListener('pointercancel', fin);
    piste.addEventListener('keydown', (e) => {
        const pas = { ArrowUp: 1, ArrowRight: 1, PageUp: 2, ArrowDown: -1, ArrowLeft: -1, PageDown: -2 }[e.key];
        if (pas) { e.preventDefault(); choisir(cran + pas, true); }
        else if (e.key === 'Home') { e.preventDefault(); choisir(NB + 1, true); }
        else if (e.key === 'End') { e.preventDefault(); choisir(0, true); }
    });
    // La carte ne doit ni se déplacer ni zoomer depuis la jauge.
    for (const t of ['mousedown', 'touchstart', 'dblclick', 'click', 'contextmenu']) {
        el.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
    }
    el.addEventListener('wheel', (e) => {
        e.preventDefault();
        e.stopPropagation();
        choisir(cran + (e.deltaY < 0 ? 1 : -1), true);
    }, { passive: false });
    afficher();
    surLangue(afficher);
    return el;
}
