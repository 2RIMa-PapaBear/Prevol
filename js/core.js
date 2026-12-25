import { config } from './config.js';
import { idbOpen, idbGet } from './idb.js';
import { distanceNm } from './geo.js';

export const UNIFIED_RED = "#BF360C";
export const PALETTE = ["#1976D2", "#F57C00", "#00ACC1", "#5D4037", "#3949AB", "#455A64"];
export const REGEX_BLOCKS_PATTERN = /(PROB\d{2}\s+TEMPO|PROB\d{2}|TEMPO|BECMG|NOSIG|FM\d{4,6}Z?|TL\d{4}Z?|AT\d{4}Z?)/g;
export const TEMPO_LINE_COLOR = '#EF4444';
export function isMetarLikeMessage(raw) {
    const u = raw.toUpperCase();
    return u.startsWith('METAR') || u.startsWith('SPECI') || !raw.match(/\d{4}\/\d{4}/);
}
export const rechercheMeteoEnCours = (raw) => /Recherche|Searching/.test(raw);
export const sansMessageMeteo = (raw) => rechercheMeteoEnCours(raw) || /Aucun message|No \S+ message found|Erreur|error/i.test(raw);
export function segmentsColores(raw) {
    if (!raw) return [];
    const metar = isMetarLikeMessage(raw);
    const re = metar ? /(TEMPO|BECMG|NOSIG)/g : new RegExp(REGEX_BLOCKS_PATTERN.source, 'g');
    const cuts = [0]; let m;
    while ((m = re.exec(raw)) !== null) if (m.index > 0) cuts.push(m.index);
    let parts = cuts.map((c, i) => raw.slice(c, cuts[i + 1] ?? raw.length));
    if (!metar) {
        const merged = [];
        for (let i = 0; i < parts.length; i++) {
            if (/^PROB\d{2}\s*$/.test(parts[i]) && i + 1 < parts.length) { merged.push(parts[i] + parts[i + 1]); i++; }
            else merged.push(parts[i]);
        }
        parts = merged;
    }
    let paletteCounter = 0;
    return parts.map((text, idx) => {
        if (metar) {
            if (idx === 0) return { text, color: PALETTE[0], tempo: false };
            if (text.includes('NOSIG')) return { text, color: null, tempo: false };
            if (text.includes('TEMPO')) return { text, color: TEMPO_LINE_COLOR, tempo: true };
            paletteCounter++;
            return { text, color: PALETTE[paletteCounter % PALETTE.length], tempo: false };
        }
        if (text.includes('TEMPO') || /PROB\d{2}/.test(text)) return { text, color: TEMPO_LINE_COLOR, tempo: true };
        if ((text.includes('BECMG') || text.includes('FM')) && idx > 0) paletteCounter++;
        return { text, color: PALETTE[paletteCounter % PALETTE.length], tempo: false };
    });
}
export const CAT_COLORS = {
    VMC:      '#4ADE80',
    MARGINAL: '#38BDF8',
    IMC:      '#F87171',
    NONE:     '#94A3B8',
};
export function catColorRgba(cat, alpha = 0.2) {
    const hex = CAT_COLORS[cat] || CAT_COLORS.NONE;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const I18N = {
    fr: {
        vue3dBouton: "3D",
        vue2dBouton: "2D",
        relief3dExag: "Relief ×{n}",
        notamSofiaIndispo: "Service NOTAM du SIA indisponible. Réessayez avec « Actualiser ». Si l'erreur persiste, SOFIA a peut-être atteint sa limite de dossiers du jour : dans ce cas, le service reprend à 00:00 UTC. Pour un vol avant la reprise, demandez les NOTAM au BRIA.",
        notamSofiaQuota: "SOFIA a atteint sa limite de 9 999 dossiers NOTAM pour aujourd'hui : le service reprend à 00:00 UTC. Le site SOFIA peut être bloqué lui aussi : pour un vol avant la reprise, demandez les NOTAM au BRIA.",
        relief3dInconnu: "Relief indisponible : marge inconnue",
        vue3dChargement: "Calcul de la vue 3D…",
        vue3dEchec: "Vue 3D indisponible, réessayez plus tard",
        azbaAbsent: "Activité RTBA inconnue : relevé AZBA indisponible. Aucune zone RTBA n'est allumée sur la carte ; consultez les NOTAM AZBA.",
        azbaAncien: "Activité RTBA inconnue : dernier relevé AZBA à {h}, il y a plus de 12 h. Consultez les NOTAM AZBA.",
        majDisponible: "Nouvelle version de Prévol disponible. Rechargez pour l'utiliser : la page ouverte peut mal fonctionner d'ici là.",
        majRecharger: "Recharger",
        horsLigneIncomplet: "Copie hors ligne incomplète : certaines fonctions manqueront sans réseau. Reconnectez-vous avant le vol : Prévol la complète dès que le réseau revient.",
        horsLigneCompris: "Compris",
        stockagePlein: "Stockage du navigateur plein : les copies hors ligne (cartes, zones, VAC, cartes météo) ne s'enregistrent plus. Libérez de la place (cartes hors ligne enregistrées) avant de partir sans réseau.",
        stockageEchec: "Le navigateur refuse d'enregistrer les copies hors ligne (cartes, zones, VAC, cartes météo) : sans réseau, elles manqueront. Rechargez la page ; en navigation privée, ce stockage peut être bloqué.",
        vacSousTitreSia: "Carte VAC · Atterrissage à vue · SIA",
        freqSourceBe: "Fréquences : AIP Belgique (skeyes) AD 2.18",
        rwyNoteSia: "★ piste principale · caps et dimensions officiels SIA",
        rwyNoteBe: "★ piste principale · caps vrais et dimensions de l'AIP Belgique (skeyes) AD 2.12",
        rwyNoteOpenaip: "Pistes : openAIP, données non officielles · vérifiez sur la carte du terrain",
        rwyNoteOurairports: "Pistes : OurAirports, données non officielles, absentes de l'AIP Belgique · vérifiez sur la carte du terrain",
        rwyNoteReleve: "position des seuils relevée sur photo satellite, non publiée par l'AIP",
        rwyFermee: "Piste fermée ({notam})",
        rwyFermeeSeuil: "QFU {qfu} fermé ({notam})",
        rwyFermeeNote: "Fermetures lues dans les NOTAM chargés, pour les 6 prochaines heures : vérifiez le dossier NOTAM.",
        freqBePerime: "· cycle AIRAC périmé, vérifiez sur l'AIP belge en vigueur",
        vacSousTitreBe: "Carte VAC · Atterrissage à vue · AIP Belgique",
        zoneSourceBe: "Source : AIP Belgique (skeyes)",
        zoneFrontiereApprochee: "Frontière tracée en ligne droite : vérifier sur la carte officielle",
        vacAbsente: "Pas de carte VAC publiée pour {code} (SIA pour la France, AIP belge pour la Belgique).",
        vacIllisible: "Carte VAC de {code} illisible : la copie enregistrée est effacée, réessayez en ligne.",
        vacBadgeNonVerifie: "enregistrée · cycle {cycle} non vérifié",
        vacBadgeEnregistree: "enregistrée",
        vacBadgeTelechargee: "téléchargée",
        vacPdfEchec: "Le PDF n'a pas pu être produit (saisies comprises). Réessayez, ou ouvrez la carte dans un onglet.",
        elevReliefInconnu: "relief ?",
        elevMargeInconnue: "marge ?",
        altTafEtaDanger: "TAF sous les minima à l'arrivée",
        obstBasePerimee: "Base d'obstacles d'un cycle AIRAC périmé (hors ligne) : des obstacles récents peuvent manquer, vérifiez la carte VAC.",
        parcsAltNonVerifiee: "non vérifiée (relief indisponible)",
        parcsReliefIndispo: "Relief indisponible : la hauteur de 1 000 m sol au-dessus du cœur n'a pas pu être vérifiée.",
        fpEspacesIncomplets: "Espaces aériens incomplets sur cette route : une partie des zones (CTR, TMA, zones R, D, P) n'a pas pu être chargée. Reconnectez-vous et recalculez avant le vol.",
        fpDeclinaisonInconnue: "Déclinaison magnétique inconnue : ces caps ne sont pas calculés et aucun niveau semi-circulaire n'est proposé pour ces branches. Partez de la route vraie (Rv), appliquez la dérive et la déclinaison de la carte, ou rechargez la page une fois le réseau revenu.",
        fpVentIndisponible: "Vent prévu indisponible : cap, vitesse sol, temps de vol et carburant sont calculés sans vent. Prévoyez une marge et recalculez une fois le réseau revenu.",
        nuitSousMini: "Sous la hauteur minimale de nuit : {exige} ft exigés au-dessus du point le plus haut à 8 km{montagne} (FRA.5005 c) 5)). Augmentez l'altitude.",
        nuitMontagne: ", zone montagneuse",
        nuitSousMiniAxe: "Sous la hauteur minimale de nuit : 1 500 ft exigés au-dessus du relief et des obstacles sous la route (FRA.5005 c) 5)). Augmentez l'altitude.",
        nuitSousRelief: "Altitude de croisière SOUS le relief — augmentez l'altitude",
        nuitCtrHoraires: "Hauteur insuffisante si la CTR est active à l'heure du vol : entre sa limite et 12 km, {exige} ft exigés au-dessus du point le plus haut à 8 km{montagne} (FRA.5005 c) 5)). Vérifiez les horaires de la CTR ou augmentez l'altitude.",
        nuitCtrNonLue: "Limites des CTR non chargées : à moins de 12 km d'un aérodrome, la hauteur de nuit peut manquer hors de la CTR ({exige} ft exigés au-dessus du point le plus haut à 8 km{montagne}, FRA.5005 c) 5)). Vérifiez sur la carte.",
        nuitNonVerifiee: "Hauteur de nuit non vérifiée dans un rayon de 8 km",
        nuitEtranger: "Obstacles non connus hors de France : hauteur de nuit vérifiée sur le relief seul",
        nuitMontee: "Montez à {alt} ft avant de vous éloigner de plus de 12 km de {icao}, ou avant la limite de la CTR si elle est plus proche.",
        nuitMonteeTournant: "Montez à {alt} ft avant de passer {icao}.",
        nuitDescente: "En descente, restez à {alt} ft ou plus jusqu'à 12 km de {icao}, ou jusqu'à la limite de la CTR si elle est plus proche.",
        nuitDescenteTournant: "En descente, restez à {alt} ft ou plus jusqu'à {icao}.",
        degObstaclesInconnus: "Dégagement {icao} : obstacles inconnus (étranger ou base non chargée), Z sécu sur le relief seul.",
        degReliefInconnu: "Dégagement {icao} : relief et obstacles non vérifiés, Z sécu non calculée.",
        altMiniNuit: "Altitudes mini pour ces seuls points : de nuit, le point le plus haut à 8 km peut exiger plus (voir « Relief sous la route »).",
        fpEscale: "Escale comptée {min} min : si vous repartez plus tard, calculez la suite à part avec son heure de départ.",
        fpEscales: "Escales comptées {min} min au total : si vous repartez plus tard, calculez la suite à part avec son heure de départ.",
        pdvTitre: "Plan de vol obligatoire",
        pdvFrontiere: "frontière {de}–{vers} franchie {min} après le décollage",
        pdvFrontiereSansHeure: "frontière {de}–{vers} franchie",
        pdvTerrains: "terrains de part et d’autre d’une frontière ({pays})",
        pdvNuit: "vol de nuit vers un autre terrain ou hors des abords",
        pdvNuitCourt: "de nuit",
        pdvRegle: "Un vol qui franchit une frontière exige un plan de vol (SERA.4001 b) 5)).",
        pdvRegleNuit: "Un vol de nuit qui quitte les abords (la CTR, ou 12 km sans CTR) exige un plan de vol (SERA.4001 b) 6)).",
        pdvDelai60: "Dépôt au moins 60 min avant le départ (SERA.4001 d) 3)).",
        pdvDelai30: "Dépôt au moins 30 min avant le départ (FRA.4001 d)).",
        pdvLimite: "Dépôt au plus tard le {j} à {h}, avant le premier départ.",
        pdvBouton: "Préparer le plan de vol",
        pdvDegagement: "Le dégagement {icao} est de l’autre côté d’une frontière : un déroutement exigerait un plan de vol.",
        pdvModalTitre: "Plan de vol OACI",
        pdvTroncon: "Plan de vol {i}/{n} : {dep} → {dest}",
        pdvACompleter: "à compléter",
        pdvCopier: "Copier le message",
        pdvCopie: "Message copié",
        pdvSofia: "Ouvrir SOFIA Briefing",
        pdvFermer: "Fermer",
        pdvAide: "Recopiez ces cases dans SOFIA Briefing (compte obligatoire) ou dictez-les au BNIA de Bordeaux. Vérifiez chaque case : Prévol ne remplit que ce qu’il connaît. Clôturez le plan de vol dès l’arrivée.",
        pdvFirInconnue: "Case 18 : ajoutez EET/ suivi de la FIR d’entrée et de la durée depuis le décollage, que Prévol ne connaît pas pour ce pays.",
        pdvDepose: "Plan de vol déposé",
        pdvCarte: "Frontière {de}–{vers} : plan de vol obligatoire",
        pdvEobtSuivant: "Heure de départ du poste (EOBT, UTC, HHMM)",
        pdvJour: "Jour du départ (UTC, JJ/MM)",
        pdvC7: "7 · Identification",
        pdvC8: "8 · Règles de vol, type de vol",
        pdvC9: "9 · Type d’aéronef / turbulence de sillage",
        pdvC10: "10 · Équipements",
        pdvC13: "13 · Départ et heure (EOBT, UTC)",
        pdvC15: "15 · Vitesse, niveau, route",
        pdvC16: "16 · Destination, durée, dégagement",
        pdvC18: "18 · Renseignements divers",
        pdvC19: "19 · Renseignements complémentaires",
        pdvSaisieImmat: "Immatriculation (case 7)",
        pdvSaisieType: "Type OACI (case 9, ex. DR40)",
        pdvSaisieEquip: "Équipements (case 10, ex. SY/S)",
        pdvSaisieEndurance: "Autonomie (HHMM)",
        pdvSaisiePob: "Personnes à bord",
        pdvSaisieCouleur: "Couleur et marques",
        pdvSaisiePilote: "Commandant de bord",
        pdvPdf: "PLAN DE VOL OBLIGATOIRE : ",
        pdvPdfSuite: "dépôt au moins {min} min avant le départ",
        pdvPdfAutre: "et 1 autre tronçon",
        pdvPdfAutres: "et {n} autres tronçons",
        pays_FR: "France",
        pays_BE: "Belgique",
        pays_LU: "Luxembourg",
        pays_DE: "Allemagne",
        pays_CH: "Suisse",
        pays_IT: "Italie",
        pays_ES: "Espagne",
        pays_AD: "Andorre",
        pays_MC: "Monaco",
        pays_GB: "Royaume-Uni",
        pays_NL: "Pays-Bas",
        pays_AT: "Autriche",
        pays_CZ: "Tchéquie",
        pays_DK: "Danemark",
        pays_IE: "Irlande",
        pays_PL: "Pologne",
        pays_PT: "Portugal",
        pays_GI: "Gibraltar",
        fleetNotSaved: "Fiche avion non enregistrée : le stockage du navigateur est plein ou bloqué. Ces valeurs restent utilisées jusqu'à la fermeture de Prévol ; vérifiez-les avant chaque vol.",
        wbNotSaved: "Chargement non enregistré : le stockage du navigateur est plein ou bloqué. Ces valeurs restent utilisées jusqu'à la fermeture de Prévol ; vérifiez-les avant chaque vol.",
        elevCloudsTitle: " · nuages AROME · type estimé",
        elevCloudsLbl: "Nuages",
        elevCloudChipTitle: "Surligner la couche dans le profil",
        elevFamLayer: "stratiforme",
        elevFamDev: "cumuliforme",
        elevCbPossible: "CB possible, estimé",
        elevCbCheck: "vérifier TEMSI et METAR",
        elevHighClouds: "Nuages hauts présents",
        elevBaseModel: "Base des nuages prévue par AROME, non observée · vérifier METAR et TAF",
        pinsGroupeTitre: "repères à cet endroit",
        pinsGroupeZoom: "Zoomer ici",
        pinsGroupeMonter: "Monter à",
        placeholderIcao: "code oaci ou ville...",
        placeholderTaf: "collez un message taf/metar ici...",
        lblArrival: "Heure d'arrivée prévue (UTC):",
        lblSource: "Source des données :",
        footerSources: "Sources des données et version",
        lblAeroHours: "<i data-lucide='sun' class='icon-sm'></i> <i data-lucide='moon' class='icon-sm'></i> Nuit aéronautique (règlement (UE) 923/2012, art. 2) : la plus prudente des deux limites, fin du crépuscule civil ou coucher du soleil + 30 min (et symétrique le matin).",
        errNoTaf: "Impossible de lire le message météo.",
        errNoData: "Aucune donnée récente trouvée pour",
        errNetwork: "Erreur de connexion. Vérifiez votre réseau.",
        planErrCode: "Fichier refusé : un code de terrain ou de point n’est pas valide. Votre navigation n’a pas été modifiée.",
        planErrPoint: "Fichier refusé : un point n’a pas de coordonnées valides, ou le fichier compte plus de 100 points. Votre navigation n’a pas été modifiée.",
        planErrValeur: "Fichier refusé : une altitude, une vitesse ou une consommation est hors limites. Votre navigation n’a pas été modifiée.",
        errInvalidIcao: "Veuillez entrer un code aéroport valide à 4 lettres.",
        errInvalidHpp: "Format d'heure invalide. Utilisez HH:MM.",
        searchInProgress: "Recherche en cours...",
        localTimeFormat: " (Il est actuellement {time} à {name} : {temp}°C, QNH {qnh} hPa [estimation Open-Meteo])",
        fuseauEstime: "heure de l'appareil, fuseau du terrain inconnu",
        airacMaj: ", mise à jour du {date}",
        airacPerime: " · CYCLE PÉRIMÉ (le {date}), mettez les données à jour",
        airacPerimeTitre: "Les données SIA (espaces, VAC, pistes) datent d'un cycle AIRAC expiré.",
        stationRemplacement: "{code} à {nm} NM",
        footerWarning: "Avertissement : outil d’aide à la préparation du vol. Il ne remplace ni les sources officielles (SIA, SOFIA, Météo-France), ni le manuel de vol, ni le jugement du pilote ; le commandant de bord reste seul responsable de ses décisions.",
        legClr: "Clair", legFew: "Peu", legSct: "Épars",
        legBkn: "Fragmenté", legOvc: "Couvert", legVv: "Invisible",

        lblCloud: "Plafond",
        lblWeather: "Météo",
        lblWind: "Vent moyen\n(KT)",
        lblSun: "Soleil",
        lgSunDay: "Jour", lgSunLow: "Soleil bas (< 6°)", lgTwilight: "Crépuscule civil", lgNightMoon: "Nuit aéro (lune du jour)", lgSunrise: "Lever", lgSunset: "Coucher",
        lblTemp: "T° / Rosée",
        lblQnh: "QNH",
        lblTafTemp: "Temp°",

        txtMax: "Max", txtMin: "Mini", prefixLight: "Faible ", prefixHeavy: "Forte ", prefixVicinity: "À proximité : ",
        validFrom: "du", validTo: "au", validAt: "à", validH: "h00",
        lblAirport: "Aéroport :", lblSearching: "(Recherche du nom...)", lblObservation: "Observation :",
        aeroDay: "Jour aéro", aeroNight: "Nuit aéro", toggleLangTitle: "Passer en anglais",
        btnAddFavorite: "<i data-lucide='star' class='icon-sm'></i> Ajouter aux favoris",
        nightModeTitle: "Basculer thème clair/sombre",
        favorisTitle: "<i data-lucide='star' class='icon-sm'></i> Favoris",
        favorisEmpty: "Aucun favori. Ajoutez un aéroport avec le bouton ci-dessous.",
        ventMesurePlace: "Vent mesuré sur le terrain (station à {km} km)",
        ventMesureProche: "Vent mesuré à {km} km",
        ventMesureEnvirons: "Vent aux environs, à {km} km",
        ventMesureCalme: "calme",
        ventMesureVariable: "direction inconnue",
        ventMesureRafales: "rafales {kt} kt",
        ventMesureSource: "Station {nom} · {heure}, il y a {age} · Météo-France, mesure brute",
        ventPrevuTitre: "Vent prévu sur le terrain, prochaines heures",
        nuagesBouton: "Nuages",
        nuagesInfo: "Nuages prévus par le modèle AROME de Météo-France, France et abords, 12 heures à venir",
        nuagesBas: "Bas",
        nuagesMoyen: "Moyen",
        nuagesHaut: "Haut",
        nuagesBasInfo: "Sous 8 200 ft environ au-dessus du relief",
        nuagesMoyenInfo: "De 8 200 à 16 400 ft environ au-dessus du relief",
        nuagesHautInfo: "Au-dessus de 16 400 ft environ",
        nuagesHeure: "Heure de la prévision des nuages",
        nuagesSource: "prévision AROME, calcul de {calcul}",
        nuagesCharge: "chargement…",
        nuagesAbsents: "indisponible : {etages}",
        nuagesNote: "Quantité de nuages, pas la hauteur de leur base : plafond dans les METAR et TAF. Bas : sous 8 200 ft environ.",
        ventPrevuRafale: "raf. {kt} kt",
        ventPrevuSource: "Maximum de chaque heure · modèle AROME (Météo-France, via Open-Meteo), prévision et non observation",
        warnClosest: "Attention : aucun message {type} pour {req}, affichage du terrain le plus proche ({found}).",
        warnNearestPlace: "Station la plus proche de « {req} » : {found}.",
        errNoMsgNear: "Aucun message {type} trouvé près de {req}.",
        errDb: "Erreur : impossible de contacter la base de données des aéroports.",
        errZone: "Erreur : aucun aéroport compatible trouvé dans la zone.",
        minimaTitle: "<i data-lucide='settings' class='icon-sm'></i> Réglages des minimums VFR",
        lblCeiling: "Plafond (ft)",
        lblVisi: "Visibilité (m)",
        lblWindThreshold: "Vent (kt)",
        lblGusts: "Rafales (kt)",
        lblTemperature: "Température (°C)",
        lblQnhThreshold: "QNH (hPa)",
        lblWarning: "Préavis (Orange)",
        lblDanger: "Danger (Rouge)",
        lblHigh: "Haut",
        lblLow: "Bas",
        btnSave: "Enregistrer les seuils",
        btnReset: "Valeurs par défaut",
        noAlerts: "<i data-lucide='check-circle' class='icon-sm'></i> Conditions VFR OK",
        lblPlannedArrival: "Heure d'arrivée prévue :",
        lblCeilingUnlimited: "Illimité",
        lblCeilingUnknown: "Plafond inconnu",
        lblCatUnknown: "INCONNU",
        lblCatUnknownSub: "VMC non confirmées",
        lblErrorPrefix: "Erreur : ",
        lblGraphTz: "Heures du graphique : UTC (Zulu)",
        lblMetarFrom: "METAR de",
        lblTafFrom: "TAF de",
        alertCeilingWarn: "Plafond bas",
        alertCeilingDang: "Plafond critique",
        alertVisiWarn: "Visibilité réduite",
        alertVisiDang: "Visibilité critique",
        alertWindWarn: "Vent fort",
        alertWindDang: "Vent très fort",
        alertGustWarn: "Rafales fortes",
        alertTempHigh: "Forte chaleur",
        alertTempLow: "Grand froid",
        alertQnhHigh: "QNH très élevé",
        alertQnhLow: "QNH très bas",
        alertGustDang: "Rafales critiques",
        alertsTitle: "ALERTES MINIMA VFR",
        configThresholds: "Configurer",
        noRecentSearch: "Aucune recherche récente.",
        clearHistory: "Vider l'historique",
        alertThunderstorm: "Orage",
        alertCumulonimbus: "Cumulonimbus",
        alertToweringCu: "Cumulus bourgeonnants (TCU)",
        lblCeilingNcd: "Aucun nuage détecté (AUTO)",
        alertHail: "Grêle",
        alertIcing: "Givrage",
        dicoMeteo: {
            "RA":"Pluie","SN":"Neige","DZ":"Bruine","GR":"Grêle","GS":"Grésil",
            "SG":"Neige en grains","IC":"Cristaux de glace","PL":"Granules de glace",
            "SH":"Averse","TS":"Orage","FZ":"Se congelant","BC":"Bancs",
            "BL":"Chasse-haute","DR":"Chasse-basse","MI":"Mince","PR":"Partiel",
            "FG":"Brouillard","BR":"Brume","HZ":"Brume sèche","FU":"Fumée",
            "VA":"Cendres","DU":"Poussière","SA":"Sable",
            "SS":"Tempête de sable","DS":"Tempête de poussière","SQ":"Grains",
            "FC":"Trombe","PO":"Tourbillons de poussière",
            "NSW":"Fin Phéno","VV///":"Ciel invisible"
        },
        lblWidgetVisi: "Visibilité",
        lblWidgetCeiling: "Plafond",
        lblWidgetTemp: "Température",
        lblWidgetTempDew: "Temp / Rosée",
        lblIcingCellShort: "Cellule",
        lblIcingCarbShort: "Carburateur",
        lblTempShort: "Temp",
        lblDewShort: "Rosée",
        lblWidgetSpread: "Écart",
        lblWidgetQnh: "Pression (QNH)",
        lblWidgetGust: "Rafales",
        lblWidgetCalm: "Calme",
        lblWidgetUnlimited: "Illimité",
        lblWidgetIcing: "Givrage",
        lblIcingOk: "Aucun risque",
        lblIcingCaution: "Risque modéré",
        lblIcingDanger: "Risque élevé",
        lblWidgetIcingCell: "Givrage cellule",
        lblWidgetIcingCarb: "Givrage carbu",
        lblCarbSerious: "Sévère à toutes puissances",
        lblCarbModerate: "Modéré en croisière, sévère en descente",
        lblCarbDescent: "Sévère en descente",
        lblCarbLight: "Léger, à surveiller",
        lblCarbNone: "Faible ou nul",
        tipIcingCell: "Givrage de la cellule (structure) : isotherme 0°C vs plafond nuageux + analyse T / point de rosée (zone critique −2 à +2 °C en air humide). Ne concerne pas le carburateur.",
        tipCarbChart: "Diagramme givrage carburateur AESA / FFA : T {t} °C / Td {td} °C (écart {s} °C)",
        lblCarbDiagTitle: "Diagramme de givrage carburateur",
        lblCarbDiagSituation: "{icao}Température {t} °C, point de rosée {td} °C (écart {s} °C)",
        lblCarbDiagNoPoint: "Point de rosée non publié : la situation ne peut pas être placée sur le diagramme.",
        lblCarbDiagOffScale: "point hors de l'échelle du diagramme, placé sur le bord",
        lblCarbDiagNote: "Diagramme AESA repris par la FFA : aide de sensibilisation, le même pour tous les moteurs. Le manuel de vol de votre avion prime.",
        lblCarbDiagClose: "Fermer",
        lblModelCompare: "Modèles",
        lblModelCompareAt3h: "à H+3",

        mapLayerRadar: "Radar",
        mapLayerAirspaces: "Espaces",
        mapRadarPlay: "Lecture",
        mapRadarPause: "Pause",
        mapRadarAnimationClock: "Horloge animation",
        mapRadarLayers: "Couches radar",
        mapAirspacesTitle: "Espaces aériens (CTR, TMA, classes...)",
        mapPrecipAnimation: "Animation précipitations",

        freqsAndAirfieldInfo: "Fréquences & info terrain",

        cockpitModeTitle: "Briefing express (vue cockpit)",
        shareTitle: "Partager ce briefing",

        watchdogTitle: "Surveillance des favoris",
        uiTitle: "Prévol",
        uiSubtitle: "Briefing VFR complet<br><span class='sub-l2'>de la météo au dossier de vol</span>",
        presentation: 'Présentation', noticeBtn: "Notice",
        discordBtn: "Discord",
        utilExpress: "Briefing express", utilShare: "Partager", utilAlerts: "Alertes",
        demBandeau: "Prévol déménage sur prevol-vfr.fr. Votre flotte, vos réglages et vos vols enregistrés ici ne suivent pas seuls : emportez-les en deux clics.",
        demBouton: "Emporter mes données", demPlusTard: "Plus tard", demSansDonnees: "Continuer sans mes données", demOuvrir: "Ouvrir prevol-vfr.fr",
        demBloque: "La fenêtre n’a pas pu s’ouvrir : autorisez les fenêtres surgissantes pour ce site, puis réessayez.",
        demEnCours: "Transfert en cours…", demFait: "Données transférées. Continuez sur prevol-vfr.fr.",
        demAnnule: "Transfert annulé : les données de prevol-vfr.fr sont gardées.",
        demTitre: "Déménagement de vos données",
        demSansOrigine: "Ouvrez cette page depuis l’ancienne adresse de Prévol, avec le bouton « Emporter mes données ».",
        demAttente: "En attente des données de l’ancienne adresse…",
        demConflit: "prevol-vfr.fr contient déjà des données. Les remplacer par celles de l’ancienne adresse ?",
        demRemplacer: "Remplacer", demGarder: "Garder les données actuelles",
        demConfirmer: "{o} envoie vos données Prévol : {r} réglages et {e} enregistrements (vols et dossier). Acceptez seulement si vous venez de toucher « Emporter mes données » à cette adresse.",
        demAccepter: "Transférer mes données", demRefuser: "Refuser",
        demHttp: "Cette adresse n’est pas protégée (http) : après le transfert, vérifiez les avions de votre flotte.",
        demCodeIgnore: "Votre code de synchronisation n’a pas été repris, car l’ancienne adresse n’est pas protégée (http). Saisissez-le dans Réglages › Synchronisation.",
        demResultat: "C’est fait : {r} réglages et {e} enregistrements transférés.",
        demErreur: "Le transfert a échoué. Vos données restent intactes à l’ancienne adresse : réessayez depuis celle-ci.",
        syncMenu: "Synchronisation", syncTitre: "Synchroniser mes appareils", syncFermer: "Fermer",
        syncIntro: "Retrouvez votre flotte, vos favoris, vos réglages et vos vols enregistrés sur le téléphone et l’ordinateur. Un code secret relie vos appareils : saisissez le même code sur chacun.",
        syncConfidentialite: "Vos données sont chiffrées sur cet appareil avant l’envoi. Le serveur ne garde qu’un bloc illisible : sans votre code, personne ne peut le lire, pas même l’auteur de Prévol. Aucun compte, aucune adresse e-mail.",
        syncCreer: "Créer un code", syncSaisirLbl: "Vous avez déjà un code ?", syncUtiliser: "Utiliser ce code",
        syncLienRecu: "Ce code vient d’un lien ou d’un QR code. Utilisez-le seulement s’il est à vous : toute personne qui connaît ce code peut lire et modifier votre flotte, vos réglages et vos vols.",
        syncNouveauCode: "Voici votre code de synchronisation. Sur votre autre appareil, scannez le QR code ou saisissez le code dans Réglages › Synchronisation.",
        syncAvertissement: "Notez ce code et gardez-le en lieu sûr. S’il est perdu, les données du serveur sont perdues : personne ne peut le retrouver. Votre flotte reste toujours exportable en fichier.",
        syncActiver: "J’ai noté le code, activer", syncAnnuler: "Annuler",
        syncActif: "La synchronisation est active sur cet appareil.",
        syncVoirCode: "Afficher le code", syncMasquerCode: "Masquer le code",
        syncDerniere: "Dernière synchronisation :", syncJamais: "Pas encore synchronisé.",
        syncMaintenant: "Synchroniser maintenant", syncDesactiver: "Désactiver sur cet appareil", syncEffacer: "Effacer du serveur",
        syncConfirmDesactiver: "Cet appareil oubliera le code. Vos données restent sur cet appareil et sur le serveur. Notez le code avant si vous ne l’avez pas ailleurs.",
        syncConfirmEffacer: "Le bloc chiffré sera effacé du serveur pour tous vos appareils. Les données de chaque appareil restent en place.",
        syncConflit: "Cet appareil et le serveur ont été modifiés chacun de leur côté. Quelle version voulez-vous garder ? L’autre sera remplacée.",
        syncAbsent: "Le serveur n’a plus vos données : elles ont été effacées depuis un autre appareil, ou oubliées. Celles de cet appareil sont intactes. Voulez-vous les renvoyer au serveur, ou arrêter la synchronisation ici ?",
        syncRenvoyer: "Renvoyer mes données", syncGarderLocal: "Garder cet appareil", syncPrendreServeur: "Prendre les données du serveur",
        syncEnCours: "Synchronisation…", syncEnvoye: "Données envoyées.", syncAJour: "Tout est à jour.",
        syncRecu: "Données reçues : rechargement…", syncEfface: "Données effacées du serveur.",
        syncCodeInvalide: "Code invalide : 26 signes, lettres et chiffres de 2 à 9 (ni 0, ni 1, ni O, ni I).",
        syncErrServeur: "Serveur de synchronisation injoignable. Réessayez plus tard.",
        syncErrReseau: "Pas de connexion. La synchronisation reprendra plus tard.",
        syncErrStockage: "Synchro incomplète : le stockage du navigateur est plein. Rien n'a été modifié sur cet appareil ; libérez de la place (cartes hors ligne enregistrées), puis relancez la synchro.",
        syncErrDebit: "Trop de tentatives : patientez une minute.",
        syncErrJour: "Trop de synchronisations aujourd'hui depuis cette connexion internet. Réessayez demain ou avec une autre connexion. Vos données restent sur cet appareil.",
        syncErrTaille: "Données trop volumineuses pour la synchronisation.",
        syncErrBloc: "Les données du serveur sont illisibles avec ce code.",
        syncQrAlt: "QR code du lien de synchronisation",
        utilSettings: "Réglages", settingsLang: "English", settingsFleet: "Flotte", settingsFleetTitle: "Gérer les avions de la flotte", settingsCompteur: "Comptage anonyme", settingsCompteurTitle: "Compte les appareils qui utilisent Prévol, sans identifiant ni donnée personnelle. Décochez pour ne pas être compté.", settingsNight: "Qualifié VFR de nuit", settingsNightTitle: "Cochez si vous détenez la qualification VFR de nuit : la nuit passe de NO-GO à PRUDENCE sur un avion autorisé de nuit",
        railTitle: "Briefing", railAria: "Étapes du briefing", tabsAria: "Sections du briefing",
        rail_ok: "fait", rail_warn: "à vérifier", rail_bad: "bloquant",
        tabState_ok: "fait", tabState_warn: "à faire", tabState_bad: "alerte",
        prepTitle: "Préparation", prepTodo: "à compléter :", prepDone: "complète",
        tab_meteo: "Météo", tab_route: "Route", tab_avion: "Avion", tab_dossier: "Dossier", tab_carte: "Carte",
        editorExpand: "Afficher tout le message", editorCollapse: "Réduire le message",
        noticeBtnTitle: "Ouvrir la notice complète",
        discordBtnTitle: "Rejoindre la communauté Prévol sur Discord",
        flightModeTitle: "Basculer entre vol local et navigation",
        flightModeLocal: "Local",
        flightModeNav: "Navigation",
        searchRecentTitle: "Recherches récentes",
        historyTitle: "<i data-lucide='history' class='icon-sm'></i> Historique récent",
        alternatesTitle: "Dégagements possibles (terrains de déroutement)",
        regionalMapTitle: "Carte régionale",
        routeFrom: "Départ",
        routeTo: "Destination",
        routeToPlaceholder: "ex : LFPO ou Poitiers",
        routeFromPlaceholder: "ex : LFRV ou Vannes",
        mapNoMetar: "Sans METAR",
        mapCurrentApt: "Terrain courant",
        legItiRadio: "Itinéraire obligatoire avec contact radio",
        legItiSansRadio: "Itinéraire obligatoire sans contact radio",
        legItiReco: "Itinéraire recommandé",
        legItiSpec: "Itinéraire spécialisé",
        legItiSens: "Sens unique",
        legPtObl: "Point de report obligatoire",
        legPtDem: "Point de report sur demande",
        mapCatVmc: "VMC : VFR possible",
        mapCatLim: "Limite : minima proches",
        mapCatImc: "IMC : VFR non autorisé",
        depBtn: "METAR départ",
        destBtn: "TAF destination",
        depBtnTitle: "Afficher le METAR du terrain de départ",
        destBtnTitle: "Afficher le TAF du terrain de destination",
        langToggleAria: "Basculer entre français et anglais",
        fetchMetarAria: "Télécharger METAR",
        fetchTafAria: "Télécharger TAF",
        nightModeAria: "Basculer thème clair/sombre",
        cockpitModeAria: "Briefing express",
        shareAria: "Partager",
        watchdogAria: "Alertes : surveillance des favoris",
        nzLvl_critique: "Critique",
        nzLvl_attention: "Attention",
        nzLvl_info: "Info",
        nzKind_ad_closed: "Terrain fermé",
        nzKind_ad_vfr_closed: "Terrain fermé aux VFR",
        nzKind_ad_restricted: "Terrain à usage restreint",
        nzKind_rwy_closed: "Piste fermée",
        nzKind_rwy_vfr_closed: "Piste interdite aux VFR",
        nzKind_rwy_distances: "Distances de piste modifiées",
        nzKind_rwy_limited: "Restriction de piste",
        nzKind_taxiway: "Voie de circulation fermée ou limitée",
        nzKind_fuel: "Carburant",
        nzKind_lighting: "Balisage hors service",
        nzKind_vfr_prohibited: "VFR interdit",
        nzKind_zone_active: "Zone R, P ou D active",
        nzKind_zone_info: "Espace aérien modifié",
        nzKind_firing: "Tirs",
        nzKind_parachute: "Parachutage ou treuillage",
        nzKind_activity: "Activité aérienne particulière",
        nzKind_ats: "Services ATS modifiés",
        nzKind_gnss: "GNSS perturbé",
        nzKind_comms: "Fréquence ou moyen radio modifié",
        nzKind_obstacle: "Obstacle",
        nzKind_works: "Travaux",
        nzKind_birds: "Péril aviaire",
        nzKind_unserviceable: "Équipement hors service",
        nzKind_other: "Information",
        nzKind_zone_sup: "Zone temporaire (AIP SUP) : surveiller son activation",
        nzKind_navaid: "Radionavigation ou procédure",
        nzNote_text_only: "repéré dans le texte, code Q générique : à vérifier",
        nzNote_suspended: "activité suspendue ou annulée",
        nzNote_not_planned_ad: "terrain hors départ, arrivée et dégagement",
        nzNote_out_window: "hors de la fenêtre de vol",
        nzNote_starts_later: "débute après le vol ({at})",
        nzNote_out_hours: "hors des horaires D) pendant le vol",
        nzNote_check_hours: "horaires D) à vérifier",
        nzNote_sr_ss_off: "inactif pendant le vol : actif du lever au coucher du soleil (SR-SS)",
        nzNote_sr_ss_until: "actif jusqu'au coucher du soleil ({at}, SR-SS)",
        nzNote_sr_ss_from: "actif dès le lever du soleil ({at}, SR-SS)",
        nzNote_sr_ss_check: "actif du lever au coucher du soleil (SR-SS) : à vérifier pour un vol de nuit",
        nzNote_above: "au-dessus de votre altitude de croisière",
        nzNote_night_only: "ne concerne que le vol de nuit",
        nzNote_retained_rwy: "concerne la piste sélectionnée {rwy}",
        nzNote_retained_rwy_closed: "piste {rwy} fermée : choisissez une autre piste",
        nzNote_other_rwy: "piste sélectionnée {rwy} non concernée : à revoir si le vent change",
        nzBannerTitle: "Points à surveiller pour ce vol",
        nzBannerNone: "Aucun NOTAM critique ni à surveiller pour ce vol.",
        nzBannerWindow: "Vol analysé du {from} au {to}",
        nzBannerAlt: "croisière {alt} ft",
        nzBannerNight: "de nuit",
        nzBannerDay: "de jour",
        nzBannerInfo: "{n} autres NOTAM classés « Info »",
        nzDisclaimer: "Tri automatique d’aide à la lecture : il ne remplace pas la lecture de tous les NOTAM.",
        nzGoTo: "Voir le NOTAM",
        notamAgeAging: "dossier NOTAM chargé il y a {age} : pensez à l’actualiser",
        notamAgeOld: "dossier NOTAM chargé il y a {age} : actualisez-le avant de partir"
    },
    en: {
        vue3dBouton: "3D",
        vue2dBouton: "2D",
        relief3dExag: "Terrain ×{n}",
        notamSofiaIndispo: "The French SIA NOTAM service is unavailable. Try again with “Refresh”. If the error persists, SOFIA may have reached its daily briefing limit: in that case, service resumes at 00:00 UTC. For a flight before then, ask the BRIA (French briefing office) for the NOTAMs.",
        notamSofiaQuota: "SOFIA has reached its limit of 9,999 NOTAM briefings for today: service resumes at 00:00 UTC. The SOFIA website may be blocked too: for a flight before then, ask the BRIA (French briefing office) for the NOTAMs.",
        relief3dInconnu: "Terrain unavailable: margin unknown",
        vue3dChargement: "Building 3D view…",
        vue3dEchec: "3D view unavailable, try again later",
        azbaAbsent: "RTBA activity unknown: AZBA survey unavailable. No RTBA area is lit on the map; check the AZBA NOTAMs.",
        azbaAncien: "RTBA activity unknown: last AZBA survey at {h}, more than 12 h ago. Check the AZBA NOTAMs.",
        majDisponible: "A new version of Prévol is available. Reload to use it: the open page may not work properly until then.",
        majRecharger: "Reload",
        horsLigneIncomplet: "Offline copy incomplete: some features will be missing without a network. Reconnect before your flight: Prévol completes it as soon as the network is back.",
        horsLigneCompris: "Got it",
        stockagePlein: "Browser storage full: offline copies (maps, airspaces, VAC charts, weather charts) are no longer saved. Free up space (saved offline maps) before flying without a network.",
        stockageEchec: "The browser refuses to save offline copies (maps, airspaces, VAC charts, weather charts): they will be missing without a network. Reload the page; private browsing may block this storage.",
        vacSousTitreSia: "VAC · Visual approach · SIA",
        freqSourceBe: "Frequencies: Belgian AIP (skeyes) AD 2.18",
        rwyNoteSia: "★ main runway · official SIA data",
        rwyNoteBe: "★ main runway · true bearings and dimensions from the Belgian AIP (skeyes) AD 2.12",
        rwyNoteOpenaip: "Runways: openAIP, unofficial data · check the aerodrome chart",
        rwyNoteOurairports: "Runways: OurAirports, unofficial data, not in the Belgian AIP · check the aerodrome chart",
        rwyNoteReleve: "threshold positions taken from satellite imagery, not published in the AIP",
        rwyFermee: "Runway closed ({notam})",
        rwyFermeeSeuil: "RWY {qfu} closed ({notam})",
        rwyFermeeNote: "Closures read from the loaded NOTAMs, for the next 6 hours: check the NOTAM briefing.",
        freqBePerime: "· expired AIRAC cycle, check the current Belgian AIP",
        vacSousTitreBe: "VAC · Visual approach · Belgian AIP",
        zoneSourceBe: "Source: Belgian AIP (skeyes)",
        zoneFrontiereApprochee: "Border drawn as a straight line: check the official chart",
        vacAbsente: "No published VAC for {code} (SIA for France, Belgian AIP for Belgium).",
        vacIllisible: "{code} VAC unreadable: the stored copy has been deleted, try again online.",
        vacBadgeNonVerifie: "stored · cycle {cycle} not checked",
        vacBadgeEnregistree: "stored",
        vacBadgeTelechargee: "downloaded",
        vacPdfEchec: "The PDF could not be produced (with your entries). Try again, or open the chart in a tab.",
        elevReliefInconnu: "terrain ?",
        elevMargeInconnue: "margin ?",
        altTafEtaDanger: "TAF below minima at ETA",
        obstBasePerimee: "Obstacle database from an expired AIRAC cycle (offline): recent obstacles may be missing, check the VAC chart.",
        parcsAltNonVerifiee: "not checked (terrain unavailable)",
        parcsReliefIndispo: "Terrain unavailable: the 1,000 m AGL height over the core could not be checked.",
        fpEspacesIncomplets: "Incomplete airspace on this route: some areas (CTR, TMA, R, D, P zones) could not be loaded. Reconnect and recompute before your flight.",
        fpDeclinaisonInconnue: "Magnetic declination unknown: these headings are not computed and no semi-circular level is offered for these legs. Start from the true track (TT), apply drift and the chart declination, or reload the page once the network is back.",
        fpVentIndisponible: "Forecast wind unavailable: heading, ground speed, flight time and fuel are computed with no wind. Allow a margin and recompute once the network is back.",
        nuitSousMini: "Below the minimum night height: {exige} ft required above the highest point within 8 km{montagne} (FRA.5005 c) 5)). Climb higher.",
        nuitMontagne: ", mountainous area",
        nuitSousMiniAxe: "Below the minimum night height: 1,500 ft required above terrain and obstacles along the route (FRA.5005 c) 5)). Climb higher.",
        nuitSousRelief: "Cruise altitude BELOW terrain — climb higher",
        nuitCtrHoraires: "Height too low if the CTR is active at flight time: between its boundary and 12 km, {exige} ft required above the highest point within 8 km{montagne} (FRA.5005 c) 5)). Check the CTR hours or climb higher.",
        nuitCtrNonLue: "CTR boundaries not loaded: within 12 km of an aerodrome, the night height may be too low outside the CTR ({exige} ft required above the highest point within 8 km{montagne}, FRA.5005 c) 5)). Check on the chart.",
        nuitNonVerifiee: "Night height not checked within 8 km",
        nuitEtranger: "Obstacles unknown outside France: night height checked against terrain only",
        nuitMontee: "Climb to {alt} ft before going more than 12 km from {icao}, or before the CTR boundary if it is closer.",
        nuitMonteeTournant: "Climb to {alt} ft before passing {icao}.",
        nuitDescente: "On descent, stay at {alt} ft or above until 12 km from {icao}, or until the CTR boundary if it is closer.",
        nuitDescenteTournant: "On descent, stay at {alt} ft or above until {icao}.",
        degObstaclesInconnus: "Alternate {icao}: obstacles unknown (abroad or database not loaded), safe altitude based on terrain only.",
        degReliefInconnu: "Alternate {icao}: terrain and obstacles not checked, safe altitude not computed.",
        altMiniNuit: "Minimum altitudes for these points only: at night, the highest point within 8 km may require more (see “Terrain clearance”).",
        fpEscale: "Stop counted as {min} min: if you leave later, compute the rest of the flight separately with its own departure time.",
        fpEscales: "Stops counted as {min} min in total: if you leave later, compute the next legs separately with their own departure time.",
        pdvTitre: "Flight plan required",
        pdvFrontiere: "{de}–{vers} border crossed {min} after take-off",
        pdvFrontiereSansHeure: "{de}–{vers} border crossed",
        pdvTerrains: "airfields on both sides of a border ({pays})",
        pdvNuit: "night flight to another aerodrome or beyond the vicinity",
        pdvNuitCourt: "at night",
        pdvRegle: "A flight across a border requires a flight plan (SERA.4001 b) 5)).",
        pdvRegleNuit: "A night flight that leaves the aerodrome vicinity (the CTR, or 12 km without a CTR) requires a flight plan (SERA.4001 b) 6)).",
        pdvDelai60: "File at least 60 min before departure (SERA.4001 d) 3)).",
        pdvDelai30: "File at least 30 min before departure (FRA.4001 d)).",
        pdvLimite: "File by {h} on {j} at the latest, before the first departure.",
        pdvBouton: "Prepare the flight plan",
        pdvDegagement: "The alternate {icao} is across a border: a diversion would require a flight plan.",
        pdvModalTitre: "ICAO flight plan",
        pdvTroncon: "Flight plan {i}/{n}: {dep} → {dest}",
        pdvACompleter: "to complete",
        pdvCopier: "Copy the message",
        pdvCopie: "Message copied",
        pdvSofia: "Open SOFIA Briefing",
        pdvFermer: "Close",
        pdvAide: "Copy these items into SOFIA Briefing (account required) or read them to the Bordeaux BNIA. Check every item: Prévol only fills in what it knows. Close the flight plan as soon as you land.",
        pdvFirInconnue: "Item 18: add EET/ followed by the entry FIR and the time from take-off, which Prévol does not know for this country.",
        pdvDepose: "Flight plan filed",
        pdvCarte: "{de}–{vers} border: flight plan required",
        pdvEobtSuivant: "Off-block time (EOBT, UTC, HHMM)",
        pdvJour: "Departure day (UTC, DD/MM)",
        pdvC7: "7 · Aircraft identification",
        pdvC8: "8 · Flight rules, type of flight",
        pdvC9: "9 · Aircraft type / wake turbulence",
        pdvC10: "10 · Equipment",
        pdvC13: "13 · Departure and time (EOBT, UTC)",
        pdvC15: "15 · Speed, level, route",
        pdvC16: "16 · Destination, EET, alternate",
        pdvC18: "18 · Other information",
        pdvC19: "19 · Supplementary information",
        pdvSaisieImmat: "Registration (item 7)",
        pdvSaisieType: "ICAO type (item 9, e.g. DR40)",
        pdvSaisieEquip: "Equipment (item 10, e.g. SY/S)",
        pdvSaisieEndurance: "Endurance (HHMM)",
        pdvSaisiePob: "Persons on board",
        pdvSaisieCouleur: "Colour and markings",
        pdvSaisiePilote: "Pilot in command",
        pdvPdf: "FLIGHT PLAN REQUIRED: ",
        pdvPdfSuite: "file at least {min} min before departure",
        pdvPdfAutre: "and 1 other leg",
        pdvPdfAutres: "and {n} other legs",
        pays_FR: "France",
        pays_BE: "Belgium",
        pays_LU: "Luxembourg",
        pays_DE: "Germany",
        pays_CH: "Switzerland",
        pays_IT: "Italy",
        pays_ES: "Spain",
        pays_AD: "Andorra",
        pays_MC: "Monaco",
        pays_GB: "United Kingdom",
        pays_NL: "Netherlands",
        pays_AT: "Austria",
        pays_CZ: "Czechia",
        pays_DK: "Denmark",
        pays_IE: "Ireland",
        pays_PL: "Poland",
        pays_PT: "Portugal",
        pays_GI: "Gibraltar",
        fleetNotSaved: "Aircraft not saved: browser storage is full or blocked. These values stay in use until you close Prévol; check them before each flight.",
        wbNotSaved: "Load not saved: browser storage is full or blocked. These values stay in use until you close Prévol; check them before each flight.",
        elevCloudsTitle: " · AROME clouds · estimated type",
        elevCloudsLbl: "Clouds",
        elevCloudChipTitle: "Highlight the layer in the profile",
        elevFamLayer: "stratiform",
        elevFamDev: "cumuliform",
        elevCbPossible: "Possible CB, estimated",
        elevCbCheck: "check TEMSI and METAR",
        elevHighClouds: "High clouds present",
        elevBaseModel: "Cloud base forecast by AROME, not observed · check METAR and TAF",
        pinsGroupeTitre: "markers at this spot",
        pinsGroupeZoom: "Zoom here",
        pinsGroupeMonter: "Climb to",
        placeholderIcao: "icao code or city...",
        placeholderTaf: "paste a taf/metar message here...",
        lblArrival: "Planned arrival time (UTC):",
        lblSource: "Weather data source:",
        footerSources: "Data sources and version",
        lblAeroHours: "<i data-lucide='sun' class='icon-sm'></i> <i data-lucide='moon' class='icon-sm'></i> Aeronautical night (Regulation (EU) 923/2012, Art. 2): the more cautious of the two limits, end of civil twilight or sunset + 30 min (and the same in the morning).",
        errNoTaf: "Unable to parse weather message.", errNoData: "No recent data found for",
        errNetwork: "Connection error. Please check your network.", errInvalidIcao: "Please enter a valid 4-letter code.",
        planErrCode: "File rejected: an airfield or waypoint code is not valid. Your route has not been changed.",
        planErrPoint: "File rejected: a point has no valid coordinates, or the file has more than 100 points. Your route has not been changed.",
        planErrValeur: "File rejected: an altitude, a speed or a fuel flow is out of range. Your route has not been changed.",
        errInvalidHpp: "Invalid time format. Use HH:MM.", searchInProgress: "Searching...",
        localTimeFormat: " (Currently at {time} in {name}: {temp}°C, QNH {qnh} hPa [Open-Meteo estimate])",
        fuseauEstime: "device time, airfield time zone unknown",
        airacMaj: ", updated {date}",
        airacPerime: " · EXPIRED CYCLE (since {date}), update the data",
        airacPerimeTitre: "SIA data (airspaces, VAC, runways) come from an expired AIRAC cycle.",
        stationRemplacement: "{code} at {nm} NM",
        footerWarning: "Warning: flight preparation aid. It does not replace official sources (SIA, SOFIA, weather services), the aircraft flight manual or the pilot’s judgement; the pilot in command remains solely responsible for every decision.",
        legClr: "Clear", legFew: "Few", legSct: "Scattered", legBkn: "Broken", legOvc: "Overcast", legVv: "Invisible",

        lblCloud: "Ceiling",
        lblWeather: "Weather",
        lblWind: "Avg Wind\n(KT)",
        lblSun: "Sun",
        lgSunDay: "Day", lgSunLow: "Low sun (< 6°)", lgTwilight: "Civil twilight", lgNightMoon: "Aero night (today's moon)", lgSunrise: "Sunrise", lgSunset: "Sunset",
        lblTemp: "Temp/Dew",
        lblQnh: "QNH",
        lblTafTemp: "Temp°",

        txtMax: "Max", txtMin: "Min", prefixLight: "Light ", prefixHeavy: "Heavy ", prefixVicinity: "Nearby: ",
        validFrom: "from", validTo: "to", validAt: "at", validH: ":00",
        lblAirport: "Airport:", lblSearching: "(Searching name...)", lblObservation: "Observation:",
        aeroDay: "Aero Day", aeroNight: "Aero Night", toggleLangTitle: "Switch to French",
        btnAddFavorite: "<i data-lucide='star' class='icon-sm'></i> Add to favorites",
        nightModeTitle: "Toggle light/dark theme",
        favorisTitle: "<i data-lucide='star' class='icon-sm'></i> Favorites",
        favorisEmpty: "No favorites. Add an airport below.",
        ventMesurePlace: "Wind measured at the airfield (station {km} km away)",
        ventMesureProche: "Wind measured {km} km away",
        ventMesureEnvirons: "Wind in the area, {km} km away",
        ventMesureCalme: "calm",
        ventMesureVariable: "direction unknown",
        ventMesureRafales: "gusting {kt} kt",
        ventMesureSource: "Station {nom} · {heure}, {age} ago · Météo-France, raw measurement",
        ventPrevuTitre: "Forecast wind at the airfield, next hours",
        nuagesBouton: "Clouds",
        nuagesInfo: "Clouds forecast by Météo-France's AROME model, France and surroundings, next 12 hours",
        nuagesBas: "Low",
        nuagesMoyen: "Medium",
        nuagesHaut: "High",
        nuagesBasInfo: "Below about 8,200 ft above the terrain",
        nuagesMoyenInfo: "From about 8,200 to 16,400 ft above the terrain",
        nuagesHautInfo: "Above about 16,400 ft",
        nuagesHeure: "Cloud forecast time",
        nuagesSource: "AROME forecast, {calcul} run",
        nuagesCharge: "loading…",
        nuagesAbsents: "unavailable: {etages}",
        nuagesNote: "Amount of cloud, not the height of its base: read the ceiling in METARs and TAFs. Low: below about 8,200 ft.",
        ventPrevuRafale: "gust {kt} kt",
        ventPrevuSource: "Maximum of each hour · AROME model (Météo-France, via Open-Meteo), forecast, not an observation",
        warnClosest: "Warning: no {type} message for {req}, showing the closest airfield ({found}).",
        warnNearestPlace: "Closest station to “{req}”: {found}.",
        errNoMsgNear: "No {type} message found near {req}.",
        errDb: "Error: unable to contact the airport database.",
        errZone: "Error: no compatible airport found in this area.",
        minimaTitle: "<i data-lucide='settings' class='icon-sm'></i> VFR Minima Settings",
        lblCeiling: "Ceiling (ft)",
        lblVisi: "Visibility (m)",
        lblWindThreshold: "Wind (kt)",
        lblGusts: "Gusts (kt)",
        lblTemperature: "Temperature (°C)",
        lblQnhThreshold: "QNH (hPa)",
        lblWarning: "Warning (Orange)",
        lblDanger: "Danger (Red)",
        lblHigh: "High",
        lblLow: "Low",
        btnSave: "Save thresholds",
        btnReset: "Reset to default",
        noAlerts: "<i data-lucide='check-circle' class='icon-sm'></i> VFR Conditions OK",
        lblPlannedArrival: "Planned arrival time:",
        lblCeilingUnlimited: "Unlimited",
        lblCeilingUnknown: "Ceiling unknown",
        lblCatUnknown: "UNKNOWN",
        lblCatUnknownSub: "VMC not confirmed",
        lblErrorPrefix: "Error: ",
        lblGraphTz: "Graph times : UTC (Zulu)",
        lblMetarFrom: "METAR from",
        lblTafFrom: "TAF from",
        alertCeilingWarn: "Low ceiling",
        alertCeilingDang: "Critical ceiling",
        alertVisiWarn: "Reduced visibility",
        alertVisiDang: "Critical visibility",
        alertWindWarn: "Strong wind",
        alertWindDang: "Critical wind",
        alertGustWarn: "Strong gusts",
        alertTempHigh: "High temperature",
        alertTempLow: "Severe cold",
        alertQnhHigh: "Very high QNH",
        alertQnhLow: "Very low QNH",
        alertGustDang: "Critical gusts",
        alertsTitle: "VFR MINIMA ALERTS",
        configThresholds: "Configure",
        noRecentSearch: "No recent searches.",
        clearHistory: "Clear History",
        alertThunderstorm: "Thunderstorm",
        alertCumulonimbus: "Cumulonimbus",
        alertToweringCu: "Towering cumulus (TCU)",
        lblCeilingNcd: "No cloud detected (AUTO)",
        alertHail: "Hail",
        alertIcing: "Icing",
        dicoMeteo: {
            "RA":"Rain","SN":"Snow","DZ":"Drizzle","GR":"Hail","GS":"Small Hail",
            "SG":"Snow Grains","IC":"Ice Crystals","PL":"Ice Pellets",
            "SH":"Showers","TS":"Thunderstorm","FZ":"Freezing","BC":"Patches",
            "BL":"Blowing","DR":"Low Drifting","MI":"Shallow","PR":"Partial",
            "FG":"Fog","BR":"Mist","HZ":"Haze","FU":"Smoke",
            "VA":"Volcanic Ash","DU":"Dust","SA":"Sand",
            "SS":"Sandstorm","DS":"Duststorm","SQ":"Squalls",
            "FC":"Funnel Cloud","PO":"Dust Devils",
            "NSW":"No Sig Weather","VV///":"Sky obscured"
        },
        lblWidgetVisi: "Visibility",
        lblWidgetCeiling: "Ceiling",
        lblWidgetTemp: "Temperature",
        lblWidgetTempDew: "Temp / Dew",
        lblIcingCellShort: "Airframe",
        lblIcingCarbShort: "Carburettor",
        lblTempShort: "Temp",
        lblDewShort: "Dew",
        lblWidgetSpread: "Spread",
        lblWidgetQnh: "Pressure (QNH)",
        lblWidgetGust: "Gusts",
        lblWidgetCalm: "Calm",
        lblWidgetUnlimited: "Unlimited",
        lblWidgetIcing: "Icing",
        lblIcingOk: "No risk",
        lblIcingCaution: "Moderate risk",
        lblIcingDanger: "High risk",
        lblWidgetIcingCell: "Airframe icing",
        lblWidgetIcingCarb: "Carb icing",
        lblCarbSerious: "Serious at any power",
        lblCarbModerate: "Moderate in cruise, serious at descent",
        lblCarbDescent: "Serious at descent",
        lblCarbLight: "Light, to monitor",
        lblCarbNone: "Little or none",
        tipIcingCell: "Airframe (structural) icing: 0°C isotherm vs cloud ceiling + temperature / dew point analysis (critical band −2 to +2 °C in humid air). Not carburettor icing.",
        tipCarbChart: "EASA / FFA carburettor icing chart: OAT {t} °C / dew {td} °C (spread {s} °C)",
        lblCarbDiagTitle: "Carburettor icing chart",
        lblCarbDiagSituation: "{icao}Temperature {t} °C, dew point {td} °C (spread {s} °C)",
        lblCarbDiagNoPoint: "No dew point published: the situation cannot be placed on the chart.",
        lblCarbDiagOffScale: "point off the chart scale, shown on the edge",
        lblCarbDiagNote: "EASA chart used by the FFA: an awareness aid, the same for every engine. Your aircraft flight manual takes precedence.",
        lblCarbDiagClose: "Close",
        lblModelCompare: "Models",
        lblModelCompareAt3h: "at H+3",

        mapLayerRadar: "Radar",
        mapLayerAirspaces: "Airspaces",
        mapRadarPlay: "Play",
        mapRadarPause: "Pause",
        mapRadarAnimationClock: "Animation clock",
        mapRadarLayers: "Radar layers",
        mapAirspacesTitle: "Airspaces (CTR, TMA, classes...)",
        mapPrecipAnimation: "Precipitation animation",

        freqsAndAirfieldInfo: "Frequencies & airfield info",

        cockpitModeTitle: "Briefing express (cockpit view)",
        shareTitle: "Share this briefing",

        watchdogTitle: "Favorites watchdog",
        uiTitle: "Prévol",
        uiSubtitle: "Complete VFR briefing<br><span class='sub-l2'>from weather to flight file</span>",
        presentation: 'About Prévol', noticeBtn: "Manual",
        discordBtn: "Discord",
        utilExpress: "Express briefing", utilShare: "Share", utilAlerts: "Alerts",
        demBandeau: "Prévol is moving to prevol-vfr.fr. Your fleet, settings and flights saved here do not follow on their own: take them along in two clicks.",
        demBouton: "Take my data along", demPlusTard: "Later", demSansDonnees: "Continue without my data", demOuvrir: "Open prevol-vfr.fr",
        demBloque: "The window could not open: allow pop-ups for this site, then try again.",
        demEnCours: "Transfer in progress…", demFait: "Data transferred. Carry on at prevol-vfr.fr.",
        demAnnule: "Transfer cancelled: the data on prevol-vfr.fr is kept.",
        demTitre: "Moving your data",
        demSansOrigine: "Open this page from Prévol's old address, with the “Take my data along” button.",
        demAttente: "Waiting for data from the old address…",
        demConflit: "prevol-vfr.fr already holds data. Replace it with the data from the old address?",
        demRemplacer: "Replace", demGarder: "Keep current data",
        demConfirmer: "{o} is sending your Prévol data: {r} settings and {e} records (flights and folder). Accept only if you have just tapped “Take my data along” at that address.",
        demAccepter: "Transfer my data", demRefuser: "Decline",
        demHttp: "That address is not secure (http): after the transfer, check the aircraft in your fleet.",
        demCodeIgnore: "Your sync code was not transferred, because the old address is not secure (http). Enter it in Settings › Sync.",
        demResultat: "Done: {r} settings and {e} records transferred.",
        demErreur: "The transfer failed. Your data is still safe at the old address: try again from there.",
        syncMenu: "Sync", syncTitre: "Sync my devices", syncFermer: "Close",
        syncIntro: "Get your fleet, favourites, settings and recorded flights on both your phone and your computer. A secret code links your devices: enter the same code on each one.",
        syncConfidentialite: "Your data is encrypted on this device before it is sent. The server only keeps an unreadable block: without your code nobody can read it, not even the author of Prévol. No account, no e-mail address.",
        syncCreer: "Create a code", syncSaisirLbl: "Already have a code?", syncUtiliser: "Use this code",
        syncLienRecu: "This code comes from a link or a QR code. Use it only if it is yours: anyone who knows this code can read and change your fleet, settings and flights.",
        syncNouveauCode: "Here is your sync code. On your other device, scan the QR code or enter the code in Settings › Sync.",
        syncAvertissement: "Write this code down and keep it safe. If it is lost, the data on the server is lost: nobody can recover it. Your fleet can still be exported to a file at any time.",
        syncActiver: "I have written the code down, enable", syncAnnuler: "Cancel",
        syncActif: "Sync is enabled on this device.",
        syncVoirCode: "Show the code", syncMasquerCode: "Hide the code",
        syncDerniere: "Last sync:", syncJamais: "Not synced yet.",
        syncMaintenant: "Sync now", syncDesactiver: "Disable on this device", syncEffacer: "Delete from the server",
        syncConfirmDesactiver: "This device will forget the code. Your data stays on this device and on the server. Write the code down first if you have not kept it elsewhere.",
        syncConfirmEffacer: "The encrypted block will be deleted from the server for all your devices. The data on each device stays in place.",
        syncConflit: "This device and the server were both changed separately. Which version do you want to keep? The other one will be replaced.",
        syncAbsent: "The server no longer has your data: it was deleted from another device, or has expired. The data on this device is intact. Do you want to send it to the server again, or stop syncing here?",
        syncRenvoyer: "Send my data again", syncGarderLocal: "Keep this device", syncPrendreServeur: "Take the server data",
        syncEnCours: "Syncing…", syncEnvoye: "Data sent.", syncAJour: "Everything is up to date.",
        syncRecu: "Data received: reloading…", syncEfface: "Data deleted from the server.",
        syncCodeInvalide: "Invalid code: 26 characters, letters and digits 2 to 9 (no 0, 1, O or I).",
        syncErrServeur: "Sync server unreachable. Please try again later.",
        syncErrReseau: "No connection. Sync will resume later.",
        syncErrStockage: "Sync incomplete: browser storage is full. Nothing was changed on this device; free some space (saved offline maps), then sync again.",
        syncErrDebit: "Too many attempts: please wait a minute.",
        syncErrJour: "Too many syncs today from this internet connection. Try again tomorrow or with another connection. Your data stays on this device.",
        syncErrTaille: "Data too large to sync.",
        syncErrBloc: "The server data cannot be read with this code.",
        syncQrAlt: "QR code of the sync link",
        utilSettings: "Settings", settingsLang: "Français", settingsFleet: "Fleet", settingsFleetTitle: "Manage the aircraft fleet", settingsCompteur: "Anonymous count", settingsCompteurTitle: "Counts the devices that use Prévol, with no identifier and no personal data. Untick to be left out.", settingsNight: "Night VFR rated", settingsNightTitle: "Tick if you hold a night VFR rating: night turns from NO-GO to CAUTION on an aircraft approved for night flight",
        railTitle: "Briefing", railAria: "Briefing steps", tabsAria: "Briefing sections",
        rail_ok: "done", rail_warn: "to check", rail_bad: "blocking",
        tabState_ok: "done", tabState_warn: "to do", tabState_bad: "alert",
        prepTitle: "Preparation", prepTodo: "to complete:", prepDone: "complete",
        tab_meteo: "Weather", tab_route: "Route", tab_avion: "Aircraft", tab_dossier: "File", tab_carte: "Map",
        editorExpand: "Show full message", editorCollapse: "Collapse message",
        noticeBtnTitle: "Open the full manual",
        discordBtnTitle: "Join the Prévol community on Discord",
        flightModeTitle: "Switch between local flight and navigation",
        flightModeLocal: "Local",
        flightModeNav: "Nav",
        searchRecentTitle: "Recent searches",
        historyTitle: "<i data-lucide='history' class='icon-sm'></i> Recent history",
        alternatesTitle: "Viable alternates (diversion fields)",
        regionalMapTitle: "Regional map",
        routeFrom: "From",
        routeTo: "To",
        routeToPlaceholder: "e.g. LFPO or Poitiers",
        routeFromPlaceholder: "e.g. LFRV or Vannes",
        mapNoMetar: "No METAR",
        mapCurrentApt: "Current airfield",
        legItiRadio: "Compulsory VFR route with radio contact",
        legItiSansRadio: "Compulsory VFR route without radio contact",
        legItiReco: "Recommended VFR route",
        legItiSpec: "Specialized VFR route",
        legItiSens: "One way",
        legPtObl: "Compulsory reporting point",
        legPtDem: "On-request reporting point",
        mapCatVmc: "VMC: VFR possible",
        mapCatLim: "Marginal: close to minima",
        mapCatImc: "IMC: VFR not permitted",
        depBtn: "Departure METAR",
        destBtn: "Destination TAF",
        depBtnTitle: "Show the departure aerodrome METAR",
        destBtnTitle: "Show the destination aerodrome TAF",
        langToggleAria: "Switch between French and English",
        fetchMetarAria: "Download METAR",
        fetchTafAria: "Download TAF",
        nightModeAria: "Toggle light/dark theme",
        cockpitModeAria: "Express briefing",
        shareAria: "Share",
        watchdogAria: "Alerts: favorites watchdog",
        nzLvl_critique: "Critical",
        nzLvl_attention: "Caution",
        nzLvl_info: "Info",
        nzKind_ad_closed: "Aerodrome closed",
        nzKind_ad_vfr_closed: "Aerodrome closed to VFR",
        nzKind_ad_restricted: "Aerodrome use restricted",
        nzKind_rwy_closed: "Runway closed",
        nzKind_rwy_vfr_closed: "Runway closed to VFR",
        nzKind_rwy_distances: "Runway distances changed",
        nzKind_rwy_limited: "Runway restriction",
        nzKind_taxiway: "Taxiway closed or limited",
        nzKind_fuel: "Fuel",
        nzKind_lighting: "Lighting unserviceable",
        nzKind_vfr_prohibited: "VFR prohibited",
        nzKind_zone_active: "R, P or D area active",
        nzKind_zone_info: "Airspace change",
        nzKind_firing: "Firing",
        nzKind_parachute: "Parachuting or winch launching",
        nzKind_activity: "Special air activity",
        nzKind_ats: "ATS changed",
        nzKind_gnss: "GNSS degraded",
        nzKind_comms: "Frequency or radio facility changed",
        nzKind_obstacle: "Obstacle",
        nzKind_works: "Works",
        nzKind_birds: "Bird hazard",
        nzKind_unserviceable: "Equipment unserviceable",
        nzKind_other: "Information",
        nzKind_zone_sup: "Temporary area (AIP SUP): watch for its activation",
        nzKind_navaid: "Radio navigation or procedure",
        nzNote_text_only: "found in the text, generic Q code: check it",
        nzNote_suspended: "activity suspended or cancelled",
        nzNote_not_planned_ad: "not your departure, destination or alternate",
        nzNote_out_window: "outside the flight window",
        nzNote_starts_later: "starts after the flight ({at})",
        nzNote_out_hours: "outside the item D) hours during the flight",
        nzNote_check_hours: "check the item D) hours",
        nzNote_sr_ss_off: "inactive during the flight: active from sunrise to sunset (SR-SS)",
        nzNote_sr_ss_until: "active until sunset ({at}, SR-SS)",
        nzNote_sr_ss_from: "active from sunrise ({at}, SR-SS)",
        nzNote_sr_ss_check: "active from sunrise to sunset (SR-SS): check for a night flight",
        nzNote_above: "above your cruise altitude",
        nzNote_night_only: "night flight only",
        nzNote_retained_rwy: "affects the selected runway {rwy}",
        nzNote_retained_rwy_closed: "runway {rwy} closed: choose another runway",
        nzNote_other_rwy: "selected runway {rwy} not affected: check again if the wind changes",
        nzBannerTitle: "Items to watch for this flight",
        nzBannerNone: "No critical NOTAM and nothing to watch for this flight.",
        nzBannerWindow: "Flight analysed from {from} to {to}",
        nzBannerAlt: "cruise {alt} ft",
        nzBannerNight: "night",
        nzBannerDay: "day",
        nzBannerInfo: "{n} other NOTAM rated “Info”",
        nzDisclaimer: "Automatic sorting to help reading: it does not replace reading every NOTAM.",
        nzGoTo: "Show the NOTAM",
        notamAgeAging: "NOTAM briefing loaded {age} ago: consider refreshing it",
        notamAgeOld: "NOTAM briefing loaded {age} ago: refresh it before you leave"
    }
};

export const MEMO_MAX = 50;

const _state = {

    lang: 'fr',

    isMetar: false,
    warningMessage: '',
    messageSource: null,
    lastCacheKey: null,
    lastParsed: null,
    lastRenderState: null,

    requestedIcao: null,

    route: null,

    manualTargetHour: null,
    planDepartHour: null,
    forcedRunway: null,
    activeRunwayName: null,
    isDragging: false,
    graphMetrics: null,
    sunLineHitboxes: [],

    _sunCache: {},
    _sunCacheOrder: [],
    _memo: {},
    _memoOrder: [],

    rafId: null,
    horlogeInterval: null,
    debounceTimer: null,

    refreshCallback: null,

    baseInfoString: '',
};

export const state = _state;

Object.defineProperty(_state, 'sunCache', {
    get() { return _state._sunCache; },
    set(v) { _state._sunCache = v; },
    enumerable: true,
});
Object.defineProperty(_state, 'sunCacheOrder', {
    get() { return _state._sunCacheOrder; },
    set(v) { _state._sunCacheOrder = v; },
    enumerable: true,
});
Object.defineProperty(_state, 'memo', {
    get() { return _state._memo; },
    set(v) { _state._memo = v; },
    enumerable: true,
});
Object.defineProperty(_state, 'memoOrder', {
    get() { return _state._memoOrder; },
    set(v) { _state._memoOrder = v; },
    enumerable: true,
});

export function sunCacheSet(key, val) {
    if (!state.sunCache[key]) {
        state.sunCacheOrder.push(key);
        if (state.sunCacheOrder.length > MEMO_MAX) delete state.sunCache[state.sunCacheOrder.shift()];
    }
    state.sunCache[key] = val;
}
export function sunCacheGet(key) { return state.sunCache[key]; }

export function memoSet(icao, val) {
    if (!state.memo[icao]) {
        state.memoOrder.push(icao);
        if (state.memoOrder.length > MEMO_MAX) delete state.memo[state.memoOrder.shift()];
    }
    state.memo[icao] = val;
}
export function memoGet(icao) { return state.memo[icao]; }
// Fuseau d'un terrain quand Open-Meteo ne répond pas : heure de Paris pour la métropole (codes LF), calculée par
// le navigateur avec l'heure d'été ; ailleurs, le fuseau de l'appareil, marqué estimé (audit du 06/12/2026).
export function fuseauRepli(icao, nowMs = Date.now()) {
    if (/^LF[A-Z]{2}$/.test(String(icao || '').toUpperCase())) {
        try {
            const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hourCycle: 'h23',
                year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
                .formatToParts(new Date(nowMs)).map(x => [x.type, x.value]));
            const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
            return { offset: Math.round((local - Math.floor(nowMs / 60000) * 60000) / 1800000) / 2, estime: false };
        } catch {  }
    }
    return { offset: -(new Date(nowMs).getTimezoneOffset() / 60), estime: true };
}
export { parseVisiToMeters, parseWindGroupToKt, getCeiling, parseWindLoose, parseRvr, parseMetarQnhOat } from './metar.js';

