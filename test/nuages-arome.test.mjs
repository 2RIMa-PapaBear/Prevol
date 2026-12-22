import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accelererHorloge } from './aide-horloge.mjs';

accelererHorloge();

const { lireGrib } = await import('../js/grib.js');
const N = await import('../js/nuages-arome.js');
const { creerMagasinNuages } = await import('../js/nuages-arome-ui.js');
const { I18N } = await import('../js/core.js');
const R = await import('../worker/nuages-arome.mjs');
const { oublierJeton } = await import('../worker/meteofrance.mjs');
const { default: worker } = await import('../worker/index.js');

const H = 3600e3;
const CALCUL = Date.parse('2026-12-22T06:00:00Z');
const [HAUT, MOYEN, BAS] = N.ETAGES_NUAGES;

function section(numero, longueur, remplir = () => {}) {
    const v = new DataView(new ArrayBuffer(longueur));
    v.setUint32(0, longueur);
    v.setUint8(4, numero);
    remplir(v);
    return Buffer.from(v.buffer);
}

function grib({ octets = [0, 100, 200, 20, 40, 60], ni = 3, nj = 2, nord = 48e6, ouest = 354e6, parametre = 3, echeance = 7, points = octets.length, bits = 8, reference = 0, masque = null, gabarit = 0, balayage = 0, unite = 1 } = {}) {
    const corps = Buffer.concat([
        section(1, 21, v => { v.setUint16(12, 2026); [12, 22, 6, 0, 0].forEach((x, i) => v.setUint8(14 + i, x)); }),
        section(3, 72, v => {
            v.setUint32(6, ni * nj);
            v.setUint32(30, ni); v.setUint32(34, nj);
            v.setUint32(46, nord); v.setUint32(50, ouest);
            v.setUint32(63, 1e6); v.setUint32(67, 1e6);
            v.setUint8(71, balayage);
        }),
        section(4, 34, v => { v.setUint8(9, 6); v.setUint8(10, parametre); v.setUint8(17, unite); v.setUint32(18, echeance); }),
        section(5, 21, v => { v.setUint32(5, points); v.setUint16(9, gabarit); v.setFloat32(11, reference); v.setUint16(15, 0x8001); v.setUint8(19, bits); }),
        section(6, masque ? 6 + masque.length : 6, v => { v.setUint8(5, masque ? 0 : 255); masque?.forEach((m, i) => v.setUint8(6 + i, m)); }),
        section(7, 5 + octets.length, v => octets.forEach((o, i) => v.setUint8(5 + i, o))),
        Buffer.from('7777'),
    ]);
    const tete = Buffer.alloc(16);
    tete.write('GRIB'); tete[7] = 2; tete.writeUInt32BE(16 + corps.length, 12);
    return new Uint8Array(Buffer.concat([tete, corps])).buffer;
}

test('GRIB : pourcentages, position, calcul et échéance', () => {
    const g = lireGrib(grib());
    assert.deepEqual([...g.valeurs], [0, 50, 100, 10, 20, 30]);
    assert.deepEqual([g.ni, g.nj, g.nord, g.ouest, g.pasLon, g.pasLat], [3, 2, 48, -6, 1, 1]);
    assert.deepEqual([g.categorie, g.parametre, g.calcul, g.echeance], [6, 3, CALCUL, CALCUL + 7 * H]);
});

test('GRIB : latitude sud écrite en signe et valeur absolue', () => {
    assert.equal(lireGrib(grib({ nord: (0x80000000 | 5e6) >>> 0 })).nord, -5);
});

test('GRIB : point hors modèle = inconnu, jamais ciel clair', () => {
    const g = lireGrib(grib({ octets: [100, 200], masque: [0b01000100] }));
    assert.deepEqual([...g.valeurs], [NaN, 50, NaN, NaN, NaN, 100]);
});

test('GRIB : champ uniforme codé sur zéro bit, valeurs codées sur 12 bits', () => {
    assert.deepEqual([...lireGrib(grib({ octets: [], points: 6, bits: 0, reference: 100 })).valeurs], [100, 100, 100, 100, 100, 100]);
    assert.deepEqual([...lireGrib(grib({ octets: [0x00, 0x20, 0xC8], ni: 2, nj: 1, bits: 12, points: 2 })).valeurs], [1, 100]);
});

