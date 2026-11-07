import { state } from './core.js';

export function installerGestesCarte(map, estPleinEcran = () => false) {
    if (!map || map._gestes) return;
    map._gestes = true;
    const cont = map.getContainer();
    let actif = false;
    map.scrollWheelZoom.disable();
    const activer = () => { if (!actif) { actif = true; map.scrollWheelZoom.enable(); } };
    const desactiver = () => { if (actif && !estPleinEcran()) { actif = false; map.scrollWheelZoom.disable(); } };
    map.on('click', activer);
    cont.addEventListener('focus', activer);
    cont.addEventListener('mouseleave', desactiver);
    cont.addEventListener('wheel', (e) => {
        if (actif || !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        map.setZoomAround(map.mouseEventToContainerPoint(e), map.getZoom() + (e.deltaY < 0 ? 1 : -1));
    }, { passive: false });

    const tactile = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : null;
    const majTactile = () => {
        if (tactile?.matches && !estPleinEcran()) map.dragging.disable();
        else map.dragging.enable();
    };
    majTactile();
    tactile?.addEventListener?.('change', majTactile);
    window.addEventListener('map-fullscreen-changed', () => {
        majTactile();
        if (estPleinEcran()) activer(); else desactiver();
    });

    let bulle = null, minuterie = null;
    cont.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1 || map.dragging.enabled()) return;
        if (!bulle) {
            bulle = document.createElement('div');
            bulle.className = 'map-gesture-hint';
            bulle.setAttribute('aria-hidden', 'true');
            cont.appendChild(bulle);
        }
        bulle.textContent = state.lang === 'fr' ? 'Deux doigts pour déplacer la carte' : 'Use two fingers to move the map';
        bulle.classList.add('visible');
        clearTimeout(minuterie);
        minuterie = setTimeout(() => bulle.classList.remove('visible'), 1400);
    }, { passive: true });
}
