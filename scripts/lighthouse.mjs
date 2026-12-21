#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CANAL_TEST_FREE, PAGES, SITE } from './seo-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (nom, defaut) => process.argv.find(a => a.startsWith(`--${nom}=`))?.slice(nom.length + 3) ?? defaut;
const CIBLE = arg('cible', 'prod');
const RUNS = Math.max(1, Number(arg('runs', '3')));
const SORTIE = path.resolve(ROOT, arg('sortie', 'lighthouse-rapport'));
const REFERENCE = arg('reference', '');
const SEULES = arg('pages', '').split(',').filter(Boolean);

const SEUILS = { seo: 95, performance: 90 };
const PAGE_APPLI = 'index.html';
const TOLERANCE = { performance: 5, seo: 2 };
// Les machines GitHub varient du simple au triple : le score de performance d'index.html suit leur puissance
// (benchmarkIndex). En dessous de ce rapport avec la machine de la référence, un recul de performance n'est pas
// concluant : alerte seule. Le SEO ne dépend pas de la machine, il reste comparé à chaque fois.
const BANC_RAPPORT_MIN = 0.85;

// Recul de performance jugé ou non selon la puissance des deux machines.
function comparaisonPerf(m, ref) {
    if (!ref?.banc || !m?.banc) return { concluant: false, raison: 'puissance de la machine de référence inconnue' };
    const rapport = m.banc / ref.banc;
    if (rapport < BANC_RAPPORT_MIN) {
        return { concluant: false, raison: `machine plus lente que celle de la référence (puissance ${Math.round(m.banc)} contre ${Math.round(ref.banc)})` };
    }
    return { concluant: true };
}

const CLI = path.join(ROOT, 'node_modules', 'lighthouse', 'cli', 'index.js');
if (!fs.existsSync(CLI)) {
    console.error('Lighthouse absent : npm install --no-save lighthouse@13.6.0');
    process.exit(2);
}
if (!['prod', 'test'].includes(CIBLE)) {
    console.error('--cible=prod ou --cible=test');
    process.exit(2);
}

const pages = PAGES.filter(p => !SEULES.length || SEULES.includes(p.file));
fs.mkdirSync(SORTIE, { recursive: true });

function mesurer(p, n) {
    const url = CIBLE === 'test' ? `${CANAL_TEST_FREE}${p.file === 'index.html' ? '' : p.file}` : p.loc;
    const fichier = path.join(SORTIE, `${p.file.replace(/\.html$/, '').replace('/', '-')}-${n}`);
    const args = [CLI, `${url}?lh=${Date.now()}`,
        '--output=json', '--output=html', `--output-path=${fichier}`,
        '--only-categories=performance,seo,accessibility,best-practices',
        '--chrome-flags=--headless=new --no-sandbox --disable-gpu',
        '--quiet'];
    if (CIBLE === 'test') args.push('--skip-audits=is-crawlable,canonical');
    try {
        execFileSync(process.execPath, args, { stdio: ['ignore', 'ignore', 'pipe'], timeout: 180000 });
    } catch (e) {
        console.log(`  ⚠ ${p.file} passage ${n} : ${String(e.stderr || e.message).trim().split('\n').pop()}`);
        return null;
    }
    const r = JSON.parse(fs.readFileSync(`${fichier}.report.json`, 'utf8'));
    fs.rmSync(`${fichier}.report.json`);
    const score = (c) => r.categories[c]?.score == null ? null : Math.round(r.categories[c].score * 100);
    const a = r.audits;
    return {
        rapport: `${path.basename(fichier)}.report.html`,
        performance: score('performance'),
        seo: score('seo'),
        accessibilite: score('accessibility'),
        bonnesPratiques: score('best-practices'),
        lcp: a['largest-contentful-paint']?.numericValue ?? null,
        cls: a['cumulative-layout-shift']?.numericValue ?? null,
        tbt: a['total-blocking-time']?.numericValue ?? null,
        // Puissance du processeur de la machine qui mesure (plus haut = plus rapide).
        banc: r.environment?.benchmarkIndex ?? null,
        echecsSeo: r.categories.seo?.auditRefs.filter(x => x.weight > 0 && a[x.id]?.score !== null && a[x.id]?.score < 1).map(x => x.id) ?? [],
    };
}

function mediane(mesures) {
    const ok = mesures.filter(Boolean).sort((x, y) => x.performance - y.performance);
    if (!ok.length) return null;
    const m = ok[Math.floor(ok.length / 2)];
    for (const f of ok) if (f !== m) fs.rmSync(path.join(SORTIE, f.rapport), { force: true });
    return m;
}

