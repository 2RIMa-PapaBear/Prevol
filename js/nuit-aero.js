const _validDate = d => d instanceof Date && !isNaN(d.getTime());
// Nuit aéronautique : règlement (UE) 923/2012, art. 2 (fin du crépuscule civil, soleil à −6°). Décision pilote
// du 07/11/2026 : la plus prudente des deux limites, min(fin du crépuscule civil, coucher + 30 min) le soir,
// max(aube civile, lever − 30 min) le matin. Seule source de la nuit pour le bandeau, le GO/NO-GO, la nav et le PDF.
export function aeroNightWindow(lat, lon, date = new Date()) {
    if (typeof SunCalc === 'undefined' || lat == null || lon == null) return null;
    const times = SunCalc.getTimes(date, lat, lon);
    if (!_validDate(times?.sunrise) || !_validDate(times?.sunset)) return null;
    const sr30 = times.sunrise.getTime() - 30 * 60000;
    const ss30 = times.sunset.getTime() + 30 * 60000;
    const civil = _validDate(times.dawn) && _validDate(times.dusk);
    return {
        nightEnd: new Date(_validDate(times.dawn) ? Math.max(times.dawn.getTime(), sr30) : sr30),
        nightStart: new Date(_validDate(times.dusk) ? Math.min(times.dusk.getTime(), ss30) : ss30),
        sunrise: times.sunrise, sunset: times.sunset,
        dawn: _validDate(times.dawn) ? times.dawn : null,
        dusk: _validDate(times.dusk) ? times.dusk : null,
        civil,
    };
}
export function isAeroNight(lat, lon, dateUTC) {
    const w = aeroNightWindow(lat, lon, dateUTC);
    if (!w) return false;
    const t = dateUTC.getTime();
    return t < w.nightEnd.getTime() || t >= w.nightStart.getTime();
}
