// Pages « Météo de l'aérodrome » : une page par terrain VFR français (meteo/LFxx), plus l'index meteo/ et le
// sitemap sitemap-meteo.xml. Générées à la construction du site Pages (scripts/construire-site.mjs), jamais
// commitées ni envoyées sur Free. Le contenu fixe (pistes, fréquences, terrains voisins) vient des données SIA
// de data/ ; la météo en direct est chargée dans la page par js/meteo-terrain-ui.js.
import fs from 'node:fs';
import path from 'node:path';
import { distanceNm, initialBearingDeg } from '../js/geo.js';
import { pointCardinal } from '../js/meteo-terrain-core.js';
import { SITE } from './seo-pages.mjs';

const echapper = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const lireJson = (root, rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

const MINUSCULES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'sur', 'en', 'et', 'l', 'd']);
export const normaliser = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function nomLisible(nom) {
    return String(nom || '').toLowerCase()
        .replace(/\bst\b/g, 'saint').replace(/\bste\b/g, 'sainte')
        .split(/(\s+|-|')/)
        .map((m, i) => (i > 0 && MINUSCULES.has(m)) || !/[a-zà-ÿ]/.test(m) ? m : m.charAt(0).toUpperCase() + m.slice(1))
        .join('');
}

const STATUTS = {
    CAP: 'ouvert à la circulation aérienne publique',
    RST: 'à usage restreint',
    PRV: 'à usage privé',
    MIL: 'militaire',
};
const STATUTS_EN = {
    CAP: 'open to public air traffic',
    RST: 'restricted use',
    PRV: 'private use',
    MIL: 'military',
};
const REVETEMENTS_EN = {
    'non revêtue': 'unpaved', 'revêtue': 'paved', 'béton bitumineux': 'bituminous concrete', gazon: 'grass', macadam: 'macadam',
    'béton': 'concrete', 'enrobé bitumineux': 'asphalt mix', asphalte: 'asphalt', 'hydrocarboné': 'bituminous',
};
const SERVICES = ['TWR', 'AFIS', 'A/A', 'ATIS', 'GND', 'DEL', 'APP'];

function frequencesTerrain(code, sia, aa, vac) {
    const vues = new Map();
    for (const f of [...(sia[code] || []), ...(aa[code] || []), ...(vac[code] || [])]) {
        const type = String(f.type || '').toUpperCase();
        if (!SERVICES.includes(type) || /gonio/i.test(f.name || '')) continue;
        const v = parseFloat(f.value);
        if (!Number.isFinite(v) || v < 118 || v > 137) continue;
        const cle = `${type} ${v.toFixed(3)}`;
        if (!vues.has(cle)) vues.set(cle, { type, freq: v.toFixed(3), nom: f.name || '' });
    }
    return [...vues.values()].sort((a, b) => SERVICES.indexOf(a.type) - SERVICES.indexOf(b.type) || a.freq.localeCompare(b.freq));
}

export function chargerTerrains(root) {
    const aerodromes = lireJson(root, 'data/sia-airfields.json');
    const pistes = lireJson(root, 'data/sia-runways.json').items;
    const fs1 = lireJson(root, 'data/freq-sia.json').airports || {};
    const fs2 = lireJson(root, 'data/freq-aa-sia.json').airports || {};
    const fs3 = lireJson(root, 'data/freq-vac.json').airports || {};
    const noms = new Map(lireJson(root, 'data/airports.json').filter(a => a.country === 'France').map(a => [a.icao, a.name]));
    const vac = new Set(lireJson(root, 'data/vac-sia/index.json').icacos || []);
    const terrains = aerodromes.items
        .filter(a => a.vfr && /^LF[A-Z]{2}$/.test(a.code) && Number.isFinite(a.lat) && Number.isFinite(a.lon))
        .map(a => ({
            code: a.code,
            nom: nomLisible(noms.get(a.code) || a.nom),
            lat: a.lat, lon: a.lon,
            elevFt: a.elevFt,
            statut: STATUTS[a.statut] || null,
            statutEn: STATUTS_EN[a.statut] || null,
            tel: a.tel || null,
            pistes: (pistes[a.code] || []).map(p => ({
                nom: p.d, long: p.len, larg: p.wid, surf: p.surf || null, brg: p.brg,
                extremites: [p.t1, p.t2].filter(t => t && t.id).map((t, i) => ({ id: t.id, axe: Math.round(((p.brg + (i ? 180 : 0)) % 360) * 10) / 10 })),
            })),
            frequences: frequencesTerrain(a.code, fs1, fs2, fs3),
            vac: vac.has(a.code),
        }))
        .sort((a, b) => a.code.localeCompare(b.code));
    for (const t of terrains) {
        t.voisins = terrains.filter(o => o !== t)
            .map(o => ({ o, d: distanceNm(t.lat, t.lon, o.lat, o.lon) }))
            .sort((x, y) => x.d - y.d).slice(0, 6)
            .map(({ o, d }) => ({ code: o.code, nom: o.nom, nm: Math.round(d), vers: pointCardinal(initialBearingDeg(t.lat, t.lon, o.lat, o.lon)), versEn: pointCardinal(initialBearingDeg(t.lat, t.lon, o.lat, o.lon), 'en') }));
    }
    return { terrains, airac: aerodromes.airac };
}

const coord = (v, pos, neg, en) => `${en ? Math.abs(v).toFixed(4) : Math.abs(v).toFixed(4).replace('.', ',')}° ${v >= 0 ? pos : neg}`;
const nombre = (n, en) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, en ? ',' : '\u202f');
const accueil = (en) => en ? '/en/' : '/accueil';
const racine = (en) => en ? '/en/' : '/';

function entete({ titre, description, chemin, jsonLd, en }) {
    const t = (fr, ang) => en ? ang : fr;
    const canonique = `${SITE}${en ? 'en/' : ''}${chemin}`;
    return `<!DOCTYPE html>
<html lang="${t('fr', 'en')}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#FBFCFE">
<title>${echapper(titre)}</title>
<meta name="description" content="${echapper(description)}">
<meta name="robots" content="index, follow">
<link rel="canonical" href="${canonique}">
<link rel="alternate" hreflang="fr" href="${SITE}${chemin}">
<link rel="alternate" hreflang="en" href="${SITE}en/${chemin}">
<link rel="alternate" hreflang="x-default" href="${SITE}${chemin}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Prévol">
<meta property="og:title" content="${echapper(titre.replace(/ \| Prévol$/, ''))}">
<meta property="og:description" content="${echapper(description)}">
<meta property="og:url" content="${canonique}">
<meta property="og:locale" content="${t('fr_FR', 'en_GB')}">
<meta property="og:locale:alternate" content="${t('en_GB', 'fr_FR')}">
<meta property="og:image" content="${SITE}og-image.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" type="image/x-icon">
<link rel="preload" href="/fonts/DMSans-300-700-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/fonts.css?v=1.0">
<link rel="stylesheet" href="/css/chart.css?v=1.377">
<link rel="stylesheet" href="/css/pages.css?v=1.1">
<style>
.mt-brut { margin: 8px 0 14px; }
.mt-brut code { display: block; white-space: pre-wrap; word-break: break-word; padding: 10px 12px; border-radius: 6px; background: var(--papier-bloc); border: 1px solid var(--filet-fin); font-size: 14px; }
.mt-brut span, .mt-note { font-size: 13px; color: var(--muet); }
.mt-t th[scope="row"] { width: 38%; text-transform: none; letter-spacing: 0; }
.mt-conseil td { font-weight: 700; }
.mt-voisins { columns: 2 220px; padding-left: 18px; }
.mt-index { columns: 3 220px; padding-left: 0; list-style: none; }
.mt-index li { margin: 0 0 4px; break-inside: avoid; }
.mt-recherche { display: block; width: 100%; max-width: 460px; box-sizing: border-box; margin: 0 0 8px; padding: 12px 14px; font: inherit; font-size: 16px; border: 1px solid var(--encre); border-radius: 8px; background: var(--papier-bloc); color: var(--encre); }
.mt-aucun { color: var(--muet); }
#meteo-direct { min-height: 320px; }
</style>
${jsonLd.map(j => `<script type="application/ld+json">\n${JSON.stringify(j, null, 2)}\n</script>`).join('\n')}
</head>
<body>
<a class="saut" href="#contenu">${t('Aller au contenu', 'Skip to content')}</a>
<header class="tete">
    <div class="cadre">
        <a class="marque" href="${accueil(en)}"><img src="/icon.svg" width="32" height="32" alt="">Prévol</a>
        <nav aria-label="${t('Navigation principale', 'Main navigation')}">
            <a href="${accueil(en)}#fonctions">${t('Fonctions', 'Features')}</a>
            <a href="${accueil(en)}#guides">Guides</a>
            <a href="${racine(en)}meteo/" class="courant">${t('Météo', 'Weather')}</a>
            ${en
        ? `<span class="langue"><a href="/${chemin}" hreflang="fr" lang="fr" data-langue="fr" title="Cette page en français">FR</a><span aria-current="true">EN</span></span>`
        : `<span class="langue"><span aria-current="true">FR</span><a href="/en/${chemin}" hreflang="en" lang="en" data-langue="en" title="This page in English">EN</a></span>`}
            <a class="bouton" href="/">${t("Ouvrir l'application", 'Open the app')}</a>
        </nav>
    </div>
</header>
`;
}

const pied = (en) => {
    const t = (fr, ang) => en ? ang : fr;
    return `
<footer class="pied">
    <div class="cadre">
        <p class="signature">© 2026 PapaBear, Prévol</p>
        <p>${t('Sources&nbsp;: SIA (données AIRAC, Licence Ouverte Etalab 2.0), AviationWeather.gov (NOAA)', 'Sources: SIA (AIRAC data, Licence Ouverte Etalab 2.0), AviationWeather.gov (NOAA)')}</p>
        <p><a href="${racine(en)}mentions-legales">${t('Mentions légales', 'Legal notice')}</a> &nbsp;|&nbsp; <a href="${racine(en)}confidentialite">${t('Politique de confidentialité', 'Privacy policy')}</a></p>
        <p class="avertissement">${t('Avertissement&nbsp;: ces informations sont fournies à titre indicatif et ne remplacent ni le briefing officiel, ni la carte VAC en vigueur, ni le jugement du commandant de bord.', 'Disclaimer: this information is given as an indication and does not replace the official briefing, the VAC chart in force or the judgement of the pilot-in-command.')}</p>
    </div>
</footer>
<script src="/js/langue-site.js?v=1.0" defer></script>
</body>
</html>
`;
};

export function pageTerrain(t, airac, en = false) {
    const l = (fr, ang) => en ? ang : fr;
    const chemin = `meteo/${t.code}`;
    const url = `${SITE}${en ? 'en/' : ''}${chemin}`;
    const listePistes = t.pistes.map(p => p.nom).join(', ');
    const titre = l(`Météo ${t.code} ${t.nom} : METAR et TAF | Prévol`, `${t.code} ${t.nom} weather: METAR and TAF | Prévol`);
    const description = en
        ? `Live METAR and TAF for ${t.nom} (${t.code}) in plain English, with headwind and crosswind on ${t.pistes.length > 1 ? 'each runway' : 'the runway'}${listePistes ? ` (${listePistes})` : ''}. Elevation ${t.elevFt} ft, frequencies and nearby airfields.`
        : `METAR et TAF de ${t.nom} (${t.code}) en direct et en clair, avec le vent de face et de travers sur ${t.pistes.length > 1 ? 'chaque piste' : 'la piste'}${listePistes ? ` (${listePistes})` : ''}. Altitude ${t.elevFt} ft, fréquences et terrains voisins.`;
    const extremites = t.pistes.flatMap(p => p.extremites);
    const jsonLd = [
        {
            '@context': 'https://schema.org', '@type': 'Airport', name: t.nom, icaoCode: t.code, url,
            geo: { '@type': 'GeoCoordinates', latitude: t.lat, longitude: t.lon, elevation: `${t.elevFt} ft` },
        },
        {
            '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Prévol', item: `${SITE}${en ? 'en/' : 'accueil'}` },
                { '@type': 'ListItem', position: 2, name: l('Météo des aérodromes', 'Aerodrome weather'), item: `${SITE}${en ? 'en/' : ''}meteo/` },
                { '@type': 'ListItem', position: 3, name: `${t.code} ${t.nom}` },
            ],
        },
    ];
    const tabPistes = t.pistes.length ? `
        <h2>${l('Pistes', 'Runways')}</h2>
        <table class="gd-t">
            <tr>${l('<th>Piste</th><th>Dimensions</th><th>Revêtement</th><th>Orientation vraie</th>', '<th>Runway</th><th>Dimensions</th><th>Surface</th><th>True bearing</th>')}</tr>
            ${t.pistes.map(p => `<tr><td>${echapper(p.nom)}</td><td>${nombre(p.long, en)} × ${p.larg} m</td><td>${echapper(en ? REVETEMENTS_EN[p.surf] || 'not published' : p.surf || 'non publié')}</td><td>${Math.round(p.brg)}° / ${Math.round((p.brg + 180) % 360)}°</td></tr>`).join('\n            ')}
        </table>` : '';
    const tabFreq = t.frequences.length ? `
        <h2>${l('Fréquences', 'Frequencies')}</h2>
        <table class="gd-t">
            <tr>${l('<th>Service</th><th>Fréquence</th><th>Organisme</th>', '<th>Service</th><th>Frequency</th><th>Unit</th>')}</tr>
            ${t.frequences.map(f => `<tr><td>${f.type}</td><td>${f.freq}</td><td>${echapper(f.nom)}</td></tr>`).join('\n            ')}
        </table>` : '';
    const infos = (en ? [
        `Aerodrome elevation: ${t.elevFt} ft`,
        `Coordinates: ${coord(t.lat, 'N', 'S', true)}, ${coord(t.lon, 'E', 'W', true)}`,
        t.statutEn ? `Status: ${t.statutEn}` : null,
        t.vac ? `SIA VAC chart: available in Prévol (AIRAC cycle of ${airac.split('-').reverse().join('/')})` : null,
    ] : [
        `Altitude du terrain&nbsp;: ${t.elevFt} ft`,
        `Coordonnées&nbsp;: ${coord(t.lat, 'N', 'S')}, ${coord(t.lon, 'E', 'O')}`,
        t.statut ? `Statut&nbsp;: aérodrome ${t.statut}` : null,
        t.vac ? `Carte VAC du SIA&nbsp;: consultable dans Prévol (cycle AIRAC du ${airac.split('-').reverse().join('/')})` : null,
    ]).filter(Boolean);
    return entete({ titre, description, chemin, jsonLd, en }) + `<div class="acc-page" id="contenu" role="main">

    <div class="gd-hero">
        <nav class="ariane" aria-label="${l("Fil d'Ariane", 'Breadcrumb')}"><a href="${accueil(en)}">Prévol</a><span aria-hidden="true">/</span><a href="${racine(en)}meteo/">${l('Météo des aérodromes', 'Aerodrome weather')}</a><span aria-hidden="true">/</span><span aria-current="page">${t.code}</span></nav>
        <h1>${l(`Météo ${t.code} ${echapper(t.nom)}`, `${t.code} ${echapper(t.nom)} weather`)}</h1>
        <p>${en ? `The latest METAR and the TAF for ${echapper(t.nom)}, in plain English, with headwind and crosswind worked out on ${t.pistes.length > 1 ? 'each runway' : 'the runway'}. The page updates itself every 5 minutes.` : `Le dernier METAR et le TAF de ${echapper(t.nom)}, traduits en clair, avec le vent de face et de travers calculé sur ${t.pistes.length > 1 ? 'chaque piste' : 'la piste'}. La page se met à jour toute seule toutes les 5 minutes.`}</p>
    </div>

    <div class="gd-body">
        <section id="meteo-direct" aria-live="polite" data-icao="${t.code}" data-lat="${t.lat}" data-lon="${t.lon}" data-pistes='${echapper(JSON.stringify(extremites))}'>
            <h2>${l('Météo en ce moment', 'Current weather')}</h2>
            <p class="mt-note">${l('Chargement du METAR et du TAF…', 'Loading the METAR and TAF…')}</p>
            <noscript><p>${l('Activez JavaScript pour voir le METAR et le TAF en direct.', 'Turn on JavaScript to see the live METAR and TAF.')}</p></noscript>
        </section>
${tabPistes}
${tabFreq}
        <h2>${l('Le terrain', 'The airfield')}</h2>
        <ul>
            ${infos.map(i => `<li>${i}</li>`).join('\n            ')}
        </ul>

        <h2>${l('Terrains voisins', 'Nearby airfields')}</h2>
        <ul class="mt-voisins">
            ${t.voisins.map(v => `<li><a href="${racine(en)}meteo/${v.code}">${v.code} ${echapper(v.nom)}</a>, ${v.nm} NM ${l(`au ${v.vers}`, `to the ${v.versEn}`)}</li>`).join('\n            ')}
        </ul>

        <h2>${l('Pour lire ces messages', 'Reading these messages')}</h2>
        <ul class="liens-guides">
            <li><a href="${racine(en)}guide-metar"><strong>${l('Comment lire un METAR', 'How to read a METAR')}</strong><span>${l('Vent, visibilité, nuages, QNH&nbsp;: le message décodé groupe par groupe.', 'Wind, visibility, cloud, QNH: the message decoded group by group.')}</span></a></li>
            <li><a href="${racine(en)}guide-taf"><strong>${l('Comment décoder un TAF', 'How to decode a TAF')}</strong><span>${l('FM, BECMG, TEMPO, PROB30&nbsp;: les groupes qui disent où va la météo.', 'FM, BECMG, TEMPO, PROB30: the groups that say where the weather is going.')}</span></a></li>
            <li><a href="${racine(en)}guide-vent-traversier"><strong>${l('Calculer le vent traversier', 'Working out the crosswind')}</strong><span>${l("La formule, la règle de l'horloge et les rafales.", 'The formula, the clock rule and gusts.')}</span></a></li>
        </ul>
    </div>

    <section class="fiche-finale">
        <div>
            <h2>${l('Préparer un vol vers', 'Prepare a flight to')} ${t.code}</h2>
            <p>${l("Dans Prévol, le terrain s'ouvre avec son TAF en graphique, le GO/NO-GO météo, la carte VAC et les NOTAM. Gratuit, sans compte.", 'In Prévol, the airfield opens with its TAF as a chart, the weather GO/NO-GO, the VAC chart and the NOTAMs. Free, no account.')}</p>
        </div>
        <a class="bouton" href="/?icao=${t.code}">${l(`Ouvrir ${t.code} dans Prévol`, `Open ${t.code} in Prévol`)}</a>
    </section>

</div>
<script type="module" src="/js/meteo-terrain-ui.js"></script>
` + pied(en);
}

