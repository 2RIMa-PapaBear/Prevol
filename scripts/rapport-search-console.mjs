#!/usr/bin/env node
import { createSign } from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CANAL_TEST_FREE, PAGES, SITE } from './seo-pages.mjs';

export const PROPRIETE = 'sc-domain:prevol-vfr.fr';
export const PROPRIETE_FREE = 'https://papabear56.pages-perso.free.fr/';
const JOUR = 86400000;
const DECALAGE = 3;

export const THEMES = [
    { nom: 'Prévol (marque)', termes: ['prevol'] },
    { nom: 'Briefing VFR', termes: ['briefing'] },
    { nom: 'METAR', termes: ['metar'] },
    { nom: 'TAF', termes: ['taf'] },
    { nom: 'Fenêtre VFR', termes: ['fenetre'] },
    { nom: 'Log de nav', termes: ['log de nav', 'lognav', 'log nav'] },
];

const sansAccent = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const jour = (d) => d.toISOString().slice(0, 10);

export function periodes(aujourdhui) {
    const fin = new Date(Date.UTC(aujourdhui.getUTCFullYear(), aujourdhui.getUTCMonth(), aujourdhui.getUTCDate()) - DECALAGE * JOUR);
    const decaler = (n) => jour(new Date(fin - n * JOUR));
    return {
        actuelle: { debut: decaler(6), fin: decaler(0) },
        precedente: { debut: decaler(13), fin: decaler(7) },
    };
}

function jwt(cle, maintenant) {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const iat = Math.floor(maintenant / 1000);
    const corps = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
        iss: cle.client_email,
        scope: 'https://www.googleapis.com/auth/webmasters.readonly',
        aud: 'https://oauth2.googleapis.com/token',
        iat,
        exp: iat + 3600,
    })}`;
    const signature = createSign('RSA-SHA256').update(corps).sign(cle.private_key, 'base64url');
    return `${corps}.${signature}`;
}

async function jeton(cle) {
    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt(cle, Date.now()) }),
    });
    if (!res.ok) throw new Error(`Connexion Google refusée (HTTP ${res.status}) : ${(await res.text()).slice(0, 200)}`);
    return (await res.json()).access_token;
}

async function interroger(acces, propriete, periode, dimensions, rowLimit = 1000, filtres = null) {
    const url = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(propriete)}/searchAnalytics/query`;
    const corps = { startDate: periode.debut, endDate: periode.fin, dimensions, rowLimit };
    if (filtres) corps.dimensionFilterGroups = [{ filters: filtres }];
    const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${acces}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(corps),
    });
    if (!res.ok) throw new Error(`Search Console refusée (HTTP ${res.status}) : ${(await res.text()).slice(0, 200)}`);
    return (await res.json()).rows || [];
}

// Canal test : robots.txt ne peut porter « Disallow: /test/ » qu'une fois /test/ sorti de l'index, sinon
// Google ne relit plus le noindex de ces pages et les garde. Le rapport prévient quand le moment est venu.
export const CANAL_TEST = CANAL_TEST_FREE;
export const JOURS_SANS_TEST = 28;

export const corpsInspection = (url, site = PROPRIETE_FREE) => ({ inspectionUrl: url, siteUrl: site, languageCode: 'fr' });

export const PAGES_INSPECTEES = [...PAGES.map(p => p.loc), `${SITE}meteo/`, `${SITE}en/meteo/`];
export const FICHES_INSPECTEES = ['meteo/', 'en/meteo/'].flatMap(d => ['LFPN', 'LFRN', 'LFBD', 'LFLY', 'LFAB'].map(c => `${SITE}${d}${c}`));
export const ANCIENNES_INSPECTEES = [PROPRIETE_FREE, `${PROPRIETE_FREE}accueil.html`, `${PROPRIETE_FREE}guide-metar.html`];

const indexee = (r) => !!r && ['PASS', 'PARTIAL'].includes(r.verdict);
const etatTexte = (r) => r ? (r.coverageState || r.verdict || 'état inconnu') : 'inspection indisponible';
const visite = (r) => r?.lastCrawlTime ? r.lastCrawlTime.slice(0, 10) : 'jamais';
const domaine = (url) => /prevol-vfr\.fr/i.test(url || '') ? 'prevol-vfr.fr' : 'Free';

