const URL_JETON = 'https://portail-api.meteofrance.fr/token';
export const DELAI_MS = 8000;

let jeton = null;
export function oublierJeton() { jeton = null; }

async function obtenirJeton(env, maintenant) {
    if (jeton && maintenant < jeton.expire) return jeton.valeur;
    const r = await fetch(URL_JETON, {
        method: 'POST',
        headers: { Authorization: 'Basic ' + env.METEOFRANCE_APPLICATION_ID.trim(), 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=client_credentials',
        signal: AbortSignal.timeout(DELAI_MS),
    });
    if (!r.ok) throw new Error(`jeton HTTP ${r.status}`);
    const j = await r.json();
    if (!j.access_token) throw new Error('jeton absent');
    jeton = { valeur: j.access_token, expire: maintenant + Math.max(60, (Number(j.expires_in) || 3600) - 120) * 1000 };
    return jeton.valeur;
}

export async function appelerMeteoFrance(url, env, accept, delaiMs = DELAI_MS) {
    for (let essai = 1; ; essai++) {
        const valeur = await obtenirJeton(env, Date.now());
        const r = await fetch(url, {
            headers: { Authorization: 'Bearer ' + valeur, Accept: accept },
            signal: AbortSignal.timeout(delaiMs),
        });
        if (r.status !== 401 || essai > 1) return r;
        oublierJeton();
    }
}