const lue = REFERENCE && fs.existsSync(REFERENCE) ? JSON.parse(fs.readFileSync(REFERENCE, 'utf8')) : null;
const reference = lue?.site === SITE ? lue : null;
const resultats = {};
const echecs = [];
const alertes = [];

for (const p of pages) {
    console.log(`${p.file} (${RUNS} passage${RUNS > 1 ? 's' : ''})…`);
    const m = mediane(Array.from({ length: RUNS }, (_, i) => mesurer(p, i + 1)));
    if (!m) { echecs.push(`${p.file} : aucune mesure n'a abouti`); continue; }
    resultats[p.file] = m;
    if (p.file === PAGE_APPLI) {
        for (const [c, s] of Object.entries(SEUILS)) if (m[c] < s) alertes.push(`${p.file} : ${c} ${m[c]} < ${s} (appli : alerte seule)`);
        const ref = CIBLE === 'prod' ? reference?.pages?.[p.file] : null;
        if (ref) {
            const perf = comparaisonPerf(m, ref);
            for (const [c, tol] of Object.entries(TOLERANCE)) {
                if (!(m[c] < ref[c] - tol)) continue;
                const msg = `${p.file} : régression ${c} ${ref[c]} → ${m[c]} (tolérance ${tol})`;
                if (c === 'performance' && !perf.concluant) alertes.push(`${msg}, non concluante : ${perf.raison}`);
                else echecs.push(msg);
            }
        }
    } else {
        for (const [c, s] of Object.entries(SEUILS)) if (m[c] < s) echecs.push(`${p.file} : ${c} ${m[c]} < ${s}`);
    }
}

const ms = (v) => v == null ? '—' : `${(v / 1000).toFixed(1)} s`;
const lignes = [
    `# Lighthouse mobile — ${CIBLE} — ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    '',
    `Médiane de ${RUNS} passage(s) par page. Seuils : SEO ≥ ${SEUILS.seo}, performance ≥ ${SEUILS.performance} (bloquants sauf sur ${PAGE_APPLI}, jugé sur sa régression).`,
    '',
    `Puissance de la machine (${PAGE_APPLI}) : ${resultats[PAGE_APPLI]?.banc ? Math.round(resultats[PAGE_APPLI].banc) : '—'}`
        + (CIBLE === 'prod' ? `, référence : ${reference?.pages?.[PAGE_APPLI]?.banc ? Math.round(reference.pages[PAGE_APPLI].banc) : 'inconnue'}` : '')
        + ` (recul de performance jugé si la machine garde au moins ${Math.round(BANC_RAPPORT_MIN * 100)} % de la puissance de référence).`,
    '',
    '| Page | Perf | SEO | Accessibilité | Bonnes pratiques | LCP | CLS | TBT |',
    '|---|---|---|---|---|---|---|---|',
];
for (const [file, m] of Object.entries(resultats)) {
    const ref = reference?.pages?.[file];
    const delta = (c) => ref && CIBLE === 'prod' && ref[c] !== m[c] ? ` (${m[c] > ref[c] ? '+' : ''}${m[c] - ref[c]})` : '';
    lignes.push(`| ${file} | ${m.performance}${delta('performance')} | ${m.seo}${delta('seo')} | ${m.accessibilite} | ${m.bonnesPratiques} | ${ms(m.lcp)} | ${m.cls == null ? '—' : m.cls.toFixed(3)} | ${m.tbt == null ? '—' : Math.round(m.tbt) + ' ms'} |`);
}
const seoKo = Object.entries(resultats).filter(([, m]) => m.echecsSeo.length);
if (seoKo.length) {
    lignes.push('', '## Contrôles SEO en échec', '');
    for (const [file, m] of seoKo) lignes.push(`- ${file} : ${m.echecsSeo.join(', ')}`);
}
if (alertes.length) lignes.push('', '## Alertes', '', ...alertes.map(a => `- ${a}`));
if (echecs.length) lignes.push('', '## Échecs', '', ...echecs.map(e => `- ${e}`));
lignes.push('', echecs.length ? `**Résultat : ${echecs.length} échec(s).**` : '**Résultat : seuils respectés.**', '');
const rapport = lignes.join('\n');
fs.writeFileSync(path.join(SORTIE, 'rapport.md'), rapport);
fs.writeFileSync(path.join(SORTIE, 'reference.json'), JSON.stringify({
    date: new Date().toISOString(),
    cible: CIBLE,
    site: SITE,
    pages: Object.fromEntries(Object.entries(resultats).map(([f, m]) => [f, { performance: m.performance, seo: m.seo, accessibilite: m.accessibilite, lcp: m.lcp, cls: m.cls, tbt: m.tbt, banc: m.banc }])),
}, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, rapport + '\n');
console.log('\n' + rapport);
process.exit(echecs.length ? 1 : 0);
