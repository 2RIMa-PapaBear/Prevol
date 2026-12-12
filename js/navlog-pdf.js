
import { chartTopFt, chartStepFt, flightProfilePoints } from './route-elevation.js';

const PAGE = { w: 419.53, h: 595.32 };

const INK = [17, 24, 39];
const MUTED = [107, 114, 128];
const LINE = [156, 163, 175];
const DARK = [55, 65, 81];
const BANDL = [229, 231, 235];
const GREEN_BG = [232, 245, 233];
const GREEN_INK = [27, 94, 32];
const GREEN_BD = [102, 187, 106];
const RED = [220, 38, 38];
const BLUE = [2, 132, 199];
const TEAL = [13, 148, 136];
const AMBER = [180, 83, 9];
const GREEN = [5, 150, 105];
const REDTX = [185, 28, 28];
const CELL_BG = [243, 244, 246];
const ORANGE_BG = [254, 234, 215];
const ORANGE = [234, 88, 12];
const AMBER_LN = [245, 158, 11];
const PLOT_BG = [248, 250, 252];
const SIV_MAP_LN = [56, 189, 248];
const SIV_TX = [10, 80, 140];
const CAT_PRINT = {
    VMC: [5, 150, 105], MARGINAL: [2, 132, 199], IMC: [185, 28, 28],
};
const SZ = { body: 9, title: 10, doc: 11, thead: 8 };
const COLS = [17.8, 114, 146, 184, 214, 248, 290, 327.7, 365.2, 402.7];
const ROW_H = 22;
const N_ROWS = 9;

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
function _setInk(doc, rgb) { doc.setTextColor(rgb[0], rgb[1], rgb[2]); }
function _wrap(doc, text, maxW) {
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
function _trunc(doc, text, maxW) {
    let t = String(text ?? '');
    if (doc.getTextWidth(t) <= maxW) return t;
    while (t.length > 1 && doc.getTextWidth(t + '…') > maxW) t = t.slice(0, -1);
    return t + '…';
}
// Texte ramené à maxW : police réduite jusqu'à minSize, puis coupé sur `lignes` lignes, la dernière tronquée.
function _ajuste(doc, text, maxW, size, minSize, lignes = 1) {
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
function _footer(doc, isFr) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6); _setInk(doc, MUTED);
    const pw = doc.internal.pageSize.getWidth(), ph = doc.internal.pageSize.getHeight();
    doc.text(isFr
        ? 'Document généré automatiquement — aide à la préparation. Vérifiez chaque valeur avant le vol (météo, POH, VAC, NOTAM).'
        : 'Automatically generated preparation aid — verify every value before flight (weather, POH, charts, NOTAM).',
        pw / 2, ph - 5.1, { align: 'center' });
}
function _cell(doc, x, yc, w, h, label, value, opt = {}) {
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
function _section(doc, L, R, title, ys) {
    doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
    doc.line(L, ys, R, ys);
    if (title) {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); _setInk(doc, MUTED);
        doc.text(String(title).toUpperCase(), L + 1.5, ys + 11, { charSpace: 0.6 });
        return ys + 16;
    }
    return ys + 6;
}
function _alertBanner(doc, L, R, W, y, danger, text) {
    const lines = _wrap(doc, text, W - 14);
    const h = Math.max(15, lines.length * 9 + 7);
    doc.setFillColor(...(danger ? [254, 226, 226] : [254, 243, 199]));
    doc.setDrawColor(...(danger ? [248, 113, 113] : [245, 158, 11]));
    doc.setLineWidth(0.5);
    doc.roundedRect(L, y, W, h, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5);
    _setInk(doc, danger ? REDTX : AMBER);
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
// Champs à remplir du log de nav. jsPDF ne déplace pas les champs quand le dossier
// réordonne ses pages (movePage) : on note ici la page par son contenu, et les champs
// ne sont posés qu'à la fin, par poserChampsLog, une fois les pages à leur place.
function _noterChamp(doc, nom, x, y, w, h, opt = {}) {
    const info = doc.internal.getCurrentPageInfo();
    const page = doc.internal.pages[info.pageNumber];
    (doc.__champsLog ||= []).push({ nom, page, x, y, w, h, ...opt });
}
export function poserChampsLog(doc) {
    const champs = doc.__champsLog || [];
    if (!champs.length || typeof doc.AcroFormTextField !== 'function') return [];
    const pages = doc.internal.pages;
    const courante = doc.internal.getCurrentPageInfo().pageNumber;
    const poses = [];
    for (const c of champs) {
        const n = pages.indexOf(c.page);
        if (n < 1) continue;
        doc.setPage(n);
        const f = new doc.AcroFormTextField();
        f.fieldName = c.nom;
        f.x = c.x; f.y = c.y; f.width = c.w; f.height = c.h;
        f.textAlign = c.align || 'center';
        f.multiline = !!c.multiligne;
        doc.addField(f);
        poses.push({ nom: c.nom, page: n });
    }
    doc.setPage(courante);
    delete doc.__champsLog;
    return poses;
}
// jsPDF n'écrit pas de police (/DA) pour les champs texte : les lecteurs règlent alors la
// taille sur la hauteur du champ (pdf.js : environ hauteur / 1,6). 15 pt donnent un texte de 9 pt.
const H_CHAMP = 15;
export const CHAMP_HEA = (i) => `log.r${i}.hea`;
export const CHAMP_HRA = (i) => `log.r${i}.hra`;

function _drawNavTable(doc, rows, fr, top, nRows, offset = 0) {
    const T_HEAD_H = 27;
    const headers = fr
        ? [['FROM/TO'], ['Dist', 'restante'], ['Distance'], ['Z sécu', '±5 NM'], ['Z', 'retenue'], ['RM/CM'], ['Tsv/Tav'], ['HEA'], ['HRA']]
        : [['FROM/TO'], ['Dist', 'rem.'], ['Distance'], ['MSA', '±5 NM'], ['Alt', 'sel'], ['RM/CM'], ['ETE', 'c/w'], ['ETA'], ['ATA']];
    doc.setFillColor(...BANDL);
    doc.rect(COLS[0], top, COLS[COLS.length - 1] - COLS[0], T_HEAD_H, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.thead); _setInk(doc, INK);
    headers.forEach((lines, i) => {
        const cx = (COLS[i] + COLS[i + 1]) / 2;
        if (lines.length === 2) {
            doc.text(lines[0], cx, top + 12.5, { align: 'center' });
            doc.text(lines[1], cx, top + 21.5, { align: 'center' });
        } else {
            doc.text(lines[0], cx, top + 17, { align: 'center' });
        }
    });
    const nData = Math.min((rows || []).length, nRows);
    for (let r = 0; r < nRows; r++) {
        const yTop = top + T_HEAD_H + r * ROW_H;
        const base = yTop + 14.5;
        if (r < nData) {
            const row = rows[r];
            let lab = legPdfLabel(row, fr);
            doc.setFont('helvetica', row.diversion ? 'bolditalic' : 'bold');
            doc.setFontSize(SZ.body);
            if (doc.getTextWidth(lab) > COLS[1] - COLS[0] - 4) doc.setFontSize(7);
            if (doc.getTextWidth(lab) > COLS[1] - COLS[0] - 4) lab = _trunc(doc, lab, COLS[1] - COLS[0] - 4);
            _setInk(doc, row.diversion ? AMBER : INK);
            doc.text(lab, (COLS[0] + COLS[1]) / 2, base, { align: 'center' });
            doc.setFont('helvetica', 'normal'); doc.setFontSize(SZ.body); _setInk(doc, INK);
            const cells = [row.distRemain, row.dist, row.zSecu, row.zRet, `${row.rm}/${row.cm}`, '', '', ''];
            cells.forEach((v, i) => {
                if (v !== '' && v != null) doc.text(String(v), (COLS[i + 1] + COLS[i + 2]) / 2, base, { align: 'center' });
            });
            if (row.tsv !== '' && row.tav !== '') {
                const cx = (COLS[6] + COLS[7]) / 2;
                const sep = `${row.tsv}/`;
                doc.setFont('helvetica', 'normal');
                const w1 = doc.getTextWidth(sep);
                doc.setFont('helvetica', 'bold');
                const w2 = doc.getTextWidth(String(row.tav));
                const x0 = cx - (w1 + w2) / 2;
                doc.setFont('helvetica', 'normal'); _setInk(doc, INK);
                doc.text(sep, x0, base);
                doc.setFont('helvetica', 'bold');
                doc.text(String(row.tav), x0 + w1, base);
            }
            _noterChamp(doc, CHAMP_HEA(offset + r), COLS[7] + 1, yTop + (ROW_H - H_CHAMP) / 2, COLS[8] - COLS[7] - 2, H_CHAMP);
            _noterChamp(doc, CHAMP_HRA(offset + r), COLS[8] + 1, yTop + (ROW_H - H_CHAMP) / 2, COLS[9] - COLS[8] - 2, H_CHAMP);
        }
        doc.setDrawColor(...LINE); doc.setLineWidth(0.4);
        doc.line(COLS[0], yTop + ROW_H, COLS[COLS.length - 1], yTop + ROW_H);
    }
    doc.setDrawColor(...LINE); doc.setLineWidth(0.4);
    for (let i = 1; i < COLS.length - 1; i++) doc.line(COLS[i], top, COLS[i], top + T_HEAD_H + nRows * ROW_H);
    doc.setDrawColor(...INK); doc.setLineWidth(0.6);
    doc.rect(COLS[0], top, COLS[COLS.length - 1] - COLS[0], T_HEAD_H + nRows * ROW_H, 'S');
}
function _drawChecksBlock(doc, fr) {
    const GUT = 5;
    const COL_W = (386.3 - 2 * GUT) / 3;
    const colX = (k) => 16.4 + k * (COL_W + GUT);
    const CHECKS = fr
        ? ['Check Croisière', 'Check Point Tournant', 'Check Vent Arrière']
        : ['Cruise check', 'Turning point check', 'Downwind check'];
    CHECKS.forEach((lab, k) => {
        doc.setFillColor(...DARK);
        doc.rect(colX(k), 486.7, COL_W, 12.1, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.title); _setInk(doc, [255, 255, 255]);
        doc.text(lab, colX(k) + COL_W / 2, 496.2, { align: 'center' });
    });
    doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
    doc.rect(16.4, 503.8, 386.3, 77.1, 'S');
    for (let k = 1; k <= 2; k++) doc.line(colX(k) - GUT / 2, 503.8, colX(k) - GUT / 2, 580.9);
    const LEGEND = fr
        ? [
            [['P', 'Paramètres'], ['I', 'Instruments'], ['A', 'Altitude'], ['G', 'Gyro / Cap'], ['E', 'Essence'], ['R', 'Radio/Radio Nav']],
            [['T', 'Top / Estimé Point Suiv.'], ['R', 'Route / Cap'], ['A', 'Altitude'], ['M', 'Moteur / Météo'], ['E', 'Essence'], ['R', 'Radio/Radio Nav']],
            [['D', 'Dégivrage'], ['R', 'Richesse'], ['A', 'Altitude'], ['G', 'Gyro / Cap'], ['E', 'Essence'], ['R', 'Radio/Radio Nav']],
        ]
        : [
            [['P', 'Parameters'], ['I', 'Instruments'], ['A', 'Altitude'], ['G', 'Gyro / Hdg'], ['E', 'Fuel'], ['R', 'Radio/Nav']],
            [['T', 'ETA next WPT'], ['R', 'Route / Hdg'], ['A', 'Altitude'], ['M', 'Engine / Wx'], ['E', 'Fuel'], ['R', 'Radio/Nav']],
            [['D', 'De-ice'], ['R', 'Mixture'], ['A', 'Altitude'], ['G', 'Gyro / Hdg'], ['E', 'Fuel'], ['R', 'Radio/Nav']],
        ];
    const LEG_X = [0, 1, 2].map(k => colX(k) + 4);
    LEGEND.forEach((col, c) => {
        col.forEach(([letter, meaning], r) => {
            const y = 512.3 + r * 11.5;
            doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.body); _setInk(doc, INK);
            doc.text(letter, LEG_X[c], y);
            doc.setFont('helvetica', 'normal');
            doc.text(`: ${meaning}`, LEG_X[c] + 8, y);
        });
    });
}
const SUITE_TOP = 46;
const SUITE_ROWS = 18;

function _drawLogContinuation(doc, d) {
    const fr = d.isFr !== false;
    const rows = d.rows || [];
    for (let i = N_ROWS; i < rows.length; i += SUITE_ROWS) {
        const chunk = rows.slice(i, i + SUITE_ROWS);
        doc.addPage([PAGE.w, PAGE.h], 'portrait');
        doc.setFont('helvetica', 'normal');
        doc.setFillColor(17, 24, 39);
        doc.rect(16.4, 14.3, 386.3, 16.2, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.doc); _setInk(doc, [255, 255, 255]);
        doc.text(fr ? 'VFR Flight Log (suite)' : 'VFR Flight Log (cont.)', PAGE.w / 2, 25.2, { align: 'center' });
        doc.setDrawColor(...INK); doc.setLineWidth(0.8);
        doc.rect(15, 29.9, 388.6, 551.9, 'S');
        _drawNavTable(doc, chunk, fr, SUITE_TOP, SUITE_ROWS, i);
        _drawChecksBlock(doc, fr);
        _footer(doc, fr);
    }
}

