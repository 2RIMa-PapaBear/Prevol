import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { traiterSync, BLOCS_MAX, VOLS_PAR_PILOTE, REQ_PAR_MINUTE, OUBLI_JOURS } from '../serveur/sync.mjs';
import { onRequest } from '../functions/sync/[[chemin]].js';
import { versSql, sqlVersBase } from '../scripts/sync-vers-d1.mjs';
import os from 'node:os';
import path from 'node:path';

const SCHEMA = fs.readFileSync(new URL('../serveur/sync-schema.sql', import.meta.url), 'utf8');

function baseD1() {
    const sql = new DatabaseSync(':memory:');
    sql.exec(SCHEMA);
    class Requete {
        constructor(q, p = []) { this.q = q; this.p = p; }
        bind(...p) { return new Requete(this.q, p); }
        async first(col) {
            const r = sql.prepare(this.q).get(...this.p);
            if (!r) return null;
            return col ? r[col] : { ...r };
        }
        async all() { return { results: sql.prepare(this.q).all(...this.p).map(r => ({ ...r })), meta: {} }; }
        async run() {
            const st = sql.prepare(this.q);
            if (/\bRETURNING\b/i.test(this.q)) return { results: st.all(...this.p).map(r => ({ ...r })), meta: {} };
            return { results: [], meta: { changes: Number(st.run(...this.p).changes) } };
        }
    }
    return {
        sql,
        prepare: (q) => new Requete(q),
        async batch(requetes) {
            sql.exec('BEGIN');
            try {
                const sortie = [];
                for (const r of requetes) sortie.push(await r.run());
                sql.exec('COMMIT');
                return sortie;
            } catch (e) { sql.exec('ROLLBACK'); throw e; }
        },
    };
}

const ID = 'a'.repeat(64);
const VOL = (n) => n.toString(16).padStart(32, '0');
let ip = 0;
function client(db, { t = 1_800_000_000, alea = 0.5, adresse = `10.0.0.${++ip}` } = {}) {
    const options = { maintenant: () => t, aleatoire: () => alea };
    const envoyer = async (methode, chemin, corps) => {
        const init = { method: methode, headers: { 'CF-Connecting-IP': adresse } };
        if (corps !== undefined) init.body = typeof corps === 'string' ? corps : JSON.stringify(corps);
        const res = await traiterSync(new Request(`https://prevol-vfr.fr/sync/sync.php${chemin}`, init), db, options);
        return { code: res.status, corps: await res.json(), res };
    };
    return {
        get: (q) => envoyer('GET', q),
        post: (corps) => envoyer('POST', '', corps),
        del: (q) => envoyer('DELETE', q),
    };
}

test('sync : création, lecture, mise à jour et conflit de version', async () => {
    const db = baseD1();
    const c = client(db);
    assert.equal((await c.get(`?id=${ID}`)).code, 404);
    const cree = await c.post({ id: ID, rev: 0, blob: 'QUJD' });
    assert.deepEqual([cree.code, cree.corps.rev], [200, 1]);
    const lu = await c.get(`?id=${ID}`);
    assert.deepEqual([lu.code, lu.corps.rev, lu.corps.blob], [200, 1, 'QUJD']);
    assert.equal(lu.res.headers.get('Cache-Control'), 'no-store');
    assert.equal((await c.post({ id: ID, rev: 1, blob: 'REVG' })).corps.rev, 2);
    const conflit = await c.post({ id: ID, rev: 1, blob: 'R0hJ' });
    assert.deepEqual([conflit.code, conflit.corps.rev, conflit.corps.blob], [409, 2, 'REVG']);
    const recree = await c.post({ id: ID, rev: 0, blob: 'R0hJ' });
    assert.deepEqual([recree.code, recree.corps.rev], [409, 2]);
    assert.deepEqual((await c.post({ id: 'b'.repeat(64), rev: 3, blob: 'QUJD' })).corps, { rev: 0 });
});

