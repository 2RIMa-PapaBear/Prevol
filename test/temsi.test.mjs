import test from 'node:test';
import { ok, equal, deepEqual } from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { parseTemsiLayers } = await import('../worker/index.js');
const { temsiLabels, nearestEcheance, temsiTargetMs, listeEncoreValable } = await import('../js/temsi.js');
const CAPTURE = `<span>TEMSI SFC -FL 150</span><br><table><tr>
<td><a onclick="goCartesAnim(1,'20260916150000',19,20,'0px','0px','0px','0px');">15 UTC</a><br>
<img onclick="return newwindow('affiche_image.php?mode=pdf&type=sigwx/fr/france&date=20260916150000&time=1');"></td>
<td><a onclick="goCartesAnim(1,'20260916180000',19,20,'0px','0px','0px','0px');">18 UTC</a><br>
<img onclick="return newwindow('affiche_image.php?mode=pdf&type=sigwx/fr/france&date=20260916180000&time=1');"></td></tr></table>
<span>WINTEM FL 020 - 100</span><br><table><tr>
<td><a onclick="goCartesAnim(2,'20260916150000',19,20,'0px','0px','0px','0px');">15 UTC</a><br>
<img onclick="affiche_image.php?mode=pdf&type=wintemp/fr/france/fl020&date=20260916150000"></td>
<td><a onclick="goCartesAnim(2,'20260916210000',19,20,'0px','0px','0px','0px');">21 UTC</a></td></tr></table>`;

test('parseTemsiLayers : couches France + échéances (capture réelle)', () => {
    const layers = parseTemsiLayers(CAPTURE);
    equal(layers.length, 2);
    equal(layers[0].key, 'temsi');
    equal(layers[0].type, 'sigwx/fr/france');
    deepEqual(layers[0].echeances.map(e => e.utc), ['20260916150000', '20260916180000']);
    equal(layers[0].echeances[0].label, '15h UTC');
    equal(layers[1].key, 'wintem');
    equal(layers[1].type, 'wintemp/fr/france/fl020');
    deepEqual(layers[1].echeances.map(e => e.utc), ['20260916150000', '20260916210000']);
    const capPath = path.join(process.env.TEMP || '/tmp', 'dom19.html');
    if (fs.existsSync(capPath)) {
        const html = new TextDecoder('windows-1252').decode(fs.readFileSync(capPath));
        const real = parseTemsiLayers(html);
        ok(real.length >= 2, `capture réelle : ${real.length} couches`);
        ok(real[0].echeances.length >= 2);
    }
});

test('parseTemsiLayers : HTML inattendu → [] (jamais de couches fantômes)', () => {
    deepEqual(parseTemsiLayers('<html>login</html>'), []);
    deepEqual(parseTemsiLayers(''), []);
});

test('temsiLabels : UTC + heure locale', () => {
    const l = temsiLabels('20260916150000');
    equal(l.utc, '15h00 UTC');
    ok(/^\d{2}h\d{2}$/.test(l.loc), 'heure locale formatée : ' + l.loc);
    const d = new Date(Date.UTC(2026, 8, 16, 15, 0, 0));
    const p = (n) => String(n).padStart(2, '0');
    equal(l.loc, `${p(d.getHours())}h${p(d.getMinutes())}`, 'conversion locale exacte');
    equal(temsiLabels('xx').utc, '?', 'date invalide → ?');
});

test('nearestEcheance + temsiTargetMs : mise en avant intelligente', () => {
    const echs = [{ utc: '20260916150000' }, { utc: '20260916180000' }, { utc: '20260916210000' }];
    const target = Date.parse('2026-09-16T17:10:00Z');
    equal(nearestEcheance(echs, target).utc, '20260916180000');
    equal(nearestEcheance([], target), null);
    equal(nearestEcheance(null, target), null);
    const avant = Date.now();
    const t1 = temsiTargetMs();
    const apres = Date.now();
    ok(t1 >= avant + 3600000 && t1 <= apres + 3600000, 'sans plan : now + 1 h (bornes mesurées, sans tolérance arbitraire)');
});

test('Audit 06/12, P2-8 [R122] : échéance TEMSI mise en avant comptée depuis le départ prévu, pas depuis l’ouverture des cartes', async () => {
    const { state } = await import('../js/core.js');
    const avant = { p: state.planDepartHour, h: state.manualTargetHour, l: state.lastParsed, n: state._lastNavPlan };
    try {
        state.lastParsed = null; state.manualTargetHour = null; state._lastNavPlan = null;
        state.planDepartHour = 18;
        const now = Date.parse('2026-12-06T09:00:00Z');
        equal(temsiTargetMs(now), Date.parse('2026-12-06T19:00:00Z'), 'départ 18:00Z + 1 h par défaut');
        const echs = [{ utc: '20261206090000' }, { utc: '20261206120000' }, { utc: '20261206180000' }];
        equal(nearestEcheance(echs, temsiTargetMs(now)).utc, '20261206180000');
        state.planDepartHour = null;
        equal(temsiTargetMs(now), now + 3600000, 'sans heure du vol : maintenant + 1 h');
    } finally { state.planDepartHour = avant.p; state.manualTargetHour = avant.h; state.lastParsed = avant.l; state._lastNavPlan = avant.n; }
});

test('listeEncoreValable : une liste gardée perd ses échéances passées, puis disparaît', () => {
    const data = { domain: 'FRANCE', layers: [{ key: 'temsi', echeances: [{ utc: '20261222090000' }] }, { key: 'wintem', echeances: [{ utc: '20261222090000' }, { utc: '20261222150000' }] }] };
    const h = 3600e3, a = (hh) => Date.UTC(2026, 11, 22, hh);
    equal(listeEncoreValable(data, 6 * h, a(14)).layers.length, 2);
    const soir = listeEncoreValable(data, 6 * h, a(16));
    deepEqual(soir.layers.map(l => [l.key, l.echeances.length]), [['wintem', 1]]);
    equal(soir.domain, 'FRANCE');
    equal(listeEncoreValable(data, 6 * h, a(22)), null);
    equal(listeEncoreValable(undefined, 6 * h), null);
});
