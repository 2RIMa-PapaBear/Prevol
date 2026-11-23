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
