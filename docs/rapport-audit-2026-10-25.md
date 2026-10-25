# Rapport d'audit — Prévol, 4ᵉ passage (delta + général) — 25/10/2026

## Contexte
Demande : analyser le dossier et rendre un audit complet. Audit en lecture seule, HEAD `aef13d85`
(branche `claude/audit-complet-dossier-df822a`). C'est un audit en delta : 222 commits depuis le dernier
audit formel (`docs/rapport-audit-2026-10-01.md`, HEAD `9c0562d6`), en plus d'une revue générale
(sécurité, infra, code, données, tests, hygiène).
**Tests : `npm test` donne 915/915 au vert** (79 fichiers, exécutés en heure locale puis en UTC, 121 s).

Bilan : **0 critique (C1, d'abord classé critique, est déclassé : dépôt privé, clé révoquée) · 10 majeurs (code de vol) · 9 majeurs (sécu/infra) · environ 30 mineurs**.
Les constats C1, A1, B1, B3, B6 et S1 ont été vérifiés directement dans le code. Les autres viennent des
trois volets d'analyse, avec leurs preuves (fichier:ligne).

---

## P0 — à traiter tout de suite / avant le 29/10

| # | Constat | Preuve |
|---|---|---|
| ~~C1~~ | **Traité par le pilote**, déclassé en mineur : la clé openAIP présente dans l'historique (commit `62113e29`) est révoquée. Le dépôt `2RIMa-PapaBear/Version-GLM-5.2` est **privé** (vérifié via l'API GitHub le 25/10), contrairement à l'hypothèse « public » de l'analyse initiale : seules les personnes ayant accès au dépôt pouvaient la voir. L'URL de l'Apps Script reste dans l'historique (voir S2). Purger l'historique est facultatif. | commit `62113e29` |
| **A1** | **Bascule AIRAC du 29/10 : les déploiements automatiques seront bloqués.** Un test compare le vrai `obstacles.json` (10-01) au vrai `freq-sia.json`, que le job quotidien passera en 10-29. Le test sera rouge, et `deploy-ftp.yml` bloque sur test rouge : SUP et fréquences seront commités mais jamais publiés. | `test/check-obstacles-airac.test.mjs:43-50`, `deploy-ftp.yml:84` |
| **A2** | Rien n'est préparé pour le cycle 10-29 : toutes les bases SIA sont en 10-01, et seuls les XML/zip 10-01 sont sur disque. Il faudra télécharger à la main XML_SIA, AIXM OM et eAIP/VAC. | `data/*.json` (`airac`) |
| **S1** | **Empoisonnement du cache du worker.** Le paramètre `ttl` est choisi par l'appelant (jusqu'à 86 400 s), alors que la clé de cache est l'URL cible seule. N'importe qui peut donc figer un METAR/TAF pendant 24 h pour tous les utilisateurs du même datacenter Cloudflare. | `worker/index.js:511-514` |
| **S2** | Le relais Apps Script est un proxy ouvert : la regex d'hôte se contourne avec `https://aviationweather.gov:@evil/`, le http est accepté et le `ttl` est libre. | `apps-script/relais-aviationweather.gs:9-18` |

## P1 — calculs de vol (risque opérationnel)

