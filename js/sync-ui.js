// Synchronisation par code secret : interface et échanges avec sync/sync.php.
// Prod et canal test ont chacun leur base (voir sync/sync.php) : un code créé sur l'un est inconnu de l'autre.
import { urlSynchro } from './demenagement.js';
import { state, I18N, escapeHtml } from './core.js';
import {
    nouveauCode, normaliserCode, identifiantDuCode, identifiantVol, chiffrer, dechiffrer,
    lireReglages, ecrireReglages, empreinte, decider,
} from './sync-core.js';
import { buildQrDataUrl } from './permalink.js';
import { confirmerIntegre } from './confirm-modal.js';

const URL_SERVEUR = urlSynchro(typeof location !== 'undefined' ? location : null);
const LS_CODE = 'sync-code';
const LS_ETAT = 'sync-etat';
const LS_VOLS_EFFACES = 'sync-vols-effaces';
// Lien du QR code : l'adresse de l'appli ouverte (prod ou canal test), pour retomber sur la même base.
const adresseAppli = () => new URL('./', location.href).href;

export function syncDisponible() {
    return typeof location !== 'undefined' && typeof fetch === 'function';
}
const t = (k) => (I18N[state.lang] || I18N.fr)[k] ?? I18N.fr[k] ?? k;

// Sur le canal test, js/canal-test.js préfixe les clés (« test: ») dans getItem/setItem mais pas
// dans key() : on ne liste que les clés du canal, sans leur préfixe.
function stockage() {
    const ls = window.localStorage;
    const test = /^\/test(\/|$)/.test(location.pathname);
    const cles = [];
    for (let i = 0; i < ls.length; i++) {
        const k = ls.key(i);
        if (!k) continue;
        if (!test) cles.push(k);
        else if (k.startsWith('test:')) cles.push(k.slice(5));
    }
    return {
        length: cles.length, key: (i) => cles[i] ?? null,
        getItem: (k) => ls.getItem(k), setItem: (k, v) => ls.setItem(k, v), removeItem: (k) => ls.removeItem(k),
    };
}
const lireCode = () => { try { return localStorage.getItem(LS_CODE); } catch { return null; } };
const lireEtat = () => { try { return JSON.parse(localStorage.getItem(LS_ETAT)) || null; } catch { return null; } };
const ecrireEtat = (e) => { try { e ? localStorage.setItem(LS_ETAT, JSON.stringify(e)) : localStorage.removeItem(LS_ETAT); } catch { } };

const erreurDebit = (r) => t(r.json?.erreur === 'plafond du jour' ? 'syncErrJour' : 'syncErrDebit');

async function appel(methode, id, corps, suite = '') {
    const url = methode === 'POST' ? URL_SERVEUR : `${URL_SERVEUR}?id=${id}${suite}`;
    const res = await fetch(url, {
        method: methode, cache: 'no-store',
        headers: corps ? { 'Content-Type': 'application/json' } : undefined,
        body: corps ? JSON.stringify(corps) : undefined,
        signal: AbortSignal.timeout(15000),
    });
    let json = null;
    try { json = await res.json(); } catch { }
    return { status: res.status, json };
}

