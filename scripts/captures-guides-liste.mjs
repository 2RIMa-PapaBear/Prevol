// Captures de l'appli pour les guides : une ligne par image, lue par scripts/captures-guides.mjs.
// lien    : requête de index.html (terrain de départ, destination, points, mode).
// avant   : actions avant la capture : { clic: sélecteur }, { script: code évalué dans la page }, { attente: ms },
//           { zoneCarte: 'TMA PARIS 2', zoom } (clic sur la carte au cœur de la zone, d'après son info-bulle).
// echelle : densité de pixels de la capture (1 par défaut ; 2,5 pour une petite fiche).
// zone    : blocs à découper ({ haut, bas, hauteurMax }) ; carte: true = carte plein cadre (bandeau).
// alt     : texte alternatif ; legende : texte sous l'image (vide pour un bandeau, décoratif).
const nav = (dep, dest, wp = '') => `?icao=${dep}&taf=0&mode=nav&dest=${dest}${wp ? `&wp=${encodeURIComponent(wp)}` : ''}`;
const terrain = (icao) => `?icao=${icao}&taf=0`;
const bandeau = (guide, lien, lieu, centre) => ({ guide, fichier: `assets/guides/${guide.replace(/^guide-|\.html$/g, '')}/bandeau.webp`, lien, carte: true, alt: `Carte de Prévol autour de ${lieu}`, legende: '', ...(centre && { centre }) });
// centre : [lat, lon] du cadrage quand le sujet du guide n'est pas entre les terrains du lien (zone R 45 S2 pour le RTBA).
const SCRIPT_CARTE = "import('./js/regional-map.js').then(m => m.openRegionalMap()).then(() => new Promise(r => setTimeout(r, 4000)))";
const ATTENDRE = (sel) => `for (let i = 0; i < 80 && !document.querySelector("${sel}"); i++) await new Promise(r => setTimeout(r, 500));`;
const SCRIPT_PDV = `(async () => { ${ATTENDRE('.fp-pdv-btn')} document.querySelector('.fp-pdv-btn')?.click(); ${ATTENDRE('#pdv-modal .modal-content')} })()`;
const SCRIPT_CARBURANT = `(async () => { ${ATTENDRE('#fp-leg2-block')} [...document.querySelectorAll('#flight-planner-panel .fp-section')].find(s => s.querySelector('.fp-section-title')?.textContent.trim() === 'Carburant')?.setAttribute('data-capture', 'carburant'); })()`;
const SCRIPT_ULM = `(async () => { const m = await import('./js/aircraft-fleet.js');
    m.setActiveAircraft(m.addAircraft({ name: 'ULM (exemple)', type: 'ULM', cruiseSpeedKt: 90, fuelBurnLph: 16, groundRoll: 150, fiftyFt: 300, isULM: true }).id);
    await new Promise(r => setTimeout(r, 12000)); await ${SCRIPT_CARBURANT}; })()`;
const SCRIPT_CHARGEMENT = `(async () => { ${ATTENDRE('#wb-fuel-l')}
    const poser = (i, v) => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); };
    [...document.querySelectorAll('#wb-widget input[type=number][data-key]')].filter(i => !i.hidden && !i.readOnly && !['fuel', 'burn'].includes(i.dataset.key)).slice(0, 4).forEach((i, k) => poser(i, [80, 75, 0, 10][k]));
    [...document.querySelectorAll('#wb-widget button')].find(b => b.textContent.trim() === 'Plein')?.click();
    document.querySelector('#wb-widget .wb-chart-host')?.scrollIntoView(); })()`;
// Coche les groupes CTR, TMA et zones R, P, D de la carte régionale.
const SCRIPT_GROUPES_ESPACES = "for (const g of ['ctr', 'tma', 'rpd']) { const cb = document.querySelector('input[data-rp-airgroup=\"' + g + '\"]'); if (cb && !cb.checked) cb.click(); }";
const SCRIPT_TEMSI = "import('./js/temsi.js').then(m => m.openTemsiPanel())";
const SCRIPT_VAC = (icao) => `import('./js/vac-viewer.js').then(m => m.openVac('${icao}'))`;

