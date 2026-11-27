import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { etatVoyant } from '../js/wake-lock.js';

test('voyant GPS : quatre états, la forme change avec la couleur', () => {
    assert.equal(etatVoyant('off', { supporte: true, actif: true }), null, 'suivi arrêté : pas de LED');
    assert.deepEqual(etatVoyant('follow', { supporte: true, actif: true }), { cls: 'lock-ok', cle: 'voyantLock' });
    assert.deepEqual(etatVoyant('recenter', { supporte: true, actif: false }), { cls: 'lock-perdu', cle: 'voyantLibere' },
        'verrou libéré ou refusé par le système');
    assert.deepEqual(etatVoyant('follow', { supporte: false, actif: false }), { cls: 'lock-perdu', cle: 'voyantNoLock' },
        'navigateur sans verrou d’écran');
});

test('voyant GPS : chaque état a son texte FR et EN, et un style distinct', () => {
    const src = fs.readFileSync(new URL('../js/gps.js', import.meta.url), 'utf8');
    for (const cle of ['voyantLock', 'voyantLibere', 'voyantNoLock']) {
        assert.equal(src.match(new RegExp(`\\b${cle}: '`, 'g'))?.length, 2, `${cle} en FR et en EN`);
    }
    assert.match(src, /\.gps-led\.on\.lock-perdu::after \{ background: transparent; border:/, 'anneau creux, pas seulement une couleur');
    assert.match(src, /setAttribute\('aria-label', label\)/, 'état lisible au toucher et par un lecteur d’écran');
    assert.doesNotMatch(src, /navigator\.wakeLock/, 'un seul verrou d’écran, celui de wake-lock.js');
});
