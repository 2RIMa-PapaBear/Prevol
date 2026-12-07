import fs from 'node:fs';
export function parseSiaNavaids(xml) {
    const effDate = (xml.match(/effDate="(\d{4}-\d{2}-\d{2})"/) || [])[1] || 'inconnue';
    const each = _each(xml);
    const NAV_KIND = { VOR: 'vor', 'VOR-DME': 'vor-dme', VORTAC: 'vor-tacan', NDB: 'ndb', 'DME-ATT': 'dme', TACAN: 'tacan' };
    const navFreq = new Map();
    each('RadioNav', (attrs, body) => {
        const m = (each.attr(attrs, 'lk') || '').match(/^\[[A-Za-z]{2}\]\[([A-Z-]+) ([^\]]+)\]$/);
        if (!m) return;
        const f = parseFloat(String(each.txt(body, 'Frequence') || '').replace(',', '.'));
        // Fréquence publiée à 0 (VLI, SON, SLU) : absente.
        if (!Number.isFinite(f) || f <= 0) return;
        const portee = parseInt(String(each.txt(body, 'Portee') || ''), 10);
        navFreq.set(`${m[1]} ${m[2]}`, {
            f, u: m[1] === 'NDB' ? 1 : 2,
            n: ((each.txt(body, 'NomPhraseo') || '').trim() || (each.txt(body, 'Station') || '').trim()) || null,
            r: Number.isFinite(portee) && portee > 0 ? portee : null,
        });
    });
    const navaids = [];
    const tacans = [];
    each('NavFix', (attrs, body) => {
        const pre = each.attr(attrs, 'lk').split(']')[0] + ']';
        const isFr = /^\[lf\]$/i.test(pre);
        const isRadioNavType = t => ['VOR', 'VOR-DME', 'VORTAC', 'NDB', 'DME-ATT', 'TACAN'].includes(t);
        const t = each.txt(body, 'NavType');
        if (!isFr && !isRadioNavType(t)) return;
        const lat = parseFloat(each.txt(body, 'Latitude')), lon = parseFloat(each.txt(body, 'Longitude'));
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        if (!NAV_KIND[t]) return;
        if (t === 'TACAN') tacans.push({ ident: each.txt(body, 'Ident') || '', lat, lon });
        const ident = each.txt(body, 'Ident') || '';
        if (!ident) return;
        const fq = navFreq.get(`${t} ${ident}`);
        navaids.push({
            k: NAV_KIND[t], ident,
            lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5,
            f: fq?.f ?? null, u: fq?.u ?? null, n: fq?.n ?? null, r: fq?.r ?? null,
        });
    });
    return { effDate, navaids, tacans };
}
export function parseSiaVrps(xml) {
    const each = _each(xml);
    const vrps = [];
    each('NavFix', (attrs, body) => {
        if (!/^\[LF\]/.test(each.attr(attrs, 'lk'))) return;
        if (each.txt(body, 'NavType') !== 'VFR') return;
        const lat = parseFloat(each.txt(body, 'Latitude')), lon = parseFloat(each.txt(body, 'Longitude'));
        // Position 0,0 (TF-MC, golfe de Guinée) : non publiée en réalité.
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return;
        const desc = (each.txt(body, 'Description') || '').replace(/\s+/g, ' ').trim();
        vrps.push([each.txt(body, 'Ident') || '', Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5, 'FR', desc || null]);
    });
    return vrps;
}
export function parseAixmNavaidNames(aixmXml) {
    const names = {};
    const re = /<(Vor|Ndb|Dme|Tacan)>([\s\S]*?)<\/(?:Vor|Ndb|Dme|Tacan)>/g;
    let m;
    while ((m = re.exec(aixmXml))) {
        const ids = [...m[2].matchAll(/<codeId>([^<]*)<\/codeId>/g)];
        const tns = [...m[2].matchAll(/<txtName>([^<]*)<\/txtName>/g)];
        const id = ids.length ? ids[ids.length - 1][1].trim() : null;
        const name = tns.length ? tns[tns.length - 1][1].trim() : null;
        if (id && name) names[id] = name;
    }
    return names;
}
export function mergeIntoRadioPoints(rp, sia, { effDate, aixmNames } = {}) {
    const nameOf = (s) => s.n || (aixmNames && aixmNames[s.ident]) || null;
    const metaOf = (s) => (nameOf(s) || s.r) ? [nameOf(s), s.r] : null;
    const tacans = sia.tacans || [];
    let droppedTacans = 0;
    if (tacans.length) {
        const before = (rp.navaids || []).length;
        rp.navaids = (rp.navaids || []).filter((o) => !tacans.some((tc) =>
            o[1] === tc.ident && Math.abs(o[2] - tc.lat) < 0.35 && Math.abs(o[3] - tc.lon) < 0.5));
        droppedTacans = before - rp.navaids.length;
    }
    const pending = (sia.navaids || []).map((s) => ({ ...s, used: false }));
    const FR = { latMin: 41.2, latMax: 51.2, lonMin: -5.8, lonMax: 9.8 };
    const twinOfSia = (o) => (sia.navaids || []).some((s) =>
        s.ident === o[1] && Math.abs(s.lat - o[2]) < 0.35 && Math.abs(s.lon - o[3]) < 0.5);
    const beforeFr = (rp.navaids || []).length;
    rp.navaids = (rp.navaids || []).filter((o) => {
        if (typeof o[0] === 'string') return true;
        const lat = o[2], lon = o[3];
        const inFr = lat >= FR.latMin && lat <= FR.latMax && lon >= FR.lonMin && lon <= FR.lonMax;
        return !inFr || twinOfSia(o);
    });
    const droppedOpenAipFr = beforeFr - rp.navaids.length;
    const merged = (rp.navaids || []).map((o) => {
        const s = pending.find((n) => !n.used && n.ident === o[1]
            && Math.abs(n.lat - o[2]) < 0.35 && Math.abs(n.lon - o[3]) < 0.5);
        if (!s) return o;
        s.used = true;
        const ancienne = o[4] > 0;
        return [s.k, s.ident, s.lat, s.lon, s.f ?? (ancienne ? o[4] : null), s.u ?? (ancienne ? o[5] ?? null : null), metaOf(s)];
    });
    let added = 0;
    for (const s of pending) if (!s.used) { merged.push([s.k, s.ident, s.lat, s.lon, s.f, s.u, metaOf(s)]); added++; }
    rp.navaids = merged;
    rp.counts = rp.counts || {};
    rp.counts.navaidsSia = pending.length;
    rp.counts.navaidsTacanTwin = droppedTacans;
    rp.counts.navaidsOpenAipFrDropped = droppedOpenAipFr;
    const airac = effDate || sia.airac || sia.effDate;
    if (airac) rp.siaAirac = airac;
    return { matched: pending.length - added, added, droppedTacans, droppedOpenAipFr, total: pending.length };
}
export function applySiaVrps(rp, vrps, { effDate } = {}) {
    rp.vrps = (rp.vrps || []).filter((v) => v[3] !== 'FR').concat(vrps || []);
    rp.counts = rp.counts || {};
    rp.counts.vrpsSia = (vrps || []).length;
    const airac = effDate;
    if (airac) rp.siaVrpAirac = airac;
    return rp.counts.vrpsSia;
}
export function verifySiaLayer(rp, snap) {
    for (const s of (snap.navaids || [])) {
        const ok = (rp.navaids || []).some((n) => n[1] === s.ident
            && Math.abs(n[2] - s.lat) < 1e-4 && Math.abs(n[3] - s.lon) < 1e-4
            && (s.f == null || n[4] === s.f)
            && (s.n == null || (Array.isArray(n[6]) && n[6][0] === s.n)));
        if (!ok) return `navaid SIA absent ou dégradé : ${s.ident} (${s.k})`;
    }
    if (Array.isArray(snap.vrps)) {
        const fr = (rp.vrps || []).filter((v) => v[3] === 'FR');
        if (fr.length !== snap.vrps.length) {
            return `VRP SIA : ${fr.length} points FR dans le fichier, ${snap.vrps.length} attendus`;
        }
    }
    return null;
}
export function loadSiaRadioLayer(siaPath) {
    try {
        const snap = JSON.parse(fs.readFileSync(siaPath, 'utf8'));
        return Array.isArray(snap?.navaids) ? snap : null;
    } catch {
        return null;
    }
}
function _each(xml) {
    const fn = (tag, cb) => {
        let m;
        const r = new RegExp(`<${tag} ([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g');
        while ((m = r.exec(xml))) cb(m[1] || '', m[2] || '');
    };
    fn.attr = (s, name) => (s.match(new RegExp(`${name}="([^"]*)"`)) || [])[1] || '';
    fn.txt = (body, tag) => (body.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [])[1]?.trim() ?? null;
    return fn;
}

