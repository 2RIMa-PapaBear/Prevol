// Console de debug de Prévol : outil de développement, chargé par js/app.js sur localhost seulement.
// Le dossier dev/ n'est dans aucune liste de déploiement (scripts/deploy-ftp.mjs, scripts/deploy-test.mjs) :
// ce fichier n'existe ni en prod ni sur le canal test (test/console-debug.test.mjs le vérifie).
//
// Elle rassemble en un seul endroit tout ce qui, sinon, passe inaperçu ou disparaît :
//   JS        erreurs non rattrapées et promesses rejetées
//   Console   console.error et console.warn du code de l'appli
//   Réseau    requêtes en échec, réponses HTTP en erreur, requêtes lentes, images et scripts non chargés
//   Sécurité  blocages de la politique de sécurité de la page (CSP)
//   Pilote    alertes affichées au pilote (bandeaux, avertissements, verdict), gardées après leur disparition
//   Données   cycles AIRAC des bases, recoupement des fréquences AIP / cartes VAC, service worker actif
//   Perf      tâches qui bloquent l'affichage plus d'une demi-seconde
// F2 l'affiche ou la masque. Le badge de zoom de la carte régionale, ancien outil de debug isolé, vit ici.

export const NIVEAUX = ['erreur', 'alerte', 'info'];
export const CATEGORIES = ['JS', 'Console', 'Réseau', 'Sécurité', 'Pilote', 'Données', 'Perf'];
const REQUETE_LENTE_MS = 8000;
const TACHE_LONGUE_MS = 500;

// ---------------------------------------------------------------------------------------------------------
// Journal (sans DOM, testé sous Node)
// ---------------------------------------------------------------------------------------------------------

// Journal borné : un message identique au précédent de même niveau et de même catégorie ne crée pas de
// nouvelle ligne, il incrémente le compteur de la ligne existante et la ramène en dernier.
export function creerJournal({ max = 500, horloge = () => Date.now() } = {}) {
    let lignes = [], suivant = 1;
    const abonnes = new Set();
    const prevenir = () => { for (const f of abonnes) { try { f(); } catch { /* un abonné fautif ne casse pas le journal */ } } };
    return {
        ajouter(niveau, cat, msg, detail = '') {
            const n = NIVEAUX.includes(niveau) ? niveau : 'info';
            const texte = String(msg ?? '').replace(/\s+/g, ' ').trim().slice(0, 600) || '(message vide)';
            const i = lignes.findIndex(l => l.niveau === n && l.cat === cat && l.msg === texte);
            let ligne;
            if (i >= 0) {
                ligne = lignes.splice(i, 1)[0];
                ligne.n++; ligne.t = horloge();
                if (detail) ligne.detail = String(detail).slice(0, 4000);
            } else {
                ligne = { id: suivant++, t: horloge(), niveau: n, cat, msg: texte, detail: String(detail || '').slice(0, 4000), n: 1 };
            }
            lignes.push(ligne);
            if (lignes.length > max) lignes = lignes.slice(lignes.length - max);
            prevenir();
            return ligne;
        },
        vider() { lignes = []; prevenir(); },
        lignes: () => lignes.slice(),
        // Filtre : niveaux cochés, catégorie (ou toutes), texte cherché dans le message et le détail.
        filtrer({ niveaux = NIVEAUX, cat = '', texte = '' } = {}) {
            const q = texte.trim().toLowerCase();
            return lignes.filter(l => niveaux.includes(l.niveau) && (!cat || l.cat === cat)
                && (!q || l.msg.toLowerCase().includes(q) || l.detail.toLowerCase().includes(q) || l.cat.toLowerCase().includes(q)));
        },
        compter() {
            const c = { erreur: 0, alerte: 0, info: 0 };
            for (const l of lignes) c[l.niveau]++;
            return c;
        },
        abonner(f) { abonnes.add(f); return () => abonnes.delete(f); },
    };
}

// Arguments de console.error / console.warn → { msg, detail } lisibles.
export function formaterArgs(args) {
    const parts = [], details = [];
    for (const a of args || []) {
        if (a instanceof Error) { parts.push(`${a.name}: ${a.message}`); if (a.stack) details.push(a.stack); }
        else if (typeof a === 'string') parts.push(a);
        else if (a && typeof a === 'object') { try { parts.push(JSON.stringify(a).slice(0, 300)); } catch { parts.push(String(a)); } }
        else parts.push(String(a));
    }
    // « %c » et ses styles : habillage de console, sans intérêt ici.
    const msg = parts.join(' ').replace(/%c/g, '').trim();
    return { msg, detail: details.join('\n') };
}

// Adresse d'une requête ramenée à « hôte/chemin » : deux tuiles ou deux appels qui ne diffèrent que par
// leurs paramètres (ou leurs numéros de tuile) se regroupent sur une seule ligne.
export function cleReseau(url, base = 'http://localhost/') {
    try {
        const u = new URL(String(url), base);
        // Appel passé par le relais (« …/?url=<cible> ») : c'est la cible qui renseigne.
        const cible = u.searchParams.get('url');
        if (cible && /^https?:/i.test(cible)) return 'relais → ' + cleReseau(cible, base);
        const chemin = u.pathname.replace(/\/\d+\/\d+\/\d+(\.\w+)?$/, '/{z}/{x}/{y}$1').replace(/\d{5,}/g, '…');
        return (u.host === new URL(base).host ? '' : u.host) + chemin;
    } catch { return String(url).slice(0, 120); }
}

