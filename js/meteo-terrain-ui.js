// Météo en direct des pages « Météo de l'aérodrome » (meteo/LFxx) : METAR et TAF lus par le relais, décodés
// en clair, puis vent de face et de travers sur chaque piste. Sans station sur le terrain, la plus proche.
import { config } from './config.js';
import { initialBearingDeg } from './geo.js';
import {
    decoderMetar, stationLaPlusProche, pistesPourVent, ventTexte, ageTexte, pointCardinal,
} from './meteo-terrain-core.js';

const echapper = (v) => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const bloc = document.getElementById('meteo-direct');
const EN = document.documentElement.lang === 'en';
const LANGUE = EN ? 'en' : 'fr';
const t = (fr, en) => EN ? en : fr;
const AWC = 'https://aviationweather.gov/api/data/';

async function lire(chemin, type) {
    const url = `${config.PROXY_URL}?url=${encodeURIComponent(AWC + chemin)}&ttl=120`;
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const txt = await res.text();
    if (type !== 'json') return txt.trim();
    return txt.trim() ? JSON.parse(txt) : [];
}

const ligne = (libelle, valeur) => valeur == null || valeur === '' ? ''
    : `<tr><th scope="row">${libelle}</th><td>${valeur}</td></tr>`;

function rendre({ icao, metar, distance, taf, extremites, lat, lon }) {
    const d = decoderMetar(metar, LANGUE);
    const ailleurs = d.station !== icao;
    const visi = d.visiM == null ? null : (d.visiM >= 10000 ? t('10 km ou plus', '10 km or more') : `${d.visiM} m`);
    const ciel = d.cavok ? t('CAVOK (rien sous 5 000 ft, pas de cumulonimbus)', 'CAVOK (nothing below 5,000 ft, no cumulonimbus)') : (d.nuages || (d.plafondInconnu ? t('non mesurés', 'not measured') : t('aucun nuage significatif', 'no significant cloud')));
    const pistes = pistesPourVent(extremites, d.vent);
    const lignesPistes = pistes.map((p, i) => {
        const face = p.face >= 0 ? `${p.face} kt ${t('de face', 'headwind')}` : `${-p.face} kt ${t('arrière', 'tailwind')}`;
        const trav = p.travers ? `${p.travers} kt ${t(`de ${p.cote}`, `from the ${p.cote === 'droite' ? 'right' : 'left'}`)}` : t('nul', 'none');
        return `<tr${i === 0 ? ' class="mt-conseil"' : ''}><td>${echapper(p.id)}</td><td>${face}</td><td>${trav}</td></tr>`;
    }).join('');
    const ou = ailleurs
        ? `<p class="mt-note">${t('Pas de METAR publié sur ce terrain : voici celui de', 'No METAR is published for this airfield: here is the one from')} <strong>${echapper(d.station)}</strong>, ${t('à ', '')}${distance} NM ${t('au', 'to the')} ${pointCardinal(initialBearingDeg(lat, lon, d.lat, d.lon), LANGUE)}. ${t('Le vent et les nuages peuvent y être différents.', 'Wind and cloud may be different there.')}</p>`
        : '';
    bloc.innerHTML = `
        <h2>${t('Météo en ce moment', 'Current weather')}</h2>
        ${ou}
        <p class="mt-brut"><code>${echapper(d.brut)}</code><span>${t('Observé', 'Observed')} ${ageTexte(d.obs, Date.now(), LANGUE)}</span></p>
        <table class="gd-t mt-t">
            ${ligne(t('Vent', 'Wind'), ventTexte(d.vent, LANGUE))}
            ${ligne(t('Visibilité', 'Visibility'), visi)}
            ${ligne(t('Nuages', 'Cloud'), ciel)}
            ${ligne(t('Plafond', 'Ceiling'), d.plafondFt != null ? `${d.plafondFt} ft` : d.plafondInconnu ? t('non mesuré', 'not measured') : (d.cavok || d.nuages == null ? t('aucun', 'none') : t('aucun (pas de couche fragmentée)', 'none (no broken layer)')))}
            ${ligne(t('Température / rosée', 'Temperature / dew point'), d.temp != null ? `${d.temp} °C / ${d.rosee ?? '?'} °C` : null)}
            ${ligne('QNH', d.qnh != null ? `${d.qnh} hPa` : null)}
        </table>
        ${lignesPistes && !ailleurs ? `<h3>${t('Vent sur les pistes', 'Wind on the runways')}</h3>
        <p class="mt-note">${EN ? `Worked out with the ${d.vent.rafale ? 'gust' : 'mean wind'} of the METAR, in degrees true. The first row has the most headwind.` : `Calcul avec ${d.vent.rafale ? 'la rafale' : 'le vent moyen'} du METAR, en degrés vrais. La première ligne a le plus de vent de face.`}</p>
        <table class="gd-t mt-t"><tr>${t('<th>Piste</th><th>Face / arrière</th><th>Travers</th>', '<th>Runway</th><th>Head / tail</th><th>Crosswind</th>')}</tr>${lignesPistes}</table>` : ''}
        ${taf ? `<h3>${t('TAF de', 'TAF for')} ${echapper(d.station)}</h3><p class="mt-brut"><code>${echapper(taf)}</code></p>`
              : `<p class="mt-note">${EN ? `No TAF published for ${echapper(d.station)} at the moment.` : `Pas de TAF publié pour ${echapper(d.station)} en ce moment.`}</p>`}
        <p class="mt-note">${t('Source : AviationWeather.gov (NOAA). Information indicative : le briefing officiel reste à consulter avant le vol.', 'Source: AviationWeather.gov (NOAA). For information only: read the official briefing before the flight.')}</p>`;
}

async function charger() {
    const { icao } = bloc.dataset;
    const lat = +bloc.dataset.lat, lon = +bloc.dataset.lon;
    const extremites = JSON.parse(bloc.dataset.pistes || '[]');
    try {
        let metars = await lire(`metar?ids=${icao}&format=json`, 'json');
        let metar = metars.find(m => m.icaoId === icao), distance = 0;
        if (!metar) {
            const bbox = [lat - 0.8, lon - 1.2, lat + 0.8, lon + 1.2].map(v => v.toFixed(2)).join(',');
            metars = await lire(`metar?bbox=${bbox}&format=json`, 'json');
            const proche = stationLaPlusProche(lat, lon, metars);
            if (!proche) throw new Error('aucune station');
            metar = proche.metar; distance = proche.distanceNm;
        }
        let taf = '';
        try { taf = (await lire(`taf?ids=${metar.icaoId}&format=raw`, 'text')).split('\n').map(l => l.trim()).filter(Boolean).join('\n'); } catch { }
        rendre({ icao, metar, distance, taf, extremites, lat, lon });
    } catch {
        bloc.innerHTML = `<h2>${t('Météo en ce moment', 'Current weather')}</h2><p class="mt-note">${t("Le METAR n'a pas pu être chargé.", 'The METAR could not be loaded.')} <a href="/?icao=${encodeURIComponent(icao)}">${t(`Ouvrir ${echapper(icao)} dans Prévol`, `Open ${echapper(icao)} in Prévol`)}</a> ${t('pour réessayer', 'to try again')}.</p>`;
    }
}

if (bloc) {
    charger();
    setInterval(() => { if (!document.hidden) charger(); }, 5 * 60 * 1000);
}
