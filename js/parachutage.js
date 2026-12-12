// Sites d'activité de parachutage (SIA, espaces « Pje ») : symbole de la carte OACI 1/500 000
// (parachute rouge et référence en haut à droite). Module métier, sans DOM : testable sous Node.
import { chargerJson } from './json-compresse.js';

export const PARA_COULEUR = '#E63939';
// Zoom mini d'affichage et taille du symbole (px) selon le zoom.
export const PARA_ZOOM_MIN = 9;
export const paraTaille = (zoom) => (zoom >= 10 ? { h: 22, ref: 14 } : { h: 18, ref: 12 });

// Parachute : coupole à quatre lobes, quatre suspentes, parachutiste en rond.
// viewBox 40 × 48 ; ancre du symbole = bas du parachutiste (20.5, 44).
export function parachuteSvg(h, couleur = PARA_COULEUR) {
    const w = Math.round(h * 40 / 48);
    return `<svg width="${w}" height="${h}" viewBox="0 0 40 48" style="display:block;overflow:visible" aria-hidden="true">`
        + parachuteTraces(couleur) + '</svg>';
}
export function parachuteTraces(couleur = PARA_COULEUR) {
    return `<path d="M3.5 15 C3.5 6 11.5 1 20.5 1 C29.5 1 37.5 6 37.5 15 Q33.25 11 29 15 Q24.75 11 20.5 15 Q16.25 11 12 15 Q7.75 11 3.5 15 Z" fill="${couleur}"/>`
        + `<path d="M4.5 15.5 L20.5 38 M14.5 15.5 L20.5 38 M26.5 15.5 L20.5 38 M36.5 15.5 L20.5 38" stroke="${couleur}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`
        + `<circle cx="20.5" cy="41" r="3.4" fill="${couleur}"/>`;
}

// Site posé sur un aérodrome (mêmes coordonnées que son point de référence) : le symbole est décalé
// en haut à gauche du terrain, pour ne pas être caché par le symbole du terrain (la voltige va au-dessus).
export function paraSurTerrain(site) {
    return !!(site?.ad || /A[EÉ]RODROME/i.test(site?.nom || ''));
}
export const PARA_DECALAGE_TERRAIN = 20;
// Parachute sur un aérodrome : en haut à gauche du terrain, coin bas droit à 10 px du centre en x et en y.
export const PARA_DECALAGE_DIAG = 10;

// Sites dans l'emprise [ouest, sud, est, nord].
export function sitesDansEmprise(sites, w, s, e, n) {
    return (sites || []).filter((p) => p.lat >= s && p.lat <= n && p.lon >= w && p.lon <= e);
}

// Volumes triés, plafond le plus haut d'abord.
export function volumesTries(site) {
    return [...(site?.volumes || [])].sort((a, b) => _plafondFt(b.up) - _plafondFt(a.up));
}

// Nom d'usage SIA (en capitales) → nom lisible et sous-titre.
// « VANNES GOLFE DU MORBIHAN AERODROME (LFRV) » → { nom: 'Vannes Golfe du Morbihan', sous: 'Aérodrome · LFRV' }
// « NEUVY LE ROI (37) » → { nom: 'Neuvy le Roi', sous: 'Département 37' } ; « ANCELLE (HAUTES ALPES) » → sous 'Hautes Alpes'.
const _PETITS_MOTS = new Set(['le', 'la', 'les', 'de', 'du', 'des', 'sur', 'sous', 'en', 'et', 'au', 'aux', 'lès', 'à']);
function _casse(t) {
    return String(t).toLowerCase().split(/(\s+|-)/).map((m, i) => {
        if (!m || /^\s+$|^-$/.test(m)) return m;
        const ap = m.match(/^([ld])'(.+)$/);
        if (ap) return (i ? ap[1] : ap[1].toUpperCase()) + "'" + ap[2][0].toUpperCase() + ap[2].slice(1);
        if (i && _PETITS_MOTS.has(m)) return m;
        return m[0].toUpperCase() + m.slice(1);
    }).join('');
}
const _AERO = /\s*\bA[EÉ]RODROME\b\s*/i;
export function nomSite(site, fr = true, defaut = fr ? 'Site de parachutage' : 'Parachuting site') {
    let brut = String(site?.nom || '').trim();
    const parenth = (brut.match(/\(([^)]*)\)\s*$/) || [])[1]?.trim() || '';
    brut = brut.replace(/\s*\([^)]*\)\s*$/, '');
    const aero = _AERO.test(brut) || /^AD\s/.test(brut);
    brut = brut.replace(_AERO, ' ').replace(/^AD\s+/, '').trim();
    const nom = _casse(brut) || defaut;
    const parts = [];
    if (aero) parts.push(fr ? 'Aérodrome' : 'Aerodrome');
    if (/^[A-Z]{4}$/.test(parenth)) parts.push(parenth);
    else if (/^\d{2,3}$|^2[AB]$/.test(parenth)) parts.push(`${fr ? 'Département' : 'Department'} ${parenth}`);
    else if (/^PRIVATE$/i.test(parenth)) parts.push(fr ? 'privé' : 'private');
    else if (/^CLOSED$/i.test(parenth)) parts.push(fr ? 'fermé' : 'closed');
    else if (parenth) parts.push(_casse(parenth));
    if (site?.ad && !parts.includes(site.ad)) parts.push(site.ad);
    return { nom, sous: parts.join(' · ') };
}

// ── Textes SIA en clair, sans sigles ─────────────────────────────────────────
// Les horaires SIA sont en anglais abrégé (« MON-FRI except public HOL : SR-SS ») et les remarques
// en français truffé de sigles (« PPR BALE INFO », « ABV FL115 »). On les rend en toutes lettres :
// en français pour l'interface française (doublons anglais retirés), sigles développés en anglais.
// Les heures publiées sont en UTC : « Z » après chaque heure.

