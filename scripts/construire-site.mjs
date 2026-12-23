import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fichiersIgnores } from './deploy-order.mjs';
import { noindexCanalTest, ROBOTS_TEST, PAGES } from './seo-pages.mjs';
import { DONNEES_COMPRESSEES, versCompresse, compresser } from './donnees-compressees.mjs';
import { genererPagesMeteo } from './pages-meteo.mjs';
import { poserEmpreintes } from './empreintes-sw.mjs';

const ALLOWED = [
    'index.html', 'accueil.html', 'sw.js', 'manifest.webmanifest', 'favicon.ico', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable.svg', 'icon-maskable-512.png',
    'notice-fr.html', 'notice-en.html', 'en/',
    'robots.txt', 'sitemap.xml', 'og-image.png', '0e1ec4c08714a3ac84cd140282ddb605.txt',
    'googlede163c2d99f6240d.html',
    'guide-metar.html', 'guide-taf.html', 'guide-fenetre-vfr.html', 'guide-log-de-nav.html', 'guide-carburant-vfr.html', 'guide-carte-vac.html', 'guide-vent-traversier.html', 'guide-notam.html', 'guide-temsi-wintem.html', 'guide-masse-centrage.html', 'guide-preparer-nav-vfr.html', 'guide-espaces-aeriens.html', 'guide-performances-decollage.html', 'guide-plan-de-vol-vfr.html', 'guide-calage-altimetrique.html', 'guide-hauteurs-minimales.html', 'guide-nuit-aeronautique.html', 'guide-transpondeur.html', 'guide-phraseologie-radio.html', 'guide-minima-personnels.html', 'guide-rtba-azba.html', 'guide-givrage-carburateur.html', 'guide-sigmet-gamet.html', 'guide-vol-ulm.html', 'guide-carte-oaci.html', 'guide-panne-radio.html', 'guide-terrain-degagement.html', 'assets/guides/',
    'installer-prevol.html', 'mentions-legales.html', 'confidentialite.html', 'demenagement.html',
    'fonts/',
    'js/', 'css/', 'vendor/', 'data/', 'assets/accueil/',
];
const DENIED = [
    /^data\/airspaces\/cells\//,
    /^data\/vac-sia\//,
    /^data\/vac-be\//,
    /^js\/config\.local\.js$/,
];
export const PERIMETRE_PAGES = ALLOWED;
export const LIMITE_FICHIERS = 20000;
export const LIMITE_OCTETS = 25 * 1024 * 1024;

export const dansPerimetre = (f) => !DENIED.some(re => re.test(f))
    && ALLOWED.some(p => f === p || f === p.replace(/\/$/, '') || f.startsWith(p));

// Cloudflare Pages sert chaque page sans « .html » et redirige l'ancienne forme :
// les liens internes visent directement l'adresse propre (celle du canonical et du sitemap),
// pour épargner une redirection à chaque clic. Les sources gardent « .html » pour le canal test Free.
const PAGES_PROPRES = new Set(PAGES.map(p => p.file));
export function liensPropres(html, page = '') {
    return html.replace(/href="((?:\.\.\/|en\/)?[a-z0-9-]+\.html)(\?[^"#]*)?(#[^"]*)?"/gi, (tout, lien, requete = '', ancre = '') => {
        const fichier = path.posix.join(path.posix.dirname(page), lien);
        if (!PAGES_PROPRES.has(fichier)) return tout;
        const chemin = '/' + fichier.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '');
        return `href="${chemin}${requete}${ancre}"`;
    });
}

export function enTetes(canal) {
    const lignes = [
        '/*',
        '  X-Content-Type-Options: nosniff',
        '  Referrer-Policy: strict-origin-when-cross-origin',
        "  Content-Security-Policy: frame-ancestors 'self'",
        '  X-Frame-Options: SAMEORIGIN',
        `  Strict-Transport-Security: max-age=${30 * 86400}`,
    ];
    if (canal === 'test') lignes.push(`  X-Robots-Tag: ${ROBOTS_TEST}`);
    lignes.push('/sw.js', '  Cache-Control: no-cache', '');
    return lignes.join('\n');
}

