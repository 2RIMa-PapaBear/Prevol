export const RADIONAV_BLUE = '#174294';
export const RADIONAV_KINDS = ['vor', 'vor-dme', 'ndb', 'dme', 'tacan', 'vor-tacan'];
export const RADIONAV_KIND_LABEL = { vor: 'VOR', 'vor-dme': 'VOR-DME', ndb: 'NDB', dme: 'DME', tacan: 'TACAN', 'vor-tacan': 'VOR-TACAN' };
export const RADIONAV_DOC_SIZE = { vor: [43, 39], 'vor-dme': [50, 38], ndb: [78, 78], dme: [52, 39], tacan: [58, 55], 'vor-tacan': [58, 55] };
const MAP_SCALE = { vor: 0.55, 'vor-dme': 0.55, ndb: 0.385, dme: 0.55, tacan: 0.55, 'vor-tacan': 0.55 };
export function radionavMapSize(kind) {
    const [w, h] = RADIONAV_DOC_SIZE[kind] || [40, 40];
    const k = MAP_SCALE[kind] ?? 0.55;
    return [Math.round(w * k), Math.round(h * k)];
}

function _svg(kind, inner) {
    const [vw, vh] = RADIONAV_DOC_SIZE[kind];
    return `<svg viewBox="0 0 ${vw} ${vh}" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%;height:100%">${inner}</svg>`;
}
function _svgVor() {
    return _svg('vor',
        `<polygon points="1.5,19.5 9.5,2.5 33.5,2.5 41.5,19.5 33.5,36.5 9.5,36.5" stroke="${RADIONAV_BLUE}" stroke-width="3"/>`
        + `<circle cx="21.5" cy="19.5" r="3.5" fill="${RADIONAV_BLUE}"/>`);
}
function _svgVorDme() {
    return _svg('vor-dme',
        `<rect x="1.5" y="1.5" width="47" height="35" stroke="${RADIONAV_BLUE}" stroke-width="3"/>`
        + `<polygon points="2,19 14,2 36,2 48,19 36,36 14,36" stroke="${RADIONAV_BLUE}" stroke-width="2.8"/>`
        + `<circle cx="25" cy="19" r="3" fill="${RADIONAV_BLUE}"/>`);
}
function _svgNdb() {
    const cx = 39, cy = 39;
    const ring = (r, n) => {
        const c = 2 * Math.PI * r;
        return `<circle cx="${cx}" cy="${cy}" r="${r}" stroke="${RADIONAV_BLUE}" stroke-width="4" stroke-linecap="round" stroke-dasharray="0.01 ${(c / n - 0.01).toFixed(3)}"/>`;
    };
    return _svg('ndb',
        ring(20, 16) + ring(28, 21) + ring(36.5, 29)
        + `<circle cx="${cx}" cy="${cy}" r="12" stroke="${RADIONAV_BLUE}" stroke-width="2.6"/>`
        + `<circle cx="${cx}" cy="${cy}" r="2.6" fill="${RADIONAV_BLUE}"/>`);
}
function _svgDme() {
    return _svg('dme',
        `<rect x="2" y="2" width="48" height="35" stroke="${RADIONAV_BLUE}" stroke-width="3"/>`
        + `<circle cx="26" cy="19.5" r="2.6" fill="${RADIONAV_BLUE}"/>`);
}
const TACAN_D = 'M 18.0,0.0 L 0.0,31.1 L 14.8,42.6 L 31.1,68.9 L 31.1,83.6 L 68.9,83.6 L 68.9,67.2 L 86.9,37.7 L 98.4,29.5 L 78.7,0.0 L 68.9,6.6 L 31.1,6.6 Z M 21.3,8.2 L 27.9,11.5 L 70.5,11.5 L 77.0,8.2 L 90.2,27.9 L 82.0,34.4 L 62.3,67.2 L 62.3,77.0 L 60.7,78.7 L 37.7,78.7 L 36.1,77.0 L 36.1,65.6 L 16.4,34.4 L 8.2,29.5 Z M 49.2,32.8 L 47.5,34.4 L 45.9,34.4 L 44.3,36.1 L 44.3,42.6 L 47.5,45.9 L 52.5,45.9 L 55.7,42.6 L 55.7,36.1 L 54.1,34.4 L 52.5,34.4 L 50.8,32.8 Z';
function _svgTacan() {
    return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%;height:100%"><path fill="${RADIONAV_BLUE}" fill-rule="evenodd" d="${TACAN_D}"/></svg>`;
}
export const TACAN_PDF_PATH = [[[18.0,0.0],[0.0,31.1],[14.8,42.6],[31.1,68.9],[31.1,83.6],[68.9,83.6],[68.9,67.2],[86.9,37.7],[98.4,29.5],[78.7,0.0],[68.9,6.6],[31.1,6.6]],[[21.3,8.2],[27.9,11.5],[70.5,11.5],[77.0,8.2],[90.2,27.9],[82.0,34.4],[62.3,67.2],[62.3,77.0],[60.7,78.7],[37.7,78.7],[36.1,77.0],[36.1,65.6],[16.4,34.4],[8.2,29.5]],[[49.2,32.8],[47.5,34.4],[45.9,34.4],[44.3,36.1],[44.3,42.6],[47.5,45.9],[52.5,45.9],[55.7,42.6],[55.7,36.1],[54.1,34.4],[52.5,34.4],[50.8,32.8]]];
const VORTACAN_D = 'M 50.6,33.7 L 49.9,35.1 L 48.2,36.1 L 48.2,38.5 L 46.6,39.4 L 46.6,41.3 L 48.0,42.0 L 50.6,45.3 L 54.1,45.3 L 54.8,43.9 L 58.1,41.3 L 58.1,37.8 L 56.7,37.0 L 54.1,33.7 Z M 18.5,0.0 L 0.0,33.2 L 12.9,40.6 L 30.5,67.9 L 30.5,85.0 L 69.4,85.0 L 71.0,66.3 L 85.4,42.2 L 99.9,33.2 L 87.0,7.2 L 77.9,0.0 L 66.8,8.3 L 34.1,8.4 Z M 34.9,13.2 L 65.4,13.2 L 80.6,38.0 L 64.1,65.6 L 35.7,65.9 L 19.6,39.0 Z';
function _svgVorTacan() {
    return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%;height:100%"><path fill="${RADIONAV_BLUE}" fill-rule="evenodd" d="${VORTACAN_D}"/></svg>`;
}
export const VORTACAN_PDF_PATH = [[[50.6,33.7],[49.9,35.1],[48.2,36.1],[48.2,38.5],[46.6,39.4],[46.6,41.3],[48.0,42.0],[50.6,45.3],[54.1,45.3],[54.8,43.9],[58.1,41.3],[58.1,37.8],[56.7,37.0],[54.1,33.7]],[[18.5,0.0],[0.0,33.2],[12.9,40.6],[30.5,67.9],[30.5,85.0],[69.4,85.0],[71.0,66.3],[85.4,42.2],[99.9,33.2],[87.0,7.2],[77.9,0.0],[66.8,8.3],[34.1,8.4]],[[34.9,13.2],[65.4,13.2],[80.6,38.0],[64.1,65.6],[35.7,65.9],[19.6,39.0]]];

