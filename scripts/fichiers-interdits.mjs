// Fichiers locaux et gitignorés qui ne doivent jamais être lisibles sur Free : aucun script ne les envoie,
// mais un envoi FTP manuel le peut (js/config.local.js, clé openAIP comprise, servi en prod du 18/10 au
// 27/11/2026 sans que rien ne le signale). Contrôlés après chaque déploiement, prod et canal test.
export const SITE = 'https://papabear56.pages-perso.free.fr';
export const FICHIERS_INTERDITS = ['js/config.local.js', 'deploy.config.json'];

export const SITE_PAGES = 'https://prevol-vfr.pages.dev';
export const SITE_PAGES_TEST = 'https://test.prevol-vfr.pages.dev';

export function urlsInterdites(site = SITE, dossiers = ['', 'test/']) {
    return dossiers.flatMap(dossier => FICHIERS_INTERDITS.map(f => `${site}/${dossier}${f}`));
}

// En ligne : réponse 200. Injoignable (réseau, 5xx) : signalé à part, sans faire échouer le déploiement.
export async function fichiersInterditsEnLigne(fetchFn = fetch, site = SITE, dossiers = undefined) {
    const enLigne = [], injoignables = [];
    const nc = Date.now();
    await Promise.all(urlsInterdites(site, dossiers).map(async (url) => {
        try {
            const res = await fetchFn(`${url}?nocache=${nc}`, { method: 'HEAD', cache: 'no-store' });
            if (res.ok) enLigne.push(url);
            else if (res.status >= 500) injoignables.push(url);
        } catch { injoignables.push(url); }
    }));
    return { enLigne: enLigne.sort(), injoignables: injoignables.sort() };
}

// Message et code de sortie communs aux deux scripts : un fichier secret en ligne fait échouer la commande.
export async function controlerFichiersInterdits(log = console.log, fetchFn = fetch, site = SITE, dossiers = undefined) {
    const { enLigne, injoignables } = await fichiersInterditsEnLigne(fetchFn, site, dossiers);
    if (injoignables.length) log(`⚠ Fichiers interdits non vérifiés (site injoignable) : ${injoignables.join(', ')}`);
    if (!enLigne.length) { log('✓ Aucun fichier local secret lisible en ligne.'); return true; }
    console.error(`✗ FICHIER SECRET EN LIGNE : ${enLigne.join(', ')}`);
    console.error(site === SITE
        ? '  Effacez-le de Free tout de suite (client FTP), puis changez les secrets qu\'il contient.'
        : '  Redéployez sans ce fichier tout de suite (npm run deploy:pages), puis changez les secrets qu\'il contient.');
    process.exitCode = 1;
    return false;
}
