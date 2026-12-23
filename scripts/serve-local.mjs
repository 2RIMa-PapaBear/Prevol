#!/usr/bin/env node
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2]) || Number(process.env.PORT) || 8690;
const HOTE = '127.0.0.1';

const DOSSIERS_PRIVES = new Set(['node_modules', 'sauvegardes-sync', 'docs', 'telechargement airac']);

export function cheminInterdit(rel) {
    const segs = rel.toLowerCase().split(/[\\/]+/).filter(Boolean);
    return segs.some(s => s.startsWith('.') || /[:~]|[. ]$/.test(s))
        || /^deploy\.(config|state)\.json$/i.test(segs[segs.length - 1] || '')
        || DOSSIERS_PRIVES.has(segs[0]);
}

export function hoteAutorise(hote) {
    return /^(?:127\.0\.0\.1|\[::1\]|(?:[a-z0-9-]+\.)*localhost)(?::\d+)?$/i.test(hote || '');
}

// Origines appelées seulement sur le poste de développement, avec les clés de js/config.local.js
// (openAIP direct, corsproxy.io). La CSP d'index.html, celle de la prod, ne les autorise pas.
export const ORIGINES_DEV = ['https://api.core.openaip.net', 'https://corsproxy.io'];

export function cspDev(html) {
    return html.replace(/(connect-src [^;"]*)/, (m) => `${m} ${ORIGINES_DEV.filter(o => !m.includes(o)).join(' ')}`.trimEnd());
}

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
    '.pdf': 'application/pdf', '.woff2': 'font/woff2', '.woff': 'font/woff',
    '.ttf': 'font/ttf', '.otf': 'font/otf', '.kmz': 'application/vnd.google-earth.kmz',
    '.gpx': 'application/gpx+xml', '.txt': 'text/plain; charset=utf-8',
};

export const server = http.createServer(async (req, res) => {
    try {
        if (!hoteAutorise(req.headers.host)) { res.writeHead(403); return res.end(); }
        let p = decodeURIComponent(new URL(req.url, `http://localhost:${PORT}`).pathname);
        if (p.endsWith('/')) p += 'index.html';
        const file = path.normalize(path.join(ROOT, p));
        const rel = path.relative(ROOT, file);
        if (rel.startsWith('..') || path.isAbsolute(rel) || cheminInterdit(rel)) { res.writeHead(403); return res.end(); }
        let data = await readFile(file);
        if (path.extname(file).toLowerCase() === '.html') data = cspDev(data.toString('utf8'));
        res.writeHead(200, {
            'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
            'Cache-Control': 'no-store',
        });
        res.end(data);
    } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 — introuvable (serveur de recette local)');
    }
});

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
    server.listen(PORT, HOTE, () => {
        console.log(`Serveur TEST local : http://localhost:${PORT}/  (racine : ${ROOT}, écoute ${HOTE} uniquement)`);
    });
}