export function drawNavLogPdf(jsPDFCtor, d) {
    const doc = new jsPDFCtor({ unit: 'pt', format: [PAGE.w, PAGE.h], orientation: 'portrait' });
    if (d.isFr !== false) typographieFr(doc);
    doc.setFont('helvetica', 'normal');
    const fr = d.isFr !== false;
    const _field = (label, value, x, y) => {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(SZ.body); _setInk(doc, INK);
        doc.text(label, x, y);
        const vx = x + doc.getTextWidth(label) + 3;
        if (value != null && value !== '') {
            doc.setFont('helvetica', 'bold');
            doc.text(String(value), vx, y);
        }
        return vx;
    };
    const _rule = (x1, x2, y) => { doc.setDrawColor(...LINE); doc.setLineWidth(0.4); doc.line(x1, y + 1.2, x2, y + 1.2); };
    doc.setFillColor(17, 24, 39);
    doc.rect(16.4, 14.3, 386.3, 16.2, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.doc); _setInk(doc, [255, 255, 255]);
    doc.text('VFR Flight Log', PAGE.w / 2, 25.2, { align: 'center' });
    doc.setDrawColor(...INK); doc.setLineWidth(0.8);
    doc.rect(15, 29.9, 388.6, 551.9, 'S');
    doc.setFillColor(...DARK);
    doc.rect(16.4, 35.4, 386.3, 14.3, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.title); _setInk(doc, [255, 255, 255]);
    doc.text(fr ? 'Pilote / Détail vol' : 'Pilot / Flight details', 46.1, 45.4);
    doc.text(fr ? 'Avion' : 'Aircraft', 242.5, 45.4, { align: 'center' });
    doc.text(fr ? 'Paramètres' : 'Parameters', 346.3, 45.4, { align: 'center' });
    const PAD = 6;
    doc.setDrawColor(...LINE); doc.setLineWidth(0.4);
    doc.line(195, 49.7, 195, 92);
    doc.line(290, 49.7, 290, 92);

    const ROWS_Y = [50.9, 65.1, 79.2, 93.4, 107.5, 121.7, 135.9];
    const B = i => ROWS_Y[i] + 10.4;
    // Ligne à compléter + champ posé dessus (même emprise que le trait).
    const _blanc = (nom, x1, x2, y) => { _rule(x1, x2, y); _noterChamp(doc, nom, x1, y - 11, x2 - x1, 13.5, { align: 'left' }); };
    let vx = _field(fr ? 'Pilote :' : 'Pilot:', '', 17.8, B(0)); _blanc('pilote', vx + 2, 188, B(0));
    vx = _field(fr ? 'Hr Départ :' : 'Dep time:', '', 17.8, B(1)); _blanc('hrDep', vx + 2, 188, B(1));
    vx = _field(fr ? 'Hr Arrivée :' : 'Arr time:', '', 17.8, B(2)); _blanc('hrArr', vx + 2, 188, B(2));
    vx = _field(fr ? 'Horomètre Départ :' : 'Hobbs start:', '', 17.8, B(3)); _blanc('horoDep', vx + 2, 188, B(3));
    vx = _field(fr ? 'Horomètre Arrivée :' : 'Hobbs end:', '', 17.8, B(4)); _blanc('horoArr', vx + 2, 188, B(4));
    _field(fr ? 'Distance :' : 'Distance:', `${d.distanceNm ?? ''} NM`, 17.8, B(5));
    _field(fr ? 'Temps de vol :' : 'Flight time:', d.timeLabel ?? '', 17.8, B(6));
    _field(fr ? 'Type :' : 'Type:', d.aircraftType || '', 195 + PAD, B(0));
    _field(fr ? 'Immat :' : 'Reg:', d.aircraftReg || '', 195 + PAD, B(1));
    vx = _field('C/sign:', '', 195 + PAD, B(2)); _blanc('callsign', vx + 2, 290 - PAD, B(2));
    _field('QNH:', d.qnh || '', 290 + PAD, B(0));
    _field(fr ? 'Vent :' : 'Wind:', d.windDir != null ? `${d.windDir}/${String(d.windKt ?? '').padStart(2, '0')} Kt` : '', 290 + PAD, B(1));
    _field(fr ? 'Piste en service :' : 'Runway:', d.runway || '', 290 + PAD, B(2));
    doc.setFillColor(...GREEN_BG); doc.setDrawColor(...GREEN_BD); doc.setLineWidth(0.6);
    doc.rect(195, 92, 95, 56.8, 'FD');
    const TSP = fr
        ? [['7500', 'Détournement'], ['7600', 'Panne radio'], ['7700', 'Détresse'], ['7000', 'VFR']]
        : [['7500', 'Diversion'], ['7600', 'Radio failure'], ['7700', 'Emergency'], ['7000', 'VFR']];
    TSP.forEach(([code, lab], i) => {
        const y = [93.4, 107.5, 121.2, 135.4][i] + 10.2;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.body); _setInk(doc, INK);
        doc.text(code, 195 + PAD, y);
        const w = doc.getTextWidth(code);
        doc.setFont('helvetica', 'normal'); _setInk(doc, GREEN_INK);
        doc.text(` : ${lab}`, 195 + PAD + w, y);
    });
    doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
    doc.rect(290, 92, 112.7, 56.8, 'S');
    const FRQ = fr
        ? [
            ['123.500', 'Aérodrome', false],
            ['130.000', 'Fréq. montagne', false],
            ['123.450', 'Comm/aéronefs', false],
            ['121.500', 'Fréq. détresse', true],
        ]
        : [
            ['123.500', 'Airfield', false],
            ['130.000', 'Mountain', false],
            ['123.450', 'Air-to-air', false],
            ['121.500', 'Distress', true],
        ];
    FRQ.forEach(([f, lab, isRed], i) => {
        const y = [93.4, 108.2, 122.4, 136.5][i] + 10.2;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.body);
        _setInk(doc, isRed ? RED : INK);
        doc.text(f, 290 + PAD, y);
        doc.setFont('helvetica', 'normal');
        _setInk(doc, isRed ? RED : MUTED);
        doc.text(lab, 334, y);
    });
    const FPL_LINES = fr
        ? [
            // AIP France ENR 1.10 et FRA.4001 : 30 min en VFR intérieur, 60 min pour un vol qui franchit une frontière (R137).
            ['Plan de vol ATS : ', 'dépôt au moins 30 min avant le départ en VFR intérieur · 60 min si le vol franchit une frontière'],
            ['Clôture obligatoire : ', 'compte rendu d\u2019arrivée dès l\u2019atterrissage — sinon déclenchement des recherches'],
        ]
        : [
            ['ATS flight plan: ', 'file at least 30 min before departure for domestic VFR · 60 min if the flight crosses a border'],
            ['Mandatory closure: ', 'arrival report right after landing — otherwise search and rescue'],
        ];
    // Vol transfrontalier (js/frontieres.js) : la première ligne passe en rouge, avec la frontière franchie.
    if (d.pdv) FPL_LINES[0] = [d.pdv.lead, d.pdv.suite, true];
    FPL_LINES.forEach(([lead, rest, alerte], i) => {
        const yLine = [158, 166.6][i];
        let x = 17.9;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(7); _setInk(doc, alerte ? RED : GREEN_INK);
        doc.text(lead, x, yLine);
        x += doc.getTextWidth(lead) + 1.5;
        doc.setFont('helvetica', 'normal');
        // Bord utile de la bande : 3 pt avant son cadre (402,7 pt).
        const { lines } = _ajuste(doc, rest, 399.7 - x, 7, 5.5);
        doc.text(lines[0], x, yLine);
    });
    doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.title); _setInk(doc, INK);
    doc.text(fr ? 'Notes :' : 'Notes:', 18.2, 177.9);
    doc.setFont('courier', 'normal'); doc.setFontSize(7.5); _setInk(doc, INK);
    const noteLines = d.metarRaw ? _wrap(doc, d.metarRaw, 380) : [];
    noteLines.slice(0, 2).forEach((l, i) => doc.text(l, 17.9, 184.5 + i * 13));
    if (noteLines.length > 2) doc.text('…', 380, 210.5);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.4);
    for (let i = 0; i < 6; i++) doc.line(17.9, 188 + i * 13, 402.7, 188 + i * 13);
    // Notes libres : les lignes laissées par le METAR (deux premières lignes réservées).
    _noterChamp(doc, 'notes', 17.9, 201.5, 402.7 - 17.9, 252 - 201.5, { align: 'left', multiligne: true, taille: 8.5 });
    _drawNavTable(doc, d.rows || [], fr, 256, N_ROWS);
    _drawChecksBlock(doc, fr);

    _footer(doc, !(d.calc?.isFr === false || d.perf?.isFr === false));
    if ((d.rows || []).length > N_ROWS) _drawLogContinuation(doc, d);
    if (d.calc && !d.calc.local) {
        _drawCalcPage(doc, d.calc);
        if (d.calc._legsContinuation?.length) _drawLegsContinuation(doc, d.calc);
    }
    if (d.perf) _drawPerfPage(doc, d.perf);
    if (d.perf?.stopLandings?.length) _drawStopLandingsPage(doc, d.perf);
    if (d.centro) _drawCentroPage(doc, d.centro);

    return doc;
}
export function drawElevationProfilePage(doc, pr) {
    const fr = pr.isFr !== false;
    doc.addPage([PAGE.h, PAGE.w], 'landscape');

    const L = 16.4, R = PAGE.h - 16.4, W = R - L, MID = (L + R) / 2;
    doc.setFillColor(17, 24, 39);
    doc.rect(L, 14.3, W, 16.2, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.doc); _setInk(doc, [255, 255, 255]);
    doc.text(fr ? 'Profil d\u2019élévation de la route' : 'Route elevation profile', MID, 25.2, { align: 'center' });
    doc.setDrawColor(...INK); doc.setLineWidth(0.8);
    doc.rect(L - 1.4, 29.9, W + 2.8, PAGE.w - 29.9 - 12, 'S');
    doc.setFont('courier', 'normal'); doc.setFontSize(8); _setInk(doc, MUTED);
    doc.text(`${pr.fromIcao ?? ''} - ${pr.toIcao ?? ''} · ${pr.distTotalKm} km`, L + 1.5, 45);
    if (pr.espacesIncomplets) {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8); _setInk(doc, REDTX);
        doc.text(fr ? 'ESPACES AÉRIENS INCOMPLETS : zones manquantes possibles, vérifiez la carte' : 'INCOMPLETE AIRSPACE: zones may be missing, check the chart', R - 1.5, 45, { align: 'right' });
    }
    _drawElevationChart(doc, pr, L, R, 52, fr, 220);

    _footer(doc, fr);
    return doc;
}
function _drawCalcPage(doc, c) {
    const fr = c.isFr !== false;
    doc.addPage([PAGE.w, PAGE.h], 'portrait');
    doc.setFont('helvetica', 'normal');

    const L = 16.4, R = 402.7, W = R - L, MID = (L + R) / 2;
    const FRAME_BOT = 581.8;
    const pad3 = (v) => String(v ?? '').padStart(3, '0');
    const cell = (x, yc, w, h, label, value, opt) => _cell(doc, x, yc, w, h, label, value, opt);
    const section = (title, ys) => _section(doc, L, R, title, ys);
    doc.setFillColor(17, 24, 39);
    doc.rect(16.4, 14.3, 386.3, 16.2, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.doc); _setInk(doc, [255, 255, 255]);
    doc.text(fr ? 'Calcul de navigation' : 'Flight plan', MID, 25.2, { align: 'center' });
    doc.setDrawColor(...INK); doc.setLineWidth(0.8);
    doc.rect(15, 29.9, 388.6, 551.9, 'S');
    doc.setFont('courier', 'normal'); doc.setFontSize(8); _setInk(doc, MUTED);
    doc.text(_ajuste(doc, c.routeTitle || `${c.fromIcao} - ${c.toIcao}`, 403.6 - 3 - (L + 1.5), 8, 5.5).lines[0], L + 1.5, 45);
    doc.setFontSize(8);
    const RIGHT_X = MID + 12, HALF_W = 180;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); _setInk(doc, MUTED);
    doc.text(fr ? 'DÉPART' : 'FROM', L + 1.5, 57, { charSpace: 0.6 });
    doc.text(fr ? 'DESTINATION' : 'TO', RIGHT_X, 57, { charSpace: 0.6 });
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); _setInk(doc, INK);
    doc.text(_trunc(doc, `${c.fromIcao} · ${c.fromName}`, HALF_W), L + 1.5, 69);
    doc.text(_trunc(doc, `${c.toIcao} · ${c.toName}`, HALF_W), RIGHT_X, 69);
    doc.setDrawColor(...MUTED); doc.setLineWidth(0.9);
    doc.line(MID - 6, 65.5, MID + 7, 65.5);
    doc.line(MID + 2.5, 61.5, MID + 7, 65.5);
    doc.line(MID + 2.5, 69.5, MID + 7, 65.5);
    let y = 80;
    cell(L, y, W, 29, fr ? 'Waypoints (optionnel)' : 'Waypoints (optional)',
         c.waypoints || '—', { color: c.waypoints ? BLUE : MUTED, lignes: 2 });
    y += 33;
    const pw = (W - 4 * 7 - 68) / 4;
    cell(L, y, pw, 29, fr ? 'Alt. croisière (ft)' : 'Cruise alt (ft)', c.cruiseAltFt ?? '—', { color: BLUE });
    const srcLbl = c.perfSource === 'manual' ? (fr ? ' · saisie manuelle' : ' · manual entry') : (c.perfSource ? (fr ? ' · fiche avion' : ' · aircraft sheet') : '');
    cell(L + pw + 7, y, pw, 29, (fr ? 'Vitesse air (kt)' : 'TAS (kt)') + srcLbl, c.tasKt ?? '—', { color: BLUE });
    cell(L + 2 * (pw + 7), y, pw, 29, (fr ? 'Conso (L/h)' : 'Burn (L/h)') + (c.perfSource ? (fr ? ' · fiche avion' : ' · aircraft sheet') : ''), c.fuelBurnLph ?? '—', { color: BLUE });
    cell(L + 3 * (pw + 7), y, pw, 29, (fr ? 'Départ' : 'Departure') + (c.departJour ? ' ' + c.departJour : '') + ' (UTC)',
         c.departHeure || '—', { color: c.departHeure ? BLUE : MUTED });
    cell(L + 4 * (pw + 7), y, 68, 29, fr ? 'Vol de nuit' : 'Night',
         c.isNight ? (fr ? 'Oui' : 'Yes') : (fr ? 'Non' : 'No'), { color: BLUE });
    y += 35;
    const cw4 = (W - 3 * 7) / 4;
    // En multi-étapes, cap, vent et dérive de ces cases sont ceux de la 1re branche : l'étiquette le dit, le détail
    // par branche suit plus bas (audit du 06/12/2026).
    const b1 = c.isMultiLeg ? (fr ? ' · 1re branche' : ' · 1st leg') : '';
    y = section(null, y);
    cell(L, y, cw4, 29, fr ? 'Distance' : 'Distance', `${c.distanceNm ?? '—'} NM`, { size: 9.5 });
    cell(L + cw4 + 7, y, cw4, 29, (fr ? 'Cap vrai (TC)' : 'True course') + b1, `${pad3(c.trueCourse)}°`);
    cell(L + 2 * (cw4 + 7), y, cw4, 29, (fr ? 'Cap magnétique' : 'Magnetic heading') + b1,
         `${pad3(c.magHeading)}°`, { color: BLUE, size: 12 });
    cell(L + 3 * (cw4 + 7), y, cw4, 29, fr ? 'Déclinaison' : 'Declination',
         `${(c.declination ?? 0) > 0 ? '+' : ''}${c.declination ?? 0}°`);
    y += 33;
    y = section(null, y);
    cell(L, y, cw4, 29, (fr ? `Vent à ${c.cruiseAltFt ?? ''} ft` : `Wind at ${c.cruiseAltFt ?? ''} ft`) + b1,
         c.wind ? `${pad3(c.wind.dir)}° / ${c.wind.speedKt} kt` : '—', { size: 9.5 });
    const dr = c.driftDeg;
    cell(L + cw4 + 7, y, cw4, 29, (fr ? 'Dérive' : 'Drift') + b1,
         c.wind ? `${(dr ?? 0) > 0 ? '+' : ''}${dr ?? '—'}°` : '—',
         Math.abs(dr ?? 0) >= 10 ? { color: AMBER, size: 9.5 } : { size: 9.5 });
    cell(L + 2 * (cw4 + 7), y, cw4, 29, fr ? 'Vitesse sol (GS)' : 'Ground speed', (c.groundSpeed != null && c.groundSpeed !== '') ? `${c.groundSpeed} kt` : '—', { size: 9.5 });
    cell(L + 3 * (cw4 + 7), y, cw4, 29, fr ? 'Temps de vol' : 'Flight time',
         c.timeLabel || '—', { color: TEAL, size: 11 });
    y += 33;
    y = section(null, y);
    const uL = c.fuel?.unusableL || 0;
    if (c.fuel?.divIcao && uL > 0) {
        const ws = [56, 62, 75, 66.3, 32, 60];
        const xAt = (i) => L + ws.slice(0, i).reduce((a, b) => a + b, 0) + i * 7;
        cell(xAt(0), y, ws[0], 29, fr ? 'Trajet' : 'Trip', `${c.fuel?.tripL ?? '—'} L`, { size: 9.5 });
        cell(xAt(1), y, ws[1], 29, `${fr ? 'Dégagement' : 'Alternate'} ${c.fuel.divIcao}`,
            `${c.fuel?.diversionL ?? '—'} L`, { size: 9.5 });
        cell(xAt(2), y, ws[2], 29, `${fr ? 'Roulage + intégr.' : 'Taxi + integ.'} (${c.fuel?.groundMin ?? 0} min)`,
            `${c.fuel?.groundL ?? 0} L`, { size: 9.5 });
        cell(xAt(3), y, ws[3], 29, `${fr ? 'Réserve' : 'Reserve'} (${c.fuel?.reserveMin ?? ''} min)`,
            `${c.fuel?.reserveL ?? '—'} L`, { size: 9.5 });
        cell(xAt(4), y, ws[4], 29, fr ? 'Inut.' : 'Unus.', `${uL} L`, { size: 9.5 });
        cell(xAt(5), y, ws[5], 29, fr ? 'Total requis' : 'Total req.',
            `${c.fuel?.totalL ?? '—'} L`, { color: BLUE, size: 12 });
    } else if (c.fuel?.divIcao) {
        const total = W - 4 * 7;
        const wts = [0.8, 1.2, 1, 1, 1];
        const ws = wts.map(t => total * t / 5);
        const xAt = (i) => L + ws.slice(0, i).reduce((a, b) => a + b, 0) + i * 7;
        cell(xAt(0), y, ws[0], 29, fr ? 'Trajet' : 'Trip', `${c.fuel?.tripL ?? '—'} L`, { size: 9.5 });
        cell(xAt(1), y, ws[1], 29, `${fr ? 'Dégagement' : 'Alternate'} ${c.fuel.divIcao}`,
            `${c.fuel?.diversionL ?? '—'} L`, { size: 9.5 });
        cell(xAt(2), y, ws[2], 29, `${fr ? 'Roulage + intégr.' : 'Taxi + integ.'} (${c.fuel?.groundMin ?? 0} min)`,
            `${c.fuel?.groundL ?? 0} L`, { size: 9.5 });
        cell(xAt(3), y, ws[3], 29, `${fr ? 'Réserve' : 'Reserve'} (${c.fuel?.reserveMin ?? ''} min)`,
            `${c.fuel?.reserveL ?? '—'} L`, { size: 9.5 });
        cell(xAt(4), y, ws[4], 29, fr ? 'Total requis' : 'Total req.',
            `${c.fuel?.totalL ?? '—'} L`, { color: BLUE, size: 12 });
    } else if (uL > 0) {
        const ws5 = [56, 113, 90.3, 32, 67];
        const xAt5 = (i) => L + ws5.slice(0, i).reduce((a, b) => a + b, 0) + i * 7;
        cell(xAt5(0), y, ws5[0], 29, fr ? 'Trajet' : 'Trip', `${c.fuel?.tripL ?? '—'} L`, { size: 9.5 });
        cell(xAt5(1), y, ws5[1], 29, `${fr ? 'Roulage + intégr.' : 'Taxi + integ.'} (${c.fuel?.groundMin ?? 0} min)`, `${c.fuel?.groundL ?? 0} L`, { size: 9.5 });
        cell(xAt5(2), y, ws5[2], 29, `${fr ? 'Réserve' : 'Reserve'} (${c.fuel?.reserveMin ?? ''} min)`, `${c.fuel?.reserveL ?? '—'} L`, { size: 9.5 });
        cell(xAt5(3), y, ws5[3], 29, fr ? 'Inut.' : 'Unus.', `${uL} L`, { size: 9.5 });
        cell(xAt5(4), y, ws5[4], 29, fr ? 'Total requis' : 'Total req.', `${c.fuel?.totalL ?? '—'} L`, { color: BLUE, size: 12 });
    } else {
        const fw = (W - 3 * 7) / 4;
        cell(L, y, fw, 29, fr ? 'Trajet' : 'Trip', `${c.fuel?.tripL ?? '—'} L`);
        cell(L + fw + 7, y, fw, 29, `${fr ? 'Roulage + intégr.' : 'Taxi + integ.'} (${c.fuel?.groundMin ?? 0} min)`, `${c.fuel?.groundL ?? 0} L`);
        cell(L + 2 * (fw + 7), y, fw, 29, `${fr ? 'Réserve' : 'Reserve'} (${c.fuel?.reserveMin ?? ''} min)`, `${c.fuel?.reserveL ?? '—'} L`);
        cell(L + 3 * (fw + 7), y, fw, 29, fr ? 'Total requis' : 'Total req.', `${c.fuel?.totalL ?? '—'} L`, { color: BLUE, size: 12 });
    }
    y += 33;
    const cl = c.clearance;
    if (cl) {
        const clColor = cl.level === 'danger' ? REDTX : (cl.level === 'caution' ? AMBER : GREEN);
        const cw = (W - 16) / 2;
        y = section(null, y);
        cell(L, y, cw, 29, fr ? 'Altitude max sol' : 'Max terrain', `${cl.maxFt ?? '—'} ft`);
        cell(L + cw + 16, y, cw, 29, fr ? 'Marge mini' : 'Min clearance',
             `${(cl.minClearanceFt ?? 0) >= 0 ? '+' : ''}${cl.minClearanceFt ?? '—'} ft`, { color: clColor });
        y += 33;
        if (cl.level !== 'ok') {
            const danger = cl.level === 'danger';
            const reg = cl.clearanceRegFt ?? 1000;
            const legal = cl.clearanceLegalFt ?? 500;
            y = _alertBanner(doc, L, R, W, y, danger,
                danger
                    ? (cl.belowTerrain
                        ? (fr ? 'Altitude de croisière SOUS le relief — augmentez l\'altitude' : 'Cruise altitude BELOW terrain — climb higher')
                        : (fr ? `Sous la hauteur minimale réglementaire (${legal} ft) — augmentez l'altitude` : `Below the regulatory minimum height (${legal} ft) — climb higher`))
                    : (fr ? `Marge de franchissement réduite (< ${reg} ft conseillés)` : `Reduced terrain clearance (< ${reg} ft advised)`)) - 2;
        }
    }
    if (c.volsMilitaires) y = _alertBanner(doc, L, R, W, y, false, c.volsMilitaires) - 2;
    const allLegs = (c.isMultiLeg && Array.isArray(c.legs)) ? c.legs : [];
    if (allLegs.length) {
        y = section(`${fr ? 'Détail des waypoints' : 'Leg details'} (${allLegs.filter(lg => !lg.diversion).length})`, y);
        const COLR = [L + 95, L + 140, L + 182, L + 230, L + 272];
        const FREQ_W = R - 5 - COLR[4];
        const HEADS = fr ? ['Tronçon', 'Dist', 'Cap', 'ETE', 'Conso', 'Fréq']
                         : ['Leg', 'Dist', 'Hdg', 'ETE', 'Fuel', 'Freq'];
        doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); _setInk(doc, MUTED);
        doc.text(HEADS[0].toUpperCase(), L + 1.5, y + 8, { charSpace: 0.4 });
        for (let i = 1; i < HEADS.length; i++) {
            doc.text(HEADS[i].toUpperCase(), COLR[i - 1], y + 8, { charSpace: 0.4 });
        }
        const headBot = y + 11;
        doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
        doc.line(L, headBot, R, headBot);
        const FOOT_TOP = FRAME_BOT - 24;
        const capacity = Math.max(10, Math.floor((FOOT_TOP - headBot) / 13.5) - 1);
        const hasMore = allLegs.length > capacity;
        const legs = hasMore ? allLegs.slice(0, capacity) : allLegs;
        let rowH = Math.min(13.5, Math.floor((FOOT_TOP - headBot) / (legs.length + 1)));
        if (rowH < 10) rowH = 10;
        const rowLine = (row, idx) => {
            const base = headBot + idx * rowH + rowH - 3.5;
            doc.setFont('courier', 'bold'); doc.setFontSize(8); _setInk(doc, row.diversion ? AMBER : INK);
            doc.text(legPdfLabel(row, fr), L + 1.5, base);
            const vals = [`${row.dist} NM`, `${pad3(row.hdg)}°`, row.eteLabel, `${row.fuelL} L`];
            doc.setFont('courier', 'normal');
            vals.forEach((v, i) => doc.text(String(v ?? '—'), COLR[i], base));
            if (row.freq) { _setInk(doc, BLUE); doc.text(_trunc(doc, row.freq, FREQ_W), COLR[4], base); }
        };
        legs.forEach((lg, i) => {
            rowLine(lg, i);
            if (i < legs.length - 1) {
                doc.setDrawColor(...BANDL); doc.setLineWidth(0.3);
                doc.line(L, headBot + (i + 1) * rowH, R, headBot + (i + 1) * rowH);
            }
        });
        if (hasMore) {
            const sBase = headBot + legs.length * rowH - 3.5;
            doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); _setInk(doc, MUTED);
            doc.text(fr ? `Suite des tronçons (${allLegs.length - legs.length}) page suivante` : `More legs (${allLegs.length - legs.length}) on next page`, L + 1.5, sBase);
            y = headBot + legs.length * rowH + 8;
            c._legsContinuation = allLegs.slice(capacity);
        } else {
            const totBase = headBot + (legs.length + 1) * rowH - 3.5;
            doc.setDrawColor(...LINE); doc.setLineWidth(0.6);
            doc.line(L, headBot + legs.length * rowH, R, headBot + legs.length * rowH);
            doc.setFont('courier', 'bold'); doc.setFontSize(8); _setInk(doc, BLUE);
            doc.text(fr ? 'TOTAL' : 'TOTAL', L + 1.5, totBase);
            const tots = [`${c.distanceNm ?? '—'} NM`, '—', c.timeLabel || '—', `${c.fuel?.legsL ?? c.fuel?.tripL ?? '—'} L`];
            tots.forEach((v, i) => doc.text(String(v), COLR[i], totBase));
            doc.text('—', COLR[4], totBase);
            y = headBot + (legs.length + 1) * rowH + 10;
        }
        }
    const note = c.ventIndisponible
        ? (fr
            ? 'VENT PRÉVU INDISPONIBLE : cap, vitesse sol, temps et carburant calculés sans vent. Prévoyez une marge. Le POH de l\'avion reste la référence légale.'
            : 'FORECAST WIND UNAVAILABLE: heading, ground speed, time and fuel computed with no wind. Allow a margin. The aircraft POH remains the legal reference.')
        : (fr
            ? 'Calculs basés sur le vent Open-Meteo à l\'altitude de croisière et l\'élévation du relief. Le POH de l\'avion reste la référence légale.'
            : 'Computations based on Open-Meteo winds at cruise altitude and terrain elevation. The aircraft POH remains the legal reference.');
    const fy = FRAME_BOT - 24;
    doc.setDrawColor(...MUTED); doc.setLineWidth(0.5);
    doc.circle(L + 3.5, fy + 1, 3.2, 'S');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); _setInk(doc, MUTED);
    doc.text('i', L + 3.5, fy + 3.2, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); _setInk(doc, MUTED);
    _wrap(doc, note, W - 13).slice(0, 2).forEach((l, i) => doc.text(l, L + 11, fy + 2.5 + i * 9));

    _footer(doc, fr);
}
function _drawLegsContinuation(doc, c) {
    const fr = c.isFr !== false;
    const L = 16.4, R = 402.7, MID = (L + R) / 2;
    const FOOT_TOP = 581.8 - 24;

    let rest = c._legsContinuation || [];
    while (rest.length) {
        const capacity = Math.max(10, Math.floor((FOOT_TOP - 71) / 13.5) - 1);
        const legs = rest.length > capacity ? rest.slice(0, capacity) : rest;
        const more = rest.length > capacity;
        rest = more ? rest.slice(capacity) : [];

        doc.addPage([PAGE.w, PAGE.h], 'portrait');
        doc.setFont('helvetica', 'normal');
        doc.setFillColor(17, 24, 39);
        doc.rect(16.4, 14.3, 386.3, 16.2, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.doc); _setInk(doc, [255, 255, 255]);
        doc.text(fr ? 'Détail des waypoints (suite)' : 'Leg details (continued)', MID, 25.2, { align: 'center' });
        doc.setDrawColor(...INK); doc.setLineWidth(0.8);
        doc.rect(15, 29.9, 388.6, 551.9, 'S');
        doc.setFont('courier', 'normal'); doc.setFontSize(8); _setInk(doc, MUTED);
        const first = (c.legs && c.legs[0]) || {};
        const last = (c.legs && c.legs[c.legs.length - 1]) || {};
        doc.text(String(first.from || c.fromIcao || '') + '-' + String(last.to || c.toIcao || ''), L + 1.5, 45);
        const COLR = [L + 95, L + 140, L + 182, L + 230, L + 272];
        const FREQ_W = R - 5 - COLR[4];
        const HEADS = fr ? ['Tronçon', 'Dist', 'Cap', 'ETE', 'Conso', 'Fréq']
                         : ['Leg', 'Dist', 'Hdg', 'ETE', 'Fuel', 'Freq'];
        let y = 60;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); _setInk(doc, MUTED);
        doc.text(HEADS[0].toUpperCase(), L + 1.5, y + 8, { charSpace: 0.4 });
        for (let i = 1; i < HEADS.length; i++) doc.text(HEADS[i].toUpperCase(), COLR[i - 1], y + 8, { charSpace: 0.4 });
        const headBot = y + 11;
        doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
        doc.line(L, headBot, R, headBot);

        let rowH = Math.min(13.5, Math.floor((FOOT_TOP - headBot) / (legs.length + 1)));
        if (rowH < 10) rowH = 10;
        legs.forEach((lg, i) => {
            const base = headBot + i * rowH + rowH - 3.5;
            doc.setFont('courier', 'bold'); doc.setFontSize(8); _setInk(doc, lg.diversion ? AMBER : INK);
            doc.text(legPdfLabel(lg, fr), L + 1.5, base);
            const vals = [lg.dist + ' NM', String(lg.hdg ?? '').padStart(3, '0') + '°', lg.eteLabel, lg.fuelL + ' L'];
            doc.setFont('courier', 'normal');
            vals.forEach((v, k) => doc.text(String(v ?? '-'), COLR[k], base));
            if (lg.freq) { _setInk(doc, BLUE); doc.text(_trunc(doc, lg.freq, FREQ_W), COLR[4], base); }
            if (i < legs.length - 1) {
                doc.setDrawColor(...BANDL); doc.setLineWidth(0.3);
                doc.line(L, headBot + (i + 1) * rowH, R, headBot + (i + 1) * rowH);
            }
        });
        if (more) {
            const sBase = headBot + legs.length * rowH - 3.5;
            doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); _setInk(doc, MUTED);
            doc.text(fr ? `Suite des tronçons (${rest.length}) page suivante` : `More legs (${rest.length}) on next page`, L + 1.5, sBase);
        } else {
            const totBase = headBot + legs.length * rowH + rowH - 3.5;
            doc.setDrawColor(...LINE); doc.setLineWidth(0.6);
            doc.line(L, headBot + legs.length * rowH, R, headBot + legs.length * rowH);
            doc.setFont('courier', 'bold'); doc.setFontSize(8); _setInk(doc, BLUE);
            doc.text('TOTAL', L + 1.5, totBase);
            const tots = [(c.distanceNm ?? '-') + ' NM', '-', c.timeLabel || '-', (c.fuel && (c.fuel.legsL ?? c.fuel.tripL) != null ? (c.fuel.legsL ?? c.fuel.tripL) + ' L' : '-')];
            tots.forEach((v, i) => doc.text(String(v), COLR[i], totBase));
            doc.text('-', COLR[4], totBase);
        }

        _footer(doc, fr);
    }
}

