import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { activitesTreuil, extraireTreuillages } from '../scripts/fetch-parachutage.mjs';
import { pointDeZone, anneauDuPoint, ZONE_POINT_RAYON_KM } from '../scripts/lib/zones-point.mjs';
import { cableEnClair, cableTraces, cableTaille, treuilHorsPlaneur } from '../js/planeur.js';
import { ACTIVITES_SYMBOLES, ACTIVITES_ORDRE, symboleActivite, activiteCable, placerActivites } from '../js/activites-symboles.js';
import { collectActivites } from '../js/flight-map-collect.js';
import { _expandFileItem, _geometryToLatLngs } from '../js/airspaces.js';
import { computeMapBounds, drawFlightMapPage } from '../js/flight-map-pdf.js';
import { svgElements, lisereTraces } from '../js/pdf-svg.js';
import { computeRouteAirspaces } from '../js/airspace-profile.js';
import { zoneFaibleSuperficie, placerEtiquetteEspace, placerEtiquettesRdp, choisirPlaceEchelle } from '../js/rdp-etiquettes.js';

const lire = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const site = (nom, ...rem) => ({ nom, volumes: [{ rem }] });
const espace = (type, ref, nom, rem, lat) => `
<Espace pk="${ref}" lk="[LF][${type} ${ref}]"><TypeEspace>${type}</TypeEspace><Nom>${ref}</Nom></Espace>
<Partie pk="p${ref}" lk="[LF][${type} ${ref}][.]"><Espace pk="${ref}" lk="[LF][${type} ${ref}]"/><NomUsuel>${nom}</NomUsuel><Geometrie>${lat},1.0</Geometrie></Partie>
<Volume pk="v${ref}" lk="[LF][${type} ${ref}][.][1]"><Partie pk="p${ref}" lk="[LF][${type} ${ref}][.]"/><Plancher>0</Plancher><PlancherRefUnite>SFC</PlancherRefUnite><Plafond>3650</Plafond><PlafondRefUnite>ft AMSL</PlafondRefUnite><Remarque>${rem}</Remarque></Volume>`;

test('Complément VFR 2/2026 [R191] : aucun treuillage écarté, planeurs et autres distingués', () => {
    const xml = espace('TrVL', '1019', 'THENAY (41)', 'Treuillage vol libre.', 47.4)
        + espace('TrPla', '901', 'PLANEURS', 'Treuillage planeurs.', 48.4)
        + espace('TrPVL', '9719', 'SAINTE MARGUERITE (971)', '', 16.4);
    const s = extraireTreuillages(xml);
    assert.deepEqual(s.map((i) => i.ref), ['901', '1019', '9719']);
    assert.deepEqual(s.map((i) => i.act), [undefined, ['vol libre'], ['vol libre']]);
    assert.equal(s[1].volumes[0].up, '3650 ft AMSL');
});

