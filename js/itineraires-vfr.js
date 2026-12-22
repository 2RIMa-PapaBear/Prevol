import { state, escapeHtml } from './core.js';
import { chargerJson } from './json-compresse.js';
import { etiquetteHtml, boutonEtiquette, CLASSE_POPUP } from './etiquette.js';
import { ZOOM_NOMS_POINTS_REPORT } from './radio-points.js';
import { altitudesItineraire } from './itineraires-altitudes.js';
import { heureReferenceVol } from './notam-hazards.js';
import { SOURCES as ETIQUETTES_CARTE, enCoursDeRetrait } from './map-declutter.js';

export const ITI_COULEUR = '#174294';
export const ITI_ZOOM_AUTO = 9;
export const ITI_ZOOM_MIN = 7;
export const ITI_ZOOM_POINTS = ZOOM_NOMS_POINTS_REPORT;
export const estAerodrome = (p) => /^(LF|LS)[A-Z]{2}$/.test(p[2] || '');
export const sansTriangle = (p) => estAerodrome(p) || /\bVOR\b/.test(p[3] || '');

export const ITI_STYLES = {
    'obligatoire-radio': { poids: 2.5, tirets: null },
    'obligatoire-sans-radio': { poids: 2.5, tirets: '14 7' },
    recommande: { poids: 3, tirets: '0.1 7', bout: 'round' },
    specialise: { poids: 2.5, tirets: '14 5 3 5' },
};

let _promesse = null;
export function chargerItinerairesVfr() {
    _promesse ??= chargerJson('data/itineraires-vfr.json', { signal: AbortSignal.timeout(15000) })
        .then((d) => (Array.isArray(d?.itineraires) ? d : { itineraires: [] }))
        .catch((e) => { _promesse = null; throw e; });
    return _promesse;
}

export function categoriesBranche(it, k) {
    const n = it.branches[k].length - 1;
    return it.segments?.[k] || Array.from({ length: n }, () => it.cat);
}

export function styleSegment(cat) {
    return ITI_STYLES[cat] || ITI_STYLES.recommande;
}

export function reportObligatoire(it, p) {
    return it.reportObligatoire === true || (Array.isArray(it.reportObligatoire) && it.reportObligatoire.includes(p[2]));
}

export const clePoint = (lat, lon) => `${(+lat).toFixed(4)},${(+lon).toFixed(4)}`;

export function statutsPoints(donnees) {
    const res = new Map();
    for (const [k, r] of Object.entries(donnees.reports || {})) {
        const [la, lo] = k.split(',');
        res.set(clePoint(la, lo), { s: r.s, src: r.src });
    }
    for (const it of donnees.itineraires) {
        for (const p of it.branches.flat()) {
            if (reportObligatoire(it, p)) res.set(clePoint(p[0], p[1]), { s: 'obligatoire', src: `AIP ${it.src || 'ENR 3.3.1'}` });
        }
    }
    return res;
}

export const TRIANGLE_REPORT = 13;

