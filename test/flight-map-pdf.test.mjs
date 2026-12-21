import test from 'node:test';
import { ok, equal } from 'node:assert/strict';
globalThis.self = globalThis;
globalThis.window = globalThis;
const jspdfMod = await import('../vendor/jspdf.umd.min.js');
const jsPDF = jspdfMod.default?.jsPDF || globalThis.jspdf?.jsPDF;
const {
    lonToPx, latToPx, groundMPerPx,
    computeMapBounds, pickTileZoom, tileRangeFor, safeTileRange,
    mapArea, drawFlightMapPage,
} = await import('../js/flight-map-pdf.js');
const JPEG1 = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAQAAAAAAAAAAAAAAAAAAAAv/2gAMAwEAAhEDEQA/AKgA/9k=';

const LFRV = { lat: 47.7192, lon: -2.7233, code: 'LFRV', name: 'Vannes Golfe du Morbihan', role: 'dep' };
const LFOO = { lat: 46.9360, lon: -1.7890, code: 'LFOO', name: 'Les Sables-d Olonne Talmont', role: 'dest' };

test('projection Mercator : origine, sens, résolution au sol', () => {
    equal(Math.round(lonToPx(-180, 0)), 0);
    equal(Math.round(lonToPx(0, 0)), 128);
    ok(lonToPx(179.999, 0) < 256);
    equal(Math.round(latToPx(0, 0)), 128);
    ok(latToPx(50, 5) < latToPx(40, 5));
    ok(Math.abs(groundMPerPx(0, 0) - 156543.03) < 1);
    ok(groundMPerPx(60, 0) < groundMPerPx(0, 0));
});

test('computeMapBounds : contient les points, marge, plancher 30 NM, ratio page', () => {
    const b = computeMapBounds([LFRV, LFOO]);
    ok(b.minLat < LFOO.lat && b.maxLat > LFRV.lat);
    ok(b.minLon < LFRV.lon && b.maxLon > LFOO.lon);
    const spanLat = (b.maxLat - b.minLat) * 60;
    const spanLon = (b.maxLon - b.minLon) * 60 * Math.cos(47.3 * Math.PI / 180);
    ok(spanLat > 60 * (LFRV.lat - LFOO.lat) * 1.29);
    ok(spanLon > 60 * Math.abs(LFOO.lon - LFRV.lon) * Math.cos(47.3 * Math.PI / 180) * 1.29);
    const b1 = computeMapBounds([LFRV]);
    const s1 = (b1.maxLat - b1.minLat) * 60;
    ok(s1 >= 30 - 0.1);
    const ar = mapArea().w / mapArea().h;
    const b2 = computeMapBounds([LFRV, LFOO], [], { aspect: ar });
    const w2 = (b2.maxLon - b2.minLon) * 60 * Math.cos(47.3 * Math.PI / 180);
    const h2 = (b2.maxLat - b2.minLat) * 60;
    ok(Math.abs(w2 / h2 - ar) < 0.03, `ratio ${w2 / h2} vs ${ar}`);
    equal(computeMapBounds([]), null);
});

test('zoom tuile : borné pour l impression A5, tuiles couvrant l emprise', () => {
    const b = computeMapBounds([LFRV, LFOO], [], { aspect: mapArea().w / mapArea().h });
    const z = pickTileZoom(b);
    ok(z >= 6 && z <= 12, `z=${z}`);
    const wpx = lonToPx(b.maxLon, z) - lonToPx(b.minLon, z);
    ok(wpx <= 3800, `largeur px ${wpx} déraisonnable`);

    const r = tileRangeFor(b, z);
    ok(Math.floor(lonToPx(b.minLon, z) / 256) >= r.x0);
    ok(Math.floor(lonToPx(b.maxLon, z) / 256) <= r.x0 + r.nx - 1);
    ok(Math.floor(latToPx(b.maxLat, z) / 256) >= r.y0);
    ok(Math.floor(latToPx(b.minLat, z) / 256) <= r.y0 + r.ny - 1);
    const big = { minLat: 42, maxLat: 51, minLon: -5, maxLon: 8 };
    const rs = safeTileRange(big, pickTileZoom(big));
    ok(rs.nx * rs.ny <= 48, `${rs.nx}x${rs.ny} tuiles`);
});

