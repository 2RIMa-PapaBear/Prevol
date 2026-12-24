const MOIS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const SIA = 'https://www.sia.aviation-civile.gouv.fr/media/dvd';
export const MAX_DISPARUES = 10;
export const MAX_AJOUTS = 0.01;
export const TOLERANCE_PT = 1;

export function urlCarteVac(airac, code) {
    const [a, m, j] = airac.split('-');
    return `${SIA}/eAIP_${j}_${MOIS[Number(m) - 1]}_${a}/Atlas-VAC/PDF_AIPparSSection/VAC/AD/AD-2.${code}.pdf`;
}

export function editionVisee(enVigueur, baseXml, demandee = null) {
    if (demandee) return demandee;
    return baseXml && baseXml > enVigueur ? baseXml : enVigueur;
}

export function estPdfComplet(buf) {
    return buf.subarray(0, 4).toString('latin1') === '%PDF' && buf.subarray(-1100).toString('latin1').includes('%%EOF');
}

export function codesADemander(index, terrains) {
    return [...new Set([...index, ...terrains.map(t => t.code).filter(c => /^LF[A-Z0-9]{2}$/.test(c))])].sort();
}

const pause = (ms) => new Promise(r => setTimeout(r, ms));

export async function telechargerCarte(airac, code, { f = fetch, attendre = pause } = {}) {
    let statut = 'erreur';
    for (let essai = 0; essai < 3; essai++) {
        if (essai) await attendre(2000 * essai);
        try {
            const res = await f(urlCarteVac(airac, code), { signal: AbortSignal.timeout(60000) });
            statut = res.status;
            if (statut === 404) return { statut };
            if (statut !== 200) continue;
            const buf = Buffer.from(await res.arrayBuffer());
            if (estPdfComplet(buf)) return { statut, buf };
            statut = 'PDF incomplet';
        } catch (e) { statut = e.name; }
    }
    return { statut };
}

export async function telechargerCartes(airac, codes, { parallele = 6, surCarte, ...options } = {}) {
    const statuts = {}, file = [...codes];
    await Promise.all(Array.from({ length: parallele }, async () => {
        while (file.length) {
            const code = file.shift();
            const { statut, buf } = await telechargerCarte(airac, code, options);
            statuts[code] = statut;
            if (buf) surCarte(code, buf);
        }
    }));
    return statuts;
}

export function bilanCartes(index, statuts) {
    const recues = Object.keys(statuts).filter(c => statuts[c] === 200).sort();
    const erreurs = Object.keys(statuts).filter(c => statuts[c] !== 200 && statuts[c] !== 404).sort();
    const disparues = index.filter(c => statuts[c] === 404).sort();
    const nouvelles = recues.filter(c => !index.includes(c));
    let refus = null;
    if (!recues.length) refus = erreurs.length ? `aucune carte reçue du SIA (${statuts[erreurs[0]]})` : 'édition non publiée';
    else if (erreurs.length) refus = `cartes non reçues : ${erreurs.map(c => `${c} (${statuts[c]})`).join(', ')}`;
    else if (disparues.length > MAX_DISPARUES) refus = `${disparues.length} cartes absentes de l'édition`;
    return { recues, erreurs, disparues, nouvelles, refus };
}

const traces = (page) => [...page.segs.map(s => s.slice(0, 4)), ...page.courbes.map(c => c.pts.flat())];
const proches = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= TOLERANCE_PT);

export function memeDessin(avant, apres) {
    const a = traces(avant), exacts = new Map();
    for (const t of traces(apres)) {
        const cle = t.join(',');
        if (exacts.has(cle)) exacts.get(cle).push(t); else exacts.set(cle, [t]);
    }
    const perdus = a.filter(t => !exacts.get(t.join(','))?.pop());
    const ajoutes = [...exacts.values()].flat();
    const max = a.length * MAX_AJOUTS;
    if (!a.length || perdus.length > max) return false;
    for (const t of perdus) {
        const i = ajoutes.findIndex(n => proches(t, n));
        if (i < 0) return false;
        ajoutes.splice(i, 1);
    }
    return ajoutes.length <= max;
}

export function reporterMesures(item, ancienHash, nouveauHash) {
    let reportees = 0;
    for (const champ of ['ajustementM', 'calageSecours']) {
        if (item?.[champ]?.vacHash === ancienHash) { item[champ].vacHash = nouveauHash; reportees++; }
    }
    return reportees;
}
