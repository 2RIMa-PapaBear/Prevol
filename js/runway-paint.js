// Représentation des pistes selon leur revêtement, partagée par la rose des vents (engine.js)
// et le plan de piste du cadre Performances piste (takeoff-profile.js) : même rendu partout.
const RWY_FILL_FAMILIES = {
    ASP: 'asph', BIT: 'asph', MAC: 'asph', MIX: 'asph',
    CON: 'con', PEM: 'con', PER: 'con', COM: 'con', COP: 'con',
    MEM: 'mem', GRS: 'grs',
    GRE: 'gre', GRV: 'gre', CLA: 'gre', SAN: 'gre', COR: 'cor',
    LAT: 'lat', GVL: 'gvl', BRI: 'bri', PSP: 'psp',
    SNO: 'sno', ICE: 'sno', WAT: 'wat',
};
const TEINTES_PISTE = {
    asph: '#333944', con: '#4A5261', mem: '#3A3542', grs: '#3E7D4C', gre: '#6E5C42', cor: '#9C8271',
    lat: '#7A4A32', gvl: '#7C7268', bri: '#6B3B2C', psp: '#5B6673', sno: '#D7E6F0', wat: '#2C5B8F',
};
const FAMILLES_BALISEES = new Set(['asph', 'con', 'mem']);
export function teintePiste(surfCode) {
    const fam = surfCode ? RWY_FILL_FAMILIES[surfCode] : null;
    return fam ? { couleur: TEINTES_PISTE[fam], balisee: FAMILLES_BALISEES.has(fam) } : null;
}
// Numéros de seuil : blancs, détachés par un liseré sombre, sur tous les revêtements (comme une piste
// peinte) ; le trait de seuil vert reste le repère de la piste en service.
export function runwayNumberHalo(paint) {
    return {
        attrs: ' stroke="#05070A" stroke-width="2.4" stroke-linejoin="round" paint-order="stroke"',
        opp: 0.9, qfuFill: '#F8FAFC', oppFill: '#F8FAFC',
    };
}
// Peigne de seuil (bandes longitudinales entre le bout de piste et le numéro). Blanc, sauf sur la neige
// (gris ardoise) ; aucun sur l'eau, qui n'est pas peinte.
const DENTS = [-10.2, -7.4, -4.6, -1.8, 1.8, 4.6, 7.4, 10.2];
function _couleurPeigne(paint) {
    if (paint && paint.tdz === null) return null;
    return paint && paint.fill === '#D7E6F0' ? '#334155' : '#F8FAFC';
}
// Rose des vents (piste verticale 24 × 170 centrée sur cx, cy) : un peigne à chaque bout.
export function runwayThresholdKeysSvg(cx, cy, paint) {
    const col = _couleurPeigne(paint);
    if (!col) return '';
    const bout = (y1, y2) => DENTS.map(d => `<rect x="${(cx + d - 0.8).toFixed(1)}" y="${y1}" width="1.6" height="${y2 - y1}" fill="${col}" opacity="0.9"/>`).join('');
    return `<g class="rw-peigne">${bout(cy + 72, cy + 81)}${bout(cy - 81, cy - 72)}</g>`;
}
// Plan de piste horizontal { x, y, w, h, finVisible } : peigne au seuil de gauche, et à droite si la fin est visible.
export function runwayThresholdKeysHoriz(g, paint) {
    const col = _couleurPeigne(paint);
    if (!col) return '';
    const cy = g.y + g.h / 2, k = g.h / 24;
    const bout = (x1) => DENTS.map(d => `<rect x="${x1}" y="${(cy + d * k - 0.8 * k).toFixed(1)}" width="8" height="${(1.6 * k).toFixed(1)}" fill="${col}" opacity="0.9"/>`).join('');
    return `<g class="rw-peigne">${bout(g.x + 7.5)}${g.finVisible ? bout(g.x + g.w - 15.5) : ''}</g>`;
}
// geom (facultatif) : piste horizontale { x, y, w, h } du plan de piste (Performances piste).
// Sans geom : piste verticale 24 × 170 centrée sur (cx, cy), celle de la rose des vents.
export function runwaySurfacePaint(surfCode, cx, cy, uid, geom = null) {
    const fam = surfCode ? RWY_FILL_FAMILIES[surfCode] : null;
    if (!fam) return null;
    const horiz = !!geom;
    const X0 = horiz ? geom.x : cx - 12, Y0 = horiz ? geom.y : cy - 85;
    const X1 = X0 + 24;
    // Piste horizontale : le motif tourne d'un quart de tour, comme la piste elle-même
    const rot = horiz ? ` patternTransform="rotate(-90 ${X0} ${Y0})"` : '';
    const pat = (id, w, h, inner) =>
        `<pattern id="${uid}-rw-${id}" x="${X0}" y="${Y0}" width="${w}" height="${h}" patternUnits="userSpaceOnUse"${rot}>${inner}</pattern>`;
    // Dégradés transversaux : de gauche à droite sur la rose, de haut en bas sur le plan
    const travers = horiz ? 'x1="0" y1="0" x2="0" y2="1"' : 'x1="0" y1="0" x2="1" y2="0"';
    switch (fam) {
        case 'asph':
            return {
                defs: `<linearGradient id="${uid}-rw-asph" ${travers}><stop offset="0%" stop-color="#23272E"/><stop offset="50%" stop-color="#333944"/><stop offset="100%" stop-color="#23272E"/></linearGradient>`,
                fill: `url(#${uid}-rw-asph)`, over: '', extra: '', edge: true, tdz: '#0B0E14',
            };
        case 'con':
            return {
                defs: pat('joints', 24, 26,
                    `<line x1="${X0}" y1="${Y0}" x2="${X1}" y2="${Y0}" stroke="#2E3644" stroke-width="1.6" opacity="0.9"/>`),
                fill: '#4A5261', over: `url(#${uid}-rw-joints)`, extra: '', edge: true, tdz: '#0B0E14',
            };
        case 'mem':
            return {
                defs: `<linearGradient id="${uid}-rw-sheen" ${travers}><stop offset="0%" stop-color="#0D0F16" stop-opacity="0"/><stop offset="42%" stop-color="#8B87A0" stop-opacity="0.28"/><stop offset="58%" stop-color="#8B87A0" stop-opacity="0.28"/><stop offset="100%" stop-color="#0D0F16" stop-opacity="0"/></linearGradient>`,
                fill: '#3A3542', over: `url(#${uid}-rw-sheen)`, extra: '', edge: true, tdz: '#0B0E14',
            };
        case 'grs':
            return {
                defs: pat('grain', 13, 13,
                        `<circle cx="${X0 + 3}" cy="${Y0 + 3}" r="0.8" fill="#5FA76F" opacity="0.5"/>` +
                        `<circle cx="${X0 + 9}" cy="${Y0 + 7}" r="0.7" fill="#2C5C39" opacity="0.55"/>` +
                        `<circle cx="${X0 + 6}" cy="${Y0 + 11}" r="0.6" fill="#7CBD87" opacity="0.4"/>` +
                        `<circle cx="${X0 + 12}" cy="${Y0 + 1.5}" r="0.6" fill="#2C5C39" opacity="0.45"/>`) +
                    `<linearGradient id="${uid}-rw-worn" ${travers}><stop offset="0%" stop-color="#C7B678" stop-opacity="0"/><stop offset="50%" stop-color="#C7B678" stop-opacity="0.55"/><stop offset="100%" stop-color="#C7B678" stop-opacity="0"/></linearGradient>`,
                fill: '#3E7D4C', over: `url(#${uid}-rw-grain)`,
                extra: horiz ? _herbeHoriz(geom, uid) :
                    `<rect x="${X0}" y="${Y0}" width="24" height="170" rx="2" fill="url(#${uid}-rw-worn)"/>` +
                    `<line x1="${cx - 5}" y1="${cy - 81}" x2="${cx - 5}" y2="${cy + 81}" stroke="#9A8B57" stroke-width="1.1" opacity="0.35"/>` +
                    `<line x1="${cx + 5}" y1="${cy - 81}" x2="${cx + 5}" y2="${cy + 81}" stroke="#9A8B57" stroke-width="1.1" opacity="0.35"/>`,
                edge: false, tdz: '#5E4F2C',
            };
        case 'gre':
            return {
                defs: pat('speckfin', 14, 14,
                        `<circle cx="${X0 + 3}" cy="${Y0 + 3}" r="0.9" fill="#C9BFA8" opacity="0.5"/>` +
                        `<circle cx="${X0 + 10}" cy="${Y0 + 6}" r="0.7" fill="#3E3428" opacity="0.6"/>` +
                        `<circle cx="${X0 + 6}" cy="${Y0 + 11}" r="0.8" fill="#C9BFA8" opacity="0.4"/>` +
                        `<circle cx="${X0 + 12}" cy="${Y0 + 12}" r="0.6" fill="#3E3428" opacity="0.5"/>`),
                fill: '#6E5C42', over: `url(#${uid}-rw-speckfin)`, extra: '', edge: false, tdz: '#0B0E14',
            };
        case 'cor':
            return {
                defs: pat('speckfin', 14, 14,
                        `<circle cx="${X0 + 3}" cy="${Y0 + 3}" r="0.9" fill="#C9BFA8" opacity="0.5"/>` +
                        `<circle cx="${X0 + 10}" cy="${Y0 + 6}" r="0.7" fill="#3E3428" opacity="0.6"/>` +
                        `<circle cx="${X0 + 6}" cy="${Y0 + 11}" r="0.8" fill="#C9BFA8" opacity="0.4"/>` +
                        `<circle cx="${X0 + 12}" cy="${Y0 + 12}" r="0.6" fill="#3E3428" opacity="0.5"/>`),
                fill: '#9C8271', over: `url(#${uid}-rw-speckfin)`, extra: '', edge: false, tdz: '#0B0E14',
            };
        case 'lat':
            return {
                defs: pat('specklat', 12, 12,
                        `<circle cx="${X0 + 3}" cy="${Y0 + 4}" r="0.8" fill="#B07A5A" opacity="0.55"/>` +
                        `<circle cx="${X0 + 9}" cy="${Y0 + 9}" r="0.7" fill="#4E2C1C" opacity="0.55"/>` +
                        `<circle cx="${X0 + 8}" cy="${Y0 + 2}" r="0.6" fill="#D9A884" opacity="0.45"/>`),
                fill: '#7A4A32', over: `url(#${uid}-rw-specklat)`, extra: '', edge: false, tdz: '#0B0E14',
            };
        case 'gvl':
            return {
                defs: pat('speckgvl', 16, 16,
                        `<circle cx="${X0 + 4}" cy="${Y0 + 4}" r="1.5" fill="#93897C" opacity="0.55"/>` +
                        `<circle cx="${X0 + 12}" cy="${Y0 + 9}" r="1.3" fill="#57503F" opacity="0.6"/>` +
                        `<circle cx="${X0 + 7}" cy="${Y0 + 13}" r="1.2" fill="#A79D8E" opacity="0.5"/>`),
                fill: '#7C7268', over: `url(#${uid}-rw-speckgvl)`, extra: '', edge: false, tdz: '#0B0E14',
            };
        case 'bri':
            return {
                defs: pat('bricks', 24, 14,
                        `<line x1="${X0}" y1="${Y0 + 0.5}" x2="${X1}" y2="${Y0 + 0.5}" stroke="#4A271B" stroke-width="1.4"/>` +
                        `<line x1="${X0 + 6}" y1="${Y0 + 0.5}" x2="${X0 + 6}" y2="${Y0 + 14}" stroke="#4A271B" stroke-width="1.2" opacity="0.8"/>` +
                        `<line x1="${X0 + 18}" y1="${Y0 + 0.5}" x2="${X0 + 18}" y2="${Y0 + 14}" stroke="#4A271B" stroke-width="1.2" opacity="0.8"/>`),
                fill: '#6B3B2C', over: `url(#${uid}-rw-bricks)`, extra: '', edge: false, tdz: '#0B0E14',
            };
        case 'psp':
            return {
                defs: pat('rivets', 9, 9,
                    `<circle cx="${X0 + 4.5}" cy="${Y0 + 4.5}" r="1.1" fill="#39424E"/>`),
                fill: '#5B6673', over: `url(#${uid}-rw-rivets)`, extra: '', edge: false, tdz: '#0B0E14',
            };
        case 'sno':
            return {
                defs: pat('sparkle', 18, 18,
                        `<circle cx="${X0 + 4}" cy="${Y0 + 5}" r="0.7" fill="#FFFFFF" opacity="0.75"/>` +
                        `<circle cx="${X0 + 13}" cy="${Y0 + 11}" r="0.6" fill="#FFFFFF" opacity="0.55"/>` +
                        `<circle cx="${X0 + 9}" cy="${Y0 + 15}" r="0.5" fill="#EAF4FC" opacity="0.5"/>`),
                fill: '#D7E6F0', over: `url(#${uid}-rw-sparkle)`, extra: '', edge: false, tdz: '#5A6B7D',
            };
        case 'wat':
            return {
                defs: pat('waves', 22, 12,
                    `<path d="M ${X0 + 2} ${Y0 + 6} q3 -3 6 0 t6 0 t6 0" fill="none" stroke="#7FA8D9" stroke-width="1.1" opacity="0.5"/>`),
                fill: '#2C5B8F', over: `url(#${uid}-rw-waves)`, extra: '', edge: false, tdz: null,
            };
    }
    return null;
}
const TDZ_BAS = [
    [55.5, 138, 14, 0.50, 2.6], [58.2, 148, 11, 0.40, 2.2],
    [61.8, 142, 13, 0.45, 2.4], [64.5, 152, 10, 0.38, 2.2],
    [53.6, 154, 9, 0.34, 2.0], [66.6, 140, 12, 0.42, 2.2],
    [57.0, 162, 9, 0.30, 2.0], [63.0, 165, 8, 0.28, 2.0],
    [60.0, 158, 10, 0.33, 2.4], [54.8, 168, 7, 0.26, 1.8],
    [65.2, 172, 7, 0.24, 1.8], [59.0, 175, 6, 0.22, 1.8],
];
const TDZ_HAUT = [
    [56.2, 48, 11, 0.34, 2.2], [59.4, 56, 9, 0.30, 2.0],
    [62.6, 50, 10, 0.32, 2.0], [54.4, 60, 8, 0.26, 1.8],
    [65.4, 58, 8, 0.26, 1.8], [61.0, 66, 7, 0.24, 1.8],
    [57.8, 70, 6, 0.22, 1.8], [63.8, 74, 6, 0.20, 1.8],
];
const TDZ_SCALE = 170 / 190;
// geom (facultatif) : piste horizontale { x, y, w, h, finVisible }. Le seuil du bas de la rose
// (QFU en service) est à gauche du plan, celui du haut à droite.
export function runwayTdzMarksSvg(cx, cy, color, geom = null) {
    if (geom) return _tdzHoriz(geom, color);
    const one = ([mx, my, len, o, w]) => {
        const x = cx + (mx - 60);
        const y = cy + (my - 105) * TDZ_SCALE;
        return `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(y + len * TDZ_SCALE).toFixed(1)}" stroke="${color}" stroke-width="${(w * TDZ_SCALE).toFixed(1)}" opacity="${o}" stroke-linecap="round"/>`;
    };
    return `<g>${TDZ_BAS.map(one).join('')}${TDZ_HAUT.map(one).join('')}</g>`;
}

