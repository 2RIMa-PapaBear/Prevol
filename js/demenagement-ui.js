import { I18N, escapeHtml } from './core.js';
import {
    NOUVELLE_ORIGINE, ANCIENNES_ORIGINES, PAGE_ACCUEIL, CLE_DEMENAGE, MSG,
    doitDemenager, cibleNouvelle, estAncienneOrigine, aDesDonnees, exporterTout, importerTout, paquetValide, paquetRetenu, resume,
} from './demenagement.js';

const textes = (lang) => I18N[lang] || I18N.fr;

export function boutonsBandeau(t, passerelle = false) {
    return [
        { action: 'emporter', libelle: t.demBouton, principal: true },
        passerelle ? { action: 'continuer', libelle: t.demSansDonnees } : { action: 'fermer', libelle: t.demPlusTard },
    ];
}

export async function proposerDemenagement(lang = 'fr', { passerelle = false } = {}) {
    if (!doitDemenager(location)) return;
    let deja = null;
    try { deja = localStorage.getItem(CLE_DEMENAGE); } catch { }
    if (deja || !(await aDesDonnees(window).catch(() => true))) { location.replace(cibleNouvelle(location)); return; }
    if (document.getElementById('bandeau-demenagement')) return;
    const t = textes(lang);
    const b = document.createElement('div');
    b.id = 'bandeau-demenagement';
    b.setAttribute('role', 'alert');
    b.style.cssText = 'position:sticky;top:0;z-index:2000;display:flex;flex-wrap:wrap;align-items:center;gap:var(--sp-2);'
        + 'padding:var(--sp-2) var(--sp-3);background:#1E3A8A;color:#EFF6FF;font-size:var(--fs-corps);line-height:1.4';
    const style = 'background:none;border:1px solid #EFF6FF;color:#EFF6FF;border-radius:6px;padding:2px var(--sp-2);font-size:var(--fs-corps);cursor:pointer';
    b.innerHTML = `<span data-texte style="flex:1 1 280px">${escapeHtml(t.demBandeau)}</span>`
        + boutonsBandeau(t, passerelle).map(o => `<button type="button" data-${o.action} style="${style}${o.principal ? ';font-weight:700' : ''}">${escapeHtml(o.libelle)}</button>`).join('');
    const texte = b.querySelector('[data-texte]');
    b.querySelector('[data-fermer]')?.addEventListener('click', () => b.remove());
    b.querySelector('[data-continuer]')?.addEventListener('click', () => location.replace(cibleNouvelle(location)));
    b.querySelector('[data-emporter]').addEventListener('click', () => {
        const fenetre = window.open(NOUVELLE_ORIGINE + PAGE_ACCUEIL, 'prevol-demenagement');
        if (!fenetre) { texte.textContent = t.demBloque; return; }
        texte.textContent = t.demEnCours;
        const ecoute = async (e) => {
            if (e.origin !== NOUVELLE_ORIGINE || e.source !== fenetre) return;
            const type = e.data?.type;
            if (type === MSG.pret) {
                const paquet = await exporterTout(window);
                fenetre.postMessage({ type: MSG.paquet, paquet }, NOUVELLE_ORIGINE);
            } else if (type === MSG.fait) {
                window.removeEventListener('message', ecoute);
                try { localStorage.setItem(CLE_DEMENAGE, new Date().toISOString()); } catch { }
                texte.innerHTML = `${escapeHtml(t.demFait)} <a href="${escapeHtml(cibleNouvelle(location))}" style="color:#EFF6FF;font-weight:700">${escapeHtml(t.demOuvrir)}</a>`;
                b.querySelector('[data-emporter]').remove();
            } else if (type === MSG.refus) {
                window.removeEventListener('message', ecoute);
                texte.textContent = t.demAnnule;
            }
        };
        window.addEventListener('message', ecoute);
    });
    document.body.prepend(b);
}

export function pageDemenagement(racine = document.getElementById('demenagement')) {
    const lang = /^en\b/i.test(navigator.language || '') ? 'en' : 'fr';
    document.documentElement.lang = lang;
    const t = textes(lang);
    document.title = `${t.demTitre} · Prévol`;
    racine.innerHTML = `<h1>${escapeHtml(t.demTitre)}</h1><p data-etat></p><div data-actions class="actions"></div>`;
    const etat = racine.querySelector('[data-etat]');
    const actions = racine.querySelector('[data-actions]');
    const bouton = (libelle, action, principal = false) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.textContent = libelle;
        if (principal) el.className = 'principal';
        el.addEventListener('click', action);
        actions.append(el);
        return el;
    };
    const lienAppli = () => {
        actions.textContent = '';
        const a = document.createElement('a');
        a.href = '/';
        a.className = 'principal';
        a.textContent = t.demOuvrir;
        actions.append(a);
    };
    const opener = window.opener;
    if (!opener) { etat.textContent = t.demSansOrigine; lienAppli(); return; }
    etat.textContent = t.demAttente;
    const annoncer = () => ANCIENNES_ORIGINES.forEach((o) => { try { opener.postMessage({ type: MSG.pret }, o); } catch { } });
    annoncer();
    let essais = 0;
    const relance = setInterval(() => { if (++essais > 30) clearInterval(relance); else annoncer(); }, 1000);
    let recu = false;
    window.addEventListener('message', async (e) => {
        if (recu || !estAncienneOrigine(e.origin) || e.source !== opener || e.data?.type !== MSG.paquet) return;
        recu = true;
        clearInterval(relance);
        const paquet = e.data.paquet;
        const repondre = (type) => { try { e.source.postMessage({ type }, e.origin); } catch { } };
        if (!paquetValide(paquet)) { etat.textContent = t.demErreur; return; }
        const retenu = paquetRetenu(paquet, e.origin);
        const { reglages, enregistrements } = resume(retenu);
        const remplir = (texte) => texte.replace('{o}', e.origin).replace('{r}', reglages).replace('{e}', enregistrements);
        const importer = async () => {
            actions.textContent = '';
            etat.textContent = t.demEnCours;
            try {
                await importerTout(window, paquet, e.origin);
                const codePerdu = 'sync-code' in paquet.localStorage && !window.localStorage.getItem('sync-code');
                etat.textContent = remplir(t.demResultat) + (codePerdu ? ` ${t.demCodeIgnore}` : '');
                repondre(MSG.fait);
                lienAppli();
            } catch { etat.textContent = t.demErreur; }
        };
        const conflit = await aDesDonnees(window).catch(() => true);
        etat.textContent = [remplir(t.demConfirmer), e.origin.startsWith('https:') ? '' : t.demHttp, conflit ? t.demConflit : ''].filter(Boolean).join(' ');
        bouton(conflit ? t.demRemplacer : t.demAccepter, importer, true);
        bouton(conflit ? t.demGarder : t.demRefuser, () => { repondre(MSG.refus); etat.textContent = t.demAnnule; lienAppli(); });
    });
}
