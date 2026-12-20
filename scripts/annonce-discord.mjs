#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const SITE = 'https://prevol-vfr.fr';
const MAX_LIGNES = 10;
const MAX_LIGNE = 170;
const MAX_CORPS = 1800;

function nettoie(sujet) {
    const s = sujet.replace(/\s*\(#\d+\)$/, '').trim();
    if (/^AIRAC\s*:/.test(s)) return 'Données aéronautiques officielles mises à jour';
    const court = s.length > MAX_LIGNE ? `${s.slice(0, MAX_LIGNE - 1).trimEnd()}…` : s;
    return court.replace(/([\\*_~`|<>[\]])/g, '\\$1');
}

export function composeAnnonce(version, sujets) {
    const lignes = [...new Set(sujets.filter(s => s.trim() && !s.startsWith('[deploy]')).map(nettoie))];
    const visibles = [];
    for (const l of lignes.slice(0, MAX_LIGNES)) {
        if (visibles.join('\n').length + l.length > MAX_CORPS) break;
        visibles.push(`- ${l}`);
    }
    const reste = lignes.length - visibles.length;
    if (reste > 0) visibles.push(`- … et ${reste} autre${reste > 1 ? 's' : ''} changement${reste > 1 ? 's' : ''}`);
    if (!visibles.length) visibles.push('- Améliorations internes');
    return {
        thread_name: `Prévol v${version}`,
        content: `**Prévol v${version} est en ligne**\n\n${visibles.join('\n')}\n\n${SITE}`,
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
    const sujets = git('log', '--no-merges', '--format=%s', plage).split('\n');
    const version = fs.readFileSync('index.html', 'utf8').match(/js\/app\.js\?v=([\d.]+)/)?.[1];
    if (!version) throw new Error('version introuvable dans index.html');
    const annonce = composeAnnonce(version, sujets);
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
