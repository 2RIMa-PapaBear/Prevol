import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { preparerZone, AIRSPACE_GROUPS, RTBA_STYLE, MARGE_FL_JAUGE_FT } = await import('../js/airspaces.js');

const TOUS = new Set(Object.keys(AIRSPACE_GROUPS));
const carre = (lat = 47, lon = 1, d = 0.1) => ({ type: 'Polygon', coordinates: [[[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]] });
const ft = (v, ref = 'MSL') => ({ value: v, unit: 1, ref });
const fl = (v) => ({ value: v, unit: 6, ref: 'STD' });
const zone = (over = {}) => ({ _sia: true, type: 4, cl: 'D', name: 'CTR TEST', lowerLimit: ft(0), upperLimit: ft(2500), geometry: carre(), ...over });
const prep = (as, ctx = {}) => preparerZone(as, { activeGroups: TOUS, nowMs: MAINTENANT, ...ctx });

const MAINTENANT = Date.parse('2026-09-13T10:00:00Z');
const notam = (over = {}) => ({ series: 'P', number: 123, year: 2026, startValidity: '2026-09-01T00:00:00Z', endValidity: '2026-09-30T23:59:00Z', itemD: '', itemE: '', ...over });

let warnAvant;
before(() => { warnAvant = console.warn; console.warn = () => {}; });
after(() => { console.warn = warnAvant; });

describe('Dessin des espaces aériens : zones retenues (preparerZone)', () => {
    test('CTR ordinaire : retenue, anneaux en [lat, lon], limites et classe', () => {
        const z = prep(zone());
        assert.equal(z.kind.kind, 'CTR');
        assert.equal(z.cls, 'D');
        assert.equal(z.name, 'CTR TEST');
        assert.equal(z.lower, 'SFC');
        assert.equal(z.upper, '2500 ft AMSL');
        assert.deepEqual(z.rings[0][0], [46.9, 0.9]);
        assert.ok(!z.lit && !z.pRoute && !z.rtba);
    });

    test('Base au-dessus de 19 500 ft : écartée, sauf zone R, P ou D', () => {
        assert.equal(prep(zone({ type: 33, cl: 'G', name: 'SIV HAUT', lowerLimit: fl(200), upperLimit: fl(245) })), null);
        assert.ok(prep(zone({ type: 33, cl: 'G', name: 'SIV HAUT', lowerLimit: fl(195), upperLimit: fl(245) })));
        assert.ok(prep(zone({ type: 15, name: 'R 71', lowerLimit: fl(200), upperLimit: fl(245) })));
    });

    test('FIR, UIR et LTA hors SIA : jamais dessinées', () => {
        assert.equal(prep(zone({ type: 33, name: 'FIR PARIS' })), null);
        assert.equal(prep(zone({ type: 33, name: 'UIR FRANCE' })), null);
        assert.equal(prep(zone({ _sia: false, type: 'TMA', name: 'LTA FRANCE 1' })), null);
        assert.ok(prep(zone({ type: 37, cl: 'E', name: 'LTA FRANCE 1', lowerLimit: ft(3000) })), 'LTA du SIA (type 37) retenue');
    });

    test('Types openAIP 10, 11 et 27 : écartés hors SIA', () => {
        for (const type of [10, 11, 27]) assert.equal(prep(zone({ _sia: false, type, name: 'ZONE' })), null, `type ${type}`);
    });

    test('R146 : TMA de plancher FL 115 ou 11 500 ft ASFC non représentée, zone R jamais filtrée', () => {
        assert.equal(prep(zone({ type: 5, name: 'TMA X', lowerLimit: fl(115), upperLimit: fl(195) })), null);
        assert.equal(prep(zone({ type: 5, name: 'TMA X', lowerLimit: ft(11500, 'ASFC'), upperLimit: fl(195) })), null);
        assert.ok(prep(zone({ type: 5, name: 'TMA X', lowerLimit: fl(105), upperLimit: fl(195) })));
        assert.ok(prep(zone({ type: 15, name: 'R 71', lowerLimit: fl(115), upperLimit: fl(195) })));
    });

    test('CTA : jamais dessinée', () => {
        assert.equal(prep(zone({ type: 34, name: 'CTA X', lowerLimit: ft(3000) })), null);
    });

    test('Jauge d\'altitude : zone masquée si son plancher dépasse le plafond choisi', () => {
        const tma = zone({ type: 5, name: 'TMA X', lowerLimit: ft(4500), upperLimit: fl(95) });
        assert.equal(prep(tma, { plafondFt: 3500, filtrageUtile: true }), null);
        assert.ok(prep(tma, { plafondFt: 5000, filtrageUtile: true }));
        assert.ok(prep(tma, { plafondFt: 3500, filtrageUtile: false }), 'jauge masquée : aucun filtre');
        assert.ok(prep(zone({ type: 33, name: 'SIV X', lowerLimit: ft(4500) }), { plafondFt: 3500, filtrageUtile: true }), 'SIV jamais filtré par la jauge');
    });

    test('Jauge d\'altitude : plancher en FL abaissé de 1 000 ft (QNH bas)', () => {
        assert.equal(MARGE_FL_JAUGE_FT, 1000);
        const tma = zone({ type: 5, name: 'TMA X', lowerLimit: fl(65), upperLimit: fl(95) });
        assert.ok(prep(tma, { plafondFt: 5500, filtrageUtile: true }), 'FL065 compté 5 500 ft');
        assert.equal(prep(tma, { plafondFt: 5400, filtrageUtile: true }), null);
    });

    test('Groupe décoché ou couche masquée : zone non dessinée', () => {
        assert.equal(prep(zone(), { activeGroups: new Set(['tma']) }), null);
        assert.equal(prep(zone(), { visible: false }), null);
        assert.ok(prep(zone(), { activeGroups: new Set(['ctr']) }));
    });

    test('AIP ENR 5.1 : zone P H24 traversée par la route allumée d\'office, même groupe décoché', () => {
        const p = zone({ type: 3, cl: '', name: 'P 23', hor: 'H24', lowerLimit: ft(0), upperLimit: ft(3000) });
        const traverse = [[46.8, 1.0], [47.2, 1.0]];
        const z = prep(p, { routePts: traverse, activeGroups: new Set() });
        assert.ok(z.pRoute && z.lit);
        assert.match(z.card, /ACTIVE/);
        assert.match(z.card, /Active H24, traversée par votre route/);
        assert.equal(prep(p, { routePts: [[46.0, 0.0], [46.0, 0.5]], activeGroups: new Set() }), null, 'route à l\'écart');
        assert.equal(prep({ ...p, hor: 'MON-FRI 0700-1700' }, { routePts: traverse, activeGroups: new Set() }), null, 'zone P non permanente');
        assert.equal(prep({ ...p, type: 15, name: 'R 23' }, { routePts: traverse, activeGroups: new Set() }), null, 'zone R : pas d\'allumage par la route');
    });

    test('Zone allumée par un NOTAM en vigueur : dessinée même couche masquée', () => {
        const r = zone({ type: 15, cl: '', name: 'R 71', hor: 'NOTAM', lowerLimit: ft(0), upperLimit: ft(3000) });
        const n = [notam({ itemD: '0600-1900', itemE: 'R 71' })];
        const z = prep(r, { notams: n, visible: false, activeGroups: new Set() });
        assert.ok(z.lit && !z.pRoute);
        assert.equal(prep(r, { notams: n, nowMs: Date.parse('2026-09-13T20:00:00Z'), visible: false, activeGroups: new Set() }), null, 'hors créneau');
        assert.equal(prep(r, { notams: [notam({ itemD: '1400-1700', itemE: 'R 71' })], visible: false, activeGroups: new Set() }), null, 'activation prévue plus tard dans la journée : pas encore allumée');
        assert.equal(prep(r, { notams: [notam({ itemD: '0600-1900', itemE: 'R 99' })], visible: false, activeGroups: new Set() }), null, 'NOTAM d\'une autre zone');
    });

    test('Zone activable par NOTAM sans activation du jour : contour en tirets', () => {
        const r = zone({ type: 15, cl: '', name: 'R 71', hor: 'NOTAM', lowerLimit: ft(0), upperLimit: ft(3000) });
        const plusTard = prep(r, { notams: [notam({ itemD: '06 12 20 0700-1600', itemE: 'R 71' })] });
        assert.equal(plusTard.activeToday, false);
        assert.equal(plusTard.st.dashArray, '8 5');
        const active = prep(r, { notams: [notam({ itemD: '0600-1900', itemE: 'R 71' })] });
        assert.equal(active.activeToday, true);
        assert.notEqual(active.st.dashArray, '8 5');
        const sansNotam = prep(r);
        assert.equal(sansNotam.activeToday, true, 'sans dossier NOTAM : contour plein');
    });

    test('RTBA allumée : bord épais sans hachures ; RTBA de nuit seule en tirets', () => {
        const base = zone({ type: 15, cl: '', name: 'R 45 A', rtba: true, hor: 'NOTAM', lowerLimit: ft(500, 'ASFC'), upperLimit: ft(1800, 'ASFC') });
        const n = [notam({ itemE: 'R 45 A' })];
        const jour = prep({ ...base, horTxt: 'MON-FRI 0700-1700' }, { notams: n });
        assert.ok(jour.rtba && !jour.nuitSeule);
        assert.equal(jour.st.lineW, RTBA_STYLE.bordPx);
        assert.equal(jour.st.hachures, false);
        assert.equal(jour.st.rtba, true);
        const nuit = prep({ ...base, horTxt: 'SS-SR' }, { notams: n });
        assert.ok(nuit.nuitSeule);
        assert.equal(nuit.st.dashArray, RTBA_STYLE.tirets);
        const eteinte = prep({ ...base, horTxt: 'SS-SR' });
        assert.ok(!eteinte.rtba, 'RTBA non allumée : style de zone R ordinaire');
        assert.notEqual(eteinte.st.lineW, RTBA_STYLE.bordPx);
    });

    test('Style OACI 2026 : CTR de classe D en tirets, TMA de classe E en bande claire', () => {
        const ctr = prep(zone());
        assert.equal(ctr.st.dashArray, '10 3');
        const tmaE = prep(zone({ type: 5, cl: 'E', name: 'TMA E', lowerLimit: ft(1500), upperLimit: fl(65) }));
        assert.equal(tmaE.st.color, '#204897');
        assert.equal(tmaE.st.dashArray, undefined);
    });

    test('Infobulle : nom, type, classe, limites et fréquences, texte échappé', () => {
        const z = prep(zone({ name: 'CTR <b>X</b>', activity: 'Voltige & vol', frequencies: [{ value: '120.700', name: '<i>TWR</i>' }], upperLimit: fl(65) }));
        assert.match(z.tooltip, /<strong>CTR &lt;b&gt;X&lt;\/b&gt;<\/strong>/);
        assert.match(z.tooltip, / · classe D/);
        assert.match(z.tooltip, /Voltige &amp; vol/);
        assert.match(z.tooltip, /Alt\.: SFC → FL065/);
        assert.match(z.tooltip, /120\.700 &lt;i&gt;TWR&lt;\/i&gt;/);
        assert.ok(!z.tooltip.includes('<i>TWR'));
        assert.ok(!z.card.includes('<b>X</b>'));
    });

    test('Limites : sol, FL, hauteur sol et sans plafond', () => {
        const z = prep(zone({ type: 15, cl: '', name: 'R 5', lowerLimit: ft(500, 'ASFC'), upperLimit: undefined }));
        assert.equal(z.lower, '500 ft sol');
        assert.equal(z.upper, '∞');
        assert.match(z.card, /Plancher <b>500 ft sol<\/b> · plafond <b>∞<\/b>/);
    });

    test('Fiche en anglais', () => {
        const z = prep(zone({ type: 3, cl: '', name: 'P 23', hor: 'H24' }), { isFr: false, routePts: [[46.8, 1.0], [47.2, 1.0]] });
        assert.match(z.card, /Active H24, crossed by your route/);
        assert.match(z.card, /Floor <b>SFC<\/b> · ceiling/);
    });
});
