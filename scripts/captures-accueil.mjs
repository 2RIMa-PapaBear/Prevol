#!/usr/bin/env node
// Captures de l'appli pour la page d'accueil (assets/accueil/), en journée simulée.
//
// L'horloge du navigateur est avancée au matin suivant (10 h 40, heure de Paris) et la dernière
// observation METAR réelle est rejouée avec son heure recalée sur ce matin-là. TAF, NOTAM et
// prévisions restent réels : ils couvrent déjà le lendemain.
//
// Usage : node scripts/captures-accueil.mjs [--base http://prevol.localhost:3001] [--out dossier] [--explore]
// L'hôte prevol.localhost simule la prod : pas de console de debug sur les captures.
import { ouvrirNavigateur, zone as zoneDe, capture as captureDe, remplir as remplirDe, sleep, EDGE_DEFAUT } from './captures-outils.mjs';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const BASE = opt('--base', 'http://prevol.localhost:3001');
const OUT = path.resolve(opt('--out', 'assets/accueil'));
const EXPLORE = args.includes('--explore');
const EDGE = opt('--browser', EDGE_DEFAUT);

// Lendemain, 09 h 40 Z (10 h 40 à Paris en hiver)
const sim = new Date();
sim.setUTCDate(sim.getUTCDate() + (sim.getUTCHours() >= 7 ? 1 : 0));
sim.setUTCHours(9, 40, 0, 0);
const OFFSET = sim.getTime() - Date.now();
const OBS = new Date(sim); OBS.setUTCMinutes(30); // dernière observation simulée : 09 h 30 Z
const pad = (n) => String(n).padStart(2, '0');
const ddhhmm = (d) => `${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`;


// METAR : chaque observation est décalée du même écart, la plus récente tombe à 09 h 30 Z.
function recalerMetar(json) {
    const items = Array.isArray(json) ? json : [];
    const t = (it) => (typeof it.obsTime === 'number' ? it.obsTime * 1000 : Date.parse(it.reportTime || it.receiptTime || 0));
    const parStation = new Map();
    for (const it of items) {
        const k = it.icaoId || '?';
        parStation.set(k, Math.max(parStation.get(k) ?? 0, t(it) || 0));
    }
    for (const it of items) {
        const recent = parStation.get(it.icaoId || '?');
        if (!recent) continue;
        const delta = OBS.getTime() - recent;
        const nouv = new Date(t(it) + delta);
        if (typeof it.obsTime === 'number') it.obsTime = Math.round(nouv.getTime() / 1000);
        for (const k of ['reportTime', 'receiptTime']) if (it[k]) it[k] = new Date(Date.parse(it[k]) + delta).toISOString();
        if (it.rawOb) it.rawOb = it.rawOb.replace(/\b\d{6}Z\b/, ddhhmm(nouv) + 'Z');
    }
    return items;
}

