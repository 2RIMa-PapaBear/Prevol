const MM_PER_ARM = { mm: 1, m: 1000, ft: 304.8, in: 25.4 };
const LB_PER_KG = 2.2046226218;
export function armToMm(v, unit) { return Math.round(v * (MM_PER_ARM[unit] || 1) * 1e6) / 1e6; }
export function armFromMm(v, unit) { return v / (MM_PER_ARM[unit] || 1); }
export function massToKg(v, unit) { return unit === 'lbs' ? v / LB_PER_KG : v; }
export function massFromKg(v, unit) { return unit === 'lbs' ? v * LB_PER_KG : v; }
// Valeur d'un champ de masse : enregistrée en kg, affichée dans l'unité de l'avion, au dixième.
export function saisieMasse(kg, unit) { return Number.isFinite(kg) ? Math.round(massFromKg(kg, unit) * 10) / 10 : ''; }
export function armDecimals(unit) { return { m: 3, in: 2, ft: 1 }[unit] || 0; }
export const DEFAULT_STATION_MAX_KG = {
    'pilote': 130, 'passager 1': 130, 'passager 2': 130, 'passager 3': 130, 'bagages': 40,
};
export function defaultStations() {
    return [
        { name: 'Pilote', armMm: null, maxKg: 130, fuel: false },
        { name: 'Passager 1', armMm: null, maxKg: 130, fuel: false },
        { name: 'Passager 2', armMm: null, maxKg: 130, fuel: false },
        { name: 'Passager 3', armMm: null, maxKg: 130, fuel: false },
        { name: 'Bagages', armMm: null, maxKg: 40, fuel: false },
        { name: 'Carburant', armMm: null, capacityL: null, fuel: true },
    ];
}
export function pointInEnvelope(envelope, mass, arm) {
    let inside = false;
    for (let i = 0, j = envelope.length - 1; i < envelope.length; j = i++) {
        const [yi, xi] = envelope[i], [yj, xj] = envelope[j];
        if ((yi > mass) !== (yj > mass) &&
            arm < ((xj - xi) * (mass - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}
// Un CG posé exactement sur la limite certifiée est légal (limites incluses, convention des manuels) :
// tolérance de 0,5 kg et 1 mm (A6, audit 27/09).
export function pointInEnvelopeTolerant(envelope, mass, arm) {
    if (pointInEnvelope(envelope, mass, arm)) return true;
    const DM = 0.5, DA = 1;
    for (const dm of [-DM, DM]) for (const da of [-DA, DA]) {
        if (pointInEnvelope(envelope, mass + dm, arm + da)) return true;
    }
    return false;
}
export function armLimitsAt(envelope, mass) {
    let fwd = null, aft = null;
    for (let i = 0; i < envelope.length; i++) {
        const [am, aa] = envelope[i], [bm, ba] = envelope[(i + 1) % envelope.length];
        if (am === bm) continue;
        if ((am - mass) * (bm - mass) <= 0) {
            const arm = aa + ((ba - aa) * (mass - am)) / (bm - am);
            if (fwd === null || arm < fwd) fwd = arm;
            if (aft === null || arm > aft) aft = arm;
        }
    }
    return { fwdMm: fwd, aftMm: aft };
}
// Diagnostic de saisie : une enveloppe entrée masse par masse trace un zigzag qui se croise. Le système
// ne réordonne jamais les sommets, un tri élargirait une enveloppe concave (fausses marges).
export function envelopeSelfCrossings(points) {
    if (!Array.isArray(points) || points.length < 4) return 0;
    const orient = (a, b, c) =>
        Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    const segCross = (p1, p2, p3, p4) =>
        orient(p1, p2, p3) !== orient(p1, p2, p4) && orient(p3, p4, p1) !== orient(p3, p4, p2);
    const n = points.length;
    let crossings = 0;
    for (let i = 0; i < n; i++)
        for (let j = i + 2; j < n; j++) {
            if (i === 0 && j === n - 1) continue;
            if (segCross(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) crossings++;
        }
    return crossings;
}
// Masse maxi au décollage : MTOW de la fiche, ou haut de l'enveloppe de centrage si la MTOW n'est pas renseignée.
export function maxTakeoffMassKg(wb) {
    if (wb?.mtowKg > 0) return wb.mtowKg;
    const top = Math.max(...(wb?.envelope || []).map(p => Number(p[0])).filter(Number.isFinite));
    return top > 0 ? top : null;
}
export function computeWb(wb, loads = {}) {
    const density = (wb.fuelDensity > 0.5 && wb.fuelDensity < 1.2) ? wb.fuelDensity : 0.72;
    const fuelL = Math.max(0, Number(loads.fuelL) || 0);
    const burnL = Math.max(0, Number(loads.burnL) || 0);

    const rows = [{ name: 'empty', armMm: wb.emptyArmMm, massKg: wb.emptyMassKg, empty: true, fuel: false }];
    let zfM = wb.emptyMassKg, zfMom = wb.emptyMassKg * wb.emptyArmMm;
    let fuelKg = 0, fuelMom = 0;
    let auxKg = 0, auxMom = 0;
    for (const st of wb.stations) {
        if (st.armMm == null || !isFinite(st.armMm)) continue;
        let massKg;
        if (st.fuel) {
            massKg = fuelL * density;
            fuelKg = massKg;
            fuelMom = massKg * st.armMm;
        } else {
            massKg = Math.max(0, Number(loads.masses?.[st.name]) || 0);
            if (st.reservoir) {
                auxKg += massKg;
                auxMom += massKg * st.armMm;
            } else {
                zfM += massKg;
                zfMom += massKg * st.armMm;
            }
        }
        rows.push({ ...st, massKg, fuel: !!st.fuel });
    }
    const embarqueKg = fuelKg + auxKg;
    const burnKg = Math.min(embarqueKg, burnL * density);
    const cg = (m, mom) => (m > 0 ? mom / m : null);

    const zfw = { massKg: zfM, cgMm: cg(zfM, zfMom) };
    const toM = zfM + embarqueKg, toMom = zfMom + fuelMom + auxMom;
    const takeoff = { massKg: toM, cgMm: cg(toM, toMom) };
    const reste = (mom, kg, pris) => (kg > 0 ? mom * (kg - pris) / kg : 0);
    const apresConso = (bKg, auxDabord = false) => {
        const prisAux = auxDabord ? Math.min(auxKg, bKg) : Math.max(0, bKg - fuelKg);
        const m = zfM + embarqueKg - bKg;
        return { massKg: m, cgMm: cg(m, zfMom + reste(fuelMom, fuelKg, bKg - prisAux) + reste(auxMom, auxKg, prisAux)) };
    };
    const arrival = apresConso(burnKg);
    const stops = (Array.isArray(loads.stops) ? loads.stops : [])
        .filter(st => st && Number(st.burnL) >= 0)
        .map(st => ({ icao: String(st.icao || ''), ...apresConso(Math.min(embarqueKg, Number(st.burnL) * density)) }));

    const judge = (p) => {
        const { fwdMm, aftMm } = armLimitsAt(wb.envelope, p.massKg);
        const inside = fwdMm != null && aftMm != null &&
            p.cgMm != null && p.cgMm >= fwdMm && p.cgMm <= aftMm &&
            pointInEnvelopeTolerant(wb.envelope, p.massKg, p.cgMm);
        return { inside, fwdMm: p.cgMm != null && fwdMm != null ? p.cgMm - fwdMm : null,
                 aftMm: p.cgMm != null && aftMm != null ? aftMm - p.cgMm : null };
    };
    const points = { takeoff: judge(takeoff), arrival: judge(arrival), zfw: judge(zfw) };
    for (const st of stops) st.point = judge(st);
    const ordres = auxKg > 0
        ? [apresConso(Math.min(auxKg, burnKg), true), apresConso(burnKg, true), apresConso(Math.min(fuelKg, burnKg)),
            ...stops.map(st => apresConso(toM - st.massKg, true))].map(judge)
        : [];
    const ordreConsoOk = ordres.every(p => p.inside);
    const mtowOk = !(wb.mtowKg > 0) || toM <= wb.mtowKg + 1e-9;
    const overStations = rows
        .filter(r => !r.empty && !r.fuel && r.maxKg > 0 && r.massKg > r.maxKg + 1e-9)
        .map(r => ({ name: r.name, massKg: r.massKg, maxKg: r.maxKg }));
    // Maximum commun à plusieurs postes (ex. DA20-C1 : soute + extension, 20 kg au total, AFM fig. 6.7).
    for (const gr of (Array.isArray(wb.groupMax) ? wb.groupMax : [])) {
        const kg = rows.filter(r => !r.empty && !r.fuel && gr.names.includes(r.name)).reduce((s, r) => s + r.massKg, 0);
        if (gr.maxKg > 0 && kg > gr.maxKg + 1e-9) overStations.push({ name: gr.names.join(' + '), massKg: kg, maxKg: gr.maxKg });
    }
    // Masse minimale du pilote (manuel de vol, facultative) : contrôlée sur le premier poste, dès qu'il est saisi.
    const pilotRow = rows.find(r => !r.empty && !r.fuel);
    const pilotUnder = (wb.minPilotKg > 0 && pilotRow && pilotRow.massKg > 0 && pilotRow.massKg < wb.minPilotKg - 1e-9)
        ? { name: pilotRow.name, massKg: pilotRow.massKg, minKg: wb.minPilotKg } : null;
    const level = (mtowOk && !overStations.length && !pilotUnder && points.takeoff.inside && points.arrival.inside && points.zfw.inside
        && ordreConsoOk && stops.every(st => st.point.inside)) ? 'ok' : 'danger';

    return { rows, empty: { massKg: wb.emptyMassKg, cgMm: wb.emptyArmMm }, zfw, takeoff, arrival, stops,
             fuelKg: embarqueKg, burnKg, arrivalFuelKg: embarqueKg - burnKg, points, ordreConsoOk, mtowOk, overStations, pilotUnder, level };
}
const _densite = (wb) => ((wb?.fuelDensity > 0.5 && wb.fuelDensity < 1.2) ? wb.fuelDensity : 0.72);
export function litresDepuisKg(kg, wb) { return Number.isFinite(kg) ? Math.round(kg / _densite(wb) * 10) / 10 : ''; }
export function kgDepuisLitres(l, wb) { return Math.round(l * _densite(wb) * 1000) / 1000; }
export function capaciteAuxiliaireL(wb) {
    return Math.round((wb?.stations || []).filter(s => s?.reservoir && s.maxKg > 0)
        .reduce((s, st) => s + st.maxKg, 0) / _densite(wb) * 10) / 10;
}
export function carburantAuxiliaireL(wb, masses) {
    const kg = (wb?.stations || []).filter(s => s?.reservoir)
        .reduce((s, st) => s + Math.max(0, Number(masses?.[st.name]) || 0), 0);
    return Math.round(kg / _densite(wb) * 10) / 10;
}
export function stopBurnsL(plan) {
    const legs = Array.isArray(plan?.legs) ? plan.legs : [];
    const poses = Array.isArray(plan?.legPoses) ? plan.legPoses : [];
    const out = [];
    let cumul = 0;
    for (let i = 0; i < legs.length - 1; i++) {
        cumul += Number(legs[i]?.fuel?.tripFuelL) || 0;
        if (poses[i]) out.push({ icao: legs[i]?.to?.icao || '', burnL: Math.round(cumul * 10) / 10 });
        cumul += Number(legs[i]?.escale?.L) || 0;
    }
    return out;
}
// Chargements que le stockage a refusés (plein, navigation privée) : relus à leur place pendant la séance,
// pour que la perf décollage, le log de nav et le dossier de vol ne repartent pas sur l'ancien chargement.
const _chargementsNonEnregistres = new Map();
export function readWbLoads(acId) {
    if (_chargementsNonEnregistres.has(acId)) return _chargementsNonEnregistres.get(acId);
    try {
        const raw = localStorage.getItem('ac-wb-loads-' + acId);
        if (!raw) return null;
        const v = JSON.parse(raw);
        if (!v || typeof v !== 'object') return null;
        return { masses: (v.masses && typeof v.masses === 'object') ? v.masses : {},
                 fuelL: Number(v.fuelL) || 0, burnL: Number(v.burnL) || 0,
                 ...(v.tanksL && typeof v.tanksL === 'object' ? { tanksL: v.tanksL } : {}) };
    } catch { return null; }
}
// Renvoie false si le stockage refuse l'écriture : l'appelant prévient le pilote.
export function writeWbLoads(acId, loads) {
    const v = { masses: loads?.masses || {}, fuelL: Number(loads?.fuelL) || 0, burnL: Number(loads?.burnL) || 0,
                ...(loads?.tanksL && typeof loads.tanksL === 'object' ? { tanksL: loads.tanksL } : {}) };
    try {
        localStorage.setItem('ac-wb-loads-' + acId, JSON.stringify(v));
        _chargementsNonEnregistres.delete(acId);
        return true;
    } catch {
        _chargementsNonEnregistres.set(acId, v);
        return false;
    }
}
export function resolveLoads(acId, plan) {
    const saved = readWbLoads(acId);
    const burnL = (plan?.fuel?.tripFuelL > 0)
        ? Math.round((plan.fuel.tripFuelL + (Number(plan.fuel.groundL) || 0)) * 10) / 10
        : (saved ? saved.burnL : 0);
    if (saved) return { masses: saved.masses, fuelL: saved.fuelL, burnL, ...(saved.tanksL ? { tanksL: saved.tanksL } : {}) };
    return {
        masses: {},
        // Litre supérieur : 45,4 L requis donnaient 45 L et « Manque 0,4 L » aussitôt (audit du 06/12/2026).
        fuelL: (plan?.fuel?.totalL > 0) ? Math.ceil(plan.fuel.totalL - 1e-9) : 0,
        burnL,
    };
}
const PAD_T = 10, PAD_B = 30;
let _uidSeq = 0;

// Couleurs pilotées par variables CSS (.wb-chart-host) : palette sombre par défaut, contrastée en mode clair
const CHART_COLORS = {
    grid: 'var(--wb-grid, rgba(255,255,255,0.08))',
    tick: 'var(--wb-tick, var(--text-muted, #94A3B8))',
    axis: 'var(--wb-axis, rgba(255,255,255,0.25))',
    envFill: 'var(--wb-env-fill, rgba(56,189,248,0.12))',
    envStroke: 'var(--wb-env, #38BDF8)',
    mtow: 'var(--wb-mtow, #EF4444)',
    ptTakeoff: 'var(--wb-takeoff, #34D399)',
    ptArrival: 'var(--wb-arrival, #FBBF24)',
    ptStop: 'var(--wb-stop, #F472B6)',
    ptZfw: 'var(--wb-zfw, var(--wb-empty, #94A3B8))',
    ptEmpty: 'var(--wb-empty, #94A3B8)',
};
function _fmtTick(v, unit) {
    const dec = unit === 'm' ? 2 : (unit === 'in' ? 1 : 0);
    let s = v.toFixed(dec);
    if (s.endsWith('.0')) s = s.slice(0, -2);
    return s;
}
export function wbChartLayout(wb, calc, width = 340) {
    const unitArm = wb.units?.arm || 'mm';
    const unitMass = wb.units?.mass || 'kg';
    const arms = [...wb.envelope.map(p => p[1])];
    const masses = [...wb.envelope.map(p => p[0])];
    for (const p of [calc.takeoff, calc.arrival, calc.zfw, ...(calc.stops || [])]) {
        if (p.cgMm != null && isFinite(p.cgMm)) arms.push(p.cgMm);
        masses.push(p.massKg);
    }
    let aMin = Math.min(...arms), aMax = Math.max(...arms);
    let mMin = Math.min(...masses), mMax = Math.max(...masses);
    if (wb.mtowKg > 0) mMax = Math.max(mMax, wb.mtowKg);
    const padA = (aMax - aMin) * 0.05 || 20;
    const padM = (mMax - mMin) * 0.05 || 20;
    aMin -= padA; aMax += padA; mMin = Math.max(0, mMin - padM); mMax += padM;
    const W = width;
    const CH = Math.max(170, Math.min(260, Math.round(W * 0.33)));
    const yLabels = [];
    for (let i = 0; i <= 4; i++) {
        yLabels.push(_fmtTick(massFromKg(mMin + (mMax - mMin) * i / 4, unitMass), unitMass));
    }
    const labelW = Math.max(...yLabels.map(s => s.length)) * 5.4;
    const PAD = Math.max(42, Math.min(64, Math.round(labelW + 22)));
    const H = CH + PAD_T + PAD_B;
    const xL = PAD, xR = W - PAD, yT = PAD_T, yB = PAD_T + CH;
    const xOf = a => xL + ((a - aMin) / (aMax - aMin)) * (xR - xL);
    const yOf = m => yT + (1 - (m - mMin) / (mMax - mMin)) * CH;

    const ticksX = [], ticksY = [];
    for (let i = 0; i <= 4; i++) {
        const f = i / 4;
        ticksX.push({ px: xL + f * (xR - xL),
                      label: _fmtTick(armFromMm(aMin + f * (aMax - aMin), unitArm), unitArm) });
        ticksY.push({ px: yT + (1 - f) * CH, label: yLabels[i] });
    }
    return { W, H, CH, xL, xR, yT, yB, xOf, yOf, ticksX, ticksY, unitArm, unitMass, labelW,
             armRange: [aMin, aMax], massRange: [mMin, mMax] };
}
export function wbChartSvg(wb, calc, isFr = true, width = 340, opts = {}) {
    const L = wbChartLayout(wb, calc, width);
    const uid = 'wb' + (++_uidSeq);
    const C = CHART_COLORS;
    const fmt = (v, dec = 0) => {
        const s = v.toFixed(dec);
        return isFr ? s.replace('.', ',') : s;
    };
    const val = (kg) => fmt(massFromKg(kg, L.unitMass));
    const defs = [
        { p: calc.takeoff, col: C.ptTakeoff, r: 3.2, text: `${isFr ? 'Décollage' : 'Takeoff'} ${val(calc.takeoff.massKg)} ${L.unitMass}`, side: 'right' },
        ...(opts.hideArrival ? [] : [{ p: calc.arrival, col: C.ptArrival, r: 2.8, text: `${isFr ? 'Arrivée' : 'Landing'} ${val(calc.arrival.massKg)} ${L.unitMass}`, side: 'left' }]),
        ...(opts.hideArrival ? [] : (calc.stops || []).map(st => ({ p: st, col: C.ptStop, r: 2.6, text: `${isFr ? 'Étape' : 'Stop'} ${st.icao} ${val(st.massKg)} ${L.unitMass}`, side: 'left' }))),
        { p: calc.zfw, col: C.ptZfw, r: 2.8, text: `ZFW ${val(calc.zfw.massKg)} ${L.unitMass}`, side: 'right' },
    ].filter(d => d.p.cgMm != null && isFinite(d.p.cgMm));

    let ptsSvg = defs.map(d =>
        `<circle cx="${L.xOf(d.p.cgMm).toFixed(1)}" cy="${L.yOf(d.p.massKg).toFixed(1)}" r="${d.r}" fill="${d.col}"/>`).join('');
    if (!opts.hidePointLabels) {
        const labs = defs.map(d => {
            const x = L.xOf(d.p.cgMm), y = L.yOf(d.p.massKg);
            const w = d.text.length * 5.9 + 2;
            let side = d.side;
            if (side === 'right' && x + 8 + w > L.xR - 2) side = 'left';
            else if (side === 'left' && x - 8 - w < L.xL + 2) side = 'right';
            return { x, y, w, side, text: d.text, col: d.col };
        });
        for (const side of ['right', 'left']) {
            const group = labs.filter(l => l.side === side).sort((a, b) => a.y - b.y);
            for (let i = 1; i < group.length; i++) {
                if (Math.abs(group[i].y - group[i - 1].y) < 11) group[i].y = group[i - 1].y + 11;
            }
        }
        ptsSvg += labs.map(l =>
            `<text x="${(l.x + (l.side === 'left' ? -8 : 8)).toFixed(1)}" y="${(l.y + 3).toFixed(1)}" text-anchor="${l.side === 'left' ? 'end' : 'start'}" fill="${l.col}" font-size="11">${l.text}</text>`).join('');
    }
    const envPts = wb.envelope
        .map(([m, a]) => `${L.xOf(a).toFixed(1)},${L.yOf(m).toFixed(1)}`).join(' ');
    const mtowY = (wb.mtowKg > 0 && wb.mtowKg >= L.massRange[0] && wb.mtowKg <= L.massRange[1])
        ? `<line x1="${L.xL}" y1="${L.yOf(wb.mtowKg).toFixed(1)}" x2="${L.xR}" y2="${L.yOf(wb.mtowKg).toFixed(1)}" stroke="${C.mtow}" stroke-width="1" stroke-dasharray="5 3" opacity="0.9"/>` +
          `<text x="${(L.xL + 2).toFixed(1)}" y="${(L.yOf(wb.mtowKg) - 4).toFixed(1)}" text-anchor="start" fill="${C.mtow}" font-size="11">MTOW ${val(wb.mtowKg)}</text>`
        : '';

    const grid = L.ticksX.map(t =>
        `<line x1="${t.px.toFixed(1)}" y1="${L.yT}" x2="${t.px.toFixed(1)}" y2="${L.yB}" stroke="${C.grid}" stroke-width="1"/>` +
        `<text x="${t.px.toFixed(1)}" y="${(L.yB + 13).toFixed(1)}" text-anchor="middle" fill="${C.tick}" font-size="11">${t.label}</text>`).join('') +
        L.ticksY.map(t =>
            `<line x1="${L.xL}" y1="${t.px.toFixed(1)}" x2="${L.xR}" y2="${t.px.toFixed(1)}" stroke="${C.grid}" stroke-width="1"/>` +
            `<text x="${(L.xL - 5).toFixed(1)}" y="${(t.px + 3).toFixed(1)}" text-anchor="end" fill="${C.tick}" font-size="11">${t.label}</text>`).join('');

    const axisTitle = isFr ? `Bras de levier (${L.unitArm})` : `Arm (${L.unitArm})`;
    const massTitle = isFr ? `Masse (${L.unitMass})` : `Weight (${L.unitMass})`;

    return `<svg viewBox="0 0 ${L.W} ${L.H}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;display:block;" role="img" aria-label="Centrogramme">
<g>${grid}</g>
<line x1="${L.xL}" y1="${L.yT}" x2="${L.xL}" y2="${L.yB}" stroke="${C.axis}" stroke-width="1"/>
<line x1="${L.xL}" y1="${L.yB}" x2="${L.xR}" y2="${L.yB}" stroke="${C.axis}" stroke-width="1"/>
<polygon points="${envPts}" fill="${C.envFill}" stroke="${C.envStroke}" stroke-width="1.5"/>
${mtowY}
<g>${ptsSvg}</g>
<text x="${((L.xL + L.xR) / 2).toFixed(1)}" y="${(L.H - 3).toFixed(1)}" text-anchor="middle" fill="${C.tick}" font-size="11" font-weight="600">${axisTitle}</text>
<text x="${Math.max(9, L.xL - 5 - Math.round(L.labelW) - 12).toFixed(1)}" y="${((L.yT + L.yB) / 2).toFixed(1)}" text-anchor="middle" fill="${C.tick}" font-size="11" font-weight="600" transform="rotate(-90 ${Math.max(9, L.xL - 5 - Math.round(L.labelW) - 12).toFixed(1)} ${(L.yT + L.yB) / 2})">${massTitle}</text>
</svg>`;
}
export function mountWbChart(host, wb, calc, isFr = true, opts = {}) {
    if (!host) return () => {};
    let ro = null;
    const render = (width) => { host.innerHTML = wbChartSvg(wb, calc, isFr, Math.max(240, Math.round(width)), opts); };
    render(340);
    const w = host.clientWidth;
    if (w > 0 && Math.abs(w - 340) > 8) render(w);
    if (typeof ResizeObserver !== 'undefined') {
        // Redessin à l'image suivante, et seulement si la largeur a vraiment changé : redessiner dans le
        // rappel change la hauteur du bloc observé et provoquait « ResizeObserver loop completed ».
        let largeur = host.clientWidth, raf = 0;
        ro = new ResizeObserver((entries) => {
            const cw = entries[0]?.contentRect?.width;
            if (!(cw > 0) || Math.abs(cw - largeur) < 1) return;
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(() => { largeur = cw; render(cw); });
        });
        ro.observe(host);
        return () => { ro.disconnect(); cancelAnimationFrame(raf); host.innerHTML = ''; };
    }
    return () => { host.innerHTML = ''; };
}

// Formulaire de centrage de la flotte : valeurs saisies (texte, unités du manuel) <-> données avion (kg, mm).
// Virgule décimale acceptée ; densité hors 0,5-1,2 ramenée à 0,72 ; enveloppe de moins de 3 points refusée.
export function saisieWbVide() {
    return {
        units: { mass: 'kg', arm: 'mm' },
        emptyMass: '', emptyArm: '', mtow: '', minPilot: '', density: '0.72',
        stations: defaultStations().map(s => ({ ...s, arm: '', max: '' })),
        envelope: [],
    };
}
export function saisieDepuisWb(wb) {
    const u = wb.units;
    const d = saisieWbVide();
    d.units = { mass: u.mass, arm: u.arm };
    d.emptyMass = wb.emptyMassKg > 0 ? String(+massFromKg(wb.emptyMassKg, u.mass).toFixed(1)) : '';
    d.emptyArm = Number.isFinite(wb.emptyArmMm) ? String(+armFromMm(wb.emptyArmMm, u.arm).toFixed(armDecimals(u.arm))) : '';
    d.mtow = wb.mtowKg ? String(Math.round(massFromKg(wb.mtowKg, u.mass))) : '';
    d.minPilot = wb.minPilotKg ? String(Math.round(massFromKg(wb.minPilotKg, u.mass))) : '';
    d.density = String(wb.fuelDensity);
    d.stations = wb.stations.map(s => ({
        name: s.name, fuel: !!s.fuel, ...(s.reservoir ? { reservoir: true } : {}),
        arm: (s.armMm != null && isFinite(s.armMm))
            ? String(+armFromMm(s.armMm, u.arm).toFixed(armDecimals(u.arm))) : '',
        max: s.fuel ? (s.capacityL ? String(s.capacityL) : '') : s.reservoir ? String(litresDepuisKg(s.maxKg || undefined, wb)) : (s.maxKg ? String(Math.round(massFromKg(s.maxKg, u.mass))) : ''),
    }));
    d.groupMax = Array.isArray(wb.groupMax) ? wb.groupMax : [];
    d.envelope = wb.envelope.map(([m, a]) => [
        +massFromKg(m, u.mass).toFixed(1),
        +armFromMm(a, u.arm).toFixed(armDecimals(u.arm)),
    ]);
    return d;
}
export function nombreSaisi(v) { return parseFloat(String(v ?? '').replace(',', '.')); }
export function wbDepuisSaisie(d) {
    if (!d) return null;
    const u = d.units;
    const em = nombreSaisi(d.emptyMass), ea = nombreSaisi(d.emptyArm);
    if (!isFinite(em) || em <= 0 || !isFinite(ea)) return null;
    const envelope = d.envelope
        .map(p => [nombreSaisi(p[0]), nombreSaisi(p[1])])
        .filter(p => isFinite(p[0]) && p[0] > 0 && isFinite(p[1]))
        .map(p => [massToKg(p[0], u.mass), armToMm(p[1], u.arm)]);
    if (envelope.length < 3) return null;
    const stations = d.stations
        .map(s => ({ name: String(s.name || '').trim() || 'Poste', fuel: !!s.fuel, reservoir: !s.fuel && !!s.reservoir,
                     arm: nombreSaisi(s.arm), max: nombreSaisi(s.max) }))
        .map(s => ({ name: s.name, fuel: s.fuel,
                     armMm: isFinite(s.arm) ? armToMm(s.arm, u.arm) : null,
                     maxKg: (!s.fuel && isFinite(s.max) && s.max > 0)
                         ? (s.reservoir ? kgDepuisLitres(s.max, { fuelDensity: nombreSaisi(d.density) }) : massToKg(s.max, u.mass)) : null,
                     ...(s.reservoir ? { reservoir: true } : {}),
                     ...(s.fuel ? { capacityL: (isFinite(s.max) && s.max > 0) ? s.max : null } : {}) }));
    const mt = nombreSaisi(d.mtow), de = nombreSaisi(d.density), mp = nombreSaisi(d.minPilot);
    const groupMax = (Array.isArray(d.groupMax) ? d.groupMax : [])
        .filter(g => g.names.every(n => stations.some(s => s.name === n)));
    return {
        units: { mass: u.mass, arm: u.arm },
        emptyMassKg: massToKg(em, u.mass), emptyArmMm: armToMm(ea, u.arm),
        mtowKg: (isFinite(mt) && mt > 0) ? massToKg(mt, u.mass) : null,
        minPilotKg: (isFinite(mp) && mp > 0) ? massToKg(mp, u.mass) : null,
        fuelDensity: (isFinite(de) && de > 0.5 && de < 1.2) ? de : 0.72,
        envelope, stations,
        // Maximum commun de la fiche, gardé tant que ses postes existent encore sous le même nom ;
        // absent quand il n'y en a pas, pour que les fiches sans maximum commun restent inchangées.
        ...(groupMax.length ? { groupMax } : {}),
    };
}
