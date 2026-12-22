import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composerBarbule, couleurVent, delaiBudget, dessinerBarbule, grilleVent, positionVitesse, tracerBarbule } from '../js/barbules.js';

const compo = (kt) => { const c = composerBarbule(kt); return c.calme ? 'calme' : [c.fanions, c.longues, +c.demi].join('-'); };

test('barbule : demi 5 kt, longue 10 kt, fanion 50 kt, arrondi aux 5 kt', () => {
    const attendu = { 0: 'calme', 2: 'calme', 3: '0-0-1', 5: '0-0-1', 7: '0-0-1', 8: '0-1-0', 10: '0-1-0', 15: '0-1-1', 22: '0-2-0', 23: '0-2-1', 47: '0-4-1', 48: '1-0-0', 65: '1-1-1', 100: '2-0-0' };
    for (const [kt, c] of Object.entries(attendu)) assert.equal(compo(+kt), c, `${kt} kt`);
});

test('barbule : hampe vers l’origine du vent, plumes à son extrémité, sans chevauchement', () => {
    for (let kt = 3; kt <= 120; kt++) {
        const { traits: [hampe, ...plumes], fanions, cercle } = tracerBarbule(kt);
        assert.equal(cercle, 0);
        assert.deepEqual(hampe.slice(0, 3), [0, 0, 0]);
        assert.ok(hampe[3] <= -26, `${kt} kt : hampe vers le haut`);
        const bases = [...fanions.flatMap(f => [f[0][1], f[2][1]]), ...plumes.map(p => p[1])];
        assert.ok(bases.every(y => y >= hampe[3] && y < 0), `${kt} kt : tout tient sur la hampe`);
        for (let i = 1; i < plumes.length; i++) assert.ok(plumes[i][1] - plumes[i - 1][1] >= 5);
        if (fanions.length && plumes.length) assert.ok(plumes[0][3] >= fanions.at(-1)[2][1]);
    }
});

test('barbule : demi-barbule seule en retrait du bout, moitié moins longue qu’une barbule', () => {
    const [hampe, demi] = tracerBarbule(5).traits;
    assert.ok(demi[1] > hampe[3]);
    assert.equal(tracerBarbule(10).traits[1][1], hampe[3]);
    assert.equal(demi[2] * 2, tracerBarbule(10).traits[1][2]);
});

test('barbule : plumes à droite de la hampe dans l’hémisphère nord, à gauche dans l’hémisphère sud', () => {
    for (const kt of [5, 25, 65]) {
        const nord = tracerBarbule(kt, 47), sud = tracerBarbule(kt, -21);
        const pointes = (b) => [...b.traits.slice(1).map(t => t[2]), ...b.fanions.map(f => f[1][0])];
        assert.ok(pointes(nord).every(x => x > 0));
        assert.deepEqual(pointes(sud), pointes(nord).map(x => -x));
    }
});

test('vent calme : un cercle, sans hampe ni plume', () => {
    const b = tracerBarbule(1);
    assert.ok(b.cercle > 0);
    assert.deepEqual([b.traits, b.fanions], [[], []]);
});

test('couleurs du vent inchangées : gris, vert dès 10 kt, orange dès 20, rouge dès 30', () => {
    assert.deepEqual([9, 10, 19, 20, 29, 30].map(couleurVent), ['#94A3B8', '#4ADE80', '#4ADE80', '#F59E0B', '#F59E0B', '#EF4444']);
});

test('vitesse écrite à l’opposé de la hampe', () => {
    for (let dir = 0; dir < 360; dir += 15) {
        const { x, y } = positionVitesse(dir, 20), a = dir * Math.PI / 180;
        assert.ok(x * Math.sin(a) + y * -Math.cos(a) < -10, `${dir}°`);
    }
    assert.ok(positionVitesse(90, 0).y > 0);
});

function contexte() {
    const journal = [];
    return { journal, ctx: new Proxy({}, {
        get: (o, k) => k in o ? o[k] : (...a) => { journal.push([k, ...a]); },
        set: (o, k, v) => { o[k] = v; if (k === 'fillStyle') journal.push([k, v]); return true; },
    }) };
}