export function fiftyCell(fr, rawM, marM, pct) {
    // \u00ab corr. \u00bb : la distance inclut d\u00e9j\u00e0 densit\u00e9, vent et rev\u00eatement ; seule la marge s'ajoute (C-04, audit 09/11).
    const label = fr ? `Franch. 50\u00a0ft corr. / +${pct}\u00a0%` : `50\u00a0ft corr. / +${pct}%`;
    return [label, rawM != null ? `${rawM} / ${marM} m` : `${marM} m`];
}
function _drawLandingSection(doc, ldg, fromIcao, L, R, y, fr, etape = false) {
    const W = R - L;
    const cell = (x, yc, w, h, label, value, opt) => _cell(doc, x, yc, w, h, label, value, opt);
    const section = (title, ys) => _section(doc, L, R, title, ys);
    const lvlL = ldg.level === 'danger' ? 'danger' : ((ldg.level === 'caution' || ldg.level === 'limitative') ? 'caution' : 'ok');
    const lvlColorL = lvlL === 'danger' ? REDTX : (lvlL === 'caution' ? AMBER : GREEN);
    const rwyTxtL = ldg.rwy ? ` · RWY ${ldg.rwy}${ldg.forecast ? ' ' + (fr ? '(prévue)' : '(exp.)') : ''}` : '';
    const icaoL = ldg.icao || fromIcao;
    const metaL = ldg.metarFrom ? (fr ? ` · METAR ${ldg.metarFrom}` : ` · METAR ${ldg.metarFrom}`) : '';
    // etape : true (étape posée) ou 'div' (terrain de dégagement)
    const quoiL = etape === 'div' ? (fr ? ' dégagement' : ' alternate') : (etape ? (fr ? ' étape' : ' stopover') : '');
    y = section(fr ? `Atterrissage${quoiL} — ${icaoL}${rwyTxtL}${metaL}` : `Landing${quoiL} — ${icaoL}${rwyTxtL}${metaL}`, y);

    const cw4l = (W - 3 * 7) / 4;
    cell(L, y, cw4l, 29, ...fiftyCell(fr, ldg.fiftyRawM, ldg.fiftyM, ldg.marginPct ?? 20));
    cell(L + cw4l + 7, y, cw4l, 29, fr ? 'Roulement' : 'Ground roll', `${ldg.rollM} m`);
    cell(L + 2 * (cw4l + 7), y, cw4l, 29, fr ? 'Densité-alt.' : 'Density alt.', `${ldg.da} ft`);
    cell(L + 3 * (cw4l + 7), y, cw4l, 29, fr ? 'Réf. avion (m)' : 'A/C ref (m)', ldg.refLabel, { size: 9.5 });
    y += 35;
    const rw2 = W - 2 * 7;
    const cwPiste = rw2 * 0.85 / 3, cwVent = rw2 * 1.3 / 3, cwMarge = rw2 * 0.85 / 3;
    const xPiste = L, xVent = L + cwPiste + 7, xMarge = L + cwPiste + cwVent + 2 * 7;
    cell(xPiste, y, cwPiste, 29, ldg.distLabel ? (fr ? `Disponible ${ldg.distLabel}` : `Available ${ldg.distLabel}`) : (fr ? 'Longueur piste' : 'Runway length'),
         ldg.runwayLengthM != null ? `${ldg.runwayLengthM} m` : '—');
    const hw = ldg.headwindKt;
    let hwTxt = '—';
    if (hw != null) {
        const axial = fr ? `${Math.abs(hw)} kt ${hw >= 0 ? 'de face' : 'arrière'}` : `${Math.abs(hw)} kt ${hw >= 0 ? 'head' : 'tailwind'}`;
        const xw = (ldg.crosswindKt != null && ldg.crosswindSide)
            ? (fr
                ? `${ldg.crosswindKt} kt ${ldg.crosswindSide === 'D' ? 'de droite' : 'de gauche'}`
                : `${ldg.crosswindKt} kt from the ${ldg.crosswindSide === 'D' ? 'right' : 'left'}`)
            : null;
        hwTxt = xw ? `${axial} / ${xw}` : axial;
    }
    cell(xVent, y, cwVent, 29, fr ? 'Vent' : 'Wind', hwTxt,
         { color: (hw != null && hw < 0) ? AMBER : INK, size: hwTxt.length > 13 ? 8 : 10 });
    cell(xMarge, y, cwMarge, 29, fr ? 'Marge (50 ft)' : 'Margin (50 ft)',
         ldg.marginM != null ? `${ldg.marginM >= 0 ? '+' : ''}${ldg.marginM} m` : '—',
         { color: ldg.marginM != null ? lvlColorL : MUTED, size: 12 });
    y += 35;
    if (ldg.profilePng) {
        y = _drawProfileImage(doc, ldg.profilePng, L, R, y + 2);
    } else if (ldg.runwayLengthM != null && ldg.runwayLengthM > 0) {
        y = _drawLandingProfile(doc, ldg, L, R, y + 2, fr);
    } else {
        y += 4;
    }

    if (lvlL !== 'ok' && ldg.marginM != null) {
        y = _alertBanner(doc, L, R, W, y, lvlL === 'danger', ldg.message);
    } else {
        y += 2;
    }
    return y;
}
function _drawStopLandingsPage(doc, p) {
    const fr = p.isFr !== false;
    const L = 16.4, R = 402.7, MID = (L + R) / 2;
    const FRAME_BOT = 581.8;
    const avecDiv = p.stopLandings.some(st => st.kind === 'div');
    const avecEtapes = p.stopLandings.some(st => st.kind !== 'div');
    const head = () => {
        doc.addPage([PAGE.w, PAGE.h], 'portrait');
        doc.setFillColor(17, 24, 39);
        doc.rect(16.4, 14.3, 386.3, 16.2, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.doc); _setInk(doc, [255, 255, 255]);
        doc.text(avecDiv
            ? (fr ? (avecEtapes ? 'Atterrissages aux étapes et au dégagement' : 'Atterrissage au dégagement') : (avecEtapes ? 'Stopover and alternate landings' : 'Alternate landing'))
            : (fr ? 'Atterrissages aux étapes' : 'Stopover landings'), MID, 25.2, { align: 'center' });
        doc.setDrawColor(...INK); doc.setLineWidth(0.8);
        doc.rect(15, 29.9, 388.6, 551.9, 'S');
        return 46;
    };
    let y = head();
    for (const st of p.stopLandings) {
        if (y > 56 && y + 190 > FRAME_BOT - 10) { _footer(doc, fr); y = head(); }
        if (st.landing) {
            y = _drawLandingSection(doc, st.landing, p.fromIcao, L, R, y, fr, st.kind === 'div' ? 'div' : true);
        } else {
            const quoi = st.kind === 'div' ? (fr ? 'dégagement' : 'alternate') : (fr ? 'étape' : 'stopover');
            y = _section(doc, L, R, fr ? `Atterrissage ${quoi} — ${st.icao}` : `Landing ${quoi} — ${st.icao}`, y);
            doc.setFont('helvetica', 'italic'); doc.setFontSize(8); _setInk(doc, MUTED);
            doc.text(fr ? `Aucun METAR pour ${st.icao} ni à proximité — atterrissage non calculé`
                        : `No METAR for ${st.icao} or nearby — landing not computed`, L + 1.5, y + 6);
            y += 16;
        }
    }
    _footer(doc, fr);
}
function _drawPerfPage(doc, p) {
    const fr = p.isFr !== false;
    doc.addPage([PAGE.w, PAGE.h], 'portrait');
    doc.setFont('helvetica', 'normal');

    const L = 16.4, R = 402.7, W = R - L, MID = (L + R) / 2;
    const cell = (x, yc, w, h, label, value, opt) => _cell(doc, x, yc, w, h, label, value, opt);
    const section = (title, ys) => _section(doc, L, R, title, ys);
    doc.setFillColor(17, 24, 39);
    doc.rect(16.4, 14.3, 386.3, 16.2, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.doc); _setInk(doc, [255, 255, 255]);
    doc.text(fr ? 'Performances et terrain' : 'Performance & terrain', MID, 25.2, { align: 'center' });
    doc.setDrawColor(...INK); doc.setLineWidth(0.8);
    doc.rect(15, 29.9, 388.6, 551.9, 'S');
    doc.setFont('courier', 'normal'); doc.setFontSize(8); _setInk(doc, MUTED);
    doc.text(p.fromIcao === p.toIcao
        ? `${p.fromIcao} - ${fr ? 'vol local' : 'local flight'}`
        : `${p.fromIcao} → ${p.toIcao}`.replace('→', '-'), L + 1.5, 45);

    let y = 56;
    const rwyTxt = (p.runway ? ` · RWY ${p.runway}` : '') + (p.takeoff?.windTxt || '');
    y = section(fr ? `Performances de décollage — ${p.fromIcao}${rwyTxt}` : `Takeoff performance — ${p.fromIcao}${rwyTxt}`, y);
    const t = p.takeoff;
    if (t) {
        const lvl = t.level === 'danger' ? 'danger' : ((t.level === 'caution' || t.level === 'limitative') ? 'caution' : 'ok');
        const lvlColor = lvl === 'danger' ? REDTX : (lvl === 'caution' ? AMBER : GREEN);

        const cw4 = (W - 3 * 7) / 4;
        cell(L, y, cw4, 29, fr ? 'Roulement' : 'Ground roll', `${t.groundRollM} m`);
        cell(L + cw4 + 7, y, cw4, 29, ...fiftyCell(fr, t.fiftyFtM, t.fiftyMarM ?? t.fiftyFtM, t.marginPct ?? 20));
        cell(L + 2 * (cw4 + 7), y, cw4, 29, fr ? 'Densité-alt.' : 'Density alt.', `${t.da} ft`);
        cell(L + 3 * (cw4 + 7), y, cw4, 29, fr ? 'Réf. avion (m)' : 'A/C ref (m)', t.refLabel, { size: 9.5 });
        y += 35;

        const cw3 = (W - 2 * 7) / 3;
        cell(L, y, cw3, 29, t.distLabel ? (fr ? 'Disponible TORA / TODA' : 'Available TORA / TODA') : (fr ? 'Longueur piste' : 'Runway length'),
             t.distLabel ? `${t.distLabel.replace(/TORA |TODA /g, '')} m` : (t.runwayLengthM != null ? `${t.runwayLengthM} m` : '—'));
        // État lu dans le calcul (sec / mouillée / contaminée), et non déduit du pourcentage.
        const surfStateMap = fr ? { wet: 'mouillée', contaminated: 'contaminée' } : { wet: 'wet', contaminated: 'contaminated' };
        const surfState = surfStateMap[t.surfaceState] ? ' · ' + surfStateMap[t.surfaceState] : '';
        const surfTxt = t.surfacePct ? `${t.surfaceLabel}${surfState} +${t.surfacePct} %` : (t.surfaceLabel || '—');
        cell(L + cw3 + 7, y, cw3, 29, fr ? 'Revêtement' : 'Surface', surfTxt,
             { color: t.surfaceSoft ? AMBER : INK, size: surfTxt.length > 13 ? 9 : 10.5 });
        cell(L + 2 * (cw3 + 7), y, cw3, 29, fr ? 'Marge (50 ft)' : 'Margin (50 ft)',
             t.marginM != null ? `${t.marginM >= 0 ? '+' : ''}${t.marginM} m` : '—',
             { color: t.marginM != null ? lvlColor : MUTED, size: 12 });
        y += 35;
        if (t.profilePng) {
            y = _drawProfileImage(doc, t.profilePng, L, R, y + 2);
        } else if (t.runwayLengthM != null && t.runwayLengthM > 0) {
            y = _drawTakeoffProfile(doc, t, L, R, y + 2, fr);
        } else {
            y += 4;
        }
        if (lvl !== 'ok' && t.marginM != null) {
            y = _alertBanner(doc, L, R, W, y, lvl === 'danger', t.message);
        } else {
            y += 2;
        }
    } else {
        doc.setFont('helvetica', 'italic'); doc.setFontSize(8); _setInk(doc, MUTED);
        doc.text(fr ? 'Performances de décollage indisponibles (METAR de départ inaccessible)'
                    : 'Takeoff performance unavailable (no departure METAR)', L + 1.5, y + 6);
        y += 14;
    }
    if (p.landing) y = _drawLandingSection(doc, p.landing, p.fromIcao, L, R, y, fr);
    const al = p.alternates;
    y = section(fr ? `Alternates le long de la route (± ${al?.maxOffsetNm ?? 50} NM)`
                   : `En-route alternates (± ${al?.maxOffsetNm ?? 50} NM)`, y);
    if (al?.rows?.length) {
        const CX = { cat: L + 128, visi: L + 172, ceil: L + 216, wind: L + 262, off: L + 345 };
        const HEADS = fr ? ['Terrain', 'Cat.', 'Visi', 'Plafond', 'Vent', 'Écart']
                         : ['Airfield', 'Cat.', 'Vis', 'Ceiling', 'Wind', 'Off rte'];
        doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); _setInk(doc, MUTED);
        doc.text(HEADS[0].toUpperCase(), L + 1.5, y + 8, { charSpace: 0.4 });
        const cols = [CX.cat, CX.visi, CX.ceil, CX.wind, CX.off];
        for (let i = 1; i < HEADS.length; i++) {
            doc.text(HEADS[i].toUpperCase(), cols[i - 1], y + 8, { charSpace: 0.4 });
        }
        const headBot = y + 11;
        doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
        doc.line(L, headBot, R, headBot);

        const ROW_H = 15;
        al.rows.forEach((r, i) => {
            const base = headBot + i * ROW_H + ROW_H - 4;
            const code = r.code ? r.code + (r.metarFrom ? '*' : '') : '';
            doc.setFont('courier', 'bold'); doc.setFontSize(8); _setInk(doc, INK);
            doc.text(code, L + 1.5, base);
            let nameX = L + 1.5 + doc.getTextWidth(code) + 5;
            if (r.ldgLevel === 'limitative' || r.ldgLevel === 'danger') {
                const mark = r.ldgLevel === 'danger' ? '!!' : '!';
                doc.setFont('courier', 'bold');
                _setInk(doc, r.ldgLevel === 'danger' ? RED : AMBER);
                doc.text(mark, nameX - 2, base);
                nameX += doc.getTextWidth(mark) + 3;
            }
            doc.setFont('helvetica', 'normal'); doc.setFontSize(7); _setInk(doc, MUTED);
            const maxW = CX.cat - 6 - nameX;
            const tag = r.metarFrom ? ` · METAR ${r.metarFrom}` : '';
            const nameTxt = tag
                ? _trunc(doc, r.name, Math.max(14, maxW - doc.getTextWidth(tag))) + tag
                : _trunc(doc, r.name, maxW);
            doc.text(nameTxt, nameX, base);
            doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
            _setInk(doc, CAT_PRINT[r.cat] || MUTED);
            doc.text(r.cat === 'MARGINAL' ? (fr ? 'LIMITE' : 'MARGINAL') : r.cat, CX.cat, base);
            doc.setFont('courier', 'normal'); doc.setFontSize(7.5); _setInk(doc, INK);
            doc.text(r.visiStr, CX.visi, base);
            doc.text(r.ceilStr, CX.ceil, base);
            doc.text(r.windStr, CX.wind, base);
            doc.setFont('courier', 'bold');
            doc.text(`${r.offsetNm} NM ${r.side}`, CX.off, base);
            if (i < al.rows.length - 1) {
                doc.setDrawColor(...BANDL); doc.setLineWidth(0.3);
                doc.line(L, headBot + (i + 1) * ROW_H, R, headBot + (i + 1) * ROW_H);
            }
        });
        y = headBot + al.rows.length * ROW_H + 4;

        doc.setFont('helvetica', 'italic'); doc.setFontSize(7); _setInk(doc, MUTED);
        const note = fr
            ? `Terrains de dérivation à moins de ${al.maxOffsetNm} NM de la route, régulièrement espacés le long du trajet, dans l'ordre du vol. « * » : METAR de la station la plus proche. « ! » : piste limitative pour l\u2019avion actif, « !! » : insuffisante.`
            : `Diversion fields within ${al.maxOffsetNm} NM of the route, evenly spaced along the route, in flight order. "*": METAR from the nearest reporting station. "!": limiting runway for the active aircraft, "!!": insufficient.`;
        _wrap(doc, note, W - 4).slice(0, 2).forEach((l, i) => doc.text(l, L + 1.5, y + 7 + i * 8.5));
        y += 12;
    } else {
        doc.setFont('helvetica', 'italic'); doc.setFontSize(8); _setInk(doc, MUTED);
        doc.text(fr ? 'Alternates indisponibles (stations ou METAR inaccessibles)'
                    : 'Alternates unavailable (stations or METARs unavailable)', L + 1.5, y + 6);
        y += 14;
    }

    _footer(doc, fr);
}
const PLANE_ICON_PTS = [
    [-5.64, 5.4], [-8, 5], [-10, 1], [-8.9, 0.45], [-8.69, 0.36], [-8.46, 0.29],
    [-8.23, 0.25], [-8, 0.24], [-7.77, 0.25], [-7.54, 0.29], [-7.31, 0.36],
    [-7.1, 0.45], [-6.93, 0.55], [-6.72, 0.64], [-6.49, 0.71], [-6.26, 0.75],
    [-6.03, 0.76], [-5.8, 0.75], [-5.57, 0.71], [-5.34, 0.64], [-5.13, 0.55],
    [-4, 0], [-7, -6], [-6.1, -6.45], [-5.84, -6.55], [-5.58, -6.62],
    [-5.3, -6.65], [-5.03, -6.65], [-4.75, -6.6], [-4.49, -6.52], [-4.24, -6.4],
    [-4.01, -6.25], [0.01, -3.25], [0.24, -3.1], [0.49, -2.98], [0.76, -2.9],
    [1.03, -2.85], [1.31, -2.84], [1.58, -2.87], [1.85, -2.94], [2.11, -3.05],
    [6.3, -5.11], [6.5, -5.2], [6.71, -5.27], [6.93, -5.32], [7.15, -5.36],
    [7.37, -5.37], [7.59, -5.36], [7.81, -5.33], [8.03, -5.28], [9, -5],
    [9.29, -4.88], [9.54, -4.71], [9.75, -4.48], [9.91, -4.21], [10, -3.92],
    [10.02, -3.61], [9.98, -3.3], [9.87, -3.01], [9.49, -2.25], [9.4, -2.08],
    [9.29, -1.92], [9.17, -1.77], [9.05, -1.63], [8.9, -1.5], [8.75, -1.38],
    [8.59, -1.27], [8.42, -1.17], [-4.42, 5.2], [-4.56, 5.26], [-4.71, 5.32],
    [-4.86, 5.36], [-5.02, 5.39], [-5.17, 5.4], [-5.33, 5.41], [-5.48, 5.4],
    [-5.64, 5.38],
];
const PLANE_TILT = 26.4;
const PLANE_DROP = 2.7;
const PLANE_TAIL = 3.55;
const PLANE_LIFT = 4;

