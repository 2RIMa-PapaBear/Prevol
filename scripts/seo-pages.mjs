export const SITE = 'https://prevol-vfr.fr/';
export const CANAL_TEST_FREE = 'https://papabear56.pages-perso.free.fr/test/';

export const adresse = (file) => SITE + (file === 'index.html' ? '' : file.replace(/\.html$/, ''));

export const INDEXNOW_KEY = '0e1ec4c08714a3ac84cd140282ddb605';

export const PAGES = [
    { file: 'index.html', loc: adresse('index.html'), changefreq: 'daily', priority: '0.9' },
    { file: 'accueil.html', loc: adresse('accueil.html'), changefreq: 'weekly', priority: '1.0' },
    { file: 'guide-metar.html', loc: adresse('guide-metar.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-taf.html', loc: adresse('guide-taf.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-fenetre-vfr.html', loc: adresse('guide-fenetre-vfr.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-log-de-nav.html', loc: adresse('guide-log-de-nav.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-carburant-vfr.html', loc: adresse('guide-carburant-vfr.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-carte-vac.html', loc: adresse('guide-carte-vac.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-vent-traversier.html', loc: adresse('guide-vent-traversier.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-notam.html', loc: adresse('guide-notam.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-temsi-wintem.html', loc: adresse('guide-temsi-wintem.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-masse-centrage.html', loc: adresse('guide-masse-centrage.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-preparer-nav-vfr.html', loc: adresse('guide-preparer-nav-vfr.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-espaces-aeriens.html', loc: adresse('guide-espaces-aeriens.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-performances-decollage.html', loc: adresse('guide-performances-decollage.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-plan-de-vol-vfr.html', loc: adresse('guide-plan-de-vol-vfr.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-calage-altimetrique.html', loc: adresse('guide-calage-altimetrique.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-hauteurs-minimales.html', loc: adresse('guide-hauteurs-minimales.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-nuit-aeronautique.html', loc: adresse('guide-nuit-aeronautique.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-transpondeur.html', loc: adresse('guide-transpondeur.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-phraseologie-radio.html', loc: adresse('guide-phraseologie-radio.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-minima-personnels.html', loc: adresse('guide-minima-personnels.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-rtba-azba.html', loc: adresse('guide-rtba-azba.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-givrage-carburateur.html', loc: adresse('guide-givrage-carburateur.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-sigmet-gamet.html', loc: adresse('guide-sigmet-gamet.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-vol-ulm.html', loc: adresse('guide-vol-ulm.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-carte-oaci.html', loc: adresse('guide-carte-oaci.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'guide-panne-radio.html', loc: adresse('guide-panne-radio.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'installer-prevol.html', loc: adresse('installer-prevol.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'notice-fr.html', loc: adresse('notice-fr.html'), changefreq: 'monthly', priority: '0.5' },
    { file: 'notice-en.html', loc: adresse('notice-en.html'), changefreq: 'monthly', priority: '0.4' },
    { file: 'mentions-legales.html', loc: adresse('mentions-legales.html'), changefreq: 'yearly', priority: '0.2' },
    { file: 'confidentialite.html', loc: adresse('confidentialite.html'), changefreq: 'yearly', priority: '0.2' },
];

export const ROBOTS_TEST = 'noindex, nofollow';

export function noindexCanalTest(html) {
    const balise = `<meta name="robots" content="${ROBOTS_TEST}">`;
    const re = /<meta\s+name=["']robots["'][^>]*>/gi;
    if (re.test(html)) return html.replace(re, balise);
    return html.replace(/<head([^>]*)>/i, `<head$1>\n    ${balise}`);
}