| # | Constat | Preuve |
|---|---|---|
| **B1** | **Profil de vol en multi-tronçons : pentes à la mauvaise échelle.** `upNm/nm` est une fraction du tronçon, mais elle est appliquée à `f0..f1`, qui est une fraction de la route. Avec 4 tronçons, les pentes sont 4× trop longues, le palier est écrasé et les étiquettes d'altitude disparaissent (écran et PDF). Le test fige ce bug dans ses valeurs attendues. | `js/route-elevation.js:208-216`, `test/leg-altitudes.test.mjs:114-122` |
| **B2** | Distances du profil d'élévation calculées en ligne droite départ→arrivée, pas sur la route. Une route en boucle affiche 0 NM. | `elevation-chart.js:48`, `flight-planner-ui.js:512` |
| **B3** | **Log de nav PDF : la même altitude sur toutes les lignes** (`plan.cruiseAltFt`), alors que le calcul utilise les altitudes par tronçon. Il faut utiliser `lg.cruiseAltFt`. | `flight-planner-ui.js:351,378` |
| **B4** | Marge de franchissement du relief : un tronçon sans données renvoie `null`/« ok ». Ensuite `x < null` fait comme `x < 0`, donc la pire marge des tronçons suivants est masquée. | `route-elevation.js:137-153`, `flight-planner.js:558` |
| **B5** | Un échec du chargement SIGMET ressemble à « aucun SIGMET » (`catch {}` puis `[]`, mis en cache, sans nouvel essai). Le GO/NO-GO n'y voit aucun danger. De plus, les SIGMET sans coordonnées passent tous le filtre de proximité. | `sigmet.js:44,49,58,83`, `go-nogo.js:190,286` |
| **B6** | Perfs de décollage dans le PDF : un METAR sans QNH donne `qnh = ''`, qui passe `!= null`. L'altitude-pression sort alors à environ 27 000 ft et le verdict est absurde. | `flight-planner-ui.js:340,445`, `density-altitude.js:20-28` |
| **B7** | Course METAR/TAF : une réponse lente peut écraser une requête plus récente sur un autre terrain (aucun jeton de requête). | `app.js:276-511` |
| B8 | TAF à cheval sur deux mois : durée fausse (mois pris en heure locale). | `engine.js:147-149`, `core.js:523` |
| B9 | AZBA/NOTAM : jour et jour de semaine comparés en heure locale au lieu d'UTC (faux autour de minuit). | `azba.js:67-69` |
| B10 | Survol du profil : marge affichée verte à partir de 0 ft (au lieu de 1000/1500 ft) et calculée sur le palier. | `elevation-chart.js:291` |

## P2 — sécurité / infra

- **S3** `/notam` (SOFIA) et `/temsi`, `/fronts`, `/sigmet` (compte AEROWEB personnel) : aucune limite de débit ni de taille, `legs` non borné. Risque de blocage du compte, et donc de NOTAM indisponibles pour tous. (`worker/index.js:563-655`)
- **S4** Chaîne CI : `npm install` sans lockfile, `npx wrangler` sans version fixée, actions référencées par tag. Tout cela tourne avec `FTP_PASSWORD` et `CLOUDFLARE_API_TOKEN`.
- **S5** FTP en clair (`secure:false`) depuis les runners GitHub ; contrôle de la prod en `http://`.
- **S6** `serve-local.mjs` écoute sur toutes les interfaces et sert `deploy.config.json`, `config.local.js` et `.git/` au réseau local.
- **S7** `/test/` partage l'origine de la prod : même localStorage et IndexedDB, et chaque service worker supprime le cache de l'autre, ce qui casse le hors-ligne de la prod.
- **S8** Déploiement non atomique : `index.html` peut partir avant `js/`, et le SW met alors en cache l'ancien `app.js` sous la nouvelle clé `?v=`.
- **S9** pdf.js 3.11.174 est vulnérable (CVE-2024-4367), sans `isEvalSupported:false`. Le risque est atténué par la CSP et la source SIA. jsPDF 2.5.1 : CVE de déni de service (impact faible).
- Mineurs :
  - injection HTML par un nom d'avion importé (`go-nogo.js:372`) et par les libellés TEMSI/fronts dans des attributs ;
  - entrée `workflow_dispatch` injectée dans le shell (`deploy-ftp.yml:61`) ;
  - `contents: write` accordé globalement ;
  - `git checkout --ours` + `add -A` dans les bots ;
  - le worker renvoie ses messages d'erreur internes ;
  - précache SW incomplet masqué (`catch(()=>{})`) et seulement environ 10 modules sur 83 précachés : le hors-ligne n'est que partiel ;
  - CSP qui autorise tout cdnjs, plus `corsproxy.io` et `script.google.com` hérités ;
  - `confidentialite.html` ne correspond pas à la réalité : goQR n'est plus utilisé, Nominatim n'est pas cité, et les journaux de requêtes du worker (observability) sont activés.

