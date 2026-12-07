import test from 'node:test';
import assert from 'node:assert/strict';
import { _mapAirport, _relabelUnk } from '../js/openaip.js';

const apt = (frequencies) => _mapAirport({
    name: 'PLOERMEL (LFRP)',
    country: 'France',
    elevation: { value: 100 },
    geometry: { coordinates: [-2.37, 48.0] },
    frequencies,
    runways: [],
});

test('fréquence openAIP type UNK : rôle déduit du nom, sinon PAS d\u2019étiquette', () => {
    const fs = apt([
        { type: 16, value: '118.255', name: 'A/A' },
        { type: 16, value: '123.5', name: 'AIR-AIR Ploermel' },
        { type: 16, value: '121.0', name: 'Autre service' },
        { type: 16, value: '119.9', name: 'TWR Ploermel' },
        { type: 16, value: '120.5', name: 'AFIS' },
        { type: 16, value: '121.5', name: 'Approche' },
        { type: 14, value: '118.4', name: 'TWR' },
    ]).frequencies;
    const at = (v) => fs.find(x => x.freq === v);
    assert.equal(at(118.255).type, 'A/A', '« A/A » reconnu');
    assert.equal(at(123.5).type, 'A/A', '« AIR-AIR » reconnu');
    assert.equal(at(121.0).type, '', 'sans rôle décelable → PAS d\u2019étiquette (jamais UNK)');
    assert.equal(at(119.9).type, 'TWR', '« TWR » dans le nom → TWR');
    assert.equal(at(120.5).type, 'AFIS', '« AFIS » dans le nom → AFIS');
    assert.equal(at(121.5).type, 'APP', '« Approche » dans le nom → APP');
    assert.equal(at(118.4).type, 'TWR', 'type réel inchangé');
});

test('fréquence openAIP sans type connu → COM (inchangé)', () => {
    const f = apt([{ type: 99, value: '130.0', name: 'X' }]).frequencies;
    assert.equal(f[0].type, 'COM');
});

test('Unicom (12) nommée « A/A » : le nom PRIME (retour pilote 12/09 — LFTA 123.500, alors lue VOLMET)', () => {
    const fs = apt([
        { type: 12, value: '123.500', name: 'A/A', primary: true },
        { type: 21, value: '126.4', name: 'VOLMET' },
        { type: 22, value: '118.4', name: 'AFIS' },
    ]).frequencies;
    assert.equal(fs.find(x => x.freq === 123.5).type, 'A/A', 'nom « A/A » requalifie l’Unicom');
    assert.equal(fs.find(x => x.freq === 126.4).type, 'VOLMET', 'VOLMET (21) conservée');
    assert.equal(fs.find(x => x.freq === 118.4).type, 'AFIS', 'AFIS (22) inchangé');
});

test('table des types openAIP conforme au schéma de l’API (audit du 06/12/2026)', () => {
    const fs = apt([
        { type: 5, value: '121.7', name: 'Delivery' },
        { type: 10, value: '120.0', name: 'Info' },
        { type: 14, value: '118.1', name: 'Tower' },
        { type: 22, value: '119.0', name: 'Info AFIS' },
    ]).frequencies;
    const at = (v) => fs.find(x => x.freq === v).type;
    assert.equal(at(121.7), 'DEL');
    assert.equal(at(120.0), 'INFO');
    assert.equal(at(118.1), 'TWR');
    assert.equal(at(119.0), 'AFIS');
});

test('aucune fréquence ne sort jamais étiquetée UNK', () => {
    const fs = apt([
        { type: 16, value: '118.255', name: 'A/A' },
        { type: 16, value: '121.0', name: 'Radio locale' },
        { type: 16, value: '122.0', name: '' },
        { type: 22, value: '118.4', name: 'AFIS' },
    ]).frequencies;
    assert.ok(fs.every(x => x.type !== 'UNK'), 'zéro UNK dans la sortie');
});

test('_relabelUnk : helper du cache IDB (rôles déduits du nom)', () => {
    assert.equal(_relabelUnk('A/A'), 'A/A');
    assert.equal(_relabelUnk('AIR-AIR Ploermel'), 'A/A');
    assert.equal(_relabelUnk('Tour de contrôle'), 'TWR');
    assert.equal(_relabelUnk('TOWER'), 'TWR');
    assert.equal(_relabelUnk('AFIS'), 'AFIS');
    assert.equal(_relabelUnk('Approche'), 'APP');
    assert.equal(_relabelUnk('Radio locale'), '');
    assert.equal(_relabelUnk(''), '');
});

test('recherche d\'aérodromes sans clé locale : passe par le relais, sans clé openAIP envoyée', async () => {
    const { config } = await import('../js/config.js');
    const { searchAirports } = await import('../js/openaip.js');
    const avant = globalThis.fetch, cle = config.OPENAIP_API_KEY;
    const appels = [];
    config.OPENAIP_API_KEY = '';
    globalThis.fetch = async (url, init = {}) => {
        appels.push({ url: String(url), entetes: init.headers || {} });
        return { ok: true, json: async () => ({ items: [{ name: 'RENNES ST JACQUES', icaoCode: 'LFRN', country: 'FR', geometry: { coordinates: [-1.73, 48.07] } }] }) };
    };
    try {
        const res = await searchAirports('Rennes', 3);
        assert.equal(res.length, 1);
        assert.equal(appels.length, 1);
        assert.ok(appels[0].url.startsWith(`${config.PROXY_URL}/openaip/airports?search=Rennes&limit=3`), appels[0].url);
        assert.equal(appels[0].url.includes('api.core.openaip.net'), false);
        assert.equal('x-openaip-api-key' in appels[0].entetes, false);
    } finally { globalThis.fetch = avant; config.OPENAIP_API_KEY = cle; }
});

test('R142 : aérodromes belges et luxembourgeois jamais demandés à openAIP, ni proposés par sa recherche', async () => {
    const { fetchAirportByIcao, searchAirports } = await import('../js/openaip.js');
    const appels = [];
    const fetchOrigine = globalThis.fetch;
    globalThis.fetch = async (url) => {
        appels.push(String(url));
        return { ok: true, json: async () => ({ items: [
            { name: 'Charleroi', icaoId: 'EBCI', country: 'BE', geometry: { coordinates: [4.45, 50.46] } },
            { name: 'Noertrange', country: 'LU', geometry: { coordinates: [5.92, 49.98] } },
            { name: 'Lille', icaoId: 'LFQQ', country: 'FR', geometry: { coordinates: [3.1, 50.56] } },
        ] }) };
    };
    try {
        assert.equal(await fetchAirportByIcao('EBCI'), null);
        assert.equal(await fetchAirportByIcao('ellx'), null);
        assert.equal(appels.length, 0, 'aucun appel pour un code EB ou EL');
        const r = await searchAirports('Char', 5);
        assert.deepEqual(r.map(a => a.name), ['Lille']);
    } finally {
        globalThis.fetch = fetchOrigine;
    }
});
