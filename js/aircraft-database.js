/* ================================================================
 * AIRCRAFT DATABASE — Base des avions VFR courants
 * ================================================================
 *
 * OBJECTIF
 * --------
 * Faciliter la saisie des paramètres de performance (roulement,
 * franchissement 50ft) en proposant une base pré-remplie des avions
 * les plus volés en aéroclub / instruction / navigation VFR.
 *
 * Les distances sont des valeurs REPRESENTATIVES au niveau de la mer en
 * atmosphère standard (ISA), compilées depuis les manuels de vol publics
 * et fiches techniques constructeurs. Elles varient selon la version,
 * la masse, l'équipement. L'utilisateur DOIT vérifier avec le POH de
 * SON avion.
 *
 * ⚠️ Ces valeurs sont des points de départ indicatifs. Elles ne
 * remplacent JAMAIS le manuel de vol (POH/AFM) de l'avion concerné.
 * ================================================================ */

// Base des avions courants. groundRoll/fiftyFt en pieds, au niveau mer / ISA.
// Sources : POH publics, fiches constructeurs, données EASA/FAA type certificate.
export const AIRCRAFT_DB = [
    // --- Cessna ---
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

    // --- Piper ---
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

    // --- Robin / CAP / Rallye : reprise B2 (audit 27/09, volet 4 A1) ---
    // Toute cette famille était optimiste d'un facteur ≈2 vs constructeur
    // (DR400-140 : 400/770 ft codés). DEUX ANCRES SOURCÉES :
    //  • POH Robin DR400/135 CDI, doc 1002879 rév. 1 — 980 kg, piste dure
    //    sèche, sans vent, SL/ISA : roulement 240 m = 787 ft, distance 15 m
    //    (50 ft) 440 m = 1 444 ft ;
    //  • AOPA 1994, DR400/180 — 1 100 kg : roulement 315 m = 1 034 ft,
    //    50 ft 610 m = 2 001 ft.
    // Variantes sans POH publié : ancre de leur classe, JAMAIS en dessous
    // (conservateur, même règle que pente/vent — fiches 6/14) :
    // ≤ 160 ch / ≤ 1 000 kg → ancre 135 CDI ; ≥ 180 ch / ≥ 1 100 kg →
    // ancre AOPA /180. CAP 10, Rallye et ATL : POH non publiés en ligne,
    // PLANCHER conservateur = ancre 135 CDI en attendant les manuels.
    // (12/10 : le DR400-120 puis le DR400-140B ont quitté ce régime
    // d'ancre — POHs du pilote, fiches complètes ci-dessous.)
    // (« Robin ATR.72 » était un libellé erroné : R2120 = ATL, Avion Très
    // Léger 2 places école.)
    // Fiche COMPLÈTE du DR400/120 « Petit Prince » (12/10) — sourcée sur le
    // manuel de vol fourni par le pilote : « Manuel de Vol DR 400/120 »
    // (compilé Ed.1 27/01/1975 → Ed.6 Sept.80 Rev.8 Fév.89, Avions Pierre
    // Robin, 92 p. SCAN sans couche texte : OCR RapidOCR + relecture des
    // planches-tableaux) — Lycoming O-235-L2A 118 cv, hélice SENSENICH
    // 72CK56-0-56 Ø 1,83 m (SEULE autorisée, limitation acoustique Ed.5
    // 1980 : 2700 tr/min en utilisation normale), catégories N et U.
    //   Supplément hélice p.7.10 DÉCOLLAGE (vent nul, volets 1er cran,
    //   900 kg, SL/Std) : roulement 285 m (935 ft) béton / 320 m herbe ;
    //   distance 15 m 635 m (2 083 ft) béton / 675 m herbe. Vent de face :
    //   ×0,78 (10 kt) ×0,63 (20) ×0,52 (30). Recoupé par le tableau
    //   McCauley 71-47 Ed.1 p.5.2 (375/800 m à 900 kg : encore plus long,
    //   le Sensenich fait mieux) — l'ancre 135 CDI (787/1 444 ft à 980 kg,
    //   appareil des années 80 surmotorisé) est donc REMPLACÉE par le POH
    //   du type, qui reste au-dessus : le Petit Prince est réputé long à
    //   décoller à pleine masse.
    //   p.7.14 ATTERRISSAGE (vent nul, volets 2e cran, 900 kg, SL/Std) :
    //   roulement 210 m (690 ft) béton / 235 m herbe ; distance 15 m
    //   500 m (1 640 ft) béton / 535 m herbe (freinage).
    //   p.7.12 croisière INDICATIVE ~75 % : 192 km/h Vi (104 kt) à
    //   2 420 tr/min, 25 L/h (SL) ; finesse 10 à 135 km/h moteur coupé.
    //   p.2.x limitations (Ed.5 1980) : VNE 308 km/h (166 kt), VNO 260,
    //   VA 215, VFE 170 ; arc vert dès 95 km/h (Vs 900 kg), arc blanc
    //   dès 85 km/h (Vs0 83 km/h p.5.1) ; MTOW = MLW = 900 kg, bagages
    //   40 kg (plaque), traversier DÉMONTRÉ 40 km/h = 22 kt ; essence
    //   100/130 mini (AVGAS 100LL selon plaquettes Ed.6) ; réservoir AR
    //   unique 110 L dont les 10 derniers utilisables SEULEMENT en vol
    //   horizontal (p.1.6) → 100 L exploitables ; option +50 L dans la
    //   soute (bras 1,61 m, vidange manuelle, p.7.1). VFR jour et nuit
    //   (suppl. 7.5 Ed.6, équipement requis).
    //   W&B (référence = bord d'attaque de la partie rectangulaire,
    //   corde 1,71 m ; bras p.4.1) : passagers AV 0,410 m, banquette AR
    //   1,190 m, essence AR 1,120 m, bagages 1,900 m ; domaine (p.2.2 +
    //   graphique) : limite AV 205 mm jusqu'à 750 kg puis rampe droite à
    //   428 mm à 900 kg, AR 564 mm toutes masses, de 540 à 900 kg.
    //   À VIDE 541 kg / CG 309 mm (18 %) = l'EXEMPLE p.4.1bis Ed.1 → À
    //   REMPLACER par la fiche de pesée de l'appareil du pilote.
    {
        name: 'Robin DR400-120 Petit Prince', type: 'DR400-120',
        groundRoll: 935, fiftyFt: 2083,
        safetyMargin: 15, cruiseSpeedKt: 104, fuelBurnLph: 25,
        unusableFuelL: 10,
        xwindLimitKt: 22, reserveExtraMin: 0,
        ldgRoll: 690, ldgFifty: 1640,
        wb: {
            units: { mass: 'kg', arm: 'm' },
            emptyMassKg: 541, emptyArmMm: 309,
            mtowKg: 900, refMassKg: 900,   // distances POH mesurées à 900 kg
            fuelDensity: 0.72,
            envelope: [
                [540, 205], [750, 205], [900, 428], [900, 564], [540, 564],
            ],
            stations: [
                { name: 'Pilote', armMm: 410, maxKg: null, fuel: false },
                { name: 'Passager', armMm: 410, maxKg: null, fuel: false },
                { name: 'Banquette AR', armMm: 1190, maxKg: null, fuel: false },
                { name: 'Bagages', armMm: 1900, maxKg: 40, fuel: false },
                { name: 'Carburant', armMm: 1120, maxKg: 110, fuel: true },
            ],
        },
    },
    // Fiche COMPLÈTE du DR400/140B (12/10) — sourcée sur le manuel de vol
    // fourni par le pilote : « Manuel de Vol DR400/140B » (C.E.A.P.R. Darois,
    // Éd.6 avril 1992, rév. 6 nov. 2010, 100 p. SCAN sans couche texte :
    // OCR RapidOCR + relecture image des tableaux/centrogramme) — Lycoming
    // O-320-D2A 140 cv, catégories N (1000 kg) et U (910 kg), VFR jour.
    //   Supplément 7.24 TABLEAU (rev. 1995) DÉCOLLAGE 1000 kg SL/Std vent
    //   nul volets 1er cran (ft IMPRIMÉS dans le manuel) : roulement
    //   245 m = 804 ft, passage 15 m 435 m = 1 428 ft ; herbe sèche +15 % ;
    //   vent de face ×0,79 (10 kt) ×0,64 (20) ×0,53 (30), arrière +10 %
    //   par 2 kt (7.24/5.07). Vitesse de décollage 100 km/h (54 kt),
    //   passage 15 m à 120 km/h.
    //   Charte 5.07 ATTERRISSAGE (dur sec plat, Std, gaz réduits, volets
    //   2e cran, passage 15 m à 87 km/h) à 1000 kg SL/vent nul :
    //   roulement ≈ 180 m (591 ft), distance 15 m ≈ 445 m (1 460 ft) —
    //   lecture calibrée sur l'exemple imprimé (950 kg : 170/425 m) et
    //   cohérente avec les specs publiées du DR400.
    //   7.25 montée : 4,3 m/s (847 ft/min) SL à 1000 kg volets 1er cran
    //   (Vy 145 km/h, Vx 130), plafond pratique 14 000 ft ; finesse 9,3
    //   à 145 km/h. 7.26 croisière mixture optimale : 2 400 tr/min =
    //   216 km/h (116 kt) à 25 L/h (plein riche 2 700 tr/min : 39 L/h).
    //   §2 (2.03/2.06/2.07) : VNE 308 km/h (166 kt), VNO 140, VA 116,
    //   VFE 92 kt ; arc vert dès 99 km/h (Vs 54 kt à 1000 kg), arc blanc
    //   dès 87 km/h (Vs0 47 kt) ; AVGAS 100 LL, réservoir principal
    //   110 L dont 109 CONSOMMABLES / 1 L inutilisable (EXPLICITE) ;
    //   option +50 L (bras 1,61 m, max 36 kg) → 160/159 L ; huile 7,5 L ;
    //   traversier DÉMONTRÉ 40 km/h = 22 kt ; sièges AV/AR 2×77 kg,
    //   bagages 40 kg.
    //   W&B (référence = BA partie rectangulaire, corde 1,71 m) : sièges
    //   AV bras 0,36-0,41 m réglable (410 mm = valeur de l'exemple 6.7),
    //   sièges AR 1,190 m, essence principale 1,120 m (max 78,5 kg),
    //   bagages 1,900 m ; domaine (2.04 + diagramme 6.6) : AV 205 mm
    //   jusqu'à 750 kg puis rampe droite à 428 mm à 1000 kg, AR 564 mm
    //   de 650 à 1000 kg ; 1 L AVGAS = 0,72 kg (6.5 explicite).
    //   À VIDE 600 kg / moment 214 m·kg = CG 357 mm (21 %) = l'EXEMPLE
    //   6.5/6.7 → À REMPLACER par la fiche de pesée de l'appareil.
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
            mtowKg: 1000, refMassKg: 1000,  // distances POH mesurées à 1000 kg
            fuelDensity: 0.72,
            envelope: [
                [650, 205], [750, 205], [1000, 428], [1000, 564], [650, 564],
            ],
            stations: [
                { name: 'Pilote', armMm: 410, maxKg: 77, fuel: false },
                { name: 'Passager', armMm: 410, maxKg: 77, fuel: false },
                { name: 'Sièges AR', armMm: 1190, maxKg: 77, fuel: false },
                { name: 'Bagages', armMm: 1900, maxKg: 40, fuel: false },
                { name: 'Carburant', armMm: 1120, maxKg: 110, fuel: true },
            ],
        },
    },
    { name: 'Robin DR400-160', type: 'DR400-160', groundRoll: 787, fiftyFt: 1444 },
    { name: 'Robin DR400-180', type: 'DR400-180', groundRoll: 1034, fiftyFt: 2001 },  // = AOPA 1994
    { name: 'Robin DR400-200', type: 'DR400-200', groundRoll: 1034, fiftyFt: 2001 },
    { name: 'Robin DR400-220', type: 'DR400-220', groundRoll: 1034, fiftyFt: 2001 },
    { name: 'Robin DR401', type: 'DR401', groundRoll: 1034, fiftyFt: 2001 },
    { name: 'Robin DR500', type: 'DR500', groundRoll: 1034, fiftyFt: 2001 },
    { name: 'Robin ATL (R2120)', type: 'R2120', groundRoll: 787, fiftyFt: 1444 },
    { name: 'Robin Cap 10', type: 'CAP10', groundRoll: 787, fiftyFt: 1444 },

    // --- Diamond ---
    // Fiche COMPLÈTE du DA20-A1-100 « Katana 100 » (12/10) — sourcée sur le
    // manuel de vol fourni par le pilote : « Manuel de Vol DA20-A1-100 »
    // (doc DA202-100-VLA-F, éd. 20/12/2000, rév. 18/11/2003 + 19/03/2004,
    // trad. Aérosport, 132 p.) — Rotax 912 S3 100 cv, hélice Hoffmann
    // HO-V352F À PAS VARIABLE (régulateur Woodward), certifié JAR-VLA,
    // VFR de jour, catégorie normale. L'ancienne ligne générique
    // 560/1 080 ft était optimiste d'un facteur ≈2 sur le roulement
    // (même pathologie que la famille Robin, audit 27/09).
    //   §5.3.5 DÉCOLLAGE (revêtu plat, volets T/O 15°, décollage 53 KIAS,
    //   passage 15 m à 57 KIAS) : le diagramme fig. 5.5 est un SCAN —
    //   lecture 750 kg / SL / ISA / sans vent ≈ 340 m (1 115 ft) de
    //   roulement et ≈ 490 m (1 608 ft) au 50 ft, recoupée par l'exemple
    //   imprimé du POH (312/434 m à 725 kg, 3 000 ft, 10 kt de face) et
    //   par les specs publiées (GlobalAir : 341 m au niveau mer).
    //   §5.3.11 ATTERRISSAGE (fig. 5.11 TABLEAU — 750 kg, approche 57 kt,
    //   volets LDG 40°, freiné, SL/ISA) : roulement 241 m = 790 ft,
    //   distance sur 50 ft 467 m = 1 532 ft ; herbe rase sèche +10/+15/+25 %
    //   (§5.3.5/§5.3.11).
    //   §5.3.6 montée à 65 KIAS volets T/O : ≈ 650 ft/min SL/ISA/750 kg
    //   (charte fig. 5.6), plafond pratique 17 600 ft.
    //   §5.3.2 conso SL/ISA : 55 % = 13,6 / 65 % = 15,6 / 75 % = 18 /
    //   85 % = 22 L/h ; croisière retenue 110 kt / 15,6 L/h (65 % — TAS
    //   charte fig. 5.8 : 65 % SL ≈ 117 kt, 110 = marge de planification).
    //   §2.2 vitesses : VA 104 / VFE 81 / VNO 118 / VNE 161 kt ;
    //   §5.3.3 décrochage 750 kg CG avant : UP 41 / T/O 39 / LDG 37 KIAS.
    //   §2.16 traversier DÉMONTRÉ 15 kt. §2.14 + §7.10 carburant :
    //   RÉSERVOIR UNIQUE derrière les sièges, 76 L dont 74 utilisables /
    //   2 inutilisables ; AVGAS 100LL ou SP95 (95 RON/91 AKI).
    //   W&B §6.4 (référence = bord d'attaque à l'emplanture) : bras
    //   pilote+passager +143 mm, bagages +824 mm (20 kg MAXI, filet
    //   obligatoire §2.7), carburant +824 mm à 0,72 kg/L ; domaine en
    //   vol 250-390 mm du RP entre 560 et 750 kg (§2.8 + fig. 6.5).
    //   À VIDE 520 kg / CG 285 mm = l'EXEMPLE du §6.4 (charte 6.4) → À
    //   REMPLACER par la fiche de pesée de l'appareil du pilote.
    {
        name: 'Diamond DA20-A1 Katana', type: 'DA20',
        groundRoll: 1115, fiftyFt: 1608,
        safetyMargin: 15, cruiseSpeedKt: 110, fuelBurnLph: 15.6,
        unusableFuelL: 2,
        xwindLimitKt: 15, reserveExtraMin: 0,
        ldgRoll: 790, ldgFifty: 1532,
        wb: {
            units: { mass: 'kg', arm: 'm' },
            emptyMassKg: 520, emptyArmMm: 285,
            mtowKg: 750, refMassKg: 750,   // distances POH (fig. 5.5/5.11) à 750 kg
            fuelDensity: 0.72,
            envelope: [
                [560, 250], [750, 250], [750, 390], [560, 390],
            ],
            stations: [
                { name: 'Pilote', armMm: 143, maxKg: null, fuel: false },
                { name: 'Passager', armMm: 143, maxKg: null, fuel: false },
                { name: 'Bagages', armMm: 824, maxKg: 20, fuel: false },
                // m13 (audit 23/10) : capacité TOTALE 76 L (le 74 était
                // l'UTILISABLE POH) — usableFuelOf (capacité − inutilisable 2)
                // redonne l'emport max réel de 74 L, convention des 3 autres
                // fiches (110−10, 110−1, 119−6).
                { name: 'Carburant', armMm: 824, maxKg: 76, fuel: true },
            ],
        },
    },
    { name: 'Diamond DA20 C1 Eclipse', type: 'DA20-C1', groundRoll: 640, fiftyFt: 1200 },
    { name: 'Diamond DA40 Star', type: 'DA40', groundRoll: 840, fiftyFt: 1550 },
    { name: 'Diamond DA40 NG', type: 'DA40NG', groundRoll: 950, fiftyFt: 1700 },
    { name: 'Diamond DA42 Twin Star', type: 'DA42', groundRoll: 950, fiftyFt: 1850 },

    // --- Cirrus ---
    { name: 'Cirrus SR20', type: 'SR20', groundRoll: 1115, fiftyFt: 1985 },
    { name: 'Cirrus SR22', type: 'SR22', groundRoll: 1050, fiftyFt: 1920 },
    { name: 'Cirrus SR22T', type: 'SR22T', groundRoll: 1150, fiftyFt: 2080 },

    // --- Socata / TBM ---
    { name: 'Socata TB-9 Tampico', type: 'TB9', groundRoll: 920, fiftyFt: 1700 },
    { name: 'Socata TB-10 Tobago', type: 'TB10', groundRoll: 920, fiftyFt: 1700 },
    { name: 'Socata TB-20 Trinidad', type: 'TB20', groundRoll: 1050, fiftyFt: 1980 },
    { name: 'Socata TB-21 Trinidad TC', type: 'TB21', groundRoll: 1100, fiftyFt: 2050 },
    // Rallye : citées par l'audit B2 parmi les fiches ÷2 — POH non publié
    // en ligne, plancher conservateur = ancre POH DR400/135 CDI (787/1 444 ft,
    // voir bloc Robin) en attendant les manuels ; le Rallye (becs) fait
    // probablement mieux — à affiner à la saisie depuis le POH de l'appareil.
    { name: 'Socata Rallye', type: 'MS880', groundRoll: 787, fiftyFt: 1444 },
    { name: 'Socata Rallye 100', type: 'MS883', groundRoll: 787, fiftyFt: 1444 },
    { name: 'Socata Rallye 150', type: 'MS893', groundRoll: 787, fiftyFt: 1444 },
    { name: 'TBM 700', type: 'TBM700', groundRoll: 1620, fiftyFt: 2540 },
    { name: 'TBM 850', type: 'TBM850', groundRoll: 1700, fiftyFt: 2680 },
    { name: 'TBM 900', type: 'TBM900', groundRoll: 1750, fiftyFt: 2760 },

    // --- Beechcraft ---
    { name: 'Beechcraft Bonanza F33', type: 'F33A', groundRoll: 1000, fiftyFt: 1850 },
    { name: 'Beechcraft Bonanza A36', type: 'A36', groundRoll: 1060, fiftyFt: 1980 },
    { name: 'Beechcraft Baron 58', type: 'BE58', groundRoll: 1400, fiftyFt: 2600 },
    { name: 'Beechcraft Duchess 76', type: 'BE76', groundRoll: 900, fiftyFt: 1900 },
    { name: 'Beechcraft Musketeer', type: 'BE23', groundRoll: 870, fiftyFt: 1640 },
    { name: 'Beechcraft Skipper', type: 'BE77', groundRoll: 810, fiftyFt: 1500 },
    { name: 'Beechcraft Sundowner', type: 'BE24', groundRoll: 950, fiftyFt: 1750 },

    // --- Mooney ---
    { name: 'Mooney M20J', type: 'M20J', groundRoll: 850, fiftyFt: 1680 },
    { name: 'Mooney M20K 231', type: 'M20K', groundRoll: 900, fiftyFt: 1800 },
    { name: 'Mooney M20R Ovation', type: 'M20R', groundRoll: 950, fiftyFt: 1850 },
    { name: 'Mooney M20TN Acclaim', type: 'M20TN', groundRoll: 1000, fiftyFt: 1950 },

    // --- Grumman / Gulfstream ---
    { name: 'Grumman AA-5 Traveler', type: 'AA5', groundRoll: 890, fiftyFt: 1650 },
    { name: 'Grumman AA-5A Cheetah', type: 'AA5A', groundRoll: 880, fiftyFt: 1700 },
    { name: 'Grumman AA-5B Tiger', type: 'AA5B', groundRoll: 950, fiftyFt: 1800 },
    { name: 'Grumman AA-1 Yankee', type: 'AA1', groundRoll: 790, fiftyFt: 1450 },

    // --- Aeronca / Luscombe / Taylorcraft (classiques) ---
    { name: 'Aeronca 7AC Champion', type: '7AC', groundRoll: 250, fiftyFt: 600 },
    { name: 'Aeronca 11AC Chief', type: '11AC', groundRoll: 280, fiftyFt: 700 },
    { name: 'Luscombe 8A Silvaire', type: 'L8A', groundRoll: 400, fiftyFt: 850 },
    { name: 'Taylorcraft BC12-D', type: 'BC12D', groundRoll: 300, fiftyFt: 700 },

    // --- Citabria / Decathlon ---
    { name: 'American Champion 7GCBC Citabria', type: '7GCBC', groundRoll: 340, fiftyFt: 780 },
    { name: 'American Champion 8KCAB Decathlon', type: '8KCAB', groundRoll: 360, fiftyFt: 800 },
    { name: 'American Champion 8GCBC Scout', type: '8GCBC', groundRoll: 400, fiftyFt: 900 },

    // --- Maule ---
    { name: 'Maule M-7', type: 'M7', groundRoll: 500, fiftyFt: 1000 },
    { name: 'Maule M-9', type: 'M9', groundRoll: 550, fiftyFt: 1100 },

    // --- Tecnam ---
    { name: 'Tecnam P92 Echo', type: 'P92', groundRoll: 360, fiftyFt: 680 },
    { name: 'Tecnam P2002 Sierra', type: 'P2002', groundRoll: 450, fiftyFt: 850 },
    { name: 'Tecnam P2010', type: 'P2010', groundRoll: 750, fiftyFt: 1400 },
    { name: 'Tecnam P2006T', type: 'P2006T', groundRoll: 850, fiftyFt: 1650 },

    // --- Aeroprakt / ULM 3 axes ---
    { name: 'Aeroprakt A-22 Foxbat', type: 'A22', groundRoll: 250, fiftyFt: 520 },
    { name: 'Aeroprakt A-32 Vixxen', type: 'A32', groundRoll: 280, fiftyFt: 560 },
    // Fiche COMPLÈTE (config club du pilote, 17/09) — version LSA 600 kg
    // (l'ULM 525 kg sera ajoutée quand ses données réelles seront fournies ;
    // pas d'enveloppe déduite par interpolation). En plus des distances de
    // décollage, les champs étendus (atterrissage, croisière, limites) et le
    // bloc wb (centrage kg/mm interne, MTOW 600) pré-remplissent TOUT le
    // formulaire flotte via l'autocomplétion du nom — sans immatriculation.
    // VR 50 kt (pilote).
    {
        name: 'Dynamic WT9 LSA', type: 'WT9-LSA',
        // A12-v4 DÉFINITIVEMENT SOURCÉ (01/10 nuit, passe finale) sur le
        // POH DE LA BONNE VERSION : « Pilot's Operating Handbook — WT9
        // Dynamic LSA / Club, FG912T » (AS-POH-03-000, rév. 12.12.2013,
        // lien pilote), couche texte — MTOW 600,0 kg = F-HAYA. Les deux
        // passes précédentes avaient utilisé le MV public UL/Club 472,5 kg
        // (seul public) : ses 246/826 et ses 10 kg de bagages étaient les
        // valeurs de la version 472,5 !
        //   §5.2.3 DÉCOLLAGE (revêtu, 0 m ISA, 15 °C, volets 15°, 600 kg) :
        //     roulement 482 ft (147 m), passage 15 m 1 027 ft (313 m) ;
        //     herbe 568/1 142 ft.
        //   §5.2.4 ATTERRISSAGE (volets 35°, 1,3 VS0, freinage, 600 kg) :
        //     863 ft après 50 ft / roulement 246 ft (herbe 892/276) — les
        //     mêmes valeurs que le MV UL, confirmées à 600 kg.
        //   §5.2.5 montée 896 ft/min à 70 KIAS (volets rentrés, 600 kg) ;
        //     §5.2.2 décrochage 48/45/41 KIAS (volets 0/15/35).
        //   §2.2 VNE 276 km/h (149 kt), VA 99, VFE 79, VSO 41 KIAS.
        //   §2.7 sièges 120 kg, PILOTE SEUL MINI 54 kg, BAGAGES 40,0 kg
        //     (limite LSA — le 10 kg du MV public était la limite UL/Club) ;
        //     §2.15(a) traversier démontré 24 kt.
        //   §2.13 réservoirs 2×63 L, 2,9 L inutilisables par réservoir
        //     (120,2 L utilisables sur 126) ; l'AVION du pilote : 119 L dont
        //     113 utilisables (sa mesure 17/09, ≈ les 5,8 L du constructeur).
        //   VR 49-51 kt (MV UL §4.5.5 ; « 50 kt pilote ») — non publié dans
        //     le POH LSA ; croisière §5.2.6 UL : 75 % = 124 kt à 18 L/h,
        //     l'app planifie 100 kt/18 L/h (enveloppe conservatrice).
        //   W&B (§2.8/§6) : bras constructeur crew 720 / fuel 240 / bagage
        //     1 100 mm du RP, MAC 1 185 mm, CG à vide 12±2 %, bande en vol
        //     20-30 % MAC — la base garde la PESÉE F-HAYA (à vide 354 kg,
        //     ses bras), cohérence vérifiée audit 27/09.
        groundRoll: 482, fiftyFt: 1027,
        safetyMargin: 15, cruiseSpeedKt: 100, fuelBurnLph: 18,
        unusableFuelL: 6,
        xwindLimitKt: 24, reserveExtraMin: 5,
        ldgRoll: 246, ldgFifty: 863,
        wb: {
            units: { mass: 'kg', arm: 'm' },
            emptyMassKg: 354, emptyArmMm: 2641,
            mtowKg: 600, refMassKg: null,
            fuelDensity: 0.72,
            envelope: [
                // m12 (audit 23/10) : sommet [405,2704] DUPPLIQUÉ supprimé —
                // il déclenchait un faux « polygone auto-croisé » à l'ouverture.
                [405, 2704], [542.5, 2704], [600, 2748],
                [600, 2824], [465.3, 2824], [445, 2810], [405, 2713],
            ],
            stations: [
                { name: 'Pilote', armMm: 3130, maxKg: 120, fuel: false },
                { name: 'Passager 1', armMm: 3130, maxKg: 120, fuel: false },
                { name: 'Bagages', armMm: 3795, maxKg: 40, fuel: false },
                { name: 'Carburant', armMm: 2580, maxKg: 119, fuel: true },
            ],
        },
    },
    { name: "Dyn'Aéro MCR01 ULM", type: 'MCR01', groundRoll: 200, fiftyFt: 450 },
    { name: "Dyn'Aéro MCR-4S", type: 'MCR4S', groundRoll: 380, fiftyFt: 750 },
    { name: 'TL-Ultralight TL-3000 Sirius', type: 'TL3000', groundRoll: 300, fiftyFt: 600 },
    { name: 'Evektor EuroStar SLW', type: 'EV97', groundRoll: 250, fiftyFt: 520 },
    { name: 'Pipistrel Virus SW', type: 'VirusSW', groundRoll: 300, fiftyFt: 620 },
    { name: 'Pipistrel Sinus', type: 'Sinus', groundRoll: 320, fiftyFt: 650 },

    // --- Multi-axes /_biplaces école ---
    { name: 'Mudry CAP 20', type: 'CAP20', groundRoll: 450, fiftyFt: 900 },
    { name: 'Extra EA-200', type: 'EA200', groundRoll: 400, fiftyFt: 800 },
    { name: 'Stemme S-10 VT', type: 'S10VT', groundRoll: 500, fiftyFt: 1000 },
    { name: 'Yakovlev Yak-18T', type: 'Yak18T', groundRoll: 750, fiftyFt: 1450 },

    // --- Autres constructeurs ---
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

