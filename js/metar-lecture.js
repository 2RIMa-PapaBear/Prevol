import { parseVisiToMeters, parseWindGroupToKt, parseDirectionalMinVisi, getCeiling, parseRvr, parseMetarQnhOat } from './metar.js';

const NB = '\u00A0';
const milliers = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, NB);
const pluriel = (n, mot) => `${n}${NB}${mot}${n > 1 ? 's' : ''}`;
const signe = (n) => String(n).replace('-', '−');
const trois = (n) => String(n).padStart(3, '0');

const PHENOMENES = {
    RA: ['pluie', 'f'], SN: ['neige', 'f'], DZ: ['bruine', 'f'], GR: ['grêle', 'f'], GS: ['grésil ou petite grêle', 'm'],
    SG: ['neige en grains', 'f'], PL: ['granules de glace', 'mp'], IC: ['cristaux de glace', 'mp'], UP: ['précipitation non identifiée par la station automatique', 'f'],
    BR: ['brume'], FG: ['brouillard'], HZ: ['brume sèche'], FU: ['fumée'], VA: ['cendres volcaniques'], DU: ['poussière'],
    SA: ['sable'], SQ: ['grain'], PO: ['tourbillons de poussière'], FC: ['trombe'], SS: ['tempête de sable'], DS: ['tempête de poussière'],
};
const TEMPS = /^(\+|-|VC|RE)?(MI|BC|PR|DR|BL|SH|TS|FZ)?((?:RA|SN|DZ|GR|GS|SG|PL|IC|UP|BR|FG|HZ|FU|VA|DU|SA|SQ|PO|FC|SS|DS)*)$/;
const FR = {
    octas: { FEW: 'Nuages peu nombreux (1 à 2 octas)', SCT: 'Nuages épars (3 à 4 octas)', BKN: 'Nuages fragmentés (5 à 7 octas)', OVC: 'Ciel couvert (8 octas)' },
    cap: { N: 'le nord', NE: 'le nord-est', E: "l'est", SE: 'le sud-est', S: 'le sud', SW: 'le sud-ouest', W: "l'ouest", NW: 'le nord-ouest' },
    fixes: {
    METAR: "Message d'observation régulière", SPECI: 'Observation spéciale, publiée entre deux METAR', COR: 'Message corrigé',
    AUTO: 'Observation automatique, sans intervention humaine', NIL: "Message manquant : pas d'observation à cette heure",
    CAVOK: 'Visibilité de 10 km ou plus, aucun nuage sous 5 000 ft (ou sous l\'altitude minimale de secteur si elle est plus élevée), ni cumulonimbus ni cumulus bourgeonnant, aucun temps significatif',
    NSC: 'Aucun nuage significatif', NCD: 'Aucun nuage détecté par la station automatique', SKC: 'Ciel clair', CLR: 'Aucun nuage détecté par la station automatique',
    NSW: 'Fin du temps significatif', NOSIG: 'Aucun changement significatif attendu dans les deux heures',
    BECMG: 'Évolution durable attendue vers ce qui suit', TEMPO: 'Par moments, pendant moins d\'une heure à chaque fois',
    '//': 'Temps présent non mesuré par la station automatique', '////': 'Visibilité non mesurée', '//////': 'Nuages non mesurés',
    '/////KT': 'Vent non mesuré',
    },
    heure: (hhmm) => `${+hhmm.slice(0, 2)} h ${hhmm.slice(2)} UTC`,
    distance: (m) => m >= 10000 ? '10 km ou plus' : m >= 5000 && m % 1000 === 0 ? `${m / 1000} km` : `${milliers(m)} m`,
    temps: tempsFr,
    baseInconnue: ', hauteur non mesurée', baseRas: ' à moins de 100 ft', base: (ft) => ` à ${milliers(ft)} ft`,
    cb: ', des cumulonimbus : nuages d\'orage', tcu: ', des cumulus bourgeonnants',
    vv: (ft) => `Ciel invisible, visibilité verticale ${ft == null ? 'non mesurée' : `de ${milliers(ft)} ft`}`,
    convectif: (cb) => `${cb ? 'Cumulonimbus' : 'Cumulus bourgeonnants'} détectés, quantité et hauteur non mesurées`,
    ventCalme: 'Vent calme',
    vent: (w) => `Vent ${w.variable ? 'de direction variable' : `du ${trois(w.dir)}°`} à ${pluriel(w.speed, 'nœud')}${w.gust != null ? `, rafales à ${pluriel(w.gust, 'nœud')}` : ''}${w.varFrom != null ? `, direction variable entre ${trois(w.varFrom)}° et ${trois(w.varTo)}°` : ''}`,
    rvr(r) {
        const une = r.minM === r.maxM;
        const seuil = une && r.lessThan ? 'inférieure à ' : une && r.moreThan ? 'supérieure à ' : 'de ';
        const suite = { U: ', en hausse', D: ', en baisse', N: ', stable' }[r.trend] || '';
        return `Portée visuelle de piste ${r.rwy} : ${une ? seuil + milliers(r.minM) : `entre ${milliers(r.minM)} et ${milliers(r.maxM)}`} m${suite}`;
    },
    observation: (jour, h) => `Observation du ${jour} à ${h}`,
    visi: (m, ndv) => `Visibilité ${m === 9999 ? 'de 10 km ou plus' : m === 0 ? 'inférieure à 50 m' : `de ${FR.distance(m)}`}${ndv ? ', sans mesure par direction' : ''}`,
    visiReduite: (m, dir) => `Visibilité réduite à ${FR.distance(m)} vers ${FR.cap[dir]}`,
    visiMilles: (m) => `Visibilité de ${milliers(m)} m environ (donnée en milles terrestres)`,
    etatPiste: 'État de la piste (dépôts et freinage)',
    temperature: (t, rosee) => `Température ${signe(t)} °C, point de rosée ${rosee == null ? 'non mesuré' : `${signe(rosee)} °C`}`,
    qnh: (qnh, pouces) => `QNH ${qnh} hPa${pouces ? ` (${pouces.replace('.', ',')} pouces de mercure)` : ''}`,
    echeance: (code, h) => `${{ FM: 'À partir de', TL: "Jusqu'à", AT: 'À' }[code]} ${h}`,
    cisaillement: (piste) => piste ? `Cisaillement de vent, piste ${piste}` : 'Cisaillement de vent sur toutes les pistes',
    icao: "Code OACI de l'aérodrome", inconnu: 'Groupe non reconnu par ce décodeur', remarques: 'Remarques nationales, non décodées ici',
    plafondInconnu: 'Plafond : signalé, hauteur non mesurée', plafondCavok: 'Plafond : aucun nuage sous 5 000 ft',
    plafond: (ft) => `Plafond : ${ft === 0 ? 'moins de 100 ft' : `${milliers(ft)} ft`} au-dessus de l'aérodrome`,
    plafondAucun: 'Plafond : aucune couche fragmentée ou couverte signalée',
    ecart: (n) => `Écart entre température et point de rosée : ${n} °C${n <= 3 ? ", l'air est presque saturé" : ''}`,
};
let T = FR;

