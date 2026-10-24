
export const CARB_DROP_MIN_C = 20;
export const CARB_DROP_MAX_C = 35;
export function estimateCarbTempC(oatC) {
    if (typeof oatC !== 'number' || isNaN(oatC)) return null;
    return { min: oatC - CARB_DROP_MAX_C, max: oatC - CARB_DROP_MIN_C };
}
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