// Journal en texte, pour le bouton Copier.
export function texteJournal(lignes) {
    const hh = (t) => new Date(t).toTimeString().slice(0, 8);
    return lignes.map(l => `${hh(l.t)} [${l.niveau.toUpperCase()}] ${l.cat} : ${l.msg}${l.n > 1 ? ` (×${l.n})` : ''}${l.detail ? '\n    ' + l.detail.replace(/\n/g, '\n    ') : ''}`).join('\n');
}

// ---------------------------------------------------------------------------------------------------------
// Explication en clair d'une ligne, pour un utilisateur qui n'est pas développeur → { quoi, effet, faire }.
// ---------------------------------------------------------------------------------------------------------

// Directives CSP : ce que la page s'interdit de charger ou d'exécuter.
const CSP_CIBLES = {
    'script-src-attr': ['un petit bout de code écrit directement sur un élément de la page (par exemple « onclick=… » sur un bouton)', 'le bouton ou le lien concerné peut ne rien faire quand on clique dessus'],
    'script-src-elem': ['un script (programme) que la page voulait charger', 'une fonction de l\'appli peut manquer ou ne pas démarrer'],
    'script-src': ['un script (programme) que la page voulait exécuter', 'une fonction de l\'appli peut manquer ou ne pas démarrer'],
    'style-src-attr': ['une mise en forme écrite directement sur un élément de la page', 'un élément peut s\'afficher avec une couleur, une taille ou une position inattendue'],
    'style-src-elem': ['une feuille de style (mise en forme)', 'une partie de l\'affichage peut être mal présentée'],
    'style-src': ['une mise en forme', 'une partie de l\'affichage peut être mal présentée'],
    'img-src': ['une image venant d\'un site non autorisé', 'une image ou une tuile de carte peut manquer'],
    'connect-src': ['une connexion vers un site non autorisé (téléchargement de données)', 'une donnée (météo, NOTAM, carte…) peut ne pas arriver'],
    'font-src': ['une police de caractères', 'le texte peut s\'afficher dans une police de remplacement, sans autre gêne'],
    'frame-src': ['une page intégrée dans l\'appli', 'un cadre intégré peut rester vide'],
    'worker-src': ['un programme de fond (service worker)', 'le fonctionnement hors ligne peut être touché'],
    'media-src': ['un son ou une vidéo', 'un son ou une vidéo peut ne pas se lancer'],
};

const HTTP_CODES = {
    400: 'le serveur n\'a pas compris la demande (demande mal formée)',
    401: 'le serveur demande une identification qu\'il n\'a pas reçue',
    403: 'le serveur refuse l\'accès',
    404: 'le fichier ou la page demandée n\'existe pas à cette adresse',
    408: 'le serveur a mis trop de temps à répondre',
    429: 'trop de demandes envoyées en peu de temps : le serveur demande de patienter',
    500: 'le serveur distant a eu un problème interne',
    502: 'le relais n\'a pas pu joindre le serveur distant',
    503: 'le serveur distant est indisponible ou en maintenance',
    504: 'le serveur distant n\'a pas répondu à temps',
};

