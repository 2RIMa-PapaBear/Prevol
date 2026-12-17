#!/usr/bin/env node
import { Client } from 'basic-ftp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ftpSecure } from './ftp-config.mjs';
import { FICHIER_CELLULES_VIDES, decoderVides } from '../js/cellules-vides.js';
import { FICHIER_RENVOIS } from '../js/cellules-renvois.js';
import { compresser } from './donnees-compressees.mjs';
import { NOM_MANIFESTE, empreinte, lireManifeste, aEnvoyer, nouveauManifeste, creerEnvoi, MAX_ECHECS_SUITE } from './empreintes-cellules.mjs';
import { Writable } from 'node:stream';
import { lireConfigR2, creerR2, clientFtpR2 } from './r2-s3.mjs';
const NOM_RENVOIS = path.posix.basename(FICHIER_RENVOIS);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCAL_DIR = path.join(ROOT, 'data', 'airspaces', 'cells');
const REMOTE_DIR = 'data/airspaces/cells';

const VIDES_FILE = path.join(ROOT, FICHIER_CELLULES_VIDES);
const VIDES = fs.existsSync(VIDES_FILE) ? decoderVides(JSON.parse(fs.readFileSync(VIDES_FILE, 'utf8'))) : new Set();

const DRY = process.argv.includes('--dry-run');
const MIRROR = process.argv.includes('--mirror');
const CIBLE = process.argv.find(a => a.startsWith('--cible='))?.slice(8) ?? 'ftp';
if (!['ftp', 'r2'].includes(CIBLE)) { console.error('--cible=ftp ou --cible=r2'); process.exit(2); }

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
// Nom → empreinte du contenu (voir empreintes-cellules.mjs : la taille seule laissait passer des corrections).
const local = new Map();
for (const f of fs.readdirSync(LOCAL_DIR)) {
    if (f.startsWith('.')) continue;
    const p = path.join(LOCAL_DIR, f);
    if (fs.statSync(p).isFile()) local.set(f, empreinte(f, fs.readFileSync(p)));
}
log(`Cellules locales : ${local.size} fichiers`);
const NOM_VIDES = path.posix.basename(FICHIER_CELLULES_VIDES);
const empreinteVides = fs.existsSync(VIDES_FILE) ? empreinte(NOM_VIDES, fs.readFileSync(VIDES_FILE)) : null;
const MANIFESTE_LOCAL = path.join(LOCAL_DIR, '.' + NOM_MANIFESTE);
let creds = null;
let client;
if (CIBLE === 'r2') {
    const r2 = lireConfigR2(ROOT);
    if (!r2) {
        console.error('Cellules NON envoyées sur R2 : clés absentes (bloc « r2 » de deploy.config.json :');
        console.error('compte, cle, secret, bucket ; ou R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY).');
        process.exit(DRY ? 0 : 2);
    }
    client = clientFtpR2(creerR2(r2));
    log(`Cible : R2 (bucket ${r2.bucket})`);
} else {
    creds = credentials();
    client = new Client(30000);
    log('Cible : Free (FTP)');
}
let remote = new Map();
let manifeste = null;
try {
    await client.access(creds);
    await client.ensureDir(REMOTE_DIR);
    const list = await client.list();
    for (const f of list) {
        if (f.type !== 1 || f.name === NOM_MANIFESTE) continue;
        remote.set(f.name, f.size);
    }
    log(`Cellules distantes : ${remote.size} fichiers`);
    if (list.some(f => f.name === NOM_MANIFESTE)) {
        const morceaux = [];
        await client.downloadTo(new Writable({ write(c, _e, fin) { morceaux.push(c); fin(); } }), NOM_MANIFESTE);
        manifeste = lireManifeste(Buffer.concat(morceaux).toString('utf8'));
    }
    log(manifeste ? `Manifeste des empreintes : ${Object.keys(manifeste).length} entrées`
        : 'Pas de manifeste des empreintes en ligne : tout repart une fois.');
} catch (e) {
    console.error(`Connexion/listing ${CIBLE === 'r2' ? 'R2' : 'FTP'} impossible : ` + String(e.message).slice(0, 120));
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
const toUpload = aEnvoyer(local, remote, manifeste)
    .filter(name => !estVide(name))
    // L'index des renvois part après les cellules : il ne doit jamais désigner une cellule pas encore en ligne.
    .sort((a, b) => estIndexRenvois(a) - estIndexRenvois(b));
const vides = [...remote.keys()].filter(estVide);
const remoteOnly = [...remote.keys()].filter(n => !local.has(n) && !estVide(n));
// L'index des cellules vides suit le même manifeste : une cellule redevenue pleine en sort dès ce run,
// sans attendre le déploiement prod.
const videsAEnvoyer = empreinteVides != null && (vides.length > 0 || manifeste?.[NOM_VIDES] !== empreinteVides);
log(`À envoyer : ${toUpload.length} · À jour : ${local.size - toUpload.length} · Vides à effacer : ${vides.length}` +
    (videsAEnvoyer ? ' · Index des vides à envoyer' : '') +
    (remoteOnly.length ? ` · Distants orphelins : ${remoteOnly.length}${MIRROR ? ' (suppression)' : ' (rapport seul — --mirror pour supprimer)'}` : ''));
if (toUpload.length <= 10) toUpload.forEach(f => log('  ↑ ' + f));
else { toUpload.slice(0, 10).forEach(f => log('  ↑ ' + f)); log(`  … +${toUpload.length - 10} autres`); }
if (remoteOnly.length && remoteOnly.length <= 5) remoteOnly.forEach(f => log('  ✂ orphelin : ' + f));
if (renvoisSansCellule.length) log(`⚠ Index des renvois : ${renvoisSansCellule.length} cellule(s) d'origine absente(s) — il ne partira pas.`);

if (DRY) { log('\nDRY-RUN : rien n\'a été envoyé.'); client.close(); process.exit(0); }
if (!toUpload.length && !vides.length && !videsAEnvoyer && !(MIRROR && remoteOnly.length)) { log('Rien à faire — cellules déjà synchronisées.'); client.close(); process.exit(0); }
let sent = 0, errors = 0;
const envoyes = new Set();
async function reconnecter(dossier) {
    client.close();
    await client.access(creds);
    await client.cd('/');
    await client.ensureDir(dossier);
}
const envoi = creerEnvoi(client, reconnecter);
async function envoyer(source, cible, libelle, dossier = REMOTE_DIR) {
    if (await envoi.envoyer(source, cible, dossier)) return true;
    errors++;
    console.error(`  ✗ ${libelle} : ${String(envoi.etat.derniere?.message).slice(0, 80)}`);
    return false;
}
const cellules = toUpload.filter(n => !estIndexRenvois(n));
for (const [i, name] of cellules.entries()) {
    if (!await envoyer(path.join(LOCAL_DIR, name), name, name)) {
        if (envoi.etat.echecsSuite < MAX_ECHECS_SUITE) continue;
        // Connexion perdue malgré les reconnexions : arrêt. Le manifeste n'atteste que ce qui est parti,
        // le run suivant reprend le reste.
        const restantes = cellules.length - i - 1;
        errors += restantes;
        console.error(`  ✗ ${MAX_ECHECS_SUITE} cellules ratées de suite : arrêt, ${restantes} cellule(s) non tentée(s) — le run suivant les reprendra.`);
        break;
    }
    envoyes.add(name);
    if (++sent % 100 === 0) log(`  … ${sent}/${toUpload.length} envoyés`);
}
// Ordre : cellules, index des vides (une cellule redevenue pleine n'y figure plus), puis index des renvois.
let indexVidesOk = !videsAEnvoyer;
if (videsAEnvoyer) {
    await client.cd('/');
    await client.ensureDir(path.posix.dirname(FICHIER_CELLULES_VIDES));
    indexVidesOk = await envoyer(VIDES_FILE, NOM_VIDES, 'index des cellules vides', path.posix.dirname(FICHIER_CELLULES_VIDES));
    await client.cd('/');
    await client.cd(REMOTE_DIR);
}
for (const name of toUpload.filter(estIndexRenvois)) {
    // Seulement si toutes ses cellules d'origine existent et sont en ligne.
    if (errors || renvoisSansCellule.length) {
        errors++;
        console.error(`  ✗ ${name} non envoyé : ` + (renvoisSansCellule.length
            ? `${renvoisSansCellule.length} cellule(s) d'origine absente(s) (${renvoisSansCellule.slice(0, 5).join(', ')})`
            : 'des fichiers n\'ont pas pu être envoyés'));
        continue;
    }
    if (await envoyer(path.join(LOCAL_DIR, name), name, name)) { envoyes.add(name); sent++; }
}
// Manifeste en dernier : il n'atteste que ce qui est bien en ligne ; un envoi raté repart au run suivant.
{
    const m = nouveauManifeste(local, manifeste, envoyes);
    const hVides = videsAEnvoyer ? (indexVidesOk ? empreinteVides : null) : manifeste?.[NOM_VIDES];
    if (hVides != null) m.e[NOM_VIDES] = hVides;
    fs.writeFileSync(MANIFESTE_LOCAL, JSON.stringify(m));
    await envoyer(MANIFESTE_LOCAL, NOM_MANIFESTE, 'manifeste des empreintes');
}
// Cellules vides : leurs fichiers distants ne s'effacent qu'une fois l'index en ligne (quota Free de 30 000 fichiers).
if (vides.length) {
    if (!indexVidesOk) log('Index non envoyé : aucune cellule vide effacée.');
    else {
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
