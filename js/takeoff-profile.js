import { runwaySurfacePaint, runwayTdzMarksSvg, runwayNumberHalo, runwayThresholdKeysHoriz } from './runway-paint.js';

let _uidSeq = 0;
const escapeAttr = (v) => String(v).replace(/[^A-Za-z0-9]/g, '');

const FT_TO_M = 0.3048;
function ftToM(ft) { return Math.round(ft * FT_TO_M); }
const H = 108;
const RWY_Y = 76;
const FT50_Y = 26;
const CLIMB_RISE = (RWY_Y - 3) - (FT50_Y + 7);

const LEVEL_COLORS = { ok: 'var(--c-ok)', caution: 'var(--c-warn)', danger: 'var(--c-bad)', unknown: 'var(--c-info)' };
const MONO = "'DM Mono',monospace";
export function takeoffProfileLayout(r, width = 340) {
    const W = Math.max(280, Math.round(width));
    const XR = W;
    const known = r.runwayLength != null && r.runwayLength > 0;
    const spanFt = known ? r.runwayLength : r.fiftyFt * 1.15;
    const pxPerFt = XR / spanFt;

    const rollFt = Math.min(r.groundRoll, r.fiftyFt);
    const liftX = Math.min(rollFt * pxPerFt, XR - 30);
    const fiftyX = r.fiftyFt * pxPerFt;
    const fiftyDrawX = Math.min(fiftyX, XR - 2);
    const rwyEndX = known ? XR : null;
    const fiftyEffX = (known && r.margin != null && r.margin >= 0)
        ? Math.max(0, XR - r.margin * pxPerFt)
        : fiftyX;
    const labelLiftX = Math.max(24, Math.min(liftX, XR - 46));
    const climbAngle = Math.atan2(CLIMB_RISE, Math.max(1, fiftyX - liftX)) * 180 / Math.PI;
    const fiftyTxt = `50 ft · ${ftToM(r.fiftyFt)} m`;
    const estW = fiftyTxt.length * 6.2;
    let fiftyLblX, fiftyLblAnchor, fiftyLblY;
    if (fiftyX + 6 + estW <= XR - 1) {
        fiftyLblAnchor = 'start'; fiftyLblX = fiftyX + 6; fiftyLblY = FT50_Y + 5;
    } else {
        fiftyLblAnchor = 'end'; fiftyLblX = Math.min(fiftyX - 3, XR - 1); fiftyLblY = RWY_Y - 12;
    }
    const planeScale = 1.18 * Math.min(1.5, Math.max(1, W / 340));

    return {
        W, H, x0: 0, xR: XR, rwyY: RWY_Y, fiftyY: FT50_Y,
        pxPerFt, liftX, fiftyX, fiftyDrawX, rwyEndX, fiftyEffX, labelLiftX,
        fiftyLblX, fiftyLblAnchor, fiftyLblY, climbAngle, planeScale,
        col: LEVEL_COLORS[r.level] || LEVEL_COLORS.unknown,
    };
}
// Version imprimable du schéma (PDF) : couleurs du thème clair à la place des variables CSS,
// que l'image d'un SVG ne peut pas résoudre.
const PRINT_COLORS = {
    '--c-ok': '#059669', '--c-warn': '#B45309', '--c-bad': '#B91C1C',
    '--c-info': '#0284C7', '--text-muted': '#6B7280',
};
export function svgForPrint(svg) {
    return String(svg)
        .replace(/var\((--[a-z-]+)\)/g, (m, name) => PRINT_COLORS[name] || '#374151')
        .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
}
export function mountTakeoffProfile(host, r, isFr = true) {
    if (host._tpRo) host._tpRo.disconnect();

    const render = (width) => { host.innerHTML = takeoffProfileSvg(r, isFr, width); };
    render(340);

    const fit = () => {
        const w = host.clientWidth;
        if (!w || Math.abs(w - host.querySelector('svg')?.viewBox.baseVal.width) <= 8) return;
        render(w);
    };
    fit();
    if (typeof ResizeObserver !== 'undefined') {
        // Redessin à l'image suivante : redessiner dans le rappel change la taille du bloc observé
        // (« ResizeObserver loop completed with undelivered notifications »).
        let raf = 0;
        host._tpRo = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); });
        host._tpRo.observe(host);
    }
}
export function landingProfileLayout(r, width = 340) {
    const W = Math.max(280, Math.round(width));
    const XR = W;

    const known = r.runwayLength != null && r.runwayLength > 0;
    const spanFt = known ? r.runwayLength : r.fiftyFt * 1.15;
    const pxPerFt = XR / spanFt;

    const rollFt = Math.min(r.rollFt, r.fiftyFt);
    const fiftyX = 44;
    const stopTrueX = r.fiftyFt * pxPerFt;
    const stopX = Math.min(stopTrueX, XR - 2);
    const stopInFrame = stopTrueX <= XR - 1;
    const touchX = Math.max(fiftyX + 26, Math.min((r.fiftyFt - rollFt) * pxPerFt, stopX - 8));
    const descentAngle = Math.atan2(CLIMB_RISE, Math.max(1, touchX - fiftyX)) * 180 / Math.PI;

    const planeScale = 1.18 * Math.min(1.5, Math.max(1, W / 340));
    const stopLblY = RWY_Y - 32;
    const rwyEndX = known ? Math.min(r.runwayLength * pxPerFt, XR) : null;
    const rwyEndInFrame = known && r.runwayLength * pxPerFt <= XR + 0.5;

    return {
        W, XR, known, pxPerFt, fiftyX, touchX, stopX, stopInFrame,
        rwyEndX, rwyEndInFrame,
        descentAngle, planeScale, stopLblY,
        fiftyLblX: fiftyX - 6, fiftyLblAnchor: 'end', fiftyLblY: FT50_Y + 5,
        col: LEVEL_COLORS[r.level] || LEVEL_COLORS.unknown,
    };
}
// ---------- Plan de piste vu de dessus (style carte VAC) ----------
const PH = 118;
const PRY = 46;
const ASPHALTE = '#2B3240';
const MONTEE = 'var(--c-info)';

