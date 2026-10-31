#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_ENTREES = 15;

const git = (args) => execSync(`git ${args}`, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }).trim();
const gitOk = (args) => { try { git(args); return true; } catch { return false; } };
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function commitsDepuis(lastSha) {
    let range = lastSha ? `${lastSha}..HEAD` : 'HEAD~40..HEAD';
    let lignes;
    try { lignes = git(`log --reverse --no-merges --format=%H%x09%ad%x09%s --date=short ${range}`); }
    catch { lignes = git('log --reverse --no-merges --format=%H%x09%ad%x09%s --date=short -40'); }
    return lignes.split('\n').filter(Boolean).map(l => {
        const [sha, date, sujet] = l.split('\t');
        return { sha, date, sujet };
    }).filter(c => !/^\[deploy\] bump/i.test(c.sujet));
}
function versionDuCommit(sha) {
    try {
        const diff = git(`show --format= --unified=0 ${sha} -- index.html`);
        return diff.match(/app\.js\?v=([\d.]+)/)?.[1] || null;
    } catch { return null; }
}
function majDoc({ file, ancreFin, entree, habillage }) {
    const p = path.join(ROOT, file);
    let s = fs.readFileSync(p, 'utf8');

    if (!s.includes('<!-- docs:lastSha')) {
        const mFin = s.match(ancreFin);
        if (!mFin) { console.warn(`  ${file} : ancre introuvable — ignoré`); return; }
        const a = mFin.index;
        s = s.slice(0, a) + `${habillage.titre}\n<!-- docs:lastSha=aucun -->\n${habillage.debut}\n${habillage.fin}\n\n` + s.slice(a);
        fs.writeFileSync(p, s);
    }
    if (!s.includes(habillage.debut)) {
        const reTitre = new RegExp(habillage.titre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[ \\t]*\\r?\\n', 'm');
        const mT = s.match(reTitre);
        if (!mT || !s.includes('<!-- docs:lastSha=')) {
            console.warn(`  ${file} : titre/marqueur introuvables — ignoré`);
            return;
        }
        const apresTitre = mT.index + mT[0].length;
        s = s.slice(0, apresTitre) + habillage.debut + '\n' + s.slice(apresTitre);
        const iMarq = s.indexOf('<!-- docs:lastSha=');
        s = s.slice(0, iMarq) + habillage.fin + '\n' + s.slice(iMarq);
        fs.writeFileSync(p, s);
        console.warn(`  ${file} : marqueurs debut/fin RECÉÉS (perdus — le journal était figé)`);
    }

    const m = s.match(/<!-- docs:lastSha=([0-9a-f]+|aucun) -->/);
    let lastSha = m[1] === 'aucun' ? null : m[1];
    if (lastSha && !gitOk(`merge-base --is-ancestor ${lastSha} HEAD`)) {
        console.warn(`  ${file} : lastSha ${lastSha.slice(0, 8)} inconnu (filter-repo ?) — repli sur l'historique récent, doublons filtrés`);
        lastSha = null;
    }
    let entrees = commitsDepuis(lastSha);
    if (lastSha) {
        try {
            const set = new Set(git(`rev-list ${lastSha}..HEAD`).split('\n').filter(Boolean));
            entrees = entrees.filter(e => set.has(e.sha));
        } catch { entrees = []; }
    } else {
        const d = s.slice(s.indexOf(habillage.debut)).match(/\d{4}-\d{2}-\d{2}/);
        if (d) entrees = entrees.filter(e => e.date >= d[0]);
    }
    entrees = entrees.map(e => ({ ...e, version: versionDuCommit(e.sha) }));
    entrees = entrees.filter(e => !s.includes(entree(e)));
    if (!entrees.length) { console.log(`  ${file} : déjà à jour`); return; }

    const bloc = entrees.slice().reverse().map(entree).join('\n');
    s = s.replace(/<!-- docs:lastSha=(?:[0-9a-f]+|aucun) -->/, `<!-- docs:lastSha=${entrees[entrees.length - 1].sha} -->`)
         .replace(habillage.debut, `${habillage.debut}\n${bloc}`);
    fs.writeFileSync(p, s);
    const re = new RegExp(habillage.motifEntree, 'gm');
    const items = s.match(re) || [];
    if (items.length > MAX_ENTREES) {
        for (const it of items.slice(MAX_ENTREES)) {
            const i = s.indexOf(it);
            if (i < 0) continue;
            let j = i + it.length;
            if (s[j] === '\r') j++;
            if (s[j] === '\n') j++;
            s = s.slice(0, i) + s.slice(j);
        }
        fs.writeFileSync(p, s);
    }
    console.log(`  ${file} : +${entrees.length} entrée(s)`);
}

const court = (t, n = 140) => t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t;

majDoc({
    file: 'README.md',
    ancreFin: /^## Crédits & licences$/m,
    entree: (e) => `- **${e.date}${e.version ? ` · v${e.version}` : ''}** — ${court(e.sujet)}`,
    habillage: {
        titre: '## Journal des versions',
        debut: '<!-- debut journal -->',
        fin: '<!-- fin journal -->',
        motifEntree: '^- \\*\\*\\d{4}-\\d{2}-\\d{2}.*$',
    },
});

console.log('update-docs terminé.');
