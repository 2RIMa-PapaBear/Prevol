import { state, I18N } from './core.js';

// Échec d'un import() à la demande (module jamais téléchargé et réseau coupé) : message visible au lieu d'un clic sans effet.
export function signalerModuleIndisponible(err) {
    console.warn('Module indisponible :', err);
    if (typeof document === 'undefined') return;
    const fr = state.lang === 'fr';
    const horsLigne = typeof navigator !== 'undefined' && navigator.onLine === false;
    const msg = horsLigne
        ? (fr ? 'Fonction indisponible hors ligne : elle n’a pas encore été téléchargée. Reconnectez-vous une fois pour la mettre en cache.'
              : 'Feature unavailable offline: it has not been downloaded yet. Go online once to cache it.')
        : (fr ? 'Chargement de la fonction impossible. Réessayez.' : 'Could not load this feature. Please retry.');
    const el = document.createElement('div');
    el.className = 'module-indispo';
    el.setAttribute('role', 'alert');
    el.textContent = msg;
    el.style.cssText = 'position:fixed;left:50%;bottom:calc(24px + var(--tabs-h, 0px));transform:translateX(-50%);z-index:10000;max-width:min(92vw,420px);'
        + 'padding:10px 14px;border-radius:8px;background:#7F1D1D;color:#fff;font-size:var(--fs-corps);box-shadow:0 4px 16px rgba(0,0,0,.3);';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 6000);
}

// Une nouvelle version de Prévol est en ligne alors que cette page tourne encore sur l'ancienne (service worker
// remplacé, ou module chargé à la demande qui ne correspond plus aux modules déjà chargés). Bandeau persistant ;
// le rechargement reste au choix du pilote (briefing en cours, suivi GPS en vol).
export function afficherNouvelleVersion() {
    if (typeof document === 'undefined' || document.getElementById('bandeau-maj')) return;
    const tr = I18N[state.lang] || I18N.fr;
    const el = document.createElement('div');
    el.id = 'bandeau-maj';
    el.className = 'bandeau-maj';
    el.setAttribute('role', 'alert');
    el.innerHTML = '<span></span><button type="button" class="btn-primary"></button>';
    el.querySelector('span').textContent = tr.majDisponible;
    const btn = el.querySelector('button');
    btn.textContent = tr.majRecharger;
    btn.addEventListener('click', () => location.reload());
    document.body.appendChild(el);
}
// Copie hors ligne de la coquille incomplète (installation interrompue, cache élagué par le navigateur) : le
// pilote doit le savoir avant de partir. Le bandeau disparaît dès que la copie est de nouveau complète.
export function signalerHorsLigneIncomplet(incomplet) {
    if (typeof document === 'undefined') return;
    const existant = document.getElementById('bandeau-hors-ligne');
    if (!incomplet) { existant?.remove(); return; }
    if (existant || signalerHorsLigneIncomplet.ferme) return;
    const tr = I18N[state.lang] || I18N.fr;
    const el = document.createElement('div');
    el.id = 'bandeau-hors-ligne';
    el.className = 'bandeau-maj bandeau-hors-ligne';
    el.setAttribute('role', 'alert');
    el.innerHTML = '<span></span><button type="button" class="btn-primary"></button>';
    el.querySelector('span').textContent = tr.horsLigneIncomplet;
    const btn = el.querySelector('button');
    btn.textContent = tr.horsLigneCompris;
    btn.addEventListener('click', () => { signalerHorsLigneIncomplet.ferme = true; el.remove(); });
    document.body.appendChild(el);
}
// Écriture IndexedDB refusée (événement de idb.js) : un seul bandeau par session, fermable.
export function signalerStockageEnEchec(quota) {
    if (typeof document === 'undefined' || signalerStockageEnEchec.vu) return;
    signalerStockageEnEchec.vu = true;
    const tr = I18N[state.lang] || I18N.fr;
    const el = document.createElement('div');
    el.id = 'bandeau-stockage';
    el.className = 'bandeau-maj bandeau-hors-ligne';
    el.setAttribute('role', 'alert');
    el.innerHTML = '<span></span><button type="button" class="btn-primary"></button>';
    el.querySelector('span').textContent = quota ? tr.stockagePlein : tr.stockageEchec;
    const btn = el.querySelector('button');
    btn.textContent = tr.horsLigneCompris;
    btn.addEventListener('click', () => el.remove());
    document.body.appendChild(el);
}
// Erreur levée par import() quand le module ne peut pas être chargé ou lié (réseau, export absent d'une autre version).
export function estEchecChargementModule(err) {
    if (!err) return false;
    if (err.name === 'SyntaxError') return true;
    return err.name === 'TypeError' && /dynamically imported module|module script|importing a module|import/i.test(String(err.message));
}
// import() d'un module de js/ : un échec de chargement n'est jamais silencieux. Hors ligne : fonction pas encore
// téléchargée ; en ligne : la page est d'une version plus ancienne que le module reçu, il faut recharger.
export function chargerModule(chemin) {
    return import(chemin).catch((err) => {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) signalerModuleIndisponible(err);
        else afficherNouvelleVersion();
        throw err;
    });
}