let _enCours = null;
// choix : 'local' ou 'serveur' pour trancher un conflit. Renvoie
// { action, recu? , conflit?, absent?, majServeur?, erreur? }.
export function synchroniser(choix = null) {
    // Un choix du pilote (« Garder ces réglages ») arrivé pendant une synchro en cours est rejoué après elle,
    // au lieu d'être perdu (audit du 06/12/2026).
    if (_enCours && choix) return _enCours.catch(() => null).then(() => synchroniser(choix));
    if (!_enCours) _enCours = _synchroniser(choix).finally(() => { _enCours = null; });
    return _enCours;
}
async function _synchroniser(choix, essai = 1) {
    const code = lireCode();
    if (!code) return { action: 'aucun-code' };
    const id = await identifiantDuCode(code);
    const st = stockage();
    const locales = lireReglages(st);
    const empLocale = empreinte(locales);

    const lu = await appel('GET', id);
    let revServeur = 0, donneesServeur = null, majServeur = null;
    if (lu.status === 200 && (!Number.isInteger(lu.json?.rev) || typeof lu.json?.blob !== 'string')) {
        return { action: 'erreur', erreur: t('syncErrServeur') }; // réponse qui n'est pas celle de sync.php
    }
    if (lu.status === 200) {
        revServeur = lu.json.rev;
        majServeur = lu.json.maj;
        try { donneesServeur = (await dechiffrer(code, lu.json.blob)).donnees || {}; }
        catch { return { action: 'erreur', erreur: t('syncErrBloc') }; }
    } else if (lu.status !== 404) {
        return { action: 'erreur', erreur: lu.status === 429 ? erreurDebit(lu) : t('syncErrServeur') };
    }
    const empServeur = donneesServeur ? empreinte(donneesServeur) : null;
    let action = decider({ etat: lireEtat(), empreinteLocale: empLocale, revServeur, empreinteServeur: empServeur });
    if (action === 'absent') {
        if (choix !== 'local') return { action, absent: true };
        action = 'envoyer';
    }
    if (action === 'conflit') {
        if (choix === 'local') action = 'envoyer';
        else if (choix === 'serveur') action = 'recevoir';
        else return { action, conflit: true, majServeur };
    }
    const maintenant = Date.now();
    if (action === 'rien' || action === 'aligner') {
        ecrireEtat({ rev: revServeur, empreinte: empLocale, date: maintenant });
        return { action };
    }
    if (action === 'recevoir') {
        // Échec (stockage plein) : rien n'a changé ici et l'état n'est pas noté, la prochaine synchro réessaie.
        const ecrit = ecrireReglages(st, donneesServeur);
        if (!ecrit.ok) return { action: 'erreur', erreur: t('syncErrStockage'), stockagePlein: true };
        ecrireEtat({ rev: revServeur, empreinte: empreinte(lireReglages(stockage())), date: maintenant });
        return { action, recu: ecrit.changes > 0 };
    }
    const blob = await chiffrer(code, { v: 1, maj: maintenant, donnees: locales });
    const env = await appel('POST', id, { id, rev: revServeur, blob });
    if (env.status === 409 && essai < 2) return _synchroniser(choix, essai + 1);
    if (env.status !== 200) {
        return { action: 'erreur', erreur: env.status === 413 ? t('syncErrTaille') : env.status === 429 ? erreurDebit(env) : t('syncErrServeur') };
    }
    ecrireEtat({ rev: env.json.rev, empreinte: empLocale, date: maintenant });
    return { action };
}

const VOLS_INTERVALLE_MS = 60000;
const VOLS_REQUETES_MAX = 12;
let _volsEnCours = null, _volsDernier = 0, _volsRelance = false;
export function synchroniserVols({ force = false } = {}) {
    if (_volsEnCours) { if (force) _volsRelance = true; return _volsEnCours; }
    if (!force && Date.now() - _volsDernier < VOLS_INTERVALLE_MS) return Promise.resolve(null);
    _volsDernier = Date.now();
    _volsEnCours = _synchroniserVols().catch(() => null).finally(() => {
        _volsEnCours = null;
        if (_volsRelance) { _volsRelance = false; synchroniserVols({ force: true }); }
    });
    return _volsEnCours;
}
async function _synchroniserVols() {
    const code = lireCode();
    if (!code) return null;
    const [gv, sv] = await Promise.all([import('./gps-vols.js'), import('./sync-vols.js')]);
    const id = await identifiantDuCode(code);
    let budget = VOLS_REQUETES_MAX;

    const attente = gv.effacementsEnAttente();
    const envoyes = [];
    for (const e of attente) {
        if (budget <= 0) break;
        budget--;
        const r = await appel('DELETE', id, null, `&vol=${await identifiantVol(code, e.id)}${e.purge ? '&purge=1' : ''}`);
        if (r.status !== 200) break;
        envoyes.push(e.id);
    }
    gv.oublierEffacements(envoyes);
    const ignores = await Promise.all(attente.filter(e => !envoyes.includes(e.id)).map(e => identifiantVol(code, e.id)));

    if (budget-- <= 0) return null;
    const liste = await appel('GET', id, null, '&vols=liste');
    if (liste.status !== 200 || !Array.isArray(liste.json?.vols)) return null;
    const tous = await gv.volAll();
    const locaux = await Promise.all(tous.map(async v => ({
        id: v.id, v: await identifiantVol(code, v.id), termine: !!v.endedAt && (v.pts?.length || 0) >= 2,
    })));
    const plan = sv.planifierVols({ locaux, serveur: liste.json.vols, ignores });
    let recus = 0;
    for (const lid of plan.aEffacerIci) { await gv.volDel(lid); recus++; }

    for (let i = 0; i < plan.aRecevoir.length && budget > 0; i += sv.VOLS_PAR_ENVOI) {
        budget--;
        const r = await appel('GET', id, null, `&vols=${plan.aRecevoir.slice(i, i + sv.VOLS_PAR_ENVOI).join(',')}`);
        if (r.status !== 200 || !Array.isArray(r.json?.vols)) break;
        for (const { blob } of r.json.vols) {
            try {
                const vol = await sv.deballerVol(code, blob);
                if (await gv.volSave(vol, null, null, { signaler: false })) recus++;
            } catch { }
        }
    }

    const parId = new Map(tous.map(v => [v.id, v]));
    let lot = [];
    const envoyerLot = async () => {
        if (!lot.length) return true;
        budget--;
        const r = await appel('POST', id, { id, vols: lot });
        lot = [];
        return r.status === 200;
    };
    for (const lid of plan.aEnvoyer) {
        if (budget <= 0) break;
        const vol = parId.get(lid);
        const blob = vol ? await sv.emballerVol(code, vol) : null;
        if (!blob) continue;
        lot.push({ v: await identifiantVol(code, lid), blob });
        if (lot.length >= sv.VOLS_PAR_ENVOI && !await envoyerLot()) { lot = []; break; }
    }
    if (budget > 0) await envoyerLot();

    if (recus) gv.evenementsVols.dispatchEvent(new Event('recus'));
    return { recus };
}

