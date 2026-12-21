import { state, escapeHtml, I18N } from './core.js';
import { bigDataUrl } from './data-base.js';
import { idbOpen, idbGet, idbPut, creerStores } from './idb.js';

let _indexPromise = null;
// Un échec n'est pas mémorisé : l'appel suivant redemande l'index (audit du 06/12/2026 ; avant, un seul échec
// réseau bloquait toutes les VAC jusqu'au rechargement de la page).
// Deux sources : les VAC du SIA (data/vac-sia, France) et celles de l'AIP belge (data/vac-be, scripts/fetch-vac-be.py).
// L'index réuni garde, pour chaque terrain belge, son dossier et son cycle AIRAC.
async function _lireIndex(chemin) {
    try {
        const r = await fetch(bigDataUrl(chemin), { cache: 'no-cache' });
        if (!r.ok) return null;
        const d = await r.json();
        return (d && Array.isArray(d.icacos)) ? d : null;
    } catch { return null; }
}
export function reunirIndexVac(sia, be) {
    if (!sia && !be) return null;
    const idx = { ...(sia || {}), airac: sia?.airac || be?.airac || '', icacos: [...(sia?.icacos || [])], dossier: {}, airacDe: {} };
    for (const code of be?.icacos || []) {
        if (idx.icacos.includes(code)) continue;
        idx.icacos.push(code);
        idx.dossier[code] = 'vac-be';
        idx.airacDe[code] = be.airac || '';
    }
    return idx;
}
const _dossierVac = (idx, code) => idx?.dossier?.[code] || 'vac-sia';
const _airacVac = (idx, code) => idx?.airacDe?.[code] ?? idx?.airac ?? '';
function loadVacIndex() {
    const p = _indexPromise ??= (async () => {
        const [sia, be] = await Promise.all([_lireIndex('data/vac-sia/index.json'), _lireIndex('data/vac-be/index.json')]);
        return reunirIndexVac(sia, be);
    })();
    p.then(d => { if (!d && _indexPromise === p) _indexPromise = null; });
    return p;
}
export function hasVac(icao) {
    const code = String(icao || '').toUpperCase();
    return loadVacIndex().then(idx => !!(idx?.icacos?.includes(code)));
}
export async function getVacIndexInfo() {
    const idx = await loadVacIndex();
    return { airac: idx?.airac || '', count: idx?.icacos?.length || 0 };
}
export async function vacUrl(icao) {
    const code = String(icao || '').toUpperCase();
    const idx = await loadVacIndex();
    const airac = _airacVac(idx, code);
    return `${bigDataUrl(`data/${_dossierVac(idx, code)}/${code}.pdf`)}${airac ? `?v=${airac}` : ''}`;
}

const IDB_NAME = 'vac-cache';
const IDB_STORE = 'vac';

