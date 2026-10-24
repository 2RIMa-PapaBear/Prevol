let _sentinel = null;
let _isAcquiring = false;

async function _acquire() {
    try {
        if (_isAcquiring) return;
        if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
        if (_sentinel && _sentinel.released === false) return;
        _isAcquiring = true;
        _sentinel = await navigator.wakeLock.request('screen');
        _sentinel?.addEventListener?.('release', () => { _sentinel = null; });
    } catch {  }
    finally { _isAcquiring = false; }
}
export function initWakeLock() {
    if (typeof document === 'undefined') return;
    _acquire();
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') _acquire();
    });
    window.addEventListener('pointerdown', () => {
        if (document.visibilityState === 'visible') _acquire();
    }, { passive: true });
}
