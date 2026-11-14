#!/usr/bin/env node
// npm test : chaque fichier de la liste `test-files` de package.json passe dans les deux fuseaux
// (TZ=Europe/Paris et UTC), en même temps, sur tous les cœurs. Seuls les échecs sont détaillés.
//
//   npm test                 toute la suite
//   npm test -- carb notam   seulement les fichiers dont le nom contient « carb » ou « notam »
//   npm test -- --detail     affiche aussi le détail des fichiers réussis
//
// Garde-fou de durée : un fichier qui dépasse LIMITE_S secondes fait échouer la suite, même si ses
// tests passent. Un test n'attend jamais pour de vrai (voir test/aide-horloge.mjs) et un module ne
// doit pas retenir le processus avec une minuterie.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIMITE_S = 20;
// Au-delà, le fichier est considéré comme bloqué : il est arrêté et compté en échec.
export const ARRET_S = 60;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// « ℹ tests 12 », « ℹ pass 12 », « ℹ fail 0 »… lus dans le compte rendu d'un fichier.
export function lireBilan(sortie) {
    const bilan = {};
    for (const m of String(sortie).matchAll(/^ℹ (tests|pass|fail|cancelled|skipped|todo) (\d+)\s*$/gm)) bilan[m[1]] = Number(m[2]);
    return bilan;
}

// Fichiers trop lents (plus de limiteS secondes), le plus lent d'abord.
export function fichiersTropLents(resultats, limiteS = LIMITE_S) {
    return resultats.filter(r => r.s > limiteS).sort((a, b) => b.s - a.s);
}

function lancer(fichier, tz) {
    return new Promise((resolve) => {
        const debut = Date.now();
        const morceaux = [];
        const enfant = spawn(process.execPath, ['--test-reporter=spec', fichier], {
            cwd: ROOT, env: { ...process.env, TZ: tz }, stdio: ['ignore', 'pipe', 'pipe'],
        });
        enfant.stdout.on('data', d => morceaux.push(d));
        enfant.stderr.on('data', d => morceaux.push(d));
        let bloque = false;
        const arret = setTimeout(() => { bloque = true; enfant.kill(); }, ARRET_S * 1000);
        enfant.on('close', (code) => {
            clearTimeout(arret);
            const sortie = Buffer.concat(morceaux).toString('utf8');
            const ok = code === 0 && !bloque;
            let bilan = lireBilan(sortie);
            // Fichier fait de simples assertions, sans node:test : aucun compte rendu, il compte pour un test.
            if (bilan.tests == null) bilan = ok ? { tests: 1, pass: 1, fail: 0 } : { tests: 1, pass: 0, fail: 1 };
            resolve({ fichier, tz, s: (Date.now() - debut) / 1000, ok, bloque, code, bilan, sortie });
        });
    });
}

async function main() {
    const args = process.argv.slice(2);
    const detail = args.includes('--detail');
    const filtres = args.filter(a => !a.startsWith('--'));
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const tous = String(pkg.scripts['test-files']).replace(/^.*?node --test /, '').split(/\s+/).filter(Boolean);
    const fichiers = filtres.length ? tous.filter(f => filtres.some(x => f.includes(x))) : tous;
    if (!fichiers.length) { console.error(`Aucun fichier de test ne correspond à : ${filtres.join(', ')}`); process.exit(1); }

    const fuseaux = [...new Set([process.env.TZ || 'Europe/Paris', 'UTC'])];
    const travaux = fuseaux.flatMap(tz => fichiers.map(fichier => ({ fichier, tz })));
    const debut = Date.now();
    console.log(`npm test — ${fichiers.length} fichiers × ${fuseaux.length} fuseaux (${fuseaux.join(', ')})`);

    const resultats = [];
    let suivant = 0;
    const ouvrier = async () => {
        while (suivant < travaux.length) {
            const { fichier, tz } = travaux[suivant++];
            const r = await lancer(fichier, tz);
            resultats.push(r);
            if (!r.ok || detail) {
                console.log(`\n=== ${r.ok ? 'réussi' : (r.bloque ? `BLOQUÉ (arrêté après ${ARRET_S} s)` : 'ÉCHEC')} — ${r.fichier} — TZ=${r.tz} ===`);
                console.log(r.sortie.trimEnd());
            }
        }
    };
    await Promise.all(Array.from({ length: Math.max(2, os.availableParallelism()) }, ouvrier));

    let echec = false;
    console.log('');
    for (const tz of fuseaux) {
        const lot = resultats.filter(r => r.tz === tz);
        const somme = (cle) => lot.reduce((a, r) => a + (r.bilan[cle] || 0), 0);
        const rates = lot.filter(r => !r.ok);
        if (rates.length) echec = true;
        console.log(`${rates.length ? '✗' : '✓'} TZ=${tz} : ${somme('tests')} tests, ${somme('pass')} réussis, ${somme('fail')} en échec`
            + (somme('skipped') ? `, ${somme('skipped')} sautés` : '')
            + (rates.length ? ` — fichiers en échec : ${rates.map(r => r.fichier).join(' ')}` : ''));
    }

    const parDuree = [...resultats].sort((a, b) => b.s - a.s);
    console.log(`\nDurée totale : ${((Date.now() - debut) / 1000).toFixed(1)} s. Fichiers les plus lents :`);
    for (const r of parDuree.slice(0, 5)) console.log(`  ${r.s.toFixed(1).padStart(5)} s  ${r.fichier} (TZ=${r.tz})`);

    const lents = fichiersTropLents(resultats);
    if (lents.length) {
        echec = true;
        console.error(`\n✗ GARDE-FOU DE DURÉE : plus de ${LIMITE_S} s pour un seul fichier.`);
        for (const r of lents) console.error(`  ${r.s.toFixed(1)} s  ${r.fichier} (TZ=${r.tz})`);
        console.error('  Cause habituelle : une attente réelle dans le code testé (voir test/aide-horloge.mjs)');
        console.error('  ou une minuterie posée au chargement d\'un module, qui retient le processus.');
    }
    process.exit(echec ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
