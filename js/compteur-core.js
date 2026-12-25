export const ATTENTE_MAX = 31;
export const FIDELITE_MOIS = 12;
export const HOTE_COMPTE = 'prevol-vfr.fr';
const JOUR_MS = 86400000;
const FORMAT_JOUR = /^\d{4}-\d{2}-\d{2}$/;

export const jourUtc = (ms) => new Date(ms).toISOString().slice(0, 10);

export function jourValide(jour) {
    if (typeof jour !== 'string' || !FORMAT_JOUR.test(jour)) return false;
    const ms = Date.parse(`${jour}T00:00:00Z`);
    return Number.isFinite(ms) && jourUtc(ms) === jour;
}

export function lundiDe(jour) {
    const ms = Date.parse(`${jour}T00:00:00Z`);
    return jourUtc(ms - ((new Date(ms).getUTCDay() + 6) % 7) * JOUR_MS);
}

export const premierDuMois = (jour) => `${jour.slice(0, 8)}01`;

export function moisEcoules(arrivee, jour) {
    const [a1, m1] = arrivee.split('-').map(Number), [a2, m2] = jour.split('-').map(Number);
    return (a2 - a1) * 12 + m2 - m1;
}

function arriveeSuivie(arrivee, jour) {
    if (!jourValide(arrivee) || arrivee !== premierDuMois(arrivee)) return false;
    const ecart = moisEcoules(arrivee, jour);
    return ecart >= 0 && ecart <= FIDELITE_MOIS;
}

export const envoiValide = (e) => !!e && typeof e === 'object' && jourValide(e.jour)
    && ['semaine', 'mois', 'installee'].every(k => typeof e[k] === 'boolean')
    && (e.arrivee === null || (e.mois && arriveeSuivie(e.arrivee, e.jour)));

export function lireEtat(brut) {
    let lu = null;
    try { lu = JSON.parse(brut); } catch { }
    return {
        jour: jourValide(lu?.jour) ? lu.jour : null,
        arrivee: jourValide(lu?.jour) && arriveeSuivie(lu.arrivee, lu.jour) ? lu.arrivee : null,
        attente: Array.isArray(lu?.attente) ? lu.attente.filter(envoiValide).slice(-ATTENTE_MAX) : [],
    };
}

export function noterUtilisation(etat, jour, installee) {
    if (etat.jour === jour) return etat;
    const connue = etat.jour ? etat.arrivee : premierDuMois(jour);
    const arrivee = arriveeSuivie(connue, jour) ? connue : null;
    const mois = !etat.jour || premierDuMois(etat.jour) !== premierDuMois(jour);
    const envoi = {
        jour,
        semaine: !etat.jour || lundiDe(etat.jour) !== lundiDe(jour),
        mois,
        installee: !!installee,
        arrivee: mois ? arrivee : null,
    };
    return { jour, arrivee, attente: [...etat.attente, envoi].slice(-ATTENTE_MAX) };
}

export const envoiTermine = (statut) => (statut >= 200 && statut < 300) || statut === 400 || statut === 413;

export function retirerEnvoyes(etat, envoyes) {
    const jours = new Set(envoyes.map(e => e.jour));
    return { ...etat, attente: etat.attente.filter(e => !jours.has(e.jour)) };
}

export const appareilCompte = ({ lieu, refus, automate }) => !refus && !automate
    && lieu?.protocol === 'https:' && lieu.hostname === HOTE_COMPTE;