const _SYMBOLS = { vor: _svgVor, 'vor-dme': _svgVorDme, ndb: _svgNdb, dme: _svgDme, tacan: _svgTacan, 'vor-tacan': _svgVorTacan };
export function radionavSymbolSvg(kind) {
    const gen = _SYMBOLS[kind];
    if (!gen) throw new Error(`radionav : kind inconnu « ${kind} »`);
    return gen();
}
export function radionavFreqText(freq, kind) {
    if (freq == null) return '';
    // VHF toujours au format XXX.YYY ; NDB en kHz entiers.
    if (kind === 'tacan') return `(${(+freq).toFixed(3)})`;
    return kind === 'ndb' ? String(Math.round(freq)) : (+freq).toFixed(3);
}
export function radionavAnnotationHtml(kind, it, opts = {}) {
    // Échappement HTML par défaut : un appelant qui oublie `esc` n'injecte rien (audit du 06/12/2026).
    const esc = opts.esc || ((s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]));
    const dPrefix = (kind === 'vor-dme' || kind === 'dme' || kind === 'vor-tacan' || kind === 'tacan') ? '(D) ' : '';
    const freq = radionavFreqText(it.freq, kind);
    const box = `${dPrefix}${esc(it.ident)}${freq ? ' ' + freq : ''}`;
    const name = it.officialName ? `<span class="rn-name">${esc(it.officialName)}</span>` : '';
    return `<span class="rn-ann"><span class="rn-box">${name}${box}</span></span>`;
}
export function radionavLeaderLine(kind, annLift = 8, gap = 14) {
    const [w, h] = radionavMapSize(kind);
    const cx = w / 2, cy = h / 2;
    const px = w + gap, py = cy - annLift;
    const dx = px - cx, dy = py - cy;
    const rx = w / 2 - 1, ry = h / 2 - 1;
    const t = 1 / Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2);
    return [cx + dx * t, cy + dy * t, px, py];
}
export function radionavMarkerHtml(kind, it, opts = {}) {
    const [w, h] = radionavMapSize(kind);
    let html = radionavSymbolSvg(kind);
    if (opts.withLabel) {
        const [x1, y1, x2, y2] = radionavLeaderLine(kind);
        html += `<svg class="rn-lead" width="${w + 260}" height="${h + 120}" viewBox="0 ${-60} ${w + 260} ${h + 120}" style="position:absolute;left:0;top:${-60}px;overflow:visible;pointer-events:none">`
            + `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${RADIONAV_BLUE}" stroke-width="1.5"/></svg>`;
        html += radionavAnnotationHtml(kind, it, opts);
    }
    return html;
}