test('Complément VFR 2/2026 [R191] : les sites hors planeurs portent le symbole CABLE, sur la carte et le PDF', async () => {
    const thenay = lire('planeur.json').items.find((i) => i.ref === '1019');
    assert.equal(treuilHorsPlaneur(thenay), true);
    assert.equal(symboleActivite('planeur', thenay), 'cable');
    assert.equal(activiteCable('cable', thenay), false);
    const b = 0.05;
    const pdf = await collectActivites({ minLat: thenay.lat - b, maxLat: thenay.lat + b, minLon: thenay.lon - b, maxLon: thenay.lon + b }, new Set(['planeur']));
    const lu = pdf.find((a) => a.site.ref === '1019');
    assert.equal(symboleActivite(lu.kind, lu.site), 'cable');
    assert.ok(ACTIVITES_ORDRE.includes('cable') && ACTIVITES_SYMBOLES.cable);
    assert.equal(placerActivites([{ kind: 'cable', site: thenay, x: 0, y: 0, ...cableTaille(10) }]).length, 1);
    assert.match(cableTraces('#123456'), /<circle[^>]+#123456/);
});

test('sur le PDF, un treuillage de planeurs garde sa mention CABLE', async () => {
    const p = lire('planeur.json').items.find((i) => !i.act && activiteCable('planeur', i));
    const b = 0.02;
    const pdf = await collectActivites({ minLat: p.lat - b, maxLat: p.lat + b, minLon: p.lon - b, maxLon: p.lon + b }, new Set(['planeur']));
    assert.equal(activiteCable('planeur', pdf.find((a) => a.site.ref === p.ref).site), true);
});

test('Complément VFR 2/2026 [R191] : fond blanc sous le mot CABLE, le nom des communes ne passe plus à travers', () => {
    const [fond, contour, lettres] = svgElements(cableTraces('#123456'));
    assert.deepEqual(fond.fill, [255, 255, 255]);
    assert.ok(!contour.fill && contour.stroke && !lettres.fill && lettres.stroke);
});

test('Complément VFR 2/2026 [R191] : sur le PDF, le symbole et son numéro passent par-dessus le trait de route', async () => {
    globalThis.self ??= globalThis;
    const module = await import('../vendor/jspdf.umd.min.js');
    const jsPDF = module.default?.jsPDF || globalThis.jspdf?.jsPDF;
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const route = [{ code: 'ZZRA', lat: 47, lon: 1, role: 'dep' }, { code: 'ZZRB', lat: 47.4, lon: 1.6, role: 'dest' }];
    const journal = [];
    const texte = doc.text, cercle = doc.circle;
    doc.text = function (t, ...r) { journal.push(String(t)); return texte.call(this, t, ...r); };
    doc.circle = function (...r) { journal.push('cercle de route'); return cercle.apply(this, r); };
    const activites = [{ kind: 'planeur', site: { ref: '902', lat: 47.2, lon: 1.3, act: ['vol libre'] } }];
    drawFlightMapPage(doc, { isFr: true, routeLabel: 'TEST', bounds: computeMapBounds(route), tiles: null, route, alternates: [], zones: [], activites });
    assert.ok(journal.includes('902') && journal.includes('cercle de route'));
    assert.ok(journal.indexOf('902') > journal.indexOf('cercle de route'));
});

test('liseré blanc : même tracé, sans remplissage, élargi de chaque côté', () => {
    const traces = '<path d="M0 0 L4 0" fill="#123456"/><path d="M1 1 L3 1" stroke="#123456" stroke-width="3" fill="none"/><circle cx="5" cy="5" r="2" fill="#123456"/>';
    const avant = svgElements(traces), apres = svgElements(lisereTraces(traces, 2));
    assert.deepEqual(apres.map((e) => e.subs), avant.map((e) => e.subs));
    assert.deepEqual(apres.map((e) => e.sw), [4, 7, 4]);
    assert.ok(apres.every((e) => !e.fill && e.stroke.join() === '255,255,255'));
});

for (const [forme, nom, n] of [['planeur', 'PLANEURS', 3], ['vélisurface', 'Vélisurface', 2]]) {
    test(`Complément VFR 2/2026 [R191] : sur le PDF, ${forme} cerné de blanc et mention CABLE sur fond blanc`, async () => {
        globalThis.self ??= globalThis;
        const module = await import('../vendor/jspdf.umd.min.js');
        const jsPDF = module.default?.jsPDF || globalThis.jspdf?.jsPDF;
        const doc = new jsPDF({ unit: 'pt', format: 'a4' });
        const route = [{ code: 'ZZRA', lat: 47, lon: 1, role: 'dep' }, { code: 'ZZRB', lat: 47.4, lon: 1.6, role: 'dest' }];
        const journal = [];
        for (const m of ['text', 'rect', 'setDrawColor', 'setFillColor']) {
            const origine = doc[m];
            doc[m] = function (...r) { journal.push([m, ...r]); return origine.apply(this, r); };
        }
        const activites = [{ kind: 'planeur', site: { ref: '902', lat: 47.2, lon: 1.3, ...site(nom, 'Treuillage planeurs.') } }];
        drawFlightMapPage(doc, { isFr: true, routeLabel: 'TEST', bounds: computeMapBounds(route), tiles: null, route, alternates: [], zones: [], activites });
        const iNumero = journal.findIndex(([m, t]) => m === 'text' && t === '902');
        const iCable = journal.findIndex(([m, t]) => m === 'text' && t === 'CABLE');
        assert.ok(iNumero > 0 && iCable > iNumero);
        const symbole = journal.slice(0, iNumero).filter(([m]) => m === 'setDrawColor' || m === 'setFillColor').map(([, ...c]) => c.join());
        const blanc = '255,255,255', rouge = '230,57,57';
        assert.deepEqual(symbole.slice(-2 * n - 1), [...Array(n).fill(blanc), ...Array(n).fill(rouge), blanc]);
        const [, , x, y] = journal[iCable];
        const fond = journal.slice(iNumero, iCable).filter(([m]) => m === 'rect').at(-1);
        assert.ok(fond, 'fond sous CABLE');
        const [, rx, ry, rw, rh, style] = fond;
        assert.equal(style, 'F');
        assert.ok(rx < x && x < rx + rw && ry < y && y < ry + rh);
        assert.equal(journal.slice(iNumero, iCable).filter(([m]) => m === 'setFillColor').at(-1).slice(1).join(), '255,255,255');
    });
}

test('Légende SCAN OACI 2026 [R150] : sur le PDF, altitude et hauteur d’un obstacle par-dessus le trait de route et les symboles d’activités, sur fond blanc', async () => {
    globalThis.self ??= globalThis;
    const module = await import('../vendor/jspdf.umd.min.js');
    const jsPDF = module.default?.jsPDF || globalThis.jspdf?.jsPDF;
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const route = [{ code: 'ZZRA', lat: 47, lon: 1, role: 'dep' }, { code: 'ZZRB', lat: 47.4, lon: 1.6, role: 'dest' }];
    const journal = [];
    for (const m of ['text', 'rect', 'circle', 'setFillColor']) {
        const origine = doc[m];
        doc[m] = function (...r) { journal.push([m, ...r]); return origine.apply(this, r); };
    }
    const obstacles = { obstacles: [{ lat: 47.2, lon: 1.3, elevFt: 853, hFt: 412, cat: 0, type: 'Eolienne(s)' }], feux: [] };
    drawFlightMapPage(doc, { isFr: true, routeLabel: 'TEST', bounds: computeMapBounds(route), tiles: null, route, alternates: [], zones: [], obstacles,
        activites: [{ kind: 'aeromodelisme', site: { ref: '8447', lat: 47.2, lon: 1.3 } }] });
    const finRoute = journal.findIndex(([m], i) => m === 'circle' && journal[i + 1]?.[0] === 'circle');
    const activite = journal.findIndex(([m, t]) => m === 'text' && t === '8447');
    assert.ok(finRoute >= 0 && activite > finRoute);
    for (const chiffre of ['853', '(412)']) {
        const i = journal.findIndex(([m, t]) => m === 'text' && t === chiffre);
        assert.ok(i > activite, `${chiffre} après le trait de route et l’activité`);
        const [, , x, y] = journal[i];
        const k = journal.findLastIndex(([m, rx, ry, rw, rh, style], j) => j < i && m === 'rect' && style === 'F' && rx < x && x < rx + rw && ry < y && y < ry + rh);
        assert.ok(k > finRoute && k < activite, `fond blanc sous ${chiffre}, entre le trait et l’activité`);
        assert.equal(journal.slice(0, k).filter(([m]) => m === 'setFillColor').at(-1).slice(1).join(), '255,255,255');
    }
});

const touche = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const etiquette = (options) => placerEtiquetteEspace({
    cx: 100, cy: 100, contour: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 200 }, { x: 0, y: 200 }], essais: [[0, 0], [0, 21]],
    borner: (x, y) => [x, y], boite: (x, y) => ({ x: x - 20, y: y - 7, w: 40, h: 14 }), libre: () => true, ...options,
});

