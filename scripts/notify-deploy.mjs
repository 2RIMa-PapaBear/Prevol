
import { execFileSync } from 'node:child_process';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function git(args) {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
}

function gh(args) {
    return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
}

const hasGh = (() => {
    try { execFileSync('gh', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; }
})();
export function toast(title, message, kind = 'info') {
    process.stdout.write('\x07');
    const type = kind === 'warn' ? 48 : 64;
    const ps = `(New-Object -ComObject WScript.Shell).Popup('${message}', 8, '${title}', ${type}) | Out-Null`;
    try {
        execFileSync('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], { stdio: 'ignore' });
    } catch {  }
}
export async function waitForDeploy(branch, pushedSha, maxSec = 240) {
    const deadline = Date.now() + maxSec * 1000;

    if (hasGh) {
        let runId = null;
        while (!runId && Date.now() < deadline) {
            await sleep(3000);
            try {
                const runs = JSON.parse(gh(['run', 'list', '--branch', branch, '--limit', '5', '--json', 'databaseId,headSha,status']));
                const r = runs.find(x => x.headSha?.startsWith(pushedSha.slice(0, 8)) || x.headSha === pushedSha);
                if (r && r.status !== 'queued') runId = r.databaseId;
            } catch {  }
        }
        if (!runId) return { status: 'timeout' };
        let conclusion = null;
        while (conclusion == null && Date.now() < deadline) {
            await sleep(5000);
            try {
                const v = JSON.parse(gh(['run', 'view', String(runId), '--json', 'status,conclusion']));
                if (v.status === 'completed') conclusion = v.conclusion;
            } catch {  }
        }
        if (conclusion == null) return { status: 'timeout' };
        if (conclusion !== 'success') return { status: 'failed' };
    }
    try { git(['fetch', 'origin', branch]); } catch {  }
    if (git(['rev-parse', `origin/${branch}`]) !== pushedSha) {
        return { status: 'deployed', subject: git(['log', '-1', '--format=%s', `origin/${branch}`]) };
    }
    return hasGh ? { status: 'nothing' } : { status: 'timeout' };
}
if (process.argv[1] && process.argv[1].endsWith('notify-deploy.mjs')) {
    const BRANCH = process.argv[2] || 'Version-2.0';
    const baseSha = git(['rev-parse', 'HEAD']);
    const res = await waitForDeploy(BRANCH, baseSha, 240);
    if (res.status === 'deployed') toast('Déploiement FTP Free.fr', 'papabear56.free.fr a été mis à jour ✓');
    else if (res.status === 'nothing') toast('Déploiement FTP Free.fr', 'OK - rien à déployer (fichiers dev uniquement)');
    else if (res.status === 'failed') toast('Déploiement FTP Free.fr', 'ÉCHEC du déploiement - voir onglet Actions', 'warn');
    else toast('Déploiement FTP Free.fr', 'Pas de conclusion après 4 min - voir onglet Actions', 'warn');
    process.exit(0);
}
