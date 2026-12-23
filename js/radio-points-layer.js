import { state, escapeHtml } from './core.js';
import { poserTraduit } from './textes-langue.js';
import { etiquetteHtml, boutonEtiquette, CLASSE_POPUP } from './etiquette.js';
import { AIRSPACE_GROUPS } from './airspaces.js';
import {
    loadRadioPoints, loadObstacles, filterBbox, visibleKinds,
    LABEL_MIN_ZOOM, LAYER_MAX_POINTS, formatFreq,
} from './radio-points.js';
import {
    RADIONAV_BLUE, RADIONAV_KINDS, RADIONAV_KIND_LABEL,
    radionavMarkerHtml, radionavMapSize, radionavSymbolSvg,
} from './oaci-radionav.js';
import {
    PARA_COULEUR, PARA_ZOOM_MIN, parachuteTraces, sitesDansEmprise, chargerParachutage,
    volumesTries, nomSite, horairesEnClair, limiteEnClair, remarquesStructurees,
} from './parachutage.js';
import { VOLTIGE_COULEUR, VOLTIGE_ZOOM_MIN, VOLTIGE_VB, voltigeTraces, chargerVoltige } from './voltige.js';
import { BALLON_COULEUR, BALLON_ZOOM_MIN, BALLON_VB, ballonTraces, chargerBallon } from './ballon.js';
import { AEROMOD_COULEUR, AEROMOD_ZOOM_MIN, AEROMOD_VB, aeromodTraces, chargerAeromodelisme } from './aeromodelisme.js';
import { PLANEUR_COULEUR, PLANEUR_ZOOM_MIN, PLANEUR_VB, planeurTraces, cableEnClair, chargerPlaneur } from './planeur.js';
import { ITI_COULEUR, triangleSvg, TRIANGLE_REPORT } from './itineraires-vfr.js';
import { ROSE_KINDS, roseVorGeometrie, declinaisonGeomag } from './rose-vor.js';
import { obstacleRepresente, symboleObstacle, etiquettesObstacle, obstacleTraces, vbObstacle, feuTraces, FEU_VB } from './obstacles-symboles.js';
import { chargerJson } from './json-compresse.js';
import { SURVOL_COULEUR, PRN_SVG } from './survol-reglemente.js';
import { ACTIVITES_SYMBOLES, ACTIVITES_ZOOM_AUTO, placerActivites, couleurActivite, referenceDedans, symboleActivite, activiteCable } from './activites-symboles.js';
const COLORS = {
    vor: RADIONAV_BLUE, 'vor-dme': RADIONAV_BLUE, ndb: RADIONAV_BLUE, dme: RADIONAV_BLUE, tacan: RADIONAV_BLUE, 'vor-tacan': RADIONAV_BLUE,
    // Style carte OACI : points de report et obstacles à l'encre bleue, comme la radionavigation.
    vrp: RADIONAV_BLUE, obstacle: RADIONAV_BLUE, para: PARA_COULEUR, voltige: VOLTIGE_COULEUR, ballon: BALLON_COULEUR, aeromodelisme: AEROMOD_COULEUR,
    planeur: PLANEUR_COULEUR,
};
const _esc = escapeHtml;
function _roseVor(it) {
    const g = roseVorGeometrie(it.lat, it.lon, declinaisonGeomag(it.lat, it.lon));
    if (!g) return null;
    const opt = { color: RADIONAV_BLUE, interactive: false };
    const plein = { ...opt, weight: 1, fill: true, fillColor: RADIONAV_BLUE, fillOpacity: 1 };
    return L.featureGroup([
        L.circle(g.centre, { ...opt, radius: g.rayonNm * 1852, weight: 1.5, fill: false }),
        L.polyline(g.graduations, { ...opt, weight: 2 }),
        ...g.cardinaux.map((t) => L.polygon(t, plein)),
        L.polyline(g.nord.ligne, { ...opt, weight: 1.5 }),
        L.polygon(g.nord.pointe, plein),
    ]);
}
function _radionavIcon(kind, it, withLabels) {
    const [w, h] = radionavMapSize(kind);
    return L.divIcon({
        className: 'rn-marker rn-' + kind,
        html: radionavMarkerHtml(kind, it, { withLabel: withLabels, esc: _esc }),
        iconSize: [w, h],
        iconAnchor: [Math.round(w / 2), Math.round(h / 2)],
    });
}
function _icon(kind) {
    if (kind === 'vrp') {
        return L.divIcon({ className: 'rp-marker rp-vrp', html: triangleSvg(true, TRIANGLE_REPORT), iconSize: [TRIANGLE_REPORT, TRIANGLE_REPORT], iconAnchor: [TRIANGLE_REPORT / 2, TRIANGLE_REPORT * 8 / 13] });
    }
    const c = COLORS[kind];
    const svg = `<path d="M9 1.5 L16 14 L2 14 Z" fill="none" stroke="${c}" stroke-width="1.8" stroke-linejoin="round"/>`
        + `<path d="M9 5.2 L13.3 12.4 L4.7 12.4 Z" fill="${c}" opacity="0.5"/>`;
    return L.divIcon({
        className: 'rp-marker rp-' + kind,
        html: `<svg width="18" height="18" viewBox="0 0 18 18" style="display:block;overflow:visible">${svg}</svg>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
    });
}
// Symbole d'activité OACI (parachutage, voltige, ballon, aéromodélisme, planeurs), référence en haut à droite
// (à gauche si place.refG). place : boîte du symbole relative au site, choisie par placerActivites pour
// qu'aucun symbole ni aucune référence ne se recouvrent (sur un aérodrome : emplacement propre à l'activité).
function _activiteIcon(kind, site, place, ref) {
    const { vb, traces } = ACTIVITES_SYMBOLES[kind];
    const w = Math.round(place.w), h = Math.round(place.h);
    const couleur = couleurActivite(kind, site);
    const svg = `<svg width="${w}" height="${h}" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" style="display:block;overflow:visible" aria-hidden="true">${traces(couleur)}</svg>`;
    const dedans = referenceDedans(kind, site.ref, { left: 0, top: 0, w, h }, ref);
    const refHtml = dedans
        ? `<span class="para-ref para-ref-dedans" style="left:${dedans.x.toFixed(1)}px;top:${dedans.y.toFixed(1)}px;font-size:${dedans.taille.toFixed(1)}px;color:${couleur}">${_esc(site.ref)}</span>`
        : `<span class="para-ref${place.refG ? ' para-ref-g' : ''}" style="font-size:${ref}px;color:${couleur}">${_esc(site.ref)}</span>`;
    const cable = activiteCable(kind, site) ? `<span class="para-cable" style="font-size:${Math.round(ref * 0.8)}px;color:${couleur}">CABLE</span>` : '';
    return L.divIcon({
        className: 'para-marker',
        html: `<span class="para-sym">${svg}${refHtml}${cable}</span>`,
        iconSize: [w, h],
        iconAnchor: [Math.round(-place.left), Math.round(-place.top)],
    });
}
const OBST_COLORS = COLORS.obstacle;
const OBST_HAUTEUR_PX = 20;
function _obstacleIcon(it, avecEtiquettes) {
    const sym = symboleObstacle(it);
    const vb = vbObstacle(sym);
    const k = OBST_HAUTEUR_PX / 32;
    const w = vb.w * k, h = vb.h * k;
    const e = avecEtiquettes ? etiquettesObstacle(it) : {};
    const lab = e.sommet || e.hauteur
        ? `<span class="obst-lab">${e.sommet ? `<b>${e.sommet}</b>` : ''}${e.hauteur ? `<span>${e.hauteur}</span>` : ''}</span>` : '';
    return L.divIcon({
        className: 'rp-marker rp-obstacle',
        html: `<svg width="${_f2(w)}" height="${_f2(h)}" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" style="display:block;overflow:visible">${obstacleTraces(sym, OBST_COLORS)}</svg>${lab}`,
        iconSize: [w, h],
        iconAnchor: [(vb.cx - vb.x) * k, (vb.cy - vb.y) * k],
    });
}
const _f2 = (v) => +v.toFixed(1);
function _feuIcon() {
    return L.divIcon({
        className: 'rp-marker rp-feu',
        html: `<svg width="16" height="16" viewBox="${FEU_VB.x} ${FEU_VB.y} ${FEU_VB.w} ${FEU_VB.h}" style="display:block;overflow:visible">${feuTraces(OBST_COLORS)}</svg>`,
        iconSize: [16, 16], iconAnchor: [8, 8],
    });
}

function _plusProches(pts, centre, n) {
    const k = Math.cos(centre.lat * Math.PI / 180);
    const d2 = (p) => ((p.lat - centre.lat) ** 2) + ((p.lon - centre.lng) * k) ** 2;
    return pts.slice().sort((a, b) => d2(a) - d2(b)).slice(0, n);
}
export function createRadioPointsController(map, deps = {}) {
    let data = null, loadPromise = null;
    let obstData = null, obstPromise = null;
    let paraData = null, paraPromise = null;
    let voltData = null, voltPromise = null;
    let ballonData = null, ballonPromise = null;
    let aeromodData = null, aeromodPromise = null;
    let planeurData = null, planeurPromise = null;
    let layerGroup = null;
    let _portee = null;
    let _redessin = false;
    function _montrerPortee(it, couleur) {
        _cacherPortee();
        _portee = L.circle([it.lat, it.lon], {
            radius: it.rangeNm * 1852, color: couleur, weight: 1.5, opacity: 0.9,
            dashArray: '6 5', fillColor: couleur, fillOpacity: 0.06, interactive: false,
        }).addTo(map);
    }
    function _cacherPortee() {
        if (_portee) { map.removeLayer(_portee); _portee = null; }
    }
    const enabled = { vor: false, 'vor-dme': false, ndb: false, dme: false, tacan: false, 'vor-tacan': false, vrp: false, obstacle: false, para: false, voltige: false, ballon: false, aeromodelisme: false, planeur: false };
    let refreshTimer = null;
    let menuEl = null;

    const isFr = () => state.lang === 'fr';
    // Activités aériennes : affichées d'office à partir du zoom 10 ; en dessous, selon leur case du menu.
    const KINDS_ACTIVITES = ['para', 'voltige', 'ballon', 'aeromodelisme', 'planeur'];
    const actif = (k) => enabled[k] || (KINDS_ACTIVITES.includes(k) && map.getZoom() >= ACTIVITES_ZOOM_AUTO);
    const anyEnabled = () => Object.keys(enabled).some(actif);

    function ensureLayer() {
        layerGroup ??= L.layerGroup().addTo(map);
        return layerGroup;
    }

    function ensureData() {
        if (data) return Promise.resolve(data);
        loadPromise ??= loadRadioPoints().then((d) => { data = d; return d; }).catch(() => null);
        return loadPromise;
    }

    let feux = null;
    function ensureObstacles() {
        if (obstData) return Promise.resolve(obstData);
        feux ??= chargerJson('data/feux-sol.json').then((d) => d?.feux || []).catch(() => { feux = null; return []; });
        obstPromise ??= Promise.all([loadObstacles(), feux]).then(([d, f]) => { obstData = d ? { ...d, feux: f } : null; return obstData; }).catch(() => null);
        return obstPromise;
    }

    function ensurePara() {
        if (paraData) return Promise.resolve(paraData);
        paraPromise ??= chargerParachutage().then((d) => { paraData = d; return d; }).catch(() => { paraPromise = null; return null; });
        return paraPromise;
    }

    function ensureVoltige() {
        if (voltData) return Promise.resolve(voltData);
        voltPromise ??= chargerVoltige().then((d) => { voltData = d; return d; }).catch(() => { voltPromise = null; return null; });
        return voltPromise;
    }

    function ensureBallon() {
        if (ballonData) return Promise.resolve(ballonData);
        ballonPromise ??= chargerBallon().then((d) => { ballonData = d; return d; }).catch(() => { ballonPromise = null; return null; });
        return ballonPromise;
    }

    function ensureAeromod() {
        if (aeromodData) return Promise.resolve(aeromodData);
        aeromodPromise ??= chargerAeromodelisme().then((d) => { aeromodData = d; return d; }).catch(() => { aeromodPromise = null; return null; });
        return aeromodPromise;
    }

    function ensurePlaneur() {
        if (planeurData) return Promise.resolve(planeurData);
        planeurPromise ??= chargerPlaneur().then((d) => { planeurData = d; return d; }).catch(() => { planeurPromise = null; return null; });
        return planeurPromise;
    }

    // Fiche d'un site : nom lisible, puis un bloc par volume (limites, horaires), puis les remarques.
    // Même fiche pour le parachutage, la voltige et les ballons captifs.
    const ACTIVITES = {
        para: { couleur: PARA_COULEUR, titre: ['Parachutage', 'Parachuting'], defaut: undefined },
        voltige: { couleur: VOLTIGE_COULEUR, titre: ['Voltige', 'Aerobatics'], defaut: ['Zone de voltige', 'Aerobatics area'] },
        ballon: { couleur: BALLON_COULEUR, titre: ['Ballon captif', 'Tethered balloon'], defaut: ['Ballon captif', 'Tethered balloon'] },
        aeromodelisme: { couleur: AEROMOD_COULEUR, titre: ['Aéromodélisme', 'Model aircraft'], defaut: ["Site d'aéromodélisme", 'Model aircraft site'] },
        // Planeurs : le câble de treuillage (commun ou non avec le vol libre) avant les remarques.
        planeur: { couleur: PLANEUR_COULEUR, titre: ['Planeurs', 'Gliders'], defaut: ['Treuillage planeurs', 'Glider winch launching'], avant: cableEnClair },
        cable: { couleur: PLANEUR_COULEUR, titre: ['Treuillage', 'Winch launching'], defaut: ['Site de treuillage', 'Winch launching site'], avant: cableEnClair },
    };
    function paraPopupHtml(site, activite = 'para') {
        const fr = isFr();
        const a = ACTIVITES[activite];
        const { nom, sous } = nomSite(site, fr, a.defaut?.[fr ? 0 : 1]);
        const volumes = volumesTries(site);
        const blocs = volumes.map((v) => {
            const hor = horairesEnClair(v, fr);
            const brut = String(v?.horTxt || v?.hor || '').trim();
            return `<div class="agglo-pop-alt para-vol"><b>${_esc(limiteEnClair(v.lo, fr))} → ${_esc(limiteEnClair(v.up, fr))}</b>`
                + (hor.length ? `<ul class="para-hor">${hor.map((h) => `<li>${_esc(h)}</li>`).join('')}</ul>` : '')
                // Horaire brut du SIA, replié sous la traduction : le pilote peut vérifier la réécriture (audit du 06/12/2026).
                + (brut ? `<details class="para-hor-brut"><summary>${fr ? 'Horaire publié (SIA)' : 'Published schedule (SIA)'}</summary><pre style="white-space:pre-wrap;margin:0;font-size:var(--fs-legende);">${_esc(brut)}</pre></details>` : '')
                + '</div>';
        }).join('');
        const vus = new Set();
        const rem = volumes.flatMap((v) => remarquesStructurees(v.rem, fr)).filter((r) => {
            const k = r.texte + '|' + r.liste.join('|');
            return !vus.has(k) && vus.add(k);
        });
        const avant = a.avant ? `<div class="para-rem para-cable">${a.avant(site, fr).map((t) => `<p><b>${_esc(t)}</b></p>`).join('')}</div>` : '';
        const remHtml = rem.length ? `<div class="para-rem">${rem.map((r) => `<p>${_esc(r.texte)}</p>`
            + (r.liste.length ? `<ul>${r.liste.map((x) => `<li>${_esc(x)}</li>`).join('')}</ul>` : '')).join('')}</div>` : '';
        return etiquetteHtml({
            couleur: ACTIVITES_SYMBOLES[activite]?.couleur ? couleurActivite(activite, site) : a.couleur,
            type: `${a.titre[fr ? 0 : 1]} · ${fr ? 'référence' : 'reference'} ${_esc(site.ref)}`,
            nom: _esc(nom),
            sousNom: _esc(sous),
            corps: blocs + avant + remHtml,
        });
    }

    function popupHtml(kind, it) {
        const fr = isFr();
        const wpName = kind === 'vrp' ? it.name : `${it.ident} (${RADIONAV_KIND_LABEL[kind]})`;
        const freqStr = it.freq != null ? formatFreq(it.freq, kind === 'ndb' ? 1 : 2) : '';
        const bouton = boutonEtiquette('+ Waypoint', {
            classe: 'rp-wp-btn', principal: true,
            titre: fr ? 'Ajouter comme waypoint du plan de navigation' : 'Add as waypoint to the flight plan',
            attrs: `data-lat="${it.lat}" data-lon="${it.lon}" data-name="${_esc(wpName)}" data-freq="${_esc(freqStr)}" data-kind="${kind === 'vrp' ? 'VRP' : RADIONAV_KIND_LABEL[kind]}"`,
        });
        if (kind === 'vrp') {
            return etiquetteHtml({
                couleur: COLORS.vrp, type: `${fr ? 'Point de repère VFR' : 'VFR reporting point'}${it.cc ? ' · ' + _esc(it.cc) : ''}${it.sia ? ' · SIA' : ''}${it.aipBe ? (fr ? ' · AIP Belgique' : ' · Belgian AIP') : ''}`,
                nom: _esc(it.name), lignes: [it.desc ? _esc(it.desc) : ''], boutons: [bouton],
            });
        }
        return etiquetteHtml({
            couleur: COLORS[kind], type: RADIONAV_KIND_LABEL[kind] || 'VOR',
            nom: _esc(it.ident), lignes: [it.officialName ? _esc(it.officialName) : ''],
            bloc: it.freq != null ? `${fr ? 'Fréquence' : 'Frequency'} <b>${_esc(freqStr)}</b>` : '',
            blocNote: it.rangeNm ? `${fr ? 'Portée' : 'Range'} ${it.rangeNm} NM ${fr ? '(cercle sur la carte)' : '(circle on the map)'}` : '',
            boutons: [bouton],
        });
    }
    function feuPopupHtml(f) {
        const fr = isFr();
        return etiquetteHtml({
            couleur: OBST_COLORS, type: fr ? 'Feu aéronautique au sol' : 'Aeronautical ground light',
            nom: _esc(f.n || ''),
            lignes: [
                f.s ? [fr ? 'Signal' : 'Signal', _esc(f.s)] : '',
                f.h ? [fr ? 'Horaires' : 'Hours', _esc(f.h)] : '',
            ],
        });
    }
    function obstaclePopupHtml(it) {
        const fr = isFr();
        const FT_TO_M = 0.3048;
        const FAMILLES = ['Éolienne', 'Antenne / pylône', 'Cheminée', 'Château d\'eau / silo', 'Bâtiment / tour', 'Obstacle'];
        const solFt = it.hFt != null && it.elevFt != null ? it.elevFt - it.hFt : null;
        return etiquetteHtml({
            couleur: OBST_COLORS, type: _esc(it.type || FAMILLES[it.cat] || 'Obstacle'),
            nom: _esc(it.name || it.type || 'Obstacle'),
            lignes: [
                it.hFt != null ? [fr ? 'Hauteur' : 'Height', `${it.hFt} ft (${Math.round(it.hFt * FT_TO_M)} m)`] : '',
                solFt != null ? [fr ? 'Sol' : 'Ground', `${solFt} ft`] : '',
                [fr ? 'Balisage lumineux' : 'Lighting', it.lgt ? `✶ ${fr ? 'oui' : 'yes'}` : (fr ? 'non' : 'no')],
            ],
            bloc: it.elevFt != null ? `${fr ? 'Sommet' : 'Top'} <b>${it.elevFt} ft</b> AMSL` : '',
        });
    }

    // Marqueur dont l'étiquette est ouverte : gardé tel quel au redessin. Sinon, sur la carte réduite,
    // le recadrage que fait Leaflet pour loger l'étiquette relance le redessin, qui retire le marqueur
    // et referme aussitôt l'étiquette.
    let _ouvert = null;
    let _garde = null;
    function _ajouter(m, cle) {
        if (_garde && _garde._cleRp === cle) return;
        m._cleRp = cle;
        m.on('popupopen', () => { _ouvert = m; });
        m.on('popupclose', () => {
            if (_ouvert !== m) return;
            _ouvert = null;
            // L'étiquette fermée, le marqueur gardé reprend la taille du zoom courant.
            if (!_redessin) scheduleRefresh();
        });
        m.addTo(layerGroup);
    }

    function refresh() {
        if (!layerGroup && !anyEnabled()) return;
        ensureLayer();
        _garde = _ouvert && layerGroup.hasLayer(_ouvert) && _ouvert.isPopupOpen() ? _ouvert : null;
        _redessin = true;
        try { layerGroup.eachLayer((l) => { if (l !== _garde) layerGroup.removeLayer(l); }); } finally { _redessin = false; }
        if (!anyEnabled()) { if (_garde) map.closePopup(); layerGroup.clearLayers(); _cacherPortee(); return; }
        const zoom = map.getZoom();
        const kinds = visibleKinds(zoom);
        const b = map.getBounds().pad(0.2);
        if (data) for (const kind of [...RADIONAV_KINDS, 'vrp']) {
            if (!enabled[kind] || !kinds[kind]) continue;
            let pts = filterBbox(data[kind] || [], b.getWest(), b.getSouth(), b.getEast(), b.getNorth());
            // Au-delà du plafond, les plus proches du centre de la vue, pas les premiers du fichier (audit du 06/12/2026).
            if (pts.length > LAYER_MAX_POINTS[kind]) pts = _plusProches(pts, map.getCenter(), LAYER_MAX_POINTS[kind]);
            const withLabels = zoom >= LABEL_MIN_ZOOM[kind];
            const oaci = RADIONAV_KINDS.includes(kind);
            for (const it of pts) {
                if (kind === 'vrp' && deps.itineraires?.couvre?.(it.lat, it.lon)) continue;
                const m = L.marker([it.lat, it.lon], {
                    icon: oaci ? _radionavIcon(kind, it, withLabels) : _icon(kind),
                    keyboard: false,
                    zIndexOffset: kind === 'vrp' ? -200 : 0,
                });
                if (!oaci && withLabels) {
                    // Même rendu que les libellés OACI de la carte : texte détouré, sans cadre
                    const nom = it.desc ? _esc(it.desc.replace(/^VRP-/i, '').slice(0, 28)) : '';
                    const labelHtml = `<span class="rp-lab-code">${_esc(it.name)}</span>`
                        + (nom ? `<span class="rp-lab-name">${nom}</span>` : '');
                    m.bindTooltip(labelHtml, { permanent: true, direction: 'right', className: 'rp-label rp-label-' + kind });
                } else if (!withLabels) {
                    m.bindTooltip(_esc(kind === 'vrp' ? it.name : it.ident), { direction: 'top' });
                }
                m.bindPopup(() => popupHtml(kind, it), { maxWidth: 260, className: CLASSE_POPUP });
                // Cercle de portée du moyen radio : reste affiché pendant les déplacements de la carte
                // (la couche est redessinée), retiré à la fermeture de l'étiquette ou au clic sur la carte
                if (oaci && it.rangeNm > 0) {
                    m.on('popupopen', () => _montrerPortee(it, COLORS[kind]));
                    m.on('popupclose', () => { if (!_redessin) _cacherPortee(); });
                }
                m.on('contextmenu', (e) => {
                    L.DomEvent.stopPropagation(e);
                    map.closePopup();
                    const wpName = kind === 'vrp' ? it.name : `${it.ident} (${RADIONAV_KIND_LABEL[kind]})`;
                    const freqStr = it.freq != null ? formatFreq(it.freq, kind === 'ndb' ? 1 : 2) : '';
                    deps.createWaypoint?.(it.lat, it.lon, wpName, freqStr, kind === 'vrp' ? 'VRP' : RADIONAV_KIND_LABEL[kind]);
                });
                _ajouter(m, `${kind}|${it.lat}|${it.lon}`);
                if (ROSE_KINDS.includes(kind)) _roseVor(it)?.addTo(layerGroup);
            }
        }
        // Activités (parachutage, voltige, ballon, aéromodélisme, planeurs) : placées ensemble, pour que deux
        // symboles proches (ou au même point, comme 872 et 8915 à Aron) ne se recouvrent pas.
        const activites = [];
        for (const [kind, on, zMin, d] of [
            ['para', actif('para'), PARA_ZOOM_MIN, paraData],
            ['voltige', actif('voltige'), VOLTIGE_ZOOM_MIN, voltData],
            ['ballon', actif('ballon'), BALLON_ZOOM_MIN, ballonData],
            ['aeromodelisme', actif('aeromodelisme'), AEROMOD_ZOOM_MIN, aeromodData],
            ['planeur', actif('planeur'), PLANEUR_ZOOM_MIN, planeurData],
        ]) {
            if (!on || zoom < zMin || !d?.items) continue;
            for (const site of sitesDansEmprise(d.items, b.getWest(), b.getSouth(), b.getEast(), b.getNorth())) {
                const sym = symboleActivite(kind, site);
                const { h, ref } = ACTIVITES_SYMBOLES[sym].taille(zoom);
                const pt = map.latLngToContainerPoint([site.lat, site.lon]);
                activites.push({ kind: sym, kindSite: kind, site, x: pt.x, y: pt.y, h, ref });
            }
        }
        const places = placerActivites(activites);
        activites.forEach((a, i) => {
            const m = L.marker([a.site.lat, a.site.lon], { icon: _activiteIcon(a.kind, a.site, places[i], a.ref), keyboard: false, zIndexOffset: -150 });
            m.bindPopup(() => paraPopupHtml(a.site, a.kind === 'cable' ? 'cable' : a.kindSite), { maxWidth: 280, className: CLASSE_POPUP });
            _ajouter(m, `${a.kind}|${a.site.ref}|${a.site.lat}|${a.site.lon}`);
        });
        if (enabled.obstacle && kinds.obstacle && obstData?.obstacles) {
            let pts = filterBbox(obstData.obstacles, b.getWest(), b.getSouth(), b.getEast(), b.getNorth()).filter(obstacleRepresente);
            // Au-delà du plafond, les plus hauts d'abord : ce sont eux qui comptent pour le vol (audit du 06/12/2026).
            if (pts.length > LAYER_MAX_POINTS.obstacle) {
                pts = pts.slice().sort((a, c) => (c.elevFt ?? c.hFt ?? 0) - (a.elevFt ?? a.hFt ?? 0)).slice(0, LAYER_MAX_POINTS.obstacle);
            }
            const withLabels = zoom >= LABEL_MIN_ZOOM.obstacle;
            const etiquetes = new Set();
            if (withLabels) {
                const occupes = [];
                for (const it of pts.slice().sort((a, c) => (c.elevFt ?? 0) - (a.elevFt ?? 0))) {
                    const q = map.latLngToContainerPoint([it.lat, it.lon]);
                    const boite = [q.x + 6, q.y - 24, q.x + 40, q.y - 2];
                    if (occupes.some((o) => boite[0] < o[2] && boite[2] > o[0] && boite[1] < o[3] && boite[3] > o[1])) continue;
                    occupes.push(boite);
                    etiquetes.add(it);
                }
            }
            for (const it of pts) {
                const m = L.marker([it.lat, it.lon], {
                    icon: _obstacleIcon(it, etiquetes.has(it)),
                    keyboard: false,
                    zIndexOffset: -250,
                });
                m.bindPopup(() => obstaclePopupHtml(it), { maxWidth: 260, className: CLASSE_POPUP });
                _ajouter(m, `obstacle${etiquetes.has(it) ? 'E' : ''}|${it.lat}|${it.lon}`);
            }
            for (const f of obstData.feux || []) {
                if (!b.contains(f.p)) continue;
                const m = L.marker(f.p, { icon: _feuIcon(), keyboard: false, zIndexOffset: -260 });
                m.bindPopup(() => feuPopupHtml(f), { maxWidth: 260, className: CLASSE_POPUP });
                _ajouter(m, `feu|${f.p[0]}|${f.p[1]}`);
            }
        }
    }

    function scheduleRefresh() {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
            Promise.all([
                ensureData().catch(() => null),
                enabled.obstacle ? ensureObstacles().catch(() => null) : null,
                actif('para') ? ensurePara() : null,
                actif('voltige') ? ensureVoltige() : null,
                actif('ballon') ? ensureBallon() : null,
                actif('aeromodelisme') ? ensureAeromod() : null,
                actif('planeur') ? ensurePlaneur() : null,
            ]).then(() => refresh());
        }, 200);
    }

    function setKind(kind, on) {
        enabled[kind] = !!on;
        if (!on && _ouvert?._cleRp?.split('|')[0] === kind) map.closePopup();
        if (on) {
            ensureLayer();
            (kind === 'obstacle' ? ensureObstacles() : kind === 'para' ? ensurePara() : kind === 'voltige' ? ensureVoltige() : kind === 'ballon' ? ensureBallon() : kind === 'aeromodelisme' ? ensureAeromod() : kind === 'planeur' ? ensurePlaneur() : ensureData()).then(() => refresh());
        }
        else if (layerGroup) refresh();
    }
    const _surPopup = (e) => {
        const btn = e.popup?.getElement()?.querySelector?.('.rp-wp-btn');
        if (!btn) return;
        btn.addEventListener('click', () => {
            map.closePopup();
            deps.createWaypoint?.(+btn.dataset.lat, +btn.dataset.lon, btn.dataset.name, btn.dataset.freq, btn.dataset.kind);
        });
    };
    map.on('popupopen', _surPopup);
    // Écouteurs du document posés par mountControls, retirés par destroy() (audit du 06/12/2026).
    const _ecoutesDoc = [];
    function mountControls(bar) {
        const oldBtn = bar.querySelector('.precip-toggle-airspaces');
        if (!oldBtn || bar.querySelector('.rp-menu')) return;
        const btn = oldBtn.cloneNode(true);
        btn.setAttribute('aria-haspopup', 'true');
        btn.setAttribute('aria-expanded', 'false');
        oldBtn.replaceWith(btn);
        const group = btn.closest('.precip-control-group') || btn.parentElement;
        group.style.position = 'relative';

        menuEl = document.createElement('div');
        menuEl.className = 'rp-menu';
        menuEl.style.cssText = 'display:none;position:absolute;top:calc(100% + 6px);left:0;min-width:170px;'
            + 'background:var(--input-bg,#0F172A);border:1px solid var(--border-color,#334155);border-radius:10px;'
            + 'padding:6px;z-index:1200;box-shadow:0 8px 24px rgba(0,0,0,.45);font-size:var(--fs-legende);color:var(--text-color,#E2E8F0);'
            + 'max-height:min(70vh, 100%);overflow:auto;';
        poserTraduit(menuEl, _menuHtml);
        group.appendChild(menuEl);

        const close = () => { menuEl.style.display = 'none'; btn.setAttribute('aria-expanded', 'false'); };
        const open = () => { _syncFromState(); menuEl.style.display = 'block'; btn.setAttribute('aria-expanded', 'true'); };
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            menuEl.style.display === 'block' ? close() : open();
        });
        const surClic = (e) => {
            if (!menuEl || menuEl.style.display !== 'block') return;
            if (!menuEl.contains(e.target) && !btn.contains(e.target)) close();
        };
        const surTouche = (e) => { if (e.key === 'Escape' && menuEl) close(); };
        document.addEventListener('click', surClic);
        document.addEventListener('keydown', surTouche);
        _ecoutesDoc.push(['click', surClic], ['keydown', surTouche]);

        menuEl.addEventListener('change', (e) => {
            const kind = e.target?.dataset?.rpKind;
            if (e.target?.dataset?.rpIti != null) deps.itineraires?.set(e.target.checked);
            else if (e.target?.dataset?.rpSurvol != null) deps.survol?.set(e.target.checked);
            else if (kind) setKind(kind, e.target.checked);
            else {
                const group = e.target?.dataset?.rpAirgroup;
                if (group && deps.airspace) {
                    deps.airspace.setGroup(group, e.target.checked);
                    if (e.target.checked && !deps.airspace.visible) deps.airspace.toggle(true);
                    else if (!e.target.checked && deps.airspace.visible) {
                        const left = Object.values(deps.airspace.getGroups());
                        if (left.length > 0 && left.every(v => !v)) deps.airspace.toggle(false);
                    }
                }
            }
        });
    }

    function _menuHtml(fr) {
        const row = (attrs, label, color, slot = null) => `
            <label style="display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;cursor:pointer;white-space:nowrap;">
                <input type="checkbox" ${attrs} style="accent-color:${color};width:14px;height:14px;cursor:pointer;">
                ${slot || ''}
                <span>${label}</span>
            </label>`;
        const chip = (color) => `<span class="rp-menu-ic"><span style="width:22px;height:22px;border-radius:3px;background:${color};opacity:.9;"></span></span>`;
        const icon = (kind) => {
            const svg = kind === 'vrp'
                ? triangleSvg(true, TRIANGLE_REPORT)
                : kind === 'obstacle'
                    ? `<svg viewBox="0 6 24 26" style="display:block;width:100%;height:100%">${obstacleTraces({ forme: 'obstacle', eleve: false, groupe: false, balise: true }, 'currentColor')}</svg>`
                    : kind === 'para'
                        ? `<svg viewBox="0 0 40 48" style="display:block;width:100%;height:100%">${parachuteTraces('currentColor')}</svg>`
                    : kind === 'aeromodelisme'
                        ? `<svg viewBox="${AEROMOD_VB.x} ${AEROMOD_VB.y} ${AEROMOD_VB.w} ${AEROMOD_VB.h}" style="display:block;width:100%;height:100%">${aeromodTraces('currentColor')}</svg>`
                    : kind === 'planeur'
                        ? `<svg viewBox="${PLANEUR_VB.x} ${PLANEUR_VB.y} ${PLANEUR_VB.w} ${PLANEUR_VB.h}" style="display:block;width:100%;height:100%">${planeurTraces('currentColor')}</svg>`
                    : kind === 'ballon'
                        ? `<svg viewBox="${BALLON_VB.x} ${BALLON_VB.y} ${BALLON_VB.w} ${BALLON_VB.h}" style="display:block;width:100%;height:100%">${ballonTraces('currentColor')}</svg>`
                    : kind === 'voltige'
                        ? `<svg viewBox="${VOLTIGE_VB.x} ${VOLTIGE_VB.y} ${VOLTIGE_VB.w} ${VOLTIGE_VB.h}" style="display:block;width:100%;height:100%">${voltigeTraces('currentColor')}</svg>`
                    : (radionavSymbolSvg(kind) || '').replaceAll(RADIONAV_BLUE, 'currentColor');
            return `<span class="rp-menu-ic" style="--rp-ic:${COLORS[kind]};">${svg}</span>`;
        };
        let espaces = '';
        for (const [g, def] of Object.entries(AIRSPACE_GROUPS)) {
            if (g === 'autres') continue;
            espaces += row(`data-rp-airgroup="${g}"`, fr ? def.label : def.en, def.color, chip(def.color));
        }
        const col = (html) => `<div class="rp-menu-col">${html}</div>`;
        return '<div class="rp-menu-cols">' + col(espaces) + col(''
            + row('data-rp-kind="vor"', 'VOR', COLORS.vor, icon('vor'))
            + row('data-rp-kind="vor-dme"', 'VOR-DME', COLORS['vor-dme'], icon('vor-dme'))
            + row('data-rp-kind="ndb"', 'NDB', COLORS.ndb, icon('ndb'))
            + row('data-rp-kind="dme"', fr ? 'DME ENR' : 'ENR DME', COLORS.dme, icon('dme'))
            + row('data-rp-kind="tacan"', 'TACAN', COLORS.tacan, icon('tacan'))
            + row('data-rp-kind="vor-tacan"', 'VOR-TACAN', COLORS['vor-tacan'], icon('vor-tacan'))
            + row('data-rp-kind="vrp"', fr ? 'Points VFR' : 'VFR points', COLORS.vrp, icon('vrp'))
            + (deps.itineraires ? row('data-rp-iti', fr ? 'Itinéraires VFR' : 'VFR routes', ITI_COULEUR,
                `<span class="rp-menu-ic" style="--rp-ic:${ITI_COULEUR};"><svg viewBox="0 0 18 18" style="display:block;width:100%;height:100%"><path d="M2 14 L8 6 L16 9" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="4 2.5" stroke-linecap="round"/><circle cx="8" cy="6" r="1.8" fill="#fff" stroke="currentColor" stroke-width="1.3"/></svg></span>`) : ''))
            + col(row('data-rp-kind="obstacle"', fr ? 'Obstacles' : 'Obstacles', COLORS.obstacle, icon('obstacle'))
            + row('data-rp-kind="para"', fr ? 'Parachutage' : 'Parachuting', COLORS.para, icon('para'))
            + row('data-rp-kind="voltige"', fr ? 'Voltige' : 'Aerobatics', COLORS.voltige, icon('voltige'))
            + row('data-rp-kind="ballon"', fr ? 'Ballon captif' : 'Tethered balloon', COLORS.ballon, icon('ballon'))
            + row('data-rp-kind="aeromodelisme"', fr ? 'Aéromodélisme' : 'Model aircraft', COLORS.aeromodelisme, icon('aeromodelisme'))
            + row('data-rp-kind="planeur"', fr ? 'Planeurs et treuillages' : 'Gliders and winches', COLORS.planeur, icon('planeur'))
            + (deps.survol ? row('data-rp-survol', fr ? 'Parcs et réserves' : 'Parks and reserves', SURVOL_COULEUR,
                `<span class="rp-menu-ic">${PRN_SVG.replace('width="14" height="14" style="display:block"', 'style="display:block;width:100%;height:100%"')}</span>`) : ''))
            + '</div>'
            + `<div style="padding:4px 8px 2px;font-size:11px;color:var(--text-muted,#94A3B8);border-top:1px solid var(--border-color,#334155);margin-top:4px;">${fr ? 'Points radio : SIA (France), AIP Belgique (Belgique, Luxembourg), openAIP (reste du monde) · maj' : 'Radio points: SIA (France), Belgian AIP (Belgium, Luxembourg), openAIP (rest of the world) · upd'} <span class="rp-date">—</span></div>`;
    }

    function _syncFromState() {
        const cb = menuEl?.querySelector('[data-rp-airspaces]');
        if (cb && deps.airspace) cb.checked = !!deps.airspace.visible;
        if (deps.airspace?.getGroups) {
            const groups = deps.airspace.getGroups();
            for (const g of Object.keys(groups)) {
                const el = menuEl?.querySelector(`[data-rp-airgroup="${g}"]`);
                if (el) el.checked = groups[g];
            }
        }
        for (const k of ['vor', 'vor-dme', 'ndb', 'dme', 'tacan', 'vor-tacan', 'vrp', 'obstacle', 'para', 'voltige', 'ballon', 'aeromodelisme', 'planeur']) {
            const el = menuEl?.querySelector(`[data-rp-kind="${k}"]`);
            if (el) el.checked = enabled[k];
        }
        const iti = menuEl?.querySelector('[data-rp-iti]');
        if (iti) iti.checked = !!deps.itineraires?.actif;
        const survol = menuEl?.querySelector('[data-rp-survol]');
        if (survol) survol.checked = !!deps.survol?.actif;
        const d = menuEl?.querySelector('.rp-date');
        if (d) d.textContent = data?.generatedAt ? data.generatedAt.slice(0, 10) : '…';
    }

    map.on('moveend', scheduleRefresh);
    map.on('click', _cacherPortee);
    map.on('zoomend', scheduleRefresh);
    const _finEcoute = deps.itineraires?.ecouter?.(scheduleRefresh);

    return {
        mountControls,
        setKind,
        refresh,
        get enabled() { return { ...enabled }; },
        destroy() {
            clearTimeout(refreshTimer);
            map.off('moveend', scheduleRefresh);
            map.off('zoomend', scheduleRefresh);
            _finEcoute?.();
            map.off('click', _cacherPortee);
            map.off('popupopen', _surPopup);
            for (const [type, fn] of _ecoutesDoc.splice(0)) document.removeEventListener(type, fn);
            if (layerGroup) { map.removeLayer(layerGroup); layerGroup = null; }
            menuEl?.remove();
            menuEl = null;
        },
    };
}