test('étiquette d’espace : au centre si rien ne gêne, déplacée au plus près sans quitter l’espace si un chiffre d’obstacle est dessous', () => {
    assert.deepEqual([etiquette({}).x, etiquette({}).y], [100, 100]);
    assert.deepEqual([etiquette({ evites: [{ x: 160, y: 160, w: 15, h: 10 }] }).x, etiquette({}).y], [100, 100]);
    const chiffre = { x: 95, y: 97, w: 15, h: 10 };
    const p = etiquette({ evites: [chiffre] });
    assert.ok(!touche(p.rect, chiffre));
    assert.ok(Math.hypot(p.x - 100, p.y - 100) <= 20);
    const etroit = [{ x: 60, y: 95 }, { x: 140, y: 95 }, { x: 140, y: 200 }, { x: 60, y: 200 }];
    const q = etiquette({ evites: [chiffre], contour: etroit });
    assert.ok(!touche(q.rect, chiffre) && q.y > 95 && q.x > 60 && q.x < 140);
});

test('étiquette d’espace : gardée à sa place si tout est couvert de chiffres, jamais supprimée à cause d’eux', () => {
    const p = etiquette({ evites: [{ x: -500, y: -500, w: 2000, h: 2000 }] });
    assert.deepEqual([p.x, p.y], [100, 100]);
    assert.equal(etiquette({ libre: () => false }), null);
    const occupe = { x: 80, y: 60, w: 40, h: 30 }, chiffre = { x: 95, y: 97, w: 15, h: 10 };
    const q = etiquette({ evites: [chiffre], libre: (r) => !touche(r, occupe) });
    assert.ok(!touche(q.rect, occupe) && !touche(q.rect, chiffre));
});