export function page404() {
    return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page introuvable · Prévol</title>
<style>body{font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center}a{color:#7dd3fc}</style>
</head>
<body>
<main>
<h1>Page introuvable</h1>
<p>Cette page n'existe pas ou a été déplacée. <span lang="en">This page does not exist.</span></p>
<p><a href="/">Ouvrir Prévol</a></p>
</main>
</body>
</html>
`;
}

export function patchsCanalTest(lire, ts) {
    const patchs = new Map();
    patchs.set('index.html', lire('index.html').replace(/\?v=(\d+)\.(\d+)/g, `?v=test.${ts}`));
    patchs.set('sw.js', lire('sw.js')
        .replace(/CACHE = '(mt-shell-v)(\d+)'/, `CACHE = 'mt-shell-vtest-${ts}'`)
        .replace(/\?v=(\d+)\.(\d+)/g, `?v=test.${ts}`));
    const man = JSON.parse(lire('manifest.webmanifest'));
    man.name = `${man.name} — TEST`;
    man.short_name = `${man.short_name} T`;
    patchs.set('manifest.webmanifest', JSON.stringify(man, null, 2));
    return patchs;
}

export function controlerLimites(tailles) {
    const erreurs = [];
    if (tailles.size > LIMITE_FICHIERS) erreurs.push(`${tailles.size} fichiers (limite Pages : ${LIMITE_FICHIERS})`);
    for (const [rel, n] of tailles) if (n > LIMITE_OCTETS) erreurs.push(`${rel} : ${(n / 1048576).toFixed(1)} Mio (limite Pages : 25 Mio)`);
    return erreurs;
}

function listerSuivis(root) {
    return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
}

function listerCopie(root) {
    const sortie = [];
    const parcourir = (dir, base) => {
        for (const f of fs.readdirSync(dir)) {
            if (f.startsWith('.')) continue;
            const complet = path.join(dir, f);
            const rel = base ? `${base}/${f}` : f;
            if (fs.statSync(complet).isDirectory()) parcourir(complet, rel);
            else sortie.push(rel);
        }
    };
    parcourir(root, '');
    const ignores = fichiersIgnores(root);
    if (!ignores) throw new Error('git indisponible : impossible d’exclure les fichiers ignorés');
    return sortie.filter(rel => !ignores.has(rel));
}

export async function construireSite({ root, sortie, canal = 'prod', minifier = canal === 'prod', ts = Date.now(), log = console.log }) {
    const fichiers = (canal === 'prod' ? listerSuivis(root) : listerCopie(root)).filter(dansPerimetre).sort();
    let esbuild = null;
    if (minifier) {
        try { esbuild = (await import('esbuild')).default; } catch { log('  ⚠ esbuild absent : fichiers non minifiés'); }
    }
    const lire = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
    const patchs = canal === 'test' ? patchsCanalTest(lire, ts) : new Map();
    fs.rmSync(sortie, { recursive: true, force: true });
    const tailles = new Map();
    const ecrire = (rel, contenu) => {
        const cible = path.join(sortie, rel);
        fs.mkdirSync(path.dirname(cible), { recursive: true });
        fs.writeFileSync(cible, contenu);
        tailles.set(rel, fs.statSync(cible).size);
    };
    for (const rel of fichiers) {
        let contenu = patchs.has(rel) ? patchs.get(rel) : null;
        if (canal === 'test' && rel.endsWith('.html')) contenu = noindexCanalTest(contenu ?? lire(rel));
        if (rel.endsWith('.html')) contenu = liensPropres(contenu ?? lire(rel), rel);
        const minifiable = esbuild && ((/^js\/.+\.js$/.test(rel) && !/\.min\.js$/.test(rel)) || /^css\/.+\.css$/.test(rel));
        if (minifiable) {
            const { code } = await esbuild.transform(contenu ?? lire(rel), {
                loader: rel.endsWith('.css') ? 'css' : 'js', minify: true, legalComments: 'none', target: 'es2020',
            });
            contenu = code;
        }
        if (contenu == null) {
            const cible = path.join(sortie, rel);
            fs.mkdirSync(path.dirname(cible), { recursive: true });
            fs.copyFileSync(path.join(root, rel), cible);
            tailles.set(rel, fs.statSync(cible).size);
        } else ecrire(rel, contenu);
    }
    for (const rel of DONNEES_COMPRESSEES.filter(f => fichiers.includes(f))) ecrire(versCompresse(rel), compresser(root, rel));
    // Pages « Météo de l'aérodrome » (meteo/LFxx) : générées ici, jamais commitées.
    for (const [rel, html] of genererPagesMeteo(root)) ecrire(rel, canal === 'test' && rel.endsWith('.html') ? noindexCanalTest(html) : html);
    if (fichiers.includes('sw.js')) ecrire('sw.js', poserEmpreintes(patchs.get('sw.js') ?? lire('sw.js'), (f) => fs.readFileSync(path.join(sortie, f))));
    ecrire('_headers', enTetes(canal));
    ecrire('404.html', page404());
    const erreurs = controlerLimites(tailles);
    if (erreurs.length) throw new Error('Limites Cloudflare Pages dépassées :\n  ' + erreurs.join('\n  '));
    const total = [...tailles.values()].reduce((a, b) => a + b, 0);
    log(`Site ${canal} construit dans ${path.relative(root, sortie) || sortie} : ${tailles.size} fichiers, ${(total / 1048576).toFixed(1)} Mio`);
    return { fichiers: [...tailles.keys()].sort(), tailles };
}
