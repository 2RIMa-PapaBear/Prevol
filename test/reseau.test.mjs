import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reseauClient } from '../serveur/reseau.mjs';

test('réseau du client : adresse IPv4 entière, préfixe /64 en IPv6', () => {
    assert.equal(reseauClient('192.0.2.7'), '192.0.2.7');
    assert.notEqual(reseauClient('192.0.2.7'), reseauClient('192.0.2.8'));
    const memes = ['2001:db8:1:2::1', '2001:DB8:1:2:ffff:ffff:ffff:ffff', '2001:0db8:0001:0002:0:0:0:9', '2001:db8:1:2:3:4:5:6'];
    assert.equal(new Set(memes.map(reseauClient)).size, 1);
    assert.notEqual(reseauClient('2001:db8:1:2::1'), reseauClient('2001:db8:1:3::1'));
    assert.equal(reseauClient('2001:db8::1'), reseauClient('2001:db8:0:0:5::'));
    assert.notEqual(reseauClient('::1'), reseauClient('2001:db8::1'));
});

test('réseau du client : une adresse IPv4 écrite en IPv6 garde sa propre limite', () => {
    assert.equal(reseauClient('::ffff:192.0.2.7'), '192.0.2.7');
    assert.notEqual(reseauClient('::ffff:192.0.2.7'), reseauClient('::ffff:192.0.2.8'));
});

test('réseau du client : en-tête absent ou illisible, une seule limite commune', () => {
    for (const a of [null, undefined, '', '   ']) assert.equal(reseauClient(a), 'inconnu');
});