export function findActiveValueAtHour(blocks, targetHour) {
    if (!blocks || !blocks.length) return null;
    for (let i = blocks.length - 1; i >= 0; i--) {
        const b = blocks[i];
        if (targetHour >= b.start && targetHour < b.end && b.val) return b.val;
    }
    return null;
}
// Minima VMC de SERA.5005, aviation légère sous le FL100 : espace contrôlé, visibilité 5 km et
// plafond 1 500 ft, « VMC » plein à 2 500 ft pour garder 1 000 ft sous la couche (règle pilote 26/09) ;
// VFR spécial sur clairance : 1 500 m et 600 ft, interdit de nuit. Espace non contrôlé : 1 500 m
// de jour seulement (SERA.5005 b) 2)) ; de nuit 5 km et plafond 1 500 ft (SERA.5005 c) 3) i)).
// À partir du FL100, 8 km. Espace non contrôlé au-dessus de 3 000 ft AMSL et de 1 000 ft ASFC : 5 km (SERA.5001, tableau S5-1).
// Base sous 500 ft en classe G : vol VFR impossible au-dessus de la hauteur minimale, IMC (SERA.5005 f)).
// Une donnée inconnue vaut null, jamais 10 km : le critère absent ne juge pas (ré-audit 26/09).
export const VMC_MINIMA = {
    CTRL_VISI_M: 5000,
    CTRL_VISI_M_HIGH: 8000,
    HIGH_VISI_ALT_FT: 10000,
    CTRL_CEIL_FT: 1500,
    CTRL_CLEARANCE_FT: 2500,
    SP_VISI_M: 1500,
    SP_CEIL_FT: 600,
    UNCTRL_VISI_M: 1500,
    UNCTRL_CEIL_FT: 500,
    NIGHT_CEIL_FT: 1500,
    UNCTRL_LOW_ALT_FT: 3000,
    UNCTRL_LOW_ASFC_FT: 1000,
};

