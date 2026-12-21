import { lireMetar } from './metar-lecture.js';

const anglais = document.documentElement.lang === 'en';
const textes = anglais ? import('./metar-lecture-en.js').then(m => m.EN) : undefined;
const MOTIFS = anglais ? {
    vide: 'The box is empty: paste a METAR, for example the one for the airfield you are going to.',
    taf: 'This message is a TAF, a forecast. This decoder reads METAR and SPECI messages.',
    illisible: 'This text does not look like a METAR. It must start with the aerodrome code and the time, for example "LFPB 201330Z".',
} : {
    vide: 'Le champ est vide : collez un METAR, par exemple celui du terrain où vous allez.',
    taf: 'Ce message est un TAF, une prévision. Ce décodeur lit les METAR et les SPECI.',
    illisible: "Ce texte ne ressemble pas à un METAR. Il doit commencer par le code de l'aérodrome et l'heure, par exemple « LFPB 201330Z ».",
};
const champ = document.getElementById('decodeur-metar');
const table = document.getElementById('decodeur-table');
const notes = document.getElementById('decodeur-notes');
const lien = document.getElementById('decodeur-jour');

function noeud(balise, texte, classe) {
    const n = document.createElement(balise);
    n.textContent = texte;
    if (classe) n.className = classe;
    return n;
}

async function afficher() {
    const r = lireMetar(champ.value, await textes);
    const corps = table.tBodies[0];
    corps.replaceChildren();
    table.hidden = !r.ok;
    if (!r.ok) { notes.replaceChildren(noeud('p', MOTIFS[r.motif], 'decodeur-erreur')); return; }
    for (const g of r.groupes) {
        const ligne = corps.insertRow();
        if (g.inconnu) ligne.className = 'inconnu';
        ligne.append(noeud('td', g.code), noeud('td', g.sens));
    }
    notes.replaceChildren(...r.bilan.map(l => noeud('p', l)));
    const url = new URL(lien.href);
    url.searchParams.set('icao', r.icao);
    lien.href = url.href;
    lien.textContent = anglais ? `See today's METAR at ${r.icao}` : `Voir le METAR du jour à ${r.icao}`;
}

document.getElementById('decodeur-form').addEventListener('submit', (e) => { e.preventDefault(); afficher(); });
