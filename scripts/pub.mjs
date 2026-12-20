#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
import { toast, waitForDeploy } from './notify-deploy.mjs';

const args = process.argv.slice(2);
const msg = args.find(a => !a.startsWith('--')) || null;
const discord = args.filter(a => a.startsWith('--discord=')).map(a => `Discord: ${a.slice(10).trim()}`);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const log = (m) => console.log(m);

function git(gitArgs, opts = {}) {
    return execFileSync('git', gitArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).toString().trim();
}
const GIT_ENV = { ...process.env, PUB_WATCHER: '1' };
const gitPush = (rebaseFirst) => {
    if (!rebaseFirst) return git(['push', 'origin', BRANCH], { env: GIT_ENV });
    git(['pull', '--rebase', 'origin', BRANCH], { env: GIT_ENV });
    return git(['push', 'origin', BRANCH], { env: GIT_ENV });
};
if (msg) {
    if (!git(['status', '--porcelain'])) {
        log('Rien à committer (arborescence propre).');
    } else {
        git(['add', '-A']);
        const out = git(['commit', '-m', msg, ...(discord.length ? ['-m', discord.join('\n')] : [])]);
        try {
            execFileSync('node', ['scripts/update-docs.mjs'], { cwd: ROOT, stdio: 'inherit' });
            const dirty = git(['status', '--porcelain']).split('\n').some(l => /notice-(fr|en)\.html|README\.md/.test(l));
            if (dirty) {
                git(['add', 'README.md', 'notice-fr.html', 'notice-en.html']);
                git(['commit', '--amend', '--no-edit']);
            }
        } catch (e) { console.warn('update-docs ignoré :', String(e).slice(0, 120)); }
        log(out.split('\n').find(l => l.startsWith('[')) || 'Commit créé.');
    }
}
const BRANCH = git(['rev-parse', '--abbrev-ref', 'HEAD']);
if (BRANCH !== 'Version-2.0') {
    log(`⚠ Branche « ${BRANCH} » : le déploiement automatique ne se déclenche que sur Version-2.0.`);
}

git(['fetch', 'origin', BRANCH]);
const ahead = parseInt(git(['rev-list', '--count', `origin/${BRANCH}..HEAD`]), 10) || 0;
if (!ahead) {
    log('Rien à pousser — la branche est à jour.');
    process.exit(0);
}
const pushedSha = git(['rev-parse', 'HEAD']);
log(`Push de ${ahead} commit(s) vers origin/${BRANCH}…`);
try {
    gitPush(false);
} catch (e) {
    log('Push rejeté (bump [deploy] non récupéré ?) — synchronisation puis nouvelle tentative…');
    gitPush(true);
}
log('Poussé ✓ — déploiement automatique en cours, attente du bump…');
const res = await waitForDeploy(BRANCH, pushedSha, 240);

if (res.status === 'deployed') {
    git(['merge', '--ff-only', `origin/${BRANCH}`]);
    log(`✓ Déployé — bump récupéré et fusionné (${res.subject}) : tout est synchronisé.`);
    toast('Déploiement FTP Free.fr', 'papabear56.free.fr a été mis à jour ✓');
} else if (res.status === 'nothing') {
    log('✓ Run réussi — aucun fichier prod modifié : rien à uploader, pas de bump.');
    toast('Déploiement FTP Free.fr', 'OK - rien à déployer (fichiers dev uniquement)');
} else if (res.status === 'failed') {
    log('⚠ ÉCHEC du déploiement automatique — détails : onglet Actions du dépôt GitHub.');
    toast('Déploiement FTP Free.fr', 'ÉCHEC du déploiement - voir onglet Actions', 'warn');
} else {
    log('⚠ Pas de conclusion du run après 4 min — onglet Actions du dépôt pour voir.');
    log('  Faites simplement « git pull » dans une minute.');
    toast('Déploiement FTP Free.fr', 'Pas de conclusion après 4 min - voir onglet Actions', 'warn');
}