export function pageIndex(terrains, en = false) {
    const l = (fr, ang) => en ? ang : fr;
    const chemin = 'meteo/';
    const titre = l('Météo des aérodromes français : METAR et TAF en clair | Prévol', 'French aerodrome weather: METAR and TAF decoded | Prévol');
    const description = l(`METAR, TAF et vent de piste en direct pour ${terrains.length} aérodromes VFR français, décodés en clair à partir des données publiées.`, `Live METAR, TAF and runway wind for ${terrains.length} French VFR aerodromes, decoded in plain English from published data.`);
    const parNom = [...terrains].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    const jsonLd = [{
        '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Prévol', item: `${SITE}${en ? 'en/' : 'accueil'}` },
            { '@type': 'ListItem', position: 2, name: l('Météo des aérodromes', 'Aerodrome weather') },
        ],
    }];
    return entete({ titre, description, chemin, jsonLd, en }) + `<div class="acc-page" id="contenu" role="main">

    <div class="gd-hero">
        <nav class="ariane" aria-label="${l("Fil d'Ariane", 'Breadcrumb')}"><a href="${accueil(en)}">Prévol</a><span aria-hidden="true">/</span><span aria-current="page">${l('Météo des aérodromes', 'Aerodrome weather')}</span></nav>
        <h1>${l('Météo des aérodromes français', 'French aerodrome weather')}</h1>
        <p>${en ? `METAR and TAF for ${terrains.length} VFR airfields, in plain English, with headwind and crosswind on each runway. When an airfield has no station, the page shows the nearest one.` : `Le METAR et le TAF de ${terrains.length} terrains VFR, traduits en clair, avec le vent de face et de travers sur chaque piste. Quand un terrain n'a pas de station, la page affiche la plus proche.`}</p>
    </div>

    <div class="gd-body">
        <label for="mt-recherche" class="mt-note">${l('Rechercher un terrain par code OACI ou par nom de ville', 'Find an airfield by ICAO code or town name')}</label>
        <input id="mt-recherche" class="mt-recherche" type="search" placeholder="LFRN, Rennes, Lyon…" autocomplete="off" spellcheck="false">
        <p class="mt-note" id="mt-compte" aria-live="polite">${terrains.length} ${l('terrains', 'airfields')}</p>
        <ul class="mt-index" id="mt-liste">
            ${parNom.map(t => `<li data-q="${echapper(normaliser(`${t.code} ${t.nom}`))}"><a href="${racine(en)}meteo/${t.code}">${echapper(t.nom)}</a> <small>${t.code}</small></li>`).join('\n            ')}
        </ul>
        <p class="mt-aucun" id="mt-aucun" hidden>${l('Aucun terrain ne correspond.', 'No matching airfield.')}</p>
    </div>