function accord(force, genre, pluriels) {
    if (force === 'faible') return pluriels ? 'faibles' : 'faible';
    return force + (genre === 'f' ? 'e' : '') + (pluriels ? 's' : '');
}

export function lireTemps(code, textes = FR) {
    const m = String(code || '').match(TEMPS);
    if (!m || (!m[2] && !m[3])) return null;
    const [, prefixe = '', descripteur = ''] = m;
    const codes = m[3].match(/../g) || [];
    if (!codes.length && descripteur !== 'TS' && !(prefixe === 'VC' && descripteur === 'SH')) return null;
    const texte = textes.temps(prefixe, descripteur, codes);
    return texte[0].toUpperCase() + texte.slice(1);
}

function tempsFr(prefixe, descripteur, codes) {
    if (prefixe === '+' && codes.join('') === 'FC') return 'Tornade ou trombe marine';
    const precipitations = codes.filter(c => PHENOMENES[c].length > 1);
    const autres = codes.filter(c => PHENOMENES[c].length === 1).map(c => PHENOMENES[c][0]);
    const force = prefixe === '-' ? 'faible' : prefixe === '+' ? 'fort' : prefixe ? '' : 'modéré';
    const noms = precipitations.map(c => PHENOMENES[c][0]).join(' et ');
    const feminin = precipitations.every(c => PHENOMENES[c][1] === 'f');
    const pluriels = precipitations.length > 1 || PHENOMENES[precipitations[0]]?.[1] === 'mp';
    const adjectif = force && precipitations.length ? ` ${accord(force, feminin ? 'f' : 'm', pluriels)}` : '';
    let texte;
    if (descripteur === 'TS') texte = noms ? `orage avec ${noms}${adjectif}` : prefixe === 'VC' ? 'orage' : 'orage sans précipitation au sol';
    else if (descripteur === 'SH') texte = noms ? `averses de ${noms}${force ? ` ${accord(force, 'f', true)}` : ''}` : 'averses';
    else if (descripteur === 'FZ') texte = codes.join('') === 'FG' ? 'brouillard givrant' : `${noms}${adjectif} qui gèle au contact`;
    else if (descripteur === 'MI') texte = `${autres.join(' et ')} mince, au ras du sol`;
    else if (descripteur === 'BC') texte = `bancs de ${autres.join(' et ')}`;
    else if (descripteur === 'PR') texte = `${autres.join(' et ')} sur une partie de l'aérodrome`;
    else if (descripteur === 'DR' || descripteur === 'BL') texte = `${[...precipitations.map(c => PHENOMENES[c][0]), ...autres].join(' et ')} soulevée par le vent, ${descripteur === 'DR' ? 'à moins de 2 m du sol' : 'à 2 m du sol ou plus'}`;
    else texte = [noms && noms + adjectif, ...autres].filter(Boolean).join(', ');
    if (descripteur === 'SH' || descripteur === 'TS') texte += autres.length ? `, ${autres.join(', ')}` : '';
    if (prefixe === 'VC') texte += ' au voisinage du terrain, pas sur le terrain';
    if (prefixe === 'RE') texte = `depuis la dernière observation : ${texte} (terminé ou affaibli)`;
    return texte;
}

