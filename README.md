# Prévol

**Météo aéronautique en temps réel pour pilotes VFR** — décodage et visualisation
graphique des METAR/TAF, planification de vol, performances décollage et log de nav,
dans une PWA installable qui fonctionne aussi hors ligne.

🌐 **Application en ligne :** <https://papabear56.pages-perso.free.fr/> (HTTPS — PWA installable, suivi GPS actif)

📦 **Version actuelle : 3.1** — fiabilité décisionnelle (vents de croisière isobariques à l'heure de vol, minima SERA.5005, crépuscules civils, réserve carburant réglementaire — 30 min en vol local, zones ASFC converties avec le relief, filtre géographique SIGMET…), **carte régionale « carte type OACI »** et **étiquettes SIV** sur les limites des secteurs — journal complet en bas de page.

## Captures d'écran

| Météo & rose des vents | Performance décollage |
|:---:|:---:|
| ![METAR décodé, rose des vents et widgets météo](captures/capture-meteo.png) | ![Panneau performance décollage avec schéma en coupe](captures/capture-perfs-decollage.png) |

| Calcul de navigation | Carte régionale & profil d'élévation |
|:---:|:---:|
| ![Calcul de navigation LFPB → LFRM](captures/capture-navigation.png) | ![Carte régionale avec route et profil d'élévation](captures/capture-carte-regionale.png) |

---

## Fonctionnalités

### Météo & briefing
- **METAR / TAF** décodés en clair et visualisés graphiquement (rose des vents
  animée, piste en service publiée par la rose des vents, tendances sur 24 h).
- **Widgets météo** : température / point de rosée, tendance de pression,
  **givrage carburateur** (zones à risque ; la zone sévère à toutes puissances
  passe le GO/NO-GO en PRUDENCE), niveau de congélation, vents en altitude,
  plafond & visibilité.
- **Verdict GO / NO-GO unifié** : raisons bloquantes en tête, chacune avec
  un titre en couleur et son détail en gris (dépliable d'un toucher), et ligne
  « Préparation » qui reprend l'état du rail Briefing (étapes à compléter,
  clic vers la première) sans changer le verdict.
- **SIGMET / AIRMET** actifs autour du terrain : évalués pour le GO/NO-GO
  et tracés sur la carte régionale (bouton « SIGMET », polygones du
  phénomène rafraîchis avec le verdict). Les PIREP ont été retirés.
- **Radar de précipitations** (LibreWXR, RainViewer en secours) en superposition carte.
- **Fenêtre de vol jour VFR** avec alerte de nuit (crépuscules calculés).
- **Mode cockpit** (briefing express ultra-lisible) et **thème clair /
  sombre** persistant (l'ancien « mode nuit rouge » a été remplacé par le
  thème clair de briefing).
- **Badge d'âge des données** : pilule verte / ambre / rouge selon la
  fraîcheur du message, **au rythme propre à son type** — METAR observé
  toutes les heures (vert < 1 h, rouge ≈ 2 h) ; TAF émis toutes les ~6 h
  (« Émis il y a… », vert < 6 h 30, rouge > 12 h). En cas de panne réseau,
  le dernier message reste affiché, en rouge avec son âge — jamais une
  donnée périmée présentée comme courante.
- **Watchdog** : surveillance active des terrains favoris.

### Navigation
- **Planificateur de vol** : recherche de terrain par code OACI (validation
  alphanumérique, ex. CNU8 ou K6RE), waypoints intelligents ou libres,
  alternates, compagnie du trajet, autocomplétion. Le champ « Waypoints »
  affiche les **vrais noms** des repères (VOR, NDB, points de repère VFR).
  Panneau « Alternates » : en navigation, les **8 terrains régulièrement
  espacés le long du trajet** (même sélection que le log de nav) ; en vol
  local, les terrains viables autour du terrain observé. Le terrain
  « Recommandé » est le meilleur score ; un terrain absent des données SIA
  civiles (militaire) est pénalisé et signalé.
- **Aller-retour** : bouton à bascule « A/R » de la barre de route (l'arrivée
  devient une étape posée, affichée entre départ et destination et modifiable
  sur place, pastille « +N » pour les autres arrêts ; retour direct
  au départ ; un second clic rétablit
  l'aller simple, un message confirme chaque bascule) et bouton « + Retour »
  des waypoints (retour par la même route). Chaque étape bascule entre Survol, Posé (arrêt
  complet) et T&G (touch-and-go : atterrissage sans forfait de roulage).
- **Niveau de croisière conseillé** : règle semi-circulaire sur la **route
  magnétique**, appliquée à partir de 3 000 ft au-dessus du sol de la route ;
  altitude QNH sous l'**altitude de transition**, niveau de vol au-dessus
  (5 000 ft, ou les 20 altitudes de transition locales publiées par le SIA,
  `data/transition-altitudes.json`).
- **Vol de nuit** : nuit détectée sur le créneau prévu → alerte et réserve
  de 45 min ; plafond d'au moins 1 500 ft dans tous les espaces.
- **Log de nav PDF multi-pages** : au-delà de 9 tronçons, une page « VFR
  Flight Log (suite) » prolonge le log dans la même trame (lignes vierges +
  checks en bas de page) ; le tableau des calculs remplit la page avant
  d'appeler « Détail des waypoints (suite) ».
- **Carte régionale** (Leaflet) : route, étiquettes de tronçons
  (cap / distance / temps), étiquettes de points de passage supprimables
  d'un clic (« × »), espaces aériens — **base officielle SIA (XML
  AIRAC) en priorité**, complétée par openAIP (ATZ, reste du monde), radar.
  Représentation « **carte OACI** » : bandes intérieures collées aux
  limites des espaces contrôlés, zones **R/P/D** bordées d'une bande
  rayée à 45° avec leur **référence** (« R 278 ») au centre, ou juste à
  côté avec un trait de rappel, sans jamais recouvrir un texte ou un
  symbole ; **activités aériennes** (parachutage, voltige, ballons
  captifs, aéromodélisme, treuillages de planeurs) aux symboles OACI,
  reprises sur la carte de vol PDF ; étiquettes d'aérodromes (code · nom ·
  altitude · fréquence Tour) et **étiquettes SIV** sur les limites des
  secteurs (nom + fréquence + limites verticales, à partir de z9 —
  l'étiquette suit le cadrage et se pose sur la limite visible la plus
  longue). Rangée météo de la barre d'outils : **vent** (ventes en
  altitude), **cartes TEMSI** et **fronts** du dossier SIGWX, SIGMET,
  radar de précipitations.
