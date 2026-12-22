import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { analyserMETAR, basculerPiste, boutonsPistesHtml, origineMessage, selectBestRunway as choisirPiste, renderWindCompass, runwaySurfacePaint, runwayTdzMarksSvg, ventPisteTaf } from '../js/engine.js';
import { refineSiaSurfaceCode, surfaceLabel, state } from '../js/core.js';
import { _importForTests } from '../js/sia-data.js';
import { parseWindLoose } from '../js/metar.js';
const _ls = new Map();
globalThis.localStorage = {
    getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
    setItem: (k, v) => _ls.set(k, String(v)),
    removeItem: (k) => _ls.delete(k),
};

const ventBase = (metar) => analyserMETAR(metar).base.vent[0].val;
describe('visi ND/NDZ française (M3, audit 27/09)', () => {
    test('7000ND → « 7000 m » (pas de visi vide)', () => {
        const r = analyserMETAR('LFRN 271030Z AUTO 24012KT 7000ND BKN012 16/12 Q1013');
        assert.equal(r.base.visi[0].val, '7000 m');
    });
    test('3500NDZ → « 3500 m »', () => {
        const r = analyserMETAR('LFRN 271030Z AUTO 24012KT 3500NDZ BKN012 16/12 Q1013');
        assert.equal(r.base.visi[0].val, '3500 m');
    });
});

describe('_parseVent → parseWindLoose — round-trip KT/MPS/KMH', () => {
    test('KT inchangé : 17015KT → « 170° 15KT »', () => {
        const v = ventBase('LFRB 270800Z 17015KT 9999 FEW030 18/07 Q1013 NOSIG');
        assert.equal(v, '170° 15KT');
        const w = parseWindLoose(v);
        assert.equal(w.dir, 170);
        assert.equal(w.speed, 15);
        assert.equal(w.gust, null);
    });

    test('MPS : 20004MPS → « 200° 08KT » (4 m/s = 7.78 kt arrondi)', () => {
        const v = ventBase('ULAA 270800Z 20004MPS 9999 SCT025 M07/M10 Q1013 NOSIG');
        assert.equal(v, '200° 08KT');
        const w = parseWindLoose(v);
        assert.equal(w.dir, 200);
        assert.equal(w.speed, 8);
    });

    test('KMH : 31012KMH → « 310° 06KT » (12 km/h = 6.48 kt arrondi)', () => {
        const v = ventBase('ZBAA 270800Z 31012KMH 9999 NSW 22/12 Q1008 NOSIG');
        assert.equal(v, '310° 06KT');
        const w = parseWindLoose(v);
        assert.equal(w.dir, 310);
        assert.equal(w.speed, 6);
    });

    test('MPS rafales + variation : 24012G24MPS 180V300 → 23G47 kt, 180V300', () => {
        const v = ventBase('UUEE 270800Z 24012G24MPS 180V300 9999 BKN025 M07/M10 Q1013');
        assert.equal(v, '240° 23G47KT 180V300');
        const w = parseWindLoose(v);
        assert.equal(w.speed, 23);
        assert.equal(w.gust, 47);
        assert.equal(w.varFrom, 180);
        assert.equal(w.varTo, 300);
    });

    test('direction < 100° en MPS : 09008MPS → « 090° 16KT » (3 chiffres)', () => {
        const v = ventBase('ULMM 270800Z 09008MPS 9999 OVC020 M05/M07 Q1015');
        assert.equal(v, '090° 16KT');
        const w = parseWindLoose(v);
        assert.equal(w.dir, 90);
        assert.equal(w.speed, 16);
    });

    test('vent faible converti < 10 kt : VRB03MPS → « VRB 06KT » (padding 2 chiffres)', () => {
        const v = ventBase('UUEE 270800Z VRB03MPS 9999 SCT025 M07/M10 Q1013');
        assert.equal(v, 'VRB 06KT');
        const w = parseWindLoose(v);
        assert.equal(w.variable, true);
        assert.equal(w.dir, null);
        assert.equal(w.speed, 6);
    });

    test('sans vent lisible : chaîne vide, pas de couche vent fantôme', () => {
        const v = ventBase('LFRB 270800Z 9999 FEW030 18/07 Q1013 NOSIG');
        assert.equal(v, '');
    });
});
function roseHost() {
    const hosts = new Map();
    globalThis.document = {
        getElementById: (id) => hosts.get(id) || null,
        documentElement: { classList: { contains: () => false } },
    };
    globalThis.window = {};
    const host = { innerHTML: '' };
    hosts.set('wind-compass-container', host);
    return host;
}