function lireNuages(g) {
    let m = g.match(/^(FEW|SCT|BKN|OVC)(\d{3}|\/\/\/)(CB|TCU|\/\/\/)?$/);
    if (m) {
        const base = m[2] === '///' ? T.baseInconnue : +m[2] === 0 ? T.baseRas : T.base(+m[2] * 100);
        const type = m[3] === 'CB' ? T.cb : m[3] === 'TCU' ? T.tcu : '';
        return T.octas[m[1]] + base + type;
    }
    m = g.match(/^VV(\d{3}|\/\/\/)$/);
    if (m) return T.vv(m[1] === '///' ? null : +m[1] * 100);
    m = g.match(/^\/{3}(?:\/{3})?(CB|TCU)$/);
    if (m) return T.convectif(m[1] === 'CB');
    return null;
}

function lireVent(g) {
    const w = parseWindGroupToKt(g);
    if (!w) return null;
    if (!w.variable && w.speed === 0 && w.gust == null) return T.ventCalme;
    return T.vent(w);
}

function lirePiste(g) {
    const r = parseRvr(g)[0];
    if (!r) return null;
    return T.rvr(r);
}

function lireGroupe(g, tendance) {
    if (T.fixes[g]) return T.fixes[g];
    let m = g.match(/^(\d{2})(\d{2})(\d{2})Z$/);
    if (m) return +m[1] >= 1 && +m[1] <= 31 && +m[2] < 24 && +m[3] < 60 ? T.observation(+m[1], T.heure(m[2] + m[3])) : null;
    if (/(KT|MPS|KMH)( |$)/.test(g)) return lireVent(g);
    m = g.match(/^(\d{4})(NDV)?$/);
    if (m) return T.visi(+m[1], Boolean(m[2]));
    if (/^\d{4}(N|NE|E|SE|S|SW|W|NW)$/.test(g)) {
        const d = parseDirectionalMinVisi(`9999 ${g}`);
        return T.visiReduite(d.m, d.dir);
    }
    if (/^[PM]?[\d /]+SM$/.test(g)) return T.visiMilles(parseVisiToMeters(g));
    if (/^R\d{2}[LRC]?\/(?:[0-9/]{6}|CLRD.*)$/.test(g)) return T.etatPiste;
    if (/^R\d{2}[LRC]?\//.test(g)) return lirePiste(g);
    const nuages = lireNuages(g);
    if (nuages) return nuages;
    m = g.match(/^(M?\d{2})\/(M?\d{2}|\/\/)?$/);
    if (m) {
        const t = parseMetarQnhOat(` ${g}`).oat;
        const rosee = m[2] && m[2] !== '//' ? parseMetarQnhOat(` ${m[2]}/`).oat : null;
        return T.temperature(t, rosee);
    }
    if (/^[QA]\d{4}$/.test(g)) {
        const { qnh } = parseMetarQnhOat(g);
        return T.qnh(qnh, g[0] === 'A' ? `${g.slice(1, 3)}.${g.slice(3)}` : null);
    }
    m = tendance && g.match(/^(FM|TL|AT)(\d{4})$/);
    if (m) return T.echeance(m[1], T.heure(m[2]));
    if (/^WS( |$)/.test(g)) return T.cisaillement(/ALL RWY/.test(g) ? null : g.replace(/^WS R(WY)?/, ''));
    return lireTemps(g, T);
}

function regrouper(texte) {
    return texte
        .replace(/((?:KT|MPS|KMH)) (\d{3}V\d{3})(?= |$)/g, '$1_$2')
        .replace(/(^| )(\d) (\d\/\d+SM)(?= |$)/g, '$1$2_$3')
        .replace(/(^| )WS ALL RWY(?= |$)/g, '$1WS_ALL_RWY')
        .replace(/(^| )WS (R(?:WY)?\d{2}[LRC]?)(?= |$)/g, '$1WS_$2')
        .split(' ').map(g => g.replace(/_/g, ' '));
}

export function lireMetar(brut, textes = FR) {
    T = textes;
    const texte = String(brut || '').toUpperCase().split('=').find(t => t.trim())?.replace(/\s+/g, ' ').trim() || '';
    if (!texte) return { ok: false, motif: 'vide', groupes: [] };
    if (/^TAF\b/.test(texte) || /^(?:AMD |COR )?[A-Z][A-Z0-9]{3} \d{6}Z \d{4}\/\d{4}\b/.test(texte)) return { ok: false, motif: 'taf', groupes: [] };
    const tete = texte.match(/^(?:(?:METAR|SPECI) )?(?:COR )?([A-Z][A-Z0-9]{3}) (?=\d{6}Z\b)/);
    if (!tete) return { ok: false, motif: 'illisible', groupes: [] };
    const icao = tete[1];
    const [corps, ...remarques] = texte.split(/ RMK\b/);
    const groupes = [];
    let tendance = false, icaoVu = false;
    for (const code of regrouper(corps)) {
        if (!icaoVu && code === icao) { icaoVu = true; groupes.push({ code, sens: T.icao, tendance: false }); continue; }
        if (/^(NOSIG|BECMG|TEMPO)$/.test(code)) tendance = true;
        const sens = lireGroupe(code, tendance);
        groupes.push({ code, sens: sens ?? T.inconnu, inconnu: sens == null, tendance });
    }
    if (remarques.length) groupes.push({ code: 'RMK', sens: T.remarques, tendance: false });
    return { ok: true, icao, groupes, bilan: bilan(groupes) };
}

function bilan(groupes) {
    const observation = groupes.filter(g => !g.tendance && !g.inconnu && g.code !== 'RMK').map(g => g.code);
    const ciel = observation.filter(c => /^(FEW|SCT|BKN|OVC|VV|NSC|NCD|SKC|CLR|CAVOK)/.test(c)).join(' ');
    const lignes = [];
    const plafond = getCeiling(ciel);
    if (plafond < 999 && !/VV\/\/\//.test(ciel)) lignes.push(T.plafond(plafond * 100));
    else if (/(BKN|OVC|VV)\/\/\//.test(ciel)) lignes.push(T.plafondInconnu);
    else if (ciel.includes('CAVOK')) lignes.push(T.plafondCavok);
    else if (ciel) lignes.push(T.plafondAucun);
    const t = observation.find(c => /^M?\d{2}\/M?\d{2}$/.test(c));
    if (t) {
        const [temp, rosee] = t.split('/').map(v => parseMetarQnhOat(` ${v}/`).oat);
        lignes.push(T.ecart(temp - rosee));
    }
    return lignes;
}
