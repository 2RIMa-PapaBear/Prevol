import { state, I18N, escapeHtml } from './core.js';
import { poserTraduit, suivreLangue, surLangue } from './textes-langue.js';
import { config } from './config.js';
import { lireGrib } from './grib.js';
import {
    ETAGES_NUAGES, HORIZON_H, ZONE_NUAGES, champAlInstant, champAttendu, heureLaPlusProche, heureRelais,
    heuresCouvrantes, heuresEncadrantes, heuresProposees, legendeHeure, peindreTuile,
} from './nuages-arome.js';

const PANNEAU = 'nuages-arome';
const TAILLE_TUILE = 256;
const VALIDITE_MS = 30 * 60e3;
const RELECTURE_MS = 10 * 60e3;
const REPRISE_ECHEC_MS = 60e3;
const CHAMPS_MAX = 24;
const ATTENTE_CURSEUR_MS = 250;

export function creerMagasinNuages({ telecharger = (url) => fetch(url, { signal: AbortSignal.timeout(20000) }), maintenant = Date.now } = {}) {
    const champs = new Map(), enVol = new Map(), echecs = new Map();
    const cle = (etage, heureMs) => `${etage.id}|${heureMs}`;
    const lire = (etage, heureMs) => {
        const e = champs.get(cle(etage, heureMs));
        return e && maintenant() - e.recu < VALIDITE_MS ? e.champ : null;
    };
    async function recevoir(etage, heureMs) {
        const r = await telecharger(`${config.PROXY_URL}/nuages?etage=${etage.id}&heure=${heureRelais(heureMs)}`);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const champ = lireGrib(await r.arrayBuffer());
        if (!champAttendu(champ, etage, heureMs)) throw new Error('champ inattendu');
        return champ;
    }
    return {
        lire,
        etat(etage, heureMs) {
            const k = cle(etage, heureMs);
            if (lire(etage, heureMs)) return 'pret';
            if (enVol.has(k)) return 'en-vol';
            return maintenant() - (echecs.get(k) ?? -Infinity) < REPRISE_ECHEC_MS ? 'echec' : 'a-demander';
        },
        charger(etage, heureMs) {
            const k = cle(etage, heureMs);
            const garde = lire(etage, heureMs);
            if (garde) return Promise.resolve(garde);
            if (!enVol.has(k)) {
                enVol.set(k, recevoir(etage, heureMs).then((champ) => {
                    champs.delete(k);
                    champs.set(k, { champ, recu: maintenant() });
                    if (champs.size > CHAMPS_MAX) champs.delete(champs.keys().next().value);
                    echecs.delete(k);
                    return champ;
                }, (e) => {
                    echecs.set(k, maintenant());
                    throw e;
                }).finally(() => enVol.delete(k)));
            }
            return enVol.get(k);
        },
    };
}

const textes = (isFr) => I18N[isFr ? 'fr' : 'en'];

function htmlBouton(tr) {
    return `
        <button class="precip-toggle nuages-btn" aria-pressed="false" aria-label="${escapeHtml(tr.nuagesBouton)}" title="${escapeHtml(tr.nuagesInfo)}">
            <i data-lucide="cloudy" style="width:14px;height:14px;"></i>
            <span>${escapeHtml(tr.nuagesBouton)}</span>
        </button>`;
}

function htmlOptions(tr) {
    const cases = [...ETAGES_NUAGES].reverse().map(e => `
        <label class="nuages-etage" title="${escapeHtml(tr[e.cle + 'Info'])}">
            <input type="checkbox" name="nuages-${e.id}" data-etage="${e.id}"${e.id === 'bas' ? ' checked' : ''}>
            <span class="nuages-pastille" style="--teinte:${e.teinte.join(' ')}"></span>${escapeHtml(tr[e.cle])}
        </label>`).join('');
    return `<span class="map-options-titre">${escapeHtml(tr.nuagesBouton)}</span>${cases}
        <input type="range" name="nuages-heure" class="precip-slider" min="0" max="${HORIZON_H}" value="0" step="1" aria-label="${escapeHtml(tr.nuagesHeure)}">
        <span class="nuages-legende" role="status"></span>
        <p class="nuages-note">${escapeHtml(tr.nuagesNote)}</p>`;
}

