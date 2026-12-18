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
            .map(({ o, d }) => ({ code: o.code, nom: o.nom, nm: Math.round(d), vers: pointCardinal(initialBearingDeg(t.lat, t.lon, o.lat, o.lon)) }));
    }
    return { terrains, airac: aerodromes.airac };
}

const coord = (v, pos, neg) => `${Math.abs(v).toFixed(4).replace('.', ',')}° ${v >= 0 ? pos : neg}`;
const nombre = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');

function entete({ titre, description, canonique, jsonLd }) {
    return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#F4EEDB">
<title>${echapper(titre)}</title>
<meta name="description" content="${echapper(description)}">
<meta name="robots" content="index, follow">
<link rel="canonical" href="${canonique}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Prévol">
<meta property="og:title" content="${echapper(titre.replace(/ \| Prévol$/, ''))}">
<meta property="og:description" content="${echapper(description)}">
<meta property="og:url" content="${canonique}">
<meta property="og:locale" content="fr_FR">
<meta property="og:image" content="${SITE}og-image.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" type="image/x-icon">
<link rel="preload" href="/fonts/DMSans-300-700-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/fonts.css?v=1.0">
<link rel="stylesheet" href="/css/chart.css?v=1.376">
<link rel="stylesheet" href="/css/pages.css?v=1.0">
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
<a class="saut" href="#contenu">Aller au contenu</a>
<header class="tete">
    <div class="cadre">
        <a class="marque" href="/accueil"><img src="/icon.svg" width="32" height="32" alt="">Prévol</a>
        <nav aria-label="Navigation principale">
            <a href="/accueil#fonctions">Fonctions</a>
            <a href="/accueil#guides">Guides</a>
            <a href="/meteo/" class="courant">Météo</a>
            <a class="bouton" href="/">Ouvrir l'application</a>
        </nav>
    </div>
</header>
`;
}

const PIED = `
<footer class="pied">
    <div class="cadre">
        <p class="signature">© 2026 PapaBear, Prévol</p>
        <p>Sources&nbsp;: SIA (données AIRAC, Licence Ouverte Etalab 2.0), AviationWeather.gov (NOAA)</p>
        <p><a href="/mentions-legales">Mentions légales</a> &nbsp;|&nbsp; <a href="/confidentialite">Politique de confidentialité</a></p>
        <p class="avertissement">Avertissement&nbsp;: ces informations sont fournies à titre indicatif et ne remplacent ni le briefing officiel, ni la carte VAC en vigueur, ni le jugement du commandant de bord.</p>
    </div>
</footer>
</body>
</html>
`;

export function pageTerrain(t, airac) {
    const url = `${SITE}meteo/${t.code}`;
    const listePistes = t.pistes.map(p => p.nom).join(', ');
    const titre = `Météo ${t.code} ${t.nom} : METAR et TAF | Prévol`;
    const description = `METAR et TAF de ${t.nom} (${t.code}) en direct et en clair, avec le vent de face et de travers sur ${t.pistes.length > 1 ? 'chaque piste' : 'la piste'}${listePistes ? ` (${listePistes})` : ''}. Altitude ${t.elevFt} ft, fréquences et terrains voisins.`;
    const extremites = t.pistes.flatMap(p => p.extremites);
    const jsonLd = [
        {
            '@context': 'https://schema.org', '@type': 'Airport', name: t.nom, icaoCode: t.code, url,
            geo: { '@type': 'GeoCoordinates', latitude: t.lat, longitude: t.lon, elevation: `${t.elevFt} ft` },
        },
        {
            '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Prévol', item: `${SITE}accueil` },
                { '@type': 'ListItem', position: 2, name: 'Météo des aérodromes', item: `${SITE}meteo/` },
                { '@type': 'ListItem', position: 3, name: `${t.code} ${t.nom}` },
            ],
        },
    ];
    const tabPistes = t.pistes.length ? `
        <h2>Pistes</h2>
        <table class="gd-t">
            <tr><th>Piste</th><th>Dimensions</th><th>Revêtement</th><th>Orientation vraie</th></tr>
            ${t.pistes.map(p => `<tr><td>${echapper(p.nom)}</td><td>${nombre(p.long)} × ${p.larg} m</td><td>${echapper(p.surf || 'non publié')}</td><td>${Math.round(p.brg)}° / ${Math.round((p.brg + 180) % 360)}°</td></tr>`).join('\n            ')}
        </table>` : '';
    const tabFreq = t.frequences.length ? `
        <h2>Fréquences</h2>
        <table class="gd-t">
            <tr><th>Service</th><th>Fréquence</th><th>Organisme</th></tr>
            ${t.frequences.map(f => `<tr><td>${f.type}</td><td>${f.freq}</td><td>${echapper(f.nom)}</td></tr>`).join('\n            ')}
        </table>` : '';
    const infos = [
        `Altitude du terrain&nbsp;: ${t.elevFt} ft`,
        `Coordonnées&nbsp;: ${coord(t.lat, 'N', 'S')}, ${coord(t.lon, 'E', 'O')}`,
        t.statut ? `Statut&nbsp;: aérodrome ${t.statut}` : null,
        t.vac ? `Carte VAC du SIA&nbsp;: consultable dans Prévol (cycle AIRAC du ${airac.split('-').reverse().join('/')})` : null,
    ].filter(Boolean);
    return entete({ titre, description, canonique: url, jsonLd }) + `<div class="acc-page" id="contenu" role="main">

    <div class="gd-hero">
        <nav class="ariane" aria-label="Fil d'Ariane"><a href="/accueil">Prévol</a><span aria-hidden="true">/</span><a href="/meteo/">Météo des aérodromes</a><span aria-hidden="true">/</span><span aria-current="page">${t.code}</span></nav>
        <h1>Météo ${t.code} ${echapper(t.nom)}</h1>
        <p>Le dernier METAR et le TAF de ${echapper(t.nom)}, traduits en clair, avec le vent de face et de travers calculé sur ${t.pistes.length > 1 ? 'chaque piste' : 'la piste'}. La page se met à jour toute seule toutes les 5 minutes.</p>
    </div>

    <div class="gd-body">
        <section id="meteo-direct" aria-live="polite" data-icao="${t.code}" data-lat="${t.lat}" data-lon="${t.lon}" data-pistes='${echapper(JSON.stringify(extremites))}'>
            <h2>Météo en ce moment</h2>
            <p class="mt-note">Chargement du METAR et du TAF…</p>
            <noscript><p>Activez JavaScript pour voir le METAR et le TAF en direct.</p></noscript>
        </section>
${tabPistes}
${tabFreq}
        <h2>Le terrain</h2>
        <ul>
            ${infos.map(i => `<li>${i}</li>`).join('\n            ')}
        </ul>

        <h2>Terrains voisins</h2>
        <ul class="mt-voisins">
            ${t.voisins.map(v => `<li><a href="/meteo/${v.code}">${v.code} ${echapper(v.nom)}</a>, ${v.nm} NM au ${v.vers}</li>`).join('\n            ')}
        </ul>

        <h2>Pour lire ces messages</h2>
        <ul class="liens-guides">
            <li><a href="/guide-metar"><strong>Comment lire un METAR</strong><span>Vent, visibilité, nuages, QNH&nbsp;: le message décodé groupe par groupe.</span></a></li>
            <li><a href="/guide-taf"><strong>Comment décoder un TAF</strong><span>FM, BECMG, TEMPO, PROB30&nbsp;: les groupes qui disent où va la météo.</span></a></li>
            <li><a href="/guide-vent-traversier"><strong>Calculer le vent traversier</strong><span>La formule, la règle de l'horloge et les rafales.</span></a></li>
        </ul>
    </div>

    <section class="fiche-finale">
        <div>
            <h2>Préparer un vol vers ${t.code}</h2>
            <p>Dans Prévol, le terrain s'ouvre avec son TAF en graphique, le GO/NO-GO météo, la carte VAC et les NOTAM. Gratuit, sans compte.</p>
        </div>
        <a class="bouton" href="/?icao=${t.code}">Ouvrir ${t.code} dans Prévol</a>
    </section>

</div>
<script type="module" src="/js/meteo-terrain-ui.js"></script>
` + PIED;
}

export function pageIndex(terrains) {
    const url = `${SITE}meteo/`;
    const titre = 'Météo des aérodromes français : METAR et TAF en clair | Prévol';
    const description = `METAR, TAF et vent de piste en direct pour ${terrains.length} aérodromes VFR français, décodés en clair à partir des données publiées.`;
    const parNom = [...terrains].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    const jsonLd = [{
        '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Prévol', item: `${SITE}accueil` },
            { '@type': 'ListItem', position: 2, name: 'Météo des aérodromes' },
        ],
    }];
    return entete({ titre, description, canonique: url, jsonLd }) + `<div class="acc-page" id="contenu" role="main">

    <div class="gd-hero">
        <nav class="ariane" aria-label="Fil d'Ariane"><a href="/accueil">Prévol</a><span aria-hidden="true">/</span><span aria-current="page">Météo des aérodromes</span></nav>
        <h1>Météo des aérodromes français</h1>
        <p>Le METAR et le TAF de ${terrains.length} terrains VFR, traduits en clair, avec le vent de face et de travers sur chaque piste. Quand un terrain n'a pas de station, la page affiche la plus proche.</p>
    </div>

    <div class="gd-body">
        <label for="mt-recherche" class="mt-note">Rechercher un terrain par code OACI ou par nom de ville</label>
        <input id="mt-recherche" class="mt-recherche" type="search" placeholder="LFRN, Rennes, Lyon…" autocomplete="off" spellcheck="false">
        <p class="mt-note" id="mt-compte" aria-live="polite">${terrains.length} terrains</p>
        <ul class="mt-index" id="mt-liste">
            ${parNom.map(t => `<li data-q="${echapper(normaliser(`${t.code} ${t.nom}`))}"><a href="/meteo/${t.code}">${echapper(t.nom)}</a> <small>${t.code}</small></li>`).join('\n            ')}
        </ul>
        <p class="mt-aucun" id="mt-aucun" hidden>Aucun terrain ne correspond.</p>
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
        compte.textContent = n + (n > 1 ? ' terrains' : ' terrain');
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
` + PIED;
}

export function sitemapMeteo(terrains, lastmod) {
    const urls = [`${SITE}meteo/`, ...terrains.map(t => `${SITE}meteo/${t.code}`)];
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url>\n    <loc>${u}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>hourly</changefreq>\n    <priority>0.6</priority>\n  </url>`).join('\n')}\n</urlset>\n`;
}

// Fichiers à écrire dans le site construit : chemin relatif → contenu.
export function genererPagesMeteo(root) {
    const { terrains, airac } = chargerTerrains(root);
    const fichiers = new Map();
    for (const t of terrains) fichiers.set(`meteo/${t.code}.html`, pageTerrain(t, airac));
    fichiers.set('meteo/index.html', pageIndex(terrains));
    fichiers.set('sitemap-meteo.xml', sitemapMeteo(terrains, airac));
    return fichiers;
}
