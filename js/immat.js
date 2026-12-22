// Immatriculation → type d'aéronef, d'après la base OpenSky Network (data/immat/, produite par
// scripts/fetch-immat.mjs). Pas de DOM : testé sous Node. La base donne le type, jamais les chiffres
// d'un avion donné (pesée, manuel de vol) : la fiche se complète toujours à la main.
import { AIRCRAFT_DB } from './aircraft-database.js';

// Clé de recherche : majuscules, sans tiret ni espace (« f-gabc » → « FGABC »).
export function normImmat(s) {
    return String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// Fichier de tranche : les deux premiers caractères de la clé (FGABC → data/immat/FG.json), trois pour
// les registres américain et canadien, bien plus fournis (N172SP → data/immat/N17.json, C-GABC → CGA.json).
export function trancheImmat(cle) {
    const c = normImmat(cle);
    const n = /^[NC]/.test(c) ? 3 : 2;
    return c.length >= n ? c.slice(0, n) : null;
}

// Chemin du fichier d'une tranche. Les noms réservés par Windows (CON, NUL…) prennent un « _ » final :
// sans lui, le fichier ne peut ni s'écrire ni s'extraire du dépôt sous Windows.
export function fichierTranche(t) {
    return `data/immat/${/^(CON|PRN|AUX|NUL|COM\d|LPT\d)$/.test(t) ? t + '_' : t}.json`;
}

// Fiche d'une tranche déjà chargée : { immat, type, constructeur, modele } ou null.
// Une tranche est { source, fiches: { FGABC: [immat, type, constructeur, modele] } }.
export function ficheDansTranche(tranche, cle) {
    const r = tranche?.fiches?.[normImmat(cle)];
    if (!Array.isArray(r)) return null;
    const [immat, type, constructeur, modele] = r;
    return { immat, type: type || '', constructeur: constructeur || '', modele: modele || '' };
}

const _tranches = new Map();
// Recherche d'une immatriculation. lire(chemin) rend le JSON de la tranche (fetch dans l'appli,
// lecture de fichier dans les tests) ; une tranche absente ou illisible vaut « inconnue ».
export async function chercherImmat(immat, lire) {
    const cle = normImmat(immat);
    const t = trancheImmat(cle);
    if (!t || cle.length < 3) return null;
    if (!_tranches.has(t)) {
        _tranches.set(t, Promise.resolve().then(() => lire(fichierTranche(t))).catch(() => null));
    }
    const tranche = await _tranches.get(t);
    if (!tranche) _tranches.delete(t);
    return ficheDansTranche(tranche, cle);
}

// Libellé lisible d'une fiche OpenSky : « Robin DR.400/120 Dauphin (DR40) ».
export function libelleFiche(f) {
    if (!f) return '';
    let cons = f.constructeur || '';
    // « Reims/cessna » : garder la casse publiée mais éviter le doublon avec le modèle.
    if (cons && f.modele && normImmat(f.modele).startsWith(normImmat(cons))) cons = '';
    const nom = [cons, f.modele].filter(Boolean).join(' ').trim();
    return f.type ? (nom ? `${nom} (${f.type})` : f.type) : nom;
}

// Codes type OACI (Doc 8643) qui ne ressemblent pas au type de la fiche intégrée.
const FAMILLES = {
    C72R: ['C172RG'], C77R: ['C177'], P28A: ['PA28-140', 'PA28-150', 'PA28-160', 'PA28-180', 'PA28-161', 'PA28-181'],
    P28R: ['PA28R'], DR40: ['DR400-120', 'DR400-140', 'DR400-160', 'DR400-180', 'DR400-200', 'DR400-220', 'DR401', 'DR500'],
    CP10: ['CAP10'], CP20: ['CAP20'], DV20: ['DA20', 'DA20-C1'], S22T: ['SR22T'],
    TAMP: ['TB9'], TOBA: ['TB10'], TRIN: ['TB20', 'TB21'], RALL: ['MS880', 'MS883', 'MS893'],
    TBM7: ['TBM700'], TBM8: ['TBM850'], TBM9: ['TBM900'], BE33: ['F33A'], BE35: ['F33A'], BE36: ['A36'],
    BE19: ['BE23'], M20P: ['M20J'], M20T: ['M20K', 'M20TN'], CH7A: ['7AC', 'AERC'], CH7B: ['7GCBC'],
    BL8: ['8KCAB', '8GCBC'], AR11: ['11AC'], L8: ['L8A'], TAYB: ['BC12D'], M7: ['M7'],
    ECHO: ['P92'], P92: ['P92'], S201: ['P2002'], P210: ['P2010'], P06T: ['P2006T'], FOXB: ['A22'],
    WT9: ['WT9-LSA'], MCR1: ['MCR01'], MCR4: ['MCR4S'], SIRI: ['TL3000'], EV97: ['EV97'],
    PIVI: ['VirusSW'], SINU: ['Sinus'], E200: ['EA200'], S10S: ['S10VT'], YK18: ['Yak18T'], YK52: ['Yak52'],
    AUJ1: ['AUSTER'], D11: ['D112'], JD11: ['D112'], DR10: ['DR1050', 'DR1051'], SF26: ['SF260'],
    L90: ['L90'], KOLI: ['KOLIBER'], Z42: ['Z42'], Z43: ['Z43'], Z142: ['Z142'], Z242: ['Z242L'],
    G115: ['G115'], G120: ['G120A'], RF6: [], T67M: ['T67'], BDOG: ['BULLDOG'], PUP: ['B-121'],
    R200: [], ATL: ['R2120'], R212: ['R2120'],
};

// Fiches intégrées (AIRCRAFT_DB) proches d'une fiche OpenSky, la plus probable d'abord :
// d'abord celles dont le type se lit dans le modèle (« PA-28-181 Archer » → PA28-181), puis la famille OACI.
export function fichesProches(f, db = AIRCRAFT_DB, max = 4) {
    if (!f) return [];
    const type = normImmat(f.type);
    const modele = normImmat(f.modele);
    const famille = new Set((FAMILLES[f.type] || []).map(normImmat));
    const notes = [];
    for (const ac of db) {
        const t = normImmat(ac.type);
        let note = 0;
        if (ac.immat) {
            const lus = ac.immat.modeles.map(normImmat).filter(m => modele.includes(m));
            if (lus.length && (!ac.immat.oaci || ac.immat.oaci === f.type) && !(ac.immat.sauf || []).some(m => modele.includes(normImmat(m)))) {
                note += 10 + Math.max(...lus.map(m => m.length)) / 10;
            }
            if (note > 0) notes.push({ ac, note });
            continue;
        }
        if (t.length >= 3 && modele.includes(t)) note += 4 + t.length / 10;
        if (t === type) note += 3;
        if (famille.has(t)) note += 2;
        if (note > 0) notes.push({ ac, note });
    }
    return notes.sort((a, b) => b.note - a.note).slice(0, max).map(n => n.ac);
}