export function expliquer(ligne) {
    const { cat = '', msg = '', niveau = 'info' } = ligne || {};
    const SIGNALER = 'Si le problème se voit dans l\'appli, copiez la ligne (bouton Copier) et transmettez-la.';
    const RIEN = 'Rien à faire.';

    if (cat === 'Sécurité') {
        const dir = (msg.match(/CSP : ([\w-]+)/) || [])[1] || '';
        const cle = Object.keys(CSP_CIBLES).find(k => dir === k) || Object.keys(CSP_CIBLES).find(k => dir.startsWith(k));
        const [objet, effet] = CSP_CIBLES[cle] || ['un élément de la page', 'une partie de l\'appli peut ne pas fonctionner comme prévu'];
        return {
            quoi: `La page a des règles de sécurité qui fixent ce qu'elle a le droit de charger ou d'exécuter (on les appelle « CSP »). Elle vient de bloquer ${objet}, parce que ce n'était pas autorisé.`,
            effet: `${effet.charAt(0).toUpperCase()}${effet.slice(1)}. C'est la protection qui a fonctionné, pas une attaque.`,
            faire: 'Vérifiez que ce que vous faisiez à ce moment marche toujours. Si oui, c\'est sans conséquence. Sinon, c\'est un oubli dans le code : copiez la ligne (bouton Copier) et transmettez-la.',
        };
    }

    if (cat === 'Réseau') {
        const http = msg.match(/^HTTP (\d{3})/);
        if (http) {
            const code = Number(http[1]);
            const sens = HTTP_CODES[code] || (code >= 500 ? 'le serveur distant a eu un problème' : 'le serveur a refusé la demande');
            return {
                quoi: `L'appli a demandé un fichier ou une donnée sur Internet, et le serveur a répondu « erreur ${code} » : ${sens}.`,
                effet: 'La donnée correspondante (météo, NOTAM, carte, fichier de l\'appli…) peut manquer ou être ancienne.',
                faire: code >= 500 || code === 429 || code === 408
                    ? 'Souvent passager : réessayez dans quelques minutes. Si cela dure, ' + SIGNALER.charAt(0).toLowerCase() + SIGNALER.slice(1)
                    : 'Réessayer ne changera rien en général. ' + SIGNALER,
            };
        }
        if (/^Requête lente/.test(msg)) return {
            quoi: 'Une demande vers Internet a fini par aboutir, mais elle a pris beaucoup de temps.',
            effet: 'L\'affichage de la donnée a été retardé. Rien n\'est perdu.',
            faire: 'Vérifiez votre connexion. Si cela arrive souvent avec le même serveur, il est sans doute lent ou surchargé.',
        };
        if (/^Requête abandonnée/.test(msg)) return {
            quoi: 'Une demande vers Internet a été arrêtée parce qu\'elle ne répondait pas assez vite.',
            effet: 'La donnée correspondante peut manquer. L\'appli réessaie souvent d\'elle-même.',
            faire: 'Vérifiez votre connexion, puis réessayez. ' + SIGNALER,
        };
        if (/^Requête en échec/.test(msg)) return {
            quoi: 'Une demande vers Internet n\'a reçu aucune réponse : pas de connexion, serveur injoignable, ou demande bloquée par le navigateur.',
            effet: 'La donnée correspondante (météo, NOTAM, carte…) manque.',
            faire: 'Vérifiez que vous êtes bien connecté à Internet, puis réessayez. Si la connexion est bonne, ' + SIGNALER.charAt(0).toLowerCase() + SIGNALER.slice(1),
        };
        if (/^img non chargé/.test(msg)) return {
            quoi: 'Une image n\'a pas pu être téléchargée (souvent un morceau de fond de carte, appelé « tuile »).',
            effet: 'Un carré de la carte ou une image peut rester vide.',
            faire: 'Sans gravité si cela reste rare. Vérifiez la connexion ; zoomer ou déplacer la carte relance souvent le téléchargement.',
        };
        if (/non chargé/.test(msg)) return {
            quoi: 'Un fichier de l\'appli (programme ou mise en forme) n\'a pas pu être téléchargé.',
            effet: 'Une partie de l\'appli peut ne pas fonctionner ou être mal affichée.',
            faire: 'Rechargez la page. Si cela persiste, essayez le bouton « Vider le cache ». ' + SIGNALER,
        };
    }

    if (cat === 'JS') {
        let quoi = 'Le programme de l\'appli a rencontré une situation qu\'il n\'avait pas prévue et s\'est arrêté en cours d\'action.';
        if (/Cannot read propert|undefined|null/i.test(msg)) quoi = 'Le programme a voulu utiliser une information qui n\'existait pas encore (donnée absente ou pas encore chargée) et s\'est arrêté en cours d\'action.';
        else if (/is not a function/i.test(msg)) quoi = 'Le programme a essayé de lancer une action qui n\'existe pas (souvent un oubli après une modification du code).';
        else if (/is not defined|ReferenceError/i.test(msg)) quoi = 'Le programme a utilisé un nom qu\'il ne connaît pas (souvent une faute de frappe ou un oubli dans le code).';
        else if (/SyntaxError|Unexpected token|JSON/i.test(msg)) quoi = 'Le programme a reçu un texte qu\'il n\'a pas su lire : un fichier de données abîmé, ou une page d\'erreur reçue à la place des données attendues.';
        else if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) quoi = 'Le programme n\'a pas pu joindre Internet pour récupérer une donnée.';
        else if (/QuotaExceeded/i.test(msg)) quoi = 'Le stockage du navigateur pour cette appli est plein.';
        else if (/ResizeObserver loop/i.test(msg)) return {
            quoi: 'Message interne du navigateur lors d\'un redimensionnement de l\'affichage.',
            effet: 'Aucun : c\'est un avertissement connu et sans gravité.',
            faire: RIEN,
        };
        else if (/^Promesse rejetée/.test(msg)) quoi = 'Une opération qui se déroulait en arrière-plan (téléchargement, calcul) a échoué sans que le programme ne s\'en occupe.';
        return {
            quoi,
            effet: 'L\'action en cours (affichage, calcul, bouton) peut ne pas avoir abouti, ou un élément peut manquer à l\'écran.',
            faire: 'Notez ce que vous faisiez juste avant. Rechargez la page pour repartir proprement. C\'est un défaut du programme : ' + SIGNALER.charAt(0).toLowerCase() + SIGNALER.slice(1),
        };
    }

    if (cat === 'Console') return niveau === 'erreur'
        ? {
            quoi: 'Le programme lui-même signale qu\'une opération a échoué. Il l\'a prévu et a continué de fonctionner.',
            effet: 'Une donnée ou une fonction précise peut manquer ; le reste de l\'appli marche.',
            faire: 'Regardez si quelque chose manque à l\'écran. ' + SIGNALER,
        }
        : {
            quoi: 'Le programme signale une situation inhabituelle, qu\'il a su gérer.',
            effet: 'En général aucun : c\'est une information de prudence.',
            faire: 'Rien à faire, sauf si un problème est visible dans l\'appli.',
        };

    if (cat === 'Pilote') return {
        quoi: 'C\'est un message que l\'appli vous a affiché (alerte, avertissement ou verdict), recopié ici pour ne pas le perdre quand il disparaît de l\'écran.',
        effet: niveau === 'erreur' ? 'C\'est une alerte importante pour la préparation du vol.' : 'C\'est une information pour la préparation du vol.',
        faire: 'Ce n\'est pas un défaut du programme. Lisez le message : il concerne le vol, pas l\'appli.',
    };

    if (cat === 'Données') {
        if (/périmé/.test(msg)) return {
            quoi: 'Les données aéronautiques sont mises à jour par cycles de 28 jours (cycles « AIRAC »). Ce fichier date d\'un cycle passé.',
            effet: 'Des informations (fréquences, espaces, pistes…) peuvent ne plus être à jour.',
            faire: 'Les données doivent être régénérées puis republiées. En attendant, vérifiez les informations importantes dans les publications officielles du SIA.',
        };
        if (/illisible|impossible/.test(msg)) return {
            quoi: 'Un fichier de données de l\'appli n\'a pas pu être lu.',
            effet: 'Les informations qu\'il contient (fréquences, espaces, cartes…) manquent dans l\'appli.',
            faire: 'Rechargez la page, puis essayez « Vider le cache ». ' + SIGNALER,
        };
        if (/diffèrent/.test(msg)) return {
            quoi: 'Pour certains terrains, la fréquence radio publiée dans l\'AIP n\'est pas la même que celle imprimée sur la carte VAC.',
            effet: 'Une des deux sources n\'est peut-être pas à jour. L\'appli affiche les deux pour que vous puissiez trancher.',
            faire: 'Avant de voler vers un de ces terrains, vérifiez la fréquence dans les publications officielles du SIA.',
        };
        if (/Service worker/.test(msg)) return {
            quoi: 'Le navigateur garde une copie de l\'appli pour qu\'elle marche hors ligne. Sur cet ordinateur de travail, cette copie peut être plus ancienne que vos derniers changements.',
            effet: 'Vous risquez de voir une ancienne version de l\'appli.',
            faire: 'Cliquez sur « Vider le cache » pour être sûr de voir la dernière version.',
        };
        return { quoi: 'Résultat de la vérification automatique des données de l\'appli.', effet: 'Aucun.', faire: RIEN };
    }

    if (cat === 'Perf') return {
        quoi: 'L\'appli a été occupée par un calcul ou un dessin assez long pour que l\'écran ne réagisse plus pendant un instant.',
        effet: 'Une impression de lenteur ou un petit gel. Rien n\'est perdu.',
        faire: 'Rien à faire si c\'est rare. Si l\'appli gèle souvent, signalez ce que vous faisiez à ce moment.',
    };

    return null;
}