test('dessin : direction d’où vient le vent, corrigée de la rotation de la carte, vitesse exacte et droite', () => {
    const { journal, ctx } = contexte();
    dessinerBarbule(ctx, { x: 12, y: 34, dir: 330, speedKt: 22, lat: 47 }, 60);
    const rang = (nom) => journal.findIndex(j => j[0] === nom);
    assert.deepEqual(journal[rang('translate')], ['translate', 12, 34]);
    assert.equal(journal[rang('rotate')][1], 390 * Math.PI / 180);
    assert.ok(rang('restore') < rang('fillText'), 'le texte ne tourne pas');
    assert.equal(journal[rang('fillText')][1], '22');
    assert.deepEqual(journal.filter(j => j[0] === 'fillStyle').at(-1), ['fillStyle', '#F59E0B']);
});

const vue = (lat, lon, zoom, largeur, hauteur) => {
    const d = 360 / (256 * 2 ** zoom), c = Math.cos(lat * Math.PI / 180);
    return [{ sud: lat - hauteur / 2 * d * c, nord: lat + hauteur / 2 * d * c, ouest: lon - largeur / 2 * d, est: lon + largeur / 2 * d }, zoom];
};

const cles = (pts) => new Set(pts.map(p => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`));

test('grille : toute la vue couverte, au moins 45 px entre deux points, 240 points au plus', () => {
    for (const lat of [47.7, 5, -21.1]) {
        for (const [largeur, hauteur] of [[343, 380], [772, 418], [1900, 950]]) {
            for (let zoom = 5; zoom <= 16; zoom++) {
                const [b, z] = vue(lat, -2.7, zoom, largeur, hauteur), pts = grilleVent(b, z), nom = `${lat}° z${zoom} ${largeur} px`;
                const lats = [...new Set(pts.map(p => p.lat))], lons = [...new Set(pts.map(p => p.lon))];
                assert.ok(pts.length >= 25 && pts.length <= 240, `${nom} : ${pts.length} points`);
                const pasLat = lats[1] - lats[0], pasLon = lons[1] - lons[0], px = 256 * 2 ** zoom / 360;
                assert.ok(pasLon * px >= 45 && pasLat * px / Math.cos(lat * Math.PI / 180) >= 45, `${nom} : écart`);
                const tout = [lats[0] - b.sud, b.nord - lats.at(-1)].every(e => e < pasLat + 1e-5) && [lons[0] - b.ouest, b.est - lons.at(-1)].every(e => e < pasLon + 1e-5);
                assert.ok(tout, `${nom} : bords`);
            }
        }
    }
    assert.ok(grilleVent(...vue(46.8, 2.4, 6, 772, 418)).length > 96, 'plus dense qu’avant');
});

test('grille : déplacer ou dézoomer la carte réutilise les points déjà chargés', () => {
    const avant = cles(grilleVent(...vue(46.8, 2.4, 7, 772, 418)));
    const communs = (pts) => [...cles(pts)].filter(c => avant.has(c)).length / pts.length;
    assert.ok(communs(grilleVent(...vue(46.8, 3.0, 7, 772, 418))) > 0.8);
    const [b] = vue(46.8, 2.4, 7, 772, 418);
    assert.equal(communs(grilleVent(b, 6)), 1);
});

test('grille : carte du monde sans boucle sans fin, vue vide sans point', () => {
    for (const z of [0, 1, 2, 3]) {
        const n = grilleVent({ sud: -85, nord: 85, ouest: -900, est: 900 }, z).length;
        assert.ok(n > 0 && n <= 240);
    }
    assert.deepEqual(grilleVent({ sud: 1, nord: 1, ouest: 0, est: 1 }, 5), []);
    assert.deepEqual(grilleVent({ sud: 1, nord: 2, ouest: 0, est: 1 }, undefined), []);
});

test('budget : la carte laisse 240 appels par minute aux autres données de vent', () => {
    const t = 1e6, journal = [{ ms: t - 50e3, cout: 130 }, { ms: t - 20e3, cout: 130 }];
    assert.equal(delaiBudget([], 500, t), 0);
    assert.equal(delaiBudget(journal, 100, t), 0);
    assert.equal(delaiBudget(journal, 101, t), 10e3);
    assert.equal(delaiBudget(journal, 240, t), 40e3);
    assert.equal(delaiBudget(journal, 101, t + 10e3), 0);
    assert.equal(delaiBudget(journal, 101, t + 15e3), 0, 'demandes de plus d’une minute oubliées');
    assert.equal(delaiBudget(journal, 400, t), 40e3, 'demande plus grosse que le plafond : attend que tout soit libéré');
});
