#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'sup-sia.json');
const PAGE = 'https://www.sia.aviation-civile.gouv.fr/documents/supaip/aip/id/6';
export function parseSupRows(html) {
    const items = [];
    const rows = html.match(/<tr class="tr_ligne_document[^"]*">[\s\S]*?<\/tr>/g) || [];
    for (const row of rows) {
        const url = (row.match(/href="([^"]*documents\/download\/f\/d\/(\d+)\/?)"/) || [])[1];
        if (!url) continue;
        const docId = (row.match(/documents\/download\/f\/d\/(\d+)/) || [])[1];
        const decode = (x) => x
            .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"')
            .replace(/&#39;|&rsquo;/g, "'").replace(/&eacute;/g, 'é').replace(/&egrave;/g, 'è')
            .replace(/&ecirc;/g, 'ê').replace(/&agrave;/g, 'à').replace(/&ccedil;/g, 'ç')
            .replace(/&laquo;/g, '«').replace(/&raquo;/g, '»')
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
            .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
            .replace(/&amp;/g, '&');
        let txt = decode(row)
            .replace(/<img[^>]*>/g, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const num = (txt.match(/\b(\d{2,4})\/(\d{4})\b/) || [])[0] || '';
        if (!num) continue;
        const validite = txt.match(/Valide du (\d{4}-\d{2}-\d{2})(?:\D{0,10}au (\d{4}-\d{2}-\d{2}))?/) || [];
        const start = validite[1] || null;
        const end = validite[2] || null;
        const subject = (txt.replace(num, '').split(/Valide du /)[0] || '').replace(/^[\s:–-]+/, '').trim();
        const vfr = /name="VFR"[^>]*checked/.test(row);
        const ifr = /name="IFR"[^>]*checked/.test(row);
        const airac = /name="AIRAC"[^>]*checked/.test(row);
        items.push({ num, subject, start, end, ifr, vfr, airac, url, docId });
    }
    items.sort((a, b) => {
        const [na, ya] = a.num.split('/').map(Number);
        const [nb, yb] = b.num.split('/').map(Number);
        return (yb - ya) || (nb - na);
    });
    return items;
}

async function main() {
    console.log('Récupération de la page SUP AIP MÉTROPOLE…');
    const res = await fetch(PAGE, {
        headers: { 'user-agent': 'metar-taf-visualiseur/1.0 (robot hebdo, préparation VFR)' },
        signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const html = await res.text();
    const items = parseSupRows(html);
    if (items.length < 20) {
        throw new Error(`page inattendue : ${items.length} Sup seulement (format changé ?)`);
    }
    const out = { generatedAt: new Date().toISOString(), count: items.length, items };
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(out));
    const vfr = items.filter(i => i.vfr).length;
    console.log(`OK : ${OUT} — ${items.length} Sup en vigueur (dont ${vfr} VFR, ${items.length - vfr} IFR seules)`);
}
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error('ÉCHEC :', e.message); process.exit(1); });