const VMC_RANK = { ok: 0, caution: 1, danger: 2 };
export function evaluateVmc({ controlled, visiM = null, ceilingFt = null, isNight = false, altFt = null, groundFt = null }) {
    const above = altFt != null && altFt >= VMC_MINIMA.HIGH_VISI_ALT_FT;
    const ctrlVisiM = above ? VMC_MINIMA.CTRL_VISI_M_HIGH : VMC_MINIMA.CTRL_VISI_M;
    if (controlled) {
        const visiOkCtrl = visiM == null || visiM >= ctrlVisiM;
        const visiOkSp = visiM == null || visiM >= VMC_MINIMA.SP_VISI_M;
        const ceilOkCtrl = ceilingFt == null || ceilingFt >= VMC_MINIMA.CTRL_CEIL_FT;
        const ceilOkSp = ceilingFt == null || ceilingFt >= VMC_MINIMA.SP_CEIL_FT;
        if (visiOkCtrl && ceilingFt != null && ceilingFt >= VMC_MINIMA.CTRL_CLEARANCE_FT) {
            return { vmc: 'VMC', level: 'ok', key: 'ctrl_ok' };
        }
        if (visiOkCtrl && ceilOkCtrl) {
            return { vmc: 'MARGINAL', level: 'caution', key: 'ctrl_clearance' };
        }
        if (!above && visiOkSp && ceilOkSp) {
            return isNight
                ? { vmc: 'IMC', level: 'danger', key: 'sp_night' }
                : { vmc: 'MARGINAL', level: 'caution', key: 'sp_needed' };
        }
        return { vmc: 'IMC', level: 'danger', key: 'ctrl_below' };
    }
    const basFt = Math.max(VMC_MINIMA.UNCTRL_LOW_ALT_FT, groundFt != null ? groundFt + VMC_MINIMA.UNCTRL_LOW_ASFC_FT : 0);
    const haut = altFt != null && altFt > basFt;
    const minVisiM = above ? VMC_MINIMA.CTRL_VISI_M_HIGH : ((isNight || haut) ? VMC_MINIMA.CTRL_VISI_M : VMC_MINIMA.UNCTRL_VISI_M);
    const visiOk = visiM == null || visiM >= minVisiM;
    if (isNight && visiOk && ceilingFt != null && ceilingFt < VMC_MINIMA.NIGHT_CEIL_FT) {
        return { vmc: 'IMC', level: 'danger', key: 'night_ceil' };
    }
    const ceilOk = ceilingFt == null || ceilingFt > VMC_MINIMA.UNCTRL_CEIL_FT;
    if (visiOk && ceilOk) return { vmc: 'VMC', level: 'ok', key: 'unctrl_ok' };
    if (visiOk && ceilingFt != null && ceilingFt < VMC_MINIMA.UNCTRL_CEIL_FT) {
        return { vmc: 'IMC', level: 'danger', key: 'unctrl_below500' };
    }
    if (visiOk && ceilingFt != null && ceilingFt <= VMC_MINIMA.UNCTRL_CEIL_FT) {
        return { vmc: 'MARGINAL', level: 'caution', key: 'unctrl_lowceil' };
    }
    return { vmc: 'IMC', level: 'danger', key: 'unctrl_below' };
}