test('GRIB : réponse illisible refusée au lieu d’être dessinée', () => {
    assert.throws(() => lireGrib(new TextEncoder().encode('<ServiceExceptionReport/>').buffer), /non GRIB2/);
    assert.throws(() => lireGrib(grib().slice(0, 120)));
    assert.throws(() => lireGrib(grib({ gabarit: 42 })), /codage/);
    assert.throws(() => lireGrib(grib({ balayage: 64 })), /grille/);
    assert.throws(() => lireGrib(grib({ unite: 0 })), /non horaire/);
    assert.throws(() => lireGrib(grib({ points: 9 })), /incomplètes/);
    assert.throws(() => lireGrib(grib({ octets: [1, 2, 3, 4], points: 4 })), /GRIB|undefined|incohérent/);
});

test('heures proposées : de l’heure en cours à 12 h plus tard, en UTC', () => {
    const h = N.heuresProposees(Date.parse('2026-12-22T15:59:00Z'));
    assert.equal(h.length, 13);
    assert.equal(N.heureRelais(h[0]), '2026-12-22T15Z');
    assert.equal(N.heureRelais(h[12]), '2026-12-23T03Z');
    assert.equal(N.heureZ(h[12]), '03:00 Z');
});

test('champ reçu : étage et heure demandés, sinon refusé', () => {
    const g = lireGrib(grib());
    assert.equal(N.champAttendu(g, BAS, CALCUL + 7 * H), true);
    assert.equal(N.champAttendu(g, MOYEN, CALCUL + 7 * H), false);
    assert.equal(N.champAttendu(g, BAS, CALCUL + 8 * H), false);
    assert.equal(N.champAttendu({ ...g, categorie: 1 }, BAS, CALCUL + 7 * H), false);
});

test('couverture : interpolée entre les points, bornée à 0-100 %, inconnue hors de la zone', () => {
    const g = lireGrib(grib());
    assert.equal(N.couverture(g, 48, -5), 50);
    assert.equal(N.couverture(g, 47.5, -5.5), 20);
    assert.equal(N.couverture(g, 47, -4), 30);
    assert.equal(N.couverture({ ...g, valeurs: g.valeurs.map(() => 100.4) }, 47.5, -5), 100);
    for (const [lat, lon] of [[48.01, -5], [46.99, -5], [47.5, -6.01], [47.5, -3.99]]) assert.ok(Number.isNaN(N.couverture(g, lat, lon)));
});

test('teinte : proportionnelle à la couverture, rien sous 10 % ni sans donnée', () => {
    assert.equal(N.opaciteNuages(100, 0.5), 0.5);
    assert.equal(N.opaciteNuages(50, 0.5), 0.25);
    assert.equal(N.opaciteNuages(9.9, 0.5), 0);
    assert.equal(N.opaciteNuages(NaN, 0.5), 0);
});

const uniforme = (valeur, zone = {}) => ({ ni: 2, nj: 2, nord: 60, ouest: -10, pasLon: 30, pasLat: 30, valeurs: new Float32Array(4).fill(valeur), ...zone });

test('tuile : couleur et opacité de l’étage, transparente hors de la zone', () => {
    const t = N.peindreTuile([{ champ: uniforme(100), teinte: [51, 65, 85], opacite: 0.5 }], { x: 16, y: 11, z: 5 }, 4);
    assert.equal(t.length, 64);
    assert.deepEqual([...t.slice(0, 4)], [51, 65, 85, 128]);
    const loin = N.peindreTuile([{ champ: uniforme(100), teinte: [51, 65, 85], opacite: 0.5 }], { x: 2, y: 11, z: 5 }, 4);
    assert.ok(loin.every(o => o === 0));
});

