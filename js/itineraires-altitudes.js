const _RE_VAL = /(?:(FL\s?\d{2,3})|(\d{3,5})\s*(?:\((\d{3,5})\))?\s*(?:ft)?\s*(AMSL|ASFC)?)\s*(MNM|MAX|minimum|maximum)?/gi;

function _valeurs(txt) {
    const out = [];
    for (const m of txt.matchAll(_RE_VAL)) {
        const lim = !m[5] ? '' : /^(MNM|minimum)$/i.test(m[5]) ? ' MIN' : ' MAX';
        if (m[1]) {
            out.push(`FL${m[1].replace(/\D/g, '').padStart(3, '0')}${lim}`);
            continue;
        }
        const ft = m[3] || m[2];
        out.push(`${ft} ft${m[4]?.toUpperCase() === 'ASFC' ? ' ASFC' : ''}${lim}`);
    }
    return out;
}

export function altitudeCourte(txt) {
    const t = String(txt || '');
    const v = _valeurs(t.replace(/\s+\/\s+(?:FL\s?\d+\s+)?or above.*$/i, ''));
    if (!v.length) return null;
    let s = v.join(' / ');
    if (/ou au.dessus/i.test(t) && !/MIN|MAX/.test(s)) s += ' MIN';
    if (/de jour/i.test(t)) s += ' de jour';
    const si = t.match(/\bsi\s+([^·/]+)/i);
    if (si) s += ` si ${si[1].trim()}`;
    return s;
}

const _PREF = /\b(?:ALT|Altitude)\s+préférentielle\b\s*[:/]?/gi;

function _periodeForets(txt, dateMs) {
    const m = txt.match(/(\d{2})\/(\d{2})\s*-\s*(\d{2})\/(\d{2})\s*:\s*([^/]+?)\s*\/.*en dehors de cette période\s*:\s*(.+)$/i);
    if (!m) return null;
    const mnm = /\bMNM\b/i.test(txt);
    const d = new Date(Number.isFinite(dateMs) ? dateMs : Date.now());
    const md = (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
    const dans = md >= +m[2] * 100 + +m[1] && md <= +m[4] * 100 + +m[3];
    const v = altitudeCourte(dans ? m[5] : m[6]);
    return v ? (mnm && !/MIN|MAX/.test(v) ? `${v} MIN` : v) : null;
}

export function altitudesItineraire(it, dateMs) {
    const res = { troncons: new Map(), points: [] };
    const alt = String(it?.alt || '').trim();
    if (!alt || !Array.isArray(it.branches)) return res;
    const tous = [];
    it.branches.forEach((b, k) => { for (let i = 0; i + 1 < b.length; i++) tous.push([k, i, b[i][2], b[i + 1][2]]); });
    const pourTous = (v) => { for (const [k, i] of tous) res.troncons.set(`${k}:${i}`, v); return res; };

    const foret = _periodeForets(alt, dateMs);
    if (foret) return pourTous(foret);
    const lor = alt.match(/Avions\s*:\s*([^/]+)\/\s*HEL\s*:\s*([^/]+)/i);
    if (lor) {
        const a = altitudeCourte(lor[1]), h = altitudeCourte(lor[2]);
        return a && h ? pourTous(`${a} avions / ${h} HEL`) : res;
    }

    const codes = new Set(it.branches.flat().map((p) => p[2]).filter(Boolean));
    const code = '([A-Z][A-Z0-9]{0,3})';
    const reTroncon = new RegExp(`^${code}((?:\\s*[-–]\\s*[A-Z][A-Z0-9]{0,3})+)\\s*:?\\s*(.*)$`);
    const rePoint = new RegExp(`^${code}\\s*(?::|à|\\s(?=\\d))\\s*(.*)$`);
    const generaux = [], specifiques = [], ponctuels = [];
    let pref = false, enAttente = null;
    for (let part of alt.split(/\s+·\s+/)) {
        if (_PREF.test(part)) { pref = true; part = part.replace(_PREF, ' '); }
        _PREF.lastIndex = 0;
        part = part.replace(/^[\s/:]+|[\s/:]+$/g, '').replace(/\s*\/\s*\/\s*/g, ' ').trim();
        let tr = part.match(reTroncon);
        if (tr && [tr[1], ...tr[2].split(/[-–]/).map((s) => s.trim()).filter(Boolean)].every((c) => codes.has(c))) {
            const chaine = [tr[1], ...tr[2].split(/[-–]/).map((s) => s.trim()).filter(Boolean)];
            const v = altitudeCourte(tr[3]);
            if (v) specifiques.push([chaine, v]);
            else enAttente = chaine;
            continue;
        }
        const pt = part.match(rePoint);
        if (pt && codes.has(pt[1]) && altitudeCourte(pt[2])) { ponctuels.push([pt[1], altitudeCourte(pt[2])]); continue; }
        const v = altitudeCourte(part);
        if (!v) continue;
        if (enAttente) { specifiques.push([enAttente, v]); enAttente = null; } else generaux.push(v);
    }
    const suffixe = (v) => (pref && !/préf\./.test(v) ? v.replace(/( de jour| si .*)?$/, ' préf.$1') : v);
    if (generaux.length === 1) pourTous(suffixe(generaux[0]));
    else if (generaux.length > 1 && !specifiques.length && !ponctuels.length) return res;
    for (const [chaine, v] of specifiques) {
        for (let j = 0; j + 1 < chaine.length; j++) {
            it.branches.forEach((b, k) => {
                const ia = b.findIndex((p) => p[2] === chaine[j]), ib = b.findIndex((p) => p[2] === chaine[j + 1]);
                if (ia < 0 || ib < 0) return;
                for (let i = Math.min(ia, ib); i < Math.max(ia, ib); i++) res.troncons.set(`${k}:${i}`, suffixe(v));
            });
        }
    }
    for (const [c, v] of ponctuels) {
        const p = it.branches.flat().find((q) => q[2] === c);
        if (p) res.points.push({ p, texte: suffixe(v) });
    }
    return res;
}
