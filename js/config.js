export const config = {
    PROXY_URL: 'https://meteo-relais.papabear56.workers.dev',
    NOTAM_RELAY_URL: 'https://meteo-relais.papabear56.workers.dev/notam',
    OPENAIP_API_KEY: '',
    CORS_PROXY_KEY: '',
};
// Surcharge locale (js/config.local.js, gitignoré : relais local, clé du poste de développement) : chargée
// sur le poste du développeur seulement. En ligne, jamais, même si le fichier y était déposé : il l'a été
// en prod du 18/10 au 27/11/2026, clé openAIP comprise, pour servir le canal test.
// « prevol.localhost » simule la prod : pas de surcharge.
export function chargeConfigLocale(hostname) {
    return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(String(hostname || ''));
}
export async function applyLocalOverride() {
    if (typeof location === 'undefined' || !chargeConfigLocale(location.hostname)) return;
    try {
        const m = await import('./config.local.js');
        if (m.PROXY_URL) config.PROXY_URL = m.PROXY_URL;
        if (m.OPENAIP_API_KEY) config.OPENAIP_API_KEY = m.OPENAIP_API_KEY;
        if (m.CORS_PROXY_KEY) config.CORS_PROXY_KEY = m.CORS_PROXY_KEY;
        if (m.NOTAM_RELAY_LOCAL) config.NOTAM_RELAY_URL = m.NOTAM_RELAY_LOCAL;
        if (m.AZBA_RELAY_LOCAL) config.AZBA_RELAY_URL = m.AZBA_RELAY_LOCAL;
    } catch {  }
}