test('tuile : l’étage dessiné en dernier domine, les opacités se cumulent', () => {
    const t = N.peindreTuile([
        { champ: uniforme(100), teinte: [200, 0, 0], opacite: 0.5 },
        { champ: uniforme(100), teinte: [0, 200, 0], opacite: 0.5 },
    ], { x: 16, y: 11, z: 5 }, 1);
    assert.deepEqual([...t], [67, 133, 0, 191]);
    assert.deepEqual(N.ETAGES_NUAGES.map(e => e.id), ['haut', 'moyen', 'bas']);
});

test('tuile : latitude Web Mercator, limite de la zone au bon pixel', () => {
    const champ = uniforme(100, { nord: 66.51326 / 2, pasLat: 20 });
    const t = N.peindreTuile([{ champ, teinte: [1, 1, 1], opacite: 1 }], { x: 0, y: 0, z: 0 }, 256);
    const alpha = (ligne) => t[(ligne * 256 + 130) * 4 + 3];
    const attendu = Math.ceil(128 - 128 / Math.PI * Math.asinh(Math.tan(champ.nord * Math.PI / 180)) - 0.5);
    assert.equal(alpha(attendu - 1), 0);
    assert.equal(alpha(attendu), 255);
});

test('heures à charger : celle de l’instant, ou les deux qui l’encadrent', () => {
    const iso = (l) => l.map(N.heureRelais).map(h => h.slice(11));
    assert.deepEqual(iso(N.heuresEncadrantes(CALCUL)), ['06Z']);
    assert.deepEqual(iso(N.heuresEncadrantes(CALCUL + 10 * 60e3)), ['06Z', '07Z']);
    assert.deepEqual(iso(N.heuresCouvrantes(CALCUL + 30 * 60e3, CALCUL + 3.2 * H)), ['06Z', '07Z', '08Z', '09Z', '10Z']);
    assert.deepEqual(iso(N.heuresCouvrantes(CALCUL, CALCUL + H)), ['06Z', '07Z']);
});

test('retour du radar au curseur : heure proposée la plus proche', () => {
    const heures = N.heuresProposees(CALCUL);
    assert.equal(N.heureLaPlusProche(CALCUL + 40 * 60e3, heures), CALCUL + H);
    assert.equal(N.heureLaPlusProche(CALCUL + 20 * 60e3, heures), CALCUL);
    assert.equal(N.heureLaPlusProche(CALCUL - 2 * H, heures), CALCUL);
});

test('nuages à la minute du radar : proportion entre les deux heures, calcul le plus ancien', () => {
    const a = { echeance: CALCUL, calcul: 200, valeurs: new Float32Array([0, 80, NaN]) };
    const b = { echeance: CALCUL + H, calcul: 100, valeurs: new Float32Array([60, 20, 50]) };
    const m = N.champAlInstant([a, b], CALCUL + 10 * 60e3);
    assert.deepEqual([...m.valeurs].map(Math.round), [10, 70, NaN]);
    assert.equal(m.calcul, 100);
    assert.equal(N.champAlInstant([a], CALCUL), a);
});

test('ligne d’état : source, calcul le plus ancien, étages manquants nommés', () => {
    const base = { heureMs: CALCUL + 9 * H, champs: [], enCours: [], absents: [] };
    assert.equal(N.legendeHeure({ ...base, champs: [{ calcul: CALCUL }, { calcul: CALCUL - 3 * H }] }, I18N.fr), '15:00 Z · prévision AROME, calcul de 03:00 Z');
    assert.equal(N.legendeHeure({ ...base, absents: [BAS, HAUT] }, I18N.fr), '15:00 Z · indisponible : Bas, Haut');
    assert.equal(N.legendeHeure({ ...base, enCours: [BAS] }, I18N.en), '15:00 Z · loading…');
    assert.equal(N.legendeHeure({ ...base, heureMs: CALCUL + 10 * 60e3, champs: [{ calcul: CALCUL }], radar: true }, I18N.fr), 'prévision AROME, calcul de 06:00 Z');
});

test('textes : la couche dit qu’elle ne donne pas la base des nuages, en français et en anglais', () => {
    assert.match(I18N.fr.nuagesNote, /pas la hauteur de leur base/);
    assert.match(I18N.en.nuagesNote, /not the height of its base/);
});