test('référence de zone R, P, D : évite les chiffres d’obstacles, gardée si aucune place ne les évite', () => {
    const zones = [{ nom: 'R 1', pts: [{ x: 50, y: 50 }, { x: 250, y: 50 }, { x: 250, y: 250 }, { x: 50, y: 250 }] }];
    const options = { vue: { x0: 0, y0: 0, x1: 300, y1: 300 }, mesure: () => ({ w: 20, h: 8 }) };
    const [libre] = placerEtiquettesRdp(zones, options);
    const chiffre = { x: libre.x, y: libre.y, w: 15, h: 10 };
    const [evitee] = placerEtiquettesRdp(zones, { ...options, evites: [chiffre] });
    assert.ok(!touche(evitee, chiffre) && evitee.dedans);
    const [gardee] = placerEtiquettesRdp(zones, { ...options, evites: [{ x: -100, y: -100, w: 900, h: 900 }] });
    assert.deepEqual([gardee.x, gardee.y], [libre.x, libre.y]);
});

test('sur le PDF, le nom d’une TMA ne couvre pas l’altitude d’un obstacle', async () => {
    globalThis.self ??= globalThis;
    const module = await import('../vendor/jspdf.umd.min.js');
    const jsPDF = module.default?.jsPDF || globalThis.jspdf?.jsPDF;
    const route = [{ code: 'ZZRA', lat: 47, lon: 1, role: 'dep' }, { code: 'ZZRB', lat: 47.05, lon: 1.6, role: 'dest' }];
    const zones = [{ kind: 'TMA', label: 'TMA TEST', sub: '1500 - 4500', freq: '(120.275)', color: '#174294', rings: [[[47.08, 1.1], [47.08, 1.5], [47.24, 1.5], [47.24, 1.1], [47.08, 1.1]]] }];
    const dessin = (obstacles) => {
        const doc = new jsPDF({ unit: 'pt', format: 'a4' });
        const lus = {}, texte = doc.text;
        doc.text = function (t, x, y, ...r) { lus[t] = { x, y }; return texte.call(this, t, x, y, ...r); };
        drawFlightMapPage(doc, { isFr: true, routeLabel: 'TEST', bounds: computeMapBounds(route), tiles: null, route, alternates: [], zones, obstacles });
        return lus;
    };
    const seul = dessin(null)['TMA TEST'];
    const obstacles = { obstacles: [{ lat: 47.155, lon: 1.3, elevFt: 853, hFt: 412, cat: 0, type: 'Eolienne(s)' }], feux: [] };
    const lus = dessin(obstacles);
    const chiffre = { x: lus['853'].x, y: lus['853'].y - 4, w: 13, h: 10 };
    const bloc = (p) => ({ x: p.x - 18, y: p.y - 6, w: 36, h: 18 });
    assert.ok(touche(bloc(seul), chiffre), 'sans évitement, l’étiquette couvrirait le chiffre');
    assert.ok(!touche(bloc(lus['TMA TEST']), chiffre));
});

test('échelle : première place libre, sinon celle qui couvre le moins de chiffres d’obstacles', () => {
    const places = [0, 100, 200].map((x) => ({ x, y: 0, w: 50, h: 12 }));
    const dans = (i) => ({ x: i * 100 + 10, y: 2, w: 10, h: 8 });
    assert.equal(choisirPlaceEchelle(places), places[0]);
    assert.equal(choisirPlaceEchelle(places, { chiffres: [dans(0)] }), places[1]);
    assert.equal(choisirPlaceEchelle(places, { chiffres: [dans(0)], autres: [dans(1)] }), places[2]);
    assert.equal(choisirPlaceEchelle(places, { chiffres: [dans(0), dans(0), dans(1)], autres: [dans(2), dans(2), dans(2)] }), places[2]);
    assert.equal(choisirPlaceEchelle(places, { chiffres: [dans(0), dans(0), dans(1), dans(2)], autres: [dans(1)] }), places[2]);
});

