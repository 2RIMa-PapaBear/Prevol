// Fréquences radio lues dans l'en-tête d'une carte VAC du SIA (Atlas VAC du paquet eAIP, data/vac-sia).
// Le bloc est en haut à gauche de la première page :
//     APP : NIL
//     TWR : NIL
//     A/A : 123.500
// C'est la seule publication AIRAC qui donne la fréquence d'un terrain en auto-information sur la
// fréquence commune : l'export XML et le fichier AIXM n'ont aucune entrée radio pour ces terrains.

// Bande VHF aéronautique des communications : les fréquences de radionavigation (ILS, VOR) restent dehors.
const VHF_MIN = 117.975, VHF_MAX = 137;
// Une fréquence peut finir une phrase (« GND (SOL) : 122.130. Absence ATS… ») : ce point n'en fait pas partie.
// Quelques cartes écrivent « 123.5 » pour 123.500.
const RE_FREQ = /(?<![\d.])(1[1-3]\d\.\d{1,3})(?!\d|\.\d)/g;

const ETIQUETTE = [
    'Absence (?:ATS|AFIS)(?: de jour| daytime)?(?:\\s*:?\\s*A\\/A)?',
    '(?:Contact obligatoire sur RAI \\/ Compulsory contact on )?RAI',
    'ATIS(?:\\s*\\/\\s*[VS])?(?: [A-Z]{4,})?',
    'APP\\s*\\/\\s*TWR', 'TWR\\s*\\/\\s*AFIS',
    'GND(?:\\s*\\(SOL\\s*\\))?', 'DELIVERY(?:\\s*\\(PREVOL\\))?',
    'MIL ALAT', 'TOULON TRANSIT',
    'FIS', 'APP', 'TWR', 'AFIS', 'A\\/A',
].join('|');
// Une étiquette ouvre une ligne, ou suit un point, un tiret, un chiffre, une parenthèse ou un double
// espace ; elle est suivie de « : », d'une fréquence ou d'une parenthèse.
const RE_ETIQUETTE = new RegExp(`(^\\s*|[.\\d)\\-]\\s+|\\s{2,})(${ETIQUETTE})(?=\\s*:|\\s+[\\d(])`, 'gi');

// Cartes dont l'en-tête n'est pas lisible par programme : fréquences lues à l'œil sur l'image de la carte.
// `vac` est l'empreinte du PDF lu ; une carte rééditée n'a plus la même, et la lecture est alors à refaire.
export const LECTURES_A_LA_MAIN = {
    // « APP : NIL · TWR : NIL · A/A : 123.500 », carte du 24 MAR 22 lue le 14/11/2026.
    LFQH: { vac: '9b8560fd4c85575a', freqs: [{ type: 'A/A', name: '', value: '123.500', rem: '' }] },
};

function typeDe(etiquette) {
    const e = etiquette.toUpperCase().replace(/\s+/g, ' ');
    if (e.startsWith('ABSENCE')) return 'A/A';
    if (e.includes('RAI')) return 'RAI';
    if (e.startsWith('ATIS')) return 'ATIS';
    if (e.startsWith('GND')) return 'GND';
    if (e.startsWith('DELIVERY')) return 'DEL';
    if (e.replace(/ /g, '') === 'APP/TWR') return 'TWR';
    if (e.replace(/ /g, '') === 'TWR/AFIS') return 'AFIS';
    return e;
}

// Lignes de l'en-tête : textes horizontaux de la colonne de gauche, regroupés par hauteur, depuis la
// première ligne étiquetée jusqu'au premier grand blanc (le bloc est compact, la carte commence dessous).
// `textes` : sortie de lirePage (js/vac-georef.js), `H` : hauteur de la page.
export function lignesEntete(textes, H) {
    const lignes = [];
    for (const t of [...textes].filter(t => t.rot === 0 && t.y > 55 && t.y < 0.32 * H && t.x < 300).sort((a, b) => a.y - b.y || a.x - b.x)) {
        const l = lignes.find(l => Math.abs(l.y - t.y) < 0.5 * t.h);
        if (l) l.items.push(t); else lignes.push({ y: t.y, items: [t] });
    }
    const colonne = lignes
        .map(l => ({ y: l.y, x: Math.min(...l.items.map(i => i.x)), s: l.items.sort((a, b) => a.x - b.x).map(i => i.s).join('  ') }))
        .filter(l => l.x < 70);
    const debut = colonne.findIndex(l => { RE_ETIQUETTE.lastIndex = 0; return RE_ETIQUETTE.test(l.s); });
    if (debut < 0) return [];
    const bloc = [colonne[debut]];
    for (let i = debut + 1; i < colonne.length; i++) {
        if (colonne[i].y - bloc[bloc.length - 1].y > 16) break;
        bloc.push(colonne[i]);
    }
    return bloc.map(l => l.s);
}

// Texte des lignes d'en-tête → [{ type, name, value, rem }], dans l'ordre de la carte, sans doublon.
export function frequencesEntete(lignes) {
    // Une ligne sans étiquette prolonge la précédente (liste de fréquences ou second organisme d'approche).
    const texte = (lignes || []).map(l => String(l).replace(/\s+$/, '')).join('\n');
    const coupes = [];
    let debut = 0;
    for (const l of texte.split('\n')) {
        RE_ETIQUETTE.lastIndex = 0;
        let m;
        while ((m = RE_ETIQUETTE.exec(l))) {
            coupes.push({
                type: typeDe(m[2]),
                absence: (m[2].match(/^absence (ATS|AFIS)/i) || [])[1]?.toUpperCase() || null,
                // `a` : début de l'étiquette (fin du segment précédent) ; `de` : début de son contenu.
                a: debut + m.index + m[1].length, de: debut + m.index + m[0].length,
            });
        }
        debut += l.length + 1;
    }
    const out = [];
    coupes.forEach((c, i) => {
        const corps = texte.slice(c.de, i + 1 < coupes.length ? coupes[i + 1].a : texte.length).replace(/\n/g, ' ');
        let nom = '', curseur = 0, m;
        RE_FREQ.lastIndex = 0;
        while ((m = RE_FREQ.exec(corps))) {
            const v = Number(m[1]);
            const entre = corps.slice(curseur, m.index);
            curseur = m.index + m[0].length;
            if (v < VHF_MIN || v > VHF_MAX) continue;
            // Nom de l'organisme : mots placés devant la fréquence (« NANTES Approche/Approach »).
            let n = entre;
            for (let avant = null; avant !== n;) { avant = n; n = n.replace(/\([^()]*\)/g, ' '); }
            n = n.replace(/[()]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s:.\/\-–]+|[\s:.\/\-–]+$/g, '');
            if (/[A-Za-zÀ-ÿ]{3}/.test(n) && !/^(A\/A|FR seulement|only|voir|see)\b/i.test(n)) nom = n;
            // Remarque : parenthèse collée derrière la fréquence, « (s) », « (FR seulement / only) ».
            const apres = corps.slice(curseur).match(/^\)?\s*\(([^)]{1,40})\)/);
            const fr = /FR seulement/i.test(apres?.[1] || '') || /^\)?\s*FR seulement/i.test(corps.slice(curseur));
            const rem = [c.absence ? `Absence ${c.absence}` : null, fr ? 'FR seulement/only' : (apres ? apres[1].replace(/\s+/g, ' ').trim() : null)].filter(Boolean).join(' · ');
            const value = v.toFixed(3);
            if (!out.some(f => f.type === c.type && f.value === value)) out.push({ type: c.type, name: nom, value, rem });
        }
    });
    return out;
}
