import { PAGE, INK, MUTED, LINE, DARK, BANDL, GREEN_BG, GREEN_INK, GREEN_BD, RED, BLUE, TEAL, AMBER, GREEN, REDTX, CAT_PRINT, SZ, COLS, ROW_H, N_ROWS, typographieFr, entetePage, _setInk, _wrap, _trunc, _ajuste, _footer, _cell, _section, _alertBanner, legPdfLabel, fiftyCell } from './pdf-commun.js';
import { I18N } from './core.js';
import { _drawProfileImage, _drawTakeoffProfile, _drawLandingProfile, _drawCentroPage, _drawElevationChart } from './pdf-graphiques.js';
export { drawNotamAnnex, vacPaysage, drawVacPages, drawFileCover, _metarSummary, drawWeatherPage, sigwxPageSpecs, sigwxManquantes, drawSigwxAbsence, drawSigwxPages } from './pdf-annexes.js';
export { typographieFr, entetePage, legPdfLabel, fiftyCell };
export { espacesFr, ENTETE_BAS } from './pdf-commun.js';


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
            const caps = row.rm || row.cm ? `${row.rm || '—'}/${row.cm || '—'}` : capPdf({ tc: row.tc }, fr);
            const cells = [row.distRemain, row.dist, row.zSecu, row.zRet, caps, '', '', ''];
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
            // FRA.4001 d) : 30 min en VFR intérieur ; SERA.4001 d) 3) : 60 min pour un vol qui franchit une frontière (R137).
            ['Plan de vol ATS : ', 'dépôt au moins 30 min avant le départ en VFR intérieur · 60 min si le vol franchit une frontière'],
            ['Clôture obligatoire : ', 'compte rendu d\u2019arrivée dès l\u2019atterrissage — sinon déclenchement des recherches'],
        ]
        : [
            ['ATS flight plan: ', 'file at least 30 min before departure for domestic VFR · 60 min if the flight crosses a border'],
            ['Mandatory closure: ', 'arrival report right after landing — otherwise search and rescue'],
        ];
    if (d.pdv) FPL_LINES[0] = [d.pdv.lead, d.pdv.suite.map(s => s.replace(/→/g, '-')), true];
    FPL_LINES.forEach(([lead, rest, alerte], i) => {
        const yLine = (d.pdv ? [155, 168.2] : [158, 166.6])[i];
        let x = 17.9;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(7); _setInk(doc, alerte ? RED : GREEN_INK);
        doc.text(lead, x, yLine);
        x += doc.getTextWidth(lead) + 1.5;
        doc.setFont('helvetica', 'normal');
        // Bord utile de la bande : 3 pt avant son cadre (402,7 pt).
        [rest].flat().forEach((texte, j) => {
            const { lines } = _ajuste(doc, texte, 399.7 - x, 7, 5.5);
            doc.text(lines[0], x, yLine + j * 6.6);
        });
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
    cell(L + cw4 + 7, y, cw4, 29, (fr ? 'Cap vrai (TC)' : 'True course') + b1, capPdf({ hdg: c.trueCourse }, fr));
    cell(L + 2 * (cw4 + 7), y, cw4, 29, (fr ? 'Cap magnétique' : 'Magnetic heading') + b1,
         capPdf({ hdg: c.magHeading }, fr), { color: BLUE, size: 12 });
    cell(L + 3 * (cw4 + 7), y, cw4, 29, fr ? 'Déclinaison' : 'Declination',
         c.declination == null ? '—' : `${c.declination > 0 ? '+' : ''}${c.declination}°`);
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
    if (c.fuel?.divObstaclesInconnus) y = _alertBanner(doc, L, R, W, y, false, I18N[fr ? 'fr' : 'en'][c.fuel.divReliefInconnu ? 'degReliefInconnu' : 'degObstaclesInconnus'].replace('{icao}', c.fuel.divIcao)) - 2;
    const cl = c.clearance;
    const nuit = c.nuit ?? [];
    if (cl) {
        const clColor = cl.level === 'danger' ? REDTX : (cl.level === 'caution' ? AMBER : GREEN);
        const cw = (W - 16) / 2;
        y = section(null, y);
        cell(L, y, cw, 29, fr ? 'Altitude max sol' : 'Max terrain', `${cl.maxFt ?? '—'} ft`);
        cell(L + cw + 16, y, cw, 29, (fr ? 'Marge mini' : 'Min clearance') + (cl.rayonKm ? ` (${cl.rayonKm} km)` : ''),
             `${(cl.minClearanceFt ?? 0) >= 0 ? '+' : ''}${cl.minClearanceFt ?? '—'} ft`, { color: clColor });
        y += 33;
        if (cl.level !== 'ok' && !nuit.length) {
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
    for (const m of nuit.filter(m => m.niveau !== 'info')) y = _alertBanner(doc, L, R, W, y, m.niveau === 'danger', m.texte) - 2;
    const consignes = nuit.filter(m => m.niveau === 'info').map(m => m.texte).join(' ');
    if (consignes) y = _alertBanner(doc, L, R, W, y, false, consignes, true) - 2;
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
        const place = FOOT_TOP - headBot;
        const capacity = Math.max(1, Math.floor(place / 13.5) - 1, Math.min(10, Math.floor(place / 10) - 1));
        const hasMore = allLegs.length > capacity;
        const legs = hasMore ? allLegs.slice(0, capacity) : allLegs;
        let rowH = Math.min(13.5, Math.floor(place / (legs.length + 1)));
        if (rowH < 10) rowH = 10;
        const rowLine = (row, idx) => {
            const base = headBot + idx * rowH + rowH - 3.5;
            doc.setFont('courier', 'bold'); doc.setFontSize(8); _setInk(doc, row.diversion ? AMBER : INK);
            doc.text(legPdfLabel(row, fr), L + 1.5, base);
            const vals = [`${row.dist} NM`, capPdf(row, fr), row.eteLabel, `${row.fuelL} L`];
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
            const sBase = headBot + (legs.length + 1) * rowH - 3.5;
            doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); _setInk(doc, MUTED);
            doc.text(fr ? `Suite des tronçons (${allLegs.length - legs.length}) page suivante` : `More legs (${allLegs.length - legs.length}) on next page`, L + 1.5, sBase);
            y = headBot + (legs.length + 1) * rowH + 8;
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
    const note = c.declinaisonInconnue ? noteDeclinaison(c.ventIndisponible, fr) : c.ventIndisponible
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
export function capPdf(r, fr) {
    const vide = (v) => v == null || v === '';
    const deg = (v) => `${String(v).padStart(3, '0')}°`;
    if (!vide(r.hdg)) return deg(r.hdg);
    return vide(r.tc) ? '—' : `${fr ? 'Rv' : 'TT'}${deg(r.tc)}`;
}
export function noteDeclinaison(sansVent, fr) {
    if (fr) return `DÉCLINAISON INCONNUE : cap à calculer depuis la route vraie (Rv), la dérive et la déclinaison de la carte. ${sansVent ? 'VENT INDISPONIBLE : calculs sans vent, prévoyez une marge. ' : ''}Le POH de l'avion reste la référence légale.`;
    return `DECLINATION UNKNOWN: work out headings from the true track (TT), drift and chart declination. ${sansVent ? 'WIND UNAVAILABLE: computed with no wind, allow a margin. ' : ''}The aircraft POH remains the legal reference.`;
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
            const vals = [lg.dist + ' NM', capPdf(lg, fr), lg.eteLabel, lg.fuelL + ' L'];
            doc.setFont('courier', 'normal');
            vals.forEach((v, k) => doc.text(String(v ?? '-'), COLR[k], base));
            if (lg.freq) { _setInk(doc, BLUE); doc.text(_trunc(doc, lg.freq, FREQ_W), COLR[4], base); }
            if (i < legs.length - 1) {
                doc.setDrawColor(...BANDL); doc.setLineWidth(0.3);
                doc.line(L, headBot + (i + 1) * rowH, R, headBot + (i + 1) * rowH);
            }
        });
        if (more) {
            const sBase = headBot + (legs.length + 1) * rowH - 3.5;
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
    y = section(fr ? `Dégagements le long de la route (± ${al?.maxOffsetNm ?? 50} NM)`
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
            ? `Terrains de dérivation à moins de ${al.maxOffsetNm} NM de la route, régulièrement espacés le long du trajet, dans l'ordre du vol. « * » : METAR de la station la plus proche. « ! » : piste limitative pour l\u2019avion actif, « !! » : insuffisante. « — » : non mesuré.`
            : `Diversion fields within ${al.maxOffsetNm} NM of the route, evenly spaced along the route, in flight order. "*": METAR from the nearest reporting station. "!": limiting runway for the active aircraft, "!!": insufficient. "—": not measured.`;
        _wrap(doc, note, W - 4).slice(0, 2).forEach((l, i) => doc.text(l, L + 1.5, y + 7 + i * 8.5));
        y += 12;
    } else {
        doc.setFont('helvetica', 'italic'); doc.setFontSize(8); _setInk(doc, MUTED);
        doc.text(fr ? 'Dégagements indisponibles (stations ou METAR inaccessibles)'
                    : 'Alternates unavailable (stations or METARs unavailable)', L + 1.5, y + 6);
        y += 14;
    }

    _footer(doc, fr);
}


