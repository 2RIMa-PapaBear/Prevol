// ARCHIVE — relais désactivé le 25/10/2026 (déploiement Google archivé, URL /exec en 404).
// Remplacé par le Worker Cloudflare meteo-relais. NE PAS redéployer en l'état :
// le contrôle d'hôte par regex se contourne (https://aviationweather.gov:@autre-site/)
// et le TTL est choisi par l'appelant (cf. docs/rapport-audit-2026-10-25.md, S2).
const DEFAULT_TTL_SEC = 180;
const MIN_TTL_SEC = 30;
const MAX_TTL_SEC = 3600;
const MAX_CACHEABLE_CHARS = 90000;
const ALLOWED_HOSTS = ['aviationweather.gov'];

function doGet(e) {
    const url = String(e.parameter.url || '').trim();
    const hostMatch = url.match(/^https?:\/\/([^\/?#:]+)/i);
    const host = (hostMatch ? hostMatch[1] : '').toLowerCase();
    const allowed = ALLOWED_HOSTS.some(h => host === h || host.endsWith('.' + h));
    if (!hostMatch || !allowed) {
        return ContentService.createTextOutput(
            'PROXY_ERROR: paramètre url manquant, invalide ou hôte non autorisé');
    }
    let ttl = DEFAULT_TTL_SEC;
    const reqTtl = parseInt(e.parameter.ttl, 10);
    if (!isNaN(reqTtl)) ttl = Math.min(MAX_TTL_SEC, Math.max(MIN_TTL_SEC, reqTtl));

    const key = 'wx:' + Utilities.base64EncodeWebSafe(
        Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, url)).substring(0, 40);

    const cache = CacheService.getScriptCache();
    const hit = cache.get(key);
    if (hit !== null) return ContentService.createTextOutput(hit);

    let body;
    try {
        const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
        const code = res.getResponseCode();
        body = res.getContentText();
        if (code !== 200 && code !== 204) {
            return ContentService.createTextOutput(
                'PROXY_ERROR: HTTP ' + code + ' — ' + body.substring(0, 200));
        }
    } catch (err) {
        return ContentService.createTextOutput('PROXY_ERROR: ' + err);
    }

    const looksHtml = body.trim().startsWith('<');
    if (!looksHtml && body.length <= MAX_CACHEABLE_CHARS) {
        try { cache.put(key, body, ttl); } catch (err) {  }
    }
    return ContentService.createTextOutput(body);
}
