import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { nouveauCode, chiffrer, dechiffrer } from '../js/sync-core.js';
import { I18N } from '../js/core.js';

function stockage() {
    const m = new Map();
    return {
        get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null,
        getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k),
    };
}
const serveur = { bloc: null, envois: 0 };
const json = (status, corps) => new Response(JSON.stringify(corps), { status });
globalThis.location = { origin: 'https://ex.test', pathname: '/', href: 'https://ex.test/' };
globalThis.window = globalThis;
globalThis.fetch = async (url, { method, body }) => {
    if (method === 'GET') return serveur.bloc ? json(200, { ...serveur.bloc, maj: 1 }) : json(404, { erreur: 'absent' });
    serveur.envois++;
    const { rev, blob } = JSON.parse(body);
    if (rev !== (serveur.bloc?.rev ?? 0)) return json(409, serveur.bloc ?? { rev: 0 });
    serveur.bloc = { rev: rev + 1, blob };
    return json(200, { rev: rev + 1, maj: 1 });
};
const { synchroniser } = await import('../js/sync-ui.js');
const AVION = '[{"id":"essai","emptyMassKg":560}]';
let code;

beforeEach(async () => {
    Object.defineProperty(globalThis, 'localStorage', { value: stockage(), configurable: true, writable: true });
    serveur.bloc = null; serveur.envois = 0;
    code = nouveauCode();
    localStorage.setItem('sync-code', code);
    localStorage.setItem('ac-fleet', AVION);
    localStorage.setItem('favorites', '["LFRV"]');
    assert.equal((await synchroniser()).action, 'envoyer');
});

test('serveur vidé après une synchro : la flotte et les favoris restent sur l’appareil, rien n’est renvoyé sans le pilote', async () => {
    serveur.bloc = null;
    const r = await synchroniser();
    assert.deepEqual([localStorage.getItem('ac-fleet'), localStorage.getItem('favorites')], [AVION, '["LFRV"]']);
    assert.deepEqual([r.action, r.absent, serveur.envois], ['absent', true, 1]);
    assert.equal((await synchroniser()).absent, true);
});

test('serveur vidé et flotte modifiée ici : rien n’est perdu ni renvoyé d’office', async () => {
    serveur.bloc = null;
    localStorage.setItem('ac-fleet', '[]');
    assert.equal((await synchroniser()).absent, true);
    assert.equal(serveur.envois, 1);
});

test('serveur vidé, le pilote choisit de renvoyer ses réglages', async () => {
    serveur.bloc = null;
    assert.equal((await synchroniser('local')).action, 'envoyer');
    assert.equal(serveur.bloc.rev, 1);
    assert.equal((await dechiffrer(code, serveur.bloc.blob)).donnees['ac-fleet'], AVION);
    assert.equal((await synchroniser()).action, 'rien');
});

test('serveur vidé : « prendre les données du serveur » n’efface pas l’appareil', async () => {
    serveur.bloc = null;
    assert.equal((await synchroniser('serveur')).absent, true);
    assert.equal(localStorage.getItem('ac-fleet'), AVION);
});

test('ancienne copie du bloc rendue à la place de la récente : la masse corrigée n’est pas remplacée', async () => {
    const ancien = serveur.bloc;
    const corrige = AVION.replace('560', '580');
    localStorage.setItem('ac-fleet', corrige);
    assert.equal((await synchroniser()).action, 'envoyer');
    serveur.bloc = ancien;
    assert.equal((await synchroniser()).conflit, true);
    assert.equal(localStorage.getItem('ac-fleet'), corrige);
});

test('témoin : une vraie modification venue d’un autre appareil est reçue', async () => {
    const recu = AVION.replace('560', '600');
    serveur.bloc = { rev: 2, blob: await chiffrer(code, { v: 1, donnees: { 'ac-fleet': recu } }) };
    assert.deepEqual(await synchroniser(), { action: 'recevoir', recu: true });
    assert.equal(localStorage.getItem('ac-fleet'), recu);
    assert.equal(localStorage.getItem('favorites'), null);
});

test('les textes du serveur vide existent en français et en anglais', () => {
    for (const k of ['syncAbsent', 'syncRenvoyer', 'syncDesactiver']) for (const l of ['fr', 'en']) assert.ok(I18N[l][k], `${l}.${k}`);
});

test('Audit 23/12, C-04 : plafond du jour atteint, le message le dit et l’appareil garde ses données', async () => {
    const normal = globalThis.fetch;
    try {
        for (const [erreur, cle] of [['plafond du jour', 'syncErrJour'], ['trop de requêtes', 'syncErrDebit']]) {
            globalThis.fetch = async () => json(429, { erreur });
            const r = await synchroniser();
            assert.deepEqual([r.action, r.erreur], ['erreur', I18N.fr[cle]]);
            assert.ok(I18N.en[cle]);
        }
        assert.equal(localStorage.getItem('ac-fleet'), AVION);
    } finally { globalThis.fetch = normal; }
});
