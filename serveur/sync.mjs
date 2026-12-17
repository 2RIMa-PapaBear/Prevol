import { ANCIENNES_ORIGINES } from '../js/demenagement.js';

export const TAILLE_MAX = 65536;
export const REQ_PAR_MINUTE = 30;
export const OUBLI_JOURS = 400;
export const BLOCS_MAX = 5000;
export const PURGE_ABANDON_JOURS = 30;
export const TAILLE_VOL = 65536;
export const VOLS_PAR_REQUETE = 4;
export const VOLS_PAR_PILOTE = 60;
export const VOLS_TOTAL_MAX = 25000;
const CORPS_MAX = Math.max(TAILLE_MAX, VOLS_PAR_REQUETE * (TAILLE_VOL + 64)) + 1024;
const BASE64 = /^[A-Za-z0-9+/=]+$/;
const ID_PILOTE = /^[0-9a-f]{64}$/;
const ID_VOL = /^[0-9a-f]{32}$/;

export function enTetesCors(origine) {
    if (!ANCIENNES_ORIGINES.includes(origine)) return null;
    return {
        'Access-Control-Allow-Origin': origine,
        'Access-Control-Allow-Methods': 'GET, POST, DELETE',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
        'Vary': 'Origin',
    };
}

export function reponsePreliminaire(request) {
    const cors = enTetesCors(request.headers.get('Origin'));
    return new Response(null, { status: cors ? 204 : 403, headers: cors ?? {} });
}

export function avecCors(request, reponse) {
    const cors = enTetesCors(request.headers.get('Origin'));
    if (!cors) return reponse;
    const copie = new Response(reponse.body, reponse);
    for (const [k, v] of Object.entries(cors)) copie.headers.set(k, v);
    return copie;
}

class Reponse extends Error {
    constructor(code, corps) { super('reponse'); this.code = code; this.corps = corps; }
}
const repondre = (code, corps) => { throw new Reponse(code, corps); };

function enJson(code, corps) {
    return new Response(JSON.stringify(corps), {
        status: code,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
        },
    });
}

export async function sha256Hex(texte) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texte));
    return [...new Uint8Array(h)].map(o => o.toString(16).padStart(2, '0')).join('');
}

const idVolValide = (v) => typeof v === 'string' && ID_VOL.test(v);
const blobValide = (b, max) => typeof b === 'string' && b.length <= max && BASE64.test(b);

async function lireCorps(request) {
    const brut = await request.text();
    if (new TextEncoder().encode(brut).length > CORPS_MAX) repondre(413, { erreur: 'bloc' });
    let entree;
    try { entree = JSON.parse(brut); } catch { repondre(400, { erreur: 'json' }); }
    if (!entree || typeof entree !== 'object') repondre(400, { erreur: 'json' });
    return entree;
}

async function limiterDebit(db, ip, minute) {
    const [, compte] = await db.batch([
        db.prepare('DELETE FROM debit WHERE minute < ?').bind(minute),
        db.prepare('INSERT INTO debit (ip, minute, n) VALUES (?, ?, 1) ON CONFLICT(ip, minute) DO UPDATE SET n = n + 1 RETURNING n').bind(ip, minute),
    ]);
    if (Number(compte.results?.[0]?.n ?? 0) > REQ_PAR_MINUTE) repondre(429, { erreur: 'trop de requêtes' });
}

async function purger(db, t) {
    const limite = t - OUBLI_JOURS * 86400;
    await db.batch([
        db.prepare('DELETE FROM blocs WHERE vu < ?').bind(limite),
        db.prepare('DELETE FROM vols WHERE pilote NOT IN (SELECT cle FROM blocs)'),
        db.prepare('DELETE FROM vols WHERE efface > 0 AND maj < ?').bind(limite),
    ]);
}

