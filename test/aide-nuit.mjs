import { analyseNuit } from '../js/marge-nuit.js';

export const P = (x, y) => ({ lat: 47 + y / 60, lon: x / (60 * Math.cos(47 * Math.PI / 180)) });
export const ROUTE = Array.from({ length: 41 }, (_, x) => ({ ...P(x, 0), frac: x / 40, elevFt: 0 }));

export const planNuit = (altFt, { trueFt = altFt, ...options } = {}) => ({
    from: { icao: 'DEP', ...P(0, 0) }, to: { icao: 'ARR', ...P(40, 0) }, distanceNm: 40, cruiseAltFt: altFt,
    elevationProfile: { points: ROUTE, minFt: 0, maxFt: 0 }, clearanceRegFt: 1500, clearanceLegalFt: 1500,
    ...analyseNuit({
        profil: { points: ROUTE }, bande: [...ROUTE, { ...P(20, 3), elevFt: 2500 }], obstacles: [], obstaclesAxe: [],
        abords: [P(0, 0), P(40, 0)], etranger: false,
        branches: [{ f0: 0, f1: 1, altFt, trueFt, vraieA: ft => ft + trueFt - altFt, gsKt: 100, nm: 40, poseEnd: true, dep: 'DEP', arr: 'ARR' }],
        ...options,
    }),
});