describe('runwaySurfacePaint — familles visuelles', () => {
    test('herbe GRS = candidate B : vert grainé, bande usée centrale, ornières, usure BRUNE', () => {
        const p = runwaySurfacePaint('GRS', 130, 140, 't1');
        assert.equal(p.fill, '#3E7D4C');
        assert.ok(p.over.includes('t1-rw-grain'));
        assert.ok(p.defs.includes('t1-rw-grain') && p.defs.includes('t1-rw-worn'));
        assert.ok(p.extra.includes('url(#t1-rw-worn)'));
        assert.equal((p.extra.match(/#9A8B57/g) || []).length, 2);
        assert.equal(p.edge, false);
        assert.equal(p.tdz, '#5E4F2C');
    });

    test('durs balisés : ASP dégradé, CON joints, MEM reflet — bords blancs + gomme', () => {
        const asp = runwaySurfacePaint('ASP', 130, 140, 't2');
        assert.equal(asp.fill, 'url(#t2-rw-asph)');
        assert.equal(asp.edge, true);
        assert.equal(asp.tdz, '#0B0E14');
        const con = runwaySurfacePaint('CON', 130, 140, 't3');
        assert.equal(con.fill, '#4A5261');
        assert.ok(con.over.includes('t3-rw-joints'));
        assert.equal(con.edge, true);
        const mem = runwaySurfacePaint('MEM', 130, 140, 't4');
        assert.ok(mem.over.includes('t4-rw-sheen'));
        assert.equal(mem.edge, true);
    });

    test('SIA « non revêtu » GRV → famille terre tassée (comme GRE/CLA/SAN)', () => {
        assert.equal(runwaySurfacePaint('GRV', 130, 140, 't5').fill, '#6E5C42');
        assert.equal(runwaySurfacePaint('GRE', 130, 140, 't5').fill, '#6E5C42');
    });

    test('eau WAT : vaguelettes, AUCUNE trace de touche (retour pilote)', () => {
        const p = runwaySurfacePaint('WAT', 130, 140, 't6');
        assert.equal(p.fill, '#2C5B8F');
        assert.ok(p.over.includes('t6-rw-waves'));
        assert.equal(p.tdz, null);
    });

    test('neige SNO et glace ICE : traces grisées', () => {
        assert.equal(runwaySurfacePaint('SNO', 130, 140, 't7').tdz, '#5A6B7D');
        assert.equal(runwaySurfacePaint('ICE', 130, 140, 't7').tdz, '#5A6B7D');
    });

    test('inconnu (U, null, code hors liste) : null = aspect d\'origine strict', () => {
        assert.equal(runwaySurfacePaint('U', 130, 140, 't8'), null);
        assert.equal(runwaySurfacePaint(null, 130, 140, 't8'), null);
        assert.equal(runwaySurfacePaint('ZZZ', 130, 140, 't8'), null);
    });
});

describe('runwayTdzMarksSvg — traces aux deux seuils', () => {
    test('20 traits (12 seuil en service + 8 opposé), couleur imposée, pas de NaN', () => {
        const svg = runwayTdzMarksSvg(130, 140, '#5E4F2C');
        assert.equal((svg.match(/<line /g) || []).length, 20);
        assert.equal((svg.match(/stroke="#5E4F2C"/g) || []).length, 20);
        assert.ok(!svg.includes('NaN'));
        assert.ok(svg.includes('x1="125.5"') && svg.includes('y1="169.5"'));
    });
});

describe('renderWindCompass — vue seuil seule, revêtement dessus, pistes dessous', () => {
    test('plus de rose plate : ni dessin SVG ni légende de manche, la vue seuil seule', () => {
        const host = roseHost();
        renderWindCompass('wind-compass-container', '220° 10KT', ['04/22'], null, { runwaySurfaces: { '22': 'GRS' } });
        const html = host.innerHTML;
        assert.ok(!html.includes('<svg'));
        assert.ok(!html.includes('manche-air-legende'));
        assert.ok(html.includes('manche-air vue-seuil'));
    });

    test('pistes sous la vue seuil, revêtement au-dessus avec le numéro de sa piste', () => {
        const host = roseHost();
        renderWindCompass('wind-compass-container', '220° 10KT', ['04/22', '08/26'], null, { runwaySurfaces: { '22': 'GRS' } });
        const html = host.innerHTML;
        const vue = html.indexOf('<canvas');
        assert.ok(vue > -1);
        assert.ok(html.indexOf('rwy-bubble') > vue, 'choix de piste sous la vue');
        const herbe = html.indexOf('Piste 22 · Herbe');
        assert.ok(herbe > -1 && herbe < vue, 'revêtement au-dessus de la vue');
    });

    test('vent et variation au-dessus de la vue seuil', () => {
        const host = roseHost();
        renderWindCompass('wind-compass-container', '310° 06KT 280V340', ['04/22', '08/26'], null, {});
        const html = host.innerHTML;
        const vue = html.indexOf('<canvas');
        for (const classe of ['vent-texte', 'vent-var']) {
            const position = html.indexOf(classe);
            assert.ok(position > -1 && position < vue, classe);
            assert.equal(html.split(`class="${classe}"`).length, 2, classe);
        }
    });

    test('revêtement inconnu : aucun libellé', () => {
        const host = roseHost();
        renderWindCompass('wind-compass-container', '220° 10KT', ['04/22'], null, {});
        assert.ok(!host.innerHTML.includes('vent-surface'));
    });

    test('WAT : libellé « Eau (hydravion) »', () => {
        const host = roseHost();
        renderWindCompass('wind-compass-container', '220° 10KT', ['04/22'], null, { runwaySurfaces: { '22': 'WAT' } });
        assert.ok(host.innerHTML.includes('Eau (hydravion)'));
    });
});

describe('Un bouton par sens de piste', () => {
    const pistes = ['04 (040°)/22 (220°)', '08 (080°)/26 (260°)'];
    const ids = html => [...html.matchAll(/data-rwy-id="([^"]+)" aria-pressed="(\w+)"/g)].map(m => [m[1], m[2]]);

    test('quatre boutons pour deux pistes, seul le sens en service est enfoncé', () => {
        const { list, active } = choisirPiste(pistes, { dir: 220, speed: 10 });
        assert.equal(active.name, '22');
        assert.deepEqual(ids(boutonsPistesHtml(list, active)), [
            ['04-22/04', 'false'], ['04-22/22', 'true'], ['08-26/08', 'false'], ['08-26/26', 'false'],
        ]);
    });

    test('piste à un seul sens : un seul bouton', () => {
        const { list, active } = choisirPiste(['09 (090°)'], { dir: 90, speed: 10 });
        assert.deepEqual(ids(boutonsPistesHtml(list, active)), [['09', 'true']]);
    });

    test('piste fermée : le NOTAM est écrit une fois, à côté des deux boutons', () => {
        const fermees = new Set(['08', '26']);
        fermees.refs = new Map([['08', ['E5740/26']], ['26', ['E5740/26']]]);
        const { list, active } = choisirPiste(pistes, { dir: 220, speed: 10 }, null, 0, fermees);
        const html = boutonsPistesHtml(list, active);
        assert.equal(html.split('fermée (NOTAM E5740/26)').length, 2);
        assert.equal(ids(html).length, 4);
    });

    test('le sens choisi par le pilote est gardé même vent arrière, avec son cap et sa composante', () => {
        const vent = { dir: 220, speed: 10 };
        const { active } = choisirPiste(pistes, vent, '04-22/04');
        assert.equal(active.name, '04');
        assert.equal(active.hdg, 40);
        assert.equal(active.oppositeName, '22');
        assert.equal(Math.round(active.hw), -10);
        assert.equal(choisirPiste(pistes, vent, '04-22/22').active.name, '22');
        assert.equal(choisirPiste(pistes, vent, '04-22').active.name, '22');
    });

    test('un sens choisi sur un autre terrain ne s\'applique pas à une autre paire', () => {
        assert.equal(choisirPiste(['04R (040°)/22L (220°)'], { dir: 220, speed: 10 }, '04-22/04').active.name, '22L');
    });

    test('toucher à nouveau le sens choisi rend la main au vent', () => {
        assert.equal(basculerPiste(null, '04-22/04'), '04-22/04');
        assert.equal(basculerPiste('04-22/04', '04-22/22'), '04-22/22');
        assert.equal(basculerPiste('04-22/04', '04-22/04'), null);
    });
});

describe('refineSiaSurfaceCode — arbitrage SIA/openAIP', () => {
    test('GRV + openAIP herbe → GRS (cas LFRV 08/26)', () => {
        assert.equal(refineSiaSurfaceCode('GRV', 'GRS'), 'GRS');
        assert.equal(refineSiaSurfaceCode('GRV', 'GRE'), 'GRE');
        assert.equal(refineSiaSurfaceCode('GRV', 'GVL'), 'GVL');
    });
    test('GRV + openAIP dur ou absent → GRV (jamais durci, jamais inventé)', () => {
        assert.equal(refineSiaSurfaceCode('GRV', 'ASP'), 'GRV');
        assert.equal(refineSiaSurfaceCode('GRV', null), 'GRV');
    });
    test('Classe SIA nette : le SIA tranche seul, openAIP ne contredit pas', () => {
        assert.equal(refineSiaSurfaceCode('ASP', 'GRS'), 'ASP');
        assert.equal(refineSiaSurfaceCode('GRS', 'ASP'), 'GRS');
    });
    test('SIA silencieux → openAIP, les deux muets → null', () => {
        assert.equal(refineSiaSurfaceCode(null, 'GRE'), 'GRE');
        assert.equal(refineSiaSurfaceCode(null, null), null);
    });
    test('GRV étiqueté et compté mou : « Non revêtue » + alerte herbe mouillée', () => {
        assert.equal(surfaceLabel('GRV'), 'Non revêtue');
    });
});

describe('renderWindCompass — LFRV 08/26 « non revêtue » (SIA réel injecté)', () => {
    const RWY_LFRV = ['04 (039°)/22 (219°)', '08 (082°)/26 (262°)'];
    const VENT_26 = '260° 08KT';

    test('openAIP dit herbe → la rose peint l\'herbe B avec usure brune', () => {
        _importForTests({ LFRV: [{ d: '08/26', len: 995, wid: 60, surf: 'non revêtue', main: false }] });
        const prev = state.requestedIcao;
        state.requestedIcao = 'LFRV';
        try {
            const host = roseHost();
            renderWindCompass('wind-compass-container', VENT_26, RWY_LFRV, null,
                { runwaySurfaces: { '22': 'ASP', '26': 'GRS', '04': 'ASP', '08': 'GRS' } });
            const html = host.innerHTML;
            assert.ok(html.includes('Herbe'), 'libellé affiché');
        } finally { state.requestedIcao = prev; }
    });

    test('openAIP muet → GRV : peint terre tassée, libellé « Non revêtue »', () => {
        _importForTests({ LFRV: [{ d: '08/26', len: 995, wid: 60, surf: 'non revêtue', main: false }] });
        const prev = state.requestedIcao;
        state.requestedIcao = 'LFRV';
        try {
            const host = roseHost();
            renderWindCompass('wind-compass-container', VENT_26, RWY_LFRV, null, {});
            const html = host.innerHTML;
            assert.ok(!html.includes('Herbe'));
            assert.ok(html.includes('Non revêtue'));
        } finally { state.requestedIcao = prev; }
    });

    test('SIA « revêtue » reste ASP même si openAIP dit herbe (SIA d\'abord)', () => {
        _importForTests({ LFRV: [{ d: '08/26', len: 995, wid: 60, surf: 'revêtue', main: false }] });
        const prev = state.requestedIcao;
        state.requestedIcao = 'LFRV';
        try {
            const host = roseHost();
            renderWindCompass('wind-compass-container', VENT_26, RWY_LFRV, null,
                { runwaySurfaces: { '26': 'GRS', '08': 'GRS' } });
            const html = host.innerHTML;
            assert.ok(!html.includes('Herbe'), 'enrobé SIA conservé');
        } finally { state.requestedIcao = prev; }
    });
});

test('Vent de piste : cap de piste vrai (openAIP) et vent vrai du METAR, sans double déclinaison', async () => {
    const { selectBestRunway } = await import('../js/engine.js');
    // Déclinaison exagérée (10° E) : vent vrai 060° pile dans l'axe vrai 060° de la piste 05.
    const r = selectBestRunway(['05 (060°)/23 (240°)'], { dir: 60, speed: 20 }, null, 10);
    assert.equal(r.active.name, '05');
    assert.equal(Math.round(r.active.hw * 10) / 10, 20, 'vent de face entier');
    assert.equal(r.active.hdg, 50, 'cap rendu en magnétique (QFU)');
});

describe('R154 : piste en service sur le premier vent du message', () => {
    const vannes = ['04 (039°)/22 (219°)'];
    test('[R154] : la rafale et le secteur 280V350 ne changent pas la piste, choisie sur le vent moyen', async () => {
        const { selectBestRunway } = await import('../js/engine.js');
        for (const [dir, piste] of [[305, '22'], [308, '22'], [310, '04'], [315, '04']]) {
            const seul = selectBestRunway(vannes, { dir, speed: 13 }, null, 0.34).active.name;
            const complet = selectBestRunway(vannes, { dir, speed: 13, gust: 30, varFrom: 280, varTo: 350 }, null, 0.34).active.name;
            assert.equal(seul, piste, `vent moyen ${dir}°`);
            assert.equal(complet, piste, `${dir}° avec rafale et secteur`);
        }
    });
    test('R154 : METAR LFRV 31013KT 280V350, la 04 est retenue sur le 310° pour 13 kt', async () => {
        const { selectBestRunway } = await import('../js/engine.js');
        const { parseWindLoose } = await import('../js/metar.js');
        const w = parseWindLoose('LFRV 202230Z AUTO 31013KT 280V350 9999 OVC040 08/04 Q1012');
        assert.equal(selectBestRunway(vannes, w, null, 0.34).active.name, '04');
    });
});

describe('Audit 06/12, P2-9 : vent du TAF pour la piste en service et la rose', () => {
    // TAF du 06/12, base 0612 à 0618 : 27010KT jusqu'à 10 h, puis BECMG 09015KT ; TEMPO 12-14 h 09025G35KT.
    const taf = {
        isMetar: false, startYear: 2026, startMonth: 12, startDay: 6,
        base: { vent: [{ start: 6, end: 10, val: '270° 10 kt' }, { start: 10, end: 18, val: '090° 15 kt' }] },
        tempo: [{ start: 12, end: 14, vent: '090° 25 kt G35' }],
    };
    test('R111 : sans heure choisie, le vent est celui de maintenant, pas du premier groupe', () => {
        const maintenant = Date.UTC(2026, 11, 6, 15, 0);
        const realNow = Date.now;
        Date.now = () => maintenant;
        try { assert.equal(ventPisteTaf(taf, null), '090° 15 kt'); } finally { Date.now = realNow; }
    });
    test('R111 : heure choisie → groupe de base à cette heure ; la piste ne prend pas le TEMPO, la rose le montre', () => {
        assert.equal(ventPisteTaf(taf, 8), '270° 10 kt');
        assert.equal(ventPisteTaf(taf, 13), '090° 15 kt');
        assert.equal(ventPisteTaf(taf, 13, { avecTempo: true }), '090° 25 kt G35');
    });
    test('METAR : le vent observé', () => {
        assert.equal(ventPisteTaf({ isMetar: true, base: { vent: [{ val: '240° 12 kt' }] } }, 13), '240° 12 kt');
    });
});

describe('Graphique : VV/// traduit en texte', () => {
    test('VV/// → « Ciel invisible » en FR, « Sky obscured » en EN, la donnée brute reste intacte', async () => {
        const { libelleGraphique } = await import('../js/engine.js');
        const r = analyserMETAR('LFRN 271030Z AUTO 24004KT 0100 FG VV/// 08/08 Q1013');
        assert.equal(r.base.nuage[0].val, 'VV///');
        assert.equal(libelleGraphique('nuage', 'VV///', 'fr'), 'Ciel invisible');
        assert.equal(libelleGraphique('nuage', 'VV///', 'en'), 'Sky obscured');
        assert.equal(libelleGraphique('nuage', 'BKN 1200ft', 'fr'), 'BKN 1200ft');
        assert.equal(libelleGraphique('visi', '100 m', 'fr'), '100 m');
    });
});

test('rose : origine du METAR ou du TAF quand il vient d’un terrain voisin', () => {
    const lfrv = { code: 'LFRV', isMetar: true };
    assert.equal(origineMessage(lfrv, 'LFEQ', { code: 'LFRV', nm: 21 }), 'METAR LFRV, 21 NM');
    assert.equal(origineMessage({ code: 'LFRV', isMetar: false }, 'lfeq', { code: 'LFRV', nm: 21 }), 'TAF LFRV, 21 NM');
    assert.equal(origineMessage(lfrv, 'LFRV', null), '');
    assert.equal(origineMessage(lfrv, 'LFEQ', { code: 'LFRV', nm: null }), 'METAR LFRV');
    assert.equal(origineMessage(lfrv, 'LFEQ', { code: 'LFRH', nm: 25 }), 'METAR LFRV');
    assert.equal(origineMessage(null, 'LFEQ', null), '');
});