const CAT_CLASS = { VMC: 'cat-vmc', MARGINAL: 'cat-marginal', IMC: 'cat-imc' };
// Sans classe d'espace connue, on retient le pire des deux cas (contrôlé, non contrôlé) :
// jamais de verdict optimiste en attendant la classe réelle.
export function getFlightCategory(visiM, ceilHundFt, ctx = state._airspaceCtx ?? null) {
    const ceilingFt = ceilHundFt == null ? null : (ceilHundFt >= 999 ? 99999 : ceilHundFt * 100);
    const altFt = ctx?.altFt ?? null;
    let v;
    if (ctx && typeof ctx.controlled === 'boolean') {
        v = evaluateVmc({ controlled: ctx.controlled, visiM, ceilingFt, isNight: !!ctx.isNight, altFt });
    } else {
        const c = evaluateVmc({ controlled: true, visiM, ceilingFt, altFt });
        const u = evaluateVmc({ controlled: false, visiM, ceilingFt, altFt });
        v = (VMC_RANK[c.level] > VMC_RANK[u.level]) ? c : u;
    }
    return { cat: v.vmc, class: CAT_CLASS[v.vmc], verdict: v };
}

export function getWeatherIcon(nuageStr, tempsStr) {
    if (tempsStr) {
        const t = tempsStr.toLowerCase();
        if (t.includes('orage') || t.includes('thunderstorm') || t.includes('ts')) return 'cloud-lightning';
        if (t.includes('neige') || t.includes('snow') || t.includes('grésil') || t.includes('hail') || t.includes('gr')) return 'cloud-snow';
        if (t.includes('pluie') || t.includes('rain') || t.includes('averse') || t.includes('showers') || t.includes('bruine') || t.includes('drizzle') || t.includes('dz')) return 'cloud-rain';
        if (t.includes('brouillard') || t.includes('fog') || t.includes('brume') || t.includes('mist') || t.includes('fg')) return 'cloud-fog';
    }
    if (nuageStr) {
        if (nuageStr.includes('VV')) return 'cloud-fog';
        if (nuageStr.includes('OVC')) return 'cloud';
        if (nuageStr.includes('BKN')) return 'cloudy';
        if (nuageStr.includes('SCT')) return 'cloud-sun';
        if (nuageStr.includes('FEW')) return 'sun';
    }
    return 'sun';
}

