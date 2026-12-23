import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nouveauCode, identifiantVol } from '../js/sync-core.js';
import { alleger, compacter, decompacter, emballerVol, deballerVol, planifierVols, TAILLE_VOL_MAX, VOLS_PAR_ENVOI } from '../js/sync-vols.js';

const T0 = Date.UTC(2026, 11, 8, 10);
function vol(n, { pas = 1000, bruit = false } = {}) {
    const pts = [];
    for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 4;
        pts.push({
            t: T0 + i * pas + 37, lat: 48.5 + 0.3 * Math.sin(a) + (bruit ? (Math.random() - .5) * 1e-3 : 0),
            lon: -3 + 0.5 * Math.cos(a) + (bruit ? (Math.random() - .5) * 1e-3 : 0),
            alt: 600 + 300 * Math.sin(i / 500) + (bruit ? Math.random() * 20 : 0), spd: 50 + (bruit ? Math.random() * 5 : 0),
            hdg: (a * 180 / Math.PI + 90) % 360, acc: 6,
        });
    }
    return { id: T0, startedAt: new Date(T0).toISOString(), endedAt: new Date(T0 + n * pas).toISOString(), flightStartT: T0 + 60000, pts };
}

test('vol compacté : position au mètre, altitude, vitesse, route et heures conservées', () => {
    const v = vol(300);
    const r = decompacter(JSON.parse(JSON.stringify(compacter(v, v.pts))));
    assert.equal(r.pts.length, 300);
    assert.deepEqual([r.id, r.startedAt, r.endedAt, r.flightStartT], [v.id, v.startedAt, v.endedAt, v.flightStartT]);
    v.pts.forEach((p, i) => {
        const q = r.pts[i];
        assert.ok(Math.abs(q.t - p.t) <= 50);
        assert.ok(Math.abs(q.lat - p.lat) * 111000 < 1 && Math.abs(q.lon - p.lon) * 74000 < 1);
        assert.equal(q.alt, Math.round(p.alt));
        assert.ok(Math.abs(q.spd - p.spd) <= 0.05);
        assert.equal(q.hdg, Math.round(p.hdg));
    });
    assert.equal(r.recu, true);
});

test('Audit 23/12, C-13 : un vol reçu dont l’identifiant ou une valeur n’est pas du bon type est refusé', () => {
    const bon = () => JSON.parse(JSON.stringify(compacter(vol(3), vol(3).pts)));
    const balise = '1"><b>faux</b>';
    assert.equal(decompacter(bon()).pts.length, 3);
    assert.equal(decompacter({ ...bon(), deb: null, fin: null, dec: null }).id, T0);
    const refuses = { id: [balise, String(T0), 0, -1, 1.5, null, undefined, {}], t0: [balise, null], dec: [balise], deb: [3, {}], fin: [3, {}], t: ['abc', null] };
    for (const [nom, valeurs] of Object.entries(refuses)) {
        for (const valeur of valeurs) assert.throws(() => decompacter({ ...bon(), [nom]: valeur }), /vol illisible/, `${nom} : ${valeur}`);
    }
    for (const nom of ['t', 'la', 'lo', 'al', 'sp', 'hd', 'ac']) {
        assert.throws(() => decompacter({ ...bon(), [nom]: bon()[nom].with(1, balise) }), /vol illisible/, nom);
        assert.throws(() => decompacter({ ...bon(), [nom]: undefined }), /vol illisible/, nom);
        assert.throws(() => decompacter({ ...bon(), [nom]: nom === 't' ? [0, 1] : [0] }), /vol illisible/, nom);
        const vide = { ...bon(), [nom]: bon()[nom].with(1, null) };
        if (['t', 'la', 'lo'].includes(nom)) assert.throws(() => decompacter(vide), /vol illisible/, nom);
        else assert.equal(decompacter(vide).pts.length, 3, nom);
    }
    for (const c of [null, undefined, 'x', 3, [], {}, { ...bon(), f: 2 }]) assert.throws(() => decompacter(c), /vol illisible/);
});

test('allègement : relevés imprécis écartés, premier et dernier points gardés, virages gardés', () => {
    const v = vol(600);
    v.pts[10].acc = 400;
    const a = alleger(v.pts, 10);
    assert.ok(!a.includes(v.pts[10]));
    assert.equal(a[0], v.pts[0]);
    assert.equal(a.at(-1), v.pts.at(-1));
    assert.ok(a.length < 300);
    for (let i = 1; i < a.length; i++) assert.ok(a[i].t - a[i - 1].t <= 12000);
    const tousImprecis = v.pts.slice(0, 5).map(p => ({ ...p, acc: 500 }));
    assert.equal(alleger(tousImprecis, 1).length, 5);
});

test('vol chiffré : aller-retour, illisible avec un autre code, sous 64 Ko même pour 5 h bruitées', async () => {
    const code = nouveauCode();
    const v = vol(1800);
    const blob = await emballerVol(code, v);
    const r = await deballerVol(code, blob);
    assert.equal(r.pts.length, 1800);
    await assert.rejects(deballerVol(nouveauCode(), blob));
    const long = vol(18000, { bruit: true });
    const gros = await emballerVol(code, long);
    assert.ok(gros && gros.length <= TAILLE_VOL_MAX);
    const r2 = await deballerVol(code, gros);
    assert.equal(r2.pts[0].t, long.pts[0].t);
    assert.equal(r2.pts.at(-1).t, long.pts.at(-1).t);
});

test('identifiant de vol : stable, propre au code, sans la date en clair', async () => {
    const code = nouveauCode();
    const id = await identifiantVol(code, T0);
    assert.match(id, /^[0-9a-f]{32}$/);
    assert.equal(await identifiantVol(code, T0), id);
    assert.notEqual(await identifiantVol(nouveauCode(), T0), id);
    assert.notEqual(await identifiantVol(code, T0 + 1), id);
    assert.ok(!id.includes(String(T0)));
});

test('plan : envoie les vols terminés absents, reçoit les nouveaux, efface ceux supprimés ailleurs', () => {
    const locaux = [
        { id: 1, v: 'a', termine: true },
        { id: 2, v: 'b', termine: true },
        { id: 3, v: 'c', termine: false },
        { id: 4, v: 'd', termine: true },
        { id: 5, v: 'e', termine: true },
    ];
    const serveur = [{ v: 'b', e: 0 }, { v: 'd', e: 1 }, { v: 'e', e: 2 }, { v: 'x', e: 0 }, { v: 'y', e: 1 }, { v: 'z', e: 0 }];
    assert.deepEqual(planifierVols({ locaux, serveur, ignores: ['z'] }), { aEnvoyer: [1], aRecevoir: ['x'], aEffacerIci: [4] });
});

test('sync.php : table des vols, limites par pilote et effacement avec le bloc', () => {
    const php = fs.readFileSync(new URL('../sync/sync.php', import.meta.url), 'utf8');
    assert.match(php, /CREATE TABLE IF NOT EXISTS vols/);
    assert.equal(Number(php.match(/const TAILLE_VOL = (\d+);/)[1]), TAILLE_VOL_MAX);
    assert.equal(Number(php.match(/const VOLS_PAR_REQUETE = (\d+);/)[1]), VOLS_PAR_ENVOI);
    assert.match(php, /DELETE FROM vols WHERE pilote = \?/);
});
