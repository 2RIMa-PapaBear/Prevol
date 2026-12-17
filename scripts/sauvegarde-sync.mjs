#!/usr/bin/env node
// Sauvegarde des bases de synchronisation : prod dans Cloudflare D1 (prevol-sync-prod, par wrangler d1 export),
// ancienne base prod de Free (/prevol-sync-prod/, tant que Free sert encore) et canal test de Free (/prevol-sync/).
//
//   node scripts/sauvegarde-sync.mjs                 → dans sauvegardes-sync/ (gitignoré), 30 jours gardés
//   node scripts/sauvegarde-sync.mjs --dest=<dossier> --jours=<n>
//
// Lancée 4 fois par jour par le Planificateur de tâches Windows (scripts/planifier-sauvegarde.ps1)
// et par la CI (.github/workflows/sauvegarde-sync.yml, artefact gardé 90 jours).
// Identifiants : deploy.config.json, ou FTP_HOST / FTP_USER / FTP_PASSWORD ; D1 : session wrangler, ou CLOUDFLARE_API_TOKEN
// (droit D1) et CLOUDFLARE_ACCOUNT_ID.
//
// Une base copiée pendant une écriture peut être incohérente : chaque copie est ouverte et
// vérifiée (PRAGMA integrity_check) ; en cas d'échec, nouvel essai (3 au plus).
import { Client } from 'basic-ftp';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ftpSecure } from './ftp-config.mjs';
import { sqlVersBase } from './sync-vers-d1.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => a.slice(2).split('=')));
const DEST = path.resolve(ROOT, args.dest || 'sauvegardes-sync');
const JOURS = Number(args.jours || 30);
// --journal=<fichier> : copie de chaque ligne affichée, en UTF-8 (tâche planifiée Windows).
if (args.journal) {
    const fichier = path.resolve(ROOT, args.journal);
    fs.mkdirSync(path.dirname(fichier), { recursive: true });
    fs.appendFileSync(fichier, `--- ${new Date().toLocaleString('fr-FR')}\n`);
    for (const nom of ['log', 'error']) {
        const orig = console[nom].bind(console);
        console[nom] = (...m) => { orig(...m); fs.appendFileSync(fichier, m.join(' ') + '\n'); };
    }
}
const BASES = [
    { nom: 'prod', d1: 'prevol-sync-prod' },
    { nom: 'free-prod', distant: '/prevol-sync-prod/sync.sqlite' },
    { nom: 'test', distant: '/prevol-sync/sync.sqlite' },
];
const WRANGLER = 'wrangler@4.152.0';

function copierD1(base, copie) {
    const sql = copie.replace(/\.sqlite$/, '.sql');
    execFileSync('npx', ['--yes', WRANGLER, 'd1', 'export', base.d1, '--remote', `--output=${sql}`],
        { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'], shell: process.platform === 'win32', timeout: 120000 });
    sqlVersBase(fs.readFileSync(sql, 'utf8'), copie);
}

function identifiants() {
    const cfg = path.join(ROOT, 'deploy.config.json');
    if (fs.existsSync(cfg)) {
        const c = JSON.parse(fs.readFileSync(cfg, 'utf8'));
        if (c.host && c.user && c.password) return { host: c.host, user: c.user, password: c.password, port: c.port || 21, secure: ftpSecure(c.secure) };
    }
    if (process.env.FTP_HOST && process.env.FTP_USER && process.env.FTP_PASSWORD) {
        return { host: process.env.FTP_HOST, user: process.env.FTP_USER, password: process.env.FTP_PASSWORD, port: 21, secure: ftpSecure(undefined) };
    }
    console.error('Identifiants FTP introuvables (deploy.config.json ou FTP_HOST/FTP_USER/FTP_PASSWORD).');
    process.exit(2);
}

function verifier(fichier) {
    const db = new DatabaseSync(fichier, { readOnly: true });
    try {
        const ok = db.prepare('PRAGMA integrity_check').get();
        const n = db.prepare("SELECT COUNT(*) AS n FROM blocs").get().n;
        if (Object.values(ok)[0] !== 'ok') throw new Error('intégrité : ' + Object.values(ok)[0]);
        return n;
    } finally { db.close(); }
}

const horodatage = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-'); // UTC
fs.mkdirSync(DEST, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prevol-sauvegarde-'));
const ftp = BASES.some(b => b.distant) ? identifiants : null;
let creds = null;
let erreurs = 0;

for (const base of BASES) {
    let fait = false;
    for (let essai = 1; essai <= 3 && !fait; essai++) {
        const client = new Client(60000);
        const copie = path.join(tmp, `${base.nom}-${essai}.sqlite`);
        try {
            if (base.d1) copierD1(base, copie);
            else {
                creds ??= ftp();
                await client.access(creds);
                const taille = await client.size(base.distant).catch(() => -1);
                if (taille < 0) { console.log(`${base.nom} : pas de base sur le serveur (aucun code créé), rien à sauvegarder`); fait = true; break; }
                await client.downloadTo(copie, base.distant);
            }
            const n = verifier(copie);
            const cible = path.join(DEST, `sync-${base.nom}-${horodatage}.sqlite`);
            fs.copyFileSync(copie, cible);
            console.log(`${base.nom} : ${n} bloc(s), ${fs.statSync(cible).size} octets → ${path.relative(ROOT, cible) || cible}`);
            fait = true;
        } catch (e) {
            console.log(`${base.nom} : essai ${essai} échoué (${String(e.message).slice(0, 100)})`);
            if (essai < 3) await new Promise(r => setTimeout(r, 5000 * essai));
        } finally { client.close(); }
    }
    if (!fait) { erreurs++; console.error(`${base.nom} : SAUVEGARDE ÉCHOUÉE`); }
}
fs.rmSync(tmp, { recursive: true, force: true });

// Rotation : les sauvegardes de plus de JOURS jours sont effacées (jamais la dernière de chaque base).
const limite = Date.now() - JOURS * 86400000;
for (const base of BASES) {
    const fichiers = fs.readdirSync(DEST).filter(f => f.startsWith(`sync-${base.nom}-`) && f.endsWith('.sqlite')).sort();
    for (const f of fichiers.slice(0, -1)) {
        if (fs.statSync(path.join(DEST, f)).mtimeMs < limite) fs.rmSync(path.join(DEST, f));
    }
}
process.exit(erreurs ? 1 : 0);