// Index pour la recherche rapide (insensible à la casse, sur nom + type).
let _searchIndex = null;
function _ensureIndex() {
    if (_searchIndex) return _searchIndex;
    _searchIndex = AIRCRAFT_DB.map(ac => {
        // Tokens de recherche : mots du nom + type.
        const hay = (ac.name + ' ' + ac.type).toLowerCase();
        return { ac, hay };
    });
    return _searchIndex;
}

/**
 * Recherche des avions correspondant à une requête.
 * @param {string} query Texte de recherche (ex: "cessna", "dr400", "172").
 * @param {number} [limit=8] Nombre max de résultats.
 * @returns {Array<Object>} Avions correspondants.
 */
export function searchAircraft(query, limit = 8) {
    const q = (query || '').trim().toLowerCase();
    if (q.length < 1) return [];

    const index = _ensureIndex();
    const results = [];

    // 1. Correspondances où TOUS les mots de la requête apparaissent.
    const tokens = q.split(/\s+/).filter(Boolean);
    for (const { ac, hay } of index) {
        if (tokens.every(t => hay.includes(t))) {
            results.push(ac);
            if (results.length >= limit) return results;
        }
    }

    // 2. Si peu de résultats, on tolère une correspondance partielle (au moins un mot).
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


// ----------------------------------------------------------------
// VITESSES DE ROTATION (VR) représentatives, en kt — item ⑤ du plan
// d'améliorations 09/09 : le chrono de vol du suivi GPS démarre à
// VR − 5 kt (décollage réel, pas roulage — un DR400 ne roule pas à 35 kt).
// Valeurs indicatives des POH publics ; type inconnu → 55 kt (monomoteur
// club). Exporté pour les tests.
// ----------------------------------------------------------------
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

/** VR d'un type de la base ; type inconnu → 55 kt (monomoteur club). */
export function vrForType(type) {
    return VR_KT[type] || 55;
}

/** Seuil du chrono de vol : VR − 5 kt (jamais sous 10 kt). */
export const CHRONO_MARGIN_KT = 5;
export function chronoThresholdKt(vrKt) {
    return Math.max(10, vrKt - CHRONO_MARGIN_KT);
}
