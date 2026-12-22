# Règles codées dans Prévol

Ce tableau liste les règles de sécurité et de réglementation que l'appli applique, avec leur seuil, leur référence et l'endroit du code qui les porte.

Il est vérifié par `test/regles.test.mjs` : pour chaque ligne, le test cherche l'**ancre** dans le **fichier**. Si une règle disparaît ou change de valeur dans le code sans que ce tableau suive, le test échoue, et son nom cite la référence en cause. Une règle modifiée volontairement se reporte donc ici dans le même commit.

Les références sont celles citées par le code. Celles marquées « à confirmer » n'ont pas été relues sur le texte en vigueur.

## Liens

- **SERA** : règlement d'exécution (UE) n° 923/2012, [EUR-Lex](https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX:32012R0923). FRA.xxxx désigne les mesures françaises de mise en œuvre de SERA.
- **Part-NCO** : règlement (UE) n° 965/2012, annexe VII, [EUR-Lex](https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX:32012R0965).
- **Arrêté du 24/07/1991** : conditions d'utilisation des aéronefs civils en aviation générale, [Légifrance](https://www.legifrance.gouv.fr/search/all?query=arr%C3%AAt%C3%A9%20du%2024%20juillet%201991%20conditions%20d%27utilisation%20des%20a%C3%A9ronefs%20civils%20en%20aviation%20g%C3%A9n%C3%A9rale).
- **Arrêté OPS-ULM du 17/02/2025** : [Légifrance](https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000051234453). Une révision est entrée en vigueur le 01/07/2026.
- **AIP France** : [SIA](https://www.sia.aviation-civile.gouv.fr/).
- **Safety Sense** : notices de la CAA britannique, [liste](https://www.caa.co.uk/general-aviation/safety-topics/safety-sense-leaflets).

## Minima météo VMC

| ID | Règle | Seuil | Référence | Fichier | Ancre |
|---|---|---|---|---|---|
| R01 | Visibilité en espace contrôlé | 5 km | SERA.5005 a), tableau S5-1 | js/core.js | `CTRL_VISI_M: 5000` |
| R02 | Plafond pour décoller, atterrir ou entrer en CTR | 1 500 ft | SERA.5005 b) 1) | js/core.js | `CTRL_CEIL_FT: 1500` |
| R03 | Visibilité au FL100 et au-dessus | 8 km | SERA.5005 a), tableau S5-1 | js/core.js | `CTRL_VISI_M_HIGH: 8000` |
| R04 | VFR spécial sur clairance | 1 500 m et 600 ft | SERA.5010 c) | js/core.js | `SP_CEIL_FT: 600` |
| R05 | Visibilité réduite en espace non contrôlé, de jour | 1 500 m | SERA.5005 a), tableau S5-1 | js/core.js | `UNCTRL_VISI_M: 1500` |
| R06 | Plafond de nuit, tous espaces | 1 500 ft | SERA.5005 c) 3) i) | js/core.js | `NIGHT_CEIL_FT: 1500` |
| R07 | Pas de visibilité réduite de nuit, ni au-dessus de 3 000 ft AMSL et 1 000 ft ASFC hors espace contrôlé | 5 km | SERA.5005 c) 3) ii), SERA.5001 ; audit 07/11, R-14 | js/core.js | `((isNight || haut) ? VMC_MINIMA.CTRL_VISI_M : VMC_MINIMA.UNCTRL_VISI_M)` |
| R08 | Classe G, base à 500 ft : légal mais prudence | 500 ft | SERA.3105 (fiche 8, audit 27/09) | js/core.js | `key: 'unctrl_lowceil'` |
| R09 | Classe d'espace inconnue : minima « contrôlés » | — | Audit 27/09, N5 | js/vfr-minima.js | `controlled: true, unknown: true` |
| R10 | Visibilité absente = inconnue, jamais 10 km | — | Ré-audit 26/09 | js/go-nogo.js | `let visiM = visiStr ? parseVisiToMeters(visiStr) : null;` |
| R11 | TEMPO et PROB : le plus pénalisant est retenu | — | Audit 27/09, M7 | js/vfr-minima.js | `for (const b of (tafData.tempo` |

## Nuit aéronautique

