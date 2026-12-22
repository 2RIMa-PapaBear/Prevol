const COLONNES = 6;
const FORMAT_ANCRES = /^(?:`[^`]+`:)?`[^`]+`(?: \+ (?:`[^`]+`:)?`[^`]+`)*$/;
const COMMENTAIRE = /(?<![^\s;,{}()[\]])\/\/.*$/gm;
const TITRE = /(?<![\w$.])(?:test|it|describe)\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;

const MOT = /[\p{L}\p{N}_$]/u;
const FIN_VALEUR = /[\p{L}\p{N}_$)\]]$/u;
const CALCUL_POURSUIVI = /^\s*(?:[*%+-]|\/(?![/*]))|^\.\d/;

const ECHAPPEMENT_REGEX = /\\[bBdDsSwW]/g;
const NOMBRE_ANCRE = /(?<![\p{L}\p{N}_$.])(?:\d[\d_]*(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?![\p{L}\p{N}_$]|\.\d)/gu;
const APRES_MOINS = /-\s*$/;
const NEGATIF = /(?:^|[([{,:;=<>?!&|+*/%]|\breturn)\s*-\s*$/;
const ESPACE = '[ \\u00a0\\u2009\\u202f]';
const NOMBRE_SEUIL = new RegExp([
    `\\bFL${ESPACE}?(?<niveau>\\d+)`,
    '(?<code>\\p{L}[\\p{L}\\d]*-?\\d[\\p{L}\\d]*)',
    '(?<moins>(?<![\\p{L}\\d)])[-\\u2212])?'
        + `(?<entier>\\d{1,3}(?:${ESPACE}\\d{3})+(?!\\d)|\\d+)(?:[.,](?<decimales>\\d+))?`
        + `(?:${ESPACE}*(?<unite>km|h|%)(?!\\p{L}))?`,
].join('|'), 'gu');

export function lireRegles(md) {
    const regles = [];
    for (const ligne of md.split(/\r?\n/)) {
        if (!/^\s*\|/.test(ligne) || /^\s*\|(?:\s*ID\s*\||[\s|:-]+$)/.test(ligne)) continue;
        const cellules = ligne.split(/(?<!\\)\|/).slice(1).map(c => c.trim().replaceAll('\\|', '|'));
        if (!cellules.at(-1)) cellules.pop();
        const [id, regle, seuil, ref, fichier, ancre] = cellules;
        if (cellules.length !== COLONNES || !/^R\d+$/.test(id)) {
            throw new Error(`regles.md, ligne ${id} : ${cellules.length} colonnes lues. Attendu : un numéro Rnn et ${COLONNES} colonnes, une barre verticale du texte écrite \\|.`);
        }
        if (!FORMAT_ANCRES.test(ancre)) {
            throw new Error(`regles.md, ligne ${id} : colonne « Ancre » illisible. Format : \`ancre\` + \`autre/fichier.js\`:\`ancre\`.`);
        }
        const ancres = ancre.slice(1, -1).split('` + `').map(a => {
            const [texte, autre = fichier] = a.split('`:`').reverse();
            return { fichier: autre, texte };
        });
        regles.push({ id, regle, seuil, ref, fichier, ancres });
    }
    return regles;
}

export function compterAncre(source, ancre) {
    const code = source.replace(COMMENTAIRE, '');
    const debutMot = MOT.test(ancre[0]), finMot = MOT.test(ancre.at(-1)), finValeur = FIN_VALEUR.test(ancre);
    let fois = 0;
    for (let i = code.indexOf(ancre); i >= 0; i = code.indexOf(ancre, i + 1)) {
        const avant = code[i - 1] ?? '', suite = code.slice(i + ancre.length);
        if (debutMot && (MOT.test(avant) || (avant === '.' && /\d/.test(ancre[0])))) continue;
        if ((finMot && MOT.test(suite[0] ?? '')) || (finValeur && CALCUL_POURSUIVI.test(suite))) continue;
        fois++;
    }
    return fois;
}

function nombresAncre(texte) {
    return [...texte.matchAll(NOMBRE_ANCRE)].map(m => {
        const avant = texte.slice(0, m.index);
        return {
            valeur: Number(m[0].replaceAll('_', '')), decimal: m[0].includes('.'),
            moins: APRES_MOINS.test(avant), negatif: NEGATIF.test(avant),
        };
    });
}

const egal = (a, b) => Math.abs(a - b) < 1e-9 * Math.max(1, b);
const valeurSeuil = ({ niveau, entier, decimales = 0 }) => Number(niveau ?? `${entier.replace(/\D/g, '')}.${decimales}`);
const memeNombre = (seuil, n) => egal(valeurSeuil(seuil), n.valeur);

function equivalent(seuil, n) {
    const v = valeurSeuil(seuil);
    if (seuil.niveau) return egal(v * 100, n.valeur);
    if (seuil.unite === 'km') return egal(v * 1000, n.valeur);
    if (seuil.unite === 'h') return egal(v * 60, n.valeur);
    return seuil.unite === '%' && n.decimal && (egal(v / 100, n.valeur) || egal(1 + v / 100, n.valeur));
}

export function seuilsManquants(seuil, textesAncres) {
    const textes = textesAncres.map(t => t.replace(ECHAPPEMENT_REGEX, ' '));
    const mots = textes.flatMap(t => t.match(/[\p{L}\p{N}_$-]+/gu) ?? []);
    const libres = textes.flatMap(nombresAncre);
    const absentSelon = (accepte) => ({ groups }) => {
        if (groups.code) return !mots.includes(groups.code);
        const i = libres.findIndex(n => (groups.moins ? n.moins : !n.negatif) && accepte(groups, n));
        if (i >= 0) libres.splice(i, 1);
        return i < 0;
    };
    return [...seuil.matchAll(NOMBRE_SEUIL)].filter(absentSelon(memeNombre)).filter(absentSelon(equivalent)).map(m => m[0]);
}

export function controlerRegle({ id, seuil, ref, ancres }, lire, exceptions = {}) {
    const defauts = [];
    for (const { fichier, texte } of ancres) {
        const fois = compterAncre(lire(fichier), texte);
        if (!fois) defauts.push(`${fichier} ne contient plus « ${texte} » : règle ${id} (${ref}) supprimée ou modifiée. Mettre à jour regles.md.`);
        if (fois > 1) defauts.push(`${fichier} contient ${fois} fois « ${texte} » : préciser l'ancre de la règle ${id} (${ref}).`);
    }
    const manquants = seuilsManquants(seuil, ancres.map(a => a.texte));
    if (!exceptions[id]) defauts.push(...manquants.map(m => `${id} (${ref}) : seuil « ${m} » absent des ancres. Ajouter l'ancre de la constante.`));
    else if (!manquants.length) defauts.push(`${id} : exception inutile, la retirer de SEUIL_NON_ANCRABLE.`);
    return defauts;
}

export function lireTitres(source) {
    return [...source.replace(COMMENTAIRE, '').matchAll(TITRE)].map(m => m[2]);
}

export function reglesNommees(titres) {
    return new Set(titres.flatMap(t => [...t.matchAll(/\[(R\d+)\]/g)].map(m => m[1])));
}

export function controlerTestsNommes(ids, nommees, sansTest, { derniere, longueur }) {
    return [
        ...ids.filter(id => !nommees.has(id) && !sansTest.includes(id)).map(id => `${id} : ajouter un test de calcul dont le titre porte [${id}]`),
        ...sansTest.filter(id => nommees.has(id)).map(id => `${id} : un test la nomme, la retirer de SANS_TEST_NOMME`),
        ...[...new Set([...sansTest, ...nommees])].filter(id => !ids.includes(id)).map(id => `${id} : absente de regles.md, mais citée par SANS_TEST_NOMME ou par un titre de test`),
        ...sansTest.filter(id => Number(id.slice(1)) > derniere).map(id => `${id} : règle nouvelle, écrire son test de calcul au lieu de l'inscrire dans SANS_TEST_NOMME`),
        ...(sansTest.length === longueur ? [] : [`SANS_TEST_NOMME : longueur ${sansTest.length} au lieu de ${longueur}. La liste ne peut que se réduire : écrire le test de la règle ajoutée, ou abaisser LISTE_FERMEE.longueur si une règle en est sortie.`]),
    ];
}
