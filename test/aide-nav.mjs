export function nav(points, { temps = null, poses = null, touches = null, alt = 2500, tas = 105, degagement = null } = {}) {
    const n = points.length - 1;
    return {
        waypoints: points.map(([icao, lat, lon]) => ({ icao, lat, lon })),
        legs: Array.from({ length: n }, (_, i) => ({ legTimeMin: temps?.[i] ?? 10, cruiseAltFt: alt, escale: { min: 0 } })),
        legPoses: poses || Array.from({ length: n }, (_, i) => i === n - 1),
        legTouches: touches || Array(n).fill(false),
        tasKt: tas, cruiseAltFt: alt, transitionAlt: { taFt: 5000 },
        fuel: { diversion: degagement ? { icao: degagement } : null },
    };
}
export const LFQQ = ['LFQQ', 50.5617, 3.0894], EBOS = ['EBOS', 51.1989, 2.8622];
export const LFPN = ['LFPN', 48.7519, 2.1061], LFLA = ['LFLA', 47.8503, 3.4969];
export const FRONTIERE = { dep: 'LFQQ', dest: 'EBOS', pays: ['FR', 'BE'], passages: [{ pays: ['BE', 'FR'], vers: 'BE', minDepuisDecollage: 8 }], motifs: ['frontiere'], delaiMin: 60 };
export const LES_DEUX = { ...FRONTIERE, motifs: ['frontiere', 'nuit'] };
export const NUIT = { dep: 'LFPN', dest: 'LFLA', pays: ['FR'], passages: [], motifs: ['nuit'], delaiMin: 30 };
