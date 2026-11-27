import test from 'node:test';
import assert from 'node:assert/strict';
import { _expandFileItem, _decodeType, _rdpKey, _dropOpenAipDuplicates, _isZrt, _siaOnlyFrance } from '../js/airspaces.js';

test('_expandFileItem : polygone compact → forme openAIP complète', () => {
    const c = {
        i: 'abc', n: 'SIV RENNES SUD A', ty: 33, ic: null,
        lo: [0, 1], up: [115, 6], f: [{ value: '134.000', name: 'RENNES INFORMATION' }],
        g: { t: 1, c: [[[-1.5, 48.1], [-1.4, 48.1], [-1.4, 48.2], [-1.5, 48.2], [-1.5, 48.1]]] },
    };
    const it = _expandFileItem(c);
    assert.equal(it._id, 'abc');
    assert.equal(it.name, 'SIV RENNES SUD A');
    assert.equal(it.type, 33);
    assert.deepEqual(it.lowerLimit, { value: 0, unit: 1 });
    assert.deepEqual(it.upperLimit, { value: 115, unit: 6 });
    assert.equal(it.geometry.type, 'Polygon');
    assert.equal(it.geometry.coordinates[0].length, 5);
    assert.equal(it.frequencies[0].value, '134.000');
});

test('_expandFileItem : Point+rayon et champs absents', () => {
    const pt = _expandFileItem({ i: 'x', n: 'Z', ty: 7, lo: null, up: [25, 6], f: null, r: [5], g: { t: 0, c: [2.5, 49.0] } });
    assert.equal(pt.geometry.type, 'Point');
    assert.deepEqual(pt.geometry.coordinates, [2.5, 49.0]);
    assert.equal(pt.radius.value, 5);
    assert.equal(pt.lowerLimit, null);
    assert.deepEqual(pt.frequencies, []);

    const vide = _expandFileItem({ i: 'y', n: 'W', ty: 0, lo: null, up: null, f: null, g: null });
    assert.equal(vide.geometry, null);
});
test('_decodeType : numérotation openAIP (cellules, sans _sia)', () => {
    assert.equal(_decodeType({ type: 6,  name: 'RMZ CHERBOURG' }),  'RMZ');
    assert.equal(_decodeType({ type: 5,  name: 'TMZ SEINE 9' }),    'TMZ');
    assert.equal(_decodeType({ type: 13, name: 'ZARAGOZA ATZ' }),   'ATZ');
    assert.equal(_decodeType({ type: 14, name: 'WITTERING' }),      'ATZ');
    assert.equal(_decodeType({ type: 25, name: 'TWELVE MILE EAST MOA' }), 'RESTRICTED');
    assert.equal(_decodeType({ type: 26, name: 'PONCE CLASS E5' }), 'CTA');
    assert.equal(_decodeType({ type: 28, name: 'BROWN DZ' }),       'DROP');
    assert.equal(_decodeType({ type: 4,  name: 'ZARAGOZA CTR' }),   'CTR');
    assert.equal(_decodeType({ type: 7,  name: 'TMA ZARAGOZA-1' }), 'TMA');
    assert.equal(_decodeType({ type: 33, name: 'SIV AJACCIO' }),    'SIV');
});

test('_decodeType : numérotation SIA (items marqués _sia)', () => {
    assert.equal(_decodeType({ _sia: true, type: 5,  name: 'TMA RENNES' }),     'TMA');
    assert.equal(_decodeType({ _sia: true, type: 33, name: 'SIV RENNES SUD A' }), 'SIV');
    assert.equal(_decodeType({ _sia: true, type: 11, name: 'TMZ SEINE' }),      'TMZ');
    assert.equal(_decodeType({ _sia: true, type: 12, name: 'RMZ ANNECY' }),     'RMZ');
    assert.equal(_decodeType({ _sia: true, type: 6,  name: 'ATZ' }),            'ATZ');
    assert.equal(_decodeType({ _sia: true, type: 14, name: 'TrPla' }),          'GLIDER');
    assert.equal(_decodeType({ _sia: true, type: 1,  name: 'Pje' }),            'DROP');
});

