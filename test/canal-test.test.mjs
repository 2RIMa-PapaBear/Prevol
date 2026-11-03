import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SCRIPT = fs.readFileSync(new URL('../js/canal-test.js', import.meta.url), 'utf8');

// Faux navigateur : un Storage à clés réelles et une fabrique IndexedDB qui note les noms ouverts.
function navigateur(chemin, donnees = {}) {
    class Storage {
        constructor() { this._m = new Map(Object.entries(donnees)); }
        get length() { return this._m.size; }
        key(i) { return [...this._m.keys()][i] ?? null; }
        getItem(k) { return this._m.has(k) ? this._m.get(k) : null; }
        setItem(k, v) { this._m.set(k, String(v)); }
        removeItem(k) { this._m.delete(k); }
    }
    const ouvertes = [];
    class IDBFactory {
        open(nom) { ouvertes.push(nom); return {}; }
        deleteDatabase(nom) { ouvertes.push(`suppr:${nom}`); return {}; }
    }
    const localStorage = new Storage();
    const sessionStorage = new Storage();
    const ctx = { Storage, IDBFactory, location: { pathname: chemin }, localStorage, sessionStorage, indexedDB: new IDBFactory() };
    ctx.window = ctx;
    vm.runInNewContext(SCRIPT, ctx);
    return { ctx, brut: localStorage._m, ouvertes };
}

test('S7 (audit 25/10) : le canal test écrit sous son préfixe, jamais dans les données de la prod', () => {
    const { ctx, brut } = navigateur('/test/', { 'ac-fleet': '[prod]' });
    ctx.localStorage.setItem('ac-fleet', '[essai]');
    assert.equal(brut.get('ac-fleet'), '[prod]');
    assert.equal(brut.get('test:ac-fleet'), '[essai]');
    assert.equal(ctx.localStorage.getItem('ac-fleet'), '[essai]');
    ctx.localStorage.removeItem('ac-fleet');
    assert.equal(brut.get('ac-fleet'), '[prod]');
});

test('S7 : au premier lancement du canal test, les réglages de la prod sont recopiés une fois', () => {
    const { ctx, brut } = navigateur('/test/index.html', { 'theme-mode': 'dark' });
    assert.equal(ctx.localStorage.getItem('theme-mode'), 'dark');
    assert.ok(brut.has('test:__copie'));
    brut.set('theme-mode', 'light');
    const relance = navigateur('/test/', Object.fromEntries(brut));
    assert.equal(relance.ctx.localStorage.getItem('theme-mode'), 'dark');
    vm.runInNewContext(SCRIPT, ctx);
    ctx.localStorage.setItem('k', 'v');
    assert.equal(brut.get('test:k'), 'v');
});

test('S7 : bases IndexedDB du canal test préfixées, sessionStorage intact', () => {
    const { ctx, ouvertes } = navigateur('/test/');
    ctx.indexedDB.open('gps-vols', 1);
    ctx.indexedDB.deleteDatabase('sia-cache');
    assert.deepEqual(ouvertes, ['test:gps-vols', 'suppr:test:sia-cache']);
    ctx.sessionStorage.setItem('x', '1');
    assert.equal(ctx.sessionStorage._m.get('x'), '1');
});

test('S7 : la prod et le local ne sont pas touchés', () => {
    for (const chemin of ['/', '/index.html', '/testeur/']) {
        const { ctx, brut, ouvertes } = navigateur(chemin, { a: '1' });
        ctx.localStorage.setItem('b', '2');
        ctx.indexedDB.open('db');
        assert.deepEqual([...brut.keys()], ['a', 'b']);
        assert.deepEqual(ouvertes, ['db']);
    }
});
