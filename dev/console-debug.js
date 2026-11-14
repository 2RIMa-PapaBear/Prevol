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
    const etatBarre = el('div', { className: 'dbg-etat' });
    const liste = el('div', { className: 'dbg-liste' });
    liste.setAttribute('role', 'log');

    panneau.append(
        el('header', { className: 'dbg-tete' }, [
            el('strong', { className: 'dbg-titre', textContent: 'Console de debug' }),
            ...Object.values(puces), choixCat, recherche,
            el('span', { className: 'dbg-espace' }),
            btn('Revérifier', 'Relance la vérification des données (cycles AIRAC, fréquences, service worker)', () => actions.verifierDonnees()),
            btn('Vider le cache', 'Désenregistre le service worker, vide ses caches et recharge la page', () => actions.viderServiceWorker()),
            btn('Copier', 'Copie les lignes affichées dans le presse-papiers', () => navigator.clipboard?.writeText(texteJournal(journal.filtrer(filtre()))).catch(() => {})),
            btn('Effacer', 'Efface le journal', () => journal.vider()),
            btn('Taille', 'Change la hauteur de la console', () => { etat.taille = (etat.taille + 1) % TAILLES.length; ecrire('dbg-taille', String(etat.taille)); dessiner(); }),
            btn('Masquer', 'Masque la console (F2)', () => basculer(false)),
        ]),
        etatBarre, liste,
    );
    document.body.append(bouton, panneau);

    const filtre = () => ({ niveaux: [...etat.niveaux], cat: etat.cat, texte: etat.texte });
    const heure = (t) => new Date(t).toTimeString().slice(0, 8);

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
            if (l.detail) {
                ligne.classList.add('dbg-depliable');
                ligne.title = 'Cliquer pour le détail';
                const detail = el('pre', { className: 'dbg-detail', textContent: l.detail, hidden: true });
                ligne.addEventListener('click', () => { detail.hidden = !detail.hidden; });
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