// Numéro de la QFU opposée : 22 → 04, 09L → 27R
export function qfuOpposee(nom) {
    const m = String(nom || '').trim().match(/^(\d{1,2})([LRC]?)$/i);
    if (!m) return null;
    const n = ((+m[1] + 17) % 36) + 1;
    const cote = { L: 'R', R: 'L', C: 'C' }[m[2].toUpperCase()] || '';
    return String(n).padStart(2, '0') + cote;
}
function _qfu(nom) {
    const s = String(nom || '').split('/')[0].trim().toUpperCase().replace(/^RWY\s*/, '');
    return /^\d{1,2}[LRC]?$/.test(s) ? s.padStart(s.length === 1 ? 2 : s.length, '0') : null;
}
function _pasRegle(totalM, w) {
    const maxLbl = Math.max(3, Math.floor(w / 62));
    return [100, 200, 250, 500, 1000, 2000].find(p => totalM / p <= maxLbl) || 5000;
}
// Revêtement : même rendu que la piste de la rose des vents (runway-paint.js).
// Revêtement inconnu : fond uni, comme sur la rose.
const PISTE_NUE = '#1E293B';
const MARQUE = '#94A3B8';
function _souple(paint) { return !!paint && !paint.edge; }
// Piste, bords, axe, traces de pneus ; rh = hauteur ; endX null = fin de piste hors cadre
function _piste(p, W, endX, qfu, rh, known, surfaceCode, uid) {
    const x1 = endX ?? W;
    const geom = { x: 0.5, y: PRY, w: x1 - 1, h: rh, finVisible: endX != null };
    const paint = runwaySurfacePaint(surfaceCode ? String(surfaceCode).toUpperCase() : null, 0, 0, uid, geom);
    if (paint) p.push(`<defs>${paint.defs}</defs>`);
    p.push(`<rect data-rwy="1" data-surface="${surfaceCode ? escapeAttr(surfaceCode) : ''}" x="0.5" y="${PRY}" width="${x1 - 1}" height="${rh}" rx="2" fill="${paint ? paint.fill : PISTE_NUE}" stroke="#475569"/>`);
    if (paint && paint.over) p.push(`<rect x="0.5" y="${PRY}" width="${x1 - 1}" height="${rh}" rx="2" fill="${paint.over}"/>`);
    if (paint) p.push(paint.extra);
    if (paint && paint.edge) {
        p.push(`<line x1="1" y1="${PRY + 0.8}" x2="${x1 - 1}" y2="${PRY + 0.8}" stroke="#E8EDF4" stroke-width="0.9" opacity="0.75"/>`
            + `<line x1="1" y1="${PRY + rh - 0.8}" x2="${x1 - 1}" y2="${PRY + rh - 0.8}" stroke="#E8EDF4" stroke-width="0.9" opacity="0.75"/>`);
    }
    if (endX != null && !known) p.push(`<line x1="${endX - 1}" y1="${PRY}" x2="${endX - 1}" y2="${PRY + rh}" stroke="${MARQUE}" stroke-width="1.2" stroke-dasharray="3 3"/>`);
    p.push(`<line x1="${qfu ? 44 : 24}" y1="${PRY + rh / 2}" x2="${x1 - (endX != null && qfu ? 44 : 10)}" y2="${PRY + rh / 2}" stroke="${MARQUE}" stroke-width="2" stroke-dasharray="10 8" opacity="0.6"/>`);
    if (paint && paint.tdz) p.push(runwayTdzMarksSvg(0, 0, paint.tdz, geom));
    return paint;
}
// Seuils et numéros comme sur la rose : QFU en service en vert, QFU opposée en gris
function _seuils(p, endX, qfu, rh, paint) {
    const halo = runwayNumberHalo(paint);
    const cy = PRY + rh / 2;
    p.push(`<line x1="4.5" y1="${PRY + 2}" x2="4.5" y2="${PRY + rh - 2}" stroke="var(--c-ok)" stroke-width="3" opacity="0.95"/>`);
    if (endX != null) p.push(`<line x1="${endX - 4.5}" y1="${PRY + 2}" x2="${endX - 4.5}" y2="${PRY + rh - 2}" stroke="${MARQUE}" stroke-width="2" opacity="0.8"/>`);
    p.push(runwayThresholdKeysHoriz({ x: 0.5, y: PRY, w: (endX ?? 0) - 1, h: rh, finVisible: endX != null }, paint));
    if (!qfu) return;
    p.push(`<text x="24" y="${cy + 4.5}" transform="rotate(90 24 ${cy})" text-anchor="middle" font-family="${MONO}" font-weight="900" font-size="13" fill="${halo.qfuFill || 'var(--c-ok)'}"${halo.attrs}>${qfu}</text>`);
    const opp = qfuOpposee(qfu);
    if (endX != null && opp) p.push(`<text x="${endX - 25}" y="${cy + 4.5}" transform="rotate(-90 ${endX - 25} ${cy})" text-anchor="middle" font-family="${MONO}" font-weight="800" font-size="13" fill="${halo.oppFill || MARQUE}" opacity="${halo.opp}"${halo.attrs}>${opp}</text>`);
}
// Repère au-dessus de la piste : trait vertical, triangle, libellé (row 0 = haut, 1 = bas)
function _repere(p, x, W, txt, col, row) {
    const y = row ? 30 : 15;
    p.push(`<line x1="${x}" y1="${y + 5}" x2="${x}" y2="${PRY + 2}" stroke="${col}" stroke-width="1.3" opacity="0.9"/>`);
    p.push(`<path d="M${x - 5} ${PRY - 9} h10 l-5 7z" fill="${col}"/>`);
    const est = txt.length * 6.3;
    const anchor = x - est / 2 < 2 ? 'start' : (x + est / 2 > W - 2 ? 'end' : 'middle');
    const tx = anchor === 'start' ? Math.max(2, x - 4) : anchor === 'end' ? Math.min(W - 2, x + 4) : x;
    p.push(`<text x="${tx}" y="${y}" text-anchor="${anchor}" font-family="${MONO}" font-size="11" font-weight="700" fill="${col}">${txt}</text>`);
}
function _regle(p, W, pxPerFt, totalFt, endLbl, inconnu, isFr, muted) {
    const ty = PRY + 46;
    const totalM = ftToM(totalFt);
    const pxPerM = pxPerFt / FT_TO_M;
    p.push(`<line x1="0" y1="${ty}" x2="${W}" y2="${ty}" stroke="#475569" stroke-width="1"/>`);
    const pas = _pasRegle(totalM, W);
    const endW = endLbl ? endLbl.length * 6 : (inconnu ? 90 : 0);
    for (let m = 0; m * pxPerM <= W + 0.5; m += pas) {
        const x = Math.min(W - 0.5, Math.max(0.5, m * pxPerM));
        p.push(`<line x1="${x}" y1="${ty}" x2="${x}" y2="${ty + 4}" stroke="#64748B" stroke-width="1"/>`);
        if (endW && x > W - endW - 22) continue;
        p.push(`<text x="${Math.max(2, Math.min(W - 14, x))}" y="${ty + 15}" text-anchor="${m === 0 ? 'start' : 'middle'}" font-family="${MONO}" font-size="11" fill="${muted}">${m}</text>`);
    }
    if (endLbl) p.push(`<text x="${W - 1}" y="${ty + 15}" text-anchor="end" font-family="${MONO}" font-size="11" fill="${muted}">${endLbl}</text>`);
    else if (inconnu) p.push(`<text x="${W - 1}" y="${ty + 15}" text-anchor="end" font-family="'DM Sans',sans-serif" font-size="11" font-style="italic" fill="${muted}">${isFr ? 'longueur piste ?' : 'runway length ?'}</text>`);
}
// Marge de sécurité de la fiche avion : bande ambre entre le 50 ft brut et le 50 ft majoré
const MARGE_COL = 'var(--c-warn)';
function _margeSecurite(p, x0, x1, xMax, rh, pct = 20) {
    const xa = Math.min(x0, xMax), xb = Math.min(x1, xMax);
    if (xb - xa < 1) return;
    p.push(`<rect data-marge20="1" x="${xa}" y="${PRY + 4}" width="${xb - xa}" height="${rh - 8}" fill="${MARGE_COL}" opacity="0.4"/>`);
    p.push(`<line x1="${xb}" y1="${PRY + 2}" x2="${xb}" y2="${PRY + rh - 2}" stroke="${MARGE_COL}" stroke-width="1.5"/>`);
    if (xb - xa >= 36) p.push(`<rect x="${(xa + xb) / 2 - 14}" y="${PRY + rh / 2 - 7}" width="28" height="14" rx="7" fill="${ASPHALTE}"/>`);
    if (xb - xa >= 36) p.push(`<text x="${(xa + xb) / 2}" y="${PRY + rh / 2 + 3.5}" text-anchor="middle" font-family="${MONO}" font-size="11" font-weight="700" fill="#F8FAFC">${pct} %</text>`);
}
function _hachures(uid, col) {
    return `<defs><pattern id="${uid}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">`
        + `<line x1="0" y1="0" x2="0" y2="7" stroke="${col}" stroke-width="2" opacity="0.55"/></pattern></defs>`;
}
function _marge(p, uid, x0, x1, rh, col, txt) {
    const w = x1 - x0;
    if (w <= 4) return;
    p.push(`<rect x="${x0}" y="${PRY + 4}" width="${w}" height="${rh - 8}" fill="url(#${uid})"/>`);
    // Libellé centré sur la zone libre, hors du piano du seuil opposé
    if (w >= 70) {
        const cx = (x0 + x1 - 18) / 2;
        p.push(`<rect x="${cx - 27}" y="${PRY + rh / 2 - 8}" width="54" height="16" rx="8" fill="${ASPHALTE}"/>`);
        p.push(`<text x="${cx}" y="${PRY + rh / 2 + 3.5}" text-anchor="middle" font-family="${MONO}" font-size="12" font-weight="700" fill="${col}">${txt}</text>`);
    }
}