// ─── Fenêtre ─────────────────────────────────────────────────────────────
let _codePropose = null;
let _codeVisible = false;
let _message = null;
let _parLien = false;

function _overlay() {
    let o = document.getElementById('sync-overlay');
    if (o) return o;
    o = document.createElement('div');
    o.id = 'sync-overlay';
    o.className = 'fleet-overlay';
    o.innerHTML = `<div class="fleet-modal" role="dialog" aria-modal="true" aria-labelledby="sync-titre">
        <div class="fleet-modal-header">
            <h2 id="sync-titre"><i data-lucide="refresh-cw" class="icon-sm"></i><span></span></h2>
            <button class="fleet-close" data-act="fermer"><i data-lucide="x" class="icon-sm"></i></button>
        </div>
        <div id="sync-contenu" class="fleet-content"></div>
    </div>`;
    o.addEventListener('click', (e) => {
        if (e.target === o) { fermerSynchro(); return; }
        const b = e.target.closest('[data-act]');
        if (b) _agir(b.dataset.act);
    });
    document.body.appendChild(o);
    return o;
}
function _echap(e) { if (e.key === 'Escape') fermerSynchro(); }
export function ouvrirSynchro({ codeSaisi = null, parLien = false } = {}) {
    const o = _overlay();
    _codePropose = null; _codeVisible = false; _message = null; _parLien = parLien;
    _rendre(codeSaisi);
    o.style.display = 'flex';
    document.addEventListener('keydown', _echap);
}
function ouvrirConflit() {
    ouvrirSynchro();
    _message = { conflit: true };
    _rendre();
}
function ouvrirAbsent() {
    ouvrirSynchro();
    _message = { absent: true };
    _rendre();
}
// Synchro automatique qui n'a pas pu écrire les réglages reçus : le pilote doit le savoir.
function ouvrirStockagePlein(r) {
    ouvrirSynchro();
    _message = { texte: r.erreur, erreur: true };
    _rendre();
}
export function fermerSynchro() {
    const o = document.getElementById('sync-overlay');
    if (o) o.style.display = 'none';
    document.removeEventListener('keydown', _echap);
}

const bouton = (act, texte, principal = false) =>
    `<button type="button" class="${principal ? 'btn-primary' : 'btn-secondary'}" data-act="${act}" style="margin:var(--sp-1) var(--sp-2) var(--sp-1) 0">${escapeHtml(texte)}</button>`;
const para = (texte, style = '') => `<p style="font-size:var(--fs-corps);line-height:1.5;margin:0 0 var(--sp-3);${style}">${texte}</p>`;
function _blocCode(code) {
    const lien = `${adresseAppli()}#sync=${code}`;
    const qr = buildQrDataUrl(lien, 180);
    return `<div style="text-align:center;margin:var(--sp-3) 0">
        <div style="font-family:monospace;font-size:var(--fs-sous);font-weight:700;letter-spacing:1px;word-break:break-all">${escapeHtml(code)}</div>
        ${qr ? `<img src="${qr}" alt="${escapeHtml(t('syncQrAlt'))}" style="margin-top:var(--sp-2);background:#fff;padding:4px;border-radius:6px;max-width:180px">` : ''}
    </div>`;
}

