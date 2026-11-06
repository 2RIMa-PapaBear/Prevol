import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CSS2_URL = 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700&family=DM+Mono:wght@400;500&family=Archivo:wght@400;500;700&display=swap';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

// Bornes de l'axe de graisse d'un woff2 variable (table fvar, indice 47 du format), ou null pour une police statique.
function wghtAxis(buf) {
    const nb = buf.readUInt16BE(12);
    let p = 48;
    const base128 = () => {
        let v = 0;
        for (let i = 0; i < 5; i++) {
            const c = buf[p++];
            v = (v << 7) | (c & 0x7f);
            if (!(c & 0x80)) return v;
        }
        throw new Error('woff2 : longueur invalide');
    };
    const tables = [];
    for (let i = 0; i < nb; i++) {
        const flags = buf[p++];
        const indice = flags & 0x3f;
        const version = flags >> 6;
        if (indice === 63) p += 4;
        const origine = base128();
        const transformee = (indice === 10 || indice === 11) ? version !== 3 : version !== 0;
        tables.push({ indice, longueur: transformee ? base128() : origine });
    }
    const data = zlib.brotliDecompressSync(buf.subarray(p, p + buf.readUInt32BE(20)));
    let pos = 0;
    for (const t of tables) {
        if (t.indice === 47) {
            const f = data.subarray(pos, pos + t.longueur);
            const debut = f.readUInt16BE(4);
            const taille = f.readUInt16BE(10);
            for (let i = 0; i < f.readUInt16BE(8); i++) {
                const a = debut + i * taille;
                if (f.toString('latin1', a, a + 4) === 'wght') return [f.readInt32BE(a + 4) / 65536, f.readInt32BE(a + 12) / 65536];
            }
        }
        pos += t.longueur;
    }
    return null;
}

const css = await (await fetch(CSS2_URL, { headers: { 'User-Agent': UA } })).text();
fs.mkdirSync('fonts', { recursive: true });
const entries = [];
let pos = 0;
while (true) {
    const start = css.indexOf('@font-face', pos);
    if (start < 0) break;
    const end = css.indexOf('}', start);
    const face = css.slice(start, end);
    const subset = (css.slice(pos, start).match(/\/\*\s*([a-z-]+)\s*\*\/\s*$/) || [])[1] || 'x';
    entries.push({
        subset,
        url: face.match(/url\(([^)]+)\)/)[1],
        family: face.match(/font-family:\s*'([^']+)'/)[1],
        weights: face.match(/font-weight:\s*([0-9 ]+);/)[1].trim(),
        unicode: (face.match(/unicode-range:\s*([^;]+);/) || [])[1] || '',
    });
    pos = end + 1;
}
const byUrl = new Map();
for (const e of entries) {
    if (!byUrl.has(e.url)) byUrl.set(e.url, { ...e, min: Infinity, max: 0 });
    const f = byUrl.get(e.url);
    for (const w of e.weights.split(' ').map(Number)) {
        f.min = Math.min(f.min, w);
        f.max = Math.max(f.max, w);
    }
}
let out = '/* Polices auto-hébergées (DM Sans variable, DM Mono) — générées par\n' +
          '   test/gen-local-fonts.mjs. Fichiers sources : Google Fonts (licence OFL).\n' +
          '   Aucun appel réseau vers Google au chargement des pages. */\n';
let ko = 0;
for (const [, e] of byUrl) {
    const buf = Buffer.from(await (await fetch(e.url, { headers: { 'User-Agent': UA } })).arrayBuffer());
    const wTxt = e.min === e.max ? String(e.min) : `${e.min}-${e.max}`;
    const file = `${e.family.replace(/\s+/g, '')}-${wTxt}-${e.subset}.woff2`;
    fs.writeFileSync(path.join('fonts', file), buf);
    ko += buf.length / 1024;
    // Le descripteur CSS donne la plage réelle du fichier, bornes séparées par une espace :
    // « 300-700 » est invalide et « 300 700 » plafonnerait à 700 les textes en graisse 800 et 900.
    const axe = wghtAxis(buf);
    const wCss = axe ? `${axe[0]} ${axe[1]}` : String(e.min);
    out +=`\n@font-face {\n  font-family: '${e.family}';\n  font-style: normal;\n  font-weight: ${wCss};\n  font-display: swap;\n  src: url('../fonts/${file}') format('woff2');\n  ${e.unicode ? `unicode-range: ${e.unicode};\n  ` : ''}}\n`;
}
fs.writeFileSync('css/fonts.css', out);
console.log(`${byUrl.size} fichiers woff2 uniques → fonts/ (${Math.round(ko)} Ko), css/fonts.css généré.`);