test('magasin : un champ demandé une fois, même en deux appels simultanés, relu après 30 min', async () => {
    let t = CALCUL + 7 * H;
    const h = CALCUL + 7 * H, appels = [];
    const m = creerMagasinNuages({ telecharger: async (u) => { appels.push(u); return new Response(grib()); }, maintenant: () => t });
    assert.deepEqual([m.lire(BAS, h), m.etat(BAS, h)], [null, 'a-demander']);
    const deux = [m.charger(BAS, h), m.charger(BAS, h)];
    assert.equal(m.etat(BAS, h), 'en-vol');
    await Promise.all(deux);
    await m.charger(BAS, h);
    assert.equal(appels.length, 1);
    assert.match(appels[0], /\/nuages\?etage=bas&heure=2026-12-22T13Z$/);
    assert.deepEqual([m.lire(BAS, h).parametre, m.etat(BAS, h)], [3, 'pret']);
    t += 30 * 60e3;
    assert.deepEqual([m.lire(BAS, h), m.etat(BAS, h)], [null, 'a-demander']);
});

test('magasin : échec signalé, retenté après une minute, champ d’un autre étage refusé', async () => {
    let t = CALCUL + 7 * H, reponse = () => new Response('{}', { status: 502 });
    const h = CALCUL + 7 * H;
    const m = creerMagasinNuages({ telecharger: async () => reponse(), maintenant: () => t });
    await assert.rejects(m.charger(BAS, h), /502/);
    assert.equal(m.etat(BAS, h), 'echec');
    t += 60e3;
    assert.equal(m.etat(BAS, h), 'a-demander');
    reponse = () => new Response(grib());
    await assert.rejects(m.charger(MOYEN, h), /inattendu/);
    await m.charger(BAS, h);
    assert.equal(m.etat(BAS, h), 'pret');
});

test('magasin : 24 champs au plus en mémoire, le plus ancien part le premier', async () => {
    let echeance = 0;
    const m = creerMagasinNuages({ telecharger: async () => new Response(grib({ echeance })), maintenant: () => CALCUL });
    for (echeance = 1; echeance <= 25; echeance++) await m.charger(BAS, CALCUL + echeance * H);
    assert.deepEqual([1, 2, 25].map(e => m.etat(BAS, CALCUL + e * H)), ['a-demander', 'pret', 'pret']);
});

test('relais : heure entière, des images passées du radar à 12 h plus tard', () => {
    const t = Date.parse('2026-12-22T12:30:00Z');
    assert.equal(R.lireHeure('2026-12-22T15Z', t), Date.parse('2026-12-22T15:00:00Z'));
    assert.equal(R.lireHeure('2026-12-23T01Z', t), Date.parse('2026-12-23T01:00:00Z'));
    assert.equal(R.lireHeure('2026-12-22T09Z', t), Date.parse('2026-12-22T09:00:00Z'));
    for (const h of [null, '', '2026-12-22T15:00Z', '2026-12-22T08Z', '2026-12-23T03Z', '2026-13-45T99Z']) assert.equal(R.lireHeure(h, t), null);
});

test('relais : dernier calcul publié (2 h après son heure), puis les deux précédents', () => {
    const iso = (e, t) => R.calculsAEssayer(Date.parse(e), Date.parse(t)).map(ms => new Date(ms).toISOString().slice(8, 13));
    assert.deepEqual(iso('2026-12-22T15:00:00Z', '2026-12-22T12:30:00Z'), ['22T09', '22T06', '22T03']);
    assert.deepEqual(iso('2026-12-22T15:00:00Z', '2026-12-22T10:59:00Z'), ['22T06', '22T03', '22T00']);
    assert.deepEqual(iso('2026-12-22T09:00:00Z', '2026-12-22T11:00:00Z'), ['22T06', '22T03']);
});

