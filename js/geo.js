const R_NM = 3440.065;

export function distanceNm(lat1, lon1, lat2, lon2) {
    const toRad = d => d * Math.PI / 180;
    const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return R_NM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Route vraie initiale (orthodromie) de 1 vers 2, en degrés dans [0, 360).
export function initialBearingDeg(lat1, lon1, lat2, lon2) {
    const rad = Math.PI / 180;
    const φ1 = lat1 * rad, φ2 = lat2 * rad, Δλ = (lon2 - lon1) * rad;
    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
    return (Math.atan2(y, x) / rad + 360) % 360;
}

// Point atteint en suivant la route vraie brgDeg sur distNm depuis (lat, lon).
export function destinationPoint(lat, lon, brgDeg, distNm) {
    const rad = Math.PI / 180;
    const φ1 = lat * rad, λ1 = lon * rad, θ = brgDeg * rad, δ = distNm / R_NM;
    const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
    const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
    return { lat: φ2 / rad, lon: λ2 / rad };
}

export const GRADUATION_ROUTE_MIN = 1;
export const GRAND_TRAIT_MIN = 2;
export function graduationsTemps(longueurNm, vitesseSolKt, pasMin = GRADUATION_ROUTE_MIN) {
    if (!(longueurNm > 0) || !(vitesseSolKt > 0) || !Number.isFinite(vitesseSolKt)) return [];
    const pasNm = vitesseSolKt * pasMin / 60;
    const n = Math.ceil(longueurNm / pasNm - 1e-9) - 1;
    return Array.from({ length: Math.max(0, n) }, (_, i) => (i + 1) * pasNm);
}
export function distanceSegment([x, y], [ax, ay], [bx, by]) {
    const dx = bx - ax, dy = by - ay;
    const long2 = dx * dx + dy * dy;
    const t = long2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long2)) : 0;
    return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}
export function branchesRepassees(points, rang) {
    const memes = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1;
    return points.slice(1).some((q, i) => i !== rang && memes(points[i], points[rang + 1]) && memes(q, points[rang]));
}
export function placesChevron(points, rang, rayon, ecart, demiTaille, cotes = [1]) {
    const a = points[rang], b = points[rang + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const long = Math.hypot(dx, dy);
    if (!(long > 0)) return [];
    const places = [];
    for (const f of [1 / 3, 0.42, 0.25, 0.5, 0.6, 0.7, 0.2, 0.8, 0.15, 0.85]) {
        for (const cote of cotes) {
            const p = [a[0] + dx * f - dy / long * ecart * cote, a[1] + dy * f + dx / long * ecart * cote];
            if (points.some((c) => Math.hypot(p[0] - c[0], p[1] - c[1]) < rayon + demiTaille)) continue;
            if (points.slice(1).some((q, i) => i !== rang && distanceSegment(p, points[i], q) < ecart - 1e-6)) continue;
            places.push(p);
        }
    }
    return places;
}
export function graduationsMinutes(points, rang, fractions, rayon, dims) {
    const vide = { traits: [], textes: [] };
    const a = points[rang], b = points[rang + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const long = Math.hypot(dx, dy);
    if (!(long > 0) || !fractions.length) return vide;
    const nx = dy / long, ny = -dx / long;
    const pas = long * fractions[0];
    const angle = Math.atan2(dx, -dy) * 180 / Math.PI;
    const pasChiffre = [2, 4, 10, 20].find((m) => pas / GRADUATION_ROUTE_MIN * m >= dims.pasTexte);
    const libre = (p, marge) => !points.some((c) => Math.hypot(p[0] - c[0], p[1] - c[1]) < rayon + marge)
        && !points.slice(1).some((q, i) => i !== rang && distanceSegment(p, points[i], q) < marge);
    const traits = [], textes = [];
    fractions.forEach((f, i) => {
        const minute = (i + 1) * GRADUATION_ROUTE_MIN;
        const grand = minute % GRAND_TRAIT_MIN === 0;
        if (pas < (grand ? dims.pasGrand / GRAND_TRAIT_MIN : dims.pasPetit)) return;
        const base = [a[0] + dx * f, a[1] + dy * f];
        const aEcart = (e) => [base[0] + nx * e, base[1] + ny * e];
        const debut = aEcart(dims.ecart), fin = aEcart(dims.ecart + (grand ? dims.grand : dims.petit));
        if (points.some((c) => Math.hypot(base[0] - c[0], base[1] - c[1]) < rayon) || !libre(debut, dims.marge) || !libre(fin, dims.marge)) return;
        traits.push([debut, fin]);
        if (!grand || !pasChiffre || minute % pasChiffre !== 0) return;
        const [x, y] = aEcart(dims.texte);
        if (libre([x, y], dims.demiTexte)) textes.push({ minute, x, y, angle });
    });
    return { traits, textes };
}
export function rayonCercles(points, max, min) {
    let r = max;
    for (let i = 1; i < points.length; i++) {
        const d = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
        if (d > 0) r = Math.min(r, d * 0.4);
    }
    return Math.max(min, r);
}
export function segmentHorsCercles(a, b, centres, rayon) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const long2 = dx * dx + dy * dy;
    if (!(long2 > 0)) return [];
    let libres = [[0, 1]];
    for (const [cx, cy] of centres) {
        const t = ((cx - a[0]) * dx + (cy - a[1]) * dy) / long2;
        const ecart2 = (a[0] + t * dx - cx) ** 2 + (a[1] + t * dy - cy) ** 2;
        if (ecart2 >= rayon * rayon) continue;
        const demi = Math.sqrt((rayon * rayon - ecart2) / long2);
        libres = libres.flatMap(([u, v]) => [[u, Math.min(v, t - demi)], [Math.max(u, t + demi), v]].filter(([p, q]) => q - p > 1e-9));
    }
    return libres.map((intervalle) => intervalle.map((t) => [a[0] + dx * t, a[1] + dy * t]));
}
export function contourCercle([cx, cy], rayon, n = 48) {
    return Array.from({ length: n + 1 }, (_, i) => {
        const angle = 2 * Math.PI * (i % n) / n;
        return [cx + rayon * Math.cos(angle), cy + rayon * Math.sin(angle)];
    });
}
export function _distToSegmentNm(p, a, b) {
    const d13 = (distanceNm(a.lat, a.lon, p.lat, p.lon) / R_NM);
    const th13 = (initialBearingDeg(a.lat, a.lon, p.lat, p.lon) * Math.PI / 180);
    const th12 = (initialBearingDeg(a.lat, a.lon, b.lat, b.lon) * Math.PI / 180);
    const sinXtd = Math.max(-1, Math.min(1, Math.sin(d13) * Math.sin(th13 - th12)));
    const xtd = Math.asin(sinXtd);
    const atd = Math.atan2(Math.sin(d13) * Math.cos(th13 - th12), Math.cos(d13));
    const segLen = (distanceNm(a.lat, a.lon, b.lat, b.lon) / R_NM);
    const side = Math.sign(sinXtd) || 1;
    const atdNm = Math.max(0, Math.min(atd, segLen)) * R_NM;
    const segLenNm = segLen * R_NM;
    if (atd < 0) return { nm: distanceNm(p.lat, p.lon, a.lat, a.lon), side, atdNm, segLenNm };
    if (atd > segLen) return { nm: distanceNm(p.lat, p.lon, b.lat, b.lon), side, atdNm, segLenNm };
    return { nm: Math.abs(xtd) * R_NM, side, atdNm, segLenNm };
}
