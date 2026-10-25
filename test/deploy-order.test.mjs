import test from 'node:test';
import { deepEqual } from 'node:assert/strict';
import { ordreUpload } from '../scripts/deploy-order.mjs';

test('ordreUpload : index.html puis sw.js toujours EN DERNIER (S8, audit 25/10)', () => {
    deepEqual(ordreUpload(['css/style.css', 'index.html', 'js/app.js', 'sw.js', 'js/core.js']),
        ['css/style.css', 'js/app.js', 'js/core.js', 'index.html', 'sw.js']);
    deepEqual(ordreUpload(['sw.js', 'index.html']), ['index.html', 'sw.js']);
    deepEqual(ordreUpload(['js/app.js']), ['js/app.js'], 'sans shell : inchangé');
    deepEqual(ordreUpload([]), []);
});
