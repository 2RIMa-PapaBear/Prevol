export const HOTE_DONNEES = 'https://data.prevol-vfr.fr';
const SITES_CLOUDFLARE = /^(?:(?:www|test)\.)?prevol-vfr\.fr$|^(?:[a-z0-9-]+\.)?prevol-vfr\.pages\.dev$/i;

export function urlDonneesLourdes(path, lieu) {
    const chemin = String(path).replace(/^\//, '');
    if (lieu && SITES_CLOUDFLARE.test(lieu.hostname)) return `${HOTE_DONNEES}/${chemin}`;
    if (lieu && /^\/test(\/|$)/.test(lieu.pathname)) return `${HOTE_DONNEES}/${chemin}`;
    return path;
}

export function bigDataUrl(path) {
    return urlDonneesLourdes(path, typeof location !== 'undefined' ? location : null);
}
