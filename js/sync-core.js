// Synchronisation par code secret : partie métier, sans DOM (testable sous Node 24, WebCrypto).
//
// Le code secret (128 bits tirés au hasard) donne deux valeurs par HKDF-SHA-256 :
//  - un identifiant (64 hex) : seul transmis au serveur, il range le bloc ;
//  - une clé AES-GCM 256 bits : ne quitte jamais l'appareil, elle chiffre le bloc.
// Le serveur ne voit donc qu'un bloc illisible, rangé sous un identifiant sans lien avec le pilote.
// Code perdu = données du serveur perdues : personne ne peut le retrouver.

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 signes, sans 0/O ni 1/I
const OCTETS_CODE = 16;
const SIGNES_CODE = 26; // 26 × 5 bits ≥ 128 bits

// Réglages repris d'un appareil à l'autre. Le code lui-même et l'état de synchro n'en font jamais partie.
export const CLES_SYNCHRO = [
    'ac-fleet', 'ac-active-id', 'favorites', 'startup-favorite', 'wb-local-min',
    'mt-notam-radius', 'mt-basemap', 'prevol-lang', 'theme-mode', 'theme-chosen', 'pilote-qualif-nuit',
];
export const PREFIXES_SYNCHRO = ['ac-wb-loads-'];
export function estCleSynchro(k) {
    return CLES_SYNCHRO.includes(k) || PREFIXES_SYNCHRO.some(p => String(k).startsWith(p));
}

const cryptoApi = () => globalThis.crypto;

function versBase32(octets) {
    let bits = 0, val = 0, out = '';
    for (const o of octets) {
        val = (val << 8) | o; bits += 8;
        while (bits >= 5) { out += ALPHABET[(val >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits > 0) out += ALPHABET[(val << (5 - bits)) & 31];
    return out;
}
function depuisBase32(texte) {
    let bits = 0, val = 0;
    const out = [];
    for (const c of texte) {
        const i = ALPHABET.indexOf(c);
        if (i < 0) return null;
        val = (val << 5) | i; bits += 5;
        if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
    }
    return new Uint8Array(out.slice(0, OCTETS_CODE));
}

export function nouveauCode() {
    return formaterCode(versBase32(cryptoApi().getRandomValues(new Uint8Array(OCTETS_CODE))));
}
// Groupes de 4 signes séparés par des tirets, pour la lecture et la saisie.
export function formaterCode(brut) {
    return String(brut).match(/.{1,4}/g).join('-');
}
// Saisie tolérante : minuscules, espaces et tirets acceptés. Les signes ambigus (0, O, 1, I)
// n'existent pas dans l'alphabet : une saisie qui en contient est refusée plutôt que devinée.
export function normaliserCode(saisie) {
    const s = String(saisie || '').toUpperCase().replace(/[\s-]/g, '');
    if (s.length !== SIGNES_CODE || [...s].some(c => !ALPHABET.includes(c))) return null;
    return formaterCode(s);
}

async function deriver(code) {
    const brut = depuisBase32(String(code).replace(/-/g, ''));
    if (!brut || brut.length !== OCTETS_CODE) throw new Error('code invalide');
    const subtle = cryptoApi().subtle;
    const base = await subtle.importKey('raw', brut, 'HKDF', false, ['deriveBits', 'deriveKey']);
    const sel = new TextEncoder().encode('prevol-sync-v1');
    const idBits = await subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: sel, info: new TextEncoder().encode('identifiant') }, base, 256);
    const cle = await subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: sel, info: new TextEncoder().encode('chiffrement') },
        base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const id = [...new Uint8Array(idBits)].map(b => b.toString(16).padStart(2, '0')).join('');
    return { id, cle };
}
export async function identifiantDuCode(code) { return (await deriver(code)).id; }

function b64(octets) {
    let s = '';
    for (const o of octets) s += String.fromCharCode(o);
    return btoa(s);
}
function deB64(texte) {
    const s = atob(texte);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
}

export async function chiffrer(code, contenu) {
    const { cle } = await deriver(code);
    const iv = cryptoApi().getRandomValues(new Uint8Array(12));
    const clair = new TextEncoder().encode(JSON.stringify(contenu));
    const ct = new Uint8Array(await cryptoApi().subtle.encrypt({ name: 'AES-GCM', iv }, cle, clair));
    const tout = new Uint8Array(iv.length + ct.length);
    tout.set(iv); tout.set(ct, iv.length);
    return b64(tout);
}
// Lève une erreur si le bloc a été modifié ou chiffré avec un autre code (contrôle d'intégrité GCM).
export async function dechiffrer(code, blob) {
    const { cle } = await deriver(code);
    const tout = deB64(blob);
    const clair = await cryptoApi().subtle.decrypt({ name: 'AES-GCM', iv: tout.slice(0, 12) }, cle, tout.slice(12));
    return JSON.parse(new TextDecoder().decode(clair));
}