| ID | Règle | Seuil | Référence | Fichier | Ancre |
|---|---|---|---|---|---|
| R12 | Nuit = la plus prudente des deux limites : min(fin du crépuscule civil, coucher + 30 min) le soir, max(aube civile, lever − 30 min) le matin | 30 min | Règlement (UE) 923/2012, art. 2 ; décision pilote 07/11/2026 | js/nuit-aero.js | `nightStart: new Date(_validDate(times.dusk) ? Math.min(times.dusk.getTime(), ss30) : ss30)` |
| R13 | Bandeau, GO/NO-GO, nav et PDF lisent la même fenêtre de nuit | — | Règlement (UE) 923/2012, art. 2 ; audit 07/11, E-02 | js/flight-window.js | `const aeroStart = w.nightEnd;` |
| R14 | Nuit aéronautique (avant l'aube comprise, ou vol prévu de nuit) : verdict NO-GO, ramené à PRUDENCE si le pilote a coché « Qualifié VFR de nuit » (Réglages) et que l'avion n'est pas limité au VFR de jour ; « fin de journée proche » seulement de jour | — | Règlement (UE) 923/2012, art. 2 ; audit 07/11, R-08 ; audit 06/12, P3-3 | js/go-nogo.js | `if (nightNow || navNight) {` |
| R15 | Avion limité au VFR de jour par son manuel : vol de nuit signalé | — | Manuel de vol (WT9 LSA § 2.12) | js/go-nogo.js | `getActiveAircraft()?.vfrDayOnly` |

## Hauteurs, niveaux et espaces

| ID | Règle | Seuil | Référence | Fichier | Ancre |
|---|---|---|---|---|---|
| R16 | Hauteur minimale de jour, et de nuit | 500 ft, 1 500 ft | SERA.5005 f) 2), FRA.5005 c) 5) | js/flight-planner.js | `return isNight ? 1500 : 500;` |
| R17 | Marge conseillée au relief et aux obstacles | 1 000 ft jour, 1 500 ft nuit | FRA.5005 c) 5) | js/flight-planner.js | `return isNight ? 1500 : 1000;` |
| R18 | Niveaux semi-circulaires au-dessus de 3 000 ft ASFC | 3 000 ft | SERA.5005 g), AIP ENR 1.7.5 | js/flight-planner.js | `SEMICIRCULAR_MIN_FT = 3000` |
| R19 | Altitude de transition | 5 000 ft | AIP ENR 1.7 | js/flight-planner.js | `TRANSITION_ALT_FT = 5000` |
| R20 | Marge calculée sur l'altitude vraie (QNH bas, air froid) | 27,3 ft/hPa | Audit 23/10, M4 | js/flight-planner.js | `27.3 * (1013.25 - qnh)` |
| R93 | Marge au relief : QNH et température lus dans le METAR du départ, dont le texte est conservé à l'analyse | — | Audit 23/10, M4 ; inspection du 12/11 | js/engine.js | `raw: metar` |
| R21 | Pas de VFR au-dessus du FL195 | FL195 | SERA.5005 | js/airspace-profile.js | `MAX_BASE_FT = 19500` |
| R22 | Zones R, D et P toujours montrées sur le profil | — | Consigne pilote 20/09, audit 27/09 A8 | js/airspace-profile.js | `const rdp = isRdpZone(as.name` |
| R23 | Limites ASFC converties avec le relief, zone toujours élargie | — | Audit 27/09, M13 | js/airspace-profile.js | `const _elevs = points.map(p => p.elevFt)` |
| R118 | Zones R, D, P et parachutage : en France le SIA seul fait foi ; une zone openAIP n'est écartée que si elle est française (nom « LF- », « ZRT », « PARACHUTAGE », ou sans marque étrangère et centre dans un espace SIA) ; les zones étrangères proches de la frontière restent affichées | — | Audit du 06/12/2026, P1-4 | js/espaces-chargement.js | `if (_NOM_ZONE_ETRANGERE.test(nom)) return true;` |
| R138 | Belgique et Luxembourg : l'AIP belge (skeyes) fait foi pour tous les espaces (ENR 2.1, ENR 2.2, ENR 5.1, ENR 5.2 avec TRA, TSA, CBA, HTA, LFA, ENR 5.5 avec sites sportifs et zones Golf, AD 2.17 avec CTR, ATZ, RMZ, TMZ) ; le double openAIP d'un espace belge qui déborde chez un voisin est écarté | — | AIP Belgique ENR 2.1, ENR 2.2, ENR 5.1, ENR 5.2, ENR 5.5, AD 2.17 ; consignes pilote 06/12/2026 et 07/12/2026 | js/espaces-chargement.js | `const _TYPES_AIP_BE = new Set(['RESTRICTED', 'DANGER', 'PROHIBITED', 'CTR', 'TMA', 'CTA', 'RMZ', 'TMZ', 'ATZ', 'GLIDER', 'DROP']);` |
| R139 | Belgique : contour d'une tournure non reconnue (arc, cercle) refusé plutôt que tracé faux | — | AIP Belgique ENR 2.1, ENR 5.1, ENR 5.2, AD 2.17 | scripts/fetch-airspaces-be.mjs | `if (tournureInconnue(reste, tete)) return null;` |
| R140 | Fréquences des terrains belges et luxembourgeois (même AIP) : celles de l'AIP belge (AD 2.18) seules, jamais openAIP, bande VHF seule, 121.500 écartée, aucune fréquence supposée | 118.000–136.975 MHz | AIP Belgique AD 2.18 ; consigne pilote 06/12/2026 | scripts/fetch-freq-be.mjs | `f >= 118 && f <= 136.975 + 1e-6 && Math.abs(f - 121.5) > 1e-6` |
| R141 | Vol qui franchit une frontière (route qui coupe une frontière publiée par le SIA, ou terrains de deux pays dans le même plan de vol) : plan de vol obligatoire, déposé au moins 60 min avant le départ ; un plan par tronçon, coupé à chaque posé complet | 60 min | SERA.4001 b) 6) ; AIP France ENR 1.10, FRA.4001 d) ; AIP Belgique ENR 1.10 ; consigne pilote 06/12/2026 | js/frontieres.js | `export const DELAI_DEPOT_FRONTIERE_MIN = 60;` |
| R142 | Belgique et Luxembourg : openAIP n'est jamais utilisé ; espaces, balises radio et points de report openAIP situés dans le contour des deux pays (Eurostat GISCO, plus la partie maritime de la FIR de Bruxelles) sont écartés, et ni fiche ni recherche d'aérodrome EB ou EL ne passe par openAIP | contour BE + LU | AIP Belgique ENR 2.1, ENR 4.1, ENR 5.2 ; consigne pilote 07/12/2026 | js/espaces-chargement.js | `if (dedans * 2 >= total) return false;` |
| R143 | Balises radio et points de report VFR de Belgique et du Luxembourg : ceux de l'AIP belge (ENR 4.1, AD 2.22) ; un fichier de points radio qui garde une balise ou un point de report openAIP dans ces deux pays est refusé | — | AIP Belgique ENR 4.1, AD 2.22 ; consigne pilote 07/12/2026 | scripts/lib/sia-navaids.mjs | `if (typeof o[0] !== 'string' && paysBeLu(o[2], o[3], territoire)) return` |
| R144 | Frontière suivie par un espace belge (« along the … border ») : tracé du SIA quand la paire de pays y est, sinon contour Eurostat GISCO, jamais openAIP ; sans tracé à moins d'environ 600 m (SIA) ou 2 km (GISCO) des deux points de l'AIP, ligne droite signalée « frontière approchée » | 600 m, 2 km | AIP Belgique ENR 2.1, ENR 5.1, ENR 5.2 ; consigne pilote 07/12/2026 | scripts/fetch-airspaces-be.mjs | `for (const l of lignes.filter(l => l.sia && l.paire === paire)) {` |

## Carburant

| ID | Règle | Seuil | Référence | Fichier | Ancre |
|---|---|---|---|---|---|
| R24 | Réserve finale en navigation, de jour | 30 min | NCO.OP.125 | js/flight-planner.js | `RESERVE_MIN_DAY = 30` |
| R25 | Réserve finale de nuit | 45 min | NCO.OP.125 | js/flight-planner.js | `RESERVE_MIN_NIGHT = 45` |
| R26 | Réserve ULM de jour (l'ULM vole en VFR de jour : la nuit, la réserve avion de 45 min s'applique par prudence) | 15 min | Arrêté ULM du 17/02/2025, annexe § 4.1.4, relu sur Légifrance le 06/12/2026 : inchangé par l'arrêté modificatif du 16/03/2026 | js/flight-planner.js | `RESERVE_MIN_DAY_ULM = 15` |
| R27 | Réserve d'un vol local, de jour | 30 min | Arrêté du 24/07/1991, annexe § 5.6.4 | js/flight-planner.js | `LOCAL_RESERVE_MIN_DAY = 30` |
| R28 | Réserve d'un vol local, de nuit | 45 min | Arrêté du 24/07/1991, annexe § 5.6.4 | js/flight-planner.js | `LOCAL_RESERVE_MIN_NIGHT = 45` |
| R29 | Carburant pour rejoindre le dégagement, vent compris | — | NCO.OP.125 | js/flight-planner.js | `export function computeDiversionLeg(` |
| R30 | Carburant inutilisable ajouté au total requis | — | Manuel de vol | js/flight-planner.js | `export function withUnusableFuel(` |

## Performances piste

