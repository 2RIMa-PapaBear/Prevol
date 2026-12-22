import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { accelererHorloge } from './aide-horloge.mjs';

accelererHorloge();

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { collectVfrMinima, evaluateVfrMinima } = await import('../js/vfr-minima.js');
const { minutesJusquAtterrissage } = await import('../js/route-outils.js');
const { enrichAirport, forgetAirport } = await import('../js/terrains.js');
const { state } = await import('../js/core.js');

const reponses = new Map();
const demandes = [];
let fetchAvant;

before(() => {
    fetchAvant = globalThis.fetch;
    globalThis.fetch = async (u) => {
        const cible = decodeURIComponent(String(u));
        demandes.push(cible);
        const m = cible.match(/aviationweather\.gov\/api\/data\/(metar|taf)\?ids=([A-Z0-9]{4})/);
        const texte = m ? reponses.get(`${m[1]}:${m[2]}`) : null;
        return texte ? new Response(texte) : new Response('', { status: 404 });
    };
});
after(() => { globalThis.fetch = fetchAvant; });

const deux = (n) => String(n).padStart(2, '0');
const jjhh = (ms) => { const d = new Date(ms); return `${deux(d.getUTCDate())}${deux(d.getUTCHours())}`; };
const H = 3600000;

function metar(code, corps) {
    reponses.set(`metar:${code}`, `${code} ${jjhh(Date.now())}00Z ${corps} 12/08 Q1015`);
}
function taf(code, corps, debutMs = Date.now() - H) {
    reponses.set(`taf:${code}`, `TAF ${code} ${jjhh(debutMs)}00Z ${jjhh(debutMs)}/${jjhh(debutMs + 24 * H)} ${corps}`);
}
function plan(dep, dest, minutes = 60) {
    return { from: { icao: dep, lat: 47.7, lon: -2.7 }, to: { icao: dest, lat: 47.8, lon: -3.4 }, totalTimeMin: minutes };
}
const ligne = (rows, role) => rows.find(r => r.role === role);
const verdictAttendu = (r) => evaluateVfrMinima({
    controlled: r.controlled, visiM: r.visiM, ceilingFt: r.ceilingFt, isNight: r.isNight,
    altFt: r.elevFt != null ? r.elevFt + 1000 : null, groundFt: r.elevFt ?? null,
});

