#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PAGES } from './seo-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function derniereModif(file) {
    try {
        const date = execFileSync('git', ['log', '-1', '--format=%cs', '--invert-grep', '--grep=^\\[deploy\\]', '--', file],
            { cwd: ROOT, encoding: 'utf8' }).trim();
        if (date) return date;
    } catch { }
    return fs.statSync(path.join(ROOT, file)).mtime.toISOString().slice(0, 10);
}

export function genererSitemap() {
    const urls = PAGES.map(p => [
        '  <url>',
        `    <loc>${p.loc}</loc>`,
        `    <lastmod>${derniereModif(p.file)}</lastmod>`,
        `    <changefreq>${p.changefreq}</changefreq>`,
        `    <priority>${p.priority}</priority>`,
        '  </url>',
    ].join('\n'));
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

export function ecrireSitemap() {
    const cible = path.join(ROOT, 'sitemap.xml');
    const neuf = genererSitemap();
    const ancien = fs.existsSync(cible) ? fs.readFileSync(cible, 'utf8').replace(/\r\n/g, '\n') : '';
    if (ancien === neuf) return false;
    fs.writeFileSync(cible, neuf);
    return true;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (process.argv.includes('--check')) {
        const ancien = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8').replace(/\r\n/g, '\n');
        const aJour = ancien === genererSitemap();
        console.log(aJour ? 'sitemap.xml à jour' : 'sitemap.xml à régénérer : node scripts/sitemap.mjs');
        process.exit(aJour ? 0 : 1);
    }
    console.log(ecrireSitemap() ? 'sitemap.xml régénéré' : 'sitemap.xml déjà à jour');
}
