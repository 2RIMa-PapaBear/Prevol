// Gabarit commun des étiquettes de la carte (modèle : étiquette des zones SIV) :
// pastille et type dans la couleur de l'objet, nom en gras, lignes, bloc teinté, note, boutons.
// Le contenu est déjà échappé par l'appelant (HTML de confiance).
export const CLASSE_POPUP = 'agglo-popup';

export function etiquetteHtml({ couleur = '#64748B', type = '', nom = '', sousNom = '', lignes = [], bloc = '', blocNote = '', brut = '', note = '', boutons = [], corps = '' }) {
    const l = lignes.filter(Boolean);
    const b = boutons.filter(Boolean);
    return `<div class="agglo-pop zone-pop" style="--zone-c:${couleur};">
        ${type ? `<div class="agglo-pop-head"><span class="zone-pop-sw"></span>${type}</div>` : ''}
        ${nom ? `<div class="agglo-pop-name">${nom}${sousNom ? ` <span class="zone-pop-sub">${sousNom}</span>` : ''}</div>` : ''}
        ${l.map(x => (Array.isArray(x)
            ? `<div class="agglo-pop-row zone-pop-kv"><span>${x[0]}</span><b>${x[1]}</b></div>`
            : `<div class="agglo-pop-row">${x}</div>`)).join('')}
        ${bloc ? `<div class="agglo-pop-alt">${bloc}${blocNote ? `<span>${blocNote}</span>` : ''}</div>` : ''}
        ${brut ? `<pre class="zone-pop-raw">${brut}</pre>` : ''}
        ${corps}
        ${note ? `<div class="agglo-pop-note">${note}</div>` : ''}
        ${b.length ? `<div class="agglo-pop-actions">${b.join('')}</div>` : ''}
    </div>`;
}

// Bouton d'étiquette : `classe` garde les classes métier (délégation des clics), `principal` = bouton bleu
export function boutonEtiquette(libelle, { classe = '', principal = false, attrs = '', titre = '' } = {}) {
    return `<button type="button" class="agglo-btn${principal ? ' agglo-btn-climb' : ''}${classe ? ' ' + classe : ''}"${titre ? ` title="${titre}"` : ''}${attrs ? ' ' + attrs : ''}>${libelle}</button>`;
}