// Cycle AIRAC d'une base comparé au cycle en vigueur → { niveau, msg }.
export function verdictAirac(fichier, airac, enVigueur) {
    if (!airac) return { niveau: 'info', msg: `${fichier} : pas de cycle AIRAC déclaré` };
    if (airac < enVigueur) return { niveau: 'alerte', msg: `${fichier} : cycle AIRAC ${airac} périmé (en vigueur : ${enVigueur})` };
    return { niveau: 'ok', msg: `${fichier} : ${airac}` };
}

// ---------------------------------------------------------------------------------------------------------
// Capture et interface (navigateur)
// ---------------------------------------------------------------------------------------------------------

const BASES_AIRAC = [
    'data/freq-sia.json', 'data/freq-aa-sia.json', 'data/freq-vac.json', 'data/freq-services-sia.json',
    'data/sia-airfields.json', 'data/sia-runways.json', 'data/sia-airspaces.json', 'data/vac-sia/index.json',
    'data/vac-circuits.json', 'data/radio-points.json',
];
// Éléments par lesquels l'appli alerte le pilote. Niveau « erreur » pour ce qui est critique, « alerte » sinon.
const ALERTES_PILOTE = [
    ['[role="alert"]', 'erreur'], ['.nz-banner-critique', 'erreur'], ['.dash-alert-row.danger', 'erreur'],
    ['.dash-alert-row', 'alerte'], ['.nz-banner-attention', 'alerte'], ['.agglo-alert', 'alerte'],
    ['.wb-env-warn', 'alerte'], ['.alt-ldg-warn', 'alerte'], ['.rz-warn', 'alerte'],
    ['.go-nogo-verdict-block', 'info'],
];

