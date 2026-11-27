#!/usr/bin/env node
import { Client } from 'basic-ftp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ftpSecure } from './ftp-config.mjs';
import { FICHIER_CELLULES_VIDES, decoderVides } from '../js/cellules-vides.js';
import { FICHIER_RENVOIS } from '../js/cellules-renvois.js';
import { compresser } from './donnees-compressees.mjs';
const NOM_RENVOIS = path.posix.basename(FICHIER_RENVOIS);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCAL_DIR = path.join(ROOT, 'data', 'airspaces', 'cells');
const REMOTE_DIR = 'data/airspaces/cells';

const VIDES_FILE = path.join(ROOT, FICHIER_CELLULES_VIDES);
const VIDES = fs.existsSync(VIDES_FILE) ? decoderVides(JSON.parse(fs.readFileSync(VIDES_FILE, 'utf8'))) : new Set();

const DRY = process.argv.includes('--dry-run');
const MIRROR = process.argv.includes('--mirror');

const log = (m) => console.log(m);
function credentials() {
    const cfgPath = path.join(ROOT, 'deploy.config.json');
    if (fs.existsSync(cfgPath)) {
        const c = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        if (c.host && c.user && c.password) return { host: c.host, user: c.user, password: c.password, port: c.port || 21, secure: ftpSecure(c.secure) };
    }
    if (process.env.FTP_HOST && process.env.FTP_USER && process.env.FTP_PASSWORD) {
        return { host: process.env.FTP_HOST, user: process.env.FTP_USER, password: process.env.FTP_PASSWORD, port: 21, secure: ftpSecure(undefined) };
    }
    console.error('Identifiants FTP introuvables : posez deploy.config.json à la racine');
    console.error('(copie de deploy.config.example.json avec votre mot de passe Free.fr — fichier');
    console.error('gitignoré) ou exportez FTP_HOST / FTP_USER / FTP_PASSWORD.');
    process.exit(2);
}

if (!fs.existsSync(LOCAL_DIR)) { console.error('Dossier local introuvable : ' + LOCAL_DIR); process.exit(2); }
// Copie compressée de l'index des renvois (Free ne compresse pas les JSON), lue en premier par l'appli.
const RENVOIS_LOCAL = path.join(LOCAL_DIR, NOM_RENVOIS);
if (fs.existsSync(RENVOIS_LOCAL)) fs.writeFileSync(`${RENVOIS_LOCAL}.gz`, compresser(ROOT, FICHIER_RENVOIS));
const local = new Map();
for (const f of fs.readdirSync(LOCAL_DIR)) {
    if (f.startsWith('.')) continue;
    const st = fs.statSync(path.join(LOCAL_DIR, f));
    if (st.isFile()) local.set(f, st.size);
}
log(`Cellules locales : ${local.size} fichiers`);
const creds = credentials();
const client = new Client(30000);
let remote = new Map();
try {
    await client.access(creds);
    await client.ensureDir(REMOTE_DIR);
    const list = await client.list();
    for (const f of list) {
        if (f.type !== 1) continue;
        remote.set(f.name, f.size);
    }
    log(`Cellules distantes : ${remote.size} fichiers`);
} catch (e) {
    console.error('Connexion/listing FTP impossible : ' + String(e.message).slice(0, 120));
    client.close();
    process.exit(1);
}
const estVide = (n) => VIDES.has(n.replace(/\.json$/, ''));
const estIndexRenvois = (n) => n === NOM_RENVOIS || n === `${NOM_RENVOIS}.gz`;
// Cellules d'origine citées par l'index : chacune doit exister en local, sinon l'appli suivrait un renvoi vers rien.
const renvoisSansCellule = (() => {
    if (!fs.existsSync(RENVOIS_LOCAL)) return [];
    const { r = {} } = JSON.parse(fs.readFileSync(RENVOIS_LOCAL, 'utf8'));
    return [...new Set(Object.values(r).flat())].filter(k => !local.has(`${k}.json`) || estVide(`${k}.json`));
})();
const toUpload = [...local.entries()]
    .filter(([name, size]) => !estVide(name) && remote.get(name) !== size)
    .map(([name]) => name)
    // L'index des renvois part après les cellules : il ne doit jamais désigner une cellule pas encore en ligne.
    .sort((a, b) => estIndexRenvois(a) - estIndexRenvois(b));
const vides = [...remote.keys()].filter(estVide);
const remoteOnly = [...remote.keys()].filter(n => !local.has(n) && !estVide(n));
log(`À envoyer : ${toUpload.length} · À jour : ${local.size - toUpload.length} · Vides à effacer : ${vides.length}` +
    (remoteOnly.length ? ` · Distants orphelins : ${remoteOnly.length}${MIRROR ? ' (suppression)' : ' (rapport seul — --mirror pour supprimer)'}` : ''));