// Herbe sur piste horizontale : usure centrale et traces de roues parallèles à l'axe
function _herbeHoriz(g, uid) {
    const cy = g.y + g.h / 2;
    return `<rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" rx="2" fill="url(#${uid}-rw-worn)"/>` +
        `<line x1="${g.x + 4}" y1="${cy - 5}" x2="${g.x + g.w - 4}" y2="${cy - 5}" stroke="#9A8B57" stroke-width="1.1" opacity="0.35"/>` +
        `<line x1="${g.x + 4}" y1="${cy + 5}" x2="${g.x + g.w - 4}" y2="${cy + 5}" stroke="#9A8B57" stroke-width="1.1" opacity="0.35"/>`;
}
function _tdzHoriz(g, color) {
    const cy = g.y + g.h / 2, k = g.h / 24;
    const trait = (xa, my, mx, len, o, w) => {
        const yy = cy + (mx - 60) * k;
        const xb = xa - len * TDZ_SCALE;
        return `<line x1="${xa.toFixed(1)}" y1="${yy.toFixed(1)}" x2="${xb.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="${color}" stroke-width="${(w * TDZ_SCALE).toFixed(1)}" opacity="${o}" stroke-linecap="round"/>`;
    };
    // Distance au seuil identique à la rose : 85 px du centre à chaque bout
    const bas = TDZ_BAS.map(([mx, my, len, o, w]) => trait(g.x + 85 - (my - 105) * TDZ_SCALE, my, mx, len, o, w));
    const haut = g.finVisible === false ? [] : TDZ_HAUT.map(([mx, my, len, o, w]) => trait(g.x + g.w - ((my - 105) * TDZ_SCALE + 85), my, mx, len, o, w));
    return `<g>${bas.join('')}${haut.join('')}</g>`;
}
