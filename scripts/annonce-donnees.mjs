#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { SITE, blocsNouveautes, coupe, echappe, envoie, lignesDuCommit } from './annonce-discord.mjs';

const MAX_SUP = 8;
const MAX_SUJET = 130;
const MAX_CONTENU = 1750;
const FAMILLES = [
    [/^data\/freq-/, 'Fréquences'],
    [/^data\/(vac-sia|vac-be)\//, 'Cartes VAC'],
    [/^data\/(sia-airspaces|be-airspaces|airspaces\/)/, 'Espaces aériens'],
    [/^data\/(radio-points|sia-radio-layer|be-radio-layer)/, 'Balises et points de report VFR'],
    [/^data\/(airports|sia-airfields|sia-runways|be-runways)/, 'Terrains et pistes'],
    [/^data\/obstacles/, 'Obstacles'],
    [/^data\/itineraires-vfr/, 'Itinéraires VFR'],
    [/^data\/(parachutage|voltige|planeur|ballon|aeromodelisme)/, 'Activités (parachutage, voltige, planeur, ballon, aéromodélisme)'],
    [/^data\/(parcs-nationaux|reserves-naturelles|survol-reglemente)/, 'Parcs, réserves et survols réglementés'],
];

export function heureDeParis(cron, date = new Date()) {
    const heureUtc = cron.trim().split(/\s+/)[1];
    const paris = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), Number(heureUtc)));
    return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).format(paris).slice(0, 2) === '18';
}

export function memeContenu(avant, apres) {
    const nu = (t) => { const o = JSON.parse(t); if (o && typeof o === 'object') delete o.generatedAt; return JSON.stringify(o); };
    try { return nu(avant) === nu(apres); } catch { return avant === apres; }
}

export function composeDonnees({ date, fichiers, supAvant, supApres, lignes = [], messages = [] }) {
    const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
    const connus = new Set(supAvant.map(s => s.num));
    const nouveaux = supApres.filter(s => s.vfr && !connus.has(s.num));
    const familles = FAMILLES.filter(([re]) => fichiers.some(f => re.test(f))).map(([, nom]) => nom);
    const blocs = [];
    if (nouveaux.length) {
        const puces = nouveaux.slice(0, MAX_SUP).map(s => `- ${echappe(coupe(`${s.num} : ${s.subject}`, MAX_SUJET))}`);
        if (nouveaux.length > MAX_SUP) puces.push(`- … et ${nouveaux.length - MAX_SUP} de plus dans Prévol`);
        blocs.push(['⚠️ **Nouveaux SUP AIP concernant le VFR**', ...puces].join('\n'));
    }
    const maj = [...new Set([...familles, ...lignes.slice(0, 5).map(l => echappe(coupe(l, MAX_SUJET)))])];
    if (maj.length) blocs.push(['🗺️ **Données mises à jour**', ...maj.map(m => `- ${m}`)].join('\n'));
    const reste = MAX_CONTENU - blocs.reduce((n, b) => n + b.length + 2, 0);
    blocs.unshift(...blocsNouveautes(messages, Math.max(0, reste)));
    if (!blocs.length) blocs.push('Aucune nouveauté, aucun nouveau SUP AIP VFR ni changement de données cette semaine.');
    return {
        thread_name: `Prévol cette semaine – ${jour}`,
        content: `**Prévol cette semaine**\n\n${blocs.join('\n\n')}\n\nPour préparer un vol, la référence reste le SIA.\n${SITE}`,
        allowed_mentions: { parse: [] },
    };
}

async function principal() {
    if (process.env.CRON && !heureDeParis(process.env.CRON)) {
        console.log('Il n\'est pas 18 h à Paris pour ce créneau : l\'autre créneau envoie le fil.');
        return;
    }
    const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
    const lit = (ref, f) => { try { return git('show', `${ref}:${f}`); } catch { return ''; } };
    const avant = git('rev-list', '-1', '--before=7 days ago', 'HEAD').trim();
    if (!avant) throw new Error('aucun commit de plus de 7 jours dans l\'historique');
    const fichiers = git('diff', '--name-only', avant, 'HEAD', '--', 'data').split('\n').filter(Boolean)
        .filter(f => !f.endsWith('.json') || !memeContenu(lit(avant, f), lit('HEAD', f)));
    const sup = (ref) => JSON.parse(lit(ref, 'data/sup-sia.json')).items;
    const messages = git('log', '--format=%B%x00', `${avant}..HEAD`).split('\0').filter(m => m.trim());
    const lignes = messages.flatMap(lignesDuCommit).filter(l => l.cle === 'donnees').map(l => l.texte);
    const annonce = composeDonnees({ date: new Date(), fichiers, supAvant: sup(avant), supApres: sup('HEAD'), lignes, messages });
    if (process.argv.includes('--dry-run')) {
        console.log(`[${annonce.thread_name}]\n${annonce.content}`);
        return;
    }
    if (!process.env.DISCORD_WEBHOOK_URL) throw new Error('secret DISCORD_WEBHOOK_URL absent');
    await envoie(process.env.DISCORD_WEBHOOK_URL, annonce);
    console.log(`Fil envoyé : ${annonce.thread_name}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    principal().catch((e) => {
        console.log(`::error::Fil des données en échec : ${e.code === 'ERR_INVALID_URL' ? 'DISCORD_WEBHOOK_URL invalide' : e.message}`);
        process.exitCode = 1;
    });
}