const _JOURS = {
    MON: ['lundi', 'Monday'], TUE: ['mardi', 'Tuesday'], WED: ['mercredi', 'Wednesday'], THU: ['jeudi', 'Thursday'],
    FRI: ['vendredi', 'Friday'], SAT: ['samedi', 'Saturday'], SUN: ['dimanche', 'Sunday'],
    LUN: ['lundi', 'Monday'], MER: ['mercredi', 'Wednesday'], JEU: ['jeudi', 'Thursday'],
    VEN: ['vendredi', 'Friday'], SAM: ['samedi', 'Saturday'], DIM: ['dimanche', 'Sunday'],
};
const _MOIS = {
    JAN: ['janvier', 'January'], FEB: ['février', 'February'], MAR: ['mars', 'March'], APR: ['avril', 'April'],
    MAY: ['mai', 'May'], JUN: ['juin', 'June'], JUL: ['juillet', 'July'], AUG: ['août', 'August'],
    SEP: ['septembre', 'September'], OCT: ['octobre', 'October'], NOV: ['novembre', 'November'], DEC: ['décembre', 'December'],
};
const _J = 'MON|TUE|WED|THU|FRI|SAT|SUN|LUN|MAR|MER|JEU|VEN|SAM|DIM';
const _M = 'JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC';
const _jour = (c, fr) => (_JOURS[c] || (c === 'MAR' ? ['mardi', 'Tuesday'] : [c, c]))[fr ? 0 : 1];
const _mois = (c, fr) => (_MOIS[c] || [c, c])[fr ? 0 : 1];
const _de = (mot) => (/^[aeiouyâéèêh]/i.test(mot) ? "d'" : 'de ') + mot;

// Repère horaire : lever (SR) ou coucher (SS) du soleil avec décalage en minutes, ou heure UTC « 0700 ».
const _T = String.raw`(?:SR|SS|\b\d{4}\b|\b\d\d:\d\d Z)(?:\s*[+-]\s*\d{1,3}(?![\d:]))?`;
function _repere(t, fr) {
    const m = t.replace(/\s+/g, '').replace(/^(\d\d):(\d\d)Z/, '$1$2').match(/^(SR|SS|\d{4})(?:([+-])(\d+))?$/);
    if (!m) return { txt: t, art: false };
    const n = +m[3];
    const dec = m[2] ? ` ${m[2] === '+' ? '+' : '−'} ${n >= 60 && n % 60 === 0 ? `${n / 60} h` : `${n} min`}` : '';
    if (m[1] === 'SR') return { txt: (fr ? 'lever du soleil' : 'sunrise') + dec, art: true };
    if (m[1] === 'SS') return { txt: (fr ? 'coucher du soleil' : 'sunset') + dec, art: true };
    return { txt: `${m[1].slice(0, 2)}:${m[1].slice(2)} Z${dec}`, art: false };
}
function _plage(a, b, fr) {
    const x = _repere(a, fr), y = _repere(b, fr);
    if (!fr) return `${x.txt} to ${y.txt}`;
    return `${x.art ? 'du ' + x.txt : 'de ' + x.txt} ${y.art ? 'au ' + y.txt : 'à ' + y.txt}`;
}
const _ETE = /\(?\s*(?:SUM|ETE|ÉTÉ)\s*:?\s*-\s*1\s*HR?(?:\.?\s*\))?\.?/gi;
// « (2300 MAX ; SUM : -1 HR) » : la parenthèse ouverte plus tôt est refermée, sans en ouvrir une autre.
const _ete = (m, fr) => {
    const t = fr ? '-1 h en été' : '-1 h in summer';
    return !m.trimStart().startsWith('(') && /\)\.?$/.test(m) ? ` ${t})` : `(${t})`;
};

