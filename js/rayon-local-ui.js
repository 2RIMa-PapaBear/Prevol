import { state } from './core.js';
import { poserTraduit, surLangue } from './textes-langue.js';
import { getActiveAircraft } from './aircraft-fleet.js';
import { rayonActionLocalNm } from './flight-planner.js';
import { destinationPoint } from './geo.js';

// Carte régionale, mode local : cercle centré sur le terrain de départ, de rayon égal à la distance
// aller-retour permise par la durée de vol prévue (champ « Durée de vol prévue » du centrage) à la TAS
// de croisière de l'avion actif, vent nul. Rien en mode navigation ni sans durée. Affiché à la demande : bouton
// « Rayon » de la barre de la carte, choix gardé sur l'appareil.
const M_PAR_NM = 1852;
const TAS_DEFAUT_KT = 110;
const LS_VISIBLE = 'rm-rayon-local';
const ID_DEGRADE = 'rayon-local-degrade';
const COULEUR_DEFAUT = '#EA580C';

// Couleur du jeton CSS --rayon-local (même teinte que l'étiquette).
function _couleur() {
    try { return getComputedStyle(document.documentElement).getPropertyValue('--rayon-local').trim() || COULEUR_DEFAUT; }
    catch { return COULEUR_DEFAUT; }
}

// Dégradé radial posé dans le SVG de Leaflet : transparent au centre, plus dense vers le bord du cercle,
// pour lire la limite sans masquer le fond de carte à l'intérieur.
function _poserDegrade(path, couleur) {
    const svg = path?.ownerSVGElement;
    if (!svg) return;
    let grad = svg.querySelector(`#${ID_DEGRADE}`);
    if (!grad) {
        const NS = 'http://www.w3.org/2000/svg';
        let defs = svg.querySelector('defs');
        if (!defs) { defs = document.createElementNS(NS, 'defs'); svg.insertBefore(defs, svg.firstChild); }
        grad = document.createElementNS(NS, 'radialGradient');
        grad.id = ID_DEGRADE;
        for (const [offset, opacite] of [['0%', 0], ['55%', 0], ['85%', 0.12], ['100%', 0.32]]) {
            const stop = document.createElementNS(NS, 'stop');
            stop.setAttribute('offset', offset);
            stop.setAttribute('stop-opacity', String(opacite));
            grad.appendChild(stop);
        }
        defs.appendChild(grad);
    }
    for (const stop of grad.children) stop.setAttribute('stop-color', couleur);
    path.setAttribute('fill', `url(#${ID_DEGRADE})`);
    path.setAttribute('fill-opacity', '1');
}

let _visible = (() => { try { return localStorage.getItem(LS_VISIBLE) === '1'; } catch { return false; } })();

let _map = null;
let _getLatLon = null;
let _cercle = null;
let _etiquette = null;

function _dureeMin() {
    const champ = document.getElementById('wb-local-min');
    let v = champ ? parseInt(champ.value, 10) : NaN;
    if (!champ) { try { v = parseInt(localStorage.getItem('wb-local-min'), 10); } catch { } }
    return Number.isFinite(v) && v > 0 ? v : null;
}

function _effacer() {
    if (_cercle) { _map?.removeLayer(_cercle); _cercle = null; }
    if (_etiquette) { _map?.removeLayer(_etiquette); _etiquette = null; }
}

