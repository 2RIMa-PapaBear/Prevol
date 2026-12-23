#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const texteSql = (v) => (v == null ? 'NULL' : typeof v === 'number' || typeof v === 'bigint' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

export function sqlVersBase(sql, fichier) {
    const db = new DatabaseSync(fichier);
    try { db.exec(sql); } finally { db.close(); }
}

export function retirerAdresses(fichier) {
    const db = new DatabaseSync(fichier);
    try {
        if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'debit'").get()) db.exec('DELETE FROM debit; VACUUM;');
    } finally { db.close(); }
}

export function versSql(base) {
    const lignes = [];
    for (const r of base.prepare('SELECT cle, rev, blob, maj, vu FROM blocs ORDER BY cle').all()) {
        lignes.push(`INSERT OR REPLACE INTO blocs (cle, rev, blob, maj, vu) VALUES (${[r.cle, r.rev, r.blob, r.maj, r.vu].map(texteSql).join(', ')});`);
    }
    for (const r of base.prepare('SELECT pilote, v, blob, efface, maj FROM vols ORDER BY pilote, v').all()) {
        lignes.push(`INSERT OR REPLACE INTO vols (pilote, v, blob, efface, maj) VALUES (${[r.pilote, r.v, r.blob, r.efface, r.maj].map(texteSql).join(', ')});`);
    }
    return lignes.join('\n') + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [source, cible] = process.argv.slice(2);
    if (!source || !cible) {
        console.error('Usage : node scripts/sync-vers-d1.mjs <sauvegarde.sqlite> <sortie.sql>');
        console.error('Puis : node scripts/wrangler.mjs d1 execute prevol-sync-prod --remote --file=serveur/sync-schema.sql');
        console.error('       node scripts/wrangler.mjs d1 execute prevol-sync-prod --remote --file=<sortie.sql>');
        process.exit(2);
    }
    const base = new DatabaseSync(source, { readOnly: true });
    fs.writeFileSync(cible, versSql(base));
    const n = (t) => base.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    console.log(`${cible} : ${n('blocs')} blocs, ${n('vols')} vols (la table debit n'est pas reprise).`);
}
