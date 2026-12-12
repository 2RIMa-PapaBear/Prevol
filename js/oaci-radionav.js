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

const _f = (v) => +v.toFixed(2);
const _hexa = (cx, cy, rx, ry) => {
    const tf = rx * 0.5;
    return `M${cx - rx} ${cy} L${cx - rx + tf} ${cy - ry} L${cx + rx - tf} ${cy - ry} L${cx + rx} ${cy} L${cx + rx - tf} ${cy + ry} L${cx - rx + tf} ${cy + ry} Z`;
};
const _cadre = (x, y, w, h, r) => `M${x + r} ${y} L${x + w - r} ${y} A${r} ${r} 0 0 1 ${x + w} ${y + r} L${x + w} ${y + h - r} A${r} ${r} 0 0 1 ${x + w - r} ${y + h} L${x + r} ${y + h} A${r} ${r} 0 0 1 ${x} ${y + h - r} L${x} ${y + r} A${r} ${r} 0 0 1 ${x + r} ${y} Z`;
const _trace = (d, ep) => `<path d="${d}" fill="none" stroke="${RADIONAV_BLUE}" stroke-width="${ep}" stroke-linecap="round"/>`;
const _point = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${RADIONAV_BLUE}"/>`;
function _tacanTraces(vor) {
    const cx = 50, cy = 52, r = 30, e = 17;
    const pts = [];
    for (let i = 0; i < 6; i++) {
        const a = (-120 + i * 60) * Math.PI / 180;
        pts.push([_f(cx + r * Math.cos(a)), _f(cy + r * Math.sin(a))]);
    }
    const bloc = (i) => {
        const p = pts[i], q = pts[(i + 1) % 6];
        const mx = (p[0] + q[0]) / 2 - cx, my = (p[1] + q[1]) / 2 - cy, n = Math.hypot(mx, my);
        const nx = mx / n * e, ny = my / n * e;
        return `<path d="M${p[0]} ${p[1]} L${_f(p[0] + nx)} ${_f(p[1] + ny)} L${_f(q[0] + nx)} ${_f(q[1] + ny)} L${q[0]} ${q[1]} Z" fill="${RADIONAV_BLUE}"/>`;
    };
    return [0, 2, 4].map(bloc).join('')
        + _trace(`M${pts.map((p) => p.join(' ')).join(' L')} Z`, vor ? 9 : 4)
        + (vor ? _point(50, 52, 4) : `<circle cx="50" cy="52" r="4.5" fill="none" stroke="${RADIONAV_BLUE}" stroke-width="2.5"/>`);
}
export const RADIONAV_VB = { vor: [43, 39], 'vor-dme': [50, 38], ndb: [78, 78], dme: [52, 39], tacan: [100, 100], 'vor-tacan': [100, 100] };
export function radionavTraces(kind) {
    if (kind === 'vor') return _trace(_hexa(21.5, 19.5, 19.5, 17), 3) + _point(21.5, 19.5, 2.6);
    if (kind === 'vor-dme') return _trace(_cadre(2, 2, 46, 34, 4), 3) + _trace(_hexa(25, 19, 21, 15), 2.4) + _point(25, 19, 2.4);
    if (kind === 'dme') return _trace(_cadre(2.5, 2.5, 47, 34, 4), 3) + _point(26, 19.5, 2.4);
    if (kind === 'ndb') {
        const couronne = (r, n) => {
            let t = '';
            for (let i = 0; i < n; i++) {
                const a = i / n * 2 * Math.PI + (r % 2) * 0.1;
                t += _point(_f(39 + r * Math.cos(a)), _f(39 + r * Math.sin(a)), 1.7);
            }
            return t;
        };
        return couronne(19, 14) + couronne(27.5, 19) + couronne(36, 25)
            + `<circle cx="39" cy="39" r="10" fill="none" stroke="${RADIONAV_BLUE}" stroke-width="2.4"/>` + _point(39, 39, 2.4);
    }
    if (kind === 'tacan') return _tacanTraces(false);
    if (kind === 'vor-tacan') return _tacanTraces(true);
    throw new Error(`radionav : kind inconnu « ${kind} »`);
}
function _svgDe(kind) {
    const [vw, vh] = RADIONAV_VB[kind];
    return `<svg viewBox="0 0 ${vw} ${vh}" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%;height:100%">${radionavTraces(kind)}</svg>`;
}
export function radionavSymbolSvg(kind) {
    if (!RADIONAV_VB[kind]) throw new Error(`radionav : kind inconnu « ${kind} »`);
    return _svgDe(kind);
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
