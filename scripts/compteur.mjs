#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cheminWrangler } from './outil-verrouille.mjs';
import { jourUtc, moisEcoules } from '../js/compteur-core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'prevol-sync-prod';
const REQUETE = 'SELECT type, debut, mode, n FROM compteur ORDER BY debut DESC; SELECT arrivee, mois, n FROM fidelite ORDER BY arrivee DESC, mois';
const ECARTS = [1, 2, 3, 4, 5, 6, 9, 12];
const SECTIONS = [['mois', 'Appareils actifs par mois', 13], ['semaine', 'Appareils actifs par semaine (lundi)', 8], ['jour', 'Appareils actifs par jour', 14]];

export function regrouper(lignes) {
    const sortie = { jour: [], semaine: [], mois: [] };
    const index = new Map();
    for (const l of lignes) {
        if (!sortie[l.type]) continue;
        const cle = `${l.type}|${l.debut}`;
        if (!index.has(cle)) {
            index.set(cle, { debut: l.debut, installee: 0, navigateur: 0, total: 0 });
            sortie[l.type].push(index.get(cle));
        }
        const p = index.get(cle);
        p[l.mode] += Number(l.n);
        p.total += Number(l.n);
    }
    for (const liste of Object.values(sortie)) liste.sort((a, b) => b.debut.localeCompare(a.debut));
    return sortie;
}

const dateLisible = (type, debut) => {
    const [a, m, j] = debut.split('-');
    return type === 'mois' ? `${m}/${a}` : `${j}/${m}/${a}`;
};

export function texteFidelite(lignes, aujourdhui) {
    const cohortes = new Map();
    for (const l of lignes) {
        if (!cohortes.has(l.arrivee)) cohortes.set(l.arrivee, new Map());
        cohortes.get(l.arrivee).set(moisEcoules(l.arrivee, l.mois), Number(l.n));
    }
    if (!cohortes.size) return '';
    const rangees = [...cohortes].sort(([a], [b]) => b.localeCompare(a)).slice(0, 13).map(([arrivee, parEcart]) => {
        const depart = parEcart.get(0) ?? 0;
        return dateLisible('mois', arrivee).padEnd(12) + String(depart).padStart(10) + ECARTS.map(e => {
            if (!depart || e > moisEcoules(arrivee, aujourdhui)) return '-'.padStart(9);
            return `${Math.round((parEcart.get(e) ?? 0) / depart * 100)} %`.padStart(9);
        }).join('');
    });
    return ['Fidélité : part des appareils encore actifs, par mois d\'arrivée',
        `${'Arrivés en'.padEnd(12)}${'Appareils'.padStart(10)}${ECARTS.map(e => `+${e} mois`.padStart(9)).join('')}`,
        ...rangees,
        'Le premier mois mesuré réunit les nouveaux et tous ceux qui utilisaient déjà Prévol.'].join('\n');
}

export function texteRapport(lignes, fidelite = [], aujourdhui = jourUtc(Date.now())) {
    const groupes = regrouper(lignes);
    if (!Object.values(groupes).some(l => l.length)) return 'Aucun appareil compté pour le moment.';
    const blocs = SECTIONS.map(([type, titre, max]) => [
        titre,
        `${'Période'.padEnd(12)}${'Total'.padStart(8)}${'Installée'.padStart(12)}${'Navigateur'.padStart(12)}`,
        ...groupes[type].slice(0, max).map(p => dateLisible(type, p.debut).padEnd(12)
            + String(p.total).padStart(8) + String(p.installee).padStart(12) + String(p.navigateur).padStart(12)),
    ].join('\n'));
    const suivi = texteFidelite(fidelite, aujourdhui);
    if (suivi) blocs.push(suivi);
    return `${blocs.join('\n\n')}\n\nLa période en cours est incomplète. Un pilote qui utilise deux appareils compte pour deux.`;
}

export function messageErreur(texte) {
    if (/no such table/i.test(texte)) {
        return 'La table du compteur n\'existe pas encore dans cette base. À créer une fois :\n'
            + `  node scripts/wrangler.mjs d1 execute ${BASE} --remote --file=serveur/sync-schema.sql`;
    }
    return `Lecture impossible : ${texte.trim().split('\n').slice(-5).join('\n')}`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const cible = process.argv.includes('--local') ? '--local' : '--remote';
    try {
        const sortie = execFileSync(process.execPath, [cheminWrangler(), 'd1', 'execute', BASE, cible, '--json', `--command=${REQUETE}`],
            { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 });
        const [totaux, fidelite] = JSON.parse(sortie);
        console.log(texteRapport(totaux.results, fidelite.results));
    } catch (e) {
        console.error(messageErreur(`${e.stdout ?? ''}\n${e.stderr ?? ''}`.trim() || String(e.message)));
        process.exit(1);
    }
}