- **Suivi GPS** (mobile, HTTPS) : position de l'avion sur la carte
  régionale avec cercle de précision et **trace du trajet**, orientation
  « Nord / Route » (la carte tourne pour placer votre cap vers le haut),
  écran maintenu allumé pendant le suivi (Wake Lock). Chaque session est
  enregistrée automatiquement sur l'appareil (position, altitude GPS,
  vitesse, cap — sessions < 5 min ignorées) ; le bouton « Vols » liste les
  vols, rejoue leur trace et les exporte en **GPX / KML**. Tapez l'avion
  pour afficher à la demande vitesse sol, altitude GPS, cap et temps de vol ;
  le chrono de vol démarre au décollage réel (VR de l'avion actif de la
  flotte − 5 kt, sans avion : 50 kt). Actif sur l'adresse HTTPS officielle
  (contexte sécurisé exigé par les navigateurs pour la géolocalisation).
- **Dossier NOTAM officiel (SOFIA-Briefing, SIA)** : dans le panneau
  « NOTAM (SOFIA) » — en navigation, le dossier suit le **plan** (départ,
  FIR, points de passage vérifiés un à un — même sans NOTAM, arrivée) ; en
  vol local, une **zone autour du terrain** observé — **20 NM par défaut,
  réglable de 10 à 40 NM** — avec le dossier de **chaque terrain situé dans
  ce rayon** (l'AD observé en tête, prioritaire, « aucun NOTAM VFR » affiché
  quand un terrain n'en a pas). Période couverte : maintenant à **+ 36 h**.
  NOTAM filtrés
  **VFR**, plafond **FL du plan**, texte **traduit en français**, groupés
  par familles officielles. **Cases par NOTAM et par catégorie** : seuls
  les cochés sont ajoutés en **annexe du log de nav PDF**. Fraîcheur
  garantie par le bouton Actualiser (aucun cache).
- **NOTAM classés par gravité** (`js/notam-hazards.js`) : chaque NOTAM est
  classé **Critique**, **Attention** ou **Info**, d'après son code Q (OACI),
  puis d'après son texte quand le code est générique (terrain ou piste
  fermés, distances déclarées, VFR interdit, zone R/P/D active, tirs…).
  Le classement tient compte du vol : terrains de départ, d'arrivée et de
  dégagement, fenêtre horaire (heure choisie sur le graphique TAF, durée du
  vol + 1 h), horaires D) simples, altitude de croisière, jour ou nuit, et
  piste retenue au vent. Un **bandeau en tête du dossier** liste les points
  critiques et à surveiller ; un clic ouvre le NOTAM. Aucun NOTAM n'est
  masqué : l'analyse aide la lecture, elle ne la remplace pas.
