#!/usr/bin/env node


export const SITE = 'https://prevol-vfr.fr';
const MAX_LIGNE = 160;
const MAX_CORPS = 1800;
const RUBRIQUES = [
    { cle: 'nouveaute', titre: '✨ **Nouveautés**' },
    { cle: 'correction', titre: '🔧 **Corrections**' },
    { cle: 'guide', titre: '📖 **Guides**' },
];
const ALIAS = {
    nouveaute: 'nouveaute', nouveautes: 'nouveaute',
    correction: 'correction', corrections: 'correction',
    guide: 'guide', guides: 'guide',
    donnee: 'donnees', donnees: 'donnees',
};

export const coupe = (s, max) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
export const echappe = (s) => s.replace(/([\\*_~`|<>[\]])/g, '\\$1');
const sansAccent = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function lignesDuCommit(message) {
    const [sujet, ...corps] = message.trim().split(/\r?\n/);
    if (/^Nouveau guide\s*:/.test(sujet)) return [{ cle: 'guide', texte: sujet.trim() }];
    return corps.flatMap((l) => {
        const brut = l.match(/^(?:Discord|Annonce-hebdo)\s*:\s*(.+)$/i)?.[1].trim();
        if (!brut) return [];
        const type = brut.match(/^(\p{L}+)\s*:\s*(.+)$/u);
        const cle = type && ALIAS[sansAccent(type[1])];
        return [cle ? { cle, texte: type[2].trim() } : { cle: 'nouveaute', texte: brut }];
    });
}

export function lignesAnnoncees(messages) {
    const retirees = new Set(messages.flatMap(m => [...m.matchAll(/^Discord-retrait\s*:\s*(.+)$/gim)].map(r => r[1].trim())));
    return messages.flatMap(lignesDuCommit).filter(l => !retirees.has(l.texte));
}

// Lignes « Discord: » (ou « Annonce-hebdo: ») des commits, sauf les données,
// rangées en blocs par rubrique, dans la limite de `budget` caractères.
export function blocsNouveautes(messages, budget = MAX_CORPS) {
    const vues = new Set();
    const lignes = lignesAnnoncees(messages).filter(({ cle, texte }) => cle !== 'donnees' && !vues.has(texte) && vues.add(texte));
    const blocs = [];
    let taille = 0;
    let reste = 0;
    for (const { cle, titre } of RUBRIQUES) {
        const bloc = [];
        for (const l of lignes.filter(x => x.cle === cle)) {
            const puce = `- ${echappe(coupe(l.texte, MAX_LIGNE))}`;
            if (reste || taille + puce.length + titre.length > budget) { reste++; continue; }
            bloc.push(puce);
            taille += puce.length + 1;
        }
        if (bloc.length) { blocs.push([titre, ...bloc].join('\n')); taille += titre.length + 2; }
    }
    if (reste) blocs.push(`… et ${reste} autre${reste > 1 ? 's' : ''} changement${reste > 1 ? 's' : ''}`);
    return blocs;
}

export async function envoie(url, annonce, { fetchFn = fetch, attend = (ms) => new Promise(r => setTimeout(r, ms)) } = {}) {
    const cible = new URL(url);
    cible.searchParams.set('wait', 'true');
    for (let essai = 1; ; essai++) {
        const r = await fetchFn(cible, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(annonce),
            signal: AbortSignal.timeout(15000),
        });
        if (r.ok) return;
        const corps = await r.text();
        if (r.status !== 429 || essai === 3) throw new Error(`Discord répond ${r.status} : ${corps.slice(0, 200)}`);
        let delai = 5;
        try { delai = Math.min(Number(JSON.parse(corps).retry_after) || 5, 60); } catch {  }
        await attend(delai * 1000);
    }
}