test('drawFlightMapPage : page ajoutée, contenus rendus, images embarquées', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a5' });
    const n0 = doc.getNumberOfPages();
    const b = computeMapBounds([LFRV, LFOO], [{ lat: 47.35, lon: -2.2 }], { aspect: mapArea().w / mapArea().h });
    const z = pickTileZoom(b);
    const r = safeTileRange(b, z);
    const images = [];
    for (let ix = 0; ix < r.nx; ix++) for (let iy = 0; iy < r.ny; iy++) images.push({ ix, iy, data: JPEG1, fmt: 'JPEG' });
    const zone = {
        rings: [[[47.6, -3.3], [47.6, -2.9], [47.25, -2.9], [47.25, -3.3]]],
        color: [220, 38, 38], fill: [220, 38, 38], label: 'D-TEST', sub: 'SFC - FL115',
    };
    const okDraw = drawFlightMapPage(doc, {
        isFr: true, routeLabel: 'LFRV - LFOO · dégagement LFRD',
        generatedLabel: 'lun. 15/09/2026 21:00',
        bounds: b,
        tiles: { z, grid: { x0: r.x0, y0: r.y0, nx: r.nx, ny: r.ny, images } },
        route: [LFRV, LFOO],
        alternates: [{ lat: 47.35, lon: -2.2, code: 'LFRD' }, { lat: 47.2, lon: -1.4, code: 'LFRQ', diversion: true }],
        zones: [zone],
        legend: [{ label: 'Zones R · P · D', color: [220, 38, 38] }],
    });
    equal(okDraw, true);
    equal(doc.getNumberOfPages(), n0 + 1);
    const raw = Buffer.from(doc.output('arraybuffer')).toString('latin1');
    ok(raw.includes('CARTE DE VOL'));
    ok(raw.includes('LFRV'));
    ok(raw.includes('LFOO'));
    ok(raw.includes('LFRQ'));
    ok(raw.includes('D-TEST'));
    ok(raw.includes('SFC - FL115'));
    ok(raw.includes('DCTDecode'), 'tuiles JPEG embarquées');
    ok(raw.includes('Dégagement') || raw.includes('dégagement'), 'mention dégagement');
    ok(doc.output('arraybuffer').byteLength > 6000);
});
test('chevrons de sens : deux traits distincts, pointe vers la destination (16/10)', () => {
    const drawSpy = (route) => {
        const doc = new jsPDF({ unit: 'pt', format: 'a5' });
        const calls = [];
        const origLine = doc.line.bind(doc);
        doc.line = (x1, y1, x2, y2) => { calls.push([x1, y1, x2, y2]); return origLine(x1, y1, x2, y2); };
        const b = computeMapBounds(route);
        drawFlightMapPage(doc, { isFr: true, routeLabel: 'TEST', bounds: b, tiles: null, route, alternates: [], zones: [] });
        return calls;
    };
    const est = [{ lat: 47.7, lon: -2.7, code: 'A', role: 'dep' }, { lat: 47.7, lon: -1.5, code: 'B', role: 'dest' }];
    const callsEst = drawSpy(est);
    const bras = (calls) => calls.filter(([x1, y1], i) => calls.some(([x, y], j) => j !== i && Math.abs(x - x1) < 1e-6 && Math.abs(y - y1) < 1e-6));
    equal(bras(callsEst).length, 2, 'un seul chevron sur un tronçon de 48 NM');
    const paire = [callsEst[0], callsEst[1]];
    const tip = [paire[0][0], paire[0][1]];
    const heelA = [paire[0][2], paire[0][3]];
    const heelB = [paire[1][2], paire[1][3]];
    ok(Math.abs(paire[1][0] - tip[0]) < 1e-6 && Math.abs(paire[1][1] - tip[1]) < 1e-6,
        'les deux bras partagent leur pointe');
    ok(tip[0] > heelA[0] && tip[0] > heelB[0],
        `pointe (x=${tip[0].toFixed(1)}) à droite des talons (${heelA[0].toFixed(1)}/${heelB[0].toFixed(1)}) sur un tronçon est`);
    const docCercles = new jsPDF({ unit: 'pt', format: 'a5' });
    const cercles = [];
    const cercleOrigine = docCercles.circle.bind(docCercles);
    docCercles.circle = (x, y, r, style) => { if (style === 'S') cercles.push([x, y, r]); return cercleOrigine(x, y, r, style); };
    drawFlightMapPage(docCercles, { isFr: true, routeLabel: 'TEST', bounds: computeMapBounds(est), tiles: null, route: est, alternates: [], zones: [] });
    equal(cercles.length, 4, 'cercle au départ et à l\'arrivée (liseré blanc puis trait)');
    const nord = [{ lat: 47.0, lon: -2.0, code: 'A', role: 'dep' }, { lat: 48.2, lon: -2.0, code: 'B', role: 'dest' }];
    const callsNord = drawSpy(nord);
    equal(bras(callsNord).length, 2, 'un seul chevron sur le tronçon nord');
    const deuxTroncons = drawSpy([est[0], { lat: 47.7, lon: -1.5, code: 'C', role: 'wp' }, { lat: 48.5, lon: -1.5, code: 'B', role: 'dest' }]);
    equal(bras(deuxTroncons).length, 4, 'un chevron par tronçon');
    const pn = [callsNord[0], callsNord[1]];
    const tipN = [pn[0][0], pn[0][1]];
    const heelNA = [pn[0][2], pn[0][3]];
    const heelNB = [pn[1][2], pn[1][3]];
    ok(Math.abs(pn[1][0] - tipN[0]) < 1e-6 && Math.abs(pn[1][1] - tipN[1]) < 1e-6,
        'bras nord partageant la pointe');
    ok(tipN[1] < heelNA[1] && tipN[1] < heelNB[1],
        `pointe (y=${tipN[1].toFixed(1)}) au-dessus des talons (${heelNA[1].toFixed(1)}/${heelNB[1].toFixed(1)}) sur un tronçon nord`);
});

