import { state } from './core.js';
import { getActiveAircraft } from './aircraft-fleet.js';
import { rayonActionLocalNm } from './flight-planner.js';
import { destinationPoint } from './geo.js';

// Carte régionale, mode local : cercle centré sur le terrain de départ, de rayon égal à la distance
// aller-retour permise par la durée de vol prévue (champ « Durée de vol prévue » du centrage) à la TAS
// de croisière de l'avion actif, vent nul. Rien en mode navigation ni sans durée.
const M_PAR_NM = 1852;
const TAS_DEFAUT_KT = 110;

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
    if (!ll || rayonNm == null || document.body.classList.contains('mode-nav')) { _effacer(); return; }

    const isFr = state.lang !== 'en';
    const nm = rayonNm >= 10 ? Math.round(rayonNm) : Math.round(rayonNm * 10) / 10;
    const nmTxt = String(nm).replace('.', isFr ? ',' : '.');
    const titre = isFr
        ? `Rayon d'action aller-retour : ${min} min de vol à ${tas} kt${tasDefaut ? ' (vitesse par défaut, à saisir dans la Flotte)' : ''}, vent nul`
        : `Round-trip range: ${min} min of flight at ${tas} kt${tasDefaut ? ' (default speed, set it in the Fleet)' : ''}, no wind`;
    const centre = [ll.lat, ll.lon];
    if (!_cercle) {
        _cercle = L.circle(centre, {
            radius: rayonNm * M_PAR_NM, color: '#38BDF8', weight: 2, opacity: 0.9, dashArray: '8 6',
            fillColor: '#38BDF8', fillOpacity: 0.06, interactive: false, className: 'rayon-local-cercle',
        }).addTo(_map);
    } else {
        _cercle.setLatLng(centre).setRadius(rayonNm * M_PAR_NM);
    }
    const nord = destinationPoint(ll.lat, ll.lon, 0, rayonNm);
    const html = `<span class="rayon-local-etiquette" title="${titre.replace(/"/g, '&quot;')}">${min} min · ${nmTxt} NM</span>`;
    const icon = L.divIcon({ className: 'rayon-local-icone', html, iconSize: null, iconAnchor: [0, 0] });
    if (!_etiquette) {
        _etiquette = L.marker([nord.lat, nord.lon], { icon, interactive: false, keyboard: false, zIndexOffset: 300 }).addTo(_map);
    } else {
        _etiquette.setLatLng([nord.lat, nord.lon]).setIcon(icon);
    }
}

export function mountRayonLocalLayer(map, getLatLon) {
    if (!map || _map === map) return;
    _map = map;
    _getLatLon = getLatLon;
    document.addEventListener('input', (e) => { if (e.target?.id === 'wb-local-min') rafraichirRayonLocal(); });
    document.addEventListener('fleet-changed', rafraichirRayonLocal);
    let modeNav = document.body.classList.contains('mode-nav');
    new MutationObserver(() => {
        const nav = document.body.classList.contains('mode-nav');
        if (nav !== modeNav) { modeNav = nav; rafraichirRayonLocal(); }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    rafraichirRayonLocal();
}