export function inferUtcMonthOfDay(day, nowMs = Date.now()) {
    const now = new Date(nowMs);
    let best = null;
    for (const k of [-1, 0, 1]) {
        const ref = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, 1));
        const y = ref.getUTCFullYear(), m = ref.getUTCMonth() + 1;
        if (day < 1 || day > new Date(Date.UTC(y, m, 0)).getUTCDate()) continue;
        const ecart = Math.abs(Date.UTC(y, m - 1, day) - nowMs);
        if (!best || ecart < best.ecart) best = { year: y, month: m, ecart };
    }
    return best ? { year: best.year, month: best.month } : { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
}
// Heure courante sur l'axe continu d'un TAF : heures depuis 00Z de son premier jour, donc 24 h et plus
// après minuit UTC. Sans TAF daté (METAR, rien d'affiché) : heure UTC du jour.
export function heureTafCourante(parsed, nowMs = Date.now()) {
    const d = new Date(nowMs);
    if (!parsed || parsed.isMetar || !Number.isFinite(parsed.startYear) || !Number.isFinite(parsed.startMonth) || !Number.isFinite(parsed.startDay)) {
        return d.getUTCHours() + d.getUTCMinutes() / 60;
    }
    return (nowMs - Date.UTC(parsed.startYear, parsed.startMonth - 1, parsed.startDay)) / 3600000;
}
export function daysInUtcMonth(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function traduireCode(codeBrut) {
    if (!codeBrut) return '';
    const tr = I18N[state.lang];
    const dico = tr.dicoMeteo;
    return codeBrut.split(' ').map(token => {
        if (!token) return '';
        if (dico[token]) return dico[token];
        let prefixe = '', reste = token;
        if (reste.startsWith('-')) { prefixe = tr.prefixLight; reste = reste.substring(1); }
        else if (reste.startsWith('+')) { prefixe = tr.prefixHeavy; reste = reste.substring(1); }
        else if (reste.startsWith('VC') && reste.length > 2) { prefixe = tr.prefixVicinity || 'Nearby: '; reste = reste.substring(2); }
        const parts = [];
        for (let i = 0; i < reste.length; i += 2) {
            const chunk = reste.substring(i, i + 2);
            parts.push(dico[chunk] || chunk);
        }
        return prefixe + parts.join(' ');
    }).filter(Boolean).join(' ');
}
// Paramètre bbox d'aviationweather.gov : coordonnées arrondies au millième.
// L'API répond 400 à un flottant brut (ex. -1.2269999999999999), ce qui faisait
// échouer la recherche du terrain voisin pour LFRV.
export function bboxAwc(minLat, minLon, maxLat, maxLon) {
    return [minLat, minLon, maxLat, maxLon].map(v => Number(v).toFixed(3)).join(',');
}
// Comportement de défilement des scrollIntoView : instantané si l'utilisateur a demandé
// « réduire les animations » (WCAG 2.3.3). Le CSS ne couvre pas un behavior passé en JavaScript.
export function defilement() {
    try {
        return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth';
    } catch { return 'smooth'; }
}

export function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export const SURFACE_LABELS = {
    ASP: { fr: 'Asphalte', en: 'Asphalt' },
    BIT: { fr: 'Bitume traité', en: 'Bituminous' },
    BRI: { fr: 'Briques', en: 'Brick' },
    CLA: { fr: 'Argile', en: 'Clay' },
    COM: { fr: 'Composite', en: 'Composite' },
    CON: { fr: 'Béton', en: 'Concrete' },
    COP: { fr: 'Composite dur', en: 'Composite' },
    COR: { fr: 'Corail', en: 'Coral' },
    GRE: { fr: 'Terre tassée', en: 'Graded dirt' },
    GRS: { fr: 'Herbe', en: 'Grass' },
    GRV: { fr: 'Non revêtue', en: 'Unpaved' },
    GVL: { fr: 'Gravier', en: 'Gravel' },
    ICE: { fr: 'Glace', en: 'Ice' },
    LAT: { fr: 'Latérite', en: 'Laterite' },
    MAC: { fr: 'Macadam', en: 'Macadam' },
    MEM: { fr: 'Membrane', en: 'Membrane' },
    MIX: { fr: 'Mixte traité', en: 'Treated mix' },
    PEM: { fr: 'Part-béton', en: 'Part-concrete' },
    PER: { fr: 'Permanent', en: 'Permanent' },
    PSP: { fr: 'Tôles', en: 'Steel planking' },
    SAN: { fr: 'Sable', en: 'Sand' },
    SNO: { fr: 'Neige', en: 'Snow' },
    U:   { fr: 'Inconnu', en: 'Unknown' },
    WAT: { fr: 'Eau (hydravion)', en: 'Water' },
};

export const SOFT_SURFACES = new Set(['GRE', 'GRS', 'GRV', 'GVL', 'CLA', 'SAN', 'LAT']);

export function surfaceLabel(code, lang) {
    const l = lang || (state.lang) || 'fr';
    const info = SURFACE_LABELS[code];
    if (!info) return code || '—';
    return l === 'fr' ? info.fr : info.en;
}
export function refineSiaSurfaceCode(siaCode, oaciCode) {
    if (siaCode === 'GRV' && oaciCode && SOFT_SURFACES.has(oaciCode)) return oaciCode;
    return siaCode || oaciCode || null;
}
const _relaisCache = new Map();
const _relaisInFlight = new Map();
// Le relais Cloudflare accepte les appels simultanés (l'ancienne file unique datait du relais Apps Script) :
// RELAIS_MAX requêtes à la fois, les prioritaires (METAR / TAF du terrain demandé) passent en tête de l'attente.
export const RELAIS_MAX = 6;
let _relaisActifs = 0;
const _relaisAttente = [];
function _relaisCreneau(prioritaire) {
    return new Promise(res => {
        if (_relaisActifs < RELAIS_MAX) { _relaisActifs++; res(); }
        else if (prioritaire) _relaisAttente.unshift(res);
        else _relaisAttente.push(res);
    });
}
function _relaisLibere() {
    const suivant = _relaisAttente.shift();
    if (suivant) suivant();
    else _relaisActifs--;
}

export async function fetchAvecRelais(url, type = 'text', ttlSec = null, { prioritaire = false } = {}) {
    let nominatimDirect = false;
    try { nominatimDirect = new URL(url, typeof location !== 'undefined' ? location.href : undefined).hostname === 'nominatim.openstreetmap.org'; } catch {  }
    if (nominatimDirect) {
        try {
            const res = await fetch(url);
            if (!res.ok) throw new Error("Erreur de l'API de recherche de ville");
            return type === 'json' ? await res.json() : await res.text();
        } catch (e) {
            throw new Error("Lieu introuvable sur la carte ou service surchargé.");
        }
    }

    if (ttlSec) {
        const hit = _relaisCache.get(url);
        if (hit && Date.now() - hit.ts < ttlSec * 1000) return hit.data;
    }
    const pending = _relaisInFlight.get(url);
    if (pending) return pending;
    let routeNatif = false;
    try {
        routeNatif = !!config.PROXY_URL
            && new URL(url).origin === new URL(config.PROXY_URL).origin;
    } catch { routeNatif = false; }

    const task = routeNatif
        ? _viaRelais(url, type, ttlSec)
        : _relaisCreneau(prioritaire).then(() => _viaRelais(url, type, ttlSec, prioritaire)).finally(_relaisLibere);
    _relaisInFlight.set(url, task);
    try {
        return await task;
    } finally {
        _relaisInFlight.delete(url);
    }
}
async function _viaRelais(url, type, ttlSec, prioritaire = false) {
    let _memeOrigine = false;
    try {
        _memeOrigine = !!config.PROXY_URL
            && new URL(url).origin === new URL(config.PROXY_URL).origin;
    } catch { _memeOrigine = false; }
    if (_memeOrigine) {
        let lastErr = null;
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
                if (res.ok) {
                    const raw = await res.text();
                    const data = type === 'json' ? (raw.trim() === '' ? [] : JSON.parse(raw)) : raw;
                    if (ttlSec) _relaisCache.set(url, { ts: Date.now(), data });
                    return data;
                }
                lastErr = new Error('HTTP ' + res.status);
                if (res.status >= 400 && res.status < 500) break;
            } catch (e) { lastErr = e; }
            if (attempt < 1) await new Promise(r => setTimeout(r, 1200));
        }
        throw lastErr || new Error('relais injoignable');
    }
    if (!config.PROXY_URL) {
        const looksHtml = (t) => t.trim().startsWith('<') && !t.toLowerCase().includes('<?xml');
        let raw = null;
        try {
            const res = await fetch(url, { cache: 'no-store' });
            if (res.ok) raw = await res.text();
        } catch {  }
        if (raw == null || looksHtml(raw)) {
            if (!config.CORS_PROXY_KEY) {
                if (raw == null) {
                    throw new Error(state.lang === 'fr'
                        ? 'Service météo inaccessible (réseau) — réessayez.'
                        : 'Weather service unreachable (network) — retry.');
                }
                throw new Error('__HTML_INATTENDU__');
            }
            try {
                const px = `https://corsproxy.io/?key=${encodeURIComponent(config.CORS_PROXY_KEY)}&url=${encodeURIComponent(url)}`;
                const res = await fetch(px, { cache: 'no-store' });
                if (!res.ok) throw new Error('__HTML_INATTENDU__');
                raw = await res.text();
            } catch (e) {
                if (e instanceof TypeError) {
                    throw new Error(state.lang === 'fr'
                        ? 'Service météo inaccessible (réseau) — réessayez.'
                        : 'Weather service unreachable (network) — retry.');
                }
                throw e;
            }
        }
        if (looksHtml(raw)) throw new Error('__HTML_INATTENDU__');
        return type === 'json' ? (raw.trim() === '' ? [] : JSON.parse(raw)) : raw;
    }

    let proxyUrl = `${config.PROXY_URL}?url=${encodeURIComponent(url)}`;
    if (ttlSec) proxyUrl += `&ttl=${ttlSec}`;
    async function _oneAttempt(timeoutMs) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetch(proxyUrl, { signal: controller.signal, cache: 'no-store' });
            if (res.status === 404 || res.status === 401 || res.status === 403) {
                throw new Error(`__PROXY_INDISPONIBLE__|HTTP ${res.status}`);
            }
            const rawData = await res.text();
            if (rawData.startsWith('PROXY_ERROR:')) throw new Error(`Le relais n'a pas pu joindre la cible : ${rawData}`);
            if (rawData.trim().startsWith('<') && !rawData.toLowerCase().includes('<?xml')) {
                throw new Error('__HTML_INATTENDU__');
            }
            return rawData;
        } finally {
            clearTimeout(timeoutId);
        }
    }
    async function _sondeProxy() {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);
        try {
            await fetch(config.PROXY_URL, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal: controller.signal });
            return true;
        } catch { return false; } finally { clearTimeout(timeoutId); }
    }

    const isFr = state.lang === 'fr';

    try {
        let rawData = null;
        let lastErr = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                // aviationweather se bloque parfois quelques secondes puis répond aussitôt à un nouvel essai :
                // pour le terrain demandé, abandon rapide et relance plutôt qu'une longue attente
                rawData = await _oneAttempt(prioritaire ? (attempt === 0 ? 5000 : 12000) : (attempt === 0 ? 25000 : 15000));
                lastErr = null;
                break;
            } catch (e) {
                if (e.name === 'AbortError') {
                    if (attempt > 0) throw e;
                    lastErr = e;
                } else if (e.message?.startsWith('__PROXY_INDISPONIBLE__')) {
                    if (!e.message.includes('|HTTP 404')) throw e;
                    lastErr = e;
                } else if (e instanceof TypeError) {
                    if (!await _sondeProxy()) throw new Error(I18N[state.lang].errNetwork);
                    lastErr = e;
                } else if (e.message === '__HTML_INATTENDU__') {
                    lastErr = e;
                } else if (e.message?.includes('PROXY_ERROR:')) {
                    const code = parseInt((e.message.match(/HTTP (\d{3})/) || [])[1], 10);
                    if (code && code < 500) throw e;
                    lastErr = e;
                } else {
                    throw e;
                }
                if (attempt < 2) await new Promise(r => setTimeout(r, prioritaire && e.name === 'AbortError' ? 0 : 1500 + attempt * 2000));
            }
        }
        if (lastErr) throw lastErr;
        const data = type === 'json'
            ? (rawData.trim() === '' ? [] : JSON.parse(rawData))
            : rawData;
        if (ttlSec) _relaisCache.set(url, { ts: Date.now(), data });
        return data;
    } catch (e) {
        if (e.name === 'AbortError') throw new Error(isFr ? "Délai d'attente dépassé. Le relais météo est surchargé — réessayez." : "Timeout. The weather relay is overloaded — please retry.");
        if (e.message?.startsWith('__PROXY_INDISPONIBLE__')) {
            const detail = e.message.split('|')[1] || '';
            throw new Error(isFr
                ? `Relais météo inaccessible (${detail}) — réessayez dans un instant.`
                : `Weather relay unreachable (${detail}) — please retry in a moment.`);
        }
        if (e instanceof TypeError) {
            throw new Error(isFr
                ? "Relais météo inaccessible (réponse bloquée) — réessayez dans un instant."
                : "Weather relay unreachable (blocked response) — please retry in a moment.");
        }
        if (e.message === '__HTML_INATTENDU__') throw new Error(isFr ? "AviationWeather momentanément indisponible (réessayez)." : "AviationWeather temporarily unavailable (please retry).");
        throw e;
    }
}

