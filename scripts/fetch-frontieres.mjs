import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Frontières nationales publiées par le SIA (export AIXM 4.5, <Gbr>) → data/frontieres.json, lu par js/frontieres.js
// pour dire qu'une nav franchit une frontière, donc exige un plan de vol (SERA.4001 b) 6), AIP France ENR 1.10).
// Seules les frontières terrestres dont les deux pays sont connus sont gardées : côtes, réserves et zones
// réglementées partagent le même élément <Gbr> mais ne sont pas des frontières d'État.
// Usage : npm run frontieres (dernier export AIXM de « telechargement AIRAC/ »), ou --aixm=<fichier>.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'frontieres.json');

// Nom SIA de la frontière → codes ISO des deux pays.
export const FRONTIERES = {
    BELGIUM_FRANCE: ['BE', 'FR'],
    FRANCE_LUXEMBOURG: ['FR', 'LU'],
    FRANCE_GERMANY: ['FR', 'DE'],
    FRANCE_SWITZERLAND: ['FR', 'CH'],
    FRANCE_ITALY: ['FR', 'IT'],
    FRANCE_SPAIN_EAST: ['FR', 'ES'],
    FRANCE_SPAIN_WEST: ['FR', 'ES'],
    ANDORRA_FRANCE: ['AD', 'FR'],
    BELGIUM_LUXEMBOURG: ['BE', 'LU'],
    GERMANY_LUXEMBOURG: ['DE', 'LU'],
    GERMANY_SWITZERLAND: ['DE', 'CH'],
    ANDORRA_SPAIN: ['AD', 'ES'],
    'LI-LS': ['IT', 'CH'],
    'ST:ED-EH': ['DE', 'NL'],
};

const dms = (s) => {
    const m = /^(\d{2,3})(\d{2})(\d{2}(?:\.\d+)?)([NSEW])$/.exec(s || '');
    if (!m) return null;
    const v = Number(m[1]) + Number(m[2]) / 60 + Number(m[3]) / 3600;
    return m[4] === 'S' || m[4] === 'W' ? -v : v;
};

// Douglas-Peucker en mètres (plan local) : un tracé allégé reste à moins de `tolM` du tracé publié.
export function simplifier(pts, tolM = 30) {
    if (pts.length < 3) return pts;
    const k = 111320 * Math.cos(pts[0][0] * Math.PI / 180);
    const xy = pts.map(([la, lo]) => [lo * k, la * 110540]);
    const garde = new Uint8Array(pts.length);
    garde[0] = garde[pts.length - 1] = 1;
    const pile = [[0, pts.length - 1]];
    while (pile.length) {
        const [a, b] = pile.pop();
        const [ax, ay] = xy[a], [bx, by] = xy[b];
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        let max = -1, idx = -1;
        for (let i = a + 1; i < b; i++) {
            const [px, py] = xy[i];
            const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
            const d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
            if (d > max) { max = d; idx = i; }
        }
        if (max > tolM) { garde[idx] = 1; pile.push([a, idx], [idx, b]); }
    }
    return pts.filter((_, i) => garde[i]);
}

export function extraireFrontieres(xml) {
    const airac = (xml.match(/effective="(\d{4}-\d{2}-\d{2})/) || [])[1] || null;
    const items = [];
    for (const m of xml.matchAll(/<Gbr>([\s\S]*?)<\/Gbr>/g)) {
        const b = m[1];
        const nom = ((b.match(/<txtName>([^<]*)</) || [])[1] || '').trim();
        const pays = FRONTIERES[nom];
        if (!pays) continue;
        const pts = [];
        for (const v of b.matchAll(/<geoLat>([\dNS.]+)<\/geoLat>\s*<geoLong>([\dEW.]+)<\/geoLong>/g)) {
            const la = dms(v[1]), lo = dms(v[2]);
            if (la != null && lo != null) pts.push([la, lo]);
        }
        if (pts.length < 2) continue;
        items.push({ n: nom, pays, c: simplifier(pts).map(([la, lo]) => [Math.round(la * 1e5) / 1e5, Math.round(lo * 1e5) / 1e5]) });
    }
    items.sort((a, b) => a.n.localeCompare(b.n));
    return { airac, source: 'SIA, export AIXM 4.5 (<Gbr>)', items };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const arg = process.argv.find(a => a.startsWith('--aixm='))?.slice(7);
    const dir = path.join(ROOT, 'telechargement AIRAC');
    const dernier = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^AIXM4\.5_all_FR_OM_\d{4}-\d{2}-\d{2}\.xml$/.test(f)).sort().pop() : null;
    const fichier = arg || (dernier && path.join(dir, dernier));
    if (!fichier) { console.error('Export AIXM introuvable : posez AIXM4.5_all_FR_OM_<date>.xml dans « telechargement AIRAC/ » ou passez --aixm=<fichier>.'); process.exit(1); }
    const data = extraireFrontieres(fs.readFileSync(fichier, 'latin1'));
    const manquantes = Object.keys(FRONTIERES).filter(n => !data.items.some(i => i.n === n));
    if (manquantes.length) console.warn(`⚠ Frontières absentes de l'export : ${manquantes.join(', ')}`);
    fs.writeFileSync(OUT, JSON.stringify(data) + '\n');
    const nPts = data.items.reduce((s, i) => s + i.c.length, 0);
    console.log(`${data.items.length} frontières, ${nPts} points (AIRAC ${data.airac}) → data/frontieres.json`);
}