// TAF : tous les groupes horaires sont décalés d'un même nombre d'heures, l'émission tombant
// une heure environ avant l'heure simulée. Le contenu de la prévision reste celui du TAF réel.
function jourVersDate(jj, hh, mm = 0) {
    const d = new Date(sim);
    if (jj > sim.getUTCDate() + 1) d.setUTCMonth(d.getUTCMonth() - 1);
    d.setUTCDate(jj); d.setUTCHours(hh, mm, 0, 0);
    return d;
}
const ddhh = (d) => `${pad(d.getUTCDate())}${pad(d.getUTCHours())}`;
function decalerTaf(raw, heures) {
    const dec = (d) => new Date(d.getTime() + heures * 3600e3);
    const fin = (jj, hh) => { // « 24 » = fin de journée
        const d = dec(jourVersDate(jj, 0));
        d.setTime(d.getTime() + hh * 3600e3);
        return d.getUTCHours() === 0 ? `${pad(new Date(d.getTime() - 864e5).getUTCDate())}24` : ddhh(d);
    };
    return raw
        .replace(/\b(\d{2})(\d{2})(\d{2})Z\b/g, (_, j, h, m) => ddhhmm(dec(jourVersDate(+j, +h, +m))) + 'Z')
        .replace(/\bFM(\d{2})(\d{2})(\d{2})\b/g, (_, j, h, m) => 'FM' + ddhhmm(dec(jourVersDate(+j, +h, +m))))
        .replace(/\b(\d{2})(\d{2})\/(\d{2})(\d{2})\b/g, (_, j1, h1, j2, h2) => `${ddhh(dec(jourVersDate(+j1, +h1)))}/${fin(+j2, +h2)}`)
        .replace(/\/(\d{2})(\d{2})Z\b/g, (_, j, h) => `/${ddhh(dec(jourVersDate(+j, +h)))}Z`);
}
function ecartTaf(raw) {
    const m = raw.match(/\b(\d{2})(\d{2})(\d{2})Z\b/);
    if (!m) return 0;
    const emis = jourVersDate(+m[1], +m[2], +m[3]);
    return Math.max(0, Math.round((sim.getTime() - 80 * 60e3 - emis.getTime()) / 3600e3));
}
function recalerTaf(body) {
    try {
        const json = JSON.parse(body);
        if (Array.isArray(json)) {
            for (const t of json) {
                const h = ecartTaf(t.rawTAF || '');
                if (t.rawTAF) t.rawTAF = decalerTaf(t.rawTAF, h);
                for (const k of ['issueTime', 'bulletinTime']) if (t[k]) t[k] = new Date(Date.parse(t[k]) + h * 3600e3).toISOString();
                for (const k of ['validTimeFrom', 'validTimeTo']) if (typeof t[k] === 'number') t[k] += h * 3600;
            }
            return JSON.stringify(json);
        }
    } catch { }
    return body.split(/\n(?=\S)/).map(b => decalerTaf(b, ecartTaf(b))).join('\n');
}

// SIGMET / AIRMET Météo-France (XML) : un message dont la validité « VALID jjhhmm/jjhhmm » est
// terminée à l'heure simulée n'existerait plus ce matin-là.
function retirerSigmetExpires(xml) {
    return xml.replace(/<sigmet\b[^>]*>(?:(?!<\/sigmet>)[\s\S])*<\/sigmet>/g, (bloc) => {
        const m = bloc.match(/VALID\s+\d{6}\/(\d{2})(\d{2})(\d{2})/);
        if (!m) return bloc;
        const fin = new Date(sim);
        const jour = +m[1];
        if (jour > sim.getUTCDate() + 1) fin.setUTCMonth(fin.getUTCMonth() - 1);
        fin.setUTCDate(jour); fin.setUTCHours(+m[2], +m[3], 0, 0);
        return fin.getTime() < sim.getTime() ? '' : bloc;
    });
}

// Réponses du relais recalées sur la journée simulée.
function transformer(u, body) {
    const cible = u.searchParams.get('url') || '';
    if (/\/api\/data\/metar\b/.test(cible)) {
        try { return JSON.stringify(recalerMetar(JSON.parse(body))); } catch { return body; }
    } else if (/\/api\/data\/taf\b/.test(cible)) {
        return recalerTaf(body);
    } else if (/\/api\/data\/(isigmet|sigmet|airsigmet)\b/.test(cible)) {
        try { return JSON.stringify(JSON.parse(body).filter(s => !(s.validTimeTo && s.validTimeTo * 1000 < sim.getTime()))); } catch { return body; }
    } else if (u.pathname.startsWith('/sigmet')) {
        return retirerSigmetExpires(body);
    }
    return body;
}
const { browser, page } = await ouvrirNavigateur({ edge: EDGE, explore: EXPLORE, decalageMs: OFFSET, transformer });

const lien = `${BASE}/index.html?icao=LFRS&taf=0&mode=nav&dest=LFRV&wp=${encodeURIComponent('LFRZ LFRH')}`;
console.log('Journée simulée :', sim.toISOString(), '—', lien);
await page.goto(lien, { waitUntil: 'networkidle2', timeout: 90000 });
await sleep(20000);

