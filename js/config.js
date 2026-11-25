export const config = {
    PROXY_URL: 'https://meteo-relais.papabear56.workers.dev',
    NOTAM_RELAY_URL: 'https://meteo-relais.papabear56.workers.dev/notam',
    OPENAIP_API_KEY: '',
    CORS_PROXY_KEY: '',
};
export async function applyLocalOverride() {
    try {
        const canalTest = typeof location !== 'undefined' && location.pathname.startsWith('/test/');
        const m = await import(canalTest ? '/js/config.local.js' : './config.local.js');
        if (m.PROXY_URL) config.PROXY_URL = m.PROXY_URL;
        if (m.OPENAIP_API_KEY) config.OPENAIP_API_KEY = m.OPENAIP_API_KEY;
        if (m.CORS_PROXY_KEY) config.CORS_PROXY_KEY = m.CORS_PROXY_KEY;
        if (m.NOTAM_RELAY_LOCAL) config.NOTAM_RELAY_URL = m.NOTAM_RELAY_LOCAL;
        if (m.AZBA_RELAY_LOCAL) config.AZBA_RELAY_URL = m.AZBA_RELAY_LOCAL;
    } catch {  }
}