export function triangleSvg(plein, taille = TRIANGLE_REPORT) {
    return `<svg viewBox="0 0 14 13" width="${taille}" height="${taille}" style="display:block;overflow:visible">`
        + `<path d="M7 1.2 L13 11.8 L1 11.8 Z" fill="${plein ? ITI_COULEUR : '#fff'}" stroke="#fff" stroke-width="3" stroke-linejoin="round" paint-order="stroke"/>`
        + `<path d="M7 1.2 L13 11.8 L1 11.8 Z" fill="${plein ? ITI_COULEUR : '#fff'}" stroke="${ITI_COULEUR}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
}

export function libelleCategorie(cat, fr = true) {
    if (cat === 'obligatoire-radio') return fr ? 'obligatoire avec contact radio' : 'compulsory with radio contact';
    if (cat === 'obligatoire-sans-radio') return fr ? 'obligatoire sans contact radio' : 'compulsory without radio contact';
    if (cat === 'specialise') return fr ? 'itinéraire spécialisé (utilisation indiquée sur la carte VAC)' : 'specialized route (use shown on the VAC chart)';
    if (cat === 'mixte') return fr ? 'recommandé et obligatoire selon les tronçons' : 'recommended or compulsory by segment';
    return fr ? 'recommandé' : 'recommended';
}

const _nomPoint = (p) => p[2] || p[3] || '?';

export function ficheItineraire(it, airac, fr = true) {
    const calc = it.branches.some(b => b.some(p => p[4]));
    const trajets = it.branches.map((b, k) => {
        const noms = b.map(p => escapeHtml(_nomPoint(p)) + (p[4] ? '*' : ''));
        if (!/^VAC /.test(it.src || '')) return noms.join(' → ');
        const sens = it.sens?.[k] || 0;
        if (!sens) return noms.join(' – ');
        return (sens > 0 ? noms : [...noms].reverse()).join(' → ') + (fr ? ' (sens unique)' : ' (one way)');
    });
    const tronconsHtml = it.segments
        ? it.branches.flatMap((b, k) => categoriesBranche(it, k).map((c, i) => `${escapeHtml(_nomPoint(b[i]))}-${escapeHtml(_nomPoint(b[i + 1]))} : ${libelleCategorie(c, fr)}`))
            .filter((v, i, a) => a.indexOf(v) === i)
        : [];
    const attributs = [
        libelleCategorie(it.cat, fr),
        it.conditionnel ? (fr ? 'conditionnel' : 'conditional') : '',
        it.sensUnique ? (fr ? 'à sens unique' : 'one way') : '',
        it.helico ? (fr ? 'hélicoptères' : 'helicopters') : '',
    ].filter(Boolean).join(' · ');
    const report = it.reportObligatoire === true
        ? (fr ? 'Points de report obligatoires' : 'Compulsory reporting points')
        : Array.isArray(it.reportObligatoire) ? `${fr ? 'Point de report obligatoire' : 'Compulsory reporting point'} : ${escapeHtml(it.reportObligatoire.join(', '))}` : '';
    return etiquetteHtml({
        couleur: ITI_COULEUR,
        type: `${it.src === 'ENR 3.3.3' ? (fr ? 'Itinéraire VFR de survol maritime' : 'VFR sea crossing route') : /^VAC /.test(it.src || '') ? (fr ? 'Cheminement VFR de la carte VAC' : 'VFR route from the VAC chart') : (fr ? 'Itinéraire VFR de jour' : 'Day VFR route')} · ${attributs}`,
        nom: escapeHtml(it.zone),
        sousNom: it.nom ? escapeHtml(it.nom) : '',
        lignes: [
            it.alt ? [fr ? 'Altitude' : 'Altitude', escapeHtml(it.alt)] : '',
            ...(/^VAC /.test(it.src || '')
                ? [[fr ? 'Tronçons' : 'Segments', trajets.join(' · ')]]
                : trajets.map((t, i) => [trajets.length > 1 ? `${fr ? 'Variante' : 'Option'} ${i + 1}` : (fr ? 'Points' : 'Points'), t])),
            ...tronconsHtml,
            report,
        ],
        bloc: it.rem ? escapeHtml(it.rem) : '',
        note: `${calc ? (fr ? '* Position calculée depuis la radiale et la distance du VOR publiées (précision de l’ordre de 1 NM). ' : '* Position computed from the published VOR radial and distance (accuracy about 1 NM). ') : ''}`
            + (/^VAC /.test(it.src || '')
                ? (fr ? `Source : SIA, carte ${escapeHtml(it.src)}, tracé relevé sur la carte` : `Source: SIA, ${escapeHtml(it.src)} chart, traced from the chart`)
                : `${fr ? 'Source : SIA, AIP' : 'Source: SIA, AIP'} ${escapeHtml(it.src || 'ENR 3.3.1')}`)
            + `${airac ? ` · AIRAC ${escapeHtml(airac)}` : ''}`,
    });
}

export function fichePoint(p, it, fr = true, statut = reportObligatoire(it, p) ? { s: 'obligatoire' } : null) {
    const nom = p[2] && p[3] ? `${p[2]} - ${p[3]}` : _nomPoint(p);
    const bouton = boutonEtiquette('+ Waypoint', {
        classe: 'rp-wp-btn', principal: true,
        titre: fr ? 'Ajouter comme waypoint du plan de navigation' : 'Add as waypoint to the flight plan',
        attrs: `data-lat="${p[0]}" data-lon="${p[1]}" data-name="${escapeHtml(nom)}" data-freq="" data-kind="VRP"`,
    });
    return etiquetteHtml({
        couleur: ITI_COULEUR,
        type: statut?.s === 'obligatoire' ? (fr ? 'Point de report obligatoire' : 'Compulsory reporting point')
            : statut?.s === 'sur-demande' ? (fr ? 'Point de report sur demande' : 'On-request reporting point')
                : (fr ? 'Point de report (statut non publié)' : 'Reporting point (status not published)'),
        nom: escapeHtml(p[2] || _nomPoint(p)),
        sousNom: escapeHtml([it.zone, it.nom].filter(Boolean).join(' · ')),
        lignes: [
            p[2] && p[3] ? escapeHtml(p[3]) : '',
            p[4] ? [fr ? 'Calculé depuis' : 'Computed from', escapeHtml(p[4])] : '',
        ],
        note: [
            p[4] ? (fr ? 'Position calculée (précision de l’ordre de 1 NM).' : 'Computed position (accuracy about 1 NM).') : '',
            statut?.src ? `${fr ? 'Symbole' : 'Symbol'} : ${escapeHtml(statut.src)}` : (fr ? 'Ni l’AIP ni les cartes VAC n’indiquent son statut.' : 'Neither the AIP nor the VAC charts give its status.'),
        ].filter(Boolean).join(' '),
        boutons: [bouton],
    });
}

const legende = (couche, cle) => Object.assign(couche, { _legende: cle });

function _fleche(map, a, b) {
    const pa = map.latLngToContainerPoint(a), pb = map.latLngToContainerPoint(b);
    const deg = Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180 / Math.PI;
    const m = map.containerPointToLatLng({ x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 });
    return legende(L.marker(m, {
        interactive: false, keyboard: false,
        icon: L.divIcon({
            className: 'iti-fleche', iconSize: [14, 14], iconAnchor: [7, 7],
            html: `<svg viewBox="0 0 14 14" width="14" height="14" style="transform:rotate(${deg.toFixed(0)}deg)"><path d="M1 1.5 L13 7 L1 12.5 L4.5 7 Z" fill="${ITI_COULEUR}" stroke="#fff" stroke-width="1" stroke-linejoin="round"/></svg>`,
        }),
    }), 'sens-unique');
}

export const ITI_ALT_POLICE = 11;
export const ITI_ALT_POLICE_MIN = 6;
export const ITI_ALT_MARGE = 0.9;

export function taillePoliceTroncon(largeurTexte, longueurTroncon, max = ITI_ALT_POLICE, min = ITI_ALT_POLICE_MIN) {
    if (!(largeurTexte > 0) || !(longueurTroncon > 0)) return max;
    const t = max * longueurTroncon * ITI_ALT_MARGE / largeurTexte;
    return Math.max(min, Math.min(max, Math.round(t * 2) / 2));
}

let _ctxMesure = null;
function _largeurTexte(texte) {
    _ctxMesure ??= document.createElement('canvas').getContext('2d');
    _ctxMesure.font = `italic 700 ${ITI_ALT_POLICE}px 'DM Sans', 'DM Sans Repli', Verdana, sans-serif`;
    return _ctxMesure.measureText(texte).width;
}

function _altitudeTroncon(map, trace, texte) {
    const m = Math.floor((trace.length - 1) / 2);
    const a = map.latLngToLayerPoint(trace[m]), b = map.latLngToLayerPoint(trace[m + 1]);
    let ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    if (ang > 90) ang -= 180; else if (ang < -90) ang += 180;
    const mil = [(trace[m][0] + trace[m + 1][0]) / 2, (trace[m][1] + trace[m + 1][1]) / 2];
    const taille = taillePoliceTroncon(_largeurTexte(texte), Math.hypot(b.x - a.x, b.y - a.y));
    const police = taille < ITI_ALT_POLICE ? `font-size:${taille}px;` : '';
    const marqueur = L.marker(mil, {
        interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'iti-alt', iconSize: [0, 0], html: `<span style="${police}transform:rotate(${ang.toFixed(1)}deg) translate(-50%,-120%)">${escapeHtml(texte)}</span>` }),
    });
    const rad = ang * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    marqueur._itiCoins = (el) => {
        const sp = el.querySelector('span'), w = sp.offsetWidth, h = sp.offsetHeight;
        const o = map.latLngToContainerPoint(mil), c = map.getContainer().getBoundingClientRect();
        const y0 = -1.2 * h;
        return [[[-w / 2, y0], [w / 2, y0], [w / 2, y0 + h], [-w / 2, y0 + h]].map(([x, y]) => [c.left + o.x + x * cos - y * sin, c.top + o.y + x * sin + y * cos])];
    };
    return marqueur;
}

function _altitudePoint(p, texte) {
    const marqueur = L.marker([p[0], p[1]], {
        interactive: false, keyboard: false,
        icon: L.divIcon({
            className: 'iti-alt iti-alt-point', iconSize: [0, 0],
            html: `<svg width="22" height="18" viewBox="-22 -18 22 18" style="position:absolute;left:-22px;top:-18px;overflow:visible"><path d="M-3 -3 L-20 -16" stroke="currentColor" stroke-width="1.2" fill="none"/></svg><span style="transform:translate(-100%,-100%);left:-21px;top:-15px">${escapeHtml(texte)}</span>`,
        }),
    });
    marqueur._itiCoins = (el) => [...el.querySelectorAll('span, svg')].map((e) => _coinsRect(e.getBoundingClientRect()));
    return marqueur;
}

const _coinsRect = (r) => [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom]];

export function polygonesSeCoupent(a, b, marge = 1) {
    for (const poly of [a, b]) {
        for (let i = 0; i < poly.length; i++) {
            const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
            const nx = y1 - y2, ny = x2 - x1, n = Math.hypot(nx, ny) || 1;
            const proj = (p) => p.map(([x, y]) => (x * nx + y * ny) / n);
            const pa = proj(a), pb = proj(b);
            if (Math.max(...pa) + marge <= Math.min(...pb) || Math.max(...pb) + marge <= Math.min(...pa)) return false;
        }
    }
    return true;
}

export const PLACES_NOM_POINT = [
    { direction: 'right', offset: [6, -2] },
    { direction: 'left', offset: [-6, -2] },
    { direction: 'top', offset: [0, -8] },
    { direction: 'bottom', offset: [0, 8] },
    { direction: 'right', offset: [6, -16] },
    { direction: 'right', offset: [6, 12] },
    { direction: 'left', offset: [-6, -16] },
    { direction: 'left', offset: [-6, 12] },
];

export function premierePlaceLibre(polys, obstacles) {
    return polys.findIndex((p) => !obstacles.some((o) => polygonesSeCoupent(p, o)));
}

function _bullesNoms(map) {
    const bulles = [];
    map.eachLayer((l) => {
        const t = l.getTooltip?.();
        const el = t?.getElement?.();
        if (t?.options.permanent && el?.isConnected && el.classList.contains('rp-label') && !el.classList.contains('lbl-masque')) bulles.push(t);
    });
    return bulles;
}

export function etiquettesLibres(masquees, occupees, marge = 2) {
    const libres = [];
    masquees.forEach((poly, i) => {
        if (occupees.some((o) => polygonesSeCoupent(poly, o, marge))) return;
        occupees.push(poly);
        libres.push(i);
    });
    return libres;
}

function _etiquettesCarte(cont) {
    return ETIQUETTES_CARTE.flatMap((s) => [...cont.querySelectorAll(s.sel)].map((el) => ({ el, cible: s.cible(el) })))
        .filter(({ el, cible }) => {
            if (!cible || enCoursDeRetrait(el)) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
        });
}

function _deplacerNomsPoints(map, annotations) {
    const genes = annotations.flatMap((m) => (m.getElement?.() && m._itiCoins ? m._itiCoins(m.getElement()) : []));
    if (!genes.length) return;
    const cont = map.getContainer();
    const bulles = _bullesNoms(map);
    const poses = [...cont.querySelectorAll('.iti-point')].map((e) => _coinsRect(e.getBoundingClientRect()));
    const coins = (t) => _coinsRect(t.getElement().getBoundingClientRect());
    const fixes = [], aDeplacer = [];
    for (const t of bulles) (genes.some((g) => polygonesSeCoupent(coins(t), g)) ? aDeplacer : fixes).push(t);
    poses.push(...fixes.map(coins));
    const elementsDeplaces = new Set(aDeplacer.map((t) => t.getElement()));
    const etiquettes = _etiquettesCarte(cont);
    for (const { el, cible } of etiquettes) {
        if (!cible.classList.contains('lbl-masque') && !elementsDeplaces.has(cible)) poses.push(_coinsRect(el.getBoundingClientRect()));
    }
    const masquesIci = new Set();
    for (const t of aDeplacer) {
        const origine = t._itiOrigine ??= { direction: t.options.direction, offset: t.options.offset };
        const essais = [origine, ...PLACES_NOM_POINT];
        let trouve = false;
        for (const pl of essais) {
            t.options.direction = pl.direction;
            t.options.offset = pl.offset;
            t.update();
            const c = coins(t);
            if (premierePlaceLibre([c], [...genes, ...poses]) === 0) { poses.push(c); trouve = true; break; }
        }
        if (!trouve) {
            t.options.direction = origine.direction;
            t.options.offset = origine.offset;
            t.update();
            t.getElement().classList.add('lbl-masque');
            masquesIci.add(t.getElement());
        }
    }
    const masquees = etiquettes.filter(({ cible }) => cible.classList.contains('lbl-masque') && !masquesIci.has(cible));
    const libres = etiquettesLibres(masquees.map(({ el }) => _coinsRect(el.getBoundingClientRect())), [...genes, ...poses]);
    for (const i of libres) masquees[i].cible.classList.remove('lbl-masque');
}

export function createItinerairesVfrLayer(map) {
    let donnees = null;
    let groupe = null;
    let coche = false;
    let chargement = null;
    const fr = () => state.lang !== 'en';
    const visible = () => coche || map.getZoom() >= ITI_ZOOM_AUTO;
    const ecouteurs = new Set();
    let statuts = null;
    const prevenir = () => { for (const f of ecouteurs) f(); };

    let ouvert = null;
    let enAttente = false;
    let annotationsVue = [];

    function dessiner() {
        if (!groupe) return;
        if (ouvert && groupe.hasLayer(ouvert)) { enAttente = true; return; }
        enAttente = false;
        groupe.clearLayers();
        annotationsVue = [];
        if (!visible() || !donnees || map.getZoom() < ITI_ZOOM_MIN) return;
        const vue = map.getBounds().pad(0.3);
        const points = map.getZoom() >= ITI_ZOOM_POINTS;
        const vus = new Set();
        const annotations = [];
        statuts ??= statutsPoints(donnees);
        for (const it of donnees.itineraires) {
            if (!it.branches.some(b => b.some(p => vue.contains([p[0], p[1]])))) continue;
            const fiche = () => ficheItineraire(it, donnees.airac, fr());
            const faits = new Set();
            const alts = points ? altitudesItineraire(it, heureReferenceVol(Date.now(), state.lastParsed, state.manualTargetHour, state.planDepartHour)) : null;
            it.branches.forEach((b, k) => {
                const cats = categoriesBranche(it, k);
                for (let i = 0; i + 1 < b.length; i++) {
                    const a = [b[i][0], b[i][1]], c = [b[i + 1][0], b[i + 1][1]];
                    const cle = `${a}|${c}`;
                    if (faits.has(cle)) continue;
                    faits.add(cle);
                    const s = styleSegment(cats[i]);
                    const via = b.length === 2 ? it.traces?.[k] : null;
                    const trace = via ? [a, ...via, c] : [a, c];
                    L.polyline(trace, { color: '#fff', weight: s.poids + 2.5, opacity: 0.6, interactive: false, dashArray: s.tirets, lineCap: s.bout || 'butt' }).addTo(groupe);
                    legende(L.polyline(trace, { color: ITI_COULEUR, weight: s.poids, opacity: 1, dashArray: s.tirets, lineCap: s.bout || 'butt' }), ITI_STYLES[cats[i]] ? cats[i] : 'recommande')
                        .bindPopup(fiche, { maxWidth: 320, className: CLASSE_POPUP })
                        .addTo(groupe);
                    L.polyline(trace, { color: '#000', weight: 14, opacity: 0, lineCap: 'butt' })
                        .bindPopup(fiche, { maxWidth: 320, className: CLASSE_POPUP })
                        .addTo(groupe);
                    const altTxt = alts?.troncons.get(`${k}:${i}`);
                    if (altTxt) annotations.push(_altitudeTroncon(map, trace, altTxt).addTo(groupe));
                    if (it.sensUnique) _fleche(map, a, c).addTo(groupe);
                    const sens = it.sens?.[k] || 0;
                    if (sens) {
                        const m = Math.floor((trace.length - 1) / 2);
                        const de = trace[m], vers = trace[m + 1];
                        _fleche(map, sens > 0 ? de : vers, sens > 0 ? vers : de).addTo(groupe);
                    }
                }
            });
            if (!points) continue;
            for (const { p, texte } of alts?.points || []) annotations.push(_altitudePoint(p, texte).addTo(groupe));
            for (const b of it.branches) {
                for (const p of b) {
                    const cle = clePoint(p[0], p[1]);
                    if (vus.has(cle) || sansTriangle(p)) continue;
                    vus.add(cle);
                    const statut = statuts.get(cle) || null;
                    const m = L.marker([p[0], p[1]], {
                        icon: L.divIcon({ className: 'iti-point', iconSize: [TRIANGLE_REPORT, TRIANGLE_REPORT], iconAnchor: [TRIANGLE_REPORT / 2, TRIANGLE_REPORT * 8 / 13], html: triangleSvg(statut?.s === 'obligatoire') }),
                    }).bindPopup(() => fichePoint(p, it, fr(), statut), { maxWidth: 260, className: CLASSE_POPUP });
                    if (p[2]) {
                        const nom = p[3] && !p[4] ? escapeHtml(p[3].replace(/^AD /, '').slice(0, 28)) : '';
                        m.bindTooltip(`<span class="rp-lab-code">${escapeHtml(p[2])}${p[4] ? '*' : ''}</span>` + (nom ? `<span class="rp-lab-name">${nom}</span>` : ''),
                            { permanent: true, direction: 'right', offset: [6, -2], className: 'rp-label iti-label' });
                    }
                    legende(m, statut?.s === 'obligatoire' ? 'report-obligatoire' : 'report-demande').addTo(groupe);
                }
            }
        }
        annotationsVue = annotations;
    }

    function charger() {
        if (donnees) return Promise.resolve(donnees);
        chargement ??= chargerItinerairesVfr().then((d) => { donnees = d; statuts = null; prevenir(); return d; }).catch(() => { chargement = null; return null; });
        return chargement;
    }

    const surVue = () => {
        groupe ??= L.layerGroup().addTo(map);
        if (visible() && !donnees) charger().then(dessiner);
        else dessiner();
    };
    const surOuverture = (e) => {
        const source = e.popup?._source;
        if (source && groupe?.hasLayer(source)) ouvert = source;
    };
    const surFermeture = (e) => {
        if (!ouvert || e.popup?._source !== ouvert) return;
        ouvert = null;
        if (enAttente) dessiner();
    };
    map.on('moveend zoomend', surVue);
    map.on('etiquettesplacees', () => { if (annotationsVue.length) _deplacerNomsPoints(map, annotationsVue); });
    map.on('popupopen', surOuverture);
    map.on('popupclose', surFermeture);
    surVue();

    return {
        get actif() { return coche; },
        async set(on) {
            coche = !!on;
            surVue();
            prevenir();
        },
        couvre(lat, lon) {
            if (!donnees || !visible() || map.getZoom() < ITI_ZOOM_POINTS) return false;
            donnees._points ??= donnees.itineraires.flatMap(it => it.branches.flat().filter(p => !sansTriangle(p)));
            return donnees._points.some(p => Math.abs(p[0] - lat) < 0.0015 && Math.abs(p[1] - lon) < 0.002);
        },
        ecouter(f) { ecouteurs.add(f); return () => ecouteurs.delete(f); },
        destroy() {
            map.off('moveend zoomend', surVue);
            map.off('popupopen', surOuverture);
            map.off('popupclose', surFermeture);
            if (groupe) { map.removeLayer(groupe); groupe = null; }
        },
    };
}
