export const SITE = 'https://prevol-vfr.fr/';
export const CANAL_TEST_FREE = 'https://papabear56.pages-perso.free.fr/test/';

export const adresse = (file) => SITE + file.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '');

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
    { file: 'guide-terrain-degagement.html', loc: adresse('guide-terrain-degagement.html'), changefreq: 'monthly', priority: '0.7' },
    { file: 'installer-prevol.html', loc: adresse('installer-prevol.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'notice-fr.html', loc: adresse('notice-fr.html'), changefreq: 'monthly', priority: '0.5' },
    { file: 'notice-en.html', loc: adresse('notice-en.html'), changefreq: 'monthly', priority: '0.4' },
    { file: 'mentions-legales.html', loc: adresse('mentions-legales.html'), changefreq: 'yearly', priority: '0.2' },
    { file: 'confidentialite.html', loc: adresse('confidentialite.html'), changefreq: 'yearly', priority: '0.2' },
    { file: 'en/index.html', loc: adresse('en/index.html'), changefreq: 'weekly', priority: '0.9' },
    { file: 'en/guide-metar.html', loc: adresse('en/guide-metar.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-taf.html', loc: adresse('en/guide-taf.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-fenetre-vfr.html', loc: adresse('en/guide-fenetre-vfr.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-log-de-nav.html', loc: adresse('en/guide-log-de-nav.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-carburant-vfr.html', loc: adresse('en/guide-carburant-vfr.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-carte-vac.html', loc: adresse('en/guide-carte-vac.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-vent-traversier.html', loc: adresse('en/guide-vent-traversier.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-notam.html', loc: adresse('en/guide-notam.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-temsi-wintem.html', loc: adresse('en/guide-temsi-wintem.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-masse-centrage.html', loc: adresse('en/guide-masse-centrage.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-preparer-nav-vfr.html', loc: adresse('en/guide-preparer-nav-vfr.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-espaces-aeriens.html', loc: adresse('en/guide-espaces-aeriens.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-performances-decollage.html', loc: adresse('en/guide-performances-decollage.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-plan-de-vol-vfr.html', loc: adresse('en/guide-plan-de-vol-vfr.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-calage-altimetrique.html', loc: adresse('en/guide-calage-altimetrique.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-hauteurs-minimales.html', loc: adresse('en/guide-hauteurs-minimales.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-nuit-aeronautique.html', loc: adresse('en/guide-nuit-aeronautique.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-transpondeur.html', loc: adresse('en/guide-transpondeur.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-phraseologie-radio.html', loc: adresse('en/guide-phraseologie-radio.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-minima-personnels.html', loc: adresse('en/guide-minima-personnels.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-rtba-azba.html', loc: adresse('en/guide-rtba-azba.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-givrage-carburateur.html', loc: adresse('en/guide-givrage-carburateur.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-sigmet-gamet.html', loc: adresse('en/guide-sigmet-gamet.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-vol-ulm.html', loc: adresse('en/guide-vol-ulm.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-carte-oaci.html', loc: adresse('en/guide-carte-oaci.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-panne-radio.html', loc: adresse('en/guide-panne-radio.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/guide-terrain-degagement.html', loc: adresse('en/guide-terrain-degagement.html'), changefreq: 'monthly', priority: '0.6' },
    { file: 'en/installer-prevol.html', loc: adresse('en/installer-prevol.html'), changefreq: 'monthly', priority: '0.5' },
    { file: 'en/mentions-legales.html', loc: adresse('en/mentions-legales.html'), changefreq: 'yearly', priority: '0.1' },
    { file: 'en/confidentialite.html', loc: adresse('en/confidentialite.html'), changefreq: 'yearly', priority: '0.1' },
];

export const ROBOTS_TEST = 'noindex, nofollow';

export function noindexCanalTest(html) {
    const balise = `<meta name="robots" content="${ROBOTS_TEST}">`;
    const re = /<meta\s+name=["']robots["'][^>]*>/gi;
    if (re.test(html)) return html.replace(re, balise);
    return html.replace(/<head([^>]*)>/i, `<head$1>\n    ${balise}`);
}

export const versionAnglaise = (file) => file === 'notice-fr.html' ? 'notice-en.html' : `en/${file === 'accueil.html' ? 'index.html' : file}`;
