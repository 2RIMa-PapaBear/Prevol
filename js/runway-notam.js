const KINDS = ['TORA', 'TODA', 'ASDA', 'LDA'];
const RE_KIND = /\b(TORA|TODA|ASDA|LDA)\b(?:\s*(?:RWY|PISTE)?\s*(\d{2}[LRC]?)\b)?[^0-9]{0,30}?(\d{3,4})\s?M\b/g;
const RE_RWY = /\b(?:RWY|PISTE|QFU)\s*(\d{2}[LRC]?)(?:\s*\/\s*(\d{2}[LRC]?))?/g;
export const RE_RUNWAY_DIST = /\b(TORA|TODA|ASDA|LDA|DECLARED\s+DIST|DISTANCES?\s+DECLAREES?|DISPLACED\s+THR|THR\s+DISPLACED|SEUIL\s+DECALE|RWY\s+\d{2}[LRC]?\s+(?:SHORTENED|REDUCED|LENGTH))/;

function _ms(v) {
    const t = v ? Date.parse(v) : NaN;
    return Number.isFinite(t) ? t : null;
}

function _text(n) {
    return String(n?.itemE || n?.multiLanguage?.itemE || '').toUpperCase().replace(/\s+/g, ' ');
}

function _ref(n) {
    const y = String(n?.year || '').slice(-2);
    return `${n?.series || ''} ${n?.number || ''}${y ? '/' + y : ''}`.trim();
}

export function parseRunwayDistances(text) {
    const t = String(text || '').toUpperCase().replace(/\s+/g, ' ');
    const rwys = [];
    let m;
    RE_RWY.lastIndex = 0;
    while ((m = RE_RWY.exec(t))) rwys.push({ at: m.index, id: m[1] });
    const out = [];
    RE_KIND.lastIndex = 0;
    while ((m = RE_KIND.exec(t))) {
        let rwy = m[2] || null;
        if (!rwy) {
            const before = rwys.filter(r => r.at < m.index).pop();
            rwy = before?.id || rwys[0]?.id || null;
        }
        if (!rwy) continue;
        out.push({ rwy, kind: m[1].toLowerCase(), m: parseInt(m[3], 10) });
    }
    return out;
}

// NOTAM de piste de la fenêtre de vol : une distance déclarée réduite remplace la valeur AIP, la plus petite
// étant retenue ; un NOTAM de distances illisible déclenche une alerte de vérification (audit 07/11, C-17).
export function runwayDistanceNotams(notams, icao, fromMs = null, toMs = null) {
    const code = String(icao || '').toUpperCase();
    const reductions = [];
    const unparsed = [];
    for (const n of (Array.isArray(notams) ? notams : [])) {
        const loc = String(n?.itemA || n?.location || '').toUpperCase();
        if (code && loc && !loc.split(/\s+/).includes(code)) continue;
        if (code && !loc && !_text(n).includes(code)) continue;
        const s = _ms(n?.startValidity), e = _ms(n?.endValidity);
        if (toMs != null && s != null && s > toMs) continue;
        if (fromMs != null && e != null && e < fromMs) continue;
        const text = _text(n);
        if (!RE_RUNWAY_DIST.test(text)) continue;
        const found = parseRunwayDistances(text);
        if (!found.length) { unparsed.push(_ref(n)); continue; }
        for (const f of found) reductions.push({ ...f, ref: _ref(n) });
    }
    return { reductions, unparsed };
}

export function applyRunwayNotams(declared, rwyName, notamInfo) {
    const out = { ...declared, notam: {} };
    const want = String(rwyName || '').toUpperCase().split('/')[0].trim();
    for (const r of notamInfo?.reductions || []) {
        if (r.rwy !== want || !KINDS.includes(r.kind.toUpperCase())) continue;
        const cur = out[r.kind];
        if (cur == null || r.m < cur) {
            out[r.kind] = r.m;
            out.notam[r.kind] = r.ref;
        }
    }
    return out;
}
