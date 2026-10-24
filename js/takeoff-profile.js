let _uidSeq = 0;

const FT_TO_M = 0.3048;
function ftToM(ft) { return Math.round(ft * FT_TO_M); }
const H = 108;
const RWY_Y = 76;
const FT50_Y = 26;
const CLIMB_RISE = (RWY_Y - 3) - (FT50_Y + 7);

const LEVEL_COLORS = { ok: '#10B981', caution: '#F59E0B', danger: '#EF4444', unknown: '#38BDF8' };
const MONO = "'DM Mono',monospace";
const PLANE_ICON_D = 'M6.36 17.4 4 17l-2-4 1.1-.55a2 2 0 0 1 1.8 0l.17.1a2 2 0 0 0 1.8 0L8 12 5 6l.9-.45a2 2 0 0 1 2.09.2l4.02 3a2 2 0 0 0 2.1.2l4.19-2.06a2.41 2.41 0 0 1 1.73-.17L21 7a1.4 1.4 0 0 1 .87 1.99l-.38.76c-.23.46-.6.84-1.07 1.08L7.58 17.2a2 2 0 0 1-1.22.18Z';
const PLANE_TILT = 26.4;
const PLANE_DROP = 2.7;
const PLANE_TAIL = 3.55;
const PLANE_LIFT = 4;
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
export function takeoffProfileSvg(r, isFr = true, width = 340) {
    const L = takeoffProfileLayout(r, width);
    const uid = 'tp' + (++_uidSeq);
    const muted = 'var(--text-muted)';
    const known = L.rwyEndX != null;
    const p = [];

    const aria = isFr
        ? 'Profil de décollage : roulement, rotation puis montée au franchissement des 50 ft'
        : 'Takeoff profile: ground roll, rotation then climb to 50 ft';
    p.push(`<defs><pattern id="${uid}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">`
        + `<line x1="0" y1="0" x2="0" y2="6" stroke="#64748B" stroke-width="1.3" opacity="0.35"/></pattern></defs>`);
    p.push(`<line data-rwy="1" x1="0" y1="${RWY_Y}" x2="${L.xR}" y2="${RWY_Y}" stroke="#64748B" stroke-width="2"${known ? '' : ' stroke-dasharray="5 4"'}/>`);
    p.push(`<rect x="0" y="${RWY_Y + 3}" width="${L.xR}" height="7" fill="url(#${uid})"/>`);
    p.push(`<line x1="1" y1="${RWY_Y - 5}" x2="1" y2="${RWY_Y + 2}" stroke="#64748B" stroke-width="1.5"/>`);
    if (known) p.push(`<line x1="${L.xR - 1}" y1="${RWY_Y - 5}" x2="${L.xR - 1}" y2="${RWY_Y + 2}" stroke="#64748B" stroke-width="1.5"/>`);
    p.push(`<line x1="2" y1="${RWY_Y - 2.5}" x2="${L.liftX}" y2="${RWY_Y - 2.5}" stroke="${L.col}" stroke-width="3" stroke-linecap="round"/>`);
    const climbEndY = L.fiftyDrawX >= L.fiftyX - 0.5
        ? FT50_Y + 7
        : (RWY_Y - 3) - ((L.fiftyDrawX - L.liftX) / Math.max(1, L.fiftyX - L.liftX)) * CLIMB_RISE;
    p.push(`<line x1="${L.liftX}" y1="${RWY_Y - 3}" x2="${L.fiftyDrawX}" y2="${climbEndY}" stroke="${L.col}" stroke-width="2.5" stroke-linecap="round"/>`);

    const inFrame = L.fiftyX <= L.xR - 1;
    if (inFrame) {
        p.push(`<line x1="${L.fiftyX}" y1="${FT50_Y + 8}" x2="${L.fiftyX}" y2="${RWY_Y}" stroke="${muted}" stroke-width="1" stroke-dasharray="2 3" opacity="0.6"/>`);
    }
    const s = L.planeScale;
    const groundedY = RWY_Y - 1 - (PLANE_DROP + PLANE_LIFT) * s;
    let airX, airY;
    if (inFrame) {
        airX = L.fiftyX - 10.5 * s; airY = FT50_Y - 2.1 * s;
    } else {
        const th = L.climbAngle * Math.PI / 180;
        airX = L.fiftyDrawX - 12 * s;
        airY = climbEndY - ((PLANE_DROP + PLANE_TAIL + PLANE_LIFT) * s
            + (airX - L.fiftyDrawX) * Math.sin(th)) / Math.cos(th);
    }
    if (known && r.margin != null) {
        if (r.margin >= 0) {
            const mw = L.rwyEndX - L.fiftyEffX - 6;
            if (mw > 4) {
                p.push(`<rect x="${L.fiftyEffX + 3}" y="${RWY_Y - 8}" width="${mw}" height="3.5" rx="1.5" fill="${L.col}" opacity="0.5"/>`);
                if (mw >= 46) {
                    p.push(`<text x="${(L.fiftyX + L.rwyEndX) / 2}" y="${RWY_Y - 12}" text-anchor="middle" font-family="${MONO}" font-size="10" fill="${L.col}">+${ftToM(r.margin)} m</text>`);
                }
            }
        } else {
            const manqueY = Math.max(11, airY - 12 * s);
            p.push(`<text x="${L.fiftyDrawX + 2}" y="${manqueY}" text-anchor="end" font-family="${MONO}" font-size="10" fill="#EF4444">${isFr ? 'manque' : 'short'} ${ftToM(Math.abs(r.margin))} m</text>`);
        }
    }
    p.push(planeGrounded(15 * s, groundedY, s));
    p.push(planeAirborne(airX, airY, s, L.col, L.climbAngle));
    p.push(`<text x="${L.labelLiftX}" y="${RWY_Y + 20}" text-anchor="middle" font-family="${MONO}" font-size="10" fill="${muted}">${ftToM(Math.min(r.groundRoll, r.fiftyFt))} m</text>`);
    if (inFrame) {
        p.push(`<text x="${L.fiftyLblX}" y="${L.fiftyLblY}" text-anchor="${L.fiftyLblAnchor}" font-family="${MONO}" font-size="10" fill="${L.col}">50 ft · ${ftToM(r.fiftyFt)} m</text>`);
    }
    if (!known) {
        p.push(`<text x="${L.xR - 1}" y="${RWY_Y + 20}" text-anchor="end" font-family="'DM Sans',sans-serif" font-size="10" font-style="italic" fill="${muted}">${isFr ? 'longueur piste ?' : 'runway length ?'}</text>`);
    }

    return `<svg viewBox="0 0 ${L.W} ${H}" role="img" aria-label="${aria}" style="width:100%; height:auto; display:block;">${p.join('')}</svg>`;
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
        host._tpRo = new ResizeObserver(fit);
        host._tpRo.observe(host);
    }
}
function planeGrounded(x, y, scale) {
    return `<g transform="translate(${x} ${y}) rotate(${PLANE_TILT}) scale(${scale}) translate(-12 -12)"`
        + ` fill="none" stroke="var(--text-color)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.9">`
        + `<path d="${PLANE_ICON_D}"/></g>`;
}
function planeAirborne(x, y, scale, col, angle) {
    const r = (PLANE_TILT - angle).toFixed(1);
    return `<g transform="translate(${x} ${y}) rotate(${r}) scale(${scale}) translate(-12 -12)"`
        + ` fill="none" stroke="${col}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">`
        + `<path d="${PLANE_ICON_D}"/></g>`;
}
export function landingProfileLayout(r, width = 340) {
    const W = Math.max(280, Math.round(width));
    const XR = W;

    const known = r.runwayLength != null && r.runwayLength > 0;
    const spanFt = known ? Math.min(r.runwayLength, r.fiftyFt * 1.6) : r.fiftyFt * 1.15;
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
export function landingProfileSvg(r, isFr = true, width = 340) {
    const L = landingProfileLayout(r, width);
    const uid = 'lp' + (++_uidSeq);
    const muted = 'var(--text-muted)';
    const p = [];

    const aria = isFr
        ? 'Profil d\u2019atterrissage : franchissement des 50 ft au seuil, toucher, roulement jusqu\u2019à l\u2019arrêt complet'
        : 'Landing profile: 50 ft at the threshold, touchdown, roll to a full stop';
    p.push(`<defs><pattern id="${uid}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">`
        + `<line x1="0" y1="0" x2="0" y2="6" stroke="#64748B" stroke-width="1.3" opacity="0.35"/></pattern></defs>`);
    p.push(`<line data-rwy="1" x1="0" y1="${RWY_Y}" x2="${L.XR}" y2="${RWY_Y}" stroke="#64748B" stroke-width="2"${L.known ? '' : ' stroke-dasharray="5 4"'}/>`);
    p.push(`<rect x="0" y="${RWY_Y + 3}" width="${L.XR}" height="7" fill="url(#${uid})"/>`);
    p.push(`<line x1="1" y1="${RWY_Y - 5}" x2="1" y2="${RWY_Y + 2}" stroke="#64748B" stroke-width="1.5"/>`);
    if (L.rwyEndInFrame) p.push(`<line x1="${L.rwyEndX - 1}" y1="${RWY_Y - 5}" x2="${L.rwyEndX - 1}" y2="${RWY_Y + 2}" stroke="#64748B" stroke-width="1.5"/>`);
    p.push(`<line x1="${L.fiftyX}" y1="${FT50_Y + 8}" x2="${L.fiftyX}" y2="${RWY_Y}" stroke="${muted}" stroke-width="1" stroke-dasharray="2 3" opacity="0.6"/>`);
    p.push(`<line x1="${L.fiftyX}" y1="${FT50_Y + 7}" x2="${L.touchX}" y2="${RWY_Y - 3}" stroke="${L.col}" stroke-width="2.5" stroke-linecap="round"/>`);
    p.push(`<line x1="${L.touchX}" y1="${RWY_Y - 2.5}" x2="${L.stopX}" y2="${RWY_Y - 2.5}" stroke="${L.col}" stroke-width="3" stroke-linecap="round"/>`);
    if (L.known && r.margin != null) {
        if (r.margin >= 0) {
            const endX = L.rwyEndInFrame ? L.rwyEndX : L.XR;
            const mw = endX - L.stopX - 6;
            if (mw > 4) {
                p.push(`<rect x="${L.stopX + 3}" y="${RWY_Y - 8}" width="${mw}" height="3.5" rx="1.5" fill="${L.col}" opacity="0.5"/>`);
                if (mw >= 46) {
                    p.push(`<text x="${(L.stopX + endX) / 2}" y="${RWY_Y - 12}" text-anchor="middle" font-family="${MONO}" font-size="10" fill="${L.col}">+${ftToM(r.margin)} m</text>`);
                }
            }
        } else {
            p.push(`<text x="${L.stopX + 2}" y="${FT50_Y + 4}" text-anchor="end" font-family="${MONO}" font-size="10" fill="#EF4444">${isFr ? 'manque' : 'short'} ${ftToM(Math.abs(r.margin))} m</text>`);
        }
    }
    const s = L.planeScale;
    const groundedY = RWY_Y - 1 - (PLANE_DROP + PLANE_LIFT) * s;
    p.push(planeGrounded(Math.max(L.stopX - 15 * s, L.touchX + 2), groundedY, s));
    p.push(planeAirborne(L.fiftyX + 10.5 * s, FT50_Y - 2.1 * s, s, L.col, -L.descentAngle));
    p.push(`<text x="${L.fiftyLblX}" y="${L.fiftyLblY}" text-anchor="${L.fiftyLblAnchor}" font-family="${MONO}" font-size="10" fill="${muted}">50 ft</text>`);
    const rollMid = (L.touchX + L.stopX) / 2;
    if (L.stopX - L.touchX > 44) {
        p.push(`<text x="${rollMid}" y="${RWY_Y + 20}" text-anchor="middle" font-family="${MONO}" font-size="10" fill="${muted}">${ftToM(Math.min(r.rollFt, r.fiftyFt))} m</text>`);
    }
    if (L.stopInFrame) {
        p.push(`<text x="${Math.min(L.stopX, L.XR - 4)}" y="${L.stopLblY}" text-anchor="end" font-family="${MONO}" font-size="10" fill="${L.col}">${isFr ? 'arrêt' : 'stop'} · ${ftToM(r.fiftyFt)} m</text>`);
    }
    if (!L.known) {
        p.push(`<text x="${L.XR - 1}" y="${RWY_Y + 20}" text-anchor="end" font-family="'DM Sans',sans-serif" font-size="10" font-style="italic" fill="${muted}">${isFr ? 'longueur piste ?' : 'runway length ?'}</text>`);
    }

    return `<svg viewBox="0 0 ${L.W} ${H}" role="img" aria-label="${aria}" style="width:100%; height:auto; display:block;">${p.join('')}</svg>`;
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
        host._tpRo = new ResizeObserver(fit);
        host._tpRo.observe(host);
    }
}
