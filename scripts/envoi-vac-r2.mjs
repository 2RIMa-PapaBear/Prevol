#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOM_MANIFESTE, empreinte, lireManifeste, aEnvoyer, nouveauManifeste } from './empreintes-cellules.mjs';
import { lireConfigR2, creerR2 } from './r2-s3.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DOSSIERS_VAC = ['data/vac-sia', 'data/vac-be'];
const DRY = process.argv.includes('--dry-run');
const MIRROR = process.argv.includes('--mirror');
const PARALLELE = 6;
const log = (m) => console.log(m);

export function ordreEnvoi(noms) {
    return [...noms].sort((a, b) => (a === 'index.json') - (b === 'index.json') || a.localeCompare(b));
}

export async function envoyerDossier(r2, root, dossier, { dry = false, mirror = false, journal = log } = {}) {
    const local = new Map();
    for (const f of fs.readdirSync(path.join(root, dossier))) {
        const p = path.join(root, dossier, f);
        if (!f.startsWith('.') && fs.statSync(p).isFile()) local.set(f, empreinte(f, fs.readFileSync(p)));
    }
    const distants = new Map((await r2.lister(`${dossier}/`))
        .map(o => [o.cle.slice(dossier.length + 1), o.taille])
        .filter(([n]) => n && !n.includes('/') && n !== NOM_MANIFESTE));
    const brut = await r2.lire(`${dossier}/${NOM_MANIFESTE}`);
    const manifeste = brut ? lireManifeste(brut.toString('utf8')) : null;
    const aFaire = ordreEnvoi(aEnvoyer(local, distants, manifeste));
    const orphelins = [...distants.keys()].filter(n => !local.has(n));
    journal(`${dossier} : ${local.size} locaux, ${aFaire.length} à envoyer` + (orphelins.length ? `, ${orphelins.length} orphelin(s)${mirror ? ' (suppression)' : ''}` : ''));
    if (dry) return { envoyes: 0, erreurs: 0 };
    const envoyes = new Set();
    let erreurs = 0;
    const pdf = aFaire.filter(n => n !== 'index.json');
    for (let i = 0; i < pdf.length; i += PARALLELE) {
        await Promise.all(pdf.slice(i, i + PARALLELE).map(async (n) => {
            try { await r2.envoyer(`${dossier}/${n}`, fs.readFileSync(path.join(root, dossier, n))); envoyes.add(n); } catch (e) {
                erreurs++;
                journal(`  ✗ ${n} : ${String(e.message).slice(0, 100)}`);
            }
        }));
    }
    if (aFaire.includes('index.json')) {
        if (erreurs) journal('  ✗ index.json non envoyé : des cartes n\'ont pas pu partir.');
        else {
            await r2.envoyer(`${dossier}/index.json`, fs.readFileSync(path.join(root, dossier, 'index.json')));
            envoyes.add('index.json');
        }
    }
    await r2.envoyer(`${dossier}/${NOM_MANIFESTE}`, Buffer.from(JSON.stringify(nouveauManifeste(local, manifeste, envoyes))));
    if (mirror) for (const n of orphelins) await r2.effacer(`${dossier}/${n}`);
    return { envoyes: envoyes.size, erreurs };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const config = lireConfigR2(ROOT);
    if (!config) {
        console.error('Clés R2 absentes : bloc « r2 » de deploy.config.json (compte, cle, secret, bucket)');
        console.error('ou R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY.');
        process.exit(2);
    }
    const r2 = creerR2(config);
    let erreurs = 0;
    for (const dossier of DOSSIERS_VAC) erreurs += (await envoyerDossier(r2, ROOT, dossier, { dry: DRY, mirror: MIRROR })).erreurs;
    log(erreurs ? `\nCARTES VAC : ${erreurs} en erreur — relancer la commande.` : '\nCartes VAC à jour sur R2.');
    process.exit(erreurs ? 1 : 0);
}
