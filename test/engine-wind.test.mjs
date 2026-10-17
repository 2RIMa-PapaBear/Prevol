// Fiche n°15 (audit 27/09) : le groupe vent OACI peut être en KT, MPS
// (Russie, Chine…) ou KMH selon la région émettrice. _parseVent (engine.js)
// normalise désormais tout en KT via parseWindGroupToKt (metar.js, ex-core) ; ces
// tests vérifient le ROUND-TRIP complet analyserMETAR → parseWindLoose (metar.js),
// consommé par la rose des vents, la piste en service, le go-nogo et les
// widgets. Les largeurs de chiffres comptent : parseWindLoose exige
// 3 chiffres de direction et 2 de vitesse — « 90° 8KT » nettoyé en
// « 908KT » ne matcherait pas, d'où le re-padding après conversion.
// Pur — testé sous Node. `npm test`.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { analyserMETAR, renderWindCompass, runwaySurfacePaint, runwayTdzMarksSvg } from '../js/engine.js';
import { refineSiaSurfaceCode, surfaceLabel, state } from '../js/core.js';
import { _importForTests } from '../js/sia-data.js';
import { parseWindLoose } from '../js/metar.js';   // W11 : décodeur unique

// Stub localStorage : la résolution LFRV touche la déclinaison magnétique
// (cache localStorage côté magvar).
const _ls = new Map();
globalThis.localStorage = {
    getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
    setItem: (k, v) => _ls.set(k, String(v)),
    removeItem: (k) => _ls.delete(k),
};

const ventBase = (metar) => analyserMETAR(metar).base.vent[0].val;

// M3 (audit 27/09) : suffixe visi français ND/NDZ — l'ancien regex exigeait
// un espace juste après les 4 chiffres : « 7000ND » laissait la visi VIDE
// sur la page principale (catégorie alors dégradée à l'inconnu).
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
        assert.equal(w.speed, 16);   // 8 × 1.94384 = 15.55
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

/* ================================================================
 * Piste de la rose des vents PAR REVÊTEMENT (16/10) — maquette
 * « piste-revetements-rose v4 » validée par le pilote : le rectangle
 * 24×170 uniforme laisse place à une peinture par famille (herbe =
 * candidate B : grain + bande centrale usée + ornières jumelles), avec
 * traces de touche aux DEUX seuils — gomme sombre sur durs, USURE
 * BRUNE sur l'herbe, gris sur neige, AUCUNE sur l'eau (retour pilote).
 * Revêtement inconnu (U/null) : aspect d'origine strict.
 * ================================================================ */

// Hôte DOM minimal : renderWindCompass ne fait qu'écrire innerHTML.
function roseHost() {
    const hosts = new Map();
    globalThis.document = {
        getElementById: (id) => hosts.get(id) || null,
        documentElement: { classList: { contains: () => false } },   // thème sombre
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
        // Candidate B : bande centrale pâlie + deux ornières jumelles.
        assert.ok(p.extra.includes('url(#t1-rw-worn)'));
        assert.equal((p.extra.match(/#9A8B57/g) || []).length, 2);
        assert.equal(p.edge, false);          // pas de lignes de bord sur l'herbe
        assert.equal(p.tdz, '#5E4F2C');       // usure brune, pas de gomme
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
        // Conversion maquette 190 → rose 170 : 1er trait bas [55.5,138] →
        // x=130+(55.5-60)=125.5, y=140+(138-105)×(170/190)=169.5.
        assert.ok(svg.includes('x1="125.5"') && svg.includes('y1="169.5"'));
    });
});

describe('renderWindCompass — intégration peinture', () => {
    test('GRS via apt.runwaySurfaces : piste candidate B + 20 traits bruns + QFU vert', () => {
        const host = roseHost();
        renderWindCompass('wind-compass-container', '220° 10KT', ['04/22'], null,
            { runwaySurfaces: { '22': 'GRS' } });
        const html = host.innerHTML;
        assert.ok(html.includes('fill="#3E7D4C"'));
        assert.ok(html.includes('url(#') && html.includes('-rw-worn'));
        assert.equal((html.match(/stroke="#5E4F2C"/g) || []).length, 20);
        assert.ok(html.includes('fill="#4ADE80"'));            // QFU en service
        assert.ok(html.includes('rotate('));                    // piste pivotée au cap
    });

    test('revêtement inconnu : rectangle d\'origine, AUCUN motif ni trace', () => {
        const host = roseHost();
        renderWindCompass('wind-compass-container', '220° 10KT', ['04/22'], null, {});
        const html = host.innerHTML;
        assert.ok(html.includes('fill="#1E293B"'));
        assert.ok(!html.includes('-rw-'));                      // aucun motif injecté
        assert.ok(!html.includes('#5E4F2C') && !html.includes('stroke="#0B0E14"'));
    });

    test('WAT : vaguelettes présentes, zéro trace de gomme', () => {
        const host = roseHost();
        renderWindCompass('wind-compass-container', '220° 10KT', ['04/22'], null,
            { runwaySurfaces: { '22': 'WAT' } });
        const html = host.innerHTML;
        assert.ok(html.includes('fill="#2C5B8F"') && html.includes('-rw-waves'));
        assert.ok(!html.includes('stroke="#0B0E14"'));
        assert.ok(!html.includes('#5E4F2C'));
    });
});

/* ================================================================
 * « NON REVÊTUE » SIA (GRV) AMBIGU → openAIP AFFINE (retour pilote
 * 16/10 : « la piste 08/26 est plutôt en herbe à LFRV »). Le SIA ne
 * dit qu'une classe (revêtue / non revêtue / herbe) ; openAIP porte
 * la finesse par piste. Il affine DANS la famille douce, sans jamais
 * contredire le SIA (règle : SIA d'abord, openAIP ne complète que).
 * ================================================================ */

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
    const VENT_26 = '260° 08KT';   // face au 26 → piste active 26

    test('openAIP dit herbe → la rose peint l\'herbe B avec usure brune', () => {
        _importForTests({ LFRV: [{ d: '08/26', len: 995, wid: 60, surf: 'non revêtue', main: false }] });
        const prev = state.requestedIcao;
        state.requestedIcao = 'LFRV';
        try {
            const host = roseHost();
            renderWindCompass('wind-compass-container', VENT_26, RWY_LFRV, null,
                { runwaySurfaces: { '22': 'ASP', '26': 'GRS', '04': 'ASP', '08': 'GRS' } });
            const html = host.innerHTML;
            assert.ok(html.includes('fill="#3E7D4C"'), 'herbe candidate B');
            assert.equal((html.match(/stroke="#5E4F2C"/g) || []).length, 20, 'usure brune aux 2 seuils');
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
            assert.ok(html.includes('fill="#6E5C42"'), 'terre tassée (GRV)');
            assert.ok(!html.includes('#3E7D4C'));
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
            assert.ok(html.includes('-rw-asph'), 'enrobé SIA conservé');
            assert.ok(!html.includes('#3E7D4C'));
        } finally { state.requestedIcao = prev; }
    });
});