export const CAPTURES = [
    bandeau('guide-metar.html', terrain('LFMN'), 'Nice'),
    // Capture du guide (assets/guides/metar/metar-le-touquet.webp) faite à la main par le pilote : la ligne suivante n'est pas utilisée par la page.
    { guide: 'guide-metar.html', fichier: 'assets/guides/metar/metar-decode.webp', lien: terrain('LFMN'), zone: { haut: '#metar-dashboard' },
      alt: 'METAR de Nice décodé par Prévol : vent, visibilité, nuages, température et QNH', legende: 'Le METAR de Nice tel que Prévol l\'affiche : chaque groupe du message est traduit dans sa tuile.' },

    bandeau('guide-taf.html', terrain('LFLL'), 'Lyon'),
    { guide: 'guide-taf.html', fichier: 'assets/guides/taf/graphique-taf.webp', lien: '?icao=LFLL', avant: [{ clic: '#btn-fetch-taf' }, { attente: 8000 }], zone: { haut: '#lbl-info', bas: '#main-content' },
      alt: 'Graphique du TAF de Lyon-Saint-Exupéry dans Prévol, une ligne par paramètre', legende: 'Le TAF de Lyon en graphique : une ligne par paramètre, les périodes TEMPO et PROB dans leur couleur.' },

    bandeau('guide-fenetre-vfr.html', terrain('LFBD'), 'Bordeaux'),
    { guide: 'guide-fenetre-vfr.html', fichier: 'assets/guides/fenetre-vfr/fenetre-de-vol.webp', lien: terrain('LFBD'), zone: { haut: '#flight-window-banner' },
      alt: 'Bandeau de fenêtre de vol de Prévol pour Bordeaux-Mérignac', legende: 'La fenêtre de vol calculée pour Bordeaux : les heures où les conditions VFR sont réunies.' },

    bandeau('guide-log-de-nav.html', nav('LFRN', 'LFRK'), 'Rennes et Caen'),
    { guide: 'guide-log-de-nav.html', fichier: 'assets/guides/log-de-nav/calcul-navigation.webp', lien: nav('LFRN', 'LFRK'), zone: { haut: '#flight-planner-panel', hauteurMax: 900 },
      alt: 'Calcul de navigation de Rennes à Caen dans Prévol : caps, distances et temps par tronçon', legende: 'Rennes → Caen dans le calcul de nav : cap, distance, temps et altitude pour chaque tronçon.' },

    bandeau('guide-carburant-vfr.html', nav('LFRN', 'LFRK'), 'Rennes et Caen'),
    { guide: 'guide-carburant-vfr.html', fichier: 'assets/guides/carburant-vfr/bilan-carburant.webp', lien: nav('LFRN', 'LFRK'), avant: [{ script: SCRIPT_CARBURANT }], zone: { haut: '[data-capture="carburant"]' },
      alt: 'Bilan carburant d\'une navigation dans Prévol', legende: 'Le bilan carburant de la nav Rennes → Caen, calculé à partir de la consommation de l\'avion.' },

    bandeau('guide-carte-vac.html', terrain('LFLP'), 'Annecy'),
    { guide: 'guide-carte-vac.html', fichier: 'assets/guides/carte-vac/vac-annecy.webp', lien: terrain('LFLP'), avant: [{ script: SCRIPT_VAC('LFLP') }, { attente: 6000 }], zone: { haut: '#vac-overlay', hauteurMax: 900 },
      alt: 'Carte VAC d\'Annecy-Mont-Blanc ouverte dans Prévol', legende: 'La carte VAC d\'Annecy ouverte depuis Prévol, sans quitter la préparation.' },

    bandeau('guide-vent-traversier.html', terrain('LFMT'), 'Montpellier'),
    { guide: 'guide-vent-traversier.html', fichier: 'assets/guides/vent-traversier/rose-des-vents.webp', lien: terrain('LFMT'), zone: { haut: '#wind-compass-container' },
      alt: 'Rose des vents de Prévol pour Montpellier-Méditerranée, avec vent de face et traversier', legende: 'Le vent de Montpellier posé sur ses pistes : composantes de face et traversière.' },

    bandeau('guide-notam.html', nav('LFST', 'LFGA'), 'Strasbourg'),
    { guide: 'guide-notam.html', fichier: 'assets/guides/notam/dossier-notam.webp', lien: nav('LFST', 'LFGA'), avant: [{ clic: '#notam-search' }, { attente: 15000 }], zone: { haut: '#notam-panel', hauteurMax: 700 },
      alt: 'Dossier NOTAM de la route Strasbourg Colmar dans Prévol', legende: 'Les NOTAM de la route Strasbourg → Colmar, triés par Prévol.' },

    bandeau('guide-temsi-wintem.html', terrain('LFPO'), 'Paris'),
    { guide: 'guide-temsi-wintem.html', fichier: 'assets/guides/temsi-wintem/temsi.webp', lien: terrain('LFPO'), avant: [{ script: SCRIPT_CARTE }, { script: SCRIPT_TEMSI }, { attente: 20000 }, { script: "document.querySelectorAll('.temsi-thumb img').forEach(i => { i.loading = 'eager'; i.src = i.src; }); document.getElementById('temsi-panel')?.scrollIntoView()" }, { attente: 4000 },
        { script: "document.querySelectorAll('.temsi-thumb').forEach(t => { if (t.querySelector('img')?.naturalWidth) t.querySelector('.temsi-load').style.display = 'none'; })" }], zone: { haut: '#temsi-panel', hauteurMax: 900 },
      alt: 'Carte TEMSI France affichée dans Prévol', legende: 'La TEMSI France consultée dans Prévol, à l\'échéance la plus proche de l\'heure de vol.' },

    bandeau('guide-masse-centrage.html', terrain('LFOT'), 'Tours'),
    { guide: 'guide-masse-centrage.html', fichier: 'assets/guides/masse-centrage/centrage.webp', lien: terrain('LFOT'), avant: [{ script: SCRIPT_CHARGEMENT }, { attente: 2000 }], zone: { haut: '#wb-widget .wb-chart-host', bas: '#wb-verdict' },
      alt: 'Panneau masse et centrage de Prévol avec l\'enveloppe de centrage', legende: 'Le centrage dans Prévol : chaque charge saisie déplace le point dans l\'enveloppe.' },

    bandeau('guide-preparer-nav-vfr.html', nav('LFBZ', 'LFBP'), 'Biarritz et Pau'),
    { guide: 'guide-preparer-nav-vfr.html', fichier: 'assets/guides/preparer-nav-vfr/dossier-de-vol.webp', lien: nav('LFBZ', 'LFBP'), zone: { haut: '#flight-file-panel' },
      alt: 'Dossier de vol de Prévol pour une navigation de Biarritz à Pau', legende: 'Le dossier de vol Biarritz → Pau : chaque tuile reprend une étape de la préparation.' },

    bandeau('guide-espaces-aeriens.html', nav('LFPN', 'LFRG'), 'Paris'),
    { guide: 'guide-espaces-aeriens.html', fichier: 'assets/guides/espaces-aeriens/panneau-tma-paris.webp', lien: nav('LFPN', 'LFRG'), avant: [{ zoneCarte: 'TMA PARIS 2' }], echelle: 2.5, zone: { haut: '.leaflet-popup' },
      alt: 'Fiche de la TMA Paris 2 dans Prévol : classe A, plancher 1500 ft AMSL, plafond 2500 ft AMSL, active H24, et la liste des volumes superposés',
      legende: 'Un clic sur la carte ouvre la fiche du volume : ici la TMA Paris 2, classe A, de 1 500 à 2 500 ft AMSL, active jour et nuit. En dessous, les 18 autres volumes empilés au même endroit.' },

    bandeau('guide-performances-decollage.html', terrain('LFLB'), 'Chambéry'),
    { guide: 'guide-performances-decollage.html', fichier: 'assets/guides/performances-decollage/perfs-piste.webp', lien: terrain('LFLB'), zone: { haut: '#takeoff-widget' },
      alt: 'Performances de décollage calculées par Prévol pour Chambéry-Aix-les-Bains', legende: 'Les distances de décollage à Chambéry, avec l\'altitude-densité du jour.' },

    bandeau('guide-plan-de-vol-vfr.html', nav('LFSB', 'EBLG'), 'Bâle-Mulhouse'),
    { guide: 'guide-plan-de-vol-vfr.html', fichier: 'assets/guides/plan-de-vol-vfr/plan-de-vol-oaci.webp', lien: nav('LFSB', 'EBLG'), avant: [{ script: SCRIPT_PDV }, { attente: 2000 }, { script: 'document.activeElement?.blur()' }], zone: { haut: '#pdv-modal .modal-content', hauteurMax: 900 },
      alt: 'Plan de vol OACI pré-rempli par Prévol pour Bâle-Mulhouse Liège', legende: 'Bâle → Liège franchit une frontière : Prévol prépare le plan de vol OACI à partir de la nav.' },

    bandeau('guide-calage-altimetrique.html', terrain('LFRB'), 'Brest'),
    { guide: 'guide-calage-altimetrique.html', fichier: 'assets/guides/calage-altimetrique/qnh-brest.webp', lien: terrain('LFRB'), zone: { haut: '#metar-dashboard' },
      alt: 'METAR de Brest décodé dans Prévol, avec le QNH', legende: 'Le QNH de Brest lu dans le METAR décodé : la valeur à afficher avant le départ.' },

    bandeau('guide-hauteurs-minimales.html', nav('LFML', 'LFMQ'), 'Marseille'),
    { guide: 'guide-hauteurs-minimales.html', fichier: 'assets/guides/hauteurs-minimales/survol-agglomerations.webp', lien: nav('LFML', 'LFMQ'), zone: { haut: '.agglo-section', hauteurMax: 600 },
      alt: 'Survols d\'agglomérations détectés par Prévol sur une route au départ de Marseille', legende: 'Prévol repère les agglomérations survolées sur la route et la hauteur minimale à respecter.' },

    bandeau('guide-nuit-aeronautique.html', '?icao=LFRS', 'Nantes'),
    { guide: 'guide-nuit-aeronautique.html', fichier: 'assets/guides/nuit-aeronautique/ligne-soleil.webp', lien: '?icao=LFRS', avant: [{ clic: '#btn-fetch-taf' }, { attente: 8000 }], zone: { haut: '#main-content' },
      alt: 'Graphique météo de Prévol avec la ligne Soleil et la nuit aéronautique', legende: 'La ligne Soleil sous le graphique : lever, coucher et début de la nuit aéronautique.' },

    bandeau('guide-transpondeur.html', nav('LFLU', 'LFMV'), 'Montélimar'),
    { guide: 'guide-transpondeur.html', fichier: 'assets/guides/transpondeur/fiche-zone.webp', lien: nav('LFLU', 'LFMV'), avant: [{ zoneCarte: 'TMZ MONTELIMAR' }], echelle: 2.5, zone: { haut: '.leaflet-popup' },
      alt: 'Fiche de la TMZ Montélimar dans Prévol : classe E, du FL055 au FL115, active jour et nuit', legende: 'Un clic sur la carte ouvre la fiche de la zone : ici la TMZ Montélimar, où le transpondeur est obligatoire du FL055 au FL115.' },

    bandeau('guide-phraseologie-radio.html', terrain('LFBO'), 'Toulouse'),
    { guide: 'guide-phraseologie-radio.html', fichier: 'assets/guides/phraseologie-radio/frequences.webp', lien: terrain('LFBO'), zone: { haut: '#frequencies-widget' },
      alt: 'Fréquences de Toulouse-Blagnac dans Prévol', legende: 'Les fréquences publiées de Toulouse-Blagnac, rassemblées par Prévol.' },

    bandeau('guide-minima-personnels.html', terrain('LFKJ'), 'Ajaccio'),
    { guide: 'guide-minima-personnels.html', fichier: 'assets/guides/minima-personnels/verdict.webp', lien: terrain('LFKJ'), zone: { haut: '#flight-window-banner', bas: '#metar-dashboard' },
      alt: 'Verdict GO / NO-GO de Prévol pour Ajaccio', legende: 'Le verdict de Prévol pour Ajaccio, à comparer avec vos propres minima.' },

    bandeau('guide-vol-ulm.html', nav('LFRM', 'LFOV'), 'Le Mans et Laval'),
    { guide: 'guide-vol-ulm.html', fichier: 'assets/guides/vol-ulm/carburant-ulm.webp', lien: nav('LFRM', 'LFOV'), avant: [{ script: SCRIPT_ULM }], zone: { haut: '[data-capture="carburant"]' },
      alt: 'Bilan carburant d\'un ULM dans Prévol, avec la réserve de 15 minutes', legende: 'Le bilan carburant d\'un ULM du Mans à Laval : la réserve passe à 15 minutes. Vitesse et consommation d\'exemple.' },

    // Guides à paraître (a-paraitre/file.json), publiés un par jour par .github/workflows/publier-guide.yml.
    bandeau('guide-rtba-azba.html', nav('LFGJ', 'LFSN'), 'Dijon', [47.7234, 4.9367]),
    { guide: 'guide-rtba-azba.html', fichier: 'assets/guides/rtba-azba/rtba-actif.webp', lien: nav('LFGJ', 'LFSN'), avant: [{ zoneCarte: 'R 45 S2' }], echelle: 2.5, zone: { haut: '.leaflet-popup' },
      alt: 'Fiche du tronçon R 45 S2 du RTBA dans Prévol : plancher 800 ft sol, plafond FL065, activation par NOTAM', legende: 'Un clic sur un tronçon ouvre sa fiche : plancher, plafond et activation par NOTAM. Les jours où il est actif, la fiche donne aussi ses créneaux en UTC.' },

    bandeau('guide-givrage-carburateur.html', terrain('LFLC'), 'Clermont-Ferrand'),
    { guide: 'guide-givrage-carburateur.html', fichier: 'assets/guides/givrage-carburateur/diagramme-givrage.webp', lien: terrain('LFLC'), avant: [{ script: "import('./js/widgets.js').then(m => m.ouvrirDiagrammeGivrage())" }, { attente: 1500 }], zone: { haut: '#carb-icing-modal .modal-content' },
      alt: 'Diagramme du givrage carburateur de Prévol, avec la température et le point de rosée du METAR', legende: 'Le point du jour posé sur le diagramme de l\'AESA, d\'après la température et le point de rosée du METAR.' },

    bandeau('guide-sigmet-gamet.html', terrain('LFMT'), 'Montpellier'),
    { guide: 'guide-sigmet-gamet.html', fichier: 'assets/guides/sigmet-gamet/sigmet-carte.webp', lien: terrain('LFRB'), avant: [{ script: SCRIPT_CARTE }, { attente: 4000 }, { clic: '.sigmet-toggle' }, { attente: 8000 }], zone: { haut: '#regional-map-panel', hauteurMax: 700 },
      alt: 'Carte régionale de Prévol autour de Brest, couche SIGMET allumée : la zone d\'un SIGMET de turbulence sévère couvre la pointe de la Bretagne', legende: 'La carte régionale avec la couche SIGMET, le 20 décembre 2026. Le SIGMET de la FIR de Brest annonce de la turbulence sévère du sol au FL 040 sur la pointe de la Bretagne et la mer d\'Iroise : Prévol dessine sa zone.' },

    bandeau('guide-carte-oaci.html', nav('LFBH', 'LFBI'), 'La Rochelle et Poitiers'),
    { guide: 'guide-carte-oaci.html', fichier: 'assets/guides/carte-oaci/carte-oaci.webp', lien: nav('LFBH', 'LFBI'), avant: [{ script: SCRIPT_CARTE }, { script: SCRIPT_GROUPES_ESPACES }, { attente: 4000 }], zone: { haut: '#regional-map-panel', hauteurMax: 700 },
      alt: 'Carte de Prévol entre La Rochelle et Poitiers, avec les CTR, les TMA, des zones R, les aérodromes et les points de report', legende: 'Les symboles aéronautiques de Prévol ont tous été refaits à la main, sur un fond de carte de l\'IGN. Ils ressemblent à ceux de la carte OACI pour se lire d\'un coup d\'œil. Ici, entre La Rochelle et Poitiers, avec les CTR, les TMA et deux zones R.' },

    bandeau('guide-panne-radio.html', terrain('LFST'), 'Strasbourg'),
    { guide: 'guide-panne-radio.html', fichier: 'assets/guides/panne-radio/frequences.webp', lien: terrain('LFST'), zone: { haut: '#frequencies-widget' },
      alt: 'Fréquences d\'un aérodrome contrôlé dans Prévol : tour, sol, ATIS et approche', legende: 'Les fréquences publiées du terrain, rassemblées par Prévol : de quoi essayer une autre fréquence avant de conclure à la panne.' },

    bandeau('guide-terrain-degagement.html', nav('LFLS', 'LFLB'), 'Grenoble et Chambéry'),
    { guide: 'guide-terrain-degagement.html', fichier: 'assets/guides/terrain-degagement/degagements.webp', lien: nav('LFLS', 'LFLB'), avant: [{ clic: '#alternates-toggle' }, { attente: 8000 }], zone: { haut: '#alternates-container' },
      alt: 'Terrains de dégagement proposés par Prévol autour de la destination, avec leur météo à l\'heure d\'arrivée', legende: 'Les dégagements proposés autour de la destination, avec leur météo à l\'heure d\'arrivée estimée.' },
];
