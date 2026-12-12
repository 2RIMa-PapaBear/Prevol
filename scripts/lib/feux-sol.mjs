// Feux aéronautiques au sol (<Phare> de l'export SIA), hors aérodromes : à plus de FEUX_DISTANCE_AD_KM du point
// de référence de tout aérodrome de l'export (légende SCAN OACI 2026, « hors AD »).
export const FEUX_DISTANCE_AD_KM = 3;

const _km = (la1, lo1, la2, lo2) => {
    const r = Math.PI / 180;
    const a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(a));
};

export function extraireFeux(xml) {
    const txt = (b, t) => (b.match(new RegExp(`<${t}>([^<]*)</${t}>`)) || [])[1]?.trim() ?? null;
    const ad = [];
    for (const m of xml.matchAll(/<Ad pk="\d+"[^>]*>([\s\S]*?)<\/Ad>/g)) {
        const la = parseFloat(txt(m[1], 'ArpLat')), lo = parseFloat(txt(m[1], 'ArpLong'));
        if (Number.isFinite(la) && Number.isFinite(lo)) ad.push([la, lo]);
    }
    const feux = [];
    for (const m of xml.matchAll(/<Phare pk="\d+" lk="\[([A-Z]{2})\][^"]*">([\s\S]*?)<\/Phare>/g)) {
        const la = parseFloat(txt(m[2], 'Latitude')), lo = parseFloat(txt(m[2], 'Longitude'));
        if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
        if (ad.some(([a, b]) => _km(la, lo, a, b) <= FEUX_DISTANCE_AD_KM)) continue;
        feux.push({
            p: [Math.round(la * 1e5) / 1e5, Math.round(lo * 1e5) / 1e5],
            t: txt(m[2], 'Type'), n: txt(m[2], 'Situation'), s: txt(m[2], 'Signal'), h: txt(m[2], 'HorTxt'),
        });
    }
    return { feux, aerodromes: ad.length };
}