function _rendre(codeSaisi = null) {
    const o = _overlay();
    o.querySelector('#sync-titre span').textContent = t('syncTitre');
    o.querySelector('[data-act="fermer"]').setAttribute('aria-label', t('syncFermer'));
    const c = o.querySelector('#sync-contenu');
    const code = lireCode();
    const msg = _message ? para(escapeHtml(_message.texte), `color:${_message.erreur ? 'var(--c-bad)' : 'var(--text-muted, inherit)'};font-weight:600`) : '';
    let html = '';
    if (_message?.conflit) {
        html = para(escapeHtml(t('syncConflit'))) + bouton('garder-local', t('syncGarderLocal'), true) + bouton('prendre-serveur', t('syncPrendreServeur'));
    } else if (_message?.absent) {
        html = para(escapeHtml(t('syncAbsent'))) + bouton('garder-local', t('syncRenvoyer'), true) + bouton('desactiver', t('syncDesactiver'));
    } else if (code) {
        const etat = lireEtat();
        const affiche = _codeVisible ? _blocCode(code)
            : `<div style="font-family:monospace;font-size:var(--fs-sous);margin:var(--sp-3) 0">${escapeHtml(code.slice(0, 4))}-••••-••••-••••-••••-••••-••</div>`;
        html = para(escapeHtml(t('syncActif'))) + affiche
            + bouton('voir-code', _codeVisible ? t('syncMasquerCode') : t('syncVoirCode'))
            + para(escapeHtml(etat?.date ? `${t('syncDerniere')} ${new Date(etat.date).toLocaleString()}` : t('syncJamais')), 'margin-top:var(--sp-3);font-size:var(--fs-legende)')
            + msg
            + bouton('synchroniser', t('syncMaintenant'), true)
            + '<div style="margin-top:var(--sp-4)">' + bouton('desactiver', t('syncDesactiver')) + bouton('effacer', t('syncEffacer')) + '</div>';
    } else if (_codePropose) {
        html = para(escapeHtml(t('syncNouveauCode'))) + _blocCode(_codePropose)
            + para(`<strong>${escapeHtml(t('syncAvertissement'))}</strong>`, 'color:var(--c-warn)')
            + bouton('activer-nouveau', t('syncActiver'), true) + bouton('annuler', t('syncAnnuler'));
    } else {
        html = para(escapeHtml(t('syncIntro'))) + para(escapeHtml(t('syncConfidentialite')), 'font-size:var(--fs-legende)')
            + msg
            + bouton('creer', t('syncCreer'), true)
            + `<div style="margin-top:var(--sp-4)"><label for="sync-saisie" style="font-size:var(--fs-corps);display:block;margin-bottom:var(--sp-1)">${escapeHtml(t('syncSaisirLbl'))}</label>
               <input id="sync-saisie" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false"
                 placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX" value="${escapeHtml(codeSaisi || '')}"
                 style="width:100%;box-sizing:border-box;font-family:monospace;font-size:var(--fs-corps);padding:var(--sp-2)"></div>`
            + (_parLien ? para(escapeHtml(t('syncLienRecu')), 'margin-top:var(--sp-3);color:var(--c-warn);font-weight:600') : '')
            + bouton('utiliser', t('syncUtiliser'));
    }
    c.innerHTML = html;
    if (window.lucide) window.lucide.createIcons();
}

async function _lancer(choix = null) {
    _message = { texte: t('syncEnCours') };
    _rendre();
    let r;
    try { r = await synchroniser(choix); } catch { r = { action: 'erreur', erreur: t('syncErrReseau') }; }
    if (r.conflit) { _message = { conflit: true }; _rendre(); return; }
    if (r.absent) { _message = { absent: true }; _rendre(); return; }
    if (r.action === 'erreur') { _message = { texte: r.erreur, erreur: true }; _rendre(); return; }
    if (!r.recu) await synchroniserVols({ force: true });
    if (r.recu) { _message = { texte: t('syncRecu') }; _rendre(); setTimeout(() => location.reload(), 1200); return; }
    _message = { texte: r.action === 'envoyer' ? t('syncEnvoye') : t('syncAJour') };
    _rendre();
}