export function rafraichirRayonLocal() {
    if (!_map) return;
    const ll = _getLatLon?.();
    const min = _dureeMin();
    const ac = getActiveAircraft();
    const tasDefaut = !(ac?.cruiseSpeedKt > 0);
    const tas = tasDefaut ? TAS_DEFAUT_KT : ac.cruiseSpeedKt;
    const rayonNm = rayonActionLocalNm(min, tas);
    if (!_visible || !ll || rayonNm == null || document.body.classList.contains('mode-nav')) { _effacer(); return; }

    const isFr = state.lang !== 'en';
    const nm = rayonNm >= 10 ? Math.round(rayonNm) : Math.round(rayonNm * 10) / 10;
    const nmTxt = String(nm).replace('.', isFr ? ',' : '.');
    const titre = isFr
        ? `Rayon d'action aller-retour : ${min} min de vol à ${tas} kt${tasDefaut ? ' (vitesse par défaut, à saisir dans la Flotte)' : ''}, vent nul`
        : `Round-trip range: ${min} min of flight at ${tas} kt${tasDefaut ? ' (default speed, set it in the Fleet)' : ''}, no wind`;
    const centre = [ll.lat, ll.lon];
    const couleur = _couleur();
    if (!_cercle) {
        _cercle = L.circle(centre, {
            radius: rayonNm * M_PAR_NM, color: couleur, weight: 2.5, opacity: 0.95, dashArray: '8 6',
            fill: true, fillColor: couleur, fillOpacity: 1, interactive: false, className: 'rayon-local-cercle',
        }).addTo(_map);
    } else {
        _cercle.setLatLng(centre).setRadius(rayonNm * M_PAR_NM);
    }
    _poserDegrade(_cercle._path, couleur);
    const nord = destinationPoint(ll.lat, ll.lon, 0, rayonNm);
    // L'étiquette visible dit elle-même « vent nul » et la vitesse par défaut, pas seulement l'infobulle : par vent
    // fort, le retour face au vent n'est pas tenu dans ce cercle (audit du 06/12/2026).
    const precision = `${isFr ? 'vent nul' : 'no wind'}${tasDefaut ? ` · ${tas} kt ${isFr ? 'par défaut' : 'default'}` : ''}`;
    const html = `<span class="rayon-local-etiquette" title="${titre.replace(/"/g, '&quot;')}">${min} min · ${nmTxt} NM · ${precision}</span>`;
    const icon = L.divIcon({ className: 'rayon-local-icone', html, iconSize: null, iconAnchor: [0, 0] });
    if (!_etiquette) {
        _etiquette = L.marker([nord.lat, nord.lon], { icon, interactive: false, keyboard: false, zIndexOffset: 300 }).addTo(_map);
    } else {
        _etiquette.setLatLng([nord.lat, nord.lon]).setIcon(icon);
    }
}

// Bouton de la barre d'outils : affiche ou masque le cercle, et cadre la carte dessus à l'affichage.
export function mountRayonLocalButton(bar) {
    const group = document.createElement('div');
    group.className = 'precip-control-group rayon-local-groupe';
    poserTraduit(group, (isFr) => `
        <button class="precip-toggle rayon-local-btn${_visible ? ' active' : ''}" aria-pressed="${String(_visible)}"
            title="${isFr ? 'Afficher le rayon d’action aller-retour du vol local (durée de vol prévue du centrage, vitesse de croisière de l’avion)' : 'Show the local flight round-trip range (planned duration, aircraft cruise speed)'}">
            <i data-lucide="circle-dashed" style="width:14px;height:14px;"></i>
            <span>${isFr ? 'Rayon' : 'Range'}</span>
        </button>`);
    bar.appendChild(group);
    if (window.lucide) window.lucide.createIcons({ root: group });
    group.querySelector('.rayon-local-btn')?.addEventListener('click', (ev) => {
        _visible = !_visible;
        try { localStorage.setItem(LS_VISIBLE, _visible ? '1' : '0'); } catch { }
        ev.currentTarget.setAttribute('aria-pressed', String(_visible));
        ev.currentTarget.classList.toggle('active', _visible);
        rafraichirRayonLocal();
        if (_visible && _cercle && _map) _map.fitBounds(_cercle.getBounds(), { padding: [24, 24], animate: true });
    });
}

export function mountRayonLocalLayer(map, getLatLon) {
    if (!map || _map === map) return;
    _map = map;
    _getLatLon = getLatLon;
    document.addEventListener('input', (e) => { if (e.target?.id === 'wb-local-min') rafraichirRayonLocal(); });
    document.addEventListener('fleet-changed', rafraichirRayonLocal);
    surLangue(rafraichirRayonLocal);
    let modeNav = document.body.classList.contains('mode-nav');
    new MutationObserver(() => {
        const nav = document.body.classList.contains('mode-nav');
        if (nav !== modeNav) { modeNav = nav; rafraichirRayonLocal(); }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    rafraichirRayonLocal();
}