let _omRunning = false;
const _omCache = new Map();
const _omPending = new Map();
const _OM_DELAY = 1500;
const _OM_RETRY_BASE = 3000;
// Les requêtes passent une par une : sans délai maximal, une seule réponse qui n'arrive jamais bloque toutes les suivantes.
const _OM_TIMEOUT = 10000;
const _OM_FRESH_MS = 5 * 60 * 1000;
const _OM_STALE_MS = 30 * 60 * 1000;
// Repli sur le dernier relevé quand Open-Meteo ne répond pas (erreur réseau, HTTP en erreur, 429 répétés) :
// 3 h au plus, et jamais présenté comme frais (audit du 06/12/2026, P2-14).
export const OM_REPLI_MAX_MS = 3 * 3600 * 1000;
const _OM_IDB = 'openmeteo:v1';
const _omIdbOpen = () => idbOpen(_OM_IDB, 1, r => r.result.createObjectStore('cache', { keyPath: 'url' }));
const _omIdbGet = (url) => idbGet(_omIdbOpen, 'cache', url);
async function _omIdbPut(url, data) {
    try {
        const db = await _omIdbOpen();
        const tx = db.transaction('cache', 'readwrite');
        const store = tx.objectStore('cache');
        store.put({ url, data, ts: Date.now() });
        store.getAllKeys().onsuccess = (e) => {
            try {
                const keys = e.target.result || [];
                if (keys.length < 300) return;
                store.getAll().onsuccess = (e2) => {
                    const rows = (e2.target.result || []).slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
                    const tx2 = db.transaction('cache', 'readwrite');
                    const st2 = tx2.objectStore('cache');
                    for (let i = 300; i < rows.length; i++) st2.delete(rows[i].url);
                };
            } catch {  }
        };
    } catch {  }
}

