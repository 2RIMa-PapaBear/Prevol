import { state } from './core.js';

const ATTRIBUTS = ['title', 'aria-label', 'placeholder'];
const NOEUD_TEXTE = 3;
const suivis = new Map();
let ecoute = false;

function emplacements(racine) {
    const liste = [];
    const visiter = (n) => {
        if (n.nodeType === NOEUD_TEXTE) {
            const texte = n.nodeValue.trim();
            if (texte) liste.push({ cle: `texte|${texte}`, texte, ecrire: (v) => { n.nodeValue = n.nodeValue.replace(texte, () => v); } });
            return;
        }
        for (const a of ATTRIBUTS) {
            const texte = n.getAttribute?.(a);
            if (texte) liste.push({ cle: `${a}|${texte}`, texte, ecrire: (v) => n.setAttribute(a, v) });
        }
        for (const enfant of n.childNodes) visiter(enfant);
    };
    visiter(racine);
    return liste;
}

export function traduireTextes(el, avant, apres) {
    const cibles = emplacements(apres);
    const textes = new Map(emplacements(avant).map((e, i) => [e.cle, cibles[i]?.texte ?? e.texte]));
    for (const e of emplacements(el)) {
        const texte = textes.get(e.cle);
        if (texte != null && texte !== e.texte) e.ecrire(texte);
    }
}

function analyser(html) {
    const gabarit = document.createElement('template');
    gabarit.innerHTML = html;
    return gabarit.content;
}

function retraduire() {
    const isFr = state.lang === 'fr';
    for (const [el, suivi] of suivis) {
        if (!el.isConnected) { suivis.delete(el); continue; }
        if (suivi.isFr === isFr) continue;
        traduireTextes(el, analyser(suivi.gabarit(suivi.isFr)), analyser(suivi.gabarit(isFr)));
        suivi.isFr = isFr;
    }
}

export function surLangue(f) {
    if (typeof window !== 'undefined') window.addEventListener?.('lang-changed', f);
}

export function suivreLangue(el, gabarit) {
    if (!ecoute) { ecoute = true; surLangue(retraduire); }
    suivis.set(el, { gabarit, isFr: state.lang === 'fr' });
}

export function poserTraduit(el, gabarit) {
    el.innerHTML = gabarit(state.lang === 'fr');
    suivreLangue(el, gabarit);
}