test('fréquences A/A-AFIS des terrains : ligne posée sous le code (22/09)', () => {    const doc = new jsPDF({ unit: 'pt', format: 'a5' });
    const b = computeMapBounds([LFRV, LFOO]);
    drawFlightMapPage(doc, {
        isFr: true, routeLabel: 'LFRV - LFOO', bounds: b, tiles: null,
        route: [
            { ...LFRV, freq: '122.605 AFIS' },
            { ...LFOO, freq: '123.355 A/A' },
        ],
        alternates: [{ lat: 47.35, lon: -2.2, code: 'LFEQ', freq: '119.605 AFIS' }],
        zones: [],
    });
    const raw = Buffer.from(doc.output('arraybuffer')).toString('latin1');
    ok(raw.includes('122.605 AFIS'), 'AFIS du départ posé');
    ok(raw.includes('123.355 A/A'), 'A/A de l arrivée posée');
    ok(raw.includes('119.605 AFIS'), 'AFIS de l alternate posé');
});
test('troncature maxW : nom d extrémité trop long coupé avec ses points de suspension (27/09)', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a5' });
    const b = computeMapBounds([LFRV, LFOO]);
    const longName = 'DEPART AERODROME NAME VERY LONG STRING THAT MUST BE TRUNCATED HERE';
    ok(drawFlightMapPage(doc, {
        isFr: true, routeLabel: 'LFRV - LFOO', bounds: b, tiles: null,
        route: [{ ...LFRV, name: longName }, LFOO], zones: [], alternates: [],
    }), 'la génération termine (pas de gel de la boucle de troncature)');
    const raw = Buffer.from(doc.output('arraybuffer')).toString('latin1');
    ok(raw.includes('DEPART AERODROME'), 'début du nom conservé');
    ok(!raw.includes('TRUNCATED HERE'), 'fin du nom coupée');
    ok(raw.includes('\u0085'), 'points de suspension présents');
});

test('repli vectoriel : sans tuiles, la carte reste tracée et le mentionne', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a5' });
    const b = computeMapBounds([LFRV, LFOO]);
    ok(drawFlightMapPage(doc, {
        isFr: true, routeLabel: 'LFRV - LFOO', bounds: b, tiles: null,
        route: [LFRV, LFOO], zones: [], alternates: [],
    }));
    const raw = Buffer.from(doc.output('arraybuffer')).toString('latin1');
    ok(raw.includes('indisponible'), 'mention fond indisponible');
    ok(!raw.includes('DCTDecode'));
});

test('fond recomposé en image unique (mode single)', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a5' });
    const b = computeMapBounds([LFRV, LFOO]);
    ok(drawFlightMapPage(doc, {
        isFr: true, routeLabel: 'LFRV - LFOO', bounds: b,
        tiles: { z: pickTileZoom(b), single: { data: JPEG1, fmt: 'JPEG' } },
        route: [LFRV, LFOO], zones: [], alternates: [],
    }));
    ok(Buffer.from(doc.output('arraybuffer')).toString('latin1').includes('DCTDecode'));
});

test('étiquettes de zones : anti-collision (la 2e zone au même endroit n est pas étiquetée)', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a5' });
    const b = computeMapBounds([LFRV, LFOO]);
    const ring = [[[47.45, -2.86], [47.45, -2.56], [47.15, -2.56], [47.15, -2.86]]];
    drawFlightMapPage(doc, {
        isFr: true, routeLabel: 'LFRV - LFOO', bounds: b, tiles: null,
        route: [LFRV, LFOO], alternates: [],
        zones: [
            { rings: ring, color: [220, 38, 38], fill: [220, 38, 38], label: 'ZZA', sub: 'SFC - FL115' },
            { rings: ring, color: [37, 99, 235], fill: [37, 99, 235], label: 'ZZB', sub: 'SFC - FL115' },
        ],
    });
    const raw = Buffer.from(doc.output('arraybuffer')).toString('latin1');
    ok(raw.includes('ZZA'));
    ok(!raw.includes('ZZB'), 'ZZB chevauche ZZA : étiquette refusée');
});

