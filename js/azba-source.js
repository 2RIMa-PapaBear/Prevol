// Activité RTBA nationale (NOTAM AZBA) et zones R ou D activées par NOTAM, indépendantes de la route prévue.
// Le relais (route /azba du Worker) renvoie ces NOTAM pour toute la métropole, relevés sur SOFIA,
// mis en cache 30 min. Les zones s'allument d'après ces NOTAM, que la route passe par elles ou non.
// Pas de DOM : l'événement « azba-updated » n'est émis que si un document existe.
import { config } from './config.js';

export const AZBA_RAFRAICHIR_MS = 30 * 60 * 1000;
// Au-delà, les NOTAM relevés ne sont plus utilisés : un NOTAM publié depuis serait manqué.
// Leurs créneaux sont datés, donc des données de quelques heures restent justes pour ce qu'elles contiennent.
export const AZBA_AGE_MAX_MS = 12 * 3600 * 1000;
const CLE_STOCKAGE = 'prevol-azba-v1';
// Le relais répond tout de suite depuis son cache ; seul le tout premier relevé (cache vide) attend SOFIA, ~30 s.
const DELAI_MS = 45000;

let _notams = [];
let _releveA = 0;
let _enCours = null;
let _minuterie = null;

function _publier() {
    try { if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('azba-updated')); } catch { }
}
function _adopter(notams, releveA) {
    _notams = (Array.isArray(notams) ? notams : []).map(n => ({ ...n, _source: 'azba' }));
    _releveA = releveA;
}
function _restaurer() {
    try {
        const brut = JSON.parse(localStorage.getItem(CLE_STOCKAGE) || 'null');
        const t = Date.parse(brut?.fetchedAt || '');
        if (Number.isFinite(t) && Date.now() - t < AZBA_AGE_MAX_MS && Array.isArray(brut.notams)) _adopter(brut.notams, t);
    } catch { }
}

// NOTAM AZBA à jour (vide si le dernier relevé a plus de 12 h ou n'a jamais réussi).
export function getAzbaNotams(now = Date.now()) {
    return _releveA && now - _releveA < AZBA_AGE_MAX_MS ? _notams : [];
}
export function getAzbaReleveA() { return _releveA; }
// État du relevé, pour que la carte dise quand l'activité RTBA est inconnue (audit du 06/12/2026, P2-12) :
// « ok » relevé de moins de 12 h ; « ancien » relevé plus vieux ; « absent » aucun relevé réussi après
// au moins une tentative ; « attente » premier relevé en cours.
let _tentative = false;
export function etatAzba(now = Date.now()) {
    if (_releveA && now - _releveA < AZBA_AGE_MAX_MS) return 'ok';
    if (_releveA) return 'ancien';
    return _tentative ? 'absent' : 'attente';
}

export function azbaUrl() {
    return config.AZBA_RELAY_URL || `${String(config.PROXY_URL || '').replace(/\/$/, '')}/azba`;
}

export async function chargerAzba({ fetchImpl = (typeof fetch === 'function' ? fetch : null) } = {}) {
    if (!fetchImpl) return false;
    if (_enCours) return _enCours;
    _enCours = (async () => {
        try {
            const res = await fetchImpl(azbaUrl(), { signal: AbortSignal.timeout(DELAI_MS) });
            const data = await res.json();
            if (!res.ok || data?.error || !Array.isArray(data?.notams)) { _tentative = true; _publier(); return false; }
            const t = Date.parse(data.fetchedAt || '') || Date.now();
            _adopter(data.notams, t);
            try { localStorage.setItem(CLE_STOCKAGE, JSON.stringify({ fetchedAt: new Date(t).toISOString(), notams: data.notams })); } catch { }
            _publier();
            return true;
        } catch { _tentative = true; _publier(); return false; } finally { _enCours = null; _tentative = true; }
    })();
    return _enCours;
}

// Premier relevé puis un toutes les 30 min, et au retour du réseau. Sans effet au deuxième appel.
export function demarrerAzba() {
    if (_minuterie) return;
    _restaurer();
    if (_notams.length) _publier();
    chargerAzba();
    _minuterie = setInterval(() => chargerAzba(), AZBA_RAFRAICHIR_MS);
    _minuterie?.unref?.();
    try { if (typeof window !== 'undefined') window.addEventListener('online', () => chargerAzba()); } catch { }
}
