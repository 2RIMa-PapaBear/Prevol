import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CORRECTIONS_SEUILS, corrigerSeuils } from '../scripts/lib/corrections-seuils.mjs';

import {
    _importForTests, getSiaRunways, siaRunwayFor, getSiaAirfield,
    getOfficialDeclination, siaRunwayLengthFt, siaSurfaceCode, siaThresholds,
} from '../js/sia-data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rw = JSON.parse(readFileSync(path.join(ROOT, 'data', 'sia-runways.json'), 'utf8'));
const af = JSON.parse(readFileSync(path.join(ROOT, 'data', 'sia-airfields.json'), 'utf8'));

test('sia-data : données générées cohérentes', () => {
    assert.ok(rw.count >= 600, `au moins 600 pistes (trouvé ${rw.count})`);
    assert.equal(Object.values(rw.items).reduce((a, v) => a + v.length, 0), rw.count);
    for (const [icao, list] of Object.entries(rw.items)) {
        assert.match(icao, /^LF[A-Z0-9]{2}$/);
        for (const r of list) {
            assert.ok(r.len > 50 && r.len < 5000, `${icao} longueur suspecte : ${r.len}`);
            assert.match(r.d, /^\d{2}[LRC]?(\/\d{2}[LRC]?)?$/, 'paire (ou piste monodirectionnelle)');
        }
    }
    assert.ok(af.items.length >= 500);
});

test('sia-data : LFEQ Quiberon — 775 m revêtue, seuils avec altitudes', () => {
    const q = rw.items.LFEQ;
    assert.ok(q, 'LFEQ présent');
    assert.equal(q[0].d, '11/29');
    assert.equal(q[0].len, 775);
    assert.equal(q[0].surf, 'revêtue');
    assert.equal(q[0].t1.id, '11');
    assert.equal(typeof q[0].t1.altFt, 'number');
    assert.equal(typeof q[0].t2.altFt, 'number');
});

test('sia-data : recherche de piste et longueur en pieds', () => {
    _importForTests(rw.items, af.items);
    const r = siaRunwayFor('lfeq', '29');
    assert.equal(r.d, '11/29');
    assert.equal(siaRunwayLengthFt('LFEQ', '29'), Math.round(775 * 3.28084));
    assert.equal(siaRunwayLengthFt('LFEQ'), Math.round(775 * 3.28084), 'piste principale par défaut');
    assert.equal(siaRunwayFor('LFEQ', '36'), null, 'numéro absent');
    assert.equal(siaRunwayLengthFt('KJFK'), null, 'hors France → null (repli openAIP)');
});

test('sia-data : revêtement officiel → code standard', () => {
    assert.equal(siaSurfaceCode('revêtue'), 'ASP');
    assert.equal(siaSurfaceCode('macadam'), 'ASP');
    assert.equal(siaSurfaceCode('béton bitumineux'), 'ASP');
    assert.equal(siaSurfaceCode('herbe'), 'GRS');
    assert.equal(siaSurfaceCode(''), null);
    assert.equal(siaSurfaceCode('non revêtue'), 'GRV');
});

test('sia-data : seuils au format runways-geo', () => {
    _importForTests(rw.items, af.items);
    const t = siaThresholds('LFEQ');
    assert.equal(t.length, 1);
    assert.equal(t[0].desig, '11');
    assert.equal(t[0].desig2, '29');
    assert.ok(Number.isFinite(t[0].lat) && Number.isFinite(t[0].lat2));
    assert.equal(siaThresholds('KJFK').length, 0);
});

