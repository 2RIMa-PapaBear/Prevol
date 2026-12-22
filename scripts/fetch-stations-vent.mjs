import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const RAYON_KM = 10;
export const RAYON_PROCHE_KM = 5;
export const ECART_ALTITUDE_MAX_M = 100;
export const JOURS_RECENTS = 10;
const JEU_QUOTIDIEN = 'https://www.data.gouv.fr/api/1/datasets/donnees-climatologiques-de-base-quotidiennes/';
const JEU_STATIONS = 'https://www.data.gouv.fr/api/1/datasets/informations-sur-les-stations-meteo-france-metadonnees/';
const FT_EN_M = 0.3048;

export function distanceKm(lat1, lon1, lat2, lon2) {
    const p = Math.PI / 180;
    const h = Math.sin((lat2 - lat1) * p / 2) ** 2
        + Math.cos(lat1 * p) * Math.cos(lat2 * p) * Math.sin((lon2 - lon1) * p / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
}

export function lireCsv(texte, separateur) {
    const lignes = String(texte).split(/\r?\n/).filter(Boolean);
    const colonnes = (lignes.shift() || '').split(separateur);
    return lignes.map((l) => {
        const v = l.split(separateur);
        return Object.fromEntries(colonnes.map((c, i) => [c, (v[i] ?? '').trim()]));
    });
}

export function stationsAvecVent(lignes, depuis) {
    const stations = new Map();
    for (const l of lignes) {
        if (!l.FFM || !(l.AAAAMMJJ >= depuis)) continue;
        const id = l.NUM_POSTE.padStart(8, '0');
        stations.set(id, { id, nom: l.NOM_USUEL, lat: Number(l.LAT), lon: Number(l.LON), altM: Number(l.ALTI) });
    }
    return [...stations.values()];
}

export function stationsSixMinutes(lignes) {
    return new Set(lignes.filter(l => l.is_minutely === 'true').map(l => l.id.padStart(8, '0')));
}

export function stationDuTerrain(terrain, stations) {
    const altTerrainM = Number.isFinite(terrain.elevFt) ? terrain.elevFt * FT_EN_M : null;
    const possibles = stations
        .map(s => ({ s, km: distanceKm(terrain.lat, terrain.lon, s.lat, s.lon), dAltM: altTerrainM == null || !Number.isFinite(s.altM) ? null : Math.round(s.altM - altTerrainM) }))
        .filter(({ km, dAltM }) => km <= RAYON_PROCHE_KM || (km <= RAYON_KM && dAltM != null && Math.abs(dAltM) <= ECART_ALTITUDE_MAX_M))
        .sort((a, b) => a.km - b.km);
    if (!possibles.length) return null;
    const { s, km, dAltM } = possibles[0];
    return { id: s.id, nom: s.nom, km: Math.round(km * 10) / 10, dAltM };
}

async function telecharger(url) {
    for (let essai = 1; ; essai++) {
        try {
            const r = await fetch(url, { signal: AbortSignal.timeout(40000) });
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return Buffer.from(await r.arrayBuffer());
        } catch (e) {
            if (essai >= 3) throw new Error(`${url} : ${e.message}`);
        }
    }
}

async function parLots(liste, taille, faire) {
    const file = [...liste], sorties = [];
    await Promise.all(Array.from({ length: taille }, async () => {
        while (file.length) sorties.push(await faire(file.shift()));
    }));
    return sorties;
}

async function main() {
    const jeu = JSON.parse(await telecharger(JEU_QUOTIDIEN));
    const urls = jeu.resources.map(r => r.url).filter(u => /latest-.*Vent\.csv\.gz$/.test(u));
    if (urls.length < 90) throw new Error(`relevés quotidiens : ${urls.length} fichiers seulement`);
    const depuis = new Date(Date.now() - JOURS_RECENTS * 86400e3).toISOString().slice(0, 10).replaceAll('-', '');
    const avecVent = (await parLots(urls, 6, async u => stationsAvecVent(lireCsv(gunzipSync(await telecharger(u)).toString('utf8'), ';'), depuis))).flat();
    const meta = JSON.parse(await telecharger(JEU_STATIONS)).resources.find(r => /\.csv$/.test(r.url));
    const rapides = stationsSixMinutes(lireCsv((await telecharger(meta.url)).toString('utf8'), ','));
    const stations = avecVent.filter(s => rapides.has(s.id));
    if (stations.length < 500) throw new Error(`stations de vent : ${stations.length} seulement`);
    const terrains = JSON.parse(readFileSync('data/sia-airfields.json', 'utf8')).items
        .filter(t => Number.isFinite(t.lat) && Number.isFinite(t.lon) && !/CLOSED/i.test(t.nom));
    const trouves = terrains.map(t => [t.code, stationDuTerrain(t, stations)]).filter(([, s]) => s)
        .sort(([a], [b]) => a.localeCompare(b));
    const sortie = {
        generatedAt: new Date().toISOString().slice(0, 10),
        source: 'Météo-France, licence ouverte Etalab 2.0',
        count: trouves.length,
        terrains: Object.fromEntries(trouves),
    };
    const lignesTerrains = trouves.map(([c, s]) => `    ${JSON.stringify(c)}: ${JSON.stringify(s)}`).join(',\n');
    writeFileSync('data/stations-vent.json', JSON.stringify({ ...sortie, terrains: '@' }, null, 2).replace('"@"', `{\n${lignesTerrains}\n  }`) + '\n');
    const ids = [...new Set(trouves.map(([, s]) => s.id))].sort();
    writeFileSync('worker/stations-vent.mjs', `export const STATIONS_VENT = new Set([\n${ids.map(i => `    '${i}',`).join('\n')}\n]);\n`);
    console.log(`${stations.length} stations de vent, ${trouves.length} terrains rattachés, ${ids.length} stations utiles`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