test('relais : adresse AROME, étage et zone France', () => {
    const p = new URL(R.urlNuages('moyen', CALCUL, CALCUL + 9 * H)).searchParams;
    assert.equal(p.get('coverageid'), 'MEDIUM_CLOUD_COVER__GROUND_OR_WATER_SURFACE___2026-12-22T06.00.00Z');
    assert.deepEqual(p.getAll('subset'), ['time(2026-12-22T15:00:00Z)', 'lat(41,51.5)', 'long(-6,10)']);
    assert.equal(p.get('format'), 'application/wmo-grib');
});

function installer(champ) {
    const store = new Map(), appels = [], jetons = [];
    const avant = globalThis.fetch;
    globalThis.caches = { default: { match: async (r) => store.get(r.url)?.clone(), put: async (r, x) => { store.set(r.url, x); } } };
    globalThis.fetch = async (u) => {
        if (String(u).endsWith('/token')) { jetons.push(u); return new Response('{"access_token":"j1","expires_in":3600}'); }
        appels.push(String(u));
        return champ(appels.length);
    };
    oublierJeton();
    const env = { METEOFRANCE_APPLICATION_ID: 'secret' }, ctx = { waitUntil: p => p };
    const maintenant = Date.parse('2026-12-22T12:30:00Z');
    return {
        store, appels, jetons, env, ctx,
        demander: (etage = 'bas', heure = '2026-12-22T15Z', e = env) => R.nuagesArome(new URLSearchParams({ etage, heure }), e, ctx, maintenant),
        fin: () => { globalThis.fetch = avant; delete globalThis.caches; },
    };
}

test('relais : calcul pas encore publié = calcul précédent, réponse gardée 30 min', async () => {
    const x = installer((n) => (n === 1 ? new Response('', { status: 404 }) : new Response(grib({ echeance: 9 }))));
    try {
        const r = await x.demander();
        assert.deepEqual([r.status, r.type, x.appels.length], [200, 'application/octet-stream', 2]);
        assert.match(x.appels[0], /T09\.00\.00Z/);
        assert.match(x.appels[1], /T06\.00\.00Z/);
        const b = await x.demander();
        assert.deepEqual([b.status, x.appels.length], [200, 2]);
        assert.equal(lireGrib(b.corps).echeance, CALCUL + 9 * H);
        assert.match([...x.store.values()][0].headers.get('Cache-Control'), /max-age=1800$/);
    } finally { x.fin(); }
});

test('relais : un seul jeton Météo-France pour les trois étages', async () => {
    const x = installer(() => new Response(grib({ echeance: 9 })));
    try {
        for (const etage of ['bas', 'moyen', 'haut']) assert.equal((await x.demander(etage)).status, 200);
        assert.deepEqual([x.appels.length, x.jetons.length], [3, 1]);
    } finally { x.fin(); }
});

test('relais : quota, page d’erreur ou calcul absent = erreur gardée une minute, jamais un champ vide', async () => {
    for (const [champ, attendus] of [
        [() => new Response('', { status: 429 }), 1],
        [() => new Response('<ExceptionReport/> réponse XML au lieu du champ'), 1],
        [() => new Response('', { status: 404 }), 3],
    ]) {
        const x = installer(champ);
        try {
            assert.equal((await x.demander()).status, 502);
            assert.equal((await x.demander()).status, 502);
            assert.equal(x.appels.length, attendus);
            assert.match([...x.store.values()][0].headers.get('Cache-Control'), /max-age=60$/);
        } finally { x.fin(); }
    }
});

test('relais /nuages : étage ou heure hors liste, secret absent, origine inconnue refusés sans appel', async () => {
    const x = installer(() => new Response(grib()));
    try {
        assert.equal((await x.demander('brouillard')).status, 400);
        assert.equal((await x.demander('toString')).status, 400);
        assert.equal((await x.demander('bas', 'demain')).status, 400);
        assert.equal((await x.demander('bas', '2026-12-22T15Z', {})).status, 503);
        const appel = (origin) => worker.fetch(new Request('https://r.test/nuages?etage=x', { headers: { Origin: origin } }), x.env, x.ctx);
        assert.equal((await appel('https://ailleurs.example')).status, 403);
        assert.equal((await appel('https://prevol-vfr.fr')).status, 400);
        assert.equal(x.appels.length, 0);
    } finally { x.fin(); }
});
