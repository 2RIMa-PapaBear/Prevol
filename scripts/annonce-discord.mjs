#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const SITE = 'https://prevol-vfr.fr';
const MAX_LIGNE = 160;
const MAX_CORPS = 1800;
const MAX_TITRE = 100;
const RUBRIQUES = [
    { cle: 'nouveaute', titre: '✨ **Nouveautés**' },
    { cle: 'correction', titre: '🔧 **Corrections**' },
    { cle: 'guide', titre: '📖 **Guides**' },
    { cle: 'donnees', titre: '🗺️ **Données**' },
];
const ALIAS = {
    nouveaute: 'nouveaute', nouveautes: 'nouveaute',
    correction: 'correction', corrections: 'correction',
    guide: 'guide', guides: 'guide',
    donnee: 'donnees', donnees: 'donnees',
};

const coupe = (s, max) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const echappe = (s) => s.replace(/([\\*_~`|<>[\]])/g, '\\$1');
const sansAccent = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function lignesDuCommit(message) {
    const [sujet, ...corps] = message.trim().split(/\r?\n/);
    if (/^Nouveau guide\s*:/.test(sujet)) return [{ cle: 'guide', texte: sujet.trim() }];
    if (/^(AIRAC|openAIP)\s*:/.test(sujet)) return [{ cle: 'donnees', texte: 'Données aéronautiques mises à jour' }];
    return corps.flatMap((l) => {
        const brut = l.match(/^Discord\s*:\s*(.+)$/i)?.[1].trim();
        if (!brut) return [];
        const type = brut.match(/^(\p{L}+)\s*:\s*(.+)$/u);
        const cle = type && ALIAS[sansAccent(type[1])];
        return [cle ? { cle, texte: type[2].trim() } : { cle: 'nouveaute', texte: brut }];
    });
}

export function composeAnnonce(version, messages) {
    const vues = new Set();
    const lignes = messages.flatMap(lignesDuCommit).filter(({ texte }) => !vues.has(texte) && vues.add(texte));
    if (!lignes.length) return null;
    const triees = RUBRIQUES.flatMap(({ cle }) => lignes.filter(l => l.cle === cle));
    const blocs = [];
    let taille = 0;
    let reste = 0;
    for (const { cle, titre } of RUBRIQUES) {
        const bloc = [];
        for (const l of triees.filter(x => x.cle === cle)) {
            const puce = `- ${echappe(coupe(l.texte, MAX_LIGNE))}`;
            if (reste || taille + puce.length + titre.length > MAX_CORPS) { reste++; continue; }
            bloc.push(puce);
            taille += puce.length + 1;
        }
        if (bloc.length) { blocs.push([titre, ...bloc].join('\n')); taille += titre.length + 2; }
    }
    if (reste) blocs.push(`… et ${reste} autre${reste > 1 ? 's' : ''} changement${reste > 1 ? 's' : ''}`);
    return {
        thread_name: coupe(`v${version} – ${triees[0].texte}`, MAX_TITRE),
        content: `**Prévol v${version} est en ligne**\n\n${blocs.join('\n\n')}\n\n${SITE}`,
        allowed_mentions: { parse: [] },
    };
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

async function principal() {
    const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
    const marqueur = process.env.MARQUEUR || 'HEAD';
    const precedent = git('log', '-1', '--grep=^\\[deploy\\]', '--format=%H', `${marqueur}^`);
    const plage = precedent ? `${precedent}..${marqueur}` : `${marqueur}^..${marqueur}`;
    const messages = git('log', '--format=%B%x00', plage).split('\0').filter(m => m.trim());
    const version = fs.readFileSync('index.html', 'utf8').match(/js\/app\.js\?v=([\d.]+)/)?.[1];
    if (!version) throw new Error('version introuvable dans index.html');
    const annonce = composeAnnonce(version, messages);
    if (!annonce) {
        console.log('Aucune ligne « Discord: » dans ce déploiement : pas de fil.');
        return;
    }
    if (process.argv.includes('--dry-run')) {
        console.log(`[${annonce.thread_name}]\n${annonce.content}`);
        return;
    }
    if (!process.env.DISCORD_WEBHOOK_URL) {
        console.log('::warning::Annonce Discord NON envoyée : secret DISCORD_WEBHOOK_URL absent.');
        return;
    }
    await envoie(process.env.DISCORD_WEBHOOK_URL, annonce);
    console.log(`Annonce envoyée : ${annonce.thread_name}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    principal().catch((e) => {
        console.log(`::warning::Annonce Discord en échec : ${e.code === 'ERR_INVALID_URL' ? 'DISCORD_WEBHOOK_URL invalide' : e.message}`);
        process.exitCode = 1;
    });
}
