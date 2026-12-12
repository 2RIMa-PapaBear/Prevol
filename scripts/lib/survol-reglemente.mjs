// Parcs et réserves (PRN) et installations à survol réglementé (SUR) de l'export SIA : un point ou un contour,
// hauteur de survol publiée en ft ASFC (légende SCAN OACI 2026, règles de survol).
export function extraireSurvols(xml) {
    const plafonds = new Map();
    for (const m of xml.matchAll(/<Volume pk="\d+" lk="\[LF\]\[(PRN|SUR) ([^\]]*)\][^"]*">([\s\S]*?)<\/Volume>/g)) {
        const h = parseFloat((m[3].match(/<Plafond>([^<]*)/) || [])[1]);
        const u = (m[3].match(/<PlafondRefUnite>([^<]*)/) || [])[1] || '';
        if (Number.isFinite(h) && /ft ASFC/.test(u)) plafonds.set(`${m[1]} ${m[2]}`, h);
    }
    const out = { prn: [], sur: [] };
    for (const m of xml.matchAll(/<Partie pk="\d+" lk="\[LF\]\[(PRN|SUR) ([^\]]*)\][^"]*">([\s\S]*?)<\/Partie>/g)) {
        const cle = `${m[1]} ${m[2]}`;
        const contour = (m[3].match(/<Contour>([^<]*)/) || [])[1] || '';
        const ancres = contour.split('\n').map((l) => (l.split(',')[2] || '').trim().split(' ').map(Number))
            .filter((c) => c.length === 2 && c.every(Number.isFinite));
        const geom = ((m[3].match(/<Geometrie>([^<]*)/) || [])[1] || '').split('\n').map((l) => l.trim().split(',').map(Number))
            .filter((c) => c.length === 2 && c.every(Number.isFinite));
        const r = (c) => [Math.round(c[0] * 1e4) / 1e4, Math.round(c[1] * 1e4) / 1e4];
        const nu = ((m[3].match(/<NomUsuel>([^<]*)/) || [])[1] || '').trim();
        const item = { n: cle, h: plafonds.get(cle) ?? null, ...(nu ? { nu } : {}) };
        if (ancres.length >= 3) item.c = (geom.length >= ancres.length ? geom : ancres).map(r);
        else if (ancres.length) item.p = r(ancres[0]);
        else continue;
        out[m[1] === 'PRN' ? 'prn' : 'sur'].push(item);
    }
    return out;
}
