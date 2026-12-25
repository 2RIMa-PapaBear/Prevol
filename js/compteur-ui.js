import { appareilCompte, envoiTermine, jourUtc, lireEtat, noterUtilisation, retirerEnvoyes } from './compteur-core.js';

const LS_ETAT = 'compteur-etat';
const LS_REFUS = 'compteur-refus';
const URL_COMPTEUR = 'compteur';
const GESTES = ['pointerdown', 'keydown', 'wheel'];

const lire = () => { try { return lireEtat(localStorage.getItem(LS_ETAT)); } catch { return null; } };
const ecrire = (etat) => { try { localStorage.setItem(LS_ETAT, JSON.stringify(etat)); return true; } catch { return false; } };

export const comptageRefuse = () => { try { return localStorage.getItem(LS_REFUS) === '1'; } catch { return true; } };

export function refuserComptage(refus, maintenant = Date.now()) {
    try {
        if (refus) {
            localStorage.setItem(LS_REFUS, '1');
            localStorage.removeItem(LS_ETAT);
        } else {
            localStorage.removeItem(LS_REFUS);
            ecrire({ jour: jourUtc(maintenant), arrivee: null, attente: [] });
        }
    } catch { }
}

const estInstallee = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

let _envoiEnCours = null;
export function envoyerAttente() {
    _envoiEnCours ??= envoyer().catch(() => {}).finally(() => { _envoiEnCours = null; });
    return _envoiEnCours;
}

async function envoyer() {
    const envois = lire()?.attente ?? [];
    if (!envois.length || comptageRefuse()) return;
    const res = await fetch(URL_COMPTEUR, {
        method: 'POST', cache: 'no-store', credentials: 'omit', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ envois }),
        signal: AbortSignal.timeout(15000),
    });
    const etat = lire();
    if (envoiTermine(res.status) && etat && !comptageRefuse()) ecrire(retirerEnvoyes(etat, envois));
}

export function initCompteur({ lieu = location, maintenant = Date.now } = {}) {
    const bouton = document.getElementById('btn-compteur');
    bouton?.setAttribute('aria-checked', String(!comptageRefuse()));
    bouton?.addEventListener('click', () => {
        const refus = !comptageRefuse();
        refuserComptage(refus, maintenant());
        bouton.setAttribute('aria-checked', String(!refus));
    });
    const compte = () => appareilCompte({ lieu, refus: comptageRefuse(), automate: navigator.webdriver });
    let jourVu = null;
    const surGeste = (e) => {
        const jour = jourUtc(maintenant());
        if (!e.isTrusted || jour === jourVu || e.target?.closest?.('#btn-compteur') || !compte()) return;
        const etat = lire();
        if (!etat || !ecrire(noterUtilisation(etat, jour, estInstallee()))) return;
        jourVu = jour;
        envoyerAttente();
    };
    for (const geste of GESTES) document.addEventListener(geste, surGeste, { passive: true, capture: true });
    window.addEventListener('online', () => { if (compte()) envoyerAttente(); });
}