<script>
(() => {
    const champ = document.getElementById('mt-recherche'), items = [...document.querySelectorAll('#mt-liste li')];
    const compte = document.getElementById('mt-compte'), aucun = document.getElementById('mt-aucun');
    const norm = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const filtrer = () => {
        const mots = norm(champ.value).split(' ').filter(Boolean);
        let n = 0;
        for (const li of items) { const q = ' ' + li.dataset.q; const ok = mots.every(m => q.includes(' ' + m)); li.hidden = !ok; if (ok) n++; }
        compte.textContent = n + (n > 1 ? '${l(' terrains', ' airfields')}' : '${l(' terrain', ' airfield')}');
        aucun.hidden = n > 0;
        return n;
    };
    champ.addEventListener('input', filtrer);
    champ.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        const visibles = items.filter(li => !li.hidden);
        const code = champ.value.trim().toUpperCase();
        const exact = items.find(li => li.querySelector('small').textContent === code);
        const cible = exact || (visibles.length === 1 ? visibles[0] : null);
        if (cible) location.href = cible.querySelector('a').href;
    });
    if (champ.value) filtrer();
})();
</script>

</div>
` + pied(en);
}

export function sitemapMeteo(terrains, lastmod) {
    const chemins = ['meteo/', ...terrains.map(t => `meteo/${t.code}`)];
    const urls = [...chemins, ...chemins.map(c => `en/${c}`)].map(c => SITE + c);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url>\n    <loc>${u}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>hourly</changefreq>\n    <priority>0.6</priority>\n  </url>`).join('\n')}\n</urlset>\n`;
}

// Fichiers à écrire dans le site construit : chemin relatif → contenu.
export function genererPagesMeteo(root) {
    const { terrains, airac } = chargerTerrains(root);
    const fichiers = new Map();
    for (const [dossier, en] of [['', false], ['en/', true]]) {
        for (const t of terrains) fichiers.set(`${dossier}meteo/${t.code}.html`, pageTerrain(t, airac, en));
        fichiers.set(`${dossier}meteo/index.html`, pageIndex(terrains, en));
    }
    fichiers.set('sitemap-meteo.xml', sitemapMeteo(terrains, airac));
    return fichiers;
}
