// Météo en direct des pages « Météo de l'aérodrome » (meteo/LFxx) : METAR et TAF lus par le relais, décodés
// en clair, puis vent de face et de travers sur chaque piste. Sans station sur le terrain, la plus proche.
import { config } from './config.js';
import { initialBearingDeg } from './geo.js';
import {
    decoderMetar, stationLaPlusProche, pistesPourVent, ventTexte, ageTexte, pointCardinal,
} from './meteo-terrain-core.js';

const echapper = (t) => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const bloc = document.getElementById('meteo-direct');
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
    const d = decoderMetar(metar);
    const ailleurs = d.station !== icao;
    const visi = d.visiM == null ? null : (d.visiM >= 10000 ? '10 km ou plus' : `${d.visiM} m`);
    const ciel = d.cavok ? 'CAVOK (rien sous 5 000 ft, pas de cumulonimbus)' : (d.nuages || 'aucun nuage significatif');
    const pistes = pistesPourVent(extremites, d.vent);
    const lignesPistes = pistes.map((p, i) => {
        const face = p.face >= 0 ? `${p.face} kt de face` : `${-p.face} kt arrière`;
        const trav = p.travers ? `${p.travers} kt de ${p.cote}` : 'nul';
        return `<tr${i === 0 ? ' class="mt-conseil"' : ''}><td>${echapper(p.id)}</td><td>${face}</td><td>${trav}</td></tr>`;
    }).join('');
    const ou = ailleurs
        ? `<p class="mt-note">Pas de METAR publié sur ce terrain : voici celui de <strong>${echapper(d.station)}</strong>, à ${distance} NM au ${pointCardinal(initialBearingDeg(lat, lon, d.lat, d.lon))}. Le vent et les nuages peuvent y être différents.</p>`
        : '';
    bloc.innerHTML = `
        <h2>Météo en ce moment</h2>
        ${ou}
        <p class="mt-brut"><code>${echapper(d.brut)}</code><span>Observé ${ageTexte(d.obs)}</span></p>
        <table class="gd-t mt-t">
            ${ligne('Vent', ventTexte(d.vent))}
            ${ligne('Visibilité', visi)}
            ${ligne('Nuages', ciel)}
            ${ligne('Plafond', d.plafondFt != null ? `${d.plafondFt} ft` : (d.cavok || d.nuages == null ? 'aucun' : 'aucun (pas de couche fragmentée)'))}
            ${ligne('Température / rosée', d.temp != null ? `${d.temp} °C / ${d.rosee ?? '?'} °C` : null)}
            ${ligne('QNH', d.qnh != null ? `${d.qnh} hPa` : null)}
        </table>
        ${lignesPistes && !ailleurs ? `<h3>Vent sur les pistes</h3>
        <p class="mt-note">Calcul avec ${d.vent.rafale ? 'la rafale' : 'le vent moyen'} du METAR, en degrés vrais. La première ligne a le plus de vent de face.</p>
        <table class="gd-t mt-t"><tr><th>Piste</th><th>Face / arrière</th><th>Travers</th></tr>${lignesPistes}</table>` : ''}
        ${taf ? `<h3>TAF de ${echapper(d.station)}</h3><p class="mt-brut"><code>${echapper(taf)}</code></p>`
              : `<p class="mt-note">Pas de TAF publié pour ${echapper(d.station)} en ce moment.</p>`}
        <p class="mt-note">Source : AviationWeather.gov (NOAA). Information indicative : le briefing officiel reste à consulter avant le vol.</p>`;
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
        bloc.innerHTML = `<h2>Météo en ce moment</h2><p class="mt-note">Le METAR n'a pas pu être chargé. <a href="/?icao=${encodeURIComponent(icao)}">Ouvrir ${echapper(icao)} dans Prévol</a> pour réessayer.</p>`;
    }
}

if (bloc) {
    charger();
    setInterval(() => { if (!document.hidden) charger(); }, 5 * 60 * 1000);
}