function _idbOpen() { return idbOpen(IDB_NAME, 1, creerStores(IDB_STORE)); }
function _idbGet(key) { return idbGet(_idbOpen, IDB_STORE, key); }
function _idbPut(key, value) { return idbPut(_idbOpen, IDB_STORE, key, value); }
async function _idbSupprimer(key) {
    const db = await _idbOpen();
    await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
    db.close?.();
}
// Chaque carte est comparée au cycle de sa propre source : les cartes belges et françaises ne changent pas
// forcément de cycle le même jour.
async function _purgeVacCyclesAnterieurs(idx) {
    if (!idx) return;
    const db = await _idbOpen();
    const keys = await new Promise((resolve, reject) => {
        const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).getAllKeys();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
    const vieux = keys.filter(k => {
        if (typeof k !== 'string' || !k.includes(':VAC:')) return false;
        const enVigueur = _airacVac(idx, k.slice(0, k.indexOf(':VAC:')));
        return !!enVigueur && k.slice(k.lastIndexOf(':VAC:') + 5) < enVigueur;
    });
    if (!vieux.length) { db.close(); return; }
    await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        for (const k of vieux) tx.objectStore(IDB_STORE).delete(k);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
    db.close();
    console.info(`VAC : ${vieux.length} carte(s) du ou des cycles précédents purgée(s) du cache`);
}
// Carte la plus récente enregistrée pour ce terrain, quel que soit le cycle : sert quand l'index manque.
async function _derniereEnregistree(code) {
    const db = await _idbOpen();
    try {
        const keys = await new Promise((resolve, reject) => {
            const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).getAllKeys();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
        const cle = keys.filter(k => typeof k === 'string' && k.startsWith(`${code}:VAC:`)).sort().pop();
        return cle ? await _idbGet(cle) : null;
    } finally { db.close?.(); }
}
// source : 'enregistree' (IndexedDB) ou 'reseau'. stale : index indisponible, la carte enregistrée est servie
// sans pouvoir vérifier qu'elle est du cycle en vigueur.
export async function fetchVac(icao) {
    const code = String(icao || '').toUpperCase();
    const idx = await loadVacIndex();
    if (!idx) {
        // Hors ligne juste après une mise à jour : l'index manque, mais la carte est peut-être enregistrée.
        const vieille = await _derniereEnregistree(code).catch(() => null);
        return vieille?.blob instanceof Blob
            ? { blob: vieille.blob, airac: vieille.airac || null, source: 'enregistree', stale: true }
            : null;
    }
    const airac = _airacVac(idx, code) || null;
    if (!idx.icacos?.includes(code)) return null;
    const cle = `${code}:VAC:${airac}`;
    _purgeVacCyclesAnterieurs(idx).catch(() => {});

    const cached = await _idbGet(cle);
    if (cached?.blob instanceof Blob) {
        return { blob: cached.blob, airac, source: 'enregistree', cle };
    }
    try {
        const res = await fetch(`${bigDataUrl(`data/${_dossierVac(idx, code)}/${code}.pdf`)}${airac ? `?v=${airac}` : ''}`, { signal: AbortSignal.timeout(20000) });
        if (res.ok) {
            const blob = await res.blob();
            if (blob.size > 500) {
                _idbPut(cle, { airac, blob, ts: Date.now() });
                return { blob, airac, source: 'reseau', cle };
            }
        }
    } catch {  }
    return null;
}

const PDFJS_LOADER_URL = new URL('pdfjs-global.js', import.meta.url).href;
function _injectPdfjs(win) {
    return new Promise((resolve, reject) => {
        if (win.pdfjsLib) return resolve(win.pdfjsLib);
        const s = win.document.createElement('script');
        s.type = 'module';
        s.src = PDFJS_LOADER_URL;
        s.onload = () => (win.pdfjsLib ? resolve(win.pdfjsLib) : reject(new Error('pdfjsLib absent')));
        s.onerror = () => reject(new Error('pdfjs non chargé'));
        win.document.head.appendChild(s);
    });
}
let _pdfjsPromise = null;
export function loadPdfjs() {
    _pdfjsPromise ??= _injectPdfjs(window).catch(e => { _pdfjsPromise = null; throw e; });
    return _pdfjsPromise;
}
export async function vacPageImages(icao, { pxHeight = 1400, quality = 0.85, win = null } = {}) {
    if (typeof document === 'undefined') return null;
    let v = null;
    try { v = await fetchVac(icao); } catch { return null; }
    if (!v) return null;
    let host = (win && !win.closed && !win.document.hidden) ? win : window;
    for (let essai = 1; essai <= 2; essai++) {
        try {
            const lib = await _loadPdfjsIn(host);
            const data = new Uint8Array(await v.blob.arrayBuffer());
            const pdf = await lib.getDocument({ data, isEvalSupported: false }).promise;
            const pages = [];
            for (let i = 1; i <= pdf.numPages; i++) {
                const page = await pdf.getPage(i);
                const vp1 = page.getViewport({ scale: 1 });
                const scale = pxHeight / vp1.height;
                const vp = page.getViewport({ scale });
                const canvas = host.document.createElement('canvas');
                canvas.width = Math.ceil(vp.width);
                canvas.height = Math.ceil(vp.height);
                await _renderAvecGarde(page, canvas, vp);
                pages.push({ data: canvas.toDataURL('image/jpeg', quality), w: vp.width, h: vp.height });
            }
            return { airac: v.airac, pages };
        } catch (e) {
            console.warn(`VAC ${icao} : rendu échoué (essai ${essai}, hôte ${host === window ? 'fenêtre' : 'popup'}) :`, String(e?.message || e).slice(0, 80));
            if (essai === 2) return null;
            host = (host === window && win && !win.closed) ? win : window;
            await new Promise(r => setTimeout(r, 400));
        }
    }
    return null;
}
function _renderAvecGarde(page, canvas, vp, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('rendu pdfjs expiré (page masquée ?)')), timeoutMs);
        page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise
            .then(() => { clearTimeout(t); resolve(); },
                  (e) => { clearTimeout(t); reject(e); });
    });
}
async function _loadPdfjsIn(win) {
    if (win === window) return loadPdfjs();
    return _injectPdfjs(win);
}

