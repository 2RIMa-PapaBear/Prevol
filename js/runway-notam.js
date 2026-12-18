const KINDS = ['TORA', 'TODA', 'ASDA', 'LDA'];
// Distances en mètres ou en pieds (converties au mètre inférieur) ; audit du 06/12/2026.
const RE_KIND = /\b(TORA|TODA|ASDA|LDA)\b(?:\s*(?:RWY|PISTE)?\s*(\d{2}[LRC]?)\b)?[^0-9]{0,30}?(\d{3,5})\s?(M|FT)\b/g;
const RE_RWY = /\b(?:RWY|PISTE|QFU)\s*(\d{2}[LRC]?)(?:\s*\/\s*(\d{2}[LRC]?))?/g;
export const RE_RUNWAY_DIST = /\b(TORA|TODA|ASDA|LDA|DECLARED\s+DIST|DISTANCES?\s+DECLAREES?|DISPLACED\s+THR|THR\s+DISPLACED|SEUIL\s+DECALE|RWY\s+\d{2}[LRC]?\s+(?:SHORTENED|REDUCED|LENGTH))/;

function _ms(v) {
    const t = v ? Date.parse(v) : NaN;
    return Number.isFinite(t) ? t : null;
}

function _text(n) {
    // Accents retirés : un itemE rédigé en français (« FERMÉE ») se lit comme « FERMEE ».
    return String(n?.itemE || n?.multiLanguage?.itemE || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toUpperCase().replace(/\s+/g, ' ');
}

function _refListe(n) {
    const y = String(n?.year ?? '').slice(-2);
    return `${n?.series || ''}${n?.number ?? ''}${y ? '/' + y : ''}`.trim();
}

function _ref(n) {
    const y = String(n?.year || '').slice(-2);
    return `${n?.series || ''} ${n?.number || ''}${y ? '/' + y : ''}`.trim();
}

// Pistes fermées par NOTAM pendant la fenêtre : code Q MRLC, ou « RWY 04/22 CLSD » / « PISTE 04/22 FERMEE »
// dans le texte. Renvoie les seuils fermés (« 04 », « 22 ») : le choix de piste au vent les écarte.
// Plusieurs seuils reliés par « / », « , », « AND » ou « ET » : « RWY 04 AND 22 CLSD », « PISTES 04 ET 22 FERMEES ».
const RE_FERMEE = /(?:\b(UNPAVED|GRASS(?:ED)?|TURF|PAVED|HARD|ASPHALT|CONCRETE)\s+)?\b(?:RWYS?|PISTES?)(?:\s+(NON\s+REVETUES?|EN\s+HERBE|GAZONNEES?|REVETUES?|EN\s+DUR|BITUMEES?))?\s*(\d{2}[LRC]?(?:\s*(?:\/|,|&|\bAND\b|\bET\b)\s*\d{2}[LRC]?)*)\s+(?:CLSD|CLOSED|FERMEES?)\b/g;
const RE_QUALIF_SOUPLE = /UNPAVED|GRASS|TURF|NON\s+REVETUE|HERBE|GAZONNEE/;
// Piste désignée par son revêtement, sans numéro : « UNPAVED RWY CLSD », « PISTE NON REVETUE FERMEE » (LFMD),
// « GRASS RWY CLSD », « PISTE EN HERBE FERMEE », « PAVED RWY CLSD ». Le revêtement de chaque piste vient du SIA.
const RE_FERMEE_SOUPLE = /\b(?:(?:UNPAVED|GRASS|GRASSED|TURF)\s+RWYS?\s+(?:CLSD|CLOSED)|PISTES?\s+(?:NON\s+REVETUES?|EN\s+HERBE|GAZONNEES?)\s+FERMEES?)\b/;
const RE_FERMEE_DURE = /(?:^|[^A-Z])(?:(?:PAVED|HARD|ASPHALT|CONCRETE)\s+RWYS?\s+(?:CLSD|CLOSED)|PISTES?\s+(?:REVETUES?|EN\s+DUR|BITUMEES?)\s+FERMEES?)\b/;
function _souple(surf) {
    return /non\s*rev|herbe|gazon|grass|terre|gravier|sable|unpaved/i.test(String(surf || ''));
}
// LFMZ : « UNPAVED RWY 08/26 CLSD » vise la piste en herbe, que le SIA nomme 08L/26R ; 08/26 y est la piste en dur.
function _seuilsQualifies(id, souple, pistes) {
    if (souple == null || !Array.isArray(pistes)) return [id];
    const seuils = (p) => String(p?.d || '').split('/').map(t => t.trim());
    const nommee = pistes.find(p => seuils(p).includes(id));
    if (nommee?.surf && _souple(nommee.surf) === souple) return [id];
    const base = id.slice(0, 2);
    const autres = pistes.filter(p => p?.surf && _souple(p.surf) === souple).flatMap(seuils).filter(t => t.slice(0, 2) === base);
    return autres.length ? autres : [id];
}
// `pistes` : pistes SIA du terrain ({ d: '17L/35R', surf: 'non revêtue' }), pour les NOTAM sans numéro.
export function pistesFermees(notams, icao, fromMs = null, toMs = null, pistes = null) {
    const code = String(icao || '').toUpperCase();
    const out = new Set();
    out.refs = new Map();
    if (!code) return out;
    for (const n of (Array.isArray(notams) ? notams : [])) {
        const loc = String(n?.itemA || n?.location || '').toUpperCase();
        if (!loc.split(/\s+/).includes(code)) continue;
        const s = _ms(n?.startValidity), e = _ms(n?.endValidity);
        if (toMs != null && s != null && s > toMs) continue;
        if (fromMs != null && e != null && e < fromMs) continue;
        const text = `${_text(n)} ${String(n?.multiLanguage?.itemE || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')}`;
        const q = `${n?.qLine?.code23 || ''}${n?.qLine?.code45 || ''}`.toUpperCase();
        const ref = _refListe(n);
        const fermer = (t) => {
            out.add(t);
            if (!ref) return;
            const liste = out.refs.get(t) || [];
            if (!liste.includes(ref)) liste.push(ref);
            out.refs.set(t, liste);
        };
        // Code MRLC sans « CLSD » collé à la piste : toutes les pistes citées (le texte d'un MRLC ne parle
        // en principe que de la piste fermée).
        let trouves = [...text.matchAll(RE_FERMEE)];
        if (!trouves.length && q === 'MRLC') trouves = [...text.matchAll(RE_RWY)];
        for (const m of trouves) {
            const qualif = m.length > 3 ? (m[1] || m[2] || '') : '';
            const souple = qualif ? RE_QUALIF_SOUPLE.test(qualif) : null;
            const ids = (m.length > 3 ? m[3] : m.slice(1).filter(Boolean).join(' ')).match(/\d{2}[LRC]?/g) || [];
            for (const id of ids) for (const t of _seuilsQualifies(id, souple, pistes)) fermer(t);
        }
        if (!trouves.length && Array.isArray(pistes)) {
            const souple = RE_FERMEE_SOUPLE.test(text), dure = RE_FERMEE_DURE.test(text);
            for (const p of pistes) {
                if (!p?.d || !p.surf) continue;
                const s = _souple(p.surf);
                if ((souple && s) || (dure && !s)) for (const id of String(p.d).split('/')) fermer(id.trim());
            }
        }
    }
    return out;
}

export function fermeturePiste(d, fermees) {
    const seuils = String(d || '').toUpperCase().split('/').map(s => s.trim()).filter(s => /^\d{2}[LRC]?$/.test(s));
    if (!seuils.length || !fermees?.size) return null;
    const closes = seuils.filter(s => fermees.has(s));
    if (!closes.length) return null;
    return { totale: closes.length === seuils.length, seuils: closes, refs: refsFermeture(closes, fermees) };
}

export function refsFermeture(seuils, fermees) {
    const refs = [];
    for (const s of seuils || []) for (const r of fermees?.refs?.get(s) || []) if (!refs.includes(r)) refs.push(r);
    return refs;
}

export function libelleNotamFermeture(refs) {
    return refs?.length ? `NOTAM ${refs.join(', ')}` : 'NOTAM';
}

export function parseRunwayDistances(text) {
    const t = String(text || '').toUpperCase().replace(/\s+/g, ' ');
    const rwys = [];
    let m;
    RE_RWY.lastIndex = 0;
    while ((m = RE_RWY.exec(t))) rwys.push({ at: m.index, ids: [m[1], m[2]].filter(Boolean) });
    const out = [];
    RE_KIND.lastIndex = 0;
    while ((m = RE_KIND.exec(t))) {
        // « RWY 04/22 TORA … » : sans sens précisé, la réduction vaut pour les deux seuils (prudent).
        let ids = m[2] ? [m[2]] : null;
        if (!ids) {
            const before = rwys.filter(r => r.at < m.index).pop() || rwys[0];
            ids = before?.ids?.length ? before.ids : null;
        }
        if (!ids) continue;
        const val = parseInt(m[3], 10);
        const metres = m[4] === 'FT' ? Math.floor(val * 0.3048) : val;
        for (const rwy of ids) out.push({ rwy, kind: m[1].toLowerCase(), m: metres });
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
