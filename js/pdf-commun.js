export const PAGE = { w: 419.53, h: 595.32 };
export const INK = [17, 24, 39];
export const MUTED = [107, 114, 128];
export const LINE = [156, 163, 175];
export const DARK = [55, 65, 81];
export const BANDL = [229, 231, 235];
export const GREEN_BG = [232, 245, 233];
export const GREEN_INK = [27, 94, 32];
export const GREEN_BD = [102, 187, 106];
export const RED = [220, 38, 38];
export const BLUE = [2, 132, 199];
export const TEAL = [13, 148, 136];
export const AMBER = [180, 83, 9];
export const GREEN = [5, 150, 105];
export const REDTX = [185, 28, 28];
const CELL_BG = [243, 244, 246];
export const ORANGE_BG = [254, 234, 215];
export const ORANGE = [234, 88, 12];
export const AMBER_LN = [245, 158, 11];
export const PLOT_BG = [248, 250, 252];
export const SIV_MAP_LN = [56, 189, 248];
export const TRACE_VOL = [22, 163, 74];
export const SIV_TX = [10, 80, 140];
export const CAT_PRINT = {
    VMC: [5, 150, 105], MARGINAL: [2, 132, 199], IMC: [185, 28, 28],
};
export const SZ = { body: 9, title: 10, doc: 11, thead: 8 };
export const COLS = [17.8, 114, 146, 184, 214, 248, 290, 327.7, 365.2, 402.7];
export const ROW_H = 22;
export const N_ROWS = 9;
export function espacesFr(t) {
    return String(t).replace(/ ([:;!?»])/g, ' $1').replace(/« /g, '« ');
}
export function typographieFr(doc) {
    if (doc._typoFr) return doc;
    doc._typoFr = true;
    const texte = doc.text.bind(doc);
    doc.text = (t, ...r) => texte(Array.isArray(t) ? t.map(espacesFr) : (typeof t === 'string' ? espacesFr(t) : t), ...r);
    return doc;
}
export const ENTETE_BAS = 30.5;
export function entetePage(doc, titre, info = '') {
    const pw = doc.internal.pageSize.getWidth();
    const L = 16.4, W = pw - 2 * L;
    doc.setFillColor(17, 24, 39);
    doc.rect(L, 14.3, W, 16.2, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.doc); doc.setTextColor(255, 255, 255);
    doc.text(String(titre).replace(/→/g, '-'), L + W / 2, 25.2, { align: 'center' });
    if (info) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7);
        doc.text(String(info), L + W - 6, 25.2, { align: 'right' });
    }
    doc.setTextColor(...INK);
    return ENTETE_BAS;
}
export function _setInk(doc, rgb) { doc.setTextColor(rgb[0], rgb[1], rgb[2]); }
export function _wrap(doc, text, maxW) {
    const words = String(text || '').split(' ');
    const lines = [];
    let cur = '';
    for (const w of words) {
        const t = cur ? cur + ' ' + w : w;
        if (doc.getTextWidth(t) > maxW && cur) { lines.push(cur); cur = w; }
        else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
}
export function _trunc(doc, text, maxW) {
    let t = String(text ?? '');
    if (doc.getTextWidth(t) <= maxW) return t;
    while (t.length > 1 && doc.getTextWidth(t + '…') > maxW) t = t.slice(0, -1);
    return t + '…';
}
// Texte ramené à maxW : police réduite jusqu'à minSize, puis coupé sur `lignes` lignes, la dernière tronquée.
export function _ajuste(doc, text, maxW, size, minSize, lignes = 1) {
    const t = String(text ?? '');
    for (let sz = size; sz >= minSize - 1e-9; sz -= 0.5) {
        doc.setFontSize(sz);
        if (doc.getTextWidth(t) <= maxW) return { size: sz, lines: [t] };
    }
    doc.setFontSize(minSize);
    const coupees = lignes > 1 ? doc.splitTextToSize(t, maxW) : [t];
    const lines = coupees.slice(0, lignes);
    if (coupees.length > lignes) lines[lignes - 1] = coupees.slice(lignes - 1).join(' ');
    lines[lines.length - 1] = _trunc(doc, lines[lines.length - 1], maxW);
    return { size: minSize, lines };
}
export function _footer(doc, isFr) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6); _setInk(doc, MUTED);
    const pw = doc.internal.pageSize.getWidth(), ph = doc.internal.pageSize.getHeight();
    doc.text(isFr
        ? 'Document généré automatiquement — aide à la préparation. Vérifiez chaque valeur avant le vol (météo, POH, VAC, NOTAM).'
        : 'Automatically generated preparation aid — verify every value before flight (weather, POH, charts, NOTAM).',
        pw / 2, ph - 5.1, { align: 'center' });
}
export function _cell(doc, x, yc, w, h, label, value, opt = {}) {
    doc.setFillColor(...CELL_BG); doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
    doc.roundedRect(x, yc, w, h, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); _setInk(doc, MUTED);
    const lab = String(label).toUpperCase();
    const usable = w - 12;
    let uneLigne = null;
    for (let size = 6.5; size >= 5 && !uneLigne; size -= 0.5) {
        doc.setFontSize(size);
        if (doc.getTextWidth(lab) + lab.length * 0.5 <= usable) uneLigne = { size };
    }
    if (uneLigne) {
        doc.text(lab, x + 7, yc + 9, { charSpace: 0.5 });
    } else {
        let size = 6, lines;
        do {
            doc.setFontSize(size);
            lines = doc.splitTextToSize(lab, usable);
            size -= 0.5;
        } while (lines.length > 2 && size >= 4.5);
        doc.text(lines, x + 7, yc + 6.5, { lineHeightFactor: 1.15 });
    }
    doc.setFontSize(6.5);
    doc.setFont('courier', 'bold'); doc.setFontSize(opt.size || 10.5);
    _setInk(doc, opt.color || INK);
    const wrap = !uneLigne;
    if (opt.lignes === 2 && doc.getTextWidth(String(value ?? '—')) > w - 14) {
        const { lines } = _ajuste(doc, value, w - 14, (opt.size || 10.5) - 1, 7, 2);
        if (lines.length === 1) doc.text(lines[0], x + 7, yc + h - 7);
        else doc.text(lines, x + 7, yc + h - 13.5, { lineHeightFactor: 1.05 });
        return;
    }
    doc.text(_trunc(doc, value ?? '—', w - 14), x + 7, yc + h - (wrap ? 5 : 7));
}
export function _section(doc, L, R, title, ys) {
    doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
    doc.line(L, ys, R, ys);
    if (title) {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); _setInk(doc, MUTED);
        doc.text(String(title).toUpperCase(), L + 1.5, ys + 11, { charSpace: 0.6 });
        return ys + 16;
    }
    return ys + 6;
}
export function _alertBanner(doc, L, R, W, y, danger, text, neutre = false) {
    const [fond, trait, encre] = neutre ? [CELL_BG, LINE, INK]
        : danger ? [[254, 226, 226], [248, 113, 113], REDTX] : [[254, 243, 199], AMBER_LN, AMBER];
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5);
    const lines = _wrap(doc, text, W - 14);
    const h = Math.max(15, lines.length * 9 + 7);
    doc.setFillColor(...fond);
    doc.setDrawColor(...trait);
    doc.setLineWidth(0.5);
    doc.roundedRect(L, y, W, h, 2.5, 2.5, 'FD');
    _setInk(doc, encre);
    lines.forEach((l, i) => doc.text(l, L + 7, y + 10 + i * 9));
    return y + h + 8;
}
export function legPdfLabel(lg, fr = true, sep = '-') {
    const base = `${lg.from}${sep}${lg.to}`;
    if (lg.diversion) return `${base} (${fr ? 'dég.' : 'alt.'})`;
    if (lg.touch) return `${base} (T&G)`;
    if (lg.pose) return `${base} (${fr ? 'posé' : 'stop'})`;
    return base;
}
export function fiftyCell(fr, rawM, marM, pct) {
    // \u00ab corr. \u00bb : la distance inclut d\u00e9j\u00e0 densit\u00e9, vent et rev\u00eatement ; seule la marge s'ajoute (C-04, audit 09/11).
    const label = fr ? `Franch. 50\u00a0ft corr. / +${pct}\u00a0%` : `50\u00a0ft corr. / +${pct}%`;
    return [label, rawM != null ? `${rawM} / ${marM} m` : `${marM} m`];
}
