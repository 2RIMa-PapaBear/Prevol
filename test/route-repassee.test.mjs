import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Element } from './aide-dom.mjs';
import { nav } from './aide-nav.mjs';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { analyseNuit } = await import('../js/marge-nuit.js');
const { profilLogNav } = await import('../js/navlog-donnees.js');
const { renderElevationChart, donneesCoupe, texteMarge } = await import('../js/elevation-chart.js');
const { construireCoupe, assemblerDonneesCoupe, pointProche } = await import('../js/scene-coupe-3d.js');

const LFYA = ['LFYA', 47.5, -0.6], LFYB = ['LFYB', 47.5, 0], LFYC = ['LFYC', 47.9, 0], LFYD = ['LFYD', 47.5, 0.6];
const ALTITUDES = [5500, 5500, 2500, 5500], BORNES = [0, 0.25, 0.5, 0.75, 1];
const VERT = '#4ADE80', ROUGE = '#EF4444', TRACE_VOL = '#D52B1E';

function planRepasse() {
    const plan = nav([LFYA, LFYB, LFYC, LFYB, LFYD]);
    const w = plan.waypoints, pas = 24;
    const points = Array.from({ length: 4 * pas + 1 }, (_, i) => {
        const b = Math.min(3, Math.floor(i / pas)), t = i / pas - b;
        return { lat: w[b].lat + (w[b + 1].lat - w[b].lat) * t, lon: w[b].lon + (w[b + 1].lon - w[b].lon) * t, frac: i / (4 * pas), elevFt: 0 };
    });
    plan.legs = plan.legs.map((l, i) => ({ ...l, from: w[i], to: w[i + 1], cruiseAltFt: ALTITUDES[i], distanceNm: 24, groundSpeed: 100 }));
    const branches = plan.legs.map((l, i) => ({
        f0: BORNES[i], f1: BORNES[i + 1], altFt: ALTITUDES[i], trueFt: ALTITUDES[i], vraieA: ft => ft,
        gsKt: 100, nm: 24, poseEnd: i === 3, dep: l.from.icao, arr: l.to.icao,
    }));
    return {
        ...plan, cruiseAltFt: 5500, legProfile: branches,
        elevationProfile: { points, finsBranches: BORNES.slice(1), minFt: 0, maxFt: 0 },
        ...analyseNuit({ profil: { points }, bande: points, obstacles: [{ lat: 47.75, lon: 0.03, topFt: 1500 }], obstaclesAxe: [], branches, abords: [w[0], w[4]], etranger: false }),
    };
}

const textes = [], couleursVol = [];
const crayon = new Proxy({}, {
    get: (o, cle) => (cle in o ? o[cle] : (...args) => {
        if (cle === 'fillText') textes.push([args[0], o.fillStyle]);
        if (cle === 'stroke' && o.lineWidth === 1.6) couleursVol.push(o.strokeStyle);
        return cle === 'measureText' ? { width: 0 } : { addColorStop() {} };
    }),
});
const toile = { clientWidth: 800, clientHeight: 150, getContext: () => crayon, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800 }) };
const conteneur = new Element('div');
const avant = {};
before(() => {
    for (const cle of ['document', 'window', 'requestAnimationFrame']) avant[cle] = globalThis[cle];
    globalThis.document = {
        documentElement: { lang: 'fr', classList: { contains: () => false } },
        getElementById: (id) => (id === 'profil' ? conteneur : null),
        createElement: (balise) => Object.assign(new Element(balise), balise === 'canvas' ? toile : null),
        dispatchEvent() {},
    };
    globalThis.window = { addEventListener() {} };
    globalThis.requestAnimationFrame = () => {};
});
after(() => { Object.assign(globalThis, avant); });

const tracer = (plan, { profile = plan.elevationProfile, nuit = plan.nuit.points } = {}) => {
    textes.length = 0; couleursVol.length = 0;
    renderElevationChart('profil', profile, 5500, 'LFYA', 'LFYD', plan.waypoints, null, plan.legProfile, 1500, 1500, nuit);
};

test('FRA.5005 c) 5) : route A-B-C-B-D, chaque branche garde son altitude sur les profils 2D et 3D, la branche saine reste verte', () => {
    const plan = planRepasse();
    assert.deepEqual(plan.legClearances.map(e => [e.level, e.minClearanceFt]), [['ok', 5500], ['ok', 4000], ['danger', 1000], ['ok', 5500]]);
    tracer(plan);
    assert.deepEqual(textes.filter(([t]) => t.endsWith(' NM')).map(([t]) => t), Array(4).fill('24 NM'));
    assert.deepEqual(donneesCoupe().legSegs.map(s => [s.altFt, s.f0, s.f1]), ALTITUDES.map((alt, i) => [alt, BORNES[i], BORNES[i + 1]]));
    const coupe = construireCoupe(assemblerDonneesCoupe(donneesCoupe()));
    for (const [frac, altFt, marge, couleur] of [[0.4, 5500, '+4000 ft (8 km)', VERT], [0.55, null, '+1000 ft (8 km)', ROUGE], [0.6, null, '+1000 ft (8 km)', ROUGE]]) {
        textes.length = 0;
        conteneur.querySelector('canvas').ecouteurs.mousemove({ clientX: 52 + 732 * frac, clientY: 60 });
        const bulle3d = pointProche(coupe, frac);
        assert.deepEqual(textes.filter(([t]) => t.startsWith('+')), [[marge, couleur]], `2D à ${frac}`);
        assert.deepEqual([texteMarge(bulle3d), bulle3d.couleur], [marge, couleur], `3D à ${frac}`);
        if (altFt) assert.equal(Math.round(bulle3d.altFt), altFt);
    }
});

test('Ligne de vol du profil 2D : un seul trait rouge, de nuit comme de jour ; la coupe 3D garde ses couleurs de nuit', () => {
    const plan = planRepasse();
    for (const nuit of [plan.nuit.points, [], null]) {
        tracer(plan, { nuit });
        assert.deepEqual(couleursVol, [TRACE_VOL]);
    }
    tracer(plan);
    const { couleurs } = construireCoupe(assemblerDonneesCoupe(donneesCoupe())).trajectoire;
    assert.ok(couleurs.includes(VERT) && couleurs.includes(ROUGE));
});

test('Route A-B-C sans fins de branche : les tournants sont encore cherchés par leur position', () => {
    const plan = planRepasse();
    plan.waypoints = plan.waypoints.slice(0, 3);
    plan.legProfile = plan.legProfile.slice(0, 2);
    const points = plan.elevationProfile.points.slice(0, 49).map(p => ({ ...p, frac: p.frac * 2 }));
    tracer(plan, { profile: { points, minFt: 0, maxFt: 0 }, nuit: null });
    assert.deepEqual(donneesCoupe().legSegs.map(s => [s.f0, s.f1]), [[0, 0.5], [0.5, 1]]);
});

test('Profil du log PDF, route A-B-C-B-D : chaque tournant à sa place, position cherchée si les fins de branche manquent', () => {
    const plan = planRepasse();
    const fracs = (p) => profilLogNav(p, { fromIcao: 'LFYA', toIcao: 'LFYD' }).waypoints.map(w => [w.icao, w.frac]);
    assert.deepEqual(fracs(plan), [['LFYB', 0.25], ['LFYC', 0.5], ['LFYB', 0.75]]);
    const { points, minFt, maxFt } = plan.elevationProfile;
    assert.deepEqual(fracs({ ...plan, elevationProfile: { points, minFt, maxFt } }), [['LFYB', 0.25], ['LFYC', 0.5], ['LFYB', 0.25]]);
});