| ID | Règle | Seuil | Référence | Fichier | Ancre |
|---|---|---|---|---|---|
| R31 | Revêtement au décollage (herbe sèche, mouillée, contaminée) | ×1,20, ×1,30, ×1,30 | Safety Sense 7, audit 27/10 M7 | js/takeoff-performance.js | `takeoff: { soft: { dry: 1.20, wet: 1.30, contaminated: 1.30 }` |
| R32 | Revêtement à l'atterrissage (herbe sèche, mouillée, contaminée) | ×1,20, ×1,35, ×1,35 | Safety Sense 7, audit 27/10 M7 | js/takeoff-performance.js | `landing: { soft: { dry: 1.20, wet: 1.35, contaminated: 1.35 }` |
| R33 | Marge de piste = marge de la fiche avion | 20 % par défaut, 50 % au plus | Audit 27/10, M6 | js/takeoff-performance.js | `Math.max(0, Math.min(50, v)) : 20` |
| R34 | Vent arrière au décollage | ×1,10 par 2 kt | Audit 27/09, fiche 14 | js/takeoff-performance.js | `windFactor = 1 + Math.abs(hwKt) * 0.05` |
| R35 | Pente descendante jamais créditée au décollage | ×1,05 par 1 % montant | Audit 27/09, fiche 6 | js/takeoff-performance.js | `opts.slopePct > 0.05` |
| R97 | Masse au-delà de la référence au décollage, jamais de crédit sous la référence | ×1,20 par 10 % | Manuel de vol, décision pilote | js/takeoff-performance.js | `massFactor = Math.pow(1.20, excessPct / 10)` |
| R98 | Masse au-delà de la référence à l'atterrissage, jamais de crédit sous la référence | ×1,10 par 10 % | Manuel de vol, décision pilote | js/takeoff-performance.js | `massFactor = Math.pow(1.10, ((opts.massRatio - 1) * 100) / 10)` |
| R99 | Masse de référence des performances : celle du manuel, à défaut la MTOW | — | Décision pilote 26/11 | js/takeoff-performance.js | `const refKg = ac?.wb?.refMassKg > 0 ? ac.wb.refMassKg : ac?.wb?.mtowKg` |
| R36 | Altitude pression | 27,3 ft/hPa | Atmosphère type OACI, audit 23/10 m10 | js/density-altitude.js | `27.3 * (1013.25 - qnhHpa)` |
| R37 | Vent traversier : seuils génériques ou limite du manuel | 12 et 15 kt | Manuel de vol (traversier démontré) | js/go-nogo.js | `caution: limit ? Math.min(12, Math.round(limit * 0.8)) : 12,` |
| R38 | Dégagement jamais proposé s'il est IMC ou inatterrissable pour l'avion | — | Audit 27/09 (le code cite NCO.OP.105, à confirmer) | js/alternates.js | `if (r?.cat?.cat === 'IMC') continue;` |
| R91 | État de la piste lu dans le temps présent du message, même lecture au départ et à destination : contaminée (pluie forte, averse, orage, précipitation verglaçante, neige, grêle, grésil), mouillée (pluie, bruine, brume) | — | Estimation Prévol ; inspection du 12/11 | js/takeoff-performance.js | `return _wetFromTokens(parsed.raw || '');` |
| R92 | Piste absente de la base : longueur de la plus courte piste connue du terrain, jamais la plus longue | — | Inspection du 12/11 | js/takeoff-performance.js | `const min = Math.min(...connues);` |

## Masse et centrage

| ID | Règle | Seuil | Référence | Fichier | Ancre |
|---|---|---|---|---|---|
| R39 | Limites de centrage incluses | 0,5 kg, 1 mm | Manuel de vol, audit 27/09 A6 | js/wb-core.js | `export function pointInEnvelopeTolerant(` |
| R40 | Enveloppe jamais réordonnée | — | Audit 27/09, fiche 16 | js/wb-core.js | `export function envelopeSelfCrossings(` |
| R41 | Masse minimale du pilote | Selon le manuel | Manuel de vol (WT9 § 2.7), audit 27/10 M9 | js/wb-core.js | `wb.minPilotKg > 0 && pilotRow` |
| R155 | Second réservoir à un autre bras : le centrage doit rester dans l'enveloppe quel que soit le réservoir vidé en premier | — | Manuel de vol (DR400/160, DR400/180, CAP 10, D140), 21/12/2026 | js/wb-core.js | `const ordreConsoOk = ordres.every(p => p.inside);` |
| R156 | Fiche tirée d'un manuel de vol : masse et bras à vide jamais préremplis, la pesée de l'avion est obligatoire | — | Manuel de vol, fiche de pesée, 21/12/2026 | js/aircraft-database.js | `puis saisissez la masse et le bras à vide de sa dernière pesée` |
| R157 | Valeur non publiée par le manuel : laissée vide, jamais remplacée ni effacée par une mise à jour de fiche | — | 21/12/2026 | js/aircraft-fleet.js | `const absent = (o, k) => !!fiche.source && o[k] == null;` |

## Météo dangereuse et NOTAM