test('sync : la clé stockée est celle de sync.php, sha256(« prevol-sync| » + id)', async () => {
    const db = baseD1();
    await client(db).post({ id: ID, rev: 0, blob: 'QUJD' });
    const attendue = createHash('sha256').update('prevol-sync|' + ID).digest('hex');
    assert.equal(db.sql.prepare('SELECT cle FROM blocs').get().cle, attendue);
});

test('sync : entrées refusées', async () => {
    const c = client(baseD1());
    assert.deepEqual([(await c.get('?id=xyz')).code], [400]);
    assert.equal((await c.post('pas du json')).code, 400);
    assert.equal((await c.post({ id: ID, rev: 0, blob: 'pas base64 !' })).code, 413);
    assert.equal((await c.post({ id: ID, rev: 0, blob: 'A'.repeat(65537) })).code, 413);
    assert.equal((await c.post({ id: ID, rev: -1, blob: 'QUJD' })).code, 400);
    assert.equal((await c.post({ id: ID, rev: '0', blob: 'QUJD' })).code, 400);
    assert.equal((await c.post('x'.repeat(300_000))).code, 413);
    const put = await traiterSync(new Request(`https://prevol-vfr.fr/sync/sync.php?id=${ID}`, { method: 'PUT' }), baseD1());
    assert.equal(put.status, 405);
});

test('sync : limite de débit par adresse', async () => {
    const db = baseD1();
    const c = client(db, { adresse: '192.0.2.7' });
    for (let i = 0; i < REQ_PAR_MINUTE; i++) assert.equal((await c.get(`?id=${ID}`)).code, 404);
    assert.equal((await c.get(`?id=${ID}`)).code, 429);
    assert.equal((await client(db).get(`?id=${ID}`)).code, 404);
    assert.equal((await client(db, { t: 1_800_000_000 + 60, adresse: '192.0.2.7' }).get(`?id=${ID}`)).code, 404);
    assert.ok(db.sql.prepare('SELECT ip FROM debit').all().every(r => /^[0-9a-f]{64}$/.test(r.ip)));
});

test('sync : vols (ajout, liste, lecture, effacement, limite par pilote)', async () => {
    const db = baseD1();
    const c = client(db);
    assert.equal((await c.post({ id: ID, vols: [{ v: VOL(1), blob: 'QUJD' }] })).code, 404);
    await c.post({ id: ID, rev: 0, blob: 'QUJD' });
    const ajout = await c.post({ id: ID, vols: [{ v: VOL(1), blob: 'QUJD' }, { v: VOL(2), blob: 'REVG' }] });
    assert.deepEqual(ajout.corps, { ok: true, refuses: [] });
    assert.deepEqual((await c.post({ id: ID, vols: [{ v: VOL(1), blob: 'WFla' }] })).corps.refuses, []);
    assert.deepEqual((await c.get(`?id=${ID}&vols=${VOL(1)},${VOL(2)}`)).corps.vols, [{ v: VOL(1), blob: 'QUJD' }, { v: VOL(2), blob: 'REVG' }]);
    assert.equal((await c.get(`?id=${ID}&vols=${VOL(1)},zz`)).code, 400);
    assert.equal((await c.del(`?id=${ID}&vol=${VOL(1)}`)).code, 200);
    assert.equal((await c.del(`?id=${ID}&vol=${VOL(3)}&purge=1`)).code, 200);
    const liste = (await c.get(`?id=${ID}&vols=liste`)).corps.vols.sort((a, b) => a.v.localeCompare(b.v));
    assert.deepEqual(liste, [{ v: VOL(1), e: 1 }, { v: VOL(2), e: 0 }, { v: VOL(3), e: 2 }]);
    assert.deepEqual((await c.get(`?id=${ID}&vols=${VOL(1)}`)).corps.vols, []);
    assert.equal((await c.post({ id: ID, vols: [{ v: VOL(4), blob: '!!' }] })).code, 413);
    assert.equal((await c.post({ id: ID, vols: Array.from({ length: 5 }, (_, i) => ({ v: VOL(10 + i), blob: 'QUJD' })) })).code, 400);

    const c2 = client(db);
    for (let i = 0; i < VOLS_PAR_PILOTE; i += 4) {
        db.sql.exec('DELETE FROM debit');
        await c2.post({ id: ID, vols: Array.from({ length: 4 }, (_, k) => ({ v: VOL(100 + i + k), blob: 'QUJD' })) });
    }
    db.sql.exec('DELETE FROM debit');
    const vivants = db.sql.prepare('SELECT COUNT(*) AS n FROM vols WHERE efface = 0').get().n;
    assert.equal(vivants, VOLS_PAR_PILOTE);
    const trop = await c2.post({ id: ID, vols: [{ v: VOL(999), blob: 'QUJD' }, { v: VOL(2), blob: 'QUJD' }] });
    assert.deepEqual(trop.corps.refuses, [VOL(999)]);
});