export function repliOpenMeteoUtilisable(releve, now = Date.now()) {
    return !!(releve?.data && Number.isFinite(releve.ts) && now - releve.ts < OM_REPLI_MAX_MS);
}
export async function fetchOpenMeteo(url) {

    const cached = _omCache.get(url);
    if (cached && Date.now() - cached.ts < _OM_FRESH_MS) return cached.data;

    if (_omPending.has(url)) return _omPending.get(url);
    const persisted = await _omIdbGet(url);
    if (persisted && Date.now() - persisted.ts < _OM_STALE_MS) {
        _omCache.set(url, { data: persisted.data, ts: persisted.ts });
        return persisted.data;
    }

    const promise = _omFetchQueued(url);
    _omPending.set(url, promise);
    try {
        const data = await promise;
        return data;
    } finally {
        _omPending.delete(url);
    }
}

async function _omFetchQueued(url) {

    while (_omRunning) {
        await new Promise(r => setTimeout(r, 100));
    }
    _omRunning = true;

    try {

        const cached = _omCache.get(url);
        if (cached && Date.now() - cached.ts < _OM_FRESH_MS) return cached.data;

        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                const res = await fetch(url, { signal: AbortSignal.timeout(_OM_TIMEOUT) });
                if (res.status === 429) {
                    const wait = _OM_RETRY_BASE * (attempt + 1);
                    console.warn(`Open-Meteo 429, retry ${attempt + 1}/3 dans ${wait}ms`);
                    await new Promise(r => setTimeout(r, wait));
                    continue;
                }
                if (!res.ok) {
                    console.warn(`Open-Meteo HTTP ${res.status}`);
                    break;
                }
                const data = await res.json();
                _omCache.set(url, { data, ts: Date.now() });
                _omIdbPut(url, data);
                return data;
            } catch (e) {
                console.warn('Open-Meteo fetch error:', e.message);
                break;
            }
        }
        console.warn('Open-Meteo indisponible pour', url.slice(0, 60), '— dernier relevé de moins de 3 h si disponible');
        const stale = await _omIdbGet(url);
        if (repliOpenMeteoUtilisable(stale)) {
            // Gardé avec sa propre date : l'appel suivant retente le réseau au lieu de le croire frais.
            _omCache.set(url, { data: stale.data, ts: stale.ts });
            return stale.data;
        }
        return null;
    } finally {

        await new Promise(r => setTimeout(r, _OM_DELAY));
        _omRunning = false;
    }
}
export function getNearestAirport(lat, lon, liste, minRunwayM = 0) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Array.isArray(liste)) return null;
    let best = null, bestKm = Infinity;
    for (const a of liste) {
        if (!a?.icao || !/^[A-Z][A-Z0-9]{3}$/.test(a.icao)) continue;
        if (!Number.isFinite(a.lat) || !Number.isFinite(a.lon)) continue;
        if (minRunwayM > 0 && (a.longestRunway || 0) < minRunwayM) continue;
        const km = distanceNm(lat, lon, a.lat, a.lon) * 1.852;
        if (km < bestKm) { bestKm = km; best = a; }
    }
    return best
        ? { icao: best.icao, name: best.name ?? '', lat: best.lat, lon: best.lon, km: Math.round(bestKm * 10) / 10 }
        : null;
}
