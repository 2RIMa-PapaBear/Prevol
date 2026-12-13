import { state, I18N, escapeHtml } from './core.js';
import { routeBbox } from './airspace-profile.js';

function _t(cle) {
    return (I18N[state.lang] || I18N.fr)[cle];
}

let _fermerCourante = null;

export function ouvrirVueTerrain({ icao, lat, lon, elevFt = 0, declencheur = null }) {
    _fermerCourante?.();
    document.getElementById('vue-terrain-fenetre')?.remove();
    const titre = `${_t('espaces3dBouton')} · ${icao}`;
    const modal = document.createElement('div');
    modal.id = 'vue-terrain-fenetre';
    modal.className = 'modal-overlay visible';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'vue-terrain-titre');
    modal.innerHTML = `
        <div class="modal-content vue-terrain-contenu">
            <div class="modal-header">
                <h2 id="vue-terrain-titre">${escapeHtml(titre)}</h2>
                <button type="button" class="btn-close-modal" data-fermer aria-label="${escapeHtml(_t('fermerFenetre3d'))}"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body vue-terrain-corps"></div>
        </div>`;
    document.body.appendChild(modal);
    if (window.lucide) window.lucide.createIcons({ root: modal });

    const corps = modal.querySelector('.vue-terrain-corps');
    const message = document.createElement('div');
    message.className = 'elev-3d-message';
    message.textContent = _t('vue3dChargement');
    corps.appendChild(message);

    let vue = null;
    let ferme = false;
    const fermer = () => {
        if (ferme) return;
        ferme = true;
        if (_fermerCourante === fermer) _fermerCourante = null;
        document.removeEventListener('keydown', touche);
        if (vue) { vue.detruire(); vue = null; }
        modal.remove();
        if (declencheur?.isConnected) declencheur.focus();
    };
    const touche = (e) => { if (e.key === 'Escape') fermer(); };
    modal.querySelector('[data-fermer]').addEventListener('click', fermer);
    modal.addEventListener('click', (e) => { if (e.target === modal) fermer(); });
    document.addEventListener('keydown', touche);
    _fermerCourante = fermer;
    modal.querySelector('[data-fermer]').focus();

    (async () => {
        try {
            const [ui, scn, aps, ter, pistes] = await Promise.all([
                import('./vue-3d-ui.js'), import('./scene-terrain-3d.js'), import('./airspaces.js'),
                import('./terrain-tiles.js'), import('./runways-geo.js'),
            ]);
            if (ferme) return;
            const bbox = routeBbox([{ lat, lon }], 0.8);
            const [espaces, metres, seuils] = await Promise.all([
                aps.fetchAirspacesForBbox(bbox[0], bbox[1], bbox[2], bbox[3]).catch(() => []),
                ter.sampleElevationsTerrarium(scn.pointsGrilleTerrain(lat, lon)).catch(() => null),
                pistes.getRunwayThresholds(icao).catch(() => []),
            ]);
            if (ferme) return;
            const altitudes = Array.isArray(metres) ? metres.map(m => Number.isFinite(m) ? m * 3.28084 : null) : null;
            const scene = scn.construireTerrain({ lat, lon, elevFt, espaces: espaces || [], altitudes, seuils: seuils || [] });
            message.remove();
            vue = ui.monterVue3d(corps, scene, { type: 'terrain' });
        } catch (e) {
            if (!ferme) message.textContent = _t('vue3dEchec');
        }
    })();

    return fermer;
}