export function applyBeLayer(rp, be, territoire, paysBeLu) {
    const dedans = (lat, lon) => paysBeLu(lat, lon, territoire) !== null;
    const avant = (rp.navaids || []).length;
    rp.navaids = (rp.navaids || []).filter((o) => typeof o[0] === 'string' || !dedans(o[2], o[3]));
    const retires = avant - rp.navaids.length;
    let ajoutes = 0;
    for (const s of (be?.navaids || [])) {
        if (!dedans(s.lat, s.lon)) continue;
        const jumeau = rp.navaids.some((o) => typeof o[0] === 'string' && o[1] === s.ident && o[0] === s.k
            && Math.abs(o[2] - s.lat) < 0.05 && Math.abs(o[3] - s.lon) < 0.05);
        if (jumeau) continue;
        rp.navaids.push([s.k, s.ident, s.lat, s.lon, s.f, s.u, (s.n || s.r) ? [s.n, s.r] : null]);
        ajoutes++;
    }
    const vrpsAvant = (rp.vrps || []).length;
    rp.vrps = (rp.vrps || []).filter((v) => v[3] === 'FR' || (v[3] !== 'BE' && v[3] !== 'LU' && !dedans(v[1], v[2])));
    const vrpsOpenAip = vrpsAvant - rp.vrps.length;
    rp.vrps.push(...(be?.vrps || []).map((v) => [...v]));
    rp.counts = rp.counts || {};
    rp.counts.vrpsBe = (be?.vrps || []).length;
    rp.counts.navaidsBe = ajoutes;
    rp.counts.navaidsOpenAipBeLuDropped = retires;
    rp.counts.vrpsOpenAipBeLuDropped = vrpsOpenAip;
    if (be?.airac) rp.beAirac = be.airac;
    return { ajoutes, retires, vrpsRetires: vrpsOpenAip, vrpsAjoutes: rp.counts.vrpsBe };
}
export function verifyBeLayer(rp, be, territoire, paysBeLu) {
    if (!territoire) return 'contour Belgique-Luxembourg absent (data/territoire-be-lu.json)';
    for (const o of (rp.navaids || [])) {
        if (typeof o[0] !== 'string' && paysBeLu(o[2], o[3], territoire)) return `balise openAIP en Belgique ou au Luxembourg : ${o[1]}`;
    }
    const officiels = new Set((be?.vrps || []).map((v) => `${v[0]}|${v[1]}|${v[2]}`));
    for (const v of (rp.vrps || [])) {
        const cle = `${v[0]}|${v[1]}|${v[2]}`;
        if ((v[3] === 'BE' || v[3] === 'LU') && !officiels.has(cle)) return `point de report openAIP en Belgique ou au Luxembourg : ${v[0]}`;
        if (v[3] !== 'FR' && !officiels.has(cle) && paysBeLu(v[1], v[2], territoire)) return `point de report openAIP en Belgique ou au Luxembourg : ${v[0]}`;
    }
    const belges = (rp.vrps || []).filter((v) => v[3] === 'BE' || v[3] === 'LU');
    if (belges.length !== officiels.size) return `points de report de l'AIP belge : ${belges.length} dans le fichier, ${officiels.size} attendus`;
    for (const s of (be?.navaids || [])) {
        if (!paysBeLu(s.lat, s.lon, territoire)) continue;
        if (!(rp.navaids || []).some((n) => n[1] === s.ident && Math.abs(n[2] - s.lat) < 0.05 && Math.abs(n[3] - s.lon) < 0.05)) {
            return `balise de l'AIP belge absente : ${s.ident} (${s.k})`;
        }
    }
    return null;
}