export function takeoffProfileSvg(r, isFr = true, width = 340) {
    const L = takeoffProfileLayout(r, width);
    const uid = 'tp' + (++_uidSeq);
    const muted = 'var(--text-muted)';
    const known = L.rwyEndX != null;
    const rh = L.W < 420 ? 30 : 34;
    const qfu = _qfu(r.runwayName);
    const p = [];
    const aria = isFr
        ? 'Plan de piste au décollage : roulement jusqu’à la rotation, montée jusqu’au passage des 50 ft, piste restante'
        : 'Takeoff runway plan: ground roll to rotation, climb to 50 ft, remaining runway';
    p.push(_hachures(uid, L.col));
    const paint = _piste(p, L.W, known ? L.rwyEndX : L.W, qfu, rh, known, r.surfaceCode, uid);
    // Roulement (couleur du verdict), montée jusqu'au 50 ft (bleu), piste restante hachurée
    p.push(`<rect x="1" y="${PRY + 4}" width="${Math.max(0, L.liftX - 1)}" height="${rh - 8}" fill="${L.col}" opacity="${_souple(paint) ? 0.8 : 0.55}"/>`);
    p.push(`<rect x="${L.liftX}" y="${PRY + rh / 2 - 3}" width="${Math.max(0, L.fiftyDrawX - L.liftX)}" height="6" rx="1.5" fill="${MONTEE}"/>`);
    const majoreFt = r.fiftyMargined ?? r.fiftyFt * (1 + (r.marginPct ?? 20) / 100);
    if (L.fiftyX < L.xR) _margeSecurite(p, L.fiftyX, majoreFt * L.pxPerFt, L.xR - 1, rh, r.marginPct ?? 20);
    if (known && r.margin != null && r.margin >= 0) _marge(p, uid, L.fiftyEffX, L.rwyEndX - 1, rh, L.col, `+${ftToM(r.margin)} m`);
    _seuils(p, known ? L.rwyEndX : null, qfu, rh, paint);
    const rotTxt = `${isFr ? 'VR' : 'VR'} · ${ftToM(Math.min(r.groundRoll, r.fiftyFt))} m`;
    const inFrame = L.fiftyX <= L.xR - 1;
    const fiftyTxt = `50 ft · ${ftToM(r.fiftyFt)} m`;
    const serre = inFrame && (L.fiftyX - L.liftX) < (rotTxt.length + fiftyTxt.length) * 3.2 + 10;
    const manque = known && r.margin != null && r.margin < 0;
    // Le « manque » occupe la ligne du haut, au bout de piste : le repère 50 ft descend d'une ligne pour ne pas le chevaucher.
    const fiftyRow = manque ? 1 : 0;
    _repere(p, L.liftX, L.W, rotTxt, L.col, serre ? 1 - fiftyRow : 0);
    if (inFrame) _repere(p, L.fiftyX, L.W, fiftyTxt, MONTEE, fiftyRow);
    if (manque) {
        p.push(`<text x="${L.W - 2}" y="15" text-anchor="end" font-family="${MONO}" font-size="12" font-weight="700" fill="var(--c-bad)">${isFr ? 'manque' : 'short'} ${ftToM(Math.abs(r.margin))} m</text>`);
    }
    _regle(p, L.W, L.pxPerFt, known ? r.runwayLength : r.fiftyFt * 1.15, known ? `${r.runwayLengthM ?? ftToM(r.runwayLength)} m` : '', !known, isFr, muted);
    return `<svg viewBox="0 0 ${L.W} ${PH}" role="img" aria-label="${aria}" style="width:100%; height:auto; display:block;">${p.join('')}</svg>`;
}