- **Radiophares et points VFR mondiaux** (openAIP, actualisés chaque
  semaine par un cron GitHub) : couches VOR / NDB / points de repère
  VFR activables case par case dans le menu du bouton « Espaces », avec
  allègement selon le zoom — chaque point est utilisable comme waypoint
  du plan de vol.
- **Obstacles** (base officielle **SIA**, export AIXM « Obstacles Model ») :
  ~13 800 obstacles en France et outre-mer — éoliennes, pylônes, mâts,
  châteaux d'eau, cheminées, bâtiments… — avec icône par type, hauteur,
  altitude du sommet et **balisage lumineux** au clic ; visible à partir
  d'un zoom régional, mise à jour à chaque cycle AIRAC (28 j).
- **Profil d'élévation** du trajet (Open-Meteo) en NM par tronçon, avec la
  **marge au-dessus du relief et des obstacles** à deux seuils (rouge sous
  500 ft, hauteur réglementaire, 1 500 ft de nuit ; orange sous 1 000 ft) et
  les **espaces traversés** : détection sur la route densifiée à 0,25 NM
  (petites zones P/R/D comprises), filtre vertical sur le profil prévu
  (montée, palier, descente), CTA de classe A à D listées ; limites tracées
  en traits verticaux (bleu carte) et, sur le PDF, nom du secteur +
  fréquence en vertical entre les limites.
- **Parcs nationaux** : traversée des cœurs des 8 parcs de métropole sous
  1 000 m sol signalée dans le calcul de nav, avec bouton « Monter »
  (contours INPN, `data/parcs-nationaux.json`).
- **Météo de route** sur chaque waypoint, créneaux de vol par étape.
- **Permalien complet** du plan de vol (départ / destination / waypoints),
  partageable par QR code.