export async function chiffrerOctets(code, octets) {
    const { cle } = await deriver(code);
    const iv = cryptoApi().getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await cryptoApi().subtle.encrypt({ name: 'AES-GCM', iv }, cle, octets));
    const tout = new Uint8Array(iv.length + ct.length);
    tout.set(iv); tout.set(ct, iv.length);
    return b64(tout);
}
export async function dechiffrerOctets(code, blob) {
    const { cle } = await deriver(code);
    const tout = deB64(blob);
    return new Uint8Array(await cryptoApi().subtle.decrypt({ name: 'AES-GCM', iv: tout.slice(0, 12) }, cle, tout.slice(12)));
}
const _clesVols = new Map();
export async function identifiantVol(code, volId) {
    let cle = _clesVols.get(code);
    if (!cle) {
        const brut = depuisBase32(String(code).replace(/-/g, ''));
        if (!brut || brut.length !== OCTETS_CODE) throw new Error('code invalide');
        const subtle = cryptoApi().subtle;
        const base = await subtle.importKey('raw', brut, 'HKDF', false, ['deriveKey']);
        cle = await subtle.deriveKey(
            { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('prevol-sync-v1'), info: new TextEncoder().encode('vols') },
            base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
        _clesVols.set(code, cle);
    }
    const sig = await cryptoApi().subtle.sign('HMAC', cle, new TextEncoder().encode(String(volId)));
    return [...new Uint8Array(sig).slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Réglages à synchroniser, lus dans un stockage de type localStorage (triés : empreinte stable).
export function lireReglages(stockage) {
    const donnees = {};
    const cles = [];
    for (let i = 0; i < stockage.length; i++) {
        const k = stockage.key(i);
        if (k && estCleSynchro(k)) cles.push(k);
    }
    for (const k of cles.sort()) donnees[k] = stockage.getItem(k);
    return donnees;
}
// Remplace les réglages synchronisés par ceux du serveur, tout ou rien : les écritures d'abord (elles seules peuvent
// échouer, stockage plein), les suppressions ensuite. En cas d'échec, les clés déjà écrites reprennent leur valeur
// d'avant et rien n'est supprimé : un état mélangé dépareillerait la flotte et l'avion actif.
// Renvoie { ok, changes } (changes : nombre de clés changées).
export function ecrireReglages(stockage, donnees) {
    if (!donnees || typeof donnees !== 'object' || Array.isArray(donnees)) return { ok: false, changes: 0 };
    const actuels = lireReglages(stockage);
    const ecrites = [];
    try {
        for (const [k, v] of Object.entries(donnees)) {
            if (!estCleSynchro(k) || typeof v !== 'string' || actuels[k] === v) continue;
            stockage.setItem(k, v);
            ecrites.push(k);
        }
    } catch {
        for (const k of ecrites) {
            try { k in actuels ? stockage.setItem(k, actuels[k]) : stockage.removeItem(k); } catch { }
        }
        return { ok: false, changes: 0 };
    }
    let changes = ecrites.length;
    for (const k of Object.keys(actuels)) {
        if (!(k in donnees)) { stockage.removeItem(k); changes++; }
    }
    return { ok: true, changes };
}
export function empreinte(donnees) {
    const s = JSON.stringify(donnees);
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16);
}

// Que faire, d'après la version vue au dernier échange (etat) et ce qu'on trouve ?
//  - local inchangé, serveur inchangé       → 'rien'
//  - local changé, serveur inchangé         → 'envoyer'
//  - local inchangé, serveur changé         → 'recevoir'
//  - les deux ont changé                    → 'conflit' (le pilote choisit)
// Première synchro de l'appareil (pas d'état) : 'envoyer' si le serveur est vide, sinon 'conflit',
// sauf si les deux contenus sont déjà identiques.
export function decider({ etat, empreinteLocale, revServeur, empreinteServeur }) {
    if (!etat) {
        if (!revServeur) return 'envoyer';
        return empreinteServeur === empreinteLocale ? 'aligner' : 'conflit';
    }
    if (!revServeur) return 'absent';
    if (revServeur < etat.rev) return empreinteServeur === empreinteLocale ? 'aligner' : 'conflit';
    const localChange = empreinteLocale !== etat.empreinte;
    const serveurChange = revServeur !== etat.rev;
    if (!localChange && !serveurChange) return 'rien';
    if (localChange && !serveurChange) return 'envoyer';
    if (!localChange && serveurChange) return 'recevoir';
    return empreinteServeur === empreinteLocale ? 'aligner' : 'conflit';
}
