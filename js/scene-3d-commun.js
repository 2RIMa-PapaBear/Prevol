const KM_PAR_DEGRE = 111.195;
const KM_PAR_FT = 0.0003048;
export const ELEVATION_VUE_COUPE = 40;
export const LIGNE_TEXTE_PX = 15;

export function repereLocal(lat0, lon0) {
    const kx = KM_PAR_DEGRE * Math.cos(lat0 * Math.PI / 180);
    return {
        versXY: (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * KM_PAR_DEGRE],
        versLatLon: (x, y) => ({ lat: lat0 + y / KM_PAR_DEGRE, lon: lon0 + x / kx }),
    };
}

export function hauteurScene(ft, exag) {
    return ft * KM_PAR_FT * exag;
}