let _ui = null;
export async function openVac(icao) {
    const code = String(icao || '').toUpperCase();
    const isFr = state.lang === 'fr';

    let data = null;
    try { data = await fetchVac(code); } catch { data = null; }
    if (!data) {
        // Jamais d'échec silencieux : le pilote qui touche « Voir » doit savoir pourquoi rien ne s'ouvre.
        const idx = await loadVacIndex().catch(() => null);
        if (idx && !idx.icacos?.includes(code)) {
            alert((I18N[state.lang] || I18N.fr).vacAbsente.replace('{code}', code));
            return false;
        }
        alert(isFr
            ? `Carte VAC de ${code} indisponible : téléchargement impossible (réseau ?) et carte non enregistrée sur cet appareil.`
            : `${code} VAC unavailable: download failed (network?) and chart not stored on this device.`);
        return false;
    }

    const lib = await loadPdfjs().catch(() => null);
    if (!lib) { window.open(await vacUrl(code), '_blank', 'noopener'); return false; }
    // PDF illisible (copie enregistrée abîmée) : message au pilote et copie effacée, la prochaine ouverture la
    // retélécharge (audit du 06/12/2026).
    let pdf;
    try {
        pdf = await lib.getDocument({ data: await data.blob.arrayBuffer(), isEvalSupported: false }).promise;
    } catch {
        if (data.cle) _idbSupprimer(data.cle).catch(() => {});
        alert((I18N[state.lang] || I18N.fr).vacIllisible.replace('{code}', code));
        return false;
    }
    // Le badge dit d'où vient la carte (enregistrée sur l'appareil ou téléchargée), pas l'état du réseau.
    const enregistree = data.source === 'enregistree';
    const trV = I18N[state.lang] || I18N.fr;
    const badge = data.stale
        ? trV.vacBadgeNonVerifie.replace('{cycle}', data.airac || '?')
        : enregistree ? trV.vacBadgeEnregistree : trV.vacBadgeTelechargee;
    const belge = _dossierVac(await loadVacIndex().catch(() => null), code) === 'vac-be';
    _buildOverlay({
        title: code,
        subtitle: belge ? trV.vacSousTitreBe : trV.vacSousTitreSia,
        icon: 'map',
        badge, badgeOk: enregistree && !data.stale,
        badgeTitle: isFr ? 'carte enregistrée sur cet appareil' : 'stored on this device',
        numPages: pdf.numPages, isFr, blobUrl: URL.createObjectURL(data.blob),
        onOut: async () => window.open(await vacUrl(code), '_blank', 'noopener'),
    });
    _ui.icao = code;
    _ui.pdf = pdf;
    await _showPage(1);
    _traceVacConsult(code);
    document.dispatchEvent(new CustomEvent('vac-consulted', { detail: { icao: code } }));
    return true;
}
const LS_VAC_SEEN = 'vac-consulted';
function _traceVacConsult(icao) {
    try {
        const m = JSON.parse(localStorage.getItem(LS_VAC_SEEN) || '{}');
        m[String(icao).toUpperCase()] = Date.now();
        localStorage.setItem(LS_VAC_SEEN, JSON.stringify(m));
    } catch {   }
}
export function getVacConsultedTs(icao) {
    try {
        const m = JSON.parse(localStorage.getItem(LS_VAC_SEEN) || '{}');
        return m[String(icao || '').toUpperCase()] || null;
    } catch { return null; }
}