export function lignesIndexation(pages, anciennes = [], fiches = []) {
    if (!pages.length && !anciennes.length && !fiches.length) return [];
    const L = ['## Indexation des pages', ''];
    if (pages.length) {
        const vues = pages.filter(x => x.resultat);
        const ok = pages.filter(x => indexee(x.resultat));
        L.push(`Inspection Google du jour : ${ok.length} page${ok.length > 1 ? 's' : ''} indexée${ok.length > 1 ? 's' : ''} sur ${pages.length}${vues.length < pages.length ? ` (${pages.length - vues.length} inspection${pages.length - vues.length > 1 ? 's' : ''} indisponible${pages.length - vues.length > 1 ? 's' : ''})` : ''}.`, '');
        const reste = pages.filter(x => !indexee(x.resultat));
        if (!reste.length) L.push('Toutes les pages publiques sont indexées.', '');
        else {
            L.push('| Page pas encore indexée | État dans Google | Dernière visite de Google |', '|---|---|---|');
            for (const x of reste) L.push(`| ${chemin(x.url)} | ${etatTexte(x.resultat).replace(/\|/g, '/')} | ${x.resultat ? visite(x.resultat) : '—'} |`);
            L.push('');
        }
    }
    if (fiches.length) {
        L.push(`Fiches météo (échantillon) : ${fiches.filter(x => indexee(x.resultat)).length} sur ${fiches.length} dans Google.`, '');
        for (const x of fiches) L.push(`- ${chemin(x.url)} : ${etatTexte(x.resultat)}${x.resultat ? `, dernière visite ${visite(x.resultat)}` : ''}.`);
        L.push('');
    }
    if (anciennes.length) {
        L.push('Bascule de l’ancienne adresse (Free) : Google doit y voir une redirection et retenir prevol-vfr.fr comme page canonique.', '');
        for (const x of anciennes) {
            const r = x.resultat;
            const canon = r?.googleCanonical ? `, canonique retenue par Google : ${chemin(r.googleCanonical)} (${domaine(r.googleCanonical)})` : '';
            L.push(`- ${chemin(x.url)} : ${etatTexte(r)}${r ? `, dernière visite ${visite(r)}` : ''}${canon}.`);
        }
        L.push('');
    }
    return L;
}

export async function inspecter(acces, url, site = PROPRIETE_FREE, f = fetch) {
    const res = await f('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${acces}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(corpsInspection(url, site)),
    });
    if (!res.ok) throw new Error(`inspection refusée (HTTP ${res.status})`);
    return (await res.json()).inspectionResult?.indexStatusResult || null;
}

// pagesTest : lignes « page » de /test/ sur JOURS_SANS_TEST jours ; inspection : indexStatusResult de /test/
// (null si indisponible) ; robots : contenu de robots.txt.
export function etatCanalTest({ pagesTest, inspection, robots }) {
    if (/^\s*Disallow:\s*\/test\/\s*$/mi.test(robots || '')) return { pret: false, deja: true, lignes: [] };
    const impressions = pagesTest.reduce((s, l) => s + l.impressions, 0);
    // verdict PASS (indexée) ou PARTIAL (indexée avec réserves) ; NEUTRAL ou FAIL : hors de l'index.
    const indexee = inspection ? ['PASS', 'PARTIAL'].includes(inspection.verdict) : null;
    const pret = impressions === 0 && indexee === false;
    const lignes = [
        `- Pages /test/ affichées dans Google sur ${JOURS_SANS_TEST} jours : ${pagesTest.length} (${entier(impressions)} impressions).`,
        inspection
            ? `- Inspection de ${chemin(CANAL_TEST)} : ${inspection.coverageState || inspection.verdict || 'état inconnu'}${inspection.lastCrawlTime ? `, dernière visite ${inspection.lastCrawlTime.slice(0, 10)}` : ''}.`
            : `- Inspection de ${chemin(CANAL_TEST)} indisponible cette semaine.`,
        pret
            ? '- **C’est le moment** : ajouter `Disallow: /test/` dans robots.txt puis déployer la prod.'
            : '- Pas encore : attendre que /test/ ne soit plus affiché ni indexé avant d’ajouter `Disallow: /test/`.',
    ];
    if (pagesTest.length) lignes.push(...pagesTest.slice(0, 5).map(l => `  - ${chemin(l.keys[0])} : ${entier(l.impressions)} impressions`));
    return { pret, deja: false, lignes };
}

export async function inspecterTout(acces, urls, site, f = fetch, avertir = console.warn) {
    const sortie = [];
    for (const url of urls) {
        let resultat = null;
        try { resultat = await inspecter(acces, url, site, f); } catch (e) { avertir(`Inspection de ${chemin(url)} : ${e.message}`); }
        sortie.push({ url, resultat });
    }
    return sortie;
}

const vide = { clicks: 0, impressions: 0, ctr: 0, position: 0 };

function cumul(lignes) {
    const clicks = lignes.reduce((s, l) => s + l.clicks, 0);
    const impressions = lignes.reduce((s, l) => s + l.impressions, 0);
    const position = impressions ? lignes.reduce((s, l) => s + l.position * l.impressions, 0) / impressions : 0;
    return { clicks, impressions, ctr: impressions ? clicks / impressions : 0, position };
}

