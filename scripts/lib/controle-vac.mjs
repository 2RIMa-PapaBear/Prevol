import { bilanCartes, urlCarteVac } from './maj-vac.mjs';

export const CODE_A_JOUR = 0;
export const CODE_ECART = 1;
export const CODE_INCOMPLET = 2;

export function comparerCartes({ index, statuts, modifiees, enVigueur }) {
    const b = bilanCartes(index.icacos, statuts);
    const editionFiable = b.recues.length > 0 && !/absentes/.test(b.refus || '');
    const disparues = editionFiable ? b.disparues : [];
    const enRetard = index.airac < enVigueur;
    const ecart = enRetard || modifiees.length + b.nouvelles.length + disparues.length > 0;
    return {
        airac: index.airac, enVigueur, enRetard, controlees: b.recues.length, modifiees: [...modifiees].sort(),
        nouvelles: b.nouvelles, disparues, refus: b.refus,
        code: ecart ? CODE_ECART : b.refus ? CODE_INCOMPLET : CODE_A_JOUR,
    };
}

export function rapportCartes(r, date) {
    const L = [`# Contrôle des cartes VAC — ${date}`, '',
        `Cartes de Prévol comparées à l'édition en ligne du SIA (AIRAC ${r.airac}) : ${r.controlees} contrôlées.`, ''];
    if (r.code === CODE_A_JOUR) L.push('Toutes les cartes sont identiques à celles du SIA.', '');
    if (r.enRetard) L.push(`**Cycle en retard :** l'AIRAC ${r.enVigueur} est en vigueur, les cartes de Prévol sont encore celles du ${r.airac}.`, '');
    const section = (titre, codes, ligne) => { if (codes.length) L.push(`## ${titre} (${codes.length})`, '', ...codes.map(ligne), ''); };
    const lien = (c) => `- [${c}](${urlCarteVac(r.airac, c)})`;
    section('Cartes modifiées par le SIA', r.modifiees, lien);
    section('Cartes absentes de Prévol', r.nouvelles, lien);
    section('Cartes retirées par le SIA', r.disparues, c => `- ${c}`);
    if (r.refus) L.push(`**Contrôle incomplet :** ${r.refus}.`, '');
    if (r.code === CODE_ECART) L.push(`Rien n'a été remplacé. Pour mettre les cartes à jour : \`npm run vac-sia${r.enRetard ? '' : ' -- --force'}\`, puis relire les changements avant la mise en ligne.`, '');
    return L.join('\n');
}