- **Sauvegarde / import** du plan de vol : JSON natif, **GPX** et **KML**.
- **Fiche terrain en deux onglets** : « Fréquences » (fréquences
  officielles SIA avec observations — secteurs d'approche, fréquences
  suppléantes — et codes d'horaires H24/HO…) et « Info terrain »
  (altitude, déclinaison, ouverture VFR/IFR, statut, pistes en clair,
  horaires du service et avitaillement en sous-sections repliables).
- **Pastilles de la carte régionale** : clic = METAR + bouton
  « Carte VAC » du terrain ; **clic droit = ajout au plan de vol** comme
  waypoint. Terrains sans station METAR propre (pastille grise) : le clic
  ouvre le METAR de la **station la plus proche** — station et distance en
  tête du popup, code marqué « * » — et tout terrain de la carte peut
  servir de départ, d'arrivée ou d'étape.
- **Carte VAC « Atterrissage à vue »** intégrée : Atlas-VAC officiel du
  SIA (420 terrains de France, AIRAC), visionneuse pdf.js 4 avec zoom et
  pages, **consultable hors ligne** après première ouverture (cache
  IndexedDB).
- **Bouton « Circuit VAC »** sur la carte régionale (prod et test) : pose
  la page « Atterrissage à vue » entière sur la carte à partir du zoom 11,
  avec son fond blanc. Le calage est calculé une fois par cycle AIRAC
  (`scripts/georef-vac.mjs`, lancé en fin de `fetch-vac-atlas.mjs` ou par
  `npm run vac-georef`) et enregistré dans `data/vac-circuits.json`
  (`calage`, avec l'empreinte du PDF) ; l'appli ne le recalcule
  (`js/vac-georef.js`) que si le PDF reçu est plus récent. Le texte des
  cartes est lu sur les glyphes dessinés (code d'origine + table de la
  police), l'extraction de texte de pdf.js déformant ces polices. Méthodes :
  graduations lat/lon du cadre, sinon piste dessinée comparée aux seuils SIA,
  symbole ARP posé sur la piste, ou échelle graphique et symbole ARP. Un calage
  n'est retenu que confirmé par un repère indépendant (symbole ARP, échelle
  graphique, deuxième piste ou point VFR retrouvé à sa position SIA). Les
  terrains que le calcul ne sait pas caler gardent leur ancien calage manuel
  vérifié (`calageSecours`) tant que leur PDF ne change pas. Sans carte
  positionnable, les circuits vectoriels du jeu de données prennent le relais.
- **Sup AIP (SIA)** : suppléments AIP métropole en vigueur ; ceux qui
  concernent le vol passent en tête avec leur distance (zone à moins de
  15 NM de la route, ou de 50 NM du terrain en vol local, ou terrain du vol
  cité). Positions lues dans les coordonnées des PDF officiels.

### Performances & masse
- **Performance décollage** : flotte d'avions personnalisable — la base
  intégrée (Cessna, Piper, Robin, DR400… jusqu'au Dynamic WT9 LSA complet :
  distances, perf croisière et centrage) **pré-remplit toute la fiche** —,
  correction densité-altitude, revêtement de piste (herbe,
  dur sec/humide/contaminé), piste en service pilotée par la rose des vents,
  schéma en coupe (roulement → rotation → franchissement 50 ft) avec marge
  restante ou manque.
- **Recherche par immatriculation** : dans la fiche flotte, l'immatriculation
  tapée donne le type de l'avion (base OpenSky Network, tous pays) et les
  fiches intégrées les plus proches ; une fenêtre « Fiche à compléter »
  rappelle avant toute reprise de remplir la fiche avec le manuel de vol et
  la pesée de l'avion. Données dans `data/immat/`, mises à jour par
  `npm run immat`.
- **Masse & centrage** : centrogramme par avion (enveloppe, postes, carburant),
  points Décollage / Arrivée / ZFW, page dédiée du PDF, pré-remplissage depuis
  le plan de nav en mode navigation. **Saisie plafonnée** au maximum de chaque
  poste, à la capacité du réservoir et à la masse maximale au décollage (MTOW,
  ou haut de l'enveloppe) ; un poste en dépassement passe le verdict hors
  limites.
- **Réservoirs dessinés (WT9 LSA)** : vue de dessus de l'avion tirée du
  manuel, quantité saisie par réservoir (plein, 45 L, vide), jauge « 45+ »,
  voyant RES à 16 L, consigne du réservoir gauche au décollage ; sièges et
  soutes avant/arrière chargés sur le dessin ; bilan total, utilisable,
  requis et écart gauche/droit. Chiffres du POH AS-POH-01-000 rév. 6 (2021).
- **Réservoirs dessinés (DR400-120, DR400-140, DA20-A1, DA20-C1)** : vue de
  dessus redessinée d'après les cotes publiées, réservoir unique avec sa
  capacité, son inutilisable et ses repères de jauge (jauge manuelle du DA20),
  consignes du manuel ; sièges, banquette et bagages chargés sur le dessin.
  DA20-C1 aligné sur l'AFM rév. 28 (800 kg, enveloppe, extension de soute) ;
  limite commune de 20 kg pour bagages et extension de soute contrôlée par le
  verdict. Sièges avant du DR400-140 sans maximum (77 kg était une masse de
  référence), sièges arrière 154 kg ; banquette du DR400-120 à 135 kg.
- **Mise à jour de la flotte** : quand la fiche d'un avion évolue dans la
  base, le centrage propose de mettre la flotte à jour (écarts listés) ; masse
  à vide, immatriculation et réglages personnels conservés.
- **GO / NO-GO** : vent de travers calculé sur la **rafale** et comparé à la
  limite de l'avion actif ; plafond non mesuré (`BKN///`, `OVC///`) traité
  comme inconnu.
- **Log de nav PDF** (3–4 pages) : waypoints, alternates, météo, terrain,
  performances et centrage — généré dans le navigateur, sans serveur.
  Alternates : **8 terrains régulièrement espacés le long du trajet**
  (± 25 NM de la route, le plus proche dans chaque secteur, avec ou sans
  station météo propre — « * » = METAR de la station la plus proche).

### Général
- **PWA installable** sur l'adresse HTTPS de Free :
  <https://papabear56.pages-perso.free.fr/> (service worker actif,
  installation mobile / bureau, **toutes les fonctions précachées** pour le
  hors ligne (`npm run precache`), **suivi GPS** —
  géolocalisation exigée par les navigateurs en contexte sécurisé).
  C'est la seule adresse publiée : l'ancienne forme `http://…free.fr`
  (HTTP seul, même espace Free) renvoie vers elle (`js/vers-https.js`).
  Un visiteur qui a déjà des données sur l'ancienne adresse (autre origine,
  autre stockage) n'est pas redirigé d'office : un bandeau l'invite à
  exporter sa flotte avant de passer à l'adresse sécurisée.