export function parTheme(requetes) {
    return THEMES.map(t => ({
        nom: t.nom,
        ...cumul(requetes.filter(r => t.termes.some(m => sansAccent(r.keys[0]).includes(m)))),
    }));
}

const entier = (n) => Math.round(n).toLocaleString('fr-FR').replace(/ | /g, ' ');
const pourcent = (n) => `${(n * 100).toFixed(1).replace('.', ',')} %`;
const pos = (n) => (n ? n.toFixed(1).replace('.', ',') : '—');

function ecart(a, b, sens = 1) {
    if (!b) return a ? '(nouveau)' : '';
    const d = a - b;
    if (Math.abs(d) < 1e-9) return '(=)';
    const fleche = d * sens > 0 ? '▲' : '▼';
    return `(${fleche} ${d > 0 ? '+' : ''}${Number.isInteger(d) ? entier(d) : d.toFixed(1).replace('.', ',')})`;
}

export const chemin = (url) => url.replace(/^https?:\/\/(?:www\.)?(?:prevol-vfr\.fr|papabear56\.(?:pages-perso\.)?free\.fr)\//i, '/');

export function lignesAncienne(ancienne) {
    if (!ancienne || !(ancienne.actuelle.impressions || ancienne.precedente.impressions)) return [];
    const a = ancienne.actuelle, b = ancienne.precedente;
    return [
        '## Ancienne adresse (Free)',
        '',
        'Visites arrivées par papabear56.pages-perso.free.fr, qui renvoie les nouveaux visiteurs vers prevol-vfr.fr. Elles baissent à mesure que Google remplace l’ancienne adresse.',
        '',
        '| Indicateur | Cette semaine | Semaine précédente |',
        '|---|---|---|',
        `| Clics | ${entier(a.clicks)} ${ecart(a.clicks, b.clicks)} | ${entier(b.clicks)} |`,
        `| Impressions | ${entier(a.impressions)} ${ecart(a.impressions, b.impressions)} | ${entier(b.impressions)} |`,
        '',
    ];
}

export function construireRapport({ periodes: p, totaux, requetes, pages, canalTest = null, ancienne = null, indexation = null }) {
    const a = totaux.actuelle, b = totaux.precedente;
    const avant = new Map(requetes.precedente.map(r => [r.keys[0], r]));
    const pagesAvant = new Map(pages.precedente.map(r => [r.keys[0], r]));
    const themesA = parTheme(requetes.actuelle), themesB = parTheme(requetes.precedente);
    const L = [
        `# Rapport Search Console — semaine du ${p.actuelle.debut} au ${p.actuelle.fin}`,
        '',
        `Comparaison avec la semaine du ${p.precedente.debut} au ${p.precedente.fin}. Les données Google ont environ ${DECALAGE} jours de retard.`,
        '',
        ...(canalTest?.pret ? ['## À faire : robots.txt', '', ...canalTest.lignes, ''] : []),
        '## Vue d’ensemble',
        '',
        '| Indicateur | Cette semaine | Semaine précédente |',
        '|---|---|---|',
        `| Clics | ${entier(a.clicks)} ${ecart(a.clicks, b.clicks)} | ${entier(b.clicks)} |`,
        `| Impressions | ${entier(a.impressions)} ${ecart(a.impressions, b.impressions)} | ${entier(b.impressions)} |`,
        `| Taux de clic | ${pourcent(a.ctr)} | ${pourcent(b.ctr)} |`,
        `| Position moyenne | ${pos(a.position)} ${b.position ? ecart(a.position, b.position, -1) : ''} | ${pos(b.position)} |`,
        '',
        ...lignesIndexation(indexation?.pages || [], indexation?.anciennes || [], indexation?.fiches || []),
        ...lignesAncienne(ancienne),
        '## Thèmes suivis',
        '',
        'Requêtes qui contiennent le thème, toutes formulations confondues. Une position plus petite est meilleure.',
        '',
        '| Thème | Clics | Impressions | Position |',
        '|---|---|---|---|',
        ...themesA.map((t, i) => `| ${t.nom} | ${entier(t.clicks)} ${ecart(t.clicks, themesB[i].clicks)} | ${entier(t.impressions)} ${ecart(t.impressions, themesB[i].impressions)} | ${pos(t.position)} ${themesB[i].position && t.position ? ecart(t.position, themesB[i].position, -1) : ''} |`),
        '',
        '## Requêtes principales',
        '',
    ];
    const top = [...requetes.actuelle].sort((x, y) => y.clicks - x.clicks || y.impressions - x.impressions).slice(0, 20);
    if (!top.length) L.push('Aucune requête sur la période.');
    else {
        L.push('| Requête | Clics | Impressions | Position |', '|---|---|---|---|');
        for (const r of top) {
            const v = avant.get(r.keys[0]) || vide;
            L.push(`| ${r.keys[0].replace(/\|/g, '/')} | ${entier(r.clicks)} ${ecart(r.clicks, v.clicks)} | ${entier(r.impressions)} | ${pos(r.position)} ${v.position ? ecart(r.position, v.position, -1) : '(nouveau)'} |`);
        }
    }
    L.push('', '## Pages', '');
    const topPages = [...pages.actuelle].sort((x, y) => y.clicks - x.clicks || y.impressions - x.impressions).slice(0, 15);
    if (!topPages.length) L.push('Aucune page affichée sur la période.');
    else {
        L.push('| Page | Clics | Impressions | Position |', '|---|---|---|---|');
        for (const r of topPages) {
            const v = pagesAvant.get(r.keys[0]) || vide;
            L.push(`| ${chemin(r.keys[0])} | ${entier(r.clicks)} ${ecart(r.clicks, v.clicks)} | ${entier(r.impressions)} ${ecart(r.impressions, v.impressions)} | ${pos(r.position)} |`);
        }
    }
    const montantes = requetes.actuelle
        .filter(r => r.impressions >= 5 && (!avant.has(r.keys[0]) || avant.get(r.keys[0]).position - r.position >= 3))
        .sort((x, y) => y.impressions - x.impressions)
        .slice(0, 10);
    if (montantes.length) {
        L.push('', '## Requêtes nouvelles ou en forte progression', '', '| Requête | Impressions | Position |', '|---|---|---|');
        for (const r of montantes) {
            const v = avant.get(r.keys[0]);
            L.push(`| ${r.keys[0].replace(/\|/g, '/')} | ${entier(r.impressions)} | ${pos(r.position)} ${v ? `(était ${pos(v.position)})` : '(nouvelle)'} |`);
        }
    }
    if (canalTest && !canalTest.pret && !canalTest.deja) L.push('', '## Canal test et robots.txt', '', ...canalTest.lignes);
    return L.join('\n') + '\n';
}

async function principal() {
    const brut = process.env.GSC_CLE_SERVICE;
    if (!brut) { console.error('Secret GSC_CLE_SERVICE absent : clé du compte de service introuvable.'); process.exit(2); }
    const cle = JSON.parse(brut);
    const sortie = process.argv.find(a => a.startsWith('--sortie='))?.slice(9);
    const p = periodes(new Date(process.env.RAPPORT_DATE || Date.now()));
    const acces = await jeton(cle);
    const [ta, tb, ra, rb, pa, pb] = await Promise.all([
        interroger(acces, PROPRIETE, p.actuelle, []),
        interroger(acces, PROPRIETE, p.precedente, []),
        interroger(acces, PROPRIETE, p.actuelle, ['query']),
        interroger(acces, PROPRIETE, p.precedente, ['query']),
        interroger(acces, PROPRIETE, p.actuelle, ['page']),
        interroger(acces, PROPRIETE, p.precedente, ['page']),
    ]);
    let ancienne = null;
    try {
        const [fa, fb] = await Promise.all([
            interroger(acces, PROPRIETE_FREE, p.actuelle, []),
            interroger(acces, PROPRIETE_FREE, p.precedente, []),
        ]);
        ancienne = { actuelle: fa[0] || vide, precedente: fb[0] || vide };
    } catch (e) { console.warn(`Ancienne adresse : ${e.message}`); }
    const longue = { debut: jour(new Date(Date.parse(p.actuelle.fin) - (JOURS_SANS_TEST - 1) * JOUR)), fin: p.actuelle.fin };
    const pagesTest = await interroger(acces, PROPRIETE_FREE, longue, ['page'], 1000, [{ dimension: 'page', operator: 'contains', expression: '/test/' }]);
    let inspection = null;
    try { inspection = await inspecter(acces, CANAL_TEST); } catch (e) { console.warn(`Canal test : ${e.message}`); }
    const indexation = {
        pages: await inspecterTout(acces, PAGES_INSPECTEES, PROPRIETE),
        fiches: await inspecterTout(acces, FICHES_INSPECTEES, PROPRIETE),
        anciennes: await inspecterTout(acces, ANCIENNES_INSPECTEES, PROPRIETE_FREE),
    };
    let robots = '';
    try { robots = fs.readFileSync(new URL('../robots.txt', import.meta.url), 'utf8'); } catch { }
    const md = construireRapport({
        periodes: p,
        totaux: { actuelle: ta[0] || vide, precedente: tb[0] || vide },
        requetes: { actuelle: ra, precedente: rb },
        pages: { actuelle: pa, precedente: pb },
        canalTest: etatCanalTest({ pagesTest, inspection, robots }),
        ancienne,
        indexation,
    });
    if (sortie) fs.writeFileSync(sortie, md);
    console.log(md);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
    principal().catch(e => { console.error(e.message); process.exit(1); });
}
