#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };

export function ldaFromSiaXml(xml) {
    const out = {};
    const s = xml.indexOf('<RwyS>');
    const e = xml.indexOf('</RwyS>', s);
    if (s < 0 || e < 0) return out;
    const seg = xml.slice(s, e);
    const re = /<Rwy pk="[^"]*" lk="\[LF\]\[(..)\]\[([^\]]*)\]">([\s\S]*?)(?=<Rwy pk=|$)/g;
    let m;
    while ((m = re.exec(seg))) {
        const icao = 'LF' + m[1];
        const [n1, n2] = m[2].split('/');
        const body = m[3];
        const t = (tag) => (body.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [])[1]?.trim() ?? null;
        const a = out[icao] ??= {};
        if (n1 && num(t('Lda1')) != null) (a[n1] ??= {}).lda = num(t('Lda1'));
        if (n2 && num(t('Lda2')) != null) (a[n2] ??= {}).lda = num(t('Lda2'));
    }
    return out;
}

const _strip = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#\d+;/g, ' ').replace(/\s+/g, ' ').trim();

export function declaredFromEaipHtml(html) {
    const i = html.search(/AD-2\.13"/);
    if (i < 0) return {};
    const j = html.indexOf('AD-2.14"', i);
    const seg = html.slice(i, j > i ? j : i + 20000);
    const out = {};
    for (const row of seg.match(/<tr[\s\S]*?<\/tr>/g) || []) {
        const cells = (row.match(/<td[\s\S]*?<\/td>/g) || []).map(_strip);
        if (cells.length < 5) continue;
        const id = cells[0].replace(/\s+/g, '');
        if (!/^\d{2}[LRC]?$/.test(id)) continue;
        const [tora, toda, asda, lda] = cells.slice(1, 5).map(num);
        if ([tora, toda, asda, lda].every(v => v == null)) continue;
        out[id] = { tora, toda, asda, lda };
    }
    return out;
}

export function mergeDeclared(runways, ldaXml, eaipByIcao) {
    let n = 0;
    for (const [icao, list] of Object.entries(runways)) {
        for (const r of list) {
            for (const thr of [r.t1, r.t2]) {
                if (!thr?.id) continue;
                const ea = eaipByIcao?.[icao]?.[thr.id] || null;
                const lx = ldaXml?.[icao]?.[thr.id] || null;
                const dd = {
                    tora: ea?.tora ?? null,
                    toda: ea?.toda ?? null,
                    asda: ea?.asda ?? null,
                    lda: ea?.lda ?? lx?.lda ?? null,
                };
                if (Object.values(dd).some(v => v != null)) { thr.dd = dd; n++; }
                else delete thr.dd;
            }
        }
    }
    return n;
}

function _main() {
    const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=').map(decodeURIComponent)));
    if (!args.xml) {
        console.error('Usage : node scripts/fetch-declared-distances.mjs --xml=<XML_SIA_date.xml> [--eaip=<dossier html/eAIP>]');
        process.exit(1);
    }
    const xml = fs.readFileSync(args.xml, 'latin1');
    const ldaXml = ldaFromSiaXml(xml);
    const eaip = {};
    if (args.eaip && fs.existsSync(args.eaip)) {
        for (const f of fs.readdirSync(args.eaip)) {
            const m = f.match(/^FR-AD-2\.(LF[A-Z]{2})-fr-FR\.html$/);
            if (!m) continue;
            const dd = declaredFromEaipHtml(fs.readFileSync(path.join(args.eaip, f), 'utf8'));
            if (Object.keys(dd).length) eaip[m[1]] = dd;
        }
    }
    const file = path.join(ROOT, 'data', 'sia-runways.json');
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const n = mergeDeclared(j.items, ldaXml, eaip);
    fs.writeFileSync(file, JSON.stringify(j));
    console.log(`distances déclarées : ${n} seuils (eAIP AD 2.13 : ${Object.keys(eaip).length} terrains) → data/sia-runways.json`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) _main();
