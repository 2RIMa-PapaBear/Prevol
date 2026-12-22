import { appelerMeteoFrance } from './meteofrance.mjs';

const URL_AROME = 'https://public-api.meteofrance.fr/public/arome/1.0/wcs/MF-NWP-HIGHRES-AROME-0025-FRANCE-WCS/GetCoverage';
const ETAGES = { bas: 'LOW_CLOUD_COVER', moyen: 'MEDIUM_CLOUD_COVER', haut: 'HIGH_CLOUD_COVER' };
const ZONE = ['lat(41,51.5)', 'long(-6,10)'];
const HEURE_MS = 3600e3;
const CYCLE_MS = 3 * HEURE_MS;
const MISE_A_DISPO_MS = 2 * HEURE_MS;
const CALCULS_ESSAYES = 3;
const HORIZON_MS = 12 * HEURE_MS;
const RECUL_MS = 4 * HEURE_MS;
const TAILLE_MAX = 2e6;
const DELAI_CHAMP_MS = 12000;
export const TTL_NUAGES_SEC = 1800;
export const TTL_NUAGES_ECHEC_SEC = 60;

export function lireHeure(texte, maintenant) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}Z$/.test(texte || '')) return null;
    const ms = Date.parse(texte.replace('Z', ':00:00Z'));
    return ms >= maintenant - RECUL_MS && ms <= maintenant + HORIZON_MS + HEURE_MS ? ms : null;
}

export function calculsAEssayer(echeanceMs, maintenant) {
    const dernier = Math.floor((maintenant - MISE_A_DISPO_MS) / CYCLE_MS) * CYCLE_MS;
    return Array.from({ length: CALCULS_ESSAYES }, (_, i) => dernier - i * CYCLE_MS)
        .filter(ms => echeanceMs - ms >= HEURE_MS);
}

export function urlNuages(etage, calculMs, echeanceMs) {
    const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
    const p = new URLSearchParams({
        service: 'WCS', version: '2.0.1',
        coverageid: `${ETAGES[etage]}__GROUND_OR_WATER_SURFACE___${iso(calculMs).replaceAll(':', '.')}`,
        format: 'application/wmo-grib',
    });
    for (const s of [`time(${iso(echeanceMs)})`, ...ZONE]) p.append('subset', s);
    return `${URL_AROME}?${p}`;
}

const estGrib = (octets) => octets.length > 16 && octets.length <= TAILLE_MAX && String.fromCharCode(...octets.subarray(0, 4)) === 'GRIB';

async function telecharger(etage, echeanceMs, env, maintenant) {
    for (const calcul of calculsAEssayer(echeanceMs, maintenant)) {
        const r = await appelerMeteoFrance(urlNuages(etage, calcul, echeanceMs), env, '*/*', DELAI_CHAMP_MS);
        if (r.status === 400 || r.status === 404) continue;
        if (!r.ok) throw new Error(`AROME HTTP ${r.status}`);
        const octets = new Uint8Array(await r.arrayBuffer());
        if (!estGrib(octets)) throw new Error('reponse AROME illisible');
        return octets;
    }
    throw new Error('aucun calcul AROME pour cette heure');
}

const JSON_TYPE = 'application/json';
const erreur = (status, error) => ({ status, corps: JSON.stringify({ error }), type: JSON_TYPE });

export async function nuagesArome(params, env, ctx, maintenant = Date.now()) {
    const etage = params.get('etage');
    const echeanceMs = lireHeure(params.get('heure'), maintenant);
    if (!Object.hasOwn(ETAGES, etage) || echeanceMs == null) return erreur(400, 'etage ou heure hors liste');
    if (!env.METEOFRANCE_APPLICATION_ID) return erreur(503, 'identifiant Meteo-France absent du relais');
    const cle = new Request(`https://cache.prevol/nuages/${etage}/${echeanceMs}`);
    const enCache = await caches.default.match(cle);
    if (enCache) {
        const type = enCache.headers.get('Content-Type');
        return { status: type === JSON_TYPE ? 502 : 200, corps: await enCache.arrayBuffer(), type };
    }
    let sortie, ttl = TTL_NUAGES_SEC;
    try {
        sortie = { status: 200, corps: await telecharger(etage, echeanceMs, env, maintenant), type: 'application/octet-stream' };
    } catch (e) {
        ttl = TTL_NUAGES_ECHEC_SEC;
        sortie = erreur(502, String(e?.message || 'erreur amont').slice(0, 120));
    }
    ctx.waitUntil(caches.default.put(cle, new Response(sortie.corps, {
        headers: { 'Content-Type': sortie.type, 'Cache-Control': `public, max-age=${ttl}` },
    })));
    return sortie;
}