test('sur le PDF, l’échelle change de coin quand un obstacle occupe le sien', async () => {
    globalThis.self ??= globalThis;
    const module = await import('../vendor/jspdf.umd.min.js');
    const jsPDF = module.default?.jsPDF || globalThis.jspdf?.jsPDF;
    const route = [{ code: 'ZZRA', lat: 47, lon: 1, role: 'dep' }, { code: 'ZZRB', lat: 47.4, lon: 1.6, role: 'dest' }];
    const bounds = computeMapBounds(route);
    const dessin = (obstacles) => {
        const doc = new jsPDF({ unit: 'pt', format: 'a4' });
        const lus = {}, texte = doc.text;
        doc.text = function (t, x, y, ...r) { lus[/^\d+ NM$/.test(t) ? 'echelle' : t] = { x, y }; return texte.call(this, t, x, y, ...r); };
        drawFlightMapPage(doc, { isFr: true, routeLabel: 'TEST', bounds, tiles: null, route, alternates: [], zones: [], obstacles });
        return lus;
    };
    const seule = dessin(null).echelle;
    const lon = bounds.minLon + (bounds.maxLon - bounds.minLon) * -0.2, lat = bounds.minLat + (bounds.maxLat - bounds.minLat) * 0.02;
    const lus = dessin({ obstacles: [{ lat, lon, elevFt: 855, hFt: 581, cat: 0, type: 'Eolienne(s)' }], feux: [] });
    assert.ok(Math.abs(lus['855'].x - seule.x) < 80 && Math.abs(lus['855'].y - seule.y) < 15, 'obstacle sous la place habituelle');
    assert.ok(Math.hypot(lus.echelle.x - seule.x, lus.echelle.y - seule.y) > 100);
});

test('activité d’un treuillage lue dans les remarques SIA', () => {
    assert.deepEqual(activitesTreuil(site('X', 'Treuillage de parachutes ascencionnels selon protocole.')), ['parachutisme ascensionnel']);
    assert.deepEqual(activitesTreuil(site('X', 'Treuillage Vol Libre.', 'Parachutisme ascensionnel.')), ['vol libre', 'parachutisme ascensionnel']);
    assert.deepEqual(activitesTreuil(site('X', 'Treuillage parapente et deltaplane.')), ['vol libre']);
    assert.deepEqual(activitesTreuil(site('X')), ['vol libre']);
});

test('câble en clair, en français et en anglais', () => {
    const s = { act: ['vol libre', 'parachutisme ascensionnel'] };
    assert.deepEqual(cableEnClair(s), ['Câble de treuillage pour le vol libre et le parachutisme ascensionnel.']);
    assert.deepEqual(cableEnClair(s, false), ['Winch cable for hang gliding and paragliding and parascending.']);
    assert.deepEqual(cableEnClair({ cable: {} }), ['Câble de treuillage réservé aux planeurs.']);
});

test('Complément VFR 2/2026 [R192] : zone publiée comme un point gardée, cercle de rayon nul seulement', () => {
    const contour = '1000010,Cloture=3291,43.931111 5.715,grc(43.931111 5.715:0m:=)\toui';
    assert.deepEqual(pointDeZone('D', contour, [[5.715, 43.9311]]), [5.715, 43.9311]);
    assert.equal(pointDeZone('Vol', contour, [[5.715, 43.9311]]), null);
    assert.equal(pointDeZone('D', '', [[5.715, 43.9311]]), null);
    assert.equal(ZONE_POINT_RAYON_KM, 0.4);
    const ring = anneauDuPoint([5.715, 43.9311]);
    assert.deepEqual(ring[0], ring.at(-1));
    for (const [lon, lat] of ring) {
        const km = Math.hypot((lat - 43.9311) * 111.32, (lon - 5.715) * 111.32 * Math.cos(43.9311 * Math.PI / 180));
        assert.ok(Math.abs(km - 0.4) < 0.02);
    }
});

test('Complément VFR 2/2026 [R192] : D 595 en croix sur la carte, au profil si la route passe dessus', () => {
    const d = { ..._expandFileItem(lire('sia-airspaces.json').items.find((i) => i.n === 'D 595')), _sia: true };
    assert.equal(d.hor, 'H24');
    assert.deepEqual(d.upperLimit, { value: 195, unit: 6 });
    assert.equal(zoneFaibleSuperficie(_geometryToLatLngs(d.geometry)[0]), true);
    const route = (lat) => [{ lat, lon: 5.3, frac: 0, elevFt: 500 }, { lat, lon: 6.1, frac: 1, elevFt: 500 }];
    const noms = (lat) => JSON.stringify(computeRouteAirspaces(route(lat), [d], 4500));
    assert.match(noms(43.9311), /D 595/);
    assert.doesNotMatch(noms(44.1), /D 595/);
});