function installer() {
    const journal = creerJournal();
    const originaux = { error: console.error.bind(console), warn: console.warn.bind(console), fetch: window.fetch?.bind(window) };
    const noter = (niveau, cat, msg, detail) => { try { journal.ajouter(niveau, cat, msg, detail); } catch { /* la console ne doit jamais gêner l'appli */ } };

    // --- JS
    window.addEventListener('error', (e) => {
        const cible = e.target;
        if (cible && cible !== window && (cible.src || cible.href)) {
            // Ressource non chargée (image, tuile, script, feuille de style) : événement sans message.
            const url = cible.src || cible.href;
            noter(cible.tagName === 'IMG' ? 'alerte' : 'erreur', 'Réseau', `${cible.tagName.toLowerCase()} non chargé : ${cleReseau(url, location.href)}`, url);
            return;
        }
        noter('erreur', 'JS', e.message || 'Erreur', [e.filename && `${e.filename}:${e.lineno}:${e.colno}`, e.error?.stack].filter(Boolean).join('\n'));
    }, true);
    window.addEventListener('unhandledrejection', (e) => {
        const r = e.reason;
        noter('erreur', 'JS', 'Promesse rejetée : ' + (r?.message || String(r)), r?.stack || '');
    });

    // --- Console
    for (const [nom, niveau] of [['error', 'erreur'], ['warn', 'alerte']]) {
        console[nom] = (...args) => {
            originaux[nom](...args);
            const { msg, detail } = formaterArgs(args);
            noter(niveau, 'Console', msg, detail);
        };
    }

    // --- Sécurité
    document.addEventListener('securitypolicyviolation', (e) => {
        noter('alerte', 'Sécurité', `CSP : ${e.violatedDirective} bloque ${e.blockedURI || 'un script en ligne'}`,
            [e.sourceFile && `${e.sourceFile}:${e.lineNumber}`, e.sample && `extrait : ${e.sample}`].filter(Boolean).join('\n'));
    });

    // --- Réseau
    if (originaux.fetch) {
        window.fetch = async (...args) => {
            const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || String(args[0]));
            const debut = performance.now();
            try {
                const res = await originaux.fetch(...args);
                const ms = Math.round(performance.now() - debut);
                if (!res.ok && res.type !== 'opaque') noter(res.status >= 500 ? 'erreur' : 'alerte', 'Réseau', `HTTP ${res.status} : ${cleReseau(url, location.href)}`, `${url}\n${ms} ms`);
                else if (ms > REQUETE_LENTE_MS) noter('alerte', 'Réseau', `Requête lente (${(ms / 1000).toFixed(1)} s) : ${cleReseau(url, location.href)}`, url);
                return res;
            } catch (err) {
                const ms = Math.round(performance.now() - debut);
                const abandon = err?.name === 'AbortError' || err?.name === 'TimeoutError';
                noter(abandon ? 'alerte' : 'erreur', 'Réseau', `${abandon ? 'Requête abandonnée (délai)' : 'Requête en échec'} : ${cleReseau(url, location.href)}`, `${url}\n${err?.name || ''} ${err?.message || ''} · ${ms} ms`);
                throw err;
            }
        };
    }

    // --- Perf
    try {
        new PerformanceObserver((liste) => {
            for (const e of liste.getEntries()) if (e.duration >= TACHE_LONGUE_MS) noter('info', 'Perf', `Affichage bloqué ${Math.round(e.duration)} ms`, '');
        }).observe({ entryTypes: ['longtask'] });
    } catch { /* navigateur sans mesure des tâches longues */ }

    // --- Pilote : alertes affichées par l'appli, relevées une fois leur texte posé.
    const aLire = new Set();
    let relever = null;
    const lireAlertes = () => {
        relever = null;
        for (const el of aLire) {
            if (!el.isConnected || el.closest('#dbg-panneau')) continue;
            const regle = ALERTES_PILOTE.find(([sel]) => el.matches(sel));
            const texte = (el.textContent || '').replace(/\s+/g, ' ').trim();
            if (regle && texte) noter(regle[1], 'Pilote', texte.slice(0, 300), el.id ? `#${el.id}` : (el.className ? `.${String(el.className).trim().split(/\s+/).join('.')}` : ''));
        }
        aLire.clear();
    };
    const SELECTEUR = ALERTES_PILOTE.map(([s]) => s).join(',');
    const marquer = (noeud) => {
        const el = noeud.nodeType === 1 ? noeud : noeud.parentElement;
        if (!el) return;
        const proche = el.closest?.(SELECTEUR);
        if (proche) aLire.add(proche);
        if (noeud.nodeType === 1) for (const d of el.querySelectorAll(SELECTEUR)) aLire.add(d);
        if (aLire.size && !relever) relever = setTimeout(lireAlertes, 400);
    };
    const observer = () => {
        new MutationObserver((mutations) => {
            for (const m of mutations) {
                if (m.type === 'characterData') marquer(m.target);
                else for (const n of m.addedNodes) marquer(n);
            }
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
        marquer(document.body);
    };

    // --- Données
    async function verifierDonnees() {
        try {
            const [{ airacInForce }, freq] = await Promise.all([import('../js/sia-data.js'), import('../js/freq-sia.js')]);
            const enVigueur = airacInForce();
            let aJour = 0, codesVac = [];
            await Promise.all(BASES_AIRAC.map(async (f) => {
                try {
                    const res = await originaux.fetch(f, { cache: 'no-store' });
                    if (!res.ok) return noter('erreur', 'Données', `${f} : illisible (HTTP ${res.status})`, '');
                    const d = await res.json();
                    if (f === 'data/freq-vac.json') codesVac = Object.keys(d.airports || {});
                    const v = verdictAirac(f, d.airac || d.siaAirac, enVigueur);
                    if (v.niveau === 'ok') aJour++; else noter(v.niveau, 'Données', v.msg, '');
                } catch (e) { noter('erreur', 'Données', `${f} : illisible`, String(e?.message || e)); }
            }));
            noter('info', 'Données', `${aJour} bases sur ${BASES_AIRAC.length} au cycle AIRAC en vigueur (${enVigueur})`, BASES_AIRAC.join('\n'));
            // Recoupement des fréquences : terrains où l'AIP et la carte VAC ne donnent pas la même.
            await freq.loadFreqSources();
            const ecarts = codesVac.filter(c => freq.getAirportFreqs(c, []).recoupe === 'ecart');
            if (ecarts.length) noter('alerte', 'Données', `Fréquences : ${ecarts.length} terrain(s) où l'AIP et la carte VAC diffèrent`, ecarts.join(' '));
            else noter('info', 'Données', `Fréquences : AIP et cartes VAC concordent sur ${codesVac.length} terrains`, '');
        } catch (e) { noter('erreur', 'Données', 'Vérification des données impossible', String(e?.stack || e)); }
        try {
            const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
            const caches_ = typeof caches !== 'undefined' ? await caches.keys() : [];
            if (regs.length || caches_.length) noter('info', 'Données', `Service worker actif en local (${caches_.length} cache(s)) : d'anciens fichiers peuvent être servis`, caches_.join('\n'));
        } catch { /* service worker indisponible */ }
    }
    async function viderServiceWorker() {
        try {
            for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
            for (const k of await caches.keys()) await caches.delete(k);
        } catch { /* rien à vider */ }
        location.reload();
    }

    const monter = () => { monterInterface(journal, { verifierDonnees, viderServiceWorker }); observer(); verifierDonnees(); };
    if (document.body) monter(); else document.addEventListener('DOMContentLoaded', monter, { once: true });
    window.__debugConsole = { journal, noter };
}

function monterInterface(journal, actions) {
    const lien = document.createElement('link');
    lien.rel = 'stylesheet';
    lien.href = new URL('./console-debug.css', import.meta.url).href;
    document.head.appendChild(lien);

    const lire = (cle, defaut) => { try { return localStorage.getItem(cle) ?? defaut; } catch { return defaut; } };
    const ecrire = (cle, v) => { try { localStorage.setItem(cle, v); } catch { /* stockage indisponible */ } };
    const el = (tag, props = {}, enfants = []) => {
        const n = Object.assign(document.createElement(tag), props);
        for (const e of [].concat(enfants)) n.append(e);
        return n;
    };

    const etat = {
        ouverte: lire('dbg-ouverte', '0') === '1',
        taille: Number(lire('dbg-taille', '1')) || 0,
        niveaux: new Set(NIVEAUX), cat: '', texte: '', vus: 0,
    };
    const TAILLES = ['dbg-petite', 'dbg-moyenne', 'dbg-grande'];

    const bouton = el('button', { id: 'dbg-bouton', type: 'button', title: 'Console de debug (F2) — localhost seulement' });
    const panneau = el('section', { id: 'dbg-panneau' });
    panneau.setAttribute('aria-label', 'Console de debug');

    const puces = Object.fromEntries(NIVEAUX.map(n => [n, el('button', { type: 'button', className: `dbg-puce dbg-${n} on` })]));
    const choixCat = el('select', { className: 'dbg-champ', title: 'Catégorie' }, [el('option', { value: '', textContent: 'Toutes les catégories' }), ...CATEGORIES.map(c => el('option', { value: c, textContent: c }))]);
    const recherche = el('input', { className: 'dbg-champ dbg-recherche', type: 'search', placeholder: 'Filtrer…' });
    const btn = (texte, title, action) => { const b = el('button', { type: 'button', className: 'dbg-btn', textContent: texte, title }); b.addEventListener('click', action); return b; };
    // Transparence de la carte VAC : règle CSS sur son panneau Leaflet (vac-circuits-img), qui vaut aussi
    // pour les cartes posées plus tard. Réglage gardé d'une session à l'autre.
    const styleVac = el('style', { id: 'dbg-vac-opacite' });
    document.head.appendChild(styleVac);
    const appliquerVac = (pct) => { styleVac.textContent = `.leaflet-vac-circuits-img-pane { opacity: ${pct / 100}; }`; };
    const valeurVac = el('span', { className: 'dbg-vac-valeur' });
    const curseurVac = el('input', { type: 'range', min: '0', max: '100', step: '5', className: 'dbg-vac-curseur', title: 'Opacité de la carte VAC sur la carte régionale' });
    curseurVac.value = lire('dbg-vac-opacite', '100');
    const majVac = () => { valeurVac.textContent = `${curseurVac.value} %`; appliquerVac(+curseurVac.value); ecrire('dbg-vac-opacite', curseurVac.value); };
    curseurVac.addEventListener('input', majVac);
    majVac();
    const reglageVac = el('label', { className: 'dbg-vac', title: 'Opacité de la carte VAC sur la carte régionale' }, [el('span', { textContent: 'Carte VAC' }), curseurVac, valeurVac]);

    // Déplacement de la carte VAC par pas de 5 m, pour mesurer à l'œil le décalage à enregistrer
    // (items.<OACI>.ajustementM de data/vac-circuits.json). Affichage seulement : rien n'est enregistré.
    const PAS_M = 5;
    const decal = { nordM: 0, estM: 0 };
    const bornesOrig = new WeakMap();
    const calquesVac = () => {
        const carte = window.__regionalMap, L = window.L, res = [];
        carte?.eachLayer(c => { if (L && c instanceof L.ImageOverlay && c.options?.className === 'vac-circuit-img') res.push(c); });
        return res;
    };
    const texteDecal = el('span', { className: 'dbg-vac-valeur dbg-vac-decal' });
    const appliquerDecal = () => {
        texteDecal.textContent = `N ${decal.nordM >= 0 ? '+' : ''}${decal.nordM} · E ${decal.estM >= 0 ? '+' : ''}${decal.estM} m`;
        for (const c of calquesVac()) {
            if (!bornesOrig.has(c)) bornesOrig.set(c, c.getBounds());
            const b = bornesOrig.get(c);
            const dLat = decal.nordM / 111320, dLon = decal.estM / (111320 * Math.cos(b.getCenter().lat * Math.PI / 180));
            c.setBounds([[b.getSouth() + dLat, b.getWest() + dLon], [b.getNorth() + dLat, b.getEast() + dLon]]);
        }
    };
    const fleche = (txt, titre, dN, dE) => btn(txt, titre, () => { decal.nordM += dN; decal.estM += dE; appliquerDecal(); });
    const deplacerVac = el('span', { className: 'dbg-vac', title: 'Déplace la carte VAC affichée (5 m par clic) — affichage seulement' }, [
        fleche('↑', 'Carte VAC 5 m vers le nord', PAS_M, 0), fleche('↓', 'Carte VAC 5 m vers le sud', -PAS_M, 0),
        fleche('←', 'Carte VAC 5 m vers l\'ouest', 0, -PAS_M), fleche('→', 'Carte VAC 5 m vers l\'est', 0, PAS_M),
        texteDecal,
        btn('0', 'Remet la carte VAC à son calage', () => { decal.nordM = 0; decal.estM = 0; appliquerDecal(); }),
    ]);
    // Carte VAC posée plus tard (changement de terrain) : le décalage en cours s'y applique aussi.
    const brancherCarte = () => {
        const carte = window.__regionalMap;
        if (!carte) { setTimeout(brancherCarte, 2000); return; }
        carte.on('layeradd', (e) => { if (e.layer?.options?.className === 'vac-circuit-img' && (decal.nordM || decal.estM)) setTimeout(appliquerDecal, 0); });
    };
    brancherCarte();
    texteDecal.textContent = 'N +0 · E +0 m';
    const etatBarre = el('div', { className: 'dbg-etat' });
    const liste = el('div', { className: 'dbg-liste' });
    liste.setAttribute('role', 'log');

    panneau.append(
        el('header', { className: 'dbg-tete' }, [
            el('strong', { className: 'dbg-titre', textContent: 'Console de debug' }),
            ...Object.values(puces), choixCat, recherche,
            el('span', { className: 'dbg-espace' }),
            reglageVac, deplacerVac,
            btn('Revérifier', 'Relance la vérification des données (cycles AIRAC, fréquences, service worker)', () => actions.verifierDonnees()),
            btn('Vider le cache', 'Désenregistre le service worker, vide ses caches et recharge la page', () => actions.viderServiceWorker()),
            btn('Copier', 'Copie les lignes affichées dans le presse-papiers', () => navigator.clipboard?.writeText(texteJournal(journal.filtrer(filtre()))).catch(() => {})),
            btn('Effacer', 'Efface le journal', () => journal.vider()),
            btn('Taille', 'Change la hauteur de la console (annule la hauteur réglée à la souris)', () => { etat.taille = (etat.taille + 1) % TAILLES.length; ecrire('dbg-taille', String(etat.taille)); poserHauteur(null); dessiner(); }),
            btn('Masquer', 'Masque la console (F2)', () => basculer(false)),
        ]),
        etatBarre, liste,
    );

    // Hauteur réglée à la souris : poignée sur le bord haut de la console, gardée d'une session à l'autre.
    const poignee = el('div', { className: 'dbg-poignee', title: 'Glisser pour changer la hauteur de la console (double-clic : hauteur par défaut)' });
    panneau.prepend(poignee);
    const HAUTEUR_MIN = 80;
    const poserHauteur = (px) => {
        if (px == null) { panneau.style.height = ''; try { localStorage.removeItem('dbg-hauteur'); } catch { /* stockage indisponible */ } return; }
        const h = Math.round(Math.max(HAUTEUR_MIN, Math.min(window.innerHeight - 40, px)));
        panneau.style.height = `${h}px`;
        ecrire('dbg-hauteur', String(h));
    };
    const hauteurGardee = Number(lire('dbg-hauteur', ''));
    if (hauteurGardee > 0) poserHauteur(hauteurGardee);
    poignee.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        poignee.setPointerCapture(e.pointerId);
        const depart = e.clientY, h0 = panneau.getBoundingClientRect().height;
        panneau.classList.add('dbg-redim');
        const bouger = (ev) => poserHauteur(h0 + depart - ev.clientY);
        const finir = (ev) => {
            // Position du relâchement prise aussi : un glisser rapide n'envoie pas toujours de dernier pointermove.
            if (ev?.type === 'pointerup') bouger(ev);
            panneau.classList.remove('dbg-redim');
            poignee.removeEventListener('pointermove', bouger);
            poignee.removeEventListener('pointerup', finir);
            poignee.removeEventListener('pointercancel', finir);
        };
        poignee.addEventListener('pointermove', bouger);
        poignee.addEventListener('pointerup', finir);
        poignee.addEventListener('pointercancel', finir);
    });
    poignee.addEventListener('dblclick', () => poserHauteur(null));
    document.body.append(bouton, panneau);

    const filtre = () => ({ niveaux: [...etat.niveaux], cat: etat.cat, texte: etat.texte });
    const heure = (t) => new Date(t).toTimeString().slice(0, 8);
    // Lignes dépliées : elles restent ouvertes quand la liste se redessine à l'arrivée d'un nouveau message.
    const ouvertes = new Set();

    function dessinerEtat() {
        const carte = window.__regionalMap;
        const infos = [
            `version ${window.APP_VERSION || '?'}`,
            `hôte ${location.host}`,
            navigator.onLine ? 'en ligne' : 'HORS LIGNE',
            `fenêtre ${window.innerWidth}×${window.innerHeight}`,
            `thème ${document.documentElement.classList.contains('theme-light') ? 'clair' : 'sombre'}`,
            `langue ${document.documentElement.lang || '?'}`,
            carte ? `carte z${carte.getZoom()}` : 'carte fermée',
        ];
        etatBarre.textContent = infos.join('  ·  ');
    }

    function dessiner() {
        const c = journal.compter();
        const total = c.erreur + c.alerte + c.info;
        if (etat.ouverte) etat.vus = total;
        const nouveaux = Math.max(0, total - etat.vus);
        bouton.textContent = `DEBUG${c.erreur ? ` · ${c.erreur} err.` : ''}${c.alerte ? ` · ${c.alerte} al.` : ''}${nouveaux && !etat.ouverte ? ' •' : ''}`;
        bouton.className = c.erreur ? 'dbg-a-erreur' : (c.alerte ? 'dbg-a-alerte' : '');
        bouton.hidden = etat.ouverte;
        panneau.hidden = !etat.ouverte;
        panneau.className = TAILLES[etat.taille];
        if (!etat.ouverte) return;
        const LIB = { erreur: 'Erreurs', alerte: 'Alertes', info: 'Infos' };
        for (const n of NIVEAUX) { puces[n].textContent = `${LIB[n]} ${c[n]}`; puces[n].classList.toggle('on', etat.niveaux.has(n)); }
        dessinerEtat();
        const colle = liste.scrollTop + liste.clientHeight >= liste.scrollHeight - 8;
        const lignes = journal.filtrer(filtre());
        liste.replaceChildren(...(lignes.length ? lignes.map(l => {
            const ligne = el('div', { className: `dbg-ligne dbg-${l.niveau}` }, [
                el('span', { className: 'dbg-heure', textContent: heure(l.t) }),
                el('span', { className: 'dbg-cat', textContent: l.cat }),
                el('span', { className: 'dbg-msg', textContent: l.msg }),
                ...(l.n > 1 ? [el('span', { className: 'dbg-fois', textContent: `×${l.n}` })] : []),
            ]);
            const clair = expliquer(l);
            if (clair || l.detail) {
                ligne.classList.add('dbg-depliable');
                ligne.title = 'Cliquer pour l\'explication';
                const rubrique = (titre, texte) => el('p', { className: 'dbg-rubrique' }, [el('b', { textContent: titre + ' ' }), texte]);
                const detail = el('div', { className: 'dbg-detail', hidden: !ouvertes.has(l.id) }, [
                    ...(clair ? [rubrique('Ce qui se passe :', clair.quoi), rubrique('Conséquence :', clair.effet), rubrique('Que faire :', clair.faire)] : []),
                    ...(l.detail ? [el('div', { className: 'dbg-technique-titre', textContent: 'Détail technique (pour le développeur)' }), el('pre', { className: 'dbg-technique', textContent: l.detail })] : []),
                ]);
                ligne.addEventListener('click', () => {
                    detail.hidden = !detail.hidden;
                    detail.hidden ? ouvertes.delete(l.id) : ouvertes.add(l.id);
                });
                return el('div', {}, [ligne, detail]);
            }
            return ligne;
        }) : [el('div', { className: 'dbg-vide', textContent: 'Aucun message pour ce filtre.' })]));
        if (colle) liste.scrollTop = liste.scrollHeight;
    }

    function basculer(ouvrir = !etat.ouverte) {
        etat.ouverte = ouvrir;
        ecrire('dbg-ouverte', ouvrir ? '1' : '0');
        dessiner();
        if (ouvrir) liste.scrollTop = liste.scrollHeight;
    }

    for (const n of NIVEAUX) puces[n].addEventListener('click', () => { etat.niveaux.has(n) ? etat.niveaux.delete(n) : etat.niveaux.add(n); dessiner(); });
    choixCat.addEventListener('change', () => { etat.cat = choixCat.value; dessiner(); });
    recherche.addEventListener('input', () => { etat.texte = recherche.value; dessiner(); });
    bouton.addEventListener('click', () => basculer(true));
    document.addEventListener('keydown', (e) => { if (e.key === 'F2' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); basculer(); } });
    window.addEventListener('resize', () => { if (etat.ouverte) dessinerEtat(); });

    // Les ajouts en rafale (tuiles, re-rendus) ne redessinent qu'une fois par image.
    let enAttente = false;
    journal.abonner(() => { if (enAttente) return; enAttente = true; requestAnimationFrame(() => { enAttente = false; dessiner(); }); });

    // Badge de zoom de la carte régionale : posé dès que la carte existe, mis à jour à chaque zoom.
    let carteSuivie = null;
    setInterval(() => {
        const carte = window.__regionalMap;
        if (!carte || carte === carteSuivie) return;
        carteSuivie = carte;
        const badge = el('div', { className: 'dbg-zoom-carte', textContent: 'z' + carte.getZoom() });
        carte.getContainer().appendChild(badge);
        carte.on('zoom zoomend', () => { badge.textContent = 'z' + carte.getZoom(); if (etat.ouverte) dessinerEtat(); });
        if (etat.ouverte) dessinerEtat();
    }, 1000);

    dessiner();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && !window.__debugConsole) installer();