// Visionneuse générique : affiche dans l'appli un PDF produit par Prévol (dossier de vol, log de nav).
// La page est ajustée à l'écran entier (largeur et hauteur), le PDF peut être imprimé, ouvert à part
// ou téléchargé. Avec `saisie` (voir pdf-saisie-ui.js), les champs du PDF se remplissent et l'on écrit
// au stylet ; impression et téléchargement prennent alors le PDF rempli.
// Renvoie false si pdf.js n'a pas pu lire le document : l'appelant garde alors son mode d'ouverture habituel.
export async function openPdfViewer(blob, { title = '', subtitle = '', filename = 'document.pdf', icon = 'file-text', saisie = null, pageInitiale = null } = {}) {
    const isFr = state.lang === 'fr';
    let pdf = null, lib = null;
    try {
        lib = await loadPdfjs();
        pdf = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
    } catch (e) {
        console.warn('visionneuse PDF indisponible :', String(e?.message || e).slice(0, 80));
        return false;
    }
    const couche = saisie ? await saisie({ pdf, lib, blob, isFr }).catch((e) => {
        console.warn('saisie PDF indisponible :', String(e?.message || e).slice(0, 80));
        return null;
    }) : null;
    _buildOverlay({
        title, subtitle, icon, numPages: pdf.numPages, isFr, fit: 'page',
        exporter: couche ? () => couche.obtenirBlob() : async () => blob,
        filename, couche,
        annotationMode: couche ? lib.AnnotationMode.DISABLE : undefined,
    });
    _ui.pdf = pdf;
    await _showPage(pageInitiale ? await pageInitiale(pdf).catch(() => 1) : 1);
    return true;
}
export function pdfViewerOuvert() { return !!_ui; }

async function _showPage(n) {
    if (!_ui?.pdf) return;
    _ui.pageNo = Math.min(_ui.numPages, Math.max(1, n));
    _ui.page = await _ui.pdf.getPage(_ui.pageNo);
    if (_ui.pageLbl) _ui.pageLbl.textContent = `${_ui.pageNo}/${_ui.numPages}`;
    if (_ui.prev) { _ui.prev.disabled = _ui.pageNo <= 1; _ui.next.disabled = _ui.pageNo >= _ui.numPages; }
    await _zoomTo(null);
}