test('sync : DELETE efface le bloc et les vols du pilote', async () => {
    const db = baseD1();
    const c = client(db);
    await c.post({ id: ID, rev: 0, blob: 'QUJD' });
    await c.post({ id: ID, vols: [{ v: VOL(1), blob: 'QUJD' }] });
    assert.deepEqual((await c.del(`?id=${ID}`)).corps, { ok: true });
    assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM blocs').get().n, 0);
    assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM vols').get().n, 0);
});

test('sync : purge des blocs non consultés depuis 400 jours', async () => {
    const db = baseD1();
    const t0 = 1_800_000_000;
    await client(db, { t: t0 }).post({ id: ID, rev: 0, blob: 'QUJD' });
    await client(db, { t: t0 }).post({ id: ID, vols: [{ v: VOL(1), blob: 'QUJD' }] });
    await client(db, { t: t0 + OUBLI_JOURS * 86400 + 1, alea: 0 }).get(`?id=${'c'.repeat(64)}`);
    assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM blocs').get().n, 0);
    assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM vols').get().n, 0);
});

test('sync : base pleine, les blocs abandonnés sont purgés, sinon 507', async () => {
    const db = baseD1();
    const t = 1_800_000_000;
    const ins = db.sql.prepare('INSERT INTO blocs (cle, rev, blob, maj, vu) VALUES (?, ?, ?, ?, ?)');
    db.sql.exec('BEGIN');
    for (let i = 0; i < BLOCS_MAX; i++) ins.run(`k${i}`, 2, 'QUJD', t, t);
    db.sql.exec('COMMIT');
    assert.equal((await client(db, { t }).post({ id: ID, rev: 0, blob: 'QUJD' })).code, 507);
    db.sql.prepare('UPDATE blocs SET rev = 1, maj = ?, vu = ? WHERE cle = ?').run(t - 31 * 86400, t - 31 * 86400, 'k0');
    assert.equal((await client(db, { t }).post({ id: ID, rev: 0, blob: 'QUJD' })).code, 200);
});

test('sync : une panne de base répond 503 sans détail', async () => {
    const panne = { prepare() { throw new Error('/chemin/secret'); }, batch() { throw new Error('/chemin/secret'); } };
    const res = await traiterSync(new Request(`https://prevol-vfr.fr/sync/sync.php?id=${ID}`), panne);
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { erreur: 'serveur occupé' });
});

test('sync : la fonction Pages ne répond que sur /sync/sync.php', async () => {
    const db = baseD1();
    const autre = await onRequest({ request: new Request('https://prevol-vfr.fr/sync/sync.sqlite'), env: { SYNC: db } });
    assert.equal(autre.status, 404);
    const bon = await onRequest({ request: new Request(`https://prevol-vfr.fr/sync/sync.php?id=${ID}`), env: { SYNC: db } });
    assert.equal(bon.status, 404);
    assert.deepEqual(await bon.json(), { erreur: 'absent' });
});