## P3 — données, tests, dépôt

- **D1** Le crawl hebdomadaire des espaces mondiaux écrit dans `data/airspaces/cells/` (gitignoré). Seul `.crawl.json` est commité : 4 h de CI par semaine sans aucun effet en prod. (`update-radio-points.yml`, `fetch-airspaces.mjs`)
- **D2** Tests qui dépendent du réseau ou de l'horloge : `wind-layer` (Open-Meteo en vrai), `temsi:60`, `pressure-trend:11`, et le test d'A1.
- **D3** 26 modules sans test, dont des modules de sécurité : `magvar.js`, `zone-crosses.js`, `runway-surface.js`, `atc-info.js`.
- **D4** Historique git de 167 Mio (VAC 109 Mo, anciennes cellules 46 Mo). La note filter-repo de `.gitignore` est obsolète (la ref a937cce3 n'existe plus), et environ 120 Mo de VAC s'ajoutent à chaque cycle. Fichiers lourds : `docs/sera_complet…pdf` (5,5 Mo), les vidéos mp4, les captures.
- **D5** Fichiers de debug suivis dans git : `scripts/diag-sofia-*.mjs`, `test/_apercu-*`, `test/_pdf2png*`, `test/*-preview.html`, `.zcodeignore`.
- **D6** Documentation périmée :
  - README : 822 tests (en réalité 915), Node ≥ 18 (le CI tourne en 24), workflow quotidien non mentionné, 421 VAC (420), changelog arrêté au 17/10 ;
  - `plan-p3-p4.md` encore aux statuts du 27/09 (environ 5 points vraiment ouverts : W11, N12, A15-v5…) ;
  - roadmap : seul B6 « Mode en vol à tuiles » reste à faire.
- **D7** Versions incohérentes : package 3.1.0 / `?v=1.540` / `mt-shell-v522`.
- **D8** Le commit `ae4266af` a supprimé tous les commentaires du code (environ 16 600 lignes), y compris la justification des règles de sécurité (réserves, altitude vraie…).

## Code : maintenabilité
- 28 529 lignes de JS dans 83 fichiers ; 19 fonctions de plus de 150 lignes. Pire cas : `vac-circuits.js:99`, une seule closure de 1359 lignes avec un outil de calibration embarqué en prod.
- 111 `catch {}` vides. Ceux qui touchent la sécurité : `sigmet.js:18,44`, `flight-planner-ui.js:343`, `flight-planner.js:61,198`.
- Logique dupliquée entre l'écran et le PDF (bornes des waypoints, `legProfile` construit 2 fois, 2 haversines arrondies différemment). C'est la cause de B1/B2 et des écarts de bornes.
- Fuites : écouteur `zoomend` dans `vac-circuits.js:1421`, connexions IndexedDB jamais fermées, blob PDF jamais révoqué, `MutationObserver` subtree dans `panel-order.js`.
- Globals `window.__*` ; nombres magiques (`gs ?? 100`, `nm ?? 1`).

## Suivi de l'audit du 01/10
- M1 (SUP figée) : **corrigé**. La garde `isMain` est réparée, données au 24/10, contrôle de fraîcheur ajouté. Ce contrôle manque toutefois dans `update-radio-points.yml:61`.
- m2, m3, m5, o2, o5, o6 (WMM2025) : corrigés.
- m4 : corrigé dans le workflow quotidien seulement.
- o4 : partiel.

## Points solides
- Mathématiques de navigation re-vérifiées au 01/10 et toujours testées.
- Échappement HTML centralisé, avec un test d'import.
- CSP sans `unsafe-inline` pour les scripts.
- Le SW ne met jamais en cache les données météo.
- Aucun traceur.
- Liste d'hôtes du worker correcte (`new URL`).
- Pipeline AIRAC/SUP supervisé.

---

## Suite proposée (après validation)
1. Enregistrer ce rapport dans `docs/rapport-audit-2026-10-25.md`, comme les audits précédents.
2. **Lot P0** :
   - moi : plafonner le TTL du worker par type de produit (S1) ;
   - moi : rendre le test d'A1 indépendant des données livrées, ou le transformer en simple alerte ;
   - toi : décider du sort de l'Apps Script (S2).
3. **Lot P1** : corriger B1 (et son test), B3, B6, B4, B5, puis B2 et B7, chacun avec un test dédié, en réutilisant `flightProfilePoints`, `parseMetarQnhOat` (`core.js:437`) et `greatCircleDistanceNm`.
4. Lots P2/P3 ensuite, au choix.

**Vérification** : `npm test` (2 fuseaux) après chaque lot ; QA visuelle du profil multi-tronçons à l'écran et dans le PDF ; `deploy:test` pour valider sur `/test/`.

---

## Statut des correctifs (25/10)

| # | Statut | Commit |
|---|---|---|
| C1 | Clé révoquée par le pilote ; dépôt privé → déclassé en mineur | — |
| S1 | Corrigé : TTL plafonné côté serveur (300 s météo / 3600 s stationinfo). **Redéploiement du worker requis.** | `2ceabf07` |
| A1 | Corrigé : test découplé de `freq-sia.json` | `2ceabf07` |
| B1 | Corrigé : pentes rapportées à la route, test corrigé + cas 4 tronçons | `2ceabf07` |
| B3 | Corrigé : altitude par tronçon dans le log PDF | `2ceabf07` |
| B6 | Corrigé : QNH absent → `null`, `densityAltitude` refuse `''` | `2ceabf07` |
| B4 | Corrigé : bornes inversées remises en ordre, tronçon sans échantillon → point le plus proche, agrégation tolérante au `null` | ce lot |
| B5 | Corrigé : échec → `null` → CAUTION « SIGMET indisponibles » dans le GO/NO-GO, nouvel essai possible ; plus de passe-droit pour les SIGMET sans coordonnées | ce lot |
| B2 | Corrigé : `profileLengthKm` (longueur le long du profil) à l'écran et dans le PDF | ce lot |
| B7 | Corrigé : jeton de requête dans `telechargerMessage` (la dernière demande gagne) ; distance des stations corrigée en cos(lat). Pas de test unitaire (DOM). | ce lot |
| S3 | Corrigé : `/notam` valide et borne ses paramètres (route ≤ 25, legs ≤ 24, nombres bornés, zone et date au format strict, corps ≤ 16 Ko) ; limitation 10 requêtes/min/IP via le binding Rate Limiting `LIMITEUR_NOTAM` (wrangler.jsonc) ; délai max 60 s côté client | lot P2 |
| S4 | Corrigé : actions épinglées par SHA (commentaire de version pour Dependabot), `basic-ftp@6.2.3`, `esbuild@0.28.2`, `wrangler@4.152.0` | lot P2 |
| S5 | Corrigé et validé : TLS explicite par défaut dans deploy-ftp, deploy-test, upload-cells, purge-test (`scripts/ftp-config.mjs`, repli `"secure": false` / `FTP_SECURE=0`) ; Free vérifié en TLS 1.3, certificat valide, négociation basic-ftp OK. Canal de données confirmé par le pilote le 25/10 (`npm run deploy:test:dry` en TLS : listing distant OK) ; contrôle post-déploiement passé en https | lot S5 |
| S6 | Corrigé : serve-local écoute 127.0.0.1, refuse fichiers cachés, `.git`, `deploy.*.json`, `node_modules` ; respecte `PORT` (`config.local.js` reste servi : l'app le charge, et il est publié en prod) | lot P2 |
| S7 | Partiel : chaque SW ne purge plus que SA famille de shells (prod `mt-shell-vN`, test `mt-shell-vtest-*`) — le hors-ligne prod ne casse plus après une visite /test/. localStorage/IndexedDB restent partagés (même origine : un sous-domaine dédié serait nécessaire) | lot P2 |
| S8 | Corrigé : `index.html` puis `sw.js` envoyés EN DERNIER (prod et test) ; le canal test exclut les fichiers ignorés par git | lot P2 |
| S9 | Atténué : `isEvalSupported:false` sur tous les `getDocument` (+ test) ; montée de version pdf.js 4.x restant à planifier | lot P2 |
| Mineurs P2 | Corrigés : échappement des raisons GO/NO-GO, libellés TEMSI/fronts, tooltip METAR corridor ; `workflow_dispatch` passé par env + validé ; `contents: write` limité au job deploy ; `needs: update` sur les gardes AIRAC hebdo ; relais : plus de message amont renvoyé, redirections limitées aux hôtes autorisés ; CSP `script-src` réduite au seul fichier SunCalc, `script.google.com` retiré ; precache SW fichier par fichier ; confidentialité/mentions légales alignées (goQR retiré, Nominatim, journaux Cloudflare) | lot P2 |
| B8 | Corrigé : `inferUtcMonthOfDay` rattache le jour d'un METAR/TAF au mois UTC le plus proche (31/10 lu le 1er novembre, changement d'année) ; durée TAF calculée sur le mois UTC de début (TAF 3118/0124 lu le 01/11 : 30 h, et non 6 h) | lot B8-B10 |
| B9 | Corrigé : AZBA/NOTAM — jour du mois, jour de semaine et heure comparés en UTC (item D), affichage en heure locale ; jours sans horaire → H24 | lot B8-B10 |
| B10 | Corrigé : marge au survol calculée sur la ligne de profil DESSINÉE (montée/descente incluses) et colorée selon la marge réglementaire du plan (1000 ft jour / 1500 ft nuit) : rouge < 0, orange < marge, vert au-delà | lot B8-B10 |
| D1 | Corrigé : le crawl hebdo envoie par FTP les cellules qu'il produit (upload-cells.mjs) AVANT de committer `.crawl.json` | lot P3 |
| D2 | Corrigé : `wind-layer` ne touche plus le réseau (Open-Meteo simulé + cas de panne), `temsi` borné par mesures avant/après ; plus aucun test sauté | lot P3 |
| D3 | Corrigé : tests `magvar` (conversions vrai/magnétique, cache, TTL) et `runway-surface` ; `zone-crosses` était déjà couvert (`airspaces-p-crosses.test.mjs`) | lot P3 |
| D4 | Partiel : note filter-repo de `.gitignore` corrigée ; purge de l'historique (~46 Mo de cellules, ~109 Mo de VAC) laissée au propriétaire (réécriture + push forcé) | lot P3 |
| D5 | Clos par décision du pilote (25/10) : fichiers de debug/aperçu suivis (`scripts/diag-sofia-*.mjs`, `test/_*`, `test/*-preview.html`, `.zcodeignore`) conservés tels quels ; `qa/`, `test/tmp-*.mjs`, `.claude/worktrees/` ajoutés au `.gitignore` | — |
| D6 | Corrigé : README (Node 24, ≈ 940 tests, workflow quotidien, 420 VAC, cellules en CI, serve), plan P3/P4 et roadmap datés au 25/10 ; le journal des versions se régénère au prochain `npm run pub` | lot P3 |
| D7 | Documenté : rôle des trois numéros de version dans le README | lot P3 |
| S2 | Clos : déploiement Apps Script archivé par le pilote le 25/10 (URL `/exec` vérifiée en HTTP 404) ; script conservé comme archive, avec un avertissement en tête | — |
| A2 | Ouvert | — |