test('_decodeType : repli sur le nom quand le type manque', () => {
    assert.equal(_decodeType({ name: 'RMZ ANGOULEME' }),  'RMZ');
    assert.equal(_decodeType({ name: 'ATZ DEAUVILLE' }),  'ATZ');
    assert.equal(_decodeType({ name: 'TMZ PARIS' }),      'TMZ');
});
test('_isZrt : les ZRT sont filtrées, les zones permanentes restent', () => {
    assert.equal(_isZrt('ZRT VILLACOUBLAY'), true);
    assert.equal(_isZrt('zrt 1 le croisic'), true);
    assert.equal(_isZrt('  ZRT PLOEMEUR BASE'), true);
    assert.equal(_isZrt('LF-R278 VANNES'), false);
    assert.equal(_isZrt('R 278'), false);
    assert.equal(_isZrt('TMZ SEINE 9'), false);
    assert.equal(_isZrt(''), false);
    assert.equal(_isZrt(undefined), false);
});
test('_rdpKey : désignateurs R/D/P des deux conventions de nommage', () => {
    assert.equal(_rdpKey('LF-R278 VANNES'), 'R278');
    assert.equal(_rdpKey('LF-R279 VANNES PARA'), 'R279');
    assert.equal(_rdpKey('LF-R13A1 GAVRES QUIBERON'), 'R13A1');
    assert.equal(_rdpKey('R 278'), 'R278');
    assert.equal(_rdpKey('D 59B'), 'D59B');
    assert.equal(_rdpKey('P 23'), 'P23');
    assert.equal(_rdpKey('R 149 E'), 'R149E');
    assert.equal(_rdpKey('LF-R149E'), 'R149E');
    assert.equal(_rdpKey('R 149 E (2)'), 'R149E(2)');
    assert.equal(_rdpKey('LF-R042 BREST'), 'R42');
    assert.equal(_rdpKey('R 42'), 'R42');
    assert.equal(_rdpKey('RMZ CHERBOURG'), null);
    assert.equal(_rdpKey('TMA RENNES 2'), null);
    assert.equal(_rdpKey('SIV RENNES SUD A'), null);
    assert.equal(_rdpKey('CTR VANNES'), null);
});
test('_rdpKey : suffixe ESPACÉ côté LF- (« LF-D18 A3 MODIFIED » ≡ « D 18 A3 »)', () => {
    assert.equal(_rdpKey('LF-D18 A3 MODIFIED'), _rdpKey('D 18 A3'), 'clés identiques');
    assert.equal(_rdpKey('LF-D18 A3 MODIFIED'), 'D18A3');
    assert.equal(_rdpKey('LF-R278A'), 'R278A');
    assert.equal(_rdpKey('LF-R042'), 'R42');
    assert.equal(_rdpKey('R 149 E'), 'R149E');
});

test('_dropOpenAipDuplicates : la copie SIA prime, y compris par désignateur', () => {
    const sia = [{ name: 'R 278' }, { name: 'R 279' }, { name: 'CTR VANNES' }, { name: 'R 149 E' }];
    const oaip = [
        sia[0],
        { name: 'LF-R278 VANNES', frequencies: [{ value: '122.600' }] },
        { name: 'LF-R279 VANNES PARA' },
        { name: 'CTR VANNES' },
        { name: 'RMZ VANNES' },
        { name: 'LF-D42B LOINTAIN' },
        { name: 'LF-R149E' },
    ];
    const out = _dropOpenAipDuplicates(oaip, sia);
    assert.equal(out.length, 3);
    assert.deepEqual(out.map(z => z.name), ['R 278', 'RMZ VANNES', 'LF-D42B LOINTAIN']);
    const out2 = _dropOpenAipDuplicates(
        [{ name: 'CTR DINARD 01' }, { name: 'CTR PLOERMEL 4' }, { name: 'RMZ VANNES' }],
        [{ name: 'CTR DINARD 1' }, { name: 'CTR PLOERMEL 04' }]);
    assert.deepEqual(out2.map(z => z.name), ['RMZ VANNES']);
});

