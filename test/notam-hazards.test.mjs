import test from 'node:test';
import assert from 'node:assert/strict';
import {
    classerNotam, analyserNotam, analyserNotams, horairesQuotidiens, fenetreVol, bandeauHtml,
    compterNiveaux, libelleSujet, libelleNotes, ordrePassage, MARGE_FENETRE_MIN,
} from '../js/notam-hazards.js';

// NOTAM calqués sur un dossier SOFIA réel (LFRV → LFPN, novembre 2026).
const N = (id, code23, code45, itemA, itemE, extra = {}) => ({
    id: String(id), series: 'E', number: id, year: 26, itemA, itemE,
    qLine: { code23, code45, traffic: 'IV', scope: 'A', lower: 0, upper: 999, ...(extra.qLine || {}) },
    startValidity: '2026-11-09T06:00:00Z', endValidity: '2026-12-04T17:00:00Z',
    ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== 'qLine')),
});
const RWY_CLSD = N(5192, 'MR', 'LC', 'LFRV', 'RWY 04/22 CLSD.');
const DIST = N(5229, 'MD', 'CH', 'LFRV', 'RWY 08/26 DECLARED DISTANCES MODIFIED : - TODA 26 = 815M - LDA 26 = 895M');
const RESA = N(5181, 'MD', 'CH', 'LFPN', 'RESA 07L NOT USABLE REF AD 2 LFPN.AD 2.12');
const AD_CLSD = N(5262, 'FA', 'LC', 'LFPN', 'AD CLOSED', { startValidity: '2026-11-09T06:30:00Z', endValidity: '2026-11-09T12:30:00Z' });
const NIGHT = N(3550, 'MR', 'LV', 'LFPN', 'RWY 07R/25L NIGHT VFR PROHIBITED.', { itemD: 'SS PLUS30-SR MINUS30' });
const VFR_FL115 = N(960, 'AF', 'LV', 'LFFF', "VFR PROHIBITED ABOVE FL115 WI SECTORS MANAGED BY 'PARIS CONTROL'.", { qLine: { scope: 'E', lower: 115, upper: 195 } });
const ZRT_TRIGGER = N(53, 'RT', 'TT', 'LFRH', "TRIGGER NOTAM - AIP SUP 005/26. CREATION OF A TEMPORARY RESTRICTED AREA ('ZRT PLOUHARNEL'). THE 'ZRT' WILL BE ACTIVATED WITH 24HR PRIOR NOTICE.", { qLine: { scope: 'W', upper: 40 } });
const R_ACT = N(2916, 'RR', 'CA', 'LFFF', "RESTRICTED AREA LF-R602 'ABLIS' ACTIVATED.", { qLine: { scope: 'W', upper: 25 }, itemD: 'SR-SS' });
const DME = N(3788, 'ND', 'AS', 'LFPN', 'DME BRY CH88X U/S DUE TO MAINT : DO NOT USE.');
const AEROBATIE_SUSP = N(2105, 'WB', 'XX', 'LFRH', "AEROBATICS ACT NR 6367 'LORIENT LANN-BIHOUE OUEST' SUSPENDED.", { qLine: { scope: 'AW', lower: 17, upper: 50 } });
const XX_FERME = N(9001, 'XX', 'XX', 'LFRV', 'PISTE 04/22 FERMEE POUR TRAVAUX.');

const T0 = Date.parse('2026-11-09T08:00:00Z');
const CTX = { dep: 'LFRV', dest: 'LFPN', alternates: [], fromMs: T0, toMs: T0 + 3 * 3600000, cruiseAltFt: 4500, night: false, runways: {} };

test('SERA.2010 b) : terrain fermé (FALC) et piste fermée (MRLC) classés critiques par le code Q', () => {
    assert.equal(classerNotam(AD_CLSD).level, 'critique');
    assert.equal(classerNotam(AD_CLSD).kind, 'ad_closed');
    const r = classerNotam(RWY_CLSD);
    assert.equal(r.level, 'critique');
    assert.equal(r.kind, 'rwy_closed');
    assert.deepEqual(r.pistes, ['04', '22']);
});