| ID | Règle | Seuil | Référence | Fichier | Ancre |
|---|---|---|---|---|---|
| R42 | SIGMET retenu s'il approche le terrain ou la route | 40 NM | Audit 27/09, M5 | js/sigmet.js | `SIGMET_ROUTE_NM = 40` |
| R43 | Seuils d'alerte météo avec planchers | — | Audit 27/09, M8 | js/weather.js | `const fl = (id, min, fb) => {` |
| R44 | Fenêtre du dossier NOTAM | 36 h | Audit 27/10, N5 | js/notam.js | `NOTAM_WINDOW_MIN = 36 * 60` |
| R45 | Points libres couverts par zone dans le dossier NOTAM | Demi-couloir 15 NM | Audit 27/10, N5 | js/notam.js | `demiCouloirNm = 15` |
| R100 | Ancienneté du dossier NOTAM : à actualiser, puis périmé | Plus de 30 min ; 2 h | SERA.2010 b) ; estimation Prévol | js/data-age.js | `notam: { freshMin: 31, agingMin: 120 }` |
| R101 | SIGMET, tendance QNH et isotherme 0 °C rechargés à chaque actualisation du terrain une fois le délai passé | 15 min ; 60 min | Prompt 21 ; estimation Prévol | js/data-age.js | `export const RECHARGE_MS = { sigmet: 15 * 60000, lente: 60 * 60000 };` |
| R102 | SIGMET expiré écarté du GO/NO-GO et de la carte ; sans fin de validité lisible, il reste compté | Fin de VALID (UTC) | SERA.12005 ; prompt 21 | js/sigmet.js | `return fin == null || nowMs <= fin;` |
| R103 | GO/NO-GO sur TAF : pire cas de la base, de l'ancienne valeur d'un BECMG en cours et des TEMPO et PROB actifs à l'heure visée | — | R11 ; audit du 28/11/2026 | js/go-nogo.js | `const couvre = (b) => b && h >= b.start && h < b.end;` |
| R104 | Alertes TAF : un TEMPO ne remplace jamais une base plus pénalisante, le pire de chaque valeur est retenu | — | R11 ; audit du 28/11/2026 | js/weather.js | `.filter(t => targetHour >= t.start && targetHour < t.end);` |
| R153 | Granules de glace (PL) : alerte « Grêle » comme la grêle et le grésil, au METAR comme au TAF, quelle que soit la langue | — | Décision pilote du 13/12/2026 | js/weather.js | `c.includes('GR') || c.includes('GS') || c.includes('PL')` |
| R105 | SIGMET : MTW, TSGR, VA CLD, DS et SS reconnus dans le texte | — | Annexe 3 OACI, tableau A6-1 ; audit du 28/11/2026 | js/sigmet.js | `if (/\bMTW\b` |
| R106 | SIGMET délimité par une ligne, un parallèle ou un méridien : tout le côté désigné compte, plus 40 NM autour de la limite | 40 NM | Annexe 3 OACI, tableau A6-1 ; audit du 28/11/2026 | js/sigmet.js | `if (limites.length) return _procheZoneLimites(limites, route, maxNm);` |
| R107 | METAR sans visibilité ou sans plafond mesuré : catégorie « NONE » sur la carte, les dégagements, le couloir de route et les favoris, jamais VMC | — | Audit 07/11, R-01 ; audit du 28/11/2026 | js/vfr-minima.js | `return { ...res, cat: 'NONE', class: 'cat-none', incomplet: true, visiM, ceilHund };` |
| R170 | Minima VFR du plan de vol : plafond ou visibilité inconnus = « non vérifiables », jamais conformes ; un seul des deux sous les minima suffit à alerter | — | SERA.5005 ; R107 ; critique du 22/12/2026 | js/vfr-minima.js | `v.level !== 'danger') return { level: 'unknown', key: 'unknown' };` |
| R108 | Dégagement jamais proposé sur un METAR incomplet | — | R38 ; audit du 28/11/2026 | js/alternates.js | `if (r?.cat?.cat === 'NONE') continue;` |
| R167 | Dégagements : âge du METAR écrit sur chaque terrain ; METAR trop ancien ou sans heure lisible = catégorie « ANCIEN », jamais recommandé | 116 min | SERA.2010 b) ; R64 ; critique du 22/12/2026 | js/alternates.js | `if (metarAncien(r?.raw, nowMs)) continue;` |
| R109 | Nuit du GO/NO-GO jugée à l'heure choisie sur le TAF, sinon au départ prévu, sinon maintenant | — | Règlement (UE) 923/2012, art. 2 ; audit du 28/11/2026 | js/go-nogo.js | `computeFlightWindow(lat, lon, _heureReferenceNuit(parsed))` |
| R110 | Vol local : nuit dès qu'une partie de [départ, arrivée + réserve] tombe dans la nuit | 30 min | NCO.OP.125 ; R69 ; audit du 28/11/2026 | js/flight-planner.js | `const endMs = nowNum + (Math.max(0, tripMin` |
| R120 | Vol local : nuit (et réserve de nuit) jugée à l'heure du vol : heure choisie sur le TAF, sinon départ prévu, sinon maintenant | — | R109 ; audit du 06/12/2026, P2-6 | js/flight-planner.js | `localFlightIsNight(icao, tripMin, nowMs = heureDuVolMs()` |
| R121 | Carte du dossier PDF : activation des zones (AZBA, NOTAM) jugée à l'heure du vol, pas à l'heure où le dossier est fait | — | R109 ; audit du 06/12/2026, P2-7 | js/flight-map-collect.js | `normalizeZones(items, { notams, now: heureVolMs,` |
| R122 | Cartes TEMSI, WinTEM et fronts choisies sur [départ, départ + durée] ; échéance mise en avant comptée depuis l'heure du vol | 60 min sans plan | R109 ; audit du 06/12/2026, P2-8 | js/temsi.js | `const departMs = heureReferenceVol(nowMs, state.lastParsed, state.manualTargetHour, state.planDepartHour);` |
| R123 | Piste en service, rose des vents et givrage cellule lus sur le TAF à l'heure visée (sinon maintenant), jamais sur son premier groupe ; givrage : pire de la base et des TEMPO en cours | — | R104, R111 ; audit du 06/12/2026, P2-9 | js/engine.js | `const h = Number.isFinite(heureVisee) ? heureVisee : heureTafCourante(parsed);` |
| R124 | Carte du dossier PDF : une zone active (AZBA, NOTAM) ou une zone P permanente traversée par la route figure toujours, même groupe décoché ; aucun groupe coché = mention sous la légende | — | AIP ENR 5.1 ; audit du 06/12/2026, P2-11 | js/flight-map-collect.js | `if (allowed && !allowed.has(kind0) && !allumee()) continue;` |
| R125 | Relevé AZBA en échec ou de plus de 12 h : la carte affiche « Activité RTBA inconnue », jamais un RTBA présenté comme inactif | 12 h | Audit du 06/12/2026, P2-12 | js/azba-source.js | `if (_releveA && now - _releveA < AZBA_AGE_MAX_MS) return 'ok';` |
| R126 | Dossier PDF : cartes TEMSI, WinTEM ou fronts absentes nommées sur une page « Cartes météo manquantes », jamais omises sans mention | — | Audit du 06/12/2026, P2-10 | js/pdf-annexes.js | `return ['temsi', 'wintem', 'fronts'].filter(k => !presentes.has(k));` |
| R127 | Seuils « Température » et « QNH » de la fenêtre des minima appliqués au METAR (remarques exclues) ; une alerte rouge donne NO-GO comme les autres seuils | 35/40 °C, -10/-20 °C, 1030/1040 hPa, 990/980 hPa par défaut | Audit du 06/12/2026, P2-13 | js/weather.js | `const qo = parseMetarQnhOat(` |
| R128 | Open-Meteo indisponible : repli sur le dernier relevé de moins de 3 h seulement, gardé avec sa date (jamais présenté comme frais) | 3 h | Audit du 06/12/2026, P2-14 | js/core.js | `now - releve.ts < OM_REPLI_MAX_MS` |
| R129 | Relief du profil échantillonné environ tous les 1 NM (20 à 300 points par branche) | 1 NM | FRA.5005 c) 5) ; audit du 06/12/2026, P2-15 | js/route-elevation.js | `export const PAS_RELIEF_NM = 1;` |
| R130 | « Adapter l'altitude aux zones » : relief inconnu = aucune descente proposée, croisière gardée et conflit signalé | — | SERA.5005 f) ; audit du 06/12/2026, P2-16 | js/zone-altitudes.js | `if (typeof solAt !== 'function') return reliefInconnu();` |
| R131 | Plafond de la requête NOTAM et filtre des espaces traversés calculés sur la branche la plus haute du plan | +1 000 ft (NOTAM) | Audit du 06/12/2026, P2-17 | js/notam.js | `return Math.ceil(Math.max(v, ...alts) / 100) + 10;` |
| R132 | Flotte : un modèle générique repris (distances moyennes, sans centrage) est signalé dans le formulaire jusqu'à sa remise à zéro | — | Audit du 06/12/2026, P2-18 | js/fleet-ui.js | `note.hidden = !estModeleGenerique(ac) && !source;` |
| R133 | Hors ligne : les données data/*.json lues en cours de route ont leur propre cache, conservé d'une version à l'autre | 150 fichiers | Audit du 06/12/2026, P2-19 | sw.js | `const DATA_CACHE = 'mt-data-v1';` |
| R175 | Mise à jour : une version n'est installée que si tous ses fichiers js, css et vendor ont l'empreinte posée au déploiement ; sinon l'ancienne reste, complète | SHA-256, 8 octets | Mélange v1.804 et v1.805 vu le 22/12/2026 | sw.js | `if (controleActif && !(await memeVersion(u, r.clone()))) throw new Error('autre version');` |
| R135 | Relais NOTAM : au plus 48 requêtes PIB SOFIA par demande (sous les 50 sous-requêtes Cloudflare) ; route, puis tronçons, zones, branches ; au-delà, dossier indisponible | 48 | Audit du 06/12/2026, P2-2 | worker/index.js | `export const SOFIA_PIB_MAX = 48;` |
| R136 | Relais : la recherche de lieux Nominatim a sa limite de débit par adresse et ses réponses gardées 24 h (charte d'usage Nominatim) | 24 h | Audit du 06/12/2026, P2-5 | worker/index.js | `export const TTL_LIEU_SEC = 86400;` |
| R137 | Log de nav : délai de dépôt du plan de vol ATS imprimé (VFR intérieur, vol transfrontalier) | 30 min / 60 min | AIP France ENR 1.10, FRA.4001 ; audit du 06/12/2026 | js/navlog-pdf.js | `dépôt au moins 30 min avant le départ en VFR intérieur` |
| R134 | Relais : chaque appel à une source amont (AEROWEB, SOFIA, openAIP, Discord, relais générique) a un délai d'attente ; un amont muet donne une erreur, l'appli passe à son repli | 10 s AEROWEB, 15 s SOFIA, 40 s pour le dossier AZBA de toute la métropole (~30 s) | Audit du 06/12/2026, P2-1 | worker/index.js | `export const DELAI_SOFIA_MS = 15000;` |
| R111 | Vent traversier du verdict calculé sur la piste choisie par le pilote | — | Audit du 28/11/2026 | js/go-nogo.js | `selectBestRunway(runways, parseWindLoose(list[0]), forcedId, dec, fermees)` |
| R112 | Densité-altitude ou tendance QNH en rouge : NO-GO ; la densité-altitude reste une prudence quand les distances de décollage jugent la piste (longueur connue) | 3 hPa/h | Audit du 28/11/2026 ; critique du 22/12/2026 | js/go-nogo.js | `const level = evalDa.level === 'danger' && !pisteJugee ? 'danger' : 'caution';` |
| R169 | Verdict GO/NO-GO déduit de la seule liste des raisons : une raison bloquante donne NO-GO, toute autre raison donne au moins PRUDENCE, GO seulement sans aucune raison | — | R112 ; critique du 22/12/2026 | js/go-nogo.js | `if (reasons.some(r => r.level === 'danger')) return 'NO-GO';` |
| R163 | Vent absent du METAR (`/////KT`) : au moins PRUDENCE avec sa raison, jamais un GO muet | — | SERA.2010 b) ; critique du 22/12/2026 | js/go-nogo.js | `if (parsed.isMetar && !windStrs.length) {` |
| R164 | Givrage cellule jugé sur T, Td et les nuages même quand l'isotherme 0 °C manque ; sans risque trouvé, résultat inconnu, jamais « Aucun risque » | — | Critique du 22/12/2026 | js/freezing-level.js | `if (!isoConnu && level === 'ok') return null;` |
| R165 | Isotherme 0 °C non chargé : PRUDENCE s'il y a un plafond et que la température est basse ou inconnue ; rien pendant le chargement | 10 °C | Décision pilote 22/12/2026 | js/freezing-level.js | `export const ISOTHERME_T_MAX_C = 10;` |
| R166 | Pastille « Givrage cellule » : « -- » quand le calcul n'a pas pu se faire | — | R164 ; critique du 22/12/2026 | js/widgets.js | `if (!risk) return` |
| R173 | Givrage cellule : une couche BKN ou OVC de base non mesurée compte comme un nuage, même au-dessus d'une couche mesurée ; isotherme 0 °C à FL100 ou plus bas = PRUDENCE au moins, jamais « Aucun risque » | 10 000 ft | R164, R165 ; décision pilote 22/12/2026 | js/freezing-level.js | `if (isoConnu && baseInconnue && freezingLevelFt <= VFR_ICING_MAX_FT` |
| R113 | Altitude du terrain inconnue : ni densité-altitude ni distances calculées, jamais 0 ft supposé | — | Audit du 28/11/2026 | js/takeoff-performance.js | `!Number.isFinite(metar.elevationFt)) return null;` |
| R171 | QNH ou température du terrain inconnus (TAF, METAR incomplet, station voisine) : densité-altitude et décollage dits non vérifiés, PRUDENCE au mieux, jamais GO | — | R113, R169 ; décision pilote 22/12/2026 | js/go-nogo.js | `if (!perf) reasons.push(performancesNonVerifiees(parsed, icao, isFr));` |
| R172 | Longueur de piste inconnue : décollage dit non vérifié, PRUDENCE au mieux, jamais GO ; NO-GO si la densité-altitude est en rouge (R112) | — | R112, R169 ; décision pilote 22/12/2026 | js/go-nogo.js | `if (toResult?.level === 'unknown') {` |
| R114 | Piste mouillée ou contaminée : temps présent du METAR, groupes du TAF actifs à l'heure visée | — | Audit du 28/11/2026 | js/takeoff-performance.js | `const iFin = mots.findIndex((t, i) => i > debut` |
| R115 | Niveau semi-circulaire calculé branche par branche sur la route magnétique de chacune ; aucun niveau proposé pour une branche de déclinaison inconnue | — | SERA.5005 g) ; audit du 28/11/2026 | js/flight-planner-ui.js | `const levelsParBranche =` |
| R116 | Surconsommation de montée comptée sur chaque branche qui monte, depuis le terrain après un posé | — | Audit du 28/11/2026 | js/flight-planner.js | `const altDebutBranche = (i) =>` |
| R119 | Cartes TEMSI et fronts : le relais ne sert et ne garde en cache qu'une image reconnue à ses octets (PNG, GIF, JPEG, WebP) ; page de connexion AEROWEB = reconnexion, un second essai, puis « indisponible », jamais une page HTML amont | 30 min de cache | Audit du 06/12/2026, P1-1 | worker/index.js | `const type = typeImageAeroweb(bytes);` |
| R117 | SIGMET en France : AEROWEB fait foi ; relais en échec ou réponse illisible = SIGMET français d'aviationweather.gov en secours, signalés (PRUDENCE, sans AIRMET ni GAMET) ; secours vide ou en échec = « SIGMET indisponibles », jamais « aucun SIGMET » | — | Audit du 06/12/2026, P1-3 ; décision pilote 22/12/2026 | js/sigmet.js | `return secours.length ? secours : null;` |
| R160 | Fronts : AEROWEB injoignable = dernière analyse du DWD, de moins de 24 h, source nommée ; TEMSI : lien vers aviation.meteo.fr ; une liste gardée ne montre plus les échéances passées | 24 h fronts, 6 h TEMSI | Décision pilote 22/12/2026 | worker/index.js | `if (!(maintenant - t <= DWD_AGE_MAX_MS)) return [];` |
| R46 | Profil : « CB possible » estimé sur code orage | Codes WMO 95, 96, 97, 99 | Estimation Prévol | js/cloud-section.js | `CODES_ORAGE = [95, 96, 97, 99]` |
| R47 | Profil : « CB possible » estimé sur instabilité et épaisseur | CAPE ≥ 1000 J/kg et 3 niveaux couverts | Estimation Prévol | js/cloud-section.js | `CAPE_CB_JKG = 1000` |
| R48 | Profil : nuage cumuliforme estimé sur instabilité | CAPE ≥ 200 J/kg ou averses ≥ 0,1 mm | Estimation Prévol | js/cloud-section.js | `CAPE_DEVELOPPEMENT_JKG = 200` |
| R49 | Profil : épaisseur exigée pour le « CB possible » estimé sur CAPE | 3 niveaux contigus dès SCT | Estimation Prévol | js/cloud-section.js | `NIVEAUX_CONTIGUS_MIN = 3` |
| R50 | Profil : base des nuages, premier niveau AROME assez couvert | 12,5 % | Mesure METAR 23/10-06/11/2026 | js/cloud-section.js | `SEUIL_BASE_PCT = 12.5` |
| R51 | Carburant : forfait d'une escale intermédiaire, ajouté au roulage du devis et à la conso de la branche qui y arrive | Posé 15 min, touch-and-go 5 min (intégration), survol 0 | NCO.OP.125 | js/flight-planner.js | `export function forfaitEscaleMin(` |
| R77 | NOTAM critique : terrain fermé (code Q FALC) | — | SERA.2010 b) ; OACI Doc 8126, codes NOTAM | js/notam-hazards.js | `{ q: /^FALC/, kind: 'ad_closed', level: 'critique' }` |
| R78 | NOTAM critique : piste fermée (code Q MRLC) | — | SERA.2010 b) ; OACI Doc 8126, codes NOTAM | js/notam-hazards.js | `{ q: /^MRLC/, kind: 'rwy_closed', level: 'critique' }` |
| R79 | NOTAM critique : distances déclarées ou seuil modifiés (codes Q MD, MT), « Attention » si aucune distance n'est citée | — | SERA.2010 b) ; OACI Doc 8126, codes NOTAM | js/notam-hazards.js | `if (kind === 'rwy_distances' && source === 'q' && !RE_RUNWAY_DIST.test(texte)) level = 'attention';` |
| R80 | NOTAM : le texte relève toujours un NOTAM critique, « Attention » seulement si le code Q est générique ; jamais sur un NOTAM « trigger » d'AIP SUP | — | SERA.2010 b) | js/notam-hazards.js | `if (rt && !trigger && (rt.level === 'critique'` |
| R81 | NOTAM : fenêtre analysée, durée du vol plus une marge | Durée + 60 min (1 h par défaut) | SERA.2010 b) ; estimation Prévol | js/notam-hazards.js | `MARGE_FENETRE_MIN = 60` |
| R82 | NOTAM d'espace au-dessus de la croisière : classé « Info » | Base ≥ croisière + 1 000 ft | Estimation Prévol | js/notam-hazards.js | `MARGE_ALTITUDE_FT = 1000` |
| R83 | NOTAM d'un terrain hors départ, arrivée, escale et dégagement : classé « Info » | — | Estimation Prévol | js/notam-hazards.js | `level = plafonne(level, 'info');` |
| R84 | Piste fermée par NOTAM : toujours « Critique ». Distances réduites ou restriction sur une piste qui n'est pas la piste sélectionnée : « Attention » au lieu de « Critique » ; si la piste sélectionnée est elle-même fermée, les autres pistes ne sont pas déclassées | — | Estimation Prévol | js/notam-hazards.js | `notes.push({ key: 'other_rwy', rwy: retenue });` |
| R85 | Horaires D) déclassés seulement s'ils sont lus en entier (HHMM-HHMM, H24) ; sinon « horaires D) à vérifier » | — | Estimation Prévol | js/notam-hazards.js | `if (!h && level !== 'info') notes.push({ key: 'check_hours' });` |
| R86 | Horaires D) « SR-SS » (lever au coucher du soleil, au terrain de départ) : « Info » si le vol est entièrement de nuit, heure du lever ou du coucher si le vol les chevauche ; sans heures de soleil, « à vérifier » pour un vol de nuit | — | Estimation Prévol | js/notam-hazards.js | `notes.push({ key: 'sr_ss_off' });` |
| R87 | Piste fermée par NOTAM (code Q MRLC, « RWY xx CLSD », ou piste désignée par son revêtement : « UNPAVED RWY CLSD », « PISTE NON REVETUE FERMEE », revêtement lu dans les données SIA) dans les 6 prochaines heures : jamais retenue au vent (rose, perfs, vent traversier), sauf choix explicite du pilote | 6 h | SERA.2010 b) | js/engine.js | `list.sort((a, b) => (a.closed - b.closed)` |
| R88 | Piste du verdict décollage et atterrissage recalculée sur le vent du message courant ; la piste de la rose ne sert que de repli sans vent ; la piste choisie par le pilote (paire et sens) reste prioritaire, même vent arrière | — | Audit 09/11, R-01 | js/takeoff-performance.js | `const sel = selectBestRunway(apt.runways, wind, state.forcedRunway, magDeclination, fermees);` |
| R89 | Message d'une autre station collé à la main : verdict au mieux PRUDENCE, raison citant les deux codes | — | Audit 09/11, R-02 | js/go-nogo.js | `if (parsed?.code && state.requestedIcao && !state.warningMessage` |
| R154 | Piste en service choisie sur le premier vent du message (direction et vitesse moyennes), jamais sur la rafale ni sur le secteur de vent variable ; les composantes de la vue 3D (face, arrière, travers) sont calculées sur ce même vent, rafale comprise, sans le secteur variable (travers et arrière à la rafale, vent de face crédité au vent moyen) ; les performances et le GO/NO-GO restent au pire cas (R52) | — | Décision pilote du 20/12/2026 | js/engine.js | `(auVent ? Math.round(b.hw) - Math.round(a.hw) : 0)` |
| R90 | Pistes parallèles (ou vent de face égal, ou pas de vent) : la plus longue est retenue (longueur SIA, à défaut base des terrains) | — | Estimation Prévol | js/engine.js | `((b.len ?? -1) - (a.len ?? -1))` |
| R152 | Piste publiée dans un seul sens : retenue comme les autres, vent arrière compté dans le verdict, jamais ignorée | — | Analyse du 13/12/2026 | js/engine.js | `const m2 = parts.length > 1 ? parts[1].match(/(\d{2}[LRC]?)(?:.*?(\d{3})°?)?/) : null;` |
| R94 | Givrage carburateur : zones du diagramme « Température / Point de rosée » de l'AESA ; seule la zone « sévère quelle que soit la puissance » passe le verdict en PRUDENCE | Zone bleue du diagramme (0 à 16 °C environ, écart jusqu'à 7,5 °C) | AESA, « Piston Engine Icing » ; FFA, Règle pratique « Temps d'hiver » (12/2022, `docs/2022-12-RP Temps d'hiver.pdf`) ; BEA, étude givrage (12/2023, `docs/Synthese_etude_givrage_VF_041223.pdf`) | js/carb-icing.js | `if (r?.level !== 'serious') return null;` |
| R95 | Zone P traversée par le plan de vol : allumée sur la carte sans NOTAM, active H24 ; une zone P à horaire « NOTAM » ne s'allume que sur NOTAM | H24 | AIP France ENR 5.1 | js/route-zones.js | `export function zonePPermanente(hor) {` |

## Correctifs des audits du 07/11/2026

| ID | Règle | Seuil | Référence | Fichier | Ancre |
|---|---|---|---|---|---|
| R52 | Vent VRB : traversier et vent arrière pris à 100 % de max(vitesse, rafale) | 100 % | Audit 07/11, R-02, C-01 | js/wind-components.js | `crosswindKt: peak, headwindKt: peak > 0 ? -peak : 0` |
| R53 | Secteur dddVddd : pire cas sur le secteur, 100 % s'il contient QFU ± 90° | Pas de 10° | Audit 07/11, R-03, C-02 | js/wind-components.js | `if (_inSector(_norm(p + dec), wind.varFrom, wind.varTo)) sinMax = 1;` |
| R54 | TAF : vent de base, BECMG en transition et TEMPO/PROB actifs, pire cas retenu | — | Audit 07/11, R-04 | js/wind-components.js | `if (b.vent && h >= b.start && h < b.end) push(b.vent);` |
| R55 | METAR sans visibilité ou sans nuages décodés : NO-GO, VMC non vérifiables | — | SERA.5005 ; audit 07/11, R-01 | js/go-nogo.js | `if ((gaps.visi || gaps.cloud) && v.level !== 'danger') {` |
| R56 | Donnée absente ou plafond non mesuré : catégorie INCONNU, jamais VMC par défaut | — | Audit 07/11, R-01, R-07 | js/engine.js | `return { ...catObj, cat: 'UNKNOWN', class: 'cat-unknown', known: catObj.cat };` |
| R57 | Visibilité suivie de NDV décodée | — | Audit 07/11, R-05 | js/vfr-minima.js | `/^\d{4}(NDV|NDZ|ND)?$/` |
| R58 | VV/// : plafond 0 ft pour les minima de route et le dossier | 0 ft | Audit 07/11, R-19 | js/vfr-minima.js | `/^VV\/{3}/.test(t)` |
| R59 | Décollage : roulement majoré ≤ TORA, 50 ft majoré ≤ TODA ; atterrissage : 50 ft majoré ≤ LDA | — | AIP AD 2.13 ; audit 07/11, C-17 | js/takeoff-performance.js | `const lvlRoll = runwayLevel(corr.groundRoll, rollMargined, toraFt);` |
| R60 | Distances déclarées inconnues : longueur physique, LDA diminuée du seuil décalé | — | Audit 07/11, C-17 | js/sia-data.js | `lda: Math.max(0, r.len - dispM)` |
| R61 | NOTAM de la fenêtre de vol réduisant TORA, TODA, ASDA ou LDA : plus petite valeur retenue | 6 h | Audit 07/11, C-17 | js/runway-notam.js | `if (cur == null || r.m < cur) {` |
| R62 | Atterrissage, vent arrière : +40 % pour un vent arrière égal à 10 % de la vitesse d'approche, sans plafond ; Vapp inconnue = 50 kt | ×(1 + 4 × vent arrière / Vapp), soit +8 % par kt à 50 kt | CAA Safety Sense 7 ; décision pilote 06/12/2026 (audit 06/12, P1-2) | js/takeoff-performance.js | `else windFactor = facteurVentArriereAtterrissage(hw, opts.approachSpeedKt);` |
| R63 | Atterrissage, vent de face crédité à 50 % | −0,5 % par kt, plancher ×0,85 | Décision pilote 07/11 ; audit C-04 | js/takeoff-performance.js | `windFactor = Math.max(0.85, 1 - 0.5 * hw / 100)` |
| R64 | Âge du METAR lu dans son groupe ddhhmmZ (METAR collé ou ancien) | 116 min | Audit 07/11, R-06 | js/go-nogo.js | `const obsMs = metarObsTimeMs(rawTxt) ?? getLastMetarObsMs();` |
| R168 | Âge du METAR (tuile Météo, log de nav) lié au terrain affiché : un TAF chargé ailleurs n'hérite jamais de l'âge du METAR précédent | — | SERA.2010 b) ; critique du 22/12/2026 | js/data-age.js | `_dernierMetar.icao === state.requestedIcao ? _dernierMetar.obsMs : null` |
| R159 | METAR plus ancien que celui déjà reçu pour le même terrain : jamais affiché ni utilisé ; le relais redemande un METAR de plus de 45 min et sert le plus récent des deux | 45 min | Copies périmées d'aviationweather.gov constatées le 22/12/2026 | js/data-age.js | `metarObsTimeMs(connu, nowMs) > obs` |
| R161 | Vent mesuré par une station Météo-France près d'un terrain sans METAR propre : affiché jusqu'à 5 km, « aux environs » de 5 à 10 km si l'écart d'altitude est connu et ne dépasse pas 100 m, jamais au-delà ; mesure de plus de 30 min écartée ; ajoute au plus une PRUDENCE, jamais un GO ni un NO-GO | 5 km, 10 km, 100 m, 30 min | Décision pilote 22/12/2026 | js/vent-mesure.js | `export const AGE_MAX_MS = 30 * 60e3;` |
| R162 | Vent prévu (modèle AROME, pas de 15 min) sur un terrain sans METAR propre : au plus 6 h, présenté comme une prévision ; ajoute au plus une PRUDENCE sur un METAR, jamais un GO ni un NO-GO | 6 h | Décision pilote 22/12/2026 | js/vent-prevu.js | `export const HORIZON_MS = 6 * 3600e3;` |
| R65 | Classes B, C et D : clairance ATC, pas simple contact | — | SERA.6001 ; audit 07/11, R-10 | js/route-zones.js | `if (cls === 'B' || cls === 'C' || cls === 'D') return 'clairance';` |
| R66 | SIGMET : distance mesurée sur chaque tronçon de la route, intersection comprise | 40 NM | Audit 07/11, R-11 | js/sigmet.js | `if (c !== d && _segmentsIntersect(a, b, c, d)) return true;` |
| R67 | SIGMET TURB et MTW : danger ; AIRMET : prudence | — | Audit 07/11, R-12 | js/sigmet.js | `(s.hazard === 'TURB' || s.hazard === 'MTW') ? 'danger' : lbl.level` |
| R158 | SIGMET ou AIRMET de turbulence ou de givrage écarté du verdict si sa base publiée est au-dessus de FL100 et à plus de 2 000 ft au-dessus de l'altitude prévue la plus haute ; base illisible, « SFC » ou « TOP » seul : retenu ; orage, onde, grêle et cendres : toujours retenus | FL100 ; 2 000 ft | Annexe 3 OACI, tableau A6-1 (niveaux du phénomène) ; demande du pilote, 22/12/2026 | js/sigmet.js | `return base != null && base > plafond;` |
| R68 | Z sécu : relief et obstacles d'une bande de ±5 NM autour de la route | ±5 NM | Décision pilote 07/11 ; audit C-05 | js/flight-planner.js | `ZSECU_BAND_NM = 5` |
| R69 | Vol de nuit dès qu'une partie de [départ, arrivée + réserve] tombe dans la nuit | — | NCO.OP.125 ; audit 07/11, R-09 | js/engine.js | `const endMs = arrMs + Math.max(0, reserveMin || 0) * 60000;` |
| R70 | Nuit détectée : calcul de nav passé en nuit (réserve 45 min) sans action du pilote | 45 min | NCO.OP.125 ; audit 07/11, R-16 | js/flight-planner-ui.js | `if (!_nightChoice && plan && autoNight !== isNight) {` |
| R71 | Dossier de vol : « Vol de nuit » ou « NO-GO : avion VFR jour, vol de nuit » en tête de synthèse | — | Règlement (UE) 923/2012, art. 2 ; manuel de vol | js/flight-planner.js | `export function nightCoverRows(` |
| R72 | Classe G, base sous 500 ft : IMC | 500 ft | SERA.5005 f) ; audit 07/11, R-18 | js/core.js | `key: 'unctrl_below500'` |
| R73 | Espace non contrôlé au-dessus de 3 000 ft AMSL et de 1 000 ft ASFC : visibilité 5 km | 3 000 ft, 1 000 ft | SERA.5001 ; audit 07/11, R-14 | js/core.js | `UNCTRL_LOW_ALT_FT: 3000` |
| R74 | Zone R, D ou P sur le terrain : motif séparé, jamais classe d'espace | — | Audit 07/11, R-13 | js/vfr-minima.js | `if (nom && !zonesRdp.includes(nom)) zonesRdp.push(nom);` |
| R75 | Vent de face plus fort que la TAS : tronçon impossible, ni vitesse sol ni carburant calculés | GS ≤ 0 | Audit 07/11, C-08 | js/flight-planner.js | `export function fuelImpossible(fuel) {` |
| R76 | Carburant et temps nécessaires arrondis au supérieur, distances disponibles à l'inférieur, totaux sur la somme non arrondie | 0,1 L, 1 min, 1 m | Audit 07/11, C-12 | js/flight-planner.js | `export const ceil1 = (x) => Math.ceil(x * 10 - 1e-6) / 10 + 0;` |
| R96 | Dossier de vol : tuile Météo rouge en IMC ou VMC non vérifiables, ambre en conditions limites, quel que soit l'âge du METAR | — | SERA.5005 ; critique du 21/11/2026 | js/flight-file.js | `vmc === 'unverified') w = 'danger';` |
| R174 | Dossier de vol : tuile Météo ambre quand le plafond n'est pas mesuré (BKN ou OVC sans hauteur), comme le verdict ; l'impression du dossier en vol local reste possible | — | SERA.5005 ; R96 ; décision pilote 22/12/2026 | js/go-nogo.js | `return vmc.ceilUnknown ? 'plafond_inconnu' : 'ok';` |
| R176 | Dossier de vol : tuile Perfs piste ambre quand la longueur de piste est inconnue, comme le verdict ; l'impression du dossier en vol local reste possible | — | R172 ; décision pilote 22/12/2026 | js/flight-file.js | `: levels.some(l => l !== 'ok') ? 'warn' : 'ok',` |
| R177 | Un message d'absence ou d'erreur, en français ou en anglais, n'est jamais analysé comme un METAR ni compté comme un TAF chargé | — | Critique du 22/12/2026 | js/app.js | `sansMessageMeteo(raw)) {` |
| R178 | Dossier de vol et page de garde du PDF : le TAF n'est dit chargé que s'il a été consulté pour ce terrain depuis moins de 12 h après son émission ; un METAR affiché ne suffit pas ; « TAF à charger » = ambre, l'impression en vol local reste possible | 720 min | SERA.2010 b) ; décision pilote 22/12/2026 | js/data-age.js | `ageLevel(metarAgeMin(t.ms, nowMs), 'taf') !== 'old' ? t.etat : null;` |
| R145 | Aérodrome IFR hors espace contrôlé : triangle dans l'axe d'une piste à approche aux instruments, pointe au seuil | 6 NM × 1,2 NM | GEN 1.7 § 16.9.2.1 ; légende SCAN OACI 2026 | js/ifr-triangles.js | `export const IFR_LONGUEUR_NM = 6;` |
| R146 | Espace couvert jusqu'au FL 115 ou 3000 ft ASFC, le plus élevé des deux : TMA et CTA de plancher ≥ FL 115, ou ≥ 11 500 ft ASFC, non représentées ; zones P, R, D jamais filtrées par leur plancher | FL 115, 11 500 ft ASFC | Légende SCAN OACI 2026 | js/espaces-decodage.js | `if (lim.unit === 6) return +lim.value >= 115;` |
| R147 | Zone P, R ou D de faible superficie représentée par une croix rouge, sans contour | plus grande dimension < 0,5 NM | Légende SCAN OACI 2026 | js/rdp-etiquettes.js | `export const ZONE_FAIBLE_SUPERFICIE_NM = 0.5;` |
| R148 | RTBA (balise `<Rtba>` de l'export SIA) réellement active (AZBA, NOTAM), sinon dessinée comme une zone R : hachures larges sur toute la zone, bord épais ; activable de nuit uniquement (tous les créneaux bornés par SS, SR ou prolongeant la nuit jusqu'à 0600) : bord rouge et rose | 0600 | Légende SCAN OACI 2026 | js/rdp-etiquettes.js | `export function rtbaNuitSeule(horTxt) {` |
| R149 | Parcs et réserves (PRN de l'export SIA, contour INPN des réserves naturelles nationales rattachées par leur nom à moins de 3 km du point SIA, cœurs des parcs nationaux) et installations à survol réglementé (SUR) dessinés ; hauteur de survol écrite seulement si elle diffère de 1000 ft (cœurs des parcs nationaux : 1000 m du décret écrits 3300 ASFC, comme le SIA) | 1000 ft | Légende SCAN OACI 2026, règles de survol | js/survol-reglemente.js | `export const SURVOL_HAUTEUR_DEFAUT_FT = 1000;` |
| R150 | Obstacles représentés sur la carte et le PDF à partir de 300 ft sol (tous gardés pour le contrôle sous la route) ; symbole élevé à partir de 500 ft sol ; feux aéronautiques au sol dessinés à plus de 3 km de tout aérodrome | 300 ft, 500 ft, 3 km | Légende SCAN OACI 2026, obstacles | js/obstacles-symboles.js | `export const OBSTACLE_SEUIL_FT = 300;` |
| R151 | Alerte vols militaires à basse altitude : croisière prévue sous 1500 ft ASFC, du lundi au vendredi hors jours fériés (Code du travail L3133-1), de LS−30 à CS+30 | 1500 ft ASFC, 30 min | Légende SCAN OACI 2026, avis important | js/vols-militaires-bas.js | `export const VOL_MIL_HAUTEUR_FT = 1500;` |
