export const SITE = 'https://papabear56.pages-perso.free.fr/';

export const INDEXNOW_KEY = '0e1ec4c08714a3ac84cd140282ddb605';

export const PAGES = [
    { file: 'index.html', loc: SITE, changefreq: 'daily', priority: '0.9' },
    { file: 'accueil.html', loc: `${SITE}accueil.html`, changefreq: 'weekly', priority: '1.0' },
    { file: 'guide-metar.html', loc: `${SITE}guide-metar.html`, changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-taf.html', loc: `${SITE}guide-taf.html`, changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-fenetre-vfr.html', loc: `${SITE}guide-fenetre-vfr.html`, changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-log-de-nav.html', loc: `${SITE}guide-log-de-nav.html`, changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-carburant-vfr.html', loc: `${SITE}guide-carburant-vfr.html`, changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-carte-vac.html', loc: `${SITE}guide-carte-vac.html`, changefreq: 'monthly', priority: '0.7' },
    { file: 'notice-fr.html', loc: `${SITE}notice-fr.html`, changefreq: 'monthly', priority: '0.5' },
    { file: 'notice-en.html', loc: `${SITE}notice-en.html`, changefreq: 'monthly', priority: '0.4' },
    { file: 'mentions-legales.html', loc: `${SITE}mentions-legales.html`, changefreq: 'yearly', priority: '0.2' },
    { file: 'confidentialite.html', loc: `${SITE}confidentialite.html`, changefreq: 'yearly', priority: '0.2' },
];

export const ROBOTS_TEST = 'noindex, nofollow';

export function noindexCanalTest(html) {
    const balise = `<meta name="robots" content="${ROBOTS_TEST}">`;
    const re = /<meta\s+name=["']robots["'][^>]*>/gi;
    if (re.test(html)) return html.replace(re, balise);
    return html.replace(/<head([^>]*)>/i, `<head$1>\n    ${balise}`);
}
