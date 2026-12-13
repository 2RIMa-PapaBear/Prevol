import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { repereLocal, hauteurScene } from '../js/scene-3d-commun.js';

describe('scène 3D : repère local', () => {
    test('l\'origine donne [0, 0] et 1° de latitude vaut environ 111,2 km', () => {
        const r = repereLocal(45, 2);
        assert.deepEqual(r.versXY(45, 2), [0, 0]);
        const [, y] = r.versXY(46, 2);
        assert.ok(Math.abs(y - 111.2) < 0.5);
    });
    test('aller-retour lat/lon', () => {
        const r = repereLocal(45, 2);
        const [x, y] = r.versXY(45.3, 2.4);
        const p = r.versLatLon(x, y);
        assert.ok(Math.abs(p.lat - 45.3) < 1e-9 && Math.abs(p.lon - 2.4) < 1e-9);
    });
    test('hauteurScene : ft vers km avec exagération', () => {
        assert.ok(Math.abs(hauteurScene(1000, 5) - 1.524) < 1e-9);
    });
});
