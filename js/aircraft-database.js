import { AIRCRAFT_POH, VR_POH } from './aircraft-poh.js';

export const AIRCRAFT_DB = [
    { name: 'Cessna 152', type: 'C152', groundRoll: 735, fiftyFt: 1340 },
    { name: 'Cessna 172 Skyhawk', type: 'C172', groundRoll: 830, fiftyFt: 1400 },
    { name: 'Cessna 172 SP', type: 'C172S', groundRoll: 930, fiftyFt: 1630 },
    { name: 'Cessna 172 RG', type: 'C172RG', groundRoll: 1025, fiftyFt: 1820 },
    { name: 'Cessna 182 Skylane', type: 'C182', groundRoll: 795, fiftyFt: 1535 },
    { name: 'Cessna 177 Cardinal', type: 'C177', groundRoll: 815, fiftyFt: 1540 },
    { name: 'Cessna 206 Stationair', type: 'C206', groundRoll: 1055, fiftyFt: 1890 },
    { name: 'Cessna 210 Centurion', type: 'C210', groundRoll: 900, fiftyFt: 1750 },
    { name: 'Cessna 150', type: 'C150', groundRoll: 715, fiftyFt: 1310 },
    { name: 'Cessna 310', type: 'C310', groundRoll: 1200, fiftyFt: 2200 },
    { name: 'Piper PA-28 Cherokee 140', type: 'PA28-140', groundRoll: 770, fiftyFt: 1500 },
    { name: 'Piper PA-28 Cherokee 150', type: 'PA28-150', groundRoll: 770, fiftyFt: 1500 },
    { name: 'Piper PA-28 Cherokee 160', type: 'PA28-160', groundRoll: 810, fiftyFt: 1530 },
    { name: 'Piper PA-28 Cherokee 180', type: 'PA28-180', groundRoll: 770, fiftyFt: 1525 },
    { name: 'Piper PA-28 Archer', type: 'PA28-181', groundRoll: 870, fiftyFt: 1585 },
    { name: 'Piper PA-28 Arrow', type: 'PA28R', groundRoll: 950, fiftyFt: 1800 },
    { name: 'Piper PA-28 Warrior', type: 'PA28-161', groundRoll: 845, fiftyFt: 1560 },
    { name: 'Piper PA-32 Cherokee Six', type: 'PA32', groundRoll: 1015, fiftyFt: 1895 },
    { name: 'Piper PA-34 Seneca', type: 'PA34', groundRoll: 1180, fiftyFt: 2200 },
    { name: 'Piper PA-38 Tomahawk', type: 'PA38', groundRoll: 850, fiftyFt: 1665 },
    { name: 'Piper PA-44 Seminole', type: 'PA44', groundRoll: 1150, fiftyFt: 2200 },
    { name: 'Piper Super Cub', type: 'PA18', groundRoll: 300, fiftyFt: 700 },
    {
        name: 'Robin DR400-120 Petit Prince', type: 'DR400-120',
        groundRoll: 935, fiftyFt: 2083,
        safetyMargin: 15, cruiseSpeedKt: 104, fuelBurnLph: 25,
        unusableFuelL: 10,
        xwindLimitKt: 22, reserveExtraMin: 0,
        ldgRoll: 690, ldgFifty: 1640,
        // Finale volets 2 crans 120 km/h (check-list club DR400-120, « Approche atterrissage »).
        approachSpeedKt: 65,
        wb: {
            units: { mass: 'kg', arm: 'm' },
            emptyMassKg: 541, emptyArmMm: 309,
            mtowKg: 900, refMassKg: 900,
            fuelDensity: 0.72,
            envelope: [
                [540, 205], [750, 205], [900, 428], [900, 564], [540, 564],
            ],
            stations: [
                { name: 'Pilote', armMm: 410, maxKg: null, fuel: false },
                { name: 'Passager', armMm: 410, maxKg: null, fuel: false },
                // MDV DR400/120 éd. 10 (1992, n/s ≥ 2210) p. 2.05 : banquette arrière 135 kg (297 lb) à 1,19 m.
                { name: 'Banquette AR', armMm: 1190, maxKg: 135, fuel: false },
                { name: 'Bagages', armMm: 1900, maxKg: 40, fuel: false },
                { name: 'Carburant', armMm: 1120, capacityL: 110, fuel: true },
            ],
        },
    },
    {
        name: 'Robin DR400-140B', type: 'DR400-140',
        groundRoll: 804, fiftyFt: 1428,
        safetyMargin: 15, cruiseSpeedKt: 116, fuelBurnLph: 25,
        unusableFuelL: 1,
        xwindLimitKt: 22, reserveExtraMin: 0,
        ldgRoll: 591, ldgFifty: 1460,
        wb: {
            units: { mass: 'kg', arm: 'm' },
            emptyMassKg: 600, emptyArmMm: 357,
            mtowKg: 1000, refMassKg: 1000,
            fuelDensity: 0.72,
            envelope: [
                [650, 205], [750, 205], [1000, 428], [1000, 564], [650, 564],
            ],
            stations: [
                // MDV DR400-140B éd. 6 rév. 6 p. 2.05 : « 2 × 77 kg » est la masse de référence du plan de chargement,
                // pas une limite par siège ; seule la banquette a un maximum, 154 kg au total.
                { name: 'Pilote', armMm: 410, maxKg: null, fuel: false },
                { name: 'Passager', armMm: 410, maxKg: null, fuel: false },
                { name: 'Sièges AR', armMm: 1190, maxKg: 154, fuel: false },
                { name: 'Bagages', armMm: 1900, maxKg: 40, fuel: false },
                { name: 'Carburant', armMm: 1120, capacityL: 110, fuel: true },
            ],
        },
    },
    { name: 'Robin DR400-160', type: 'DR400-160', groundRoll: 787, fiftyFt: 1444 },
    { name: 'Robin DR400-180', type: 'DR400-180', groundRoll: 1034, fiftyFt: 2001 },
    { name: 'Robin DR400-200', type: 'DR400-200', groundRoll: 1034, fiftyFt: 2001 },
    { name: 'Robin DR400-220', type: 'DR400-220', groundRoll: 1034, fiftyFt: 2001 },
    { name: 'Robin DR401', type: 'DR401', groundRoll: 1034, fiftyFt: 2001 },
    { name: 'Robin DR500', type: 'DR500', groundRoll: 1034, fiftyFt: 2001 },
    { name: 'Robin ATL (R2120)', type: 'R2120', groundRoll: 787, fiftyFt: 1444 },
    { name: 'Robin Cap 10', type: 'CAP10', groundRoll: 787, fiftyFt: 1444 },
    {
        name: 'Diamond DA20-A1 Katana', type: 'DA20',
        groundRoll: 1115, fiftyFt: 1608,
        safetyMargin: 15, cruiseSpeedKt: 110, fuelBurnLph: 15.6,
        unusableFuelL: 2,
        xwindLimitKt: 15, reserveExtraMin: 0,
        ldgRoll: 790, ldgFifty: 1532,
        // Vitesse d'approche volets LDG 57 kt (manuel de vol DA20-A1, § 4.4.11).
        approachSpeedKt: 57,
        wb: {
            units: { mass: 'kg', arm: 'm' },
            emptyMassKg: 520, emptyArmMm: 285,
            mtowKg: 750, refMassKg: 750,
            fuelDensity: 0.72,
            envelope: [
                [560, 250], [750, 250], [750, 390], [560, 390],
            ],
            stations: [
                { name: 'Pilote', armMm: 143, maxKg: null, fuel: false },
                { name: 'Passager', armMm: 143, maxKg: null, fuel: false },
                { name: 'Bagages', armMm: 824, maxKg: 20, fuel: false },
                { name: 'Carburant', armMm: 824, capacityL: 76, fuel: true },
            ],
        },
    },
    {
        // AFM DA20-C1 Doc DA202-C1 rév. 28 (28/02/2014), supplément « Gross Weight Increase (800 kg) » intégré.
        // Décollage : abaque seul dans l'AFM, distances génériques conservées.
        name: 'Diamond DA20 C1 Eclipse', type: 'DA20-C1',
        groundRoll: 640, fiftyFt: 1200,
        unusableFuelL: 2,
        // §5.3.12 : atterrissage à 800 kg, niveau de la mer, 15 °C : 201 m de roulement, 414 m depuis 15 m.
        ldgRoll: 659, ldgFifty: 1358,
        wb: {
            units: { mass: 'kg', arm: 'm' },
            // Exemple du manuel (fig. 6.6 : 523 kg, 144,74 kg·m) : à remplacer par la pesée de l'avion.
            emptyMassKg: 523, emptyArmMm: 277,
            mtowKg: 800, refMassKg: 800,
            fuelDensity: 0.72,
            // §2.8 : A (750 ; 202), B (800 ; 205), C (800 ; 309), D (750 ; 317). Sous 750 kg, limites prolongées
            // verticalement jusqu'au bas du diagramme fig. 6.8 (550 kg).
            envelope: [
                [550, 202], [750, 202], [800, 205], [800, 309], [750, 317], [550, 317],
            ],
            stations: [
                { name: 'Pilote', armMm: 143, maxKg: null, fuel: false },
                { name: 'Passager', armMm: 143, maxKg: null, fuel: false },
                // Fig. 6.7 : soute 824 mm et extension 1575 mm, 20 kg au total pour les deux, filet obligatoire.
                { name: 'Bagages', armMm: 824, maxKg: 20, fuel: false },
                { name: 'Extension soute', armMm: 1575, maxKg: 20, fuel: false },
                // §2.14 : réservoir unique de fuselage (circuit Type 2), 93 L dont 91 utilisables.
                { name: 'Carburant', armMm: 824, capacityL: 93, fuel: true },
            ],
            groupMax: [{ names: ['Bagages', 'Extension soute'], maxKg: 20 }],
        },
    },
    { name: 'Diamond DA40 Star', type: 'DA40', groundRoll: 840, fiftyFt: 1550 },
    { name: 'Diamond DA40 NG', type: 'DA40NG', groundRoll: 950, fiftyFt: 1700 },
    { name: 'Diamond DA42 Twin Star', type: 'DA42', groundRoll: 950, fiftyFt: 1850 },
    { name: 'Cirrus SR20', type: 'SR20', groundRoll: 1115, fiftyFt: 1985 },
    { name: 'Cirrus SR22', type: 'SR22', groundRoll: 1050, fiftyFt: 1920 },
    { name: 'Cirrus SR22T', type: 'SR22T', groundRoll: 1150, fiftyFt: 2080 },
    { name: 'Socata TB-9 Tampico', type: 'TB9', groundRoll: 920, fiftyFt: 1700 },
    { name: 'Socata TB-10 Tobago', type: 'TB10', groundRoll: 920, fiftyFt: 1700 },
    { name: 'Socata TB-20 Trinidad', type: 'TB20', groundRoll: 1050, fiftyFt: 1980 },
    { name: 'Socata TB-21 Trinidad TC', type: 'TB21', groundRoll: 1100, fiftyFt: 2050 },
    { name: 'Socata Rallye', type: 'MS880', groundRoll: 787, fiftyFt: 1444 },
    { name: 'Socata Rallye 100', type: 'MS883', groundRoll: 787, fiftyFt: 1444 },
    { name: 'Socata Rallye 150', type: 'MS893', groundRoll: 787, fiftyFt: 1444 },
    { name: 'TBM 700', type: 'TBM700', groundRoll: 1620, fiftyFt: 2540 },
    { name: 'TBM 850', type: 'TBM850', groundRoll: 1700, fiftyFt: 2680 },
    { name: 'TBM 900', type: 'TBM900', groundRoll: 1750, fiftyFt: 2760 },
    { name: 'Beechcraft Bonanza F33', type: 'F33A', groundRoll: 1000, fiftyFt: 1850 },
    { name: 'Beechcraft Bonanza A36', type: 'A36', groundRoll: 1060, fiftyFt: 1980 },
    { name: 'Beechcraft Baron 58', type: 'BE58', groundRoll: 1400, fiftyFt: 2600 },
    { name: 'Beechcraft Duchess 76', type: 'BE76', groundRoll: 900, fiftyFt: 1900 },
    { name: 'Beechcraft Musketeer', type: 'BE23', groundRoll: 870, fiftyFt: 1640 },
    { name: 'Beechcraft Skipper', type: 'BE77', groundRoll: 810, fiftyFt: 1500 },
    { name: 'Beechcraft Sundowner', type: 'BE24', groundRoll: 950, fiftyFt: 1750 },
    { name: 'Mooney M20J', type: 'M20J', groundRoll: 850, fiftyFt: 1680 },
    { name: 'Mooney M20K 231', type: 'M20K', groundRoll: 900, fiftyFt: 1800 },
    { name: 'Mooney M20R Ovation', type: 'M20R', groundRoll: 950, fiftyFt: 1850 },
    { name: 'Mooney M20TN Acclaim', type: 'M20TN', groundRoll: 1000, fiftyFt: 1950 },
    { name: 'Grumman AA-5 Traveler', type: 'AA5', groundRoll: 890, fiftyFt: 1650 },
    { name: 'Grumman AA-5A Cheetah', type: 'AA5A', groundRoll: 880, fiftyFt: 1700 },
    { name: 'Grumman AA-5B Tiger', type: 'AA5B', groundRoll: 950, fiftyFt: 1800 },
    { name: 'Grumman AA-1 Yankee', type: 'AA1', groundRoll: 790, fiftyFt: 1450 },
    { name: 'Aeronca 7AC Champion', type: '7AC', groundRoll: 250, fiftyFt: 600 },
    { name: 'Aeronca 11AC Chief', type: '11AC', groundRoll: 280, fiftyFt: 700 },
    { name: 'Luscombe 8A Silvaire', type: 'L8A', groundRoll: 400, fiftyFt: 850 },
    { name: 'Taylorcraft BC12-D', type: 'BC12D', groundRoll: 300, fiftyFt: 700 },
    { name: 'American Champion 7GCBC Citabria', type: '7GCBC', groundRoll: 340, fiftyFt: 780 },
    { name: 'American Champion 8KCAB Decathlon', type: '8KCAB', groundRoll: 360, fiftyFt: 800 },
    { name: 'American Champion 8GCBC Scout', type: '8GCBC', groundRoll: 400, fiftyFt: 900 },
    { name: 'Maule M-7', type: 'M7', groundRoll: 500, fiftyFt: 1000 },
    { name: 'Maule M-9', type: 'M9', groundRoll: 550, fiftyFt: 1100 },
    { name: 'Tecnam P92 Echo', type: 'P92', groundRoll: 360, fiftyFt: 680 },
    { name: 'Tecnam P2002 Sierra', type: 'P2002', groundRoll: 450, fiftyFt: 850 },
    { name: 'Tecnam P2010', type: 'P2010', groundRoll: 750, fiftyFt: 1400 },
    { name: 'Tecnam P2006T', type: 'P2006T', groundRoll: 850, fiftyFt: 1650 },
    { name: 'Aeroprakt A-22 Foxbat', type: 'A22', groundRoll: 250, fiftyFt: 520 },
    { name: 'Aeroprakt A-32 Vixxen', type: 'A32', groundRoll: 280, fiftyFt: 560 },
    {
        name: 'Dynamic WT9 LSA', type: 'WT9-LSA',
        groundRoll: 482, fiftyFt: 1027,
        safetyMargin: 15, cruiseSpeedKt: 100, fuelBurnLph: 18,
        unusableFuelL: 7,
        xwindLimitKt: 12, reserveExtraMin: 5, vfrDayOnly: true,
        ldgRoll: 404, ldgFifty: 1358,
        // POH AS-POH-01-000 R6 (2021) : atterrissage § 5.7 (volets 2, 24°, piste en dur sèche, freiné), approche 65 kt § 4.15.1.
        approachSpeedKt: 65,
        wb: {
            units: { mass: 'kg', arm: 'm' },
            emptyMassKg: 354, emptyArmMm: 2641,
            // Masse de référence : distances du manuel (482 ft / 1027 ft, piste en dur, niveau de la mer, 15 °C) établies à la MTOW de 600 kg.
            mtowKg: 600, refMassKg: 600, minPilotKg: 55,
            fuelDensity: 0.72,
            envelope: [
                [405, 2704], [542.5, 2704], [600, 2748],
                [600, 2824], [465.3, 2824], [445, 2810], [405, 2713],
            ],
            stations: [
                { name: 'Pilote', armMm: 3130, maxKg: 120, fuel: false },
                { name: 'Passager 1', armMm: 3130, maxKg: 120, fuel: false },
                // POH AS-POH-01-000 R6 §6.5.1 : bagages avant 2 × 10 kg (bras 2,580 m), arrière 2 × 20 kg (bras 3,795 m).
                { name: 'Bagages avant', armMm: 2580, maxKg: 20, fuel: false },
                { name: 'Bagages arrière', armMm: 3795, maxKg: 40, fuel: false },
                { name: 'Carburant', armMm: 2580, capacityL: 126, fuel: true },
            ],
        },
    },
    { name: "Dyn'Aéro MCR01 ULM", type: 'MCR01', groundRoll: 200, fiftyFt: 450 },
    { name: "Dyn'Aéro MCR-4S", type: 'MCR4S', groundRoll: 380, fiftyFt: 750 },
    { name: 'TL-Ultralight TL-3000 Sirius', type: 'TL3000', groundRoll: 300, fiftyFt: 600 },
    { name: 'Evektor EuroStar SLW', type: 'EV97', groundRoll: 250, fiftyFt: 520 },
    { name: 'Pipistrel Virus SW', type: 'VirusSW', groundRoll: 300, fiftyFt: 620 },
    { name: 'Pipistrel Sinus', type: 'Sinus', groundRoll: 320, fiftyFt: 650 },
    { name: 'Mudry CAP 20', type: 'CAP20', groundRoll: 450, fiftyFt: 900 },
    { name: 'Extra EA-200', type: 'EA200', groundRoll: 400, fiftyFt: 800 },
    { name: 'Stemme S-10 VT', type: 'S10VT', groundRoll: 500, fiftyFt: 1000 },
    { name: 'Yakovlev Yak-18T', type: 'Yak18T', groundRoll: 750, fiftyFt: 1450 },
    { name: 'Aeronca Champion', type: 'AERC', groundRoll: 250, fiftyFt: 600 },
    { name: 'Auster J/1 Autocrat', type: 'AUSTER', groundRoll: 350, fiftyFt: 750 },
    { name: 'Jodel D112', type: 'D112', groundRoll: 350, fiftyFt: 700 },
    { name: 'Jodel DR1050 Sicile', type: 'DR1050', groundRoll: 380, fiftyFt: 750 },
    { name: 'Jodel DR1051 Ambassadeur', type: 'DR1051', groundRoll: 380, fiftyFt: 760 },
    { name: 'Siai Marchetti SF260', type: 'SF260', groundRoll: 750, fiftyFt: 1450 },
    { name: 'Valmet L-90 RediGO', type: 'L90', groundRoll: 700, fiftyFt: 1350 },
    { name: 'PZL Koliber 160', type: 'KOLIBER', groundRoll: 850, fiftyFt: 1600 },
    { name: 'Yakovlev Yak-52', type: 'Yak52', groundRoll: 600, fiftyFt: 1150 },
    { name: 'Zlin Z-42', type: 'Z42', groundRoll: 600, fiftyFt: 1150 },
    { name: 'Zlin Z-43', type: 'Z43', groundRoll: 650, fiftyFt: 1250 },
    { name: 'Zlin Z-142', type: 'Z142', groundRoll: 650, fiftyFt: 1250 },
    { name: 'Zlin Z-242L', type: 'Z242L', groundRoll: 650, fiftyFt: 1250 },
    { name: 'Grob G-115', type: 'G115', groundRoll: 600, fiftyFt: 1150 },
    { name: 'Grob G-120A', type: 'G120A', groundRoll: 700, fiftyFt: 1350 },
    { name: 'Slingsby T-67 Firefly', type: 'T67', groundRoll: 700, fiftyFt: 1350 },
    { name: 'Scottish Aviation Bulldog', type: 'BULLDOG', groundRoll: 650, fiftyFt: 1250 },
    { name: 'Beagle Pup', type: 'B-121', groundRoll: 700, fiftyFt: 1350 },
    { name: 'AISA HEMA-352', type: 'HEMA352', groundRoll: 400, fiftyFt: 800 },
];
AIRCRAFT_DB.push(...AIRCRAFT_POH);
let _searchIndex = null;
function _ensureIndex() {
    if (_searchIndex) return _searchIndex;
    _searchIndex = AIRCRAFT_DB.map(ac => {
        const hay = (ac.name + ' ' + ac.type).toLowerCase();
        return { ac, hay };
    }).sort((a, b) => !!b.ac.wb - !!a.ac.wb);
    return _searchIndex;
}
export function searchAircraft(query, limit = 8) {
    const q = (query || '').trim().toLowerCase();
    if (q.length < 1) return [];

    const index = _ensureIndex();
    const results = [];
    const tokens = q.split(/\s+/).filter(Boolean);
    for (const { ac, hay } of index) {
        if (tokens.every(t => hay.includes(t))) {
            results.push(ac);
            if (results.length >= limit) return results;
        }
    }
    if (results.length < limit) {
        for (const { ac, hay } of index) {
            if (results.includes(ac)) continue;
            if (tokens.some(t => hay.includes(t))) {
                results.push(ac);
                if (results.length >= limit) return results;
            }
        }
    }

    return results;
}

