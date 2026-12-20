// Visibilité minimale directionnelle d'un METAR (« 3000 0800NE »), ou null.
export function parseDirectionalMinVisi(seg) {
    const m = ` ${seg || ''} `.match(/\s\d{4}(?:NDV|NDZ|ND)?\s(\d{4})(N|NE|E|SE|S|SW|W|NW)\s/);
    return m ? { m: parseInt(m[1], 10), dir: m[2] } : null;
}
// La visibilité minimale directionnelle compte pour les minima quand elle est sous 1 500 m (N15).
export const DIRECTIONAL_VISI_LIMIT_M = 1500;
export function parseVisiToMeters(visiStr) {
    if (!visiStr || !String(visiStr).trim()) return null;
    const dirMin = String(visiStr).match(/\bmin (\d{4}) m/);
    if (dirMin) {
        const dm = parseInt(dirMin[1], 10);
        const prev = parseVisiToMeters(String(visiStr).replace(dirMin[0], ''));
        return dm < DIRECTIONAL_VISI_LIMIT_M ? Math.min(prev ?? dm, dm) : prev;
    }
    if (visiStr.includes('9999') || visiStr.includes('CAVOK')) return 10000;
    const smMatch = visiStr.match(/([PM]?)(\d+)?\s?(?:(\d+)\/(\d+))?SM/);
    if (smMatch) {
        const whole = parseInt(smMatch[2]) || 0;
        const num   = parseInt(smMatch[3]) || 0;
        const den   = parseInt(smMatch[4]) || 1;
        return Math.round((whole + num / den) * 1609.34);
    }
    const mMatch = visiStr.match(/(\d{4})/);
    if (mMatch) return parseInt(mMatch[1], 10);
    if (/[>≥]\s*10\s*km/i.test(visiStr) || /10\s*km\+/i.test(visiStr)) return 10000;
    return null;
}
export function parseWindGroupToKt(raw) {
    const txt = String(raw || '').toUpperCase();
    const m = txt.match(/\b(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS|KMH)\b/);
    if (!m) return null;
    const k = m[4] === 'MPS' ? 1.94384 : m[4] === 'KMH' ? 1 / 1.852 : 1;
    const toKt = v => k === 1 ? parseInt(v, 10) : Math.round(parseInt(v, 10) * k);
    const vMatch = txt.match(/\b(?:\d{3}|VRB)\d{2,3}(?:G\d{2,3})?(?:KT|MPS|KMH)\s(\d{3})V(\d{3})\b/);
    return {
        variable: m[1] === 'VRB',
        dir: m[1] === 'VRB' ? null : parseInt(m[1], 10),
        speed: toKt(m[2]),
        gust: m[3] ? toKt(m[3]) : null,
        varFrom: vMatch ? parseInt(vMatch[1], 10) : null,
        varTo: vMatch ? parseInt(vMatch[2], 10) : null
    };
}
export function parseWindLoose(str) {
    if (!str) return null;
    const clean = String(str).toUpperCase()
        .replace(/°/g, '')
        .replace(/\b(VRB|\d{3})\s+(\d{2,3})(?!\d)/g, '$1$2')
        .replace(/(KT|MPS|KMH)(?=\d{3}V\d{3}\b)/g, '$1 ');
    const w = parseWindGroupToKt(clean);
    if (!w) return null;
    if (w.varFrom == null) {
        const v = clean.match(/(?:KT|MPS|KMH)(\d{3})V(\d{3})/);
        if (v) { w.varFrom = parseInt(v[1], 10); w.varTo = parseInt(v[2], 10); }
    }
    return w;
}
export function hasUnmeasuredCeiling(nuageStr) {
    const s = String(nuageStr || '');
    if (getCeiling(s) < 999) return false;
    return /\b(BKN|OVC)(?!\s*\d)/.test(s);
}
export function metarDataGaps(visiStr, nuageStr) {
    const v = String(visiStr || '').trim();
    const n = String(nuageStr || '').trim();
    return {
        visi: !v || parseVisiToMeters(v) == null,
        cloud: !n || !/CAVOK|NSC|NCD|SKC|CLR|FEW|SCT|BKN|OVC|VV/.test(n),
    };
}
export function getCeiling(nuageStr) {
    if (!nuageStr || nuageStr.includes('CAVOK') || nuageStr.includes('NSC') || nuageStr.includes('SKC') || nuageStr.includes('NCD')) return 999;
    if (nuageStr.includes('VV///')) return 0;

    let lowest = 999;
    const regexRaw = /(BKN|OVC|VV)(\d{3})(?!ft)/g;
    let match;
    while ((match = regexRaw.exec(nuageStr)) !== null) {
        const alt = parseInt(match[2], 10);
        if (alt < lowest) lowest = alt;
    }

    const regexParsed = /(BKN|OVC|VV)\s+(\d+)ft/g;
    while ((match = regexParsed.exec(nuageStr)) !== null) {
        const alt = parseInt(match[2], 10) / 100;
        if (alt < lowest) lowest = alt;
    }

    return lowest;
}
export function parseRvr(raw) {
    const out = [];
    const re = /\bR(\d{2}[LRC]?)\/([MP]?)(\d{4})(?:V([MP]?)(\d{4}))?(?:\/?([UDN]))?(?=\s|=|$)/g;
    let m;
    while ((m = re.exec(String(raw || ''))) !== null) {
        out.push({
            rwy: m[1],
            minM: parseInt(m[3], 10),
            maxM: m[5] ? parseInt(m[5], 10) : parseInt(m[3], 10),
            lessThan: m[2] === 'M' || m[4] === 'M',
            moreThan: m[2] === 'P' || m[4] === 'P',
            trend: m[6] || null,
        });
    }
    return out;
}
export function parseMetarQnhOat(raw) {
    const s = String(raw || '');
    const mQ = s.match(/\bQ(\d{4})\b/);
    const mA = mQ ? null : s.match(/\bA(\d{4})\b/);
    // Rosée absente (12///) ou groupe en fin de message (M02/M05=) : la température reste lue.
    const mT = s.match(/\s(M?\d{2})\/(?:M?\d{2}|\/\/)?(?=\s|=|$)/);
    return {
        qnh: mQ ? parseInt(mQ[1], 10)
            : mA ? Math.round(parseInt(mA[1], 10) / 100 * 33.8639)
            : null,
        oat: mT ? (mT[1].startsWith('M') ? -parseInt(mT[1].slice(1), 10) : parseInt(mT[1], 10)) : null,
    };
}