test('sia-data : déclinaison et élévation officielles', () => {
    _importForTests(rw.items, af.items);
    const q = getSiaAirfield('LFEQ');
    assert.equal(q.elevFt, 38);
    assert.ok(Math.abs(q.magVar - 0.24) < 1e-9, 'magVar LFEQ = 0.24°');
    assert.equal(getOfficialDeclination('LFEQ'), 0.24);
    assert.equal(getOfficialDeclination('KJFK'), null, 'hors France → null (repli WMM)');
    for (const t of af.items) {
        if (typeof t.magVar === 'number') assert.ok(Math.abs(t.magVar) < 10, `${t.code} magVar suspecte : ${t.magVar}`);
    }
});
test('sia-data : airacInForce — cycle en vigueur à la date près', async () => {
    const { airacInForce } = await import('../js/sia-data.js');
    const D = (s) => Date.parse(s);
    assert.equal(airacInForce(D('2026-01-01T00:00:00Z')), '2026-07-09');
    assert.equal(airacInForce(D('2026-09-30T23:59:59Z')), '2026-09-03');
    assert.equal(airacInForce(D('2026-10-01T00:00:00Z')), '2026-10-01');
    assert.equal(airacInForce(D('2026-10-28T23:59:59Z')), '2026-10-01');
    assert.equal(airacInForce(D('2026-10-29T00:00:00Z')), '2026-10-29');
    const { airacCycleInfo } = await import('../js/sia-data.js');
    const now = D('2026-10-01T12:00:00Z');
    assert.equal(airacCycleInfo(airacInForce(now), now).expired, false);
    const vieux = airacCycleInfo('2026-09-03', now);
    assert.equal(vieux.expired, true, 'le cycle 09-03 est périmé le 01/10');
});

test('base des aérodromes alignée sur le SIA : même altitude, position à moins d’1 NM', async () => {
    const { distanceNm } = await import('../js/geo.js');
    const base = JSON.parse(readFileSync(path.join(ROOT, 'data', 'airports.json'), 'utf8'));
    const parCode = new Map(base.map(a => [a.icao, a]));
    const ecarts = [];
    for (const t of af.items) {
        const a = parCode.get(t.code);
        if (!a) continue;
        if (typeof t.elevFt === 'number' && a.elevation !== t.elevFt) ecarts.push(`${t.code} altitude ${a.elevation} ≠ SIA ${t.elevFt}`);
        const d = distanceNm(a.lat, a.lon, t.lat, t.lon);
        if (d >= 1) ecarts.push(`${t.code} position à ${d.toFixed(1)} NM du SIA`);
    }
    assert.deepEqual(ecarts, []);
});

test('sia-data : seuils faux du SIA corrigés (LFQW 26, LFNE 33R, LFMZ 08L/26R)', () => {
    for (const [icao, d] of [['LFQW', '08/26'], ['LFNE', '15L/33R'], ['LFMZ', '08L/26R']]) {
        const r = rw.items[icao].find(p => p.d === d);
        const nord = (r.t2.lat - r.t1.lat) * 111320;
        const est = (r.t2.lon - r.t1.lon) * 111320 * Math.cos(r.t1.lat * Math.PI / 180);
        const cap = (Math.atan2(est, nord) * 180 / Math.PI + 360) % 360;
        assert.ok(Math.abs(Math.hypot(nord, est) / r.len - 1) < 0.03, `${icao} : distance entre seuils`);
        assert.ok(Math.abs(cap - r.brg) < 3, `${icao} : cap entre seuils ${cap}`);
    }
    const [t1, t2] = [rw.items.LFQW[0].t1, rw.items.LFQW[0].t2];
    assert.deepEqual([t1.altFt, t2.altFt], [1181, 1249], 'LFQW : altitudes en pieds');
});

test('sia-data : correction de seuil abandonnée dès que le SIA change la valeur', () => {
    const items = () => Object.fromEntries(CORRECTIONS_SEUILS.map(c => [c.icao, [{ d: c.d, t1: { ...c.publie.t1 }, t2: { ...c.publie.t2 } }]]));
    const faux = items();
    assert.equal(corrigerSeuils(faux).corriges.length, 3);
    assert.equal(faux.LFMZ[0].t1.lon, 2.728964);
    const change = items();
    change.LFNE[0].t2.lat = 43.6602;
    const { corriges, perimes } = corrigerSeuils(change);
    assert.deepEqual([corriges.length, perimes], [2, ['LFNE 15L/33R']]);
    assert.equal(change.LFNE[0].t2.lon, 5.015622, 'valeur du SIA laissée telle quelle');
});