async function traiter(request, db, maintenant, aleatoire) {
    const t = maintenant();
    const url = new URL(request.url);
    const q = url.searchParams;
    const ip = await sha256Hex('prevol-sync|' + (request.headers.get('CF-Connecting-IP') ?? ''));
    await limiterDebit(db, ip, Math.floor(t / 60));
    if (aleatoire() < 1 / 50) await purger(db, t);

    const methode = request.method;
    const entree = methode === 'POST' ? await lireCorps(request) : {};
    const id = String(entree.id ?? q.get('id') ?? '');
    if (!ID_PILOTE.test(id)) repondre(400, { erreur: 'identifiant' });
    const cle = await sha256Hex('prevol-sync|' + id);
    const lire = () => db.prepare('SELECT rev, blob, maj FROM blocs WHERE cle = ?').bind(cle).first();

    if (methode === 'GET' && q.has('vols')) {
        const demande = q.get('vols');
        if (demande === 'liste') {
            const { results } = await db.prepare('SELECT v, efface FROM vols WHERE pilote = ?').bind(cle).all();
            repondre(200, { vols: results.map(r => ({ v: r.v, e: Number(r.efface) })) });
        }
        const ids = demande.split(',');
        if (ids.length > VOLS_PAR_REQUETE || !ids.every(idVolValide)) repondre(400, { erreur: 'vols' });
        const sortie = [];
        for (const v of ids) {
            const r = await db.prepare('SELECT v, blob FROM vols WHERE pilote = ? AND v = ? AND efface = 0').bind(cle, v).first();
            if (r) sortie.push({ v: r.v, blob: r.blob });
        }
        repondre(200, { vols: sortie });
    }

    if (methode === 'POST' && entree.vols != null) {
        const vols = entree.vols;
        if (!Array.isArray(vols) || vols.length > VOLS_PAR_REQUETE) repondre(400, { erreur: 'vols' });
        for (const vol of vols) {
            if (!vol || typeof vol !== 'object' || Array.isArray(vol) || !idVolValide(vol.v)) repondre(400, { erreur: 'vols' });
            if (!blobValide(vol.blob, TAILLE_VOL)) repondre(413, { erreur: 'vol' });
        }
        if (!await lire()) repondre(404, { erreur: 'absent' });
        const ajouts = vols.length ? await db.batch(vols.map(vol => db.prepare(
            `INSERT INTO vols (pilote, v, blob, efface, maj)
             SELECT ?1, ?2, ?3, 0, ?4
             WHERE (SELECT COUNT(*) FROM vols WHERE pilote = ?1 AND efface = 0) < ?5
               AND (SELECT COUNT(*) FROM vols WHERE efface = 0) < ?6
             ON CONFLICT(pilote, v) DO NOTHING`,
        ).bind(cle, vol.v, vol.blob, t, VOLS_PAR_PILOTE, VOLS_TOTAL_MAX))) : [];
        const nonAjoutes = vols.filter((_, i) => !(ajouts[i]?.meta?.changes > 0)).map(vol => vol.v);
        let refuses = [];
        if (nonAjoutes.length) {
            const { results } = await db.prepare(`SELECT v FROM vols WHERE pilote = ? AND v IN (${nonAjoutes.map(() => '?').join(', ')})`)
                .bind(cle, ...nonAjoutes).all();
            const presents = new Set(results.map(r => r.v));
            refuses = nonAjoutes.filter(v => !presents.has(v));
        }
        if (refuses.length) {
            const total = await db.prepare('SELECT COUNT(*) AS n FROM vols WHERE efface = 0').first('n');
            if (Number(total) >= VOLS_TOTAL_MAX) console.error('prevol-sync : stockage des vols plein');
        }
        repondre(200, { ok: true, refuses });
    }

    if (methode === 'DELETE' && q.has('vol')) {
        const v = q.get('vol');
        if (!idVolValide(v)) repondre(400, { erreur: 'vol' });
        if (!await lire()) repondre(404, { erreur: 'absent' });
        const efface = q.has('purge') ? 2 : 1;
        await db.prepare("INSERT INTO vols (pilote, v, blob, efface, maj) VALUES (?, ?, '', ?, ?) ON CONFLICT(pilote, v) DO UPDATE SET blob = '', efface = CASE WHEN vols.efface = 1 THEN 1 ELSE excluded.efface END, maj = excluded.maj")
            .bind(cle, v, efface, t).run();
        repondre(200, { ok: true });
    }

    if (methode === 'GET') {
        const b = await lire();
        if (!b) repondre(404, { erreur: 'absent' });
        await db.prepare('UPDATE blocs SET vu = ? WHERE cle = ?').bind(t, cle).run();
        repondre(200, { rev: Number(b.rev), blob: b.blob, maj: Number(b.maj) });
    }

    if (methode === 'POST') {
        const { blob, rev } = entree;
        if (!blobValide(blob, TAILLE_MAX)) repondre(413, { erreur: 'bloc' });
        if (typeof rev !== 'number' || !Number.isInteger(rev) || rev < 0) repondre(400, { erreur: 'rev' });
        const conflit = async () => {
            const b = await lire();
            repondre(409, b ? { rev: Number(b.rev), blob: b.blob, maj: Number(b.maj) } : { rev: 0 });
        };
        if (rev === 0) {
            if (await lire()) await conflit();
            const compter = () => db.prepare('SELECT COUNT(*) AS n FROM blocs').first('n');
            if (Number(await compter()) >= BLOCS_MAX) {
                await db.prepare('DELETE FROM blocs WHERE rev = 1 AND vu = maj AND vu < ?').bind(t - PURGE_ABANDON_JOURS * 86400).run();
                console.error('prevol-sync : base pleine, blocs abandonnés purgés');
                if (Number(await compter()) >= BLOCS_MAX) repondre(507, { erreur: 'stockage plein' });
            }
            const r = await db.prepare('INSERT INTO blocs (cle, rev, blob, maj, vu) VALUES (?, 1, ?, ?, ?) ON CONFLICT(cle) DO NOTHING')
                .bind(cle, blob, t, t).run();
            if (!(r.meta?.changes > 0)) await conflit();
        } else {
            const r = await db.prepare('UPDATE blocs SET rev = rev + 1, blob = ?, maj = ?, vu = ? WHERE cle = ? AND rev = ?')
                .bind(blob, t, t, cle, rev).run();
            if (!(r.meta?.changes > 0)) await conflit();
        }
        repondre(200, { rev: rev + 1, maj: t });
    }

    if (methode === 'DELETE') {
        await db.batch([
            db.prepare('DELETE FROM blocs WHERE cle = ?').bind(cle),
            db.prepare('DELETE FROM vols WHERE pilote = ?').bind(cle),
        ]);
        repondre(200, { ok: true });
    }

    repondre(405, { erreur: 'méthode' });
}

export async function traiterSync(request, db, {
    maintenant = () => Math.floor(Date.now() / 1000),
    aleatoire = Math.random,
} = {}) {
    try {
        await traiter(request, db, maintenant, aleatoire);
        return enJson(405, { erreur: 'méthode' });
    } catch (e) {
        if (e instanceof Reponse) return enJson(e.code, e.corps);
        console.error('prevol-sync : ' + (e?.message ?? e));
        return enJson(503, { erreur: 'serveur occupé' });
    }
}