// Sigles des remarques, développés (ordre : du plus long au plus court).
const _SIGLES = [
    [/\bPPR\s+PN\b/g, ['accord préalable avec préavis', 'prior permission with prior notice']],
    [/\bPPR\b/g, ['accord préalable de', 'prior permission from']],
    [/\bABV\b/g, ['au-dessus du', 'above']],
    [/\bACFT\b/g, ['aéronefs', 'aircraft']],
    [/\b(?:les\s+)?HOR(?:aires?)?\s+ATS\b/gi, ['les horaires de service', 'service hours']],
    [/\bATS\s+SKED\b/g, ['horaires de service', 'service hours']],
    [/\bSKED\b/g, ['horaires', 'schedule']],
    [/\bHOR\b/gi, ['horaires', 'hours']],
    [/\bJF\b/g, ['jours fériés', 'public holidays']],
    [/\bpublic\s+(?:and|et)\s+school\s+HOL\b/gi, ['jours fériés et vacances scolaires', 'public and school holidays']],
    [/\bschool\s+HOL\b/gi, ['vacances scolaires', 'school holidays']],
    [/\bWE\b/g, ['week-end', 'weekend']],
    [/\bEVEN\s+DAYS?\b/g, ['jours pairs', 'even days']],
    [/\bODD\s+DAYS?\b/g, ['jours impairs', 'odd days']],
    [/\bpubli[cs]\s+HOL\b/gi, ['jours fériés', 'public holidays']],
    [/\bHOL\b/g, ['jours fériés', 'public holidays']],
    [/\bDSAC(?:-O\b|\s+Ouest\b)/g, ['direction de la sécurité de l\'aviation civile Ouest', 'civil aviation safety directorate West']],
    [/\bDSAC[-\s]SO\b/gi, ['direction de la sécurité de l\'aviation civile Sud-Ouest', 'civil aviation safety directorate South-West']],
    [/\bDSAC[-\s]CE\b/g, ['direction de la sécurité de l\'aviation civile Centre-Est', 'civil aviation safety directorate Centre-East']],
    [/\bDAC\b/g, ['direction de l\'aviation civile', 'civil aviation directorate']],
    [/\bTMA\b/g, ['région de contrôle terminale', 'terminal control area']],
    [/\bRWY\b/gi, ['piste', 'runway']],
    [/\bFREQ\b/gi, ['fréquence', 'frequency']],
    [/\bDSAC\b/g, ['direction de la sécurité de l\'aviation civile', 'civil aviation safety directorate']],
    [/\bSNA(?:\/OI)?\b/g, ['service de la navigation aérienne', 'air navigation service']],
    [/\bCDC\b/g, ['centre de détection et de contrôle', 'control and reporting centre']],
    [/\bSSR\b/g, ['transpondeur', 'transponder']],
    [/\bRMZ-TMZ\b/g, ['zone à radio et transpondeur obligatoires', 'radio and transponder mandatory zone']],
    [/\(IFR\/VFR\)/g, ['(aux instruments et à vue)', '(instrument and visual)']],
    [/\bIFR\b/g, ['vols aux instruments', 'instrument flights']],
    [/\bBRIA\b/g, ['bureau régional d\'information aéronautique', 'regional aeronautical information office']],
    [/\bSIV\b/g, ['secteur d\'information de vol', 'flight information sector']],
    [/\bCTR\b/g, ['zone de contrôle', 'control zone']],
    [/\bCTA\b/g, ['région de contrôle', 'control area']],
    [/\bAD\b/g, ['aérodrome', 'aerodrome']],
    [/\bPJE\b/gi, ['parachutage', 'parachuting']],
    [/\bTEL\b/g, ['tél.', 'tel.']],
    [/\bMAX\b/g, ['maximum', 'maximum']],
    [/\bH24\b/g, ['jour et nuit', 'day and night']],
    [/\bHJ\b/g, ['de jour', 'by day']],
    [/\bHN\b/g, ['de nuit', 'by night']],
    [/\bHX\b/g, ['sans horaire fixe', 'no fixed hours']],
    [/\b(?:SUM|ETE)\b/g, ['été', 'summer']],
    [/\b(?:WIN|HIV)\b/g, ['hiver', 'winter']],
    [/(\d)\s*HR\b/g, ['$1 h', '$1 h']],
];
// Organismes radio : indicatif d'appel en clair (« NANTES INFO/APP » → « Nantes Info/Approche »).
const _ORGANISMES = { INFO: ['Info', 'Info'], APP: ['Approche', 'Approach'], TWR: ['Tour', 'Tower'], ACC: ['Contrôle', 'Control'],
    CTL: ['Contrôle', 'Control'], CONTROLE: ['Contrôle', 'Control'], CONTROL: ['Contrôle', 'Control'],
    FIC: ['Information', 'Information'], FIS: ['Information', 'Information'], RADAR: ['Radar', 'Radar'], TRANSIT: ['Transit', 'Transit'] };
// Noms de lieux publiés sans accents.
const _ACCENTS = [['Geneva', 'Genève'], ['Geneve', 'Genève'], ['Bale', 'Bâle'], ['Pyrenees', 'Pyrénées'], ['Orleans', 'Orléans'],
    ['La Fleche', 'La Flèche'], ['Merignac', 'Mérignac'], ['Chambery', 'Chambéry'], ['Peronne', 'Péronne'], ['Evreux', 'Évreux'],
    ['Saint Etienne', 'Saint-Étienne'], ['Rhone', 'Rhône'], ['La Reole', 'La Réole'], ["Grand'case", 'Grand-Case'],
    ['Etampes', 'Étampes'], ['Epernay', 'Épernay'], ['Equipement', 'Équipement'], ['Caledonie', 'Calédonie'], ['Compiegne', 'Compiègne'], ['La Ferte Alais', 'La Ferté-Alais']];
// Sigles gardés : connus de tous les pilotes, ou identifiants (zones, unités, codes OACI « LFNA »).
const _GARDES = new Set(['NOTAM', 'AFIS', 'ATIS', 'ULM', 'ESCA', 'VFR', 'IFR', 'RAKI', 'GEN', 'VHF', 'RMZ', 'TMZ', 'BEGL']);
const _garde = (w) => _GARDES.has(w) || /^LF[A-Z]{2}$/.test(w);

