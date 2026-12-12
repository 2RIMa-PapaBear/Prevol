import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Cœurs des parcs nationaux de métropole (contours INPN via l'API Carto de l'IGN, module Nature) et hauteur
// minimale de survol motorisé fixée par leur décret : 1 000 m au-dessus du sol, sauf autorisation du directeur.
// Réunion (règles par secteur), Guyane et Guadeloupe (non vérifiés) sont écartés.
// Usage : node scripts/fetch-parcs-nationaux.mjs [--src=fichier.geojson]
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'parcs-nationaux.json');
const API = 'https://apicarto.ign.fr/api/nature/pn?_limit=100';

// id_mnhn → source de la règle des 1 000 m (décret de création ou de réglementation du parc).
export const COEURS = {
    FR3300001: 'Vanoise — décret de 2009 (texte à vérifier)',
    FR3300002: 'Port-Cros — décret n° 2009-449 du 22/04/2009, art. 15-2',
    FR3300003: 'Pyrénées — décret du 15/04/2009',
    FR3300004: 'Cévennes — décret n° 2009-1677 du 29/12/2009',
    FR3300005: 'Écrins — décret de 2009',
    FR3300006: 'Mercantour — décret de 2009',
    FR3300010: 'Calanques — décret n° 2012-507 du 18/04/2012',
    FR3300011: 'Forêts — décret n° 2019-1132 du 06/11/2019',
};
export const HAUTEUR_M = 1000;
const TOL_M = 60;

// Douglas-Peucker en mètres (projection locale équirectangulaire).
export function _simplifier(ring, tolM) {
    if (ring.length <= 4) return ring;
    const lat0 = ring[0][1] * Math.PI / 180;
    const kx = 111320 * Math.cos(lat0), ky = 110574;
    const p = ring.map(([lon, lat]) => [lon * kx, lat * ky]);
    const keep = new Uint8Array(ring.length);
    keep[0] = keep[ring.length - 1] = 1;
    const pile = [[0, ring.length - 1]];
    while (pile.length) {
        const [a, b] = pile.pop();
        const [ax, ay] = p[a], [bx, by] = p[b];
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        let dmax = -1, imax = -1;
        for (let i = a + 1; i < b; i++) {
            const t = l2 ? Math.max(0, Math.min(1, ((p[i][0] - ax) * dx + (p[i][1] - ay) * dy) / l2)) : 0;
            const d = Math.hypot(p[i][0] - (ax + t * dx), p[i][1] - (ay + t * dy));
            if (d > dmax) { dmax = d; imax = i; }
        }
        if (dmax > tolM) { keep[imax] = 1; pile.push([a, imax], [imax, b]); }
    }
    return ring.filter((_, i) => keep[i]);
}

export function construire(geojson) {
    const items = [];
    for (const f of geojson?.features || []) {
        const id = f?.properties?.id_mnhn;
        if (!COEURS[id] || f.geometry?.type !== 'MultiPolygon') continue;
        let s = 90, w = 180, n = -90, e = -180;
        const polygones = f.geometry.coordinates.map(poly => poly.map(ring => {
            const r = _simplifier(ring, TOL_M).map(([lon, lat]) => {
                s = Math.min(s, lat); n = Math.max(n, lat); w = Math.min(w, lon); e = Math.max(e, lon);
                return [Math.round(lat * 1e4) / 1e4, Math.round(lon * 1e4) / 1e4];
            });
            return r;
        }).filter(r => r.length >= 4)).filter(poly => poly.length);
        items.push({
            id, nom: f.properties.nom, hauteurM: HAUTEUR_M, source: COEURS[id],
            url: f.properties.url || `https://inpn.mnhn.fr/espace/protege/${id}`,
            bbox: [s, w, n, e].map(v => Math.round(v * 1e4) / 1e4), polygones,
        });
    }
    items.sort((a, b) => a.id.localeCompare(b.id));
    return { generatedAt: new Date().toISOString(), source: 'INPN via API Carto IGN (module Nature)', items };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const src = process.argv.find(a => a.startsWith('--src='));
    const geojson = src
        ? JSON.parse(fs.readFileSync(src.slice(6), 'utf8'))
        : await (await fetch(API, { signal: AbortSignal.timeout(180000) })).json();
    const data = construire(geojson);
    const manquants = Object.keys(COEURS).filter(id => !data.items.some(i => i.id === id));
    if (manquants.length) { console.error('Cœurs absents de la source :', manquants.join(', ')); process.exit(1); }
    fs.writeFileSync(OUT, JSON.stringify(data) + '\n');
    const pts = data.items.reduce((t, i) => t + i.polygones.flat().reduce((u, r) => u + r.length, 0), 0);
    console.log(`${data.items.length} cœurs de parcs nationaux, ${pts} sommets → data/parcs-nationaux.json (${Math.round(fs.statSync(OUT).size / 1024)} ko)`);
}