export const VR_KT = {
    C150: 48, C152: 48, C172: 55, C172S: 55, C172RG: 59, C182: 60, C177: 58,
    C206: 63, C210: 65, C310: 75,
    'PA28-140': 55, 'PA28-150': 55, 'PA28-160': 56, 'PA28-180': 58, 'PA28-181': 59,
    PA28R: 67, 'PA28-161': 57, PA32: 65, PA34: 75, PA38: 50, PA44: 75, PA18: 45,
    'DR400-120': 51, 'DR400-140': 54, 'DR400-160': 53, 'DR400-180': 55,
    'DR400-200': 57, 'DR400-220': 58, DR401: 56, DR500: 60, R2120: 52, CAP10: 60,
    DA20: 53, 'DA20-C1': 55, DA40: 60, DA40NG: 68, DA42: 78,
    SR20: 70, SR22: 75, SR22T: 80,
    TB9: 60, TB10: 62, TB20: 71, TB21: 75, MS880: 45, MS883: 50, MS893: 52,
    TBM700: 85, TBM850: 90, TBM900: 90,
    F33A: 60, A36: 70, BE58: 84, BE76: 55, BE23: 55, BE77: 58, BE24: 60,
    M20J: 64, M20K: 70, M20R: 70, M20TN: 75,
    AA5: 52, AA5A: 55, AA5B: 60, AA1: 50,
    '7AC': 45, '11AC': 45, L8A: 50, BC12D: 45, '7GCBC': 50, '8KCAB': 55,
    '8GCBC': 58, M7: 50, M9: 55,
    P92: 50, P2002: 55, P2010: 60, P2006T: 68, A22: 52, A32: 60,
    WT9: 50, 'WT9-LSA': 50, MCR01: 60, MCR4S: 65, TL3000: 55, EV97: 50, VirusSW: 60, Sinus: 55,
    CAP20: 65, EA200: 60, S10VT: 60,
    Yak18T: 60, AERC: 55, AUSTER: 45, D112: 50, DR1050: 50, DR1051: 50,
    SF260: 70, L90: 60, KOLIBER: 50, Yak52: 65, Z42: 60, Z43: 60, Z142: 65,
    Z242L: 65, G115: 70, G120A: 70, T67: 60, BULLDOG: 60, 'B-121': 60, HEMA352: 55,
};
Object.assign(VR_KT, VR_POH);
export function vrForType(type) {
    return VR_KT[type] || 55;
}
export const CHRONO_MARGIN_KT = 5;
export function chronoThresholdKt(vrKt) {
    return Math.max(10, vrKt - CHRONO_MARGIN_KT);
}

