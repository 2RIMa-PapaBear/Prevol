
export const CARB_DROP_MIN_C = 20;
export const CARB_DROP_MAX_C = 35;
export function estimateCarbTempC(oatC) {
    if (typeof oatC !== 'number' || isNaN(oatC)) return null;
    return { min: oatC - CARB_DROP_MAX_C, max: oatC - CARB_DROP_MIN_C };
}
// Zones inspirées de l'abaque FAA (FAA-P-8740-12). La branche « sévère » jusqu'à +12 °C à écart ≤ 3 °C est plus
// large que l'abaque (≈ +10 °C) : borne prudente assumée, signalée dans les libellés (R-04, audit 09/11).
export function evaluateCarbIcing(oatC, tdC) {
    if (typeof oatC !== 'number' || isNaN(oatC) ||
        typeof tdC !== 'number' || isNaN(tdC)) return null;

    const t = oatC;
    if (tdC > oatC) return null;
    const s = oatC - tdC;
    const carb = estimateCarbTempC(oatC);

    let level;
    if ((t >= -15 && t <= 0 && s <= 8) || (t > 0 && t <= 5 && s <= 5) || (t > 0 && t <= 12 && s <= 3)) {
        level = 'serious';
    } else if ((t >= 0 && t <= 20 && s <= 12) || (t > 0 && t <= 25 && s <= 4)) {
        level = 'descent';
    } else if (t >= -15 && t <= 30 && ((t <= 15 && s <= 15) || (s <= 10))) {
        level = 'light';
    } else {
        level = 'none';
    }

    return {
        level,
        spread: Math.round(s * 10) / 10,
        carbMin: carb.min,
        carbMax: carb.max,
    };
}
// Raison du verdict GO/NO-GO. Seule la zone « sévère à toutes puissances » passe le verdict
// en PRUDENCE : la zone « sévère en descente » couvre l'essentiel de l'année en France
// et noierait les autres alertes.
export function carbIcingReason(oatC, tdC, isFr) {
    const r = evaluateCarbIcing(oatC, tdC);
    if (r?.level !== 'serious') return null;
    return {
        level: 'caution',
        icon: 'snowflake',
        text: isFr
            ? `Givrage carburateur sévère à toutes puissances (T ${oatC} °C, écart ${r.spread} °C ; borne prudente Prévol) — réchauffage carbu au point fixe et en vol`
            : `Serious carburettor icing at any power (OAT ${oatC} °C, spread ${r.spread} °C; Prévol conservative bound) — carb heat at run-up and in flight`,
    };
}