test('SERA.2010 b) : distances déclarées modifiées critiques, RESA sans distance seulement « Attention »', () => {
    assert.equal(classerNotam(DIST).level, 'critique');
    assert.equal(classerNotam(DIST).kind, 'rwy_distances');
    assert.equal(classerNotam(RESA).level, 'attention');
});

test('SERA.2010 b) : le texte rattrape un code Q générique (piste fermée en français)', () => {
    const r = classerNotam(XX_FERME);
    assert.equal(r.level, 'critique');
    assert.equal(r.kind, 'rwy_closed');
    assert.equal(r.source, 'texte');
    assert.ok(r.notes.some(n => n.key === 'text_only'));
});

test('NOTAM « trigger » d\'AIP SUP : jamais relevé en critique par le texte', () => {
    const r = classerNotam(ZRT_TRIGGER);
    assert.equal(r.level, 'attention');
    assert.equal(r.kind, 'zone_sup');
});

test('Zone R activée critique ; activité suspendue ramenée à « Info » ; DME U/S reste « Info » en VFR', () => {
    assert.equal(classerNotam(R_ACT).level, 'critique');
    assert.equal(classerNotam(AEROBATIE_SUSP).level, 'info');
    assert.equal(classerNotam(DME).level, 'info');
});

test('Contexte : terrain fermé à destination pendant la fenêtre de vol reste critique', () => {
    assert.equal(analyserNotam(AD_CLSD, CTX).level, 'critique');
});

test('Contexte : NOTAM qui commence après la fenêtre de vol classé « Info »', () => {
    const a = analyserNotam(AD_CLSD, { ...CTX, fromMs: Date.parse('2026-11-08T08:00:00Z'), toMs: Date.parse('2026-11-08T11:00:00Z') });
    assert.equal(a.level, 'info');
    assert.equal(a.notes[0].key, 'starts_later');
});

test('Contexte : fenêtre = durée du vol + marge, départ à l\'heure du graphique TAF', () => {
    assert.equal(MARGE_FENETRE_MIN, 60);
    const now = Date.parse('2026-11-09T07:10:00Z');
    assert.deepEqual(fenetreVol(now, null, 90), { fromMs: now, toMs: now + 150 * 60000 });
    const f = fenetreVol(now, 14, null);
    assert.equal(new Date(f.fromMs).toISOString(), '2026-11-09T14:00:00.000Z');
    assert.equal(f.toMs - f.fromMs, 120 * 60000, '1 h de vol par défaut + 1 h de marge');
    assert.equal(new Date(fenetreVol(now, 3, 60).fromMs).toISOString(), '2026-11-10T03:00:00.000Z', 'heure passée : lendemain');
});

test('Contexte : terrain hors plan (ni départ, ni arrivée, ni dégagement) classé « Info »', () => {
    const a = analyserNotam(AD_CLSD, { ...CTX, dest: 'LFOP' });
    assert.equal(a.level, 'info');
    assert.ok(a.notes.some(n => n.key === 'not_planned_ad'));
    assert.equal(analyserNotam(AD_CLSD, { ...CTX, dest: 'LFOP', alternates: ['LFPN'] }).level, 'critique', 'dégagement');
});

test('Contexte : espace dont la base dépasse la croisière + 1 000 ft classé « Info »', () => {
    assert.equal(analyserNotam(VFR_FL115, CTX).level, 'info');
    assert.equal(analyserNotam(VFR_FL115, { ...CTX, cruiseAltFt: 11000 }).level, 'critique');
});

test('Contexte : interdiction VFR de nuit sans objet pour un vol de jour', () => {
    assert.equal(analyserNotam(NIGHT, CTX).level, 'info');
    assert.equal(analyserNotam(NIGHT, { ...CTX, night: true }).level, 'critique');
});

test('SERA.2010 b) : piste fermée par NOTAM toujours critique, qu’elle soit la piste sélectionnée ou une autre', () => {
    const a = analyserNotam(RWY_CLSD, { ...CTX, runways: { LFRV: '22' } });
    assert.equal(a.level, 'critique');
    assert.equal(a.notes.at(-1).key, 'retained_rwy');
    const b = analyserNotam(RWY_CLSD, { ...CTX, runways: { LFRV: '26' } });
    assert.equal(b.level, 'critique');
    assert.equal(b.notes.at(-1).key, 'other_rwy');
    const d = analyserNotam(DIST, { ...CTX, runways: { LFRV: '22' } });
    assert.equal(d.level, 'attention', 'les distances d’une autre piste restent déclassées');
});

