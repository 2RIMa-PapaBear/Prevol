// Sélecteur de la vue nav « METAR départ » / « TAF destination » : choix du terrain à afficher, sans DOM.
// Renvoie l'action à mener, ou null quand le clic ne change rien (bouton déjà actif, terrain invalide) :
// le bouton ne s'allume alors pas.
const OACI = /^[A-Z][A-Z0-9]{3}$/;
const code = (v) => {
    const c = String(v || '').trim().toUpperCase();
    return OACI.test(c) ? c : '';
};

// cote : 'dep' ou 'dest'.
// affiche : terrain affiché (champ principal) ; depart, destination : champs de la route ;
// departMemo : départ mémorisé pendant la vue destination ; vueDest : vue destination en cours.
export function basculeDepDest(cote, { affiche, depart, destination, departMemo, vueDest }) {
    const aff = code(affiche), dep = code(depart), dest = code(destination), memo = code(departMemo);
    if (cote === 'dest') {
        // Déjà sur la destination : un second clic ne doit pas prendre la destination pour le départ.
        if (vueDest || !dest) return null;
        const departRef = dep || aff;
        if (!departRef) return null;
        return { icao: dest, departMemo: departRef, vueDest: true, message: 'taf' };
    }
    const retour = vueDest ? (memo || dep) : dep;
    if (!retour || (!vueDest && retour === aff)) return null;
    return { icao: retour, departMemo: null, vueDest: false, message: 'metar' };
}