test('_dropOpenAipDuplicates : « partie X » normalisé (SIV RENNES SUD partie A ≡ SIV RENNES SUD A)', () => {
    const sia = [
        { name: 'SIV RENNES SUD partie A' },
        { name: 'SIV RENNES SUD partie B' },
        { name: 'CTR SARREBRUCK-PARTIE FRANCE' },
    ];
    const oaip = [
        { name: 'SIV RENNES SUD A' },
        { name: 'SIV RENNES SUD B' },
        { name: 'CTR SARREBRUCK PARTIE FRANCE' },
        { name: 'SIV RENNES NORD' },
    ];
    const out = _dropOpenAipDuplicates(oaip, sia);
    assert.deepEqual(out.map(z => z.name), ['CTR SARREBRUCK PARTIE FRANCE', 'SIV RENNES NORD']);
});
test('_dropOpenAipDuplicates : même EMPREINTE sous nom incomparable → doublon écarté (20/09)', () => {
    const RING = [[-1.10, 46.10], [-0.90, 46.10], [-0.90, 46.25], [-1.10, 46.25], [-1.10, 46.10]];
    const zone = (name, lo, up, ring = RING) => ({
        name,
        lowerLimit: { value: lo, unit: 'FT' },
        upperLimit: { value: up, unit: 'FT' },
        geometry: { type: 'Polygon', coordinates: [ring] },
    });
    const sia = [zone('D 18 A3', 0, 3000)];
    const oaip = [
        zone('ZONE MILITAIRE ROCHEFORT', 0, 3000),
        zone('TMA AU-DESSUS', 3000, 11500),
        zone('AUTRE ZONE MILITAIRE', 0, 3000, [[2.0, 47.0], [2.2, 47.0], [2.2, 47.15], [2.0, 47.15], [2.0, 47.0]]),
        { name: 'MYSTERE', geometry: { type: 'Polygon', coordinates: [RING] } },
    ];
    const out = _dropOpenAipDuplicates(oaip, sia);
    assert.deepEqual(out.map(z => z.name).sort(),
        ['AUTRE ZONE MILITAIRE', 'TMA AU-DESSUS'],
        'la copie SIA prime, verticales ou pas (géométrie stricte)');
});
test('_dropOpenAipDuplicates : séparateurs de secteur « 2-1 » ≡ « 2.1 » (SIA prime, retour pilote 20/09)', () => {
    const sia = [
        { name: 'TMA AQUITAINE 2-1' },
        { name: 'TMA AQUITAINE 2-2' },
        { name: 'TMA LA ROCHELLE 2.1' },
    ];
    const oaip = [
        { name: 'TMA AQUITAINE 2.1', frequencies: [{ value: '127.815' }] },
        { name: 'TMA AQUITAINE 2-2' },
        { name: 'TMA LA ROCHELLE 2-1' },
        { name: 'TMA AQUITAINE 9' },
    ];
    const out = _dropOpenAipDuplicates(oaip, sia);
    assert.deepEqual(out.map(z => z.name), ['TMA AQUITAINE 9']);
});