function creerCouche(map, couches) {
    if (!map.getPane(PANNEAU)) {
        const panneau = map.createPane(PANNEAU, map.getPane('rotatePane'));
        panneau.style.zIndex = 290;
        panneau.style.pointerEvents = 'none';
    }
    const { sud, nord, ouest, est } = ZONE_NUAGES;
    const emprise = L.latLngBounds([sud, ouest], [nord, est]);
    const peindre = (toile, coords) => toile.getContext('2d')
        .putImageData(new ImageData(peindreTuile(couches(), coords, TAILLE_TUILE), TAILLE_TUILE), 0, 0);
    const Grille = L.GridLayer.extend({
        createTile(coords) {
            const toile = document.createElement('canvas');
            toile.width = toile.height = TAILLE_TUILE;
            peindre(toile, coords);
            return toile;
        },
    });
    const grille = new Grille({ pane: PANNEAU, bounds: emprise, tileSize: TAILLE_TUILE, attribution: 'Météo-France, AROME' });
    const contour = L.rectangle(emprise, { pane: PANNEAU, fill: false, color: '#475569', weight: 1, dashArray: '6 6', interactive: false });
    return {
        groupe: L.layerGroup([grille, contour]),
        repeindre() { for (const t of Object.values(grille._tiles || {})) peindre(t.el, t.coords); },
    };
}

export function monterNuagesArome(map, bar, reglages = bar, magasin = creerMagasinNuages()) {
    if (!map || !bar || bar.querySelector('.nuages-btn')) return;
    const groupe = document.createElement('div');
    groupe.className = 'precip-control-group';
    poserTraduit(groupe, (isFr) => htmlBouton(textes(isFr)));
    const options = document.createElement('div');
    options.className = 'map-options-groupe nuages-options';
    options.setAttribute('role', 'group');
    options.setAttribute('aria-label', I18N[state.lang].nuagesBouton);
    options.hidden = true;
    options.innerHTML = htmlOptions(I18N[state.lang]);
    suivreLangue(options, (isFr) => `<div aria-label="${escapeHtml(textes(isFr).nuagesBouton)}">${htmlOptions(textes(isFr))}</div>`);
    bar.append(groupe);
    reglages.append(options);
    window.lucide?.createIcons({ root: groupe });

    const bouton = groupe.querySelector('.nuages-btn');
    const curseur = options.querySelector('.precip-slider');
    const legende = options.querySelector('.nuages-legende');
    let actif = false, heures = heuresProposees(Date.now()), heureMs = heures[0];
    let radar = null, minuterie = null, couches = [];

    const choisis = () => ETAGES_NUAGES.filter(e => options.querySelector(`[data-etage="${e.id}"]`).checked);
    const instant = () => radar?.ms ?? heureMs;
    const couche = creerCouche(map, () => couches);

    function afficher() {
        const ms = instant(), requises = heuresEncadrantes(ms);
        const etats = choisis().map(etage => ({ etage, etats: requises.map(h => magasin.etat(etage, h)) }));
        couches = etats.filter(e => e.etats.every(x => x === 'pret')).map(({ etage }) => ({
            champ: champAlInstant(requises.map(h => magasin.lire(etage, h)), ms), teinte: etage.teinte, opacite: etage.opacite,
        }));
        const absents = etats.filter(e => e.etats.includes('echec')).map(e => e.etage);
        const enCours = etats.filter(e => e.etats.some(x => x !== 'pret') && !absents.includes(e.etage)).map(e => e.etage);
        couche.repeindre();
        legende.textContent = legendeHeure({ heureMs: ms, champs: couches.map(c => c.champ), enCours, absents: absents.reverse(), radar: !!radar }, I18N[state.lang]);
    }
    function charger() {
        const ailleurs = radar ? heuresCouvrantes(radar.debut, radar.fin) : [];
        for (const h of new Set([...heuresEncadrantes(instant()), ...ailleurs])) {
            for (const etage of choisis()) {
                if (magasin.etat(etage, h) !== 'a-demander') continue;
                magasin.charger(etage, h)
                    .catch(e => console.warn('nuages indisponibles :', etage.id, heureRelais(h), e.message))
                    .finally(() => { if (actif) afficher(); });
            }
        }
        afficher();
    }
    function caler() {
        heures = heuresProposees(Date.now());
        heureMs = heureLaPlusProche(instant(), heures);
        curseur.value = String(heures.indexOf(heureMs));
        curseur.hidden = !!radar;
    }

    bouton.addEventListener('click', () => {
        actif = !actif;
        bouton.setAttribute('aria-pressed', String(actif));
        bouton.classList.toggle('active', actif);
        options.hidden = !actif;
        if (!actif) { couche.groupe.remove(); return; }
        caler();
        couche.groupe.addTo(map);
        charger();
    });
    surLangue(() => { if (actif) afficher(); });
    options.addEventListener('change', (e) => { if (e.target.dataset.etage) charger(); });
    curseur.addEventListener('input', () => {
        heureMs = heures[Number(curseur.value)];
        afficher();
        clearTimeout(minuterie);
        minuterie = setTimeout(charger, ATTENTE_CURSEUR_MS);
    });
    document.addEventListener('radar-heure', (e) => {
        if (!e.detail) heureMs = heureLaPlusProche(instant(), heures);
        radar = e.detail;
        if (!actif) return;
        caler();
        charger();
    });
    setInterval(() => { if (actif && !document.hidden) { caler(); charger(); } }, RELECTURE_MS)?.unref?.();
}