- Le miroir GitHub Pages (metar-taf-pwa) a été retiré le 09/09/2026 —
  l'adresse HTTPS officielle est celle de Free ci-dessus.
- **Interface française / anglaise**, thème sombre / clair.
- **Notice utilisateur bilingue** (FR/EN) : icônes et contrôles reproduits
  à l'identique de l'application (Lucide, pastilles, segments), contenu
  100 % utilisateur — le journal des versions et les procédures de
  maintenance vivent dans ce README (mis à jour automatiquement à chaque
  publication).
- **Mention de paternité SIA** conforme à la licence de réutilisation,
  en pied de page de l'application (date du cycle AIRAC en vigueur,
  calculée automatiquement).

## Sources de données

| Source | Usage |
|---|---|
| [aviationweather.gov](https://aviationweather.gov/) | METAR, TAF, SIGMET, infos stations |
| [SIA](https://www.sia.aviation-civile.gouv.fr/) (eAIP + XML AIRAC) | Fréquences officielles des terrains, espaces aériens France, radiophares, obstacles — cycle AIRAC 28 j (paternité mentionnée dans l'application) |
| [SOFIA-Briefing](https://sofia-briefing.aviation-civile.gouv.fr/) (SIA) | Dossiers NOTAM officiels (plan de vol et zone de vol local, 20 NM par défaut, réglable de 10 à 40 NM), via le relais |
| [Open-Meteo](https://open-meteo.com/) | Prévisions, élévation, vents en altitude |
| [openAIP](https://www.openaip.net/) | Terrains, espaces aériens mondiaux, radiophares et points VFR |
| [LibreWXR](https://librewxr.net/) (EUMETNET OPERA, CC-BY 4.0) | Radar de précipitations |
| [RainViewer](https://rainviewer.com/) | Radar de précipitations, en secours de LibreWXR |
| [OpenSky Network](https://opensky-network.org/) | Base des aéronefs : type d'un avion d'après son immatriculation (fiche flotte) — usage non commercial |
| Relais CORS (Cloudflare Worker, dossier `worker/`) | Proxy met en cache les requêtes météo |

## Développement

Prérequis : **Node.js 24** (version de la CI ; tests `node --test`).

```bash
npm install     # devDependencies (basic-ftp pour le déploiement, esbuild pour la minification)
npm test        # suite complète (≈ 1 045 tests × 2 fuseaux, Europe/Paris puis UTC :
                # cœur, plan de vol, perfs, centrage, étiquettes, AIRAC, relais…)
npm run serve   # serveur local de recette (127.0.0.1:8690, ou $PORT)
```

- `index.html` — application (vanilla JS, modules ES, aucun framework).
- `js/` — modules applicatifs (`engine`, `flight-planner`, `route-weather`,
  `takeoff-ui`, `wb-core`, `navlog-pdf`, `gps` + `gps-vols`, `data-age`,
  `map-registry`, `notam`…), volontairement découplés
  et testables sous Node.
- `test/` — tests unitaires + **pages d'aperçu** autonomes (QA visuelle des
  schémas, génération d'aperçus PDF) — non exécutées par `npm test`.
- `vendor/` — dépendances bundlées (Leaflet + leaflet-rotate, jsPDF, pdf.js,
  Lucide, geomag) pour un fonctionnement 100 % hors ligne.
- `worker/` — code du relais CORS (Cloudflare Worker, proxy météo avec cache
  + route `POST /notam` vers SOFIA-Briefing ; déployé automatiquement à
  chaque push par le workflow `deploy-ftp.yml` — job `deploy-worker`, cf.
  § Déploiement ; en direct : `cd worker && npx wrangler deploy`).
  `scripts/dev-notam-relay.mjs` = même route en local pour le développement
  (sans Worker). `apps-script/` conserve l'ancien relais Google Apps Script
  pour l'historique uniquement : son déploiement est **archivé depuis le
  25/10/2026** et ne doit pas être redéployé en l'état (audit S2).

## Déploiement

À chaque push sur `Version-2.0`, **GitHub Actions** déploie automatiquement par
FTP sur Free.fr, bump les versions PWA et committe le marqueur `[deploy]`
(workflow `.github/workflows/deploy-ftp.yml`, secrets `FTP_SERVER`,
`FTP_USER`, `FTP_PASSWORD`). Le **worker Cloudflare « meteo-relais » suit le
même push** (job `deploy-worker`, après les tests bloquants — jamais déployé
sur rouge). Pour l'activer, **une seule fois** :

1. Dashboards Cloudflare → My Profile → **API Tokens** → Create Token →
   modèle **« Edit Cloudflare Workers »** (compte : le vôtre) → Create →
   copier le token affiché ;
2. GitHub → dépôt → Settings → Secrets and variables → **Actions** → New
   repository secret : nom **`CLOUDFLARE_API_TOKEN`**, valeur = le token.

Tant que ce secret est absent, le job affiche un avertissement (aucun échec)
et le worker se déploie manuellement : `cd worker && npx wrangler deploy`.
Les cellules openAIP
(`data/airspaces/cells/`, environ 4 100 fichiers) sont **exclues de cet upload** (débit Free.fr
insuffisant) : elles partent par **`npm run cells`** — upload incrémental
qui ne pousse que le delta (identifiants dans `deploy.config.json`,
gitignoré, ou `FTP_HOST`/`FTP_USER`/`FTP_PASSWORD` ; `--dry-run` pour simuler,
`--mirror` pour purger les orphelins). Le crawl hebdomadaire de la CI envoie
lui-même les cellules qu'il produit.

**Quota Free : 30 000 fichiers.** Les cellules sans espace aérien (océans,
déserts, environ 22 600) n'ont plus de fichier : elles sont listées dans
`data/airspaces/cells-vides.json` (17 Ko, `js/cellules-vides.js`), que l'appli
consulte avant toute cellule. Le crawl tient cet index à jour, et
`npm run cells` l'envoie puis efface sur Free les fichiers des cellules vides.

**FTP chiffré (TLS) par défaut** pour tous les envois (prod, `/test/`,
cellules, purge) : Free accepte TLS 1.3 sur `ftpperso.free.fr`. Repli en
clair possible, uniquement s'il le faut : `"secure": false` dans
`deploy.config.json`, ou `FTP_SECURE=0` en variable d'environnement (CI).

**Trois numéros de version coexistent**, chacun avec son rôle :
`package.json` (version produit, ex. 3.1.0), `?v=` des assets dans
`index.html` (cache-busting, bumpé à chaque déploiement, affiché au footer)
et `CACHE` de `sw.js` (`mt-shell-vN`, bumpé en même temps que `?v=`). Le
déploiement envoie toujours `index.html` puis `sw.js` en dernier.

En local, la routine complète tient en une commande :

```bash
npm run pub -- "message du commit"   # commit + push + attente du déploiement
```

### Canal de test (`/test/`) — validation avant diffusion

Chaque évolution est d'abord publiée sur le **canal test**, à côté de la
production, pour approbation du pilote — la racine ne bouge ensuite que par
`npm run pub` (feu vert) :

```bash
npm run deploy:test                  # publie l'ÉTAT LOCAL de travail sur /test/
npm run deploy:test -- --dry-run     # montre le delta sans rien envoyer
npm run deploy:test -- --mirror      # supprime aussi les fichiers distants disparus
```

- **URL** : <https://papabear56.pages-perso.free.fr/test/> — version
  affichée `vtest.<horodatage>` au footer, manifeste suffixé « — TEST »
  (icône distincte si installée).
- Publie le **working dir, modifications non commitées incluses** (c'est tout
  son but) ; identifiants de `deploy.config.json`, comme `npm run cells`.
- `data/airspaces/cells/` (257 Mo) et `data/vac-sia/` (123 Mo) ne sont **pas**
  dupliqués : lus depuis la racine via `js/data-base.js` (`bigDataUrl`).
- **Garde-fou données** : le script refuse de partir si un `data/*.json` a
  un cycle AIRAC plus ancien que la prod (`origin/Version-2.0`, mise à jour
  chaque jour par le robot) — sinon le canal test afficherait « CYCLE
  PÉRIMÉ ». Fusionnez d'abord la prod (`git merge origin/Version-2.0`) ;
  `--donnees-anciennes` pour passer outre.
- **Stockage séparé** (`js/canal-test.js`) : sous `/test/`, les clés
  localStorage et les bases IndexedDB sont préfixées `test:`. Un essai ne
  touche jamais la flotte, les réglages ni les vols de la prod ; au premier
  lancement, les réglages de la prod sont recopiés une fois sur le canal test.
- `js/config.local.js` n'est jamais uploadé : le canal test utilise le relais
  Cloudflare public de `config.js`, comme un vrai utilisateur.
- La production ne peut pas être touchée par ce script (dossier `test/` seul,
  jamais la racine) ; et `deploy-ftp.mjs` (prod) ne publie de toute façon que
  l'état **commité** du dépôt — le working dir ne peut pas y fuir par accident.


### Surveillance automatique

- **Health-check toutes les 6 h** (`health-check.yml`) : site HTTPS en ligne
  + relais météo vivant **et** utile (un vrai METAR traverse le Worker de
  bout en bout) ; échec → notification GitHub. Lançable à la main :
  `node scripts/health-check.mjs`.

### Données aéronautiques — mises à jour automatiques

- **Cron quotidien** (`update-airac-eaip.yml`) : fréquences officielles SIA
  (eAIP, à chaque nouvel AIRAC) et Sup AIP série A, avec contrôle de
  fraîcheur ; la géographie de chaque nouvelle Sup est lue dans son PDF
  (`pdftotext`, paquet `poppler-utils` installé par le workflow) ; gardes AIRAC `airac-sia-xml` et `airac-obstacles` exécutés
  APRÈS la mise à jour ; déploiement enchaîné.
- **Cron hebdomadaire** (`update-radio-points.yml`, lundi 05:30 UTC) : crawl incrémental des
  espaces aériens openAIP (cellule 1°, budget 4 h, cellules envoyées par FTP),
  radiophares + points VFR, mêmes gardes AIRAC.
- **Obstacles SIA** : extraits de l'export AIXM « Obstacles Model »
  téléchargé manuellement à chaque cycle AIRAC → `node scripts/fetch-obstacles.mjs`.
  Un **garde-fou** (job `airac-obstacles`) fait échouer le workflow hebdomadaire
  — notification GitHub — tant que la base est en retard sur le cycle en
  vigueur.
- **Base SIA (XML bd SIA)** — terrains (identité, horaires ATS,
  avitaillement, téléphone), pistes, espaces France, fréquences
  services/A-A : export `XML_SIA_<date>.xml` téléchargé à chaque cycle →
  `node scripts/fetch-sia-airac.mjs --xml="…"`.
- **Cartes VAC « Atterrissage à vue »** : extraites de l'**Atlas-VAC** du
  ZIP « eAIP complet » du portail SIA (≈1 Go) → `node
  scripts/fetch-vac-atlas.mjs` (420 terrains vers `data/vac-sia/`, + la carte SIV).
- **Garde-fou AIRAC global** (`airac-sia-xml` + `airac-obstacles`) :
  échec/notification dès qu'une base (terrains, pistes, espaces,
  fréquences, obstacles, cartes VAC) est en retard sur le cycle vigueur.


## Journal des versions
<!-- Journal régénéré automatiquement par scripts/update-docs.mjs à chaque `npm run pub`. -->
<!-- debut journal -->
- **2026-12-12** — Carte : altitudes des itinéraires VFR en police réduite quand elles dépassent la longueur du tronçon ; noms des points de report décalés…
- **2026-12-12** — Carte régionale : légende des traits d'itinéraires VFR (obligatoire avec ou sans contact radio, recommandé, spécialisé, sens unique) et des…
- **2026-12-12** — Notices : symboles de la carte OACI 2026 (terrains, espaces, RMZ et TMZ, RTBA, radiophares, obstacles et feux au sol), itinéraires VFR avec…
- **2026-12-12** — Carte : icônes redessinées dans l'esprit de la carte OACI — terrains aux taquets et barres arrondis, ancre, H et P au trait ; VOR, DME et…
- **2026-12-12** — Carte : parcs nationaux et réserves naturelles dans leur propre case « Parcs et réserves » du menu Espaces, comme le parachutage et la…
- **2026-12-12** — Carte : 77 réserves naturelles du SIA dessinées par leur contour officiel (INPN) au lieu d'un point, contour pointé rouge à l'écran et dans…
- **2026-12-12** — Carte : altitudes publiées des itinéraires VFR écrites le long des tronçons concernés (« 1000 ft MIN / 1500 ft MAX »), et à côté du point…
- **2026-12-12** — Carte : RMZ et TMZ étiquetées avec leur nom et leurs limites (« RMZ MEAUX », 1500 souligné = de la surface à 1500 ft), à l'écran et dans le…
- **2026-12-12** — Carte : obstacles, feux au sol et espace couvert repris de la légende SCAN OACI 2026 — obstacles de 300 ft sol et plus seulement, symbole…
- **2026-12-12** — Carte : zones, limites et survol repris de la légende SCAN OACI 2026 — zones P quadrillées, petites zones P, R, D signalées par une croix…
- **2026-12-12** — Carte : symboles et espaces repris de la légende SCAN OACI 2026 — terrains (piste en dur mixte et militaire, privé, désaffecté, hélistation…
- **2026-12-11** — AIRAC: fréquences eAIP + sup AIP (2026-12-11)
- **2026-12-11** — Carte : cheminements VAC tracés selon la légende GEN 2.3 (trait plein obligatoire avec radio, tirets obligatoire sans radio, pointillés…
- **2026-12-11** — Carte : statut des points de report lu sur la VAC même quand le calage décale un peu le triangle ; Bordeaux N, NA, S et SA en obligatoire,…
- **2026-12-11** — Profil d'élévation : relief lu directement dans les tuiles d'altitude, sans relecture par canvas, que Safari et les navigateurs…
<!-- fin journal -->
<!-- docs:lastSha=ee3d50b81fe4cc22ced1e06a824bb012084e28d1 -->



## Crédits & licences

- [Leaflet](https://leafletjs.com/) (BSD-2) — cartographie, avec le plugin
  [leaflet-rotate](https://github.com/Raruto/leaflet-rotate) (MIT) pour
  l'orientation « Route haut » du suivi GPS.
- [jsPDF](https://github.com/parallax/jsPDF) (MIT) — log de nav PDF.
- [Mozilla pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0) — aperçus PDF.
- [Lucide](https://lucide.dev/) (Apache-2.0) — icônes (dont l'avion du schéma
  de décollage, tracé `plane-takeoff`).
- Données aéronautiques : aviationweather.gov (NOAA), **SIA / DGAC**
  (eAIP France, export XML AIRAC, Atlas-VAC — fréquences, terrains,
  espaces, obstacles, cartes VAC), openAIP et contributeurs.
- **Licence de réutilisation SIA** : les données réutilisées le sont sous
  la licence gratuite du Service de l'Information Aéronautique — la mention
  de paternité complète (source, URL, date de mise à jour = cycle en
  vigueur) est affichée dans le pied de page de l'application.

## ⚠️ Avertissement

Cet outil est une **aide au briefing** : il agrège et met en forme des
informations publiques. Il ne remplace ni les sources officielles (SIA,
NOTAM, aviationweather.gov), ni le jugement du pilote, ni les performances
du manuel de vol de l'aéronef. **Responsabilité du commandant de bord.**