test('_expandFileItem : activité officielle des zones R/D/P transportée', () => {
    const it = _expandFileItem({ i: 'r279', n: 'R 279', ty: 15, ic: null, lo: [0, 1], up: [145, 6], f: null, act: 'Parachutage', g: { t: 1, c: [[[-3, 47], [-2.9, 47], [-2.9, 47.1], [-3, 47]]] } });
    assert.equal(it.activity, 'Parachutage');
    const sans = _expandFileItem({ i: 'x', n: 'TMA RENNES 2', ty: 5, ic: null, lo: null, up: null, f: null, g: null });
    assert.equal(sans.activity, null, 'champ absent → null');
});
test('_siaOnlyFrance : openAIP réglementé en France écarté, même sans jumeau SIA', () => {
    const zone = (lat, lon, type) => ({
        type,
        name: 'ZONE QUELCONQUE',
        geometry: { type: 'Polygon', coordinates: [[[lon, lat], [lon + 0.1, lat], [lon + 0.1, lat + 0.1], [lon, lat]]] },
    });
    const frDanger = zone(47.0, 2.0, 2);
    const etranger = zone(30.0, 5.0, 2);
    const atz = zone(47.0, 2.0, 13);
    const sia = { ...zone(47.0, 2.0, 2), _sia: true };
    const out = _siaOnlyFrance([frDanger, etranger, atz, sia]);
    assert.deepEqual(out, [etranger, atz, sia]);
});

test('_siaOnlyFrance : couverture SIA = [41,-63,52,12] — bord DOM compris', () => {
    const zone = (lat, lon) => ({
        type: 3, name: 'P X',
        geometry: { type: 'Polygon', coordinates: [[[lon, lat], [lon + 0.1, lat], [lon + 0.1, lat + 0.1], [lon, lat]]] },
    });
    const out = _siaOnlyFrance([zone(16.2, -61.5), zone(42.0, 9.0)]);
    assert.equal(out.length, 1);
    assert.ok(Math.abs(out[0].geometry.coordinates[0][0][1] - 16.2) < 1e-9, 'seule la zone hors couverture survit');
});

test('_expandFileItem : code horaire SIA (hor) transporté', () => {
    const it = _expandFileItem({ i: 'r114', n: 'R 114 B', ty: 15, ic: null, lo: [0, 1], up: [145, 6], f: null, act: 'Tir', hor: 'NOTAM', g: { t: 1, c: [[[-3, 47], [-2.9, 47], [-2.9, 47.1], [-3, 47]]] } });
    assert.equal(it.hor, 'NOTAM');
    const sans = _expandFileItem({ i: 'x', n: 'TMA RENNES 2', ty: 5, ic: null, lo: null, up: null, f: null, g: null });
    assert.equal(sans.hor, null, 'champ absent → null (openAIP)');
});

// Plan de vol : espaces aériens incomplets signalés. Réseau simulé, une copie du module par cas (caches séparés).
async function espaces(cas, { siaOk = true, celluleKo = null } = {}) {
    const avant = globalThis.fetch;
    globalThis.fetch = async (url) => {
        const u = String(url);
        const rep = (status, corps) => ({ ok: status === 200, status, json: async () => corps });
        if (u.includes('.json.gz')) return rep(404, null);
        if (u.includes('sia-airspaces')) return siaOk ? rep(200, { items: [], airac: '2099-01-01' }) : rep(503, null);
        if (u.includes('cells-vides')) return rep(200, { v: 1, lat: {} });
        if (u.includes('/cells/')) {
            if (celluleKo && u.includes(`/cells/${celluleKo}.json`)) throw new TypeError('réseau coupé');
            return rep(200, { items: [] });
        }
        throw new Error('hors test : ' + u);
    };
    try {
        const m = await import(`../js/airspaces.js?cas=${cas}`);
        return await m.espacesIncomplets(47.1, -1.8, 48.2, -1.5);
    } finally { globalThis.fetch = avant; }
}
test('espaces aériens de la route : complets quand base SIA et cellules sont chargées', async () => {
    assert.equal(await espaces('complet'), false);
});
test('espaces aériens de la route : une cellule non chargée (hors ligne, délai) les rend incomplets', async () => {
    assert.equal(await espaces('cellule', { celluleKo: '47_-2' }), true);
});
test('espaces aériens de la route : base SIA non chargée, incomplets', async () => {
    assert.equal(await espaces('sia', { siaOk: false }), true);
});
