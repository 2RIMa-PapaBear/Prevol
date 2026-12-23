import { test } from 'node:test';
import { ok, equal, deepEqual } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appliquerAjustement } from '../scripts/lib/ajustement-vac.mjs';
const pdfjs = await import('../vendor/pdfjs-4.10.38.min.js');
pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs-worker-4.10.38.min.js', import.meta.url).href;
const { georeferencerVac, lireGraduation, decodeCar } = await import('../js/vac-georef.js');

const AF = Object.fromEntries(JSON.parse(readFileSync(new URL('../data/sia-airfields.json', import.meta.url), 'utf8'))
    .items.map(a => [a.code, a]));
const ouvrir = (icao) => pdfjs.getDocument({
    data: new Uint8Array(readFileSync(new URL(`../data/vac-sia/${icao}.pdf`, import.meta.url))),
    isEvalSupported: false, fontExtraProperties: true, disableFontFace: true, verbosity: 0,
}).promise;
const distM = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));

test('lireGraduation : formes rencontrées sur les VAC', () => {
    deepEqual(lireGraduation('47° 50')?.val, 47 + 50 / 60);
    equal(lireGraduation("002°  40'")?.chiffresDeg, 3);
    equal(lireGraduation("49° 52' 30\"")?.val, 49 + 52 / 60 + 30 / 3600);
    equal(lireGraduation('001°b35')?.min, 35, 'espace mal décodé');
    equal(lireGraduation('PAPI 3.0°'), null);
    equal(lireGraduation('47° 75'), null, 'minutes impossibles');
    equal(lireGraduation('002°  21‘')?.min, 21, 'minutes marquées « ‘ » (LFPA)');
});

test('decodeCar : glyphe « MTnn » = code Windows-1252', () => {
    const dif = []; dif[2] = 'MT48'; dif[3] = 'MT176'; dif[4] = 'MT146'; dif[32] = 'MT52'; dif[11] = 'MT32';
    equal([2, 3, 4].map(c => decodeCar(dif, c)).join(''), '0°’');
    equal(decodeCar(dif, 32) + decodeCar(dif, 11), '4 ', 'code 32 = « 4 », code 11 = espace (LFLB)');
    equal(decodeCar(dif, 65, 'A'), 'A', 'code sans entrée : caractère de pdf.js');
});

test('LFRV : carte du haut calée par ses graduations, pas le détail de piste du bas', async () => {
    const pdf = await ouvrir('LFRV');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFRV);
    await pdf.destroy();
    ok(g, 'page géoréférencée');
    equal(g.page, 1);
    ok(Math.abs(g.mParPt - 97.9) < 1, `échelle ${g.mParPt}`);
    ok(Math.abs(g.rotDeg) < 0.5, 'carte orientée nord');
    const [[s, w], [n, e]] = g.bounds;
    ok(s < 47.6667 && n > 47.8333 && w < -2.8333 && e > -2.6667, 'les graduations 47°40/47°50 et 2°50W/2°40W sont dans la page');
    const x = (-2.723378 - w) / (e - w) * g.largeurPt, y = (n - 47.719244) / (n - s) * g.hauteurPt;
    ok(Math.abs(x - 233) < 2 && Math.abs(y - 251) < 3, `ARP sur la carte du haut (${x.toFixed(1)}, ${y.toFixed(1)})`);
});

test('LFJI : graduations lues comme un peigne, confirmées par le symbole ARP', async () => {
    const pdf = await ouvrir('LFJI');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFJI);
    await pdf.destroy();
    ok(g, 'page géoréférencée');
    equal(g.methode, 'peigne');
    ok(g.confirme, 'confirmé par un repère indépendant');
    ok(g.ecartSymboleM != null && g.ecartSymboleM < 30, `cercle ARP à ${g.ecartSymboleM} m`);
});

test('LFPN : la page « Atterrissage à vue » est posée, pas la page d\'approche', async () => {
    const pdf = await ouvrir('LFPN');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFPN);
    await pdf.destroy();
    ok(g, 'page géoréférencée');
    equal(g.page, 2);
});

