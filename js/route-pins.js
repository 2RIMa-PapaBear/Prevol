import { state, I18N, escapeHtml } from './core.js';
import { regrouperProches, monteeGroupe } from './map-placement.js';

// Repères d'altitude mini de la route (agglomérations, obstacles) : ceux qui se touchent à l'écran
// deviennent une pastille à compteur, qui les liste au toucher et se sépare au zoom.
const SEUIL_PX = 30;

let _map = null;
const _sources = new Map();
let _groupes = [];
let _revele = null;

// Boutons à gauche et à droite de la carte : la fiche d'un repère reste entre les deux, quitte à déplacer la carte.
const MARGE_BOUTONS_PX = 50;
const CHROME_POPUP_PX = 26; // marges intérieures de la fiche, que maxWidth de Leaflet ne compte pas
export function optionsPopupPin(map) {
    const dispo = Math.max(140, map.getSize().x - 2 * MARGE_BOUTONS_PX - CHROME_POPUP_PX);
    return {
        maxWidth: Math.min(280, dispo),
        minWidth: Math.min(210, dispo),
        className: 'agglo-popup',
        autoPanPaddingTopLeft: [MARGE_BOUTONS_PX, 10],
        autoPanPaddingBottomRight: [MARGE_BOUTONS_PX, 10],
    };
}

function _tous() {
    return [..._sources.values()].flat();
}

// Le retour de la vue à la fermeture d'une fiche est géré pour toute la carte par map-vue-fiche.js.
function _ouvrirGroupe(markers, centre) {
    const tr = I18N[state.lang] || I18N.fr;
    const lignes = markers.map((m, i) =>
        `<button type="button" class="agglo-groupe-ligne" data-i="${i}">${escapeHtml(m.options.title || '')}</button>`).join('');
    const montee = monteeGroupe(markers.map(m => m.options.repere));
    const boutonMonter = montee
        ? `<button type="button" class="agglo-btn agglo-btn-climb" data-act="climb">${escapeHtml(tr.pinsGroupeMonter)} ${Math.round(montee.altFt).toLocaleString('fr-FR')}&nbsp;ft</button>`
        : '';
    const html = `<div class="agglo-pop">
        <div class="agglo-pop-head">${markers.length} ${escapeHtml(tr.pinsGroupeTitre)}</div>
        <div class="agglo-groupe-liste">${lignes}</div>
        <div class="agglo-pop-actions">${boutonMonter}<button type="button" class="agglo-btn" data-act="zoom">${escapeHtml(tr.pinsGroupeZoom)}</button></div>
    </div>`;
    const popup = L.popup(optionsPopupPin(_map)).setLatLng(centre).setContent(html).openOn(_map);
    const el = popup.getElement();
    el?.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => {
        const m = markers[Number(b.dataset.i)];
        _map.closePopup();
        _revele = m;
        m.addTo(_map);
        m.once('popupclose', () => {
            if (_revele === m) _revele = null;
            _majPins();
        });
        m.openPopup();
    }));
    el?.querySelector('[data-act="climb"]')?.addEventListener('click', () => {
        _map.closePopup();
        montee.branches.forEach(r => r.monter(montee.altFt));
    });
    el?.querySelector('[data-act="zoom"]')?.addEventListener('click', () => {
        _map.closePopup();
        _map.fitBounds(L.latLngBounds(markers.map(m => m.getLatLng())), { padding: [60, 60], maxZoom: 14 });
    });
}

function _majPins() {
    if (!_map?._loaded) return;
    _groupes.forEach(g => _map.removeLayer(g));
    _groupes = [];
    const tous = _tous();
    const points = tous.map(m => _map.latLngToLayerPoint(m.getLatLng()));
    for (const index of regrouperProches(points, SEUIL_PX)) {
        const markers = index.map(i => tous[i]);
        if (markers.length === 1) {
            markers[0].addTo(_map);
            continue;
        }
        markers.forEach(m => { if (m !== _revele) _map.removeLayer(m); });
        const lat = markers.reduce((s, m) => s + m.getLatLng().lat, 0) / markers.length;
        const lon = markers.reduce((s, m) => s + m.getLatLng().lng, 0) / markers.length;
        const tr = I18N[state.lang] || I18N.fr;
        const groupe = L.marker([lat, lon], {
            icon: L.divIcon({ className: 'agglo-pin', iconSize: [28, 28], iconAnchor: [14, 14], html: `<span class="agglo-pin-ico agglo-pin-nb">${markers.length}</span>` }),
            keyboard: false, zIndexOffset: 400, title: `${markers.length} ${tr.pinsGroupeTitre}`,
        }).addTo(_map);
        groupe.on('click', () => _ouvrirGroupe(markers, groupe.getLatLng()));
        _groupes.push(groupe);
    }
}

// Chaque couche déclare ici tous ses repères, à la place de les poser elle-même sur la carte.
export function declarerPins(map, source, markers) {
    if (!map) return;
    if (_map !== map) {
        _map = map;
        map.on('zoomend', _majPins);
    }
    _sources.set(source, markers);
    _majPins();
}