function _buildOverlay({ title, subtitle, icon = 'map', badge = '', badgeOk = false, badgeTitle = '', numPages, isFr, fit = 'height', onOut = null, exporter = null, filename = null, couche = null, annotationMode, blobUrl = null }) {
    _closeVac();
    const ov = document.createElement('div');
    ov.id = 'vac-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:4000;background:var(--bg-color,#020617);display:flex;flex-direction:column;';
    const btn = (id, t, h, extra = '') => `<button data-vac="${id}" title="${t}" aria-label="${t}" style="background:none;border:1px solid var(--border-color,rgba(255,255,255,.15));border-radius:6px;color:var(--text-color,#F8FAFC);height:28px;cursor:pointer;font-size:var(--fs-corps);font-weight:700;${extra}">${h}</button>`;
    const ico = (n) => `<i data-lucide="${n}" style="width:14px;height:14px;"></i>`;
    const IB = 'padding:0 9px;display:flex;align-items:center;';
    const peutExporter = !!(exporter || blobUrl);
    ov.innerHTML = `
        <div style="display:flex;align-items:center;gap:8px;padding:8px 12px;background:var(--panel-bg,#0F172A);border-bottom:1px solid var(--border-color,rgba(255,255,255,.15));flex:0 0 auto;flex-wrap:wrap;">
            <i data-lucide="${escapeHtml(icon)}" style="width:16px;height:16px;color:var(--primary,#38BDF8);"></i>
            <span style="font-weight:700;font-size:var(--fs-corps);color:var(--text-color,#F8FAFC);">${escapeHtml(title)}</span>
            ${subtitle ? `<span style="font-size:var(--fs-legende);color:var(--text-muted,#94A3B8);">${escapeHtml(subtitle)}</span>` : ''}
            ${badge ? `<span data-vac="badge" title="${escapeHtml(badgeTitle)}" style="font-size:var(--fs-legende);font-weight:700;color:${badgeOk ? '#2DD4BF' : 'var(--text-muted,#94A3B8)'};border:1px solid var(--border-color,rgba(255,255,255,.15));border-radius:4px;padding:2px 7px;">${escapeHtml(badge)}</span>` : ''}
            <span style="flex:1;"></span>
            ${couche?.outilsHtml?.(btn, ico) || ''}
            ${peutExporter ? btn('print', isFr ? 'Imprimer' : 'Print', ico('printer'), IB) : ''}
            ${filename ? btn('dl', isFr ? 'Télécharger le PDF' : 'Download PDF', ico('download'), IB) : ''}
            ${btn('out', isFr ? 'Ouvrir le PDF dans un onglet' : 'Open the PDF in a tab', ico('external-link'), IB)}
            ${btn('minus', isFr ? 'Réduire' : 'Zoom out', '−', 'width:28px;')}
            <span data-vac="pct" style="font-family:'DM Mono',monospace;font-size:var(--fs-legende);color:var(--text-muted,#94A3B8);min-width:42px;text-align:center;">100%</span>
            ${btn('plus', isFr ? 'Agrandir' : 'Zoom in', '+', 'width:28px;')}
            ${btn('close', isFr ? 'Fermer (Échap)' : 'Close (Esc)', '✕', 'width:28px;background:rgb(var(--rgb-rouge) / .12);border-color:rgb(var(--rgb-rouge) / .35);color:var(--c-bad);')}
        </div>
        <div style="display:flex;align-items:center;justify-content:center;gap:8px;padding:6px 12px;background:var(--panel-bg,#0F172A);border-bottom:1px solid var(--border-color,rgba(255,255,255,.15));flex:0 0 auto;">
            ${btn('prev', isFr ? 'Page précédente' : 'Previous page', '‹', 'width:26px;')}
            <span data-vac="pagelbl" style="font-family:'DM Mono',monospace;font-size:var(--fs-legende);color:var(--text-muted,#94A3B8);min-width:34px;text-align:center;">1/${numPages}</span>
            ${btn('next', isFr ? 'Page suivante' : 'Next page', '›', 'width:26px;')}
        </div>
        <div data-vac="container" style="flex:1;overflow:auto;display:flex;align-items:flex-start;padding:14px;">
            <div data-vac="pagewrap" style="position:relative;margin:0 auto;flex:0 0 auto;box-shadow:0 1px 8px rgba(0,0,0,.35);">
                <canvas data-vac="canvas" style="display:block;"></canvas>
            </div>
        </div>`;
    document.body.appendChild(ov);
    if (window.lucide) window.lucide.createIcons({ root: ov });
    _ui = {
        overlay: ov, icao: null, fit, blobUrl, urls: _registreUrls(), onKey: null, couche, annotationMode,
        canvas: ov.querySelector('[data-vac="canvas"]'),
        wrap: ov.querySelector('[data-vac="pagewrap"]'),
        container: ov.querySelector('[data-vac="container"]'),
        pct: ov.querySelector('[data-vac="pct"]'),
        badge: ov.querySelector('[data-vac="badge"]'),
        prev: ov.querySelector('[data-vac="prev"]'),
        next: ov.querySelector('[data-vac="next"]'),
        pageLbl: ov.querySelector('[data-vac="pagelbl"]'),
        numPages, pageNo: 1,
        pdf: null, page: null, scale: null, renderTask: null,
    };
    // Le PDF exporté (rempli s'il y a des saisies) est produit à la demande. Sur mobile, l'onglet est
    // ouvert tout de suite, dans le geste de l'utilisateur, sinon le navigateur bloque la fenêtre.
    const obtenirUrl = async () => {
        if (exporter) { const b = await exporter(); return (_ui?.urls || _registreUrls()).creer(b); }
        return blobUrl;
    };
    // Échec de l'écriture du PDF rempli : le pilote le sait, au lieu d'un bouton qui ne fait rien (audit du 06/12/2026).
    const signalerEchec = (quoi, e) => {
        console.warn(`${quoi} PDF :`, e?.message);
        alert((I18N[state.lang] || I18N.fr).vacPdfEchec);
    };
    const ouvrirOnglet = async () => {
        if (onOut) { onOut(); return; }
        const w = window.open('', '_blank');
        try { const u = await obtenirUrl(); if (w) w.location.href = u; else window.open(u, '_blank'); }
        catch (e) { try { w?.close(); } catch { } signalerEchec('export', e); }
    };
    ov.querySelector('[data-vac="close"]').addEventListener('click', _closeVac);
    ov.querySelector('[data-vac="out"]').addEventListener('click', ouvrirOnglet);
    ov.querySelector('[data-vac="print"]')?.addEventListener('click', async () => {
        if (_impressionMobile()) { ouvrirOnglet(); return; }
        try { _printPdf(await obtenirUrl()); } catch (e) { signalerEchec('impression', e); }
    });
    ov.querySelector('[data-vac="dl"]')?.addEventListener('click', async () => {
        try {
            const u = await obtenirUrl();
            const a = document.createElement('a');
            a.href = u; a.download = filename;
            document.body.appendChild(a); a.click(); a.remove();
        } catch (e) { signalerEchec('téléchargement', e); }
    });
    ov.querySelector('[data-vac="plus"]').addEventListener('click', () => _zoom(1.3));
    ov.querySelector('[data-vac="minus"]').addEventListener('click', () => _zoom(1 / 1.3));
    _ui.prev?.addEventListener('click', () => _showPage(_ui.pageNo - 1));
    _ui.next?.addEventListener('click', () => _showPage(_ui.pageNo + 1));
    ov.querySelector('[data-vac="container"]').addEventListener('wheel', (e) => {
        if (e.target.closest?.('textarea')) return;
        if (!e.ctrlKey) { e.preventDefault(); _zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); }
    }, { passive: false });
    const onKey = (e) => {
        // Pendant la saisie d'un champ, les flèches et Échap restent au champ.
        if (e.target?.closest?.('input, textarea')) { if (e.key === 'Escape') e.target.blur(); return; }
        // Une fenêtre de confirmation ouverte par-dessus garde Échap pour elle.
        if (document.getElementById('confirm-modal')) return;
        if (e.key === 'Escape') _closeVac();
        if (_ui && e.key === 'ArrowLeft') _showPage(_ui.pageNo - 1);
        if (_ui && e.key === 'ArrowRight') _showPage(_ui.pageNo + 1);
    };
    _ui.onKey = onKey;
    document.addEventListener('keydown', onKey);
    couche?.brancher?.(ov);
}