test('LFAC : page calée et confirmée par le symbole ARP, à 1/25 000', async () => {
    const RW = JSON.parse(readFileSync(new URL('../data/sia-runways.json', import.meta.url), 'utf8')).items;
    const pdf = await ouvrir('LFAC');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFAC, RW.LFAC);
    await pdf.destroy();
    ok(g, 'page géoréférencée');
    ok(g.confirme && g.ecartSymboleM < 30, `symbole ARP à ${g.ecartSymboleM} m`);
    ok(Math.abs(g.mParPt - 8.82) < 0.3, `échelle 1/25 000 : ${g.mParPt}`);
});

test('LFAL : le symbole ARP de la carte confirme le calage', async () => {
    const pdf = await ouvrir('LFAL');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFAL);
    await pdf.destroy();
    ok(g, 'page géoréférencée');
    ok(g.ecartSymboleM != null && g.ecartSymboleM < 40, `cercle ARP à ${g.ecartSymboleM} m`);
    ok(distM(g.centre, [47.6928, -0.0019]) < 3000, 'page centrée près du terrain');
});

const RW = JSON.parse(readFileSync(new URL('../data/sia-runways.json', import.meta.url), 'utf8')).items;
const VRP = JSON.parse(readFileSync(new URL('../data/radio-points.json', import.meta.url), 'utf8')).vrps
    .filter(v => v[3] === 'FR').map(([name, lat, lon]) => ({ name, lat, lon }));
const vrpPres = (a) => VRP.filter(v => Math.abs(v.lat - a.lat) < 0.4 && Math.abs(v.lon - a.lon) < 0.6);

test('LFAR : page calée, symbole ARP de la piste en herbe retrouvé', async () => {
    const pdf = await ouvrir('LFAR');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFAR, RW.LFAR, vrpPres(AF.LFAR));
    await pdf.destroy();
    ok(g, 'page géoréférencée');
    ok(g.confirme && g.ecartSymboleM < 30, `symbole ARP à ${g.ecartSymboleM} m`);
    ok(Math.abs(g.mParPt - 8.82) < 0.2, `échelle 1/25 000 : ${g.mParPt}`);
});

test('LFCL : graduations confirmées par un point VFR de la carte', async () => {
    const pdf = await ouvrir('LFCL');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFCL, RW.LFCL, vrpPres(AF.LFCL));
    await pdf.destroy();
    ok(g, 'page géoréférencée');
    equal(g.page, 2);
    ok(g.confirme && g.pointsVfr >= 1, `points VFR : ${g.pointsVfr}`);
});

test('LFGB : une page « Approche à vue » sous-titrée « Visual landing » n\'est pas posée', async () => {
    const pdf = await ouvrir('LFGB');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFGB, RW.LFGB, vrpPres(AF.LFGB));
    await pdf.destroy();
    ok(g, 'page géoréférencée');
    equal(g.page, 2);
    ok(g.mParPt < 15, `échelle de la page ATT : ${g.mParPt}`);
});

test('LFAK : carte de situation en encart et cadrillage décalé : calage sur la piste et le symbole ARP', async () => {
    const pdf = await ouvrir('LFAK');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFAK, RW.LFAK, vrpPres(AF.LFAK));
    await pdf.destroy();
    ok(g, 'page géoréférencée');
    ok(g.confirme && g.ecartSymboleM < 30, `symbole ARP à ${g.ecartSymboleM} m`);
    ok(Math.abs(g.mParPt - 6.9) < 0.2, `échelle : ${g.mParPt}`);
});

test('LFEV : degré et minutes de latitude seules, calage par le peigne', async () => {
    const pdf = await ouvrir('LFEV');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFEV, RW.LFEV, vrpPres(AF.LFEV));
    await pdf.destroy();
    ok(g?.confirme, 'page géoréférencée et confirmée');
    ok(Math.abs(g.mParPt - 18.2) < 0.3, `échelle : ${g.mParPt}`);
});

test('LFKA : graduations calées et confirmées par le symbole ARP', async () => {
    const pdf = await ouvrir('LFKA');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFKA, RW.LFKA, vrpPres(AF.LFKA));
    await pdf.destroy();
    ok(g?.confirme, 'page géoréférencée et confirmée');
    equal(g.methode, 'graduations');
});

