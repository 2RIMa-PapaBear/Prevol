# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Prévol : PWA de briefing VFR (météo METAR/TAF, plan de vol, log de nav PDF, performances, centrage, suivi GPS). Vanilla JS en modules ES, sans framework ni étape de build : `index.html` charge `js/app.js`, les autres modules sont importés à la demande. Code, commentaires, commits et interface sont en français (interface bilingue FR/EN).

## Commandes

- Node.js 24 (version de la CI).
- `npm test` lance chaque fichier de la suite dans les deux fuseaux, `TZ=Europe/Paris` et `UTC`, en parallèle (`scripts/run-tests.mjs`). Les deux doivent passer. La suite complète dure une dizaine de secondes ; seuls les échecs sont détaillés (`npm test -- --detail` pour tout voir).
- Pour quelques fichiers dans les deux fuseaux : `npm test -- engine-wind notam` (filtre sur le nom). Pour un seul fichier, un seul fuseau : `node --test test/engine-wind.test.mjs`, avec `TZ=UTC` pour l'autre fuseau.
- **Garde-fou de durée.** Un fichier de test qui dépasse 20 s fait échouer `npm test`, même si ses tests passent. Un test n'attend jamais pour de vrai : les attentes du code testé (relances, espacement des requêtes) s'écoulent en temps virtuel avec `accelererHorloge()` de `test/aide-horloge.mjs`. Une minuterie posée au chargement d'un module ne doit pas retenir le processus Node (`?.unref?.()`).
- **Un nouveau fichier de test n'est exécuté que s'il est ajouté à la liste du script `test-files` de `package.json`.** `npm test` lit cette liste, il ne parcourt pas `test/`.
- Les fichiers `test/_*.mjs`, `test/check-*.mjs` et `test/*.html` sont des pages d'aperçu pour la vérification visuelle, pas des tests. `test/aide-horloge.mjs` est une aide importée par les tests.
- `npm run serve` sert la copie de travail sur 127.0.0.1:8690. Le port se passe en argument ou par `$PORT` ; `.claude/launch.json` lance `serve` sur 3000 et le relais NOTAM local (`relais-notam`) sur 8787.
- `node scripts/seo-check.mjs` est le garde-fou SEO, bloquant avant l'envoi FTP de la prod. Les pages indexables sont listées dans `scripts/seo-pages.mjs`, qui sert aussi au sitemap (régénéré au déploiement), à IndexNow et au `noindex` du canal test : une nouvelle page publique s'y ajoute.
- `node scripts/lighthouse.mjs` mesure les pages en mobile (`npm install --no-save lighthouse@13.6.0` d'abord ; en local, `CHROME_PATH` vers Chrome ou Edge). Le workflow `lighthouse.yml` le lance après chaque déploiement prod et chaque lundi : SEO ≥ 95 et perf ≥ 90 bloquants, sauf sur `index.html`, jugée sur sa régression par rapport à la mesure précédente, seulement si la machine GitHub garde au moins 85 % de la puissance de celle de la référence (`benchmarkIndex`) ; sinon le recul n'est qu'une alerte. `node scripts/fraicheur.mjs` (workflow `fraicheur.yml`, chaque lundi, Issue GitHub) signale une page sans modification depuis 6 mois (12 pour les pages légales) et les chiffres de vitrine (terrains, cartes VAC) qui ne correspondent plus aux données. `scripts/rapport-search-console.mjs` (workflow `search-console.yml`, chaque lundi) publie en Issue GitHub les clics, impressions, positions, thèmes suivis et requêtes de la semaine, comparés à la précédente ; il lit la clé du compte de service Google `rapport-hebdo` (projet `prevol-search-console`, accès limité à la Search Console) dans le secret `GSC_CLE_SERVICE`.
- `npm run precache` régénère la liste `PRECACHE` de `sw.js` et `AIRPORTS_DB_VERSION` (`js/db.js`), empreinte de `data/airports.json` : le relancer après toute modification de ce fichier. Un test échoue si `sw.js` n'est plus à jour, par exemple après l'ajout d'un module dans `js/`, `vendor/` ou `css/`.

## Déploiement : à ne lancer qu'avec l'accord explicite de l'utilisateur

- **Prod.** Tout push sur la branche `Version-2.0` déploie la prod (`.github/workflows/deploy-ftp.yml`) :
  - les tests sont bloquants ;
  - l'envoi FTP vers Free.fr ne prend que l'état commité ;
  - le worker Cloudflare `worker/` est déployé via wrangler ;
  - le robot ajoute ensuite un commit `[deploy] bump versions PWA`, qui met à jour `?v=` dans `index.html` et `CACHE` dans `sw.js`.
  - Ne jamais pousser sur `Version-2.0` sans feu vert. `npm run pub -- "message"` fait commit + push + attente du déploiement.
- **Canal test.** `npm run deploy:test` publie l'état local de travail, y compris les fichiers non commités, sur `/test/` (environ 700 fichiers sur le quota Free). C'est le canal de validation avant la prod.
  - Il compare les fichiers par taille, et par empreinte pour ceux qu'il a déjà envoyés (`.deploy-test-empreintes.json`, local et gitignoré). `--forcer=js/a.js,css/b.css` renvoie des fichiers précis. `--dry-run` montre ce qui partirait.
  - Il refuse de partir si un `data/*.json` a un cycle AIRAC plus ancien que celui de `origin/Version-2.0`. Fusionner la prod d'abord, ou passer `--donnees-anciennes`.
- **Mises à jour automatiques.** Des workflows planifiés (`update-airac-eaip.yml` chaque jour, `update-radio-points.yml` chaque semaine) commitent des données AIRAC sur `Version-2.0`. Toute branche de travail prend donc vite du retard sur les données : la fusionner avant de déployer sur test.
- **Sauvegarde des bases de synchronisation** (`/prevol-sync-prod/` et `/prevol-sync/` sur Free, qui ne sauvegarde rien) : `scripts/sauvegarde-sync.mjs`, 4 fois par jour, sur le PC (tâche Windows « Prevol - sauvegarde synchro », `scripts/planifier-sauvegarde.ps1`, dossier `sauvegardes-sync/` gitignoré, 30 jours) et sur GitHub (`sauvegarde-sync.yml`, artefacts gardés 90 jours).
- **Quota Free : 30 000 fichiers.** Au-delà, tout envoi FTP est refusé (`552 quota exceeded`). Éviter de multiplier les petits fichiers dans `data/` ; regrouper plutôt.
- **Fichiers locaux, gitignorés, à ne jamais envoyer.** Aucun script de déploiement ne les envoie, mais rien n'empêche un envoi FTP manuel. L'appli ne charge `js/config.local.js` que sur localhost, 127.0.0.1 ou [::1] (`chargeConfigLocale()`, `js/config.js`). Après chaque déploiement, prod comme canal test, `scripts/fichiers-interdits.mjs` vérifie que ces fichiers répondent 404 sur Free, et fait échouer la commande sinon.
  - `js/config.local.js` : surcharge de configuration locale (relais local, clé openAIP du poste de développement) ;
  - `deploy.config.json` : identifiants FTP.

## Architecture

- **`js/core.js`** : état global partagé (`state` : `memo` des aérodromes, `lastParsed`, `lang`…), dictionnaire `I18N` FR/EN et utilitaires (`escapeHtml`…). Toute chaîne visible s'ajoute dans les deux langues de `I18N`.
- **Pas de DOM dans les modules métier.** Les calculs sont isolés des modules d'interface pour être testés sous Node. Exemples :
  - `wb-core.js` (calcul) et `wb-ui.js` (affichage) ;
  - `flight-planner.js` et `flight-planner-ui.js`.
  - Les tests importent directement les modules métier. Respecter ce découpage.
- **`js/engine.js`** dessine le graphique METAR/TAF sur `<canvas id="tafCanvas">`. Il y a une ligne par paramètre, plus la ligne Soleil (SunCalc, embarqué dans `vendor/`). `ui-module.js` le pilote. `taf-chart-capture.js` le réutilise pour le PDF, avec `state.chartNoSunLayer`.
- **Thème.** Les couleurs canvas viennent de `themeTokens()` (`js/night-mode.js`). Les couleurs CSS passent par des variables de `css/style.css`, avec le thème clair sous `html.theme-light`.
- **Tailles de texte.** L'interface suit une échelle à 5 crans définie dans `css/style.css` : `--fs-legende` (12 px), `--fs-corps` (14), `--fs-sous` (16), `--fs-titre` (20), `--fs-valeur` (32), y compris en style inline. Espacements : `--sp-1` à `--sp-6`. Restent hors échelle : les tailles d'affichage (24 px et plus), les graphiques, les libellés de carte et les pages générées (PDF, fenêtre d'impression), qui n'ont pas accès à ces variables. `--fs-min` (12 px sous 600 px) ne subsiste que pour ces exceptions.
- **Données.** Les données aéronautiques sont en JSON dans `data/`, avec une donnée `airac` contrôlée par les gardes AIRAC. Elles sont produites par les scripts `scripts/fetch-*.mjs`, à partir des exports SIA téléchargés à la main dans `telechargement AIRAC/` ou des API.
  - `data/airspaces/cells/` (environ 4 100 fichiers, gitignoré) est trop gros pour l'envoi normal : il part par `npm run cells`, qui n'envoie que ces cellules.
  - `data/vac-sia/` (420 cartes VAC + `index.json`) est commité : il part avec le déploiement prod (commit puis push sur `Version-2.0`), jamais par `npm run cells` ni par `npm run deploy:test`, qui l'exclut. De nouvelles cartes VAC ne sont donc en ligne, prod comme canal test, qu'après un déploiement prod.
  - Les cellules sans espace aérien n'ont pas de fichier : elles sont listées dans `data/airspaces/cells-vides.json` (`js/cellules-vides.js`), tenu à jour par `scripts/fetch-airspaces.mjs`. `npm run cells` envoie l'index puis efface sur Free les fichiers des cellules vides.
  - Le canal test lit ces deux dossiers à la racine de la prod, via `bigDataUrl()` (`js/data-base.js`).
  - **Copies compressées.** Free ne compresse pas les JSON (et refuse `mod_deflate` dans `.htaccess` : erreur 500). Les gros fichiers listés dans `DONNEES_COMPRESSEES` (`js/json-compresse.js`, liste partagée avec `scripts/donnees-compressees.mjs`) partent aussi en `.json.gz`, générés par `deploy-ftp.mjs` et `deploy-test.mjs` (jamais commités). L'appli les lit par `chargerJson()` (`js/json-compresse.js`), avec repli sur le `.json`. Seuls les fichiers de cette liste sont cherchés en `.gz`.
  - Le calage des cartes VAC sur la carte (`calage` de `data/vac-circuits.json`) se recalcule par `npm run vac-georef`, lancé aussi en fin de `scripts/fetch-vac-atlas.mjs`. Un test échoue si un calage ne correspond plus au PDF de `data/vac-sia/`.
  - **Fréquences des terrains.** Trois sources réunies par `getAirportFreqs()` (`js/freq-sia.js`) : l'eAIP (`data/freq-sia.json`), l'export XML SIA (`data/freq-aa-sia.json`) et l'en-tête des cartes VAC (`data/freq-vac.json`). Les terrains en auto-information sur la fréquence commune n'existent que sur leur carte VAC : `npm run vac-freq` la relit, lancé aussi en fin de `scripts/fetch-vac-atlas.mjs`. Aucune fréquence n'est supposée : sans publication, rien n'est affiché. `test/freq-vac.test.mjs` recoupe les sources et échoue si une carte a changé sans relecture.
- **Hors ligne.** Les dépendances sont dans `vendor/` : Leaflet, jsPDF, pdf.js 4 (via `js/pdfjs-global.js`), Lucide, geomag, SunCalc 1.8.0 (heures de soleil et nuit aéronautique).
  - `sw.js` précache la coquille de l'appli.
  - En local, désenregistrer le service worker et vider les caches avant de recharger, sinon d'anciens CSS et JS sont servis.
- **Outils de debug.** Ils sont tous dans `dev/` : la console de debug (`dev/console-debug.js`, F2 ou bouton « DEBUG » en bas à gauche) et le badge de zoom de la carte régionale. `js/app.js` ne charge la console que sur localhost, 127.0.0.1 ou [::1]. Le dossier `dev/` n'est dans aucune liste de déploiement : rien de ce qu'il contient n'existe en prod ni sur le canal test, et `test/console-debug.test.mjs` échoue si un outil de debug revient dans `js/` ou `css/`. Tout nouvel outil de debug va dans `dev/`. Pour simuler la prod en local, utiliser l'hôte `prevol.localhost`.
- **Relais.** Le relais CORS météo et NOTAM est le Cloudflare Worker de `worker/`. Il sert aussi la recherche d'aérodromes openAIP (`/openaip/airports`, `js/openaip.js`), avec la clé en secret du worker (`wrangler secret put OPENAIP_API_KEY`) : l'appli publiée n'a pas de clé openAIP. `scripts/dev-notam-relay.mjs` reproduit la route NOTAM en local. `apps-script/` est archivé et ne doit pas être redéployé.

## Documentation à tenir à jour

- **Règles de sécurité et de réglementation** : chacune a sa ligne dans `regles.md` (seuil, référence, fichier, ancre). `test/regles.test.mjs` vérifie que chaque ancre existe toujours dans le code : une règle modifiée volontairement se reporte dans le tableau dans le même commit.
- Un test qui vérifie une règle commence par sa référence, par exemple « SERA.5005 c) 3) i) : … » ou « NCO.OP.125 : … ».

- **Journal des versions de `README.md`** : régénéré par `npm run pub` à partir des messages de commit. Ne pas l'éditer à la main ; écrire un message de commit qui décrit l'évolution visible pour l'utilisateur.
- **Notices `notice-fr.html` et `notice-en.html`** : seulement pour une fonction utile au pilote, en fin de série de modifications, jamais pour du code ou un réglage interne.