test('Contexte : piste retenue fermée, les NOTAM de l\'autre piste ne sont plus déclassés', () => {
    const out = analyserNotams([RWY_CLSD, DIST], { ...CTX, runways: { LFRV: '22' } });
    const dist = out.find(a => a.id === '5229');
    assert.equal(dist.level, 'critique', 'le vol se fera sur 08/26');
    assert.equal(out.find(a => a.id === '5192').notes.at(-1).key, 'retained_rwy');
});

test('Bandeau : distances réduites d\'une autre piste jamais repliées parmi les points d\'attention', () => {
    const autres = [1, 2, 3, 4, 5, 6].map(i => N(7000 + i, 'MX', 'LC', 'LFRV', `TWY ${i} CLSD`));
    const ctx = { ...CTX, runways: { LFRV: '22' } };
    const html = bandeauHtml(analyserNotams([DIST, ...autres], ctx), ctx, 'fr');
    const [vu, replie] = html.split('<details');
    assert.ok(replie, 'les six points d\'attention ordinaires restent repliés');
    assert.match(vu, /E5229\/26/);
    assert.doesNotMatch(replie, /E5229\/26/);
    assert.match(html, /7 Attention/);
});

test('Horaires D) : seule une forme lue en entier peut déclasser', () => {
    assert.deepEqual(horairesQuotidiens('0800-1130 1300-1700'), [[480, 690], [780, 1020]]);
    assert.deepEqual(horairesQuotidiens('H24'), [[0, 1440]]);
    assert.equal(horairesQuotidiens('SR-SS'), 'jour');
    assert.equal(horairesQuotidiens('05 16 0800-1130, 10 12 1300-1700'), null);
    const ctx = { ...CTX, fromMs: Date.parse('2026-11-09T12:00:00Z'), toMs: Date.parse('2026-11-09T12:50:00Z') };
    const hors = analyserNotam({ ...AD_CLSD, endValidity: '2026-11-20T00:00:00Z', itemD: '0800-1130 1300-1700' }, ctx);
    assert.equal(hors.level, 'info');
    assert.equal(hors.notes[0].key, 'out_hours');
    const flou = analyserNotam({ ...AD_CLSD, endValidity: '2026-11-20T00:00:00Z', itemD: 'MON-FRI 0800-1700' }, ctx);
    assert.equal(flou.level, 'critique');
    assert.equal(flou.notes[0].key, 'check_hours');
});

test('Horaires D) SR-SS : inactif de nuit, heure du coucher si le vol le chevauche, « à vérifier » sans heures de soleil', () => {
    assert.equal(horairesQuotidiens('SR - SS'), 'jour');
    const W = N(1968, 'WP', 'LW', 'LFRR', "WINCHED PARAGLIDERS OVER 'BEGANNE - SITE 1'",
        { itemD: 'SR-SS', qLine: { scope: 'W', lower: 0, upper: 15 } });
    const jours = [[Date.parse('2026-11-09T07:10:00Z'), Date.parse('2026-11-09T16:45:00Z')],
        [Date.parse('2026-11-10T07:12:00Z'), Date.parse('2026-11-10T16:44:00Z')]];
    const nuit = { ...CTX, night: true, jours, fromMs: Date.parse('2026-11-09T18:24:00Z'), toMs: Date.parse('2026-11-09T21:42:00Z') };
    const off = analyserNotam(W, nuit);
    assert.equal(off.level, 'info');
    assert.equal(off.notes.at(-1).key, 'sr_ss_off');
    assert.match(libelleNotes(off, 'fr'), /inactif pendant le vol/);
    const soir = analyserNotam(W, { ...nuit, fromMs: Date.parse('2026-11-09T16:00:00Z'), toMs: Date.parse('2026-11-09T18:00:00Z') });
    assert.equal(soir.level, 'attention');
    assert.match(libelleNotes(soir, 'fr'), /actif jusqu'au coucher du soleil \(09\/11 16:45Z, SR-SS\)/);
    const jour = analyserNotam(W, { ...nuit, night: false, fromMs: Date.parse('2026-11-09T10:00:00Z'), toMs: Date.parse('2026-11-09T12:00:00Z') });
    assert.equal(jour.level, 'attention');
    assert.equal(jour.notes.length, 0);
    const sans = analyserNotam(W, { ...nuit, jours: null });
    assert.equal(sans.level, 'attention');
    assert.match(libelleNotes(sans, 'fr'), /SR-SS\) : à vérifier pour un vol de nuit/);
});