test('LFGJ : carte au 1/270 000 calée sur la page « Atterrissage à vue »', async () => {
    const pdf = await ouvrir('LFGJ');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFGJ, RW.LFGJ, vrpPres(AF.LFGJ));
    await pdf.destroy();
    ok(g?.confirme, 'page géoréférencée et confirmée');
    equal(g.page, 1);
    ok(Math.abs(g.mParPt - 95.3) < 1, `échelle : ${g.mParPt}`);
});

test('LFPA : minutes marquées « ‘ » sous les degrés de latitude', async () => {
    const pdf = await ouvrir('LFPA');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFPA, RW.LFPA, vrpPres(AF.LFPA));
    await pdf.destroy();
    ok(g?.confirme, 'page géoréférencée et confirmée');
    equal(g.page, 2);
    ok(g.ecartSymboleM < 30, `symbole ARP à ${g.ecartSymboleM} m`);
});

test('LFLC : carte et plan de piste gradués sur la même page, la carte est retenue', async () => {
    const pdf = await ouvrir('LFLC');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFLC, RW.LFLC, vrpPres(AF.LFLC));
    await pdf.destroy();
    ok(g?.confirme, 'page géoréférencée et confirmée');
    equal(g.page, 2);
    ok(Math.abs(g.mParPt - 28.2) < 0.5, `échelle de la carte, pas du plan de piste : ${g.mParPt}`);
});

test('LFPL : la carte graduée l\'emporte sur le plan de piste et sa croix ARP', async () => {
    const pdf = await ouvrir('LFPL');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFPL, RW.LFPL, vrpPres(AF.LFPL));
    await pdf.destroy();
    ok(g?.confirme, 'page géoréférencée et confirmée');
    equal(g.methode, 'graduations');
    ok(Math.abs(g.mParPt - 22.2) < 0.5, `échelle de la carte, pas du plan de piste : ${g.mParPt}`);
});

test('LFRO : la grande carte au 1/250 000 l\'emporte sur le plan de piste du bas de page', async () => {
    const pdf = await ouvrir('LFRO');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFRO, RW.LFRO, vrpPres(AF.LFRO));
    await pdf.destroy();
    ok(g?.confirme, 'page géoréférencée et confirmée');
    equal(g.methode, 'graduations');
    ok(Math.abs(g.mParPt - 91) < 3, `échelle de la carte, pas du plan de piste : ${g.mParPt}`);
});

test('LFNG : graduation sans trait retrouvé, la carte principale reste calée par ses graduations', async () => {
    const pdf = await ouvrir('LFNG');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFNG, RW.LFNG, vrpPres(AF.LFNG));
    await pdf.destroy();
    ok(g?.confirme, 'page géoréférencée et confirmée');
    equal(g.methode, 'graduations');
    ok(Math.abs(g.mParPt - 47) < 1, `échelle : ${g.mParPt}`);
});

test('LFOX : carte au 1/150 000 confirmée par son cercle ARP à 44 m', async () => {
    const pdf = await ouvrir('LFOX');
    const g = await georeferencerVac(pdf, pdfjs.OPS, AF.LFOX, RW.LFOX, vrpPres(AF.LFOX));
    await pdf.destroy();
    ok(g?.confirme, 'page géoréférencée et confirmée');
    equal(g.methode, 'graduations');
    ok(g.ecartSymboleM < 60, `cercle ARP à ${g.ecartSymboleM} m`);
});

test('Piste dessinée non reconnue sur les seuils SIA : calage signalé comme non vérifié', async () => {
    // LFOI : piste de 1 253 m dessinée dans un barreau de 1 606 m en partie masqué, à 147 m de la piste réelle.
    // LFCT : symbole ARP au bon endroit, mais bande dessinée à 151 m. Le symbole ne suffit donc pas.
    for (const [icao, attendu] of [['LFOI', false], ['LFCT', false], ['LFAC', true], ['LFAR', true]]) {
        const pdf = await ouvrir(icao);
        const g = await georeferencerVac(pdf, pdfjs.OPS, AF[icao], RW[icao], vrpPres(AF[icao]));
        await pdf.destroy();
        equal(g.pisteVerifiee, attendu, icao);
    }
});