describe('Minima VFR du vol (collectVfrMinima), réseau simulé', () => {
    test('SERA.5005 : départ dans l\'heure jugé sur le METAR, destination sur le TAF à l\'heure d\'arrivée', async () => {
        metar('XVAA', '24010KT CAVOK');
        taf('XVAB', '24010KT 9999 SCT040');
        const p = plan('XVAA', 'XVAB');
        const depart = Date.now();
        const rows = await collectVfrMinima(p, depart);
        assert.deepEqual(rows.map(r => r.role), ['dep', 'dest']);
        const dep = ligne(rows, 'dep');
        const dest = ligne(rows, 'dest');
        assert.equal(dep.source, 'METAR');
        assert.equal(dep.visiM, 10000);
        assert.equal(dest.source, 'TAF ETA');
        assert.equal(dest.visiM, 10000);
        assert.equal(dest.when, depart + minutesJusquAtterrissage(p) * 60000);
        assert.equal(dep.verdict.level, 'ok');
        assert.equal(dest.verdict.level, 'ok');
    });

    test('SERA.5005 : destination sous les minima au TAF, verdict jamais OK', async () => {
        metar('XVBA', '24010KT CAVOK');
        taf('XVBB', '24010KT 2000 BR BKN005');
        const rows = await collectVfrMinima(plan('XVBA', 'XVBB'), Date.now());
        const dest = ligne(rows, 'dest');
        assert.equal(dest.visiM, 2000);
        assert.equal(dest.ceilingFt, 500);
        assert.notEqual(dest.verdict.level, 'ok');
        assert.notEqual(dest.verdict.level, 'unknown');
        assert.deepEqual(dest.verdict, verdictAttendu(dest));
    });

    test('[R11] : TEMPO actif à l\'heure d\'arrivée, le plus pénalisant est retenu', async () => {
        metar('XVCA', '24010KT CAVOK');
        const debut = Date.now() - H;
        reponses.set('taf:XVCB', `TAF XVCB ${jjhh(debut)}00Z ${jjhh(debut)}/${jjhh(debut + 24 * H)} 24010KT 9999 SCT040 TEMPO ${jjhh(debut)}/${jjhh(debut + 6 * H)} 3000 BKN010`);
        const rows = await collectVfrMinima(plan('XVCA', 'XVCB'), Date.now());
        const dest = ligne(rows, 'dest');
        assert.equal(dest.visiM, 3000);
        assert.equal(dest.ceilingFt, 1000);
        assert.deepEqual(dest.verdict, verdictAttendu(dest));
    });

    test('[R09] : espaces aériens indisponibles, minima des espaces contrôlés et drapeau « inconnu »', async () => {
        metar('XVDA', '24010KT CAVOK');
        taf('XVDB', '24010KT 9999 SCT040');
        const rows = await collectVfrMinima(plan('XVDA', 'XVDB'), Date.now());
        for (const r of rows) {
            assert.equal(r.controlled, true, r.role);
            assert.equal(r.unknown, true, r.role);
        }
    });

    test('TAF absent à destination : repli sur le METAR de destination', async () => {
        metar('XVEA', '24010KT CAVOK');
        metar('XVEB', '24010KT 4000 BR BKN012');
        const rows = await collectVfrMinima(plan('XVEA', 'XVEB'), Date.now());
        const dest = ligne(rows, 'dest');
        assert.equal(dest.source, 'METAR');
        assert.equal(dest.visiM, 4000);
        assert.equal(dest.ceilingFt, 1200);
    });

    test('M4 : TAF qui ne couvre plus l\'heure d\'arrivée, repli sur le METAR, jamais une valeur fabriquée', async () => {
        metar('XVFA', '24010KT CAVOK');
        taf('XVFB', '24010KT 9999 SCT040', Date.now() - 30 * H);
        metar('XVFB', '24010KT 3500 BR OVC008');
        const rows = await collectVfrMinima(plan('XVFA', 'XVFB'), Date.now());
        const dest = ligne(rows, 'dest');
        assert.equal(dest.source, 'METAR');
        assert.equal(dest.visiM, 3500);
    });

    test('Aucune observation ni prévision : verdict inconnu, jamais OK', async () => {
        const rows = await collectVfrMinima(plan('XVGA', 'XVGB'), Date.now());
        for (const r of rows) {
            assert.equal(r.visiM, null, r.role);
            assert.equal(r.source, null, r.role);
            assert.equal(r.verdict.level, 'unknown', r.role);
        }
    });

    test('Départ dans plus d\'une heure : TAF au départ à l\'heure saisie, pas le METAR', async () => {
        metar('XVHA', '24010KT 1500 BR OVC003');
        taf('XVHA', '24010KT 9999 SCT040');
        taf('XVHB', '24010KT 9999 SCT040');
        const depart = Date.now() + 3 * H;
        const rows = await collectVfrMinima(plan('XVHA', 'XVHB'), depart);
        const dep = ligne(rows, 'dep');
        assert.equal(dep.source, 'TAF ETA');
        assert.equal(dep.visiM, 10000);
        assert.equal(dep.when, depart);
    });

    test('Dégagement saisi : évalué 30 min après l\'arrivée', async () => {
        metar('XVIA', '24010KT CAVOK');
        taf('XVIB', '24010KT 9999 SCT040');
        taf('XVIC', '24010KT 9999 SCT040');
        enrichAirport('XVIC', { lat: 47.9, lon: -3.0, name: 'Dégagement fictif' });
        const avant = state.diversionIcao;
        try {
            state.diversionIcao = 'XVIC';
            const p = plan('XVIA', 'XVIB');
            const depart = Date.now();
            const rows = await collectVfrMinima(p, depart);
            const div = ligne(rows, 'div');
            assert.ok(div, 'ligne du dégagement présente');
            assert.equal(div.icao, 'XVIC');
            assert.equal(div.when, depart + minutesJusquAtterrissage(p) * 60000 + 30 * 60000);
            assert.equal(div.source, 'TAF ETA');
        } finally {
            state.diversionIcao = avant;
            forgetAirport('XVIC');
        }
    });

    test('Dégagement identique à la destination : pas évalué deux fois', async () => {
        metar('XVJA', '24010KT CAVOK');
        taf('XVJB', '24010KT 9999 SCT040');
        const avant = state.diversionIcao;
        try {
            state.diversionIcao = 'XVJB';
            const rows = await collectVfrMinima(plan('XVJA', 'XVJB'), Date.now());
            assert.deepEqual(rows.map(r => r.role), ['dep', 'dest']);
        } finally {
            state.diversionIcao = avant;
        }
    });

    test('R73 : minima jugés au tour de piste, 1 000 ft au-dessus du terrain (terrain à 9 500 ft : 8 km du FL100)', async () => {
        metar('XVKA', '24010KT 6000 SCT050');
        taf('XVKB', '24010KT 9999 SCT040');
        enrichAirport('XVKA', { lat: 47.7, lon: -2.7, elevation: 9500 });
        try {
            const rows = await collectVfrMinima(plan('XVKA', 'XVKB'), Date.now());
            const dep = ligne(rows, 'dep');
            assert.equal(dep.elevFt, 9500);
            assert.equal(dep.visiM, 6000);
            assert.deepEqual(dep.verdict, evaluateVfrMinima({
                controlled: dep.controlled, visiM: dep.visiM, ceilingFt: dep.ceilingFt, isNight: dep.isNight,
                altFt: 10500, groundFt: 9500,
            }));
            assert.notEqual(dep.verdict.level, 'ok', '6 km sous les 8 km exigés au FL100');
        } finally {
            forgetAirport('XVKA');
        }
    });

    test('Aucune requête ne part vers le réseau réel', () => {
        assert.ok(demandes.length > 0);
        assert.ok(demandes.every(u => !/^https?:/.test(u) || /aviationweather\.gov/.test(u)), 'seules les adresses météo simulées sont demandées');
    });
});
