#!/usr/bin/env node

import { pathToFileURL } from 'node:url';
import { SITE, envoie } from './annonce-discord.mjs';

export const ANNONCES = [
    {
        jour: '2027-03-01',
        titre: 'Ancienne adresse de Prévol : dernier mois pour transférer vos données',
        texte: [
            `Prévol a changé d'adresse : c'est maintenant ${SITE}`,
            'Si vous utilisiez l\'ancienne adresse Free et n\'avez pas encore transféré vos avions, favoris et vols, ouvrez-la une dernière fois **avant le 31 mars 2027**, sur chaque appareil et avec le même navigateur qu\'avant, puis suivez les indications.',
            'Après cette date, le transfert automatique ne sera plus possible.',
        ].join('\n\n'),
    },
];

const pourTous = (texte) => ({ content: `@everyone\n${texte}`, allowed_mentions: { parse: ['everyone'] } });

export const ESSAI = pourTous('Message d\'essai de Prévol : tout fonctionne, vous pouvez l\'ignorer.');

export const jourDeParis = (date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(date);

export function annonceDuJour(date, annonces = ANNONCES) {
    const a = annonces.find((x) => x.jour === jourDeParis(date));
    return a ? pourTous(`**${a.titre}**\n\n${a.texte}`) : null;
}

async function principal() {
    const essai = process.argv.find((a) => a.startsWith('--dry-run='))?.slice(10);
    const annonce = process.env.ESSAI === 'true' ? ESSAI : annonceDuJour(essai ? new Date(`${essai}T09:00:00Z`) : new Date());
    if (!annonce) { console.log('Aucune annonce prévue ce jour.'); return; }
    if (essai) { console.log(annonce.content); return; }
    if (!process.env.DISCORD_WEBHOOK_ON_EN_PARLE) throw new Error('secret DISCORD_WEBHOOK_ON_EN_PARLE absent');
    await envoie(process.env.DISCORD_WEBHOOK_ON_EN_PARLE, annonce);
    console.log('Message accepté par Discord.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    principal().catch((e) => {
        console.log(`::error::Annonce ponctuelle en échec : ${e.code === 'ERR_INVALID_URL' ? 'DISCORD_WEBHOOK_ON_EN_PARLE invalide' : e.message}`);
        process.exitCode = 1;
    });
}