// Modèle « générique » : distances de décollage seules, sans centrage ni chiffres du manuel de vol.
// Le formulaire de la flotte le dit quand il en reprend un (audit du 06/12/2026, P2-18).
export function estModeleGenerique(ac) {
    return !!ac && !ac.wb;
}
export function texteSourceFiche(ac, isFr = true) {
    if (!ac?.source) return '';
    const doc = isFr ? ac.source.doc : ac.source.doc
        .replace(/fiche de navigabilité n°/g, 'French type data sheet No.').replace(/manuel français/g, 'French manual')
        .replace(/certificat de type n°/g, 'type certificate No.').replace(/manuel/g, 'manual').replace(/amendements?/g, 'amendment')
        .replace(/ éd\. /g, ' ed. ').replace(/ rév\. /g, ' rev. ').replace(/ à /g, ' to ').replace(/ du /g, ' of ').replace(/ et /g, ' and ');
    const reserve = (isFr ? ac.source.fr : ac.source.en) || '';
    return [isFr ? `Chiffres tirés du manuel de vol : ${doc}.` : `Figures taken from the flight manual: ${doc}.`, reserve,
        isFr ? 'Vérifiez qu’ils correspondent au manuel de votre avion, puis saisissez la masse et le bras à vide de sa dernière pesée.'
            : 'Check them against your aircraft’s own manual, then enter the empty mass and arm from its latest weighing report.',
    ].filter(Boolean).join(' ');
}
export function groupesFiches(db = AIRCRAFT_DB) {
    const tous = db.map((ac, index) => ({ ac, index }));
    return {
        manuel: tous.filter(x => x.ac.wb).sort((a, b) => a.ac.name.localeCompare(b.ac.name, 'fr', { numeric: true })),
        generiques: tous.filter(x => !x.ac.wb),
    };
}