test('sync : l’ancienne adresse Free est admise en CORS, aucune autre origine', async () => {
    const db = baseD1();
    const url = `https://prevol-vfr.fr/sync/sync.php?id=${ID}`;
    for (const origine of ['https://papabear56.pages-perso.free.fr', 'http://papabear56.free.fr']) {
        const pre = await onRequest({ request: new Request(url, { method: 'OPTIONS', headers: { Origin: origine, 'Access-Control-Request-Method': 'POST' } }), env: { SYNC: db } });
        assert.equal(pre.status, 204, origine);
        assert.equal(pre.headers.get('Access-Control-Allow-Origin'), origine);
        assert.match(pre.headers.get('Access-Control-Allow-Methods'), /DELETE/);
        assert.equal(pre.headers.get('Access-Control-Allow-Headers'), 'Content-Type');
        const r = await onRequest({ request: new Request(url, { headers: { Origin: origine } }), env: { SYNC: db } });
        assert.equal(r.status, 404);
        assert.equal(r.headers.get('Access-Control-Allow-Origin'), origine);
        assert.equal(r.headers.get('Cache-Control'), 'no-store');
        assert.deepEqual(await r.json(), { erreur: 'absent' });
    }
    for (const origine of ['https://evil.example', 'https://papabear56.pages-perso.free.fr.evil.example', null]) {
        const h = origine ? { Origin: origine } : {};
        const pre = await onRequest({ request: new Request(url, { method: 'OPTIONS', headers: h }), env: { SYNC: db } });
        assert.equal(pre.status, 403, String(origine));
        assert.equal(pre.headers.get('Access-Control-Allow-Origin'), null);
        const r = await onRequest({ request: new Request(url, { headers: h }), env: { SYNC: db } });
        assert.equal(r.headers.get('Access-Control-Allow-Origin'), null, String(origine));
    }
});

test('sync : la base SQLite de Free se reprend telle quelle dans D1', async () => {
    const free = new DatabaseSync(':memory:');
    free.exec(SCHEMA);
    const cle = createHash('sha256').update('prevol-sync|' + ID).digest('hex');
    free.prepare('INSERT INTO blocs VALUES (?, ?, ?, ?, ?)').run(cle, 7, 'QUJD', 1_700_000_000, 1_700_000_100);
    free.prepare('INSERT INTO vols VALUES (?, ?, ?, ?, ?)').run(cle, VOL(1), "l'apostrophe", 0, 1_700_000_000);
    free.prepare('INSERT INTO debit VALUES (?, ?, ?)').run('x', 1, 1);
    const sql = versSql(free);
    assert.doesNotMatch(sql, /debit/);
    const db = baseD1();
    db.sql.exec(sql);
    const lu = await client(db).get(`?id=${ID}`);
    assert.deepEqual([lu.code, lu.corps.rev, lu.corps.blob, lu.corps.maj], [200, 7, 'QUJD', 1_700_000_000]);
    assert.equal(db.sql.prepare('SELECT blob FROM vols').get().blob, "l'apostrophe");
});

test('sync : la sauvegarde relit l’export de D1 (wrangler d1 export) en base SQLite', () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'prevol-d1-'));
    const fichier = path.join(dossier, 'prod.sqlite');
    const exportD1 = 'PRAGMA defer_foreign_keys=TRUE;\n' + SCHEMA
        + '\nINSERT INTO "blocs" ("cle","rev","blob","maj","vu") VALUES(\'' + 'a'.repeat(64) + '\',3,\'QUJD\',1700000000,1700000100);'
        + '\nINSERT INTO "vols" ("pilote","v","blob","efface","maj") VALUES(\'' + 'a'.repeat(64) + '\',\'' + VOL(2) + '\',\'l\'\'apostrophe\',0,1700000000);\n';
    sqlVersBase(exportD1, fichier);
    const db = new DatabaseSync(fichier, { readOnly: true });
    assert.equal(Object.values(db.prepare('PRAGMA integrity_check').get())[0], 'ok');
    assert.equal(db.prepare('SELECT rev FROM blocs').get().rev, 3);
    assert.equal(db.prepare('SELECT blob FROM vols').get().blob, "l'apostrophe");
    db.close();
    fs.rmSync(dossier, { recursive: true, force: true });
});
