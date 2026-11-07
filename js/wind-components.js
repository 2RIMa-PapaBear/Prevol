import { findActiveValueAtHour } from './core.js';
import { parseWindLoose } from './metar.js';

const _norm = d => ((d % 360) + 360) % 360;

function _inSector(dir, from, to) {
    return _norm(dir - from) <= _norm(to - from);
}

function _sectorDirs(from, to) {
    const span = _norm(to - from);
    const dirs = [];
    for (let s = 0; s < span; s += 10) dirs.push(_norm(from + s));
    dirs.push(_norm(to));
    return dirs;
}

// Composantes au pire cas sur un QFU magnétique. Vent VRB : direction inconnue, traversier et vent arrière
// pris à 100 % de max(vitesse, rafale). Secteur dddVddd : directions échantillonnées tous les 10° et bornes,
// traversier à 100 % si le secteur contient QFU ± 90°, vent arrière au cosinus le plus défavorable.
// Le vent de face crédité reste sur la vitesse moyenne, jamais sur la rafale (audit 07/11, R-02, R-03, C-01, C-02).
export function runwayWindComponents(wind, rwyHdgMag, declination = 0) {
    if (!wind || !Number.isFinite(rwyHdgMag)) return null;
    const speed = Number.isFinite(wind.speed) ? wind.speed : 0;
    const peak = Math.max(speed, Number.isFinite(wind.gust) ? wind.gust : 0);
    if (wind.dir == null) {
        return {
            variable: true, sector: null, speedKt: speed, peakKt: peak,
            crosswindKt: peak, headwindKt: peak > 0 ? -peak : 0, side: null,
        };
    }
    const dec = Number.isFinite(declination) ? declination : 0;
    const hasSector = Number.isFinite(wind.varFrom) && Number.isFinite(wind.varTo);
    const dirs = hasSector ? [..._sectorDirs(wind.varFrom, wind.varTo), wind.dir] : [wind.dir];
    let sinMax = 0, cosMin = Infinity;
    for (const d of dirs) {
        const a = (_norm(d - dec) - rwyHdgMag) * Math.PI / 180;
        sinMax = Math.max(sinMax, Math.abs(Math.sin(a)));
        cosMin = Math.min(cosMin, Math.cos(a));
    }
    if (hasSector) {
        for (const p of [rwyHdgMag + 90, rwyHdgMag - 90]) {
            if (_inSector(_norm(p + dec), wind.varFrom, wind.varTo)) sinMax = 1;
        }
        if (_inSector(_norm(rwyHdgMag + 180 + dec), wind.varFrom, wind.varTo)) cosMin = -1;
    }
    const meanAngle = (_norm(wind.dir - dec) - rwyHdgMag) * Math.PI / 180;
    const sideSin = Math.sin(meanAngle);
    return {
        variable: false,
        sector: hasSector ? { from: wind.varFrom, to: wind.varTo } : null,
        speedKt: speed,
        peakKt: peak,
        crosswindKt: peak * sinMax,
        headwindKt: cosMin < 0 ? peak * cosMin : speed * cosMin,
        side: Math.abs(sideSin) < 1e-9 ? null : (sideSin > 0 ? 'D' : 'G'),
    };
}

// Vent d'un TAF à l'heure h : bloc de base actif, blocs BECMG en transition et TEMPO/PROB actifs ;
// le pire cas des candidats est retenu par l'appelant, comme pour la visibilité et le plafond (M7, audit 27/09).
export function tafWindCandidatesAt(parsed, h) {
    if (!parsed?.base) return [];
    const out = [];
    const push = v => { if (v && !out.includes(v)) out.push(v); };
    if (parsed.isMetar || h == null || !Number.isFinite(h)) {
        push(parsed.base.vent?.[0]?.val);
        return out;
    }
    push(findActiveValueAtHour(parsed.base.vent, h));
    for (const b of (parsed.base.vent || [])) {
        if (b.val && h >= b.start && h < b.end) push(b.val);
    }
    for (const b of (parsed.tempo || [])) {
        if (b.vent && h >= b.start && h < b.end) push(b.vent);
    }
    return out;
}

export function worstRunwayWind(windStrs, rwyHdgMag, declination = 0) {
    let worst = null;
    for (const s of (Array.isArray(windStrs) ? windStrs : [windStrs])) {
        const w = typeof s === 'string' ? parseWindLoose(s) : s;
        const c = runwayWindComponents(w, rwyHdgMag, declination);
        if (!c) continue;
        if (!worst) { worst = { ...c, crossFrom: c, headFrom: c }; continue; }
        if (c.crosswindKt > worst.crosswindKt) { worst.crosswindKt = c.crosswindKt; worst.crossFrom = c; worst.side = c.side; }
        if (c.headwindKt < worst.headwindKt) { worst.headwindKt = c.headwindKt; worst.headFrom = c; }
    }
    return worst;
}