test('Liste : dédoublonnée, triée critique d\'abord, bandeau qui cite les critiques', () => {
    const out = analyserNotams([DME, AD_CLSD, RWY_CLSD, AD_CLSD, ZRT_TRIGGER], CTX);
    assert.equal(out.length, 4);
    assert.deepEqual(out.map(a => a.level), ['critique', 'critique', 'attention', 'info']);
    assert.deepEqual(compterNiveaux(out), { critique: 2, attention: 1, info: 1 });
    const html = bandeauHtml(out, CTX, 'fr');
    assert.match(html, /nz-banner-critique/);
    assert.match(html, /Terrain fermé/);
    assert.match(html, /Piste fermée 04\/22/);
    assert.match(html, /data-nid="5262"/);
    assert.match(html, /ne remplace pas la lecture/);
    assert.match(bandeauHtml([], CTX, 'en'), /No critical NOTAM/);
});

test('Bandeau : points classés dans l\'ordre de passage (départ, posé intermédiaire, arrivée, déroutement)', () => {
    const ferme = (id, icao, debut) => N(id, 'FA', 'LC', icao, 'AD CLOSED', { startValidity: debut });
    const notams = [ferme(8001, 'LFOT', '2026-11-01T06:00:00Z'), ferme(8002, 'LFPN', '2026-11-02T06:00:00Z'),
        ferme(8003, 'LFRM', '2026-11-03T06:00:00Z'), ferme(8004, 'LFRV', '2026-11-04T06:00:00Z'), R_ACT];
    const ctx = { ...CTX, alternates: ['LFRM', 'LFOT'], diversion: 'LFOT' };
    assert.deepEqual(ordrePassage(ctx), ['LFRV', 'LFRM', 'LFPN', 'LFOT']);
    const html = bandeauHtml(analyserNotams(notams, ctx), ctx, 'fr');
    assert.deepEqual([...html.matchAll(/data-nid="(\d+)"/g)].map(m => m[1]), ['8004', '8003', '8002', '8001', '2916']);
});

test('Libellés FR/EN et échappement HTML', () => {
    const a = analyserNotam(RWY_CLSD, { ...CTX, runways: { LFRV: '26' } });
    assert.equal(libelleSujet(a, 'fr'), 'Piste fermée 04/22');
    assert.equal(libelleSujet(a, 'en'), 'Runway closed 04/22');
    assert.match(libelleNotes(a, 'fr'), /piste sélectionnée 26 non concernée/);
    const f = analyserNotam(RWY_CLSD, { ...CTX, runways: { LFRV: '04' } });
    assert.equal(libelleNotes(f, 'fr'), 'piste 04/22 fermée — choisissez une autre piste');
    assert.equal(libelleNotes(f, 'en'), 'runway 04/22 closed — choose another runway');
    assert.equal(libelleNotes(analyserNotam(DIST, { ...CTX, runways: { LFRV: '26' } }), 'fr'), 'concerne la piste sélectionnée 26');
    const pieg = analyserNotam({ ...AD_CLSD, id: '"><img src=x>', itemA: 'LFPN' }, CTX);
    assert.doesNotMatch(bandeauHtml([pieg], CTX, 'fr'), /<img/);
});

test('SERA.2010 b) : « RWY 04 AND 22 CLSD » et « PISTES 04 ET 22 FERMEES » sont critiques, les deux seuils cités', () => {
    for (const itemE of ['RWY 04 AND 22 CLSD.', 'PISTES 04 ET 22 FERMÉES.']) {
        const c = classerNotam({ itemE, qLine: { code23: 'MX', code45: 'XX' } });
        assert.equal(c.level, 'critique', itemE);
        assert.equal(c.kind, 'rwy_closed', itemE);
        assert.deepEqual([...c.pistes].sort(), ['04', '22'], itemE);
    }
});
