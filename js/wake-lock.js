// Seul verrou d'écran de l'appli : le voyant GPS affiche son état (un second verrou propre au GPS
// annonçait « libéré » alors que celui-ci, redemandé au toucher, gardait l'écran allumé).
let _sentinel = null;
let _isAcquiring = false;

function _signaler() {
    if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('verrou-ecran'));
}
export async function demanderVerrou() {
    try {
        if (_isAcquiring) return;
        if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
        if (_sentinel && _sentinel.released === false) return;
        _isAcquiring = true;
        const s = await navigator.wakeLock.request('screen');
        _sentinel = s;
        s?.addEventListener?.('release', () => { if (_sentinel === s) { _sentinel = null; _signaler(); } });
    } catch {  }
    finally { _isAcquiring = false; }
    _signaler();
}
export function etatVerrou() {
    return {
        supporte: typeof navigator !== 'undefined' && 'wakeLock' in navigator,
        actif: !!_sentinel && _sentinel.released === false,
    };
}
// Voyant du suivi GPS : null suivi arrêté ; sinon classe CSS et clé du texte (infobulle, aria-label).
// La forme change avec la couleur (point plein / anneau) : l'information ne tient pas qu'à la couleur.
export function etatVoyant(mode, verrou) {
    if (mode === 'off') return null;
    if (verrou?.actif) return { cls: 'lock-ok', cle: 'voyantLock' };
    if (!verrou?.supporte) return { cls: 'lock-perdu', cle: 'voyantNoLock' };
    return { cls: 'lock-perdu', cle: 'voyantLibere' };
}
export function initWakeLock() {
    if (typeof document === 'undefined') return;
    demanderVerrou();
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') demanderVerrou();
    });
    window.addEventListener('pointerdown', () => {
        if (document.visibilityState === 'visible') demanderVerrou();
    }, { passive: true });
}
