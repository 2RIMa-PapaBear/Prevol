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
    const sia = { ...zone(41.9, 8.9), name: 'SIV AJACCIO', type: 33, _sia: true };
    sia.geometry = { type: 'Polygon', coordinates: [[[8.5, 41.5], [9.5, 41.5], [9.5, 42.5], [8.5, 42.5], [8.5, 41.5]]] };
    const out = _siaOnlyFrance([zone(16.2, -61.5), zone(42.0, 9.0), sia]);
    assert.deepEqual(out.map(z => z.geometry.coordinates[0][0][1]), [16.2, 41.5], 'seule la zone hors couverture survit');
});

test('Audit 06/12, P1-4 : zones R/D/P étrangères du rectangle SIA gardées, zones françaises écartées', () => {
    const zone = (name, lat, lon, type = 1) => ({
        type, name,
        geometry: { type: 'Polygon', coordinates: [[[lon, lat], [lon + 0.1, lat], [lon + 0.1, lat + 0.1], [lon, lat]]] },
    });
    // Un SIV français qui déborde sur la Suisse et la Belgique, comme ceux de Genève ou de Lille.
    const siv = { name: 'SIV TEST', type: 33, _sia: true,
        geometry: { type: 'Polygon', coordinates: [[[2, 46], [8, 46], [8, 51], [2, 51], [2, 46]]] } };
    const etrangeres = [
        zone('LSR5 BIERE', 46.55, 6.35),               // Suisse, sous un SIV français
        zone('LED14 RENEDO DE ESGUEVAS', 41.7, -4.6),  // Espagne
        zone('LI-P246-CASTEL GANDOLFO', 41.7, 11.9),   // Italie
        zone('EGR095 SARK', 49.43, -2.36),             // îles Anglo-Normandes
        zone('LFA06 ARDENNES 06', 49.9, 5.4),          // Belgique : « LFA » sans tiret
        zone('TRA SA - TRA SOUTH ALPHA', 50.0, 4.78),  // Belgique, sous un SIV français
        zone('FLY ROMA (PA)', 41.9, 12.7, 28),         // Italie, parachutage
        zone('PARA BREMGARTEN EDTG', 47.9, 7.6, 28),   // Allemagne, code OACI en fin de nom
        zone('D126 BULFORD', 51.2, -1.8),              // Angleterre, hors de tout espace SIA
    ];
    const francaises = [
        zone('LF-R45 A', 47.0, 2.5),
        zone('LF-D16C GLENAN', 47.67, -5.76),          // en mer, hors des SIV : écartée par son nom
        zone('LR-R601 NEVACHE', 45.0, 6.6),            // zone française écrite « LR- » par openAIP
        zone('PARACHUTAGE VICHY', 46.2, 3.4, 28),
        zone('PARA MAGNY COUR', 46.86, 3.16, 28),      // sans marque, centre sous un espace SIA
    ];
    const out = _siaOnlyFrance([...etrangeres, ...francaises, siv]);
    assert.deepEqual(out.map(z => z.name), [...etrangeres.map(z => z.name), 'SIV TEST']);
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
        const m = await import(`../js/espaces-chargement.js?cas=${cas}`);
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

// Zones qui débordent de la cellule de leur premier sommet : index des renvois (js/cellules-renvois.js).
test('renvois : une zone à cheval sur plusieurs cellules y renvoie, sauf dans sa propre cellule', async () => {
    const { calculerRenvois } = await import('../js/cellules-renvois.js');
    const zone = { g: { t: 1, c: [[[-2.5, 47.2], [-0.5, 47.2], [-0.5, 48.3], [-2.5, 48.3], [-2.5, 47.2]]] } };
    const { v, r } = calculerRenvois(new Map([['47_-3', [zone]]]));
    assert.equal(v, 1);
    assert.deepEqual(Object.keys(r).sort(), ['47_-1', '47_-2', '48_-1', '48_-2', '48_-3']);
    assert.deepEqual(r['48_-1'], ['47_-3']);
    assert.equal(r['47_-3'], undefined, 'pas de renvoi vers soi-même');
});
test('renvois : cercle élargi de son rayon, zone à cheval sur l\'antiméridien ignorée', async () => {
    const { calculerRenvois } = await import('../js/cellules-renvois.js');
    const cercle = { g: { t: 0, c: [2.95, 47.5] }, r: [10] };
    const antimeridien = { g: { t: 1, c: [[[179.5, 60], [-179.5, 60], [-179.5, 61], [179.5, 60]]] } };
    const { r } = calculerRenvois(new Map([['47_2', [cercle]], ['60_179', [antimeridien]]]));
    assert.deepEqual(r['47_3'], ['47_2'], 'un cercle de 10 NM centré à 0,05° du bord déborde');
    assert.equal(Object.values(r).flat().includes('60_179'), false);
});
test('renvois : cellules à charger en plus, sans doublon ni cellule déjà demandée, index absent toléré', async () => {
    const { cellulesRenvoyees } = await import('../js/cellules-renvois.js');
    const index = { v: 1, r: { '47_-2': ['46_-4', '48_-2'], '48_-2': ['46_-4', '45_0'] } };
    assert.deepEqual(cellulesRenvoyees(index, ['47_-2', '48_-2']).sort(), ['45_0', '46_-4']);
    assert.deepEqual(cellulesRenvoyees(null, ['47_-2']), []);
    assert.deepEqual(cellulesRenvoyees({ items: [] }, ['47_-2']), []);
});

// Réseau simulé avec une cellule d'origine hors de la route (46_-4) et son index de renvois.
async function avecRenvois(cas, appel, { origineKo = false } = {}) {
    const avant = globalThis.fetch;
    const cta = (n, lon, lat) => ({ i: n, n, ty: 26, ic: 3, lo: [1500, 1], up: [65, 6], f: null, g: { t: 1, c: [[[lon, lat], [lon + 0.8, lat], [lon + 0.8, lat + 0.8], [lon, lat]]] } });
    globalThis.fetch = async (url) => {
        const u = String(url);
        const rep = (status, corps) => ({ ok: status === 200, status, json: async () => corps });
        if (u.includes('.json.gz')) return rep(404, null);
        if (u.includes('sia-airspaces')) return rep(200, { items: [], airac: '2099-01-01' });
        if (u.includes('cells-vides')) return rep(200, { v: 1, lat: {} });
        if (u.includes('/cells/renvois.json')) return rep(200, { v: 1, r: { '47_-2': ['46_-4'] } });
        if (u.includes('/cells/46_-4.json')) {
            if (origineKo) throw new TypeError('réseau coupé');
            // Premier sommet en 46_-4, contour jusqu'en 47_-2 ; l'autre zone reste loin de la route.
            return rep(200, { items: [{ ...cta('CTA DEBORDE', -3.9, 46.6), g: { t: 1, c: [[[-3.9, 46.6], [-1.6, 46.6], [-1.6, 47.4], [-3.9, 47.4], [-3.9, 46.6]]] } }, cta('CTA LOIN', -3.9, 46.05)] });
        }
        if (u.includes('/cells/')) return rep(200, { items: [] });
        throw new Error('hors test : ' + u);
    };
    try {
        return await appel(await import(`../js/espaces-chargement.js?renvois=${cas}`));
    } finally { globalThis.fetch = avant; }
}
test('renvois : la route charge une zone dont le premier sommet est dans une cellule qu\'elle ne touche pas', async () => {
    const noms = (await avecRenvois('charge', m => m.fetchAirspacesForBbox(47.1, -1.8, 48.2, -1.5))).map(z => z.name);
    assert.ok(noms.includes('CTA DEBORDE'), noms.join(', '));
    assert.equal(noms.includes('CTA LOIN'), false, 'les autres zones de la cellule d\'origine restent écartées');
});
test('renvois : cellule d\'origine d\'une zone de la route non chargée, espaces incomplets', async () => {
    const route = m => m.espacesIncomplets(47.1, -1.8, 48.2, -1.5);
    assert.equal(await avecRenvois('complet', route), false);
    assert.equal(await avecRenvois('origine', route, { origineKo: true }), true);
});

// openAIP a coupé les requêtes par zone : plus aucun repli vers son API, et l'alerte vaut aussi hors de France.
async function horsFrance(cas, appel, { celluleKo = null } = {}) {
    const avant = globalThis.fetch;
    const appelsApi = [];
    globalThis.fetch = async (url) => {
        const u = String(url);
        const rep = (status, corps) => ({ ok: status === 200, status, json: async () => corps });
        if (u.includes('api.core.openaip.net')) { appelsApi.push(u); return rep(403, null); }
        if (u.includes('.json.gz')) return rep(404, null);
        if (u.includes('sia-airspaces')) throw new Error('base SIA demandée hors de sa couverture');
        if (u.includes('cells-vides')) return rep(200, { v: 1, lat: {} });
        if (u.includes('/cells/renvois.json')) return rep(404, null);
        if (celluleKo && u.includes(`/cells/${celluleKo}.json`)) return rep(404, null);
        if (u.includes('/cells/')) return rep(200, { items: [{ i: u, n: 'TMA WIEN 1', ty: 7, ic: 3, lo: [1500, 1], up: [95, 6], f: null, g: { t: 1, c: [[[13.2, 46.2], [13.6, 46.2], [13.6, 46.6], [13.2, 46.2]]] } }] });
        throw new Error('hors test : ' + u);
    };
    try {
        return { res: await appel(await import(`../js/espaces-chargement.js?horsfrance=${cas}`)), appelsApi };
    } finally { globalThis.fetch = avant; }
}
test('espaces aériens hors de France : une cellule absente les rend incomplets, toutes présentes non', async () => {
    const route = m => m.espacesIncomplets(46.1, 13.1, 47.4, 14.6);
    assert.equal((await horsFrance('complet', route)).res, false);
    assert.equal((await horsFrance('ko', route, { celluleKo: '47_14' })).res, true);
});
test('espaces aériens : cellule absente, aucune requête vers l\'API openAIP et la route rend ce qu\'elle a', async () => {
    const { res, appelsApi } = await horsFrance('api', m => m.fetchAirspacesForBbox(46.1, 13.1, 47.4, 14.6), { celluleKo: '47_14' });
    assert.equal(appelsApi.length, 0);
    assert.equal(res.length, 3, 'les trois autres cellules sont rendues');
});

// Cellules gardées sur l'appareil : servies seulement si elles viennent du run de l'index en ligne (prompt 18).
test('cellule gardée : même run servie, run différent rechargée même récente, sans index daté délai de 7 jours', async () => {
    const { celluleAJour, CELLULE_TTL_MS } = await import('../js/cellules-renvois.js');
    const now = Date.UTC(2026, 10, 27, 12);
    const run = '2026-11-27T03:00:00.000Z', avant = '2026-11-20T03:00:00.000Z';
    const gardee = (r, ageMs = 3600e3) => ({ data: [{ name: 'EK-R20' }], ts: now - ageMs, run: r });
    assert.equal(celluleAJour(gardee(run), run, now), true, 'même run : pas de requête');
    assert.equal(celluleAJour(gardee(avant), run, now), false, 'run précédent : rechargée, même gardée il y a 1 h');
    assert.equal(celluleAJour(gardee(undefined), run, now), false, 'gardée avant les index datés : rechargée');
    assert.equal(celluleAJour(gardee(avant, 6 * 86400e3), null, now), true, 'index sans date : délai de 7 jours');
    assert.equal(celluleAJour(gardee(avant, CELLULE_TTL_MS), null, now), false);
    assert.equal(celluleAJour(null, run, now), false);
    assert.equal(celluleAJour({ ts: now }, null, now), false, 'pas de données gardées');
});
test('cellule : l\'URL porte le run de l\'index (cache HTTP et service worker), le script date l\'index', async () => {
    const avant = globalThis.fetch;
    const urls = [], cachesIndex = [];
    globalThis.fetch = async (url, init) => {
        const u = String(url);
        urls.push(u);
        if (u.includes('/cells/renvois.json')) cachesIndex.push(init?.cache);
        const rep = (status, corps) => ({ ok: status === 200, status, json: async () => corps });
        if (u.includes('.json.gz')) return rep(404, null);
        if (u.includes('sia-airspaces')) return rep(200, { items: [], airac: '2099-01-01' });
        if (u.includes('cells-vides')) return rep(200, { v: 1, lat: {} });
        if (u.includes('/cells/renvois.json')) return rep(200, { v: 1, ts: '2026-11-27T03:00:00.000Z', r: {} });
        if (u.includes('/cells/')) return rep(200, { items: [] });
        throw new Error('hors test : ' + u);
    };
    try {
        const m = await import('../js/espaces-chargement.js?run=url');
        await m.fetchAirspacesForBbox(47.1, -1.8, 47.9, -1.2);
    } finally { globalThis.fetch = avant; }
    const cellules = urls.filter(u => /\/cells\/-?\d+_-?\d+\.json/.test(u));
    assert.ok(cellules.length > 0);
    assert.ok(cachesIndex.length > 0 && cachesIndex.every(c => c === 'no-cache'), 'index demandé sans passer par le cache HTTP');
    for (const u of cellules) assert.match(u, /\?t=2026-11-27T03%3A00%3A00\.000Z$/, u);
    const fs = await import('node:fs');
    const src = fs.readFileSync(new URL('../scripts/fetch-airspaces.mjs', import.meta.url), 'utf8');
    assert.match(src, /JSON\.stringify\(\{ v: renvois\.v, ts: now, r: renvois\.r \}\)/);
});
test('base openaip-cache : une seule ouverture, avec les magasins des aérodromes et des espaces aériens', async () => {
    const fs = await import('node:fs');
    const lire = (f) => fs.readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
    assert.match(lire('idb.js'), /idbOpen\('openaip-cache', 2, creerStores\('airports', 'airspaces'\)\)/);
    for (const f of ['openaip.js', 'espaces-chargement.js']) {
        assert.match(lire(f), /const _openDB = ouvrirCacheOpenAip;/, f);
        assert.doesNotMatch(lire(f), /idbOpen\(/, `${f} : pas d'ouverture à part, qui ne créerait que son magasin`);
    }
});