export function landingProfileSvg(r, isFr = true, width = 340) {
    const L = landingProfileLayout(r, width);
    const uid = 'lp' + (++_uidSeq);
    const muted = 'var(--text-muted)';
    const rh = L.W < 420 ? 30 : 34;
    const qfu = _qfu(r.runwayName);
    const endX = L.rwyEndInFrame ? L.rwyEndX : null;
    const p = [];
    const aria = isFr
        ? 'Plan de piste à l’atterrissage : passage des 50 ft au seuil, toucher, roulement jusqu’à l’arrêt complet, piste restante'
        : 'Landing runway plan: 50 ft at the threshold, touchdown, roll to a full stop, remaining runway';
    p.push(_hachures(uid, L.col));
    const paint = _piste(p, L.XR, endX, qfu, rh, L.known, r.surfaceCode, uid);
    // Le seuil est au bord gauche (passage des 50 ft) : approche en bleu jusqu'au toucher, puis roulement
    const touchX = Math.max(30, Math.min((r.fiftyFt - Math.min(r.rollFt, r.fiftyFt)) * L.pxPerFt, L.stopX - 8));
    p.push(`<rect x="1" y="${PRY + rh / 2 - 3}" width="${touchX - 1}" height="6" rx="1.5" fill="${MONTEE}"/>`);
    p.push(`<rect x="${touchX}" y="${PRY + 4}" width="${Math.max(0, L.stopX - touchX)}" height="${rh - 8}" fill="${L.col}" opacity="${_souple(paint) ? 0.8 : 0.55}"/>`);
    const majoreX = (r.fiftyMargined ?? r.fiftyFt * (1 + (r.marginPct ?? 20) / 100)) * L.pxPerFt;
    if (L.stopInFrame) _margeSecurite(p, L.stopX, majoreX, (endX ?? L.XR) - 1, rh, r.marginPct ?? 20);
    if (L.known && r.margin != null && r.margin >= 0) _marge(p, uid, Math.min(majoreX, (endX ?? L.XR) - 1), (endX ?? L.XR) - 1, rh, L.col, `+${ftToM(r.margin)} m`);
    _seuils(p, endX, qfu, rh, paint);
    p.push(`<text x="2" y="15" font-family="${MONO}" font-size="11" font-weight="700" fill="${MONTEE}">50 ft</text>`);
    p.push(`<path d="M3 ${PRY - 9} h10 l-5 7z" fill="${MONTEE}"/>`);
    if (L.stopInFrame) _repere(p, L.stopX, L.XR, `${isFr ? 'arrêt' : 'stop'} · ${ftToM(r.fiftyFt)} m`, L.col, 0);
    if (L.stopX - touchX > 44) {
        const cx = (touchX + L.stopX) / 2;
        p.push(`<rect x="${cx - 23}" y="${PRY + rh / 2 - 8}" width="46" height="16" rx="8" fill="${ASPHALTE}"/>`);
        p.push(`<text x="${cx}" y="${PRY + rh / 2 + 3.5}" text-anchor="middle" font-family="${MONO}" font-size="11" font-weight="700" fill="#F8FAFC">${ftToM(Math.min(r.rollFt, r.fiftyFt))} m</text>`);
    }
    if (L.known && r.margin != null && r.margin < 0) {
        p.push(`<text x="${L.XR - 2}" y="30" text-anchor="end" font-family="${MONO}" font-size="12" font-weight="700" fill="var(--c-bad)">${isFr ? 'manque' : 'short'} ${ftToM(Math.abs(r.margin))} m</text>`);
    }
    _regle(p, L.XR, L.pxPerFt, L.XR / L.pxPerFt, L.rwyEndInFrame ? `${r.runwayLengthM ?? ftToM(r.runwayLength)} m` : '', !L.known, isFr, muted);
    return `<svg viewBox="0 0 ${L.XR} ${PH}" role="img" aria-label="${aria}" style="width:100%; height:auto; display:block;">${p.join('')}</svg>`;
}

export function mountLandingProfile(host, r, isFr = true) {
    if (host._tpRo) host._tpRo.disconnect();

    const render = (width) => { host.innerHTML = landingProfileSvg(r, isFr, width); };
    render(340);

    const fit = () => {
        const w = host.clientWidth;
        if (!w || Math.abs(w - host.querySelector('svg')?.viewBox.baseVal.width) <= 8) return;
        render(w);
    };
    fit();

    if (typeof ResizeObserver !== 'undefined') {
        // Redessin à l'image suivante : redessiner dans le rappel change la taille du bloc observé
        // (« ResizeObserver loop completed with undelivered notifications »).
        let raf = 0;
        host._tpRo = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); });
        host._tpRo.observe(host);
    }
}
