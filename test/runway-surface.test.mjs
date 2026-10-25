import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { runwayBelongsToAirport, isSoftSurface } = await import('../js/runway-surface.js');
const { SOFT_SURFACES } = await import('../js/core.js');

test('runwayBelongsToAirport : QFU de la piste active rattaché au bon terrain (D3, audit 25/10)', () => {
    const apt = { runways: ['08/26', '04L/22R'] };
    assert.equal(runwayBelongsToAirport(apt, '26'), true);
    assert.equal(runwayBelongsToAirport(apt, '22R'), true);
    assert.equal(runwayBelongsToAirport(apt, '22L'), false, 'côté parallèle inexistant');
    assert.equal(runwayBelongsToAirport(apt, '2'), false, 'fragment de QFU refusé');
    assert.equal(runwayBelongsToAirport(apt, '35'), false);
    assert.equal(runwayBelongsToAirport(null, '26'), false);
    assert.equal(runwayBelongsToAirport({ runways: [] }, '26'), false);
    assert.equal(runwayBelongsToAirport(apt, ''), false);
});

test('isSoftSurface : cohérent avec SOFT_SURFACES de core', () => {
    for (const code of SOFT_SURFACES) assert.equal(isSoftSurface(code), true, code);
    assert.equal(isSoftSurface('ASP'), SOFT_SURFACES.has('ASP'));
    assert.equal(isSoftSurface(null), false);
});
