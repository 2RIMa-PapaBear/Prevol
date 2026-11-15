// Lecture de la base des aéronefs OpenSky Network (CSV aux champs entre apostrophes : 'F-GABC').
// Pur : testé sous Node, utilisé par scripts/fetch-immat.mjs.
import { normImmat } from '../../js/immat.js';

// Découpe le CSV en lignes de champs. Un champ est nu (Robin) ou entre apostrophes ('Robin, DR400'),
// l'apostrophe doublée '' valant une apostrophe. Les retours à la ligne entre apostrophes restent dans le champ.
export function* lignesCsv(texte) {
    let champ = '', ligne = [], guillemets = false, debutChamp = true;
    for (let i = 0; i < texte.length; i++) {
        const c = texte[i];
        if (guillemets) {
            if (c === "'") {
                if (texte[i + 1] === "'") { champ += "'"; i++; }
                else guillemets = false;
            } else champ += c;
            continue;
        }
        if (c === "'" && debutChamp) { guillemets = true; debutChamp = false; continue; }
        if (c === ',') { ligne.push(champ); champ = ''; debutChamp = true; continue; }
        if (c === '\n' || c === '\r') {
            if (c === '\r' && texte[i + 1] === '\n') i++;
            ligne.push(champ); champ = ''; debutChamp = true;
            if (ligne.length > 1 || ligne[0] !== '') yield ligne;
            ligne = [];
            continue;
        }
        champ += c; debutChamp = false;
    }
    if (champ !== '' || ligne.length) { ligne.push(champ); yield ligne; }
}

const propre = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// Fiches { immat (forme publiée), type (code OACI), constructeur, modele } indexées par immatriculation
// normalisée. Une immatriculation présente plusieurs fois (transpondeur changé, ancienne inscription)
// garde la fiche la plus récente parmi celles qui donnent un type.
export function fichesOpenSky(texte) {
    const it = lignesCsv(texte);
    const entete = it.next().value?.map(propre);
    if (!entete) throw new Error('CSV OpenSky vide');
    const col = (nom) => {
        const i = entete.indexOf(nom);
        if (i < 0) throw new Error(`colonne « ${nom} » absente du CSV OpenSky`);
        return i;
    };
    const iReg = col('registration'), iType = col('typecode'), iModele = col('model'),
        iCons = col('manufacturerName'), iConsIcao = col('manufacturerIcao'), iDate = col('timestamp');
    const fiches = new Map();
    for (const l of it) {
        const immat = propre(l[iReg]).toUpperCase();
        const cle = normImmat(immat);
        if (cle.length < 3) continue;
        const type = propre(l[iType]).toUpperCase();
        const modele = propre(l[iModele]);
        if (!type && !modele) continue;
        if (/^unknow/i.test(modele) && !type) continue;
        const fiche = {
            immat, type, modele: /^unknow/i.test(modele) ? '' : modele,
            constructeur: propre(l[iCons]) || propre(l[iConsIcao]),
            date: propre(l[iDate]),
        };
        const deja = fiches.get(cle);
        if (deja) {
            const mieux = (!!fiche.type - !!deja.type) || fiche.date.localeCompare(deja.date);
            if (mieux <= 0) continue;
        }
        fiches.set(cle, fiche);
    }
    return fiches;
}