async function _agir(act) {
    if (act === 'fermer' || act === 'annuler') { _codePropose = null; act === 'fermer' ? fermerSynchro() : _rendre(); return; }
    if (act === 'creer') { _codePropose = nouveauCode(); _message = null; _rendre(); return; }
    if (act === 'activer-nouveau') {
        localStorage.setItem(LS_CODE, _codePropose); ecrireEtat(null); _codePropose = null;
        await _lancer(); return;
    }
    if (act === 'utiliser') {
        const code = normaliserCode(document.getElementById('sync-saisie')?.value);
        if (!code) { _message = { texte: t('syncCodeInvalide'), erreur: true }; _rendre(document.getElementById('sync-saisie')?.value); return; }
        localStorage.setItem(LS_CODE, code); ecrireEtat(null);
        await _lancer(); return;
    }
    if (act === 'voir-code') { _codeVisible = !_codeVisible; _rendre(); return; }
    if (act === 'synchroniser') { await _lancer(); return; }
    if (act === 'garder-local') { await _lancer('local'); return; }
    if (act === 'prendre-serveur') { await _lancer('serveur'); return; }
    if (act === 'desactiver') {
        if (!await confirmerIntegre({ titre: t('syncDesactiver'), message: t('syncConfirmDesactiver'), ok: t('syncDesactiver'), icone: 'log-out' })) return;
        localStorage.removeItem(LS_CODE); localStorage.removeItem(LS_VOLS_EFFACES); ecrireEtat(null); _message = null; _rendre(); return;
    }
    if (act === 'effacer') {
        if (!await confirmerIntegre({ titre: t('syncEffacer'), message: t('syncConfirmEffacer'), ok: t('syncEffacer') })) return;
        try {
            const r = await appel('DELETE', await identifiantDuCode(lireCode()));
            if (r.status !== 200) throw new Error();
            localStorage.removeItem(LS_CODE); localStorage.removeItem(LS_VOLS_EFFACES); ecrireEtat(null);
            _message = { texte: t('syncEfface') };
        } catch { _message = { texte: t('syncErrServeur'), erreur: true }; }
        _rendre();
    }
}

// ─── Démarrage ───────────────────────────────────────────────────────────
let _minuterie = null;
function _programmer() {
    clearTimeout(_minuterie);
    _minuterie = setTimeout(async () => {
        try {
            const r = await synchroniser();
            if (r.conflit) ouvrirConflit();
            else if (r.absent) ouvrirAbsent();
            else if (r.stockagePlein) ouvrirStockagePlein(r);
        } catch { }
    }, 4000);
}
export function initSynchro() {
    if (!syncDisponible()) return;
    const menu = document.getElementById('settings-menu');
    if (menu && !document.getElementById('btn-sync')) {
        const b = document.createElement('button');
        b.id = 'btn-sync';
        b.className = 'settings-item';
        b.title = t('syncTitre');
        b.innerHTML = `<i data-lucide="refresh-cw" class="icon-sm"></i><span>${escapeHtml(t('syncMenu'))}</span>`;
        b.addEventListener('click', () => ouvrirSynchro());
        menu.querySelector('#btn-fleet')?.after(b);
        if (window.lucide) window.lucide.createIcons();
    }
    // Lien du QR code : #sync=<code> ouvre la fenêtre, code prérempli (le fragment n'est jamais envoyé au serveur).
    const m = location.hash.match(/(?:^#|&)sync=([A-Za-z0-9-]+)/);
    if (m) {
        history.replaceState(null, '', location.pathname + location.search);
        if (!lireCode()) ouvrirSynchro({ codeSaisi: m[1], parLien: true });
    }
    if (!lireCode()) return;
    // Au lancement, puis après chaque changement de flotte et quand l'appli passe en arrière-plan.
    // Une réception au lancement recharge la page une fois, pour que tout l'affichage la reprenne.
    setTimeout(async () => {
        try {
            const r = await synchroniser();
            if (r.conflit) ouvrirConflit();
            else if (r.absent) ouvrirAbsent();
            else if (r.stockagePlein) ouvrirStockagePlein(r);
            else if (r.recu && !sessionStorage.getItem('sync-recharge')) {
                sessionStorage.setItem('sync-recharge', '1');
                location.reload();
                return;
            }
            if (r.action !== 'erreur') await synchroniserVols();
        } catch { }
    }, 1500);
    document.addEventListener('fleet-changed', _programmer);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') synchroniser().then(() => synchroniserVols()).catch(() => {});
    });
    let minuterieVols = null;
    import('./gps-vols.js').then(gv => gv.evenementsVols.addEventListener('changement', () => {
        clearTimeout(minuterieVols);
        minuterieVols = setTimeout(() => synchroniserVols({ force: true }), 4000);
    })).catch(() => {});
}