function _impressionMobile() {
    return /iPad|iPhone|iPod|Android/i.test(navigator.userAgent)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
        || navigator.pdfViewerEnabled === false;
}
// Impression : le PDF est chargé dans un cadre caché et la boîte d'impression du navigateur s'ouvre
// directement. Les navigateurs mobiles n'impriment pas un PDF depuis un cadre : on l'ouvre alors
// dans un onglet, où le menu Partager / Imprimer du système prend le relais.
function _printPdf(url) {
    if (!url) return;
    if (_impressionMobile()) { window.open(url, '_blank', 'noopener'); return; }
    document.getElementById('pdf-print-frame')?.remove();
    const f = document.createElement('iframe');
    f.id = 'pdf-print-frame';
    f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    f.addEventListener('load', () => {
        try { f.contentWindow.focus(); f.contentWindow.print(); }
        catch { window.open(url, '_blank', 'noopener'); }
    }, { once: true });
    f.src = url;
    document.body.appendChild(f);
}

function _zoom(f) {
    if (!_ui?.scale) return;
    _zoomTo(_ui.scale * f);
}

async function _zoomTo(scale) {
    if (!_ui?.page) return;
    const dpr = window.devicePixelRatio || 1;
    const availH = _ui.container.clientHeight - 28;
    const viewport1 = _ui.page.getViewport({ scale: 1 });
    let fitH = availH / viewport1.height;
    if (_ui.fit === 'page') fitH = Math.min(fitH, (_ui.container.clientWidth - 28) / viewport1.width);
    if (scale == null) scale = fitH;
    scale = Math.min(8, Math.max(0.3, scale));
    _ui.scale = scale;
    const viewport = _ui.page.getViewport({ scale });
    const canvas = _ui.canvas;
    const w = Math.round(viewport.width), h = Math.round(viewport.height);
    canvas.width = Math.round(viewport.width * dpr);
    canvas.height = Math.round(viewport.height * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    _ui.wrap.style.width = w + 'px';
    _ui.wrap.style.height = h + 'px';
    _ui.pct.textContent = Math.round((scale / fitH) * 100) + '%';
    const ctx = canvas.getContext('2d');
    _ui.renderTask?.cancel();
    const opts = { canvasContext: ctx, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined };
    if (_ui.annotationMode != null) opts.annotationMode = _ui.annotationMode;
    _ui.renderTask = _ui.page.render(opts);
    // La couche de saisie se pose sans attendre la fin du dessin de la page.
    const page = _ui.page;
    _ui.couche?.apresRendu?.({ page, viewport, wrap: _ui.wrap, pageIndex: _ui.pageNo - 1, dpr });
    await _ui.renderTask.promise.catch(() => {});
}

// URL blob créées à chaque impression ou ouverture dans un onglet : toutes libérées à la fermeture.
export function _registreUrls(api = URL) {
    let urls = [];
    return {
        creer(blob) { const u = api.createObjectURL(blob); urls.push(u); return u; },
        liberer(delaiMs = 0) {
            const liste = urls; urls = [];
            const tout = () => liste.forEach(u => api.revokeObjectURL(u));
            if (delaiMs > 0) setTimeout(tout, delaiMs); else tout();
        },
    };
}

export function _closeVac() {
    if (_ui?.overlay?.parentNode) _ui.overlay.parentNode.removeChild(_ui.overlay);
    if (_ui?.onKey) document.removeEventListener('keydown', _ui.onKey);
    try { _ui?.couche?.fermer?.(); } catch { }
    // L'onglet ouvert par « Ouvrir dans un onglet » garde son propre document : l'URL peut être libérée.
    if (_ui?.blobUrl) { const u = _ui.blobUrl; setTimeout(() => URL.revokeObjectURL(u), 60000); }
    _ui?.urls?.liberer(60000);
    _ui?.pdf?.destroy?.();
    _ui = null;
}
