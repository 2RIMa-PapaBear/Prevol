import { STATIONS_VENT } from './stations-vent.mjs';
import { appelerMeteoFrance } from './meteofrance.mjs';

const URL_OBS = 'https://public-api.meteofrance.fr/public/DPObs/v2/station/infrahoraire-6m';
const MS_EN_KT = 3600 / 1852;
export const TTL_VENT_SEC = 300;
export const TTL_VENT_ECHEC_SEC = 60;

const nombre = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function lireObservation(donnees) {
    const liste = (Array.isArray(donnees) ? donnees : donnees?.features ?? [donnees])
        .map(o => o?.properties ?? o)
        .filter(o => Number.isFinite(Date.parse(o?.validity_time)) && nombre(o.ff) != null)
        .sort((a, b) => Date.parse(b.validity_time) - Date.parse(a.validity_time));
    if (!liste.length) return null;
    const o = liste[0];
    const kt = Math.round(nombre(o.ff) * MS_EN_KT);
    const rafale = nombre(o.raf10);
    return {
        obs: new Date(Date.parse(o.validity_time)).toISOString(),
        dir: kt === 0 ? null : nombre(o.dd),
        kt,
        gustKt: rafale == null ? null : Math.round(rafale * MS_EN_KT),
    };
}

async function interroger(station, env) {
    const r = await appelerMeteoFrance(`${URL_OBS}?id_station=${station}&format=json`, env, 'application/json');
    if (!r.ok) throw new Error(`observation HTTP ${r.status}`);
    return lireObservation(await r.json());
}

export async function ventMesure(station, env, ctx) {
    if (!STATIONS_VENT.has(station)) return { status: 400, corps: { error: 'station inconnue' } };
    if (!env.METEOFRANCE_APPLICATION_ID) return { status: 503, corps: { error: 'identifiant Meteo-France absent du relais' } };
    const cle = new Request(`https://cache.prevol/vent/${station}`);
    const enCache = await caches.default.match(cle);
    if (enCache) return await enCache.json();
    let sortie, ttl = TTL_VENT_SEC;
    try {
        const vent = await interroger(station, env);
        sortie = vent ? { status: 200, corps: { station, ...vent } } : { status: 404, corps: { error: 'vent non mesure' } };
    } catch (e) {
        ttl = TTL_VENT_ECHEC_SEC;
        sortie = { status: 502, corps: { error: String(e?.message || 'erreur amont').slice(0, 120) } };
    }
    ctx.waitUntil(caches.default.put(cle, new Response(JSON.stringify(sortie), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` },
    })));
    return sortie;
}