fs.mkdirSync(OUT, { recursive: true });
if (EXPLORE) {
    await page.screenshot({ path: path.join(OUT, '_page.png'), fullPage: true });
    console.log('Page entière :', path.join(OUT, '_page.png'));
    const boites = await page.evaluate(() => [...document.querySelectorAll('aside.card, #main-content, #metar-dashboard, #decrypted-widgets, .fp-section, .agglo-section, .fp-navlog, .ff-tiles, .ff-grid')]
        .filter(e => e.offsetParent).slice(0, 80)
        .map(e => { const r = e.getBoundingClientRect(); return `${e.tagName.toLowerCase()}#${e.id}.${String(e.className).split(' ').slice(0, 2).join('.')} y=${Math.round(r.top + scrollY)} h=${Math.round(r.height)} x=${Math.round(r.left)} w=${Math.round(r.width)} « ${(e.innerText || '').trim().slice(0, 40).replace(/\s+/g, ' ')} »`; }));
    console.log(boites.join('\n'));
    await browser.close();
    process.exit(0);
}

const zone = (...a) => zoneDe(page, ...a);
const capture = (nom, clip) => captureDe(page, OUT, nom, clip);
const remplir = (sel, valeurs) => remplirDe(page, sel, valeurs);

// Chargement du jour : pilote, passager, banquette, bagages, puis carburant embarqué.
await remplir('#wb-widget input[type="number"][data-key]:not([data-key="fuel"]):not([data-key="burn"])', [82, 75, 0, 12]);
await remplir('#wb-fuel-l', [100]);
await sleep(2500);

// 1. Briefing : fenêtre de vol, route, recherche et tableau de bord
await capture('briefing-verdict.jpg', await zone('#flight-window-banner', '#metar-dashboard'));
// 2. Dossier de vol : tuiles de préparation
await capture('dossier-de-vol.jpg', await zone('#flight-file-panel', '#flight-file-panel', { marge: 0 }));
// 3. Performances piste
await capture('perfs-piste.jpg', await zone('#takeoff-widget', '#takeoff-widget', { marge: 0 }));
// 4. Centrage
await capture('centrage.jpg', await zone('#wb-widget', '#wb-widget', { marge: 0, hauteurMax: 908 }));
// 5. Calcul de navigation (haut du panneau)
await capture('calcul-navigation.jpg', await zone('#flight-planner-panel', '#flight-planner-panel', { marge: 0, hauteurMax: 912 }));
// 6. Relief sous la route et survols d'agglomérations
await page.evaluate(() => {
    const rel = [...document.querySelectorAll('#flight-planner-panel .fp-section')].find(s => /Relief sous la route/.test(s.innerText));
    rel?.setAttribute('data-capture', 'relief');
});
await capture('survol-agglomerations.jpg', await zone('[data-capture="relief"]', '.agglo-section', { hauteurMax: 462 }));

// 7. Dossier NOTAM (SOFIA) sur la route
await page.click('#notam-search').catch(() => {});
await sleep(15000);
await capture('dossier-notam.png', await zone('#notam-panel', '#notam-panel', { marge: 0, hauteurMax: 560 }));

// 8. Vérifications avant impression
await page.evaluate(() => import('./js/flight-planner-ui.js').then(m => { m.printFlightFile(); }));
await sleep(2500);
await capture('avant-impression.jpg', await zone('#navlog-confirm-modal .modal-content', '#navlog-confirm-modal .modal-content', { marge: 0, hauteurMax: 722 }));
await page.keyboard.press('Escape');
await page.evaluate(() => document.getElementById('navlog-confirm-modal')?.remove());

// 9. Graphique TAF et ligne Soleil
await page.click('#btn-fetch-taf');
await sleep(8000);
await capture('graphique-taf.jpg', await zone('#lbl-info', '#main-content', { x0: 265, x1: 1015 }));

// 10. Carte plein cadre : panneau Route et profil d'élévation
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
await page.evaluate(() => document.getElementById('regional-map-panel')?.scrollIntoView());
await sleep(1500);
await page.click('.map-fs-btn');
await sleep(9000);
await page.screenshot({ path: path.join(OUT, 'carte-navigation.jpg'), type: 'jpeg', quality: 88 });
console.log('✓ carte-navigation.jpg 1440×1000');

await browser.close();