function _planeIcon(doc, cx, cy, scale, rotDeg) {
    const th = (rotDeg * Math.PI) / 180, cos = Math.cos(th), sin = Math.sin(th);
    const p = PLANE_ICON_PTS.map(([x, y]) =>
        [cx + (x * cos - y * sin) * scale, cy + (x * sin + y * cos) * scale]);
    const segs = p.slice(1).map((q, k) => [q[0] - p[k][0], q[1] - p[k][1]]);
    doc.setDrawColor(...INK);
    doc.setLineWidth(1.15 * scale);
    doc.setLineJoin('round'); doc.setLineCap('round');
    doc.lines(segs, p[0][0], p[0][1], [1, 1], 'S', true);
}

// Schéma de piste de l'écran (takeoff-profile.js), rendu en image par l'interface.
function _drawProfileImage(doc, png, L, R, yTop) {
    const w = R - L, h = w * png.ratio;
    doc.addImage(png.url, 'PNG', L, yTop, w, h);
    return yTop + h + 4;
}
function _drawTakeoffProfile(doc, t, L, R, yTop, fr) {
    const lvl = t.level === 'danger' ? 'danger' : ((t.level === 'caution' || t.level === 'limitative') ? 'caution' : 'ok');
    const lvlColor = lvl === 'danger' ? REDTX : (lvl === 'caution' ? AMBER : GREEN);
    const W = R - L;
    const yBase = yTop + 44;
    const TOP50 = yTop + 12;
    const pxPerM = W / t.runwayLengthM;
    const rollX = L + t.groundRollM * pxPerM;
    const fiftyDrawX = Math.min(L + t.fiftyFtM * pxPerM, R - 6);
    doc.setDrawColor(...BANDL); doc.setLineWidth(0.4);
    for (let x = L + 3; x < R - 4; x += 7) doc.line(x, yBase + 6, x + 4, yBase + 2);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.7);
    doc.line(L, yBase, R, yBase);
    doc.setDrawColor(...lvlColor); doc.setLineWidth(2.4);
    doc.line(L, yBase + 1.2, Math.min(rollX, R), yBase + 1.2);
    doc.setLineWidth(1.3);
    doc.line(rollX, yBase, fiftyDrawX, TOP50);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.4);
    doc.setLineDashPattern([2, 2], 0);
    doc.line(fiftyDrawX, TOP50 + 3, fiftyDrawX, yBase);
    doc.setLineDashPattern([], 0);
    _planeIcon(doc, L + 16, yBase - 0.35 - (PLANE_DROP + PLANE_LIFT), 1, PLANE_TILT);
    const climbDeg = Math.atan2(yBase - TOP50, Math.max(10, fiftyDrawX - rollX)) * 180 / Math.PI;
    const ax = Math.min(fiftyDrawX - 10, R - 16);
    const thP = climbDeg * Math.PI / 180;
    const ay = TOP50 - ((PLANE_DROP + PLANE_TAIL + PLANE_LIFT) * 0.9
        + (ax - fiftyDrawX) * Math.sin(thP)) / Math.cos(thP);
    _planeIcon(doc, ax, ay, 0.9, PLANE_TILT - climbDeg);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); _setInk(doc, INK);
    doc.text(`${fr ? 'Roulement' : 'Roll'} ${t.groundRollM} m`, L + 1.5, yBase + 14);
    const lbl50 = `${fr ? 'Franch. 50 ft' : '50 ft obstacle'} : ${t.fiftyFtM} m`;
    if (fiftyDrawX + 6 + doc.getTextWidth(lbl50) <= R - 2) {
        doc.text(lbl50, fiftyDrawX + 6, TOP50 + 2.5);
    } else {
        doc.text(lbl50, fiftyDrawX - 5, yBase - 12, { align: 'right' });
    }
    if (t.marginM != null) {
        const marge = `${fr ? 'Marge' : 'Margin'} ${t.marginM >= 0 ? '+' : ''}${t.marginM} m · ${fr ? 'piste' : 'runway'} ${t.runwayLengthM} m`;
        _setInk(doc, t.marginM >= 0 ? lvlColor : REDTX);
        doc.text(marge, R - 2, t.marginM >= 0 ? yBase + 14 : ay - 12 * 0.9, { align: 'right' });
    }

    return yBase + 20;
}
function _drawLandingProfile(doc, l, L, R, yTop, fr) {
    const lvl = l.level === 'danger' ? 'danger' : ((l.level === 'caution' || l.level === 'limitative') ? 'caution' : 'ok');
    const lvlColor = lvl === 'danger' ? REDTX : (lvl === 'caution' ? AMBER : GREEN);
    const W = R - L;
    const yBase = yTop + 44;
    const TOP50 = yTop + 12;
    const spanM = l.runwayLengthM;
    const pxPerM = W / spanM;
    const rollM = Math.min(l.rollM, l.fiftyM);
    const fiftyX = L + 50;
    const stopTrueX = L + l.fiftyM * pxPerM;
    const stopX = Math.min(stopTrueX, R - 2);
    const touchX = Math.max(fiftyX + 26, Math.min(L + (l.fiftyM - rollM) * pxPerM, stopX - 8));
    const rwyEndX = L + l.runwayLengthM * pxPerM;
    const rwyEndInFrame = rwyEndX <= R + 0.5;
    const descentAngle = Math.atan2((yBase - 3) - (TOP50 + 7), Math.max(1, touchX - fiftyX)) * 180 / Math.PI;
    const s = 1.18 * Math.min(1.5, Math.max(1, W / 340));
    doc.setDrawColor(...BANDL); doc.setLineWidth(0.4);
    for (let x = L + 3; x < R - 4; x += 7) doc.line(x, yBase + 6, x + 4, yBase + 2);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.7);
    doc.line(L, yBase, R, yBase);
    doc.setLineWidth(1.2);
    doc.line(L + 1, yBase - 5, L + 1, yBase + 2);
    if (rwyEndInFrame) doc.line(rwyEndX - 1, yBase - 5, rwyEndX - 1, yBase + 2);
    doc.setDrawColor(...lvlColor); doc.setLineWidth(1.3);
    doc.line(fiftyX, TOP50 + 7, touchX, yBase - 3);
    doc.setLineWidth(2.4);
    doc.line(touchX, yBase - 2.5, stopX, yBase - 2.5);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.4);
    doc.setLineDashPattern([2, 3], 0);
    doc.line(fiftyX, TOP50 + 8, fiftyX, yBase);
    doc.setLineDashPattern([], 0);
    if (l.marginM != null && l.marginM >= 0) {
        const endX = rwyEndInFrame ? rwyEndX : R;
        const mw = endX - stopX - 6;
        if (mw > 4) {
            doc.setFillColor(...lvlColor);
            doc.roundedRect(stopX + 3, yBase - 8, mw, 3.5, 1.5, 1.5, 'F');
            if (mw >= 46) {
                doc.setFont('courier', 'bold'); doc.setFontSize(8); _setInk(doc, lvlColor);
                doc.text(`+${l.marginM} m`, (stopX + endX) / 2, yBase - 12, { align: 'center' });
            }
        }
    } else if (l.marginM != null) {
        doc.setFont('courier', 'bold'); doc.setFontSize(8); _setInk(doc, REDTX);
        doc.text(`${fr ? 'manque' : 'short'} ${Math.abs(l.marginM)} m`, stopX + 2, TOP50 + 4, { align: 'right' });
    }
    _planeIcon(doc, fiftyX + 10.5 * s, TOP50 - 2.1 * s, 0.9, PLANE_TILT + descentAngle);
    _planeIcon(doc, Math.max(stopX - 15 * s, touchX + 2), yBase - 0.35 - (PLANE_DROP + PLANE_LIFT), 1, PLANE_TILT);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); _setInk(doc, INK);
    doc.text('50 ft', fiftyX - 6, TOP50 + 5, { align: 'right' });
    if (stopX - touchX > 44) {
        doc.text(`${rollM} m`, (touchX + stopX) / 2, yBase + 14, { align: 'center' });
    }
    if (stopTrueX <= R - 1) {
        doc.text(`${fr ? 'arrêt' : 'stop'} · ${l.fiftyM} m`, Math.min(stopX, R - 4), yBase - 28, { align: 'right' });
    }

    return yBase + 20;
}
const WB_MM_PER_ARM = { mm: 1, m: 1000, ft: 304.8, in: 25.4 };
const WB_LB_PER_KG = 2.2046226218;
const WB_GREEN = [5, 150, 105], WB_AMBER = [180, 83, 9], WB_RED = [185, 28, 28], WB_PINK = [219, 39, 119];

