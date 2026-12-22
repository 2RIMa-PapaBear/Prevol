export const AGE_MAX_MS = 30 * 60e3;
export const AVANCE_MAX_MS = 5 * 60e3;
export const SUR_PLACE_KM = 2;
export const PROCHE_KM = 5;

export function ventUtilisable(vent, icao, codeMessage, nowMs = Date.now()) {
    if (!vent || !icao || vent.icao !== String(icao).toUpperCase()) return false;
    if (String(codeMessage || '').toUpperCase() === vent.icao) return false;
    const age = nowMs - vent.obsMs;
    return age <= AGE_MAX_MS && age >= -AVANCE_MAX_MS;
}

export function assemblerVent(icao, station, reponse) {
    const obsMs = Date.parse(reponse?.obs);
    if (!station || !Number.isFinite(obsMs) || !Number.isFinite(reponse.kt)) return null;
    return {
        icao: String(icao).toUpperCase(),
        nom: station.nom,
        km: station.km,
        dAltM: station.dAltM,
        obsMs,
        dir: Number.isFinite(reponse.dir) ? reponse.dir : null,
        kt: reponse.kt,
        gustKt: Number.isFinite(reponse.gustKt) && reponse.gustKt > reponse.kt ? reponse.gustKt : null,
    };
}

export function ventEnMetar({ dir, kt, gustKt }) {
    const deux = (n) => String(n).padStart(2, '0');
    if (kt === 0 && gustKt == null) return '00000KT';
    const d = dir == null ? 'VRB' : String(dir === 0 ? 360 : Math.round(dir)).padStart(3, '0');
    return `${d}${deux(kt)}${gustKt == null ? '' : 'G' + deux(gustKt)}KT`;
}

export function titreVent({ km, dAltM }, tr, lang) {
    const proche = km <= PROCHE_KM && !(Math.abs(dAltM) > 100);
    const modele = km <= SUR_PLACE_KM ? tr.ventMesurePlace : proche ? tr.ventMesureProche : tr.ventMesureEnvirons;
    return modele.replace('{km}', lang === 'fr' ? String(km).replace('.', ',') : km);
}

export function valeurVent({ dir, kt, gustKt }, tr) {
    const rafales = gustKt == null ? '' : ', ' + tr.ventMesureRafales.replace('{kt}', gustKt);
    if (kt === 0) return tr.ventMesureCalme + rafales;
    const d = dir == null ? tr.ventMesureVariable : String(dir === 0 ? 360 : Math.round(dir)).padStart(3, '0') + '°';
    return `${d} · ${kt} kt${rafales}`;
}

export function heureUtc(ms) {
    return new Date(ms).toISOString().slice(11, 16) + ' Z';
}