if (toUpload.length <= 10) toUpload.forEach(f => log('  ↑ ' + f));
else { toUpload.slice(0, 10).forEach(f => log('  ↑ ' + f)); log(`  … +${toUpload.length - 10} autres`); }
if (remoteOnly.length && remoteOnly.length <= 5) remoteOnly.forEach(f => log('  ✂ orphelin : ' + f));
if (renvoisSansCellule.length) log(`⚠ Index des renvois : ${renvoisSansCellule.length} cellule(s) d'origine absente(s) — il ne partira pas.`);

if (DRY) { log('\nDRY-RUN : rien n\'a été envoyé.'); client.close(); process.exit(0); }
if (!toUpload.length && !vides.length && !(MIRROR && remoteOnly.length)) { log('Rien à faire — cellules déjà synchronisées.'); client.close(); process.exit(0); }
let sent = 0, errors = 0;
for (const name of toUpload) {
    // L'index part en dernier, et seulement si toutes ses cellules d'origine existent et sont en ligne.
    if (estIndexRenvois(name) && (errors || renvoisSansCellule.length)) {
        errors++;
        console.error(`  ✗ ${name} non envoyé : ` + (renvoisSansCellule.length
            ? `${renvoisSansCellule.length} cellule(s) d'origine absente(s) (${renvoisSansCellule.slice(0, 5).join(', ')})`
            : 'des cellules n\'ont pas pu être envoyées'));
        continue;
    }
    let done = false;
    for (let attempt = 1; attempt <= 3 && !done; attempt++) {
        try {
            await client.uploadFrom(path.join(LOCAL_DIR, name), name);
            done = true;
        } catch (e) {
            if (attempt === 3) { errors++; console.error(`  ✗ ${name} : ${String(e.message).slice(0, 80)}`); }
            else await new Promise(r => setTimeout(r, 3000 * attempt));
        }
    }
    if (done && ++sent % 100 === 0) log(`  … ${sent}/${toUpload.length} envoyés`);
}
// Cellules vides : l'index part d'abord (les clients le consultent avant toute cellule), puis les
// fichiers distants correspondants sont effacés (quota Free de 30 000 fichiers).
if (vides.length) {
    let indexOk = false;
    for (let attempt = 1; attempt <= 3 && !indexOk; attempt++) {
        try {
            await client.cd('/');
            await client.ensureDir(path.posix.dirname(FICHIER_CELLULES_VIDES));
            await client.uploadFrom(VIDES_FILE, path.posix.basename(FICHIER_CELLULES_VIDES));
            indexOk = true;
        } catch (e) {
            if (attempt === 3) console.error('  ✗ index des cellules vides : ' + String(e.message).slice(0, 80));
            else await new Promise(r => setTimeout(r, 3000 * attempt));
        }
    }
    if (!indexOk) { errors++; log('Index non envoyé : aucune cellule vide effacée.'); }
    else {
        await client.cd('/');
        await client.cd(REMOTE_DIR);
        // Free coupe parfois la connexion au fil des milliers de suppressions : reconnexion, puis
        // la cellule est retentée ; au-delà de 3 échecs de suite, arrêt (relancer reprend le reste).
        let del = 0, echecsSuite = 0;
        for (const name of vides) {
            let ok = false;
            for (let attempt = 1; attempt <= 2 && !ok; attempt++) {
                try { await client.remove(name); ok = true; } catch {
                    try {
                        client.close();
                        await client.access(creds);
                        await client.cd(REMOTE_DIR);
                    } catch {  }
                }
            }
            if (ok) { del++; echecsSuite = 0; } else if (++echecsSuite >= 3) break;
            if (del && del % 1000 === 0 && ok) log(`  … ${del}/${vides.length} effacées`);
        }
        log(`Cellules vides effacées : ${del}/${vides.length}`);
        if (del < vides.length) { errors++; log('Effacement incomplet — RELANCER la commande : elle reprend le reste.'); }
    }
}
if (MIRROR && remoteOnly.length) {
    let del = 0;
    for (const name of remoteOnly) {
        try { await client.remove(name); del++; } catch {  }
    }
    log(`Orphelins distants supprimés : ${del}/${remoteOnly.length}`);
}
client.close();
log(`\nSYNC CELLULES : ${sent} envoyé(s), ${errors} en erreur` +
    (errors ? ' — RELANCER la commande : elle reprend là où elle s\'est arrêtée.' : ' — terminé.'));
process.exit(errors ? 1 : 0);