function _drawCentroPage(doc, c) {
    const fr = c.isFr !== false;
    doc.addPage([PAGE.w, PAGE.h], 'portrait');
    doc.setFont('helvetica', 'normal');

    const L = 16.4, R = 402.7, W = R - L, MID = (L + R) / 2;
    const FRAME_BOT = 581.8;
    const u = c.wb.units || { mass: 'kg', arm: 'mm' };
    const dec = u.arm === 'm' ? 3 : (u.arm === 'in' ? 2 : (u.arm === 'ft' ? 1 : 0));
    const th = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const fmtA = (mm) => {
        let s = (mm / WB_MM_PER_ARM[u.arm]).toFixed(dec);
        if (s.endsWith('.0')) s = s.slice(0, -2);
        return s;
    };
    const fmtM = (kg) => th(u.mass === 'lbs' ? kg * WB_LB_PER_KG : kg);
    doc.setFillColor(17, 24, 39);
    doc.rect(16.4, 14.3, 386.3, 16.2, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.doc); _setInk(doc, [255, 255, 255]);
    doc.text(fr ? 'Centrage' : 'Weight & balance', MID, 25.2, { align: 'center' });
    doc.setDrawColor(...INK); doc.setLineWidth(0.8);
    doc.rect(15, 29.9, 388.6, 551.9, 'S');

    doc.setFont('courier', 'normal'); doc.setFontSize(8); _setInk(doc, MUTED);
    doc.text(`${c.fromIcao} · ${c.reg}${c.type ? ' · ' + c.type : ''}`, L + 1.5, 45);
    const rows = c.calc.rows || [];
    let y = _section(doc, L, R, fr ? 'Chargement' : 'Loading', 54);
    const CX = { arm: L + 135, mass: L + 195, mom: L + 255 };
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); _setInk(doc, MUTED);
    doc.text(fr ? 'POSTE' : 'STATION', L + 1.5, y + 8, { charSpace: 0.4 });
    doc.text(`${fr ? 'BRAS' : 'ARM'} (${u.arm.toUpperCase()})`, CX.arm, y + 8, { charSpace: 0.4 });
    doc.text(`${fr ? 'MASSE' : 'WEIGHT'} (${u.mass.toUpperCase()})`, CX.mass, y + 8, { charSpace: 0.4 });
    doc.text(`${fr ? 'MOMENT' : 'MOMENT'} (${u.mass.toUpperCase()}·${u.arm.toUpperCase()})`, CX.mom, y + 8, { charSpace: 0.4 });
    const headBot = y + 11;
    doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
    doc.line(L, headBot, R, headBot);
    const RH = rows.length > 8 ? 10 : 12.6;
    rows.forEach((r, i) => {
        const base = headBot + i * RH + RH - 3;
        const name = r.empty ? (fr ? 'Masse à vide' : 'Empty weight')
            : (r.fuel ? `${r.name} (${c.fuelL} L)` : r.name);
        doc.setFont('helvetica', r.empty ? 'bold' : 'normal'); doc.setFontSize(RH > 10 ? 7.5 : 7);
        _setInk(doc, r.empty ? INK : MUTED);
        doc.text(_trunc(doc, name, 245), L + 1.5, base);
        doc.setFont('courier', r.empty ? 'bold' : 'normal'); _setInk(doc, INK);
        doc.text(fmtA(r.armMm), CX.arm, base);
        doc.text(fmtM(r.massKg), CX.mass, base);
        doc.text(th((u.mass === 'lbs' ? r.massKg * WB_LB_PER_KG : r.massKg) * (r.armMm / WB_MM_PER_ARM[u.arm])),
            CX.mom, base);
        doc.setDrawColor(...BANDL); doc.setLineWidth(0.3);
        doc.line(L, headBot + (i + 1) * RH, R, headBot + (i + 1) * RH);
    });
    const totBase = headBot + rows.length * RH + RH - 3;
    doc.setDrawColor(...LINE); doc.setLineWidth(0.6);
    doc.line(L, headBot + rows.length * RH, R, headBot + rows.length * RH);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); _setInk(doc, INK);
    doc.text(fr ? `TOTAL — CG décollage : ${fmtA(c.calc.takeoff.cgMm)} ${u.arm}`
                : `TOTAL — takeoff CG: ${fmtA(c.calc.takeoff.cgMm)} ${u.arm}`, L + 1.5, totBase);
    doc.setFont('courier', 'bold'); _setInk(doc, BLUE);
    doc.text(fmtM(c.calc.takeoff.massKg), CX.mass, totBase);
    doc.text(th((u.mass === 'lbs' ? c.calc.takeoff.massKg * WB_LB_PER_KG : c.calc.takeoff.massKg)
        * (c.calc.takeoff.cgMm / WB_MM_PER_ARM[u.arm])), CX.mom, totBase);
    if (c.fuelL > 0 && c.burnL > 0) {
        doc.setFont('courier', 'normal'); doc.setFontSize(6.5); _setInk(doc, MUTED);
        const bk = u.mass === 'lbs'
            ? th(c.calc.burnKg * WB_LB_PER_KG)
            : (c.calc.burnKg < 100 ? c.calc.burnKg.toFixed(1).replace('.', ',') : th(c.calc.burnKg));
        doc.text(fr ? `Essence consommée estimée (plan de nav) : ${c.burnL} L · ${bk} ${u.mass} — carburant à l'arrivée : ${Math.max(0, c.fuelL - c.burnL)} L`
                    : `Estimated fuel burned (nav plan): ${c.burnL} L · ${bk} ${u.mass} — fuel at landing: ${Math.max(0, c.fuelL - c.burnL)} L`,
            L + 1.5, totBase + 11);
    }
    y = totBase + 18;
    y = _section(doc, L, R, fr ? 'Centrogramme — enveloppe de centrage' : 'Centrogram — CG envelope', y);
    y = _drawCentroChart(doc, c, L + 62, R - 40, y + 10, 150);
    y = _section(doc, L, R, null, y + 2);
    const cw3 = (W - 2 * 7) / 3;
    _cell(doc, L, y, cw3, 29, fr ? 'CG décollage' : 'Takeoff CG', `${fmtA(c.calc.takeoff.cgMm)} ${u.arm}`,
        { color: WB_GREEN, size: 12 });
    _cell(doc, L + cw3 + 7, y, cw3, 29, fr ? 'CG arrivée' : 'Landing CG', `${fmtA(c.calc.arrival.cgMm)} ${u.arm}`,
        { color: WB_AMBER, size: 12 });
    _cell(doc, L + 2 * (cw3 + 7), y, cw3, 29, fr ? 'CG zéro carburant' : 'Zero fuel CG', `${fmtA(c.calc.zfw.cgMm)} ${u.arm}`,
        { color: WB_RED, size: 12 });
    y += 33;
    const mtow = c.wb.mtowKg > 0 ? c.wb.mtowKg : null;
    _cell(doc, L, y, cw3, 29, fr ? 'Masse décollage' : 'Takeoff weight', `${fmtM(c.calc.takeoff.massKg)} ${u.mass}`);
    _cell(doc, L + cw3 + 7, y, cw3, 29, 'MTOW', mtow ? `${fmtM(mtow)} ${u.mass}` : '—');
    _cell(doc, L + 2 * (cw3 + 7), y, cw3, 29, fr ? 'Enveloppe' : 'Envelope',
        c.calc.level === 'ok' ? (fr ? 'Dans les limites' : 'In limits') : (fr ? 'HORS LIMITES' : 'OUT OF LIMITS'),
        { color: c.calc.level === 'ok' ? WB_GREEN : WB_RED, size: 9.5 });
    y += 37;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); _setInk(doc, MUTED);
    let lx = L + 1;
    const LEG = [
        [WB_GREEN, fr ? 'Décollage' : 'Takeoff'],
        ...((c.calc.stops || []).length ? [[WB_PINK, fr ? 'Étape' : 'Stopover']] : []),
        [WB_AMBER, fr ? 'Arrivée' : 'Landing'],
        [WB_RED, 'ZFW'], [BLUE, fr ? 'Enveloppe' : 'Envelope'],
        [[220, 38, 38], 'MTOW'],
    ];
    for (const [col, lab] of LEG) {
        doc.setFillColor(...col); doc.setDrawColor(...LINE); doc.setLineWidth(0.4);
        doc.circle(lx + 2.5, y - 1.5, 2.5, 'F');
        doc.text(lab, lx + 9, y + 0.9);
        lx += 11 + doc.getTextWidth(lab) + 9;
    }
    const fy = FRAME_BOT - 24;
    doc.setDrawColor(...MUTED); doc.setLineWidth(0.5);
    doc.circle(L + 3.5, fy + 1, 3.2, 'S');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); _setInk(doc, MUTED);
    doc.text('i', L + 3.5, fy + 3.2, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); _setInk(doc, MUTED);
    const note = fr
        ? 'Centrogramme établi à partir des données de la flotte (masse à vide, enveloppe, postes) et du chargement saisi. La fiche de pesée et le manuel de vol restent la référence légale.'
        : 'Centrogram built from fleet data (empty weight, envelope, stations) and the entered loading. The weighing sheet and POH remain the legal reference.';
    _wrap(doc, note, W - 13).slice(0, 2).forEach((l, i) => doc.text(l, L + 11, fy + 2.5 + i * 9));

    _footer(doc, fr);
}
function _drawCentroChart(doc, c, xL, xR, yT, CH) {
    const fr = c.isFr !== false;
    const u = c.wb.units || { mass: 'kg', arm: 'mm' };
    const dec = u.arm === 'm' ? 3 : (u.arm === 'in' ? 2 : (u.arm === 'ft' ? 1 : 0));
    const th = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const fmtA = (mm) => {
        let s = (mm / WB_MM_PER_ARM[u.arm]).toFixed(dec);
        if (s.endsWith('.0')) s = s.slice(0, -2);
        return s;
    };
    const fmtM = (kg) => th(u.mass === 'lbs' ? kg * WB_LB_PER_KG : kg);
    const arms = [...c.wb.envelope.map(p => p[1])];
    const masses = [...c.wb.envelope.map(p => p[0])];
    for (const p of [c.calc.takeoff, c.calc.arrival, c.calc.zfw, ...(c.calc.stops || [])]) {
        if (p.cgMm != null && isFinite(p.cgMm)) arms.push(p.cgMm);
        masses.push(p.massKg);
    }
    if (c.wb.mtowKg > 0) masses.push(c.wb.mtowKg);
    let aMin = Math.min(...arms), aMax = Math.max(...arms);
    let mMin = Math.min(...masses), mMax = Math.max(...masses);
    const padA = (aMax - aMin) * 0.05 || 12, padM = (mMax - mMin) * 0.05 || 12;
    aMin -= padA; aMax += padA; mMin = Math.max(0, mMin - padM); mMax += padM;

    const yB = yT + CH, plotW = xR - xL;
    const xOf = a => xL + ((a - aMin) / (aMax - aMin)) * plotW;
    const yOf = m => yT + (1 - (m - mMin) / (mMax - mMin)) * CH;
    doc.setFillColor(...PLOT_BG);
    doc.rect(xL, yT, plotW, CH, 'F');
    doc.setFont('courier', 'normal'); doc.setFontSize(6.5);
    let maxYLabW = 0;
    for (let i = 0; i <= 4; i++) {
        const gy = yT + (1 - i / 4) * CH;
        doc.setDrawColor(...BANDL); doc.setLineWidth(0.4);
        doc.line(xL, gy, xR, gy);
        _setInk(doc, MUTED);
        const yLab = fmtM(mMin + (mMax - mMin) * i / 4);
        maxYLabW = Math.max(maxYLabW, doc.getTextWidth(yLab));
        doc.text(yLab, xL - 5, gy + 2.2, { align: 'right' });
        const gx = xL + (i / 4) * plotW;
        doc.line(gx, yT, gx, yB);
        doc.text(fmtA(aMin + (aMax - aMin) * i / 4), gx, yB + 8, { align: 'center' });
    }
    doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
    doc.line(xL, yT, xL, yB); doc.line(xL, yB, xR, yB);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7); _setInk(doc, MUTED);
    doc.text(`${fr ? 'Bras de levier' : 'Arm'} (${u.arm})`, (xL + xR) / 2, yB + 19, { align: 'center' });
    doc.setFontSize(7);
    doc.text(`${fr ? 'Masse' : 'Weight'} (${u.mass})`, xL - 5 - maxYLabW - 10, (yT + yB) / 2, { align: 'center', angle: 90 });
    const pts = c.wb.envelope.map(([m, a]) => [xOf(a), yOf(m)]);
    const segs = pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]]);
    doc.setFillColor(227, 242, 253); doc.setDrawColor(...BLUE); doc.setLineWidth(1.2);
    doc.lines(segs, pts[0][0], pts[0][1], [1, 1], 'FD', true);
    if (c.wb.mtowKg > 0 && c.wb.mtowKg >= mMin && c.wb.mtowKg <= mMax) {
        doc.setDrawColor(220, 38, 38); doc.setLineWidth(0.9);
        doc.setLineDashPattern([5, 3], 0);
        doc.line(xL, yOf(c.wb.mtowKg), xR, yOf(c.wb.mtowKg));
        doc.setLineDashPattern([], 0);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); _setInk(doc, [220, 38, 38]);
        doc.text(`MTOW ${fmtM(c.wb.mtowKg)} ${u.mass}`, xL + 3, yOf(c.wb.mtowKg) - 3, { align: 'left' });
    }
    const P = [
        { p: c.calc.takeoff, col: WB_GREEN, r: 3.2, lab: `${fr ? 'Décollage' : 'Takeoff'} ${fmtM(c.calc.takeoff.massKg)} ${u.mass}`, side: 'right' },
        { p: c.calc.arrival, col: WB_AMBER, r: 2.8, lab: `${fr ? 'Arrivée' : 'Landing'} ${fmtM(c.calc.arrival.massKg)} ${u.mass}`, side: 'left' },
        ...(c.calc.stops || []).map(st => ({ p: st, col: WB_PINK, r: 2.6, lab: `${fr ? 'Étape' : 'Stop'} ${st.icao} ${fmtM(st.massKg)} ${u.mass}`, side: 'left' })),
        { p: c.calc.zfw, col: WB_RED, r: 2.8, lab: `ZFW ${fmtM(c.calc.zfw.massKg)} ${u.mass}`, side: 'right' },
    ].filter(q => q.p.cgMm != null && isFinite(q.p.cgMm));
    for (const q of P) {
        doc.setFillColor(...q.col);
        doc.circle(xOf(q.p.cgMm), yOf(q.p.massKg), q.r, 'F');
    }
    doc.setFont('courier', 'bold'); doc.setFontSize(7);
    const labs = P.map(q => {
        const x = xOf(q.p.cgMm), y = yOf(q.p.massKg);
        const w = doc.getTextWidth(q.lab);
        let side = q.side;
        if (side === 'right' && x + 8 + w > xR - 2) side = 'left';
        else if (side === 'left' && x - 6 - w < xL + 13) side = 'right';
        return { x, y, w, side, lab: q.lab, col: q.col };
    });
    for (const side of ['right', 'left']) {
        const group = labs.filter(l => l.side === side).sort((a, b) => a.y - b.y);
        for (let i = 1; i < group.length; i++) {
            if (Math.abs(group[i].y - group[i - 1].y) < 9) group[i].y = group[i - 1].y + 9;
        }
    }
    for (const l of labs) {
        _setInk(doc, l.col === MUTED ? MUTED : l.col);
        doc.text(l.lab, l.x + (l.side === 'left' ? -6 : 8), l.y + 2, l.side === 'left' ? { align: 'right' } : undefined);
    }

    return yB + 24;
}
function _drawElevationChart(doc, pr, L, R, yTopSection, fr, CH = 128) {
    const xL = L + 42, xR = R - 6;
    const yT = yTopSection + 19, yB = yT + CH;
    const plotW = xR - xL;
    let yMin = Math.min(pr.minFt, pr.cruiseAltFt) - 200;
    let yMax = Math.max(pr.maxFt, pr.cruiseAltFt) + 600;
    if (yMax - yMin < 500) yMax = yMin + 500;
    const xOf = f => xL + f * plotW;
    const yOf = e => yT + (1 - (e - yMin) / (yMax - yMin)) * CH;
    const _legTopFt = Array.isArray(pr.legProfile) && pr.legProfile.length
        ? pr.legProfile.reduce((m, l) => Math.max(m, Number(l?.altFt) || 0), 0) : 0;
    yMin = Math.min(0, pr.minFt);
    yMax = chartTopFt(Math.max(pr.maxFt, pr.cruiseAltFt, _legTopFt));
    if (yMax - yMin < 500) yMax = yMin + 500;
    const SKY_TOP = [135, 206, 235], SKY_BOT = [255, 255, 255], SKY_N = 36;
    for (let b = 0; b < SKY_N; b++) {
        const t = b / (SKY_N - 1);
        doc.setFillColor(
            Math.round(SKY_BOT[0] + (SKY_TOP[0] - SKY_BOT[0]) * t),
            Math.round(SKY_BOT[1] + (SKY_TOP[1] - SKY_BOT[1]) * t),
            Math.round(SKY_BOT[2] + (SKY_TOP[2] - SKY_BOT[2]) * t));
        doc.rect(xL, yT + CH - (b + 1) * (CH / SKY_N), plotW, CH / SKY_N + 0.15, 'F');
    }
    doc.setFont('courier', 'normal'); doc.setFontSize(6.5);
    const stepFt = chartStepFt(yMax - yMin);
    for (let elev = 0; elev <= yMax + 0.1; elev += stepFt) {
        const gy = yOf(elev);
        doc.setDrawColor(...BANDL); doc.setLineWidth(0.4);
        doc.line(xL, gy, xR, gy);
        _setInk(doc, MUTED);
        doc.text(`${elev} ft`, xL - 4, gy + 2.2, { align: 'right' });
    }
    const _zones = Array.isArray(pr.routeAirspaces) ? pr.routeAirspaces : null;
    const _isSiv = (g) => /^SIV\b/i.test(g.segs?.[0]?.zone || g.name || '');
    const _freqByIdx = [];
    if (_zones) for (const g of _zones) {
        const segF = (g.segs || []).filter(s => s.freq);
        if (segF.length) {
            for (const s of segF) _freqByIdx.push({ fa: s.fa, fb: s.fb, freq: s.freq });
        } else if (g.freq) {
            for (const [fa, fb] of g.ranges) _freqByIdx.push({ fa, fb, freq: g.freq });
        }
    }
    const _borrowFreq = (fa, fb) => {
        let best = 0, freq = null;
        for (const e of _freqByIdx) {
            const ov = Math.min(fb, e.fb) - Math.max(fa, e.fa);
            if (ov > best) { best = ov; freq = e.freq; }
        }
        return freq;
    };
    const _boxLabels = [];
    const _mergeRanges = (ranges) => {
        const out = [];
        for (const [fa, fb] of [...ranges].sort((a, b) => a[0] - b[0])) {
            const last = out[out.length - 1];
            if (last && fa <= last[1] + 0.005) last[1] = Math.max(last[1], fb);
            else out.push([fa, fb]);
        }
        return out;
    };
    if (_zones?.length) {
        const _rdp = (g) => /^(?:LF-)?[RDP][\s-]?\d/i.test(String(g?.name || '').trim())
            || (g?.segs || []).some(s => /^(?:LF-)?[RDP][\s-]?\d/i.test(String(s?.zone || '').trim()));
        const RDP_LN = [220, 38, 38];
        for (const g of _zones) {
            if (_isSiv(g)) continue;
            const rdp = _rdp(g);
            const clamped = g.up > yMax;
            const byT = Math.max(yOf(Math.min(g.up, yMax)), yT);
            const byB = Math.min(Math.max(yOf(g.lo), yT), yB);
            if (byB - byT < 3) continue;
            for (const [fa, fb] of _mergeRanges(g.ranges)) {
                const x0 = Math.max(xOf(fa), xL), x1 = Math.min(xOf(fb), xR);
                if (x1 - x0 < 2) continue;
                if (rdp) {
                    doc.setDrawColor(...RDP_LN); doc.setLineWidth(0.4);
                    const h = byB - byT, sp = 5;
                    for (let k = x0 - h; k < x1; k += sp) {
                        const xa = Math.max(x0, k), xb = Math.min(x1, k + h);
                        if (xb - xa < 0.5) continue;
                        doc.line(xa, byB - (xa - k), xb, byB - (xb - k));
                    }
                    doc.setLineWidth(0.9);
                    doc.rect(x0, byT, x1 - x0, byB - byT, 'S');
                } else {
                    doc.setFillColor(232, 246, 253);
                    doc.rect(x0, byT, x1 - x0, byB - byT, 'F');
                    doc.setDrawColor(...SIV_MAP_LN); doc.setLineWidth(0.7);
                    doc.rect(x0, byT, x1 - x0, byB - byT, 'S');
                }
                if (clamped) {
                    doc.setLineDashPattern([3, 2], 0); doc.setLineWidth(0.7);
                    doc.setDrawColor(...(rdp ? RDP_LN : SIV_MAP_LN));
                    doc.line(x0 + 1, byT, x1 - 1, byT);
                    doc.setLineDashPattern([], 0);
                }
                for (let i = 1; i < g.segs.length; i++) {
                    const sx = xOf((g.segs[i - 1].fb + g.segs[i].fa) / 2);
                    if (sx <= x0 || sx >= x1) continue;
                    doc.setLineDashPattern([2.5, 2], 0); doc.setLineWidth(0.5);
                    doc.setDrawColor(...(rdp ? RDP_LN : SIV_MAP_LN));
                    doc.line(sx, byT + 1, sx, byB - 1);
                    doc.setLineDashPattern([], 0);
                }
                const twoLines = byB - byT >= 11;
                const cy = (byT + byB) / 2;
                for (const s of g.segs) {
                    const zone = (s.zone && s.zone.toUpperCase() !== g.name.toUpperCase())
                        ? s.zone : g.name.replace(/ INFO$/, '');
                    if (!zone) continue;
                    const bx0 = Math.max(xOf(s.fa), x0), bx1 = Math.min(xOf(s.fb), x1);
                    if (bx1 - bx0 < 2) continue;
                    const freq = !twoLines ? null
                        : (s.freq || g.freq || (/^(TMA|CTA|CTR)\b/i.test(zone) ? _borrowFreq(s.fa, s.fb) : null));
                    const sub = freq || (/^(R|D|P)\b/i.test(zone)
                        ? ([s.act, s.hor ? String(s.hor).toUpperCase() : null].filter(Boolean).join(' · ') || null)
                        : null);
                    const label = zone.replace(/\s+partie\s+/i, ' ');
                    if (_boxLabels.some(b => b.label === label && Math.abs(b.cx - (bx0 + bx1) / 2) < 4)) continue;
                    _boxLabels.push({
                        label,
                        freq: sub,
                        cx: (bx0 + bx1) / 2,
                        boxW: bx1 - bx0,
                        bh: byB - byT,
                        cy: byB - byT >= 11 ? cy - 1.5 : cy + 2,
                    });
                }
            }
        }
        _boxLabels.sort((a, b) => a.cx - b.cx);
        const sameLine = (a, b) => a && b && Math.abs(a.cy - b.cy) < 9;
        for (let i = 0; i < _boxLabels.length; i++) {
            const b = _boxLabels[i];
            const bndR = Math.max(6, xR - 4 - b.cx);
            const bndL = Math.max(6, 2 * (b.cx - xL + 3));
            const gapL = sameLine(b, _boxLabels[i - 1]) ? b.cx - _boxLabels[i - 1].cx - 4 : bndR;
            const gapR = sameLine(b, _boxLabels[i + 1]) ? _boxLabels[i + 1].cx - b.cx - 4 : bndR;
            const allowed = Math.max(b.boxW - 2, Math.min(gapL, gapR, bndL, bndR));
            doc.setFont('helvetica', 'bold'); doc.setFontSize(6);
            const name = doc.getTextWidth(b.label) > allowed ? _trunc(doc, b.label, allowed) : b.label;
            _setInk(doc, SIV_TX);
            doc.text(name, Math.min(b.cx, xR - 4), b.cy, { align: 'center' });
            if (b.freq) {
                doc.setFont('helvetica', 'normal'); doc.setFontSize(5.5);
                const allowedSub = Math.max(12, b.boxW - 2);
                let l1 = b.freq, l2 = null;
                if (doc.getTextWidth(l1) > allowedSub) {
                    if (b.bh >= 15) {
                        const ls = doc.splitTextToSize(String(b.freq), allowedSub).filter(Boolean);
                        l1 = ls[0] || l1;
                        l2 = ls[1] ?? null;
                        if (ls.length > 2) l2 = _trunc(doc, l2, allowedSub - 1);
                    }
                    if (doc.getTextWidth(l1) > allowedSub) l1 = _trunc(doc, l1, allowedSub);
                    if (l2 && doc.getTextWidth(l2) > allowedSub) l2 = _trunc(doc, l2, allowedSub);
                }
                doc.text(l1, Math.min(b.cx, xR - 4), b.cy + 4.5, { align: 'center' });
                if (l2) doc.text(l2, Math.min(b.cx, xR - 4), b.cy + 9, { align: 'center' });
            }
        }
    }
    const pts = pr.points;
    const segs = [[0, yOf(pts[0].elevFt) - yB]];
    for (let i = 1; i < pts.length; i++) {
        const px = xOf(pts[i].frac) - xOf(pts[i - 1].frac);
        const py = yOf(pts[i].elevFt) - yOf(pts[i - 1].elevFt);
        segs.push([px, py]);
    }
    segs.push([0, yB - yOf(pts[pts.length - 1].elevFt)]);
    doc.setFillColor(...ORANGE_BG);
    doc.lines(segs, xOf(pts[0].frac), yB, [1, 1], 'F', false);
    const lineSegs = segs.slice(1, -1);
    doc.setDrawColor(...ORANGE); doc.setLineWidth(1.4);
    doc.lines(lineSegs, xOf(pts[0].frac), yOf(pts[0].elevFt), [1, 1], 'S', false);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
    doc.line(xL, yB, xR, yB);
    doc.setFont('courier', 'normal'); doc.setFontSize(6.5); _setInk(doc, MUTED);
    const bornes = [0];
    if (pr.waypoints?.length) {
        for (const w of pr.waypoints) {
            if (typeof w.frac === 'number' && w.frac > 0 && w.frac < 1) bornes.push(w.frac);
        }
        bornes.sort((a, b) => a - b);
    }
    bornes.push(1);
    for (let i = 0; i < bornes.length - 1; i++) {
        const nm = Math.round((bornes[i + 1] - bornes[i]) * pr.distTotalKm / 1.852);
        const lab = `${nm} NM`;
        const w = doc.getTextWidth(lab);
        const mid = (bornes[i] + bornes[i + 1]) / 2;
        const lx = Math.max(xL + w / 2 + 1, Math.min(xOf(mid), xR - w / 2 - 1));
        doc.text(lab, lx, yB + 10, { align: 'center' });
    }
    const yWpRow1 = yTopSection + 6.5, yWpRow2 = yTopSection + 13.5;
    const wpLabels = [];
    if (pr.waypoints?.length) {
        for (const wp of pr.waypoints) {
            if (wp.frac == null) continue;
            wpLabels.push({ txt: wp.name || wp.icao, x: xOf(wp.frac), align: 'center' });
        }
    }
    const _fpBornes = [0];
    if (pr.waypoints?.length) {
        for (const w of pr.waypoints) {
            if (typeof w.frac === 'number' && w.frac > 0 && w.frac < 1) _fpBornes.push(w.frac);
        }
        _fpBornes.sort((a, b) => a - b);
    }
    _fpBornes.push(1);
    let _fpSegs = null;
    if (Array.isArray(pr.legProfile) && pr.legProfile.length === _fpBornes.length - 1) {
        _fpSegs = pr.legProfile.map((l, i) => ({ ...l, f0: _fpBornes[i], f1: _fpBornes[i + 1] }));
    } else if (pr.cruiseAltFt > 0) {
        _fpSegs = [{ f0: 0, f1: 1, altFt: pr.cruiseAltFt, gsKt: null,
            nm: pr.distTotalKm ? pr.distTotalKm / 1.852 : null, poseEnd: true }];
    }
    if (_fpSegs) {
        const _groundAt = (f) => {
            let best = pr.points[0], bd = Infinity;
            for (const p of pr.points) {
                const d = Math.abs(p.frac - f);
                if (d < bd) { bd = d; best = p; }
            }
            return best.elevFt;
        };
        const fp = flightProfilePoints(_fpSegs, _groundAt);
        if (fp) {
            doc.setDrawColor(213, 43, 30); doc.setLineWidth(1.1); // rouge route OACI, comme le profil de la carte
            doc.setLineDashPattern([3, 2], 0);
            for (let i = 1; i < fp.length; i++) {
                doc.line(xOf(fp[i - 1][0]), yOf(fp[i - 1][1]), xOf(fp[i][0]), yOf(fp[i][1]));
            }
            doc.setLineDashPattern([], 0);
            if (fp.length === 1 + _fpSegs.length * 3) {
                doc.setFont('helvetica', 'bold'); doc.setFontSize(7); _setInk(doc, INK);
                for (let i = 0; i < _fpSegs.length; i++) {
                    const a = fp[i * 3 + 1], b = fp[i * 3 + 2];
                    if (!a || !b || xOf(b[0]) - xOf(a[0]) < 14) continue;
                    const ly = Math.max(yT + 8, yOf(_fpSegs[i].altFt) - 3);
                    doc.text(`${Math.round(_fpSegs[i].altFt)} ft`, xOf((a[0] + b[0]) / 2), ly, { align: 'center' });
                }
            }
        }
    }
    if (pr.noTerrain) {
        const msg = fr ? 'RELIEF MOMENTANÉMENT INDISPONIBLE (SERVICE SATURÉ), RÉESSAYEZ PLUS TARD'
                       : 'TERRAIN TEMPORARILY UNAVAILABLE (SERVICE SATURATED), TRY AGAIN LATER';
        doc.setFont('helvetica', 'bold'); doc.setFontSize(6);
        const tw = doc.getTextWidth(msg);
        const bw = tw + 14, bh = 13;
        const bx = Math.max(xL, (xL + xR - bw) / 2), by = yT + 5;
        doc.setFillColor(254, 243, 199);
        doc.setDrawColor(217, 119, 6);
        doc.setLineWidth(0.7);
        doc.roundedRect(bx, by, bw, bh, 2.5, 2.5, 'FD');
        _setInk(doc, [180, 83, 9]);
        doc.text(msg, bx + bw / 2, by + 9, { align: 'center' });
    }
    wpLabels.forEach(l => {
        l.font ??= 'helvetica'; l.size ??= 6.5; l.ink ??= AMBER;
        doc.setFont(l.font, 'bold'); doc.setFontSize(l.size);
        l.w = doc.getTextWidth(l.txt);
    });
    wpLabels.sort((a, b) => a.x - b.x);
    let prevEdge = -Infinity;
    for (const l of wpLabels) {
        const lEdge = l.align === 'right' ? l.x - l.w : (l.align === 'center' ? l.x - l.w / 2 : l.x);
        const clash = lEdge < prevEdge + 3;
        l.y = clash ? yWpRow2 : yWpRow1;
        doc.setFont(l.font, 'bold'); doc.setFontSize(l.size); _setInk(doc, l.ink);
        doc.text(l.txt, l.x, l.y, { align: 'center' });
        prevEdge = Math.max(prevEdge, lEdge + l.w);
        doc.setDrawColor(...AMBER_LN); doc.setLineWidth(0.8);
        doc.setLineDashPattern([3, 3], 0);
        doc.line(l.x, l.y + 1.8, l.x, yB);
        doc.setLineDashPattern([], 0);
    }
    const zones = (Array.isArray(pr.routeAirspaces) ? pr.routeAirspaces : [])
        .filter(g => /^SIV\b/i.test(g.segs?.[0]?.zone || g.name || ''));
    if (zones.length) {
        const bxs = [];
        for (const g of zones) {
            for (const [fa, fb] of g.ranges) {
                for (const f of [fa, fb]) {
                    const x = Math.max(xL, Math.min(xOf(f), xR));
                    if (!bxs.some(b => Math.abs(b - x) <= 1.5)) bxs.push(x);
                }
            }
        }
        bxs.sort((a, b) => a - b);
        doc.setDrawColor(...SIV_MAP_LN); doc.setLineWidth(0.7);
        for (const x of bxs) doc.line(x, yT, x, yB);
    }
    const ROW_H = 5.5;
    const rowFree = (spans, row, a, b) => !(spans.get(row) || []).some(o => a < o.b - 1.2 && o.a < b - 1.2);
    const occupyRow = (spans, row, a, b) => spans.set(row, [...(spans.get(row) || []), { a, b }]);
    const placeBlock = (spans, lines, yAnchor) => {
        outer: for (let r0 = 0; r0 < 24; r0++) {
            for (let i = 0; i < lines.length; i++) {
                if (!rowFree(spans, r0 + i, lines[i].a, lines[i].b)) continue outer;
            }
            lines.forEach((l, i) => occupyRow(spans, r0 + i, l.a, l.b));
            lines.forEach((l, i) => { l.y = yAnchor - (r0 + i) * ROW_H; });
            return true;
        }
        return false;
    };
    doc.setFont('courier', 'bold'); doc.setFontSize(7.5);
    const endLines = [];
    const addEnd = (txt, alignRight) => {
        const w = doc.getTextWidth(txt);
        const a = alignRight ? xR - 2 - w : xL + 2;
        endLines.push({ txt, a, b: a + w, x: alignRight ? xR - 2 : xL + 2, alignRight });
    };
    addEnd(pr.fromIcao, false);
    addEnd(pr.toIcao, true);
    const spansSol = new Map();
    for (const l of endLines) placeBlock(spansSol, [l], yB - 2);
    for (const l of endLines) {
        doc.setFillColor(255, 255, 255);
        doc.rect(l.a - 1, l.y - 2.8, (l.b - l.a) + 2, 3.8, 'F');
        _setInk(doc, INK);
        doc.text(l.txt, l.x, l.y, l.alignRight ? { align: 'right' } : undefined);
    }
    const sivBlocks = [];
    for (const g of zones) {
        for (const s of g.segs) {
            const zone = (s.zone && s.zone.toUpperCase() !== g.name.toUpperCase())
                ? s.zone : g.name.replace(/ INFO$/, '');
            if (!zone) continue;
            const x0 = Math.max(xL, xOf(s.fa)), x1 = Math.min(xR, xOf(s.fb));
            if (x1 - x0 < 3) continue;
            doc.setFont('helvetica', 'bold'); doc.setFontSize(6);
            const words = zone.replace(/\s+partie\s+/i, ' ').split(/\s+/);
            const fq = s.freq || g.freq;
            if (fq) words.push(String(fq));
            const maxW = x1 - x0 - 1.5;
            const linesTxt = [];
            let cur = '';
            for (const w of words) {
                const cand = cur ? cur + ' ' + w : w;
                if (doc.getTextWidth(cand) <= maxW || !cur) cur = cand;
                else { linesTxt.push(cur); cur = w; }
            }
            if (cur) linesTxt.push(cur);
            const lines = linesTxt.map(t => {
                const w = doc.getTextWidth(t);
                const cx = Math.max(xL + 2 + w / 2, Math.min((x0 + x1) / 2, xR - 2 - w / 2));
                return { txt: t, a: cx - w / 2, b: cx + w / 2, x: cx };
            });
            lines.reverse();
            if (lines.length) sivBlocks.push(lines);
        }
    }
    const yAnchorSiv = yOf(pr.maxFt) - 12;
    const spansSiv = new Map();
    sivBlocks.sort((A, B) => A[0].a - B[0].a);
    for (const lines of sivBlocks) placeBlock(spansSiv, lines, yAnchorSiv);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6);
    _setInk(doc, SIV_TX);
    for (const lines of sivBlocks) {
        for (const l of lines) doc.text(l.txt, l.x, l.y, { align: 'center' });
    }

    return yB + 16;
}
export function drawNotamAnnex(doc, items, isFr = true) {
    if (!items?.length) return doc;
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const M = 28;
    const SZ_G = 8.5, SZ_B = 7.5;
    let y = 0;
    const _inkAnnex = () => doc.setTextColor(...INK);

    const newPage = () => { doc.addPage(); y = M; _inkAnnex(); };
    const need = (h) => { if (y + h > H - M) newPage(); };
    newPage();
    y = entetePage(doc, isFr ? 'NOTAM sélectionnés — dossier de vol' : 'Selected NOTAM — flight dossier') + 12;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5);
    doc.text(isFr ? 'Source : SOFIA-Briefing (SIA) — extrait du dossier NOTAM du plan' : 'Source: SOFIA-Briefing (SIA)', M, y);
    y += 14;

    let lastGrp = '';
    for (const n of items) {
        const grp = n._grp || '';
        if (grp !== lastGrp) {
            lastGrp = grp;
            need(18);
            doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ_G);
            _inkAnnex();
            doc.text(grp.toUpperCase(), M, y);
            y += 12;
        }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ_B);
        const title = (notamTitleLocal(n) + '  —  ' + notamPeriodLocal(n, isFr)).replace(/→/g, '-');
        const titleLines = doc.splitTextToSize(title, W - 2 * M) || [title];
        need(9 * titleLines.length + 12);
        for (const tl of titleLines) {
            doc.text(tl, M, y);
            y += 9;
        }
        doc.setFont('helvetica', 'normal');
        const body = notamBodyLocal(n);
        const lines = doc.splitTextToSize(body, W - 2 * M) || [];
        for (const l of lines) {
            need(10);
            doc.text(l, M, y);
            y += 8.5;
        }
        y += 7;
    }
    return doc;
}
function notamTitleLocal(n) {
    const q = n.qLine?.code23 || '';
    return `${n.series || ''} ${n.number || ''}/${String(n.year || '').slice(-2)}${q ? ' · ' + q : ''}`.trim();
}
function notamPeriodLocal(n, isFr) {
    const fmt = (iso) => {
        if (!iso) return '';
        const d = new Date(iso);
        const p = (x) => String(x).padStart(2, '0');
        return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}Z`;
    };
    // Validités SOFIA en UTC : « Z » après chaque heure qui ne l'a pas (comme notamPeriod, notam.js).
    const z = (v) => String(v || '').replace(/(\b\d{2}:\d{2})(?!\d|Z|\s*UTC)/g, '$1Z');
    let s = z(n.startValidityFormat) || fmt(n.startValidity);
    return `${s || '?'} → ${z(n.endValidityFormat) || fmt(n.endValidity) || '?'}${n.itemD ? ' (' + n.itemD.trim() + ')' : ''}`;
}
function notamBodyLocal(n) {
    return (n.multiLanguage && n.multiLanguage.itemE) || n.itemE || '';
}
export function vacPaysage(p) {
    return Number.isFinite(p?.w) && Number.isFinite(p?.h) && p.w > p.h * 1.05;
}
export function drawVacPages(doc, vacs, isFr = true) {
    for (const v of vacs || []) {
        const pages = v.pages || [];
        pages.forEach((p, i) => {
            const paysage = vacPaysage(p);
            const pw = paysage ? PAGE.h : PAGE.w, ph = paysage ? PAGE.w : PAGE.h;
            doc.addPage([pw, ph], paysage ? 'landscape' : 'portrait');
            const M = 16;
            const haut = entetePage(doc, `VAC · ${v.label}`, `${v.airac || ''} · ${isFr ? 'page' : 'p.'} ${i + 1}/${pages.length}`) + 6;
            const area = { x: M, y: haut, w: pw - 2 * M, h: ph - haut - M - 10 };
            const dim = Number.isFinite(p.w) && p.w > 0 && Number.isFinite(p.h) && p.h > 0;
            const w = dim ? p.w : area.w;
            const h = dim ? p.h : area.h;
            const sc = dim ? Math.min(area.w / w, area.h / h) : 1;
            try {
                doc.addImage(p.data, p.fmt || 'JPEG',
                    area.x + (area.w - w * sc) / 2, area.y + (area.h - h * sc) / 2, w * sc, h * sc);
            } catch (e) { console.warn('page VAC non insérée :', e.message); }
            doc.setFont('helvetica', 'normal'); doc.setFontSize(5.5);
            doc.setTextColor(100, 116, 139);
            doc.text(isFr ? 'Source : SIA — carte d’atterrissage à vue. Document d’aide à la préparation.'
                : 'Source: SIA — visual approach chart. Preparation aid.',
                pw / 2, ph - 4, { align: 'center' });
            doc.setTextColor(...INK);
        });
    }
}
export function drawFileCover(doc, d) {
    const W = PAGE.w, M = 28;
    const LVL = { ok: GREEN, warn: AMBER, danger: REDTX };
    doc.addPage();
    let y = 14.3;
    doc.setFillColor(...INK);
    doc.rect(16.4, y, W - 2 * 16.4, 24, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(255, 255, 255);
    doc.text(d.isFr ? 'Dossier de vol' : 'Flight file', W / 2, y + 16, { align: 'center' });
    y += 32;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(d.generatedLabel, W / 2, y, { align: 'center' });
    y += 16;
    doc.setFont('helvetica', 'bold'); _setInk(doc, INK);
    const titre = _ajuste(doc, String(d.routeLabel || '').replace(/→/g, '-'), W - 2 * M, 11, 8, 2);
    titre.lines.forEach((l, i) => doc.text(l, W / 2, y + i * (titre.size + 2), { align: 'center' }));
    y += 12 + (titre.lines.length - 1) * (titre.size + 2);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(d.aircraftLabel, W / 2, y, { align: 'center' });
    y += 20;
    for (const r of d.rows || []) {
        const c = LVL[r.status] || LINE;
        doc.setFillColor(...c);
        doc.circle(M + 3.5, y - 2.8, 3.2, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9); _setInk(doc, INK);
        doc.text(r.label, M + 13, y);
        if (r.ref) {
            doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
            doc.setTextColor(100, 116, 139);
            doc.text(r.ref, W - M, y, { align: 'right' });
        }
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
        doc.setTextColor(51, 65, 85);
        doc.text(r.detail || '', M + 13, y + 10);
        y += 17;
        doc.setDrawColor(...LINE); doc.setLineWidth(0.3);
        doc.line(M, y, W - M, y);
        y += 10;
    }
    y += 6;
    if ((d.vac || []).length) {
        const h = 18 + d.vac.length * 11 + 14;
        doc.setDrawColor(...LINE); doc.setLineWidth(0.5);
        doc.rect(M, y, W - 2 * M, h);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); _setInk(doc, INK);
        doc.text(d.isFr ? 'Cartes VAC' : 'VAC charts', M + 8, y + 13);
        let vy = y + 27;
        for (const v of d.vac) {
            const p2 = (n) => String(n).padStart(2, '0');
            const dt = v.ts ? new Date(v.ts) : null;
            const seen = dt
                ? `${p2(dt.getUTCDate())}/${p2(dt.getUTCMonth() + 1)} ${p2(dt.getUTCHours())}:${p2(dt.getUTCMinutes())}Z`
                : null;
            doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
            doc.text(v.icao, M + 8, vy);
            doc.setFont('helvetica', seen ? 'normal' : 'bold');
            if (seen) _setInk(doc, GREEN_INK);
            else doc.setTextColor(...AMBER);
            doc.text(seen
                ? (v.jointe
                    ? (d.isFr ? `consultée le ${seen} — jointe au dossier` : `viewed on ${seen} — attached`)
                    : (d.isFr ? `consultée le ${seen} (hors ligne disponible)` : `viewed on ${seen} (offline available)`))
                : (v.jointe
                    ? (d.isFr ? 'NON CONSULTÉE — jointe, à visualiser avant le vol' : 'NOT VIEWED — attached, open before flight')
                    : (d.isFr ? 'NON CONSULTÉE — à visualiser avant le vol' : 'NOT VIEWED — open before flight')),
                M + 40, vy);
            _setInk(doc, INK);
            vy += 11;
        }
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text((d.isFr ? 'Cycle AIRAC des cartes : ' : 'Charts AIRAC cycle: ') + (d.vacAirac || '—'), M + 8, vy + 2);
        y += h + 14;
    }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    const warn = d.isFr
        ? 'Document d\u2019aide à la préparation : chaque rubrique doit être vérifiée (vert) avant le vol. Ne remplace ni les sources officielles (SIA, SOFIA), ni le manuel de vol, ni le jugement du pilote. Le commandant de bord reste seul responsable de ses décisions.'
        : 'Preparation aid: every item should be verified (green) before flight. Does not replace official sources, the POH, or pilot judgment. The pilot-in-command remains solely responsible.';
    const lines = doc.splitTextToSize(warn, W - 2 * M);
    doc.text(lines, M, PAGE.h - 30 - lines.length * 8);
}
export function _metarSummary(raw, isFr) {
    const s = String(raw || '');
    const out = [];
    const w = s.match(/\b(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS|KMH)\b/);
    if (w) {
        const k = w[4] === 'MPS' ? 1.94384 : w[4] === 'KMH' ? 1 / 1.852 : 1;
        const cv = x => k === 1 ? parseInt(x, 10) : Math.round(parseInt(x, 10) * k);
        out.push(`${isFr ? 'vent' : 'wind'} ${w[1] === 'VRB' ? (isFr ? 'variable' : 'variable') : w[1] + '\u00B0'} ${cv(w[2])} kt${w[3] ? (isFr ? ', rafales ' : ', gusts ') + cv(w[3]) : ''}`);
    }
    if (/CAVOK/.test(s)) out.push('CAVOK');
    else {
        const v = s.match(/\s(\d{4})\s/);
        if (v) out.push(`${isFr ? 'visibilité' : 'visibility'} ${+v[1] >= 9999 ? (isFr ? '10 km ou plus' : '10 km or more') : v[1] + ' m'}`);
        // « BKN010CB », « SCT030TCU » et la visibilité verticale « VV002 » sont lus : le résumé ne tait plus
        // la couche la plus dangereuse (audit du 06/12/2026).
        const clouds = [...s.matchAll(/\b(FEW|SCT|BKN|OVC)(\d{3})(CB|TCU)?\b/g)]
            .map(m => `${m[1]} ${+m[2] * 100} ft${m[3] ? ' ' + m[3] : ''}`);
        const vv = s.match(/\bVV(\d{3}|\/\/\/)\b/);
        if (vv) clouds.push(vv[1] === '///' ? (isFr ? 'ciel invisible (VV///)' : 'sky obscured (VV///)') : `VV ${+vv[1] * 100} ft`);
        if (clouds.length) out.push(clouds.join(', '));
    }
    const t = s.match(/\s(M?\d{2})\/(M?\d{2})\s/);
    if (t) out.push(`${isFr ? 'température' : 'temp'} ${t[1].replace('M', '-')}\u00B0C / ${isFr ? 'point de rosée' : 'dew point'} ${t[2].replace('M', '-')}\u00B0C`);
    const q = s.match(/\bQ(\d{4})\b/) || s.match(/\bA(\d{4})\b/);
    if (q) {
        const hpa = q[0][0] === 'A' ? Math.round(parseInt(q[1], 10) / 100 * 33.8639) : parseInt(q[1], 10);
        out.push(`QNH ${hpa} hPa`);
    }
    return out.join(' \u00B7 ');
}
export function drawWeatherPage(doc, d) {
    const W = PAGE.w, M = 28;
    const INNER = W - 2 * M;
    doc.addPage();

    let y = entetePage(doc, d.isFr ? 'Météo au dossier' : 'Weather at briefing') + 12;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text((d.isFr ? 'Messages chargés au moment de la génération — ' : 'Messages loaded at generation time — ') + d.generatedLabel, M, y);
    y += 16;

    const bande = (txt) => {
        doc.setFillColor(...DARK);
        doc.rect(M, y, INNER, 11, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(255, 255, 255);
        doc.text(String(txt).replace(/→/g, '-'), M + 5, y + 7.6);
        y += 21;
    };
    const brut = (titre, raw, note) => {
        const lignes = doc.splitTextToSize(String(raw || ''), INNER - 8);
        if (y + 10 + lignes.length * 8.6 > PAGE.h - M) { doc.addPage(); y = 30; }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); doc.setTextColor(71, 85, 105);
        doc.text(`${titre}${note ? ` (${note})` : ''}`.toUpperCase(), M + 2, y, { charSpace: 0.3 });
        y += 9;
        doc.setFont('courier', 'normal'); doc.setFontSize(7.5); _setInk(doc, INK);
        doc.text(lignes, M + 2, y);
        y += lignes.length * 8.6 + 5;
    };
    if (d.dep) {
        bande(d.dep.title);
        const l = doc.splitTextToSize(String(d.dep.raw || ''), INNER - 8);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); _setInk(doc, INK);
        doc.text(l, M + 2, y);
        y += l.length * 9.2 + 6;
        const dec = d.dep.decode ? doc.splitTextToSize(_metarSummary(d.dep.raw, d.isFr), INNER - 8) : [];
        if (dec.length) {
            doc.setFont('helvetica', 'italic'); doc.setFontSize(7);
            doc.setTextColor(71, 85, 105);
            doc.text(dec, M + 2, y);
            y += dec.length * 8.8 + 6;
        }
        if (d.dep.metarUsed) brut(d.isFr ? 'METAR utilisé pour le décollage' : 'METAR used for takeoff', d.dep.metarUsed);
        y += 12;
    }
    const nCharts = (d.terrains || []).filter(t => t.chart).length;
    const availImg = (PAGE.h - M) - y - nCharts * (21 + 12 + 14);
    const hFit = nCharts >= 2 ? Math.max(availImg / nCharts, 120) : Infinity;
    for (const t of d.terrains || []) {
        let ratio = Math.min(t.chartRatio || 0.4, 1.3);
        if (nCharts >= 2) ratio = Math.min(ratio, hFit / INNER);
        const h = INNER * ratio;
        if (t.chart && y + h + 14 > PAGE.h - M) {
            doc.addPage();
            y = 30;
        }
        bande(t.label);
        if (t.metarRaw) brut(d.isFr ? 'METAR utilisé (atterrissage)' : 'METAR used (landing)', t.metarRaw, t.metarNote);
        if (t.tafRaw) brut('TAF', t.tafRaw, t.note);
        if (t.chart && y + h + 14 > PAGE.h - M) {
            doc.addPage();
            y = 30;
        }
        if (t.chart) {
            try {
                doc.addImage(t.chart, t.chartFmt || 'PNG', M, y, INNER, h);
            } catch (e) { console.warn('graphique TAF non inséré :', e.message); }
            y += h + 12;
        }
        y += 14;
    }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); _setInk(doc, INK);
}
export function sigwxPageSpecs(charts) {
    const out = [];
    for (const c of charts || []) {
        if (c.kind === 'wintem' && Array.isArray(c.panneaux) && c.panneaux.length === 3) {
            c.panneaux.forEach((p, i) => out.push({ ...c, title: `${c.title} (${i + 1}/3)`, images: [p] }));
        } else {
            out.push({ ...c, images: [{ data: c.img, w: c.w, h: c.h }] });
        }
    }
    return out;
}
// Cartes TEMSI, WinTEM ou fronts absentes (relais injoignable, échéance manquante) : une page le dit et
// renvoie vers AEROWEB, au lieu d'un dossier qui les omet sans mention (audit du 06/12/2026, P2-10).
export function sigwxManquantes(charts) {
    const presentes = new Set((charts || []).map(c => c?.kind));
    return ['temsi', 'wintem', 'fronts'].filter(k => !presentes.has(k));
}
export function drawSigwxAbsence(doc, manquantes, isFr = true) {
    if (!Array.isArray(manquantes) || !manquantes.length) return false;
    const noms = { temsi: 'TEMSI', wintem: 'WinTEM', fronts: isFr ? 'fronts' : 'fronts (surface analysis)' };
    doc.addPage([PAGE.w, PAGE.h], 'portrait');
    const pw = doc.internal.pageSize.getWidth();
    const L = 16.4;
    let y = entetePage(doc, isFr ? 'Cartes météo manquantes' : 'Missing weather charts') + 14;
    const liste = manquantes.map(k => noms[k] || k).join(', ');
    const texte = isFr
        ? `Cartes absentes de ce dossier : ${liste}. Elles n’ont pas pu être obtenues au moment où le dossier a été fait (AEROWEB injoignable ou échéance non publiée). Consultez-les sur aviation.meteo.fr avant le vol.`
        : `Charts missing from this file: ${liste}. They could not be retrieved when the file was made (AEROWEB unreachable or forecast time not published). Check them on aviation.meteo.fr before flight.`;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(SZ.body);
    doc.setTextColor(180, 83, 9);
    for (const ligne of doc.splitTextToSize(texte, pw - 2 * L)) { doc.text(ligne, L, y); y += SZ.body * 1.4; }
    doc.setTextColor(...INK);
    return true;
}
export function drawSigwxPages(doc, charts, isFr = true) {
    for (const c of sigwxPageSpecs(charts)) {
        const paysage = c.kind === 'temsi';
        const pw = paysage ? PAGE.h : PAGE.w;
        const ph = paysage ? PAGE.w : PAGE.h;
        doc.addPage([pw, ph], paysage ? 'landscape' : 'portrait');
        const M = 14;
        const haut = entetePage(doc, String(c.title || c.kind || ''), String(c.when || '')) + 5;
        const zone = { x: M, y: haut, w: pw - 2 * M, h: ph - haut - M - 9 };
        const n = c.images.length, GAP = 8;
        c.images.forEach((im, i) => {
            const area = { x: zone.x, y: zone.y + i * (zone.h + GAP) / n, w: zone.w, h: (zone.h - (n - 1) * GAP) / n };
            const dim = Number.isFinite(im.w) && im.w > 0 && Number.isFinite(im.h) && im.h > 0;
            const w = dim ? im.w : area.w;
            const h = dim ? im.h : area.h;
            const sc = dim ? Math.min(area.w / w, area.h / h) : 1;
            try {
                doc.addImage(im.data, c.fmt || 'JPEG',
                    area.x + (area.w - w * sc) / 2, area.y + (area.h - h * sc) / 2, w * sc, h * sc);
            } catch (e) { console.warn('carte TEMSI/WinTEM/fronts non insérée :', e.message); }
        });

        doc.setFont('helvetica', 'normal'); doc.setFontSize(5.5);
        doc.setTextColor(100, 116, 139);
        doc.text(isFr
            ? 'Source : Météo-France (AEROWEB). Document d\u2019aide à la préparation — vérifiez la météo avant le vol.'
            : 'Source: Météo-France (AEROWEB). Preparation aid — check the weather before flight.',
            pw / 2, ph - 4, { align: 'center' });
        doc.setTextColor(...INK);
    }
}
