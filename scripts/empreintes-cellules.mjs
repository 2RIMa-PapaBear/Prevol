// Manifeste des empreintes des cellules envoyées sur Free (data/airspaces/cells/empreintes.json).
// Comparer les tailles ne suffit pas : une fréquence (118.525 → 118.530), un plafond (1500 → 1700 ft)
// ou un contour corrigés gardent souvent la même longueur, et la cellule restait périmée en ligne.
import crypto from 'node:crypto';

export const NOM_MANIFESTE = 'empreintes.json';
const EST_CELLULE = /^-?\d+_-?\d+\.json$/;

// Cellule : empreinte de ses zones seulement, sans la date du run (ts), sinon tout repartirait chaque
// semaine. Autre fichier (index des renvois, copie .gz) : empreinte des octets.
export function empreinte(nom, octets) {
    let source = octets;
    if (EST_CELLULE.test(nom)) {
        try { source = JSON.stringify(JSON.parse(octets.toString('utf8')).items ?? null); } catch { }
    }
    return crypto.createHash('sha256').update(source).digest('base64url').slice(0, 16);
}

export function lireManifeste(texte) {
    try {
        const m = JSON.parse(texte);
        return m && m.v === 1 && m.e && typeof m.e === 'object' ? m.e : null;
    } catch { return null; }
}

// Sans manifeste en ligne (premier envoi, fichier perdu), tout part : la taille ne prouve rien.
export function aEnvoyer(locales, distants, manifeste) {
    return [...locales.keys()].filter(nom => !distants.has(nom) || !manifeste || manifeste[nom] !== locales.get(nom));
}

// Seuls les fichiers bien en ligne y figurent : un envoi raté garde son ancienne empreinte (ou aucune)
// et repart au run suivant.
export function nouveauManifeste(locales, manifeste, envoyes) {
    const e = {};
    for (const [nom, h] of [...locales].sort(([a], [b]) => a.localeCompare(b))) {
        if (envoyes.has(nom)) e[nom] = h;
        else if (manifeste?.[nom] != null) e[nom] = manifeste[nom];
    }
    return { v: 1, e };
}

// Envoi FTP résistant aux coupures de Free (ECONNRESET au fil des milliers de cellules) : après un échec,
// reconnexion dans le bon dossier puis nouvel essai. Sans elle, le client restait fermé et chaque cellule
// suivante échouait (« Client is closed ») après 9 s d'attente, jusqu'à la limite de 6 h du workflow.
// echecsSuite compte les fichiers ratés de suite : à l'appelant d'abandonner au-delà d'un seuil.
export const MAX_ECHECS_SUITE = 10;
export function creerEnvoi(client, reconnecter, { essais = 3, attenteMs = 3000, dormir = (ms) => new Promise(r => setTimeout(r, ms)) } = {}) {
    const etat = { echecsSuite: 0, derniere: null };
    async function envoyer(source, cible, dossier) {
        for (let essai = 1; essai <= essais; essai++) {
            try {
                await client.uploadFrom(source, cible);
                etat.echecsSuite = 0;
                return true;
            } catch (e) {
                etat.derniere = e;
                if (essai < essais) {
                    await dormir(attenteMs * essai);
                    try { await reconnecter(dossier); } catch { }
                }
            }
        }
        etat.echecsSuite++;
        return false;
    }
    return { envoyer, etat };
}
