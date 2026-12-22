// Bouton « Hors ligne » de la carte régionale : télécharge les tuiles IGN du couloir de la route pour que le
// fond de carte reste affiché sans réseau. Les tuiles vont dans un cache à part (CACHE_TUILES_ROUTE), que le
// service worker consulte quand le réseau manque.
import { state } from './core.js';
import { poserTraduit } from './textes-langue.js';
import { choisirIntegre } from './confirm-modal.js';
import {
    CACHE_TUILES_ROUTE, MAX_TUILES_ROUTE, FONDS_IGN, MARGE_ROUTE_NM,
    tuilesCouloir, urlTuile, estimationMo,
} from './tuiles-couloir.js';

// Requêtes simultanées vers la Géoplateforme : assez pour aller vite, assez peu pour rester poli.
const PARALLELE = 4;

let _enCours = null;

function _indice(msg) {
    let hint = document.getElementById('carte-hl-hint');
    if (!hint) {
        hint = document.createElement('div');
        hint.id = 'carte-hl-hint';
        hint.className = 'wp-insert-hint';
        document.getElementById('regional-map-body')?.appendChild(hint);
    }
    hint.textContent = msg;
    hint.hidden = false;
    clearTimeout(hint._t);
    hint._t = setTimeout(() => { hint.hidden = true; }, 4000);
}

// Retire les tuiles les plus anciennes au-delà du plafond, sans toucher à celles de la route qu'on vient de garder.
async function _elaguer(cache, garder) {
    const cles = await cache.keys();
    let trop = cles.length - MAX_TUILES_ROUTE;
    for (const k of cles) {
        if (trop <= 0) break;
        if (garder.has(k.url)) continue;
        await cache.delete(k);
        trop--;
    }
}

async function _telecharger(urls, cache, signal, onProgres) {
    let fait = 0, echecs = 0, i = 0;
    const suivant = async () => {
        while (i < urls.length && !signal.aborted) {
            const url = urls[i++];
            try {
                const deja = await cache.match(url);
                // Tuile déjà gardée : remise en cache pour passer en fin d'ordre d'insertion, l'élagage retire ainsi
                // d'abord les tuiles des routes les plus anciennes (audit du 06/12/2026).
                if (deja) await cache.put(url, deja);
                else {
                    // Une seconde tentative : la Géoplateforme laisse parfois échouer une requête isolée.
                    let rep = await fetch(url, { mode: 'cors', signal }).catch(() => null);
                    if (!rep?.ok && !signal.aborted) rep = await fetch(url, { mode: 'cors', signal });
                    if (rep?.ok) await cache.put(url, rep);
                    else echecs++;
                }
            } catch {
                if (!signal.aborted) echecs++;
            }
            fait++;
            onProgres(fait);
        }
    };
    await Promise.all(Array.from({ length: PARALLELE }, suivant));
    return { fait, echecs };
}

export function mountCarteHorsLigneButton(bar, { getBaseKey, setBaseKey } = {}) {
    const isFr = () => state.lang === 'fr';
    const repos = (fr) => (fr ? 'Hors ligne' : 'Offline');
    const titre = (fr) => (_enCours
        ? (fr ? 'Arrêter le téléchargement' : 'Stop the download')
        : (fr ? 'Garder le fond de carte IGN le long de la route pour un usage sans réseau' : 'Keep the IGN base map along the route for use without network'));
    const group = document.createElement('div');
    group.className = 'precip-control-group';
    poserTraduit(group, (fr) => `
        <button class="precip-toggle carte-hl-btn" title="${titre(fr)}">
            <i data-lucide="wifi-off" style="width:14px;height:14px;"></i>
            <span>${repos(fr)}</span>
        </button>`);
    bar.appendChild(group);
    if (window.lucide) window.lucide.createIcons({ root: group });
    const btn = group.querySelector('.carte-hl-btn');
    const libelle = btn.querySelector('span');

    btn.addEventListener('click', async () => {
        if (_enCours) { _enCours.abort(); return; }
        const pts = Array.isArray(window.__routePts) ? window.__routePts : null;
        if (!pts || pts.length < 2) {
            _indice(isFr() ? 'Aucun plan de vol actif — saisissez une destination' : 'No active flight plan — enter a destination');
            return;
        }
        if (typeof caches === 'undefined') {
            _indice(isFr() ? 'Ce navigateur ne permet pas de garder la carte hors ligne' : 'This browser cannot keep the map offline');
            return;
        }
        if (navigator.onLine === false) {
            _indice(isFr() ? 'Pas de réseau : téléchargement impossible' : 'No network: download not possible');
            return;
        }
        const tuiles = tuilesCouloir(pts);
        const actuel = getBaseKey?.();
        const ordre = FONDS_IGN[actuel] ? [actuel, ...Object.keys(FONDS_IGN).filter((k) => k !== actuel)] : Object.keys(FONDS_IGN);
        const nom = (k) => (k === 'ign-plan' ? 'IGN Plan' : (isFr() ? 'IGN Ortho' : 'IGN Aerial'));
        const fond = await choisirIntegre({
            titre: isFr() ? 'Carte hors ligne' : 'Offline map',
            icone: 'download',
            message: isFr()
                ? `Garder le fond de carte sur ${MARGE_ROUTE_NM} NM de part et d'autre de la route : ${tuiles.length} tuiles. `
                    + 'Seuls les fonds IGN peuvent être gardés hors ligne. Téléchargez de préférence en wifi.'
                : `Keep the base map ${MARGE_ROUTE_NM} NM either side of the route: ${tuiles.length} tiles. `
                    + 'Only IGN base maps can be kept offline. Wi-Fi recommended.',
            choix: ordre.map((k) => ({ label: `${nom(k)} · ${estimationMo(tuiles.length, k)} ${isFr() ? 'Mo' : 'MB'}`, value: k })),
        });
        if (!fond) return;

        const urls = tuiles.map((t) => urlTuile(FONDS_IGN[fond].url, t));
        const ctrl = new AbortController();
        _enCours = ctrl;
        btn.classList.add('active');
        btn.setAttribute('aria-busy', 'true');
        btn.title = titre(isFr());
        try {
            navigator.storage?.persist?.().catch(() => {});
            const cache = await caches.open(CACHE_TUILES_ROUTE);
            const { fait, echecs } = await _telecharger(urls, cache, ctrl.signal, (n) => {
                libelle.textContent = `${Math.floor(n * 100 / urls.length)} %`;
            });
            await _elaguer(cache, new Set(urls)).catch(() => {});
            if (ctrl.signal.aborted) {
                _indice(isFr() ? `Téléchargement arrêté (${fait}/${urls.length} tuiles)` : `Download stopped (${fait}/${urls.length} tiles)`);
            } else if (echecs) {
                _indice(isFr() ? `${urls.length - echecs} tuiles gardées, ${echecs} en échec : relancez pour compléter` : `${urls.length - echecs} tiles kept, ${echecs} failed: run again to complete`);
            } else {
                _indice(isFr() ? `Carte ${nom(fond)} gardée hors ligne le long de la route` : `${nom(fond)} map kept offline along the route`);
                if (fond !== actuel) setBaseKey?.(fond);
            }
        } catch {
            _indice(isFr() ? 'Téléchargement impossible (espace de stockage ?)' : 'Download failed (storage space?)');
        } finally {
            _enCours = null;
            libelle.textContent = repos(isFr());
            btn.classList.remove('active');
            btn.removeAttribute('aria-busy');
            btn.title = titre(isFr());
        }
    });
}
