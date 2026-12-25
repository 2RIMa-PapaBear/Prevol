import { comptageRefuse, refuserComptage } from './compteur-ui.js';

const TEXTES = {
    fr: { refuser: 'Ne pas compter cet appareil', accepter: 'Compter à nouveau cet appareil', refuse: 'Cet appareil n’est pas compté.', compte: 'Cet appareil est compté.' },
    en: { refuser: 'Leave this device out', accepter: 'Count this device again', refuse: 'This device is not counted.', compte: 'This device is counted.' },
};

export function textesChoix(langue, refus) {
    const t = TEXTES[langue] ?? TEXTES.fr;
    return { bouton: refus ? t.accepter : t.refuser, etat: refus ? t.refuse : t.compte };
}

export function initChoixCompteur(page = document) {
    const bouton = page.getElementById('compteur-choix');
    const etat = page.getElementById('compteur-etat');
    if (!bouton || !etat) return;
    const afficher = () => {
        const t = textesChoix(page.documentElement.lang, comptageRefuse());
        bouton.textContent = t.bouton;
        etat.textContent = t.etat;
    };
    bouton.addEventListener('click', () => { refuserComptage(!comptageRefuse()); afficher(); });
    afficher();
}

if (typeof document !== 'undefined') initChoixCompteur();