test('étiquette 3 lignes : la fréquence est posée sous les bornes (22/09)', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a5' });
    const b = computeMapBounds([LFRV, LFOO]);
    const ring = [[[47.6, -3.3], [47.6, -2.9], [47.25, -2.9], [47.25, -3.3]]];
    drawFlightMapPage(doc, {
        isFr: true, routeLabel: 'LFRV - LFOO', bounds: b, tiles: null,
        route: [LFRV, LFOO], alternates: [],
        zones: [{
            rings: ring, color: [37, 99, 235], fill: [37, 99, 235],
            label: 'CTR QUIMPER', sub: 'SFC - 1500 ft', kind: 'CTR',
            freq: '118.625 QUIMPER TWR',
        }],
    });
    const raw = Buffer.from(doc.output('arraybuffer')).toString('latin1');
    ok(raw.includes('CTR QUIMPER'));
    ok(raw.includes('SFC - 1500 ft'));
    ok(raw.includes('118.625 QUIMPER TWR'), '3e ligne fréquence présente');
});

test('étiquette avec fréquence : position de REPLI quand le centre est pris', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a5' });
    const b = computeMapBounds([LFRV, LFOO]);
    const ring = [[[47.45, -2.86], [47.45, -2.56], [47.15, -2.56], [47.15, -2.86]]];
    drawFlightMapPage(doc, {
        isFr: true, routeLabel: 'LFRV - LFOO', bounds: b, tiles: null,
        route: [LFRV, LFOO], alternates: [],
        zones: [
            { rings: ring, color: [37, 99, 235], fill: [37, 99, 235], label: 'TMA ZFA', sub: '2500 - FL115', kind: 'TMA', freq: '134.200 RENNES APP' },
            { rings: ring, color: [37, 99, 235], fill: [37, 99, 235], label: 'CTR ZFB', sub: 'SFC - 1500 ft', kind: 'CTR', freq: '118.625 QUIMPER TWR' },
        ],
    });
    const raw = Buffer.from(doc.output('arraybuffer')).toString('latin1');
    ok(raw.includes('TMA ZFA') && raw.includes('134.200 RENNES APP'));
    ok(raw.includes('CTR ZFB') && raw.includes('118.625 QUIMPER TWR'),
        'la 2e zone a trouvé une position de repli : fréquence visible');
});

test('garde-fou : sans emprise, aucune page ajoutée', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a5' });
    const n0 = doc.getNumberOfPages();
    equal(drawFlightMapPage(doc, { bounds: null }), false);
    equal(doc.getNumberOfPages(), n0);
});

test('titre de route long : il s\'arrête avant l\'échelle et la date, à droite', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a5', orientation: 'landscape' });
    const textes = [];
    const orig = doc.text.bind(doc);
    doc.text = (t, x, y, o = {}) => { textes.push({ s: String(t), x, y, align: o.align, w: doc.getTextWidth(String(t)) }); return orig(t, x, y, o); };
    const codes = ['LFRN', 'LFRD', 'LFRZ', 'LFRS', 'LFFI', 'LFBH', 'LFBD', 'LFDH', 'LFCW', 'LFCI', 'LFMK', 'LFTW', 'LFMT', 'LFNH', 'LFMN', 'LFKJ', 'LFKB'];
    const route = [{ ...LFRV, role: 'dep' }, { ...LFOO, role: 'dest' }];
    drawFlightMapPage(doc, { isFr: true, routeLabel: codes.join(' → '), generatedLabel: 'Généré le 05/12/2026 14:30Z',
        bounds: computeMapBounds(route), tiles: null, route, alternates: [], zones: [] });
    const titre = textes.find(e => /LFRN/.test(e.s));
    ok(titre);
    const droite = textes.filter(e => e.align === 'right' && Math.abs(e.y - titre.y) < 14);
    ok(droite.length);
    const gaucheDroite = Math.min(...droite.map(e => e.x - e.w));
    ok(titre.x + titre.w <= gaucheDroite - 6, `titre jusqu'à ${(titre.x + titre.w).toFixed(0)}, texte de droite dès ${gaucheDroite.toFixed(0)}`);
});
