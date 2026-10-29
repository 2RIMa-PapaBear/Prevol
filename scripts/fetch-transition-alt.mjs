import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Altitudes de transition différentes de 5 000 ft (AIP ENR 1.7 : une TA par TMA, publiée sur les cartes IAC des
// aérodromes) extraites de l'export AIXM 4.5 du SIA (<Ahp> … <valTransitionAlt>).
// Usage : node scripts/fetch-transition-alt.mjs --aixm="telechargement AIRAC/AIXM4.5_all_FR_OM_<date>.xml"
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'transition-altitudes.json');

const dms = (s) => {
    const m = /^(\d{2,3})(\d{2})(\d{2}(?:\.\d+)?)([NSEW])$/.exec(s || '');
    if (!m) return null;
    const v = Number(m[1]) + Number(m[2]) / 60 + Number(m[3]) / 3600;
    return Math.round((m[4] === 'S' || m[4] === 'W' ? -v : v) * 1e5) / 1e5;
};

export function extraireTa(xml) {
    const effDate = (xml.match(/effective="(\d{4}-\d{2}-\d{2})/) || [])[1] || null;
    const items = [];
    for (const m of xml.matchAll(/<Ahp>([\s\S]*?)<\/Ahp>/g)) {
        const b = m[1];
        const ta = Number((b.match(/<valTransitionAlt>(\d+)</) || [])[1]);
        if (!(ta > 0) || ta === 5000) continue;
        const icao = (b.match(/<codeId>(\w+)</) || [])[1];
        const lat = dms((b.match(/<geoLat>([\dNS.]+)</) || [])[1]);
        const lon = dms((b.match(/<geoLong>([\dEW.]+)</) || [])[1]);
        const nom = ((b.match(/<\/OrgUid>\s*<txtName>([^<]*)</) || [])[1] || '').trim();
        if (icao && lat != null && lon != null) items.push([icao, nom, lat, lon, ta]);
    }
    items.sort((a, b) => a[0].localeCompare(b[0]));
    return { airac: effDate, defaultFt: 5000, items };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const arg = process.argv.find(a => a.startsWith('--aixm='));
    if (!arg) { console.error('Usage : node scripts/fetch-transition-alt.mjs --aixm=<AIXM4.5_all_FR_OM_date.xml>'); process.exit(1); }
    const data = extraireTa(fs.readFileSync(arg.slice(7), 'latin1'));
    fs.writeFileSync(OUT, JSON.stringify(data) + '\n');
    console.log(`${data.items.length} altitudes de transition ≠ 5 000 ft (AIRAC ${data.airac}) → data/transition-altitudes.json`);
}