function _horsSigles(t, fr) {
    let s = String(t);
    // « DEC et ATT » : décollages et atterrissages (pas « décembre »).
    s = s.replace(/\bDEC\s+(?:et|and)\s+ATT\b/g, fr ? 'décollages et atterrissages' : 'take-offs and landings');
    // Plages horaires d'abord, avant que les sigles ne soient développés.
    s = s.replace(_ETE, (m) => _ete(m, fr));
    s = s.replace(new RegExp(`(${_T})\\s*(?:-|–|\\bto\\b|\\sà(?=\\s))\\s*(${_T})`, 'g'), (_, a, b) => _plage(a, b, fr));
    s = s.replace(new RegExp(`\\b(SR|SS)(\\s*[+-]\\s*\\d{1,3}(?![\\d:]))?\\b`, 'g'), (x) => (fr ? 'le ' : '') + _repere(x, fr).txt);
    // Dates et mois : « From 01st APR to 31st OCT », « 15 APR-15 OCT », « APR-OCT ».
    const ord = String.raw`(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?`;
    const moisLong = '(' + _M + '|January|February|March|April|May|June|July|August|September|October|November|December)';
    const m3 = (x) => x.slice(0, 3).toUpperCase();
    const jourMois = (j, m) => (fr ? (+j === 1 ? '1er' : String(+j)) + ' ' + _mois(m3(m), fr) : `${+j} ${_mois(m3(m), fr)}`);
    s = s.replace(new RegExp(`\\b(?:from\\s+)?${ord}\\s+${moisLong}\\s*(?:-|\\bto\\b)\\s*${ord}\\s+${moisLong}\\b`, 'gi'),
        (_, j1, m1, j2, m2) => (fr ? `du ${jourMois(j1, m1)} au ${jourMois(j2, m2)}` : `from ${jourMois(j1, m1)} to ${jourMois(j2, m2)}`));
    s = s.replace(new RegExp(`\\b(?:from\\s+)?(${_M})\\s*(?:-|\\bto\\b)\\s*(${_M})\\b`, 'gi'),
        (_, a, b) => (fr ? `${_de(_mois(a.toUpperCase(), fr))} à ${_mois(b.toUpperCase(), fr)}` : `${_mois(a.toUpperCase(), fr)} to ${_mois(b.toUpperCase(), fr)}`));
    s = s.replace(/\b(JAN|FEB|APR|MAY|JUN|JUL|AUG|SEPT?|OCT|NOV|DEC)\b(?=\s*[,:]|\s+(?:and|et)\b)/g, (_, m) => _mois(m.slice(0, 3), fr));
    // Dates « 21/08 - 09/07 ».
    s = s.replace(/\b(\d\d\/\d\d)\s*-\s*(\d\d\/\d\d)\b/g, fr ? 'du $1 au $2' : 'from $1 to $2');
    // Jours : « MON-FRI », « WED to SAT », « MON 0900 to FRI 1200 », puis jours isolés.
    s = s.replace(new RegExp(`\\b(${_J})\\s*(?:-|\\bto\\b)\\s*(${_J})\\b`, 'g'),
        (_, a, b) => (fr ? `du ${_jour(a, fr)} au ${_jour(b, fr)}` : `${_jour(a, fr)} to ${_jour(b, fr)}`));
    s = s.replace(new RegExp(`\\b(${_J})\\b(\\s*:?\\s*\\d\\d:\\d\\d Z)\\s*\\bto\\b\\s*(${_J})\\b`, 'g'),
        (_, a, h, b) => (fr ? `du ${_jour(a, fr)}${h} au ${_jour(b, fr)}` : `${_jour(a, fr)}${h} to ${_jour(b, fr)}`));
    s = s.replace(new RegExp(`\\b(${_J})\\b`, 'g'), (_, a) => _jour(a, fr));
    for (const [re, [vf, va]] of _SIGLES) s = s.replace(re, fr ? vf : va);
    // Niveaux et altitudes.
    s = s.replace(/\bFL\s*([<>])\s*(\d{2,3})\b/gi, (_, c, n) => (fr ? `${c === '>' ? 'au-dessus' : 'au-dessous'} du niveau ${n}` : `${c === '>' ? 'above' : 'below'} flight level ${n}`));
    s = s.replace(/\s*>\s*(\d)/g, fr ? ' au-dessus de $1' : ' above $1');
    s = s.replace(/(\d)\s*m\s+AMSL\b/gi, fr ? "$1 m d'altitude" : '$1 m above sea level');
    s = s.replace(/\b(?:au|du)\s+FL\s*(\d{2,3})\b/g, (x, n) => (fr ? `${x.slice(0, 2)} niveau ${n}` : `flight level ${n}`));
    s = s.replace(/\bFL\s*(\d{2,3})\b/g, fr ? 'niveau $1' : 'flight level $1');
    s = s.replace(/(\d)\s*ft\s+AMSL\b/g, fr ? '$1 ft d\'altitude' : '$1 ft above sea level');
    s = s.replace(/(\d)\s*ft\s+ASFC\b/g, fr ? '$1 ft au-dessus du sol' : '$1 ft above ground');
    s = s.replace(/\bA\/A\b(\s+(?:[A-Z][A-Z'-]+\s*)+)?/g, (_, nom) => (nom ? `${fr ? 'auto-information' : 'air-to-air'} ${_casse(nom.trim())} ` : (fr ? 'auto-information' : 'air-to-air')));
    // Indicatifs : nom en capitales + type d'organisme.
    const typ = Object.keys(_ORGANISMES).join('|');
    s = s.replace(new RegExp(`\\b(${typ})\\b(?:\\/(${typ})\\b)?(?:\\/(${typ})\\b)?`, 'g'),
        (...g) => g.slice(1, 4).filter(Boolean).map((k) => _ORGANISMES[k][fr ? 0 : 1]).join('/'));
    s = s.replace(/\b(?:St\s+)?[A-ZÀ-Ý][A-ZÀ-Ý'-]+(?:\s+[A-ZÀ-Ý][A-ZÀ-Ý'-]+)*\b/g, (x) => {
        const mots = x.split(/\s+/);
        if (mots.every((w) => _garde(w) || /\d/.test(w) || /^LF-?R?$/.test(w) || /^[A-Z]{1,3}-[A-Z0-9]{1,3}$/.test(w) || w.length < 2)) return x;
        const c = _casse(mots.join(' ')).split(' ');
        return mots.map((w, i) => (_garde(w) || /^LF-?[A-Z]?$|^LF-?[A-Z]\d/.test(w) ? w : c[i])).join(' ');
    });
    if (fr) {
        for (const [a, b] of _ACCENTS) s = s.replace(new RegExp(`\\b${a}\\b`, 'g'), b);
        s = s.replace(/\bd ULM\b/g, "d'ULM").replace(/(^|\s)(de|à) le\b/g, (_, e, p) => e + (p === 'de' ? 'du' : 'au'))
            .replace(/\b(En dehors|Hors) les horaires\b/gi, (_, h) => `${h} des horaires`).replace(/\bdes les horaires\b/g, 'des horaires')
            .replace(/\bhoraires de service (?=[A-Z])/g, 'horaires de service de ')
            .replace(/(^|\s)de (?=[AEIOUÉÈ])/g, "$1d'").replace(/\bde (du\b|des\b|d')/g, '$1')
            .replace(/\bdes région de\b/g, 'des régions de').replace(/\bpour au-dessus\b/g, 'au-dessus')
            .replace(/\bd (?=[A-ZÀ-Ý])/g, "d'").replace(/\bhoraires activité/g, "horaires d'activité");
    }
    s = s.replace(/:\s*-\s+/g, ': ').replace(/,\s*(?=\(-1 h)/g, ' ').replace(/,(?=[A-Za-zÀ-ÿ])/g, ', ')
        .replace(/(?<!\d)\s*:\s*(?!\d)|(?<=\d):(?=\s)/g, fr ? ' : ' : ': ').replace(/\bMhz\b/g, 'MHz').replace(/\s+:\s*$/, ' :')
        .replace(/\.(?=\()/g, '. ').replace(/\s+([,.])/g, '$1').replace(/\s{2,}/g, ' ')
        .replace(/([.!?]\s+)([a-zà-ÿ])/g, (_, p, c) => p + c.toUpperCase()).trim();
    return s;
}

// Phrases anglaises des horaires SIA → français.
const _PHRASES_FR = [
    [/\bOther\s+horaires\s+announced\s+by\s+NOTAM\b/gi, 'autres horaires annoncés par NOTAM'],
    [/\b(?:Hours|horaires)\s+announced\s+by\s+NOTAM\b/gi, 'horaires annoncés par NOTAM'],
    [/\bpossible\s+activation\b/gi, 'activation possible'],
    [/\bby\s+NOTAM\b/gi, 'par NOTAM'],
    [/\bafter\s+([\w/]+)\s+agreement\b/gi, (_, n) => `après accord ${/^[aeiouy]/i.test(n) ? `de l'${n}` : `du ${n}`}`],
    [/\bDaytime\s+only\b|\bdaylight\s+hours\s+only\b/gi, 'de jour uniquement'],
    [/\bOther\s+days\b/gi, 'autres jours'],
    [/\bEvery\s+day\b/gi, 'tous les jours'],
    [/\bday\s+before\s+jours\s+fériés\b/gi, 'veilles de jours fériés'],
    [/\bthroughout\b/gi, 'pendant les'],
    [/\bovernight\s+during\b/gi, 'la nuit pendant les'],
    [/\bOnly\s+during\b/gi, 'uniquement pendant les'],
    [/\bif\s+(.+?)\s+inactive\b/gi, 'si la $1 est inactive'],
    [/\bif\s+(.+?)\s+active\b/gi, 'si la $1 est active'],
    [/\bupper limit\b/gi, 'plafond'],
    // Voltige : doublons anglais à la suite du français, puis tournures propres à ces textes.
    [/\.?\s*\/\s*Activity limited\b.*$/i, ''],
    [/^(?:Activity limited|Aerobatics prohibited)\b.*$/i, ''],
    [/\s*\/\s*Gliders aerobatics\b/i, ''],
    [/\s*\/\s*Except with\b.*?exemption,?/i, ''],
    [/\bsi (LF-R\S+)\s*\\\s*unless\s+\1\s+active\b/g, 'si la $1 est active'],
    [/\bquand (LF-R[^,.]*?) active\b/g, 'quand la $1 est active'],
    [/\b(?:sauf\s+|except\s+)?when\s+(.+?)\s+active\b/gi, 'sauf quand la $1 est active'],
    [/\bunless\s+(.+?)\s+active\b/gi, 'sauf si la $1 est active'],
    [/\bHors activité parachutage\s*\/\s*outside dropping activity\b/gi, 'hors activité du parachutage'],
    [/\bOutside\s+(.+?)\s+activation\s+horaires\b/gi, "en dehors des horaires d'activation de la $1"],
    [/\bOutside\s+(.+?)\s+activity\s+hours\b/gi, "en dehors des horaires d'activité de la $1"],
    [/\bOutside\s+vacances scolaires\b/gi, 'en dehors des vacances scolaires'],
    [/\bDuring\s+vacances scolaires\b/gi, 'pendant les vacances scolaires'],
    [/\bOutside\s+activity\s+(?:of\s+)?(.+?)(?=\s+(?:ou|or)\b|[.,;]|$)/gi, "en dehors de l'activité de la $1"],
    [/\bOutside\s+(.+?)\s+activity\b/gi, "en dehors de l'activité de la $1"],
    [/\bOutside\s+(.+?)\s+activation\b/gi, "en dehors de l'activation de la $1"],
    [/\boutside\s+(LF-[A-Z]\S*(?:\s+[A-Z0-9]{1,3}\b)*)\s+horaires\b/gi, 'en dehors des horaires de la $1'],
    [/\boutside\s+(LF-[A-Z].*?)(?=[.,;]|$)/gi, "en dehors de l'activité de la $1"],
    [/\bsame as\s+(.+?)\s+activation\b/gi, "ceux de l'activation de la $1"],
    [/\bSpecific conditions during hunting season\b/gi, 'conditions particulières pendant la saison de chasse'],
    [/\baccording to protocol\b/gi, 'selon le protocole'],
    [/\bby day only\b/gi, 'de jour uniquement'],
    [/\bby daylight\b/gi, 'de jour'],
    [/^Daytime\.?$/i, 'de jour'],
    [/\bEveryday\b/gi, 'tous les jours'],
    [/\bClosed\b/g, 'fermé'],
    [/^Only\s+(?!daytime\b)/i, 'uniquement '],
    [/\bNight\s+and\s+day\s+operation\b/gi, 'activité de jour et de nuit'],
    [/\bwith prior agreement of the zone administrator\b/gi, "avec l'accord préalable du gestionnaire de la zone"],
    [/\b(?:During|By|Solely)\s+de jour(?: uniquement)?\b/gi, 'de jour uniquement'],
    [/\bdaylight\s+only\b/gi, 'de jour uniquement'],
    [/\bOnly\s+daytime\b/gi, 'uniquement de jour'],
    [/\bif\s+(?:Atc|Ats)\s+(.+?)\s+provided\b/gi, (_, n) => `si le service ${_de(n)} est assuré`],
    [/\bif\s+(.+?)\s+(?:Atc|Ats)\s+provided\b/gi, (_, n) => `si le service ${_de(n)} est assuré`],
    [/\bsi\s+Atc\s+(.+?)\s+assuré(?![\wà-ÿ])/g, 'si $1 est en service'],
    [/\bAFIS\s+horaires(?:\s+(LF[A-Z]{2}))?/g, (_, c) => 'horaires AFIS' + (c ? ` de ${c}` : '')],
    [/\b(during\s+)?Atc\s+(LF[A-Z]{2})\s+horaires\b/gi, (_, p, c) => `${p ? 'pendant les ' : ''}horaires du contrôle de ${c}`],
    [/\b(during\s+)?([A-ZÀ-Ý][\wÀ-ÿ'-]*(?:\s+[A-ZÀ-Ý][\wÀ-ÿ'-]*)*?)\s+(Atc|Tour)\s+horaires(\s+only)?/g,
        (_, pendant, n, t, seul) => `${pendant ? 'pendant les ' : ''}horaires ${t === 'Atc' ? 'du contrôle ' + _de(n) : `de ${n} Tour`}${seul ? ' uniquement' : ''}`],
    [/\bDuring\s+(?=(?:les\s+)?horaires)/gi, 'pendant les '],
    [/\b(?:sauf|except)\s+during\b/gi, 'sauf'],
    [/(^|:\s*)([A-Z][\wÀ-ÿ'-]+(?:[\s-][A-Z][\wÀ-ÿ'-]+)*)\s+horaires de service\b/g, (_, d, n) => `${d}horaires de service ${_de(n)}`],
    [/\bDuring\b/gi, 'pendant'],
    [/\buntil\s+/gi, "jusqu'à "],
    [/\bGliders\b/gi, 'Planeurs'],
    [/\bEngine powered aéronefs\b/gi, 'Avions'],
    [/\beven weeks\s*\/\s*semaines? paires?/gi, 'semaines paires'],
    [/\beven weeks\b/gi, 'semaines paires'],
    [/\bodd weeks\b/gi, 'semaines impaires'],
    [/\bpar slot\b/g, 'par créneau'],
    [/:\s*Nil\.?$/i, ": pas d'activité"],
    [/\bauprès de Le\b/g, 'auprès du'],
    [/\bexept\b/gi, 'sauf'],
    [/\bActivity reserved for based aéronefs one (\S+) per month\b/i, 'activité réservée aux aéronefs basés, un $1 par mois'],
    [/\bpréavis (\d)/g, 'préavis de $1'],
    [/\bby phone\b/gi, 'par téléphone à'],
    [/(\d+) days\b/g, '$1 jours'],
    [/\bto aérodrome manager\b/gi, "auprès du gestionnaire de l'aérodrome"],
    [/(préavis[^,]*?)\bfrom\s+/gi, '$1auprès de '],
    [/\s+only\b/gi, ' uniquement'],
    [/\bor\b/g, 'ou'],
    [/\bexcept\b/gi, 'sauf'],
    [/\band\b/gi, 'et'],
    [/\bfrom\b/gi, 'du'],
    [/\bto\b/gi, 'au'],
    [/\bsee\b/gi, 'voir'],
    [/\bWeek-end\b/gi, 'week-end'],
    [/^\(1\)$/, 'voir remarque (1)'],
];
// « HOR ATS LORIENT » → « horaires de service de Lorient » ; « LORIENT ATS SKED » → idem.
function _horairesService(s, fr) {
    return s.replace(/\b(?:les\s+)?HOR\s+ATS\s+((?:[A-Z][A-Z-]+\s?)+)/g, (_, n) => (fr ? `les horaires de service de ${_casse(n.trim())} ` : `${_casse(n.trim())} service hours `))
        .replace(/\b((?:[A-Z][A-Z-]+\s)+)ATS\s+SKED\b/g, (_, n) => (fr ? `les horaires de service de ${_casse(n.trim())}` : `${_casse(n.trim())} service hours`));
}
const _maj = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// Clé de comparaison : « hors activation de la LF-R 45 C » = « en dehors de l'activité de la LF-R 45 C ».
const _cle = (t) => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\ben dehors (?:de l'|des?\s)/g, 'hors ').replace(/\bactiv(?:ite|ation)\b/g, 'act')
    .replace(/\b[ld]'|\b(?:de|la|le|du|des)(?=\s|$)/g, '').replace(/[^a-z0-9]/g, '');
const _ANGLAIS = /\b(?:outside|except|only|public|and|during|from|by)\b/i;

// Horaires d'un volume, en clair : liste de lignes (« · » et retours à la ligne du SIA).
export function horairesEnClair(v, fr = true) {
    let s = String(v?.horTxt || v?.hor || '').replace(/\r/g, '');
    // Heures locales (outre-mer) : publiées comme telles, sans « Z ».
    const locale = /\blocales?\s*\/\s*local time\b|\blocal time\b/i.test(s);
    s = s.replace(/\s*\blocales?\s*\/\s*local time\b|\s*\blocal time\b/gi, '')
        // « SR+1HR » → « SR+60 » ; « From SR… » ; « 0800 (SUM -1HR)-SS » → « 0800-SS (SUM -1HR) ».
        .replace(/\b(SR|SS)\s*([+-])\s*(\d)\s*HR?\b/g, (_, r, sg, n) => `${r}${sg}${n * 60}`)
        .replace(/\bFrom\s+(?=SR\b|SS\b|\d{4}\b)/gi, '')
        // Mois en toutes lettres (« march to november ») → abréviations SIA.
        .replace(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\b(?=\s*(?:to|-)\s*[a-z]{3})|(?<=\b[a-z]{3,9}\s*(?:to|-)\s*)\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/gi,
            (x) => x.slice(0, 3).toUpperCase())
        // Doublons bilingues de sigles (« ETE/SUM », « HIV/WIN », « Hors/Outside ») et coquilles du SIA.
        .replace(/\bETE\s*\/\s*SUM\b/gi, 'SUM').replace(/\bHIV\s*\/\s*WIN\b/gi, 'WIN').replace(/\bHors\s*\/\s*Outside\b/gi, 'Hors')
        .replace(/\bSUMM?\s*[-–]\s*1\b(?!\s*H)/g, 'SUM -1HR').replace(/\bSUM\s*¿\s*/g, 'SUM -')
        .replace(/\bthe(?=\d)/gi, 'the ').replace(/(\d(?:st|nd|rd|th))\s+of\s+/gi, '$1 ').replace(/\band(?=\d)/g, 'and ')
        .replace(/(?<=\S)\.(?=[A-Z][a-zA-Z])/g, '. ')
        // « 6h-20h UTC » → « 0600-2000 ».
        .replace(/\b(\d{1,2})h\s*-\s*(\d{1,2})h\s*UTC\b/gi, (_, a, b) => `${a.padStart(2, '0')}00-${b.padStart(2, '0')}00`)
        .replace(/(\d{4})\s*(\((?:SUM|ETE)[^)]*\))\s*-\s*(SR|SS)\b/g, '$1-$3 $2');
    // Heures isolées (« MON 0900 to FRI 1200 ») : dans les horaires, tout nombre de 4 chiffres est une heure.
    s = s.replace(/\b(\d{2})(\d{2})\b(?!\s*(?:MHz|ft\b))/g, (x, h, m) => (+h < 24 && +m < 60 ? `${h}:${m} Z` : x))
        .replace(/(\d\d:\d\d Z)\s*-\s*(\d\d:\d\d Z)/g, '$1 to $2')
        .replace(/(?<![-·])\s+(?=WIN\s*:)/g, ' · ').replace(/\s+-\s+(?=A\/A)/g, ', ').replace(/\.\s*(?=(?:WIN|SUM)\b)/g, ' · ');
    let parts = s.split(/\s*(?:·|\n)\s*/).map((x) => x.trim()).filter(Boolean);
    if (fr) {
        // Doublons bilingues du SIA : on garde la version française.
        if (parts.some((p) => /^Uniquement durant|^Activation possible/i.test(p)))
            parts = parts.filter((p) => !/^Only during|^Possible activation .* by NOTAM/i.test(p));
        if (parts.some((p) => /\bde jour uniquement pendant\b/i.test(p)))
            parts = parts.filter((p) => !/\bdaytime only during\b/i.test(p));
        if (parts.some((p) => /^Vols de nuit\b/i.test(p))) parts = parts.filter((p) => !/^Night flights?\b/i.test(p));
    } else if (parts.some((p) => /^Only during|^Possible activation/i.test(p))) {
        parts = parts.filter((p) => !/^Uniquement durant|^Activation possible .* par NOTAM/i.test(p));
    }
    const lignes = parts.map((p) => {
        const sous = /^[-–]\s/.test(p);
        let x = _horairesService(p.replace(/^Uniquement durant\b/i, 'uniquement pendant'), fr);
        x = _horsSigles(x, fr);
        if (fr) for (const [re, vf] of _PHRASES_FR) x = x.replace(re, vf);
        x = x.replace(/\bpendant les les\b/g, 'pendant les').replace(/\s+:/g, ' :').replace(/\s{2,}/g, ' ')
            .replace(/^[-–]\s*/, '').replace(/[.\s]+$/, '')
            // Doublon bilingue devenu identique une fois traduit : « De jour uniquement / de jour uniquement ».
            .replace(/([^/\\|:;]{4,}?)\s*(?:[/\\]|\s-\s)\s*\1(?![\wà-ÿ])/gi, '$1')
            .replace(/^(.+?)\s+\/\s+(.+)$/, (m, a, b) => (fr && _cle(a) === _cle(b) ? a : m))
            .replace(/[.,]?\s*\(-1 h/g, ' (-1 h').replace(/\)(?=[(\wÀ-ÿ])/g, ') ')
            .replace(/([.!?]\s+)([a-zà-ÿ])/g, (_, p, c) => p + c.toUpperCase());
        if (locale) x = x.replace(/ Z\b/g, '');
        return { x: x.trim(), sous, src: p };
    }).filter((l) => l.x);
    // « Dimanche et jours fériés : » suivi de « - hiver : … » « - été : … » → une seule ligne ;
    // « (-1 h en été) » seul → rattaché à la ligne précédente.
    const min = (t) => t.charAt(0).toLowerCase() + t.slice(1);
    const out = [];
    const cles = new Set();
    let avant = null;
    for (const l of lignes) {
        const { x, sous, src } = l;
        const prec = out[out.length - 1];
        const avantL = avant;
        avant = l;
        if (fr && !sous && prec) {
            if (cles.has(_cle(x))) continue;
            // « WE, JF : … » puis « WE, public HOL : … » : la seconde est la traduction anglaise de la première.
            const tete = (t) => (t.includes(' : ') ? t.split(' : ')[0] : null);
            if (avantL && !avantL.sous && tete(x) && tete(x) === tete(avantL.x) && _ANGLAIS.test(src) && !_ANGLAIS.test(avantL.src)) continue;
        }
        cles.add(_cle(x));
        if (prec && sous && /:$/.test(prec)) out[out.length - 1] = `${prec} ${min(x)}`;
        else if (prec && sous) out[out.length - 1] = `${prec} ; ${min(x)}`;
        else if (prec && /^\(?-1 h (?:en été|in summer)/.test(x)) out[out.length - 1] = `${prec} ${x.startsWith('(') ? x : `(${x})`}`;
        else if (!out.includes(_maj(x))) out.push(_maj(x));
    }
    if (locale && out.length) out.push(fr ? 'Heures locales' : 'Local time');
    return out;
}

// Limite verticale en clair : « SFC » → « Sol », « FL145 » → « Niveau 145 », « 5000 ft AMSL » → « 5000 ft d'altitude ».
export function limiteEnClair(t, fr = true) {
    const s = String(t || '');
    if (/^SFC$/i.test(s)) return fr ? 'Sol' : 'Ground';
    return _maj(_horsSigles(s, fr));
}

// Remarques SIA → paragraphes en clair ; les lignes « - … » qui suivent un paragraphe forment sa liste.
// ['Information des usagers sur :', '- VANNES INFO (HOR ATS),', '- NANTES INFO/APP.']
//   → [{ texte: 'Information des usagers sur', liste: ['Vannes Info (les horaires de service)', 'Nantes Info/Approche'] }]
const _REM_ANGLAIS_FR = [
    [/^Permanent contact with\b/i, 'Contact permanent avec'],
    [/^Reserved for users who have signed the protocol\b/i, 'Réservé aux usagers signataires du protocole'],
    [/^Actual activity announced on\b/i, 'Activité réelle annoncée sur'],
    [/\s*et\/ou and\/or\s*/g, ' et/ou '],
    [/\s*\/\s*(?:during|out)\s+ATS\s+SKED\b/gi, ''],
    [/\bvoir\/see\b/g, 'voir'],
    [/\bwhen\s+(LF-\S+.*?)\s+active\b/g, 'lorsque la $1 est active'],
    [/\bjusqu'a\b/g, "jusqu'à"],
    [/([A-Za-zÀ-ÿ)])\.(?=[A-ZÀ-Ý][a-zà-ÿ])/g, '$1. '],
    [/\b([A-Z]{3,}\s+(?:INFO|APP))\s+and\s+/g, '$1 et '],
];
export function remarquesStructurees(rem, fr = true) {
    let lignes = (rem || []).map((x) => String(x).trim()).filter(Boolean);
    if (fr) {
        // Traductions anglaises publiées à la suite de la remarque française : retirées, mais seulement si la fiche a
        // bien un texte français. Une remarque publiée en anglais seul reste affichée (audit du 06/12/2026 ; les
        // 17 lignes anglaises des données du jour ont toutes leur version française).
        const anglaise = (l) => /^(?:Below\s+\d|Permanent contact|Reserved for|Actual activity|Activity (?:reserved|announced)|Radio controlled)/i.test(l);
        const francaise = (l) => !anglaise(l) && /[àâçéèêëîïôûù]|\b(?:de|du|des|le|la|les|selon|vols?|sous)\b/i.test(l);
        if (lignes.some(francaise)) lignes = lignes.filter((l) => !anglaise(l));
        lignes = lignes.map((l) => _REM_ANGLAIS_FR.reduce((s, [re, vf]) => s.replace(re, vf), l));
    }
    const out = [];
    let ouverte = false; // paragraphe qui annonce une liste (« Activité réelle connue de : »)
    for (const l of lignes) {
        let puce = l.match(/^[-–•]\s*(.+)$/);
        if (!puce && ouverte && l.length < 70 && !/^(?:Activit|Autres?\b|Information|Largage|PPR|Hors|Selon|Plafond|Au[- ]dess)/i.test(l)) puce = [l, l];
        ouverte = /(?::|\bde|\bpar|\bsur|usagers)\s*$/i.test(l) || (ouverte && !!puce);
        const texte = _maj(_horsSigles((puce ? puce[1] : l), fr)
            .replace(/\(les horaires de service\)/g, fr ? '(horaires de service)' : '(service hours)'));
        if (puce && out.length) { out[out.length - 1].liste.push(texte.replace(/[,.;\s]+$/, '')); continue; }
        const para = texte.replace(/\s*:\s*$/, '');
        if (!out.some((o) => o.texte === para)) out.push({ texte: para, liste: [] });
    }
    return out;
}

function _plafondFt(t) {
    const s = String(t || '');
    const fl = s.match(/^FL(\d+)/);
    if (fl) return +fl[1] * 100;
    const ft = s.match(/^(\d+)/);
    return ft ? +ft[1] : 0;
}

let _promesse = null;
export function chargerParachutage() {
    _promesse ??= chargerJson('data/parachutage.json', { signal: AbortSignal.timeout(15000) })
        .then((d) => (Array.isArray(d?.items) ? d : { items: [] }))
        .catch((e) => { _promesse = null; throw e; });
    return _promesse;
}