test('LFOI, LFCT, LFKA, LFIV, LFKO : piste dessinée posée sur les seuils SIA', () => {
    const items = JSON.parse(readFileSync(new URL('../data/vac-circuits.json', import.meta.url), 'utf8')).items;
    // Milieu de la piste principale sur la page, en points PDF (relevé sur le tracé de la carte), format A5.
    const MILIEUX = { LFOI: [235.4, 290.2], LFCT: [247.6, 313.3], LFKA: [206.3, 289.3], LFIV: [232.5, 280.4], LFKO: [235.4, 308.8] };
    for (const [icao, [x, y]] of Object.entries(MILIEUX)) {
        const [[s, w], [n, e]] = items[icao].calage.bounds;
        const p = RW[icao].find(r => r.main) || RW[icao][0];
        const d = distM([n - y / 595.276 * (n - s), w + x / 419.528 * (e - w)], [(p.t1.lat + p.t2.lat) / 2, (p.t1.lon + p.t2.lon) / 2]);
        ok(d < 20, `${icao} : piste dessinée à ${Math.round(d)} m`);
        ok(items[icao].calage.pisteVerifiee !== false, `${icao} : vérifié`);
    }
});

test('Terrains recalés à la main : ajustement appliqué, sans mention « calage approximatif »', () => {
    const items = JSON.parse(readFileSync(new URL('../data/vac-circuits.json', import.meta.url), 'utf8')).items;
    for (const icao of ['LFAS', 'LFRT', 'LFOX', 'LFEN', 'LFLS', 'LFMX', 'LFCM', 'LFOV', 'LFJU', 'LFMT', 'EBCI', 'EBAW', 'EBOS']) {
        const { ajustementM: aj, calage } = items[icao];
        equal(aj.vacHash, calage.vacHash, icao);
        deepEqual(calage.ajustementM, { nordM: aj.nordM, estM: aj.estM }, icao);
        ok(calage.confirme && calage.pisteVerifiee !== false, icao);
    }
    // LFRL : seule la carte de transit est publiée, le terrain n'y est pas dessiné. Rien à recaler.
    ok(items.LFRL.calage.pisteVerifiee !== false, 'LFRL');
});

test('Ajustement manuel : déplacement en mètres, abandonné quand la carte VAC change', () => {
    const item = (hash) => ({ calage: { bounds: [[48, 2], [49, 3]], vacHash: 'a', pisteVerifiee: false }, ajustementM: { nordM: 111.32, estM: 0, vacHash: hash } });
    const bon = item('a');
    equal(appliquerAjustement(bon), 'applique');
    deepEqual(bon.calage.bounds, [[48.001, 2], [49.001, 3]]);
    ok(!('pisteVerifiee' in bon.calage));
    const vieux = item('b');
    equal(appliquerAjustement(vieux), 'perime');
    deepEqual(vieux.calage.bounds, [[48, 2], [49, 3]]);
    ok(!vieux.ajustementM && vieux.calage.pisteVerifiee === false);
});

test('data/vac-circuits.json : chaque calage enregistré correspond au PDF VAC présent (npm run vac-georef, npm run vac-georef-be)', async () => {
    const { createHash } = await import('node:crypto');
    const items = JSON.parse(readFileSync(new URL('../data/vac-circuits.json', import.meta.url), 'utf8')).items;
    const dossier = code => (/^E[BL]/.test(code) ? 'vac-be' : 'vac-sia');
    const perimes = Object.entries(items).filter(([code, it]) => it.calage
        && createHash('sha256').update(readFileSync(new URL(`../data/${dossier(code)}/${code}.pdf`, import.meta.url))).digest('hex').slice(0, 16) !== it.calage.vacHash)
        .map(([code]) => code);
    deepEqual(perimes, [], 'calages à refaire');
    ok(Object.values(items).filter(it => it.calage).length > 400, 'cartes calées');
});
