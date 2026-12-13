export const RDP_KINDS = new Set(['RESTRICTED', 'DANGER', 'PROHIBITED']);
export const RDP_COLOR = '#DC2626';
const TYPE_MAP = {
    0:  'OTHER',
    1:  'RESTRICTED',
    2:  'DANGER',
    3:  'PROHIBITED',
    4:  'CTR',
    5:  'TMZ',
    6:  'RMZ',
    7:  'TMA',
    8:  'TMA',
    9:  'TMA',
    10: 'OTHER',
    11: 'OTHER',
    12: 'OTHER',
    13: 'ATZ',
    14: 'ATZ',
    15: 'GLIDER',
    16: 'DANGER',
    17: 'PROHIBITED',
    18: 'RESTRICTED',
    19: 'RESTRICTED',
    20: 'RESTRICTED',
    21: 'RESTRICTED',
    22: 'RESTRICTED',
    23: 'ATZ',
    24: 'ATZ',
    25: 'RESTRICTED',
    26: 'CTA',
    27: 'OTHER',
    28: 'DROP',
    29: 'RESTRICTED',
    30: 'OTHER',
    31: 'OTHER',
    32: 'OTHER',
    33: 'SIV',
    34: 'CTA',
    35: 'OTHER',
    36: 'CTR',
};
const SIA_TYPE_MAP = {
    37: 'LTA',
    4:  'CTR',
    5:  'TMA',
    34: 'CTA',
    33: 'SIV',
    6:  'ATZ',
    3:  'PROHIBITED',
    15: 'RESTRICTED',
    2:  'DANGER',
    1:  'DROP',
    14: 'GLIDER',
    11: 'TMZ',
    12: 'RMZ',
};
const ICAO_CLASS_MAP = {
    0: 'A',
    1: 'B',
    2: 'C',
    3: 'D',
    4: 'E',
    5: 'F',
    6: 'G',
    7: 'SPECIAL',
    8: 'NA',
};
// Opacité de l'aplat d'une zone sélectionnée (clic sur la carte ou dans le panneau Route).
export const ZONE_HIGHLIGHT_FILL = 0.22;
// Zone R/D/P active maintenant d'après le dossier NOTAM (AZBA comprises) : elle « s'allume »,
// aplat rouge plus franc et halo (classe CSS zone-allumee).
export const ZONE_ACTIVE_FILL = 0.32;
export const AIRSPACE_STYLE = {
    CTR:    { color: '#0570C3', fill: 'rgba(5,112,195,0.10)', weight: 2, label: 'CTR',
              line: '#1A1A1A', lineW: 1.2, bandW: 12,
              dashArray: '14 5' },
    TMA:    { color: '#0570C3', fill: 'rgba(5,112,195,0.10)', weight: 2, label: 'TMA',
              line: '#1A1A1A', lineW: 1.2, bandW: 12 },
    CTA:    { color: '#3B82F6', fill: 'rgba(59,130,246,0.10)', weight: 1.5, label: 'CTA',
              line: '#1A1A1A', lineW: 1.2, bandW: 10 },
    LTA:    { color: '#204897', fill: 'rgba(49,121,206,0.10)', weight: 1, label: 'LTA' },
    ATZ:    { color: '#03318B', fill: 'rgba(3,49,139,0.06)', weight: 2.6, label: 'ATZ', dashArray: '0.1 5.5' },
    ACRO:   { color: '#A855F7', fill: 'rgba(168,85,247,0.08)', weight: 1, label: 'Voltige' },
    'A':    { color: '#DC2626', fill: 'rgba(220,38,38,0.10)',  weight: 1.5, label: 'A',
              line: '#DC2626', lineW: 1.2, slashes: true },
    'B':    { color: '#DC2626', fill: 'rgba(220,38,38,0.10)',  weight: 1.5, label: 'B',
              line: '#DC2626', lineW: 1.2, slashes: true },
    'C':    { color: '#F97316', fill: 'rgba(249,115,22,0.10)', weight: 1.5, label: 'C',
              line: '#F97316', lineW: 1.2, slashes: true },
    'D':    { color: '#FBBF24', fill: 'rgba(251,191,36,0.10)', weight: 1.5, label: 'D' },
    'E':    { color: '#38BDF8', fill: 'rgba(56,189,248,0.06)', weight: 1, label: 'E' },
    'G':    { color: '#94A3B8', fill: 'rgba(148,163,184,0.04)', weight: 0.8, label: 'G' },
    RMZ:    { color: '#1A1A1A', fill: 'rgba(26,26,26,0.06)', weight: 1.5, label: 'RMZ',
              line: '#1A1A1A', lineW: 2.4, dashArray: '5 5 14 5' },
    TMZ:    { color: '#1A1A1A', fill: 'rgba(26,26,26,0.06)', weight: 1.5, label: 'TMZ',
              line: '#1A1A1A', lineW: 2.4, dashArray: '5 5 14 5' },
    'GLIDER': { color: '#4ADE80', fill: 'rgba(74,222,128,0.08)', weight: 1, label: 'Planel' },
    'DROP': { color: '#94A3B8', fill: 'rgba(148,163,184,0.08)', weight: 1, label: 'Parachut.' },
    'RESTRICTED': { color: RDP_COLOR, fill: 'rgba(220,38,38,0.18)', weight: 2, label: 'Réglementée',
              line: RDP_COLOR, lineW: 1.2, hachures: true },
    'DANGER': { color: RDP_COLOR, fill: 'rgba(220,38,38,0.12)', weight: 2, label: 'Dangereuse',
              line: RDP_COLOR, lineW: 1.2, hachures: true },
    'PROHIBITED': { color: RDP_COLOR, fill: 'rgba(220,38,38,0.25)', weight: 2.5, label: 'Interdite',
              line: '#DC2626', lineW: 1.2, hachures: true, quadrillage: true },
    'SIV':   { color: '#2B5D34', fill: 'rgba(43,93,52,0.07)', weight: 2.5, label: 'SIV',
              line: '#2B5D34', lineW: 4, dashArray: '3 7.5' },
    'OTHER': { color: '#94A3B8', fill: 'rgba(148,163,184,0.06)', weight: 1, label: '?' },
};
// Légende SCAN OACI 2026, espaces contrôlés : TMA selon la classe (A rouge, B C D bleu, E bleu clair à bande double),
// CTR de classe B, C ou D en trait crénelé ; bande teintée comme la carte papier sur fond blanc.
export const OACI_CLASSE_STYLE = {
    A:   { line: '#E30817', lineW: 1, bande: '#E20A26', bandeOpacite: 0.65, bandW: 12 },
    BCD: { line: '#03318B', lineW: 1.2, bande: '#02339D', bandeOpacite: 0.55, bandW: 12 },
    E:   { line: '#204897', lineW: 1, bande: '#3179CE', bandeOpacite: 0.35, bandW: 24 },
};
export const OACI_CTR_STYLE = { lineW: 2.2, dashArray: '10 3' };
export function styleEspaceControle(kind, cls) {
    const base = AIRSPACE_STYLE[kind] || AIRSPACE_STYLE.OTHER;
    if (kind !== 'TMA' && kind !== 'CTR' && kind !== 'LTA') return base;
    const c = cls === 'A' ? 'A' : cls === 'E' ? 'E' : /^[BCD]$/.test(cls || '') ? 'BCD' : null;
    if (!c || (kind === 'CTR' && c !== 'BCD')) return base;
    const k = OACI_CLASSE_STYLE[c];
    return {
        ...base, color: k.line, line: k.line, lineW: k.lineW, bandW: k.bandW,
        bande: k.bande, bandeOpacite: k.bandeOpacite,
        ...(kind === 'CTR' ? { lineW: OACI_CTR_STYLE.lineW, dashArray: OACI_CTR_STYLE.dashArray } : { dashArray: undefined }),
    };
}
// Légende SCAN OACI 2026 : espace couvert jusqu'au FL 115 ou 3000 ft ASFC, le plus élevé des deux ; TMA et CTA de
// plancher au-dessus non représentées. Plancher ASFC masqué seulement à 11 500 ft ASFC et plus (au-dessus du FL 115
// sur tout relief) ; les LTA retenues (classe E, Alpes et Pyrénées) font exception. Zones P, R et D jamais filtrées.
export function espaceControleNonRepresente(kind, lim) {
    if ((kind !== 'TMA' && kind !== 'CTA') || !lim || !Number.isFinite(+lim.value)) return false;
    if (lim.unit === 6) return +lim.value >= 115;
    return lim.ref === 'ASFC' && _limitFt(lim) >= PLANCHER_ASFC_HORS_CARTE_FT;
}
export const PLANCHER_ASFC_HORS_CARTE_FT = 11500;
export function _ltaHorsCarte(as) {
    return /\bLTA\b/.test(String(as.name || as.designator || '').toUpperCase()) && !(as._sia && as.type === 37);
}
export const AIRSPACE_GROUPS = {
    ctr:    { kinds: ['CTR'], label: 'CTR', en: 'CTR', color: '#0570C3' },
    tma:    { kinds: ['TMA', 'LTA'], label: 'TMA', en: 'TMA', color: '#0570C3' },
    siv:    { kinds: ['SIV'], label: 'SIV', en: 'SIV', color: '#2B5D34' },
    atz:    { kinds: ['ATZ'], label: 'ATZ', en: 'ATZ', color: '#03318B' },
    rpd:    { kinds: ['RESTRICTED', 'PROHIBITED', 'DANGER', 'DROP'], label: 'Zones R · P · D', en: 'R · P · D areas', color: RDP_COLOR },
    tmz:    { kinds: ['TMZ', 'RMZ'], label: 'TMZ / RMZ', en: 'TMZ / RMZ', color: '#1A1A1A' },
    autres: { kinds: ['GLIDER', 'ACRO', 'OTHER'], label: 'Planeurs & autres', en: 'Glider & others', color: '#4ADE80' },
};
// Groupes filtrés par la jauge d'altitude de la carte (jauge-altitude-carte.js).
export const GROUPES_JAUGE = new Set(['ctr', 'tma', 'rpd', 'tmz']);
export const _KIND_TO_GROUP = (() => {
    const m = {};
    for (const [g, def] of Object.entries(AIRSPACE_GROUPS)) for (const k of def.kinds) m[k] = g;
    return m;
})();
export function _rdpKey(name) {
    const n = String(name || '').toUpperCase();
    const noZeros = (k) => k.replace(/^(.)0+(\d)/, '$1$2');
    // Suffixe de tronçon : A, A1, S12, S6.1 ou NS (tronçons RTBA), même forme que notamZoneKeys (azba.js).
    let m = n.match(/^LF-([RDP]\d+)(?: ?([A-Z]{1,2}(?:\d{1,2}(?:\.\d)?)?))?(?: ?(\(\d+\)))?(?![A-Z0-9]|\.\d)/);
    if (m) return noZeros(m[1] + (m[2] || '') + (m[3] || ''));
    m = n.match(/^([RDP]) ?(\d+)(?: ?([A-Z]{1,2}(?:\d{1,2}(?:\.\d)?)?))?(?: ?(\(\d+\)))?( |$)/);
    return m ? noZeros(m[1] + m[2] + (m[3] || '') + (m[4] || '')) : null;
}
export function _isZrt(name) {
    return /^ZRT\b/i.test(String(name || '').trim());
}
export const dropZrt = (items) => items.filter(it => !_isZrt(it.name));
export function _geomStats(z) {
    const lim = (l) => {
        if (!l || !Number.isFinite(+l.value)) return null;
        const u = String(l.unit ?? '').toUpperCase();
        if (u === '6' || u === 'FL') return Math.round(+l.value * 100);
        if (u === '1' || u === 'FT' || u === '') return Math.round(+l.value);
        if (u === 'M') return Math.round(+l.value * 3.28);
        return Math.round(+l.value);
    };
    const g = z.geometry;
    let bbox = null, area = 0, cx = 0, cy = 0, n = 0;
    if (g?.type === 'Point' && z.radius?.value > 0) {
        const [x, y] = g.coordinates;
        const d = z.radius.value / 60 / Math.cos(y * Math.PI / 180) || z.radius.value / 60;
        bbox = [x - d, y - z.radius.value / 60, x + d, y + z.radius.value / 60];
        area = Math.PI * (z.radius.value / 60) ** 2;
        cx = x; cy = y;
    } else {
        const ring = g?.coordinates?.[0];
        if (Array.isArray(ring) && ring.length >= 3) {
            let a = 90, b = -90, c = 180, d2 = -180, s = 0;
            for (let i = 0; i < ring.length; i++) {
                const [x, y] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
                s += x * y2 - x2 * y;
                if (y < a) a = y; if (y > b) b = y;
                if (x < c) c = x; if (x > d2) d2 = x;
                cx += x; cy += y; n++;
            }
            bbox = [c, a, d2, b];
            area = Math.abs(s) / 2;
            cx /= n; cy /= n;
        }
    }
    if (!bbox) return null;
    return { bbox, area, cx, cy, lo: lim(z.lowerLimit), up: lim(z.upperLimit) };
}
export function _geomDuplicate(a, b) {
    if (!a || !b) return false;
    const vertConnus = a.lo != null && b.lo != null && a.up != null && b.up != null;
    if (vertConnus && (Math.abs(a.lo - b.lo) > 200 || Math.abs(a.up - b.up) > 200)) return false;
    const strict = !vertConnus;
    const [ax0, ay0, ax1, ay1] = a.bbox, [bx0, by0, bx1, by1] = b.bbox;
    const iw = Math.min(ax1, bx1) - Math.max(ax0, bx0);
    const ih = Math.min(ay1, by1) - Math.max(ay0, by0);
    if (iw <= 0 || ih <= 0) return false;
    const iArea = iw * ih;
    const uArea = (ax1 - ax0) * (ay1 - ay0) + (bx1 - bx0) * (by1 - by0) - iArea;
    if (iArea / uArea < (strict ? 0.9 : 0.55)) return false;
    if (Math.hypot(a.cx - b.cx, a.cy - b.cy) > (strict ? 0.015 : 0.04)) return false;
    const r = a.area > 0 && b.area > 0 ? Math.max(a.area / b.area, b.area / a.area) : Infinity;
    return r <= (strict ? 1.06 : 1.45);
}
export function _decodeAirspace(as) {
    const typeName = _decodeType(as);
    const classLetter = _decodeIcaoClass(as);
    return { kind: typeName, classLetter };
}
export function _decodeType(as) {
    const map = as._sia ? SIA_TYPE_MAP : TYPE_MAP;
    if (typeof as.type === 'number' && map[as.type]) {
        return map[as.type];
    }

    const t = String(as.type || '').toUpperCase();
    if (t === 'CTR') return 'CTR';
    if (t === 'D') return 'DANGER';
    if (t === 'TMA') return 'TMA';
    if (t === 'CTA') return 'CTA';
    if (t === 'ATZ') return 'ATZ';
    if (t === 'RMZ') return 'RMZ';
    if (t === 'TMZ') return 'TMZ';
    if (t.includes('RESTRICTED') || t === 'R') return 'RESTRICTED';
    if (t.includes('DANGER') || t === 'Q') return 'DANGER';
    if (t.includes('PROHIBITED') || t === 'P') return 'PROHIBITED';
    if (t.includes('GLIDER') || t.includes('GLIDING')) return 'GLIDER';

    const name = String(as.name || as.designator || '').toUpperCase();
    if (/\bCTR\b/.test(name)) return 'CTR';
    if (/\bTMA\b/.test(name)) return 'TMA';
    if (/\bATZ\b/.test(name)) return 'ATZ';
    if (/\bRMZ\b/.test(name)) return 'RMZ';
    if (/\bTMZ\b/.test(name)) return 'TMZ';
    if (/RESTRICT|REGUL|RTBA|R\d{2,}/.test(name)) return 'RESTRICTED';
    if (/DANGER/.test(name)) return 'DANGER';
    if (/PROHIB/.test(name)) return 'PROHIBITED';
    if (/PARACHUTE|\bPA\b|\(PA\)/.test(name)) return 'DROP';
    if (/ACRO|VOLTIGE|AEROBAT/.test(name)) return 'ACRO';
    if (/GLIDER|PLANEUR|VOL.A.VOILE/.test(name)) return 'GLIDER';

    return 'OTHER';
}
export function _decodeIcaoClass(as) {
    if (typeof as.icaoClass === 'number') return ICAO_CLASS_MAP[as.icaoClass] || '';
    const c = String(as.icaoClass || (as._sia ? as.cl : '') || '').toUpperCase();
    return /^[A-G]$/.test(c) ? c : '';
}
export function _limitFt(lim) {
    if (!lim || !isFinite(lim.value)) return null;
    if (lim.unit === 6) return lim.value * 100;
    if (lim.unit === 0) return Math.round(lim.value * 3.28084);
    return Math.round(lim.value);
}
export function _limitTxt(lim) {
    const ft = _limitFt(lim);
    if (ft == null) return null;
    if (ft <= 0) return 'SFC';
    if (lim.ref === 'ASFC') return `${ft} ft sol`;
    if (lim.unit === 6) {
        return `FL${String(Math.round(ft / 100)).padStart(3, '0')}`;
    }
    return `${ft} ft AMSL`;
}
export function _baseFt(as) {
    return _limitFt(as.lowerLimit ?? as.lower) ?? 0;
}
// Plancher comparé à la jauge d'altitude de la carte. Un plancher en FL est une altitude-pression : par QNH bas,
// il est plus bas que FL × 100 (FL065 vers 5 850 ft à 990 hPa). Sans QNH sur la carte, on retire 1 000 ft
// (environ 28 ft par hPa, QNH jusqu'à 977 hPa) avant de masquer la zone (audit du 06/12/2026).
export const MARGE_FL_JAUGE_FT = 1000;
export function plancherJaugeFt(as) {
    const lim = as?.lowerLimit ?? as?.lower;
    const base = _limitFt(lim) ?? 0;
    return lim?.unit === 6 ? base - MARGE_FL_JAUGE_FT : base;
}
// Anneaux extérieurs d'un Polygon (un) ou d'un MultiPolygon (un par polygone).
export function anneauxExterieurs(geometry) {
    const c = geometry?.coordinates;
    if (!Array.isArray(c)) return [];
    const rings = geometry.type === 'MultiPolygon' ? c.map(p => p?.[0]) : [c[0]];
    return rings.filter(r => Array.isArray(r) && r.length && Array.isArray(r[0]));
}
// Premier anneau extérieur, que la géométrie soit un Polygon ou un MultiPolygon (audit du 06/12/2026).
export function premierAnneau(geometry) {
    const c = geometry?.coordinates;
    if (!Array.isArray(c)) return null;
    const ring = geometry.type === 'MultiPolygon' ? c[0]?.[0] : c[0];
    return Array.isArray(ring) && ring.length && Array.isArray(ring[0]) ? ring : null;
}
