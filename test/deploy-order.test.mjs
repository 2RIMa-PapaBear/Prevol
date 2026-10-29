import test from 'node:test';
import { deepEqual } from 'node:assert/strict';
import { ordreUpload, airacDe } from '../scripts/deploy-order.mjs';

test('ordreUpload : index.html puis sw.js toujours EN DERNIER (S8, audit 25/10)', () => {
    deepEqual(ordreUpload(['css/style.css', 'index.html', 'js/app.js', 'sw.js', 'js/core.js']),
        ['css/style.css', 'js/app.js', 'js/core.js', 'index.html', 'sw.js']);
    deepEqual(ordreUpload(['sw.js', 'index.html']), ['index.html', 'sw.js']);
    deepEqual(ordreUpload(['js/app.js']), ['js/app.js'], 'sans shell : inchangé');
    deepEqual(ordreUpload([]), []);
});

test('ftpSecure : FTP chiffré par défaut, repli explicite seulement (S5, audit 25/10)', async () => {
    const { ftpSecure } = await import('../scripts/ftp-config.mjs');
    const { equal } = await import('node:assert/strict');
    equal(ftpSecure(undefined, {}), true, 'défaut : TLS');
    equal(ftpSecure(true, { FTP_SECURE: '0' }), true, 'config explicite prioritaire');
    equal(ftpSecure(false, {}), false, 'deploy.config.json "secure": false');
    equal(ftpSecure(undefined, { FTP_SECURE: '0' }), false, 'CI : FTP_SECURE=0');
    equal(ftpSecure(undefined, { FTP_SECURE: '1' }), true);
    equal(ftpSecure(undefined, { FTP_SECURE: '' }), true);
});

test('airacDe : cycle AIRAC lu dans un fichier de données', () => {
    deepEqual(airacDe('{"generatedAt":"x","airac": "2026-10-29","items":{}}'), '2026-10-29');
    deepEqual(airacDe('{"items":{}}'), null);
});
